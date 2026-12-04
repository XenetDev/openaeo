import { expect, test } from "bun:test";
import { checkPage } from "../src/audit/checks";
import type { Fetched } from "../src/audit/fetch";
import { countPrices, parsePage } from "../src/audit/page";
import { runAudit } from "../src/audit/run";
import { checkSitemapDates } from "../src/audit/search-checks";

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
const html = (title: string, body: string) =>
	`<html><head><title>${title}</title><meta name="description" content="d"></head><body>${body}</body></html>`;
const ids = (findings: { checkId: string }[]) => findings.map((finding) => finding.checkId);

function site(pages: Record<string, string>) {
	return async (url: string): Promise<Fetched> => {
		const text = pages[url];
		const type = url.endsWith(".txt") ? "text/plain" : url.endsWith(".xml") ? "application/xml" : "text/html";
		return text === undefined
			? { url, status: 404, contentType: "text/html", text: "<html><body>Not found</body></html>", redirects: [] }
			: { url, status: 200, contentType: type, text, redirects: [] };
	};
}

test("prices are found in any currency, written before or after the amount", () => {
	for (const text of [
		"From R8,500 once-off",
		"R 18 500 for a business site",
		"$49 a month",
		"€1.299,00 per year",
		"£20/mo",
		"₹4,999 only",
		"499 kr per month",
		"1 200 zł",
		"USD 1,500",
		"1500 ZAR",
		"Rs. 500",
		"KSh 2,000",
		"¥3000",
		"A$99 and NZ$89",
	])
		expect([text, countPrices(text) > 0]).toEqual([text, true]);
});

test("numbers that are not prices are not counted", () => {
	for (const text of [
		"Call 011 321 0193 for a quote",
		"We have built 250 websites since 2019",
		"R2D2 is a robot",
		"Room R12B on floor 3",
		"For 5 years running",
		"Contact us for pricing",
	])
		expect([text, countPrices(text)]).toEqual([text, 0]);
});

const pricing = (body: string, url = "https://acme.com/pricing") =>
	checkPage(parsePage(url, html("Pricing", `<h1>Pricing</h1><p>${words(60)}</p>${body}`)));

test("a pricing page with no prices in its text is flagged, whatever the currency", () => {
	expect(ids(pricing('<img src="/prices.png" alt="Our prices">'))).toContain("pricing-without-prices");
	expect(ids(pricing("<p>Starter website from R8,500. Hosting is R200 a month.</p>"))).not.toContain(
		"pricing-without-prices",
	);
	expect(ids(pricing("<p>Pro is 49 EUR a month.</p>"))).not.toContain("pricing-without-prices");
});

test("a page that is not about prices is never flagged for missing them", () => {
	const about = checkPage(parsePage("https://acme.com/about", html("About us", `<h1>About</h1><p>${words(80)}</p>`)));
	expect(ids(about)).not.toContain("pricing-without-prices");
	const plans = checkPage(
		parsePage("https://acme.com/floor-plans", html("Floor plans", `<h1>Floor plans</h1><p>${words(80)}</p>`)),
	);
	expect(ids(plans)).not.toContain("pricing-without-prices");
});

test("a sitemap where most pages share one last-modified time is flagged", () => {
	const stamp = "2026-12-01T08:00:00.000Z";
	const same = [
		...Array.from({ length: 20 }, () => stamp),
		...Array.from({ length: 8 }, (_, i) => `2026-10-0${i + 1}`),
	];
	const finding = checkSitemapDates("https://acme.com", same);
	expect(finding?.checkId).toBe("sitemap-same-dates");
	expect(finding?.evidence).toContain("20 of 28 pages are stamped 2026-12-01T08:00:00.000Z");
	expect(
		checkSitemapDates(
			"https://acme.com",
			Array.from({ length: 12 }, (_, i) => `2026-11-${10 + i}`),
		),
	).toBeNull();
	expect(checkSitemapDates("https://acme.com", [stamp, stamp, stamp])).toBeNull();
});

const urls = Array.from({ length: 9 }, (_, i) => `https://acme.com/p${i}`);
const sitemap = (date: (index: number) => string) =>
	`<urlset>${urls.map((url, i) => `<url><loc>${url}</loc><lastmod>${date(i)}</lastmod></url>`).join("")}</urlset>`;
const pages = Object.fromEntries(urls.map((url) => [url, html("Page", `<h1>Page</h1><p>${words(80)}</p>`)]));

test("an audit reads the sitemap's dates", async () => {
	const stamped = await runAudit({
		url: "https://acme.com",
		get: site({
			"https://acme.com/": html("Acme", `<h1>Acme</h1><p>${words(80)}</p>`),
			"https://acme.com/sitemap.xml": sitemap(() => "2026-12-01T08:00:00Z"),
			...pages,
		}),
	});
	expect(ids(stamped.findings)).toContain("sitemap-same-dates");
	const varied = await runAudit({
		url: "https://acme.com",
		get: site({
			"https://acme.com/": html("Acme", `<h1>Acme</h1><p>${words(80)}</p>`),
			"https://acme.com/sitemap.xml": sitemap((i) => `2026-11-1${i}`),
			...pages,
		}),
	});
	expect(ids(varied.findings)).not.toContain("sitemap-same-dates");
});

test("an address of the site that answers cite but that is gone is reported, and others are left alone", async () => {
	const result = await runAudit({
		url: "https://acme.com",
		get: site({
			"https://acme.com/": html("Acme", `<h1>Acme</h1><p>${words(80)}</p><a href="/work">Work</a>`),
			"https://acme.com/work": html("Work", `<h1>Work</h1><p>${words(80)}</p>`),
		}),
		cited: [
			"https://acme.com/old-case-study/",
			"https://acme.com/work",
			"https://acme.com/old-case-study",
			"https://other.com/gone",
		],
	});
	const missing = result.findings.filter((finding) => finding.checkId === "cited-page-missing");
	expect(missing.map((finding) => finding.url)).toEqual(["https://acme.com/old-case-study"]);
	expect(missing[0]?.severity).toBe("high");
	expect(missing[0]?.evidence).toContain("status 404");
});
