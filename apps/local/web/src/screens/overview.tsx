import {
	type EngineView,
	type PageId,
	type PlanView,
	type ProjectView,
	QUESTION_KINDS,
	QUESTION_WORDINGS,
	type QuestionKind,
	type QuestionWording,
	type ReportView,
} from "@api";
import {
	Analytics01Icon,
	ArrowRight02Icon,
	ChartIncreaseIcon,
	News01Icon,
	PlayIcon,
	StopIcon,
} from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { usePending } from "@/app/use-pending";
import { ChartCard } from "@/components/analytics";
import { EmptyState, Icon, Spinner } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { ChangeSummary, type MetricChange } from "@/components/ui/change-summary-clean";
import { StatCard } from "@/components/ui/stat-card-clean";
import { TrendChart } from "@/components/ui/trend-chart-clean";
import { words } from "../wording";
import { BrandChecks } from "./brand-checks";
import { HighMark, LowMark, MediumMark } from "./command-icons";
import { day, engineLabel, Page, percent, ShareList, when } from "./shared";

type Props = {
	project: ProjectView;
	report: ReportView;
	engines: EngineView[];
	loading: boolean;
	onRun: () => unknown;
	onCancel: () => unknown;
	onNavigate: (page: PageId) => void;
	plan: PlanView | null;
	filter?: ReactNode;
};

const moved = (
	label: string,
	now: number,
	before: number,
	format: (n: number) => string,
	lowerIsBetter = false,
): MetricChange => {
	if (Math.abs(now - before) < 0.05) return { label, change: `Unchanged at ${format(now)}`, tone: "neutral" };
	const up = now > before;
	return {
		label,
		change: `${up ? "Up" : "Down"} to ${format(now)} from ${format(before)}`,
		tone: up !== lowerIsBetter ? "good" : "bad",
		direction: up ? "up" : "down",
	};
};

