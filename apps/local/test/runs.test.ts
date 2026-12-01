import { expect, test } from "bun:test";
import { createRunService, RunError } from "../src/runs";
import { fakeProvider, freshStore, recordLog, seed } from "./helpers";

async function codeOf(run: () => unknown) {
	try {
		await run();
	} catch (error) {
		if (error instanceof RunError) return error.code;
		throw error;
	}
	return null;
}

test("a run stores one answer per prompt and engine and finishes done", async () => {
	const store = freshStore();
	const project = seed(store);
	const claude = fakeProvider("claude-cli", () => "HubSpot is the default, Pipedrive is cheaper.");
	const codex = fakeProvider("codex-cli", () => "Pipedrive first, then Attio.");
	const runs = createRunService({ store, providers: () => [claude.provider, codex.provider] });
	const started = await runs.start(project.id);
	expect(started.status).toBe("running");
	expect(started.total).toBe(4);
	const finished = await runs.wait(started.id);
	expect(finished.status).toBe("done");
	expect(finished.completed).toBe(4);
	const answers = store.answers.listByRun(started.id);
	expect(answers.length).toBe(4);
	const claudeAnswer = answers.find((a) => a.engine === "claude-cli");
	expect(claudeAnswer?.brandRank).toBe(2);
	expect(claudeAnswer?.mentions.map((m) => m.entity)).toEqual(["HubSpot", "Pipedrive"]);
	expect(answers.find((a) => a.engine === "codex-cli")?.brandRank).toBe(1);
	expect(new Set(answers.map((a) => a.promptId)).size).toBe(2);
});

test("only active prompts are run", async () => {
	const store = freshStore();
	const project = seed(store);
	const [first] = store.prompts.list(project.id);
	store.prompts.setActive(first?.id ?? "", false);
	const claude = fakeProvider("claude-cli", () => "x");
	const runs = createRunService({ store, providers: () => [claude.provider] });
	const run = await runs.wait((await runs.start(project.id)).id);
	expect(run.total).toBe(1);
	expect(claude.calls).toEqual(["cheapest crm?"]);
});

test("a provider error is stored and the run still finishes", async () => {
	const store = freshStore();
	const project = seed(store, ["q"]);
	const broken = fakeProvider("codex-cli", () => "cli_outdated");
	const fine = fakeProvider("claude-cli", () => "Pipedrive");
	const runs = createRunService({ store, providers: () => [broken.provider, fine.provider] });
	const run = await runs.wait((await runs.start(project.id)).id);
	expect(run.status).toBe("done");
	const answers = store.answers.listByRun(run.id);
	expect(answers.find((a) => a.engine === "codex-cli")?.errorCode).toBe("cli_outdated");
	expect(answers.find((a) => a.engine === "claude-cli")?.errorCode).toBeNull();
});

test("start refuses when it cannot run", async () => {
	const store = freshStore();
	const project = seed(store);
	const slow = fakeProvider("claude-cli", () => "x", 200);
	const runs = createRunService({ store, providers: () => [slow.provider] });
	expect(await codeOf(() => runs.start("missing"))).toBe("not_found");
	const first = await runs.start(project.id);
	expect(await codeOf(() => runs.start(project.id))).toBe("already_running");
	runs.cancel(first.id);

	const empty = store.projects.create({ name: "Empty", aliases: [], domains: [] });
	expect(await codeOf(() => runs.start(empty.id))).toBe("no_prompts");
	const none = createRunService({ store, providers: () => [] });
	const other = store.projects.create({ name: "Other", aliases: [], domains: [] });
	store.prompts.add(other.id, ["q"]);
	expect(await codeOf(() => none.start(other.id))).toBe("no_engines");
});

test("cancel keeps finished answers and marks the run interrupted", async () => {
	const store = freshStore();
	const project = seed(store, ["a", "b", "c", "d"]);
	const slow = fakeProvider("claude-cli", () => "Pipedrive", 30);
	const runs = createRunService({ store, providers: () => [slow.provider], concurrency: 1 });
	const run = await runs.start(project.id);
	await new Promise((resolve) => setTimeout(resolve, 45));
	await runs.cancel(run.id);
	const finished = await runs.wait(run.id);
	expect(finished.status).toBe("interrupted");
	const kept = store.answers.listByRun(run.id).length;
	expect(kept).toBeGreaterThanOrEqual(1);
	expect(kept).toBeLessThan(4);
	expect(store.runs.active(project.id)).toBeNull();
	const again = await runs.start(project.id);
	expect(again.status).toBe("running");
	await runs.cancel(again.id);
});

test("wait on an unknown or finished run resolves", async () => {
	const store = freshStore();
	const project = seed(store, ["q"]);
	const runs = createRunService({ store, providers: () => [fakeProvider("claude-cli", () => "x").provider] });
	const run = await runs.wait((await runs.start(project.id)).id);
	expect((await runs.wait(run.id)).status).toBe("done");
	expect(runs.wait("missing")).rejects.toThrow();
});

test("a store failure while saving does not leave the run stuck", async () => {
	const store = freshStore();
	const project = seed(store, ["q"]);
	const { log, entries } = recordLog();
	const runs = createRunService({ store, providers: () => [fakeProvider("claude-cli", () => "x").provider], log });
	const original = store.answers.save;
	store.answers.save = () => {
		throw new Error("disk full");
	};
	const run = await runs.wait((await runs.start(project.id)).id);
	store.answers.save = original;
	expect(run.status).toBe("interrupted");
	expect(store.runs.active(project.id)).toBeNull();
	expect(String(entries[0]?.error)).toContain("disk full");
});

