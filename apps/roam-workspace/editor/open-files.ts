// The files open in the editor on this page, by machine and path: kept while the page lives, so a tab closed or covered
// keeps its text, its undo steps and its place. What is unsaved is also kept in the browser (`FileMemory`), except for
// a file that holds secrets.

import { arr, checkValue, int, nul, obj, pathSegments, segmentsPath, str, union } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import type { View } from "../core/layout.ts";
import { SURFACE } from "../core/presets.ts";
import { workspaceWeb } from "../web-plugin.ts";
import type { BufferShown, FileBuffer } from "./buffer.ts";
import { EDIT_MAX, Hash } from "./contract.ts";

/** A file by its machine and full path. */
export type FileAt = { readonly machine: MachineId; readonly path: string };

/** Where to show a file: a line, or the first place holding a text. */
export type Place = { readonly line?: number; readonly to?: number; readonly near?: string };

/** The key of a file in the open files and in `FileMemory`. */
export function fileKey({ machine, path }: FileAt): string {
	return `${machine}\n${path}`;
}

/** The files a viewer shows better than an editor, by their extension. */
const VIEWED = new Set([
	"png",
	"jpg",
	"jpeg",
	"gif",
	"webp",
	"avif",
	"bmp",
	"ico",
	"pdf",
	"mp4",
	"webm",
	"mov",
	"mp3",
	"wav",
	"ogg",
	"zip",
	"gz",
]);

/** Whether the file at `path` opens in the editor. */
export function isEdited(path: string): boolean {
	return !VIEWED.has(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
}

/** The editor's view of `file`. */
export function editorView({ machine, path }: FileAt): View {
	return { surface: SURFACE.editor, tabs: "each", piece: [machine, ...pathSegments(path)] };
}

/** The file `view` shows in the editor or in Pi Roam's File pane; `undefined` for any other view. */
export function fileOf(view: View): FileAt | undefined {
	if (view.surface !== SURFACE.editor && view.surface !== FilePane.part) return undefined;
	const [machine, ...segments] = view.piece;
	const path = segmentsPath(segments);
	// The piece is one an open wrote, or a stored layout's: a machine that is none is refused where it is read.
	return machine === undefined || path === undefined ? undefined : { machine: machine as MachineId, path };
}

const Memory = obj({
	caret: int({ min: 0 }),
	top: int({ min: 0 }),
	/** Folded so an old page's record without one reads as none. */
	draft: union([
		obj({ base: str({ max: EDIT_MAX }), hash: union([Hash, nul()]), text: str({ max: 4 * EDIT_MAX }) }),
		nul(),
	]),
});

/** What the browser keeps of a file: the caret, the first line in sight, and the unsaved text with what it started from. */
export type Memory = {
	readonly caret: number;
	readonly top: number;
	readonly draft: { readonly base: string; readonly hash: string | null; readonly text: string } | null;
};

/** What the browser keeps of each file, by its key. The person's own words: the last to go when storage is full. */
export const FileMemory = workspaceWeb.pageSlot<Memory>("file", {
	initial: { caret: 0, top: 0, draft: null },
	stored: {
		version: 1,
		evict: "last",
		parse: (value) => (checkValue(Memory, value) === undefined ? (value as Memory) : undefined),
	},
});

/** The folders open in a project's explorer, by its project. */
export const OpenFolders = workspaceWeb.pageSlot<readonly string[]>("folders", {
	initial: [],
	stored: {
		version: 1,
		parse: (value) => (checkValue(arr(str(), { max: 500 }), value) === undefined ? (value as string[]) : undefined),
	},
});

/** Whether a session's editor follows its agents; off at first, and again after a reload. */
export const Following = workspaceWeb.pageSlot<boolean>("following", { initial: false });

/** How long a place waits for its text: an agent's edit is told before the editor read it. */
const PLACE_MS = 5_000;

/** The page's open files: one page, one set. */
class OpenFiles {
	readonly #buffers = new Map<string, FileBuffer>();
	readonly #places = new Map<string, Place & { readonly until: number }>();
	readonly #listeners = new Set<() => void>();
	readonly #changes = new Set<(file: FileAt) => void>();
	/** The file whose editor was last in focus, or brought in sight since: the editor's commands act on it. */
	current: { readonly file: FileAt; readonly buffer: FileBuffer } | undefined;
	#version = 0;
	#dirty: ReadonlySet<string> = new Set();

	get(key: string): FileBuffer | undefined {
		return this.#buffers.get(key);
	}

	add(key: string, buffer: FileBuffer): void {
		this.#buffers.set(key, buffer);
		buffer.subscribe(this.#told);
		this.#told();
	}

	/** What the page shows of `key`, when it is open. */
	shown(key: string): BufferShown | undefined {
		return this.#buffers.get(key)?.read();
	}

	/** Counts every change of any open file, for `useSyncExternalStore`. */
	readonly version = (): number => this.#version;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => void this.#listeners.delete(listener);
	};

	/** Asks `key`'s editor to show `place`: at once when it is there, else once it is. */
	reveal(key: string, place: Place): void {
		this.#places.set(key, { ...place, until: Date.now() + PLACE_MS });
		this.#told();
	}

	/** The place asked for of `key`, until it is `shown` or some seconds went by. */
	place(key: string): Place | undefined {
		const place = this.#places.get(key);
		if (place !== undefined && place.until < Date.now()) this.shownPlace(key);
		return this.#places.get(key);
	}

	/** `key`'s place is in sight: it isn't asked for any more. */
	shownPlace(key: string): void {
		this.#places.delete(key);
	}

	/** `file` of `buffer` is the one the editor's commands act on. */
	focus(file: FileAt, buffer: FileBuffer): void {
		if (this.current?.buffer === buffer) return;
		this.current = { file, buffer };
		this.#told();
	}

	/** The files with unsaved text, by their keys; another set only when one comes or goes. */
	readonly dirty = (): ReadonlySet<string> => this.#dirty;

	/** Tells whoever shows files that `file` may have changed on its disk. */
	touched(file: FileAt): void {
		for (const listener of [...this.#changes]) listener(file);
	}

	/** Calls `listener` at each `touched`. */
	onTouched(listener: (file: FileAt) => void): () => void {
		this.#changes.add(listener);
		return () => void this.#changes.delete(listener);
	}

	readonly #told = (): void => {
		this.#version++;
		const dirty = [...this.#buffers].flatMap(([key, buffer]) => (buffer.read().dirty ? [key] : []));
		if (dirty.length !== this.#dirty.size || dirty.some((key) => !this.#dirty.has(key))) this.#dirty = new Set(dirty);
		for (const listener of [...this.#listeners]) listener();
	};
}

/** The page's open files (see the file's head). */
export const openFiles = new OpenFiles();
