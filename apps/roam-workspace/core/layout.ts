// A workspace's arrangement as plain data and pure functions: the pane tree of the layout plugin's grid, the view each pane
// shows (a surface at its piece) and the pane in focus. The chat's pane is always there and never closes. A view whose
// surface the registry lacks (its plugin off) keeps its place in the stored tree; the grid just doesn't draw it.

import {
	activatePane,
	applyPaneEdit,
	closePanes,
	groupOf,
	groupsOf,
	keepPanes,
	openPane,
	type PaneEdit,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	panesOf,
	parsePaneTree,
	replacePane,
	splitPane,
	zoomedGroup,
	zoomPane,
} from "@earendil-works/pi-roam/v1/web/layout";

/** What a pane shows: a surface by its name, whether it has a tab per piece, and its last piece. */
export type View = {
	readonly surface: string;
	readonly tabs: "one" | "each";
	readonly piece: readonly string[];
};

/** An arrangement: the tree, each pane's view but the chat's, and the pane in focus. */
export type Arrangement = {
	readonly tree: PaneNode;
	readonly views: Readonly<Record<PaneId, View>>;
	readonly focused: PaneId;
};

/** The chat's pane. */
export const CHAT = "chat" as PaneId;

/** How a view opens (see `openView`). */
export type OpenHow = {
	/** The new view takes the focus; else it is a tab behind the one the person looks at. */
	readonly focus: boolean;
	/** Without the focus: it still comes in sight, unless the person works in that group. */
	readonly show?: boolean;
	/** It is its group's preview: the next one takes its place. */
	readonly pending?: boolean;
	/** The group it goes into; left out: the rule's. */
	readonly group?: PaneGroupId;
	/** A new view gets a pane of its own, at that edge of the one showing `from`. */
	readonly split?: { readonly from: View; readonly edge: "right" | "bottom" };
};

/** The pane of `view`: one per surface, or one per piece (each segment encoded, so no `/` joins two). */
export function paneOf(view: View): PaneId {
	// Made here: the arrangement's pane ids.
	if (view.tabs === "one") return `view:${view.surface}` as PaneId;
	return `view:${[view.surface, ...view.piece.map(encodeURIComponent)].join("/")}` as PaneId;
}

/**
 * `now` with `view` open. One open already stays where it is, at `view`'s piece. A new one goes into `how.group`, else the
 * group holding its surface's other tabs, else the focused group unless that is the chat's, else the first group without
 * the chat, else a new group beside the chat. Without `focus` it covers what a group shows only when `how.show` asks it to.
 * A surface's empty pane (one with a tab per piece, at no piece yet) gives its place to the first piece; asked for by
 * itself and not for a group, a tab the surface has already stands in for it.
 */
export function openView(now: Arrangement, view: View, how: OpenHow): Arrangement {
	const { split, ...rest } = how;
	const beside = split === undefined ? undefined : groupOf(now.tree, paneOf(split.from));
	if (split !== undefined && beside !== undefined && groupOf(now.tree, paneOf(view)) === undefined)
		return splitOff(openView(now, view, { ...rest, group: beside.paneGroup }), paneOf(view), split.edge);
	if (view.tabs === "each" && view.piece.length === 0 && how.group === undefined) {
		const any = panesOf(now.tree).findLast((each) => now.views[each]?.surface === view.surface);
		if (any !== undefined) return how.focus ? focusPane(now, any) : now;
	}
	const pane = paneOf(view);
	const views = { ...now.views, [pane]: view };
	const there = groupOf(now.tree, pane);
	if (there !== undefined) {
		if (how.focus) return { tree: activatePane(now.tree, pane), views, focused: pane };
		const shows = how.show === true && !there.tabs.includes(now.focused);
		return shows ? { ...now, tree: activatePane(now.tree, pane), views } : { ...now, views };
	}
	const empty = paneOf({ ...view, piece: [] });
	const place =
		view.tabs === "each" && pane !== empty && how.group === undefined ? groupOf(now.tree, empty) : undefined;
	if (place !== undefined) {
		const taken = { ...now, tree: replacePane(now.tree, empty, pane), views: without(views, [empty]) };
		const focused = how.focus || now.focused === empty ? pane : now.focused;
		return { ...taken, tree: how.focus ? activatePane(taken.tree, pane) : taken.tree, focused };
	}
	const groups = groupsOf(now.tree);
	const into =
		groups.find((group) => group.paneGroup === how.group) ??
		groups.find((group) => group.tabs.some((tab) => now.views[tab]?.surface === view.surface)) ??
		groups.find((group) => group.tabs.includes(now.focused) && !group.tabs.includes(CHAT)) ??
		groups.find((group) => !group.tabs.includes(CHAT));
	if (into === undefined) {
		const tree = openPane(now.tree, pane, CHAT);
		return { tree, views, focused: how.focus ? pane : now.focused };
	}
	const shows = how.focus || (how.show === true && !into.tabs.includes(now.focused));
	const active = shows ? pane : (into.active ?? pane);
	const focused = how.focus ? pane : now.focused;
	const before = into.pending;
	if (how.pending !== true || before === null) {
		const pending = how.pending === true ? pane : before;
		const tree = withGroup(now.tree, { ...into, tabs: [...into.tabs, pane], active, pending });
		return { tree, views, focused };
	}
	// The group's preview gives its place to the new one, also in sight where it was shown.
	const replaced = replacePane(now.tree, before, pane);
	return {
		tree: shows ? activatePane(replaced, pane) : replaced,
		views: without(views, [before]),
		focused: before === now.focused ? pane : focused,
	};
}