test("two starts at the same moment leave one run for the project", async () => {
	const store = freshStore();
	const project = seed(store, ["q"]);
	const slow = fakeProvider("claude-cli", () => "Pipedrive", 20);
	const runs = createRunService({ store, providers: () => [slow.provider] });
	const [first, second] = await Promise.allSettled([runs.start(project.id), runs.start(project.id)]);
	expect(first.status).toBe("fulfilled");
	expect(second.status).toBe("rejected");
	expect(second.status === "rejected" && second.reason instanceof RunError && second.reason.code).toBe(
		"already_running",
	);
	expect(store.runs.list(project.id, 10).length).toBe(1);
	if (first.status === "fulfilled") await runs.wait(first.value.id);
	expect(slow.calls.length).toBe(1);
});

test("stopping a run that no worker holds any more marks it interrupted", async () => {
	const store = freshStore();
	const project = seed(store, ["a", "b"]);
	const runs = createRunService({ store, providers: () => [fakeProvider("claude-cli", () => "x").provider] });
	const orphan = store.runs.create(project.id, 2);
	expect(store.runs.get(orphan.id)?.status).toBe("running");
	await runs.cancel(orphan.id);
	expect(store.runs.get(orphan.id)?.status).toBe("interrupted");
	expect(store.runs.active(project.id)).toBeNull();
});

test("stopping a finished run leaves it as it was", async () => {
	const store = freshStore();
	const project = seed(store, ["a"]);
	const runs = createRunService({ store, providers: () => [fakeProvider("claude-cli", () => "x").provider] });
	const done = await runs.wait((await runs.start(project.id)).id);
	expect(done.status).toBe("done");
	await runs.cancel(done.id);
	expect(store.runs.get(done.id)?.status).toBe("done");
});

test("a run that was stopped from somewhere else stops asking", async () => {
	const store = freshStore();
	const project = seed(store, ["a", "b", "c", "d", "e", "f"]);
	const slow = fakeProvider("claude-cli", () => "x", 25);
	const runs = createRunService({ store, providers: () => [slow.provider], concurrency: 1 });
	const run = await runs.start(project.id);
	await new Promise((resolve) => setTimeout(resolve, 35));
	store.runs.finish(run.id, "interrupted");
	const finished = await runs.wait(run.id);
	expect(finished.status).toBe("interrupted");
	expect(slow.calls.length).toBeLessThan(6);
	expect(store.answers.listByRun(run.id).length).toBeGreaterThanOrEqual(1);
});

test("a run past its time limit stops, keeps its answers and can be started again", async () => {
	const store = freshStore();
	const project = seed(store, ["a", "b", "c", "d", "e", "f"]);
	const slow = fakeProvider("claude-cli", () => "x", 30);
	const runs = createRunService({ store, providers: () => [slow.provider], concurrency: 1, maxMs: 70 });
	const finished = await runs.wait((await runs.start(project.id)).id);
	expect(finished.status).toBe("interrupted");
	const kept = store.answers.listByRun(finished.id).length;
	expect(kept).toBeGreaterThanOrEqual(1);
	expect(kept).toBeLessThan(6);
	expect(store.runs.active(project.id)).toBeNull();
});

test("how many answers are asked at once can depend on the size of the run", async () => {
	const store = freshStore();
	const project = seed(store, ["a", "b", "c", "d"]);
	let now = 0;
	let most = 0;
	const sizes: number[] = [];
	const provider = fakeProvider("claude-cli", () => "x").provider;
	const counted = {
		...provider,
		async ask(prompt: string, opts?: Parameters<typeof provider.ask>[1]) {
			now += 1;
			most = Math.max(most, now);
			await new Promise((resolve) => setTimeout(resolve, 15));
			now -= 1;
			return provider.ask(prompt, opts);
		},
	};
	const runs = createRunService({
		store,
		providers: () => [counted],
		concurrency: (answers) => {
			sizes.push(answers);
			return 3;
		},
	});
	expect((await runs.wait((await runs.start(project.id)).id)).status).toBe("done");
	expect(sizes).toEqual([4]);
	expect(most).toBe(3);
});

test("a mention that is about something else with the same name is not counted for the brand", async () => {
	const store = freshStore();
	const project = store.projects.create({
		name: "Matrix",
		aliases: [],
		domains: ["matrix.example"],
		otherMeanings: ["film", "Keanu Reeves"],
	});
	store.prompts.add(project.id, ["best vehicle tracker?", "what is the matrix?"]);
	const engine = fakeProvider("claude-cli", (prompt) =>
		prompt.includes("tracker")
			? "Matrix and Cartrack are the two most used trackers."
			: "The Matrix is a 1999 film starring Keanu Reeves.",
	);
	const runs = createRunService({ store, providers: () => [engine.provider] });
	const run = await runs.wait((await runs.start(project.id)).id);
	const named = store.answers.listByRun(run.id).map((answer) => answer.brandRank !== null);
	expect(named.filter(Boolean).length).toBe(1);

	const updated = store.projects.update(project.id, { name: "Matrix", aliases: [], domains: ["matrix.example"] });
	expect(updated?.otherMeanings).toEqual(["film", "Keanu Reeves"]);
	const cleared = store.projects.update(project.id, {
		name: "Matrix",
		aliases: [],
		domains: ["matrix.example"],
		otherMeanings: [" film ", "film", ""],
	});
	expect(cleared?.otherMeanings).toEqual(["film"]);
});
