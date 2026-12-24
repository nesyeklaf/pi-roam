// The chat's pane: the session's main conversation as the coding app shows it, built of the same tokens (transcript,
// subagents' bar, who is here, composer), so the draft, the run and the read mark are the session's own in every mode.

import { Notice } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { SessionHere } from "@earendil-works/pi-roam/v1/web/coding";
import { SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import {
	AttachDrop,
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptDock,
	useMarkRead,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useCallback, useRef } from "react";
import { useRefLinks } from "../context/ref-links.ts";
import styles from "../core/workspace.module.css";
import { useWorkspace } from "../editor/workspace-context.ts";

/** A hold reading no member: what the reader may do there is all that is asked. */
const NO_READ = [] as const;

/** Session `session`'s main conversation `main` (`undefined` until it is known) with its composer. */
export const ChatPane = memo(function ChatPane({
	session,
	main,
	location,
}: {
	readonly session: SessionId;
	readonly main: ConversationKey | undefined;
	/** Where the conversation works: relative addresses in answers start there. */
	readonly location: Location | undefined;
}) {
	const own = useRef<SessionComposerHandle>(null);
	// The workspace's: other panes bring what is asked about them here.
	const composer = useWorkspace()?.composer ?? own;
	// Showing the session is being here, as in the coding app.
	useHeld(SessionPresence, { session }, NO_READ);
	const { onShown, error } = useMarkRead(session);
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), [composer]);
	const root = useRef<HTMLDivElement>(null);
	useRefLinks(root, useSessionSide(), location);
	const pickModel = useCallback(() => composer.current?.pickModel(), [composer]);
	return (
		<AttachDrop to={composer}>
			<div className={styles.chat} data-workspace-chat={session} ref={root}>
				{error === undefined ? null : (
					<Notice.Root semantic="warning">
						<Notice.Icon />
						<Notice.Title>{error}</Notice.Title>
					</Notice.Root>
				)}
				<Transcript
					conversation={main}
					onPickModel={writes ? pickModel : undefined}
					onQuote={writes ? quote : undefined}
					onShown={onShown}
					session={session}
				/>
				<TranscriptDock>
					{main === undefined || feed.kind === "loading" ? null : (
						<div className={styles.dockLine}>
							<SubagentsBar session={session} />
							<SessionHere session={session} />
						</div>
					)}
					{writes && main !== undefined ? (
						<SessionComposer conversation={main} key={main} ref={composer} session={session} />
					) : null}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
});
