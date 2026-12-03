import type { PageId, ProjectView } from "@api";
import {
	ComputerIcon,
	Globe02Icon,
	Moon02Icon,
	PaintBoardIcon,
	Plug01Icon,
	PlusSignIcon,
	Settings01Icon,
	Sun03Icon,
} from "@hugeicons/core-free-icons";
import { type ReactNode, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge-clean";
import { HOST_SIDE } from "../host";
import { runtime } from "../runtime";
import { AgentMark, AuditMark, BrandMark, BriefMark, RunMark, SuggestMark } from "../screens/command-icons";
import { saveTheme, storedTheme, type Theme } from "../theme";
import { brandKey, hostGroup, hostKey, isPage, NAV, NAV_GROUPS, NEW_BRAND, NEW_BRAND_KEY, pageKey } from "./pages";
import { afterVisit, isCollapsed, SIDEBAR, wantsRoom, withCollapsed } from "./sidebar";
import type { NavBadge } from "./sidebar-badges";

const THEMES = [
	["System", ComputerIcon],
	["Light", Sun03Icon],
	["Dark", Moon02Icon],
] as const;

const COMMANDS = [
	{
		id: "suggestions",
		label: "Suggestions",
		commands: [
			{
				id: "run",
				label: "Run now",
				hint: "Ask every engine your questions",
				logo: <RunMark />,
				keywords: "start ask engines",
			},
			{
				id: "audit",
				label: "Audit your website",
				hint: "Check what AI engines can read",
				logo: <AuditMark />,
				keywords: "check site crawl robots",
			},
			{
				id: "suggest",
				label: "Suggest questions",
				hint: "Ideas from your AI engine",
				logo: <SuggestMark />,
				keywords: "prompts ideas",
			},
			{
				id: "brief",
				label: "Copy fix brief",
				hint: "For Claude Code or Codex",
				logo: <BriefMark />,
				keywords: "agent fix findings",
			},
			...(runtime.cloud
				? []
				: [
						{
							id: "agent",
							label: "Connect your AI agent",
							hint: "Claude Code or Codex",
							logo: <AgentMark />,
							keywords: "mcp connect",
						},
					]),
		],
	},
	{
		id: "brands",
		label: "Brands",
		commands: [
			{
				id: "new",
				label: NEW_BRAND,
				hint: "Start tracking a new name",
				logo: <BrandMark />,
				keywords: "add project",
			},
		],
	},
];

type Props = {
	projects: ProjectView[];
	project: ProjectView | null;
	brand?: string;
	page: PageId | null;
	hosted?: string | null;
	badges?: Partial<Record<PageId, NavBadge>>;
	children: ReactNode;
	onPage: (page: PageId) => void;
	onHosted?: (id: string) => void;
	onBrand: (id: string) => void;
	onNewBrand: () => void;
	onCommand: (id: string, text?: string) => void;
};

export function Shell({
	projects,
	project,
	brand,
	page,
	hosted = null,
	badges,
	children,
	onPage,
	onHosted,
	onBrand,
	onNewBrand,
	onCommand,
}: Props) {
	const [theme, setTheme] = useState<Theme>(storedTheme);
	const marked = <T extends { id?: string }>(item: T): T => {
		const page = item.id?.startsWith("page:") ? item.id.slice(5) : "";
		const badge = isPage(page) ? badges?.[page] : undefined;
		return badge
			? {
					...item,
					badge: (
						<span title={badge.title}>
							<Badge tone={badge.tone}>{badge.text}</Badge>
						</span>
					),
				}
			: item;
	};
	const nav = NAV.map(marked);
	const extra = hostGroup();
	const sections = [
		...NAV_GROUPS.map((group) => ({ ...group, items: group.items.map(marked) })),
		...(extra && project ? [extra] : []),
	];
	const [sidebar, setSidebar] = useState(SIDEBAR);
	const roomy = wantsRoom(page);
	useEffect(() => {
		if (!roomy) setSidebar(afterVisit);
	}, [roomy]);

	const navigate = (key: string) => {
		const [kind, id = ""] = key.split(/:(.*)/s);
		if (key === NEW_BRAND_KEY) onNewBrand();
		else if (kind === "brand") onBrand(id);
		else if (kind === "page" && isPage(id)) onPage(id);
		else if (kind === "host") onHosted?.(id);
	};

	return (
		<AppShell
			active={hosted ? hostKey(hosted) : page ? pageKey(page) : ""}
			collapsed={isCollapsed(sidebar, roomy)}
			onCollapsedChange={(collapsed) => setSidebar((was) => withCollapsed(was, roomy, collapsed))}
			workspace={project?.name ?? brand ?? "OpenAEO"}
			workspaceMeta={runtime.account.plan}
			user={{ name: runtime.account.name }}
			nav={project || brand ? nav : []}
			groups={
				brand && !project
					? sections
					: projects.length > 0
						? [
								...(project ? sections : []),
								{
									label: "Brands",
									items: [
										...projects.map((p) => ({ id: brandKey(p.id), label: p.name, icon: Globe02Icon })),
										{ id: NEW_BRAND_KEY, label: NEW_BRAND, icon: PlusSignIcon },
									],
								},
							]
						: []
			}
			sideCards={false}
			sideCard={HOST_SIDE?.()}
			workspaceItems={[
				...projects.map((p) => ({
					label: p.name,
					checked: p.id === project?.id,
					onSelect: () => onBrand(p.id),
				})),
				{ label: NEW_BRAND, icon: PlusSignIcon, divider: true, onSelect: onNewBrand },
				...(project ? [{ label: "Brand settings", icon: Settings01Icon, onSelect: () => onPage("settings") }] : []),
			]}
			accountItems={[
				{
					label: "Appearance",
					icon: PaintBoardIcon,
					submenu: THEMES.map(([mode, icon]) => ({
						label: mode,
						icon,
						checked: mode === theme,
						onSelect: () => {
							saveTheme(mode);
							setTheme(mode);
						},
					})),
				},
				...(project
					? [
							...(runtime.cloud
								? []
								: [{ label: "Connect your AI agent", icon: Plug01Icon, onSelect: () => onPage("settings") }]),
							{ label: "Settings", icon: Settings01Icon, onSelect: () => onPage("settings") },
						]
					: []),
				...runtime.account.links.map(({ href, ...item }) => ({
					...item,
					onSelect: () => window.location.assign(href),
				})),
			]}
			commands={project ? COMMANDS : []}
			typedCommand={{
				group: "Questions",
				label: (text) => `Track “${text}” as a question`,
				done: (text) => `Tracking “${text}”`,
			}}
			onCommand={onCommand}
			onNavigate={navigate}
		>
			{children}
		</AppShell>
	);
}
