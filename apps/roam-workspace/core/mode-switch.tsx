// The mode switch in the window's title bar, on every page that shows a session: Chat (the coding app), Workspace and
// Review (this plugin's app), each a link to the same session, so switching is a history step and Back returns. The
// commands of the same names sit here too. A page hold: it is mounted for the page's life and draws nothing elsewhere.

import { ButtonLink } from "@earendil-works/elanor-react";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ChatBubbleIcon,
	type Command,
	type Target,
	useCommand,
	useLinks,
	useLocate,
	useMessages,
	useNarrowViewport,
	ViewAgendaIcon,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import type { ComponentType } from "react";
import { type Mode, WorkspaceApp } from "../contract.ts";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import { pieceOfMode } from "./route.ts";
import styles from "./workspace.module.css";

/** Switch to Chat Mode: the session in the coding app. */
export const OpenChat: Command = {
	id: workspacePlugin.id("open-chat"),
	title: messages.message("openChat"),
	icon: ChatBubbleIcon,
};

/** Switch to Workspace Mode. */
export const OpenWorkspace: Command = {
	id: workspacePlugin.id("open-workspace"),
	title: messages.message("openWorkspace"),
	icon: ViewColumn2Icon,
};

/** Switch to Review Mode. */
export const OpenReview: Command = {
	id: workspacePlugin.id("open-review"),
	title: messages.message("openReview"),
	icon: ViewAgendaIcon,
};

/** The switch, while the page shows a session (see the file's head). */
export function ModeSwitch() {
	const route = useRoute();
	const target = route.kind === "target" || route.kind === "at" ? route.target : undefined;
	return target?.kind === "workspace" ? <AtWorkspace key={target.workspace} target={target} /> : null;
}

/** The switch where workspace `target` is a session the reader is let in to. */
function AtWorkspace({ target }: { readonly target: Extract<Target, { readonly kind: "workspace" }> }) {
	const located = useLocate(target);
	const kind = located.kind === "ready" ? located.path.at(-1)?.kind : undefined;
	return kind === SessionWorkspace.name ? <Switch target={target} /> : null;
}

function Switch({ target }: { readonly target: Target }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const route = useRoute();
	const ours =
		(route.kind === "target" || route.kind === "at") && route.face.kind === "app" && route.face.app === WorkspaceApp;
	const shown: Mode | "chat" = !ours ? "chat" : route.piece[0] === "review" ? "review" : "workspace";
	const to = {
		chat: { kind: "app", app: CodingApp },
		workspace: { kind: "app", app: WorkspaceApp, piece: pieceOfMode("workspace") },
		review: { kind: "app", app: WorkspaceApp, piece: pieceOfMode("review") },
	} as const;
	useCommand(OpenChat, shown === "chat" ? undefined : () => links.open(target, to.chat));
	useCommand(OpenWorkspace, shown === "workspace" ? undefined : () => links.open(target, to.workspace));
	useCommand(OpenReview, shown === "review" ? undefined : () => links.open(target, to.review));
	return (
		<TitleBarItem id={workspacePlugin.id("modes")}>
			<nav aria-label={t("modes")} className={styles.modes} data-workspace-modes={shown}>
				<ModeLink
					href={links.href(target, to.chat)}
					icon={ChatBubbleIcon}
					mode="chat"
					shown={shown}
					title={t("modeChat")}
				/>
				<ModeLink
					href={links.href(target, to.workspace)}
					icon={ViewColumn2Icon}
					mode="workspace"
					shown={shown}
					title={t("modeWorkspace")}
				/>
				<ModeLink
					href={links.href(target, to.review)}
					icon={ViewAgendaIcon}
					mode="review"
					shown={shown}
					title={t("modeReview")}
				/>
			</nav>
		</TitleBarItem>
	);
}

function ModeLink({
	mode,
	shown,
	href,
	icon: Icon,
	title,
}: {
	readonly mode: Mode | "chat";
	readonly shown: Mode | "chat";
	readonly href: string;
	readonly icon: ComponentType;
	readonly title: string;
}) {
	// A phone's bar has room for the icons alone; the name is read aloud and shows as the tooltip.
	const narrow = useNarrowViewport();
	return (
		<ButtonLink
			aria-current={mode === shown ? "page" : undefined}
			aria-label={title}
			className={styles.mode}
			data-workspace-mode={mode}
			density="compact"
			hierarchy="tertiary"
			href={href}
			title={narrow ? title : undefined}
		>
			{narrow ? <Icon /> : title}
		</ButtonLink>
	);
}