/**
 * `now` without the views `panes` (never the chat), the focus where the layout's `closePanes` puts it. The last piece of
 * each surface in `stay` leaves its empty pane, so the next one opens where the others were.
 */
export function closeViews(now: Arrangement, panes: readonly PaneId[], stay: readonly string[] = []): Arrangement {
	let left = now;
	let closing = panes.filter((pane) => pane !== CHAT && now.views[pane] !== undefined);
	if (closing.length === 0) return now;
	for (const surface of stay) {
		const others = Object.entries(now.views).filter(([, view]) => view.surface === surface);
		const last = closing.findLast((pane) => {
			const view = now.views[pane];
			return view?.surface === surface && view.piece.length > 0;
		});
		if (last === undefined || others.some(([pane]) => !closing.includes(pane as PaneId))) continue;
		left = emptied(left, last, surface);
		closing = closing.filter((pane) => pane !== last && pane !== paneOf({ surface, tabs: "each", piece: [] }));
	}
	if (closing.length === 0) return left;
	const { tree, focus } = closePanes(left.tree, closing, left.focused);
	return { tree, views: without(left.views, closing), focused: focus ?? CHAT };
}

/** `now` with `surface`'s empty pane in the place of its pane `pane`; one that is there already goes. */
function emptied(now: Arrangement, pane: PaneId, surface: string): Arrangement {
	const view: View = { surface, tabs: "each", piece: [] };
	const empty = paneOf(view);
	const there = now.views[empty] === undefined ? now : closeViews(now, [empty]);
	return {
		tree: replacePane(there.tree, pane, empty),
		views: { ...without(there.views, [pane]), [empty]: view },
		focused: there.focused === pane ? empty : there.focused,
	};
}

/** `now` with the person's edit of the grid; `now` itself when it no longer fits. */
export function edited(now: Arrangement, edit: PaneEdit): Arrangement {
	const tree = applyPaneEdit(now.tree, edit);
	return tree === now.tree ? now : { ...now, tree };
}

/** `now` with `pane` in focus and in sight; `now` itself when it isn't open or is in focus already. */
export function focusPane(now: Arrangement, pane: PaneId): Arrangement {
	const group = groupOf(now.tree, pane);
	if (group === undefined || (now.focused === pane && group.active === pane)) return now;
	return { ...now, tree: activatePane(now.tree, pane), focused: pane };
}

/** `now` with `pane` moved to `piece` inside itself; a surface with a tab per piece opens the piece's own tab. */
export function movedTo(now: Arrangement, pane: PaneId, piece: readonly string[]): Arrangement {
	const view = now.views[pane];
	if (view === undefined) return now;
	if (view.tabs === "each") return openView(now, { ...view, piece }, { focus: true });
	return { ...now, views: { ...now.views, [pane]: { ...view, piece } } };
}

/** `now` with the focused group filling the grid, or every pane back when one does already. */
export function toggledZoom(now: Arrangement): Arrangement {
	return { ...now, tree: zoomPane(now.tree, zoomedGroup(now.tree) === undefined ? now.focused : null) };
}

/** `now` with `pane` split off to `edge` of its own group (nothing for a group's only tab). */
export function splitOff(now: Arrangement, pane: PaneId, edge: "right" | "bottom"): Arrangement {
	const group = groupOf(now.tree, pane);
	if (group === undefined) return now;
	return { ...now, tree: splitPane(now.tree, pane, group.paneGroup, edge), focused: pane };
}

/**
 * A stored arrangement read back (a trust boundary: browser storage holds what any version wrote), or `undefined` when it
 * is none: a tree holding the chat, and each view under its own pane's id; panes without a view, and views without a pane, go.
 */
export function parseArrangement(value: unknown): Arrangement | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { tree, views, focused } = value as Record<string, unknown>;
	const parsed = parsePaneTree(tree);
	if (parsed === undefined || typeof views !== "object" || views === null) return undefined;
	const read: Record<PaneId, View> = {};
	for (const [key, stored] of Object.entries(views)) {
		const view = parseView(stored);
		if (view !== undefined && paneOf(view) === key) read[key as PaneId] = view;
	}
	const kept = keepPanes(parsed, (pane) => pane === CHAT || Object.hasOwn(read, pane));
	if (kept === null || groupOf(kept, CHAT) === undefined) return undefined;
	const panes = new Set<string>(panesOf(kept));
	return {
		tree: kept,
		views: Object.fromEntries(Object.entries(read).filter(([pane]) => panes.has(pane))),
		focused: typeof focused === "string" && panes.has(focused) ? (focused as PaneId) : CHAT,
	};
}

/** A stored view, or `undefined` when it isn't one. */
function parseView(value: unknown): View | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { surface, tabs, piece } = value as Record<string, unknown>;
	if (typeof surface !== "string" || surface === "" || (tabs !== "one" && tabs !== "each")) return undefined;
	if (!Array.isArray(piece) || !piece.every((segment) => typeof segment === "string")) return undefined;
	return { surface, tabs, piece };
}

/** `views` without `panes`. */
function without(views: Arrangement["views"], panes: readonly PaneId[]): Arrangement["views"] {
	return Object.fromEntries(Object.entries(views).filter(([pane]) => !panes.includes(pane as PaneId)));
}

/** `tree` with `group` in the place of the group of its id. */
function withGroup(tree: PaneNode, group: Extract<PaneNode, { kind: "group" }>): PaneNode {
	if (tree.kind === "split") return { ...tree, children: tree.children.map((child) => withGroup(child, group)) };
	return tree.paneGroup === group.paneGroup ? group : tree;
}
