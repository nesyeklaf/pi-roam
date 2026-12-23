// What goes with a session's next message besides its words, on the page: the references attached and whether the
// workspace's state goes along. Kept per person and device, so a reload loses nothing. And what the workspace shows now,
// for the context bar and the `@` list, which may show outside it.

import { arr, bool, checkValue, nul, obj, resolvedPath, segmentsPath, str, union } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import type { View } from "../core/layout.ts";
import { workspaceWeb } from "../web-plugin.ts";
import { RefSubject, STATE_MAX } from "./refs.ts";
import { formatRef, parseRef, refPath } from "./uri.ts";

/** How many references one message takes from the bar. */
export const REFS_MAX = 20;

const AttachedSchema = obj({
	refs: arr(RefSubject, { max: REFS_MAX }),
	/** Whether the workspace's state goes along when it changed. */
	state: bool(),
	/** The state as last sent: the same isn't sent again. */
	said: union([str({ max: STATE_MAX }), nul()]),
});

/** What a session's next message takes along. */
export type Attached = { readonly refs: readonly RefSubject[]; readonly state: boolean; readonly said: string | null };

const NOTHING: Attached = { refs: [], state: true, said: null };

/** What each session's next message takes along, by its session. */
export const AttachedRefs = workspaceWeb.pageSlot<Attached>("attached", {
	initial: NOTHING,
	stored: {
		version: 1,
		// Browser storage, a trust boundary: checked as a whole, else as it starts.
		parse: (value) => (checkValue(AttachedSchema, value) === undefined ? (value as Attached) : undefined),
	},
});

/** What a session's workspace shows now: its state's text and the files open in it (`null`: it isn't on the page). */
export type Shown = { readonly text: string; readonly files: readonly RefSubject[] } | null;

/** What each session's workspace shows now, by its session. */
export const ShownNow = workspaceWeb.pageSlot<Shown>("shown", { initial: null });

/** `before` with `ref` attached: once, and no more than `REFS_MAX`. */
export function withRef(before: Attached, ref: RefSubject): Attached {
	if (before.refs.length >= REFS_MAX || before.refs.some((each) => each.uri === ref.uri)) return before;
	return { ...before, refs: [...before.refs, ref] };
}

/** `after` with what `taken` gave a send that did not go: its references first, those attached meanwhile after them. */
export function givenBack(after: Attached, taken: Attached): Attached {
	return after.refs.reduce(withRef, { ...after, refs: taken.refs, said: taken.said });
}

/** `before` without the reference at `uri`. */
export function withoutRef(before: Attached, uri: string): Attached {
	return { ...before, refs: before.refs.filter((each) => each.uri !== uri) };
}

/** `before` with the reference at `uri` going the other way: live, or as a snapshot. */
export function withOtherMode(before: Attached, uri: string): Attached {
	const refs = before.refs.map((each) =>
		each.uri === uri ? { ...each, as: each.as === "live" ? ("snapshot" as const) : ("live" as const) } : each,
	);
	return { ...before, refs };
}

/** The live reference to file `path` on `machine`, for a conversation working at `location`; none on another machine. */
export function fileRef(machine: string, path: string, location: Location | undefined): RefSubject | undefined {
	if (location === undefined || location.machine !== machine) return undefined;
	return { uri: formatRef({ kind: "file", path: refPath(path, location.folder) }), as: "live", at: location };
}

/** The live reference to the file `view` shows, when it is a file's. */
export function viewRef(view: View, location: Location | undefined): RefSubject | undefined {
	if (view.surface !== FilePane.part) return undefined;
	// The File pane's piece: the machine, then the path's segments.
	const [machine, ...segments] = view.piece;
	const path = segmentsPath(segments);
	return machine === undefined || path === undefined ? undefined : fileRef(machine, path, location);
}

/** The machine and full path file address `uri` names at `location`, for the File pane. */
export function fileAt(
	uri: string,
	location: Location | undefined,
): { readonly machine: MachineId; readonly path: string } | undefined {
	const ref = parseRef(uri);
	if (ref?.kind !== "file" || location === undefined) return undefined;
	const path = resolvedPath(location.folder, ref.path);
	return path === undefined ? undefined : { machine: location.machine, path };
}
