import { match, type Provider, run as runEngine } from "@openaeo/engine";
import { runBrandCheck } from "./brand-check";
import { placeOf, userLocationOf, withLocation } from "./location";
import { type Log, logError } from "./log";
import { brandPick, readAnswers } from "./picks";
import { guessKind, labelQuestions, timesAsked } from "./question-kinds";
import { judgeAnswers } from "./sentiment";
import { createSerial } from "./serial";
import type { Awaitable, Run, Store } from "./store/types";

export type RunErrorCode = "already_running" | "no_prompts" | "no_engines" | "not_found";

export class RunError extends Error {
	readonly code: RunErrorCode;

	constructor(code: RunErrorCode, message: string) {
		super(message);
		this.name = "RunError";
		this.code = code;
	}
}

export type RunServiceDeps = {
	store: Store;
	providers: () => Awaitable<Provider[]>;
	judge?: () => Awaitable<Provider | null>;
	concurrency?: number | ((answers: number) => number);
	maxMs?: number;
	retries?: number;
	retryWaitMs?: number;
	sentiment?: boolean;
	brandCheck?: boolean;
	picks?: boolean;
	labels?: boolean;
	repeat?: () => Awaitable<number>;
	sparing?: string[];
	readSite?: (domain: string) => Awaitable<string | null>;
	log?: Log;
};

