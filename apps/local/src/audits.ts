import {
	type AuditArea,
	type AuditExtension,
	type AuditResult,
	areasOf,
	type FetchPage,
	type Finding,
	runAudit,
	sameSite,
	toDomain,
} from "@openaeo/engine";
import { type Log, logError } from "./log";
import { createSerial } from "./serial";
import type { Store, StoredAudit } from "./store/types";

export type AuditErrorCode = "already_running" | "no_url" | "bad_url" | "not_found";

export class AuditError extends Error {
	readonly code: AuditErrorCode;

	constructor(code: AuditErrorCode, message: string) {
		super(message);
		this.name = "AuditError";
		this.code = code;
	}
}

export function toOrigin(input: string): string | null {
	const value = input.trim();
	if (!value) return null;
	try {
		const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		if (!url.hostname.includes(".") && !url.hostname.includes(":") && url.hostname !== "localhost") return null;
		return url.origin;
	} catch {
		return null;
	}
}

async function citedOn(store: Store, projectId: string, origin: string): Promise<string[]> {
	const run = (await store.runs.list(projectId, 10)).find((entry) => entry.status !== "running");
	const site = toDomain(origin);
	if (!run || !site) return [];
	const urls = new Set<string>();
	for (const answer of await store.answers.listByRun(run.id))
		for (const link of [...answer.citations, ...answer.sources]) if (sameSite(link.domain, site)) urls.add(link.url);
	return [...urls];
}

export function createAuditService(deps: {
	store: Store;
	get: FetchPage;
	probeCrawlers?: boolean;
	extra?: AuditExtension;
	maxPages?: number | ((projectId: string) => number | Promise<number>);
	deadlineMs?: number;
	areas?: (projectId: string) => AuditArea[] | Promise<AuditArea[]>;
	log?: Log;
}) {
	const { store } = deps;
	const log = deps.log ?? logError;
	const active = new Map<string, { controller: AbortController; done: Promise<StoredAudit> }>();
	const serial = createSerial();

	async function execute(created: StoredAudit, controller: AbortController): Promise<StoredAudit> {
		let finished: StoredAudit | null = null;
		try {
			const found = await runAudit({
				url: created.origin,
				cited: await citedOn(store, created.projectId, created.origin),
				get: deps.get,
				probeCrawlers: deps.probeCrawlers,
				extra: deps.extra,
				maxPages: typeof deps.maxPages === "function" ? await deps.maxPages(created.projectId) : deps.maxPages,
				deadlineMs: deps.deadlineMs,
				signal: controller.signal,
			});
			const areas = deps.areas ? await deps.areas(created.projectId) : null;
			const result: AuditResult = areas
				? {
						...found,
						areas,
						findings: found.findings.filter((finding) => areasOf(finding.checkId).some((area) => areas.includes(area))),
					}
				: found;
			finished = await store.audits.finish(
				created.id,
				controller.signal.aborted ? "interrupted" : "done",
				controller.signal.aborted ? null : result,
			);
		} catch (error) {
			if (!controller.signal.aborted) log(`audit ${created.id}`, error);
			try {
				finished = await store.audits.finish(created.id, "interrupted", null);
			} catch (finishError) {
				if (!controller.signal.aborted) log(`finishing audit ${created.id}`, finishError);
			}
		}
		active.delete(created.id);
		return finished ?? { ...created, status: "interrupted", finishedAt: Date.now() };
	}

	async function begin(projectId: string, url?: string): Promise<StoredAudit> {
		const project = await store.projects.get(projectId);
		if (!project) throw new AuditError("not_found", "That project does not exist.");
		const target = url?.trim() || project.domains[0];
		if (!target) throw new AuditError("no_url", "Add your website in Settings, or give an address to audit.");
		const origin = toOrigin(target);
		if (!origin) throw new AuditError("bad_url", `"${target.slice(0, 100)}" is not a web address OpenAEO can audit.`);
		if (await store.audits.active(projectId))
			throw new AuditError("already_running", "An audit is already in progress for this project.");
		const host = toDomain(origin) ?? "";
		const sites = project.domains.map((d) => toDomain(toOrigin(d) ?? "")).filter((d): d is string => Boolean(d));
		const own = sites.length === 0 || sites.some((site) => sameSite(host, site) || sameSite(site, host));
		const created = await store.audits.create(projectId, origin, own);
		const controller = new AbortController();
		active.set(created.id, { controller, done: execute(created, controller) });
		return created;
	}

	return {
		start(projectId: string, url?: string): Promise<StoredAudit> {
			return serial(projectId, () => begin(projectId, url));
		},
		cancel(auditId: string): void {
			active.get(auditId)?.controller.abort();
		},
		cancelAll(): void {
			for (const entry of active.values()) entry.controller.abort();
		},
		async wait(auditId: string): Promise<StoredAudit> {
			const entry = active.get(auditId);
			if (entry) return entry.done;
			const stored = await store.audits.get(auditId);
			if (!stored) throw new AuditError("not_found", "That audit does not exist.");
			return stored;
		},
	};
}

export type AuditService = ReturnType<typeof createAuditService>;

export function resultOf(audit: StoredAudit, findings: Finding[]): AuditResult {
	return {
		origin: audit.origin,
		startedAt: audit.startedAt,
		pages: audit.pages,
		findings,
		score: audit.score ?? 0,
		scores: audit.scores ?? { ai: audit.score ?? 0, search: audit.score ?? 0 },
		areas: audit.areas ?? undefined,
		skipped: [],
	};
}
