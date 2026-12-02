import { type Finding, quote, type Severity } from "./checks";
import type { Fetched } from "./fetch";
import type { PageModel } from "./page";
import { parseRobots, robotsAllows } from "./robots";

export const SEARCH_BOTS: { id: string; operator: string }[] = [
	{ id: "Googlebot", operator: "Google" },
	{ id: "Bingbot", operator: "Bing" },
];

const NOINDEX = /(^|[\s,])(noindex|none)([\s,]|$)/i;
const LOCAL = /^(localhost|127\.|\[?::1)/;

export const sameAddress = (a: string, b: string): boolean => normal(a) === normal(b);

function normal(address: string): string {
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
	else if (usable(input.robots) && sitemapsIn(input.robots).length === 0)
		findings.push({
			checkId: "sitemap-not-in-robots",
			severity: "low",
			url: robotsUrl,
			title: "robots.txt does not point to the sitemap",
			evidence: "A sitemap exists, but robots.txt has no Sitemap: line, so crawlers have to guess where it is.",
			fix: `Add this line to robots.txt:\nSitemap: ${input.origin}/sitemap.xml`,
		});
	return findings;
}

export function checkSearchPage(
	page: PageModel,
	fetched: Pick<Fetched, "redirects" | "robotsTag">,
	inSitemap: boolean,
): Finding[] {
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

	if (page.canonical && !sameAddress(page.canonical, page.url))
		add(
			"canonical-mismatch",
			"medium",
			"The page names a different address as the original",
			`The canonical link points to ${page.canonical}, so search engines index that address instead of this one.`,
			"If this page should rank, point its canonical link at its own address. If it is a duplicate, leave it and link to the original instead.",
		);
	else if (!page.canonical)
		add(
			"no-canonical",
			"low",
			"The page has no canonical link",
			'No <link rel="canonical"> was found.',
			'Add <link rel="canonical"> with the page\'s own full address, so copies with tracking codes or trailing slashes are not treated as separate pages.',
		);

	if (fetched.redirects.length >= 2)
		add(
			"redirect-chain",
			"medium",
			"The address goes through several redirects",
			`${fetched.redirects.length} redirects before the page loads, ending at ${fetched.redirects.at(-1) ?? ""}.`,
			"Redirect straight to the final address in one step, and update links and the sitemap to use the final address.",
		);

	if (page.title && (page.title.length > 65 || page.title.length < 10))
		add(
			"title-length",
			"low",
			page.title.length > 65 ? "The title is too long to show in full" : "The title is very short",
			`The title is ${page.title.length} characters: "${page.title}"`,
			"Write a title of about 30 to 60 characters that names the page's topic first.",
		);

	if (page.description && (page.description.length > 170 || page.description.length < 50))
		add(
			"description-length",
			"low",
			page.description.length > 170
				? "The meta description is too long to show in full"
				: "The meta description is very short",
			`The description is ${page.description.length} characters: "${page.description}"`,
			"Write a meta description of about 120 to 160 characters that says what the page answers.",
		);

	if (page.h1Count > 1)
		add(
			"multiple-h1",
			"low",
			"The page has more than one main heading",
			`${page.h1Count} <h1> elements were found.`,
			"Keep one <h1> for the page's topic and make the others <h2>.",
		);

	if (page.imagesMissingAlt > 0)
		add(
			"images-missing-alt",
			"low",
			"Images have no alt text",
			`${page.imagesMissingAlt} of ${page.images} images have no alt attribute.`,
			'Describe each meaningful image in its alt attribute. Give purely decorative images an empty alt="".',
		);

	if (!page.lang)
		add(
			"no-lang",
			"low",
			"The page does not say what language it is in",
			"The <html> element has no lang attribute.",
			'Add the language to the <html> element, for example <html lang="en">.',
		);

	if (!page.viewport)
		add(
			"no-viewport",
			"medium",
			"The page is not set up for phones",
			"No viewport meta tag was found, so phones show the desktop layout shrunk down.",
			'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head.',
		);

	if (!page.ogTitle || !page.ogImage)
		add(
			"no-open-graph",
			"low",
			"No preview is set for when the page is shared",
			`Missing: ${[page.ogTitle ? "" : "og:title", page.ogImage ? "" : "og:image"].filter(Boolean).join(" and ")}.`,
			"Add og:title, og:description and og:image meta tags so links to the page show a title and picture.",
		);

	if (page.insecure > 0)
		add(
			"mixed-content",
			"medium",
			"The page loads files over an insecure connection",
			`${page.insecure} scripts, images or styles are loaded from http:// addresses on an https page. Browsers block or warn about these.`,
			"Load every file over https.",
		);

	if (!page.isHome && page.h1 && page.forms === 0 && page.words < 120)
		add(
			"thin-content",
			"low",
			"The page has very little text",
			`Only ${page.words} words were found.`,
			"Add the detail a visitor would need, merge the page into a fuller one, or mark it noindex if it is not meant to rank.",
		);

	if (page.hreflang.length > 0 && !page.hreflang.some((entry) => sameAddress(entry.href, page.url)))
		add(
			"hreflang-no-self",
			"low",
			"Language links do not include the page itself",
			`The page lists ${page.hreflang.length} language versions (${page.hreflang
				.slice(0, 4)
				.map((entry) => entry.lang)
				.join(", ")}) but not its own.`,
			"Add an hreflang link for this page's own language and address, and make each language version link back to all the others.",
		);

	return findings;
}

export type Crawled = {
	url: string;
	status: number;
	model: PageModel | null;
	inSitemap: boolean;
};

const BROKEN = (status: number | undefined) =>
	status !== undefined && (status === 404 || status === 410 || status >= 500);

export function checkAcross(input: {
	pages: Crawled[];
	statusOf: (url: string) => number | undefined;
	complete: boolean;
	sitemapFound: boolean;
}): Finding[] {
	const findings: Finding[] = [];
	const read = input.pages.filter((page): page is Crawled & { model: PageModel } => page.model !== null);
	const indexable = read.filter(
		(page) =>
			!NOINDEX.test(page.model.robots) && (!page.model.canonical || sameAddress(page.model.canonical, page.url)),
	);

	const shared = (
		checkId: string,
		severity: Severity,
		pick: (model: PageModel) => string,
		what: string,
		fix: string,
	) => {
		const groups = new Map<string, string[]>();
		for (const page of indexable) {
			const value = pick(page.model).trim().toLowerCase();
			if (!value) continue;
			groups.set(value, [...(groups.get(value) ?? []), page.url]);
		}
		for (const urls of groups.values()) {
			if (urls.length < 2) continue;
			for (const url of urls) {
				const other = urls.find((entry) => entry !== url) ?? "";
				const model = read.find((page) => page.url === url)?.model;
				findings.push({
					checkId,
					severity,
					url,
					title: `Several pages share the same ${what}`,
					evidence: quote(`"${model ? pick(model) : ""}" is the ${what} of ${urls.length} pages, including ${other}`),
					fix,
				});
			}
		}
	};
	shared(
		"duplicate-title",
		"medium",
		(model) => model.title,
		"title",
		"Give each page its own title that says what is different about it.",
	);
	shared(
		"duplicate-description",
		"low",
		(model) => model.description,
		"meta description",
		"Write a meta description for each page that describes that page only.",
	);

	for (const page of input.pages) {
		if (page.model !== null) continue;
		if (page.status >= 500)
			findings.push({
				checkId: "page-server-error",
				severity: "high",
				url: page.url,
				title: "A page returns a server error",
				evidence: `The address returned status ${page.status}.`,
				fix: "Find the error in the server or hosting logs and fix it. Search engines drop pages that keep failing.",
			});
		else if (page.inSitemap && (page.status === 404 || page.status === 410))
			findings.push({
				checkId: "sitemap-broken-page",
				severity: "medium",
				url: page.url,
				title: "The sitemap lists an address that does not exist",
				evidence: `The address returned status ${page.status}.`,
				fix: "Remove the address from the sitemap, or restore the page, or redirect it to its replacement with a 301.",
			});
	}

	for (const page of read) {
		const dead = page.model.internalLinks.filter((link) => BROKEN(input.statusOf(link)));
		if (dead.length === 0) continue;
		findings.push({
			checkId: "broken-internal-link",
			severity: "medium",
			url: page.url,
			title: "The page links to an address that does not load",
			evidence: quote(
				`${dead.length} broken ${dead.length === 1 ? "link" : "links"}: ${dead
					.slice(0, 3)
					.map((link) => `${link} (${input.statusOf(link)})`)
					.join(", ")}`,
				300,
			),
			fix: "Point each link at a page that exists, or remove it.",
		});
	}

	if (input.complete && input.sitemapFound) {
		const linked = new Set<string>();
		for (const page of read)
			for (const link of page.model.internalLinks) if (!sameAddress(link, page.url)) linked.add(normal(link));
		for (const page of read) {
			if (!page.inSitemap || page.model.isHome || linked.has(normal(page.url))) continue;
			findings.push({
				checkId: "orphan-page",
				severity: "low",
				url: page.url,
				title: "No other page links to this one",
				evidence: "The page is in the sitemap, but none of the pages read link to it.",
				fix: "Link to it from a related page or the menu, so visitors and crawlers can reach it.",
			});
		}
	}
	return findings;
}
