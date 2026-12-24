// Ask Pi about what the editor shows: the selected lines (else the whole file) go to the session's composer with a
// request, for the person to finish and send. Saved text goes as a live reference, which the agent reads itself; text
// not saved yet isn't on the disk for it to read, so it goes along as it is.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { RefSubject } from "../context/refs.ts";
import { formatRef, refPath } from "../context/uri.ts";
import type { FileBuffer } from "./buffer.ts";
import type { FileAt } from "./open-files.ts";

/** What a person asks about code. */
export const ASKS = ["ask", "explain", "refactor", "fix"] as const;

/** One of them (see `ASKS`). */
export type Ask = (typeof ASKS)[number];

/** The longest unsaved text that goes along. */
const QUOTE_MAX = 20_000;

/** What an ask brings to the composer: a reference to attach, or words to insert with the text itself. */
export type Asked =
	| { readonly kind: "ref"; readonly ref: RefSubject }
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "tooLong" };

/** What an ask about `buffer`'s selection (else all of it) takes along, for a conversation working at `location`. */
export function askedAbout(file: FileAt, buffer: FileBuffer, location: Location): Asked {
	const { dirty, selecting, from, to } = buffer.read();
	const path = refPath(file.path, location.folder);
	if (!dirty && file.machine === location.machine) {
		const lines = selecting ? { lines: { from, to } } : {};
		return { kind: "ref", ref: { uri: formatRef({ kind: "file", path, ...lines }), as: "live", at: location } };
	}
	const { doc } = buffer.state;
	const text = selecting ? doc.sliceString(doc.line(from).from, doc.line(to).to) : doc.toString();
	if (text.length > QUOTE_MAX) return { kind: "tooLong" };
	// A fence longer than any in the text, so the text can't end it.
	const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)));
	return { kind: "text", text: `${path}:${selecting ? `${from}-${to}` : "1"}\n${fence}\n${text}\n${fence}\n` };
}
