// References to what a workspace shows, as `workspace://` addresses: one grammar for the person's context, the agent's
// tools and the links in its answers. Pure. An address is read at trust boundaries (a send, a tool call, an answer's
// text), so `parseRef` refuses what isn't exactly one: a path climbing out by `..`, a separator hidden in an escape.
//
//   workspace://file/src/a.ts#L10-L20     a file where the conversation works, some lines of it
//   workspace://file//etc/hosts           a full path (C:/… and //server/share/… on Windows)
//   workspace://changes/  …/changes/src   the uncommitted changes, all or below a path
//   workspace://terminal/<id>             a terminal's output as far as it is kept
//   workspace://terminal/<id>/command/4   one command run in it: its text, output and exit code
//   workspace://terminal/<id>/failed      the last command that failed there, as of the read
//   workspace://browser/<id>              a web page of the session, as an outline of what is on it
//   workspace://browser/<id>/console      its console; also /network, /selection, /screenshot
//   workspace://browser/<id>/element/<s>  one element of it, by its CSS selector
//   workspace://snapshot/<id>             what a reference read once, kept as it was

/** What an address names. A path is written with `/`: relative to where the conversation works, or full. */
export type Ref =
	| { readonly kind: "file"; readonly path: string; readonly lines?: Lines }
	| { readonly kind: "changes"; readonly path?: string }
	| { readonly kind: "terminal"; readonly terminal: string; readonly part: TerminalPart }
	| { readonly kind: "browser"; readonly page: string; readonly part: BrowserPart }
	| { readonly kind: "snapshot"; readonly id: string };

/** What of a web page: what is on it, one element, its console or requests, what is selected, its picture. */
export type BrowserPart =
	| { readonly kind: "page" | (typeof PAGE_PARTS)[number] }
	| { readonly kind: "element"; readonly selector: string };

const PAGE_PARTS = ["console", "network", "selection", "screenshot"] as const;

/** What of a terminal: all its output, a command by its number, or the last one that failed. */
export type TerminalPart =
	| { readonly kind: "all" }
	| { readonly kind: "command"; readonly n: number }
	| { readonly kind: "failed" };

/** Lines of a file, 1-based, both ends included. */
export type Lines = { readonly from: number; readonly to: number };

const SCHEME = "workspace://";

/** The longest address: a path of 4096 characters, escaped where it needs to be. */
export const URI_MAX = 8192;

/** `ref`'s address. */
export function formatRef(ref: Ref): string {
	switch (ref.kind) {
		case "file": {
			const lines =
				ref.lines === undefined
					? ""
					: `#L${ref.lines.from}${ref.lines.to === ref.lines.from ? "" : `-L${ref.lines.to}`}`;
			return `${SCHEME}file/${escaped(ref.path)}${lines}`;
		}
		case "changes":
			return `${SCHEME}changes/${ref.path === undefined ? "" : escaped(ref.path)}`;
		case "terminal": {
			const { part } = ref;
			const rest = part.kind === "all" ? "" : part.kind === "failed" ? "/failed" : `/command/${part.n}`;
			return `${SCHEME}terminal/${ref.terminal}${rest}`;
		}
		case "browser": {
			const { part } = ref;
			const rest =
				part.kind === "page"
					? ""
					: part.kind === "element"
						? `/element/${escaped(part.selector)}`
						: `/${part.kind}`;
			return `${SCHEME}browser/${ref.page}${rest}`;
		}
		case "snapshot":
			return `${SCHEME}snapshot/${ref.id}`;
	}
}

/** What address `uri` names, or `undefined` when it is none. */
export function parseRef(uri: string): Ref | undefined {
	if (uri.length > URI_MAX || !uri.startsWith(SCHEME)) return undefined;
	const [address = "", fragment, ...more] = uri.slice(SCHEME.length).split("#");
	const slash = address.indexOf("/");
	if (slash < 0 || more.length > 0) return undefined;
	const rest = address.slice(slash + 1);
	switch (address.slice(0, slash)) {
		case "file": {
			const path = pathIn(rest);
			if (path === undefined) return undefined;
			if (fragment === undefined) return { kind: "file", path };
			const lines = linesIn(fragment);
			return lines === undefined ? undefined : { kind: "file", path, lines };
		}
		case "changes": {
			if (fragment !== undefined) return undefined;
			if (rest === "") return { kind: "changes" };
			const path = pathIn(rest);
			return path === undefined ? undefined : { kind: "changes", path };
		}
		case "terminal": {
			const found = /^([A-Za-z0-9_-]{1,64})(?:\/(failed)|\/command\/([1-9]\d{0,8}))?$/.exec(rest);
			if (fragment !== undefined || found?.[1] === undefined) return undefined;
			const [, terminal, failed, n] = found;
			if (failed !== undefined) return { kind: "terminal", terminal, part: { kind: "failed" } };
			return {
				kind: "terminal",
				terminal,
				part: n === undefined ? { kind: "all" } : { kind: "command", n: Number(n) },
			};
		}
		case "browser": {
			const found = /^([A-Za-z0-9_-]{1,64})(?:\/([a-z]+))?(?:\/(.+))?$/.exec(rest);
			if (fragment !== undefined || found?.[1] === undefined) return undefined;
			const [, page, named, text] = found;
			if (named === "element" && text !== undefined) {
				const selector = decoded(text);
				return selector === undefined ? undefined : { kind: "browser", page, part: { kind: "element", selector } };
			}
			if (named === undefined && text === undefined) return { kind: "browser", page, part: { kind: "page" } };
			const kind = PAGE_PARTS.find((each) => each === named);
			return kind === undefined || text !== undefined ? undefined : { kind: "browser", page, part: { kind } };
		}
		case "snapshot":
			return fragment === undefined && /^[0-9a-f-]{36}$/.test(rest) ? { kind: "snapshot", id: rest } : undefined;
		default:
			return undefined;
	}
}

