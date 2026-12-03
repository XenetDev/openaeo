import { expect, test } from "bun:test";
import { addChecks, areasOf, CHECKS, inArea } from "../src/audit/catalog";
import type { AuditExtension } from "../src/audit/extension";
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

test("every check belongs to an area, and a host's own checks are added without replacing the built-in ones", () => {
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
	for (const id of ["noindex", "search-bot-blocked", "sitemap-missing", "not-https"])
		expect(areasOf(id)).toEqual(["ai", "search"]);
	expect(areasOf("something-new")).toEqual(["ai"]);
	expect(Object.values(CHECKS).every((entry) => entry.areas.length > 0)).toBe(true);

	addChecks({ "host-only": { areas: ["search"] }, noindex: { areas: ["search"] } });
	expect(areasOf("host-only")).toEqual(["search"]);
	expect(areasOf("noindex")).toEqual(["ai", "search"]);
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

test("a page that asks not to be indexed is found, and matters less off the sitemap", () => {
	const url = "https://acme.com/thanks";
	const page = parsePage(url, good(url));
	expect(checkSearchPage(page, {}, true)).toEqual([]);

	const hidden = parsePage(url, good(url, { head: `<meta name="robots" content="noindex">` }));
	expect(checkSearchPage(hidden, {}, true)).toMatchObject([{ checkId: "noindex", severity: "high", url }]);

	const [finding] = checkSearchPage(page, { robotsTag: "noindex" }, false);
	expect(finding).toMatchObject({ checkId: "noindex", severity: "medium" });
	expect(finding?.evidence).toContain("X-Robots-Tag");
	expect(checkSearchPage(page, { robotsTag: "max-snippet:-1" }, false)).toEqual([]);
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
	expect(quiet).toEqual([]);
});

test("a host's own checks run on the site, each page and across pages, and count in their own area", async () => {
	const A = "https://acme.com/a";
	const pages = {
		"https://acme.com/": good("https://acme.com/", { body: `<a href="/a">A</a><a href="/missing">dead</a>` }),
		"https://acme.com/robots.txt": ROBOTS,
		"https://acme.com/llms.txt": "# Acme",
		"https://acme.com/sitemap.xml": sitemap(A),
		[A]: good(A),
	};
	const seen: string[] = [];
	const finding = (checkId: string, url: string) => ({
		checkId,
		severity: "medium" as const,
		url,
		title: checkId,
		evidence: "",
		fix: "",
	});
	const extra: AuditExtension = {
		checks: { "host-site": { areas: ["search"], site: true }, "host-page": { areas: ["search"] } },
		site: (input) => {
			seen.push(`site ${input.origin} sitemap=${input.sitemapFound}`);
			return [finding("host-site", `${input.origin}/`)];
		},
		page: (page, fetched, inSitemap) => {
			seen.push(`page ${page.url} ${fetched.status} sitemap=${inSitemap}`);
			return page.url === A ? [finding("host-page", page.url)] : [];
		},
		across: (input) => {
			seen.push(
				`across ${input.pages.length} complete=${input.complete} dead=${input.statusOf("https://acme.com/missing")}`,
			);
			return [];
		},
	};
	const plain = await runAudit({ url: "acme.com", get: site(pages).get, now: () => NOW });
	const extended = await runAudit({ url: "acme.com", get: site(pages).get, now: () => NOW, extra });

	expect(seen).toEqual([
		"site https://acme.com sitemap=true",
		"page https://acme.com/ 200 sitemap=true",
		"page https://acme.com/a 200 sitemap=true",
		"across 2 complete=true dead=404",
	]);
	expect(searchIds(plain.findings)).toEqual([]);
	expect(searchIds(extended.findings)).toEqual(["host-page", "host-site"]);
	expect(plain.scores.search).toBe(100);
	expect(extended.scores.search).toBeLessThan(100);
	expect(extended.score).toBe(plain.score);
	expect(extended.scores.ai).toBe(plain.scores.ai);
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

	const capped = await runAudit({ url: "acme.com", get, now: () => NOW, maxPages: 3 });
	expect(capped.pages.map((p) => p.url)).toEqual(["https://acme.com/", A, EXTRA]);
	expect(capped.skipped).toEqual([]);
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
