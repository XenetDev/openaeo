import { expect, test } from "bun:test";
import { addChecks } from "@openaeo/engine";
import { brandQuestion } from "../src/brand-check";
import { buildPlan, setStepDone } from "../src/plan";
import { createRunService } from "../src/runs";
import { fakeProvider, freshStore, seed, src } from "./helpers";

function world(analysis: unknown[], answer = "HubSpot is best.") {
	const store = freshStore();
	const project = seed(store, ["best crm?", "cheapest crm?"]);
	const engine = fakeProvider("claude-cli", (prompt) => {
		if (prompt.includes("You are checking what AI assistants know")) return JSON.stringify(analysis);
		if (prompt === brandQuestion(store.projects.get(project.id) as never))
			return {
				text: "Pipedrive is a CRM with 200 staff, though one source says 7.",
				citations: [src("https://g2.com/p")],
			};
		return { text: answer, citations: [src("https://capterra.com/crm"), src("https://capterra.com/b")] };
	});
	const runs = createRunService({ store, providers: () => [engine.provider], brandCheck: true });
	return { store, project, runs };
}

test("a brand that is not named gets a plan built from its own results", async () => {
	const { store, project, runs } = world([
		{ n: 1, knows: "yes", summary: "A CRM.", confusedWith: ["Pipefy"], concerns: ["Staff numbers conflict."] },
	]);
	await runs.wait((await runs.start(project.id)).id);
	const plan = await buildPlan(store, project.id);
	expect(plan.steps.map((step) => step.id)).toEqual(["facts", "questions", "profiles", "sources", "identity"]);
	expect(plan.done).toBe(0);

	const byId = new Map(plan.steps.map((step) => [step.id, step]));
	expect(byId.get("facts")?.evidence).toEqual(["Staff numbers conflict."]);
	expect(byId.get("questions")?.evidence).toEqual(["best crm?", "cheapest crm?"]);
	expect(byId.get("questions")?.ask).toContain("best crm?");
	expect(byId.get("profiles")?.links).toEqual([{ label: "g2.com", url: "https://g2.com" }]);
	expect(byId.get("sources")?.links).toEqual([{ label: "capterra.com", url: "https://capterra.com" }]);
	expect(byId.get("identity")?.evidence).toEqual(["Pipefy"]);
	for (const step of plan.steps) {
		expect(step.how.length).toBeGreaterThan(0);
		expect(step.why).not.toBe("");
	}
});

test("steps can be marked done and undone, and that survives rebuilding the plan", async () => {
	const { store, project, runs } = world([{ n: 1, knows: "yes", summary: "A CRM.", confusedWith: [], concerns: [] }]);
	await runs.wait((await runs.start(project.id)).id);
	await setStepDone(store, project.id, "questions", true);
	await setStepDone(store, project.id, "questions", true);
	const plan = await buildPlan(store, project.id);
	expect(plan.steps.find((step) => step.id === "questions")?.done).toBe(true);
	expect(plan.done).toBe(1);
	await setStepDone(store, project.id, "questions", false);
	expect((await buildPlan(store, project.id)).done).toBe(0);
});

test("an engine that does not know the brand comes first, and audit findings become a step", async () => {
	const { store, project, runs } = world([{ n: 1, knows: "no", summary: null, confusedWith: [], concerns: [] }]);
	await runs.wait((await runs.start(project.id)).id);
	const audit = store.audits.create(project.id, "https://pipedrive.com", true);
	store.audits.finish(audit.id, "done", {
		origin: "https://pipedrive.com",
		startedAt: Date.now(),
		pages: [{ url: "https://pipedrive.com/", status: 200, words: 500 }],
		findings: [
			{
				checkId: "no-structured-data",
				severity: "medium",
				url: "https://pipedrive.com/",
				title: "No structured data",
				evidence: "",
				fix: "",
			},
		],
		score: 80,
		scores: { ai: 80, search: 80 },
		skipped: [],
	});
	const ids = (await buildPlan(store, project.id)).steps.map((step) => step.id);
	expect(ids[0]).toBe("unknown");
	expect(ids).toContain("website");
});

