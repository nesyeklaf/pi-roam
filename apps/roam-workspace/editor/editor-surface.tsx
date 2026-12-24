// The editor's pane: one file, open for editing. It keeps the buffer and the disk in step (`FileBuffer.disk`), saves
// against what the text started from, and shows what the person has to settle: a conflict, a deleted file, a refusal.

import { unifiedMergeView } from "@codemirror/merge";
import { Button, IconButton, Notice, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	Menu,
	MoreHorizIcon,
	NotAvailable,
	slotOf,
	useAction,
	useHeld,
	useHost,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AttachedRefs, withRef } from "../context/attached.ts";
import { secretPath } from "../context/secrets.ts";
import { refPath } from "../context/uri.ts";
import type { SurfaceProps } from "../contract.web.ts";
import { SURFACE } from "../core/presets.ts";
import { messages } from "../messages.ts";
import { ASKS, type Ask, askedAbout } from "./ask.ts";
import { FileBuffer } from "./buffer.ts";
import { CodeMirror } from "./code-mirror.tsx";
import { OpenFile } from "./contract.ts";
import styles from "./editor.module.css";
import { editorView, type FileAt, FileMemory, Following, fileKey, fileOf, openFiles } from "./open-files.ts";
import { COMPARISON, editorSetup } from "./setup.ts";
import { useWorkspace } from "./workspace-context.ts";

const READ = ["disk", "writable"] as const;

/** The editor's surface: the file its piece names, or where to start. */
export function EditorSurface({ session, piece }: SurfaceProps) {
	const { t } = useMessages(messages);
	const file = useMemo(() => fileOf({ surface: SURFACE.editor, tabs: "each", piece }), [piece]);
	if (piece.length === 0)
		return (
			<div className={styles.empty} data-workspace-edge="">
				<Text>{t("editorEmpty")}</Text>
			</div>
		);
	return file === undefined ? <NotAvailable /> : <OpenedFile file={file} key={fileKey(file)} session={session} />;
}

function OpenedFile({ file, session }: { readonly file: FileAt; readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const params = useMemo(() => ({ workspace: session, ...file }), [session, file]);
	const hold = useHeld(OpenFile, params, READ);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("editorNoAccess")} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <HeldFile file={file} held={hold.held} session={session} />;
	}
}

type HeldOpenFile = Held<typeof OpenFile, typeof READ>;

