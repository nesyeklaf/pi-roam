// The gate on a real server with real session workers (`testServer`) and the test model, whose script calls the tools: a
// write waits for a person and then happens or doesn't, a secret is never read (also through a link, a script or Pi's own
// `@file` mention, and never sent to a model, a compaction's included), commands run but a destructive one asks, a
// project without the policy is as before. The model is a copy of the test one that writes down every request it gets.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonObject,
	type KindName,
	obj,
	type PiRoamPrincipal,
	plugin,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	str,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { defineMentionType, mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, type SendPart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { PolicyKind } from "../contract.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const SECRET = "TOKEN=hunter2";
const MODEL_PLUGIN = "eysen.recording-model";

/** Pi Roam's own `@file` mention, as its page sends it (its files plugin does not export the type). */
const FileMention = defineMentionType(plugin("pi.files").id("file"), obj({ machine: str(), path: str() }));

let t: TestServer;
let owner: PagePerson;
let device: MachineId;
/** Where the recording model writes the requests it gets, and the plugin's copy. */
let scratch: string;
let folder: string;
let project: WorkspaceId;
let policy: ThingId | undefined;

before(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "gate-model-")));
	t = await testServer({ plugins: [PLUGIN, await recordingModel()] }, context);
	owner = await machineOwner(t, context);
	device = await asServer(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		return (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
	});
});

after(async () => {
	await t?.close(context);
	await rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "gate-")));
	await writeFile(join(folder, ".env"), SECRET);
	await writeFile(join(folder, "main.ts"), "export const answer = 42;\n");
	await place(true);
});

afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

describe("workspace permissions", () => {
	it("let a write happen once a person allows it", async () => {
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		const answered = send(session, "Go.");
		const request = await asked();
		assert.equal(existsSync(join(folder, "new.txt")), false, "parked until answered");
		await as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));
		await answered;
		assert.equal(await readFile(join(folder, "new.txt"), "utf8"), "hello");
	});

	it("refuse a write a person declines", async () => {
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		const answered = send(session, "Go.");
		const request = await asked();
		await as(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
		assert.match(results(await answered), /A person declined this/);
		assert.equal(existsSync(join(folder, "new.txt")), false);
	});

	it("let a parked write go once the rules allow it", async () => {
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		const answered = send(session, "Go.");
		await asked();
		await as(async (ctx) => {
			const edit = withTicks(await ctx.get(PolicyKind.contract, { workspace: project, thing: policy! }), "edit")!;
			await edit.setRules({ rules: { write: true, shell: true, tools: false, browser: false } }, ctx);
		});
		await answered;
		assert.ok(existsSync(join(folder, "new.txt")));
		assert.equal(await inboxCount(), 0);
	});

	it("never read a secret, by its name, through a link or from a script, and read the rest", async () => {
		await mkdir(join(folder, ".ssh"));
		await writeFile(join(folder, ".ssh", "config"), SECRET);
		// A junction needs no rights on Windows; elsewhere it is a symbolic link.
		await symlink(join(folder, ".ssh"), join(folder, "notes"), "junction");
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
		assert.ok(existsSync(join(folder, "ran.txt")), "the first ran without asking");
		await as(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
		await answered;
		assert.ok(existsSync(join(folder, "ran.txt")), "the destructive one never ran");
	});

	it("keep a secret a person mentions from the model, in its requests and in a compaction", async () => {
		const session = await sessionOfScript("Done.");
		const file = (name: string) => mentionPart(FileMention, { machine: device, path: join(folder, name) }, name);
		await send(session, "Compare ", file(".env"), " and ", file("main.ts"));
		// Past what a compaction keeps as it is, so the mention's turn is what it would summarize.
		await send(session, "word ".repeat(20_000));
		const feed = (ctx: Ctx<PiRoamPrincipal>) => mainOf(session, ctx);
		await assert.rejects(as(async (ctx) => withTicks(await feed(ctx), "configure")!.compact({}, ctx)));
		const requests = await readFile(join(scratch, "requests.jsonl"), "utf8");
		assert.ok(requests.includes("answer = 42"), "the other file reached the model");
		assert.ok(requests.includes("withheld="), "the model is told");
		assert.equal(requests.includes(SECRET), false);
	});
});

