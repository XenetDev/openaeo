import type { ComparedQuestion, FixView, RunComparison, RunView } from "@api";
import { Add01Icon, Delete02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { api } from "@/api";
import { Icon } from "@/components/app-shell";
import { Badge, type BadgeTone } from "@/components/ui/badge-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { IconButton } from "@/components/ui/icon-button-clean";
import { Select } from "@/components/ui/select-clean";
import { Skeleton } from "@/components/ui/skeleton-clean";
import { TextField } from "@/components/ui/text-field-clean";
import { toast } from "@/components/ui/toaster-clean";
import { day, when } from "./shared";

type Props = {
	projectId: string;
	brand: string;
	runs: RunView[];
	/** Changes when the latest run moves on, so the comparison is fetched again */
	beat: string;
};

const CHANGES: Record<ComparedQuestion["change"], { label: string; tone: BadgeTone }> = {
	gained: { label: "Now named", tone: "success" },
	lost: { label: "No longer named", tone: "danger" },
	up: { label: "Named more", tone: "info" },
	down: { label: "Named less", tone: "warning" },
	new: { label: "New question", tone: "purple" },
	dropped: { label: "No longer asked", tone: "neutral" },
	same: { label: "Unchanged", tone: "neutral" },
};

const rate = (count: number, total: number) =>
	total > 0 ? `${count} of ${total} (${Math.round((count / total) * 100)}%)` : "none";
const today = () => new Date().toISOString().slice(0, 10);
const tallyOf = (side: ComparedQuestion["before"]) => (side ? `${side.named} of ${side.answers}` : "not asked");
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");

/** Two finished runs side by side on the questions both asked, and the dated log of fixes shipped. */
export function RunCompare({ projectId, brand, runs, beat }: Props) {
	const finished = runs.filter((run) => run.status !== "running");
	const [from, setFrom] = useState<string | null>(null);
	const [to, setTo] = useState<string | null>(null);
	const later = finished.find((run) => run.id === to) ?? finished[0];
	const earlier =
		finished.find((run) => run.id === from && run.id !== later?.id) ??
		finished.find((run) => later && run.startedAt < later.startedAt);
	const [compared, setCompared] = useState<RunComparison | null>(null);
	const [loading, setLoading] = useState(false);
	const [fixes, setFixes] = useState<FixView[] | null>(null);
	const [text, setText] = useState("");
	const [date, setDate] = useState(today());
	const [adding, setAdding] = useState(false);
	const [removing, setRemoving] = useState<string | null>(null);
	const [all, setAll] = useState(false);

	// biome-ignore lint/correctness/useExhaustiveDependencies: fetched again when the latest run moves on or a fix is logged
	useEffect(() => {
		if (!earlier || !later) return setCompared(null);
		let stale = false;
		setLoading(true);
		void api
			.compare(projectId, earlier.id, later.id)
			.then(
				(result) => !stale && setCompared(result.comparison),
				() => !stale && setCompared(null),
			)
			.finally(() => !stale && setLoading(false));
		return () => {
			stale = true;
		};
	}, [projectId, earlier?.id, later?.id, beat, fixes?.length]);

	useEffect(() => {
		let stale = false;
		void api.fixes(projectId).then(
			(result) => !stale && setFixes(result.fixes),
			() => !stale && setFixes([]),
		);
		return () => {
			stale = true;
		};
	}, [projectId]);

	const add = async () => {
		const clean = text.trim();
		if (!clean || adding) return;
		setAdding(true);
		try {
			const at = date === today() ? undefined : Date.parse(`${date}T12:00:00`);
			setFixes((await api.addFix(projectId, clean, Number.isFinite(at) ? at : undefined)).fixes);
			setText("");
			toast.success("Fix logged");
		} catch (error) {
			toast.error("That fix was not logged", { description: messageOf(error) });
		} finally {
			setAdding(false);
		}
	};
	const remove = async (id: string) => {
		setRemoving(id);
		try {
			setFixes((await api.removeFix(projectId, id)).fixes);
		} catch (error) {
			toast.error("That entry was not removed", { description: messageOf(error) });
		} finally {
			setRemoving(null);
		}
	};

	const options = finished.map((run) => ({ value: run.id, label: when(run.startedAt) }));
	const changed = compared?.questions.filter((question) => question.change !== "same") ?? [];
	const shown = all ? changed : changed.slice(0, 8);

	return (
		<div className="oa-cols-2">
			<Card>
				<CardHeader
					title="Before and after"
					description={`Two runs side by side, on the questions both asked, so you can see what moved for ${brand}.`}
				/>
				<CardContent>
					{!earlier || !later ? (
						<p className="oa-quiet">This needs two finished runs. Run again after making a change to see what moved.</p>
					) : (
						<>
							<div className="oa-compare-pick">
								<Select aria-label="Earlier run" options={options} value={earlier.id} onChange={setFrom} />
								<span>against</span>
								<Select aria-label="Later run" options={options} value={later.id} onChange={setTo} />
							</div>
							{loading && !compared ? (
								<Skeleton style={{ height: 96, marginTop: 14 }} />
							) : compared ? (
								<>
									<dl className="oa-compare-sides">
										<div>
											<dt>Named in</dt>
											<dd>
												{rate(compared.from.named, compared.from.answers)}
												<i aria-hidden="true">→</i>
												<b>{rate(compared.to.named, compared.to.answers)}</b>
											</dd>
										</div>
										{compared.from.read > 0 || compared.to.read > 0 ? (
											<div>
												<dt>Recommended in</dt>
												<dd>
													{rate(compared.from.picked, compared.from.read)}
													<i aria-hidden="true">→</i>
													<b>{rate(compared.to.picked, compared.to.read)}</b>
												</dd>
											</div>
										) : null}
										<div>
											<dt>Questions</dt>
											<dd>
												{[
													`${compared.counts.gained} gained`,
													`${compared.counts.lost} lost`,
													...(compared.counts.up ? [`${compared.counts.up} named more`] : []),
													...(compared.counts.down ? [`${compared.counts.down} named less`] : []),
													`${compared.counts.same} unchanged`,
												].join(" · ")}
											</dd>
										</div>
									</dl>
									<p className="oa-quiet" style={{ marginTop: 10 }}>
										{compared.fixes.length > 0
											? `${compared.fixes.length} ${compared.fixes.length === 1 ? "fix was" : "fixes were"} logged between these runs: ${compared.fixes
													.map((fix) => fix.text)
													.join("; ")}`
											: "No fixes were logged between these runs."}
									</p>
									{shown.length > 0 ? (
										<div className="oa-missed" style={{ marginTop: 14 }}>
											{shown.map((question) => (
												<div key={question.question}>
													<span className="oa-grow">
														<b>{question.question}</b>
														<small className="oa-lost-why">
															Named in {tallyOf(question.before)}, then {tallyOf(question.after)}
														</small>
													</span>
													<Badge tone={CHANGES[question.change].tone}>{CHANGES[question.change].label}</Badge>
												</div>
											))}
										</div>
									) : (
										<p className="oa-quiet" style={{ marginTop: 14 }}>
											Every question both runs asked came out the same.
										</p>
									)}
									{changed.length > 8 ? (
										<Button variant="ghost" size="sm" style={{ marginTop: 10 }} onClick={() => setAll(!all)}>
											{all ? "Show fewer" : `Show all ${changed.length}`}
										</Button>
									) : null}
								</>
							) : (
								<p className="oa-quiet" style={{ marginTop: 14 }}>
									These two runs could not be compared. Choose two different runs.
								</p>
							)}
						</>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader
					title="Fix log"
					description="What you changed and when. Marking a plan step done adds an entry. Runs are read against these dates."
				/>
				<CardContent>
					<form
						className="oa-fix-form"
						onSubmit={(event) => {
							event.preventDefault();
							void add();
						}}
					>
						<TextField
							aria-label="What changed"
							placeholder="For example: rewrote the pricing page"
							value={text}
							maxLength={300}
							onChange={(event) => setText(event.target.value)}
						/>
						<TextField
							aria-label="Date it shipped"
							type="date"
							value={date}
							max={today()}
							onChange={(event) => setDate(event.target.value || today())}
						/>
						<Button
							type="submit"
							size="sm"
							loading={adding}
							disabled={text.trim() === ""}
							icon={<Icon icon={Add01Icon} size={14} />}
						>
							Log fix
						</Button>
					</form>
					{fixes === null ? (
						<Skeleton style={{ height: 64, marginTop: 14 }} />
					) : fixes.length === 0 ? (
						<p className="oa-quiet" style={{ marginTop: 14 }}>
							Nothing logged yet.
						</p>
					) : (
						<ul className="oa-fixes">
							{fixes.slice(0, 30).map((fix) => (
								<li key={fix.id}>
									<small>{day(fix.at)}</small>
									<span>{fix.text}</span>
									<IconButton
										icon={Delete02Icon}
										label={`Remove: ${fix.text}`}
										size="sm"
										disabled={removing === fix.id}
										onClick={() => void remove(fix.id)}
									/>
								</li>
							))}
						</ul>
					)}
				</CardContent>
			</Card>
		</div>
	);
}
