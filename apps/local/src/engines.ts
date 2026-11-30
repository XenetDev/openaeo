import {
	createAnthropic,
	createChatGptInterface,
	createGemini,
	createGeminiInterface,
	createGoogleAiMode,
	createOpenAI,
	createPerplexity,
	createXai,
	type EngineId,
	type Provider,
} from "@openaeo/engine";
import { createClaudeCli, createCodexCli } from "@openaeo/engine/cli";
import {
	API_ENGINES,
	apiOf,
	DATAFORSEO_KEY,
	ENGINE_LABELS,
	type EngineStatus,
	INTERFACE_LABELS,
} from "./engine-catalog";
import type { Awaitable, Store } from "./store/store";

export type EngineDeps = { store: Store; which: (bin: string) => string | null; collect?: boolean };

type Definition = {
	id: EngineId;
	reason: (deps: EngineDeps) => Awaitable<string | null>;
	build: (deps: EngineDeps) => Promise<Provider>;
};

const setting = async (deps: EngineDeps, key: string) => (await deps.store.settings.get(key))?.trim() || undefined;
const interfaceKey = async (deps: EngineDeps) => (deps.collect === false ? undefined : setting(deps, DATAFORSEO_KEY));

const COLLECTORS: Partial<Record<EngineId, typeof createChatGptInterface>> = {
	openai: createChatGptInterface,
	gemini: createGeminiInterface,
};

const DEFINITIONS: Definition[] = [
	{
		id: "claude-cli",
		reason: (deps) =>
			deps.which("claude") ? null : "Claude Code is not installed. Install it and log in, then reopen OpenAEO.",
		build: async (deps) => createClaudeCli({ model: await setting(deps, "claude.model") }),
	},
	{
		id: "codex-cli",
		reason: async (deps) => {
			if (await interfaceKey(deps))
				return "Not used while DataForSEO collects ChatGPT answers from the real interface.";
			return deps.which("codex") ? null : "The Codex CLI is not installed. Install it and log in, then reopen OpenAEO.";
		},
		build: async (deps) => createCodexCli({ model: await setting(deps, "codex.model") }),
	},
	...API_ENGINES.map(
		(api): Definition => ({
			id: api.id,
			reason: async (deps) =>
				(api.id in COLLECTORS && (await interfaceKey(deps))) || (await setting(deps, `${api.id}.apiKey`))
					? null
					: `Add your ${api.name} API key to use this engine.`,
			build: async (deps) => {
				const collect = COLLECTORS[api.id];
				const key = await interfaceKey(deps);
				if (collect && key) return collect({ apiKey: key });
				const options = {
					apiKey: (await setting(deps, `${api.id}.apiKey`)) ?? "",
					model: (await setting(deps, `${api.id}.model`)) ?? api.model,
				};
				if (api.id === "openai") return createOpenAI(options);
				if (api.id === "anthropic") return createAnthropic(options);
				if (api.id === "xai") return createXai(options);
				if (api.id === "gemini") return createGemini(options);
				return createPerplexity(options);
			},
		}),
	),
	{
		id: "google_ai_mode",
		reason: async (deps) => ((await interfaceKey(deps)) ? null : "Add your DataForSEO key to use this engine."),
		build: async (deps) => createGoogleAiMode({ apiKey: (await interfaceKey(deps)) ?? "" }),
	},
];

const enabled = async (deps: EngineDeps, id: EngineId) =>
	(await deps.store.settings.get(`engine.${id}.enabled`)) !== "false";

export async function detectEngines(deps: EngineDeps): Promise<EngineStatus[]> {
	const collecting = Boolean(await interfaceKey(deps));
	return Promise.all(
		DEFINITIONS.map(async (definition): Promise<EngineStatus> => {
			const reason = await definition.reason(deps);
			const viaInterface = definition.id === "google_ai_mode" || (collecting && definition.id in COLLECTORS);
			return {
				id: definition.id,
				label:
					(viaInterface ? INTERFACE_LABELS[definition.id] : undefined) ?? ENGINE_LABELS[definition.id] ?? definition.id,
				available: reason === null,
				reason,
				enabled: await enabled(deps, definition.id),
				api: apiOf(definition.id),
				collected: definition.id.endsWith("-cli") ? "app" : viaInterface ? "interface" : "api",
			};
		}),
	);
}

export async function buildProviders(deps: EngineDeps): Promise<Provider[]> {
	const providers: Provider[] = [];
	for (const definition of DEFINITIONS) {
		if ((await definition.reason(deps)) !== null || !(await enabled(deps, definition.id))) continue;
		providers.push(await definition.build(deps));
	}
	return providers;
}

export const buildAssistants = (deps: EngineDeps): Promise<Provider[]> => buildProviders({ ...deps, collect: false });
