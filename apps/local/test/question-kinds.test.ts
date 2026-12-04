import { expect, test } from "bun:test";
import { guessKind, labelQuestions, parseLabels } from "../src/question-kinds";
import { buildReport } from "../src/report";
import { createRunService } from "../src/runs";
import { parseIdeas, suggestPrompts } from "../src/suggest";
import { fakeProvider, freshStore, recordLog, seed } from "./helpers";
import { mcp } from "./mcp-helpers";

test("a question's type is guessed from how it is asked", () => {
	expect(guessKind("What are the best alternatives to Wix?")).toBe("alternatives");
	expect(guessKind("HubSpot vs Pipedrive: which is better?")).toBe("vs");
	expect(guessKind("How much does a small business website cost?")).toBe("price");
	expect(guessKind("What should I ask a web designer before hiring them?")).toBe("howto");
	expect(guessKind("I run a small bakery and need online orders. What should I use?")).toBe("persona");
	expect(guessKind("Best web design agency for a startup on a small budget")).toBe("best");
	expect(guessKind("Who builds websites for small businesses in Johannesburg?")).toBe("best");
	expect(guessKind("Tell me about websites")).toBeNull();
});

test("labels are read from a reply, leaving out anything that is not a known label", () => {
	const read = parseLabels(
		'[{"n":1,"type":"Price","wording":"buyer"},{"n":2,"type":"nonsense","wording":"category"},{"n":3,"type":"x"},{"n":7,"type":"best"}]',
		3,
	);
	expect(read).toEqual(
		new Map([
			[1, { kind: "price", wording: "buyer" }],
			[2, { kind: null, wording: "category" }],
		]),
	);
});

test("a labeller that fails is logged and labels nothing", async () => {
	const { log, entries } = recordLog();
	const labeller = fakeProvider("claude-cli", () => "rate_limited");
	expect((await labelQuestions(labeller.provider, [{ id: "a", text: "best crm?" }], { log })).size).toBe(0);
	expect(entries.length).toBe(1);
});

test("suggestions come back with a type and wording each, and the request asks for a mix", async () => {
	const engine = fakeProvider("claude-cli", () =>
		JSON.stringify([
			{ question: "What is the best CRM for agencies?", type: "best", wording: "category" },
			{ question: "How do I stop losing track of sales leads?", type: "howto", wording: "buyer" },
			{ question: "Something with a bad label", type: "other", wording: "plain" },
		]),
	);
	const result = await suggestPrompts(engine.provider, { brand: "Pipedrive", domains: [], competitors: [] });
	expect(result.fallback).toBe(false);
	expect(result.ideas).toEqual([
		{ text: "What is the best CRM for agencies?", kind: "best", wording: "category" },
		{ text: "How do I stop losing track of sales leads?", kind: "howto", wording: "buyer" },
		{ text: "Something with a bad label", kind: null, wording: null },
	]);
	expect(result.prompts).toEqual(result.ideas.map((idea) => idea.text));
	expect(engine.calls[0]).toContain("3 best, 2 persona, 2 alternatives, 1 vs, 2 price and 2 howto");
	expect(engine.calls[0]).toContain("at least 5 of them in buyer words");
});

test("a plain list of suggestions still works, with the type guessed", () => {
	expect(parseIdeas("1. What is the best CRM?\n2. How much does a CRM cost?")).toEqual([
		{ text: "What is the best CRM?", kind: "best", wording: null },
		{ text: "How much does a CRM cost?", kind: "price", wording: null },
	]);
});

test("a new question gets a guessed type, and a run labels the ones still missing a label", async () => {
	const store = freshStore();
	const project = seed(store, ["best crm?", "tell me about sales software"]);
	expect(store.prompts.list(project.id).map((p) => [p.kind, p.wording])).toEqual([
		["best", null],
		[null, null],
	]);
	const engine = fakeProvider("claude-cli", (prompt) => {
		if (!prompt.startsWith("Label each numbered question")) return "HubSpot.";
		return JSON.stringify(
			[...prompt.matchAll(/^(\d+)\. (.*)$/gm)].map(([, n, text]) => ({
				n: Number(n),
				type: text?.includes("best") ? "best" : "howto",
				wording: text?.includes("crm") ? "category" : "buyer",
			})),
		);
	});
	const runs = createRunService({ store, providers: () => [engine.provider], labels: true });
	await runs.wait((await runs.start(project.id)).id);
	expect(store.prompts.list(project.id).map((p) => [p.kind, p.wording])).toEqual([
		["best", "category"],
		["howto", "buyer"],
	]);
	const labelCalls = engine.calls.filter((prompt) => prompt.startsWith("Label each numbered question")).length;
	await runs.wait((await runs.start(project.id)).id);
	expect(engine.calls.filter((prompt) => prompt.startsWith("Label each numbered question")).length).toBe(labelCalls);
});

test("the report splits results by question type and by wording", async () => {
	const store = freshStore();
	const project = seed(store, ["best crm?", "cheapest crm?", "how do i keep track of leads?"]);
	const [best, price, howto] = store.prompts.list(project.id);
	store.prompts.setLabels(best?.id ?? "", { kind: null, wording: "category" });
	store.prompts.setLabels(price?.id ?? "", { kind: null, wording: "category" });
	store.prompts.setLabels(howto?.id ?? "", { kind: null, wording: "buyer" });
	const engine = fakeProvider("claude-cli", (prompt) => (prompt.includes("best") ? "Pipedrive." : "HubSpot."));
	const runs = createRunService({ store, providers: () => [engine.provider] });
	await runs.wait((await runs.start(project.id)).id);
	const report = await buildReport(store, project.id);
	expect(report.byKind).toEqual([
		{ key: "best", questions: 1, answers: 1, named: 1, read: 0, picked: 0 },
		{ key: "price", questions: 1, answers: 1, named: 0, read: 0, picked: 0 },
		{ key: "howto", questions: 1, answers: 1, named: 0, read: 0, picked: 0 },
	]);
	expect(report.byWording).toEqual([
		{ key: "buyer", questions: 1, answers: 1, named: 0, read: 0, picked: 0 },
		{ key: "category", questions: 2, answers: 2, named: 1, read: 0, picked: 0 },
	]);
});

test("get_report and list_questions show the split and each question's type", async () => {
	const { call, finishRun } = await mcp({ prompts: ["best crm?", "cheapest crm?"] });
	await finishRun();
	const report = await call("get_report");
	expect(report.text).toContain("By question type");
	expect(report.text).toMatch(/Best: 1 question, named in 0 of 1 answers/);
	expect(report.text).toMatch(/Price: 1 question, named in 1 of 1 answers/);
	expect((await call("list_questions")).text).toMatch(/\[active\] cheapest crm\? · Price/);
});
