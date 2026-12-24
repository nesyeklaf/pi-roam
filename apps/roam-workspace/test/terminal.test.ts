// The workspace's terminals on the whole page, with a real server, machine and shell (PowerShell on Windows, else bash):
// opened and split into a grid that a reload brings back, a command told as it runs and ends, a failure told of where the
// person isn't looking, its output found, attached, read by the agent and opened from the agent's answer.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type TerminalId, Terminals } from "@earendil-works/pi-roam/v1/terminals";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { pageErrors, press, serverErrors, shows, type World, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };
const WINDOWS = process.platform === "win32";
/** A command that prints a line and fails with 3. */
const FAILS = WINDOWS ? "cmd /c 'echo broken-here& exit 3'" : "sh -c 'echo broken-here; exit 3'";

const terminals = (w: World) =>
	w.b.evaluate<TerminalId[]>(
		'[...document.querySelectorAll("[data-workspace-terminal]")].map((each) => each.dataset.workspaceTerminal)',
	);
const stateOf = (terminal: TerminalId, state: string) =>
	shows(`[data-workspace-terminal="${terminal}"][data-workspace-terminal-state="${state}"]`);

/** Types `line` and Enter into `terminal`, as its person would. */
const type = (w: World, terminal: TerminalId, line: string) =>
	w.asOwner(async (ctx) => {
		await (await ctx.get(Terminals, { session: w.session })).type({ terminal, text: `${line}\r` }, ctx);
	});

/** Runs `open`, which opens a terminal, and answers it once its shell is ready. */
async function opened(w: World, open: () => Promise<unknown>): Promise<TerminalId> {
	const before = await terminals(w);
	await open();
	await w.b.wait(`document.querySelectorAll("[data-workspace-terminal]").length > ${before.length}`);
	const made = (await terminals(w)).find((each) => !before.includes(each));
	assert.ok(made !== undefined);
	await w.b.wait(stateOf(made, "ready"));
	return made;
}

const within = (terminal: TerminalId, selector: string) => `[data-workspace-terminal="${terminal}"] ${selector}`;

async function split(w: World, from: TerminalId, edge: "right" | "bottom"): Promise<TerminalId> {
	return opened(w, async () => {
		await w.b.click(within(from, "[data-workspace-terminal-menu]"));
		await w.b.click(`[data-workspace-terminal-split="${edge}"]`);
	});
}

async function inWorld(
	script: readonly string[],
	test: (w: World) => Promise<void>,
	viewport: typeof WIDE | typeof PHONE = WIDE,
): Promise<void> {
	const w = await world(script, { viewport });
	try {
		await test(w);
		assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
	} finally {
		await w.close();
	}
}

describe("the workspace's terminals", { skip: BROWSER_SKIP }, () => {
	it("open in a grid that a reload brings back, each with its own program", () =>
		inWorld([], async (w) => {
			await w.page.open(w.at());
			const first = await opened(w, () => w.b.click("[data-workspace-terminal-new]"));
			const right = await split(w, first, "right");
			const below = await split(w, first, "bottom");
			const last = await split(w, right, "bottom");
			await type(w, first, "echo one-$((1+1))");
			await type(w, last, "echo four-$((2+2))");
			const places = `JSON.stringify([...document.querySelectorAll("[data-workspace-terminal]")].map((each) => {
				const { left, top, width, height } = each.getBoundingClientRect();
				return [each.dataset.workspaceTerminal, left, top, width > 50, height > 50].map(String);
			}).sort())`;
			const before = await w.b.evaluate<string>(places);
			const boxes = JSON.parse(before) as readonly (readonly string[])[];
			assert.equal(new Set(boxes.map(([, left, top]) => `${left} ${top}`)).size, 4, "four places");
			assert.ok(boxes.every(([, , , wide, high]) => wide === "true" && high === "true"));
			if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-terminals.png"));
			await w.page.open(w.at());
			await w.b.wait(stateOf(last, "ready"));
			await w.b.wait(`${places} === ${JSON.stringify(before)}`);
			assert.deepEqual(new Set(await terminals(w)), new Set([first, right, below, last]));
			// Its output from before the reload is there to search.
			await w.b.click(within(last, "[data-workspace-terminal-commands]"));
			await w.b.wait(
				`document.querySelector(${JSON.stringify(within(last, "[data-workspace-command]"))})?.textContent.includes("four-4")`,
			);
		}));

	it("tell of a failure out of sight, show it, find in it and ask Pi to fix it", () =>
		inWorld([], async (w) => {
			await w.page.open(w.at());
			const first = await opened(w, () => w.b.click("[data-workspace-terminal-new]"));
			const second = await opened(w, () => press(w, "t", { ctrl: true, shift: true }));
			// The second covers the first, which now fails.
			await type(w, first, FAILS);
			await w.b.wait(shows('[data-workspace-notice="failed"]'));
			if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-terminal-notice.png"));
			await w.b.click("[data-workspace-notice-open]");
			await w.b.wait(shows(within(first, '[data-workspace-command="1"][data-wanted]')));
			await w.b.wait(`document.querySelector('[data-workspace-command="1"]').textContent.includes("broken-here")`);
			assert.equal(await w.b.evaluate(shows("[data-workspace-notice]")), false);
			// The search leaves what holds the words.
			await w.b.click(within(first, "[data-workspace-command-search]"));
			await w.b.call("Input.insertText", { text: "nothing like it" });
			await w.b.wait(`document.querySelectorAll("[data-workspace-command]").length === 0`);
			if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-terminal-search.png"));
			await w.b.click(within(first, "[data-workspace-terminal-fix]"));
			await w.b.wait(shows(`[data-workspace-ref="workspace://terminal/${first}/command/1"]`));
			await w.b.wait(
				`document.querySelector("[data-composer-field] [contenteditable]").textContent.includes("This command failed")`,
			);
			assert.ok(second !== first);
		}));

	it("tell what still runs before they end it, and offer another then", () =>
		inWorld([], async (w) => {
			await w.page.open(w.at());
			const first = await opened(w, () => w.b.click("[data-workspace-terminal-new]"));
			await type(w, first, WINDOWS ? "Start-Sleep 300" : "sleep 300");
			await w.b.wait(stateOf(first, "running"));
			await w.b.click("[data-workspace-terminal-menu]");
			await w.b.click("[data-workspace-terminal-end]");
			await w.b.wait(shows("[data-workspace-terminal-busy]"));
			await w.b.click("[data-things-confirm-go]");
			await w.b.wait(shows("[data-workspace-terminals]"));
			assert.deepEqual(await terminals(w), []);
		}));

	it("fit a phone", () =>
		inWorld(
			[],
			async (w) => {
				await w.page.open(w.at());
				await w.b.wait(shows("[data-workspace]"));
				await w.b.wait(shows("[data-workspace-chat]"));
				const made = await opened(w, () => press(w, "t", { ctrl: true, shift: true }));
				await type(w, made, FAILS);
				await w.b.wait(stateOf(made, "failed"));
				await w.b.click(within(made, "[data-workspace-terminal-commands]"));
				await w.b.wait(shows(within(made, "[data-workspace-command]")));
				assert.equal(await w.b.evaluate("document.documentElement.scrollWidth > innerWidth"), false);
				if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-terminal-phone.png"));
			},
			PHONE,
		));
});
