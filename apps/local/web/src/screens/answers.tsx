import type { AnswerView, EngineView, PageId, ProjectView, PromptView, ReportView } from "@api";
import {
	ArrowRight02Icon,
	BubbleChatIcon,
	Download01Icon,
	Pdf01Icon,
	PlayIcon,
	UserMultipleIcon,
} from "@hugeicons/core-free-icons";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState, Icon } from "@/components/app-shell";
import { AIAnswer } from "@/components/ui/ai-answer-clean";
import { Badge, type BadgeTone } from "@/components/ui/badge-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { SegmentedControl } from "@/components/ui/segmented-control-clean";
import { Spinner } from "@/components/ui/spinner-clean";
import { toast } from "@/components/ui/toaster-clean";
import { runtime } from "../runtime";
import { toAnswerMarkup } from "./answer-markup";
import { PrintReport } from "./print-report";
import { EngineLogo, engineLabel, Facts, ordinal, Page, ShareList } from "./shared";

type Props = {
	answers: AnswerView[];
	prompts: PromptView[];
	report: ReportView;
	project: ProjectView;
	engines: EngineView[];
	live: boolean;
	filter: string;
	onFilter: (text: string) => void;
	onRunAgain: () => void;
	onNavigate: (page: PageId) => void;
	onExport: () => void;
	tag: string;
	tagControl: ReactNode;
};

const NEXT: { label: string; page: PageId }[] = [
	{ label: "See which sites the engines rely on", page: "sources" },
	{ label: "Compare how often competitors are named", page: "competitors" },
	{ label: "Check whether AI engines can read your site", page: "audit" },
];

const seconds = (ms: number) => Math.max(0.1, Math.round(ms / 100) / 10);

function standing(asked: AnswerView[]): { text: string; tone: BadgeTone } {
	const answered = asked.filter((a) => a.errorCode === null);
	if (asked.length > 1 && answered.length > 0) {
		const named = answered.filter((a) => a.brandRank !== null).length;
		return {
			text: `Named in ${named} of ${answered.length}`,
			tone: named === 0 ? "warning" : named === answered.length ? "success" : "neutral",
		};
	}
	const [answer] = asked;
	if (!answer) return { text: "Waiting", tone: "neutral" };
	if (answer.errorCode !== null) return { text: "Failed", tone: "danger" };
	if (answer.brandRank === null) return { text: "Not named", tone: "warning" };
	return { text: ordinal(answer.brandRank), tone: "success" };
}

function Favicon({ href }: { href: string }) {
	try {
		return <img src={`${new URL(href).origin}/favicon.ico`} alt="" loading="lazy" referrerPolicy="no-referrer" />;
	} catch {
		return null;
	}
}

function facts(answer: AnswerView, brand: string): [string, string][] {
	return [
		[
			"Position",
			answer.brandRank === null
				? `${brand} is not named`
				: `${ordinal(answer.brandRank)} of ${answer.mentions.length} ${answer.mentions.length === 1 ? "brand" : "brands"}`,
		],
		["Your site", answer.brandCited ? "Linked as a source" : "Not linked"],
		[
			"Based on",
			answer.searched
				? `A web search, ${answer.citations.length} ${answer.citations.length === 1 ? "source" : "sources"}`
				: "The engine's memory",
		],
		...(answer.sentiment
			? ([["Tone about you", answer.sentiment[0]?.toUpperCase() + answer.sentiment.slice(1)]] as [string, string][])
			: []),
		...(answer.picks !== null
			? ([
					[
						"Recommended",
						answer.brandPick !== null
							? `${ordinal(answer.brandPick)} of ${answer.picks.length} ${answer.picks.length === 1 ? "choice" : "choices"}`
							: answer.picks.length > 0
								? `Not one of the ${answer.picks.length} ${answer.picks.length === 1 ? "choice" : "choices"}`
								: "Nobody is recommended",
					],
				] as [string, string][])
			: answer.recommended === null
				? []
				: ([["How you appear", answer.recommended ? "Recommended" : "Only mentioned"]] as [string, string][])),
	];
}

