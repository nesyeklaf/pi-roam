// References and the workspace's state on the page: how their mentions show in a message, what a press on one opens, and
// the workspace's group in the `@` list and in ⌘K (the files and terminals open in it, the uncommitted changes).

import type { FacetSelf, SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import {
	DescriptionIcon,
	NeurologyIcon,
	useAction,
	useMessages,
	usePageSlot,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { mentionType, type OpenAt, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import type { PageId } from "../browser/contract.ts";
import { BrowserPane } from "../browser/contract.web.ts";
import { pageName, pagesNow } from "../browser/pages-now.ts";
import { fileKey, openFiles } from "../editor/open-files.ts";
import { fileOfNote, vaultsNow } from "../knowledge/vaults-now.ts";
import { messages } from "../messages.ts";
import { failed } from "../terminal/marks.ts";
import { terminalsNow } from "../terminal/terminals-now.ts";
import { fileAt, fileRef, ShownNow } from "./attached.ts";
import { NoteMention, RefMention, type RefSubject, StateMention } from "./refs.ts";
import { formatRef, parseRef, type Ref, refLabel } from "./uri.ts";

type TerminalRef = Extract<Ref, { readonly kind: "terminal" }>;

/** The changes' address. */
export const CHANGES = formatRef({ kind: "changes" });

/** Registers both mentions' page side. */
export function contextMentionPages(self: FacetSelf): void {
	mentionType(self, StateMention, { title: messages.message("state"), icon: ViewColumn2Icon });
	const shown = {
		icon: DescriptionIcon,
		describe: () => messages.message("reference"),
		dragText: ({ uri }: RefSubject) => uri,
		open: ({ uri, at }: RefSubject): OpenAt | undefined => {
			const open = opening(uri, at);
			return open === undefined ? undefined : { kind: "side", show: open };
		},
	};
	mentionType(self, RefMention, { ...shown, title: messages.message("workspace"), source: ShownSource });
	mentionType(self, NoteMention, {
		...shown,
		title: messages.message("notes"),
		icon: NeurologyIcon,
		source: NotesSource,
	});
}

/** What opens address `uri` (its relative path at `location`) in a session's area; `undefined`: nothing shows it. */
export function opening(uri: string, location: Location | undefined): ((side: SessionSide) => void) | undefined {
	const ref = parseRef(uri);
	if (ref?.kind === "changes") return (side) => side.open(ChangesPaneToken, undefined);
	if (ref?.kind === "terminal") {
		// Read from an address: one that is no terminal of the session is said to be gone there.
		const terminal = ref.terminal as TerminalId;
		return (side) => {
			if (ref.part.kind !== "all") terminalsNow.reveal(terminal, commandAt(ref));
			side.open(TerminalsPane, terminal);
		};
	}
	if (ref?.kind === "browser") return (side) => side.open(BrowserPane, ref.page as PageId);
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
	if (ref?.kind === "terminal") return terminalLabel(ref) ?? refLabel(ref);
	if (ref?.kind === "browser") return pageLabel(ref);
	return (ref === undefined ? uri : refLabel(ref)) || changes;
}

/** The number of the command `ref` names, when the page knows its terminal. */
function commandAt({ terminal, part }: TerminalRef): number | undefined {
	if (part.kind === "command") return part.n;
	return terminalsNow
		.all()
		.get(terminal as TerminalId)
		?.commands.findLast(failed)?.n;
}

/** A terminal's name, or its command's text; `undefined` for one the page doesn't know. */
function terminalLabel(ref: TerminalRef): string | undefined {
	const now = terminalsNow.all().get(ref.terminal as TerminalId);
	if (now === undefined) return undefined;
	if (ref.part.kind === "all") return now.row.name || `Terminal ${now.row.number}`;
	const n = commandAt(ref);
	return now.commands
		.find((command) => command.n === n)
		?.text.split("\n")[0]
		?.slice(0, 60);
}

/** A web page's name with the part of it. */
function pageLabel(ref: Extract<Ref, { readonly kind: "browser" }>): string {
	const row = pagesNow.all().get(ref.page as PageId);
	const name = (row === undefined ? "" : pageName(row).slice(0, 50)) || refLabel({ ...ref, part: { kind: "page" } });
	return ref.part.kind === "page" ? name : `${name} · ${ref.part.kind === "element" ? refLabel(ref) : ref.part.kind}`;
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
		const all = shown?.refs ?? [];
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

/** How many notes of one vault the `@` list asks for. */
const NOTES_MAX = 20;

/** The `@` list's notes in a session whose workspace shows: those of its vaults, none kept from the agents. */
function NotesSource(props: SourceProps<RefSubject>) {
	const { session } = props.where;
	return session === undefined || !props.base ? <Nothing {...props} /> : <SessionNotes {...props} session={session} />;
}

function SessionNotes({ query, report, session, where }: SourceProps<RefSubject> & { readonly session: SessionId }) {
	const vaults = useSyncExternalStore(vaultsNow.subscribe, vaultsNow.all);
	const works = useConversationLocation(session, where.conversation);
	const location = works.kind === "ready" ? (works.chosen ?? undefined) : undefined;
	const { overlap } = useAction();
	useEffect(() => {
		let left = false;
		void overlap(async (ctx) => {
			const found = await Promise.all(
				(vaults ?? []).map(async (vault) => {
					const { hits } = await vault.read.search({ query, limit: NOTES_MAX }, ctx);
					return hits.flatMap(({ path, name, private: kept }, at) => {
						const file = fileOfNote(vault, path);
						const subject = kept ? undefined : fileRef(file.machine, file.path, location);
						// By the name as the other sources rank theirs; one found by its text alone comes after those.
						const score = rankLabel(query, name) || 1 / (at + 2);
						return subject === undefined ? [] : [{ key: subject.uri, subject, label: name, hint: path, score }];
					});
				}),
			);
			return found.flat();
		}).then((asked) => {
			if (left) return;
			// Vaults inside each other hold the same note.
			const items = asked.kind === "done" ? [...new Map(asked.value.map((item) => [item.key, item])).values()] : [];
			report({ query, items, done: true });
		});
		return () => {
			left = true;
		};
	}, [query, report, vaults, location, overlap]);
	return null;
}
