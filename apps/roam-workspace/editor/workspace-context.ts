// What the workspace gives its own surfaces beyond a surface's props: the chat's composer, where the conversation works,
// and the ways to open a view and to go to the chat.

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { SessionComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, type RefObject, use } from "react";
import type { OpenHow, View } from "../core/layout.ts";

/** What the workspace around a surface offers (see the file's head). */
export type WorkspaceAround = {
	readonly composer: RefObject<SessionComposerHandle | null>;
	/** The session's project; the session itself where it is in none. */
	readonly project: WorkspaceId;
	readonly location: Location | undefined;
	readonly open: (view: View, how: OpenHow) => void;
	readonly toChat: () => void;
};

/** The workspace around a surface. */
export const WorkspaceContext = createContext<WorkspaceAround | undefined>(undefined);

/** The workspace around the calling surface; `undefined` outside one. */
export function useWorkspace(): WorkspaceAround | undefined {
	return use(WorkspaceContext);
}

/** How long an ask waits for the chat's field. */
const FIELD_MS = 10_000;

/**
 * Runs `insert` once the chat of `session` has its field: a chat still loading, or not in sight on a phone until now, has
 * none, and its composer drops what is inserted before without a word.
 */
export function insertOnceThere(session: SessionId, insert: () => void): void {
	const field = `[data-workspace-chat="${session}"] [data-composer-field] [contenteditable]`;
	const until = performance.now() + FIELD_MS;
	const look = () => {
		if (document.querySelector(field) !== null) insert();
		else if (performance.now() < until) requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
}
