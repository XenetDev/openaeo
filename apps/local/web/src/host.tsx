import type { PageId, ProjectView } from "@api";
import type { IconSvgElement } from "@hugeicons/react";
import type { ReactNode } from "react";

export type HostNav = { open: (tab: string) => void };
export type HostTab = { id: string; label: string; render: (nav: HostNav) => ReactNode };

export const HOST_TABS: HostTab[] = [];

export const openingTab = (): string | null => null;

export const HOST_POSTS: ((project: ProjectView) => ReactNode) | null = null;

export type HostPage = {
	id: string;
	label: string;
	icon: IconSvgElement;
	render: (project: ProjectView) => ReactNode;
};
export type HostGroup = { label: string; pages: HostPage[] };

/** Pages of the host's own, listed under their own heading in the sidebar. */
export const HOST_GROUP: (() => HostGroup | null) | null = null;

/** Groups for the findings of a host's own audit checks. */
export const HOST_AUDIT_GROUPS: { id: string; name: string; checks: string[] }[] = [];

/** A card for the bottom of the sidebar, e.g. what is left of a plan. */
export const HOST_SIDE: (() => ReactNode) | null = null;

export const HOST_LOADING: Partial<Record<PageId, (brand: string) => ReactNode>> = {};

/** Extra places Aeo can open, e.g. a settings tab. `open` returns the page to show. */
export const HOST_PLACES: { id: string; label: string }[] = [];
export const openPlace = (place: string): string => place.split(":")[0] ?? place;
