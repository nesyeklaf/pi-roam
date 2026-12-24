// The explorer: the files of where the conversation works, as they are on the disk now (each folder shown is watched), with
// what Git says of them and what is unsaved in the editor. A press previews a file, a double press keeps its tab, a drag
// brings a live reference to the message.

import { Button, FileTree, IconButton, Input, Text } from "@earendil-works/elanor-react";
import { appendedPath, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import {
	AddIcon,
	ErrorLine,
	Menu,
	RefreshIcon,
	useAction,
	useHeld,
	useHeldEach,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type DragEvent, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { fileRef } from "../context/attached.ts";
import { RefMention } from "../context/refs.ts";
import { refPath } from "../context/uri.ts";
import type { SurfaceProps } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { type Mark, type RepositoryNow, TreeFolder, TreeRepository } from "./contract.ts";
import styles from "./editor.module.css";
import { editorView, fileKey, isEdited, OpenFolders, openFiles } from "./open-files.ts";
import { useWorkspace } from "./workspace-context.ts";

/** The explorer's surface: at the place the session's conversation works. */
export function ExplorerSurface({ session, conversation }: SurfaceProps) {
	const { t } = useMessages(messages);
	const works = useConversationLocation(session, conversation);
	const location = works.kind === "ready" ? (works.chosen ?? undefined) : undefined;
	if (works.kind !== "ready") return <Text>{t("loading")}</Text>;
	if (location === undefined) return <Text>{t("noFolder")}</Text>;
	return <Explorer key={`${location.machine}\n${location.folder}`} location={location} session={session} />;
}

type Node = {
	readonly id: string;
	readonly name: string;
	readonly kind: "file" | "folder" | "loading" | "failed" | "more";
	readonly children?: readonly Node[];
};

const FOLDER_READ = ["folder"] as const;
const REPOSITORY_READ = ["now"] as const;
const NO_REPOSITORY: RepositoryNow = { kind: "none" };

function Explorer({ session, location }: { readonly session: SessionId; readonly location: Location }) {
	const { t } = useMessages(messages);
	const { machine, folder: root } = location;
	const [expanded, setExpanded] = usePageSlot(OpenFolders, `${session}\n${root}`);
	const params = useMemo(
		() => [root, ...expanded.filter((path) => path !== root)].map((path) => ({ workspace: session, machine, path })),
		[session, machine, root, expanded],
	);
	const folders = useHeldEach(TreeFolder, params, FOLDER_READ);
	const repository = useHeld(TreeRepository, params[0], REPOSITORY_READ);
	const now = repository.kind === "ready" ? repository.held.data.now : NO_REPOSITORY;
	const marks = useMemo(() => new Marks(now), [now]);
	const dirty = useSyncExternalStore(openFiles.subscribe, openFiles.dirty);
	const items = useMemo(() => {
		const read = new Map(params.map(({ path }, at) => [path, folders[at]]));
		const childrenOf = (path: string): readonly Node[] => {
			const hold = read.get(path);
			if (hold === undefined || hold.kind === "loading")
				return [{ id: `${path}\n…`, name: t("loading"), kind: "loading" }];
			const failed = (name: string): readonly Node[] => [{ id: `${path}\n!`, name, kind: "failed" }];
			if (hold.kind === "failed") return failed(hold.error);
			if (hold.kind === "unavailable") return failed(hold.why ?? t("editorNoAccess"));
			const listed = hold.held.data.folder;
			if (listed.kind === "failed") return failed(listed.details);
			const entries = listed.entries.flatMap(({ name, folder }): Node[] => {
				const id = appendedPath(path, name);
				if (id === undefined) return [];
				return [
					folder
						? { id, name, kind: "folder", children: read.has(id) ? childrenOf(id) : [] }
						: { id, name, kind: "file" },
				];
			});
			return listed.more === 0
				? entries
				: [...entries, { id: `${path}\n+`, name: t("moreFiles", listed.more), kind: "more" }];
		};
		return childrenOf(root);
	}, [params, folders, root, t]);
	const { overlap, error } = useAction();
	const refresh = useCallback(
		(path?: string) => {
			for (const [at, hold] of folders.entries()) {
				const below = params[at]?.path;
				if (hold.kind === "ready" && (path === undefined || below === folderOf(path)))
					void overlap((ctx) => hold.held.plain.refresh({}, ctx));
			}
			if (repository.kind === "ready") void overlap((ctx) => repository.held.plain.refresh({}, ctx));
		},
		[folders, params, repository, overlap],
	);
	// What an agent or a save touched shows at once; a folder's own change asks Git again.
	useEffect(() => openFiles.onTouched((file) => file.machine === machine && refresh(file.path)), [refresh, machine]);
	const listing = folders.map((hold) => (hold.kind === "ready" ? hold.held.data.folder : undefined));
	const askGit = repository.kind === "ready" ? repository.held.plain.refresh : undefined;
	const [asked, setAsked] = useState(listing);
	if (listing.length !== asked.length || listing.some((each, at) => each !== asked[at])) setAsked(listing);
	useEffect(() => {
		if (askGit === undefined || asked.length === 0) return;
		const timer = setTimeout(() => void overlap((ctx) => askGit({}, ctx)), 300);
		return () => clearTimeout(timer);
	}, [asked, askGit, overlap]);
	const around = useWorkspace();
	const side = useSessionSide();
	const open = useCallback(
		(path: string, pending: boolean) => {
			if (!isEdited(path)) return side?.open(FilePane, { machine, path }, { pending });
			around?.open(editorView({ machine, path }), { focus: true, pending });
		},
		[around, side, machine],
	);
	const drag = useCallback(
		(node: Node) => (event: DragEvent) => {
			const ref = fileRef(machine, node.id, location);
			if (ref === undefined) return;
			dragMentions(
				event.dataTransfer,
				{ from: session, mentions: [mentionPart(RefMention, ref, node.name)] },
				node.id,
			);
		},
		[machine, location, session],
	);
	const row = useCallback(
		({ node }: { readonly node: Node }) => {
			if (node.kind !== "file" && node.kind !== "folder")
				return (
					<FileTree.Item>
						<FileTree.ItemIcon>
							<span />
						</FileTree.ItemIcon>
						<FileTree.ItemLabel className={styles.faded}>{node.name}</FileTree.ItemLabel>
					</FileTree.Item>
				);
			const file = node.kind === "file";
			const mark = marks.of(node.id, node.kind === "folder");
			return (
				<FileTree.Item
					data-workspace-entry={node.name}
					draggable
					onClick={file ? () => open(node.id, true) : undefined}
					onDoubleClick={file ? () => open(node.id, false) : undefined}
					onDragStart={drag(node)}
				>
					<FileTree.ItemIcon />
					<FileTree.ItemLabel>{node.name}</FileTree.ItemLabel>
					{dirty.has(fileKey({ machine, path: node.id })) ? <span title={t("unsaved")}>●</span> : null}
					{mark === undefined ? null : (
						<span className={styles.mark} data-workspace-mark={mark} title={t(MARK_TITLES[mark])}>
							{file ? MARK_LETTERS[mark] : "•"}
						</span>
					)}
				</FileTree.Item>
			);
		},
		[marks, dirty, machine, open, drag, t],
	);
	const first = folders[0];
	return (
		<div className={styles.explorer} data-workspace-explorer={root}>
			<div className={styles.head}>
				<span className={styles.branch} data-workspace-branch="" title={root}>
					{now.kind === "repository" ? now.branch : root}
				</span>
				{first?.kind === "ready" ? (
					<MakeEntry
						make={(name, folder) =>
							overlap((ctx) => first.held.plain.make({ name, folder }, ctx)).then((made) => {
								if (made.kind !== "done") return false;
								if (!folder) open(made.value.path, false);
								return true;
							})
						}
					/>
				) : null}
				<IconButton aria-label={t("refresh")} density="compact" hierarchy="tertiary" onClick={() => refresh()}>
					<RefreshIcon />
				</IconButton>
			</div>
			<ErrorLine text={error} />
			<FileTree.Root aria-label={root} expanded={expanded} items={items} onExpandedChange={setExpanded}>
				{row}
			</FileTree.Root>
		</div>
	);
}

/** The folder of full path `path`. */
function folderOf(path: string): string {
	return path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));
}

