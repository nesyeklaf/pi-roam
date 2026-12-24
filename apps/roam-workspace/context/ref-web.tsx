// References and the workspace's state on the page: how their mentions show in a message, what a press on one opens, and
// the workspace's group in the `@` list and in ⌘K (the files open in it, the uncommitted changes).

import type { FacetSelf, SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { DescriptionIcon, useMessages, usePageSlot, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { mentionType, type OpenAt, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useLayoutEffect } from "react";
import { fileKey, openFiles } from "../editor/open-files.ts";
import { messages } from "../messages.ts";
import { fileAt, ShownNow } from "./attached.ts";
import { RefMention, type RefSubject, StateMention } from "./refs.ts";
import { formatRef, parseRef, refLabel } from "./uri.ts";

/** The changes' address. */
export const CHANGES = formatRef({ kind: "changes" });

/** Registers both mentions' page side. */
export function contextMentionPages(self: FacetSelf): void {
	mentionType(self, StateMention, { title: messages.message("state"), icon: ViewColumn2Icon });
	mentionType(self, RefMention, {
		title: messages.message("workspace"),
		icon: DescriptionIcon,
		source: ShownSource,
		describe: () => messages.message("reference"),
		dragText: ({ uri }) => uri,
		open: ({ uri, at }): OpenAt | undefined => {
			const open = opening(uri, at);
			return open === undefined ? undefined : { kind: "side", show: open };
		},
	});
}

/** What opens address `uri` (its relative path at `location`) in a session's area; `undefined`: nothing shows it. */
export function opening(uri: string, location: Location | undefined): ((side: SessionSide) => void) | undefined {
	const ref = parseRef(uri);
	if (ref?.kind === "changes") return (side) => side.open(ChangesPaneToken, undefined);
	const file = fileAt(uri, location);
	if (file === undefined) return undefined;
	const lines = ref?.kind === "file" ? ref.lines : undefined;
	return (side) => {
		if (lines !== undefined)
			openFiles.reveal(
				fileKey(file),
				lines.from === lines.to ? { line: lines.from } : { line: lines.from, to: lines.to },
			);
		side.open(FilePane, file, { pending: true });
	};
}

/** The words for address `uri` in a chip; `changes` names all changes. */
export function labelOf(uri: string, changes: string): string {
	const ref = parseRef(uri);
	return (ref === undefined ? uri : refLabel(ref)) || changes;
}

/** The `@` list's workspace group in a session; nothing elsewhere. */
function ShownSource(props: SourceProps<RefSubject>) {
	const { session } = props.where;
	return session === undefined || !props.base ? (
		<Nothing {...props} />
	) : (
		<SessionSource {...props} session={session} />
	);
}

function Nothing({ query, report }: SourceProps<RefSubject>) {
	useLayoutEffect(() => report({ query, items: [], done: true }), [query, report]);
	return null;
}

function SessionSource({ query, report, session, where }: SourceProps<RefSubject> & { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const [shown] = usePageSlot(ShownNow, session);
	const works = useConversationLocation(session, where.conversation);
	const location = works.kind === "ready" ? (works.chosen ?? undefined) : undefined;
	const changes = t("changes");
	useLayoutEffect(() => {
		const all = shown?.files ?? [];
		const refs = location === undefined ? all : [...all, { uri: CHANGES, as: "live" as const, at: location }];
		const items = refs.flatMap((subject) => {
			const label = labelOf(subject.uri, changes);
			const score = rankLabel(query, label);
			return score === 0 ? [] : [{ key: subject.uri, subject, label, hint: subject.uri, score }];
		});
		report({ query, items, done: true });
	}, [query, report, shown, location, changes]);
	return null;
}
