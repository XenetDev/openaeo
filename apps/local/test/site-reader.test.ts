import { expect, test } from "bun:test";
import type { Fetched } from "@openaeo/engine";
import { createSiteReader } from "../src/describe-site";

const page = (body: string) => `<html><head><title>t</title></head><body>${body}</body></html>`;

function site(pages: Record<string, string>) {
	const calls: string[] = [];
	const get = async (url: string): Promise<Fetched> => {
		calls.push(url);
		const text = pages[url];
		if (text === undefined) throw new Error("unreachable");
		return { url, status: 200, contentType: "text/html", text, redirects: [] };
	};
	return { get, calls };
}

test("the reader takes the home page and the pages most likely to hold facts", async () => {
	const { get, calls } = site({
		"https://acme.com": page(
			'<h1>Acme</h1><p>Web design in Cape Town.</p><a href="/services/web">Web</a><a href="/services/apps">Apps</a><a href="/services/seo">SEO</a><a href="/about-us">About</a><a href="/blog/a-post">Post</a><a href="/pricing">Pricing</a><a rel="nofollow" href="/plans">Plans</a>',
		),
		"https://acme.com/pricing": page("<h1>Pricing</h1><p>Websites from R4,500.</p>"),
		"https://acme.com/about-us": page("<h1>About</h1><p>Founded in 2019.</p>"),
		"https://acme.com/services/web": page("<h1>Web</h1><p>Websites.</p>"),
	});
	const text = (await createSiteReader(get)("acme.com")) ?? "";
	expect(calls).toEqual([
		"https://acme.com",
		"https://acme.com/pricing",
		"https://acme.com/about-us",
		"https://acme.com/services/web",
	]);
	expect(text).toContain("From https://acme.com/pricing");
	expect(text).toContain("Websites from R4,500.");
	expect(text).toContain("Web design in Cape Town.");
	expect(text).toContain("Founded in 2019.");
});

test("a page that cannot be read is left out, and an unreachable site gives nothing", async () => {
	const { get } = site({
		"https://acme.com": page('<h1>Acme</h1><p>Hello.</p><a href="/pricing">Pricing</a>'),
	});
	const text = (await createSiteReader(get)("https://acme.com")) ?? "";
	expect(text).toContain("Hello.");
	expect(text).not.toContain("/pricing\n");
	expect(await createSiteReader(site({}).get)("gone.example")).toBeNull();
});
