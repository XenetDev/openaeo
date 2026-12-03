import { expect, test } from "bun:test";
import { areasOf, CHECKS, inArea } from "../src/audit/catalog";
import type { Fetched } from "../src/audit/fetch";
import { parsePage } from "../src/audit/page";
import { runAudit } from "../src/audit/run";
import { checkSearchPage, checkSearchSite, sitemapsIn } from "../src/audit/search-checks";

const NOW = Date.parse("2026-11-24T00:00:00Z");
const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
const TITLE = "A page title of a sensible length";
const DESCRIPTION = "A meta description that is long enough to say what this page answers for the reader.";

function good(url: string, o: { title?: string; description?: string; body?: string; head?: string } = {}): string {
	return `<html lang="en"><head><title>${o.title ?? `${TITLE} ${url}`}</title>
<meta name="description" content="${o.description ?? `${DESCRIPTION} ${url}`}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:title" content="t"><meta property="og:image" content="https://acme.com/i.png">
<link rel="canonical" href="${url}">${o.head ?? ""}
<script type="application/ld+json">{"@type":"Organization","name":"Acme"}</script></head>
<body><h1>Heading for ${url}</h1><p>${words(200)}</p>${o.body ?? ""}</body></html>`;
}

type Entry = string | { status?: number; text?: string; type?: string; robotsTag?: string; redirects?: string[] };

function site(pages: Record<string, Entry>, delayMs = 0) {
	const calls: string[] = [];
	const get = async (url: string): Promise<Fetched> => {
		calls.push(url);
		if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
		const entry = pages[url];
		const page = typeof entry === "string" ? { text: entry } : entry;
		if (!page) return { url, status: 404, contentType: "text/html", text: "<html></html>", redirects: [] };
		return {
			url,
			status: page.status ?? 200,
			contentType:
				page.type ?? (url.endsWith(".txt") ? "text/plain" : url.endsWith(".xml") ? "application/xml" : "text/html"),
			text: page.text ?? "",
			redirects: page.redirects ?? [],
			robotsTag: page.robotsTag,
		};
	};
	return { get, calls };
}

const sitemap = (...urls: string[]) => `<urlset>${urls.map((url) => `<url><loc>${url}</loc></url>`).join("")}</urlset>`;
const ROBOTS = "User-agent: *\nAllow: /\nSitemap: https://acme.com/sitemap.xml";
const ids = (findings: { checkId: string; url: string }[], url?: string) =>
	[...new Set(findings.filter((f) => !url || f.url === url).map((f) => f.checkId))].sort();
const searchIds = (findings: { checkId: string; url: string }[], url?: string) =>
	ids(findings, url).filter((id) => inArea(id, "search") && !inArea(id, "ai"));

test("every check belongs to an area, and the checks that existed before stay in the AI area", () => {
	for (const id of [
		"crawler-blocked",
		"llms-txt-missing",
		"js-only-content",
		"missing-title-or-description",
		"no-structured-data",
		"no-h1",
		"no-direct-answer",
		"stale-content",
	])
		expect(areasOf(id)).toContain("ai");
	expect(areasOf("no-canonical")).toEqual(["search"]);
	for (const id of ["noindex", "search-bot-blocked", "sitemap-missing", "not-https"])
		expect(areasOf(id)).toEqual(["ai", "search"]);
	expect(areasOf("something-new")).toEqual(["ai"]);
	expect(Object.values(CHECKS).every((entry) => entry.areas.length > 0)).toBe(true);
});

test("a page's search details are read from its head and images", () => {
	const page = parsePage(
		"https://acme.com/pricing",
		`<html lang="en-GB"><head><title>Pricing</title>
<link rel="Canonical" href="/pricing/"><link rel="alternate" hreflang="de" href="https://acme.com/de/pricing">
<meta name="robots" content="NOINDEX, follow"><meta name="viewport" content="width=device-width">
<meta property="og:title" content="Pricing"><script src="http://cdn.example/a.js"></script></head>
<body><h1>One</h1><h1>Two</h1><img src="/a.png"><img src="http://x.example/b.png" alt=""><img src="/c.png" alt="A chart"></body></html>`,
	);
	expect(page).toMatchObject({
		canonical: "https://acme.com/pricing/",
		lang: "en-GB",
		robots: "noindex, follow",
		hreflang: [{ lang: "de", href: "https://acme.com/de/pricing" }],
		ogTitle: true,
		ogImage: false,
		viewport: true,
		images: 3,
		imagesMissingAlt: 1,
		h1Count: 2,
		insecure: 2,
	});
});

