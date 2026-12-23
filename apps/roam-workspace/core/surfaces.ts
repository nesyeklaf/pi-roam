// The surfaces a workspace offers: the plugin registry's own, then every plugin's session views (`SessionParts`' side
// entries: Files, Changes, Terminals, Steps), so a view made for a session needs nothing more to show here.

import type { TableItem } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SessionPart, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { type Surface, Surfaces } from "../contract.web.ts";

/** Every surface by its name; `undefined` until the registries are there. */
export type SurfaceMap = ReadonlyMap<string, Surface>;

/** The surfaces now (see the file's head). */
export function useSurfaces(): SurfaceMap | undefined {
	const own = useRegistry(Surfaces);
	const parts = useRegistry(SessionParts);
	return useMemo(() => (own === undefined || parts === undefined ? undefined : surfaceMap(own, parts)), [own, parts]);
}

/** `own` and the side entries of `parts` by name; an own surface wins over a side entry of its name. */
export function surfaceMap(
	own: ReadonlyMap<string, TableItem<Surface>>,
	parts: readonly SessionPart[],
): ReadonlyMap<string, Surface> {
	const surfaces = new Map([...own].map(([name, { value }]) => [name, value]));
	for (const part of parts) {
		if (part.slot !== "side" || surfaces.has(part.part)) continue;
		surfaces.set(part.part, {
			surface: part.part,
			title: part.title,
			icon: part.icon,
			component: part.component,
			tabs: part.tabs,
			menu: part.opens === "menu",
			keepMounted: part.keepMounted,
			tabTitle: part.tabTitle,
		});
	}
	return surfaces;
}
