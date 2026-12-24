// The editor's and the explorer's objects on the server. Every path is checked as Pi Roam's Files checks it
// (`reachablePath`: after its links are followed, for Read inside the place's folders), and only Use writes.
//
// A save compares what the disk holds with what its writer started from, then writes in place, as the agents' tools do, so
// the file keeps its mode and its links. Saves of one file go one after another. Another program writing between the
// comparison and the write isn't seen: no file system here gives a compare-and-write.

import { createHash } from "node:crypto";
import {
	type Admission,
	type AdmitSelf,
	allow,
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	deny,
	type FacetHost,
	type FollowObserver,
	invalid,
	type JsonValue,
	type PiRoamPrincipal,
	type Self,
	type Static,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { foldersNow, PlaceFoldersOf, placeAccess, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { searchFileText } from "../search/file-text.ts";
import {
	EDIT_MAX,
	type FileAdmitted,
	FOLDER_MAX,
	type FolderNow,
	MARKS_MAX,
	type OnDisk,
	OpenFile,
	type RepositoryNow,
	TreeFolder,
	TreeRepository,
} from "./contract.ts";
import { repositoryIn } from "./git-status.ts";

type Place = { readonly workspace: WorkspaceId; readonly machine: MachineId; readonly path: string };
type Admitted = Static<typeof FileAdmitted>;

/** Serves the open files, the explorer's folders and repositories. */
export function serveEditorFiles(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		OpenFile,
		(place, _principal, admitted, self) => {
			const reach = reacher(place, admitted, self);
			const asked = self.writable(0);
			let last: Promise<unknown> = Promise.resolve();
			return {
				writable: constant(admitted.access === "use"),
				disk: self.follow(asked, (_asked, observer, ctx) => watched(reach, onDisk, sameOnDisk, observer, ctx)),
				read: async (_args, ctx) => {
					const read = await textAt(await reach(ctx), ctx);
					return read.kind === "text" ? { text: read.text, hash: read.hash } : null;
				},
				save: ({ text, base }, ctx) => {
					if (admitted.access !== "use") throw invalid("args", "editor: saving needs Use on the machine");
					const saving = last.then(async () => {
						const at = await reach(ctx);
						const now = await textAt(at, ctx);
						const holds = now.kind === "text" ? now.hash : now.kind === "gone" ? null : undefined;
						if (holds === undefined || holds !== base) return { kind: "changed" as const };
						const wrote = await at.host.env.writeFile(at.path, text, ctx);
						if (!wrote.ok) throw invalid("args", `editor: ${wrote.error.message}`);
						asked.set(asked.value + 1);
						return { kind: "saved" as const, hash: hashOf(Buffer.from(text)) };
					});
					last = saving.catch(() => {});
					return saving;
				},
				committed: async (_args, ctx) => {
					const at = await reach(ctx);
					const slash = Math.max(at.path.lastIndexOf("/"), at.path.lastIndexOf("\\"));
					const shown = await gitIn(
						at.host,
						at.path.slice(0, slash + 1),
						["show", `HEAD:./${at.path.slice(slash + 1)}`],
						ctx,
					);
					return shown === undefined ? null : { text: shown, hash: hashOf(Buffer.from(shown)) };
				},
				refresh: async () => {
					asked.set(asked.value + 1);
					return null;
				},
			};
		},
		{ admit },
	);
	host.serve(
		TreeFolder,
		(place, _principal, admitted, self) => {
			const reach = reacher(place, admitted, self);
			const asked = self.writable(0);
			const again = async () => {
				asked.set(asked.value + 1);
				return null;
			};
			return {
				folder: self.follow(asked, (_asked, observer, ctx) => watched(reach, folderNow, sameFolder, observer, ctx)),
				refresh: again,
				search: async ({ query }, ctx) => {
					const { host: at, path } = await reach(ctx);
					const found = await searchFileText(at.env, path, query, ctx);
					return found.kind === "none" ? found : { ...found, lines: [...found.lines] };
				},
				make: async ({ name, folder }, ctx) => {
					if (admitted.access !== "use") throw invalid("args", "editor: making a file needs Use on the machine");
					const { host: at, path } = await reach(ctx);
					const made = `${path.replace(/[\\/]$/, "")}${at.platform === "windows" ? "\\" : "/"}${name}`;
					const there = await at.env.exists(made, ctx);
					if (!there.ok) throw invalid("args", `editor: ${there.error.message}`);
					if (there.value) throw invalid("args", `editor: ${name} is there already`);
					const done = folder
						? await at.env.createDir(made, undefined, ctx)
						: await at.env.writeFile(made, "", ctx);
					if (!done.ok) throw invalid("args", `editor: ${done.error.message}`);
					await again();
					return { path: made };
				},
			};
		},
		{ admit },
	);
	host.serve(
		TreeRepository,
		(place, _principal, admitted, self) => {
			const reach = reacher(place, admitted, self);
			const asked = self.writable(0);
			return {
				now: self.follow(asked, async (_asked, _observer, ctx) => ({
					value: await repositoryNow(reach, ctx),
					detach: () => {},
				})),
				refresh: async () => {
					asked.set(asked.value + 1);
					return null;
				},
			};
		},
		{ admit },
	);
}

/** Lets in whom Pi Roam's Files lets in, with their access. */
function admit(place: Place, principal: PiRoamPrincipal, self: AdmitSelf): Watchable<Admission<Admitted>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(PEOPLE_ONLY);
	return self.derive([placeAccess(place, caller, self)], ([access]) =>
		access.kind === "none" ? deny(access.denial.text, access.denial.message) : ADMIT[access.kind],
	);
}

