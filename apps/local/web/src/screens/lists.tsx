import {
	type CompetitorIdea,
	type EngineView,
	type EntityView,
	PAGE_KINDS,
	PAGE_OWNERS,
	type ProjectView,
	type ReportView,
} from "@api";
import {
	Add01Icon,
	ArrowLeft01Icon,
	Delete02Icon,
	News01Icon,
	SparklesIcon,
	UserMultipleIcon,
} from "@hugeicons/core-free-icons";
import { type ReactNode, useState } from "react";
import { EmptyState, Icon } from "@/components/app-shell";
import { Avatar } from "@/components/ui/avatar-clean";
import { Button } from "@/components/ui/button-clean";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { DataTable } from "@/components/ui/data-table-clean";
import { Dialog } from "@/components/ui/dialog-clean";
import { SegmentedControl } from "@/components/ui/segmented-control-clean";
import { Spinner } from "@/components/ui/spinner-clean";
import { TagInput } from "@/components/ui/tag-input-clean";
import { TextField } from "@/components/ui/text-field-clean";
import { SuggestMark } from "./command-icons";
import { CompetitorInsight } from "./competitor-insight";
import { Page } from "./shared";

export function SourcesScreen({
	project,
	report,
	filter,
}: {
	project: ProjectView;
	report: ReportView;
	filter?: ReactNode;
}) {
	const [view, setView] = useState<"sites" | "pages">("sites");
	const pages = report.pages ?? [];
	const shortened = (url: string) =>
		url
			.replace(/^https?:\/\/(www\.)?/i, "")
			.replace(/[#?].*$/, "")
			.replace(/\/$/, "");
	return (
		<Page
			brand={project.name}
			title="Sources"
			actions={
				<>
					{pages.length > 0 ? (
						<SegmentedControl
							aria-label="Show"
							size="sm"
							value={view}
							onChange={setView}
							options={[
								{ value: "sites", label: "Sites" },
								{ value: "pages", label: "Pages" },
							]}
						/>
					) : null}
					{filter}
				</>
			}
		>
			{view === "pages" && pages.length > 0 ? (
				<DataTable
					key="pages"
					title="Pages cited in the latest answers"
					editable={false}
					columns={[
						{ key: "page", label: "Page", type: "title" },
						{ key: "kind", label: "Type", type: "tag", width: "150px" },
						{ key: "owner", label: "Whose", type: "tag", width: "170px" },
						{ key: "questions", label: "Questions", type: "number", width: "110px" },
						{ key: "citations", label: "Citations", type: "number", width: "110px" },
						{ key: "link", label: "Open", type: "link" },
					]}
					rows={pages.map((page) => ({
						id: page.url,
						logo: <Avatar name={page.domain} size={20} shape="square" />,
						page: page.title ?? shortened(page.url),
						kind: PAGE_KINDS[page.kind],
						owner: PAGE_OWNERS[page.owner],
						questions: page.questions.length,
						citations: page.citations,
						link: page.url,
					}))}
					tagTones={{
						Yours: "green",
						Competitor: "pink",
						"Recommended by AI": "violet",
						Other: "gray",
						"Price guide": "amber",
						Comparison: "violet",
						Directory: "blue",
						Forum: "green",
						Video: "pink",
						"Business page": "gray",
						Article: "gray",
					}}
				/>
			) : report.topDomains.length === 0 ? (
				<EmptyState
					icon={News01Icon}
					title="No sources yet"
					text="After a run, this lists the sites the engines linked to in their answers. These are the places worth being mentioned on."
				/>
			) : (
				<DataTable
					key="sites"
					title="Sites cited in the latest answers"
					editable={false}
					columns={[
						{ key: "site", label: "Site", type: "title" },
						{ key: "citations", label: "Citations", type: "number", width: "120px" },
						{ key: "owner", label: "Whose", type: "tag", width: "140px" },
						{ key: "link", label: "Open", type: "link" },
					]}
					rows={report.topDomains.map((d) => ({
						id: d.domain,
						logo: <Avatar name={d.domain} size={20} shape="square" />,
						site: d.domain,
						citations: d.citations,
						owner: d.isBrand ? "Yours" : "Other",
						link: `https://${d.domain}`,
					}))}
					tagTones={{ Yours: "green", Other: "gray" }}
				/>
			)}
		</Page>
	);
}

const SEEN_SHOWN = 8;

type CompetitorsProps = {
	engines: EngineView[];
	filter?: ReactNode;
	project: ProjectView;
	report: ReportView;
	competitors: EntityView[];
	onSave: (next: EntityView[]) => void;
	ideas: CompetitorIdea[] | null;
	finding: boolean;
	canFind: boolean;
	onFind: () => void;
	onDismissIdeas: () => void;
};

export function CompetitorsScreen({
	engines,
	project,
	report,
	competitors,
	onSave,
	ideas,
	finding,
	canFind,
	onFind,
	onDismissIdeas,
	filter,
}: CompetitorsProps) {
	const tracked = new Set([project.name, ...competitors.map((c) => c.name)].map((n) => n.toLowerCase()));
	const toEntity = (idea: CompetitorIdea): EntityView => ({
		name: idea.name,
		aliases: [],
		domains: idea.domain ? [idea.domain] : [],
	});
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [site, setSite] = useState("");
	const [aliases, setAliases] = useState<string[]>([]);
	const clean = name.trim();
	const taken =
		clean !== "" &&
		(competitors.some((c) => c.name.toLowerCase() === clean.toLowerCase()) ||
			project.name.toLowerCase() === clean.toLowerCase());
	const stats = new Map(report.competitors.map((c) => [c.name.toLowerCase(), c]));
	const brand = report.competitors.find((c) => c.isBrand);
	const own = brand?.name ?? project.name;
	const rows = [
		{ name: own, isBrand: true, detail: project.domains[0] ?? "" },
		...competitors.map((c) => ({
			name: c.name,
			isBrand: false,
			detail: [c.domains[0], c.aliases.length ? `also: ${c.aliases.join(", ")}` : ""].filter(Boolean).join(" · "),
		})),
	];
	const read = report.overall.picks.read > 0;
	const seen = report.recommended.filter(
		(entry) => entry.kind === "other" && entry.answers >= 2 && !tracked.has(entry.name.toLowerCase()),
	);
	const [allSeen, setAllSeen] = useState(false);
	const shownSeen = allSeen ? seen : seen.slice(0, SEEN_SHOWN);
	const offered = new Set(seen.map((entry) => entry.name.toLowerCase()));
	const fresh = (ideas ?? []).filter(
		(idea) => !tracked.has(idea.name.toLowerCase()) && !offered.has(idea.name.toLowerCase()),
	);
	const seenEntity = (entry: (typeof seen)[number]): EntityView => ({
		name: entry.name,
		aliases: [],
		domains: entry.domain ? [entry.domain] : [],
	});
	const [picked, setPicked] = useState<string[]>([]);
	const [viewing, setViewing] = useState<string | null>(null);
	const runId = report.run?.status === "running" ? null : (report.run?.id ?? null);
	const viewed = competitors.find((c) => c.name === viewing);
	const chosen = competitors.filter((c) => picked.includes(c.name));
	const reset = () => {
		setName("");
		setSite("");
		setAliases([]);
	};
	const add = () => {
		if (!clean || taken) return;
		onSave([
			...competitors,
			{
				name: clean,
				aliases,
				domains: site.trim()
					? [
							site
								.trim()
								.replace(/^https?:\/\//i, "")
								.replace(/\/.*$/, ""),
						]
					: [],
			},
		]);
		setOpen(false);
		reset();
	};

	if (viewed && runId) {
		return (
			<Page
				brand={project.name}
				title={viewed.name}
				parent={{ label: "Competitors", onClick: () => setViewing(null) }}
				actions={
					<Button
						variant="ghost"
						size="sm"
						onClick={() => setViewing(null)}
						icon={<Icon icon={ArrowLeft01Icon} size={14} />}
					>
						All competitors
					</Button>
				}
			>
				<CompetitorInsight
					projectId={project.id}
					brand={project.name}
					name={viewed.name}
					site={viewed.domains[0] ?? ""}
					engines={engines}
					runId={runId}
				/>
			</Page>
		);
	}

	return (
		<Page
			brand={project.name}
			title="Competitors"
			actions={
				<>
					{filter}
					{chosen.length > 0 ? (
						<Button
							variant="destructive"
							size="sm"
							icon={<Icon icon={Delete02Icon} size={14} />}
							onClick={() => {
								onSave(competitors.filter((c) => !picked.includes(c.name)));
								setPicked([]);
							}}
						>
							{`Remove ${chosen.length}`}
						</Button>
					) : null}
					{canFind ? (
						<Button
							variant="ghost"
							size="sm"
							loading={finding}
							onClick={onFind}
							icon={<Icon icon={SparklesIcon} size={14} />}
						>
							Find competitors
						</Button>
					) : null}
					<Button size="sm" onClick={() => setOpen(true)} icon={<Icon icon={Add01Icon} size={14} />}>
						Add competitor
					</Button>
				</>
			}
		>
			<DataTable
				key={`${report.basedOnRunId ?? "none"}:${report.run?.status ?? "none"}:${report.competitors.length}`}
				className="oa-competitors"
				title={
					runId && competitors.length
						? "Click a competitor to see why AI names them"
						: "You and your competitors in the latest answers"
				}
				editable={false}
				onOpenRow={runId ? setViewing : undefined}
				canOpen={(id) => id !== own}
				columns={[
					{ key: "brand", label: "Brand", type: "title" },
					{ key: "site", label: "Website", type: "text" },
					{ key: "share", label: "Named in", type: "text", width: "120px" },
					{ key: "chosen", label: "Recommended in", type: "text", width: "150px" },
					{ key: "position", label: "Average position", type: "text", width: "150px" },
					{ key: "who", label: "Whose", type: "tag", width: "140px" },
				]}
				rows={rows.map((row) => {
					const stat = stats.get(row.name.toLowerCase());
					return {
						id: row.name,
						logo: <Avatar name={row.name} size={20} shape="square" />,
						brand: row.name,
						site: row.detail,
						share: stat ? `${Math.round(stat.mentionRate * 100)}%` : "Not run yet",
						chosen: !stat ? "Not run yet" : read ? `${stat.picked} ${stat.picked === 1 ? "answer" : "answers"}` : "–",
						position: !stat ? "Not run yet" : stat.averageRank === null ? "Not named" : stat.averageRank.toFixed(1),
						who: row.isBrand ? "You" : "Competitor",
					};
				})}
				tagTones={{ You: "green", Competitor: "gray" }}
				onSelectionChange={setPicked}
			/>

			{seen.length > 0 ? (
				<Card>
					<CardHeader
						icon={
							<span className="oa-cta-mark">
								<SuggestMark />
							</span>
						}
						title={`${seen.length} ${seen.length === 1 ? "business" : "businesses"} AI recommends that you do not track`}
						description="Each was put forward as a choice in two or more of your latest answers, most recommended first. Click the ones you compete with; they are tracked from the next run."
						action={
							seen.length > SEEN_SHOWN ? (
								<Button variant="ghost" size="sm" onClick={() => setAllSeen(!allSeen)}>
									{allSeen ? "Show fewer" : `Show all ${seen.length}`}
								</Button>
							) : undefined
						}
					/>
					<CardContent>
						<div className="oa-suggest">
							{shownSeen.map((entry) => (
								<button
									key={entry.name}
									type="button"
									onClick={() => onSave([...competitors, seenEntity(entry)])}
									aria-label={`Track ${entry.name}`}
								>
									<Avatar name={entry.name} size={20} shape="square" />
									<span className="oa-suggest-text">
										{entry.name}
										<small>
											Recommended in {entry.answers} answers{entry.domain ? ` · ${entry.domain}` : ""}
										</small>
									</span>
									<i aria-hidden="true">
										<Icon icon={Add01Icon} size={14} />
									</i>
								</button>
							))}
						</div>
					</CardContent>
				</Card>
			) : null}

			{finding ? (
				<Card>
					<CardHeader
						icon={<Spinner />}
						title={`Finding ${project.name}'s competitors`}
						description="Your AI engine reads your website, your questions and the latest answers. This takes about half a minute."
					/>
				</Card>
			) : ideas ? (
				<Card>
					<CardHeader
						icon={
							<span className="oa-cta-mark">
								<SuggestMark />
							</span>
						}
						title={fresh.length ? `${fresh.length} likely competitors` : "Suggested competitors"}
						description="Found by your AI engine. Click the ones you really compete with; they are tracked from the next run."
						action={
							<span className="oa-inline">
								{fresh.length > 1 ? (
									<Button
										size="sm"
										onClick={() => onSave([...competitors, ...fresh.map(toEntity)])}
										icon={<Icon icon={Add01Icon} size={14} />}
									>
										Add all {fresh.length}
									</Button>
								) : null}
								<Button variant="ghost" size="sm" onClick={onDismissIdeas}>
									Dismiss
								</Button>
							</span>
						}
					/>
					<CardContent>
						{fresh.length === 0 ? (
							<EmptyState
								bare
								icon={UserMultipleIcon}
								title={ideas.length ? "You already track all of these" : "No competitors found"}
								text={
									ideas.length
										? "Press Find competitors again after your next run."
										: "The engine could not tell who you compete with. Add them yourself, or try again after a run."
								}
							/>
						) : (
							<div className="oa-suggest">
								{fresh.map((idea) => (
									<button
										key={idea.name}
										type="button"
										onClick={() => onSave([...competitors, toEntity(idea)])}
										aria-label={`Track ${idea.name}`}
									>
										<Avatar name={idea.name} size={20} shape="square" />
										<span className="oa-suggest-text">
											{idea.name}
											{idea.domain ? <small>{idea.domain}</small> : null}
										</span>
										<i aria-hidden="true">
											<Icon icon={Add01Icon} size={14} />
										</i>
									</button>
								))}
							</div>
						)}
					</CardContent>
				</Card>
			) : null}

			{competitors.length === 0 ? (
				<div>
					<EmptyState
						icon={UserMultipleIcon}
						title="No competitors yet"
						text="Add the businesses you lose work to. OpenAEO then shows how often each is named beside you, and which questions they win."
						action={
							<Button
								variant="secondary"
								size="sm"
								onClick={() => setOpen(true)}
								icon={<Icon icon={Add01Icon} size={14} />}
							>
								Add competitor
							</Button>
						}
					/>
				</div>
			) : null}

			<Dialog
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) reset();
				}}
				size="sm"
				title="Add a competitor"
				description="OpenAEO looks for this name in every answer from the next run."
				footer={
					<>
						<Button variant="secondary" onClick={() => setOpen(false)}>
							Cancel
						</Button>
						<Button disabled={!clean || taken} onClick={add} icon={<Icon icon={Add01Icon} size={14} />}>
							Add competitor
						</Button>
					</>
				}
			>
				<form
					className="oa-stack"
					onSubmit={(e) => {
						e.preventDefault();
						add();
					}}
				>
					<TextField
						label="Name"
						value={name}
						onChange={(e) => setName(e.target.value)}
						placeholder="Acme Studio"
						error={taken ? "You already track this name." : undefined}
						autoFocus
					/>
					<TextField
						label="Website"
						optional
						value={site}
						onChange={(e) => setSite(e.target.value)}
						placeholder="acme.com"
						hint="Used to tell when an answer links to their site."
					/>
					<div>
						<TagInput
							aria-label="Other names"
							value={aliases}
							onChange={setAliases}
							placeholder="Other names they go by (optional)"
							max={10}
							normalize={(t) => t.trim()}
						/>
					</div>
				</form>
			</Dialog>
		</Page>
	);
}