/** The words for `ref` in a chip: a file's name with its lines. */
export function refLabel(ref: Ref): string {
	switch (ref.kind) {
		case "file": {
			const name = ref.path.slice(ref.path.lastIndexOf("/") + 1);
			if (ref.lines === undefined) return name;
			const { from, to } = ref.lines;
			return from === to ? `${name}:${from}` : `${name}:${from}-${to}`;
		}
		case "changes":
			return ref.path ?? "";
		case "terminal":
			return ref.part.kind === "command" ? `#${ref.part.n}` : ref.terminal.slice(-6);
		case "browser":
			return ref.part.kind === "element" ? ref.part.selector.slice(-40) : ref.page.slice(-6);
		case "snapshot":
			return ref.id.slice(-6);
	}
}

/**
 * The path a reference writes for full path `path` as its machine spells it: relative to full folder `folder` when it is
 * below it, with `/` between names. A Windows path is compared without case.
 */
export function refPath(path: string, folder: string | undefined): string {
	const full = slashed(path);
	if (folder === undefined) return full;
	const root = `${slashed(folder).replace(/\/$/, "")}/`;
	const same = isWindows(full) ? full.toLowerCase().startsWith(root.toLowerCase()) : full.startsWith(root);
	return same && full.length > root.length ? full.slice(root.length) : full;
}

/** Whether path `path` of a reference is a full one. */
export function isFullRefPath(path: string): boolean {
	return path.startsWith("/") || isWindows(path);
}

function isWindows(path: string): boolean {
	return /^[A-Za-z]:\//.test(path) || path.startsWith("//");
}

/** A Windows path's `\` as `/`; a POSIX path as it is, where `\` is a letter like any other. */
function slashed(path: string): string {
	return /^([A-Za-z]:\\|\\\\)/.test(path) ? path.replaceAll("\\", "/") : path;
}

function escaped(path: string): string {
	return path
		.split("/")
		.map((name) =>
			encodeURIComponent(name)
				.replaceAll("%3A", ":")
				.replace(/[()'*!]/g, percent),
		)
		.join("/");
}

function percent(char: string): string {
	return `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
}

/** The selector `text` writes, or `undefined` for a malformed escape. */
function decoded(text: string): string | undefined {
	try {
		return decodeURIComponent(text);
	} catch {
		return undefined;
	}
}

/** The path `text` writes, or `undefined`: a malformed escape, no name, `.` or `..`, a control character, a hidden `/`. */
function pathIn(text: string): string | undefined {
	const names: string[] = [];
	for (const part of text.split("/")) {
		let name: string;
		try {
			name = decodeURIComponent(part);
		} catch {
			return undefined;
		}
		// biome-ignore lint/suspicious/noControlCharactersInRegex: a control character is what is refused.
		if (name === "." || name === ".." || /[/\u0000-\u001f\u007f]/.test(name)) return undefined;
		names.push(name);
	}
	// Empty names only at the start: `/etc` writes one, `//server/share` two.
	const first = names.findIndex((name) => name !== "");
	if (first < 0 || first > 2 || names.slice(first).includes("")) return undefined;
	return names.join("/");
}

function linesIn(fragment: string): Lines | undefined {
	const found = /^L([1-9]\d{0,8})(?:-L([1-9]\d{0,8}))?$/.exec(fragment);
	if (found === null) return undefined;
	const from = Number(found[1]);
	const to = found[2] === undefined ? from : Number(found[2]);
	return to < from ? undefined : { from, to };
}

/** Why `text` names nothing, told to an agent with the address it most likely meant. */
export function noAddress(text: string): string {
	const path = text.replaceAll("\\", "/").replace(/^\.\//, "");
	const meant = /^([A-Za-z]:\/)?[^:?#]+\.\w+$/.test(path) ? path : "src/a.ts";
	return `${text} is no workspace:// address; a file is ${formatRef({ kind: "file", path: meant })}`;
}