const ADMIT = { use: allow({ access: "use" as const }), read: allow({ access: "read" as const }) };
const PEOPLE_ONLY: Admission<never> = deny("editor: files are opened by people");

/** A place as it is reached now: its machine, and its path after its links. */
type At = { readonly host: MachineHost; readonly path: string };

/** Reaches `place` at each use, as far as `admitted` goes; a path that names nothing keeps its parent's real folder. */
function reacher(place: Place, { access }: Admitted, self: Self<PiRoamPrincipal>): (context: Context) => Promise<At> {
	const things = self.get(Things, {});
	const connections = self.registry(MachineConnections);
	const folders = access === "read" ? self.get(PlaceFoldersOf, place) : undefined;
	return async (context) => {
		const host = await reachMachine(things, connections.value, place.workspace, place.machine, context);
		if (host === undefined) throw invalid("args", "editor: the machine isn't there");
		const reach =
			folders === undefined
				? ({ kind: "use" } as const)
				: { kind: "read" as const, folders: await foldersNow(folders, context) };
		const there = await host.env.exists(place.path, context);
		if (there.ok && !there.value && access === "use") {
			const cut = Math.max(place.path.lastIndexOf("/"), place.path.lastIndexOf("\\"));
			const parent = await reachablePath(host, reach, place.workspace, place.path.slice(0, cut + 1), context);
			return { host, path: `${parent.replace(/[\\/]$/, "")}${place.path.slice(cut)}` };
		}
		return { host, path: await reachablePath(host, reach, place.workspace, place.path, context) };
	};
}

/**
 * Follows what `read` finds at a place: read once, then again at each change its watcher reports. The watcher is there
 * before the first read, so no change is missed; one that comes meanwhile is read right after.
 */
async function watched<T extends JsonValue>(
	reach: (context: Context) => Promise<At>,
	read: (at: At, context: Context) => Promise<T>,
	same: (a: T, b: T) => boolean,
	observer: FollowObserver<T>,
	ctx: Context,
) {
	const at = await reach(ctx);
	let [reading, stale, stopped] = [true, false, false];
	let last: T;
	const again = async (): Promise<void> => {
		if (stopped) return;
		if (reading) {
			stale = true;
			return;
		}
		reading = true;
		do {
			stale = false;
			const next: T = await read(at, ctx);
			if (stopped) return;
			if (!same(last, next)) {
				last = next;
				observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, ctx);
			}
		} while (stale);
		reading = false;
	};
	const watcher = await at.host.env.watch([{ path: at.path }], () => void again(), ctx);
	const first = await read(at, ctx);
	last = first;
	reading = false;
	// After Chord took the first value.
	if (stale) setTimeout(() => void again(), 0);
	return {
		value: first,
		detach: () => {
			stopped = true;
			if (watcher.ok) void watcher.value.stop(BACKGROUND_CONTEXT);
		},
	};
}

