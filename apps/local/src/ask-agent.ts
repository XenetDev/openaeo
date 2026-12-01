import { createSafeFetch, type Provider, pageText, parsePage, toDomain } from "@openaeo/engine";
import type { AskSource, AskStep } from "./api-types";
import { buildCompetitorInsight } from "./competitor-insight";
import type { Project, Store } from "./store/types";

export const MAX_CALLS = 5;
const MAX_TOOLS = 3;
const MAX_PAGES = 3;
const TOOL_LINE = /^\s*\[\[tool:([a-z]+)(?:\|([^\]\n]{1,400}))?\]\]\s*$/;

export type AskTool = { name: string; arg: string };
export type Lookup = {
	tool: AskTool;
	label: string;
	detail: string;
	text: string;
	failed?: boolean;
	sources?: AskSource[];
};
export type PageRead = {
	url: string;
	title: string;
	description: string;
	words: number;
	headings: string[];
	text: string;
};
export type ReadPage = (url: string) => Promise<PageRead>;

export const TOOL_GUIDE = [
	"[[tool:read|https://example.com/page]] reads a public web page: a link the user gave, or a page on the brand's or a competitor's site",
	"[[tool:answers|words]] searches the full text of the latest run's answers and the questions that were asked; use an engine name, a brand or a topic",
	"[[tool:competitor|name]] shows where a tracked competitor is named, what the engines said about them and which sites were cited",
	"[[tool:audit]] lists every finding from the latest site audit with the pages it is on and how to fix it",
	"[[tool:sources|domain]] lists the pages on one site that the engines cited, or the most cited pages when no domain is given",
];

