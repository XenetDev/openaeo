import type { ArtefactsView, AuditAreaId, AuditView, FindingView, PlanStepView, ProjectView } from "@api";
import {
	ArrowDown01Icon,
	ArrowRight02Icon,
	ArrowUp01Icon,
	CheckListIcon,
	Copy01Icon,
	Globe02Icon,
} from "@hugeicons/core-free-icons";
import { useState } from "react";
import { usePending } from "@/app/use-pending";
import { EmptyState, Icon } from "@/components/app-shell";
import { PillButton, PillField } from "@/components/pill-field";
import { AgentFindings, type Finding, type FindingAgent } from "@/components/ui/agent-findings-clean";
import { Badge } from "@/components/ui/badge-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { CodeBlock } from "@/components/ui/code-block-clean";
import { SegmentedControl } from "@/components/ui/segmented-control-clean";
import { StatCard } from "@/components/ui/stat-card-clean";
import { HOST_AUDIT_GROUPS } from "../host";
import { runtime } from "../runtime";
import { AgentMark, FilesMark, HighMark, LowMark, MediumMark, SkippedMark } from "./command-icons";
import { EngineLogo, Locked, LockedLines, Page, when } from "./shared";

type Props = {
	project: ProjectView;
	audit: AuditView | null;
	findings: FindingView[];
	artefacts: ArtefactsView;
	defaultUrl: string;
	onRun: (url: string) => unknown;
	onCancel: () => unknown;
	onCopyBrief: (area?: AuditAreaId) => void;
	flagged: PlanStepView[];
	onPlan: () => void;
};

const AREAS: { id: string; area: AuditAreaId; name: string; checks: string[] }[] = [
	{
		id: "access",
		area: "ai",
		name: "Crawler access",
		checks: [
			"crawler-blocked",
			"crawler-partly-blocked",
			"crawler-firewall",
			"robots-error",
			"robots-missing",
			"llms-txt-missing",
			"site-unreachable",
			"search-bot-blocked",
			"noindex",
			"sitemap-missing",
			"sitemap-same-dates",
			"cited-page-missing",
			"not-https",
		],
	},
	{
		id: "content",
		area: "ai",
		name: "Readable content",
		checks: ["js-only-content", "no-h1", "missing-title-or-description"],
	},
	{
		id: "data",
		area: "ai",
		name: "Structured data",
		checks: ["no-structured-data", "invalid-structured-data", "no-organization-schema", "faq-without-schema"],
	},
	{
		id: "answers",
		area: "ai",
		name: "Answers and trust",
		checks: [
			"no-direct-answer",
			"no-question-headings",
			"no-author",
			"no-date",
			"stale-content",
			"no-outbound-citations",
			"pricing-without-prices",
		],
	},
	...HOST_AUDIT_GROUPS.map((group) => ({ ...group, area: "search" as const })),
];
const TABS: { value: "all" | AuditAreaId; label: string; what: string }[] = [
	{ value: "all", label: "All", what: "" },
	{ value: "ai", label: "AI", what: "AI " },
	{ value: "search", label: "Search", what: "search " },
];
const SEVERITY = { high: "critical", medium: "warning", low: "note" } as const;
const SEVERITIES = ["high", "medium", "low"] as const;
const MAX_EVIDENCE = 5;

const LEVELS = [
	{
		id: "high",
		label: "High",
		tone: "danger",
		mark: <HighMark />,
		note: "These stop AI or search engines from reading or using the site.",
	},
	{
		id: "medium",
		label: "Medium",
		tone: "warning",
		mark: <MediumMark />,
		note: "These make pages harder for engines to quote and trust.",
	},
	{ id: "low", label: "Low", tone: "info", mark: <LowMark />, note: "Smaller improvements." },
] as const;
const FILES: { key: keyof ArtefactsView; name: string; language: string }[] = [
	{ key: "robotsTxt", name: "robots.txt", language: "txt" },
	{ key: "llmsTxt", name: "llms.txt", language: "md" },
	{ key: "organizationJsonLd", name: "organization.jsonld", language: "json" },
];

