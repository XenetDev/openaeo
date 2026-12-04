import { type HTMLElement, parse } from "node-html-parser";
import { sameSite, toDomain } from "../url";

export type Heading = { level: number; text: string; following: string; linked: boolean };

export type PageModel = {
	url: string;
	isHome: boolean;
	title: string;
	description: string;
	h1: string | null;
	headings: Heading[];
	words: number;
	scripts: number;
	forms: number;
	paragraphs: number;
	hasTimeElement: boolean;
	schemaTypes: string[];
	schemaErrors: number;
	hasSchema: boolean;
	author: string | null;
	datePublished: string | null;
	dateModified: string | null;
	externalLinks: number;
	internalLinks: string[];
	followLinks: string[];
	canonical: string | null;
	lang: string | null;
	robots: string;
	hreflang: { lang: string; href: string }[];
	ogTitle: boolean;
	ogImage: boolean;
	viewport: boolean;
	images: number;
	imagesMissingAlt: number;
	h1Count: number;
	insecure: number;
	prices: number;
};

const NOFOLLOW = /\bnofollow\b/i;
const NO_LINKS = /(^|[\s,])(nofollow|none)([\s,]|$)/i;
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const countWords = (text: string) => (clean(text) ? clean(text).split(" ").length : 0);

function walk(value: unknown, visit: (node: Record<string, unknown>) => void, depth = 0): void {
	if (depth > 8 || value === null || typeof value !== "object") return;
	if (Array.isArray(value)) {
		for (const item of value.slice(0, 200)) walk(item, visit, depth + 1);
		return;
	}
	const node = value as Record<string, unknown>;
	visit(node);
	for (const child of Object.values(node)) walk(child, visit, depth + 1);
}

function nameOf(value: unknown): string | null {
	if (typeof value === "string") return clean(value) || null;
	if (Array.isArray(value)) return nameOf(value[0]);
	if (value && typeof value === "object" && "name" in value) return nameOf((value as { name: unknown }).name);
	return null;
}

function metaMap(root: HTMLElement): Map<string, string> {
	const map = new Map<string, string>();
	for (const meta of root.querySelectorAll("meta")) {
		const key = (meta.getAttribute("name") ?? meta.getAttribute("property") ?? "").trim().toLowerCase();
		const content = clean(meta.getAttribute("content") ?? "");
		if (key && content && !map.has(key)) map.set(key, content);
	}
	return map;
}

const SYMBOL = "[$€£¥₹₩₦₱₪₫₴₽฿₺₵₡₲₸₼₾]";
const CODE =
	"USD|EUR|GBP|ZAR|AUD|CAD|NZD|INR|JPY|CNY|RMB|CHF|SEK|NOK|DKK|BRL|MXN|NGN|KES|GHS|UGX|TZS|EGP|MAD|AED|SAR|QAR|ILS|TRY|SGD|HKD|TWD|KRW|THB|IDR|MYR|PHP|VND|PKR|BDT|LKR|PLN|CZK|HUF|RON|BGN|RUB|UAH|COP|CLP|ARS|PEN";
const AMOUNT = "(?:\\d{1,3}(?:[ ,.\\u00a0']\\d{3})+|\\d+)(?:[.,]\\d{1,2})?";
const PRICE = new RegExp(
	[
		`(?:${SYMBOL}|\\b(?:${CODE})|(?<![\\p{L}\\d])(?:Rs\\.?|Fr\\.?|RM|Rp|KSh|R))\\s?${AMOUNT}(?![\\p{L}\\d])`,
		`(?<![\\p{L}\\d.,])${AMOUNT}\\s?(?:${SYMBOL}|(?:${CODE})\\b|(?:kr|zł|Kč)(?![\\p{L}]))`,
	].join("|"),
	"gu",
);

export const countPrices = (text: string): number => text.slice(0, 200_000).match(PRICE)?.length ?? 0;

