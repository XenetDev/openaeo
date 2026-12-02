import { expect, test } from "bun:test";
import { sidebarBadges } from "../web/src/app/sidebar-badges";

const answer = (named: boolean, failed = false) => ({
	errorCode: failed ? "failed" : null,
	brandRank: named ? 2 : null,
});
const question = (active = true) => ({ active });
const empty = {
	plan: { steps: [], done: 0 },
	answers: [],
	prompts: [],
	found: { missed: [] },
	audit: { audit: null, findings: [] },
};

test("a brand with no run, plan or audit shows no badges", () => {
	expect(sidebarBadges(empty)).toEqual({});
});

test("Answers shows how many answers name the brand, and ignores failed ones", () => {
	const none = sidebarBadges({ ...empty, answers: [answer(false), answer(false), answer(true, true)] });
	expect(none.answers).toEqual({ text: "0/2", tone: "danger", title: "Named in 0 of 2 answers in the latest run" });
	const some = sidebarBadges({ ...empty, answers: [answer(true), answer(false), answer(false)] });
	expect(some.answers).toMatchObject({ text: "1/3", tone: "warning" });
	const most = sidebarBadges({ ...empty, answers: [answer(true), answer(true), answer(false), answer(false)] });
	expect(most.answers).toMatchObject({ text: "2/4", tone: "info" });
});

test("Prompts shows how many questions are tracked, quietly, against the plan's limit when there is one", () => {
	const prompts = [question(), question(), question(false)];
	expect(sidebarBadges({ ...empty, prompts }).prompts).toEqual({
		text: "2",
		tone: "neutral",
		title: "2 questions tracked",
	});
	expect(sidebarBadges({ ...empty, prompts }, 25).prompts).toEqual({
		text: "2/25",
		tone: "neutral",
		title: "2 of the 25 questions your plan can track",
	});
	expect(sidebarBadges({ ...empty, prompts }, -1).prompts?.text).toBe("2");
	expect(sidebarBadges({ ...empty, prompts: [question(false)] }, 25).prompts).toBeUndefined();
});

test("Opportunities counts the questions where others are named, always in blue, and shows nothing at zero", () => {
	const missed = [{ question: "a", engines: [], named: [] }];
	expect(sidebarBadges({ ...empty, found: { missed } }).opportunities).toEqual({
		text: "1",
		tone: "info",
		title: "1 question where others are named and you are not",
	});
	expect(sidebarBadges(empty).opportunities).toBeUndefined();
});

test("Audit counts distinct problems once the audit is done, red when any is serious", () => {
	const findings = [
		{ title: "No llms.txt", severity: "medium" as const },
		{ title: "Blocked crawler", severity: "high" as const },
		{ title: "Blocked crawler", severity: "high" as const },
		{ title: "Images have no alt text", severity: "low" as const },
	];
	expect(sidebarBadges({ ...empty, audit: { audit: { status: "done" }, findings } }).audit).toEqual({
		text: "2",
		tone: "danger",
		title: "2 problems found on your site",
	});
	expect(
		sidebarBadges({ ...empty, audit: { audit: { status: "done" }, findings: findings.slice(0, 1) } }).audit?.tone,
	).toBe("warning");
	expect(sidebarBadges({ ...empty, audit: { audit: { status: "running" }, findings } }).audit).toBeUndefined();
	expect(sidebarBadges({ ...empty, audit: { audit: { status: "done" }, findings: [] } }).audit).toBeUndefined();
});

test("Plan keeps its done-over-total badge", () => {
	const steps = [{ done: true }, { done: false }] as never[];
	expect(sidebarBadges({ ...empty, plan: { steps, done: 1 } }).plan).toMatchObject({ text: "1/2", tone: "warning" });
});
