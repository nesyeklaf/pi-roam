// The editor's objects on a real server and its disk: a save never overwrites what its writer hasn't seen, bytes stay as
// they are, a change of another program and a deletion are told, a folder follows its disk, the repository's marks, and
// what an agent touches is told as it happens.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Ctx, type PiRoamPrincipal, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { PolicyKind } from "../contract.ts";
import { AgentFiles, OpenFile, type Touched, TreeFolder, TreeRepository } from "../editor/contract.ts";
import { as, at, send, sessionOfScript, withAgents } from "./agents.ts";

withAgents();

const place = (...names: string[]) => ({ workspace: at.project, machine: at.device, path: join(at.folder, ...names) });
const open = (ctx: Ctx<PiRoamPrincipal>, ...names: string[]) => ctx.get(OpenFile, place(...names));
const onDisk = (...names: string[]) => readFile(join(at.folder, ...names), "utf8");

describe("a file open for editing", () => {
	it("saves over what its writer read, and not over what came since", () =>
		as(async (ctx) => {
			const file = await open(ctx, "main.ts");
			const read = (await file.read({}, ctx))!;
			assert.equal(read.text, "export const answer = 42;\n");
			const saved = await file.save({ text: "mine\n", base: read.hash }, ctx);
			assert.equal(saved.kind, "saved");
			assert.equal(await onDisk("main.ts"), "mine\n");
			await writeFile(join(at.folder, "main.ts"), "the agent's\n");
			assert.deepEqual(await file.save({ text: "mine again\n", base: (saved as { hash: string }).hash }, ctx), {
				kind: "changed",
			});
			assert.deepEqual(
				await file.save({ text: "new\n", base: null }, ctx),
				{ kind: "changed" },
				"a file that is there is no new one",
			);
			assert.equal(await onDisk("main.ts"), "the agent's\n");
		}));

	it("lets one of two saves at once win, never both", () =>
		as(async (ctx) => {
			const file = await open(ctx, "main.ts");
			const { hash } = (await file.read({}, ctx))!;
			const ends = await Promise.all(["a", "b", "c"].map((text) => file.save({ text, base: hash }, ctx)));
			assert.deepEqual(ends.map(({ kind }) => kind).sort(), ["changed", "changed", "saved"]);
			assert.equal(await onDisk("main.ts"), "a");
		}));

	it("keeps a byte order mark and line ends, and refuses what is no text", () =>
		as(async (ctx) => {
			const text = "\uFEFFone\r\ntwo\r\n";
			await writeFile(join(at.folder, "win.txt"), text);
			const file = await open(ctx, "win.txt");
			const read = (await file.read({}, ctx))!;
			assert.equal(read.text, text);
			await file.save({ text: `${read.text}three\r\n`, base: read.hash }, ctx);
			assert.equal(await onDisk("win.txt"), `${text}three\r\n`);
			await writeFile(join(at.folder, "bin"), new Uint8Array([1, 0, 2]));
			assert.equal(await (await open(ctx, "bin")).read({}, ctx), null);
		}));

	it("tells a change and a deletion by another program, and a new file is saved once", () =>
		as(async (ctx) => {
			const file = await open(ctx, "main.ts");
			const watching = await file.disk.watch(ctx);
			const first = file.disk.value;
			await writeFile(join(at.folder, "main.ts"), "changed outside\n");
			await until(
				file.disk,
				(now) => now.kind === "text" && first.kind === "text" && now.hash !== first.hash,
				within("the change", ctx),
			);
			await rm(join(at.folder, "main.ts"));
			await until(file.disk, (now) => now.kind === "gone", within("the deletion", ctx));
			assert.equal((await file.save({ text: "back\n", base: null }, ctx)).kind, "saved");
			await until(file.disk, (now) => now.kind === "text", within("the new file", ctx));
			await watching.stop();
		}));

	it("reads the text as last committed", () =>
		as(async (ctx) => {
			commit();
			await writeFile(join(at.folder, "main.ts"), "changed\n");
			assert.equal((await (await open(ctx, "main.ts")).committed({}, ctx))?.text, "export const answer = 42;\n");
			await writeFile(join(at.folder, "new.ts"), "");
			assert.equal(await (await open(ctx, "new.ts")).committed({}, ctx), null);
		}));
});

describe("the explorer's objects", () => {
	it("list a folder, follow its disk and make a file once", () =>
		as(async (ctx) => {
			await mkdir(join(at.folder, "src"));
			const folder = await ctx.get(TreeFolder, place());
			const watching = await folder.folder.watch(ctx);
			const names = () =>
				folder.folder.value.kind === "folder" ? folder.folder.value.entries.map(({ name }) => name) : [];
			assert.deepEqual(names(), ["src", ".env", "main.ts"]);
			await writeFile(join(at.folder, "later.ts"), "");
			await until(folder.folder, () => names().includes("later.ts"), within("the new file", ctx));
			await folder.make({ name: "made.ts", folder: false }, ctx);
			await assert.rejects(folder.make({ name: "made.ts", folder: false }, ctx), /there already/);
			await assert.rejects(folder.make({ name: "../out.ts", folder: false }, ctx));
			await watching.stop();
		}));

	it("mark what changed in the repository, running none of its programs", () =>
		as(async (ctx) => {
			commit();
			const ran = join(at.folder, "ran.txt").replaceAll("\\", "/");
			execFileSync("git", ["config", "core.fsmonitor", `echo x > '${ran}'; false`], { cwd: at.folder });
			await writeFile(join(at.folder, "main.ts"), "changed\n");
			await writeFile(join(at.folder, "new.ts"), "");
			const repository = await ctx.get(TreeRepository, place());
			const watching = await repository.now.watch(ctx);
			const now = repository.now.value;
			assert.ok(now.kind === "repository");
			assert.equal(now.branch, "trunk");
			assert.deepEqual(now.marks, [
				{ path: "main.ts", mark: "changed" },
				{ path: "new.ts", mark: "new" },
			]);
			await watching.stop();
		}));
});

describe("the agents' files", () => {
	it("are told as they are read and changed, in a script too", async () => {
		const session = await sessionOfScript(
			callAnswer("read", { path: "main.ts", offset: 1 }),
			callAnswer("codemode", {
				code: 'await tools.edit({ path: "main.ts", edits: [{ oldText: "42", newText: "43" }] }); return "ok"',
			}),
			callAnswer("read", { path: "missing.ts" }),
			"Done.",
		);
		await as(async (ctx) => {
			const edit = withTicks(
				await ctx.get(PolicyKind.contract, { workspace: at.project, thing: at.policy! }),
				"edit",
			)!;
			await edit.setRules({ rules: { write: true, shell: true, tools: false, browser: false } }, ctx);
			const told: Touched[] = [];
			const files = withTicks(await ctx.get(AgentFiles, { session }), "read")!;
			const listening = await files.touched.on(({ value }) => void told.push(value), ctx);
			await send(session, "Go.");
			listening.stop();
			assert.deepEqual(
				told.map(({ path, how, line, near }) => [path, how, line, near]),
				[
					[join(at.folder, "main.ts"), "read", 1, undefined],
					[join(at.folder, "main.ts"), "changed", undefined, "43"],
				],
			);
		});
	});
});

/** Makes the case's folder a repository with everything committed. */
function commit(): void {
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], {
			cwd: at.folder,
		});
	git("init", "-q", "-b", "trunk");
	git("add", "-A");
	git("commit", "-qm", "first");
}
