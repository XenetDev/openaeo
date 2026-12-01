import { AI_CRAWLERS, type Finding } from "./checks";
import { DEFAULT_USER_AGENT, type Fetched, type FetchPage } from "./fetch";
import { parseRobots, robotsAllows } from "./robots";

const CONTACT: Record<string, string> = {
	GPTBot: "https://openai.com/gptbot",
	"OAI-SearchBot": "https://openai.com/searchbot",
	"ChatGPT-User": "https://openai.com/bot",
	ClaudeBot: "claudebot@anthropic.com",
	"Claude-SearchBot": "Claude-SearchBot@anthropic.com",
	"Claude-User": "Claude-User@anthropic.com",
	PerplexityBot: "https://perplexity.ai/perplexitybot",
	"Perplexity-User": "https://perplexity.ai/perplexity-user",
	CCBot: "https://commoncrawl.org/faq/",
};
const REFUSED = new Set([401, 403, 406, 429, 451, 503]);
const CHALLENGE =
	/just a moment|attention required|verify(ing)? (that )?you are (a )?human|access denied|request blocked|captcha/i;
const PROBE_MS = 10_000;
const AT_ONCE = 3;

export const crawlerAgent = (id: string): string | null =>
	CONTACT[id]
		? `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ${id}/1.0; +${CONTACT[id]}) ${DEFAULT_USER_AGENT.split(" ")[0]} (crawler access test)`
		: null;

const fine = (f: Fetched) => f.status >= 200 && f.status < 300;

function refusal(probe: Fetched | null, control: Fetched): string | null {
	if (!probe) return "no answer";
	if (REFUSED.has(probe.status)) return `status ${probe.status}`;
	const small = probe.text.length < control.text.length / 5;
	if (probe.status === 202 && control.status !== 202 && small) return "a challenge page";
	if (fine(probe) && small && CHALLENGE.test(probe.text.slice(0, 4000))) return "a challenge page";
	return null;
}

export async function checkFirewall(input: {
	get: FetchPage;
	url: string;
	home: Fetched;
	robots: Fetched | null;
	signal?: AbortSignal;
}): Promise<Finding | null> {
	const { get, url, home } = input;
	let path = "/";
	try {
		const parsed = new URL(url);
		if (parsed.hostname === "localhost" || /^(127\.|\[?::1)/.test(parsed.hostname)) return null;
		path = `${parsed.pathname}${parsed.search}`;
	} catch {
		return null;
	}
	const usable =
		input.robots !== null &&
		input.robots.status >= 200 &&
		input.robots.status < 300 &&
		!/html/i.test(input.robots.contentType);
	const robots = usable && input.robots ? parseRobots(input.robots.text) : null;
	const crawlers = AI_CRAWLERS.filter((c) => crawlerAgent(c.id) && (!robots || robotsAllows(robots, c.id, path)));

	const attempt = async (userAgent?: string): Promise<Fetched | null> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			return await Promise.race([
				get(url, userAgent ? { userAgent } : undefined),
				new Promise<null>((resolve) => {
					timer = setTimeout(() => resolve(null), PROBE_MS);
				}),
			]);
		} catch {
			return null;
		} finally {
			clearTimeout(timer);
		}
	};

	const refused: { id: string; operator: string; purpose: string; how: string }[] = [];
	let next = 0;
	async function worker() {
		while (!input.signal?.aborted) {
			const crawler = crawlers[next];
			next += 1;
			if (!crawler) return;
			const agent = crawlerAgent(crawler.id) ?? undefined;
			let got = await attempt(agent);
			if (!got && !input.signal?.aborted) got = await attempt(agent);
			const how = refusal(got, home);
			if (how) refused.push({ ...crawler, how });
		}
	}
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, crawlers.length) }, worker));
	if (refused.length === 0 || input.signal?.aborted) return null;

	const again = await attempt();
	if (!again || !fine(again)) return null;

	const order = new Map(AI_CRAWLERS.map((c, index) => [c.id, index]));
	refused.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
	const names = refused.map((c) => `${c.id} (${c.operator})`);
	const first = names[0] ?? "";
	return {
		checkId: "crawler-firewall",
		severity: refused.some((c) => c.purpose !== "training") ? "high" : "medium",
		url,
		title:
			refused.length === 1
				? `A firewall turns away ${first}, which robots.txt allows`
				: `A firewall turns away ${refused.length} AI crawlers that robots.txt allows`,
		evidence: `The home page answered OpenAEO normally, but refused the same request when it named one of these crawlers: ${refused.map((c) => `${c.id} (${c.how})`).join(", ")}. robots.txt does not block them, so the block is a firewall, CDN or bot-protection rule.`,
		fix: `Open your CDN or firewall's bot settings and allow the crawlers you want. In Cloudflare this is under Security, Bots: "Block AI bots" and AI Crawl Control. This test came from OpenAEO's address with the crawler's name, so a firewall that checks crawlers by address can refuse the test and still let the real crawler in; its log of requests from ${first.split(" ")[0]} settles it. If they were blocked on purpose, leave them.`,
	};
}
