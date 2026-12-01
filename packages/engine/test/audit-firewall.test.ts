import { expect, test } from "bun:test";
import { createSafeFetch, type Fetched } from "../src/audit/fetch";
import { checkFirewall, crawlerAgent } from "../src/audit/firewall";
import { runAudit, scoreOf } from "../src/audit/run";

const page = (text: string, status = 200, type = "text/html"): Omit<Fetched, "url"> => ({
	status,
	contentType: type,
	text,
	redirects: [],
});
const HOME = `<html><head><title>Acme</title></head><body><h1>Acme</h1><p>${"word ".repeat(400)}</p></body></html>`;
const URL = "https://acme.com/";

function site(answer: (crawler: string | null, calls: number) => Omit<Fetched, "url"> | null, robots?: string) {
	const seen: (string | null)[] = [];
	const get = async (url: string, opts?: { userAgent?: string }): Promise<Fetched> => {
		if (url.endsWith("/robots.txt"))
			return { url, ...(robots === undefined ? page("", 404) : page(robots, 200, "text/plain")) };
		if (url !== URL) return { url, ...page("", 404) };
		const crawler = opts?.userAgent?.match(/compatible; ([\w-]+)\//)?.[1] ?? null;
		seen.push(crawler);
		const got = answer(crawler, seen.length);
		if (!got) throw new Error("reset");
		return { url, ...got };
	};
	return { get, seen };
}
const home = { url: URL, ...page(HOME) };

test("a site that answers every crawler the same way has no firewall finding", async () => {
	const { get, seen } = site(() => page(HOME));
	expect(await checkFirewall({ get, url: URL, home, robots: null })).toBeNull();
	expect(seen.sort()).toEqual([
		"CCBot",
		"ChatGPT-User",
		"Claude-SearchBot",
		"Claude-User",
		"ClaudeBot",
		"GPTBot",
		"OAI-SearchBot",
		"Perplexity-User",
		"PerplexityBot",
	]);
});

test("crawlers refused by status, by a challenge page or by silence are reported in one finding", async () => {
	const { get } = site((crawler) => {
		if (crawler === "GPTBot") return page("Forbidden", 403);
		if (crawler === "PerplexityBot") return page("<html><title>Just a moment...</title></html>");
		if (crawler === "ClaudeBot") return null;
		return page(HOME);
	});
	const finding = await checkFirewall({ get, url: URL, home, robots: null });
	expect(finding).toMatchObject({
		checkId: "crawler-firewall",
		severity: "high",
		url: URL,
		title: "A firewall turns away 3 AI crawlers that robots.txt allows",
	});
	expect(finding?.evidence).toContain("GPTBot (status 403), ClaudeBot (no answer), PerplexityBot (a challenge page)");
	expect(finding?.fix).toContain("can refuse the test and still let the real crawler in");
});

test("a crawler that goes unanswered once is asked again, and a 202 holding page counts as a challenge", async () => {
	let dropped = 0;
	const { get } = site((crawler) => {
		if (crawler === "ClaudeBot") {
			dropped += 1;
			return dropped === 1 ? null : page(HOME);
		}
		if (crawler === "GPTBot") return page("", 202);
		return page(HOME);
	});
	const finding = await checkFirewall({ get, url: URL, home, robots: null });
	expect(finding?.title).toBe("A firewall turns away GPTBot (OpenAI), which robots.txt allows");
	expect(finding?.evidence).toContain("GPTBot (a challenge page)");
	expect(dropped).toBe(2);
});

test("only training crawlers refused is a warning, and one crawler is named in the title", async () => {
	const { get } = site((crawler) => (crawler === "CCBot" ? page("no", 403) : page(HOME)));
	expect(await checkFirewall({ get, url: URL, home, robots: null })).toMatchObject({
		severity: "medium",
		title: "A firewall turns away CCBot (Common Crawl), which robots.txt allows",
	});
});

test("a crawler robots.txt already blocks is not tested, so it is not reported twice", async () => {
	const { get, seen } = site((crawler) => (crawler === "GPTBot" ? page("no", 403) : page(HOME)));
	const robots = { url: "https://acme.com/robots.txt", ...page("User-agent: GPTBot\nDisallow: /", 200, "text/plain") };
	expect(await checkFirewall({ get, url: URL, home, robots })).toBeNull();
	expect(seen).not.toContain("GPTBot");
});

test("when the site starts refusing OpenAEO too, it is rate limiting and nothing is reported", async () => {
	const { get } = site((crawler, calls) => (crawler === null || calls > 3 ? page("slow down", 429) : page(HOME)));
	expect(await checkFirewall({ get, url: URL, home, robots: null })).toBeNull();
});

test("a local address is not tested", async () => {
	const { get, seen } = site(() => page("no", 403));
	expect(await checkFirewall({ get, url: "http://localhost:3000/", home, robots: null })).toBeNull();
	expect(seen).toEqual([]);
});

test("an audit runs the test only when asked, and counts the finding once against the score", async () => {
	const { get, seen } = site((crawler) => (crawler ? page("no", 403) : page(HOME)), "User-agent: *\nAllow: /");
	const plain = await runAudit({ url: "acme.com", get });
	expect(plain.findings.some((f) => f.checkId === "crawler-firewall")).toBe(false);
	expect(seen).toEqual([null]);

	const probed = await runAudit({ url: "acme.com", get, probeCrawlers: true });
	const found = probed.findings.filter((f) => f.checkId === "crawler-firewall");
	expect(found.length).toBe(1);
	expect(found[0]?.title).toBe("A firewall turns away 9 AI crawlers that robots.txt allows");
	expect(scoreOf(plain.findings, plain.pages) - scoreOf(probed.findings, probed.pages)).toBe(12);
});

test("the test request names the crawler and says it is OpenAEO's test", async () => {
	expect(crawlerAgent("GPTBot")).toBe(
		"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.0; +https://openai.com/gptbot) OpenAEO-Audit/0 (crawler access test)",
	);
	expect(crawlerAgent("Google-Extended")).toBeNull();
	const sent: string[] = [];
	const get = createSafeFetch({
		lookup: async () => ["93.184.216.34"],
		fetch: (async (_url: string, init: RequestInit) => {
			sent.push(new Headers(init.headers).get("user-agent") ?? "");
			return new Response("ok", { status: 200, headers: { "content-type": "text/html" } });
		}) as unknown as typeof fetch,
	});
	await get(URL);
	await get(URL, { userAgent: "Test/1" });
	expect(sent).toEqual(["OpenAEO-Audit/0 (+https://github.com/xenetdev/openaeo)", "Test/1"]);
});
