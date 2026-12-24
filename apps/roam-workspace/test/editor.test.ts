// The editor and the explorer on the whole page, with a real server, disk and agent: a save, an agent changing the open
// file while it is edited (merged, or a conflict the person settles), a deletion, unsaved text over a reload, a secret
// never kept in the browser, Follow Agent, Git's marks, the comparison with the commit, and Ask Pi.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, callAnswer, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { CODE, openFile, pageErrors, press, serverErrors, shows, typeAt, type World, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };
const LINES = "one\ntwo\nthree\nfour\nfive\nsix\n";
const state = (value: string) => shows(`[data-workspace-file-state="${value}"]`);
const disk = (w: World, name: string) => readFile(join(w.dir, name), "utf8");

/** Runs `test` in a world and checks that neither the page nor the server reported anything. */
async function inWorld(
	script: readonly string[],
	files: Readonly<Record<string, string>>,
	test: (w: World) => Promise<void>,
	viewport = WIDE,
): Promise<void> {
	const w = await world(script, { viewport });
	try {
		for (const [name, text] of Object.entries(files)) await writeFile(join(w.dir, name), text);
		await test(w);
		assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
	} finally {
		await w.close();
	}
}

describe("the editor", { skip: BROWSER_SKIP }, () => {
	it("saves, merges an agent's edit of other lines, and lets the person settle a conflict", () => {
		const edit = (oldText: string, newText: string) =>
			callAnswer("edit", { path: "a.txt", edits: [{ oldText, newText }] });
		const script = [edit("six", "SIX"), "Did it.", edit("two", "agent two"), "Did it again."];
		return inWorld(script, { "a.txt": LINES }, async (w) => {
			await w.page.open(w.at());
			await openFile(w, "a.txt");
			assert.equal(
				await w.b.evaluate(
					'(() => { const host = document.querySelector("[data-workspace-code]"); return host.clientHeight - host.shadowRoot.querySelector(".cm-scroller").clientHeight; })()',
				),
				0,
				"the editor fills its pane, so a press below the text is in it",
			);
			await typeAt(w, 1, "first ");
			await w.b.wait(state("unsaved"));
			await w.b.wait(`document.querySelector('[data-pane-tab*="a.txt"]').textContent.includes("●")`);
			await press(w, "s", { ctrl: true });
			await w.b.wait(state("saved"));
			assert.equal(await disk(w, "a.txt"), `first ${LINES}`);

			await typeAt(w, 2, "my ");
			await w.b.wait(state("unsaved"));
			await w.write("Change six", true);
			await w.b.wait(shows("[data-workspace-merged]"));
			assert.equal(await w.b.evaluate(CODE), "first one\nmy two\nthree\nfour\nfive\nSIX\n");
			assert.equal(
				await disk(w, "a.txt"),
				"first one\ntwo\nthree\nfour\nfive\nSIX\n",
				"the merge is not saved by itself",
			);

			await w.b.wait(`document.querySelector("[data-transcript]").textContent.includes("Did it.")`);
			await w.write("Change two", true);
			await w.b.wait(shows("[data-workspace-conflict]"));
			assert.match(await w.b.evaluate<string>(CODE), /my two/);
			await w.b.click("[data-workspace-code]");
			await press(w, "s", { ctrl: true });
			await w.b.click("[data-workspace-conflict-compare]");
			await w.b.wait(
				`document.querySelector("[data-workspace-code]").shadowRoot.querySelector(".cm-deletedChunk")?.textContent.includes("agent two")`,
			);
			assert.match(await disk(w, "a.txt"), /agent two/, "a save in a conflict writes nothing");
			await w.b.screenshot(join(SHOTS, "editor-conflict.png"));
			await w.b.click("[data-workspace-conflict-mine]");
			await w.b.wait(`!${shows("[data-workspace-conflict]")}`);
			await w.b.click("[data-workspace-save-file]");
			await w.b.wait(state("saved"));
			assert.equal(await disk(w, "a.txt"), "first one\nmy two\nthree\nfour\nfive\nSIX\n");
		});
	});

	it("keeps unsaved text over a reload and a closed tab, but a secret's never in the browser", () =>
		inWorld([], { "a.txt": LINES, ".env": "TOKEN=1\n" }, async (w) => {
			await w.page.open(w.at());
			await openFile(w, "a.txt");
			await typeAt(w, 3, "unsaved ");
			await w.b.wait(state("unsaved"));
			await w.b.click('[data-pane-tab*="a.txt"] [aria-label^="Close"]');
			await w.b.wait(`!${shows("[data-workspace-code]")}`);
			await openFile(w, "a.txt");
			await w.b.wait(`${CODE}.includes("unsaved three")`);
			await w.page.open(w.at());
			await w.b.wait(`${CODE}.includes("unsaved three")`);
			await w.b.wait(state("unsaved"));
			assert.equal(await disk(w, "a.txt"), LINES);

			await openFile(w, ".env");
			await typeAt(w, 1, "HUNTER2=");
			await w.b.wait(state("unsaved"));
			await new Promise((done) => setTimeout(done, 800));
			assert.equal(await w.b.evaluate('JSON.stringify({ ...localStorage }).includes("unsaved three")'), true);
			assert.equal(await w.b.evaluate('JSON.stringify({ ...localStorage }).includes("HUNTER2")'), false);
			await press(w, "s", { ctrl: true });
			await w.b.wait(state("saved"));
			assert.equal(await disk(w, ".env"), "HUNTER2=TOKEN=1\n");
		}));

	it("keeps the text of a file another program deletes, and writes it again", () =>
		inWorld([], { "a.txt": LINES }, async (w) => {
			await w.page.open(w.at());
			await openFile(w, "a.txt");
			await typeAt(w, 1, "typed ");
			await w.b.wait(state("unsaved"));
			await rm(join(w.dir, "a.txt"));
			await w.b.wait(shows("[data-workspace-gone]"));
			assert.equal(await w.b.evaluate(CODE), `typed ${LINES}`);
			await w.b.click("[data-workspace-save-file]");
			await w.b.wait(state("saved"));
			assert.equal(await disk(w, "a.txt"), `typed ${LINES}`);
			await w.b.wait(shows('[data-workspace-entry="a.txt"]'));
		}));

	it("follows the agent without taking the focus, and tells it what is selected", () =>
		inWorld(
			[
				callAnswer("read", { path: "b.txt", offset: 40 }),
				callAnswer("edit", { path: "a.txt", edits: [{ oldText: "five", newText: "FIVE" }] }),
				"All done.",
			],
			{ "a.txt": LINES, "b.txt": Array.from({ length: 80 }, (_, at) => `line ${at + 1}`).join("\n") },
			async (w) => {
				await w.page.open(w.at());
				await openFile(w, "a.txt");
				await w.b.click("[data-workspace-code]");
				await press(w, "Home", { ctrl: true });
				await press(w, "ArrowDown", { shift: true });
				await press(w, "End", { shift: true });
				await w.b.click("[data-workspace-state]");
				await w.b.wait(
					`document.querySelector("[data-workspace-state-text]")?.textContent.includes("workspace://file/a.txt#L1-L2")`,
				);
				await press(w, "Escape");
				await w.b.click("[data-workspace-editor-menu]");
				await w.b.wait(shows('[data-workspace-follow="off"]'));
				await w.b.click('[data-workspace-follow="off"]');
				await w.write("Go on", true);
				await w.b.wait(`document.querySelector("[data-transcript]").textContent.includes("All done.")`);
				await w.b.wait(`${CODE}.includes("FIVE")`);
				assert.equal(await w.b.evaluate(`document.querySelectorAll('[data-pane-tab*="b.txt"]').length`), 1);
				assert.equal(
					await w.b.evaluate('document.activeElement?.closest("[data-composer-field]") !== null'),
					true,
					"the person keeps typing in the chat",
				);
				await w.b.click('[data-pane-tab*="b.txt"]');
				await w.b.wait(`${CODE}.includes("line 40")`);
			},
		));

	it("marks what changed in Git and compares with the commit; Ask Pi brings the selection to the chat", () =>
		inWorld([], { "a.ts": "export const a = 1;\nexport const b = 2;\n" }, async (w) => {
			const git = (...args: string[]) =>
				execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], {
					cwd: w.dir,
				});
			git("init", "-q", "-b", "trunk");
			git("add", "-A");
			git("commit", "-qm", "first");
			await w.page.open(w.at());
			await w.b.wait(`document.querySelector("[data-workspace-branch]")?.textContent === "trunk"`);
			await openFile(w, "a.ts");
			assert.equal(await w.b.evaluate(shows("[data-workspace-mark]")), false);
			await typeAt(w, 2, "// new\n");
			await press(w, "s", { ctrl: true });
			await w.b.wait(shows('[data-workspace-entry="a.ts"] [data-workspace-mark="changed"]'));
			await w.b.click("[data-workspace-editor-menu]");
			await w.b.wait(shows("[data-workspace-compare]"));
			await w.b.click("[data-workspace-compare]");
			await w.b.wait(
				`document.querySelector("[data-workspace-code]").shadowRoot.querySelector(".cm-changedLine")?.textContent.includes("// new")`,
			);
			await w.b.screenshot(join(SHOTS, "editor.png"));

			await w.b.click("[data-workspace-code]");
			await press(w, "Home", { ctrl: true });
			await press(w, "End", { shift: true });
			await w.b.click("[data-workspace-editor-menu]");
			await w.b.wait(shows('[data-workspace-ask="explain"]'));
			await w.b.click('[data-workspace-ask="explain"]');
			await w.b.wait(shows('[data-workspace-ref="workspace://file/a.ts#L1"]'));
			await w.b.wait(
				`document.querySelector("[data-composer-field] [contenteditable]").textContent.includes("Explain this code.")`,
			);
		}));

	it("finds and replaces, makes a new file, and shows a file on a phone", async () => {
		await inWorld([], { "a.txt": LINES }, async (w) => {
			await w.page.open(w.at());
			await openFile(w, "a.txt");
			await w.b.click("[data-workspace-code]");
			await press(w, "f", { ctrl: true });
			await w.b.wait(
				`document.querySelector("[data-workspace-code]").shadowRoot.querySelector(".cm-search") !== null`,
			);
			await press(w, "Escape");
			await w.b.click("[data-workspace-make]");
			await w.b.wait(shows("[data-workspace-make-file]"));
			await w.b.click("[data-workspace-make-file]");
			await w.b.wait(shows("[data-workspace-make-name]"));
			await w.b.click("[data-workspace-make-name]");
			await w.b.call("Input.insertText", { text: "new.txt" });
			await w.b.evaluate('document.querySelector("[data-workspace-make-name]").form.requestSubmit()');
			await w.b.wait(shows('[data-workspace-code$="new.txt"]'));
			assert.equal(await disk(w, "new.txt"), "");
		});
		await inWorld(
			["Read `workspace://file/a.txt#L3`."],
			{ "a.txt": LINES },
			async (w) => {
				await w.page.open(w.at());
				await w.write("Where?", true);
				await w.b.wait(shows("[data-workspace-link]"));
				await w.b.click("[data-workspace-link]");
				await w.b.wait(`${CODE}.includes("three")`);
				assert.equal(await w.b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
				await w.b.screenshot(join(SHOTS, "editor-phone.png"));
			},
			PHONE,
		);
	});
});