test("a well-made page has no search findings, and each problem is reported once", () => {
	const url = "https://acme.com/guide";
	const clean = parsePage(url, good(url));
	expect(checkSearchPage(clean, { redirects: [] }, true)).toEqual([]);

	const bad = parsePage(
		url,
		`<html><head><title>Hi</title><meta name="description" content="Short."><meta name="robots" content="noindex">
<link rel="canonical" href="https://acme.com/other"><link rel="alternate" hreflang="fr" href="https://acme.com/fr">
<link rel="stylesheet" href="http://cdn.example/a.css"></head>
<body><h1>A</h1><h1>B</h1><img src="/a.png"><p>${words(30)}</p></body></html>`,
	);
	const found = checkSearchPage(bad, { redirects: ["https://acme.com/a", "https://acme.com/guide"] }, true);
	expect(ids(found)).toEqual(
		[
			"canonical-mismatch",
			"description-length",
			"hreflang-no-self",
			"images-missing-alt",
			"mixed-content",
			"multiple-h1",
			"no-lang",
			"no-open-graph",
			"no-viewport",
			"noindex",
			"redirect-chain",
			"thin-content",
			"title-length",
		].sort(),
	);
	expect(found.find((f) => f.checkId === "noindex")?.severity).toBe("high");
	expect(found.every((f) => f.url === url)).toBe(true);
});

test("noindex set in a response header is found, and matters less off the sitemap", () => {
	const url = "https://acme.com/thanks";
	const page = parsePage(url, good(url));
	const [finding] = checkSearchPage(page, { redirects: [], robotsTag: "noindex" }, false);
	expect(finding).toMatchObject({ checkId: "noindex", severity: "medium" });
	expect(finding?.evidence).toContain("X-Robots-Tag");
	expect(checkSearchPage(page, { redirects: [], robotsTag: "max-snippet:-1" }, false)).toEqual([]);
});

test("a trailing slash is not a canonical mismatch, and a missing canonical is a small finding", () => {
	const url = "https://acme.com/guide/";
	const same = parsePage(url, good("https://acme.com/guide"));
	expect(ids(checkSearchPage(same, { redirects: [] }, true))).toEqual([]);
	const none = parsePage(url, good(url).replace(/<link rel="canonical"[^>]*>/, ""));
	expect(checkSearchPage(none, { redirects: [] }, true)).toMatchObject([{ checkId: "no-canonical", severity: "low" }]);
});

test("the site is checked for search bots, HTTPS and a sitemap", () => {
	const robots = (text: string): Fetched => ({
		url: "https://acme.com/robots.txt",
		status: 200,
		contentType: "text/plain",
		text,
		redirects: [],
	});
	expect(sitemapsIn(robots("Sitemap: https://acme.com/a.xml\nsitemap:https://acme.com/b.xml"))).toEqual([
		"https://acme.com/a.xml",
		"https://acme.com/b.xml",
	]);
	expect(checkSearchSite({ origin: "https://acme.com", robots: robots(ROBOTS), sitemapFound: true })).toEqual([]);

	const blocked = checkSearchSite({
		origin: "http://acme.com",
		robots: robots("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /"),
		sitemapFound: false,
	});
	expect(blocked.map((f) => [f.checkId, f.severity])).toEqual([
		["not-https", "high"],
		["search-bot-blocked", "high"],
		["sitemap-missing", "medium"],
	]);
	expect(blocked[1]?.title).toBe("robots.txt blocks Googlebot (Google)");

	const quiet = checkSearchSite({
		origin: "http://localhost:3000",
		robots: robots("User-agent: *\nAllow: /"),
		sitemapFound: true,
	});
	expect(quiet.map((f) => f.checkId)).toEqual(["sitemap-not-in-robots"]);
});

test("an audit finds duplicates, broken links, dead sitemap pages and orphans across pages", async () => {
	const A = "https://acme.com/a";
	const B = "https://acme.com/b";
	const C = "https://acme.com/c";
	const GONE = "https://acme.com/gone";
	const { get } = site({
		"https://acme.com/": good("https://acme.com/", { body: `<a href="/a">A</a><a href="/b">B</a>` }),
		"https://acme.com/robots.txt": ROBOTS,
		"https://acme.com/llms.txt": "# Acme",
		"https://acme.com/sitemap.xml": sitemap(A, B, C, GONE),
		[A]: good(A, { title: "The same title on two pages", body: `<a href="/missing">dead</a><a href="/b">B</a>` }),
		[B]: good(B, { title: "The same title on two pages", description: `${DESCRIPTION} shared` }),
		[C]: good(C, { description: `${DESCRIPTION} shared` }),
	});
	const result = await runAudit({ url: "acme.com", get, now: () => NOW });

	expect(searchIds(result.findings, A)).toEqual(["broken-internal-link", "duplicate-title"]);
	expect(searchIds(result.findings, B)).toEqual(["duplicate-description", "duplicate-title"]);
	expect(searchIds(result.findings, C)).toEqual(["duplicate-description", "orphan-page"]);
	expect(searchIds(result.findings, GONE)).toEqual(["sitemap-broken-page"]);
	expect(result.findings.find((f) => f.checkId === "broken-internal-link")?.evidence).toContain(
		"https://acme.com/missing (404)",
	);
	expect(result.pages.map((p) => p.url)).toEqual(["https://acme.com/", A, B, C, GONE]);
	expect(result.skipped).toEqual([]);
});