function HeldFile({
	file,
	held,
	session,
}: {
	readonly file: FileAt;
	readonly held: HeldOpenFile;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const key = fileKey(file);
	const { disk, writable } = held.data;
	const calls = held.plain;
	const { overlap, error } = useAction(held);
	const buffer = useSyncExternalStore(openFiles.subscribe, () => openFiles.get(key));
	const [saving, setSaving] = useState(false);
	const drafted = useMemoryOf(file, buffer);
	const around = useWorkspace();
	// The buffer follows the disk; not during a save, whose own change of the disk its answer accounts for.
	useEffect(() => {
		if (drafted.kind === "loading" || saving) return;
		let left = false;
		const now = openFiles.get(key);
		if (disk.kind === "gone") {
			if (now !== undefined) now.disk(null, null);
			else if (drafted.draft !== undefined)
				openFiles.add(key, new FileBuffer("", null, editorSetup(file.path), drafted.draft));
		}
		if (disk.kind !== "text") return;
		if (now !== undefined && now.hash === disk.hash && now.read().trouble.kind === "none") return;
		void overlap((ctx) => calls.read({}, ctx)).then((read) => {
			if (left || read.kind !== "done" || read.value === null) return;
			const { text, hash } = read.value;
			const there = openFiles.get(key);
			if (there !== undefined) return there.disk(text, hash);
			const made = new FileBuffer(text, hash, editorSetup(file.path), drafted.draft);
			made.restore(drafted.caret, drafted.top);
			openFiles.add(key, made);
		});
		return () => {
			left = true;
		};
	}, [disk, saving, drafted, key, file, calls, overlap]);
	const save = useCallback(() => {
		const now = openFiles.get(key);
		if (now === undefined || !writable || now.read().trouble.kind === "conflict") return;
		// The bar says the file is gone and that a save writes it again.
		if (now.read().trouble.kind === "gone") now.keepMine();
		if (!now.read().dirty) return;
		const text = now.text();
		setSaving(true);
		void overlap((ctx) => calls.save({ text, base: now.hash }, ctx)).then(async (result) => {
			if (result.kind === "done" && result.value.kind === "saved") {
				now.saved(text, result.value.hash);
				openFiles.touched(file);
			} else if (result.kind === "done") {
				// The disk holds something else: brought in before the person is asked, as any other change of it.
				const read = await overlap((ctx) => calls.read({}, ctx));
				if (read.kind === "done") now.disk(read.value?.text ?? null, read.value?.hash ?? null);
			}
			setSaving(false);
		});
	}, [key, file, writable, calls, overlap]);
	// An agent's tool or the person's own save touched it: the disk is read now, not at the watcher's next round.
	useEffect(
		() =>
			openFiles.onTouched((touched) => {
				if (fileKey(touched) === key) void overlap((ctx) => calls.refresh({}, ctx));
			}),
		[key, calls, overlap],
	);
	const committed = useCallback(async () => {
		const read = await overlap((ctx) => calls.committed({}, ctx));
		return read.kind === "done" ? read.value?.text : undefined;
	}, [calls, overlap]);
	if (buffer === undefined) {
		if (disk.kind === "gone") return <ErrorLine text={t("fileGone")} />;
		if (disk.kind === "failed") return <ErrorLine text={disk.details} />;
		if (disk.kind === "text") return <Text>{error ?? t("loading")}</Text>;
		return (
			<div className={styles.empty}>
				<Text>{t("notEdited")}</Text>
				<Button
					hierarchy="secondary"
					onClick={() => around?.open({ ...editorView(file), surface: FilePane.part }, { focus: true })}
				>
					{t("openViewer")}
				</Button>
			</div>
		);
	}
	return (
		<Editing
			buffer={buffer}
			committed={committed}
			error={error}
			file={file}
			save={save}
			saving={saving}
			session={session}
			writable={writable}
		/>
	);
}

type Drafted =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly caret: number;
			readonly top: number;
			readonly draft: { readonly base: string; readonly hash: string | null; readonly text: string } | undefined;
	  };

const LOADING: Drafted = { kind: "loading" };

/** Text longer than this isn't kept in the browser, whose room is small: leaving the page asks then. */
const KEPT_MAX = 500_000;

/**
 * What the browser kept of `file` as this visit began, and keeps it up to date from `buffer`: the place, and unsaved text.
 * A file of secrets keeps no text, nor does a very long one: closing the page with either unsaved asks first.
 */
function useMemoryOf(file: FileAt, buffer: FileBuffer | undefined): Drafted {
	const key = fileKey(file);
	const [memory, setMemory] = usePageSlot(FileMemory, key);
	const slot = slotOf(useHost(), FileMemory, key);
	const ready = useSyncExternalStore(slot.subscribe, slot.ready);
	const [first, setFirst] = useState<Drafted>(LOADING);
	if (ready && first.kind === "loading")
		setFirst({ kind: "ready", caret: memory.caret, top: memory.top, draft: memory.draft ?? undefined });
	useEffect(() => {
		if (buffer === undefined) return;
		const secret = secretPath(file.path) !== undefined;
		const kept = () => {
			const draft = buffer.draft();
			if (draft === undefined) return { fits: true, draft: null };
			const fits = !secret && draft.base.length + draft.text.length <= KEPT_MAX;
			return { fits, draft: fits ? draft : null };
		};
		const keep = () => {
			clearTimeout(timer);
			timer = undefined;
			setMemory({ caret: buffer.state.selection.main.head, top: buffer.top, draft: kept().draft });
		};
		let timer: ReturnType<typeof setTimeout> | undefined;
		const stop = buffer.subscribe(() => {
			timer ??= setTimeout(keep, 400);
		});
		const leaving = (event: BeforeUnloadEvent) => {
			keep();
			if (!kept().fits) event.preventDefault();
		};
		window.addEventListener("beforeunload", leaving);
		window.addEventListener("pagehide", keep);
		return () => {
			stop();
			window.removeEventListener("beforeunload", leaving);
			window.removeEventListener("pagehide", keep);
			keep();
		};
	}, [buffer, file, setMemory]);
	return first;
}

