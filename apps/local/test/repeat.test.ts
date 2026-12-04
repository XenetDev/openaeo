import { expect, test } from "bun:test";
import { timesAsked } from "../src/question-kinds";
import { promptStats } from "../src/report";
import { createRunService } from "../src/runs";
import { fakeProvider, freshStore, seed } from "./helpers";
import { mcp } from "./mcp-helpers";

test("only questions close to a purchase are asked more than once", () => {
	expect(timesAsked({ text: "Alternatives to Wix?" }, 3)).toBe(3);
	expect(timesAsked({ text: "HubSpot vs Pipedrive?" }, 3)).toBe(3);
	expect(timesAsked({ text: "How much does a CRM cost?" }, 3)).toBe(3);
	expect(timesAsked({ text: "What is the best CRM?" }, 3)).toBe(1);
	expect(timesAsked({ text: "How much does a CRM cost?", kind: "howto" }, 3)).toBe(1);
	expect(timesAsked({ text: "Alternatives to Wix?" }, 1)).toBe(1);
});

function world(repeat?: number) {
	const store = freshStore();
	const project = seed(store, ["best crm?", "how much does a crm cost?"]);
	let priced = 0;
	const engine = fakeProvider("claude-cli", (prompt) => {
		if (!prompt.includes("cost")) return "HubSpot.";
		priced += 1;
		return priced === 2 ? "HubSpot is cheapest." : "Pipedrive is cheapest.";
	});
	const runs = createRunService({
		store,
		providers: () => [engine.provider],
		concurrency: 1,
		repeat: repeat ? () => repeat : undefined,
	});
	return { store, project, runs, engine };
}

test("a run asks buying questions three times when told to, and counts them in its total", async () => {
	const { store, project, runs, engine } = world(3);
	const started = await runs.start(project.id);
	expect(started.total).toBe(4);
	const run = await runs.wait(started.id);
	expect(run).toMatchObject({ status: "done", completed: 4 });
	expect(engine.calls.filter((prompt) => prompt.includes("cost")).length).toBe(3);
	expect(engine.calls.filter((prompt) => prompt.includes("best")).length).toBe(1);
	const [, price] = store.prompts.list(project.id);
	const answers = store.answers.listByRun(run.id).filter((answer) => answer.promptId === price?.id);
	expect(answers.map((answer) => answer.brandRank !== null)).toEqual([true, false, true]);
	const stat = (await promptStats(store, project.id)).find((entry) => entry.promptId === price?.id);
	expect(stat?.latest).toBeCloseTo(2 / 3);
});

test("a run asks every question once unless told otherwise", async () => {
	const { project, runs, engine } = world();
	const started = await runs.start(project.id);
	expect(started.total).toBe(2);
	await runs.wait(started.id);
	expect(engine.calls.length).toBe(2);
});

test("the answer tools say how many times a question was asked and how often the brand was named", async () => {
	let priced = 0;
	const { call, finishRun } = await mcp({
		prompts: ["best crm?", "how much does a crm cost?"],
		repeat: 3,
		answer: (question) => {
			if (!question.includes("cost")) return "HubSpot.";
			priced += 1;
			return priced === 2 ? "HubSpot is cheapest." : "Pipedrive is cheapest.";
		},
	});
	await finishRun();
	const one = await call("get_answer", { question: "how much does a crm cost?" });
	expect(one.isError).toBe(false);
	expect(one.text).toMatch(/Asked 3 times in this run\. This is answer 1; Pipedrive was named in 2 of 3/);
	expect(one.text.match(/id [0-9a-f-]{36}/g)?.length).toBe(3);
	const list = await call("list_answers", { question: "how much does a crm cost?" });
	expect(list.text.match(/asked 3 times/g)?.length).toBe(3);
	expect(list.text).toContain("this is answer 2, Pipedrive named in 2 of 3");
});
