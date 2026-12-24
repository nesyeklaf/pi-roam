// The notes on the whole page, with a real server and real files: a vault added in the view, found by words and tags,
// written with completed links, followed to a note made on the way, marked as private, drawn as a graph, and clipped from a
// real web page.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { type VaultId, VaultKind } from "../knowledge/contract.ts";
import { site } from "./site.ts";
import { CODE, pageErrors, press, serverErrors, shows, type World, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };
const FILES = {
	"Alpha.md":
		"# Alpha\n\nLeads to **bold** [[Beta]] and [[Nowhere yet]] #topic/one\n\n[the code](workspace://file/code.txt#L2)\n",
	"Beta.md": "# Beta\n\n## Part two\n\nBack to [[Alpha]]\n",
	"Private/Diary.md": "# Diary\n\nHidden words about [[Alpha]]\n",
};
const note = (path: string) => `[data-workspace-note="${path}"]`;
const open = (path: string) => shows(`[data-workspace-code$="${path}"]`);

/** Runs `test` in a world whose project keeps `FILES` in `notes`, and checks that nothing reported anything. */
async function inNotes(test: (w: World) => Promise<void>, { viewport = WIDE, added = true } = {}): Promise<void> {
	const w = await world([], { viewport });
	try {
		const folder = join(w.dir, "notes");
		await mkdir(join(folder, "Private"), { recursive: true });
		await writeFile(join(w.dir, "code.txt"), "one\ntwo\n");
		for (const [name, text] of Object.entries(FILES)) await writeFile(join(folder, name), text);
		if (added)
			await w.asOwner(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: w.page.as.person } as const;
				const input = { machine: w.device, folder, private: ["Private"] };
				await makeThing(things, VaultKind, { workspace: w.project, name: "notes", input, by }, ctx);
			});
		await w.page.open(w.at());
		await test(w);
		assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
	} finally {
		await w.close();
	}
}

/** Opens the Knowledge layout. */
async function knowledge(w: World): Promise<void> {
	await w.b.click("[data-workspace-layouts]");
	await w.b.click('[data-workspace-preset="knowledge"]');
}

/** Presses the word `text` in the editor, as a mouse does. */
async function pressWord(w: World, text: string, selector = ".cm-note-link"): Promise<void> {
	const find = `[...document.querySelector("[data-workspace-code]").shadowRoot.querySelectorAll("${selector}")].find((each) => each.textContent.includes(${JSON.stringify(text)}))`;
	await w.b.wait(`${find} !== undefined`);
	const { x, y } = await w.b.evaluate<{ x: number; y: number }>(
		`(() => { const box = ${find}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`,
	);
	const event = { x, y, button: "left", clickCount: 1 };
	await w.b.call("Input.dispatchMouseEvent", { ...event, type: "mousePressed" });
	await w.b.call("Input.dispatchMouseEvent", { ...event, type: "mouseReleased" });
}

