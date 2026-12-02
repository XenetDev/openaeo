import type { PageId } from "@api";
import type { ReactNode } from "react";
import { AssistantStart } from "@/components/assistant-start";
import { Card, CardContent, CardHeader } from "@/components/ui/card-clean";
import { Skeleton } from "@/components/ui/skeleton-clean";
import { StatCard } from "@/components/ui/stat-card-clean";
import { pageLabel } from "../app/pages";
import { HOST_LOADING } from "../host";
import { runtime } from "../runtime";
import { words } from "../wording";
import { OverviewSkeleton } from "./overview";
import { Page } from "./shared";

const LINES = ["92%", "100%", "84%", "96%", "68%", "88%", "74%", "98%", "58%", "80%"];
const NAMES = ["34%", "26%", "42%", "30%", "38%", "24%", "36%", "28%", "40%", "32%", "22%", "44%"];

const Lines = ({ count, height = 12 }: { count: number; height?: number }) => (
	<div className="oa-stack">
		{LINES.slice(0, count).map((width) => (
			<Skeleton key={width} width={width} height={height} />
		))}
	</div>
);

const Rows = ({ count, columns = 2 }: { count: number; columns?: number }) => (
	<div className="oa-skel-rows">
		{NAMES.slice(0, count).map((width) => (
			<div key={width} className="oa-skel-row">
				<Skeleton width={16} height={16} radius={4} />
				<span className="oa-grow">
					<Skeleton width={width} height={12} />
				</span>
				{NAMES.slice(0, columns).map((column) => (
					<Skeleton key={column} width={64} height={12} />
				))}
			</div>
		))}
	</div>
);

const Stats = ({ items }: { items: [label: string, footer: string][] }) => (
	<div className={items.length === 4 ? "oa-cols-4" : "oa-cols-3"}>
		{items.map(([label, footer]) => (
			<StatCard key={label} className="oa-skel-stat" label={label} value="" loading footer={footer} />
		))}
	</div>
);

const Hero = ({ title, text }: { title: string; text: string }) => (
	<section className="oa-audit-hero">
		<h2>{title}</h2>
		<p>{text}</p>
		<Skeleton width="min(100%, 640px)" height={48} radius={24} />
		<div className="oa-skel-chips">
			{NAMES.slice(0, 4).map((width) => (
				<Skeleton key={width} width={96} height={20} radius={10} />
			))}
		</div>
	</section>
);

const Titled = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
	<Card>
		<CardHeader title={title} />
		<CardContent>{children}</CardContent>
	</Card>
);

const Columns = ({ list, wide, main, rail }: { list: string; wide?: boolean; main: ReactNode; rail: ReactNode }) => (
	<div className="oa-answers" data-wide={wide ? "" : undefined}>
		<Card className="oa-qlist">
			<CardHeader title={list} />
			<CardContent>
				<div className="oa-stack">
					{NAMES.slice(0, 6).map((width) => (
						<Skeleton key={width} height={34} radius={8} />
					))}
				</div>
			</CardContent>
		</Card>
		<div className="oa-answer-main">{main}</div>
		<aside className="oa-answer-rail">{rail}</aside>
	</div>
);