export function createRunService(deps: RunServiceDeps) {
	const { store } = deps;
	const log = deps.log ?? logError;
	const active = new Map<string, { controller: AbortController; done: Promise<Run> }>();
	const serial = createSerial();
	const sparing = new Set(deps.sparing ?? []);

	async function execute(
		created: Run,
		providers: Provider[],
		controller: AbortController,
		repeat: number,
	): Promise<Run> {
		const runId = created.id;
		const projectId = created.projectId;
		let failed = false;
		const limit = deps.maxMs ? setTimeout(() => controller.abort(), deps.maxMs) : undefined;
		try {
			const project = await store.projects.get(projectId);
			if (!project) throw new Error("Project was removed.");
			const competitors = await store.competitors.list(projectId);
			const prompts = (await store.prompts.list(projectId)).filter((p) => p.active);
			const place = placeOf(project);
			const idByText = new Map(prompts.map((p) => [p.text, p.id]));
			const asks = prompts.flatMap((p) =>
				Array.from({ length: timesAsked(p, repeat) }, (_, copy) => ({ text: p.text, extra: copy > 0 })),
			);
			const items = runEngine({
				prompts: asks.map((ask) => ask.text),
				skip: (index, provider) => Boolean(asks[index]?.extra) && sparing.has(provider.id),
				phrase: (text) => withLocation(text, place),
				providers,
				concurrency: typeof deps.concurrency === "function" ? deps.concurrency(created.total) : deps.concurrency,
				retries: deps.retries,
				retryWaitMs: deps.retryWaitMs,
				signal: controller.signal,
				location: userLocationOf(project),
			});
			for await (const item of items) {
				const matched = item.ok
					? match(item.answer, { ...project, notWith: project.otherMeanings }, competitors)
					: null;
				await store.answers.save(runId, idByText.get(item.prompt) ?? "", item, matched);
				await store.runs.increment(runId);
				if ((await store.runs.get(runId))?.status !== "running") controller.abort();
			}
			const judge = deps.judge ? await deps.judge() : providers[0];
			const textById = new Map(prompts.map((p) => [p.id, p.text]));
			if (deps.sentiment && judge && !controller.signal.aborted) {
				const mentioned = (await store.answers.listByRun(runId)).filter(
					(a) => a.errorCode === null && a.brandRank !== null,
				);
				const judgements = await judgeAnswers(
					judge,
					project.name,
					mentioned.map((a) => ({ id: a.id, text: a.text, question: textById.get(a.promptId) })),
					{ signal: controller.signal, log },
				);
				for (const [id, judgement] of judgements) await store.answers.setJudgement(id, judgement);
			}
			const readPicks = async () => {
				if (!deps.picks || !judge || controller.signal.aborted) return;
				const answered = (await store.answers.listByRun(runId)).filter((a) => a.errorCode === null);
				const readings = await readAnswers(
					judge,
					project.name,
					answered.map((a) => ({ id: a.id, text: a.text, question: textById.get(a.promptId) })),
					{ signal: controller.signal, log },
				);
				const own = [project.name, ...project.aliases, ...project.domains];
				for (const [id, reading] of readings) {
					const position = brandPick(reading.picks, own);
					await store.answers.setReading(id, {
						picks: reading.picks,
						brandPick: position,
						why: position === null ? reading.why : null,
					});
				}
			};
			const checkBrand = async () => {
				if (!deps.brandCheck || !judge || controller.signal.aborted) return;
				const home = project.domains[0];
				const site = home && deps.readSite ? await Promise.resolve(deps.readSite(home)).catch(() => null) : null;
				const unsparing = providers.filter((provider) => !sparing.has(provider.id));
				const checks = await runBrandCheck({
					providers: unsparing.length > 0 ? unsparing : providers,
					judge,
					project,
					rival: competitors[0]?.name ?? null,
					site,
					signal: controller.signal,
					log,
				});
				if (!controller.signal.aborted) await store.brandChecks.save(runId, projectId, checks);
			};
			const labelPrompts = async () => {
				if (!deps.labels || !judge || controller.signal.aborted) return;
				const unlabelled = prompts.filter((p) => !p.kind || !p.wording);
				if (unlabelled.length === 0) return;
				const labels = await labelQuestions(judge, unlabelled, { signal: controller.signal, log });
				for (const prompt of unlabelled) {
					const found = labels.get(prompt.id);
					if (found)
						await store.prompts.setLabels(prompt.id, {
							kind: found.kind ?? guessKind(prompt.text),
							wording: found.wording,
						});
				}
			};
			await Promise.all([readPicks(), checkBrand(), labelPrompts()]);
		} catch (error) {
			if (!controller.signal.aborted) log(`run ${runId}`, error);
			failed = true;
			controller.abort();
		}
		clearTimeout(limit);
		let finished: Run | null = null;
		try {
			finished = await store.runs.finish(runId, failed || controller.signal.aborted ? "interrupted" : "done");
		} catch (error) {
			log(`finishing run ${runId}`, error);
		}
		active.delete(runId);
		return finished ?? { ...created, status: "interrupted", finishedAt: Date.now() };
	}

	async function begin(projectId: string): Promise<Run> {
		if (!(await store.projects.get(projectId))) throw new RunError("not_found", "That project does not exist.");
		if (await store.runs.active(projectId))
			throw new RunError("already_running", "A run is already in progress for this project.");
		const prompts = (await store.prompts.list(projectId)).filter((p) => p.active);
		if (prompts.length === 0) throw new RunError("no_prompts", "Add at least one active prompt before running.");
		const providers = await deps.providers();
		if (providers.length === 0) {
			throw new RunError(
				"no_engines",
				"No AI engine is available. Install and log in to Claude Code or Codex, or add an API key in Settings.",
			);
		}
		const repeat = deps.repeat ? await deps.repeat() : 1;
		const asked = prompts.reduce((sum, prompt) => sum + timesAsked(prompt, repeat), 0);
		const unsparing = providers.filter((provider) => !sparing.has(provider.id)).length;
		const total = prompts.length * providers.length + (asked - prompts.length) * unsparing;
		const created = await store.runs.create(projectId, total);
		const controller = new AbortController();
		active.set(created.id, { controller, done: execute(created, providers, controller, repeat) });
		return created;
	}

	return {
		start(projectId: string): Promise<Run> {
			return serial(projectId, () => begin(projectId));
		},
		async cancel(runId: string): Promise<void> {
			const entry = active.get(runId);
			if (entry) entry.controller.abort();
			else if ((await store.runs.get(runId))?.status === "running") await store.runs.finish(runId, "interrupted");
		},
		cancelAll(): void {
			for (const entry of active.values()) entry.controller.abort();
		},
		async wait(runId: string): Promise<Run> {
			const entry = active.get(runId);
			if (entry) return entry.done;
			const stored = await store.runs.get(runId);
			if (!stored) throw new RunError("not_found", "That run does not exist.");
			return stored;
		},
	};
}

export type RunService = ReturnType<typeof createRunService>;
