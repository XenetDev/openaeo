export type AuditArea = "ai" | "search";
export const AUDIT_AREAS: AuditArea[] = ["ai", "search"];

type Entry = { areas: AuditArea[]; site?: boolean };

const AI: AuditArea[] = ["ai"];
const SEARCH: AuditArea[] = ["search"];
const BOTH: AuditArea[] = ["ai", "search"];

export const CHECKS: Record<string, Entry> = {
	"site-unreachable": { areas: BOTH, site: true },
	"robots-error": { areas: BOTH, site: true },
	"robots-missing": { areas: BOTH, site: true },
	"crawler-blocked": { areas: AI, site: true },
	"crawler-partly-blocked": { areas: AI, site: true },
	"crawler-firewall": { areas: AI, site: true },
	"llms-txt-missing": { areas: AI, site: true },
	"js-only-content": { areas: BOTH },
	"missing-title-or-description": { areas: BOTH },
	"invalid-structured-data": { areas: BOTH },
	"no-structured-data": { areas: AI },
	"no-organization-schema": { areas: AI },
	"no-h1": { areas: BOTH },
	"no-direct-answer": { areas: AI },
	"no-question-headings": { areas: AI },
	"faq-without-schema": { areas: AI },
	"no-author": { areas: AI },
	"no-date": { areas: AI },
	"stale-content": { areas: AI },
	"no-outbound-citations": { areas: AI },
	"search-bot-blocked": { areas: SEARCH, site: true },
	"not-https": { areas: SEARCH, site: true },
	"sitemap-missing": { areas: SEARCH, site: true },
	"sitemap-not-in-robots": { areas: SEARCH, site: true },
	noindex: { areas: SEARCH },
	"canonical-mismatch": { areas: SEARCH },
	"no-canonical": { areas: SEARCH },
	"title-length": { areas: SEARCH },
	"description-length": { areas: SEARCH },
	"multiple-h1": { areas: SEARCH },
	"images-missing-alt": { areas: SEARCH },
	"no-lang": { areas: SEARCH },
	"no-viewport": { areas: SEARCH },
	"no-open-graph": { areas: SEARCH },
	"mixed-content": { areas: SEARCH },
	"thin-content": { areas: SEARCH },
	"hreflang-no-self": { areas: SEARCH },
	"redirect-chain": { areas: SEARCH },
	"duplicate-title": { areas: SEARCH },
	"duplicate-description": { areas: SEARCH },
	"broken-internal-link": { areas: SEARCH },
	"sitemap-broken-page": { areas: SEARCH },
	"page-server-error": { areas: SEARCH },
	"orphan-page": { areas: SEARCH },
};

export const areasOf = (checkId: string): AuditArea[] => CHECKS[checkId]?.areas ?? AI;
export const isSiteCheck = (checkId: string): boolean => CHECKS[checkId]?.site === true;
export const inArea = (checkId: string, area: AuditArea): boolean => areasOf(checkId).includes(area);
