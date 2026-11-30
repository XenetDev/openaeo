import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createChatGptInterface, createGeminiInterface, createGoogleAiMode } from "../src/providers/dataforseo";
import { type Provider, ProviderError } from "../src/types";

const samples = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "dataforseo.json"), "utf8")) as Record<
	"chatgpt" | "gemini" | "aiMode",
	unknown
>;

type Call = { method: string; path: string; auth: string; task: Record<string, unknown> | null };
type Row = { location_code: number; country_iso_code: string; location_type: string; location_code_parent?: number };

const envelope = (code: number, message: string, result: unknown[] = []) => ({
	status_code: 20000,
	tasks: [{ status_code: code, status_message: message, cost: 0, result }],
});
const answered = (result: Record<string, unknown>) => envelope(20000, "Ok.", [result]);
const country = (iso: string, code: number): Row => ({
	location_code: code,
	country_iso_code: iso,
	location_type: "Country",
});

function fake(o: { answer?: unknown; status?: number; locations?: Record<string, Row[]> } = {}) {
	const calls: Call[] = [];
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const path = new URL(String(input)).pathname.replace("/v3", "");
		const method = init?.method ?? "GET";
		calls.push({
			method,
			path,
			auth: ((init?.headers ?? {}) as Record<string, string>).authorization ?? "",
			task: init?.body ? ((JSON.parse(String(init.body)) as Record<string, unknown>[])[0] ?? null) : null,
		});
		if (method === "GET") {
			const rows = o.locations?.[path];
			return new Response(JSON.stringify(rows ? envelope(20000, "Ok.", rows) : envelope(40501, "Invalid Field.")));
		}
		return new Response(JSON.stringify(o.answer ?? samples.chatgpt), { status: o.status ?? 200 });
	}) as typeof fetch;
	return { fetcher, calls, posts: () => calls.filter((call) => call.method === "POST") };
}

async function errorOf(run: Promise<unknown>): Promise<ProviderError> {
	try {
		await run;
	} catch (error) {
		if (error instanceof ProviderError) return error;
		throw error;
	}
	throw new Error("no error");
}

const CHATGPT = "/ai_optimization/chat_gpt/llm_scraper/locations";
const GEMINI = "/ai_optimization/gemini/llm_scraper/locations";
const GOOGLE = "/serp/google/locations";

test("ChatGPT answers come from the interface collector as the openai engine", async () => {
	const { fetcher, calls } = fake();
	const answer = await createChatGptInterface({ apiKey: "a2V5", fetch: fetcher }).ask("Which  tool\nis best?");

	expect(calls).toHaveLength(1);
	expect(calls[0]).toMatchObject({
		method: "POST",
		path: "/ai_optimization/chat_gpt/llm_scraper/live/advanced",
		auth: "Basic a2V5",
		task: { language_code: "en", location_code: 2840, keyword: "Which tool is best?" },
	});
	expect(answer.engine).toBe("openai");
	expect(answer.model).toBe("gpt-6");
	expect(answer.usage).toBeNull();
	expect(answer.searched).toBe(true);
	expect(answer.text).toStartWith("The best software for tracking brand visibility");
	expect(answer.text).not.toContain("\\.");
	expect(answer.citations.map((source) => source.domain)).toEqual(["peec.ai", "tryprofound.com", "otterly.ai"]);
	expect(answer.sources.map((source) => source.domain)).toContain("measure.co");
});

test("Gemini answers keep their sources and lose the scroll-to-text fragments", async () => {
	const { fetcher, calls } = fake({ answer: samples.gemini });
	const answer = await createGeminiInterface({ apiKey: "a2V5", fetch: fetcher }).ask("How do I monitor AI answers?");

	expect(calls[0]?.path).toBe("/ai_optimization/gemini/llm_scraper/live/advanced");
	expect(answer.engine).toBe("gemini");
	expect(answer.model).toBe("4 Hydrogen");
	expect(answer.text).not.toContain("#:~:text=");
	expect(answer.citations[0]).toMatchObject({
		url: "https://keywordly.ai/features/llm-visibility",
		domain: "keywordly.ai",
	});
});

