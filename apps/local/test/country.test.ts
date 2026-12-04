import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Answer, Provider, UserLocation } from "@openaeo/engine";
import { askContext } from "../src/ask";
import { brandQuestion, runBrandCheck } from "../src/brand-check";
import type { CompetitorContext } from "../src/competitor-ideas";
import { COUNTRIES, COUNTRY_CODES, countryName, isCountry } from "../src/countries";
import { cleanCountry, placeOf, userLocationOf } from "../src/location";
import { createRunService } from "../src/runs";
import { createHandler } from "../src/server/handler";
import { CompetitorIdeasSchema, CountrySchema, ProjectSchema } from "../src/server/schemas";
import { openDb } from "../src/store/db";
import { createStore } from "../src/store/store";
import { guessCountry, placeChosen } from "../web/src/app/place";
import { freshStore, seed } from "./helpers";
import { mcp } from "./mcp-helpers";

function located(reply = "Pipedrive.") {
	const seen: { prompt: string; location: UserLocation | undefined }[] = [];
	const provider: Provider = {
		id: "openai",
		async ask(prompt, opts): Promise<Answer> {
			seen.push({ prompt, location: opts?.location });
			return {
				engine: "openai",
				model: null,
				text: reply,
				citations: [],
				sources: [],
				searched: false,
				usage: null,
				durationMs: 1,
			};
		},
	};
	return { provider, seen };
}