const pathOf = (url: string) => {
	try {
		return new URL(url).pathname || "/";
	} catch {
		return url;
	}
};

function FixCard({
	count,
	own,
	locked,
	onCopyBrief,
}: {
	count: number;
	own: boolean;
	locked: boolean;
	onCopyBrief: () => void;
}) {
	const [way, setWay] = useState<"paste" | "connect">("paste");
	return (
		<Card className="oa-cta">
			<CardHeader
				icon={
					<span className="oa-cta-mark">
						<AgentMark />
					</span>
				}
				title={`Let your AI agent fix ${count === 1 ? "this finding" : `all ${count} findings`}`}
				description="OpenAEO writes the instructions. Your own Claude Code or Codex makes the changes in your website's code, and you review them."
				action={
					<span className="oa-cta-engines">
						<EngineLogo engine="claude-cli" label="Claude" size={18} />
						<EngineLogo engine="codex-cli" label="ChatGPT" size={18} />
					</span>
				}
			/>
			<CardContent>
				<div className="oa-stack">
					{!runtime.cloud && (
						<SegmentedControl
							aria-label="How to hand over the fixes"
							size="sm"
							value={way}
							onChange={setWay}
							options={[
								{ value: "paste", label: "Copy and paste" },
								{ value: "connect", label: "Connect once" },
							]}
						/>
					)}
					{runtime.cloud || way === "paste" ? (
						<>
							<ol className="oa-steps">
								<li>Copy the fix brief. It lists every finding, the pages affected and how to fix each one.</li>
								<li>Open your website's code in Claude Code or Codex and paste it.</li>
								<li>Review the changes, publish them, then run the audit again.</li>
							</ol>
							{locked && runtime.upgrade ? (
								<span>
									<Button size="lg" onClick={runtime.upgrade}>
										{runtime.lock?.action ?? "Upgrade"}
									</Button>
								</span>
							) : own ? (
								<span>
									<Button size="lg" onClick={onCopyBrief} icon={<Icon icon={Copy01Icon} size={14} />}>
										Copy fix brief
									</Button>
								</span>
							) : (
								<p className="oa-quiet">The brief is only offered for your own website.</p>
							)}
						</>
					) : (
						<>
							<ol className="oa-steps">
								<li>
									Run one of these once in a terminal. Your agent can then read your reports and findings by itself.
								</li>
							</ol>
							<CodeBlock
								language="sh"
								filename="Claude Code"
								code="claude mcp add openaeo --scope user -- openaeo mcp"
							/>
							<CodeBlock language="sh" filename="Codex" code="codex mcp add openaeo -- openaeo mcp" />
							<ol className="oa-steps" start={2}>
								<li>In your website's code, tell your agent:</li>
							</ol>
							<CodeBlock
								language="txt"
								filename="Say this"
								code="Get the OpenAEO fix brief and fix the findings."
								wrap
							/>
						</>
					)}
				</div>
			</CardContent>
		</Card>
	);
}

