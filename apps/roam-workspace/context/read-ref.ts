// What a reference holds, read on the session's worker through the environment its tools have (`ExecutionEnv`), so it is
// what a tool would read there. A secret is refused, whatever the project's policy: by the path as written and by the
// file it resolves to, which is opened without following a link again. Changes leave secret files out.

import { createHash } from "node:crypto";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { secretPath } from "./secrets.ts";
import type { Lines, Ref } from "./uri.ts";

/** A reference to something on the machine's disk now. */
export type DiskRef = Extract<Ref, { readonly kind: "file" | "changes" }>;

/** Which paths a session's agents are kept from beside secrets: whether full path `path` on the reference's machine is one. */
export type KeptFrom = (path: string) => boolean;

/** Why a reference can't be read, in fixed words the model reads. */
export type Unread = { readonly kind: "refused" | "failed"; readonly reason: string };

/** The largest file read here: a larger one is for the read tool, a part at a time. */
const FILE_MAX = 1024 * 1024;

/** The longest list of changed files and the longest diff read, in characters. */
const CHANGES_MAX = 1024 * 1024;

const NOT_FOUND: Unread = { kind: "failed", reason: "not found where this conversation works" };
const UNREADABLE: Unread = { kind: "failed", reason: "the machine could not read it" };
const NO_REPOSITORY: Unread = {
	kind: "failed",
	reason: "no Git repository with a commit where this conversation works",
};

/** The whole text `ref` names now: a file's (its lines, when it names some), or the changes as a diff. */
export async function readRef(
	ref: DiskRef,
	env: ExecutionEnv,
	keptFrom: KeptFrom,
	context: Context,
): Promise<{ readonly kind: "text"; readonly text: string } | Unread> {
	return ref.kind === "file"
		? readFile(ref.path, ref.lines, env, keptFrom, context)
		: readChanges(ref.path, env, keptFrom, context);
}

/** What `ref` names now by its metadata alone, in words. */
export async function refInfo(
	ref: DiskRef,
	env: ExecutionEnv,
	keptFrom: KeptFrom,
	context: Context,
): Promise<{ readonly kind: "info"; readonly about: string } | Unread> {
	if (ref.kind === "changes") {
		const changed = await changedFiles(ref.path, env, keptFrom, context);
		return changed.kind === "files" ? { kind: "info", about: `${changed.files.length} changed files` } : changed;
	}
	const real = await realPath(ref.path, env, keptFrom, context);
	if (real.kind !== "path") return real;
	const info = await env.fileInfo(real.path, context);
	if (!info.ok) return UNREADABLE;
	const { kind, size, mtimeMs } = info.value;
	return {
		kind: "info",
		about: kind === "directory" ? "a folder" : `${size} bytes, changed ${new Date(mtimeMs).toISOString()}`,
	};
}

/** SHA-256 of `text`, hex: tells whether a target is still what was read. */
export function hashOf(text: string): string {
	return createHash("sha256").update(text).digest("hex");
}

/** `text`'s lines `from` to `to` (1-based, both included). */
export function linesOf(text: string, { from, to }: Lines): string {
	return text
		.split("\n")
		.slice(from - 1, to)
		.join("\n");
}

/** The file `path` resolves to, unless it, or the path as written, is a secret, or it is kept from the agents. */
async function realPath(
	path: string,
	env: ExecutionEnv,
	keptFrom: KeptFrom,
	context: Context,
): Promise<{ readonly kind: "path"; readonly path: string } | Unread> {
	const secret = secretPath(path);
	if (secret !== undefined) return refused(secret);
	const real = await env.canonicalPath(path, context);
	if (!real.ok) return real.error.code === "not_found" ? NOT_FOUND : UNREADABLE;
	const hidden = secretPath(real.value);
	if (hidden === undefined && keptFrom(real.value)) return KEPT;
	return hidden === undefined ? { kind: "path", path: real.value } : refused(hidden);
}

const KEPT: Unread = { kind: "refused", reason: "it is a note kept from the agents" };

function refused(what: string): Unread {
	return { kind: "refused", reason: `it is ${what}: secrets are never read` };
}

