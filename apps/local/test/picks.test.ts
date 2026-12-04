import { expect, test } from "bun:test";
import { buildOpportunities } from "../src/opportunities";
import { brandPick, nameKey, parseReadings, type Reading, readAnswers, tallyPicks } from "../src/picks";
import { buildPlan } from "../src/plan";
import { buildReport } from "../src/report";
import { createRunService } from "../src/runs";
import { fakeProvider, freshStore, recordLog, seed, src } from "./helpers";

const READER = "You are reading answers that AI assistants gave";

function passages(prompt: string): { n: number; question: string; text: string }[] {
	const found: { n: number; question: string; text: string }[] = [];
	for (const line of prompt.split("\n")) {
		const head = /^(\d+)\. Asked: (.*)$/.exec(line);
		if (head) found.push({ n: Number(head[1]), question: head[2] ?? "", text: "" });
		else if (line.startsWith("> ") && found.length > 0) (found.at(-1) as { text: string }).text += line.slice(2);
	}
	return found;
}

const reading = (decide: (question: string, text: string) => Reading) => (prompt: string) =>
	JSON.stringify(passages(prompt).map((passage) => ({ n: passage.n, ...decide(passage.question, passage.text) })));

test("names are compared without case, punctuation, a web address ending or a note in brackets", () => {
	expect(nameKey("1-Grid")).toBe(nameKey("1grid"));
	expect(nameKey("Wix.com")).toBe(nameKey("Wix"));
	expect(nameKey("Afrihost (hosting)")).toBe(nameKey("afrihost.co.za"));
	expect(nameKey("Brave Digital")).not.toBe(nameKey("Brave"));
});

test("a reply is read into an ordered list of names and a reason", () => {
	const read = parseReadings(
		'Here you go: [{"n":1,"picks":["HubSpot","Hubspot","Attio"],"why":"It costs more."},{"n":2,"picks":[],"why":null},{"n":9,"picks":["x"]},{"n":3}]',
		3,
	);
	expect(read).toEqual(
		new Map([
			[1, { picks: ["HubSpot", "Attio"], why: "It costs more." }],
			[2, { picks: [], why: null }],
		]),
	);
});

test("a reply cut off part way keeps the entries that finished", () => {
	const read = parseReadings('[{"n":1,"picks":["HubSpot"],"why":null},{"n":2,"picks":["Att', 2);
	expect([...read.keys()]).toEqual([1]);
});

test("the brand's place is found by its name, another name for it or its website", () => {
	expect(brandPick(["HubSpot", "pipedrive.com"], ["Pipedrive", "pipedrive.com"])).toBe(2);
	expect(brandPick(["HubSpot"], ["Pipedrive"])).toBeNull();
});

test("recommended names are counted per answer, with tracked names kept apart from new ones", () => {
	const answer = (picks: string[], domains: string[] = []) => ({
		picks,
		citations: domains.map((domain) => ({ domain })),
		sources: [],
	});
	const tally = tallyPicks(
		[
			answer(["Afrihost", "HubSpot"], ["afrihost.com"]),
			answer(["afrihost.com", "Pipedrive"], ["afrihost.com", "g2.com"]),
			answer(["Hub Spot"]),
			{ picks: null, citations: [], sources: [] },
		],
		{ name: "Pipedrive", aliases: [], domains: ["pipedrive.com"] },
		[{ name: "HubSpot", aliases: [], domains: ["hubspot.com"] }],
	);
	expect(tally).toEqual([
		{ name: "Afrihost", answers: 2, first: 2, kind: "other", domain: "afrihost.com" },
		{ name: "HubSpot", answers: 2, first: 1, kind: "competitor", domain: "hubspot.com" },
		{ name: "Pipedrive", answers: 1, first: 0, kind: "brand", domain: "pipedrive.com" },
	]);
});

test("answers are read in small batches and a batch that comes back empty is asked for once more", async () => {
	let asked = 0;
	const reader = fakeProvider("claude-cli", (prompt) => {
		asked += 1;
		if (asked === 1) return "Sorry, I cannot help with that.";
		return reading(() => ({ picks: ["HubSpot"], why: null }))(prompt);
	});
	const answers = Array.from({ length: 11 }, (_, index) => ({ id: `a${index}`, text: "HubSpot.", question: "q" }));
	const read = await readAnswers(reader.provider, "Pipedrive", answers);
	expect(read.size).toBe(11);
	expect(reader.calls.length).toBe(3);
	expect(Math.max(...reader.calls.map((prompt) => passages(prompt).length))).toBe(8);
});

test("a reader that fails is logged and leaves the answers unread", async () => {
	const { log, entries } = recordLog();
	const reader = fakeProvider("claude-cli", () => "rate_limited");
	const read = await readAnswers(reader.provider, "Pipedrive", [{ id: "a", text: "x" }], { log });
	expect(read.size).toBe(0);
	expect(entries.length).toBe(1);
});