/** What the editor compares its text with. */
type Comparing = "none" | "commit" | "disk";

function Editing({
	file,
	buffer,
	session,
	writable,
	saving,
	error,
	save,
	committed,
}: {
	readonly file: FileAt;
	readonly buffer: FileBuffer;
	readonly session: SessionId;
	readonly writable: boolean;
	readonly saving: boolean;
	readonly error: string | undefined;
	readonly save: () => void;
	readonly committed: () => Promise<string | undefined>;
}) {
	const { t } = useMessages(messages);
	const shown = useSyncExternalStore(buffer.subscribe, buffer.read);
	const [following, setFollowing] = usePageSlot(Following, session);
	const [said, setSaid] = useState<string>();
	const [comparing, setComparing] = useState<Comparing>("none");
	const { trouble } = shown;
	const location = useWorkspace()?.location;
	// From where the conversation works: a phone has room for that, not for a full path.
	const path = refPath(file.path, location?.machine === file.machine ? location.folder : undefined);
	const compare = useCallback(
		(with_: Comparing, original: string | undefined) => {
			const words = { reject: t(with_ === "disk" ? "takeDisk" : "undoChange"), accept: t("keepMine") };
			const button = (type: "reject" | "accept", act: (event: MouseEvent) => void): HTMLElement => {
				// Against the commit only taking a change back means something: the change is the file's already.
				if (type === "accept" && with_ === "commit") return document.createElement("span");
				const element = document.createElement("button");
				element.textContent = words[type];
				element.name = type;
				element.addEventListener("mousedown", act);
				return element;
			};
			buffer.view?.dispatch({
				effects: COMPARISON.reconfigure(
					original === undefined
						? []
						: unifiedMergeView({
								original: buffer.held(original),
								mergeControls: writable ? button : false,
								syntaxHighlightDeletions: true,
								diffConfig: { scanLimit: 5_000, timeout: 500 },
							}),
				),
			});
			setComparing(original === undefined ? "none" : with_);
		},
		[buffer, writable, t],
	);
	const compareCommit = useCallback(() => {
		if (comparing !== "none") return compare("none", undefined);
		void committed().then((text) => {
			setSaid(text === undefined ? t("neverCommitted") : undefined);
			compare("commit", text);
		});
	}, [comparing, compare, committed, t]);
	// Settled: nothing on the disk is left to compare with.
	useEffect(() => {
		if (trouble.kind !== "conflict" && comparing === "disk") compare("none", undefined);
	}, [trouble, comparing, compare]);
	useEffect(() => {
		buffer.save = save;
		buffer.compare = compareCommit;
		return () => {
			buffer.save = undefined;
			buffer.compare = undefined;
		};
	}, [buffer, save, compareCommit]);
	// What the comparison shows is the view's: gone with it, so another visit starts without.
	useEffect(() => () => void buffer.view?.dispatch({ effects: COMPARISON.reconfigure([]) }), [buffer]);
	const ask = useAsk(file, buffer, session, setSaid);
	return (
		<div className={styles.editor} data-workspace-edge="" data-workspace-editor={file.path}>
			<div className={styles.bar}>
				<span className={styles.path} title={file.path}>
					{path}
				</span>
				<output className={styles.state} data-workspace-file-state={shown.dirty ? "unsaved" : "saved"}>
					{writable ? t(saving ? "saving" : shown.dirty ? "unsaved" : "savedState") : t("readOnly")}
				</output>
				<span className={styles.state}>{t("lineColumn", shown.line, shown.column)}</span>
				{writable ? (
					<Button
						data-workspace-save-file=""
						density="compact"
						disabled={!shown.dirty || saving}
						hierarchy="secondary"
						onClick={save}
					>
						{t("saveFile")}
					</Button>
				) : null}
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("editorMore")}
								data-workspace-editor-menu=""
								density="compact"
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{ask === undefined
									? null
									: ASKS.map((each) => (
											<Menu.Item data-workspace-ask={each} key={each} onClick={() => ask(each)}>
												{t(ASK_TITLES[each])}
											</Menu.Item>
										))}
								<Menu.Item data-workspace-compare="" onClick={compareCommit}>
									{t(comparing === "commit" ? "hideChanges" : "showChanges")}
								</Menu.Item>
								<Menu.Item
									data-workspace-follow={following ? "on" : "off"}
									onClick={() => setFollowing(!following)}
								>
									{t(following ? "followStop" : "followStart")}
								</Menu.Item>
								{shown.dirty && trouble.kind === "none" ? (
									<Menu.Item data-workspace-discard="" onClick={() => buffer.discard()}>
										{t("discard")}
									</Menu.Item>
								) : null}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</div>
			{trouble.kind === "conflict" ? (
				<Notice.Root data-workspace-conflict="" semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t("conflict")}</Notice.Title>
					<Notice.Action
						data-workspace-conflict-compare=""
						onClick={() => (comparing === "disk" ? compare("none", undefined) : compare("disk", trouble.text))}
					>
						{t(comparing === "disk" ? "hideChanges" : "compareDisk")}
					</Notice.Action>
					<Notice.Action data-workspace-conflict-theirs="" onClick={() => buffer.takeTheirs()}>
						{t("takeDisk")}
					</Notice.Action>
					<Notice.Action data-workspace-conflict-mine="" onClick={() => buffer.keepMine()}>
						{t("keepMine")}
					</Notice.Action>
				</Notice.Root>
			) : null}
			{trouble.kind === "gone" ? (
				<Notice.Root data-workspace-gone="" semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t("goneOnDisk")}</Notice.Title>
				</Notice.Root>
			) : null}
			{shown.merged ? (
				<output className={styles.note} data-workspace-merged="">
					{t("mergedIn")}
				</output>
			) : null}
			{said === undefined ? null : <p className={styles.note}>{said}</p>}
			<ErrorLine text={error} />
			<CodeMirror buffer={buffer} file={file} writable={writable} />
		</div>
	);
}

