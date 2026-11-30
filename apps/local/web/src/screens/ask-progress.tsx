import type { AskStep } from "@api";
import { ArrowDown01Icon, ArrowUp01Icon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { Icon } from "@/components/app-shell";

export type LiveStep = AskStep & { done?: boolean };

const stateOf = (step: LiveStep) => (step.failed ? "failed" : step.done === false ? "active" : "done");

function Steps({ steps, waiting }: { steps: LiveStep[]; waiting?: string }) {
	return (
		<ol className="oa-steps">
			{steps.map((step) => (
				<li key={step.id} data-state={stateOf(step)}>
					<span className="oa-steps-dot" aria-hidden="true" />
					<span className="oa-steps-text">
						<span className="oa-steps-label">{step.label}</span>
						{step.detail ? <span className="oa-steps-detail">{step.detail}</span> : null}
					</span>
				</li>
			))}
			{waiting ? (
				<li data-state="active">
					<span className="oa-steps-dot" aria-hidden="true" />
					<span className="oa-steps-text">
						<span className="oa-steps-label">{waiting}</span>
					</span>
				</li>
			) : null}
		</ol>
	);
}

export function AskProgress({ steps, engine }: { steps: LiveStep[]; engine: string }) {
	const [seconds, setSeconds] = useState(0);
	useEffect(() => {
		const started = Date.now();
		const timer = window.setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
		return () => window.clearInterval(timer);
	}, []);
	const looking = steps.some((step) => step.done === false);
	return (
		<div className="oa-working" role="status">
			<p className="oa-working-head">
				<span className="oa-working-pulse" aria-hidden="true" />
				Working
				<span className="oa-quiet">{seconds}s</span>
			</p>
			<Steps steps={steps} waiting={looking ? undefined : `${engine || "The engine"} is thinking`} />
		</div>
	);
}

export function AskTrail({ steps, note }: { steps: AskStep[]; note?: string }) {
	const [open, setOpen] = useState(false);
	if (steps.length === 0) return null;
	return (
		<div className="oa-trail">
			<button type="button" className="oa-trail-toggle" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
				Worked through {steps.length} {steps.length === 1 ? "step" : "steps"}
				{note ? ` · ${note}` : ""}
				<Icon icon={open ? ArrowUp01Icon : ArrowDown01Icon} size={14} />
			</button>
			{open ? <Steps steps={steps} /> : null}
		</div>
	);
}