export function AuditScreen({
	project,
	audit,
	findings: given,
	artefacts,
	defaultUrl,
	onRun,
	onCancel,
	onCopyBrief,
	flagged,
	onPlan,
}: Props) {
	const [url, setUrl] = useState(defaultUrl);
	const [showFlagged, setShowFlagged] = useState(false);
	const [tab, setTab] = useState<"all" | AuditAreaId>("all");
	const running = audit?.status === "running";
	const [starting, start] = usePending(onRun);
	const [stopping, stop] = usePending(onCancel);
	const unread = audit?.pages.filter((p) => p.error) ?? [];
	const read = (audit?.pages.length ?? 0) - unread.length;
	const at = audit?.finishedAt ?? audit?.startedAt ?? 0;

	const areasOf = (finding: FindingView): AuditAreaId[] => finding.areas ?? ["ai"];
	const searchOn = runtime.search;
	const all = searchOn ? given : given.filter((finding) => areasOf(finding).includes("ai"));
	const within = (area: AuditAreaId) => all.filter((finding) => areasOf(finding).includes(area));
	const findings = tab === "all" ? all : within(tab);
	const fromAnswers = tab === "search" ? [] : flagged;
	const lockedPages = new Map<string, number>();
	for (const finding of findings)
		if (finding.locked) lockedPages.set(finding.title, (lockedPages.get(finding.title) ?? 0) + 1);
	const lockedTitles = [...lockedPages.entries()];
	const withheld = audit?.areas != null && !audit.areas.includes("search");
	const twoScores = searchOn && Boolean(audit?.scores);
	const groups = AREAS.filter((area) => tab === "all" || area.area === tab);
	const agents: FindingAgent[] = groups.map((area) => {
		const count = findings.filter((f) => area.checks.includes(f.checkId)).length;
		return {
			id: area.id,
			name: area.name,
			step: count === 0 ? "No problems" : `${count} ${count === 1 ? "finding" : "findings"}`,
			done: area.checks.length,
			total: area.checks.length,
		};
	});
	const seen = new Set<string>();
	const feed: Finding[] = findings
		.filter((f) => {
			if (seen.has(f.title)) return false;
			seen.add(f.title);
			return true;
		})
		.map((f, i) => ({
			id: `${f.checkId}-${i}`,
			agentId: groups.find((a) => a.checks.includes(f.checkId))?.id ?? groups[0]?.id ?? "answers",
			title: f.title,
			severity: SEVERITY[f.severity],
			location: pathOf(f.url),
			at: at - (findings.length - i) * 1000,
		}));

	return (
		<Page brand={project.name} title="Audit">
			<section className="oa-audit-hero" data-tall={!audit || undefined}>
				<h2>{searchOn ? "Can AI and search engines read your website?" : "Can AI read your website?"}</h2>
				<p>
					{searchOn
						? "Reads up to 100 pages the way a crawler does and shows what stops engines finding and quoting you."
						: "Reads up to 100 pages the way an AI crawler does and shows what stops engines quoting you."}
				</p>
				<PillField
					icon={Globe02Icon}
					label="Website to check"
					value={url}
					onChange={setUrl}
					onSubmit={() => !running && url.trim() !== "" && start(url.trim())}
					placeholder="yourwebsite.com"
					maxLines={1}
					disabled={running || starting}
					textareaProps={{ autoCapitalize: "off", autoCorrect: "off" }}
					action={
						running ? (
							<PillButton kind="stop" label="Stop the audit" loading={stopping} onClick={stop} />
						) : (
							<PillButton
								label={audit ? "Check again" : "Check my site"}
								disabled={url.trim() === ""}
								loading={starting}
								onClick={() => start(url.trim())}
							/>
						)
					}
				/>
				{running ? (
					<Badge tone="info" live>
						Reading the site
					</Badge>
				) : (
					<div className="oa-crawlers">
						<span>Checks access for</span>
						{["GPTBot", "ClaudeBot", "PerplexityBot", "Googlebot"].map((bot) => (
							<Badge key={bot}>{bot}</Badge>
						))}
						<span>and 8 more</span>
					</div>
				)}
			</section>

			{!audit ? null : running ? (
				<div className={searchOn ? "oa-cols-4" : "oa-cols-3"}>
					{(searchOn
						? ["AI score", "Search score", "Pages read", "Findings"]
						: ["Audit score", "Pages read", "Findings"]
					).map((label) => (
						<StatCard key={label} label={label} value="" change={0} loading />
					))}
				</div>
			) : audit.status === "interrupted" ? (
				<Card>
					<CardHeader
						title="The last audit stopped before it finished"
						description={`Run the audit of ${audit.origin} again.`}
						action={<Badge tone="warning">Interrupted</Badge>}
					/>
				</Card>
			) : (
				<>
					{audit.own === false ? (
						<Card>
							<CardHeader
								title="This is not your project's website"
								description={`The audit of ${audit.origin} is shown for comparison and is not used for your fix brief.`}
								action={<Badge>Comparison</Badge>}
							/>
						</Card>
					) : null}
					<div className={twoScores ? "oa-cols-4" : "oa-cols-3"}>
						<StatCard
							label={twoScores ? "AI score" : "Audit score"}
							value={audit.score ?? 0}
							format={(n) => `${Math.round(n)} / 100`}
							footer="Covers your website only. It does not predict whether AI names you."
						/>
						{twoScores ? (
							<StatCard
								label="Search score"
								value={audit.scores?.search ?? 0}
								format={(n) => `${Math.round(n)} / 100`}
								footer="How ready your pages are for Google and Bing to index."
							/>
						) : null}
						<StatCard
							label="Pages read"
							value={read}
							footer={unread.length > 0 ? `${unread.length} could not be read` : "All readable"}
						/>
						<StatCard
							label="Findings"
							value={all.length + flagged.length}
							footer={`${all.length} on your site · ${flagged.length} from AI answers · ${when(audit.startedAt)}`}
						/>
					</div>

					{twoScores && all.length > 0 ? (
						<SegmentedControl
							aria-label="Which findings to show"
							size="sm"
							value={tab}
							onChange={setTab}
							options={TABS.map((entry) => ({
								value: entry.value,
								label:
									entry.value === "search" && withheld
										? entry.label
										: `${entry.label} ${entry.value === "all" ? all.length : within(entry.value).length}`,
							}))}
						/>
					) : null}

					{fromAnswers.length > 0 ? (
						<Card className="oa-flagged-card">
							<CardHeader
								icon={<AgentMark />}
								title="What AI engines flagged"
								description={`These come from what the engines said about ${project.name} in your latest run, not from reading your site. Your plan has the steps for each one.`}
								action={
									<>
										<Button
											variant="ghost"
											size="sm"
											aria-expanded={showFlagged}
											onClick={() => setShowFlagged((shown) => !shown)}
											iconRight={<Icon icon={showFlagged ? ArrowUp01Icon : ArrowDown01Icon} size={14} />}
										>
											{showFlagged ? "Hide" : `Show ${flagged.length}`}
										</Button>
										<Button
											variant="secondary"
											size="sm"
											onClick={onPlan}
											iconRight={<Icon icon={ArrowRight02Icon} size={14} />}
										>
											Open your plan
										</Button>
									</>
								}
							/>
							<CardContent hidden={!showFlagged}>
								{SEVERITIES.map((severity) => {
									const steps = flagged.filter((step) => step.severity === severity);
									return steps.length > 0 ? (
										<div key={severity} className="oa-finding-list oa-flagged" data-tone={severity}>
											{steps.map((step) => (
												<article key={step.id}>
													<h3>{step.title}</h3>
													<p>{step.why}</p>
													{step.evidence.length > 0 ? (
														<ul>
															{step.evidence.slice(0, MAX_EVIDENCE).map((item) => (
																<li key={item}>{item}</li>
															))}
															{step.evidence.length > MAX_EVIDENCE ? (
																<li>and {step.evidence.length - MAX_EVIDENCE} more</li>
															) : null}
														</ul>
													) : null}
												</article>
											))}
										</div>
									) : null;
								})}
							</CardContent>
						</Card>
					) : null}

					{tab === "search" && withheld ? (
						<Card>
							<CardHeader
								icon={<MediumMark />}
								title="This audit did not include search checks"
								description="Run the audit again to see what stops Google and Bing finding your pages."
								action={
									<Button size="sm" variant="secondary" loading={starting} onClick={() => start(url.trim())}>
										Check again
									</Button>
								}
							/>
						</Card>
					) : findings.length === 0 ? (
						<EmptyState
							icon={CheckListIcon}
							title="No problems found"
							text={`Every ${TABS.find((entry) => entry.value === tab)?.what ?? ""}check passed on the pages read.`}
						/>
					) : (
						<>
							<div className="oa-cols-2">
								<AgentFindings
									title={`Checks on ${audit.origin.replace(/^https?:\/\//, "")}`}
									agents={agents}
									findings={feed}
									rows={Math.min(6, feed.length)}
									now={at}
								/>
								<FixCard
									count={findings.length + fromAnswers.length}
									own={audit.own !== false}
									locked={lockedTitles.length > 0}
									onCopyBrief={() => onCopyBrief(tab === "all" ? undefined : tab)}
								/>
							</div>
							{LEVELS.map((level) => {
								const groups = new Map<string, FindingView[]>();
								for (const finding of findings.filter((f) => f.severity === level.id && !f.locked))
									groups.set(finding.title, [...(groups.get(finding.title) ?? []), finding]);
								if (groups.size === 0) return null;
								return (
									<Card key={level.id}>
										<CardHeader
											icon={level.mark}
											title={`${level.label} priority`}
											description={level.note}
											action={<Badge tone={level.tone}>{groups.size} to fix</Badge>}
										/>
										<CardContent>
											<div className="oa-finding-list" data-tone={level.id}>
												{[...groups.entries()].map(([title, group]) => (
													<article key={title}>
														<h3>
															{title} {group.length > 1 ? <Badge>{group.length} pages</Badge> : null}
														</h3>
														<p>{group[0]?.evidence}</p>
														<CodeBlock code={group[0]?.fix ?? ""} language="txt" filename="How to fix" wrap />
														<ul className="oa-urls">
															{group.slice(0, 6).map((f) => (
																<li key={f.url}>{f.url}</li>
															))}
															{group.length > 6 ? <li>and {group.length - 6} more</li> : null}
														</ul>
													</article>
												))}
											</div>
										</CardContent>
									</Card>
								);
							})}
							{lockedTitles.length > 0 ? (
								<Locked
									title={
										lockedTitles.length === 1 ? "1 more fix is locked" : `${lockedTitles.length} more fixes are locked`
									}
								>
									<Card>
										<CardContent>
											<div className="oa-finding-list" data-tone="skipped">
												{lockedTitles.map(([title, pages]) => (
													<article key={title}>
														<h3>
															{title} {pages > 1 ? <Badge>{pages} pages</Badge> : null}
														</h3>
														<LockedLines />
													</article>
												))}
											</div>
										</CardContent>
									</Card>
								</Locked>
							) : null}
						</>
					)}

					{FILES.some((f) => artefacts[f.key]) ? (
						<Card>
							<CardHeader
								icon={<FilesMark />}
								title="Starter files"
								description="Drafts to adapt, not to paste blindly. Keep any rules your current robots.txt needs."
							/>
							<CardContent>
								<div className="oa-stack">
									{FILES.map((file) =>
										artefacts[file.key] ? (
											<CodeBlock
												key={file.key}
												code={artefacts[file.key] ?? ""}
												language={file.language}
												filename={file.name}
												maxHeight={220}
											/>
										) : null,
									)}
								</div>
							</CardContent>
						</Card>
					) : null}

					{unread.length > 0 || audit.skipped > 0 ? (
						<Card>
							<CardHeader
								icon={<SkippedMark />}
								title="Not checked"
								description={
									audit.skipped > 0
										? `${audit.skipped} more pages were not checked, because the audit reached its page or time limit.`
										: undefined
								}
							/>
							{unread.length > 0 ? (
								<CardContent>
									<ul className="oa-urls" style={{ marginTop: 0 }}>
										{unread.slice(0, 10).map((p) => (
											<li key={p.url}>
												{p.url} · {p.error}
											</li>
										))}
									</ul>
								</CardContent>
							) : null}
						</Card>
					) : null}
				</>
			)}
		</Page>
	);
}
