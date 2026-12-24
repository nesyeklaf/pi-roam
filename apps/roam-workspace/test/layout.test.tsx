// The arrangement's rules (`core/layout.ts`), the built-in layouts and the stored form. In a page, as the layout plugin's
// contract loads only there; it draws nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { groupOf, groupsOf, type PaneId, panesOf } from "@earendil-works/pi-roam/v1/web/layout";
import { PRESETS } from "../contract.ts";
import {
	type Arrangement,
	CHAT,
	closeViews,
	focusPane,
	movedTo,
	openView,
	paneOf,
	parseArrangement,
	toggledZoom,
	type View,
} from "../core/layout.ts";
import { presetArrangement, presetWith, SURFACE } from "../core/presets.ts";
import { NO_LAYOUTS, parseLayouts, withoutSaved, withSaved } from "../core/project-layouts.ts";

const one = (surface: string, ...piece: string[]): View => ({ surface, tabs: "one", piece });
const file = (...piece: string[]): View => ({ surface: "files.file", tabs: "each", piece });
const start = presetArrangement("knowledge");
const groupWith = (now: Arrangement, pane: PaneId) => groupOf(now.tree, pane)!;

describe("opening a view", () => {
	it("never puts it in the chat's group by itself", () => {
		const alone = closeViews(start, panesOf(start.tree));
		assert.deepEqual(panesOf(alone.tree), [CHAT]);
		const opened = openView(alone, one("a"), { focus: true });
		assert.deepEqual(
			groupsOf(opened.tree).map((group) => group.tabs),
			[[CHAT], [paneOf(one("a"))]],
		);
		assert.equal(opened.focused, paneOf(one("a")));
	});

	it("keeps what a group shows when it opens without the focus", () => {
		const opened = openView(start, one("a"), { focus: false });
		const group = groupWith(opened, paneOf(one("a")));
		assert.equal(group.active, groupsOf(start.tree)[0]!.active);
		assert.equal(opened.focused, CHAT);
	});

	it("leaves one open already where it is, at the new piece", () => {
		const first = openView(start, one("a", "x"), { focus: true });
		const again = openView(first, one("a", "y"), { focus: true });
		assert.deepEqual(panesOf(again.tree), panesOf(first.tree));
		assert.deepEqual(again.views[paneOf(one("a"))]?.piece, ["y"]);
	});

	it("gives a preview's place to the next preview, and never to a kept tab", () => {
		const first = openView(start, file("one.ts"), { focus: true, pending: true });
		const second = openView(first, file("two.ts"), { focus: true, pending: true });
		assert.equal(second.views[paneOf(file("one.ts"))], undefined);
		const kept = openView(second, file("three.ts"), { focus: true });
		assert.deepEqual(groupWith(kept, paneOf(file("three.ts"))).tabs.slice(-2), [
			paneOf(file("two.ts")),
			paneOf(file("three.ts")),
		]);
		assert.equal(groupWith(kept, paneOf(file("three.ts"))).pending, paneOf(file("two.ts")));
	});

	it("splits a new view off the one it is asked from, and leaves one that is open where it is", () => {
		const first = openView(start, file("a.ts"), { focus: true });
		const how = { focus: true, split: { from: file("a.ts"), edge: "right" } } as const;
		const second = openView(first, file("b.ts"), how);
		assert.deepEqual(groupWith(second, paneOf(file("b.ts"))).tabs, [paneOf(file("b.ts"))]);
		assert.equal(second.focused, paneOf(file("b.ts")));
		assert.deepEqual(panesOf(openView(second, file("b.ts"), how).tree), panesOf(second.tree));
	});

	it("keeps paths with slashes and spaces apart", () => {
		assert.notEqual(paneOf(file("a/b")), paneOf(file("a", "b")));
	});
});

