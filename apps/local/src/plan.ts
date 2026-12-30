import type { LostQuestion, LostReason, PlanStepView, PlanView } from "./api-types";
import { forgetFixes, logFix, unlogStep } from "./fix-log";
import { buildOpportunities } from "./opportunities";
import { buildReport, promptStats } from "./report";
import type { Project, Store } from "./store/types";

type Step = Omit<PlanStepView, "done">;

const MAX_ITEMS = 5;
const unique = (values: string[]) => [...new Set(values)];
const engines = (count: number) => (count === 1 ? "1 engine" : `${count} engines`);
const link = (domain: string) => ({ label: domain, url: `https://${domain}` });
const ended = (text: string) => (/[.?!]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
const doneKey = (projectId: string) => `plan.done.${projectId}`;

async function doneSteps(store: Store, projectId: string): Promise<string[]> {
	try {
		const parsed: unknown = JSON.parse((await store.settings.get(doneKey(projectId))) ?? "[]");
		return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
	} catch {
		return [];
	}
}

export async function setStepDone(store: Store, projectId: string, stepId: string, done: boolean): Promise<void> {
	const before = await doneSteps(store, projectId);
	const current = before.filter((id) => id !== stepId);
	await store.settings.set(doneKey(projectId), JSON.stringify(done ? [...current, stepId] : current));
	if (done && !before.includes(stepId)) {
		const step = (await buildSteps(store, projectId)).find((candidate) => candidate.id === stepId);
		await logFix(store, projectId, { text: `Plan step done: ${step?.title ?? stepId}`, step: stepId });
	} else if (!done) await unlogStep(store, projectId, stepId);
}

export async function forgetPlan(store: Store, projectId: string): Promise<void> {
	await store.settings.remove(doneKey(projectId));
	await forgetFixes(store, projectId);
}

type Found = Awaited<ReturnType<typeof buildOpportunities>>;

async function runSteps(store: Store, project: Project, runId: string, found: Found): Promise<Step[]> {
	const projectId = project.id;
	const name = project.name;
	const report = await buildReport(store, projectId, { runId });
	const { metrics } = report.overall;
	const checks = report.brand;
	const steps: Step[] = [];

	const strangers = checks.filter((check) => check.knows === "no");
	if (strangers.length > 0)
		steps.push({
			id: "unknown",
			severity: "high",
			title: `Make sure AI can find out what ${name} is`,
			why: `Asked about ${name} by name, ${strangers.map((check) => check.engine).join(" and ")} could not identify it. An engine that does not know a company cannot recommend it.`,
			how: [
				"Create or complete your company profile on LinkedIn, Crunchbase, G2 and Clutch, with the same one-line description on each.",
				"Make the first sentence of your home page and About page say plainly what you do and who it is for.",
				"Run again in a few days and check this step's engines now know you.",
			],
			evidence: [],
			links: [],
			ask: `Write a one-sentence description of ${name} that I can use on every profile, and a short About page that states what we do, who it is for and where we are based.`,
			page: null,
		});

	const wrong = report.brandAnswers.flatMap((check) => check.wrong);
	if (wrong.length > 0) {
		const stated = unique(wrong.map((fact) => `AI said: ${fact.claim} Your site says: ${fact.site}`)).slice(
			0,
			MAX_ITEMS,
		);
		steps.push({
			id: "wrong",
			severity: "high",
			title: "Correct the facts AI gets wrong about you",
			why: `Asked about ${name} by name, the engines stated facts that disagree with your own website. A buyer who is told the wrong price or the wrong place may never get in touch.`,
			how: [
				"Open each page listed below. It is where an engine most likely took the wrong fact from.",
				"If the page is yours, correct it. If it belongs to someone else, ask them to update it, or claim the profile and fix it yourself.",
				"State the right fact in plain text on your own site, on the page a buyer would look for it.",
				"Run again in a few days and check the fact now comes back right.",
			],
			evidence: stated,
			links: unique(wrong.map((fact) => fact.source).filter((source): source is string => source !== null))
				.slice(0, MAX_ITEMS)
				.map((url) => ({ label: url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), url })),
			ask: `AI engines said these things about ${name} that disagree with our website: ${stated.join("; ")}. For each one, tell me where the wrong fact comes from and exactly what to change.`,
			page: null,
		});
	}

	const concerns = unique(checks.flatMap((check) => check.concerns));
	if (concerns.length > 0)
		steps.push({
			id: "facts",
			severity: "high",
			title: "Fix the facts AI is unsure about",
			why: "These doubts came up when the engines were asked about you by name. An engine that is unsure about a company describes it with warnings, or leaves it out.",
			how: [
				"For each doubt listed, decide what is true.",
				"State it clearly on your own site, then correct every profile or listing that says something different.",
				"Where a claim is only your word, add proof AI can read: a case study page, a named customer quote, or a link to the award or partner listing.",
			],
			evidence: concerns,
			links: unique(checks.flatMap((check) => check.sources))
				.slice(0, MAX_ITEMS)
				.map(link),
			ask: `AI engines raised these doubts about ${name}: ${concerns.join("; ")}. For each one, tell me what to change and where, in order of importance.`,
			page: null,
		});

	const sites = found.sites.slice(0, MAX_ITEMS);
	const lost = (reason: LostReason) => found.lost.filter((question) => question.reason === reason);
	const weight = (reason: LostReason): Step["severity"] => (found.reasons[0]?.reason === reason ? "high" : "medium");
	const forQuestions = (total: number) => (total === 1 ? "For 1 question" : `For ${total} questions`);
	const citedFor = (questions: LostQuestion[]) =>
		unique(questions.flatMap((question) => question.pages.map((page) => page.url)))
			.slice(0, MAX_ITEMS)
			.map((url) => ({ label: url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), url }));
	const reasonSteps: Record<LostReason, (questions: LostQuestion[]) => Step> = {
		open: (questions) => ({
			id: "questions",
			severity: weight("open"),
			title: "Publish the clearest answer to the questions nobody has won",
			why: `${forQuestions(questions.length)} the engines recommended no business at all. The first clear, direct answer they can quote is the one most likely to be named.`,
			how: [
				"Give each question its own page, or its own section with the question as the heading.",
				"Answer it in the first two sentences, then add the detail: who it is for, what it costs, how you compare.",
				"Link the page from your home page and include it in your sitemap.",
				"Open Answers to read what the engines said, and cover what they covered.",
			],
			evidence: questions.slice(0, MAX_ITEMS).map((question) => question.question),
			links: [],
			ask: `Write an outline for a page on ${project.domains[0] ?? "my site"} that directly answers this buyer question and would make an AI engine name ${name}: "${questions[0]?.question}"`,
			page: "answers",
		}),
		running: (questions) => ({
			id: "sources",
			severity: weight("running"),
			title: "Get onto the pages AI builds these answers from",
			why: `${forQuestions(questions.length)} the engines recommended other businesses and never named or cited ${name}. They choose from the pages they read, so the way in is to be on those pages.`,
			how: [
				"Open Answers, find each question below and look at the pages the engines linked to.",
				"If a page is a list or directory, ask to be added. If it is an article, offer the author a short, factual paragraph about what you do.",
				"Publish your own page that answers the question directly, so there is something of yours to link to.",
				"Start with the site cited most.",
			],
			evidence: questions
				.slice(0, MAX_ITEMS)
				.map(
					(question) =>
						`${ended(question.question)} Recommended instead: ${question.picked.slice(0, 4).join(", ") || "others"}.`,
				),
			links: citedFor(questions).length > 0 ? citedFor(questions) : sites.map((site) => link(site.domain)),
			ask: sites[0]
				? `Draft a short, polite message asking the editor of ${sites[0].domain} to include ${name} where they cover our category. Keep it factual.`
				: null,
			page: "sources",
		}),
		cited: (questions) => ({
			id: "cited",
			severity: weight("cited"),
			title: "Rework the pages AI reads without recommending you",
			why: `${forQuestions(questions.length)} an engine used your website as a source and then recommended someone else. Your page is being read, but it is not making the case for you.`,
			how: [
				"Open Answers, find each question below and see which of your pages was linked.",
				"Make that page say plainly who you are for, what you cost and why someone would choose you, near the top.",
				"Add what the recommended businesses show and you do not: prices, comparisons, named customers.",
				"Run again in a few days and check you are now one of the choices.",
			],
			evidence: questions
				.slice(0, MAX_ITEMS)
				.map(
					(question) =>
						`${ended(question.question)} Recommended instead: ${question.picked.slice(0, 4).join(", ") || "others"}.`,
				),
			links: [],
			ask: `AI engines read ${project.domains[0] ?? "our website"} for this question and still recommended others: "${questions[0]?.question}". Tell me what the page needs so that ${name} is offered as a choice.`,
			page: "answers",
		}),
		named: (questions) => {
			const given = questions.filter((question) => question.why);
			return {
				id: "named",
				severity: weight("named"),
				title: "Answer the reasons AI gives for not picking you",
				why: `${forQuestions(questions.length)} an engine named ${name} and then recommended someone else. The reasons below are the engines' own.`,
				how: [
					"Read each reason below.",
					"If it is wrong, state the correct fact on your site and on the profiles the engine reads.",
					"If it is fair, either fix it or say clearly who you are the better choice for.",
					"Run again in a few days and check you are now one of the choices.",
				],
				evidence: (given.length ? given : questions)
					.slice(0, MAX_ITEMS)
					.map((question) =>
						question.why ? `${ended(question.question)} Reason given: ${question.why}` : question.question,
					),
				links: [],
				ask: `AI engines named ${name} but recommended others. ${given
					.slice(0, MAX_ITEMS)
					.map((question) => `For "${question.question}" the reason was: ${question.why}`)
					.join(" ")} Tell me what to change for each one, in order of importance.`,
				page: "answers",
			};
		},
	};
	for (const { reason } of found.reasons) steps.push(reasonSteps[reason](lost(reason)));

	if (found.lost.length === 0) {
		const unnamed = (await promptStats(store, projectId))
			.filter((stat) => stat.active && stat.latest === 0)
			.map((stat) => stat.text);
		if (unnamed.length > 0) {
			const leader = report.competitors.find((competitor) => !competitor.isBrand && competitor.mentionRate > 0);
			steps.push({
				id: "questions",
				severity: metrics.mentionRate < 0.25 ? "high" : "medium",
				title: "Publish a direct answer to each question you are missing from",
				why: `No engine named ${name} for ${unnamed.length === 1 ? "this question" : `these ${unnamed.length} questions`}${leader ? `, while ${leader.name} was named most overall` : ""}. Engines quote pages that answer the question directly.`,
				how: [
					"Give each question its own page, or its own section with the question as the heading.",
					"Answer it in the first two sentences, then add the detail: who it is for, what it costs, how you compare.",
					"Link the page from your home page and include it in your sitemap.",
					"Open Answers to read what the engines said, and cover what they covered.",
				],
				evidence: unnamed.slice(0, MAX_ITEMS),
				links: [],
				ask: `Write an outline for a page on ${project.domains[0] ?? "my site"} that directly answers this buyer question and would make an AI engine name ${name}: "${unnamed[0]}"`,
				page: "answers",
			});
		}
	}

	const blind = checks.filter((check) => check.knows !== "no" && check.sources.length > 0 && !check.ownSiteUsed);
	if (blind.length > 0)
		steps.push({
			id: "profiles",
			severity: "medium",
			title: "Check the profiles AI uses to describe you",
			why: `${engines(blind.length)} described ${name} from these sites without using your own. What they say is what AI repeats about you.`,
			how: [
				"Open each one and check the description, team size, location and services are right and match each other.",
				"Claim any profile you do not control, and fill in the empty fields.",
				"Put the same facts on your own About page so engines can cite you directly.",
			],
			evidence: [],
			links: unique(blind.flatMap((check) => check.sources))
				.slice(0, 8)
				.map(link),
			ask: null,
			page: null,
		});

	if (lost("running").length === 0 && metrics.answers > 0 && metrics.mentionRate < 0.5 && sites.length > 0)
		steps.push({
			id: "sources",
			severity: "medium",
			title: "Get mentioned on the sites these answers rely on",
			why: "The engines cited these sites most when answering your tracked questions, and none of them mentions you. Being named there is the most direct way into the answers.",
			how: [
				"Open each site and find the page that covers your category.",
				"If it is a list or directory, ask to be added. If it is an article, offer the author a short, factual paragraph about what you do.",
				"Start with the site cited most.",
			],
			evidence: [],
			links: sites.map((site) => link(site.domain)),
			ask: `Draft a short, polite message asking the editor of ${sites[0]?.domain} to include ${name} where they cover our category. Keep it factual.`,
			page: "sources",
		});

	const confused = unique(checks.flatMap((check) => check.confusedWith));
	if (confused.length > 0)
		steps.push({
			id: "identity",
			severity: "low",
			title: `Help AI tell ${name} apart from similar names`,
			why: "The engines warned that these names could be confused with yours. That makes them less sure which company a source is about.",
			how: [
				"Use one exact company name everywhere, including the legal suffix if you use one.",
				"Add Organization structured data to your home page with sameAs links to your LinkedIn, Crunchbase and other official profiles.",
				"Say where you are based and what you do in the first line of each profile.",
			],
			evidence: confused,
			links: [],
			ask: `Write Organization JSON-LD for ${name} at ${project.domains[0] ?? "our website"} with sameAs links, and tell me where to put it.`,
			page: null,
		});

	return steps;
}

