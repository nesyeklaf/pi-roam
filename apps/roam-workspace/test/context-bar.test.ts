// The context bar on the whole page, with a real server and a model that writes down its requests: what the bar shows is
// what the model gets, once; a reference is attached, switched, taken off; an address in an answer opens its file.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { pageErrors, serverErrors, type World, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };
const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const count = (selector: string) => `document.querySelectorAll(${JSON.stringify(selector)}).length`;
const answers = (n: number) => `document.querySelector("[data-transcript]")?.textContent.split("Read ").length > ${n}`;

async function openFile(w: World, name: string): Promise<void> {
	await w.b.wait(
		`[...document.querySelectorAll('[data-workspace-surface="pi.files.pane"] *')].some((e) => e.textContent === "${name}")`,
	);
	await w.b.evaluate(
		`[...document.querySelectorAll('[data-workspace-surface="pi.files.pane"] *')].filter((e) => e.textContent === "${name}").at(-1).click()`,
	);
	await w.b.wait(shows('[data-workspace-surface="pi.files.file"]'));
}

describe("the context bar", { skip: BROWSER_SKIP }, () => {
	it("sends what it shows, once, and an answer's address opens its file", async () => {
		const answer = "Read `workspace://file/main.ts#L1` first.";
		const w = await world([answer, answer, answer], { viewport: WIDE });
		try {
			await writeFile(join(w.dir, "main.ts"), "export const answer = 42;\n");
			await w.page.open(w.at());
			await openFile(w, "main.ts");
			await w.b.wait(shows('[data-workspace-state="goes"]'));
			await w.b.click("[data-workspace-state]");
			await w.b.wait(shows("[data-workspace-state-text]"));
			const text = await w.b.evaluate<string>('document.querySelector("[data-workspace-state-text]").textContent');
			assert.match(text, /^Mode: Workspace\nFocus: /);
			assert.match(text, /workspace:\/\/file\/main\.ts/);
			await w.b.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
			await w.b.wait(`!${shows("[data-workspace-state-text]")}`);

			await w.b.click("[data-workspace-attach]");
			const offered = '[data-workspace-attach-ref="workspace://file/main.ts"]';
			await w.b.wait(shows(offered));
			await w.b.click(offered);
			await w.b.wait(shows('[data-workspace-ref-mode="live"]'));
			await w.b.click("[data-workspace-ref-switch]");
			await w.b.wait(shows('[data-workspace-ref-mode="snapshot"]'));
			await w.b.screenshot(join(SHOTS, "context-bar.png"));
			await w.write("What is it?", true);
			await w.b.wait(answers(1));
			assert.equal(await w.b.evaluate(count("[data-workspace-ref]")), 0, "taken by the send");
			await w.b.wait(shows('[data-workspace-state="same"]'));
			const sent = () =>
				w.b.evaluate<string>(
					'[...document.querySelectorAll("[data-mention-type]")].map((e) => e.dataset.mentionType).join()',
				);
			assert.equal(await sent(), "eysen.workspace.state,eysen.workspace.ref");
			await w.write("And again?", true);
			await w.b.wait(answers(2));
			assert.equal(await sent(), "eysen.workspace.state,eysen.workspace.ref", "nothing goes twice");

			await w.b.click('[data-pane-tab^="view:pi.files.file"] [aria-label^="Close"]');
			await w.b.wait(`!${shows('[data-workspace-surface="pi.files.file"]')}`);
			await w.b.click("[data-workspace-link]");
			await w.b.wait(shows('[data-workspace-surface="pi.files.file"]'));
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});

	it("offers what is open in the @ list, and ⌘K finds a file and opens it in the workspace", async () => {
		const w = await world([], { viewport: WIDE });
		try {
			await writeFile(join(w.dir, "main.ts"), "export const answer = 42;\n");
			await writeFile(join(w.dir, "other.ts"), "export const other = 1;\n");
			await w.page.open(w.at());
			await openFile(w, "main.ts");
			await w.write("Look at @main");
			const item = `[...document.querySelectorAll("[data-suggestion]")].find((e) => e.textContent.includes("workspace://file/main.ts"))`;
			await w.b.wait(`${item} !== undefined`);
			const suggested = (text: string) =>
				`[...document.querySelectorAll("[data-suggestion]")].some((e) => e.textContent.includes("${text}"))`;
			assert.equal(await w.b.evaluate(suggested("workspace://changes/")), false, "what doesn't match is left out");
			await w.b.screenshot(join(SHOTS, "workspace-mentions.png"));
			await w.b.evaluate(`${item}.click()`);
			await w.b.wait(shows('[data-composer-field] [data-mention-type="eysen.workspace.ref"]'));

			const key = { key: "p", code: "KeyP", windowsVirtualKeyCode: 80, modifiers: 10 };
			await w.b.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
			await w.b.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
			await w.b.wait(shows("[data-command-menu]"));
			await w.b.wait(shows('[data-command-row="Terminals"]'));
			await w.b.call("Input.insertText", { text: "other" });
			await w.b.wait(shows('[data-command-row="other.ts"]:not([data-disabled])'));
			assert.deepEqual(
				await w.b.evaluate(`[...document.querySelectorAll("[data-command-row]")].map((e) => e.dataset.commandRow)`),
				["other.ts"],
				"what doesn't match is left out",
			);
			await w.b.screenshot(join(SHOTS, "workspace-search.png"));
			await w.b.click('[data-command-row="other.ts"]');
			await w.b.wait(
				`document.querySelector('[data-workspace-surface="pi.files.file"]')?.textContent.includes("other = 1")`,
			);
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});

	it("keeps what is attached over a mode switch and a reload, and takes it off", async () => {
		const w = await world([], { viewport: WIDE });
		try {
			await w.page.open(w.at());
			await w.b.click("[data-workspace-attach]");
			await w.b.wait(shows('[data-workspace-attach-ref="workspace://changes/"]'));
			await w.b.click('[data-workspace-attach-ref="workspace://changes/"]');
			await w.b.wait(shows("[data-workspace-ref]"));
			await w.b.click('[data-workspace-mode="chat"]');
			await w.b.wait(`${shows("[data-coding-session]")} && ${shows("[data-workspace-ref]")}`);
			assert.equal(await w.b.evaluate(count("[data-workspace-state]")), 0, "no workspace is in sight in Chat Mode");
			await w.page.open(w.at("chat"));
			await w.b.wait(shows("[data-workspace-ref]"));
			await w.b.click("[data-workspace-ref-remove]");
			await w.b.wait(`!${shows("[data-workspace-context]")}`);
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});

	it("wraps above the field on a phone, nothing overflowing", async () => {
		const w = await world([], { viewport: PHONE });
		try {
			await w.page.open(w.at());
			await w.b.click("[data-workspace-attach]");
			await w.b.wait(shows('[data-workspace-attach-ref="workspace://changes/"]'));
			await w.b.click('[data-workspace-attach-ref="workspace://changes/"]');
			await w.b.wait(shows("[data-workspace-ref]"));
			assert.equal(await w.b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			await w.b.screenshot(join(SHOTS, "context-bar-phone.png"));
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});
});