describe("closing and moving", () => {
	it("never closes the chat", () => {
		const closed = closeViews(start, [CHAT]);
		assert.equal(closed, start);
	});

	it("moves a tab-per-piece view by opening the piece's own tab", () => {
		const opened = openView(start, file("one.ts"), { focus: true });
		const moved = movedTo(opened, paneOf(file("one.ts")), ["two.ts"]);
		assert.ok(moved.views[paneOf(file("one.ts"))] && moved.views[paneOf(file("two.ts"))]);
	});

	it("leaves the empty pane of each surface that stays, once its last piece closes", () => {
		const both = openView(openView(start, file("a.ts"), { focus: true }), file("b.ts"), { focus: true });
		const left = closeViews(both, [paneOf(file("a.ts"))], ["files.file"]);
		assert.equal(left.views[paneOf(file())], undefined);
		const none = closeViews(left, [paneOf(file("b.ts"))], ["other", "files.file"]);
		assert.deepEqual(none.views[paneOf(file())], file());
		assert.equal(none.focused, paneOf(file()));
		assert.equal(closeViews(none, [paneOf(file())], ["files.file"]).views[paneOf(file())], undefined);
		assert.deepEqual(
			closeViews(both, [paneOf(file("a.ts")), paneOf(file("b.ts"))], ["files.file"]).views[paneOf(file())],
			file(),
		);
	});

	it("maximizes the focused pane and brings the others back", () => {
		const zoomed = toggledZoom(start);
		assert.equal(groupWith(zoomed, CHAT).zoomed, true);
		assert.deepEqual(toggledZoom(zoomed), start);
	});

	it("is the same value when nothing changes", () => {
		assert.equal(focusPane(start, CHAT), start);
		assert.equal(focusPane(start, "view:gone" as PaneId), start);
	});
});

describe("the built-in layouts", () => {
	for (const name of [...PRESETS, "review"] as const)
		it(`${name}: holds the chat once, a view per pane, and reads back from storage`, () => {
			const preset = presetArrangement(name);
			const panes = panesOf(preset.tree);
			assert.equal(panes.filter((pane) => pane === CHAT).length, 1);
			assert.deepEqual(new Set(panes), new Set([CHAT, ...Object.keys(preset.views)]));
			assert.deepEqual(parseArrangement(JSON.parse(JSON.stringify(preset))), preset);
		});
});

describe("a built-in layout with what is open", () => {
	it("keeps every tab, and in sight what the layout is for", () => {
		const edited = (name: string): View => ({ surface: SURFACE.editor, tabs: "each", piece: [name] });
		const [a, b] = [edited("a.ts"), edited("b.ts")];
		const now = openView(openView(presetArrangement("development"), a, { focus: true }), b, { focus: true });
		const research = presetWith("research", now);
		assert.ok([a, b].every((view) => panesOf(research.tree).includes(paneOf(view))));
		const shown = groupsOf(presetArrangement("research").tree).map(({ active }) => active);
		assert.deepEqual(
			groupsOf(research.tree).map(({ active }) => active),
			shown,
		);
		const back = presetWith("development", focusPane(now, paneOf(a)));
		assert.equal(groupWith(back, paneOf(a)).active, paneOf(a), "the file worked on, not the last opened");
	});
});

describe("stored layouts", () => {
	it("drops what is no arrangement and keeps the rest", () => {
		const stored = {
			workspace: { tree: "broken" },
			review: presetArrangement("review"),
			saved: [{ name: "Mine", arrangement: start }, { name: "", arrangement: start }, { name: "Bad" }, 7],
		};
		const read = parseLayouts(JSON.parse(JSON.stringify(stored)))!;
		assert.equal(read.workspace, null);
		assert.deepEqual(read.review, presetArrangement("review"));
		assert.deepEqual(
			read.saved.map(({ name }) => name),
			["Mine"],
		);
	});

	it("refuses a tree without the chat", () => {
		const { tree, views } = openView(start, one("a"), { focus: true });
		const without = JSON.parse(JSON.stringify({ tree, views }).replaceAll(`"${CHAT}"`, '"view:other"'));
		assert.equal(parseArrangement(without), undefined);
	});

	it("replaces a saved layout of the same name", () => {
		const once = withSaved(NO_LAYOUTS, "Mine", start);
		const twice = withSaved(once, "Mine", toggledZoom(start));
		assert.equal(twice.saved.length, 1);
		assert.deepEqual(twice.saved[0]?.arrangement, toggledZoom(start));
		assert.deepEqual(withoutSaved(twice, "Mine").saved, []);
	});
});