test("search problems lower the Search score and leave the AI score alone", async () => {
	const A = "https://acme.com/a";
	const pages = (extra: string) => ({
		"https://acme.com/": good("https://acme.com/", { body: `<a href="/a">A</a>` }),
		"https://acme.com/robots.txt": ROBOTS,
		"https://acme.com/llms.txt": "# Acme",
		"https://acme.com/sitemap.xml": sitemap(A),
		[A]: good(A, { head: extra }),
	});
	const clean = await runAudit({ url: "acme.com", get: site(pages("")).get, now: () => NOW });
	const flawed = await runAudit({
		url: "acme.com",
		get: site(pages(`<link rel="alternate" hreflang="fr" href="https://acme.com/fr/a">`)).get,
		now: () => NOW,
	});
	expect(searchIds(flawed.findings)).toEqual(["hreflang-no-self"]);
	expect(flawed.score).toBe(clean.score);
	expect(flawed.scores.ai).toBe(clean.scores.ai);
	expect(flawed.scores.search).toBeLessThan(clean.scores.search);
	expect(clean.scores.search).toBe(100);
});

test("an audit follows links beyond the sitemap, and a dead link is not counted as an unread page", async () => {
	const A = "https://acme.com/a";
	const EXTRA = "https://acme.com/extra";
	const DEEP = "https://acme.com/deep";
	const { get } = site({
		"https://acme.com/": good("https://acme.com/", { body: `<a href="/a">A</a>` }),
		"https://acme.com/robots.txt": ROBOTS,
		"https://acme.com/sitemap.xml": sitemap(A),
		[A]: good(A, { body: `<a href="/extra">more</a><a href="/nowhere">dead</a><a href="/file.pdf">pdf</a>` }),
		[EXTRA]: good(EXTRA, { body: `<a href="/deep">deep</a>` }),
		[DEEP]: good(DEEP),
	});
	const result = await runAudit({ url: "acme.com", get, now: () => NOW });
	expect(result.pages.map((p) => p.url)).toEqual(["https://acme.com/", A, EXTRA, DEEP]);
	expect(result.pages.every((p) => !p.error)).toBe(true);
	expect(searchIds(result.findings, A)).toContain("broken-internal-link");

	const capped = await runAudit({ url: "acme.com", get, now: () => NOW, maxPages: 3 });
	expect(capped.pages.map((p) => p.url)).toEqual(["https://acme.com/", A, EXTRA]);
	expect(capped.skipped).toEqual([]);
	expect(ids(capped.findings)).not.toContain("orphan-page");
});

test("a sitemap named only in robots.txt is used", async () => {
	const A = "https://acme.com/a";
	const { get } = site({
		"https://acme.com/": good("https://acme.com/"),
		"https://acme.com/robots.txt": "User-agent: *\nAllow: /\nSitemap: https://acme.com/pages.xml",
		"https://acme.com/pages.xml": sitemap(A),
		[A]: good(A),
	});
	const result = await runAudit({ url: "acme.com", get, now: () => NOW });
	expect(result.pages.map((p) => p.url)).toEqual(["https://acme.com/", A]);
	expect(ids(result.findings)).not.toContain("sitemap-missing");
});

test("an audit that runs out of time keeps what it read and lists the rest as skipped", async () => {
	const urls = Array.from({ length: 12 }, (_, index) => `https://acme.com/p${index}`);
	const { get } = site(
		{
			"https://acme.com/": good("https://acme.com/"),
			"https://acme.com/robots.txt": ROBOTS,
			"https://acme.com/sitemap.xml": sitemap(...urls),
			...Object.fromEntries(urls.map((url) => [url, good(url)])),
		},
		30,
	);
	const result = await runAudit({ url: "acme.com", get, now: () => NOW, concurrency: 2, deadlineMs: 50 });
	expect(result.pages.length).toBeGreaterThan(1);
	expect(result.pages.length).toBeLessThan(13);
	expect(result.pages.length - 1 + result.skipped.length).toBe(12);
	expect(result.scores.ai).toBeGreaterThan(0);
	expect(ids(result.findings)).not.toContain("orphan-page");
});

test("a brief for an audit without the Search area gives one score", async () => {
	const { buildFixBrief } = await import("../src/audit/brief");
	const result = await runAudit({
		url: "acme.com",
		get: site({ "https://acme.com/": good("https://acme.com/") }).get,
		now: () => NOW,
	});
	expect(buildFixBrief(result)).toContain(
		`Score: ${result.scores.ai}/100 for AI, ${result.scores.search}/100 for search`,
	);
	const brief = buildFixBrief({ ...result, areas: ["ai"] });
	expect(brief).toContain(`Score: ${result.scores.ai}/100 · `);
	expect(brief).not.toContain("for search");
});
