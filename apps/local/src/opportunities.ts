import { type AuditArea, areasOf, sameSite, toDomain } from "@openaeo/engine";
import type { LostQuestion, LostReason } from "./api-types";
import { nameKey } from "./picks";
import type { Store, StoredAnswer } from "./store/types";

export type Opportunities = {
	runId: string | null;
	missed: { question: string; engines: string[]; named: string[] }[];
	lost: LostQuestion[];
	reasons: { reason: LostReason; questions: number }[];
	wrongFacts: number;
	sites: { domain: string; citations: number; questions: number }[];
	fixes: { title: string; severity: string; pages: number; areas: AuditArea[] }[];
};

const SEVERITY_ORDER = ["high", "medium", "low"];
const MAX_PICKED = 6;

function reasonOf(answers: StoredAnswer[]): LostReason {
	if (answers.every((a) => (a.picks?.length ?? 0) === 0)) return "open";
	if (answers.some((a) => a.brandRank !== null)) return "named";
	return answers.some((a) => a.brandCited || a.brandSourced) ? "cited" : "running";
}

export function lostQuestions(answers: StoredAnswer[], texts: Map<string, string>): LostQuestion[] {
	const groups = new Map<string, StoredAnswer[]>();
	for (const answer of answers) {
		if (answer.picks === null) continue;
		groups.set(answer.promptId, [...(groups.get(answer.promptId) ?? []), answer]);
	}
	const lost: LostQuestion[] = [];
	for (const [promptId, group] of groups) {
		const question = texts.get(promptId);
		if (!question || group.some((a) => a.brandPick !== null)) continue;
		const counts = new Map<string, { name: string; count: number }>();
		for (const pick of group.flatMap((a) => a.picks ?? [])) {
			const entry = counts.get(nameKey(pick)) ?? { name: pick, count: 0 };
			entry.count += 1;
			counts.set(nameKey(pick), entry);
		}
		lost.push({
			question,
			reason: reasonOf(group),
			engines: [...new Set(group.map((a) => a.engine as string))].sort(),
			picked: [...counts.values()]
				.sort((a, b) => b.count - a.count)
				.slice(0, MAX_PICKED)
				.map((entry) => entry.name),
			why: group.find((a) => a.pickReason)?.pickReason ?? null,
		});
	}
	return lost;
}

export function reasonCounts(lost: LostQuestion[]): Opportunities["reasons"] {
	const counts = new Map<LostReason, number>();
	for (const item of lost) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
	return [...counts.entries()]
		.map(([reason, questions]) => ({ reason, questions }))
		.sort((a, b) => b.questions - a.questions || a.reason.localeCompare(b.reason));
}
const sitesOf = (domains: string[]) =>
	domains.map((d) => toDomain(/^https?:\/\//i.test(d) ? d : `https://${d}`)).filter((d): d is string => d !== null);

export async function buildOpportunities(store: Store, projectId: string): Promise<Opportunities> {
	const project = await store.projects.get(projectId);
	const run = (await store.runs.list(projectId, 10)).find((r) => r.status !== "running") ?? null;
	const fixes = await auditFixes(store, projectId);
	if (!project || !run) return { runId: null, missed: [], lost: [], reasons: [], wrongFacts: 0, sites: [], fixes };

	const names = new Set([project.name, ...project.aliases].map((n) => n.toLowerCase()));
	const texts = new Map((await store.prompts.list(projectId)).map((p) => [p.id, p.text]));
	const answers = (await store.answers.listByRun(run.id)).filter((a) => a.errorCode === null);

	const missed = new Map<string, { engines: Set<string>; named: Set<string> }>();
	for (const answer of answers) {
		if (answer.brandRank !== null) continue;
		const others = answer.mentions.map((m) => m.entity).filter((entity) => !names.has(entity.toLowerCase()));
		if (others.length === 0) continue;
		const question = texts.get(answer.promptId);
		if (!question) continue;
		const entry = missed.get(question) ?? { engines: new Set<string>(), named: new Set<string>() };
		entry.engines.add(answer.engine);
		for (const other of others) entry.named.add(other);
		missed.set(question, entry);
	}

	const known = [
		...sitesOf(project.domains),
		...(await store.competitors.list(projectId)).flatMap((c) => sitesOf(c.domains)),
	];
	const cited = new Map<string, { citations: number; questions: Set<string> }>();
	for (const answer of answers) {
		for (const citation of answer.citations) {
			if (known.some((site) => sameSite(citation.domain, site))) continue;
			const entry = cited.get(citation.domain) ?? { citations: 0, questions: new Set<string>() };
			entry.citations += 1;
			entry.questions.add(answer.promptId);
			cited.set(citation.domain, entry);
		}
	}

	const reasons = reasonCounts(lostQuestions(answers, texts));
	const order = reasons.map((entry) => entry.reason);
	const lost = lostQuestions(answers, texts).sort(
		(a, b) => order.indexOf(a.reason) - order.indexOf(b.reason) || a.question.localeCompare(b.question),
	);
	const wrongFacts = (await store.brandChecks.listByRun(run.id)).reduce((sum, check) => sum + check.wrong.length, 0);

	return {
		runId: run.id,
		lost,
		reasons,
		wrongFacts,
		missed: [...missed.entries()]
			.map(([question, entry]) => ({ question, engines: [...entry.engines].sort(), named: [...entry.named] }))
			.sort((a, b) => b.engines.length - a.engines.length || a.question.localeCompare(b.question)),
		sites: [...cited.entries()]
			.map(([domain, entry]) => ({ domain, citations: entry.citations, questions: entry.questions.size }))
			.sort((a, b) => b.citations - a.citations || a.domain.localeCompare(b.domain))
			.slice(0, 25),
		fixes,
	};
}

async function auditFixes(store: Store, projectId: string): Promise<Opportunities["fixes"]> {
	const audit = await store.audits.latest(projectId, { ownOnly: true });
	if (audit?.status !== "done") return [];
	const groups = new Map<string, { severity: string; pages: number; areas: AuditArea[] }>();
	for (const finding of await store.audits.findings(audit.id))
		groups.set(finding.title, {
			severity: finding.severity,
			pages: (groups.get(finding.title)?.pages ?? 0) + 1,
			areas: areasOf(finding.checkId),
		});
	return [...groups.entries()]
		.map(([title, info]) => ({ title, ...info }))
		.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || b.pages - a.pages);
}
