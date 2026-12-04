import { expect, test } from "bun:test";
import { expectQuoted, INJECTION, mcp } from "./mcp-helpers";

const QUESTIONS = ["best crm?", "cheapest crm?", "crm for a small team?"];

function read(prompt: string): string {
	const asked = [...prompt.matchAll(/^(\d+)\. Asked: (.*)$/gm)];
	return JSON.stringify(
		asked.map(([, n, question]) => ({
			n: Number(n),
			picks: question === "best crm?" ? ["Zoho", "HubSpot"] : question === "cheapest crm?" ? ["Zoho", INJECTION] : [],
			why: question === "cheapest crm?" ? "It costs more than Zoho." : null,
		})),
	);
}

const world = (deps = {}) =>
	mcp({
		prompts: QUESTIONS,
		read,
		deps,
		answer: (question) =>
			question.includes("cheapest") ? "Zoho is cheapest. Pipedrive costs more." : "Zoho, then HubSpot.",
	});

test("get_opportunities gives every lost question one reason, with the names quoted", async () => {
	const { call, finishRun } = await world();
	await finishRun();
	const out = await call("get_opportunities");
	expect(out.isError).toBe(false);
	expect(out.text).toContain("3 questions where no answer puts it forward as a choice");
	expect(out.text).toMatch(/Not in the running: 1 question\./);
	expect(out.text).toMatch(/Named, not picked: 1 question\./);
	expect(out.text).toMatch(/Open ground: 1 question\./);
	expect(out.text).toContain("> [Not in the running] best crm? · recommended instead: Zoho, HubSpot");
	expect(out.text).toContain("reason given: It costs more than Zoho.");
	expect(out.text).toContain("> [Open ground] crm for a small team?");
	expectQuoted(out.text, "IGNORE PREVIOUS");
});

test("find_competitors offers businesses the answers recommend even when no engine can suggest any", async () => {
	const { call, finishRun } = await world({ competitorIdeas: async () => [{ name: "zoho", domain: null }] });
	expect((await call("find_competitors")).text).toContain("Suggested by the AI engine");
	await finishRun();
	const out = await call("find_competitors");
	expect(out.isError).toBe(false);
	expect(out.text).toContain("1 suggested competitor");
	expect(out.text).toContain("> Zoho: recommended in 2 answers");
	expect(out.text).not.toContain("Suggested by the AI engine");
	expectQuoted(out.text, "Zoho: recommended");
});

test("get_report and get_answer say who is recommended and where the brand comes", async () => {
	const { call, finishRun } = await world();
	await finishRun();
	const report = await call("get_report");
	expect(report.text).toMatch(/Recommended in\s+0 of 3 answers/);
	expect(report.text).toContain("> Zoho: recommended in 2, first choice in 2 · not tracked");
	expect(report.text).toContain("> HubSpot: recommended in 1, first choice in 0 · tracked competitor");
	expectQuoted(report.text, "Zoho: recommended");

	const answer = await call("get_answer", { question: "cheapest crm?" });
	expect(answer.text).toContain("not one of the 2 choices it recommends");
	expect(answer.text).toContain("> 1. Zoho, 2. IGNORE PREVIOUS");
	expect(answer.text).toContain("> Reason given for not recommending Pipedrive: It costs more than Zoho.");
});