export function splitTools(reply: string): { text: string; tools: AskTool[] } {
	const kept: string[] = [];
	const tools: AskTool[] = [];
	for (const line of reply.split("\n")) {
		const hit = TOOL_LINE.exec(line);
		if (hit) tools.push({ name: hit[1] ?? "", arg: (hit[2] ?? "").trim() });
		else if (!/^\s*\[\[tool:/.test(line)) kept.push(line);
	}
	return { text: kept.join("\n").trim(), tools };
}

const cut = (text: string, max: number) => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shortUrl = (url: string) => cut(url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), 60);
const linkTo = (url: string): AskSource => ({
	label: cut(shortUrl(url), 36),
	...(/^https?:\/\//i.test(url) ? { href: url } : {}),
});

export function createPageReader(fetchPage = createSafeFetch({ timeoutMs: 15_000 })): ReadPage {
	return async (input) => {
		const address = /^https?:\/\//i.test(input) ? input : `https://${input}`;
		const page = await fetchPage(address);
		if (page.status >= 400) throw new Error(`The page answered with status ${page.status}.`);
		if (!/html|text\/plain/i.test(page.contentType)) throw new Error("That address is not a web page.");
		const model = parsePage(page.url, page.text);
		return {
			url: page.url,
			title: model.title,
			description: model.description,
			words: model.words,
			headings: model.headings.slice(0, 40).map((heading) => `${"#".repeat(heading.level)} ${heading.text}`),
			text: pageText(page.text),
		};
	};
}

type Found = Omit<Lookup, "tool" | "label">;
type Tool = { label: (arg: string) => string; run: (arg: string) => Promise<Found> };

export function askTools(store: Store, project: Project, readPage: ReadPage): Record<string, Tool> {
	const latest = async () => (await store.runs.list(project.id, 10)).find((run) => run.status !== "running") ?? null;
	const answersOf = async () => {
		const run = await latest();
		if (!run) return [];
		const questions = new Map((await store.prompts.list(project.id)).map((prompt) => [prompt.id, prompt.text]));
		return (await store.answers.listByRun(run.id))
			.filter((answer) => answer.errorCode === null)
			.map((answer) => ({ ...answer, question: questions.get(answer.promptId) ?? "" }));
	};
	let pages = 0;

	return {
		read: {
			label: (arg) => `Reading ${shortUrl(arg)}`,
			async run(arg) {
				if (!arg) throw new Error("No address was given.");
				if (++pages > MAX_PAGES) throw new Error(`Only ${MAX_PAGES} pages can be read for one question.`);
				const page = await readPage(arg);
				return {
					sources: [linkTo(page.url)],
					detail: `${page.title ? `“${cut(page.title, 70)}”, ` : ""}${count(page.words, "word")}, ${count(page.headings.length, "heading")}`,
					text: [
						`Page: ${page.url}`,
						`Title: ${page.title || "none"}`,
						`Description: ${page.description || "none"}`,
						`Words: ${page.words}`,
						page.headings.length ? `Headings:\n${page.headings.join("\n")}` : "Headings: none",
						`Text:\n${page.text || "The page has no readable text without JavaScript."}`,
					].join("\n"),
				};
			},
		},
		answers: {
			label: (arg) => (arg ? `Searching the answers for “${cut(arg, 50)}”` : "Reading the answers"),
			async run(arg) {
				const all = await answersOf();
				if (all.length === 0) return { detail: "No finished run yet", text: "No run has finished yet." };
				const terms = arg.toLowerCase().split(/\s+/).filter(Boolean);
				const haystack = (answer: (typeof all)[number]) =>
					`${answer.engine} ${answer.question} ${answer.text}`.toLowerCase();
				const every = all.filter((answer) => terms.every((term) => haystack(answer).includes(term)));
				const hits = every.length
					? every
					: all.filter((answer) => terms.some((term) => haystack(answer).includes(term)));
				const shown = hits.slice(0, 6);
				return {
					detail: `${hits.length} of ${count(all.length, "answer")} matched${shown.length < hits.length ? `, read the first ${shown.length}` : ""}`,
					text: shown.length
						? shown
								.map(
									(answer) =>
										`[${answer.engine}] asked "${cut(answer.question, 200)}"${answer.brandRank === null ? ", brand not named" : `, brand named at position ${answer.brandRank}`}. Cited: ${
											answer.citations
												.slice(0, 6)
												.map((source) => source.url)
												.join(", ") || "nothing"
										}. Answer: ${cut(answer.text, 1800)}`,
								)
								.join("\n")
						: `None of the ${all.length} answers mention ${arg}.`,
				};
			},
		},
		competitor: {
			label: (arg) => `Looking at where ${cut(arg, 40)} is named`,
			async run(arg) {
				const insight = await buildCompetitorInsight(store, project.id, arg);
				if (!insight) {
					const tracked = (await store.competitors.list(project.id)).map((competitor) => competitor.name);
					throw new Error(
						tracked.length
							? `${arg} is not tracked. Tracked: ${tracked.join(", ")}.`
							: "No competitors are tracked yet.",
					);
				}
				return {
					detail: `Named in ${insight.named} of ${count(insight.answers, "answer")}`,
					text: [
						`${insight.name}: named in ${insight.named} of ${insight.answers} answers${insight.averageRank === null ? "" : `, average position ${insight.averageRank.toFixed(1)}`}.`,
						...insight.questions
							.slice(0, 12)
							.map(
								(item) =>
									`Named for "${cut(item.question, 160)}" by ${item.engines.join(", ")}; the user's brand ${item.brandNamed ? "is" : "is not"} named there.`,
							),
						...insight.quotes.slice(0, 6).map((quote) => `[${quote.engine}] said: ${cut(quote.text, 400)}`),
						insight.sites.length
							? `Sites cited in those answers: ${insight.sites
									.slice(0, 12)
									.map((site) => `${site.domain} (${site.citations})`)
									.join(", ")}`
							: "",
						insight.pages.length
							? `Their own pages that were cited: ${insight.pages
									.slice(0, 8)
									.map((page) => page.url)
									.join(", ")}`
							: "",
					]
						.filter(Boolean)
						.join("\n"),
				};
			},
		},
		audit: {
			label: () => "Reading the site audit findings",
			async run() {
				const audit = await store.audits.latest(project.id);
				if (audit?.status !== "done") return { detail: "No audit yet", text: "No site audit has finished yet." };
				const findings = await store.audits.findings(audit.id);
				const grouped = new Map<string, { severity: string; fix: string; pages: string[] }>();
				for (const finding of findings) {
					const entry = grouped.get(finding.title) ?? { severity: finding.severity, fix: finding.fix, pages: [] };
					entry.pages.push(finding.url);
					grouped.set(finding.title, entry);
				}
				return {
					detail: `${count(grouped.size, "finding")} across ${count(audit.pages.length, "page")}`,
					text: [
						`Audit of ${audit.origin}: score ${audit.score ?? 0} of 100. Pages read: ${audit.pages.map((page) => page.url).join(", ")}`,
						...[...grouped].map(
							([title, entry]) =>
								`(${entry.severity}) ${title}. On: ${entry.pages.slice(0, 6).join(", ")}. Fix: ${cut(entry.fix, 400)}`,
						),
					].join("\n"),
				};
			},
		},
		sources: {
			label: (arg) => (arg ? `Checking which pages on ${cut(arg, 50)} were cited` : "Going through the cited pages"),
			async run(arg) {
				const all = await answersOf();
				const wanted = arg ? (toDomain(arg) ?? arg.toLowerCase()) : null;
				const pages = new Map<string, { title: string; engines: Set<string>; questions: Set<string> }>();
				for (const answer of all)
					for (const source of answer.citations) {
						const domain = toDomain(source.url);
						if (wanted && domain !== wanted && !domain?.endsWith(`.${wanted}`)) continue;
						const entry = pages.get(source.url) ?? {
							title: source.title ?? "",
							engines: new Set(),
							questions: new Set(),
						};
						entry.engines.add(answer.engine);
						entry.questions.add(answer.question);
						pages.set(source.url, entry);
					}
				const ranked = [...pages].sort((a, b) => b[1].questions.size - a[1].questions.size).slice(0, 15);
				return {
					sources: ranked.map(([url]) => linkTo(url)),
					detail: wanted ? `${count(pages.size, "page")} cited` : `${count(pages.size, "page")} cited in all`,
					text: ranked.length
						? ranked
								.map(
									([url, entry]) =>
										`${url}${entry.title ? ` (${cut(entry.title, 80)})` : ""}: cited by ${[...entry.engines].join(", ")} for ${[...entry.questions].map((question) => `"${cut(question, 100)}"`).join("; ")}`,
								)
								.join("\n")
						: wanted
							? `No answer cited a page on ${wanted}.`
							: "No answer cited any page.",
				};
			},
		},
	};
}

const LINK = /https?:\/\/[^\s<>"')\]]+/gi;

export const linksIn = (question: string): AskTool[] =>
	[...new Set((question.match(LINK) ?? []).map((url) => url.replace(/[.,;:!?]+$/, "")))]
		.slice(0, 2)
		.map((url) => ({ name: "read", arg: url }));

export type AskProgress = (step: AskStep, done: boolean) => void;

export async function runAsk(o: {
	provider: Provider;
	prompt: (found: Lookup[], last: boolean) => string;
	tools: Record<string, Tool>;
	onStep?: AskProgress;
	maxCalls?: number;
	first?: AskTool[];
}): Promise<{ text: string; steps: AskStep[]; calls: number }> {
	const found: Lookup[] = [];
	const steps: AskStep[] = [];
	const limit = o.maxCalls ?? MAX_CALLS;
	const look = async (tool: AskTool, round: number) => {
		const spec = o.tools[tool.name] as Tool;
		const step: AskStep = { id: `${round}-${steps.length}`, label: spec.label(tool.arg) };
		o.onStep?.(step, false);
		const result = await spec.run(tool.arg).then(
			(value): Found => value,
			(error): Found => {
				const message = error instanceof Error && error.message ? error.message : "That could not be looked up.";
				return { detail: message, text: `Could not be looked up: ${message}`, failed: true };
			},
		);
		const finished: AskStep = {
			...step,
			detail: result.detail,
			...(result.sources?.length ? { sources: result.sources } : {}),
			...(result.failed ? { failed: true } : {}),
		};
		steps.push(finished);
		found.push({ tool, label: step.label, ...result });
		o.onStep?.(finished, true);
	};
	for (const tool of (o.first ?? []).filter((item) => o.tools[item.name])) await look(tool, 0);
	for (let call = 1; ; call++) {
		const last = call >= limit;
		const answer = await o.provider.ask(o.prompt(found, last), { timeoutMs: 180_000 });
		const { text, tools } = splitTools(answer.text);
		const fresh = tools
			.filter((tool) => o.tools[tool.name])
			.filter(
				(tool, index, list) =>
					list.findIndex((other) => other.name === tool.name && other.arg === tool.arg) === index &&
					!found.some((done) => done.tool.name === tool.name && done.tool.arg === tool.arg),
			)
			.slice(0, MAX_TOOLS);
		if (last || fresh.length === 0) {
			if (!text) throw new Error("The engine did not write an answer.");
			return { text, steps, calls: call };
		}
		for (const tool of fresh) await look(tool, call);
	}
}
