import type { ComparedQuestion, ComparedSide, RunComparison } from "./api-types";
import { listFixes } from "./fix-log";
import type { Run, Store, StoredAnswer } from "./store/types";

type Tally = { answers: number; named: number; read: number; picked: number };

function tally(answers: StoredAnswer[]): Tally {
	return {
		answers: answers.length,
		named: answers.filter((a) => a.brandRank !== null).length,
		read: answers.filter((a) => a.picks !== null).length,
		picked: answers.filter((a) => a.brandPick !== null).length,
	};
}

const share = (side: Tally | null) => (side && side.answers > 0 ? side.named / side.answers : 0);

function changeOf(before: Tally | null, after: Tally | null): ComparedQuestion["change"] {
	if (!before) return "new";
	if (!after) return "dropped";
	const was = share(before);
	const now = share(after);
	if (was === 0 && now > 0) return "gained";
	if (was > 0 && now === 0) return "lost";
	if (now > was) return "up";
	if (now < was) return "down";
	return before.picked !== after.picked ? (after.picked > before.picked ? "up" : "down") : "same";
}

const ORDER: ComparedQuestion["change"][] = ["gained", "lost", "up", "down", "new", "dropped", "same"];

export async function compareRuns(
	store: Store,
	projectId: string,
	opts: { from?: string; to?: string } = {},
): Promise<RunComparison | null> {
	const finished = (await store.runs.list(projectId, 60)).filter((run) => run.status !== "running");
	const pick = (id: string | undefined, fallback: Run | undefined) =>
		id ? finished.find((run) => run.id === id) : fallback;
	const to = pick(opts.to, finished[0]);
	if (!to) return null;
	const earlier = finished.filter((run) => run.startedAt < to.startedAt);
	const from = pick(opts.from, earlier[0]);
	if (!from || from.id === to.id) return null;
	const [older, newer] = from.startedAt <= to.startedAt ? [from, to] : [to, from];

	const texts = new Map((await store.prompts.list(projectId)).map((prompt) => [prompt.id, prompt.text]));
	const good = async (run: Run) => (await store.answers.listByRun(run.id)).filter((a) => a.errorCode === null);
	const [before, after] = [await good(older), await good(newer)];
	const group = (answers: StoredAnswer[]) => {
		const groups = new Map<string, StoredAnswer[]>();
		for (const answer of answers) groups.set(answer.promptId, [...(groups.get(answer.promptId) ?? []), answer]);
		return groups;
	};
	const [was, now] = [group(before), group(after)];

	const questions: ComparedQuestion[] = [...new Set([...was.keys(), ...now.keys()])]
		.map((promptId) => {
			const a = was.has(promptId) ? tally(was.get(promptId) ?? []) : null;
			const b = now.has(promptId) ? tally(now.get(promptId) ?? []) : null;
			return { question: texts.get(promptId) ?? "(deleted question)", before: a, after: b, change: changeOf(a, b) };
		})
		.sort((x, y) => ORDER.indexOf(x.change) - ORDER.indexOf(y.change) || x.question.localeCompare(y.question));

	const shared = new Set([...was.keys()].filter((promptId) => now.has(promptId)));
	const side = (run: Run, answers: StoredAnswer[]): ComparedSide => ({
		runId: run.id,
		startedAt: run.startedAt,
		...tally(answers.filter((a) => shared.has(a.promptId))),
	});
	const counts = Object.fromEntries(ORDER.map((change) => [change, 0])) as RunComparison["counts"];
	for (const question of questions) counts[question.change] += 1;

	return {
		from: side(older, before),
		to: side(newer, after),
		shared: shared.size,
		questions,
		counts,
		fixes: (await listFixes(store, projectId)).filter((fix) => fix.at >= older.startedAt && fix.at <= newer.startedAt),
	};
}
