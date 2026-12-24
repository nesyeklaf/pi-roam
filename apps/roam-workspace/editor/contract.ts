// The editor's and the explorer's contract for every host: a file open for editing, a folder's entries, the repository's
// state, and what the agents touch. A person reaches what Pi Roam's own Files lets them reach.

import {
	arr,
	bool,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	TypedPath,
	union,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { workspacePlugin } from "../plugin.ts";

/** The largest file the editor opens, in bytes. */
export const EDIT_MAX = 1024 * 1024;

/** A text's hash: SHA-256 of its UTF-8 bytes, hex. */
export const Hash = str({ min: 64, max: 64 });

/** What is on the disk at a path: a text by its hash, something the editor doesn't edit, nothing, or why it can't be read. */
export const OnDisk = union([
	obj({ kind: lit("text"), hash: Hash }),
	obj({ kind: lit("other"), why: oneOf("large", "binary", "folder") }),
	obj({ kind: lit("gone") }),
	obj({ kind: lit("failed"), details: str() }),
]);

/** What is on the disk at a path (see `OnDisk`). */
export type OnDisk = Static<typeof OnDisk>;

/** A text read from the disk with its hash; `null` when there is none to edit. */
const DiskText = union([obj({ text: str(), hash: Hash }), nul()]);

/** How a save ended: written, or refused as the disk holds something else than the editor started from. */
export const Saved = union([obj({ kind: lit("saved"), hash: Hash }), obj({ kind: lit("changed") })]);

/** Who opens files: a person with Use on the machine there (`use`), or with Read (`read`: nothing is written). */
export const FileAdmitted = obj({ access: oneOf("use", "read") });

const PLACE = { workspace: WorkspaceId, machine: MachineId, path: TypedPath };

/** A file open for editing: what the disk holds, watched, and a save that never overwrites what its writer hasn't seen. */
export const OpenFile = workspacePlugin.remote("open-file", {
	version: 1,
	params: PLACE,
	hostAddress: () => Server(),
	admission: FileAdmitted,
	state: { disk: whileFollowed(OnDisk), writable: bool() },
	methods: {
		read: method(obj({}), DiskText),
		/** Writes `text` when the disk still holds what hashes to `base` (`null`: no file). */
		save: method(obj({ text: str({ max: 4 * EDIT_MAX }), base: union([Hash, nul()]) }), Saved),
		/** The text as last committed; `null` without a repository or a commit of it. */
		committed: method(obj({}), DiskText),
		/** Reads the disk now instead of waiting for the watcher. */
		refresh: method(obj({})),
	},
});

/** How many entries of a folder show. */
export const FOLDER_MAX = 2_000;

/** A folder's entries, folders first, then by name; `more`: how many are left out past `FOLDER_MAX`. */
export const FolderNow = union([
	obj({
		kind: lit("folder"),
		path: str(),
		entries: arr(obj({ name: str(), folder: bool(), link: bool() })),
		more: int({ min: 0 }),
	}),
	obj({ kind: lit("failed"), details: str() }),
]);

/** A folder's entries (see `FolderNow`). */
export type FolderNow = Static<typeof FolderNow>;

/** A folder of the explorer: its entries, watched while it shows. */
export const TreeFolder = workspacePlugin.remote("tree-folder", {
	version: 1,
	params: PLACE,
	hostAddress: () => Server(),
	admission: FileAdmitted,
	state: { folder: whileFollowed(FolderNow) },
	methods: {
		refresh: method(obj({})),
		/** The lines holding every word of `query` in the files here and below, without what Git ignores and without secrets. */
		search: method(
			obj({ query: str({ min: 1, max: 500 }) }),
			union([
				obj({
					kind: lit("found"),
					lines: arr(obj({ path: str(), line: int(), text: str() })),
					partial: bool(),
				}),
				obj({ kind: lit("none"), why: str() }),
			]),
		),
		/** Makes an empty file or a folder here; refused when the name is taken. */
		make: method(
			obj({ name: str({ min: 1, max: 255, pattern: "^(?!\\.\\.?$)[^/\\\\\\x00]+$" }), folder: bool() }),
			obj({ path: str() }),
		),
	},
});

/** A file's state in the repository, as the explorer marks it. */
export const Mark = oneOf("new", "changed", "deleted", "conflict");

/** A file's state in the repository (see `Mark`). */
export type Mark = Static<typeof Mark>;

/** How many changed files a repository's state names. */
export const MARKS_MAX = 5_000;

/** The repository a folder is in: its root, its branch and what changed, by paths from the root with `/`. */
export const RepositoryNow = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("repository"), root: str(), branch: str(), marks: arr(obj({ path: str(), mark: Mark })) }),
]);

/** The repository a folder is in (see `RepositoryNow`). */
export type RepositoryNow = Static<typeof RepositoryNow>;

/** The repository's state for the explorer, read at first and at each `refresh`: its page asks as files change. */
export const TreeRepository = workspacePlugin.remote("tree-repository", {
	version: 1,
	params: PLACE,
	hostAddress: () => Server(),
	admission: FileAdmitted,
	state: { now: whileFollowed(RepositoryNow) },
	methods: { refresh: method(obj({})) },
});

/** A file an agent just read or changed; `near`: some of the text it wrote, to find the place by. */
export const Touched = obj({
	machine: MachineId,
	path: str(),
	how: oneOf("read", "changed"),
	line: opt(int({ min: 1 })),
	near: opt(str({ max: 200 })),
});

/** A file an agent just touched (see `Touched`). */
export type Touched = Static<typeof Touched>;

/** What a session's agents touch, as it happens. */
export const AgentFiles = workspacePlugin.remote("agent-files", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	events: { touched: Touched },
	ticks: { read: { gives: ["touched"] } },
});
