import type {
	AskAnswer,
	AskEvent,
	AskStep,
	ChatSummary,
	ChatTurn,
	ChatView,
	CompetitorIdea,
	Ok,
	Suggestions,
} from "../../api-types";
import { askContext, buildAskPrompt, splitActions } from "../../ask";
import { askTools, createPageReader, linksIn, runAsk } from "../../ask-agent";
import { projectCompetitorContext } from "../../competitor-ideas";
import { placeOf } from "../../location";
import { buildPlan } from "../../plan";
import { fallbackPrompts, projectSuggestContext } from "../../suggest";
import type { ApiDeps } from "../api";
import { HttpError, json, lines, notFound, read, requireProject } from "../http";
import { type Route, route } from "../router";
import { AskSchema, CompetitorIdeasSchema } from "../schemas";

const LOCAL_SCHEDULES = ["off", "daily", "weekly"];
const SAVED_TURNS = 60;
const LISTED_CHATS = 30;
const readPage = createPageReader();
const titleOf = (question: string) => {
	const flat = question.replace(/\s+/g, " ").trim();
	return flat.length > 70 ? `${flat.slice(0, 70).trimEnd()}…` : flat;
};

export function assistRoutes(deps: ApiDeps): Route[] {
	const { store } = deps;
	const describe = async (domain: string | undefined) =>
		domain && deps.describeSite ? await deps.describeSite(domain).catch(() => null) : null;
	const chatOf = async (projectId: string, id: string) => {
		const chat = await store.chats.get(id);
		return chat && chat.projectId === projectId ? chat : null;
	};
	const loadedLabel = async (projectId: string) => {
		const run = (await store.runs.list(projectId, 10)).find((item) => item.status !== "running");
		const audit = await store.audits.latest(projectId);
		const pages = audit?.status === "done" ? audit.pages.length : 0;
		const parts = [
			run ? `your latest run of ${run.completed} ${run.completed === 1 ? "answer" : "answers"}` : null,
			pages ? `the audit of ${pages} ${pages === 1 ? "page" : "pages"}` : null,
		].filter(Boolean);
		return parts.length ? `Loaded ${parts.join(" and ")}` : "No run or audit yet, loaded your setup";
	};

	return [
		route("POST", "/api/competitor-ideas", async ({ request }) => {
			const input = await read(request, CompetitorIdeasSchema);
			if (!deps.competitorIdeas) return json<{ competitors: CompetitorIdea[] }>({ competitors: [] });
			const competitors = await deps.competitorIdeas({
				brand: input.name,
				domains: input.domain ? [input.domain] : [],
				about: await describe(input.domain),
				questions: [],
				answers: [],
				existing: [],
				location: placeOf({ location: input.location ?? "", country: input.country ?? "" }),
			});
			return json<{ competitors: CompetitorIdea[] }>({ competitors });
		}),
		route("POST", "/api/projects/:id/competitor-ideas", async ({ params }) => {
			const project = await requireProject(store, params.id as string);
			if (!deps.competitorIdeas) return json<{ competitors: CompetitorIdea[] }>({ competitors: [] });
			const competitors = await deps.competitorIdeas(
				await projectCompetitorContext(store, project, await describe(project.domains[0])),
			);
			return json<{ competitors: CompetitorIdea[] }>({ competitors });
		}),
		route("POST", "/api/projects/:id/suggestions", async ({ params }) => {
			const project = await requireProject(store, params.id as string);
			const context = await projectSuggestContext(
				store,
				project,
				deps.suggest ? await describe(project.domains[0]) : null,
			);
			return json<Suggestions>(
				deps.suggest ? await deps.suggest(context) : { prompts: fallbackPrompts(context), fallback: true },
			);
		}),
		route("POST", "/api/projects/:id/ask", async ({ request, params }) => {
			const project = await requireProject(store, params.id as string);
			const input = await read(request, AskSchema);
			const provider = (await deps.askProvider?.(input.engine)) ?? null;
			if (!provider) throw new HttpError(503, "No AI engine is ready to answer. Connect one in Settings.");
			const context = await askContext(store, project);
			const facts = (await deps.assistant?.facts?.(project).catch(() => [])) ?? [];
			const plan = await buildPlan(store, project.id);
			const options = {
				guide: deps.assistant?.guide,
				places: deps.assistant?.places,
				schedules: deps.assistant?.schedules ?? LOCAL_SCHEDULES,
				steps: plan.steps.filter((step) => !step.done).map((step) => ({ id: step.id, title: step.title })),
			};
			const data = { ...context, facts: [...facts, ...context.facts] };
			if (!input.stream) {
				try {
					const answer = await provider.ask(buildAskPrompt(data, input.history, input.question, options), {
						timeoutMs: 180_000,
					});
					return json<AskAnswer>({ ...splitActions(answer.text, options), engine: provider.id });
				} catch (error) {
					throw new HttpError(
						502,
						error instanceof Error && error.message
							? `The engine could not answer: ${error.message}`
							: "The engine could not answer. Try again.",
					);
				}
			}
			const stored = input.chat ? await chatOf(project.id, input.chat) : null;
			const earlier = stored?.turns ?? [];
			const history = earlier.map((turn) => ({ role: turn.role, text: turn.text }));
			const loaded: AskStep = { id: "0", label: await loadedLabel(project.id) };
			const started = Date.now();
			return lines<AskEvent>(
				async (send) => {
					send({ type: "step", step: loaded, done: true });
					const result = await runAsk({
						provider,
						tools: askTools(store, project, deps.readPage ?? readPage),
						prompt: (found, last) => buildAskPrompt(data, history, input.question, options, { found, last }),
						onStep: (step, done) => send({ type: "step", step, done }),
						first: linksIn(input.question),
					});
					const reply = splitActions(result.text, options);
					const steps = [loaded, ...result.steps];
					const asked: ChatTurn = { id: crypto.randomUUID(), role: "user", text: input.question };
					const answered: ChatTurn = {
						id: crypto.randomUUID(),
						role: "assistant",
						text: reply.text,
						engine: provider.id,
						actions: reply.actions,
						steps,
						calls: result.calls,
						took: Math.round((Date.now() - started) / 100) / 10,
					};
					const chat = await store.chats.save({
						id: stored?.id ?? crypto.randomUUID(),
						projectId: project.id,
						title: stored?.title ?? titleOf(input.question),
						turns: [...earlier, asked, answered].slice(-SAVED_TURNS),
					});
					send({
						type: "reply",
						reply: { ...reply, engine: provider.id, steps, calls: result.calls, chat: chat.id },
					});
				},
				(error) => ({
					type: "error",
					message:
						error instanceof Error && error.message
							? `The engine could not answer: ${error.message}`
							: "The engine could not answer. Try again.",
				}),
			);
		}),
		route("GET", "/api/projects/:id/chats", async ({ params }) => {
			const project = await requireProject(store, params.id as string);
			const chats = await store.chats.list(project.id, LISTED_CHATS);
			return json<{ chats: ChatSummary[] }>({
				chats: chats.map((chat) => ({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt })),
			});
		}),
		route("GET", "/api/projects/:id/chats/:chat", async ({ params }) => {
			const project = await requireProject(store, params.id as string);
			const chat = await chatOf(project.id, params.chat as string);
			if (!chat) throw notFound("That chat");
			return json<ChatView>({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt, turns: chat.turns });
		}),
		route("DELETE", "/api/projects/:id/chats/:chat", async ({ params }) => {
			const project = await requireProject(store, params.id as string);
			const chat = await chatOf(project.id, params.chat as string);
			if (chat) await store.chats.remove(chat.id);
			return json<Ok>({ ok: true });
		}),
	];
}
