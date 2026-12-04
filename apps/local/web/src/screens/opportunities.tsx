import {
	type EngineView,
	LOST_REASONS,
	type LostReason,
	type OpportunitiesView,
	PAGE_KINDS,
	type PageId,
	type PageKind,
	type ProjectView,
} from "@api";
import { ArrowRight02Icon, Target02Icon } from "@hugeicons/core-free-icons";
import { type ReactNode, useState } from "react";
import { EmptyState, Icon } from "@/components/app-shell";
import { Avatar } from "@/components/ui/avatar-clean";
import { Badge, type BadgeTone } from "@/components/ui/badge-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { DataTable } from "@/components/ui/data-table-clean";
import { StatCard } from "@/components/ui/stat-card-clean";
import { HighMark, LowMark, MediumMark } from "./command-icons";
import { EngineLogo, engineLabel, Page } from "./shared";

type Props = {
	project: ProjectView;
	engines: EngineView[];
	found: OpportunitiesView;
	onOpenQuestion: (text: string) => void;
	onNavigate: (page: PageId) => void;
};

const shortened = (url: string) =>
	url
		.replace(/^https?:\/\/(www\.)?/i, "")
		.replace(/[#?].*$/, "")
		.replace(/\/$/, "");

const REASON_TONES: Record<LostReason, BadgeTone> = {
	open: "success",
	running: "danger",
	cited: "info",
	named: "warning",
};

const KIND_TONES: Record<PageKind, BadgeTone> = {
	price: "warning",
	comparison: "purple",
	directory: "info",
	forum: "success",
	video: "danger",
	business: "neutral",
	article: "neutral",
};

const MARKS: Record<string, ReactNode> = { high: <HighMark />, medium: <MediumMark />, low: <LowMark /> };

export function OpportunitiesScreen({ project, engines, found, onOpenQuestion, onNavigate }: Props) {
	const [reason, setReason] = useState<LostReason | null>(null);
	const lost = found.lost ?? [];
	const reasons = found.reasons ?? [];
	const shown = reason ? lost.filter((item) => item.reason === reason) : lost;
	const top = reasons[0];
	const nothing =
		found.missed.length === 0 && lost.length === 0 && found.sites.length === 0 && found.fixes.length === 0;
	return (
		<Page brand={project.name} title="Opportunities">
			{nothing ? (
				<EmptyState
					icon={Target02Icon}
					title={found.runId ? "Nothing to chase right now" : "No runs yet"}
					text={
						found.runId
							? "You are named wherever your competitors are, and no outside site is being cited. Add more questions to look wider."
							: "After a run, this page lists the questions you are missing from, the sites worth getting mentioned on and the website fixes that matter most."
					}
					action={
						<Button
							variant="secondary"
							size="sm"
							onClick={() => onNavigate("prompts")}
							iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
						>
							Go to Prompts
						</Button>
					}
				/>
			) : (
				<>
					<div className="oa-cols-3">
						{lost.length > 0 && top ? (
							<StatCard
								label="Questions you are not recommended for"
								value={lost.length}
								footer={`Most often: ${LOST_REASONS[top.reason].label.toLowerCase()}`}
							/>
						) : (
							<StatCard
								label="Questions you are missing from"
								value={found.missed.length}
								footer="A competitor is named and you are not"
							/>
						)}
						<StatCard
							label="Sites worth being on"
							value={found.sites.length}
							footer="Cited by the engines, owned by neither you nor a competitor"
						/>
						<StatCard
							label="Website fixes"
							value={found.fixes.length}
							footer={
								found.fixes.length
									? "From your latest audit"
									: found.audited
										? "Your latest audit found nothing to fix"
										: "Run an audit to find them"
							}
						/>
					</div>

					{lost.length > 0 ? (
						<Card>
							<CardHeader
								title="Why you are not recommended"
								description={`Every question where no answer puts ${project.name} forward as a choice has one reason, and each reason has its own fix. Click a reason to see only its questions.`}
							/>
							<CardContent>
								<div className="oa-reasons">
									{reasons.map((entry) => (
										<button
											key={entry.reason}
											type="button"
											data-reason={entry.reason}
											aria-pressed={reason === entry.reason}
											onClick={() => setReason(reason === entry.reason ? null : entry.reason)}
										>
											<b>
												<em>
													<i aria-hidden="true" />
													{LOST_REASONS[entry.reason].label}
												</em>
												<span>{entry.questions}</span>
											</b>
											<small>{LOST_REASONS[entry.reason].means}</small>
											<small>{LOST_REASONS[entry.reason].fix}</small>
										</button>
									))}
								</div>
								<div className="oa-missed">
									{shown.map((item) => (
										<div key={item.question}>
											<span className="oa-grow">
												<b>{item.question}</b>
												<div className="oa-missed-meta">
													<span className="oa-missed-group">
														<Badge tone={REASON_TONES[item.reason]}>{LOST_REASONS[item.reason].label}</Badge>
													</span>
													{item.picked.length > 0 ? (
														<span className="oa-missed-group">
															<small>Recommended instead</small>
															{item.picked.slice(0, 5).map((name) => (
																<Badge key={name}>{name}</Badge>
															))}
															{item.picked.length > 5 ? <Badge>+{item.picked.length - 5}</Badge> : null}
														</span>
													) : null}
												</div>
												{item.why ? <small className="oa-lost-why">Reason given: {item.why}</small> : null}
												{(item.pages ?? []).length > 0 ? (
													<ul className="oa-lost-pages">
														{(item.pages ?? []).map((page) => (
															<li key={page.url}>
																<small>Cited</small>
																<a href={page.url} target="_blank" rel="noreferrer">
																	{page.title ?? shortened(page.url)}
																</a>
																<Badge tone={KIND_TONES[page.kind]}>{PAGE_KINDS[page.kind]}</Badge>
															</li>
														))}
														{found.audited ? (
															<li data-own={item.yours ? "" : undefined}>
																<small>Yours</small>
																{item.yours ? (
																	<a href={item.yours} target="_blank" rel="noreferrer">
																		{shortened(item.yours)}
																	</a>
																) : (
																	<span>No page of yours matches this question</span>
																)}
															</li>
														) : null}
													</ul>
												) : null}
											</span>
											<Button
												variant="secondary"
												size="sm"
												onClick={() => onOpenQuestion(item.question)}
												iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
											>
												Read the answers
											</Button>
										</div>
									))}
								</div>
							</CardContent>
						</Card>
					) : found.missed.length > 0 ? (
						<Card>
							<CardHeader
								title="Questions you are missing from"
								description="Each of these was answered with a competitor's name and without yours. Read the answer to see what earned them the mention."
							/>
							<CardContent>
								<div className="oa-missed">
									{found.missed.map((miss) => (
										<div key={miss.question}>
											<span className="oa-grow">
												<b>{miss.question}</b>
												<div className="oa-missed-meta">
													<span className="oa-missed-group">
														<small>Not named by</small>
														{miss.engines.map((id) => (
															<span key={id} className="oa-missed-engine">
																<EngineLogo engine={id} label={engineLabel(engines, id)} size={14} />
																{engineLabel(engines, id)}
															</span>
														))}
													</span>
													<span className="oa-missed-group">
														<small>Named instead</small>
														{miss.named.slice(0, 6).map((name) => (
															<Badge key={name}>{name}</Badge>
														))}
														{miss.named.length > 6 ? <Badge>+{miss.named.length - 6}</Badge> : null}
													</span>
												</div>
											</span>
											<Button
												variant="secondary"
												size="sm"
												onClick={() => onOpenQuestion(miss.question)}
												iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
											>
												Read the answers
											</Button>
										</div>
									))}
								</div>
							</CardContent>
						</Card>
					) : null}

					{found.sites.length > 0 ? (
						<DataTable
							title="Sites worth being mentioned on"
							editable={false}
							columns={[
								{ key: "site", label: "Site", type: "title" },
								{ key: "citations", label: "Times cited", type: "number", width: "130px" },
								{ key: "questions", label: "Questions", type: "number", width: "120px" },
								{ key: "link", label: "Open", type: "link" },
							]}
							rows={found.sites.map((s) => ({
								id: s.domain,
								logo: <Avatar name={s.domain} size={20} shape="square" />,
								site: s.domain,
								citations: s.citations,
								questions: s.questions,
								link: `https://${s.domain}`,
							}))}
						/>
					) : null}

					{found.fixes.length > 0 ? (
						<Card>
							<CardHeader
								title="Website fixes that matter most"
								description="From your latest audit, most serious first."
								action={
									<Button
										variant="secondary"
										size="sm"
										onClick={() => onNavigate("audit")}
										iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
									>
										Open the audit
									</Button>
								}
							/>
							<CardContent>
								<div className="oa-missed">
									{found.fixes.slice(0, 6).map((fix) => (
										<div key={fix.title}>
											{MARKS[fix.severity] ?? <LowMark />}
											<span className="oa-grow">
												<b>{fix.title}</b>
											</span>
											<Badge>
												{fix.pages} {fix.pages === 1 ? "page" : "pages"}
											</Badge>
										</div>
									))}
								</div>
							</CardContent>
						</Card>
					) : null}
				</>
			)}
		</Page>
	);
}