const BRIEF_HOW = (tab: string) => [
	`Open the Audit page${tab} and copy the fix brief.`,
	"Paste it into Claude Code or Codex inside your website's code, and review the changes it makes.",
];
const count = (fixes: unknown[]) => (fixes.length === 1 ? "the problem" : `the ${fixes.length} problems`);
const worst = (fixes: { severity: string }[]): Step["severity"] =>
	fixes.some((fix) => fix.severity === "high") ? "high" : "low";

async function buildSteps(store: Store, projectId: string): Promise<Step[]> {
	const project = await store.projects.get(projectId);
	if (!project) return [];
	const finished = (await store.runs.list(projectId, 10)).find((run) => run.status !== "running");
	const found = await buildOpportunities(store, projectId);
	const steps: Step[] = finished ? await runSteps(store, project, finished.id, found) : [];
	const forAi = found.fixes.filter((fix) => fix.areas.includes("ai"));
	const forSearch = found.fixes.filter((fix) => !fix.areas.includes("ai"));

	if (forAi.length > 0)
		steps.push({
			id: "website",
			severity: worst(forAi),
			title: `Fix ${count(forAi)} the audit found on your site`,
			why: "These stop AI crawlers reading or quoting your pages.",
			how: BRIEF_HOW(""),
			evidence: forAi.map((fix) => fix.title).slice(0, MAX_ITEMS),
			links: [],
			ask: null,
			page: "audit",
		});

	if (forSearch.length > 0)
		steps.push({
			id: "search",
			severity: worst(forSearch),
			title: `Fix ${count(forSearch)} that ${forSearch.length === 1 ? "stops" : "stop"} search engines finding your pages`,
			why: "AI answers are built from pages that search engines have already found. A page Google or Bing cannot index cannot be recommended.",
			how: BRIEF_HOW(", choose Search,"),
			evidence: forSearch.map((fix) => fix.title).slice(0, MAX_ITEMS),
			links: [],
			ask: null,
			page: "audit",
		});

	return steps;
}

export async function buildPlan(store: Store, projectId: string): Promise<PlanView> {
	const done = new Set(await doneSteps(store, projectId));
	const steps = (await buildSteps(store, projectId)).map((step) => ({ ...step, done: done.has(step.id) }));
	const plan = { steps, done: steps.filter((step) => step.done).length };
	return store.planGate ? store.planGate(plan) : plan;
}
