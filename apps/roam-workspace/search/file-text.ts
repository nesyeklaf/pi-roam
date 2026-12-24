// Words in the files where a conversation works, found by Git's own search, so what a project ignores stays out. The page's
// search and the agents' tool share it. A line of a secret's file is in no answer, nobody's.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { secretPath } from "../context/secrets.ts";

/** A line holding every word asked for: its file (from the folder searched, with `/`), its number and its text. */
export type FileLine = { readonly path: string; readonly line: number; readonly text: string };

/** What was found; `partial`: there is more than was looked at. */
export type FilesFound =
	| { readonly kind: "found"; readonly lines: readonly FileLine[]; readonly partial: boolean }
	/** Git isn't on the machine, or can't search there. */
	| { readonly kind: "none"; readonly why: string };

/** How many lines of one file are answered. */
const PER_FILE = 3;

/** How many files one search answers. */
const FILES_MAX = 40;

/** How much of Git's answer is read, in characters. */
const READ_MAX = 1024 * 1024;

/** The longest line answered. */
const LINE_MAX = 240;

/** The words `query` asks for. */
export function wordsIn(query: string): readonly string[] {
	return query
		.split(/\s+/)
		.filter((word) => word !== "")
		.slice(0, 8);
}

/** The lines below `folder` holding every word of `query`, whatever their case. */
export async function searchFileText(
	env: ExecutionEnv,
	folder: string,
	query: string,
	context: Context,
): Promise<FilesFound> {
	const words = wordsIn(query);
	if (words.length === 0) return { kind: "found", lines: [], partial: false };
	let printed = "";
	const patterns = words.flatMap((word, at) => (at === 0 ? ["-e", word] : ["--and", "-e", word]));
	// `--no-index`: also where there is no repository, and files Git doesn't know yet; ignored ones stay out.
	const ran = await env.exec(
		[
			"git",
			"-C",
			folder,
			"grep",
			"--no-index",
			"--exclude-standard",
			"-I",
			"-n",
			"-i",
			"-F",
			"-z",
			"--no-color",
			...patterns,
			"--",
			".",
			":(exclude,glob)**/node_modules/**",
			":(exclude,glob)**/.git/**",
		],
		{
			timeout: 15,
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout" && printed.length <= READ_MAX) printed += text;
			},
		},
		context,
	);
	if (!ran.ok) return { kind: "none", why: ran.error.message };
	// 1: nothing found.
	if (ran.value.exitCode !== 0 && ran.value.exitCode !== 1)
		return { kind: "none", why: "Git can't search this folder" };
	return linesIn(printed, printed.length > READ_MAX);
}

/** What `git grep -n -z` printed: path, line number and text, a NUL between them. */
export function linesIn(printed: string, cut: boolean): FilesFound {
	const files = new Map<string, FileLine[]>();
	let partial = cut;
	const all = printed.split("\n");
	// The last one may be half a line.
	for (const each of cut ? all.slice(0, -1) : all) {
		const [path = "", line = "", ...rest] = each.split("\0");
		if (!/^\d+$/.test(line) || secretPath(path) !== undefined) continue;
		const there = files.get(path);
		if (there === undefined && files.size >= FILES_MAX) {
			partial = true;
			continue;
		}
		const found = { path, line: Number(line), text: rest.join("\0").trim().slice(0, LINE_MAX) };
		if (there === undefined) files.set(path, [found]);
		else if (there.length < PER_FILE) there.push(found);
	}
	return { kind: "found", lines: [...files.values()].flat(), partial };
}
