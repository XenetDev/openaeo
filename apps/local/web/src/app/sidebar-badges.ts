import type { AnswerView, FindingView, LatestAudit, OpportunitiesView, PageId, PlanView, PromptStatView } from "@api";
import { planProgress } from "./plan-progress";

export type NavBadge = { text: string; tone: "danger" | "warning" | "info"; title: string };

type Counted = {
	plan: PlanView;
	answers: Pick<AnswerView, "errorCode" | "brandRank">[];
	stats: Pick<PromptStatView, "active" | "latest">[];
	found: Pick<OpportunitiesView, "missed">;
	audit: {
		audit: Pick<NonNullable<LatestAudit["audit"]>, "status"> | null;
		findings: Pick<FindingView, "title" | "severity">[];
	};
};

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

function share(won: number, total: number, title: (won: number, total: number) => string): NavBadge | null {
	if (total <= 0) return null;
	return {
		text: `${won}/${total}`,
		tone: won === 0 ? "danger" : won * 2 < total ? "warning" : "info",
		title: title(won, total),
	};
}

export function sidebarBadges(data: Counted): Partial<Record<PageId, NavBadge>> {
	const badges: Partial<Record<PageId, NavBadge>> = {};
	const add = (page: PageId, badge: NavBadge | null) => {
		if (badge) badges[page] = badge;
	};

	add("plan", planProgress(data.plan.done, data.plan.steps.length));

	const answered = data.answers.filter((answer) => answer.errorCode === null);
	add(
		"answers",
		share(
			answered.filter((answer) => answer.brandRank !== null).length,
			answered.length,
			(named, total) => `Named in ${named} of ${total} ${plural(total, "answer")} in the latest run`,
		),
	);

	const asked = data.stats.filter((stat) => stat.active && stat.latest !== null);
	add(
		"prompts",
		share(
			asked.filter((stat) => (stat.latest ?? 0) > 0).length,
			asked.length,
			(named, total) => `Named for ${named} of ${total} ${plural(total, "question")} in the latest run`,
		),
	);

	const missed = data.found.missed.length;
	if (missed > 0)
		add("opportunities", {
			text: String(missed),
			tone: "warning",
			title: `${missed} ${plural(missed, "question")} where others are named and you are not`,
		});

	if (data.audit.audit?.status === "done") {
		const problems = new Set(data.audit.findings.map((finding) => finding.title)).size;
		if (problems > 0)
			add("audit", {
				text: String(problems),
				tone: data.audit.findings.some((finding) => finding.severity === "high") ? "danger" : "warning",
				title: `${problems} ${plural(problems, "problem")} found on your site`,
			});
	}
	return badges;
}
