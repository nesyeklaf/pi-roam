// The agent at the person's workspace, on the whole page with a real server: it sees what is open and selected, brings a file
// in sight without taking the person's keys, arranges the panes with a way back, and is told when the person keeps their
// workspace to themselves. And one search for the person over what is inside things.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type JsonObject, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, callAnswer, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { LAYOUT_TOOL, OPEN_TOOL, SEE_TOOL } from "../desk/desk-tools.ts";
import { VaultKind } from "../knowledge/contract.ts";
import { mainOf, results } from "./agents.ts";
import { embeddingServer } from "./embeddings.ts";
import { CODE, openFile, pageErrors, press, serverErrors, shows, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };

/** A script calling `tool`, whose answer the transcript shows. */
const script = (tool: string, args: JsonObject) =>
	callAnswer("codemode", {
		code: `try { return await tools.${tool}(${JSON.stringify(args)}) } catch (error) { return String(error) }`,
	});

const transcript = 'document.querySelector("[data-transcript]").textContent';
const focusIsIn = (selector: string) => `document.activeElement?.closest(${JSON.stringify(selector)}) !== null`;

describe("the agent at the workspace", { skip: BROWSER_SKIP }, () => {
	it("sees what is open and selected, and opens a file without taking the person's keys", async () => {
		const w = await world(
			[
				script(SEE_TOOL, { selection: true }),
				script(OPEN_TOOL, { uri: "workspace://file/other.ts#L2", focus: true }),
				"Finished.",
			],
			{ viewport: WIDE },
		);
		try {
			await writeFile(join(w.dir, "main.ts"), "export const answer = 42;\n");
			await writeFile(join(w.dir, "other.ts"), "one\nexport const other = 1;\n");
			await w.page.open(w.at());
			await openFile(w, "main.ts");
			await w.b.click("[data-workspace-code]");
			await press(w, "a", { ctrl: true });
			await w.write("What is this?", true);
			await w.b.wait(`${transcript}.includes("Finished.")`);
			await w.b.wait(`${CODE}.includes("other = 1")`);
			assert.equal(await w.b.evaluate(focusIsIn("[data-composer-field]")), true, "the person goes on typing");
			await w.b.screenshot(join(SHOTS, "desk-open.png"));
			const said = await w.asOwner(async (ctx) => {
				const read = withTicks(await mainOf(w.session, ctx), "read")!;
				return results((await until(read.view, (view) => view !== null, ctx)) as ConversationView);
			});
			assert.match(said, /Mode: Workspace/);
			assert.match(said, /workspace:\/\/file\/main\.ts#L1/);
			assert.ok(said.includes("export const answer = 42;"), said);
			assert.match(said, /focused\W+false/, "the person was typing");
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});

	it("arranges the workspace with what is open, and one press puts it back", async () => {
		const w = await world([script(LAYOUT_TOOL, { layout: "research" }), "Finished."], { viewport: WIDE });
		try {
			await writeFile(join(w.dir, "main.ts"), "export const answer = 42;\n");
			await w.page.open(w.at());
			await openFile(w, "main.ts");
			await w.write("Look it up", true);
			await w.b.wait(shows("[data-workspace-arranged]"));
			await w.b.wait(shows("[data-workspace-address]"));
			const seen =
				'(() => { const box = document.querySelector("[data-workspace-put-back]").getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("[data-workspace-put-back]") !== null; })()';
			assert.equal(await w.b.evaluate(seen), true, "the way back is in sight");
			await w.b.wait(`${transcript}.includes("Finished.")`);
			assert.equal(await w.b.evaluate(shows('[data-pane-tab*="main.ts"]')), true, "the file stays open");
			await w.b.screenshot(join(SHOTS, "desk-arranged.png"));
			await w.b.click("[data-workspace-put-back]");
			await w.b.wait(`!${shows("[data-workspace-address]")} && !${shows("[data-workspace-arranged]")}`);
			await w.b.wait(`${CODE}.includes("answer = 42")`);
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	});
});

describe("the person's search", { skip: BROWSER_SKIP }, () => {
	const find = async (viewport: typeof WIDE, shot: string) => {
		const model = await embeddingServer();
		const w = await world(["The zebra is in the shed."], { viewport });
		try {
			const folder = join(w.dir, "notes");
			await mkdir(folder);
			await mkdir(join(w.dir, "src"));
			await writeFile(join(w.dir, "src", "pay.ts"), "one\nexport const zebraRate = 3;\n");
			await writeFile(join(folder, "Garage.md"), "# Garage\n\nThe automobile needs a new engine\n");
			await w.asOwner(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: w.page.as.person } as const;
				const input = { machine: w.device, folder };
				const { thing } = await makeThing(
					things,
					VaultKind,
					{ workspace: w.project, name: "notes", input, by },
					ctx,
				);
				const vault = await ctx.get(VaultKind.contract, { workspace: w.project, thing });
				await withTicks(vault, "configure")!.setEmbeddings({ embeddings: { url: model.at, model: "ideas" } }, ctx);
			});
			await w.page.open(w.at());
			await w.write("Where is it?", true);
			await w.b.wait(`${transcript}.includes("shed")`);
			const search = async (text: string) => {
				await press(w, "p", { ctrl: true, shift: true });
				await w.b.wait(shows("[data-command-menu]"));
				await w.b.call("Input.insertText", { text });
			};
			const row = (text: string) =>
				`[...document.querySelectorAll("[data-command-menu] [data-command-row], [data-command-menu] a")].find((e) => e.textContent.includes(${JSON.stringify(text)}))`;
			await search("zebra");
			await w.b.wait(`${row("zebraRate")} !== undefined`);
			await w.b.wait(`${row("in the shed")} !== undefined`);
			await w.b.screenshot(join(SHOTS, shot));
			assert.equal(await w.b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			await w.b.evaluate(`${row("zebraRate")}.click()`);
			await w.b.wait(`${CODE}.includes("zebraRate")`);
			await search("my car");
			await w.b.wait(`${row("Garage")} !== undefined`);
			await w.b.evaluate(`${row("Garage")}.click()`);
			await w.b.wait(shows('[data-workspace-code$="Garage.md"]'));
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
			await model.close();
		}
	};

	it("finds lines, messages and notes by meaning, and opens them", () => find(WIDE, "search-inside.png"));
	it("does so on a phone", () => find(PHONE, "search-inside-phone.png"));
});
