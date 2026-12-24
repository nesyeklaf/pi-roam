// The three modes of one session on the whole page, as it needs the title bar, two apps and the page's own loads: switching
// Chat, Workspace, Review and back while the agent works keeps the messages, the unsent draft and the run; the layout is
// the project's, kept over a reload; a view is added, closed, a layout saved, restored and reset; a phone shows one pane.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, callAnswer, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { pageErrors, serverErrors, type World, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };
const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const draft = `document.querySelector("[data-composer-field] [contenteditable]")?.textContent`;
const surfaces = `[...document.querySelectorAll("[data-workspace-surface]")].filter((e) => e.checkVisibility()).map((e) => e.dataset.workspaceSurface).sort()`;

/** Switches by the title bar's link and waits until the mode shows. */
async function to(w: World, mode: "chat" | "workspace" | "review"): Promise<void> {
	await w.b.click(`[data-workspace-mode="${mode}"]`);
	await w.b.wait(shows(mode === "chat" ? "[data-coding-session]" : `[data-workspace="${mode}"]`));
	await w.b.wait(shows(`[data-workspace-modes="${mode}"]`));
}

async function menu(w: World, item: string): Promise<void> {
	await w.b.click("[data-workspace-layouts]");
	await w.b.wait(shows(item));
	await w.b.click(item);
}

describe("the modes of a session", { skip: BROWSER_SKIP }, () => {
	it("keep the messages, the draft and the run", async () => {
		const wait = "for i in $(seq 1 100); do [ -f go.txt ] && break; sleep 0.2; done; echo finished > done.txt";
		const w = await world([callAnswer("bash", { command: wait }), "The login works again."], { viewport: WIDE });
		try {
			await w.page.open(w.at("chat"));
			await w.write("Fix the login", true);
			await w.b.wait(`${shows("[data-composer-stop]")}`);
			await w.write("and then the logout");
			for (const mode of ["workspace", "review", "chat", "workspace"] as const) {
				await to(w, mode);
				await w.b.wait(`document.querySelector("[data-transcript]")?.textContent.includes("Fix the login")`);
				await w.b.wait(`${draft} === "and then the logout"`);
				assert.equal(existsSync(join(w.dir, "done.txt")), false, `the command still runs in ${mode}`);
			}
			await w.b.screenshot(join(SHOTS, "workspace-mode.png"));
			await writeFile(join(w.dir, "go.txt"), "");
			await w.b.wait(`document.querySelector("[data-transcript]").textContent.includes("The login works again.")`);
			assert.equal(existsSync(join(w.dir, "done.txt")), true, "the run went on to its end");
			await to(w, "chat");
			await w.b.wait(`document.querySelector("[data-transcript]").textContent.includes("The login works again.")`);
			assert.equal(await w.b.evaluate(draft), "and then the logout");
			await w.b.back();
			await w.b.wait(shows('[data-workspace="workspace"]'));
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});

	it("keep a project's layout over a reload; layouts are saved, restored and reset", async () => {
		const w = await world([], { viewport: WIDE });
		try {
			await w.page.open(w.at());
			await w.b.wait(`document.querySelector("[data-workspace-title]")?.textContent === "Fix login"`);
			await w.b.wait(
				`${surfaces}.join() === "eysen.workspace.editor,eysen.workspace.explorer,eysen.workspace.terminal"`,
			);
			await w.b.click('[data-pane-tab="view:eysen.workspace.terminal"] [aria-label^="Close"]');
			await w.b.wait(`${surfaces}.join() === "eysen.workspace.editor,eysen.workspace.explorer"`);
			await menu(w, "[data-workspace-save]");
			await w.b.wait(shows("[data-workspace-save-name]"));
			await w.b.click("[data-workspace-save-name]");
			await w.b.call("Input.insertText", { text: "Quiet" });
			await w.b.click("[data-workspace-save-act]");
			await w.b.wait(`!${shows("[data-workspace-save-name]")}`);
			await menu(w, '[data-workspace-preset="debugging"]');
			await w.b.wait(
				`${surfaces}.join() === "eysen.workspace.browser,eysen.workspace.editor,eysen.workspace.terminal"`,
			);
			await w.page.open(w.at());
			await w.b.wait(
				`${surfaces}.join() === "eysen.workspace.browser,eysen.workspace.editor,eysen.workspace.terminal"`,
			);
			await menu(w, '[data-workspace-saved="Quiet"]');
			await w.b.wait(`${surfaces}.join() === "eysen.workspace.editor,eysen.workspace.explorer"`);
			await menu(w, "[data-workspace-reset]");
			await w.b.wait(
				`${surfaces}.join() === "eysen.workspace.editor,eysen.workspace.explorer,eysen.workspace.terminal"`,
			);
			await menu(w, "[data-workspace-zoom]");
			await w.b.wait(`${surfaces}.length === 0`);
			await menu(w, "[data-workspace-zoom]");
			await w.b.wait(`${surfaces}.length === 3`);
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});

	it("show one pane at a time on a phone, with the switch in the bar", async () => {
		const w = await world([], { viewport: PHONE });
		try {
			await w.page.open(w.at());
			await w.b.wait(shows("[data-composer-field]"));
			assert.deepEqual(await w.b.evaluate(surfaces), []);
			await to(w, "review");
			await to(w, "chat");
			assert.equal(
				await w.b.evaluate("document.documentElement.scrollWidth <= innerWidth"),
				true,
				"nothing overflows",
			);
			await to(w, "workspace");
			await w.b.screenshot(join(SHOTS, "workspace-phone.png"));
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});
});
