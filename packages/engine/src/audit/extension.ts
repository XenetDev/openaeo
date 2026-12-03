import type { CheckEntry } from "./catalog";
import type { Finding } from "./checks";
import type { Fetched } from "./fetch";
import type { PageModel } from "./page";
import type { Crawled } from "./search-checks";

export type AuditExtension = {
	checks: Record<string, CheckEntry>;
	site?: (input: { origin: string; robots: Fetched | null; sitemapFound: boolean }) => Finding[];
	page?: (page: PageModel, fetched: Fetched, inSitemap: boolean) => Finding[];
	across?: (input: {
		pages: Crawled[];
		statusOf: (url: string) => number | undefined;
		complete: boolean;
		sitemapFound: boolean;
	}) => Finding[];
};
