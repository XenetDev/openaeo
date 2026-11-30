import type { Answer, AskOptions, EngineId, Provider } from "../types";
import { type Found, failWith, finish, list, num, postJson, rec, str } from "./http";

export type DataForSeoOptions = { apiKey: string; fetch?: typeof fetch; baseUrl?: string };

type Surface = {
	engine: EngineId;
	label: string;
	path: string;
	locations: string[];
	maxPrompt: number;
	read: (result: Record<string, unknown>) => {
		text: string;
		model: string | null;
		cited: Found[];
		consulted: Found[];
		searched: boolean;
	};
};

const DEFAULT_LOCATION = 2840;
const COUNTRIES = "/ai_optimization/chat_gpt/llm_scraper/locations";
const OK = 20000;
const NO_KEY = 40100;
const UNKNOWN_COUNTRY = 40501;
const TIMED_OUT = 50401;
const NO_FUNDS = new Set([40200, 40210]);
const LIMITED = new Set([40202, 40203, 40209]);

const found = (value: unknown): Found[] =>
	list(value).flatMap((item) => {
		const url = str(rec(item).url);
		return url ? [{ url, title: str(rec(item).title) || undefined }] : [];
	});

const tidy = (text: string): string =>
	text
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/#:~:text=[^)\s]*/g, "")
		.replace(/`?[ \t]*\[Highlight start\][ \t]*/g, "")
		.replace(/[ \t]*\[Highlight end\][ \t]*`?( (?=[),.;:!?]))?/g, "")
		.replace(/\\([.:$[\]!()#+-])/g, "$1")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

const chatGpt: Surface = {
	engine: "openai",
	label: "ChatGPT",
	path: "/ai_optimization/chat_gpt/llm_scraper/live/advanced",
	locations: [COUNTRIES],
	maxPrompt: 2000,
	read: (result) => {
		const cited = found(result.sources);
		const consulted = found(result.search_results);
		return {
			text: str(result.markdown),
			model: str(result.model) || null,
			cited,
			consulted,
			searched: cited.length + consulted.length + list(result.fan_out_queries).length > 0,
		};
	},
};

const gemini: Surface = {
	engine: "gemini",
	label: "Gemini",
	path: "/ai_optimization/gemini/llm_scraper/live/advanced",
	locations: [COUNTRIES, "/ai_optimization/gemini/llm_scraper/locations"],
	maxPrompt: 2000,
	read: (result) => {
		const cited = found(result.sources);
		return {
			text: str(result.markdown),
			model: str(result.model) || null,
			cited,
			consulted: [],
			searched: cited.length > 0,
		};
	},
};

const aiMode: Surface = {
	engine: "google_ai_mode",
	label: "Google AI Mode",
	path: "/serp/google/ai_mode/live/advanced",
	locations: [COUNTRIES, "/serp/google/locations"],
	maxPrompt: 700,
	read: (result) => {
		const overviews = list(result.items)
			.map(rec)
			.filter((item) => item.type === "ai_overview");
		return {
			text: overviews.map((item) => str(item.markdown)).join("\n\n"),
			model: null,
			cited: overviews.flatMap((item) => [
				...found(item.references),
				...list(item.items).flatMap((part) => found(rec(part).references)),
			]),
			consulted: [],
			searched: true,
		};
	},
};

function create(surface: Surface, o: DataForSeoOptions): Provider {
	const base = `${(o.baseUrl ?? "https://api.dataforseo.com").replace(/\/+$/, "")}/v3`;
	const credential = o.apiKey.includes(":") ? btoa(o.apiKey) : o.apiKey;
	const codes = new Map<string, Promise<number>>();

	async function call(path: string, opts: AskOptions, body?: unknown) {
		const res = await postJson({
			engine: surface.engine,
			label: "DataForSEO",
			fetcher: o.fetch ?? fetch,
			url: `${base}${path}`,
			headers: { authorization: `Basic ${credential}` },
			method: body === undefined ? "GET" : undefined,
			body,
			apiKey: o.apiKey,
			opts,
		});
		const envelope = rec(res.json);
		const task = rec(list(envelope.tasks)[0]);
		const code = num(task.status_code) || num(envelope.status_code);
		const detail = res.redact(str(task.status_message) || str(envelope.status_message));
		if (code === NO_KEY || res.status === 401 || res.status === 403)
			failWith(
				surface.engine,
				"not_logged_in",
				"DataForSEO rejected the key. Check your DataForSEO key and try again.",
			);
		if (NO_FUNDS.has(code) || res.status === 402)
			failWith(
				surface.engine,
				"rate_limited",
				"Your DataForSEO balance has run out. Top it up to keep collecting answers.",
			);
		if (LIMITED.has(code) || res.status === 429)
			failWith(surface.engine, "rate_limited", `DataForSEO limit reached. ${detail}`.trim());
		if (code === TIMED_OUT) failWith(surface.engine, "timeout", `${surface.label} did not answer in time.`);
		return { code: res.ok ? code : res.status, detail, rows: list(task.result) };
	}

	async function lookup(country: string, opts: AskOptions): Promise<number> {
		for (const path of surface.locations) {
			const reply = await call(`${path}/${country.toLowerCase()}`, opts);
			if (reply.code !== OK && reply.code !== UNKNOWN_COUNTRY)
				failWith(surface.engine, "failed", `DataForSEO could not look up the country. ${reply.detail}`.trim());
			const rows = reply.rows.map(rec).filter((row) => str(row.country_iso_code) === country);
			const row =
				rows.find((entry) => entry.location_type === "Country") ??
				rows.find((entry) => entry.location_code_parent == null);
			if (row && num(row.location_code)) return num(row.location_code);
		}
		return DEFAULT_LOCATION;
	}

	function locationCode(country: string | undefined, opts: AskOptions): Promise<number> {
		if (!country) return Promise.resolve(DEFAULT_LOCATION);
		const known = codes.get(country);
		if (known) return known;
		const pending = lookup(country, opts);
		codes.set(country, pending);
		pending.catch(() => codes.delete(country));
		return pending;
	}

	return {
		id: surface.engine,
		localizes: true,
		async ask(prompt: string, opts: AskOptions = {}): Promise<Answer> {
			const started = Date.now();
			const keyword = prompt
				.replace(/\s+/g, " ")
				.trim()
				.slice(0, surface.maxPrompt)
				.replace(/%/g, "%25")
				.replace(/\+/g, "%2B");
			const reply = await call(surface.path, opts, [
				{
					language_code: "en",
					location_code: await locationCode(opts.location?.country, opts),
					keyword,
				},
			]);
			if (reply.code !== OK)
				failWith(
					surface.engine,
					"failed",
					`DataForSEO could not collect the ${surface.label} answer. ${reply.detail}`.trim(),
				);
			const read = surface.read(rec(reply.rows[0]));
			return finish({
				engine: surface.engine,
				label: surface.label,
				...read,
				text: tidy(read.text),
				usage: null,
				started,
			});
		},
	};
}

export const createChatGptInterface = (o: DataForSeoOptions): Provider => create(chatGpt, o);
export const createGeminiInterface = (o: DataForSeoOptions): Provider => create(gemini, o);
export const createGoogleAiMode = (o: DataForSeoOptions): Provider => create(aiMode, o);
