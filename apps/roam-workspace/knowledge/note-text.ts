// The texts and names of the notes Pi makes: daily notes by the vault's own Obsidian settings, clips of web pages and
// decision records. Pure.

import { appendedPath } from "@earendil-works/pi-roam/v1";
import { stringify } from "yaml";
import type { NewNote } from "./contract.ts";

/** What Obsidian's daily notes are set to, from the vault's `.obsidian/daily-notes.json`. */
export type DailySettings = { readonly folder: string; readonly format: string; readonly template: string };

/** Obsidian's own, for a vault that sets none. */
const DAILY: DailySettings = { folder: "", format: "YYYY-MM-DD", template: "" };

/** The daily notes' settings `text` (a file somebody else writes) holds; Obsidian's own for what it doesn't say. */
export function dailySettings(text: string | undefined): DailySettings {
	let given: unknown;
	try {
		given = text === undefined ? undefined : JSON.parse(text);
	} catch {
		given = undefined;
	}
	const said = (name: keyof DailySettings): string => {
		const value =
			typeof given === "object" && given !== null ? (given as Readonly<Record<string, unknown>>)[name] : undefined;
		return typeof value === "string" && value.trim() !== "" ? value.trim() : DAILY[name];
	};
	return { folder: trimmed(said("folder")), format: said("format"), template: trimmed(said("template")) };
}

function trimmed(path: string): string {
	return path.replace(/^\/+|\/+$/g, "");
}

/** The path of day `today`'s (`YYYY-MM-DD`) daily note; `undefined` for a format with more than a date's plain numbers. */
export function dailyPath({ folder, format }: DailySettings, today: string): string | undefined {
	const name = dated(format, today);
	return name === undefined ? undefined : `${folder === "" ? "" : `${folder}/`}${name}.md`;
}

/** `format` (Moment's) for `today`: `YYYY`, `YY`, `MM`, `M`, `DD`, `D` and text in `[]`. */
function dated(format: string, today: string): string | undefined {
	const [year = "", month = "", day = ""] = today.split("-");
	const parts: Readonly<Record<string, string>> = {
		YYYY: year,
		YY: year.slice(2),
		MM: month,
		M: String(Number(month)),
		DD: day,
		D: String(Number(day)),
	};
	let unknown = false;
	const name = format.replace(/\[([^\]]*)\]|([A-Za-z])\2*/g, (written, text: string | undefined) => {
		if (text !== undefined) return text;
		unknown ||= !Object.hasOwn(parts, written);
		return parts[written] ?? "";
	});
	return unknown ? undefined : name;
}

/** A new daily note's text: its template with Obsidian's placeholders filled in. */
export function dailyText(template: string, path: string, today: string, time: string): string {
	const title = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	return template.replace(
		/\{\{\s*(title|date|time)(?::([^}]*))?\s*\}\}/gi,
		(written, name: string, format: string | undefined) => {
			switch (name.toLowerCase()) {
				case "title":
					return title;
				case "date":
					return format === undefined ? today : (dated(format, today) ?? written);
				default:
					return format === undefined ? time : written;
			}
		},
	);
}

/** Where a new note goes and what it holds; `hash` is the clipped text's own (SHA-256, hex). */
export function newNote(
	note: NewNote,
	today: string,
	hash: (text: string) => string,
): { readonly path: string; readonly text: string } {
	switch (note.kind) {
		case "note":
			return { path: note.path, text: note.text };
		case "clip": {
			const { url, title, text } = note;
			const properties = { title, source: url, clipped: today, sha256: hash(text), tags: ["clip"] };
			return {
				path: `Clips/${fileName(title === "" ? url.replace(/^[a-z]+:\/\//i, "") : title)}.md`,
				text: `---\n${yaml(properties)}---\n\n${text.trimEnd()}\n`,
			};
		}
		case "decision": {
			const { title, context, decision, consequences } = note;
			const part = (heading: string, text: string | undefined) =>
				`\n## ${heading}\n\n${text === undefined ? "" : `${text.trim()}\n`}`;
			return {
				path: `Decisions/${today} ${fileName(title)}.md`,
				text: [
					`---\n${yaml({ status: "accepted", date: today, tags: ["decision"] })}---\n\n# ${title.replace(/\s+/g, " ")}\n`,
					part("Context", context),
					part("Decision", decision),
					part("Consequences", consequences),
				].join(""),
			};
		}
	}
}

function yaml(properties: Readonly<Record<string, unknown>>): string {
	return stringify(properties, { lineWidth: 0 });
}

/** `title` as a file's name: without what a file system or a link can't hold. */
export function fileName(title: string): string {
	const name = title
		// biome-ignore lint/suspicious/noControlCharactersInRegex: a file's name holds none.
		.replace(/[\u0000-\u001f\u007f<>:"/\\|?*#^[\]]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 100)
		.replace(/^\.+|[. ]+$/g, "");
	return name === "" ? "Untitled" : name;
}

/**
 * The path a note may be written to, from its vault: `.md` added when it isn't there; `undefined` for one that climbs out,
 * is hidden (Obsidian's own folder among them), or no system would take.
 */
export function notePath(path: string): string | undefined {
	const names = path.replaceAll("\\", "/").split("/");
	// biome-ignore lint/suspicious/noControlCharactersInRegex: a file's name holds none.
	const bad = /[\u0000-\u001f\u007f<>:"|?*]|^\.|[. ]$|^\s|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
	if (names.some((name) => name === "" || name.length > 200 || bad.test(name))) return undefined;
	const joined = names.join("/");
	return /\.md$/i.test(joined) ? joined : `${joined}.md`;
}

/** The day `now` is on where this runs, `YYYY-MM-DD`. */
export function localDay(now: Date): string {
	return [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
}

/** The time `now` is where this runs, `HH:MM`. */
export function localTime(now: Date): string {
	return `${two(now.getHours())}:${two(now.getMinutes())}`;
}

function two(n: number): string {
	return String(n).padStart(2, "0");
}

/** The full path of the note at `path` in the vault at `folder`. */
export function fullPathIn(folder: string, path: string): string {
	return appendedPath(folder, path) ?? path;
}

/** The name of the folder at full path `folder`: what a vault is called. */
export function folderName(folder: string): string {
	return folder.split(/[\\/]/).findLast((name) => name !== "") ?? folder;
}
