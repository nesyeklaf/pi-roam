// The notes: a vault's notes found by words, tags and links, what links to the note in the editor, and the graph. A press
// opens a note in the editor, a drag brings a live reference to the message. Today's note and a new one are a press away.

import { Button, IconButton, Input, SegmentedControl, Text } from "@earendil-works/elanor-react";
import type { Context, SessionId, Static } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import {
	AddIcon,
	CalendarMonthIcon,
	ErrorLine,
	LockIcon,
	Menu,
	PublicIcon,
	useAction,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type DragEvent,
	type ReactNode,
	useCallback,
	useDeferredValue,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";
import { fileRef } from "../context/attached.ts";
import { RefMention } from "../context/refs.ts";
import type { SurfaceProps } from "../contract.web.ts";
import { fileKey, openFiles } from "../editor/open-files.ts";
import { useWorkspace } from "../editor/workspace-context.ts";
import { messages } from "../messages.ts";
import { AddVault } from "./add-vault.tsx";
import type { FoundNote } from "./contract.ts";
import { NoteGraph } from "./note-graph.tsx";
import { localDay, localTime } from "./note-text.ts";
import styles from "./notes.module.css";
import { NOTES_FACES, type NotesFace, NotesShown } from "./notes-shown.ts";
import { fileOfNote, noteOf, type PageVault, revisionOf, vaultsNow } from "./vaults-now.ts";

const FACE_TITLES = { notes: "facesNotes", tags: "facesTags", links: "facesLinks", graph: "facesGraph" } as const;

/** How many notes a search shows. */
const SHOWN_MAX = 100;

/** The notes' surface. */
export function NotesSurface({ session }: SurfaceProps) {
	const { t } = useMessages(messages);
	const vaults = useSyncExternalStore(vaultsNow.subscribe, vaultsNow.all);
	const around = useWorkspace();
	const [shown] = usePageSlot(NotesShown, session);
	if (vaults === undefined || around === undefined) return <Text>{t("loading")}</Text>;
	const vault = vaults.find((each) => each.vault === shown.vault) ?? vaults[0];
	if (vault === undefined) return <AddVault project={around.project} start={undefined} />;
	return <Notes key={vault.vault} session={session} vault={vault} vaults={vaults} />;
}

function Notes({
	session,
	vault,
	vaults,
}: {
	readonly session: SessionId;
	readonly vault: PageVault;
	readonly vaults: readonly PageVault[];
}) {
	const { t } = useMessages(messages);
	const [shown, setShown] = usePageSlot(NotesShown, session);
	const { view, query } = shown;
	const { run, pending, error } = useAction();
	const [naming, setNaming] = useState(false);
	const side = useSessionSide();
	const open = useCallback(
		(path: string, line?: number | null, keep = false) => {
			const file = fileOfNote(vault, path);
			if (line) openFiles.reveal(fileKey(file), { line });
			side?.open(FilePane, file, { pending: !keep });
		},
		[side, vault],
	);
	const { write } = vault;
	const show = (face: NotesFace, words = query) => setShown((before) => ({ ...before, view: face, query: words }));
	return (
		<div className={styles.notes} data-workspace-edge="" data-workspace-notes={vault.vault}>
			<div className={styles.bar}>
				<SegmentedControl.Root<NotesFace>
					aria-label={t("notes")}
					density="compact"
					onValueChange={([next]) => next !== undefined && show(next)}
					value={[view]}
				>
					{NOTES_FACES.map((face) => (
						<SegmentedControl.Item data-workspace-notes-face={face} key={face} value={face}>
							{t(FACE_TITLES[face])}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
				{vaults.length < 2 ? null : (
					<Menu.Root>
						<Menu.Trigger render={<Button data-workspace-vaults="" density="compact" hierarchy="tertiary" />}>
							{vault.name}
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="start" sideOffset={4}>
								<Menu.Popup>
									{vaults.map((each) => (
										<Menu.Item
											key={each.vault}
											onClick={() => setShown((before) => ({ ...before, vault: each.vault }))}
											title={each.folder}
										>
											{each.name}
										</Menu.Item>
									))}
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				)}
				{write === undefined ? null : (
					<>
						<IconButton
							aria-label={t("today")}
							data-workspace-today=""
							density="compact"
							disabled={pending}
							hierarchy="tertiary"
							onClick={() =>
								void run(async (ctx) => {
									const now = new Date();
									const { path } = await write.daily({ today: localDay(now), time: localTime(now) }, ctx);
									open(path, null, true);
								})
							}
							title={t("today")}
						>
							<CalendarMonthIcon />
						</IconButton>
						<IconButton
							aria-label={t("newNote")}
							data-workspace-new-note=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => setNaming(!naming)}
							title={t("newNote")}
						>
							<AddIcon />
						</IconButton>
					</>
				)}
			</div>
			{!naming || write === undefined ? null : (
				<NameNote
					busy={pending}
					onDone={() => setNaming(false)}
					onName={(path) =>
						void run(async (ctx) => {
							const note = { kind: "note", path, text: "" } as const;
							const made = await write.make({ note, today: localDay(new Date()) }, ctx);
							setNaming(false);
							open(made.path, null, true);
						})
					}
				/>
			)}
			<ErrorLine text={error} />
			<State vault={vault} />
			{view !== "notes" ? null : (
				<div className={styles.bar}>
					<Input
						aria-label={t("searchNotes")}
						className={styles.search}
						data-workspace-notes-query=""
						onChange={(event) => show("notes", event.currentTarget.value)}
						placeholder={t("searchNotesHint")}
						inputMode="search"
						value={query}
					/>
				</div>
			)}
			<div className={styles.body}>
				{view === "notes" ? <Found open={open} query={query} session={session} vault={vault} /> : null}
				{view === "tags" ? <Tags pick={(tag) => show("notes", `tag:${tag}`)} vault={vault} /> : null}
				{view === "links" ? <Links open={open} vault={vault} /> : null}
				{view === "graph" ? <Pictured open={open} vault={vault} /> : null}
			</div>
		</div>
	);
}

type Open = (path: string, line?: number | null, keep?: boolean) => void;

/** What keeps the notes from being whole: still read, not to be read, or too many. */
function State({ vault: { now } }: { readonly vault: PageVault }) {
	const { t } = useMessages(messages);
	switch (now?.kind) {
		case "failed":
			return <ErrorLine text={t("vaultFailed", now.details)} />;
		case "ready":
			return (
				<>
					{now.more ? <Text>{t("vaultMore")}</Text> : null}
					{now.meaning.kind === "failed" ? <Text>{t("modelFailed", now.meaning.details)}</Text> : null}
					{now.unread > 0 ? <Text>{t("vaultUnread", now.unread)}</Text> : null}
				</>
			);
		default:
			return <Text>{t("vaultReading")}</Text>;
	}
}

/** What `ask` answers of `vault`, asked again after every change of the notes; the last answer stays until the next. */
function useAsked<T>(
	vault: PageVault,
	ask: (read: PageVault["read"], ctx: Context) => Promise<T>,
): { readonly answer: T | undefined; readonly error: string | undefined } {
	const { overlap, error } = useAction();
	const [answer, setAnswer] = useState<T>();
	// Moves with the index: `0` while there is nothing to ask.
	const revision = revisionOf(vault);
	const { read } = vault;
	useEffect(() => {
		if (revision === 0) return;
		let left = false;
		void overlap((ctx) => ask(read, ctx)).then((asked) => {
			if (!left && asked.kind === "done") setAnswer(() => asked.value);
		});
		return () => {
			left = true;
		};
	}, [revision, ask, read, overlap]);
	return { answer, error };
}

function Found({
	vault,
	session,
	query,
	open,
}: {
	readonly vault: PageVault;
	readonly session: SessionId;
	readonly query: string;
	readonly open: Open;
}) {
	const { t } = useMessages(messages);
	const asked = useDeferredValue(query);
	const ask = useCallback(
		(read: PageVault["read"], ctx: Context) => read.search({ query: asked.slice(0, 1_000), limit: SHOWN_MAX }, ctx),
		[asked],
	);
	const { answer, error } = useAsked(vault, ask);
	if (answer === undefined) return <ErrorLine text={error} />;
	return (
		<>
			<ErrorLine text={error} />
			{answer.total === 0 ? <Text>{t(query === "" ? "noNotes" : "noNotesFound")}</Text> : null}
			<Hits hits={answer.hits} open={open} session={session} vault={vault} />
			{answer.total > answer.hits.length ? <Text>{t("moreNotes", answer.total - answer.hits.length)}</Text> : null}
			{vault.embeddings === null || !/[^\s:]{3}/.test(asked) ? null : (
				<Similar query={asked} session={session} vault={vault} open={open} words={answer.hits} />
			)}
		</>
	);
}

type Hit = Static<typeof FoundNote>;

function Hits({
	hits,
	vault,
	session,
	open,
}: {
	readonly hits: readonly Hit[];
	readonly vault: PageVault;
	readonly session: SessionId;
	readonly open: Open;
}) {
	const location = useWorkspace()?.location;
	const drag = (path: string, name: string) => (event: DragEvent) => {
		const { machine, path: full } = fileOfNote(vault, path);
		const ref = fileRef(machine, full, location);
		if (ref !== undefined)
			dragMentions(event.dataTransfer, { from: session, mentions: [mentionPart(RefMention, ref, name)] }, full);
	};
	return (
		<ul className={styles.rows}>
			{hits.map(({ path, name, private: kept, source, tags, line, quote }) => (
				<Row
					about={quote || tags.map((tag) => `#${tag}`).join(" ") || path}
					draggable={!kept}
					key={path}
					kept={kept}
					name={name}
					onDragStart={drag(path, name)}
					onKeep={() => open(path, line, true)}
					onPress={() => open(path, line)}
					path={path}
					web={source !== null}
				/>
			))}
		</ul>
	);
}

/** How many notes are shown by their meaning. */
const SIMILAR_MAX = 8;

/** How long typing rests before the model is asked. */
const TYPED_MS = 350;

/** The notes near `query` in meaning which its `words` didn't find. */
function Similar({
	vault,
	session,
	query,
	words,
	open,
}: {
	readonly vault: PageVault;
	readonly session: SessionId;
	readonly query: string;
	readonly words: readonly Hit[];
	readonly open: Open;
}) {
	const { t } = useMessages(messages);
	const [asked, setAsked] = useState("");
	useEffect(() => {
		const timer = setTimeout(() => setAsked(query.slice(0, 1_000)), TYPED_MS);
		return () => clearTimeout(timer);
	}, [query]);
	const ask = useCallback(
		async (read: PageVault["read"], ctx: Context) =>
			asked === "" ? null : read.similar({ query: asked, limit: SIMILAR_MAX }, ctx),
		[asked],
	);
	const { answer, error } = useAsked(vault, ask);
	const known = new Set(words.map(({ path }) => path));
	const hits = answer?.hits.filter(({ path }) => !known.has(path)) ?? [];
	return (
		<section aria-label={t("similarNotes")} data-workspace-similar="">
			<ErrorLine text={error} />
			{hits.length === 0 ? null : (
				<>
					<h3 className={styles.heading}>{t("similarNotes")}</h3>
					<Hits hits={hits} open={open} session={session} vault={vault} />
				</>
			)}
			{answer && answer.left > 0 ? <Text>{t("meaningReading", answer.left)}</Text> : null}
		</section>
	);
}

function Row({
	path,
	name,
	about,
	kept = false,
	web = false,
	onPress,
	onKeep,
	...drag
}: {
	readonly path: string;
	readonly name: string;
	readonly about: string;
	readonly kept?: boolean;
	readonly web?: boolean;
	readonly onPress: () => void;
	readonly onKeep?: () => void;
	readonly draggable?: boolean;
	readonly onDragStart?: (event: DragEvent) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<li>
			<button
				className={styles.row}
				data-workspace-note={path}
				onClick={onPress}
				onDoubleClick={onKeep}
				title={path}
				type="button"
				{...drag}
			>
				<span className={styles.name}>
					{name}
					{kept ? (
						<span title={t("keptFromPi")}>
							<LockIcon />
						</span>
					) : null}
					{web ? (
						<span title={t("fromWeb")}>
							<PublicIcon />
						</span>
					) : null}
				</span>
				<span className={styles.about}>{about}</span>
			</button>
		</li>
	);
}

const askTags = (read: PageVault["read"], ctx: Context) => read.tags({}, ctx);

function Tags({ vault, pick }: { readonly vault: PageVault; readonly pick: (tag: string) => void }) {
	const { t } = useMessages(messages);
	const { answer, error } = useAsked(vault, askTags);
	return (
		<>
			<ErrorLine text={error} />
			{answer?.length === 0 ? <Text>{t("noTags")}</Text> : null}
			<ul className={styles.rows}>
				{answer?.map(({ tag, notes }) => (
					<li key={tag}>
						<button className={styles.row} data-workspace-tag={tag} onClick={() => pick(tag)} type="button">
							#{tag} <span className={styles.faded}>{notes}</span>
						</button>
					</li>
				))}
			</ul>
		</>
	);
}

/** The path of the note last in the editor's focus, when it is one of `vault`'s. */
function useNoteWorkedOn(vault: PageVault): string | undefined {
	const file = useSyncExternalStore(openFiles.subscribe, () => openFiles.current?.file);
	const note = file === undefined ? undefined : noteOf([vault], file);
	return note !== undefined && /\.md$/i.test(note.path) ? note.path : undefined;
}

function Links({ vault, open }: { readonly vault: PageVault; readonly open: Open }) {
	const { t } = useMessages(messages);
	const path = useNoteWorkedOn(vault);
	const ask = useCallback(
		async (read: PageVault["read"], ctx: Context) => (path === undefined ? null : read.note({ path }, ctx)),
		[path],
	);
	const { answer, error } = useAsked(vault, ask);
	if (path === undefined) return <Text>{t("linksOfNone")}</Text>;
	if (!answer) return <ErrorLine text={error} />;
	return (
		<>
			<ErrorLine text={error} />
			<Section title={t("linkedFrom", answer.name)}>
				{answer.backlinks.length === 0 ? <Text>{t("linkedFromNone")}</Text> : null}
				<ul className={styles.rows}>
					{answer.backlinks.map((link) => (
						<Row
							about={link.quote}
							kept={link.private}
							key={`${link.path}\n${link.line}`}
							name={link.name}
							onPress={() => open(link.path, link.line)}
							path={link.path}
						/>
					))}
				</ul>
			</Section>
			<Section title={t("linksTo")}>
				<ul className={styles.rows}>
					{[...new Map(answer.outgoing.map((link) => [link.path ?? link.target, link])).values()].map((link) => (
						<Row
							about={link.path ?? t("linkNowhere")}
							key={link.path ?? link.target}
							name={link.target || answer.name}
							onPress={() => (link.path === null ? open(path, link.line) : open(link.path))}
							path={link.path ?? link.target}
						/>
					))}
				</ul>
			</Section>
		</>
	);
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section aria-label={title}>
			<h3 className={styles.heading}>{title}</h3>
			{children}
		</section>
	);
}

function Pictured({ vault, open }: { readonly vault: PageVault; readonly open: Open }) {
	const { t } = useMessages(messages);
	const path = useNoteWorkedOn(vault);
	const [near, setNear] = useState(false);
	const around = near && path !== undefined ? path : null;
	const ask = useCallback((read: PageVault["read"], ctx: Context) => read.graph({ around, steps: 2 }, ctx), [around]);
	const { answer, error } = useAsked(vault, ask);
	return (
		<div className={styles.notes}>
			<ErrorLine text={error} />
			{path === undefined ? null : (
				<Button
					aria-pressed={near}
					data-workspace-graph-near=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => setNear(!near)}
				>
					{t("graphNear")}
				</Button>
			)}
			{answer === undefined ? null : (
				<>
					{answer.more > 0 ? <Text>{t("graphMore", answer.more)}</Text> : null}
					<NoteGraph
						around={path}
						graph={answer}
						label={t("graphLabel", answer.notes.length, answer.links.length)}
						onOpen={(note) => open(note)}
					/>
				</>
			)}
		</div>
	);
}

/** A new note's name, typed in place. */
function NameNote({
	busy,
	onName,
	onDone,
}: {
	readonly busy: boolean;
	readonly onName: (path: string) => void;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const [name, setName] = useState("");
	return (
		<form
			className={styles.bar}
			onKeyDown={(event) => event.key === "Escape" && onDone()}
			onSubmit={(event) => {
				event.preventDefault();
				if (name.trim() !== "") onName(name.trim());
			}}
		>
			<Input
				aria-label={t("noteName")}
				autoFocus
				className={styles.search}
				data-workspace-note-name=""
				onChange={(event) => setName(event.currentTarget.value)}
				placeholder={t("noteNameHint")}
				value={name}
			/>
			<Button density="compact" disabled={busy || name.trim() === ""} hierarchy="secondary" type="submit">
				{t("makeAct")}
			</Button>
		</form>
	);
}
