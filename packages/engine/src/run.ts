import {
	type Answer,
	type EngineId,
	type Provider,
	ProviderError,
	type ProviderErrorCode,
	type UserLocation,
} from "./types";

export type RunItem = { prompt: string; engine: EngineId } & (
	| { ok: true; answer: Answer }
	| { ok: false; error: ProviderError }
);

export type RunOptions = {
	prompts: string[];
	providers: Provider[];
	concurrency?: number;
	retries?: number;
	retryWaitMs?: number;
	signal?: AbortSignal;
	timeoutMs?: number;
	location?: UserLocation;
	phrase?: (prompt: string) => string;
	skip?: (index: number, provider: Provider) => boolean;
};

const RETRYABLE = new Set<ProviderErrorCode>(["rate_limited", "timeout", "failed"]);

function toProviderError(engine: EngineId, error: unknown): ProviderError {
	if (error instanceof ProviderError) return error;
	return new ProviderError(engine, "failed", error instanceof Error ? error.message : String(error));
}

export async function* run(o: RunOptions): AsyncGenerator<RunItem> {
	const jobs = o.prompts.flatMap((prompt, index) =>
		o.providers.filter((provider) => !o.skip?.(index, provider)).map((provider) => ({ prompt, provider })),
	);
	if (jobs.length === 0) return;

	const controller = new AbortController();
	const stop = () => controller.abort();
	if (o.signal?.aborted) return;
	o.signal?.addEventListener("abort", stop, { once: true });

	const retries = Math.max(0, o.retries ?? 1);
	const retryWait = Math.max(0, o.retryWaitMs ?? 1500);
	const pause = (ms: number) =>
		new Promise<void>((resolve) => {
			const timer = setTimeout(resolve, ms);
			controller.signal.addEventListener(
				"abort",
				() => {
					clearTimeout(timer);
					resolve();
				},
				{ once: true },
			);
		});
	const ready: { item: RunItem; taken: () => void }[] = [];
	let wake: (() => void) | null = null;
	let next = 0;
	let running = 0;

	const notify = () => {
		wake?.();
		wake = null;
	};

	async function attempt(prompt: string, provider: Provider): Promise<RunItem> {
		const asked = o.phrase && !(provider.localizes && o.location) ? o.phrase(prompt) : prompt;
		for (let tries = 0; ; tries += 1) {
			try {
				const answer = await provider.ask(asked, {
					signal: controller.signal,
					timeoutMs: o.timeoutMs,
					location: o.location,
				});
				return { prompt, engine: provider.id, ok: true, answer };
			} catch (thrown) {
				const error = toProviderError(provider.id, thrown);
				const limited = error.code === "rate_limited";
				if (tries >= retries + (limited ? 1 : 0) || !RETRYABLE.has(error.code) || controller.signal.aborted) {
					return { prompt, engine: provider.id, ok: false, error };
				}
				if (limited) await pause(retryWait * (tries + 1));
			}
		}
	}

	async function worker() {
		running += 1;
		while (!controller.signal.aborted) {
			const job = jobs[next];
			if (!job) break;
			next += 1;
			const item = await attempt(job.prompt, job.provider);
			if (controller.signal.aborted) break;
			await new Promise<void>((taken) => {
				ready.push({ item, taken });
				notify();
			});
		}
		running -= 1;
		notify();
	}

	const workers = Math.min(Math.max(1, Math.floor(o.concurrency ?? 2)), jobs.length);
	for (let i = 0; i < workers; i += 1) void worker();

	try {
		for (;;) {
			const entry = ready.shift();
			if (entry) {
				yield entry.item;
				entry.taken();
				continue;
			}
			if (running === 0 || controller.signal.aborted) return;
			await new Promise<void>((resolve) => {
				wake = resolve;
				controller.signal.addEventListener("abort", () => resolve(), { once: true });
			});
		}
	} finally {
		stop();
		for (const entry of ready) entry.taken();
		o.signal?.removeEventListener("abort", stop);
	}
}