describe("the notes", { skip: BROWSER_SKIP }, () => {
	it("finds, reads as written text without marks, follows and makes notes", () =>
		inNotes(async (w) => {
			await knowledge(w);
			await w.b.wait(shows(note("Alpha.md")));
			await w.b.click('[data-workspace-notes-face="tags"]');
			await w.b.click('[data-workspace-tag="topic"]');
			await w.b.wait(`document.querySelectorAll("[data-workspace-note]").length === 1`);
			await w.b.click(note("Alpha.md"));
			await w.b.wait(open("Alpha.md"));
			await w.b.wait(`${CODE}.includes("Leads to bold Beta and Nowhere yet")`);
			await w.b.screenshot(join(SHOTS, "notes.png"));
			await pressWord(w, "Beta");
			await w.b.wait(open("Beta.md"));
			await w.b.click('[data-workspace-notes-face="links"]');
			await w.b.wait(`document.querySelector("[data-workspace-notes]").textContent.includes("Leads to")`);
			assert.equal(await w.b.evaluate(shows(note("Private/Diary.md"))), false, "Diary doesn't link to Beta");
			await pressWord(w, "Alpha");
			await w.b.wait(open("Alpha.md"));
			await w.b.wait(shows(note("Private/Diary.md")));
			await pressWord(w, "the code");
			await w.b.wait(open("code.txt"));
			await w.b.click('[data-pane-tab*="Alpha.md"]');
			await w.b.wait(open("Alpha.md"));
			await pressWord(w, "Nowhere yet", ".cm-note-missing");
			await w.b.wait(open("Nowhere yet.md"));
			assert.ok(existsSync(join(w.dir, "notes", "Nowhere yet.md")));
		}));

	it("completes links, writes today's note and saves it", () =>
		inNotes(async (w) => {
			await knowledge(w);
			await w.b.click("[data-workspace-today]");
			await w.b.wait(shows("[data-workspace-code]"));
			await w.b.click("[data-workspace-code]");
			for (const char of "[[Alp") await w.b.call("Input.insertText", { text: char });
			const listed = `document.querySelector("[data-workspace-code]").shadowRoot.querySelector(".cm-tooltip-autocomplete li")?.textContent.includes("Alpha.md")`;
			await w.b.wait(listed);
			await new Promise((resolve) => setTimeout(resolve, 100));
			await press(w, "Enter");
			await w.b.wait(`${CODE}.includes("[[Alpha]]")`);
			await press(w, "s", { ctrl: true });
			await w.b.wait(shows('[data-workspace-file-state="saved"]'));
			const path = await w.b.evaluate<string>(
				'document.querySelector("[data-workspace-code]").dataset.workspaceCode',
			);
			assert.match(await readFile(path, "utf8"), /^\[\[Alpha\]\]$/m);
		}));

	it("says which notes the agents are kept from, and offers none of them", () =>
		inNotes(async (w) => {
			await knowledge(w);
			await w.b.click(note("Private/Diary.md"));
			await w.b.wait(shows("[data-workspace-private-note]"));
			await w.b.click("[data-workspace-editor-menu]");
			await w.b.wait(shows("[data-workspace-compare]"));
			assert.equal(await w.b.evaluate(shows("[data-workspace-ask]")), false);
			await press(w, "Escape");
			await w.write("@Alpha");
			await w.b.wait(
				'document.body.textContent.includes("Notes") && [...document.querySelectorAll("[role=option]")].some((each) => each.textContent.includes("Alpha.md"))',
			);
			assert.equal(
				await w.b.evaluate(
					'[...document.querySelectorAll("[role=option]")].some((each) => each.textContent.includes("Diary"))',
				),
				false,
			);
		}));

	it("draws the graph and clips a web page", async () => {
		const web = await site();
		try {
			await inNotes(async (w) => {
				await knowledge(w);
				await w.b.click('[data-workspace-notes-face="graph"]');
				await w.b.wait(shows('[data-workspace-graph="3"]'));
				await new Promise((resolve) => setTimeout(resolve, 1_000));
				await w.b.screenshot(join(SHOTS, "notes-graph.png"));
				await w.b.click("[data-workspace-layouts]");
				await w.b.click('[data-workspace-preset="research"]');
				await w.b.click("[data-workspace-address]");
				await w.b.call("Input.insertText", { text: `${web.at}/article` });
				await press(w, "Enter");
				await w.b.wait('document.querySelector("[data-pane-tab*=browser]")?.textContent.includes("How it works")');
				await w.b.click("[data-workspace-page-menu]");
				await w.b.click("[data-workspace-page-clip]");
				await w.b.wait(open("How it works.md"));
				const text = await readFile(join(w.dir, "notes", "Clips", "How it works.md"), "utf8");
				assert.ok(text.includes(`source: ${web.at}/article`) && /sha256: [0-9a-f]{64}/.test(text), text);
			});
		} finally {
			await web.close();
		}
	});

	it("adds a folder chosen in the view, its private folder kept from the agents", () =>
		inNotes(
			async (w) => {
				await knowledge(w);
				await w.b.wait(shows("[data-workspace-add-vault]"));
				await w.b.screenshot(join(SHOTS, "notes-add.png"));
				await w.b.click("[data-workspace-vault-folder] [data-sessions-location]");
				await w.b.wait(shows("[data-command-input], [role=combobox]"));
				await w.b.call("Input.insertText", { text: join(w.dir, "notes") });
				await w.b.wait(shows('[data-command-row^="Use "]'));
				await w.b.click('[data-command-row^="Use "]');
				await w.b.wait(`!document.querySelector("[data-workspace-vault-add]").disabled`);
				await w.b.click("[data-workspace-vault-private]");
				await w.b.call("Input.insertText", { text: "Private" });
				await w.b.click("[data-workspace-vault-everywhere]");
				await w.b.click("[data-workspace-vault-add]");
				await w.b.wait(shows(`${note("Private/Diary.md")} [title]`));
				const at = await w.asOwner(async (ctx) => (await (await ctx.get(Things, {})).pi({}, ctx)) as string);
				const found = await w.asOwner(async (ctx) => {
					const vault = await w.b.evaluate<VaultId>(
						'document.querySelector("[data-workspace-notes]").dataset.workspaceNotes',
					);
					return (
						(await ctx.get(VaultKind.contract, { workspace: at as WorkspaceId, thing: vault })).place !==
						undefined
					);
				});
				assert.ok(found, "it is Global's");
			},
			{ added: false },
		));

	it("fits a phone", () =>
		inNotes(
			async (w) => {
				await knowledge(w);
				await w.b.click('[data-pane-chip*="workspace.notes"]');
				await w.b.wait(shows(note("Alpha.md")));
				await w.b.screenshot(join(SHOTS, "notes-phone.png"));
				assert.equal(await w.b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			},
			{ viewport: PHONE },
		));
});
