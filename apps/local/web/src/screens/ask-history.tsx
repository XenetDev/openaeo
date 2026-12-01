import type { ChatSummary } from "@api";
import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { createPortal } from "react-dom";
import { Icon } from "@/components/app-shell";
import { CommandMenu } from "@/components/ui/command-menu-clean";

type Props = {
	host: Element;
	chats: ChatSummary[];
	current: string | null;
	onOpen: (id: string) => void;
	onAsk: (question: string) => void;
	onClose: () => void;
};

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function AskHistory({ host, chats, current, onOpen, onAsk, onClose }: Props) {
	return createPortal(
		<div
			className="ui-as-cmd"
			role="dialog"
			aria-modal="true"
			aria-label="Chat history"
			onPointerDown={(event) => event.target === event.currentTarget && onClose()}
		>
			<CommandMenu
				className="oa-history"
				autoFocus
				placeholder="Search your chats…"
				groups={[
					{
						id: "chats",
						label: "Past chats",
						commands: chats.map((chat) => ({
							id: chat.id,
							label: chat.title,
							hint: chat.id === current ? "Open now" : day(chat.updatedAt),
							icon: <Icon icon={BubbleChatIcon} size={16} />,
						})),
					},
				]}
				typed={{
					group: "Ask Aeo",
					label: (text) => `Ask Aeo “${text}”`,
					done: (text) => `Asked Aeo “${text}”`,
				}}
				onClose={onClose}
				onRun={(id, text) => {
					onClose();
					if (id !== "ask") onOpen(id);
					else if (text?.trim()) onAsk(text.trim());
				}}
			/>
		</div>,
		host,
	);
}
