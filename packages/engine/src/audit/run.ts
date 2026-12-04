import { type AuditArea, addChecks, inArea, isSiteCheck } from "./catalog";
import { checkPage, checkSite, type Finding, type Severity } from "./checks";
import type { AuditExtension } from "./extension";
import { AuditFetchError, type Fetched, type FetchPage } from "./fetch";
import { checkFirewall } from "./firewall";
import { type PageModel, parsePage } from "./page";
import { parseRobots, robotsAllows } from "./robots";
import {
	type Crawled,
	checkSearchPage,
	checkSearchSite,
	checkSitemapDates,
	lastModified,
	NOINDEX,
	normalAddress,
	sitemapsIn,
} from "./search-checks";

export type AuditPage = { url: string; status: number; words: number; error?: string };

export type AuditResult = {
	origin: string;
	startedAt: number;
	pages: AuditPage[];
	findings: Finding[];
	score: number;
	scores: Record<AuditArea, number>;
	areas?: AuditArea[];
	skipped: string[];
};

export type RunAuditOptions = {
	url: string;
	get: FetchPage;
	probeCrawlers?: boolean;
	extra?: AuditExtension;
	maxPages?: number;
	maxLinkChecks?: number;
	cited?: string[];
	deadlineMs?: number;
	concurrency?: number;
	signal?: AbortSignal;
	now?: () => number;
};

const WEIGHT: Record<Severity, number> = { high: 12, medium: 5, low: 2 };
const MAX_DEPTH = 3;
const MAX_CITED = 40;
export const DEFAULT_MAX_PAGES = 100;
const AUDIT_AGENT = "OpenAEO-Audit";
const NOT_A_PAGE = "This address is not a web page.";
const FETCH_MESSAGES: Record<string, string> = {
	bad_url: "That is not a web address.",
	blocked: "That address points to a private or internal network, which OpenAEO will not fetch.",
	too_large: "The page is larger than OpenAEO reads.",
	timeout: "The page took too long to load.",
	too_many_redirects: "The page redirected too many times.",
	network: "The page could not be reached.",
};
const ASSET = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|pdf|zip|gz|mp4|mp3|woff2?|ttf|xml|txt|md|json|rss|atom)$/i;

const messageOf = (error: unknown) =>
	error instanceof AuditFetchError
		? (FETCH_MESSAGES[error.code] ?? "The page could not be fetched.")
		: "The page could not be fetched.";
const ok = (f: Fetched) => f.status >= 200 && f.status < 300;
const isHtml = (f: Fetched) => /html/i.test(f.contentType) || (!f.contentType && /^\s*</.test(f.text));
const locs = (xml: string) =>
	[...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => (m[1] ?? "").replace(/&amp;/g, "&"));

export function scoreOf(findings: Finding[], pages: AuditPage[] = []): number {
	if (findings.some((f) => f.checkId === "site-unreachable")) return 0;
	const attempted = pages.filter((p) => p.error !== NOT_A_PAGE);
	const read = Math.max(1, attempted.filter((p) => !p.error).length);
	const unread = attempted.filter((p) => p.error).length;
	let penalty = attempted.length ? (40 * unread) / attempted.length : 0;
	const perCheck = new Map<string, { urls: Set<string>; weight: number }>();
	for (const finding of findings) {
		const weight = WEIGHT[finding.severity];
		if (isSiteCheck(finding.checkId)) {
			penalty += weight;
			continue;
		}
		const entry = perCheck.get(finding.checkId) ?? { urls: new Set<string>(), weight: 0 };
		entry.urls.add(finding.url);
		entry.weight = Math.max(entry.weight, weight);
		perCheck.set(finding.checkId, entry);
	}
	for (const [checkId, entry] of perCheck) {
		const share = Math.min(1, entry.urls.size / read);
		penalty += checkId === "js-only-content" ? 80 * share : entry.weight * 3 * share;
	}
	return Math.round(Math.max(0, Math.min(100, 100 - penalty)));
}

