import { type Finding, quote, type Severity } from "./checks";
import type { Fetched } from "./fetch";
import type { PageModel } from "./page";
import { parseRobots, robotsAllows } from "./robots";

export const SEARCH_BOTS: { id: string; operator: string }[] = [
	{ id: "Googlebot", operator: "Google" },
	{ id: "Bingbot", operator: "Bing" },
];

export const NOINDEX = /(^|[\s,])(noindex|none)([\s,]|$)/i;
const LOCAL = /^(localhost|127\.|\[?::1)/;

export const sameAddress = (a: string, b: string): boolean => normalAddress(a) === normalAddress(b);

export function normalAddress(address: string): string {
	try {
		const url = new URL(address);
		url.hash = "";
		const path = url.pathname.replace(/\/+$/, "") || "/";
		return `${url.protocol}//${url.host.toLowerCase()}${path}${url.search}`;
	} catch {
		return address;
	}
}

const usable = (file: Fetched | null): file is Fetched =>
	file !== null && file.status >= 200 && file.status < 300 && !/html/i.test(file.contentType);

export const sitemapsIn = (robots: Fetched | null): string[] =>
	usable(robots) ? [...robots.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((hit) => hit[1] ?? "") : [];

export function checkSearchSite(input: { origin: string; robots: Fetched | null; sitemapFound: boolean }): Finding[] {
	const findings: Finding[] = [];
	const robotsUrl = `${input.origin}/robots.txt`;
	let host = "";
	try {
		host = new URL(input.origin).hostname;
	} catch {}

	if (input.origin.startsWith("http://") && !LOCAL.test(host))
		findings.push({
			checkId: "not-https",
			severity: "high",
			url: `${input.origin}/`,
			title: "The site does not use HTTPS",
			evidence: `The site loads at ${input.origin}, without encryption. Browsers mark it "Not secure" and search engines prefer HTTPS.`,
			fix: "Install a certificate, serve every page over https, and redirect each http address to its https version with a 301.",
		});

	if (usable(input.robots)) {
		const robots = parseRobots(input.robots.text);
		for (const bot of SEARCH_BOTS) {
			if (robotsAllows(robots, bot.id, "/")) continue;
			findings.push({
				checkId: "search-bot-blocked",
				severity: "high",
				url: robotsUrl,
				title: `robots.txt blocks ${bot.id} (${bot.operator})`,
				evidence: `${bot.id} builds ${bot.operator}'s search index. Your robots.txt does not let it read the site, so pages cannot rank, and AI answers that rely on ${bot.operator}'s index cannot find them.`,
				fix: `Remove the Disallow rule that applies to ${bot.id}, or add this group above any "User-agent: *" group:\nUser-agent: ${bot.id}\nAllow: /`,
			});
		}
	}

	if (!input.sitemapFound)
		findings.push({
			checkId: "sitemap-missing",
			severity: "medium",
			url: `${input.origin}/sitemap.xml`,
			title: "No sitemap was found",
			evidence: "There is no sitemap at /sitemap.xml and robots.txt does not point to one.",
			fix: "Publish a sitemap.xml listing every page you want found, and add a Sitemap: line for it to robots.txt.",
		});
	return findings;
}

export function checkSearchPage(page: PageModel, fetched: Pick<Fetched, "robotsTag">, inSitemap: boolean): Finding[] {
	const findings: Finding[] = [];
	const add = (checkId: string, severity: Severity, title: string, evidence: string, fix: string) =>
		findings.push({ checkId, severity, url: page.url, title, evidence: quote(evidence), fix });

	const directive = [page.robots, fetched.robotsTag ?? ""].find((value) => NOINDEX.test(value));
	if (directive !== undefined)
		add(
			"noindex",
			inSitemap ? "high" : "medium",
			"The page tells search engines not to index it",
			`${page.robots && NOINDEX.test(page.robots) ? "The robots meta tag" : "The X-Robots-Tag header"} says "${directive}".${inSitemap ? " The page is also listed in the sitemap, which contradicts it." : ""}`,
			"If the page should appear in search, remove noindex. If it should stay hidden, take it out of the sitemap and ignore this finding.",
		);

	return findings;
}

export type Crawled = {
	url: string;
	status: number;
	model: PageModel | null;
	inSitemap: boolean;
};

const MIN_DATED = 8;
const SAME_SHARE = 0.6;

export const lastModified = (xml: string): string[] =>
	[...xml.matchAll(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/gi)].map((hit) => hit[1] ?? "");

export function checkSitemapDates(origin: string, dates: string[]): Finding | null {
	if (dates.length < MIN_DATED) return null;
	const counts = new Map<string, number>();
	for (const date of dates) counts.set(date, (counts.get(date) ?? 0) + 1);
	const [value, shared] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
	if (shared / dates.length < SAME_SHARE) return null;
	return {
		checkId: "sitemap-same-dates",
		severity: "low",
		url: `${origin}/sitemap.xml`,
		title: "Most pages in your sitemap carry the same last-modified time",
		evidence: quote(
			`${shared} of ${dates.length} pages are stamped ${value}. That usually means the date is set when the site is built, not when a page changes.`,
		),
		fix: "Set each page's last-modified date from when its content last changed. Search engines and AI crawlers use the date to decide what to read again, and stop trusting it when every page says the same.",
	};
}
