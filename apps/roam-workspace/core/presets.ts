// The layouts a workspace starts from, each built of the same surfaces: named by their ids, so one whose plugin isn't there
// is left out of the grid and comes with it later. Plain data and one pure function.

import {
	activatePane,
	groupOf,
	groupsOf,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
} from "@earendil-works/pi-roam/v1/web/layout";
import type { Mode, Preset } from "../contract.ts";
import { type Arrangement, CHAT, openView, paneOf, type View } from "./layout.ts";

/** The surfaces the layouts name, by what they are for. */
export const SURFACE = {
	files: "eysen.workspace.explorer",
	terminals: "eysen.workspace.terminal",
	changes: "pi.vcs.changes",
	editor: "eysen.workspace.editor",
	browser: "eysen.workspace.browser",
	notes: "eysen.workspace.notes",
	thing: "eysen.workspace.thing",
} as const;

/** A part of a layout: tabs in one group (`"chat"` the chat), or parts beside or above each other with their shares. */
type Part =
	| { readonly tabs: readonly (keyof typeof SURFACE | "chat")[] }
	| { readonly direction: "row" | "column"; readonly parts: readonly (readonly [share: number, part: Part])[] };

const LAYOUTS: Readonly<Record<Preset | "review", Part>> = {
	development: {
		direction: "row",
		parts: [
			[0.2, { tabs: ["files"] }],
			[
				0.48,
				{
					direction: "column",
					parts: [
						[0.65, { tabs: ["editor"] }],
						[0.35, { tabs: ["terminals"] }],
					],
				},
			],
			[0.32, { tabs: ["chat"] }],
		],
	},
	research: {
		direction: "row",
		parts: [
			[
				0.65,
				{
					direction: "column",
					parts: [
						[0.65, { tabs: ["browser"] }],
						[0.35, { tabs: ["notes", "files"] }],
					],
				},
			],
			[0.35, { tabs: ["chat"] }],
		],
	},
	debugging: {
		direction: "row",
		parts: [
			[
				0.68,
				{
					direction: "column",
					parts: [
						[
							0.6,
							{
								direction: "row",
								parts: [
									[0.5, { tabs: ["browser"] }],
									[0.5, { tabs: ["editor", "changes"] }],
								],
							},
						],
						[0.4, { tabs: ["terminals"] }],
					],
				},
			],
			[0.32, { tabs: ["chat"] }],
		],
	},
	knowledge: {
		direction: "row",
		parts: [
			[0.26, { tabs: ["notes", "files"] }],
			[0.42, { tabs: ["editor"] }],
			[0.32, { tabs: ["chat"] }],
		],
	},
	review: {
		direction: "row",
		parts: [
			[0.62, { tabs: ["changes"] }],
			[0.38, { tabs: ["chat"] }],
		],
	},
};

/** The surfaces with a tab per piece. */
const EACH: ReadonlySet<string> = new Set<keyof typeof SURFACE>(["editor", "terminals", "browser"]);

/** The arrangement of built-in layout `name`, the chat in focus. */
export function presetArrangement(name: Preset | "review"): Arrangement {
	const views: Record<PaneId, View> = {};
	let groups = 0;
	const build = (part: Part): PaneNode => {
		if ("tabs" in part) {
			const panes = part.tabs.map((tab) => {
				if (tab === "chat") return CHAT;
				const view: View = {
					surface: SURFACE[tab],
					tabs: EACH.has(tab) ? "each" : "one",
					piece: [],
				};
				views[paneOf(view)] = view;
				return paneOf(view);
			});
			// Made here: each group's own id (`paneTree` gives every tree it makes the same one, for a tree of one group).
			const paneGroup = `${name}-${groups++}` as PaneGroupId;
			return { kind: "group", paneGroup, tabs: panes, active: panes[0] ?? null, pending: null };
		}
		return {
			kind: "split",
			direction: part.direction,
			children: part.parts.map(([, child]) => build(child)),
			sizes: part.parts.map(([share]) => share),
		};
	};
	const tree = build(LAYOUTS[name]);
	return { tree, views, focused: CHAT };
}

/**
 * Built-in layout `name` with what `now` has open: every tab in it. What the layout itself shows stays in sight, so a tab
 * comes in sight only where the layout shows its surface, those in sight now before the others.
 */
export function presetWith(name: Preset, now: Arrangement): Arrangement {
	const inSight = new Set(groupsOf(now.tree).map(({ active }) => active));
	const open = (Object.entries(now.views) as [PaneId, View][]).filter(
		([, view]) => view.tabs === "each" && view.piece.length > 0,
	);
	return open
		.sort(([a], [b]) => Number(inSight.has(a)) - Number(inSight.has(b)))
		.reduce((before, [pane, view]) => {
			const next = openView(before, view, { focus: false });
			const active = groupOf(next.tree, pane)?.active;
			const same = active !== undefined && active !== null && next.views[active]?.surface === view.surface;
			return same ? { ...next, tree: activatePane(next.tree, pane) } : next;
		}, presetArrangement(name));
}

/** What mode `mode` shows before the person arranged anything. */
export function firstArrangement(mode: Mode): Arrangement {
	return presetArrangement(mode === "review" ? "review" : "development");
}
