// A vault of notes in a real server: found, linked and kept in step with the files, written without replacing anything,
// and what the agents get of it: the notes outside the private folders, by no way the others.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { type Ctx, type JsonObject, type PiRoamPrincipal, Request, until, withTicks } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { READ_TOOL } from "../context/ref-worker.ts";
import { type VaultId, VaultKind, VaultWatch } from "../knowledge/contract.ts";
import { QUERY_TOOL, WRITE_TOOL } from "../knowledge/knowledge-tools.ts";
import {
	as,
	asked,
	at,
	FileMention,
	keepVault,
	last,
	place,
	ref,
	requests,
	results,
	send,
	sessionOfScript,
	withAgents,
} from "./agents.ts";

const TODAY = "2026-12-24";
const DIARY = "the hidden diary text";

withAgents();

let vault: VaultId;
let notes: string;

/** The vault as the owner holds it with every tick. */
const held = <T>(fn: (it: Awaited<ReturnType<typeof open>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	as(async (ctx) => fn(await open(ctx), ctx));

async function open(ctx: Ctx<PiRoamPrincipal>) {
	const thing = await ctx.get(VaultKind.contract, { workspace: at.project, thing: vault });
	return { read: withTicks(thing, "read")!, write: withTicks(thing, "write")!, edit: withTicks(thing, "edit")! };
}

beforeEach(async () => {
	notes = join(at.folder, "notes");
	await mkdir(join(notes, "Private"), { recursive: true });
	await mkdir(join(notes, ".obsidian"));
	await writeFile(join(notes, "Alpha.md"), "---\naliases: First\n---\n# Alpha\nto [[Beta]] #topic/one\n");
	await writeFile(join(notes, "Beta.md"), "# Beta\nback to [[First]] and [[Alpha]]\n");
	await writeFile(join(notes, "Private", "Diary.md"), `# Diary\n${DIARY} [[Alpha]] #hidden\n`);
	vault = await keepVault(notes, ["Private"]);
});

describe("a vault for a person", () => {
	it("finds notes, links them and follows the files", () =>
		held(async ({ read }, ctx) => {
			const found = await read.search({ query: "tag:topic", limit: 10 }, ctx);
			assert.deepEqual(
				found.hits.map(({ path }) => path),
				["Alpha.md"],
			);
			const alpha = (await read.note({ path: "Alpha.md" }, ctx))!;
			// \`First\` is an alias: Obsidian leads no link by one.
			assert.deepEqual(
				alpha.backlinks.map(({ path, line }) => [path, line]),
				[
					["Beta.md", 2],
					["Private/Diary.md", 2],
				],
			);
			const watch = await ctx.get(VaultWatch, { workspace: at.project, vault });
			const ready = await until(watch.now, (now) => now.kind === "ready", within("the index", ctx));
			await writeFile(join(notes, "Gamma.md"), "new [[Alpha]]\n");
			await rm(join(notes, "Beta.md"));
			await until(
				watch.now,
				(now) => now.kind === "ready" && ready.kind === "ready" && now.revision > ready.revision,
				within("the change", ctx),
			);
			const now = (await read.note({ path: "Alpha.md" }, ctx))!;
			assert.ok(now.backlinks.some(({ path }) => path === "Gamma.md"));
			assert.deepEqual(now.outgoing, [{ target: "Beta", path: null, line: 5 }]);
		}));

	it("makes notes where none are, and adds to them as they are", () =>
		held(async ({ write, read }, ctx) => {
			const make = (path: string) => write.make({ note: { kind: "note", path, text: "x" }, today: TODAY }, ctx);
			await assert.rejects(make("Alpha.md"), /there already/);
			for (const bad of ["../out.md", ".obsidian/app.md", "a//b.md", "C:x.md", "con.md", "/abs.md"])
				await assert.rejects(make(bad), /no path/, bad);
			assert.deepEqual((await make("Ideas/One")).path, "Ideas/One.md");
			assert.equal((await read.search({ query: "path:ideas", limit: 5 }, ctx)).total, 1, "found at once");
			await writeFile(join(notes, "Crlf.md"), "a\r\nb");
			await write.append({ path: "Crlf.md", text: "c\nd" }, ctx);
			assert.equal(await readFile(join(notes, "Crlf.md"), "utf8"), "a\r\nb\r\nc\r\nd\n");
			await writeFile(
				join(notes, ".obsidian", "daily-notes.json"),
				JSON.stringify({ folder: "Days", format: "YYYY/MM-DD", template: "T" }),
			);
			await writeFile(join(notes, "T.md"), "# {{title}} at {{time}} on {{date:DD.MM.YYYY}}\n");
			const daily = await write.daily({ today: TODAY, time: "08:15" }, ctx);
			assert.equal(daily.path, "Days/2026/12-24.md");
			assert.equal(await readFile(daily.full, "utf8"), "# 12-24 at 08:15 on 24.12.2026\n");
			await writeFile(daily.full, "mine");
			await write.daily({ today: TODAY, time: "09:00" }, ctx);
			assert.equal(await readFile(daily.full, "utf8"), "mine", "an existing one stays");
		}));

	it("clips a page with where it is from, twice as two notes", () =>
		held(async ({ write, read }, ctx) => {
			const note = {
				kind: "clip",
				url: "https://example.org/a?b=1",
				title: "A: page / title",
				text: "words\n",
			} as const;
			const first = await write.make({ note, today: TODAY }, ctx);
			const second = await write.make({ note, today: TODAY }, ctx);
			assert.deepEqual([first.path, second.path], ["Clips/A page title.md", "Clips/A page title 2.md"]);
			const [hit] = (await read.search({ query: "tag:clip", limit: 1 }, ctx)).hits;
			assert.equal(hit?.source, note.url);
		}));

	it("writes nothing through a folder that leads out", async (test) => {
		const out = join(at.folder, "outside");
		await mkdir(out);
		try {
			await symlink(out, join(notes, "Link"), "junction");
		} catch {
			return test.skip("this system makes no links");
		}
		await held(async ({ write }, ctx) => {
			await assert.rejects(
				write.make({ note: { kind: "note", path: "Link/a.md", text: "x" }, today: TODAY }, ctx),
				/written there/,
			);
		});
	});
});

describe("a vault for the agents", () => {
	/** A script calling one of the workspace's tools: they are a script's to call. */
	const script = (tool: string, args: JsonObject) =>
		callAnswer("codemode", {
			code: `try { return await tools.${tool}(${JSON.stringify(args)}) } catch (error) { return String(error) }`,
		});
	const query = (args: JsonObject) => script(QUERY_TOOL, args);
	const write = (args: JsonObject) => script(WRITE_TOOL, args);
	const ask = async (...script: string[]) => results(await send(await sessionOfScript(...script, "Done."), "Go."));

	it("leaves the private folder out of every answer", async () => {
		const said = await ask(
			query({ what: "search" }),
			query({ what: "search", query: "diary" }),
			query({ what: "links", note: "Alpha" }),
			query({ what: "links", note: "Diary" }),
			query({ what: "tags" }),
		);
		assert.ok(said.includes("Beta.md") && said.includes("topic/one"), said);
		assert.match(said, /workspace:\/\/file\/\S+\/notes\/Beta\.md/);
		assert.match(said, /There is no note Diary/);
		assert.doesNotMatch(said, /Private|hidden|diary text/);
	});

	it("is kept out of the private folder by file tools, commands and references, without workspace permissions too", async () => {
		await place(false);
		vault = await keepVault(notes, ["Private"]);
		const diary = join("notes", "Private", "Diary.md");
		const said = await ask(
			callAnswer("read", { path: diary }),
			callAnswer("read", { path: join(notes, "PRIVATE", "diary.md") }),
			callAnswer("write", { path: join("notes", "Private", "New.md"), content: "x" }),
			callAnswer("bash", { command: "cat notes/Private/Diary.md" }),
			callAnswer("codemode", { code: `return await tools.read({ path: ${JSON.stringify(diary)} })` }),
			script(READ_TOOL, { uri: "workspace://file/notes/Private/Diary.md" }),
			write({ do: "append", path: "Private/Diary.md", text: "x" }),
			write({ do: "create", path: "Private/Other.md", text: "x" }),
			callAnswer("read", { path: join("notes", "Alpha.md") }),
		);
		assert.ok(!said.includes(DIARY), said);
		assert.ok(said.includes("to [[Beta]]"), "the others are read");
		assert.equal(said.split("a note kept from the agents").length - 1 >= 5, true, said);
		assert.equal(await readFile(join(notes, "Private", "Diary.md"), "utf8"), `# Diary\n${DIARY} [[Alpha]] #hidden\n`);
		assert.equal(
			existsSync(join(notes, "Private", "Other.md")) || existsSync(join(notes, "Private", "New.md")),
			false,
		);
	});

	it("reaches a vault kept for every project, and keeps its private folder there too", async () => {
		const everywhere = join(at.folder, "everywhere");
		await mkdir(join(everywhere, "Own"), { recursive: true });
		await writeFile(join(everywhere, "Rule.md"), "Always test first\n");
		await writeFile(join(everywhere, "Own", "Secret.md"), "a word kept back\n");
		await keepVault(everywhere, ["Own"], "everywhere");
		const said = await ask(
			query({ what: "search", query: "test first", vault: "everywhere" }),
			query({ what: "search", query: "kept back", vault: "everywhere" }),
			callAnswer("read", { path: join(everywhere, "Own", "Secret.md") }),
		);
		assert.ok(said.includes("Rule.md"), said);
		assert.doesNotMatch(said, /a word kept back/);
	});

	it("never sends the model a private note a person mentions", async () => {
		const session = await sessionOfScript("Done.");
		const path = join(notes, "Private", "Diary.md");
		await send(
			session,
			"See ",
			mentionPart(FileMention, { machine: at.device, path }, "Diary.md"),
			ref("workspace://file/notes/Private/Diary.md", "snapshot"),
			ref("workspace://file/notes/Alpha.md", "snapshot"),
		);
		const sent = await last();
		assert.ok(sent.includes("to [[Beta]]") && sent.includes("withheld="), sent);
		assert.equal((await requests()).join("").includes(DIARY), false);
	});

	it("writes a decision once a person allows it", async () => {
		const session = await sessionOfScript(
			write({ do: "decision", title: "Use SQLite", context: "One user.", decision: "SQLite: see [[Alpha]]." }),
			"Done.",
		);
		const answered = send(session, "Go.");
		const request = await asked();
		await as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
		const said = results(await answered);
		assert.match(said, /Decisions/);
		await held(async ({ read }, ctx) => {
			const { hits } = await read.search({ query: "tag:decision", limit: 5 }, ctx);
			assert.match(hits[0]!.path, /^Decisions\/\d{4}-\d{2}-\d{2} Use SQLite\.md$/);
		});
	});
});