async function world(
	answers: Record<string, string>,
	decide: (question: string, text: string) => Reading,
	prompts = Object.keys(answers),
) {
	const store = freshStore();
	const project = seed(store, prompts);
	const engine = fakeProvider("claude-cli", (prompt) => {
		if (prompt.startsWith(READER)) return reading(decide)(prompt);
		return {
			text: answers[prompt] ?? "",
			citations: prompt.includes("cited") ? [src("https://pipedrive.com/pricing")] : [src("https://g2.com/crm")],
		};
	});
	const runs = createRunService({ store, providers: () => [engine.provider], picks: true });
	const run = await runs.wait((await runs.start(project.id)).id);
	return { store, project, run };
}

const WORLD = {
	"won?": "Pipedrive is the one to choose, then HubSpot.",
	"named?": "HubSpot is the pick. Pipedrive is dearer.",
	"cited?": "HubSpot or Zoho.",
	"running?": "Zoho, then HubSpot.",
	"open?": "It depends on your team. Compare a few options.",
};
const DECIDE = (question: string): Reading =>
	({
		"won?": { picks: ["Pipedrive", "HubSpot"], why: null },
		"named?": { picks: ["HubSpot"], why: "It costs more than the others." },
		"cited?": { picks: ["HubSpot", "Zoho"], why: null },
		"running?": { picks: ["Zoho", "HubSpot"], why: null },
		"open?": { picks: [], why: null },
	})[question] ?? { picks: [], why: null };

test("a run stores who each answer recommends and where the brand comes", async () => {
	const { store, run } = await world(WORLD, DECIDE);
	const byText = new Map(store.answers.listByRun(run.id).map((answer) => [answer.text, answer]));
	const won = byText.get(WORLD["won?"]);
	expect(won?.picks).toEqual(["Pipedrive", "HubSpot"]);
	expect(won?.brandPick).toBe(1);
	expect(won?.recommended).toBe(true);
	const named = byText.get(WORLD["named?"]);
	expect(named?.brandPick).toBeNull();
	expect(named?.recommended).toBe(false);
	expect(named?.pickReason).toBe("It costs more than the others.");
	expect(byText.get(WORLD["open?"])?.picks).toEqual([]);
	expect(byText.get(WORLD["open?"])?.recommended).toBeNull();
});

test("a run without the reading step leaves answers unread", async () => {
	const store = freshStore();
	const project = seed(store, ["q"]);
	const engine = fakeProvider("claude-cli", () => "HubSpot.");
	const runs = createRunService({ store, providers: () => [engine.provider] });
	const run = await runs.wait((await runs.start(project.id)).id);
	expect(store.answers.listByRun(run.id)[0]?.picks).toBeNull();
	expect((await buildOpportunities(store, project.id)).lost).toEqual([]);
});

test("the report counts recommendations, first places and the share of all recommendations", async () => {
	const { store, project } = await world(WORLD, DECIDE);
	const report = await buildReport(store, project.id);
	expect(report.overall.picks).toEqual({ read: 5, picked: 1, first: 1, total: 7, share: 1 / 7, position: 1 });
	expect(report.recommended).toEqual([
		{ name: "HubSpot", answers: 4, first: 2, kind: "competitor", domain: "hubspot.com" },
		{ name: "Zoho", answers: 2, first: 1, kind: "other", domain: null },
		{ name: "Pipedrive", answers: 1, first: 1, kind: "brand", domain: "pipedrive.com" },
	]);
	expect(report.competitors.find((entry) => entry.name === "HubSpot")?.picked).toBe(4);
	expect(report.competitors.find((entry) => entry.name === "Attio")?.picked).toBe(0);
});

test("every question the brand is not recommended for gets exactly one reason", async () => {
	const { store, project } = await world(WORLD, DECIDE);
	const found = await buildOpportunities(store, project.id);
	expect(Object.fromEntries(found.lost.map((item) => [item.question, item.reason]))).toEqual({
		"named?": "named",
		"cited?": "cited",
		"running?": "running",
		"open?": "open",
	});
	expect(found.lost.find((item) => item.reason === "named")?.why).toBe("It costs more than the others.");
	expect(found.lost.find((item) => item.reason === "running")?.picked).toEqual(["Zoho", "HubSpot"]);
	expect(found.reasons.map((entry) => entry.questions)).toEqual([1, 1, 1, 1]);
});

test("the plan gives a step to each reason and puts the biggest one first", async () => {
	const { store, project } = await world(
		{ ...WORLD, "running too?": "Zoho.", "running three?": "Zoho." },
		(question) => (question.startsWith("running") ? { picks: ["Zoho"], why: null } : DECIDE(question)),
	);
	const plan = await buildPlan(store, project.id);
	expect(plan.steps.map((step) => step.id)).toEqual(["sources", "cited", "named", "questions"]);
	const byId = new Map(plan.steps.map((step) => [step.id, step]));
	expect(byId.get("sources")?.severity).toBe("high");
	expect(byId.get("sources")?.why).toContain("For 3 questions");
	expect(byId.get("named")?.severity).toBe("medium");
	expect(byId.get("named")?.evidence).toEqual(["named? Reason given: It costs more than the others."]);
	expect(byId.get("questions")?.evidence).toEqual(["open?"]);
});
