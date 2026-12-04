import { z } from "zod";
import { LOST_REASONS, PAGE_KINDS } from "../api-types";
import { buildOpportunities } from "../opportunities";
import { buildReport, buildSources } from "../report";
import { ANSWER_NOTICE, count, isReply, type McpContext, oneLine, projectArg, say, tagArg, when } from "./shared";

const MAX_NAMED = 8;
const MAX_PAGE_QUESTIONS = 4;
const WHOSE = {
	yours: "the brand's own",
	competitor: "a tracked competitor's",
	recommended: "a business the answers recommend",
	other: "another site",
} as const;
const more = (total: number, shown: number) =>
	total > shown ? [`  …and ${total - shown} more; pass a higher limit to see them.`] : [];

export function registerInsightTools({ server, store, resolve, label }: McpContext): void {
	server.registerTool(
		"get_opportunities",
		{
			description:
				"Find where a brand can gain ground, from its latest finished run: the questions where AI engines named a competitor and not the brand (with which engines, and who was named instead), the outside sites the engines cite that are worth being mentioned on, and the website fixes that matter most.",
			inputSchema: {
				...projectArg,
				limit: z.number().int().min(1).max(100).optional().describe("Maximum entries in each section. Default 25."),
			},
			annotations: { readOnlyHint: true },
		},
		async ({ project, limit }) => {
			const found = await resolve(project);
			if (isReply(found)) return found;
			const { runId, missed, lost, reasons, wrongFacts, audited, sites, fixes } = await buildOpportunities(
				store,
				found.id,
			);
			const max = limit ?? 25;
			if (missed.length + lost.length + sites.length + fixes.length === 0)
				return say(
					runId
						? `Nothing to chase right now for ${found.name}: it is named wherever its competitors are, and no outside site is being cited. Add more questions with add_questions to look wider.`
						: `No finished run yet for ${found.name}, so there are no opportunities to list. Use run_prompts to start a run, and run_audit to find website fixes.`,
				);
			const lines = [
				`Opportunities for ${found.name}${runId ? ", from the latest finished run" : " (no finished run yet; use run_prompts to start one)"}`,
				`${count(missed.length, "question")} it is missing from · ${count(sites.length, "site")} worth being on · ${fixes.length} website ${fixes.length === 1 ? "fix" : "fixes"}`,
			];
			if (lost.length > 0)
				lines.push(
					"",
					`Why ${found.name} is not recommended: ${count(lost.length, "question")} where no answer puts it forward as a choice, each with one reason`,
					...reasons.map(
						({ reason, questions }) =>
							`  ${LOST_REASONS[reason].label}: ${count(questions, "question")}. ${LOST_REASONS[reason].means} Fix: ${LOST_REASONS[reason].fix}`,
					),
					...(wrongFacts > 0
						? [
								`  Wrong facts: ${wrongFacts} stated about ${found.name} when it was asked about by name. get_brand_answers lists them with the page each came from.`,
							]
						: []),
					ANSWER_NOTICE,
					...lost
						.slice(0, max)
						.flatMap((item) => [
							`> [${LOST_REASONS[item.reason].label}] ${oneLine(item.question)}${
								item.picked.length ? ` · recommended instead: ${item.picked.map(oneLine).join(", ")}` : ""
							}${item.why ? ` · reason given: ${oneLine(item.why)}` : ""}`,
							...item.pages.map(
								(page) =>
									`>   cited page: ${oneLine(page.url)} (${PAGE_KINDS[page.kind]}, cited ${count(page.citations, "time")})`,
							),
							...(audited && item.pages.length > 0
								? [
										item.yours
											? `>   ${found.name}'s closest page: ${oneLine(item.yours)}`
											: `>   ${found.name} has no page that matches this question`,
									]
								: []),
						]),
					...(lost.length > max ? [`…and ${lost.length - max} more; pass a higher limit to see them.`] : []),
					...(audited ? [] : ["Run run_audit to see which of the brand's own pages is closest to each question."]),
				);
			if (missed.length > 0)
				lines.push(
					"",
					`Questions where a competitor is named and ${found.name} is not`,
					...missed
						.slice(0, max)
						.flatMap((miss) => [
							`  ${oneLine(miss.question)}`,
							`    Not named by: ${miss.engines.map(label).join(", ")}`,
							`    Named instead: ${miss.named.slice(0, MAX_NAMED).map(oneLine).join(", ")}${
								miss.named.length > MAX_NAMED ? ` and ${miss.named.length - MAX_NAMED} more` : ""
							}`,
						]),
					...more(missed.length, max),
					"  Use list_answers with a question to read what earned the competitor the mention.",
				);
			if (fixes.length > 0)
				lines.push(
					"",
					"Website fixes that matter most, from the latest audit (get_fix_brief has the instructions)",
					...fixes.slice(0, max).map((fix) => `  [${fix.severity}] ${fix.title} (${count(fix.pages, "page")})`),
					...more(fixes.length, max),
				);
			if (sites.length > 0)
				lines.push(
					"",
					`Sites worth being mentioned on: cited by the engines, owned by neither ${found.name} nor a competitor`,
					ANSWER_NOTICE,
					...sites
						.slice(0, max)
						.map(
							(site) =>
								`> ${oneLine(site.domain)}: cited ${count(site.citations, "time")} across ${count(site.questions, "question")}`,
						),
					...(sites.length > max ? [`…and ${sites.length - max} more; pass a higher limit to see them.`] : []),
				);
			return say(lines.join("\n"));
		},
	);

	server.registerTool(
		"list_sources",
		{
			description:
				"List the websites AI engines cited in a brand's latest finished run, most cited first: how many citations each got, whether it is the brand's own site, which engines cited it and in how many questions. These are the places worth being mentioned on. Pass by: \"page\" for the exact pages instead, each with its type (directory, price guide, comparison, forum, video, business page or article) and the questions it was cited for.",
			inputSchema: {
				...projectArg,
				tag: tagArg.optional().describe("Only count answers to questions with this tag."),
				by: z
					.enum(["site", "page"])
					.optional()
					.describe(
						'"site" (default) lists cited websites. "page" lists the exact pages cited, each with its type, whose it is and the questions it was cited for.',
					),
				limit: z.number().int().min(1).max(100).optional().describe("Maximum sites or pages to return. Default 25."),
			},
			annotations: { readOnlyHint: true },
		},
		async ({ project, tag, by, limit }) => {
			const found = await resolve(project);
			if (isReply(found)) return found;
			if (by === "page") {
				const report = await buildReport(store, found.id, { tag, trendRuns: 1 });
				if (report.pages.length === 0)
					return say(`No cited pages yet for ${found.name}. Use run_prompts to start a run.`);
				const shown = report.pages.slice(0, limit ?? 25);
				return say(
					[
						`Pages cited in the latest finished run for ${found.name}, the ones cited for the most questions first (showing ${shown.length}).`,
						ANSWER_NOTICE,
						...shown.flatMap((page) => [
							`> ${oneLine(page.url)}: ${PAGE_KINDS[page.kind]} · ${WHOSE[page.owner]} · ${count(page.citations, "citation")} · cited by ${page.engines.map(label).join(", ")}`,
							...page.questions.slice(0, MAX_PAGE_QUESTIONS).map((question) => `>   for: ${oneLine(question)}`),
						]),
					].join("\n"),
				);
			}
			const { run, sites } = await buildSources(store, found.id, { tag });
			if (!run) return say(`No sources yet for ${found.name}: there is no run. Use run_prompts to start one.`);
			if (sites.length === 0)
				return say(
					`No sources yet for ${found.name}: the engines answered the run of ${when(run.startedAt)} without linking to any site${tag ? ` for questions tagged "${oneLine(tag)}"` : ""}.`,
				);
			const shown = sites.slice(0, limit ?? 25);
			return say(
				[
					`${count(sites.length, "site")} cited in the run of ${when(run.startedAt)} for ${found.name}${
						tag ? `, for questions tagged "${oneLine(tag)}"` : ""
					}, most cited first${shown.length < sites.length ? ` (showing ${shown.length})` : ""}.`,
					ANSWER_NOTICE,
					...shown.map(
						(site) =>
							`> ${oneLine(site.domain)}: ${count(site.citations, "citation")} · ${site.isBrand ? "yours" : "another site"} · cited by ${site.engines
								.map(label)
								.join(", ")} · in ${count(site.questions, "question")}`,
					),
				].join("\n"),
			);
		},
	);
}