const BODIES: Partial<Record<PageId, (brand: string) => ReactNode>> = {
	plan: (brand) => (
		<>
			<Card>
				<CardHeader
					title={`How to get AI to recommend ${brand}`}
					description="Built from your latest run: what the engines said about you, who they named instead, and the sites they relied on. Most important first. Run again after each change to see what moved."
				/>
				<CardContent>
					<span className="oa-progress" aria-hidden="true">
						<i style={{ width: 0 }} />
					</span>
				</CardContent>
			</Card>
			{NAMES.slice(0, 3).map((width) => (
				<Card key={width} className="oa-step">
					<CardHeader
						icon={<Skeleton width={28} height={28} radius={8} />}
						title={<Skeleton width={width} height={14} />}
						description={<Skeleton width="56%" height={12} />}
						action={<Skeleton width={180} height={24} radius={6} />}
					/>
					<CardContent>
						<Lines count={3} />
					</CardContent>
				</Card>
			))}
		</>
	),
	audit: () => (
		<>
			<Hero
				title={runtime.search ? "Can AI and search engines read your website?" : "Can AI read your website?"}
				text={
					runtime.search
						? "Reads up to 100 pages the way a crawler does and shows what stops engines finding and quoting you."
						: "Reads up to 100 pages the way an AI crawler does and shows what stops engines quoting you."
				}
			/>
			<Stats
				items={[
					...(runtime.search
						? ([
								["AI score", "Covers your website only"],
								["Search score", "Ready for Google and Bing"],
							] as [string, string][])
						: ([["Audit score", "Covers your website only"]] as [string, string][])),
					["Pages read", "All readable"],
					["Findings", "On your site"],
				]}
			/>
			<div className="oa-cols-2">
				<Titled title={<Skeleton width="40%" height={14} />}>
					<Rows count={4} columns={1} />
				</Titled>
				<Titled title={<Skeleton width="52%" height={14} />}>
					<Lines count={5} />
				</Titled>
			</div>
		</>
	),
	ask: (brand) => (
		<div className="oa-ask-glow">
			<AssistantStart
				title={`What do you want to know about ${brand}?`}
				composer={<Skeleton height={56} radius={28} />}
				chips={[]}
				note={
					<>
						<div className="oa-skel-chips">
							{NAMES.slice(0, 4).map((width) => (
								<Skeleton key={width} width={132} height={20} radius={10} />
							))}
						</div>
						<p className="oa-quiet oa-ask-note">{words.askSource} Chats are saved for this brand.</p>
					</>
				}
			/>
		</div>
	),
	answers: () => (
		<Columns
			list="Questions"
			main={
				<>
					<div className="oa-skel-chips" data-start="">
						{NAMES.slice(0, 4).map((width) => (
							<Skeleton key={width} width={112} height={26} radius={8} />
						))}
					</div>
					<Card>
						<CardContent>
							<div className="oa-stack">
								<Skeleton width="62%" height={16} />
								<Lines count={10} />
							</div>
						</CardContent>
					</Card>
				</>
			}
			rail={
				<>
					<Titled title={<Skeleton width="70%" height={14} />}>
						<Rows count={4} columns={0} />
					</Titled>
					<Titled title="Brands named, in order">
						<Lines count={2} />
					</Titled>
				</>
			}
		/>
	),
	opportunities: () => (
		<>
			<Stats
				items={[
					["Questions you are missing from", "A competitor is named and you are not"],
					["Sites worth being on", "Cited by the engines, owned by neither you nor a competitor"],
					["Website fixes", "From your latest audit"],
				]}
			/>
			<Titled title={<Skeleton width="28%" height={14} />}>
				<Rows count={10} columns={3} />
			</Titled>
		</>
	),
	competitors: () => (
		<>
			<Titled title="You and your competitors in the latest answers">
				<Rows count={4} columns={3} />
			</Titled>
			<Titled title={<Skeleton width="24%" height={14} />}>
				<Lines count={3} />
			</Titled>
		</>
	),
	sources: () => (
		<Titled title="Sites cited in the latest answers">
			<Rows count={12} columns={3} />
		</Titled>
	),
	prompts: () => (
		<>
			<Hero
				title="What do your buyers ask AI?"
				text="Track the questions people ask AI before they choose a business like yours."
			/>
			<div className="oa-cols-2">
				<Titled title="Your questions">
					<Rows count={8} columns={2} />
				</Titled>
				<Titled title="Movers since the last run">
					<Rows count={3} columns={2} />
				</Titled>
			</div>
		</>
	),
	runs: () => (
		<Columns
			list="History"
			wide
			main={
				<Card>
					<CardHeader title="Timeline" />
					<CardContent>
						<div className="oa-stack">
							<div className="oa-skel-chips" data-start="">
								{NAMES.slice(0, 4).map((width) => (
									<Skeleton key={width} width={120} height={38} radius={8} />
								))}
							</div>
							<Rows count={12} columns={1} />
						</div>
					</CardContent>
				</Card>
			}
			rail={
				<>
					<Titled title="This run">
						<Rows count={4} columns={0} />
					</Titled>
					<Titled title="Schedule">
						<Lines count={2} />
					</Titled>
				</>
			}
		/>
	),
};

export function LoadingScreen({ brand, page }: { brand: string; page: PageId }) {
	if (page === "overview") return <OverviewSkeleton brand={brand} />;
	const hosted = HOST_LOADING[page];
	if (hosted) return hosted(brand);
	const body = BODIES[page];
	return (
		<Page brand={brand} title={pageLabel(page)}>
			<div className="oa-loading" role="status" aria-label={`Loading ${pageLabel(page)}`}>
				{body ? (
					body(brand)
				) : (
					<Titled title={<Skeleton width="30%" height={14} />}>
						<Lines count={5} />
					</Titled>
				)}
			</div>
		</Page>
	);
}
