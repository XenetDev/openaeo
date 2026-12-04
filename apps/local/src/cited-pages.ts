import { sameSite, toDomain } from "@openaeo/engine";
import type { CitedPageView, PageKind, PageOwner } from "./api-types";

type Cited = { url: string; domain: string; title?: string };
type Answered = { promptId: string; engine: string; citations: Cited[] };
export type PageOwners = { brand: string[]; competitors: string[]; recommended: string[] };

const VIDEO = ["youtube.com", "youtu.be", "vimeo.com", "tiktok.com"];
const FORUM = [
	"reddit.com",
	"quora.com",
	"stackexchange.com",
	"stackoverflow.com",
	"mybroadband.co.za",
	"news.ycombinator.com",
];
const DIRECTORY = [
	"clutch.co",
	"g2.com",
	"capterra.com",
	"trustpilot.com",
	"hellopeter.com",
	"yelp.com",
	"designrush.com",
	"goodfirms.co",
	"sortlist.com",
	"sortlist.co.za",
	"yellowpages.com",
	"yellowpages.co.za",
	"tripadvisor.com",
	"crunchbase.com",
	"producthunt.com",
	"getapp.com",
	"softwareadvice.com",
	"themanifest.com",
	"upcity.com",
	"bark.com",
	"snupit.co.za",
	"cylex.net.za",
	"brabys.com",
];
const WRITING = /\/(blog|blogs|guides?|articles?|insights?|resources?|news|posts?|learn|wp|journal|stories)(\/|$)/;
const LISTING = /\/(directory|directories|listings?|companies|agencies|providers|vendors|categories|category)(\/|$)/;
const THREAD = /\/(forum|forums|community|thread|threads|discussion|discussions|questions)(\/|$)/;
const PRICE = /\b(cost|costs|price|prices|pricing|priced|how much|rates?|fees?|quote|quotes|budget)\b/;
const COMPARISON = /\b(best|top|vs|versus|alternatives?|compared?|comparison|comparing|reviews?|ranked|ranking)\b/;

const words = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
const onAny = (domain: string, sites: string[]) => sites.some((site) => sameSite(domain, site));
const sitesOf = (domains: string[]) =>
	domains.map((d) => toDomain(/^https?:\/\//i.test(d) ? d : `https://${d}`)).filter((d): d is string => d !== null);

function pathOf(url: string): string {
	try {
		return decodeURIComponent(new URL(url).pathname).toLowerCase();
	} catch {
		return "/";
	}
}

const isListing = (url: string) =>
	onAny(toDomain(url) ?? "", ["google.com"]) && /^\/(searchviewer|maps|search)(\/|$)/.test(pathOf(url));

export function pageKind(url: string, title?: string | null): PageKind {
	const domain = toDomain(url) ?? "";
	const path = pathOf(url);
	if (isListing(url)) return "directory";
	if (onAny(domain, VIDEO)) return "video";
	if (onAny(domain, FORUM) || THREAD.test(path)) return "forum";
	if (onAny(domain, DIRECTORY) || LISTING.test(path)) return "directory";
	const said = `${words(path)} ${words(title ?? "")}`;
	if (PRICE.test(said)) return "price";
	if (COMPARISON.test(said)) return "comparison";
	const depth = path.split("/").filter(Boolean).length;
	return !WRITING.test(path) && depth <= 2 ? "business" : "article";
}

export function citedPages(answers: Answered[], texts: Map<string, string>, owners: PageOwners): CitedPageView[] {
	const brand = sitesOf(owners.brand);
	const competitors = sitesOf(owners.competitors);
	const recommended = sitesOf(owners.recommended);
	const ownerOf = (domain: string): PageOwner =>
		onAny(domain, brand)
			? "yours"
			: onAny(domain, competitors)
				? "competitor"
				: onAny(domain, recommended)
					? "recommended"
					: "other";
	const found = new Map<
		string,
		{ url: string; domain: string; title: string | null; citations: number; engines: Set<string>; prompts: Set<string> }
	>();
	for (const answer of answers) {
		for (const citation of answer.citations) {
			const key = isListing(citation.url) ? citation.url : citation.url.replace(/[#?].*$/, "").replace(/\/$/, "");
			const entry = found.get(key) ?? {
				url: citation.url,
				domain: citation.domain,
				title: null,
				citations: 0,
				engines: new Set<string>(),
				prompts: new Set<string>(),
			};
			entry.citations += 1;
			entry.title ??= citation.title?.trim() || null;
			entry.engines.add(answer.engine);
			entry.prompts.add(answer.promptId);
			found.set(key, entry);
		}
	}
	return [...found.values()]
		.map((entry) => ({
			url: entry.url,
			domain: entry.domain,
			title: entry.title,
			kind: pageKind(entry.url, entry.title),
			owner: ownerOf(entry.domain),
			citations: entry.citations,
			engines: [...entry.engines].sort(),
			questions: [...entry.prompts].map((id) => texts.get(id)).filter((text): text is string => Boolean(text)),
		}))
		.sort((a, b) => b.questions.length - a.questions.length || b.citations - a.citations || a.url.localeCompare(b.url));
}

const SKIP = new Set(
	"a an the of for in on to and or is are was be do does did how what who which where when why can i my me we our your you it its with from at by as that this these those best top good south africa".split(
		" ",
	),
);
const SAME: Record<string, string> = {
	cost: "price",
	costs: "price",
	prices: "price",
	pricing: "price",
	priced: "price",
	fees: "price",
	fee: "price",
	rates: "price",
	websites: "website",
	sites: "website",
	site: "website",
	apps: "app",
	alternatives: "alternative",
	developers: "developer",
	designers: "designer",
	businesses: "business",
};

const STRUCTURE = new Set(
	"blog blogs service services guide guides article articles resource resources news post posts page pages insight insights learn html htm php index www".split(
		" ",
	),
);

const stem = (word: string) =>
	SAME[word] ??
	(word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
		? (SAME[word.slice(0, -1)] ?? word.slice(0, -1))
		: word);

const tokens = (text: string, skip: Set<string> = SKIP) =>
	new Set(
		words(text)
			.split(" ")
			.filter((word) => word.length > 2 && !SKIP.has(word) && !skip.has(word))
			.map(stem),
	);

export function closestPage(
	question: string,
	cited: { url: string; title?: string | null }[],
	own: string[],
): string | null {
	const asked = tokens(question);
	const context = new Set(cited.flatMap((page) => [...tokens(`${pathOf(page.url)} ${page.title ?? ""}`)]));
	let best: { url: string; shared: number; exact: number; near: number } | null = null;
	for (const url of own) {
		const mine = [...tokens(pathOf(url), STRUCTURE)];
		const shared = mine.filter((word) => asked.has(word)).length;
		if (shared === 0 || (shared === 1 && mine.length > 1)) continue;
		const candidate = {
			url,
			shared,
			exact: shared / mine.length,
			near: mine.filter((word) => context.has(word)).length,
		};
		if (
			!best ||
			candidate.shared > best.shared ||
			(candidate.shared === best.shared &&
				(candidate.exact > best.exact || (candidate.exact === best.exact && candidate.near > best.near)))
		)
			best = candidate;
	}
	return best?.url ?? null;
}
