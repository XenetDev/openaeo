import { type Fetched, pageText, parsePage } from "@openaeo/engine";

export function createSiteDescriber(get: (url: string) => Promise<Fetched>) {
	return async (domain: string): Promise<string | null> => {
		const page = await get(/^https?:\/\//i.test(domain) ? domain : `https://${domain}`);
		if (page.status < 200 || page.status > 299 || !/html/i.test(page.contentType)) return null;
		const model = parsePage(page.url, page.text);
		const lines = [model.title, model.description, model.h1 ?? "", ...model.headings.slice(0, 8).map((h) => h.text)]
			.map((line) => line.replace(/\s+/g, " ").trim())
			.filter(Boolean);
		return [...new Set(lines)].join("\n") || null;
	};
}

const FACT_PAGES_BY_USE = [/(pric|plans?|fees?|cost|rates?|packages?)/i, /(about|contact)/i, /services?/i];
const PAGE_CHARS = 2200;
const FACT_PAGES = 3;

export function createSiteReader(get: (url: string) => Promise<Fetched>) {
	const read = async (url: string): Promise<{ url: string; html: string } | null> => {
		try {
			const page = await get(url);
			if (page.status < 200 || page.status > 299 || !/html/i.test(page.contentType)) return null;
			return { url: page.url, html: page.text };
		} catch {
			return null;
		}
	};
	return async (domain: string): Promise<string | null> => {
		const home = await read(/^https?:\/\//i.test(domain) ? domain : `https://${domain}`);
		if (!home) return null;
		const rank = (link: string): number => {
			try {
				const path = new URL(link).pathname;
				return FACT_PAGES_BY_USE.findIndex((pattern) => pattern.test(path));
			} catch {
				return -1;
			}
		};
		const links = parsePage(home.url, home.html)
			.followLinks.map((link) => ({ link, rank: rank(link) }))
			.filter((entry) => entry.rank !== -1)
			.sort((a, b) => a.rank - b.rank)
			.map((entry) => entry.link);
		const more = await Promise.all([...new Set(links)].slice(0, FACT_PAGES).map(read));
		const pages = [home, ...more.filter((page) => page !== null)];
		return pages.map((page) => `From ${page.url}\n${pageText(page.html, PAGE_CHARS)}`).join("\n\n") || null;
	};
}
