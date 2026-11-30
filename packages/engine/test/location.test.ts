import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAnthropic } from "../src/providers/anthropic";
import { createGemini } from "../src/providers/gemini";
import { createOpenAI } from "../src/providers/openai";
import { createPerplexity } from "../src/providers/perplexity";
import { createXai } from "../src/providers/xai";
import { run } from "../src/run";
import type { Answer, Provider, UserLocation } from "../src/types";

type Tool = Record<string, unknown>;

const message = { type: "message", content: [{ type: "output_text", text: "Pipedrive is a solid pick." }] };
const openai = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "openai-response.json"), "utf8"));
const xai = { model: "grok-4.7", output: [message], usage: {} };
const perplexity = { model: "perplexity/sonar", output: [message], usage: {} };
const anthropic = { model: "claude-sonnet-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "Hi." }] };
const gemini = { candidates: [{ content: { parts: [{ text: "Hi." }] } }] };

const located = (tool: Tool | undefined) => tool !== undefined && "user_location" in tool;

function fake(payload: unknown, rejectLocation = false) {
	const tools: (Tool | undefined)[] = [];
	const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
		const tool = (JSON.parse(String(init?.body)).tools as Tool[] | undefined)?.[0];
		tools.push(tool);
		if (rejectLocation && located(tool))
			return new Response(JSON.stringify({ error: { message: "Unsupported country." } }), { status: 400 });
		return new Response(JSON.stringify(payload), { status: 200 });
	}) as typeof fetch;
	return { fetcher, tools };
}

const london: UserLocation = { country: "GB", city: "London" };
const nigeria: UserLocation = { country: "NG" };

const adapters: {
	name: string;
	payload: unknown;
	create: (fetcher: typeof fetch) => Provider;
	shape: (location: UserLocation) => unknown;
}[] = [
	{
		name: "OpenAI",
		payload: openai,
		create: (fetcher) => createOpenAI({ apiKey: "k", model: "m", fetch: fetcher }),
		shape: (location) => ({ type: "approximate", ...location }),
	},
	{
		name: "Anthropic",
		payload: anthropic,
		create: (fetcher) => createAnthropic({ apiKey: "k", fetch: fetcher }),
		shape: (location) => ({ type: "approximate", ...location }),
	},
	{
		name: "xAI",
		payload: xai,
		create: (fetcher) => createXai({ apiKey: "k", fetch: fetcher }),
		shape: (location) => ({ type: "approximate", ...location }),
	},
	{
		name: "Perplexity",
		payload: perplexity,
		create: (fetcher) => createPerplexity({ apiKey: "k", fetch: fetcher }),
		shape: (location) => ({ ...location }),
	},
];

for (const adapter of adapters) {
	test(`${adapter.name}: sends the location on its web search tool`, async () => {
		const withCity = fake(adapter.payload);
		await adapter.create(withCity.fetcher).ask("best crm?", { location: london });
		expect(withCity.tools.map((tool) => tool?.user_location)).toEqual([adapter.shape(london)]);

		const countryOnly = fake(adapter.payload);
		await adapter.create(countryOnly.fetcher).ask("best crm?", { location: nigeria });
		expect(countryOnly.tools.map((tool) => tool?.user_location)).toEqual([adapter.shape(nigeria)]);
	});

	test(`${adapter.name}: sends no location when none is given`, async () => {
		const f = fake(adapter.payload);
		await adapter.create(f.fetcher).ask("best crm?");
		expect(f.tools.map(located)).toEqual([false]);
	});

	test(`${adapter.name}: asks again without the location when it is refused`, async () => {
		const f = fake(adapter.payload, true);
		const answer = await adapter.create(f.fetcher).ask("best crm?", { location: london });
		expect(f.tools.map(located)).toEqual([true, false]);
		expect(answer.text.length).toBeGreaterThan(0);
	});
}

test("Gemini: the request is the same with or without a location", async () => {
	const plain = fake(gemini);
	await createGemini({ apiKey: "k", fetch: plain.fetcher }).ask("best crm?");
	const given = fake(gemini);
	await createGemini({ apiKey: "k", fetch: given.fetcher }).ask("best crm?", { location: london });
	expect(given.tools).toEqual(plain.tools);
});

test("a run passes its location to every ask", async () => {
	const seen: (UserLocation | undefined)[] = [];
	const provider: Provider = {
		id: "openai",
		async ask(prompt, opts): Promise<Answer> {
			seen.push(opts?.location);
			return {
				engine: "openai",
				model: null,
				text: prompt,
				citations: [],
				sources: [],
				searched: false,
				usage: null,
				durationMs: 1,
			};
		},
	};
	for await (const _ of run({ prompts: ["a", "b"], providers: [provider], location: london }));
	expect(seen).toEqual([london, london]);
});
