import {
	type EngineId,
	type MatchResult,
	type Metrics,
	metrics,
	sameSite,
	toDomain,
	visibility,
} from "@openaeo/engine";
import type { BrandCheckView, CitedPageView, PickedNameView, PicksView, PromptStatView, SplitView } from "./api-types";
import { citedPages } from "./cited-pages";
import { tallyPicks } from "./picks";
import { guessKind } from "./question-kinds";
import type { Project, Prompt, Run, Store, StoredAnswer } from "./store/types";

export type Sentiment = { score: number | null; positive: number; neutral: number; negative: number };
export type Standing = { recommended: number; mentioned: number };
export type Picks = PicksView;
export type EngineReport = {
	engine: EngineId;
	metrics: Metrics;
	visibility: number;
	sentiment: Sentiment;
	standing: Standing;
	picks: Picks;
	errors: number;
};

export type Report = {
	projectId: string;
	run: Run | null;
	basedOnRunId: string | null;
	overall: { metrics: Metrics; visibility: number; sentiment: Sentiment; standing: Standing; picks: Picks };
	engines: EngineReport[];
	competitors: { name: string; mentionRate: number; averageRank: number | null; isBrand: boolean; picked: number }[];
	recommended: PickedNameView[];
	byKind: SplitView[];
	byWording: SplitView[];
	pages: CitedPageView[];
	topDomains: { domain: string; citations: number; isBrand: boolean }[];
	trend: {
		runId: string;
		startedAt: number;
		visibility: number;
		mentionRate: number;
		citationRate: number;
		averageRank: number | null;
		sentiment: number | null;
		recommendRate: number | null;
	}[];
	problems: { engine: EngineId; message: string; count: number }[];
	brand: BrandCheckView[];
	brandAnswers: BrandCheckView[];
};

export type CitedSite = {
	domain: string;
	citations: number;
	isBrand: boolean;
	engines: EngineId[];
	questions: number;
};

const ok = (answers: StoredAnswer[]) => answers.filter((a) => a.errorCode === null);

const toMatch = (a: StoredAnswer): MatchResult => ({
	mentions: a.mentions,
	brandMentioned: a.brandRank !== null,
	brandRank: a.brandRank,
	brandCited: a.brandCited,
	brandSourced: a.brandSourced,
	citedDomains: [...new Set(a.citations.map((c) => c.domain))],
});

export function sentimentOf(answers: StoredAnswer[]): Sentiment {
	const count = (label: StoredAnswer["sentiment"]) => answers.filter((a) => a.sentiment === label).length;
	const positive = count("positive");
	const neutral = count("neutral");
	const negative = count("negative");
	const labelled = positive + neutral + negative;
	const score = labelled ? Math.round(((positive + neutral / 2) / labelled) * 100) : null;
	return { score, positive, neutral, negative };
}

export function standingOf(answers: StoredAnswer[]): Standing {
	return {
		recommended: answers.filter((a) => a.recommended === true).length,
		mentioned: answers.filter((a) => a.recommended === false).length,
	};
}

export function picksOf(answers: StoredAnswer[]): Picks {
	const read = answers.filter((a) => a.picks !== null);
	const positions = read.flatMap((a) => (a.brandPick === null ? [] : [a.brandPick]));
	const total = read.reduce((sum, a) => sum + (a.picks?.length ?? 0), 0);
	return {
		read: read.length,
		picked: positions.length,
		first: positions.filter((position) => position === 1).length,
		total,
		share: total ? positions.length / total : null,
		position: positions.length ? positions.reduce((sum, position) => sum + position, 0) / positions.length : null,
	};
}

const MAX_PAGES = 100;
const KIND_ORDER = ["best", "persona", "alternatives", "vs", "price", "howto"];
const WORDING_ORDER = ["buyer", "category"];