const ASK_TITLES = { ask: "askPi", explain: "askExplain", refactor: "askRefactor", fix: "askFix" } as const;
const ASK_WORDS = { ask: undefined, explain: "explainWords", refactor: "refactorWords", fix: "fixWords" } as const;

/** Brings an ask about the selection to the chat's composer; none where the workspace has no conversation's place. */
export function useAsk(
	file: FileAt,
	buffer: FileBuffer,
	session: SessionId,
	say: (text: string | undefined) => void,
): ((ask: Ask) => void) | undefined {
	const { t } = useMessages(messages);
	const around = useWorkspace();
	const [, setAttached] = usePageSlot(AttachedRefs, session);
	const location = around?.location;
	if (around === undefined || location === undefined) return undefined;
	return (ask) => {
		const asked = askedAbout(file, buffer, location);
		if (asked.kind === "tooLong") return say(t("askTooLong"));
		say(undefined);
		if (asked.kind === "ref") setAttached((before) => withRef(before, asked.ref));
		const words = ASK_WORDS[ask];
		const text = [words === undefined ? "" : t(words), asked.kind === "text" ? asked.text : ""]
			.filter((part) => part !== "")
			.join("\n");
		around.toChat();
		if (text !== "") insertOnceThere(session, () => around.composer.current?.insert(text));
	};
}

/** How long an ask waits for the chat's field. */
const FIELD_MS = 10_000;

/**
 * Runs `insert` once the chat of `session` has its field: a chat still loading, or not in sight on a phone until now, has
 * none, and its composer drops what is inserted before without a word.
 */
function insertOnceThere(session: SessionId, insert: () => void): void {
	const field = `[data-workspace-chat="${session}"] [data-composer-field] [contenteditable]`;
	const until = performance.now() + FIELD_MS;
	const look = () => {
		if (document.querySelector(field) !== null) insert();
		else if (performance.now() < until) requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
}
