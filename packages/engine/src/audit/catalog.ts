export type AuditArea = "ai" | "search";
export const AUDIT_AREAS: AuditArea[] = ["ai", "search"];

export type CheckEntry = { areas: AuditArea[]; site?: boolean };

const AI: AuditArea[] = ["ai"];
const BOTH: AuditArea[] = ["ai", "search"];

export const CHECKS: Record<string, CheckEntry> = {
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
	"search-bot-blocked": { areas: BOTH, site: true },
	"not-https": { areas: BOTH, site: true },
	"sitemap-missing": { areas: BOTH, site: true },
	noindex: { areas: BOTH },
	"sitemap-same-dates": { areas: BOTH, site: true },
	"cited-page-missing": { areas: AI },
	"pricing-without-prices": { areas: AI },
};

export function addChecks(entries: Record<string, CheckEntry>): void {
	for (const [id, entry] of Object.entries(entries)) if (!(id in CHECKS)) CHECKS[id] = entry;
}

export const areasOf = (checkId: string): AuditArea[] => CHECKS[checkId]?.areas ?? AI;
export const isSiteCheck = (checkId: string): boolean => CHECKS[checkId]?.site === true;
export const inArea = (checkId: string, area: AuditArea): boolean => areasOf(checkId).includes(area);