export function OverviewScreen({
	project,
	report,
	engines,
	loading,
	onRun,
	onCancel,
	onNavigate,
	plan,
	filter,
}: Props) {
	const { run, overall, trend } = report;
	const m = overall.metrics;
	const tone = overall.sentiment;
	const labelled = tone.positive + tone.neutral + tone.negative;
	const standing = overall.standing;
	const judged = standing.recommended + standing.mentioned;
	const picks = overall.picks;
	const chosen = report.recommended.slice(0, 6);
	const ownPick = report.recommended.find((entry) => entry.kind === "brand");
	const pickRows = chosen.some((entry) => entry.kind === "brand")
		? chosen
		: [
				...chosen.slice(0, 5),
				ownPick ?? { name: project.name, answers: 0, first: 0, kind: "brand" as const, domain: null },
			];
	const running = run?.status === "running";
	const usable = engines.filter((e) => e.available && e.enabled);
	const blocked = engines.filter((e) => !e.available && e.id !== "openai");
	const problems = report.problems ?? [];
	const hasData = m.answers > 0;
	const neverNamed = trend.length > 0 && trend.every((t) => t.visibility === 0);
	const todo = plan?.steps.filter((step) => !step.done) ?? [];
	const leader = report.competitors.find((c) => !c.isBrand && c.mentionRate > 0);
	const previous = trend.length > 1 ? trend[trend.length - 2] : undefined;
	const labels = trend.map((t) => day(t.startedAt));
	const moments = trend.map((t) => when(t.startedAt));
	const spark = (label: string, values: (number | null)[], format: (n: number) => string) => {
		const runs = values.flatMap((value, index) => (value === null ? [] : [{ value, index }]));
		const known = runs.length > 0;
		const shown = known ? runs : [{ value: 0, index: -1 }];
		const points = shown.length === 1 ? [...shown, ...shown] : shown;
		return (
			<TrendChart
				variant="sparkline"
				height={36}
				tooltip={known}
				label={`${label} by run`}
				labels={points.map((point) => labels[point.index] ?? "")}
				tooltipLabels={points.map((point) => moments[point.index] ?? "")}
				format={format}
				series={[{ label, values: points.map((point) => point.value) }]}
			/>
		);
	};
	const stats = [
		{
			label: "Visibility score",
			value: overall.visibility,
			format: (n: number) => n.toFixed(1),
			change: previous ? overall.visibility - previous.visibility : undefined,
			changeFormat: (n: number) => n.toFixed(1),
			series: trend.map((t) => t.visibility),
		},
		{
			label: "Mentioned in",
			value: m.mentionRate * 100,
			format: (n: number) => `${Math.round(n)}%`,
			change: previous ? (m.mentionRate - previous.mentionRate) * 100 : undefined,
			changeFormat: (n: number) => `${Math.round(n)} pts`,
			series: trend.map((t) => t.mentionRate * 100),
		},
		{
			label: "Your site cited in",
			value: m.citationRate * 100,
			format: (n: number) => `${Math.round(n)}%`,
			change: previous ? (m.citationRate - previous.citationRate) * 100 : undefined,
			changeFormat: (n: number) => `${Math.round(n)} pts`,
			series: trend.map((t) => t.citationRate * 100),
		},
		{
			label: "Average position",
			value: m.averageRank ?? "–",
			format: (n: number) => n.toFixed(1),
			change:
				m.averageRank !== null && typeof previous?.averageRank === "number"
					? m.averageRank - previous.averageRank
					: undefined,
			changeFormat: (n: number) => n.toFixed(1),
			lowerIsBetter: true,
			series: trend.map((t) => t.averageRank),
		},
		{
			label: "Sentiment",
			value: tone.score ?? "–",
			format: (n: number) => `${Math.round(n)}`,
			change:
				tone.score !== null && typeof previous?.sentiment === "number" ? tone.score - previous.sentiment : undefined,
			changeFormat: (n: number) => `${Math.round(n)} pts`,
			series: trend.map((t) => t.sentiment),
		},
	];

	const [starting, start] = usePending(onRun);
	const [stopping, stop] = usePending(onCancel);
	const actions =
		running && run ? (
			<>
				<Badge tone="info" live>
					Asking {run.completed} of {run.total}
				</Badge>
				<Button
					variant="secondary"
					size="sm"
					loading={stopping}
					onClick={stop}
					icon={<Icon icon={StopIcon} size={14} />}
				>
					Stop
				</Button>
			</>
		) : (
			<>
				{filter}
				<Button
					size="sm"
					loading={starting}
					onClick={start}
					disabled={usable.length === 0}
					icon={<Icon icon={PlayIcon} size={14} />}
				>
					Run now
				</Button>
			</>
		);

	if (loading) return <OverviewSkeleton brand={project.name} actions={actions} />;

	const notices = (
		<>
			{usable.length === 0 ? (
				<Card>
					<CardHeader
						title="No AI engine can run yet"
						description={words.noEngine}
						action={<Badge tone="danger">Needs you</Badge>}
					/>
					<CardContent>
						{blocked.map((e) => (
							<p key={e.id} className="oa-quiet">
								{e.reason}
							</p>
						))}
					</CardContent>
				</Card>
			) : null}
			{problems.length > 0 && !running ? (
				<Card>
					<CardHeader
						title={hasData ? "Some questions could not be answered in this run" : "The last run got no answers"}
						description={hasData ? undefined : "Fix the problem below, then press Run now."}
						action={
							<Badge tone={hasData ? "warning" : "danger"}>{problems.reduce((n, p) => n + p.count, 0)} failed</Badge>
						}
					/>
					<CardContent>
						{problems.map((p) => (
							<p key={`${p.engine}:${p.message}`} className="oa-quiet">
								{engineLabel(engines, p.engine)}: {p.message}
							</p>
						))}
					</CardContent>
				</Card>
			) : null}
			{hasData && m.mentionRate === 0 && !running ? (
				<Card>
					<CardHeader
						title={`No AI engine named ${project.name} in this run`}
						description={`${m.answers} answers from ${report.engines.length} ${report.engines.length === 1 ? "engine" : "engines"}${leader ? `. ${leader.name} was named most, in ${percent(leader.mentionRate)} of them` : ""}. Most new brands start here; the figures below are real, not missing.`}
						action={<Badge tone="warning">Not named yet</Badge>}
					/>
					<CardContent>
						<span className="oa-inline">
							{plan && todo.length > 0 ? null : (
								<Button
									size="sm"
									onClick={() => onNavigate("plan")}
									iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
								>
									Open your plan
								</Button>
							)}
							<Button variant="secondary" size="sm" onClick={() => onNavigate("opportunities")}>
								See who was named instead
							</Button>
						</span>
					</CardContent>
				</Card>
			) : null}
		</>
	);

	if (!hasData) {
		return (
			<Page brand={project.name} title="Overview" actions={actions}>
				{notices}
				{problems.length > 0 && !running ? null : (
					<EmptyState
						icon={Analytics01Icon}
						title={running ? "Collecting the first answers" : "No runs yet"}
						text={
							running
								? "Results appear here as each AI engine answers."
								: "A run asks each AI engine every question on your Prompts page, then records who was mentioned and which sites were cited. It takes about half a minute per question."
						}
						action={
							running && run ? (
								<span className="oa-inline oa-quiet" role="status">
									<Spinner size={12} />
									{`${run.completed} of ${run.total} answers`}
								</span>
							) : running ? undefined : (
								<Button
									variant="secondary"
									size="sm"
									onClick={() => onNavigate("prompts")}
									iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
								>
									Review your questions
								</Button>
							)
						}
					/>
				)}
			</Page>
		);
	}

	const more = (page: PageId, label = "View all") => (
		<Button variant="ghost" size="sm" onClick={() => onNavigate(page)}>
			{label}
		</Button>
	);

	const changes: MetricChange[] = previous
		? [
				moved("Visibility score", overall.visibility, previous.visibility, (n) => n.toFixed(1)),
				moved("Mentioned in", m.mentionRate * 100, previous.mentionRate * 100, (n) => `${Math.round(n)}%`),
				...(tone.score !== null && typeof previous.sentiment === "number"
					? [moved("Sentiment", tone.score, previous.sentiment, (n) => `${Math.round(n)}`)]
					: []),
			]
		: [];

	return (
		<Page brand={project.name} title="Overview" actions={actions}>
			{notices}
			<div className="ui-as-rev__stats oa-stats-5">
				{stats.map((stat) => (
					<StatCard
						key={stat.label}
						className="ui-as-rev__stat oa-stat"
						label={stat.label}
						value={stat.value}
						format={stat.format}
						change={stat.change}
						changeFormat={stat.changeFormat}
						lowerIsBetter={stat.lowerIsBetter}
						chart={spark(stat.label, stat.series, stat.format)}
					/>
				))}
			</div>

			<div className="ui-as-rev__row ui-as-rev__row--main">
				<ChartCard
					tall
					title="Visibility over time"
					ceiling={100}
					value={overall.visibility}
					delta={previous ? overall.visibility - previous.visibility : undefined}
					format={(n) => n.toFixed(1)}
					labels={labels}
					tooltipLabels={trend.map((t) => when(t.startedAt))}
					series={[{ label: "Visibility", values: trend.map((t) => t.visibility) }]}
					footer={
						neverNamed
							? "No engine has named you yet. The line rises when one does."
							: trend.length === 1
								? "One run so far. Each run adds a point."
								: `${trend.length} runs · latest ${run ? when(run.startedAt) : ""}`
					}
				/>
				<Card>
					<CardHeader
						title="By engine"
						description="Visibility score from each engine's answers"
						action={more("answers", "View answers")}
					/>
					<CardContent>
						<ShareList
							items={report.engines.map((e) => ({
								label: engineLabel(engines, e.engine),
								value: `${e.visibility}`,
								share: e.visibility,
								badge: e.errors > 0 ? <Badge tone="danger">{e.errors} failed</Badge> : undefined,
							}))}
						/>
						{labelled > 0 ? (
							<div className="oa-tone">
								<span className="oa-tone-head">
									<b>Tone when you are named</b>
									<small>
										{tone.positive} positive · {tone.neutral} neutral · {tone.negative} negative
									</small>
								</span>
								<span
									className="oa-tone-bar"
									role="img"
									aria-label={`${tone.positive} positive, ${tone.neutral} neutral, ${tone.negative} negative answers`}
								>
									<i data-tone="positive" style={{ flexGrow: tone.positive }} />
									<i data-tone="neutral" style={{ flexGrow: tone.neutral }} />
									<i data-tone="negative" style={{ flexGrow: tone.negative }} />
								</span>
							</div>
						) : null}
						{picks.read > 0 ? (
							<div className="oa-tone">
								<span className="oa-tone-head">
									<b>Recommended as a choice</b>
									<small>
										{picks.picked} of {picks.read} answers
									</small>
								</span>
								<span
									className="oa-tone-bar"
									role="img"
									aria-label={`${picks.picked} of ${picks.read} answers recommend you`}
								>
									<i data-tone="recommended" style={{ flexGrow: picks.picked }} />
									<i data-tone="neutral" style={{ flexGrow: picks.read - picks.picked }} />
								</span>
								<small className="oa-tone-note">
									{picks.picked > 0
										? `First choice in ${picks.first} · average place ${(picks.position ?? 0).toFixed(1)} · ${percent(picks.share ?? 0)} of all recommendations`
										: chosen[0]
											? `${chosen[0].name} is recommended most, in ${chosen[0].answers} answers.`
											: "No business was recommended in these answers."}
								</small>
							</div>
						) : judged > 0 ? (
							<div className="oa-tone">
								<span className="oa-tone-head">
									<b>Recommended when you are named</b>
									<small>
										{standing.recommended} recommended · {standing.mentioned} only mentioned
									</small>
								</span>
								<span
									className="oa-tone-bar"
									role="img"
									aria-label={`${standing.recommended} answers recommend you, ${standing.mentioned} only mention you`}
								>
									<i data-tone="recommended" style={{ flexGrow: standing.recommended }} />
									<i data-tone="neutral" style={{ flexGrow: standing.mentioned }} />
								</span>
							</div>
						) : null}
						<p className="oa-quiet" style={{ marginTop: 12 }}>
							{words.engineNote}
						</p>
					</CardContent>
				</Card>
			</div>

			{plan && todo.length > 0 ? (
				<Card>
					<CardHeader
						title="What to do next"
						description={`${plan.done} of ${plan.steps.length} steps in your plan are done.`}
						action={more("plan", "Open your plan")}
					/>
					<CardContent>
						<div className="oa-next">
							{todo.slice(0, 3).map((step) => (
								<button key={step.id} type="button" onClick={() => onNavigate("plan")}>
									{step.severity === "high" ? <HighMark /> : step.severity === "medium" ? <MediumMark /> : <LowMark />}
									<span>
										<b>{step.title}</b>
										<small>{step.why}</small>
									</span>
								</button>
							))}
						</div>
					</CardContent>
				</Card>
			) : null}

			{report.brand.length > 0 ? (
				<BrandChecks brand={project.name} checks={report.brand} answers={report.brandAnswers} engines={engines} />
			) : null}

			{report.byKind.length > 1 || report.byWording.length > 1 ? (
				<div className="oa-cols-2">
					{[
						{
							title: "By question type",
							description: "How often you are named for each kind of question",
							rows: report.byKind.map((split) => ({
								...split,
								label: QUESTION_KINDS[split.key as QuestionKind]?.label ?? split.key,
							})),
						},
						{
							title: "By wording",
							description: "Questions in the trade's words against questions in a buyer's own words",
							rows: report.byWording.map((split) => ({
								...split,
								label: QUESTION_WORDINGS[split.key as QuestionWording]?.label ?? split.key,
							})),
						},
					]
						.filter((card) => card.rows.length > 1)
						.map((card) => (
							<Card key={card.title}>
								<CardHeader title={card.title} description={card.description} action={more("prompts")} />
								<CardContent>
									<ShareList
										items={card.rows.map((split) => ({
											label: `${split.label} · ${split.questions} ${split.questions === 1 ? "question" : "questions"}`,
											value: `${split.named} of ${split.answers}`,
											share: split.answers ? (split.named / split.answers) * 100 : 0,
											badge:
												split.read > 0 ? (
													<Badge tone={split.picked > 0 ? "success" : "neutral"}>Recommended in {split.picked}</Badge>
												) : undefined,
										}))}
									/>
								</CardContent>
							</Card>
						))}
				</div>
			) : null}

			<div className="ui-as-rev__row ui-as-rev__row--3">
				{chosen.length > 0 ? (
					<Card>
						<CardHeader
							title="Who gets recommended"
							description="Answers that put each business forward as a choice"
							action={more("competitors")}
						/>
						<CardContent>
							<ShareList
								items={pickRows.map((entry) => ({
									label: entry.name,
									value: `${entry.answers}`,
									share: (entry.answers / Math.max(1, chosen[0]?.answers ?? 1)) * 100,
									badge:
										entry.kind === "brand" ? (
											<Badge>You</Badge>
										) : entry.kind === "other" ? (
											<Badge tone="warning">Not tracked</Badge>
										) : undefined,
								}))}
							/>
						</CardContent>
					</Card>
				) : (
					<Card>
						<CardHeader
							title="Who gets mentioned"
							description="Share of answers naming each brand"
							action={more("competitors")}
						/>
						<CardContent>
							<ShareList
								items={report.competitors.slice(0, 6).map((c) => ({
									label: c.name,
									value: percent(c.mentionRate),
									share: c.mentionRate * 100,
									badge: c.isBrand ? <Badge>You</Badge> : undefined,
								}))}
							/>
						</CardContent>
					</Card>
				)}
				<Card className="oa-card-fill">
					<CardHeader title="Most cited sites" description="Links in the latest answers" action={more("sources")} />
					<CardContent>
						<ShareList
							items={report.topDomains.slice(0, 6).map((d) => ({
								label: d.domain,
								value: `${d.citations}`,
								share: (d.citations / Math.max(1, report.topDomains[0]?.citations ?? 1)) * 100,
								badge: d.isBrand ? <Badge>Yours</Badge> : undefined,
							}))}
							empty={
								<EmptyState
									bare
									icon={News01Icon}
									title="No links cited"
									text="The engines answered this run without linking to any site."
								/>
							}
						/>
					</CardContent>
				</Card>
				{changes.length > 0 ? (
					<ChangeSummary
						title="Since the last run"
						period={previous ? when(previous.startedAt) : ""}
						changes={changes}
					/>
				) : (
					<Card className="oa-card-fill">
						<CardHeader title="Since the last run" />
						<CardContent>
							<EmptyState
								bare
								icon={ChartIncreaseIcon}
								title="Nothing to compare yet"
								text="After a second run, this shows what went up and what went down."
							/>
						</CardContent>
					</Card>
				)}
			</div>
		</Page>
	);
}

export function OverviewSkeleton({ brand, actions }: { brand: string; actions?: ReactNode }) {
	return (
		<Page brand={brand} title="Overview" actions={actions}>
			<div className="ui-as-rev__stats oa-stats-5">
				{["Visibility score", "Mentioned in", "Your site cited in", "Average position", "Sentiment"].map((label) => (
					<StatCard
						key={label}
						className="ui-as-rev__stat oa-stat"
						label={label}
						value=""
						change={0}
						loading
						chart={<span />}
					/>
				))}
			</div>
			<div className="ui-as-rev__row ui-as-rev__row--main">
				<ChartCard tall loading title="Visibility over time" />
				<ChartCard loading title="By engine" />
			</div>
		</Page>
	);
}