type Read =
	| { readonly kind: "text"; readonly text: string; readonly hash: string }
	| Exclude<OnDisk, { readonly kind: "text" }>;

/** The text at a place, byte for byte (a byte order mark and the line ends stay), or what is there instead. */
async function textAt({ host, path }: At, context: Context): Promise<Read> {
	const opened = await host.env.openBinaryReader(path, { noFollow: true }, context);
	if (!opened.ok) {
		if (opened.error.code === "not_found") return { kind: "gone" };
		if (opened.error.code === "is_directory") return { kind: "other", why: "folder" };
		return { kind: "failed", details: opened.error.message };
	}
	const reader = opened.value;
	try {
		const info = await reader.info(context);
		if (!info.ok) return { kind: "failed", details: info.error.message };
		if (info.value.size > EDIT_MAX) return { kind: "other", why: "large" };
		const bytes = await reader.read(0, info.value.size, context);
		if (!bytes.ok) return { kind: "failed", details: bytes.error.message };
		if (bytes.value.includes(0)) return { kind: "other", why: "binary" };
		try {
			return { kind: "text", text: UTF8.decode(bytes.value), hash: hashOf(bytes.value) };
		} catch {
			return { kind: "other", why: "binary" };
		}
	} finally {
		await reader.close(context);
	}
}

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function hashOf(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function onDisk(at: At, context: Context): Promise<OnDisk> {
	const read = await textAt(at, context);
	return read.kind === "text" ? { kind: "text", hash: read.hash } : read;
}

function sameOnDisk(a: OnDisk, b: OnDisk): boolean {
	if (a.kind === "text" && b.kind === "text") return a.hash === b.hash;
	if (a.kind === "other" && b.kind === "other") return a.why === b.why;
	return a.kind === "gone" && b.kind === "gone";
}

async function folderNow({ host, path }: At, context: Context): Promise<FolderNow> {
	const listed = await host.env.listDir(path, context);
	if (!listed.ok) return { kind: "failed", details: listed.error.message };
	const all = listed.value
		// Git's own folder is no part of the project's files.
		.filter(({ name }) => name !== ".git")
		.map(({ name, kind }) => ({ name, folder: kind === "directory", link: kind === "symlink" }))
		.sort((a, b) => Number(b.folder) - Number(a.folder) || (a.name < b.name ? -1 : 1));
	return { kind: "folder", path, entries: all.slice(0, FOLDER_MAX), more: Math.max(0, all.length - FOLDER_MAX) };
}

function sameFolder(a: FolderNow, b: FolderNow): boolean {
	if (a.kind !== "folder" || b.kind !== "folder") return false;
	return (
		a.more === b.more &&
		a.entries.length === b.entries.length &&
		a.entries.every((entry, i) => {
			const other = b.entries[i]!;
			return entry.name === other.name && entry.folder === other.folder && entry.link === other.link;
		})
	);
}

const NO_REPOSITORY: RepositoryNow = { kind: "none" };

async function repositoryNow(reach: (context: Context) => Promise<At>, context: Context): Promise<RepositoryNow> {
	const { host, path } = await reach(context);
	const root = await gitIn(host, path, ["rev-parse", "--show-toplevel"], context);
	if (root === undefined) return NO_REPOSITORY;
	const status = await gitIn(
		host,
		path,
		["status", "--porcelain=v1", "--branch", "-z", "--untracked-files=normal"],
		context,
	);
	return status === undefined ? NO_REPOSITORY : repositoryIn(root.replace(/\r?\n$/, ""), status, MARKS_MAX);
}

/**
 * What `git` prints in `folder`, or `undefined` when it fails or prints more than an editable file. A repository's own
 * settings can name a program for Git to run at a status (`core.fsmonitor`): opening a folder never runs it.
 */
async function gitIn(
	host: MachineHost,
	folder: string,
	args: readonly string[],
	context: Context,
): Promise<string | undefined> {
	let printed = "";
	const ran = await host.env.exec(
		["git", "-C", folder, "-c", "core.fsmonitor=false", "--no-optional-locks", ...args],
		{
			timeout: 20,
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout" && printed.length <= EDIT_MAX) printed += text;
			},
		},
		context,
	);
	return ran.ok && ran.value.exitCode === 0 && printed.length <= EDIT_MAX ? printed : undefined;
}
