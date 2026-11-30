import type { PageId } from "@api";

export type Sidebar = { folded: boolean; opened: boolean };

export const SIDEBAR: Sidebar = { folded: false, opened: false };

const ROOMY = new Set<PageId>(["runs"]);

export const wantsRoom = (page: PageId | null): boolean => page !== null && ROOMY.has(page);

export const isCollapsed = (sidebar: Sidebar, roomy: boolean): boolean => (roomy ? !sidebar.opened : sidebar.folded);

export const withCollapsed = (sidebar: Sidebar, roomy: boolean, collapsed: boolean): Sidebar =>
	roomy ? { ...sidebar, opened: !collapsed } : { ...sidebar, folded: collapsed };

export const afterVisit = (sidebar: Sidebar): Sidebar => ({ ...sidebar, opened: false });
