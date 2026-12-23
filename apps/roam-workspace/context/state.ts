// What the workspace shows, as the text sent with a message when it changed (`StateMention`): the mode, the focus, what is
// open and in sight. Metadata alone: a file is its address, never its text. Pure.

import { groupsOf, type PaneId, zoomedGroup } from "@earendil-works/pi-roam/v1/web/layout";
import type { Mode } from "../contract.ts";
import { type Arrangement, CHAT, type View } from "../core/layout.ts";
import { STATE_MAX } from "./refs.ts";

/** The state of `arrangement` in `mode`; `named` says what a view is (a surface's title), `addressOf` what it shows. */
export function stateText(
	mode: Mode,
	{ tree, views, focused }: Arrangement,
	named: (view: View) => string | undefined,
	addressOf: (view: View) => string | undefined,
): string {
	const said = (pane: PaneId): string | undefined => {
		if (pane === CHAT) return "Chat";
		const view = views[pane];
		const name = view === undefined ? undefined : named(view);
		if (view === undefined || name === undefined) return undefined;
		const address = addressOf(view);
		return address === undefined ? name : `${name} ${address}`;
	};
	const zoomed = zoomedGroup(tree);
	const groups = zoomed === undefined ? groupsOf(tree) : [zoomed];
	const inSight = groups.flatMap((group) => (group.active === null ? [] : [group.active]));
	const behind = groupsOf(tree)
		.flatMap((group) => group.tabs)
		.filter((pane) => !inSight.includes(pane));
	const listed = (where: string, panes: readonly PaneId[]) =>
		panes.flatMap((pane) => {
			const name = said(pane);
			return name === undefined ? [] : [`${where}: ${name}`];
		});
	const lines = [
		`Mode: ${mode === "review" ? "Review" : "Workspace"}`,
		`Focus: ${said(focused) ?? "Chat"}`,
		...listed("In sight", inSight),
		...listed("Behind", behind),
	];
	return fitting(lines);
}

/** `lines` within `STATE_MAX`, the last ones left out and counted. */
function fitting(lines: readonly string[]): string {
	for (let kept = lines.length; kept > 0; kept--) {
		const more = kept === lines.length ? [] : [`and ${lines.length - kept} more`];
		const text = [...lines.slice(0, kept), ...more].join("\n");
		if (text.length <= STATE_MAX) return text;
	}
	return `${lines.length} views`;
}
