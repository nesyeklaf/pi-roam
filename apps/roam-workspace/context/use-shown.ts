// Publishes what a session's workspace shows (`ShownNow`) while it is on the page: its state's text and its open files.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useMessageText, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo } from "react";
import type { Mode } from "../contract.ts";
import type { Arrangement } from "../core/layout.ts";
import type { SurfaceMap } from "../core/surfaces.ts";
import { type Shown, ShownNow, viewRef } from "./attached.ts";
import { stateText } from "./state.ts";

/** Publishes `arrangement` of `session` in `mode`; `surfaces` undefined: not known yet, nothing is published. */
export function usePublishShown(
	session: SessionId,
	mode: Mode,
	arrangement: Arrangement,
	surfaces: SurfaceMap | undefined,
	location: Location | undefined,
): void {
	const [, setShown] = usePageSlot(ShownNow, session);
	const text = useMessageText();
	const shown = useMemo((): Shown => {
		if (surfaces === undefined) return null;
		const refs = Object.values(arrangement.views).flatMap((view) => viewRef(view, location) ?? []);
		return {
			text: stateText(
				mode,
				arrangement,
				(view) => {
					const surface = surfaces.get(view.surface);
					return surface === undefined ? undefined : text(surface.title);
				},
				(view) => viewRef(view, location)?.uri,
			),
			files: refs,
		};
	}, [arrangement, surfaces, location, mode, text]);
	useEffect(() => setShown(shown), [shown, setShown]);
	// Gone from the page: nothing is in sight any more.
	useEffect(() => () => setShown(null), [setShown]);
}
