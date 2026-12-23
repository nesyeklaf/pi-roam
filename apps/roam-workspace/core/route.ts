// The app's piece of the address: the mode. Workspace Mode is the start, no segment.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { Mode } from "../contract.ts";

/** The segments naming `mode`. */
export function pieceOfMode(mode: Mode): readonly string[] {
	return mode === "review" ? ["review"] : [];
}

/** The app's route: its mode, nothing inside it. */
export const modeRoute: RouteShape<Mode> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: "workspace", inner: [] };
		return segments.length === 1 && segments[0] === "review" ? { value: "review", inner: [] } : undefined;
	},
	format: pieceOfMode,
};
