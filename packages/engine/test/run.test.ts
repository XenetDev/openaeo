import { expect, test } from "bun:test";
import { type RunItem, run } from "../src/run";
import { type Answer, type EngineId, type Provider, ProviderError } from "../src/types";

const answer = (engine: EngineId, text: string): Answer => ({
	engine,
	model: null,
	text,
	citations: [],
	sources: [],
	searched: false,
	usage: null,
	durationMs: 1,
});

function provider(id: EngineId, behave?: (prompt: string, attempt: number) => Promise<Answer> | Answer) {
	const calls: string[] = [];
	const attempts = new Map<string, number>();
	const p: Provider = {
		id,
		async ask(prompt) {
			calls.push(prompt);
			const attempt = (attempts.get(prompt) ?? 0) + 1;
			attempts.set(prompt, attempt);
			return behave ? behave(prompt, attempt) : answer(id, prompt);
		},
	};
	return { p, calls };
}

async function collect(gen: AsyncGenerator<RunItem>) {
	const items: RunItem[] = [];
	for await (const item of gen) items.push(item);
	return items;
}

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

test("yields every prompt and engine pair exactly once", async () => {
	const a = provider("claude-cli");
	const b = provider("codex-cli");
	const items = await collect(run({ prompts: ["p1", "p2", "p3"], providers: [a.p, b.p] }));
	expect(items.length).toBe(6);
	expect(items.map((i) => `${i.prompt}|${i.engine}`).sort()).toEqual([
		"p1|claude-cli",
		"p1|codex-cli",
		"p2|claude-cli",
		"p2|codex-cli",
		"p3|claude-cli",
		"p3|codex-cli",
	]);
	expect(items.every((i) => i.ok)).toBe(true);
});

test("a skipped prompt and engine pair is never asked", async () => {
	const a = provider("claude-cli");
	const b = provider("codex-cli");
	const items = await collect(
		run({
			prompts: ["p1", "p1", "p2"],
			providers: [a.p, b.p],
			skip: (index, engine) => index === 1 && engine.id === "codex-cli",
		}),
	);
	expect(items.length).toBe(5);
	expect(a.calls).toEqual(["p1", "p1", "p2"]);
	expect(b.calls).toEqual(["p1", "p2"]);
});

test("never runs more than the concurrency limit at once", async () => {
	let inFlight = 0;
	let peak = 0;
	const slow = provider("claude-cli", async (prompt) => {
		inFlight += 1;
		peak = Math.max(peak, inFlight);
		await tick();
		inFlight -= 1;
		return answer("claude-cli", prompt);
	});
	const items = await collect(run({ prompts: ["1", "2", "3", "4", "5", "6"], providers: [slow.p], concurrency: 2 }));
	expect(items.length).toBe(6);
	expect(peak).toBe(2);
});

test("yields results as they finish, not in submission order", async () => {
	const p = provider("claude-cli", async (prompt) => {
		await tick(prompt === "slow" ? 40 : 1);
		return answer("claude-cli", prompt);
	});
	const items = await collect(run({ prompts: ["slow", "fast"], providers: [p.p], concurrency: 2 }));
	expect(items.map((i) => i.prompt)).toEqual(["fast", "slow"]);
});

test("retries a transient failure once", async () => {
	const flaky = provider("claude-cli", (prompt, attempt) => {
		if (attempt === 1) throw new ProviderError("claude-cli", "timeout", "slow");
		return answer("claude-cli", prompt);
	});
	const items = await collect(run({ prompts: ["p"], providers: [flaky.p] }));
	expect(flaky.calls.length).toBe(2);
	expect(items[0]?.ok).toBe(true);
});

test("gives up after the retry limit and reports the last error", async () => {
	const down = provider("claude-cli", () => {
		throw new ProviderError("claude-cli", "rate_limited", "limit");
	});
	const items = await collect(run({ prompts: ["p"], providers: [down.p], retries: 2, retryWaitMs: 0 }));
	expect(down.calls.length).toBe(4);
	const item = items[0];
	expect(item?.ok).toBe(false);
	if (item && !item.ok) expect(item.error.code).toBe("rate_limited");
});

test("a rate-limited answer waits before it is asked again, a little longer each time", async () => {
	const stamps: number[] = [];
	const busy = provider("claude-cli", () => {
		stamps.push(Date.now());
		if (stamps.length < 3) throw new ProviderError("claude-cli", "rate_limited", "limit");
		return answer("claude-cli", "p");
	});
	const items = await collect(run({ prompts: ["p"], providers: [busy.p], retryWaitMs: 40 }));
	expect(items[0]?.ok).toBe(true);
	expect(stamps.length).toBe(3);
	expect((stamps[1] ?? 0) - (stamps[0] ?? 0)).toBeGreaterThanOrEqual(35);
	expect((stamps[2] ?? 0) - (stamps[1] ?? 0)).toBeGreaterThanOrEqual(75);
});

