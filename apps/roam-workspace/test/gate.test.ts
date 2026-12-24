// The gate on a real server with real session workers (`testServer`) and the test model, whose script calls the tools: a
// write waits for a person and then happens or doesn't, a secret is never read (also through a link, a script or Pi's own
// `@file` mention, and never sent to a model, a compaction's included), commands run but a destructive one asks, a
// project without the policy is as before. The model is a copy of the test one that writes down every request it gets.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { describe, it } from "node:test";
import { type Ctx, type PiRoamPrincipal, Request, withTicks } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { PolicyKind } from "../contract.ts";
import {
	as,
	asked,
	at,
	FileMention,
	inboxCount,
	mainOf,
	place,
	requests,
	results,
	SECRET,
	send,
	sessionOfScript,
	withAgents,
} from "./agents.ts";

withAgents();

describe("workspace permissions", () => {
	it("let a write happen once a person allows it", async () => {
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		const answered = send(session, "Go.");
		const request = await asked();
		assert.equal(existsSync(join(at.folder, "new.txt")), false, "parked until answered");
		await as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
		await answered;
		assert.equal(await readFile(join(at.folder, "new.txt"), "utf8"), "hello");
	});

	it("say when a write replaces a file, and when it is outside the project's folder", async () => {
		const outside = join(dirname(at.folder), `outside-${basename(at.folder)}.txt`);
		await writeFile(outside, "the person's own");
		try {
			for (const [path, says] of [
				["new.txt", /"Write (?!.*outside)/],
				["main.ts", /"Replace the whole file (?!.*outside)/],
				[outside, /"Replace the whole file .*\(outside the project's folder\)/],
			] as const) {
				const session = await sessionOfScript(callAnswer("write", { path, content: "hello" }), "Done.");
				const answered = send(session, "Go.");
				const request = await asked();
				await as(async (ctx) => {
					const open = await ctx.get(Request, { request });
					assert.match(JSON.stringify((await open.read!({}, ctx)).input), says);
					await open.decline!({}, ctx);
				});
				await answered;
			}
			assert.equal(await readFile(outside, "utf8"), "the person's own");
		} finally {
			await rm(outside, { force: true });
		}
	});

	it("refuse a write a person declines", async () => {
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		const answered = send(session, "Go.");
		const request = await asked();
		await as(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
		assert.match(results(await answered), /A person declined this/);
		assert.equal(existsSync(join(at.folder, "new.txt")), false);
	});

	it("let a parked write go once the rules allow it", async () => {
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		const answered = send(session, "Go.");
		await asked();
		await as(async (ctx) => {
			const edit = withTicks(
				await ctx.get(PolicyKind.contract, { workspace: at.project, thing: at.policy! }),
				"edit",
			)!;
			await edit.setRules({ rules: { write: true, shell: true, tools: false, browser: false } }, ctx);
		});
		await answered;
		assert.ok(existsSync(join(at.folder, "new.txt")));
		assert.equal(await inboxCount(), 0);
	});

	it("never read a secret, by its name, through a link or from a script, and read the rest", async () => {
		await mkdir(join(at.folder, ".ssh"));
		await writeFile(join(at.folder, ".ssh", "config"), SECRET);
		// A junction needs no rights on Windows; elsewhere it is a symbolic link.
		await symlink(join(at.folder, ".ssh"), join(at.folder, "notes"), "junction");
		const session = await sessionOfScript(
			callAnswer("read", { path: ".env" }),
			callAnswer("read", { path: "notes/config" }),
			callAnswer("codemode", { code: 'return await tools.read({ path: ".env" })' }),
			callAnswer("read", { path: "main.ts" }),
			"Done.",
		);
		const view = await send(session, "Go.");
		const read = results(view);
		assert.match(read, /Workspace permissions refuse this: it is an environment file/);
		assert.match(read, /credential folder/);
		assert.match(read, /answer = 42/);
		assert.equal(JSON.stringify(view).includes(SECRET), false);
		assert.equal(await inboxCount(), 0, "a read is refused, not asked");
	});

	it("run a command, but ask before a destructive one", async () => {
		const session = await sessionOfScript(
			callAnswer("bash", { command: "echo ran > ran.txt" }),
			callAnswer("bash", { command: "rm -rf ran.txt" }),
			"Done.",
		);
		const answered = send(session, "Go.");
		const request = await asked();
		assert.ok(existsSync(join(at.folder, "ran.txt")), "the first ran without asking");
		await as(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
		await answered;
		assert.ok(existsSync(join(at.folder, "ran.txt")), "the destructive one never ran");
	});

	it("keep a secret a person mentions from the model, in its requests and in a compaction", async () => {
		const session = await sessionOfScript("Done.");
		const file = (name: string) =>
			mentionPart(FileMention, { machine: at.device, path: join(at.folder, name) }, name);
		await send(session, "Compare ", file(".env"), " and ", file("main.ts"));
		// Past what a compaction keeps as it is, so the mention's turn is what it would summarize.
		await send(session, "word ".repeat(20_000));
		const feed = (ctx: Ctx<PiRoamPrincipal>) => mainOf(session, ctx);
		await assert.rejects(as(async (ctx) => withTicks(await feed(ctx), "configure")!.compact({}, ctx)));
		const sent = (await requests()).join("\n");
		assert.ok(sent.includes("answer = 42"), "the other file reached the model");
		assert.ok(sent.includes("withheld="), "the model is told");
		assert.equal(sent.includes(SECRET), false);
	});
});

describe("a project without workspace permissions", () => {
	it("is as before: a write asks nobody, and a mentioned file reaches the model, in a compaction too", async () => {
		await place(false);
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		await send(session, "Go.");
		assert.ok(existsSync(join(at.folder, "new.txt")));
		const open = "TOKEN=nobody-minds";
		await writeFile(join(at.folder, ".env"), open);
		const talk = await sessionOfScript("Done.");
		await send(
			talk,
			"Read ",
			mentionPart(FileMention, { machine: at.device, path: join(at.folder, ".env") }, ".env"),
		);
		await send(talk, "word ".repeat(20_000));
		await as(async (ctx) => withTicks(await mainOf(talk, ctx), "configure")!.compact({}, ctx));
		assert.equal(
			(await requests()).filter((request) => request.includes(open)).length,
			3,
			"two sends and the summary's request",
		);
	});
});
