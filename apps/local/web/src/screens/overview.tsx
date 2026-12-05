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
import { Analytics01Icon, ArrowRight02Icon, News01Icon, PlayIcon, StopIcon } from "@hugeicons/core-free-icons";
import { type ReactNode, useState } from "react";
import { usePending } from "@/app/use-pending";
import { ChartCard } from "@/components/analytics";
import { EmptyState, Icon, Spinner } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { SegmentedControl } from "@/components/ui/segmented-control-clean";
import { StatCard } from "@/components/ui/stat-card-clean";
import { TrendChart } from "@/components/ui/trend-chart-clean";
import { words } from "../wording";
import { BrandChecks } from "./brand-checks";
import { HighMark, LowMark, MediumMark } from "./command-icons";
import { day, engineLabel, Facts, Page, percent, ShareList, when } from "./shared";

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

type Tab = "summary" | "breakdown" | "brand";
type MetricId = "visibility" | "named" | "recommended" | "cited";

const rate = (n: number) => `${Math.round(n)}%`;
const points = (n: number) => `${Math.round(n)} ${Math.round(n) === 1 ? "pt" : "pts"}`;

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
	const [tab, setTab] = useState<Tab>("summary");
	const [metric, setMetric] = useState<MetricId>("visibility");
	const { run, overall, trend } = report;
	const m = overall.metrics;
	const tone = overall.sentiment;
	const labelled = tone.positive + tone.neutral + tone.negative;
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
	const wrong = report.brandAnswers.reduce((sum, check) => sum + check.wrong.length, 0);
	const share = (count: number, total: number) => (total > 0 ? (count / total) * 100 : null);
	const recommended = share(picks.picked, picks.read);
	const before = (value: number | null | undefined) => (typeof value === "number" ? value : undefined);

	const metrics: {
		id: MetricId;
		label: string;
		value: number | string;
		format: (n: number) => string;
		change?: number;
		changeFormat: (n: number) => string;
		series: (number | null)[];
		byEngine: { engine: string; value: number | null; errors: number }[];
		about: string;
	}[] = [
		{
			id: "visibility",
			label: "Visibility score",
			value: overall.visibility,
			format: (n) => n.toFixed(1),
			change: previous ? overall.visibility - previous.visibility : undefined,
			changeFormat: (n) => n.toFixed(1),
			series: trend.map((t) => t.visibility),
			byEngine: report.engines.map((e) => ({ engine: e.engine, value: e.visibility, errors: e.errors })),
			about: "A score out of 100 from how often and how high each engine names you",
		},
		{
			id: "named",
			label: "Named in",
			value: m.mentionRate * 100,
			format: rate,
			change: previous ? (m.mentionRate - previous.mentionRate) * 100 : undefined,
			changeFormat: points,
			series: trend.map((t) => t.mentionRate * 100),
			byEngine: report.engines.map((e) => ({
				engine: e.engine,
				value: e.metrics.mentionRate * 100,
				errors: e.errors,
			})),
			about: "The share of answers that name you at all",
		},
		{
			id: "recommended",
			label: "Recommended in",
			value: recommended ?? "–",
			format: rate,
			change:
				recommended !== null && before(previous?.recommendRate) !== undefined
					? recommended - (previous?.recommendRate ?? 0) * 100
					: undefined,
			changeFormat: points,
			series: trend.map((t) => (typeof t.recommendRate === "number" ? t.recommendRate * 100 : null)),
			byEngine: report.engines.map((e) => ({
				engine: e.engine,
				value: share(e.picks.picked, e.picks.read),
				errors: e.errors,
			})),
			about: "The share of answers that put you forward as a choice",
		},
		{
			id: "cited",
			label: "Your site cited in",
			value: m.citationRate * 100,
			format: rate,
			change: previous ? (m.citationRate - previous.citationRate) * 100 : undefined,
			changeFormat: points,
			series: trend.map((t) => t.citationRate * 100),
			byEngine: report.engines.map((e) => ({
				engine: e.engine,
				value: e.metrics.citationRate * 100,
				errors: e.errors,
			})),
			about: "The share of answers that link to your website",
		},
	];
	const shown = metrics.find((entry) => entry.id === metric) ?? metrics[0];

	const spark = (label: string, values: (number | null)[], format: (n: number) => string) => {
		const runs = values.flatMap((value, index) => (value === null ? [] : [{ value, index }]));
		const known = runs.length > 0;
		const drawn = known ? runs : [{ value: 0, index: -1 }];
		const dots = drawn.length === 1 ? [...drawn, ...drawn] : drawn;
		return (
			<TrendChart
				variant="sparkline"
				height={36}
				tooltip={known}
				label={`${label} by run`}
				labels={dots.map((dot) => labels[dot.index] ?? "")}
				tooltipLabels={dots.map((dot) => moments[dot.index] ?? "")}
				format={format}
				series={[{ label, values: dots.map((dot) => dot.value) }]}
			/>
		);
	};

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
	const [next] = todo;
	const splits = [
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
	].filter((card) => card.rows.length > 1);

	return (
		<Page brand={project.name} title="Overview" actions={actions}>
			{notices}
			<div className="oa-overview-bar">
				<SegmentedControl
					kind="tabs"
					aria-label="Overview"
					value={tab}
					onChange={setTab}
					options={[
						{ value: "summary", label: "Summary" },
						{ value: "breakdown", label: "Breakdown" },
						{
							value: "brand",
							label: "What AI says about you",
							badge:
								wrong > 0 ? (
									<span className="oa-tab-badge">
										<Badge tone="danger">{wrong} wrong</Badge>
									</span>
								) : undefined,
						},
					]}
				/>
				<small>
					{run ? `Latest run ${when(run.startedAt)}` : ""}
					{` · ${m.answers} answers from ${report.engines.length} ${report.engines.length === 1 ? "engine" : "engines"}`}
				</small>
			</div>

			{tab === "summary" ? (
				<>
					{m.mentionRate === 0 && !running ? (
						<div className="oa-strip" data-tone="warning">
							<Badge tone="warning">Not named yet</Badge>
							<span className="oa-strip-text">
								No AI engine named {project.name} in this run
								{leader ? `. ${leader.name} was named most, in ${percent(leader.mentionRate)} of answers.` : "."}
							</span>
							<Button variant="ghost" size="sm" onClick={() => onNavigate("opportunities")}>
								See who was named instead
							</Button>
						</div>
					) : null}

					<div className="ui-as-rev__stats" role="tablist" aria-label="Figure shown in the chart">
						{metrics.map((entry) => (
							<StatCard
								key={entry.id}
								className="ui-as-rev__stat oa-stat"
								label={entry.label}
								value={entry.value}
								format={entry.format}
								change={entry.change}
								changeFormat={entry.changeFormat}
								changeLabel={entry.change === undefined ? undefined : "vs last run"}
								chart={spark(entry.label, entry.series, entry.format)}
								selected={entry.id === shown.id}
								onClick={() => setMetric(entry.id)}
								hitProps={{ role: "tab", "aria-selected": entry.id === shown.id }}
							/>
						))}
					</div>

					<div className="ui-as-rev__row ui-as-rev__row--main">
						<ChartCard
							tall
							title={`${shown.label} over time`}
							ceiling={100}
							value={typeof shown.value === "number" ? shown.value : 0}
							delta={shown.change}
							format={shown.format}
							labels={labels}
							tooltipLabels={moments}
							series={[{ label: shown.label, values: shown.series }]}
							footer={
								neverNamed
									? "No engine has named you yet. The line rises when one does."
									: trend.length === 1
										? "One run so far. Each run adds a point."
										: `${trend.length} runs · ${shown.about}`
							}
						/>
						<Card>
							<CardHeader
								title="By engine"
								description={`${shown.label} from each engine's answers`}
								action={more("answers", "View answers")}
							/>
							<CardContent>
								<ShareList
									items={shown.byEngine.map((entry) => ({
										label: engineLabel(engines, entry.engine),
										value: entry.value === null ? "–" : shown.format(entry.value),
										share: entry.value ?? 0,
										badge: entry.errors > 0 ? <Badge tone="danger">{entry.errors} failed</Badge> : undefined,
									}))}
								/>
								<p className="oa-quiet" style={{ marginTop: 12 }}>
									{words.engineNote}
								</p>
							</CardContent>
						</Card>
					</div>

					{plan && next ? (
						<button type="button" className="oa-strip oa-strip-link" onClick={() => onNavigate("plan")}>
							{next.severity === "high" ? <HighMark /> : next.severity === "medium" ? <MediumMark /> : <LowMark />}
							<span className="oa-strip-text">
								<b>Next in your plan</b>
								{next.title}
							</span>
							<small>
								{plan.done} of {plan.steps.length} done
							</small>
							<Icon icon={ArrowRight02Icon} size={14} />
						</button>
					) : null}
				</>
			) : null}

			{tab === "breakdown" ? (
				<>
					{splits.length > 0 ? (
						<div className="oa-cols-2">
							{splits.map((card) => (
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
						<Card className="oa-card-fill">
							<CardHeader title="How you are described" description="When an answer names you" />
							<CardContent>
								<Facts
									rows={[
										["Average position", m.averageRank === null ? "Not named" : m.averageRank.toFixed(1)],
										["Sentiment", tone.score === null ? "–" : `${Math.round(tone.score)} of 100`],
										...(picks.picked > 0
											? ([
													["First choice in", `${picks.first} ${picks.first === 1 ? "answer" : "answers"}`],
													["Share of all recommendations", percent(picks.share ?? 0)],
												] as [string, string][])
											: []),
									]}
								/>
								{labelled > 0 ? (
									<div className="oa-tone">
										<span className="oa-tone-head">
											<b>Tone</b>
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
							</CardContent>
						</Card>
					</div>
				</>
			) : null}

			{tab === "brand" ? (
				report.brand.length > 0 ? (
					<BrandChecks brand={project.name} checks={report.brand} answers={report.brandAnswers} engines={engines} />
				) : (
					<EmptyState
						icon={Analytics01Icon}
						title="Nothing here yet"
						text={`Each run asks every engine what ${project.name} is, what it costs and who it suits, then checks the answers against your own website. Run again to fill this in.`}
					/>
				)
			) : null}
		</Page>
	);
}

export function OverviewSkeleton({ brand, actions }: { brand: string; actions?: ReactNode }) {
	return (
		<Page brand={brand} title="Overview" actions={actions}>
			<div className="ui-as-rev__stats">
				{["Visibility score", "Named in", "Recommended in", "Your site cited in"].map((label) => (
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
				<ChartCard tall loading title="Visibility score over time" />
				<ChartCard loading title="By engine" />
			</div>
		</Page>
	);
}
