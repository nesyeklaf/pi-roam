// Publishes what a session's workspace shows (`ShownNow`) while it is on the page: its state's text, its open files and the
// lines selected in them. A component of its own, so a selection growing renders nothing else of the workspace.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useMessageText, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Mode } from "../contract.ts";
import type { Arrangement, View } from "../core/layout.ts";
import type { SurfaceMap } from "../core/surfaces.ts";
import { fileKey, fileOf, openFiles } from "../editor/open-files.ts";
import { fileRef, type Shown, ShownNow } from "./attached.ts";
import type { RefSubject } from "./refs.ts";
import { stateText } from "./state.ts";

/** Publishes `arrangement` of `session` in `mode`; `surfaces` undefined: not known yet, nothing is published. */
export function PublishShown({
	session,
	mode,
	arrangement,
	surfaces,
	location,
}: {
	readonly session: SessionId;
	readonly mode: Mode;
	readonly arrangement: Arrangement;
	readonly surfaces: SurfaceMap | undefined;
	readonly location: Location | undefined;
}) {
	const [, setShown] = usePageSlot(ShownNow, session);
	const text = useMessageText();
	// What the editor knows of its files, as one text: a caret moving or a letter typed is no change of it.
	const files = useSyncExternalStore(openFiles.subscribe, () => editing(arrangement));
	const shown = useMemo((): Shown => {
		if (surfaces === undefined) return null;
		const known = new Map(
			files
				.split("\n\n")
				.map((each) => each.split("\t") as [string, string, string])
				.map(([key, ...rest]) => [key, rest]),
		);
		const refsOf = (view: View): readonly RefSubject[] => {
			const file = fileOf(view);
			if (file === undefined) return [];
			const [from, to] = (known.get(fileKey(file))?.[0] ?? "").split("-").map(Number);
			const whole = fileRef(file.machine, file.path, location);
			const lines = from && to ? fileRef(file.machine, file.path, location, { from, to }) : undefined;
			return [lines, whole].filter((ref) => ref !== undefined);
		};
		const unsaved = (view: View) => {
			const file = fileOf(view);
			return file !== undefined && known.get(fileKey(file))?.[1] === "unsaved";
		};
		return {
			text: stateText(
				mode,
				arrangement,
				(view) => {
					const surface = surfaces.get(view.surface);
					return surface === undefined ? undefined : text(surface.title);
				},
				(view) => {
					// The lines selected when there are some, else the file.
					const address = refsOf(view)[0]?.uri;
					return address !== undefined && unsaved(view) ? `${address} (unsaved edits)` : address;
				},
			),
			files: Object.values(arrangement.views).flatMap(refsOf),
		};
	}, [arrangement, surfaces, location, mode, text, files]);
	useEffect(() => setShown(shown), [shown, setShown]);
	// Gone from the page: nothing is in sight any more.
	useEffect(() => () => setShown(null), [setShown]);
	return null;
}

/** The selected lines and unsaved text of the arrangement's open files, as one text. */
function editing({ views }: Arrangement): string {
	return Object.values(views)
		.flatMap((view) => {
			const file = fileOf(view);
			const key = file === undefined ? undefined : fileKey(file);
			const shown = key === undefined ? undefined : openFiles.shown(key);
			if (shown === undefined) return [];
			return [`${key}\t${shown.selecting ? `${shown.from}-${shown.to}` : ""}\t${shown.dirty ? "unsaved" : ""}`];
		})
		.join("\n\n");
}
