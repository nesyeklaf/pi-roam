// The editor's commands on the file last in focus, and what the agents touch (`AgentFiles`) brought to the page: the
// editor and the explorer look at once, and with Follow Agent on the file comes in sight at the place it is about.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	CodeIcon,
	type Command,
	useCommand,
	useEvents,
	useHeld,
	usePageSlot,
	VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useSyncExternalStore } from "react";
import type { OpenHow, View } from "../core/layout.ts";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import { AgentFiles } from "./contract.ts";
import { editorView, Following, fileKey, isEdited, openFiles } from "./open-files.ts";

/** Save the file. */
export const SaveFile: Command = {
	id: workspacePlugin.id("save-file"),
	title: messages.message("saveFile"),
	icon: CheckIcon,
	keys: ["mod+s"],
};

/** Show or hide the file's changes since the last commit. */
export const CompareFile: Command = {
	id: workspacePlugin.id("compare-file"),
	title: messages.message("showChanges"),
	icon: CodeIcon,
};

/** Follow the agent through the files it reads and changes, or stop. */
export const FollowAgent: Command = {
	id: workspacePlugin.id("follow-agent"),
	title: messages.message("followAgent"),
	icon: VisibilityIcon,
};

/** Draws nothing: the commands and the agents' files while session `session`'s workspace shows. */
export function EditorCommands({
	session,
	open,
}: {
	readonly session: SessionId;
	readonly open: (view: View, how: OpenHow) => void;
}) {
	const save = useSyncExternalStore(openFiles.subscribe, () => openFiles.current?.buffer.save);
	const compare = useSyncExternalStore(openFiles.subscribe, () => openFiles.current?.buffer.compare);
	const [following, setFollowing] = usePageSlot(Following, session);
	useCommand(SaveFile, save);
	useCommand(CompareFile, compare);
	useCommand(FollowAgent, () => setFollowing(!following));
	const hold = useHeld(AgentFiles, { session }, []);
	const read = hold.kind === "ready" ? hold.held.can.read : undefined;
	useEvents(read?.touched, ({ value }) => {
		const { machine, path, how, line, near } = value;
		if (how === "changed") openFiles.touched({ machine, path });
		if (!following || !isEdited(path)) return;
		if (line !== undefined) openFiles.reveal(fileKey(value), { line });
		else if (near !== undefined) openFiles.reveal(fileKey(value), { near });
		open(editorView({ machine, path }), { focus: false, show: true, pending: true });
	});
	return null;
}