describe("a project without workspace permissions", () => {
	it("is as before: a write asks nobody, and a mentioned file reaches the model, in a compaction too", async () => {
		await place(false);
		const session = await sessionOfScript(callAnswer("write", { path: "new.txt", content: "hello" }), "Done.");
		await send(session, "Go.");
		assert.ok(existsSync(join(folder, "new.txt")));
		const open = "TOKEN=nobody-minds";
		await writeFile(join(folder, ".env"), open);
		const talk = await sessionOfScript("Done.");
		await send(talk, "Read ", mentionPart(FileMention, { machine: device, path: join(folder, ".env") }, ".env"));
		await send(talk, "word ".repeat(20_000));
		await as(async (ctx) => withTicks(await mainOf(talk, ctx), "configure")!.compact({}, ctx));
		const requests = (await readFile(join(scratch, "requests.jsonl"), "utf8")).trim().split("\n");
		assert.equal(
			requests.filter((request) => request.includes(open)).length,
			3,
			"two sends and the summary's request",
		);
	});
});

/** The test model provider's plugin, copied to write each request's messages down before it answers. */
async function recordingModel(): Promise<string> {
	const copy = join(scratch, "model");
	await cp(TEST_MODEL_PROVIDER, copy, { recursive: true });
	// Its own name is kept for Pi Roam's plugins, and any other plugin has a version.
	for (const name of await readdir(copy)) {
		const text = await readFile(join(copy, name), "utf8");
		const own = name === "plugin.json" ? `"${MODEL_PLUGIN}", "version": "1.0.0"` : `"${MODEL_PLUGIN}"`;
		await writeFile(join(copy, name), text.replaceAll('"pi.test-model-provider"', own));
	}
	const worker = join(copy, "worker.ts");
	const source = await readFile(worker, "utf8");
	const at = "streamSimple: (model, context, options) => {";
	assert.ok(source.includes(at), "the test model's request code is where it was");
	const log = JSON.stringify(join(scratch, "requests.jsonl"));
	await writeFile(
		worker,
		`import { appendFileSync } from "node:fs";\n${source.replace(at, () => `${at} appendFileSync(${log}, JSON.stringify(context.messages) + "\\n");`)}`,
	);
	return copy;
}

/** Makes the case's project on its folder, with the policy (`held`) or without. */
async function place(held: boolean): Promise<void> {
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const input = { folder: ids.folder(folder) };
		project = (await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx)).workspace;
		if (!held) return;
		policy = (await makeThing(things, PolicyKind, { workspace: project, name: "Permissions", input: {}, by }, ctx))
			.thing;
	});
}

/** A session in the project whose model answers `script` in turn. */
async function sessionOfScript(...script: readonly string[]): Promise<SessionId> {
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const kind = plugin(MODEL_PLUGIN).id("faux") as KindName;
		const { thing } = await things.make({ kind, name: "Model", workspace: project, input: { script }, by }, ctx);
		const model = { provider: ids.thing(thing, ModelProvider), model: ids.model("faux-1"), thinking: "off" } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: project, name: "Task", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
}

/** Sends `parts` as the owner and waits for one more "Done."; the conversation's window then. */
async function send(session: SessionId, ...parts: readonly SendPart[]): Promise<ConversationView> {
	const done = (view: unknown) =>
		((view as ConversationView | null)?.entries ?? []).filter(
			(entry) => entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("Done."),
		).length;
	return as(async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const watching = await read.view.watch(ctx);
		const before = done(read.view.value);
		await watching.stop();
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: [...parts], whenBusy: "steer", requestId: uuidv7() }, ctx);
		return (await until(read.view, (view) => done(view) > before, within("the answer", ctx))) as ConversationView;
	});
}

/** The window's tool results, as text. */
function results(view: ConversationView): string {
	return JSON.stringify(view.entries.filter((entry) => entry.kind === "pi.tool-result") as unknown as JsonObject[]);
}

async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The approval the owner is asked for: waits for it in their Inbox. */
function asked() {
	return as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (now) => now !== revision, within("the approval request", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

function inboxCount() {
	return as(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function as<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}