class HomeStatus extends Error {
	readonly status: number;

	constructor(status: number) {
		super("status");
		this.status = status;
	}
}

export async function runAudit(o: RunAuditOptions): Promise<AuditResult> {
	let origin: string;
	try {
		const parsed = new URL(o.url.includes("://") ? o.url : `https://${o.url}`);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("scheme");
		if (!parsed.hostname.includes(".") && !parsed.hostname.includes(":") && parsed.hostname !== "localhost")
			throw new Error("host");
		origin = parsed.origin;
	} catch {
		throw new Error("That is not a web address OpenAEO can audit.");
	}

	const extra = o.extra;
	if (extra) addChecks(extra.checks);
	const startedAt = (o.now ?? Date.now)();
	const maxPages = Math.max(1, Math.floor(o.maxPages ?? DEFAULT_MAX_PAGES));
	const concurrency = Math.max(1, Math.floor(o.concurrency ?? 4));
	const homeUrl = `${origin}/`;
	const tryGet = async (url: string) => {
		try {
			return await o.get(url);
		} catch {
			return null;
		}
	};

	let home: Fetched;
	try {
		home = await o.get(homeUrl);
		if (!ok(home)) throw new HomeStatus(home.status);
	} catch (error) {
		const reason =
			error instanceof HomeStatus ? `The home page answered with status ${error.status}.` : messageOf(error);
		const finding: Finding = {
			checkId: "site-unreachable",
			severity: "high",
			url: homeUrl,
			title: "The site could not be read",
			evidence: reason,
			fix: "Check the address, and that the site is public and not blocking automated requests.",
		};
		return {
			origin,
			startedAt,
			pages: [{ url: homeUrl, status: 0, words: 0, error: reason }],
			findings: [finding],
			score: 0,
			scores: { ai: 0, search: 0 },
			skipped: [],
		};
	}

	try {
		origin = new URL(home.url).origin;
	} catch {}
	const landing = home.url || homeUrl;

	const [robots, llms, direct] = await Promise.all([
		tryGet(`${origin}/robots.txt`),
		tryGet(`${origin}/llms.txt`),
		tryGet(`${origin}/sitemap.xml`),
	]);
	const isSitemap = (file: Fetched | null): file is Fetched =>
		file !== null && ok(file) && /<(urlset|sitemapindex)/i.test(file.text);
	let sitemap = isSitemap(direct) ? direct : null;
	if (!sitemap) {
		for (const listed of sitemapsIn(robots).slice(0, 2)) {
			if (!listed.startsWith(`${origin}/`)) continue;
			const got = await tryGet(listed);
			if (isSitemap(got)) {
				sitemap = got;
				break;
			}
		}
	}

	const homePage = { ...parsePage(landing, home.text), isHome: true };
	let discovered: string[] = [];
	const dates: string[] = [];
	if (sitemap) {
		if (/<sitemapindex/i.test(sitemap.text)) {
			const children = locs(sitemap.text)
				.filter((u) => u.startsWith(`${origin}/`))
				.slice(0, 5);
			for (const child of children) {
				if (o.signal?.aborted) break;
				const got = await tryGet(child);
				if (got && ok(got)) {
					discovered.push(...locs(got.text));
					dates.push(...lastModified(got.text));
				}
			}
		} else {
			discovered = locs(sitemap.text);
			dates.push(...lastModified(sitemap.text));
		}
	}
	const listed = discovered.length > 0;
	if (!listed) discovered = homePage.followLinks;

	const rules = robots && ok(robots) ? parseRobots(robots.text) : null;
	const allowed = (url: URL) => !rules || robotsAllows(rules, AUDIT_AGENT, `${url.pathname}${url.search}`);
	const seen = new Set<string>([homeUrl, landing, `${origin}/`]);
	const accept = (raw: string): string | null => {
		let url: URL;
		try {
			url = new URL(raw);
		} catch {
			return null;
		}
		url.hash = "";
		if (url.origin !== origin || ASSET.test(url.pathname)) return null;
		const key = url.toString();
		if (seen.has(key)) return null;
		seen.add(key);
		return allowed(url) ? key : null;
	};
	const candidates = discovered.map(accept).filter((url): url is string => url !== null);
	const chosen = candidates.slice(0, maxPages - 1);
	const skipped = candidates.slice(maxPages - 1);
	const inSitemap = new Set(listed ? candidates : []);

	const pathOf = (url: string) => {
		try {
			const parsed = new URL(url);
			return `${parsed.pathname}${parsed.search}`;
		} catch {
			return "/";
		}
	};
	const findings: Finding[] = checkSite({ origin, robots, llms, paths: [landing, ...chosen].map(pathOf) });
	findings.push(...checkSearchSite({ origin, robots, sitemapFound: sitemap !== null }));
	const sameDates = checkSitemapDates(origin, dates);
	if (sameDates) findings.push(sameDates);
	if (extra?.site) findings.push(...extra.site({ origin, robots, sitemapFound: sitemap !== null }));

	if (o.probeCrawlers) {
		const firewall = await checkFirewall({ get: o.get, url: landing, home, robots, signal: o.signal });
		if (firewall) findings.push(firewall);
	}

	const began = Date.now();
	const stopped = () => o.signal?.aborted === true || (o.deadlineMs !== undefined && Date.now() - began > o.deadlineMs);
	const statuses = new Map<string, number>([homeUrl, landing, `${origin}/`].map((url) => [url, home.status]));
	const pages: AuditPage[] = [{ url: landing, status: home.status, words: homePage.words }];
	const crawled: Crawled[] = [{ url: landing, status: home.status, model: homePage, inSitemap: true }];
	const perPage: Finding[] = [
		...checkPage(homePage, startedAt),
		...checkSearchPage(homePage, home, listed),
		...(extra?.page?.(homePage, home, listed) ?? []),
	];

	type Job = { url: string; depth: number; seed: boolean };
	type Outcome = { page?: AuditPage; model?: PageModel; findings: Finding[]; status: number } | null;

	async function visit(job: Job): Promise<Outcome> {
		try {
			const got = await o.get(job.url);
			if (!ok(got))
				return {
					status: got.status,
					findings: [],
					page: job.seed
						? {
								url: job.url,
								status: got.status,
								words: 0,
								error: `The server answered with status ${got.status}.`,
							}
						: undefined,
				};
			if (!isHtml(got))
				return {
					status: got.status,
					findings: [],
					page: job.seed ? { url: job.url, status: got.status, words: 0, error: NOT_A_PAGE } : undefined,
				};
			const model = parsePage(job.url, got.text);
			const hidden = NOINDEX.test(model.robots) || NOINDEX.test(got.robotsTag ?? "");
			return {
				status: got.status,
				model,
				page: { url: job.url, status: got.status, words: model.words },
				findings: [
					...(hidden ? [] : checkPage(model, startedAt)),
					...checkSearchPage(model, got, inSitemap.has(job.url)),
					...(extra?.page?.(model, got, inSitemap.has(job.url)) ?? []),
				],
			};
		} catch (error) {
			return {
				status: 0,
				findings: [],
				page: job.seed ? { url: job.url, status: 0, words: 0, error: messageOf(error) } : undefined,
			};
		}
	}

	async function crawl(batch: Job[]): Promise<Job[]> {
		const outcomes: Outcome[] = batch.map(() => null);
		let next = 0;
		async function worker() {
			while (!stopped()) {
				const index = next;
				const job = batch[index];
				if (job === undefined) return;
				next += 1;
				outcomes[index] = await visit(job);
			}
		}
		await Promise.all(Array.from({ length: Math.min(concurrency, batch.length) }, worker));
		const unread: Job[] = [];
		batch.forEach((job, index) => {
			const outcome = outcomes[index];
			if (!outcome) {
				unread.push(job);
				return;
			}
			statuses.set(job.url, outcome.status);
			if (outcome.page) pages.push(outcome.page);
			if (outcome.page || outcome.model)
				crawled.push({
					url: job.url,
					status: outcome.status,
					model: outcome.model ?? null,
					inSitemap: inSitemap.has(job.url),
				});
			perPage.push(...outcome.findings);
		});
		return unread;
	}

	const unread = await crawl(chosen.map((url) => ({ url, depth: 1, seed: true })));
	skipped.push(...unread.map((job) => job.url));

	let frontier = crawled.filter((page) => page.model !== null).map((page) => ({ page, depth: 1 }));
	for (let depth = 2; depth <= MAX_DEPTH && pages.length < maxPages && !stopped(); depth += 1) {
		const found = frontier.flatMap(({ page }) => (page.model?.followLinks ?? []).map(accept));
		const batch = found.filter((url): url is string => url !== null).map((url) => ({ url, depth, seed: false }));
		if (batch.length === 0) break;
		const room = maxPages - pages.length;
		const before = crawled.length;
		const left = await crawl(batch.slice(0, room));
		skipped.push(...left.map((job) => job.url), ...batch.slice(room).map((job) => job.url));
		frontier = crawled
			.slice(before)
			.filter((page) => page.model !== null)
			.map((page) => ({ page, depth }));
	}

	if (!stopped()) {
		const unknown = new Set<string>();
		for (const page of crawled)
			for (const link of page.model?.internalLinks ?? []) {
				let target: URL;
				try {
					target = new URL(link);
				} catch {
					continue;
				}
				if (!statuses.has(link) && !ASSET.test(target.pathname) && allowed(target)) unknown.add(link);
			}
		const targets = [...unknown].slice(0, Math.max(0, Math.floor(o.maxLinkChecks ?? 100)));
		let next = 0;
		async function checker() {
			while (!stopped()) {
				const link = targets[next];
				if (link === undefined) return;
				next += 1;
				const got = await tryGet(link);
				if (got) statuses.set(link, got.status);
			}
		}
		await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, checker));
	}

	if (!stopped()) {
		const wanted = [...new Set((o.cited ?? []).map(normalAddress))]
			.filter((url) => url.startsWith(`${origin}/`) || url === origin)
			.slice(0, MAX_CITED);
		let next = 0;
		const gone: { url: string; status: number }[] = [];
		async function checker() {
			while (!stopped()) {
				const url = wanted[next];
				if (url === undefined) return;
				next += 1;
				const status = statuses.get(url) ?? (await tryGet(url))?.status;
				if (status === 404 || status === 410) gone.push({ url, status });
			}
		}
		await Promise.all(Array.from({ length: Math.min(concurrency, wanted.length) }, checker));
		for (const { url, status } of gone.sort((a, b) => a.url.localeCompare(b.url)))
			findings.push({
				checkId: "cited-page-missing",
				severity: "high",
				url,
				title: "AI answers link to a page of yours that no longer exists",
				evidence: `This address was cited in your latest answers and now answers with status ${status}.`,
				fix: "Bring the page back at this address, or redirect the address to the page that replaced it. Engines keep quoting an address long after it stops working, and a reader who follows it finds nothing.",
			});
	}

	const unreadPages = skipped.filter((url) => {
		const status = statuses.get(url);
		return status === undefined || (status >= 200 && status < 300);
	});
	findings.push(...perPage);
	if (extra?.across)
		findings.push(
			...extra.across({
				pages: crawled,
				statusOf: (url) => statuses.get(url),
				complete: unreadPages.length === 0 && pages.length < maxPages && !stopped(),
				sitemapFound: listed,
			}),
		);
	const scoreFor = (area: AuditArea) =>
		scoreOf(
			findings.filter((finding) => inArea(finding.checkId, area)),
			pages,
		);
	const scores = { ai: scoreFor("ai"), search: scoreFor("search") };
	return { origin, startedAt, pages, findings, score: scores.ai, scores, skipped: unreadPages };
}