export function splitBy(
	prompts: Prompt[],
	answers: StoredAnswer[],
	keyOf: (prompt: Prompt) => string | null,
	order: string[],
): SplitView[] {
	const groups = new Map<string, SplitView>();
	for (const prompt of prompts) {
		const key = keyOf(prompt);
		const mine = answers.filter((a) => a.promptId === prompt.id);
		if (!key || mine.length === 0) continue;
		const entry = groups.get(key) ?? { key, questions: 0, answers: 0, named: 0, read: 0, picked: 0 };
		entry.questions += 1;
		entry.answers += mine.length;
		entry.named += mine.filter((a) => a.brandRank !== null).length;
		entry.read += mine.filter((a) => a.picks !== null).length;
		entry.picked += mine.filter((a) => a.brandPick !== null).length;
		groups.set(key, entry);
	}
	return [...groups.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

function summarise(answers: StoredAnswer[]) {
	const good = ok(answers);
	const m = metrics(good.map(toMatch));
	return {
		metrics: m,
		visibility: visibility(m),
		sentiment: sentimentOf(good),
		standing: standingOf(good),
		picks: picksOf(good),
	};
}

function brandSites(project: Project): string[] {
	return project.domains
		.map((d) => toDomain(/^https?:\/\//i.test(d) ? d : `https://${d}`))
		.filter((d): d is string => d !== null);
}

export function citedSites(answers: StoredAnswer[], sites: string[]): CitedSite[] {
	const found = new Map<string, { citations: number; engines: Set<EngineId>; questions: Set<string> }>();
	for (const answer of answers) {
		for (const citation of answer.citations) {
			const entry = found.get(citation.domain) ?? { citations: 0, engines: new Set(), questions: new Set() };
			entry.citations += 1;
			entry.engines.add(answer.engine);
			entry.questions.add(answer.promptId);
			found.set(citation.domain, entry);
		}
	}
	return [...found.entries()]
		.map(([domain, entry]) => ({
			domain,
			citations: entry.citations,
			isBrand: sites.some((site) => sameSite(domain, site)),
			engines: [...entry.engines].sort(),
			questions: entry.questions.size,
		}))
		.sort((a, b) => b.citations - a.citations || a.domain.localeCompare(b.domain));
}

async function taggedPrompts(store: Store, projectId: string, tag: string | undefined): Promise<Set<string> | null> {
	const wanted = tag?.trim().toLowerCase();
	if (!wanted) return null;
	return new Set(
		(await store.prompts.list(projectId))
			.filter((prompt) => prompt.tags.some((candidate) => candidate.toLowerCase() === wanted))
			.map((prompt) => prompt.id),
	);
}

async function settled(store: Store, projectId: string, run: Run | null): Promise<Run | null> {
	if (run?.status !== "running") return run;
	return (await store.runs.list(projectId, 30)).find((r) => r.status !== "running") ?? run;
}

export async function buildSources(
	store: Store,
	projectId: string,
	opts: { tag?: string } = {},
): Promise<{ run: Run | null; sites: CitedSite[] }> {
	const project = await store.projects.get(projectId);
	const run = await settled(store, projectId, (await store.runs.latest(projectId)) ?? null);
	if (!project || !run) return { run: null, sites: [] };
	const tagged = await taggedPrompts(store, projectId, opts.tag);
	const answers = ok(await store.answers.listByRun(run.id)).filter((a) => !tagged || tagged.has(a.promptId));
	return { run, sites: citedSites(answers, brandSites(project)) };
}

export async function buildReport(
	store: Store,
	projectId: string,
	opts: { runId?: string; trendRuns?: number; tag?: string } = {},
): Promise<Report> {
	const project = await store.projects.get(projectId);
	const run = (opts.runId ? await store.runs.get(opts.runId) : await store.runs.latest(projectId)) ?? null;
	const tagged = await taggedPrompts(store, projectId, opts.tag);
	const answersOf = async (runId: string) => {
		const all = await store.answers.listByRun(runId);
		return tagged ? all.filter((answer) => tagged.has(answer.promptId)) : all;
	};
	const source = opts.runId ? run : await settled(store, projectId, run);
	const answers = source && source.projectId === projectId ? await answersOf(source.id) : [];
	const good = ok(answers);

	const engineIds = [...new Set(answers.map((a) => a.engine))];
	const engines = engineIds.map((engine) => {
		const mine = answers.filter((a) => a.engine === engine);
		return { engine, ...summarise(mine), errors: mine.length - ok(mine).length };
	});

	const tracked = project ? await store.competitors.list(projectId) : [];
	const recommended = project ? tallyPicks(good, project, tracked) : [];
	const names = project ? [project.name, ...tracked.map((c) => c.name)] : [];
	const competitors = names
		.map((name, index) => {
			const ranks = good.flatMap((a) => a.mentions.filter((m) => m.entity === name).map((m) => m.rank));
			return {
				name,
				mentionRate: good.length ? ranks.length / good.length : 0,
				averageRank: ranks.length ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : null,
				isBrand: index === 0,
				picked: recommended.find((entry) => entry.kind !== "other" && entry.name === name)?.answers ?? 0,
			};
		})
		.sort((a, b) => b.mentionRate - a.mentionRate);

	const asked = project ? await store.prompts.list(projectId) : [];
	const byKind = splitBy(asked, good, (prompt) => prompt.kind ?? guessKind(prompt.text), KIND_ORDER);
	const byWording = splitBy(asked, good, (prompt) => prompt.wording, WORDING_ORDER);

	const pages = project
		? citedPages(good, new Map(asked.map((prompt) => [prompt.id, prompt.text])), {
				brand: project.domains,
				competitors: tracked.flatMap((c) => c.domains),
				recommended: recommended.flatMap((entry) => (entry.kind === "other" && entry.domain ? [entry.domain] : [])),
			}).slice(0, MAX_PAGES)
		: [];

	const topDomains = citedSites(good, project ? brandSites(project) : [])
		.slice(0, 25)
		.map(({ domain, citations, isBrand }) => ({ domain, citations, isBrand }));

	const trend = await Promise.all(
		(await store.runs.list(projectId, opts.trendRuns ?? 30))
			.filter((r) => r.status !== "running")
			.reverse()
			.map(async (r) => {
				const summary = summarise(await answersOf(r.id));
				return {
					runId: r.id,
					startedAt: r.startedAt,
					visibility: summary.visibility,
					mentionRate: summary.metrics.mentionRate,
					citationRate: summary.metrics.citationRate,
					averageRank: summary.metrics.averageRank,
					sentiment: summary.sentiment.score,
					recommendRate: summary.picks.read > 0 ? summary.picks.picked / summary.picks.read : null,
				};
			}),
	);

	const problems: Report["problems"] = [];
	for (const answer of answers) {
		if (answer.errorCode === null) continue;
		const message = answer.errorMessage ?? answer.errorCode;
		const existing = problems.find((p) => p.engine === answer.engine && p.message === message);
		if (existing) existing.count += 1;
		else problems.push({ engine: answer.engine, message, count: 1 });
	}

	const brandAnswers = source
		? (await store.brandChecks.listByRun(source.id)).map(({ text: _text, ...check }) => check)
		: [];
	return {
		projectId,
		run: answers.length || run ? run : null,
		basedOnRunId: source?.id ?? null,
		overall: summarise(answers),
		engines,
		competitors,
		recommended: recommended.slice(0, 30),
		byKind,
		byWording,
		pages,
		topDomains,
		trend,
		problems,
		brand: brandAnswers.filter((check) => check.kind === "what"),
		brandAnswers,
	};
}

export type PromptStat = PromptStatView;

export async function promptStats(store: Store, projectId: string, maxRuns = 12): Promise<PromptStat[]> {
	const runs = (await store.runs.list(projectId, maxRuns)).filter((r) => r.status !== "running").reverse();
	const perRun = await Promise.all(
		runs.map(async (run) => ({ run, answers: ok(await store.answers.listByRun(run.id)) })),
	);
	return (await store.prompts.list(projectId)).map((prompt) => {
		const history: PromptStat["history"] = [];
		let bestRank: number | null = null;
		for (const { run, answers } of perRun) {
			const mine = answers.filter((a) => a.promptId === prompt.id);
			if (mine.length === 0) continue;
			const mentioned = mine.filter((a) => a.brandRank !== null);
			history.push({ runId: run.id, startedAt: run.startedAt, rate: mentioned.length / mine.length });
			for (const answer of mentioned)
				bestRank = bestRank === null ? answer.brandRank : Math.min(bestRank, answer.brandRank ?? bestRank);
		}
		return {
			promptId: prompt.id,
			text: prompt.text,
			active: prompt.active,
			history,
			latest: history.at(-1)?.rate ?? null,
			previous: history.at(-2)?.rate ?? null,
			bestRank,
		};
	});
}
