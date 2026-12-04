import { expect, test } from "bun:test";
import { compareRuns } from "../src/compare";
import { listFixes, logFix, removeFix } from "../src/fix-log";
import { buildPlan, setStepDone } from "../src/plan";
import { createRunService } from "../src/runs";
import { fakeProvider, freshStore, seed } from "./helpers";
import { mcp } from "./mcp-helpers";

const pause = () => new Promise((resolve) => setTimeout(resolve, 6));

async function world() {
	const store = freshStore();
	const project = seed(store, ["gained?", "lost?", "same?"]);
	let second = false;
	const engine = fakeProvider("claude-cli", (prompt) => {
		const named = prompt === "gained?" ? second : prompt === "lost?" ? !second : true;
		return named ? "Pipedrive is the pick." : "HubSpot is the pick.";
	});
	const runs = createRunService({ store, providers: () => [engine.provider] });
	const first = await runs.wait((await runs.start(project.id)).id);
	await pause();
	const between = Date.now();
	await pause();
	second = true;
	store.prompts.add(project.id, ["new?"]);
	const latest = await runs.wait((await runs.start(project.id)).id);
	return { store, project, runs, first, latest, between };
}

test("two runs are compared on the questions both asked, with what was gained and lost", async () => {
	const { store, project, first, latest } = await world();
	const compared = await compareRuns(store, project.id);
	expect(compared?.from.runId).toBe(first.id);
	expect(compared?.to.runId).toBe(latest.id);
	expect(compared?.shared).toBe(3);
	expect(compared?.from).toMatchObject({ answers: 3, named: 2 });
	expect(compared?.to).toMatchObject({ answers: 3, named: 2 });
	expect(compared?.questions.map((question) => [question.question, question.change])).toEqual([
		["gained?", "gained"],
		["lost?", "lost"],
		["new?", "new"],
		["same?", "same"],
	]);
	expect(compared?.counts).toMatchObject({ gained: 1, lost: 1, same: 1, new: 1, dropped: 0 });
});

test("runs can be chosen by id in either order, and one run alone cannot be compared", async () => {
	const { store, project, first, latest } = await world();
	const swapped = await compareRuns(store, project.id, { from: latest.id, to: first.id });
	expect(swapped?.from.runId).toBe(first.id);
	expect(swapped?.to.runId).toBe(latest.id);
	expect(await compareRuns(store, project.id, { from: first.id, to: first.id })).toBeNull();
	expect(await compareRuns(store, project.id, { from: "nope" })).toBeNull();

	const lone = freshStore();
	const solo = seed(lone, ["q"]);
	const engine = fakeProvider("claude-cli", () => "HubSpot.");
	const runs = createRunService({ store: lone, providers: () => [engine.provider] });
	await runs.wait((await runs.start(solo.id)).id);
	expect(await compareRuns(lone, solo.id)).toBeNull();
});

test("fixes are logged with a date, listed newest first, and shown between the runs they fall between", async () => {
	const { store, project, between } = await world();
	await logFix(store, project.id, { text: "  Rewrote the   pricing page  ", at: between });
	await logFix(store, project.id, { text: "Before both runs", at: between - 86_400_000 });
	expect(await logFix(store, project.id, { text: "   " })).toBeNull();
	const fixes = await listFixes(store, project.id);
	expect(fixes.map((fix) => fix.text)).toEqual(["Rewrote the pricing page", "Before both runs"]);
	expect((await compareRuns(store, project.id))?.fixes.map((fix) => fix.text)).toEqual(["Rewrote the pricing page"]);
	await removeFix(store, project.id, fixes[0]?.id ?? "");
	expect((await listFixes(store, project.id)).map((fix) => fix.text)).toEqual(["Before both runs"]);
});

test("marking a plan step done logs a fix once, and undoing it takes the entry away", async () => {
	const { store, project } = await world();
	const [step] = (await buildPlan(store, project.id)).steps;
	expect(step).toBeDefined();
	await setStepDone(store, project.id, step?.id ?? "", true);
	await setStepDone(store, project.id, step?.id ?? "", true);
	const logged = await listFixes(store, project.id);
	expect(logged.length).toBe(1);
	expect(logged[0]).toMatchObject({ text: `Plan step done: ${step?.title}`, step: step?.id });
	await setStepDone(store, project.id, step?.id ?? "", false);
	expect(await listFixes(store, project.id)).toEqual([]);
});

test("get_run_comparison and log_fix tell an agent what moved and what was shipped", async () => {
	let second = false;
	const { call, finishRun } = await mcp({
		prompts: ["gained?", "same?"],
		answer: (question) => (question === "gained?" && !second ? "HubSpot is the pick." : "Pipedrive is the pick."),
	});
	await finishRun();
	expect((await call("get_run_comparison")).text).toMatch(/needs two finished runs/);
	await pause();
	const logged = await call("log_fix", { text: "Rewrote the pricing page" });
	expect(logged.isError).toBe(false);
	expect(logged.text).toContain("1 fix on record");
	await pause();
	second = true;
	await finishRun();
	const out = await call("get_run_comparison");
	expect(out.isError).toBe(false);
	expect(out.text).toContain("on the 2 questions both asked");
	expect(out.text).toContain("Named in: 1 of 2 answers before, 2 of 2 answers after");
	expect(out.text).toContain("1 gained, 0 lost");
	expect(out.text).toContain("Fixes logged between the two runs");
	expect(out.text).toContain("Rewrote the pricing page");
	expect(out.text).toContain("[gained] gained?: 0 of 1 then 1 of 1");
	expect((await call("log_fix", { text: "x", date: "2026-13-45" })).isError).toBe(true);
});
