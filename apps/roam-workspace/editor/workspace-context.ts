// What the workspace gives its own surfaces beyond a surface's props: the chat's composer, where the conversation works,
// and the ways to open a view and to go to the chat.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { SessionComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, type RefObject, use } from "react";
import type { OpenHow, View } from "../core/layout.ts";

/** What the workspace around a surface offers (see the file's head). */
export type WorkspaceAround = {
	readonly composer: RefObject<SessionComposerHandle | null>;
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