test("Google AI Mode is its own engine and cites the pages it referenced", async () => {
	const { fetcher, calls } = fake({ answer: samples.aiMode });
	const answer = await createGoogleAiMode({ apiKey: "a2V5", fetch: fetcher }).ask("Best AI visibility software?");

	expect(calls[0]?.path).toBe("/serp/google/ai_mode/live/advanced");
	expect(answer.engine).toBe("google_ai_mode");
	expect(answer.model).toBeNull();
	expect(answer.searched).toBe(true);
	expect(answer.text).toStartWith("Tracking how your brand appears");
	expect(answer.text).toContain("(like ChatGPT, Perplexity, and Google AI Overviews) depends");
	expect(answer.citations.map((source) => source.domain)).toEqual(["business.adobe.com", "zapier.com"]);
});

test("the answer text is cleaned of images and escape marks", async () => {
	const { fetcher } = fake({
		answer: answered({
			model: "gpt-6",
			markdown:
				"Use **Acme**\\.\n\n![Acme logo](https://images.example.com/acme.png)\n\n\n\nIt costs \\$5\\: see [Acme](https://acme.example/pricing).",
			sources: [],
		}),
	});
	const answer = await createChatGptInterface({ apiKey: "a2V5", fetch: fetcher }).ask("q");

	expect(answer.text).toBe("Use **Acme**.\n\nIt costs $5: see [Acme](https://acme.example/pricing).");
	expect(answer.citations.map((source) => source.url)).toEqual(["https://acme.example/pricing"]);
	expect(answer.searched).toBe(false);
	expect(answer.sources).toEqual([]);
});

test("a login and password pair is accepted in place of the ready-made key", async () => {
	const { fetcher, calls } = fake();
	await createChatGptInterface({ apiKey: "me@example.com:secret", fetch: fetcher }).ask("q");
	expect(calls[0]?.auth).toBe(`Basic ${btoa("me@example.com:secret")}`);
});

test("the brand's country picks the location, looked up once", async () => {
	const { fetcher, calls, posts } = fake({ locations: { [`${CHATGPT}/gb`]: [country("GB", 2826)] } });
	const provider = createChatGptInterface({ apiKey: "a2V5", fetch: fetcher });

	await provider.ask("q", { location: { country: "GB", city: "Leeds" } });
	await provider.ask("q", { location: { country: "GB" } });

	expect(calls.filter((call) => call.method === "GET").map((call) => call.path)).toEqual([`${CHATGPT}/gb`]);
	expect(posts().map((call) => call.task?.location_code)).toEqual([2826, 2826]);
});

test("a region listed without a parent still counts as the country", async () => {
	const { fetcher, posts } = fake({
		locations: { [`${CHATGPT}/tw`]: [{ location_code: 2158, country_iso_code: "TW", location_type: "Region" }] },
	});
	await createChatGptInterface({ apiKey: "a2V5", fetch: fetcher }).ask("q", { location: { country: "TW" } });
	expect(posts()[0]?.task?.location_code).toBe(2158);
});

test("a country the collector does not cover is asked from the United States", async () => {
	const { fetcher, calls, posts } = fake();
	await createChatGptInterface({ apiKey: "a2V5", fetch: fetcher }).ask("q", { location: { country: "CN" } });

	expect(calls[0]?.path).toBe(`${CHATGPT}/cn`);
	expect(posts()[0]?.task?.location_code).toBe(2840);
});

const widerLists: [string, (fetcher: typeof fetch) => Provider, string, unknown][] = [
	["Gemini", (fetcher) => createGeminiInterface({ apiKey: "a2V5", fetch: fetcher }), GEMINI, samples.gemini],
	["Google AI Mode", (fetcher) => createGoogleAiMode({ apiKey: "a2V5", fetch: fetcher }), GOOGLE, samples.aiMode],
];