test("a brand that is named everywhere, and a brand with no run, have nothing to do", async () => {
	const { store, project, runs } = world(
		[{ n: 1, knows: "yes", summary: "A CRM.", confusedWith: [], concerns: [] }],
		"Pipedrive is best.",
	);
	await runs.wait((await runs.start(project.id)).id);
	expect((await buildPlan(store, project.id)).steps.map((step) => step.id)).toEqual(["profiles"]);
	expect(await buildPlan(store, seed(freshStore()).id)).toEqual({ steps: [], done: 0 });
});

test("a brand with an audit and no run still gets its website steps, split into AI and Search", async () => {
	const store = freshStore();
	const project = seed(store, ["best crm?"]);
	const finding = (checkId: string, severity: "high" | "medium" | "low", title: string) => ({
		checkId,
		severity,
		url: "https://pipedrive.com/",
		title,
		evidence: "",
		fix: "",
	});
	addChecks({ "host-check": { areas: ["search"] }, "host-check-two": { areas: ["search"] } });
	const audit = store.audits.create(project.id, "https://pipedrive.com", true);
	store.audits.finish(audit.id, "done", {
		origin: "https://pipedrive.com",
		startedAt: Date.now(),
		pages: [{ url: "https://pipedrive.com/", status: 200, words: 500 }],
		findings: [
			finding("no-structured-data", "medium", "No structured data"),
			finding("host-check", "high", "A host's own check"),
			finding("host-check-two", "low", "Another of the host's checks"),
		],
		score: 85,
		scores: { ai: 85, search: 60 },
		skipped: [],
	});
	const plan = await buildPlan(store, project.id);
	expect(plan.steps.map((step) => [step.id, step.severity, step.page])).toEqual([
		["website", "low", "audit"],
		["search", "high", "audit"],
	]);
	expect(plan.steps[0]?.evidence).toEqual(["No structured data"]);
	expect(plan.steps[1]?.title).toBe("Fix the 2 problems that stop search engines finding your pages");
	expect(plan.steps[1]?.how[0]).toContain("choose Search");
	expect(store.audits.get(audit.id)?.scores).toEqual({ ai: 85, search: 60 });
});

test("facts that disagree with the website become the first thing to correct", async () => {
	const { store, project, runs } = world([
		{ n: 1, knows: "yes", summary: "A CRM.", confusedWith: [], concerns: [] },
		{
			n: 2,
			knows: "yes",
			summary: "A CRM.",
			confusedWith: [],
			concerns: [],
			wrong: [
				{
					claim: "Plans start at $12 a month.",
					site: "Plans start at R249 a month.",
					source: "https://www.old.example/pricing/",
				},
				{ claim: "It is based in Mexico.", site: "It is based in Cape Town.", source: null },
			],
		},
	]);
	await runs.wait((await runs.start(project.id)).id);
	const plan = await buildPlan(store, project.id);
	expect(plan.steps[0]?.id).toBe("wrong");
	const step = plan.steps[0];
	expect(step?.severity).toBe("high");
	expect(step?.evidence).toEqual([
		"AI said: Plans start at $12 a month. Your site says: Plans start at R249 a month.",
		"AI said: It is based in Mexico. Your site says: It is based in Cape Town.",
	]);
	expect(step?.links).toEqual([{ label: "old.example/pricing", url: "https://www.old.example/pricing/" }]);
	expect(step?.ask).toContain("Plans start at $12 a month.");
});

test("a host's gate on the store shapes the plan every reader gets", async () => {
	const { store, project, runs } = world([{ n: 1, knows: "yes", summary: "A CRM.", confusedWith: [], concerns: [] }]);
	await runs.wait((await runs.start(project.id)).id);
	const open = await buildPlan(store, project.id);
	const gated = {
		...store,
		planGate: (plan: Awaited<ReturnType<typeof buildPlan>>) => ({
			...plan,
			steps: plan.steps.map((step, index) => (index === 0 ? step : { ...step, how: [], locked: true })),
		}),
	};
	const plan = await buildPlan(gated, project.id);
	expect(plan.steps.map((step) => step.id)).toEqual(open.steps.map((step) => step.id));
	expect(plan.steps[0]).toEqual(open.steps[0] as never);
	expect(plan.steps.slice(1).every((step) => step.locked && step.how.length === 0)).toBe(true);
});
