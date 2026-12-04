import type { FixView } from "./api-types";
import type { Store } from "./store/types";

const MAX_FIXES = 200;
const MAX_TEXT = 300;
const key = (projectId: string) => `fixes.${projectId}`;

export async function listFixes(store: Store, projectId: string): Promise<FixView[]> {
	try {
		const parsed: unknown = JSON.parse((await store.settings.get(key(projectId))) ?? "[]");
		if (!Array.isArray(parsed)) return [];
		return parsed
			.filter(
				(item): item is FixView =>
					item !== null &&
					typeof item === "object" &&
					typeof (item as FixView).id === "string" &&
					typeof (item as FixView).text === "string" &&
					Number.isFinite((item as FixView).at),
			)
			.map((item) => ({ id: item.id, at: item.at, text: item.text, step: item.step ?? null }))
			.sort((a, b) => b.at - a.at);
	} catch {
		return [];
	}
}

const save = (store: Store, projectId: string, fixes: FixView[]) =>
	store.settings.set(key(projectId), JSON.stringify(fixes.sort((a, b) => b.at - a.at).slice(0, MAX_FIXES)));

export async function logFix(
	store: Store,
	projectId: string,
	input: { text: string; at?: number; step?: string | null },
): Promise<FixView | null> {
	const text = input.text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
	if (!text) return null;
	const at = input.at !== undefined && Number.isFinite(input.at) ? Math.min(input.at, Date.now()) : Date.now();
	const fix: FixView = { id: crypto.randomUUID(), at, text, step: input.step ?? null };
	await save(store, projectId, [fix, ...(await listFixes(store, projectId))]);
	return fix;
}

export async function removeFix(store: Store, projectId: string, id: string): Promise<void> {
	await save(
		store,
		projectId,
		(await listFixes(store, projectId)).filter((fix) => fix.id !== id),
	);
}

export async function unlogStep(store: Store, projectId: string, step: string): Promise<void> {
	const fixes = await listFixes(store, projectId);
	const latest = fixes.find((fix) => fix.step === step);
	if (latest)
		await save(
			store,
			projectId,
			fixes.filter((fix) => fix !== latest),
		);
}

export const forgetFixes = (store: Store, projectId: string) => store.settings.remove(key(projectId));