test("every country has a two-letter code and an English name", () => {
	expect(COUNTRY_CODES.length).toBe(249);
	expect(new Set(COUNTRY_CODES).size).toBe(249);
	expect(COUNTRY_CODES.every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
	expect(COUNTRIES.every((country) => country.name.length > 2 && country.name !== country.code)).toBe(true);
	expect(countryName("GB")).toBe("United Kingdom");
	expect(countryName("NG")).toBe("Nigeria");
	expect(COUNTRIES.map((country) => country.name)).toEqual(
		COUNTRIES.map((country) => country.name).sort((a, b) => a.localeCompare(b, "en")),
	);
});

test("a code that is not a country is refused", () => {
	expect(isCountry("GB")).toBe(true);
	expect(["gb", "UK", "ZZ", "EU", "GBR", ""].map(isCountry)).toEqual([false, false, false, false, false, false]);
	expect(countryName("ZZ")).toBe("");
	expect(cleanCountry(" gb ")).toBe("GB");
	expect(cleanCountry("Britain")).toBe("");
});

test("a place reads as city and country, country alone, or the older free text", () => {
	expect(placeOf({ location: "London", country: "GB" })).toBe("London, United Kingdom");
	expect(placeOf({ location: "", country: "NG" })).toBe("Nigeria");
	expect(placeOf({ location: "Cape Town, South Africa", country: "" })).toBe("Cape Town, South Africa");
	expect(placeOf({ location: "", country: "" })).toBe("");
});

test("engines are given a location only when a country is set", () => {
	expect(userLocationOf({ location: "London", country: "GB" })).toEqual({ country: "GB", city: "London" });
	expect(userLocationOf({ location: "", country: "NG" })).toEqual({ country: "NG" });
	expect(userLocationOf({ location: "Florida", country: "" })).toBeUndefined();
	expect(userLocationOf({ location: "", country: "ZZ" })).toBeUndefined();
});

test("the API takes a country code in any case and refuses anything else", () => {
	expect(CountrySchema.parse(" gb ")).toBe("GB");
	expect(CountrySchema.parse("")).toBe("");
	expect(CountrySchema.safeParse("United Kingdom").success).toBe(false);
	expect(CountrySchema.safeParse("ZZ").success).toBe(false);
	expect(ProjectSchema.parse({ name: "Xenet" }).country).toBeUndefined();
	expect(ProjectSchema.parse({ name: "Xenet", country: "ng" }).country).toBe("NG");
	expect(ProjectSchema.safeParse({ name: "Xenet", country: "Nigeria" }).success).toBe(false);
	expect(CompetitorIdeasSchema.parse({ name: "Xenet", country: "za" }).country).toBe("ZA");
});

test("a brand keeps its country, and saving other details does not clear it", () => {
	const store = freshStore();
	const created = store.projects.create({ name: "Xenet", aliases: [], domains: [], location: "London", country: "gb" });
	expect(created.country).toBe("GB");
	expect(store.projects.get(created.id)?.country).toBe("GB");
	expect(seed(store).country).toBe("");
	expect(store.projects.create({ name: "Bad", aliases: [], domains: [], country: "Britain" }).country).toBe("");
	const renamed = store.projects.update(created.id, { name: "Xenet AI", aliases: [], domains: [] });
	expect(renamed?.country).toBe("GB");
	expect(renamed?.location).toBe("London");
	expect(store.projects.update(created.id, { ...created, country: "NG" })?.country).toBe("NG");
	expect(store.projects.update(created.id, { ...created, country: "" })?.country).toBe("");
});

test("an older database gains the country without losing its location", async () => {
	const { Database } = await import("bun:sqlite");
	const dir = mkdtempSync(join(tmpdir(), "openaeo-country-"));
	try {
		const path = join(dir, "openaeo.db");
		const before = createStore(openDb(path));
		const project = before.projects.create({ name: "Xenet", aliases: [], domains: [], location: "Lagos, Nigeria" });
		const raw = new Database(path);
		raw.exec(
			"ALTER TABLE prompt DROP COLUMN wording; ALTER TABLE prompt DROP COLUMN kind; ALTER TABLE answer DROP COLUMN pick_reason; ALTER TABLE answer DROP COLUMN brand_pick; ALTER TABLE answer DROP COLUMN picks; ALTER TABLE brand_check DROP COLUMN wrong; ALTER TABLE brand_check DROP COLUMN question; ALTER TABLE brand_check DROP COLUMN kind; ALTER TABLE audit DROP COLUMN areas; ALTER TABLE audit DROP COLUMN scores; ALTER TABLE answer DROP COLUMN recommended; DROP TABLE chat; ALTER TABLE project DROP COLUMN other_meanings; ALTER TABLE project DROP COLUMN country; PRAGMA user_version = 8",
		);
		raw.close();
		const after = createStore(openDb(path)).projects.get(project.id);
		expect(after?.location).toBe("Lagos, Nigeria");
		expect(after?.country).toBe("");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the country can be set when a brand is created and changed later", async () => {
	const store = freshStore();
	const handler = createHandler({
		store,
		runs: createRunService({ store, providers: () => [] }),
		engines: () => [],
		token: "t",
		port: 4747,
		assets: () => null,
	});
	const call = async (method: string, path: string, body: unknown) => {
		const response = await handler(
			new Request(`http://127.0.0.1:4747${path}`, {
				method,
				headers: { host: "127.0.0.1:4747", "x-openaeo-token": "t", "content-type": "application/json" },
				body: JSON.stringify(body),
			}),
		);
		return {
			status: response.status,
			json: (await response.json()) as { project: { id: string; location: string; country: string } },
		};
	};
	const created = await call("POST", "/api/projects", { name: "Xenet", country: "gb", location: "London" });
	expect(created.json.project.country).toBe("GB");
	const id = created.json.project.id;
	const kept = await call("PATCH", `/api/projects/${id}`, { name: "Xenet AI", aliases: [], domains: [] });
	expect([kept.json.project.country, kept.json.project.location]).toEqual(["GB", "London"]);
	const changed = await call("PATCH", `/api/projects/${id}`, { name: "Xenet AI", country: "NG" });
	expect(changed.json.project.country).toBe("NG");
	expect((await call("PATCH", `/api/projects/${id}`, { name: "Xenet AI", country: "Nigeria" })).status).toBe(400);
	expect((await call("POST", "/api/projects", { name: "No country" })).json.project.country).toBe("");
});

test("a run asks each question as someone in the brand's city and country, and tells the engine where that is", async () => {
	const store = freshStore();
	const project = seed(store, ["best crm?"]);
	store.projects.update(project.id, { ...project, location: "London", country: "GB" });
	const engine = located();
	const runs = createRunService({ store, providers: () => [engine.provider] });
	await runs.wait((await runs.start(project.id)).id);
	expect(engine.seen).toEqual([
		{ prompt: "best crm?\n\nI am in London, United Kingdom.", location: { country: "GB", city: "London" } },
	]);
});

test("a brand with only the older free-text location still runs, with no location sent to the engine", async () => {
	const store = freshStore();
	const project = seed(store, ["best crm?"]);
	store.projects.update(project.id, { ...project, location: "Berlin, Germany" });
	const engine = located();
	const runs = createRunService({ store, providers: () => [engine.provider] });
	await runs.wait((await runs.start(project.id)).id);
	expect(engine.seen).toEqual([{ prompt: "best crm?\n\nI am in Berlin, Germany.", location: undefined }]);
});

test("the brand check and the assistant use the country", async () => {
	const store = freshStore();
	const seeded = seed(store);
	const project = store.projects.update(seeded.id, { ...seeded, location: "", country: "NG" });
	if (!project) throw new Error("missing project");
	expect(brandQuestion(project)).toEndWith("I am in Nigeria.");
	expect((await askContext(store, project)).facts).toContain("Location of the brand's buyers: Nigeria");

	const engine = located();
	const judge = located("{}");
	await runBrandCheck({ providers: [engine.provider], judge: judge.provider, project });
	expect(engine.seen.map((call) => call.location)).toEqual([{ country: "NG" }, { country: "NG" }, { country: "NG" }]);
});

test("the competitor search before a brand exists is told the country", async () => {
	const store = freshStore();
	const asked: CompetitorContext[] = [];
	const handler = createHandler({
		store,
		runs: createRunService({ store, providers: () => [] }),
		engines: () => [],
		token: "t",
		port: 4747,
		assets: () => null,
		competitorIdeas: async (context) => {
			asked.push(context);
			return [];
		},
	});
	const call = (body: unknown) =>
		handler(
			new Request("http://127.0.0.1:4747/api/competitor-ideas", {
				method: "POST",
				headers: { host: "127.0.0.1:4747", "x-openaeo-token": "t", "content-type": "application/json" },
				body: JSON.stringify(body),
			}),
		);
	expect((await call({ name: "Xenet", country: "gb", location: "London" })).status).toBe(200);
	expect((await call({ name: "Xenet", country: "ng" })).status).toBe(200);
	expect((await call({ name: "Xenet", location: "Florida" })).status).toBe(200);
	expect((await call({ name: "Xenet", country: "Britain" })).status).toBe(400);
	expect(asked.map((context) => context.location)).toEqual(["London, United Kingdom", "Nigeria", "Florida"]);
});

test("an agent can set and read a brand's country", async () => {
	const { call, store, project } = await mcp();
	expect((await call("get_brand")).text).toContain("Country: not set");
	expect((await call("update_brand", { country: "gb" })).isError).toBe(false);
	expect(store.projects.get(project.id)?.country).toBe("GB");
	expect((await call("get_brand")).text).toContain("Country: United Kingdom");

	await call("update_brand", { location: "London" });
	expect(store.projects.get(project.id)?.country).toBe("GB");
	expect((await call("update_brand", { country: "Britain" })).isError).toBe(true);
	await call("update_brand", { country: "" });
	expect(store.projects.get(project.id)?.country).toBe("");

	const created = await call("create_brand", { name: "Acme Studio", country: "PT", location: "Lisbon" });
	expect(created.text).toContain("Country: Portugal");
	expect(store.projects.list().find((p) => p.name === "Acme Studio")?.country).toBe("PT");
});

test("the country guess follows the time zone, not the browser language", () => {
	expect(guessCountry("Africa/Johannesburg", ["en-US", "en"])).toBe("ZA");
	expect(guessCountry("America/New_York", ["en-GB"])).toBe("US");
	expect(guessCountry("Europe/London", ["en-US"])).toBe("GB");
	expect(guessCountry("Not/AZone", ["en-GB"])).toBe("");
	expect(guessCountry("", [])).toBe("");
});

test("the setup step will not continue without a country", () => {
	expect(placeChosen("", "London")).toBeNull();
	expect(placeChosen("ZZ", "")).toBeNull();
	expect(placeChosen("GB", "  Greater   London ")).toEqual({ country: "GB", location: "Greater London" });
	expect(placeChosen("NG", "")).toEqual({ country: "NG", location: "" });
});

test("a run and the brand check ask an engine that takes the location itself without the place sentence", async () => {
	const store = freshStore();
	const seeded = seed(store, ["best crm?"]);
	const project = store.projects.update(seeded.id, { ...seeded, location: "", country: "NG" });
	if (!project) throw new Error("missing project");

	const engine = located();
	engine.provider.localizes = true;
	const runs = createRunService({ store, providers: () => [engine.provider] });
	await runs.wait((await runs.start(project.id)).id);
	expect(engine.seen).toEqual([{ prompt: "best crm?", location: { country: "NG" } }]);

	const checked = located();
	checked.provider.localizes = true;
	await runBrandCheck({ providers: [checked.provider], judge: checked.provider, project });
	expect(checked.seen[0]?.prompt).toBe(brandQuestion(project, true));
	expect(checked.seen[0]?.prompt).not.toContain("I am in");
	expect(checked.seen[0]?.location).toEqual({ country: "NG" });
});