function Answer({
	answer,
	question,
	brand,
	animate,
	onSeen,
	onNavigate,
}: {
	answer: AnswerView;
	question: string;
	brand: string[];
	animate: boolean;
	onSeen: () => void;
	onNavigate: (page: PageId) => void;
}) {
	const [streamed] = useState(animate);
	// biome-ignore lint/correctness/useExhaustiveDependencies: marks the answer as seen once, when it first appears
	useEffect(() => {
		onSeen();
	}, []);
	const markup = useMemo(() => toAnswerMarkup(answer.text, answer.citations, brand), [answer, brand]);
	return (
		<AIAnswer
			framed
			className="oa-answer-card"
			question={question}
			sources={markup.sources.map((s) => ({ ...s, icon: <Favicon href={s.href} /> }))}
			answer={markup.answer}
			animate={streamed}
			tookSeconds={seconds(answer.durationMs)}
			followUps={NEXT.map((n) => n.label)}
			onFollowUp={(label) => onNavigate(NEXT.find((n) => n.label === label)?.page ?? "sources")}
			onCopy={() => toast.success("Answer copied")}
		/>
	);
}

export function AnswersScreen({
	answers: every,
	prompts,
	report,
	project,
	engines,
	live,
	filter,
	onFilter,
	onRunAgain,
	onNavigate,
	onExport,
	tag,
	tagControl,
}: Props) {
	const tagsOf = new Map(prompts.map((p) => [p.id, p.tags]));
	const answers = tag === "" ? every : every.filter((a) => tagsOf.get(a.promptId)?.includes(tag));
	const brand = useMemo(() => [project.name, ...project.aliases], [project]);
	const seen = useRef<Set<string> | null>(null);
	if (seen.current === null) seen.current = new Set(answers.map((a) => a.id));
	const known = seen.current;

	const keyOf = (a: AnswerView) => a.promptId ?? a.promptText;
	const labels = new Map(answers.map((a) => [keyOf(a), a.promptText]));
	const questions = [...labels.keys()];
	const ids = [...new Set(answers.map((a) => a.engine))];
	const wanted = answers.find((a) => a.promptText === filter);
	const key = wanted ? keyOf(wanted) : (questions[0] ?? "");
	const question = labels.get(key) ?? "";
	const group = answers.filter((a) => keyOf(a) === key);
	const [picked, setPicked] = useState("");
	const [printing, setPrinting] = useState(false);
	const engine = ids.includes(picked) ? picked : (group[0]?.engine ?? ids[0] ?? "");
	const samples = group.filter((a) => a.engine === engine);
	const [chosen, setChosen] = useState({ at: "", index: 0 });
	const at = `${key}:${engine}`;
	const sample = chosen.at === at ? Math.min(chosen.index, Math.max(0, samples.length - 1)) : 0;
	const answer = samples[sample];
	const label = engineLabel(engines, engine);
	const top = Math.max(1, ...(answer?.mentions.map((m) => m.count) ?? []));

	return (
		<Page
			brand={project.name}
			title="Answers"
			actions={
				<>
					{live ? (
						<Badge tone="info" live>
							Collecting answers
						</Badge>
					) : null}
					{tagControl}
					{every.length > 0 ? (
						<>
							<Button variant="secondary" size="sm" onClick={onExport} icon={<Icon icon={Download01Icon} size={14} />}>
								Export CSV
							</Button>
							<Button
								variant="secondary"
								size="sm"
								onClick={() => {
									const locked = runtime.exportLock;
									const upgrade = runtime.upgrade;
									if (!locked) setPrinting(true);
									else
										toast.error("Your plan does not cover that", {
											description: locked,
											action: upgrade ? { label: runtime.lock?.action ?? "Upgrade", onClick: upgrade } : undefined,
										});
								}}
								disabled={printing || answers.length === 0}
								icon={<Icon icon={Pdf01Icon} size={14} />}
							>
								Export PDF
							</Button>
						</>
					) : null}
				</>
			}
		>
			{printing ? (
				<PrintReport
					project={project}
					report={report}
					answers={answers}
					prompts={prompts}
					engines={engines}
					tag={tag}
					onDone={() => setPrinting(false)}
				/>
			) : null}
			{every.length === 0 ? (
				<EmptyState
					icon={BubbleChatIcon}
					title={live ? "Waiting for the first answer" : "No answers yet"}
					text="After a run, every question shows here with what each AI engine answered, who it named and the sites it relied on."
					action={
						live ? undefined : (
							<Button
								variant="secondary"
								size="sm"
								onClick={() => onNavigate("prompts")}
								iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
							>
								Go to Prompts
							</Button>
						)
					}
				/>
			) : (
				<div className="oa-answers">
					<Card className="oa-qlist">
						<CardHeader title="Questions" description={`${questions.length} in the latest run`} />
						<nav aria-label="Questions">
							{questions.map((id) => {
								const text = labels.get(id) ?? "";
								const good = answers.filter((a) => keyOf(a) === id && a.errorCode === null);
								const named = good.filter((a) => a.brandRank !== null).length;
								return (
									<button
										key={id}
										type="button"
										className="oa-q"
										aria-current={id === key || undefined}
										onClick={() => onFilter(text)}
									>
										<span>{text}</span>
										<Badge
											tone={
												good.length === 0
													? "danger"
													: named === good.length
														? "success"
														: named === 0
															? "warning"
															: "neutral"
											}
										>
											{good.length === 0 ? "Failed" : `${named}/${good.length}`}
										</Badge>
									</button>
								);
							})}
						</nav>
					</Card>

					<div className="oa-answer-main">
						<SegmentedControl
							kind="tabs"
							aria-label="Engine"
							value={engine}
							onChange={setPicked}
							options={ids.map((id) => {
								const state = standing(group.filter((a) => a.engine === id));
								return {
									value: id,
									label: engineLabel(engines, id),
									icon: <EngineLogo engine={id} label={engineLabel(engines, id)} />,
									badge: (
										<span className="oa-tab-badge">
											<Badge tone={state.tone}>{state.text}</Badge>
										</span>
									),
								};
							})}
						/>
						{samples.length > 1 ? (
							<div className="oa-samples">
								<small>Asked {samples.length} times, because buying questions get different answers each time.</small>
								<SegmentedControl
									aria-label="Answer"
									value={String(sample)}
									onChange={(value) => setChosen({ at, index: Number(value) })}
									options={samples.map((each, index) => ({
										value: String(index),
										label: `Answer ${index + 1}`,
										badge: (
											<span className="oa-tab-badge">
												<Badge tone={standing([each]).tone}>{standing([each]).text}</Badge>
											</span>
										),
									}))}
								/>
							</div>
						) : null}
						{!answer ? (
							live ? (
								<Card>
									<CardHeader
										icon={<Spinner />}
										title={`Waiting for ${label}`}
										description="The answer appears here as soon as it arrives."
									/>
								</Card>
							) : (
								<EmptyState
									icon={BubbleChatIcon}
									title={`No answer from ${label}`}
									text="This engine was not asked this question in the latest run."
								/>
							)
						) : answer.errorCode !== null ? (
							<Card>
								<CardHeader
									title={`${label} could not answer`}
									description={answer.errorMessage ?? "No reason was given."}
								/>
								<CardContent>
									<Button variant="secondary" size="sm" onClick={onRunAgain} icon={<Icon icon={PlayIcon} size={14} />}>
										Run again
									</Button>
								</CardContent>
							</Card>
						) : (
							<Answer
								key={answer.id}
								answer={answer}
								question={question}
								brand={brand}
								animate={!known.has(answer.id)}
								onSeen={() => known.add(answer.id)}
								onNavigate={onNavigate}
							/>
						)}
					</div>

					{answer && answer.errorCode === null ? (
						<aside className="oa-answer-rail">
							<Card>
								<CardHeader title={`How ${label} treated ${project.name}`} />
								<CardContent>
									<Facts rows={facts(answer, project.name)} />
								</CardContent>
							</Card>
							{answer.picks !== null ? (
								<Card>
									<CardHeader
										title="Who it recommends, in order"
										description="The businesses this answer puts forward as a choice."
									/>
									<CardContent>
										{answer.picks.length === 0 ? (
											<p className="oa-quiet">This answer does not recommend any business.</p>
										) : (
											<ol className="oa-picks">
												{answer.picks.map((pick, index) => (
													<li key={pick}>
														<span>{index + 1}</span>
														{pick}
														{answer.brandPick === index + 1 ? <Badge tone="success">You</Badge> : null}
													</li>
												))}
											</ol>
										)}
										{answer.pickReason ? (
											<p className="oa-pick-why">
												<small>Why not {project.name}</small>
												{answer.pickReason}
											</p>
										) : null}
									</CardContent>
								</Card>
							) : null}
							<Card>
								<CardHeader title="Brands named, in order" description="The order they first appear in this answer." />
								<CardContent>
									<ShareList
										empty={
											<EmptyState
												bare
												icon={UserMultipleIcon}
												title="No tracked brand named"
												text="This answer names neither you nor a competitor you track."
											/>
										}
										items={[...answer.mentions]
											.sort((a, b) => a.rank - b.rank)
											.map((m) => {
												const mine = brand.some((n) => n.toLowerCase() === m.entity.toLowerCase());
												return {
													label: `${m.rank}. ${m.entity}`,
													value: `${m.count}×`,
													share: (m.count / top) * 100,
													badge: mine ? <Badge tone="success">You</Badge> : undefined,
												};
											})}
									/>
								</CardContent>
							</Card>
						</aside>
					) : null}
				</div>
			)}
		</Page>
	);
}