async function readFile(
	path: string,
	lines: Lines | undefined,
	env: ExecutionEnv,
	keptFrom: KeptFrom,
	context: Context,
) {
	const real = await realPath(path, env, keptFrom, context);
	if (real.kind !== "path") return real;
	const opened = await env.openBinaryReader(real.path, { noFollow: true }, context);
	if (!opened.ok)
		return opened.error.code === "is_directory" ? { kind: "failed" as const, reason: "it is a folder" } : UNREADABLE;
	const reader = opened.value;
	try {
		const info = await reader.info(context);
		if (!info.ok) return UNREADABLE;
		if (info.value.size > FILE_MAX)
			return {
				kind: "failed" as const,
				reason: `it is ${info.value.size} bytes: read parts of it with your read tool`,
			};
		const bytes = await reader.read(0, info.value.size, context);
		if (!bytes.ok) return UNREADABLE;
		const text = textIn(bytes.value);
		if (text === undefined) return { kind: "failed" as const, reason: "it is no text" };
		return { kind: "text" as const, text: lines === undefined ? text : linesOf(text, lines) };
	} finally {
		await reader.close(context);
	}
}

/** `bytes` as text, or `undefined` when they are none: a NUL, or no UTF-8. */
function textIn(bytes: Uint8Array): string | undefined {
	if (bytes.includes(0)) return undefined;
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return undefined;
	}
}

type Changed = { readonly kind: "files"; readonly files: readonly string[]; readonly added: readonly string[] };

/** The files changed since the last commit, below `path` when given, and those Git doesn't know yet; no secret ones and none kept from the agents. */
async function changedFiles(
	path: string | undefined,
	env: ExecutionEnv,
	keptFrom: KeptFrom,
	context: Context,
): Promise<Changed | Unread> {
	const below = path === undefined ? [] : [path];
	const changed = await git(
		["diff", "--name-only", "--no-renames", "--relative", "-z", "HEAD", "--", ...below],
		env,
		context,
	);
	const added = await git(["ls-files", "--others", "--exclude-standard", "-z", "--", ...below], env, context);
	if (changed === undefined || added === undefined) return NO_REPOSITORY;
	// Below the folder Git ran in (`--relative`), so each full path is that folder's.
	const here = await env.canonicalPath(".", context);
	if (!here.ok) return UNREADABLE;
	const names = (list: string) =>
		list
			.split("\0")
			.filter((name) => name !== "" && secretPath(name) === undefined && !keptFrom(`${here.value}/${name}`));
	return { kind: "files", files: [...names(changed), ...names(added)], added: names(added) };
}

/** The changes as a diff; a file Git doesn't know yet is named, its text left to its own reference. */
async function readChanges(path: string | undefined, env: ExecutionEnv, keptFrom: KeptFrom, context: Context) {
	const changed = await changedFiles(path, env, keptFrom, context);
	if (changed.kind !== "files") return changed;
	const { files, added } = changed;
	const tracked = files.filter((file) => !added.includes(file));
	const diff =
		tracked.length === 0
			? ""
			: await git(
					[
						"diff",
						"--no-renames",
						"--relative",
						"--no-ext-diff",
						"--no-textconv",
						"--no-color",
						"HEAD",
						"--",
						...tracked,
					],
					env,
					context,
				);
	if (diff === undefined)
		return { kind: "failed" as const, reason: "the changes are too many: name a folder of them" };
	const fresh = added.length === 0 ? "" : `New files Git does not track yet:\n${added.join("\n")}\n`;
	return { kind: "text" as const, text: [diff, fresh].filter((part) => part !== "").join("\n") || "No changes." };
}

/**
 * What `git` prints in the conversation's folder; `undefined` when it fails or prints more than `CHANGES_MAX`. Paths go
 * as they are (`--literal-pathspecs`), without a shell; no program the repository's settings name for a status runs.
 */
async function git(args: readonly string[], env: ExecutionEnv, context: Context): Promise<string | undefined> {
	let printed = "";
	const ran = await env.exec(
		["git", "--literal-pathspecs", "--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
		{
			timeout: 20,
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout" && printed.length <= CHANGES_MAX) printed += text;
			},
		},
		context,
	);
	return ran.ok && ran.value.exitCode === 0 && printed.length <= CHANGES_MAX ? printed : undefined;
}
