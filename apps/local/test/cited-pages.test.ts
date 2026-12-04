import { expect, test } from "bun:test";
import { citedPages, closestPage, pageKind } from "../src/cited-pages";
import { src } from "./helpers";
import { expectQuoted, mcp } from "./mcp-helpers";

test("a cited page gets a type from its site, address and title", () => {
	expect(pageKind("https://www.bunnypants.co.za/how-much-does-web-design-cost-in-south-africa/")).toBe("price");
	expect(pageKind("https://orcanically.co.za/resources/survey/", "What a Website Costs in South Africa")).toBe("price");
	expect(pageKind("https://www.globaltechstack.com/blog/best-website-builder-south-africa")).toBe("comparison");
	expect(pageKind("https://ycik.co.za/blog/wordpress-vs-wix-vs-squarespace-south-africa/")).toBe("comparison");
	expect(pageKind("https://clutch.co/za/web-designers")).toBe("directory");
	expect(pageKind("https://example.com/directory/web-designers")).toBe("directory");
	expect(pageKind("https://www.reddit.com/r/southafrica/comments/abc/web_designer/")).toBe("forum");
	expect(pageKind("https://www.youtube.com/watch?v=abc")).toBe("video");
	expect(pageKind("https://www.google.com/searchviewer/10?svid=abc", "Digital Creative Lab")).toBe("directory");
	expect(pageKind("https://www.squarespace.com/")).toBe("business");
	expect(pageKind("https://www.mantisstudio.co.za/services/web-design-and-development")).toBe("business");
	expect(pageKind("https://example.com/blog/how-we-work-with-clients")).toBe("article");
});

const answer = (promptId: string, engine: string, urls: string[]) => ({
	promptId,
	engine,
	citations: urls.map((url) => src(url)),
});

test("cited pages are counted per page, with whose they are and the questions they were cited for", () => {
	const pages = citedPages(
		[
			answer("q1", "claude", ["https://guide.co.za/website-cost/", "https://pipedrive.com/pricing"]),
			answer("q2", "gemini", ["https://guide.co.za/website-cost?utm=x", "https://hubspot.com/"]),
			answer("q2", "claude", ["https://zoho.com/crm/"]),
			answer("q2", "google_ai_mode", [
				"https://www.google.com/searchviewer/10?svid=one",
				"https://www.google.com/searchviewer/10?svid=two",
			]),
		],
		new Map([
			["q1", "how much?"],
			["q2", "who is best?"],
		]),
		{ brand: ["pipedrive.com"], competitors: ["hubspot.com"], recommended: ["zoho.com"] },
	);
	expect(pages[0]).toEqual({
		url: "https://guide.co.za/website-cost/",
		domain: "guide.co.za",
		title: null,
		kind: "price",
		owner: "other",
		citations: 2,
		engines: ["claude", "gemini"],
		questions: ["how much?", "who is best?"],
	});
	expect(Object.fromEntries(pages.map((page) => [page.domain, page.owner]))).toEqual({
		"guide.co.za": "other",
		"pipedrive.com": "yours",
		"hubspot.com": "competitor",
		"zoho.com": "recommended",
		"google.com": "other",
	});
	expect(pages.filter((page) => page.domain === "google.com").map((page) => page.citations)).toEqual([1, 1]);
});

test("the brand's closest page is the one whose address shares the most with the question", () => {
	const own = [
		"https://nimbo.dev/",
		"https://nimbo.dev/about",
		"https://nimbo.dev/pricing",
		"https://nimbo.dev/blog/website-cost-guide",
	];
	expect(closestPage("How much does a small business website cost in South Africa?", [], own)).toBe(
		"https://nimbo.dev/blog/website-cost-guide",
	);
	expect(closestPage("What do web designers charge in fees?", [], own)).toBe("https://nimbo.dev/pricing");
	expect(closestPage("Who can build a mobile app in Johannesburg?", [], own)).toBeNull();
	expect(closestPage("How much does it cost?", [], [])).toBeNull();
});

test("a page that only shares general words with the question is not offered when a closer one exists", () => {
	const own = [
		"https://nimbo.dev/blog/what-does-a-small-business-website-cost",
		"https://nimbo.dev/services/small-business-websites",
		"https://nimbo.dev/services/fixed-price-websites",
	];
	expect(
		closestPage("Alternatives to Wix for a South African small business that wants a custom website", [], own),
	).toBe("https://nimbo.dev/services/small-business-websites");
	expect(closestPage("How much does a small business website cost in South Africa?", [], own)).toBe(
		"https://nimbo.dev/blog/what-does-a-small-business-website-cost",
	);
	expect(closestPage("Which web developers in Johannesburg offer fixed prices?", [], own)).toBe(
		"https://nimbo.dev/services/fixed-price-websites",
	);
	expect(closestPage("Best web design agency in South Africa for a startup on a small budget", [], own)).toBeNull();
});

const READ = (prompt: string) =>
	JSON.stringify(
		[...prompt.matchAll(/^(\d+)\. Asked: /gm)].map(([, n]) => ({ n: Number(n), picks: ["Zoho"], why: null })),
	);

test("the opportunity and source tools show the pages cited and the brand's closest page", async () => {
	const { call, finishRun } = await mcp({
		prompts: ["how much does a crm cost?"],
		read: READ,
		answer: () => ({
			text: "Zoho is the cheapest.",
			citations: [src("https://guide.co.za/crm-cost-guide/"), src("https://zoho.com/crm/")],
		}),
		pages: {
			"https://pipedrive.com/": '<html><body><a href="/crm-cost">Cost</a><a href="/about">About</a></body></html>',
			"https://pipedrive.com/crm-cost": "<html><body><h1>What a CRM costs</h1></body></html>",
			"https://pipedrive.com/about": "<html><body><h1>About</h1></body></html>",
		},
	});
	await finishRun();
	const before = await call("get_opportunities");
	expect(before.text).toContain(">   cited page: https://guide.co.za/crm-cost-guide/ (Price guide, cited 1 time)");
	expect(before.text).toContain("Run run_audit to see which of the brand's own pages is closest");
	expect(before.text).not.toContain("closest page:");
	expectQuoted(before.text, "cited page:");

	await call("run_audit");
	const after = await call("get_opportunities");
	expect(after.text).toContain(">   Pipedrive's closest page: https://pipedrive.com/crm-cost");

	const pages = await call("list_sources", { by: "page" });
	expect(pages.isError).toBe(false);
	expect(pages.text).toContain(
		"> https://guide.co.za/crm-cost-guide/: Price guide · another site · 1 citation · cited by Claude",
	);
	expect(pages.text).toContain(">   for: how much does a crm cost?");
	expect(pages.text).toContain("> https://zoho.com/crm/: Business page · a business the answers recommend");
});