for (const [name, create, own, answer] of widerLists) {
	test(`${name} falls back to its own, longer country list`, async () => {
		const { fetcher, calls, posts } = fake({
			answer,
			locations: {
				[`${own}/cn`]: [
					{ location_code: 20164, country_iso_code: "CN", location_type: "Province", location_code_parent: 2156 },
					country("CN", 2156),
				],
			},
		});
		await create(fetcher).ask("q", { location: { country: "CN" } });

		expect(calls.filter((call) => call.method === "GET").map((call) => call.path)).toEqual([
			`${CHATGPT}/cn`,
			`${own}/cn`,
		]);
		expect(posts()[0]?.task?.location_code).toBe(2156);
	});
}

test("the question is flattened, encoded and cut to what the collector accepts", async () => {
	const { fetcher, posts } = fake({ answer: samples.aiMode });
	await createGoogleAiMode({ apiKey: "a2V5", fetch: fetcher }).ask(`50% off + more\n\n${"x".repeat(900)}`);

	const keyword = String(posts()[0]?.task?.keyword);
	expect(keyword).toStartWith("50%25 off %2B more x");
	expect(keyword.replace(/%25|%2B/g, "?")).toHaveLength(700);
});

const refusals: [string, unknown, number, string, RegExp][] = [
	["a rejected key", { status_code: 40100, status_message: "Not authorized." }, 401, "not_logged_in", /DataForSEO key/],
	["an empty balance", envelope(40200, "Payment Required."), 200, "rate_limited", /balance has run out/],
	["insufficient funds", envelope(40210, "Insufficient Funds."), 200, "rate_limited", /balance has run out/],
	["the per-minute limit", envelope(40202, "Rate limit exceeded."), 200, "rate_limited", /Rate limit exceeded/],
	["a collector timeout", envelope(50401, "Internal Error - Timeout."), 200, "timeout", /did not answer in time/],
	["no results", envelope(40102, "No Search Results."), 200, "failed", /No Search Results/],
	["a broken reply", "<html>Bad gateway</html>", 502, "failed", /could not collect the ChatGPT answer/],
	["an empty answer", answered({ model: "gpt-6", markdown: "", sources: [] }), 200, "failed", /empty answer/],
];

for (const [name, payload, status, code, message] of refusals) {
	test(`${name} is reported as ${code}`, async () => {
		const { fetcher } = fake({ answer: payload, status });
		const error = await errorOf(createChatGptInterface({ apiKey: "a2V5", fetch: fetcher }).ask("q"));

		expect(error.engine).toBe("openai");
		expect(String(error.code)).toBe(code);
		expect(error.message).toMatch(message);
		expect(error.message).not.toContain("a2V5");
	});
}

test("a failed country lookup stops the request instead of guessing a location", async () => {
	const fetcher = (async (_input: string | URL | Request, init?: RequestInit) =>
		new Response(
			JSON.stringify(init?.method === "GET" ? envelope(50000, "Internal Error.") : samples.chatgpt),
		)) as typeof fetch;
	const error = await errorOf(
		createChatGptInterface({ apiKey: "a2V5", fetch: fetcher }).ask("q", { location: { country: "GB" } }),
	);

	expect(String(error.code)).toBe("failed");
	expect(error.message).toMatch(/could not look up the country/);
});

test("a cancelled or slow request is reported as a timeout", async () => {
	const hanging = ((_input: string | URL | Request, init?: RequestInit) =>
		new Promise<Response>((_resolve, reject) => {
			if (init?.signal?.aborted) reject(new Error("aborted"));
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
		})) as typeof fetch;
	const provider = createGeminiInterface({ apiKey: "a2V5", fetch: hanging });

	const slow = await errorOf(provider.ask("q", { timeoutMs: 20 }));
	expect(String(slow.code)).toBe("timeout");
	expect(slow.message).toMatch(/did not answer in time/);

	const controller = new AbortController();
	const pending = errorOf(provider.ask("q", { signal: controller.signal }));
	controller.abort();
	expect((await pending).message).toMatch(/cancelled/);
});