export function pageText(html: string, max = 6000): string {
	const root = parse(html);
	for (const node of root.querySelectorAll("script, style, noscript, svg, iframe, nav, footer")) node.remove();
	const body = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector("body") ?? root;
	const text = body.structuredText
		.replace(/[ \t]+/g, " ")
		.replace(/\s*\n\s*/g, "\n")
		.trim();
	return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

export function parsePage(url: string, html: string): PageModel {
	let origin = "";
	let host = "";
	let isHome = false;
	try {
		const parsed = new URL(url);
		origin = parsed.origin;
		host = toDomain(url) ?? "";
		isHome = parsed.pathname === "/" || parsed.pathname === "";
	} catch {}

	const root = parse(html.slice(0, 3_000_000), {
		comment: false,
		blockTextElements: { script: true, style: true, noscript: true, pre: true },
	});

	const schemaTypes = new Set<string>();
	let schemaErrors = 0;
	let hasSchema = false;
	let author: string | null = null;
	let datePublished: string | null = null;
	let dateModified: string | null = null;
	for (const script of root.querySelectorAll("script")) {
		if (!(script.getAttribute("type") ?? "").trim().toLowerCase().startsWith("application/ld+json")) continue;
		const raw = script.text.trim();
		if (!raw) continue;
		try {
			const data: unknown = JSON.parse(raw);
			hasSchema = true;
			walk(data, (node) => {
				const type = node["@type"];
				for (const t of Array.isArray(type) ? type : [type]) if (typeof t === "string") schemaTypes.add(t);
				author ??= nameOf(node.author);
				if (typeof node.datePublished === "string") datePublished ??= node.datePublished;
				if (typeof node.dateModified === "string") dateModified ??= node.dateModified;
			});
		} catch {
			schemaErrors += 1;
		}
	}

	for (const node of root.querySelectorAll("[itemtype]").slice(0, 200)) {
		const type = (node.getAttribute("itemtype") ?? "").trim().split(/[/#]/).pop();
		if (type) {
			hasSchema = true;
			schemaTypes.add(type);
		}
	}

	const scripts = root.querySelectorAll("script").length;
	const forms = root.querySelectorAll("form").length;
	const metas = metaMap(root);
	const title = clean(root.querySelector("title")?.text ?? "");
	const description = metas.get("description") ?? metas.get("og:description") ?? "";
	author ??= metas.get("author") ?? (clean(root.querySelector('[rel="author"]')?.text ?? "") || null);
	datePublished ??= metas.get("article:published_time") ?? null;
	dateModified ??= metas.get("article:modified_time") ?? null;
	const hasTimeElement = root.querySelector("time[datetime]") !== null;

	const absolute = (href: string): string | null => {
		try {
			const target = new URL(href.trim(), url);
			target.hash = "";
			return target.protocol === "http:" || target.protocol === "https:" ? target.toString() : null;
		} catch {
			return null;
		}
	};
	let canonical: string | null = null;
	const hreflang: { lang: string; href: string }[] = [];
	for (const link of root.querySelectorAll("link[rel]").slice(0, 400)) {
		const rel = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
		const href = absolute(link.getAttribute("href") ?? "");
		if (!href) continue;
		if (rel.includes("canonical")) canonical ??= href;
		const lang = (link.getAttribute("hreflang") ?? "").trim().toLowerCase();
		if (rel.includes("alternate") && lang) hreflang.push({ lang, href });
	}
	const secure = url.startsWith("https://");
	const insecure = secure
		? root
				.querySelectorAll("script[src], img[src], iframe[src], link[rel=stylesheet][href]")
				.filter((node) => /^http:\/\//i.test((node.getAttribute("src") ?? node.getAttribute("href") ?? "").trim()))
				.length
		: 0;
	const pictures = root.querySelectorAll("img").slice(0, 2000);

	for (const node of root.querySelectorAll("script, style, noscript, template, svg")) node.remove();
	const body = root.querySelector("body") ?? root;

	const headings: Heading[] = [];
	let paragraphs = 0;
	for (const node of body.querySelectorAll("h1, h2, h3, h4, h5, h6, p")) {
		const tag = node.tagName?.toLowerCase() ?? "";
		const text = clean(node.text);
		if (tag === "p") {
			if (countWords(text) >= 10) paragraphs += 1;
			const last = headings.at(-1);
			if (last && !last.following && text) last.following = text;
		} else if (text) {
			const link = node.querySelector("a[href]") ?? node.closest("a[href]");
			headings.push({
				level: Number(tag.slice(1)),
				text,
				following: "",
				linked: link !== null && clean(link.text).includes(text),
			});
		}
	}

	const robots = [metas.get("robots"), metas.get("googlebot")].filter(Boolean).join(", ").toLowerCase();
	let externalLinks = 0;
	const internal = new Set<string>();
	const follow = new Set<string>();
	for (const link of body.querySelectorAll("a[href]").slice(0, 2000)) {
		const href = link.getAttribute("href") ?? "";
		let target: URL;
		try {
			target = new URL(href, url);
		} catch {
			continue;
		}
		if (target.protocol !== "http:" && target.protocol !== "https:") continue;
		target.hash = "";
		if (target.origin === origin) {
			internal.add(target.toString());
			if (!NOFOLLOW.test(link.getAttribute("rel") ?? "")) follow.add(target.toString());
		} else if (host && !sameSite(toDomain(target.toString()) ?? "", host)) externalLinks += 1;
	}

	return {
		url,
		isHome,
		title,
		description,
		h1: headings.find((h) => h.level === 1)?.text ?? null,
		headings,
		words: countWords(body.text),
		scripts,
		forms,
		paragraphs,
		hasTimeElement,
		schemaTypes: [...schemaTypes],
		schemaErrors,
		hasSchema,
		author,
		datePublished,
		dateModified,
		externalLinks,
		internalLinks: [...internal],
		followLinks: NO_LINKS.test(robots) ? [] : [...follow],
		canonical,
		lang: (root.querySelector("html")?.getAttribute("lang") ?? "").trim() || null,
		robots,
		hreflang,
		ogTitle: metas.has("og:title"),
		ogImage: metas.has("og:image"),
		viewport: metas.has("viewport"),
		images: pictures.length,
		imagesMissingAlt: pictures.filter((image) => image.getAttribute("alt") === undefined).length,
		h1Count: headings.filter((h) => h.level === 1).length,
		insecure,
		prices: countPrices(body.text),
	};
}
