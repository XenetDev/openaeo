export type PlanTone = "danger" | "warning" | "info";

export function planProgress(done: number, total: number): { text: string; tone: PlanTone; title: string } | null {
	if (total <= 0) return null;
	const finished = Math.min(Math.max(0, done), total);
	return {
		text: `${finished}/${total}`,
		tone: finished === 0 ? "danger" : finished === total ? "info" : "warning",
		title: `${finished} of ${total} plan ${total === 1 ? "step" : "steps"} done`,
	};
}
