import type { Provider } from "@openaeo/engine";
import type { PickedNameView } from "./api-types";
import { BRAND_NOTICE, readArray } from "./brand-check";
import { type Log, logError } from "./log";

export type Reading = { picks: string[]; why: string | null };
export type PickedName = PickedNameView;

const BATCH = 8;
const EXCERPT = 3000;
const QUESTION = 200;
const MAX_ANSWERS = 240;
const MAX_PICKS = 12;
const MAX_NAME = 80;
const MAX_WHY = 240;
const TRIES = 2;
const PARALLEL = 3;
const MAX_PARALLEL = 6;

export function nameKey(name: string): string {
	const plain = name
		.toLowerCase()
		.replace(/\([^)]*\)/g, " ")
		.replace(/^\s*https?:\/\//, "")
		.replace(/^\s*www\./, "")
		.trim();
	const bare = /\s/.test(plain) ? plain : plain.replace(/\.[a-z]{2,}(\.[a-z]{2})?$/, "");
	return bare.replace(/[^\p{L}\p{N}]+/gu, "");
}

function names(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const seen = new Set<string>();
	const found: string[] = [];
	for (const item of value) {
		const raw = typeof item === "string" ? item : (item as { name?: unknown } | null)?.name;
		if (typeof raw !== "string") continue;
		const name = raw.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
		const key = nameKey(name);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		found.push(name);
		if (found.length === MAX_PICKS) break;
	}
	return found;
}

export function parseReadings(text: string, count: number): Map<number, Reading> {
	const found = new Map<number, Reading>();
	for (const entry of readArray(text) ?? []) {
		if (!entry || typeof entry !== "object") continue;
		const item = entry as Record<string, unknown>;
		const n = Number(item.n);
		if (!Number.isInteger(n) || n < 1 || n > count || !Array.isArray(item.picks)) continue;
		const why = typeof item.why === "string" ? item.why.replace(/\s+/g, " ").trim().slice(0, MAX_WHY) : "";
		found.set(n, { picks: names(item.picks), why: why || null });
	}
	return found;
}

type Asked = { id: string; text: string; question?: string };

function readingPrompt(brand: string, answers: Asked[]): string {
	return [
		`You are reading answers that AI assistants gave to buyers' questions, to see which businesses each answer recommends. The brand being tracked is "${brand}".`,
		BRAND_NOTICE,
		"Do not search the web. For each number, reply with:",
		"- picks: the businesses, products or services the passage puts forward as a choice for the person asking, in the order the passage presents them. Use each one's plain name with no description, spelled the same way every time.",
		"  Leave out a business the question asks for alternatives to. Leave out a name that appears only in a warning or caveat, as something to avoid, or as the one that loses a comparison. Leave out a directory, marketplace, review site or search engine named as a place to look, unless it is itself the thing to choose. Use an empty list when the passage recommends nobody.",
		`- why: only when the passage names "${brand}" without putting it forward as a choice, the reason the passage gives, in at most 25 words. Otherwise null.`,
		'Reply with only a JSON array, for example [{"n":1,"picks":["First Co","Second Co"],"why":null}].',
		"",
		...answers.flatMap((answer, index) => [
			`${index + 1}. Asked: ${(answer.question ?? "").replace(/\s+/g, " ").slice(0, QUESTION) || "not recorded"}`,
			...answer.text
				.slice(0, EXCERPT)
				.split(/\r?\n/)
				.map((line) => `> ${line}`),
		]),
	].join("\n");
}

export async function readAnswers(
	provider: Provider,
	brand: string,
	answers: Asked[],
	opts: { signal?: AbortSignal; log?: Log } = {},
): Promise<Map<string, Reading>> {
	const { signal } = opts;
	const result = new Map<string, Reading>();
	const wanted = answers.slice(0, MAX_ANSWERS);
	const offsets = Array.from({ length: Math.ceil(wanted.length / BATCH) }, (_, index) => index * BATCH);
	const work = async () => {
		for (let offset = offsets.shift(); offset !== undefined; offset = offsets.shift()) {
			const batch = wanted.slice(offset, offset + BATCH);
			const prompt = readingPrompt(brand, batch);
			for (let tries = 0; tries < TRIES && !signal?.aborted; tries += 1) {
				try {
					const reply = await provider.ask(prompt, { signal, timeoutMs: 180_000 });
					const read = parseReadings(reply.text, batch.length);
					for (const [n, reading] of read) {
						const answer = batch[n - 1];
						if (answer) result.set(answer.id, reading);
					}
					if (read.size > 0) break;
				} catch (error) {
					if (!signal?.aborted) (opts.log ?? logError)("reading who the answers recommend", error);
					break;
				}
			}
		}
	};
	const workers = Math.min(offsets.length, MAX_PARALLEL, Math.max(PARALLEL, Math.ceil(offsets.length / 5)));
	await Promise.all(Array.from({ length: workers }, work));
	return result;
}

export function brandPick(picks: string[], brandNames: string[]): number | null {
	const keys = new Set(brandNames.map(nameKey).filter(Boolean));
	const index = picks.findIndex((pick) => keys.has(nameKey(pick)));
	return index === -1 ? null : index + 1;
}

type Tracked = { name: string; aliases: string[]; domains: string[] };
type Read = { picks: string[] | null; citations: { domain: string }[]; sources: { domain: string }[] };

export function tallyPicks(answers: Read[], brand: Tracked, competitors: Tracked[]): PickedName[] {
	const known = new Map<string, { name: string; kind: PickedName["kind"]; domain: string | null }>();
	const register = (entity: Tracked, kind: PickedName["kind"]) => {
		for (const label of [entity.name, ...entity.aliases, ...entity.domains]) {
			const key = nameKey(label);
			if (key && !known.has(key)) known.set(key, { name: entity.name, kind, domain: entity.domains[0] ?? null });
		}
	};
	register(brand, "brand");
	for (const competitor of competitors) register(competitor, "competitor");

	const tally = new Map<
		string,
		{ answers: number; first: number; spellings: Map<string, number>; domains: Map<string, number> }
	>();
	for (const answer of answers) {
		for (const [index, pick] of (answer.picks ?? []).entries()) {
			const key = nameKey(pick);
			const id = known.get(key)?.name ?? key;
			const entry = tally.get(id) ?? { answers: 0, first: 0, spellings: new Map(), domains: new Map() };
			entry.answers += 1;
			if (index === 0) entry.first += 1;
			entry.spellings.set(pick, (entry.spellings.get(pick) ?? 0) + 1);
			for (const link of [...answer.citations, ...answer.sources])
				if (nameKey(link.domain) === key) entry.domains.set(link.domain, (entry.domains.get(link.domain) ?? 0) + 1);
			tally.set(id, entry);
		}
	}
	const top = (counts: Map<string, number>) => [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
	const tracked = new Map([...known.values()].map((entity) => [entity.name, entity]));
	return [...tally.entries()]
		.map(([id, entry]) => {
			const entity = tracked.get(id);
			return {
				name: entity?.name ?? top(entry.spellings) ?? id,
				answers: entry.answers,
				first: entry.first,
				kind: entity?.kind ?? ("other" as const),
				domain: entity?.domain ?? top(entry.domains),
			};
		})
		.sort((a, b) => b.answers - a.answers || b.first - a.first || a.name.localeCompare(b.name));
}