const MARK_LETTERS = { new: "N", changed: "M", deleted: "D", conflict: "!" } as const satisfies Record<Mark, string>;
const MARK_TITLES = {
	new: "markNew",
	changed: "markChanged",
	deleted: "markDeleted",
	conflict: "markConflict",
} as const satisfies Record<Mark, string>;

/** A repository's marks by full path: a file's own, and for a folder whether anything in it changed. */
class Marks {
	readonly #root: string | undefined;
	readonly #files = new Map<string, Mark>();
	readonly #folders = new Set<string>();
	/** New folders, which Git names without their files. */
	readonly #fresh: string[] = [];

	constructor(now: RepositoryNow) {
		if (now.kind !== "repository") return;
		this.#root = now.root;
		for (const { path, mark } of now.marks) {
			const plain = path.replace(/\/$/, "");
			if (plain !== path) this.#fresh.push(path);
			this.#files.set(plain, mark);
			for (let at = plain.lastIndexOf("/"); at > 0; at = plain.lastIndexOf("/", at - 1))
				this.#folders.add(plain.slice(0, at));
		}
	}

	of(path: string, folder: boolean): Mark | undefined {
		if (this.#root === undefined) return undefined;
		const name = refPath(path, this.#root);
		const own = this.#files.get(name);
		if (own !== undefined) return own;
		if (folder && this.#folders.has(name)) return "changed";
		return this.#fresh.some((each) => name.startsWith(each)) ? "new" : undefined;
	}
}

/** New file and New folder in the explorer's own folder: a name typed in place. */
function MakeEntry({ make }: { readonly make: (name: string, folder: boolean) => Promise<boolean> }) {
	const { t } = useMessages(messages);
	const [making, setMaking] = useState<"file" | "folder">();
	const [name, setName] = useState("");
	if (making === undefined)
		return (
			<Menu.Root>
				<Menu.Trigger
					render={
						<IconButton aria-label={t("make")} data-workspace-make="" density="compact" hierarchy="tertiary" />
					}
				>
					<AddIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							<Menu.Item data-workspace-make-file="" onClick={() => setMaking("file")}>
								{t("makeFile")}
							</Menu.Item>
							<Menu.Item onClick={() => setMaking("folder")}>{t("makeFolder")}</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		);
	const stop = () => {
		setMaking(undefined);
		setName("");
	};
	return (
		<form
			className={styles.make}
			onKeyDown={(event) => event.key === "Escape" && stop()}
			onSubmit={(event) => {
				event.preventDefault();
				if (name.trim() !== "") void make(name.trim(), making === "folder").then((made) => made && stop());
			}}
		>
			<Input
				aria-label={t(making === "file" ? "makeFile" : "makeFolder")}
				autoFocus
				data-workspace-make-name=""
				onChange={(event) => setName(event.currentTarget.value)}
				value={name}
			/>
			<Button density="compact" disabled={name.trim() === ""} hierarchy="secondary" type="submit">
				{t("makeAct")}
			</Button>
		</form>
	);
}
