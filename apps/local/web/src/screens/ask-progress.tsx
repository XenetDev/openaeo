import type { AskStep } from "@api";
import { useMemo } from "react";
import { ThinkingState, type ThinkingStep } from "@/components/ui/thinking-state-clean";

export type LiveStep = AskStep & { done?: boolean };

const CHIPS = 4;

const toThinking = (step: LiveStep): ThinkingStep =>
	step.sources?.length
		? {
				kind: "search",
				label: step.label,
				activeLabel: step.label,
				detail: step.detail,
				sources: step.sources.slice(0, CHIPS),
				moreSources: step.sources.slice(CHIPS),
			}
		: { kind: "step", label: step.label, detail: step.detail };

type Props = { steps: LiveStep[]; engine: string; pending: boolean; took?: number; note?: string };

export function AskThinking({ steps, engine, pending, took, note }: Props) {
	const list = useMemo(() => {
		const shown = steps.map(toThinking);
		const looking = steps.some((step) => step.done === false);
		return pending && !looking
			? [...shown, { kind: "step" as const, label: `Waiting for ${engine || "the engine"}` }]
			: shown;
	}, [steps, engine, pending]);
	return (
		<ThinkingState
			live
			hold={pending}
			elapsed={took}
			collapseOnDone
			steps={list}
			doneLabel="Finished"
			doneNote={note || undefined}
		/>
	);
}