test("another kind of failure is asked again straight away, once", async () => {
	const down = provider("claude-cli", () => {
		throw new ProviderError("claude-cli", "timeout", "slow");
	});
	const started = Date.now();
	const items = await collect(run({ prompts: ["p"], providers: [down.p], retryWaitMs: 500 }));
	expect(down.calls.length).toBe(2);
	expect(items[0]?.ok).toBe(false);
	expect(Date.now() - started).toBeLessThan(300);
});

test("does not retry an error the user has to fix, and other engines continue", async () => {
	const broken = provider("codex-cli", () => {
		throw new ProviderError("codex-cli", "cli_outdated", "update codex");
	});
	const fine = provider("claude-cli");
	const items = await collect(run({ prompts: ["p1", "p2"], providers: [broken.p, fine.p] }));
	expect(broken.calls.length).toBe(2);
	expect(items.filter((i) => i.engine === "claude-cli" && i.ok).length).toBe(2);
	const failed = items.filter((i) => i.engine === "codex-cli");
	expect(failed.length).toBe(2);
	expect(failed.every((i) => !i.ok && i.error.code === "cli_outdated")).toBe(true);
});

test("wraps an unexpected throw as a failed ProviderError", async () => {
	const odd = provider("openai", () => {
		throw new TypeError("boom");
	});
	const items = await collect(run({ prompts: ["p"], providers: [odd.p], retries: 0 }));
	const item = items[0];
	expect(item?.ok).toBe(false);
	if (item && !item.ok) {
		expect(item.error).toBeInstanceOf(ProviderError);
		expect(item.error.code).toBe("failed");
		expect(item.error.engine).toBe("openai");
		expect(item.error.message).toContain("boom");
	}
});

test("aborting stops further asks", async () => {
	const controller = new AbortController();
	const p = provider("claude-cli", async (prompt) => {
		await tick();
		return answer("claude-cli", prompt);
	});
	const seen: RunItem[] = [];
	for await (const item of run({
		prompts: ["1", "2", "3", "4", "5"],
		providers: [p.p],
		concurrency: 1,
		signal: controller.signal,
	})) {
		seen.push(item);
		controller.abort();
	}
	expect(seen.length).toBe(1);
	expect(p.calls.length).toBe(1);
});

test("stopping iteration early stops further asks", async () => {
	const p = provider("claude-cli", async (prompt) => {
		await tick();
		return answer("claude-cli", prompt);
	});
	for await (const _ of run({ prompts: ["1", "2", "3", "4"], providers: [p.p], concurrency: 1 })) break;
	await tick(30);
	expect(p.calls.length).toBe(1);
});

test("passes the timeout and a signal to each ask", async () => {
	const seen: { timeoutMs?: number; hasSignal: boolean }[] = [];
	const p: Provider = {
		id: "claude-cli",
		async ask(prompt, opts) {
			seen.push({ timeoutMs: opts?.timeoutMs, hasSignal: opts?.signal instanceof AbortSignal });
			return answer("claude-cli", prompt);
		},
	};
	await collect(run({ prompts: ["p"], providers: [p], timeoutMs: 7000 }));
	expect(seen).toEqual([{ timeoutMs: 7000, hasSignal: true }]);
});

test("no prompts or no providers yields nothing", async () => {
	expect(await collect(run({ prompts: [], providers: [provider("claude-cli").p] }))).toEqual([]);
	expect(await collect(run({ prompts: ["p"], providers: [] }))).toEqual([]);
});

test("a concurrency below one is treated as one", async () => {
	const p = provider("claude-cli");
	expect((await collect(run({ prompts: ["a", "b"], providers: [p.p], concurrency: 0 }))).length).toBe(2);
});

test("an engine that takes the location itself is asked the plain question", async () => {
	const api = provider("anthropic");
	const collector = provider("openai");
	collector.p.localizes = true;
	const phrase = (prompt: string) => `${prompt}\n\nI am in the United Kingdom.`;

	const located = await collect(
		run({ prompts: ["best crm?"], providers: [api.p, collector.p], location: { country: "GB" }, phrase }),
	);
	expect(api.calls).toEqual(["best crm?\n\nI am in the United Kingdom."]);
	expect(collector.calls).toEqual(["best crm?"]);
	expect(located.map((item) => item.prompt)).toEqual(["best crm?", "best crm?"]);

	const unplaced = provider("openai");
	unplaced.p.localizes = true;
	await collect(run({ prompts: ["best crm?"], providers: [unplaced.p], phrase }));
	expect(unplaced.calls).toEqual(["best crm?\n\nI am in the United Kingdom."]);
});
