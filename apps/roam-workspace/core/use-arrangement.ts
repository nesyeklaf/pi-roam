// The arrangement a session's workspace shows in a mode, from its project's stored layouts, and every change of it. Changes
// compose on the latest value, so two in one press both hold. Nothing is written before the slot has read its record.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type SidePartToken, slotOf, useHost, usePageSlot, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import type { PaneEdit, PaneGroupId, PaneId } from "@earendil-works/pi-roam/v1/web/layout";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import {
	type SessionPart,
	SessionParts,
	type SessionSide,
	type SideOpenOptions,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useId, useMemo, useSyncExternalStore } from "react";
import { pagesNow, pageView } from "../browser/pages-now.ts";
import type { Mode, Preset } from "../contract.ts";
import { fileOf, isEdited } from "../editor/open-files.ts";
import {
	type Arrangement,
	closeViews,
	edited,
	focusPane,
	movedTo,
	type OpenHow,
	openView,
	paneOf,
	toggledZoom,
	type View,
} from "./layout.ts";
import { firstArrangement, presetArrangement, presetWith, SURFACE } from "./presets.ts";
import { Layouts, type SavedLayout, withoutSaved, withSaved } from "./project-layouts.ts";

/** What changes the arrangement; one object while the project and the mode stay. */
export type ArrangementActions = {
	edit(edit: PaneEdit): void;
	focus(pane: PaneId): void;
	close(panes: readonly PaneId[]): void;
	open(view: View, how: OpenHow): void;
	piece(pane: PaneId, piece: readonly string[]): void;
	zoom(): void;
	/** A built-in layout, or the mode's first one when none is named. */
	preset(name?: Preset): void;
	/** A built-in layout, with what is open kept open. */
	rearrange(name: Preset): void;
	restore(layout: SavedLayout): void;
	save(name: string): void;
	forget(name: string): void;
};

/** The arrangement of `mode` in project `project`, the saved layouts and the changes; `ready` once the record was read. */
export function useArrangement(project: WorkspaceId, mode: Mode) {
	const [layouts, setLayouts] = usePageSlot(Layouts, project);
	const slot = slotOf(useHost(), Layouts, project);
	const ready = useSyncExternalStore(slot.subscribe, slot.ready);
	const first = useMemo(() => firstArrangement(mode), [mode]);
	const act = useMemo((): ArrangementActions => {
		const change = (next: (now: Arrangement) => Arrangement) =>
			setLayouts((before) => {
				const now = before[mode] ?? first;
				const after = next(now);
				return after === now ? before : { ...before, [mode]: after };
			});
		return {
			edit: (edit) => change((now) => edited(now, edit)),
			focus: (pane) => change((now) => focusPane(now, pane)),
			close: (panes) =>
				change((now) => closeViews(now, panes, [SURFACE.editor, SURFACE.terminals, SURFACE.browser])),
			open: (view, how) => change((now) => openView(now, view, how)),
			piece: (pane, piece) => change((now) => movedTo(now, pane, piece)),
			zoom: () => change(toggledZoom),
			preset: (name) =>
				change(() => withPage(name === undefined ? firstArrangement(mode) : presetArrangement(name))),
			rearrange: (name) => change((now) => withPage(presetWith(name, now))),
			restore: ({ arrangement }) => change(() => arrangement),
			save: (name) => setLayouts((before) => withSaved(before, name, before[mode] ?? first)),
			forget: (name) => setLayouts((before) => withoutSaved(before, name)),
		};
	}, [setLayouts, mode, first]);
	return { arrangement: layouts[mode] ?? first, saved: layouts.saved, ready, act };
}

/** `now` with the session's last web page in a browser that shows none yet: a layout with a browser is for looking at it. */
function withPage(now: Arrangement): Arrangement {
	const page = [...pagesNow.all().keys()].at(-1);
	return page === undefined || now.views[paneOf(pageView())] === undefined
		? now
		: openView(now, pageView(page), { focus: false });
}

/** What the workspace offers the views in it to open others (`useSessionSide`): a session view by its token, or a thing. */
export function useWorkspaceSide(act: ArrangementActions): SessionSide {
	const area = useId();
	const parts = useRegistry(SessionParts);
	return useMemo(
		(): SessionSide => ({
			area,
			open: (target: SidePartToken<unknown> | ThingId, value?: unknown, options?: SideOpenOptions) => {
				// The overloads' two forms: a thing's id (a text) with its options, or an entry's token, value, options.
				if (typeof target === "string") {
					act.open({ surface: SURFACE.thing, tabs: "each", piece: [target] }, howOf(value as SideOpenOptions));
					return;
				}
				const part = parts?.find((each) => each.slot === "side" && each.part === target.part);
				if (part?.slot === "side") act.open(ownView(viewOfPart(part, value)), howOf(options));
			},
		}),
		[area, parts, act],
	);
}

/** The view of side entry `part` at `value` (none: its start). */
function viewOfPart(part: Extract<SessionPart, { slot: "side" }>, value: unknown): View {
	return { surface: part.part, tabs: part.tabs, piece: value === undefined ? [] : part.pieceOf(value) };
}

/**
 * The workspace's own view of what Pi Roam's `view` shows: a terminal's tab, a text file's editor. What a viewer shows
 * better (a picture, a PDF) stays in Pi Roam's File pane.
 */
function ownView(view: View): View {
	if (view.surface === TerminalsPane.part) return { surface: SURFACE.terminals, tabs: "each", piece: view.piece };
	const file = view.surface === FilePane.part ? fileOf(view) : undefined;
	return file !== undefined && isEdited(file.path)
		? { surface: SURFACE.editor, tabs: "each", piece: view.piece }
		: view;
}

/** A session view's open options as the arrangement takes them: with the focus unless told otherwise. */
function howOf(options: SideOpenOptions | undefined): OpenHow {
	return { focus: options?.focus !== false, pending: options?.pending === true };
}

/** A pane's "+": what `surface` opens in `group`. */
export function addTo(group: PaneGroupId): OpenHow {
	return { focus: true, group };
}
