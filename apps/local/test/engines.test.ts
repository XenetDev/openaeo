import { expect, test } from "bun:test";
import { buildAssistants, buildProviders, detectEngines } from "../src/engines";
import { freshStore } from "./helpers";

const which = (found: string[]) => (bin: string) => (found.includes(bin) ? `/usr/bin/${bin}` : null);

test("installed tools are available and enabled by default", async () => {
	const engines = await detectEngines({ store: freshStore(), which: which(["claude", "codex"]) });
	expect(engines.map((e) => [e.id, e.label, e.available, e.enabled])).toEqual([
		["claude-cli", "Claude", true, true],
		["codex-cli", "ChatGPT (Codex)", true, true],
		["openai", "OpenAI API", false, true],
		["anthropic", "Anthropic API", false, true],
		["xai", "Grok (xAI API)", false, true],
		["gemini", "Gemini API", false, true],
		["perplexity", "Perplexity API", false, true],
		["google_ai_mode", "Google AI Mode", false, true],
	]);
	expect(engines[0]?.reason).toBeNull();
	expect(engines.map((e) => e.collected)).toEqual(["app", "app", "api", "api", "api", "api", "api", "interface"]);
});

test("a missing tool says what to install", async () => {
	const engines = await detectEngines({ store: freshStore(), which: which(["codex"]) });
	const claude = engines.find((e) => e.id === "claude-cli");
	expect(claude?.available).toBe(false);
	expect(claude?.reason).toMatch(/Claude Code/);
	expect((await buildProviders({ store: freshStore(), which: which(["codex"]) })).map((p) => p.id)).toEqual([
		"codex-cli",
	]);
});

test("a disabled engine is left out of runs but still listed", async () => {
	const store = freshStore();
	store.settings.set("engine.codex-cli.enabled", "false");
	const deps = { store, which: which(["claude", "codex"]) };
	expect((await detectEngines(deps)).find((e) => e.id === "codex-cli")).toMatchObject({
		available: true,
		enabled: false,
	});
	expect((await buildProviders(deps)).map((p) => p.id)).toEqual(["claude-cli"]);
});

test("an API engine is ready as soon as it has a key, using a default model", async () => {
	const store = freshStore();
	const deps = { store, which: which([]) };
	expect((await detectEngines(deps)).find((e) => e.id === "xai")).toMatchObject({ available: false });
	expect((await detectEngines(deps)).find((e) => e.id === "xai")?.reason).toMatch(/xAI \(Grok\) API key/);
	store.settings.set("xai.apiKey", "xai-1");
	store.settings.set("openai.apiKey", "sk-1");
	expect((await detectEngines(deps)).find((e) => e.id === "xai")).toMatchObject({ available: true, reason: null });
	expect((await buildProviders(deps)).map((p) => p.id)).toEqual(["openai", "xai"]);
});

test("with nothing installed there are no providers", async () => {
	expect(await buildProviders({ store: freshStore(), which: which([]) })).toEqual([]);
});

test("a DataForSEO key collects ChatGPT and Gemini from the real interface and adds Google AI Mode", async () => {
	const store = freshStore();
	store.settings.set("dataforseo.apiKey", "a2V5");
	store.settings.set("openai.apiKey", "sk-1");
	store.settings.set("xai.apiKey", "xai-1");
	const deps = { store, which: which(["claude", "codex"]) };

	const engines = await detectEngines(deps);
	expect(engines.map((e) => [e.id, e.label, e.available, e.collected])).toEqual([
		["claude-cli", "Claude", true, "app"],
		["codex-cli", "ChatGPT (Codex)", false, "app"],
		["openai", "ChatGPT", true, "interface"],
		["anthropic", "Anthropic API", false, "api"],
		["xai", "Grok (xAI API)", true, "api"],
		["gemini", "Gemini", true, "interface"],
		["perplexity", "Perplexity API", false, "api"],
		["google_ai_mode", "Google AI Mode", true, "interface"],
	]);
	expect(engines.find((e) => e.id === "codex-cli")?.reason).toMatch(/DataForSEO collects ChatGPT answers/);

	const providers = await buildProviders(deps);
	expect(providers.map((p) => p.id)).toEqual(["claude-cli", "openai", "xai", "gemini", "google_ai_mode"]);

	const asked: string[] = [];
	const real = globalThis.fetch;
	globalThis.fetch = (async (input: string | URL | Request) => {
		asked.push(new URL(String(input)).host);
		return new Response(JSON.stringify({ status_code: 40100, status_message: "Not authorized." }), { status: 401 });
	}) as typeof fetch;
	try {
		for (const id of ["openai", "gemini", "google_ai_mode", "xai"])
			await providers
				.find((p) => p.id === id)
				?.ask("q")
				.catch(() => {});
	} finally {
		globalThis.fetch = real;
	}
	expect(asked).toEqual(["api.dataforseo.com", "api.dataforseo.com", "api.dataforseo.com", "api.x.ai"]);
});

test("without a DataForSEO key the OpenAI and Gemini keys are used as before", async () => {
	const store = freshStore();
	store.settings.set("openai.apiKey", "sk-1");
	store.settings.set("gemini.apiKey", "g-1");
	const deps = { store, which: which(["codex"]) };

	const engines = await detectEngines(deps);
	expect(engines.find((e) => e.id === "openai")).toMatchObject({ label: "OpenAI API", collected: "api" });
	expect(engines.find((e) => e.id === "codex-cli")).toMatchObject({ available: true, reason: null });
	expect(engines.find((e) => e.id === "google_ai_mode")?.reason).toMatch(/DataForSEO key/);
	expect((await buildProviders(deps)).map((p) => p.id)).toEqual(["codex-cli", "openai", "gemini"]);

	const asked: string[] = [];
	const real = globalThis.fetch;
	globalThis.fetch = (async (input: string | URL | Request) => {
		asked.push(new URL(String(input)).host);
		return new Response("{}", { status: 401 });
	}) as typeof fetch;
	try {
		for (const provider of (await buildProviders(deps)).filter((p) => p.id !== "codex-cli"))
			await provider.ask("q").catch(() => {});
	} finally {
		globalThis.fetch = real;
	}
	expect(asked).toEqual(["api.openai.com", "generativelanguage.googleapis.com"]);
});

test("the app's own analysis never goes through the interface collectors", async () => {
	const store = freshStore();
	store.settings.set("dataforseo.apiKey", "a2V5");
	store.settings.set("openai.apiKey", "sk-1");
	const deps = { store, which: which(["codex"]) };

	expect((await buildProviders(deps)).map((p) => p.id)).toEqual(["openai", "gemini", "google_ai_mode"]);
	expect((await buildAssistants(deps)).map((p) => p.id)).toEqual(["codex-cli", "openai"]);

	store.settings.remove("openai.apiKey");
	expect((await buildAssistants({ store, which: which([]) })).map((p) => p.id)).toEqual([]);
});
