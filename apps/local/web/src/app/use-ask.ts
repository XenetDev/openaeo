import type { ChatSummary } from "@api";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { Turn } from "../screens/ask";
import type { LiveStep } from "../screens/ask-progress";
import { messageOf } from "./use-workspace";

const placed = (steps: LiveStep[], step: LiveStep): LiveStep[] =>
	steps.some((other) => other.id === step.id)
		? steps.map((other) => (other.id === step.id ? step : other))
		: [...steps, step];

export function useAsk(projectId: string | null) {
	const [turns, setTurns] = useState<Turn[]>([]);
	const [chatId, setChatId] = useState<string | null>(null);
	const [chats, setChats] = useState<ChatSummary[]>([]);

	const loadChats = useCallback(() => {
		if (!projectId) return;
		api.chats(projectId).then(
			(result) => setChats(result.chats),
			() => {},
		);
	}, [projectId]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a conversation belongs to one brand, so it clears when it changes
	useEffect(() => {
		setTurns([]);
		setChatId(null);
		setChats([]);
		loadChats();
	}, [projectId]);

	const settle = (id: string, next: Partial<Turn>) =>
		setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, ...next, pending: false } : turn)));

	const ask = (id: string, question: string, engine: string) => {
		if (turns.some((turn) => turn.pending)) return;
		const kept = turns.filter((turn) => !turn.failed);
		if (kept[kept.length - 1]?.role === "user") kept.pop();
		const reply = crypto.randomUUID();
		setTurns([
			...kept,
			{ id: crypto.randomUUID(), role: "user", text: question },
			{ id: reply, role: "assistant", text: "", engine, pending: true, steps: [] },
		]);
		const asked = Date.now();
		api
			.ask(id, { question, engine: engine || undefined, chat: chatId ?? undefined }, (step, done) =>
				setTurns((now) =>
					now.map((turn) =>
						turn.id === reply ? { ...turn, steps: placed(turn.steps ?? [], { ...step, done }) } : turn,
					),
				),
			)
			.then(
				(result) => {
					settle(reply, {
						text: result.text,
						engine: result.engine,
						actions: result.actions,
						steps: result.steps,
						calls: result.calls,
						took: Math.round((Date.now() - asked) / 100) / 10,
					});
					if (result.chat) setChatId(result.chat);
					loadChats();
				},
				(caught) => settle(reply, { text: messageOf(caught), failed: true, steps: [] }),
			);
	};

	const say = useCallback((text: string, actions?: Turn["actions"]) => {
		setTurns((now) => [
			...now,
			{
				id: crypto.randomUUID(),
				role: "assistant",
				text,
				engine: [...now].reverse().find((turn) => turn.role === "assistant")?.engine ?? "",
				actions,
				note: true,
			},
		]);
	}, []);

	const clear = useCallback(() => {
		setTurns([]);
		setChatId(null);
	}, []);

	const open = async (chat: string) => {
		if (!projectId) return;
		const view = await api.chat(projectId, chat);
		setTurns(view.turns);
		setChatId(view.id);
	};

	const remove = async (chat: string) => {
		if (!projectId) return;
		await api.removeChat(projectId, chat);
		setChats((now) => now.filter((item) => item.id !== chat));
		if (chat === chatId) clear();
	};

	return { turns, chats, chatId, ask, say, clear, open, remove };
}
