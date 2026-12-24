// The agents' tests' world (test code): one server with this plugin and a model that answers from a script and writes down
// every request it gets, a fresh project folder per case, and what a case does there as the owner.

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach } from "node:test";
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
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { RefMention, type RefMode } from "../context/refs.ts";
import { PolicyKind } from "../contract.ts";
import { type VaultId, VaultKind } from "../knowledge/contract.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const MODEL_PLUGIN = "eysen.recording-model";

/** What every case's \`.env\` holds. */
export const SECRET = "TOKEN=hunter2";

/** Pi Roam's own \`@file\` mention, as its page sends it (its files plugin does not export the type). */
export const FileMention = defineMentionType(plugin("pi.files").id("file"), obj({ machine: str(), path: str() }));

let t: TestServer;
let owner: PagePerson;
let scratch: string;

/** The case's machine, folder, project and its policy (\`undefined\`: none); set anew for each case. */
export const at = {} as { device: MachineId; folder: string; project: WorkspaceId; policy: ThingId | undefined };

/** Starts the server for the calling file's tests and gives each a folder with \`.env\` and \`main.ts\` and a project on it. */
export function withAgents(): void {
	before(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "agents-model-")));
		t = await testServer({ plugins: [PLUGIN, await recordingModel()] }, context);
		owner = await machineOwner(t, context);
		at.device = await asServer(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			return (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		});
	});
	after(async () => {
		await t?.close(context);
		await rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	});
	beforeEach(async () => {
		at.folder = await realpath(await mkdtemp(join(tmpdir(), "agents-")));
		await writeFile(join(at.folder, ".env"), SECRET);
		await writeFile(join(at.folder, "main.ts"), "export const answer = 42;\n");
		await place(true);
	});
	afterEach(() => rm(at.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
}

/** Every request the model got so far, each as its messages' JSON. */
export async function requests(): Promise<readonly string[]> {
	return (await readFile(join(scratch, "requests.jsonl"), "utf8")).trim().split("\n");
}

/** Every plugin's reported errors so far. */
export function serverErrors(): readonly unknown[] {
	return t.errors;
}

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
	const start = "streamSimple: (model, context, options) => {";
	assert.ok(source.includes(start), "the test model's request code is where it was");
	const log = JSON.stringify(join(scratch, "requests.jsonl"));
	await writeFile(
		worker,
		`import { appendFileSync } from "node:fs";\n${source.replace(start, () => `${start} appendFileSync(${log}, JSON.stringify(context.messages) + "\\n");`)}`,
	);
	return copy;
}

/** Makes the case's project on its folder, with the policy (`held`) or without. */
export async function place(held: boolean): Promise<void> {
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const input = { folder: ids.folder(at.folder) };
		at.project = (await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx)).workspace;
		at.policy = undefined;
		if (!held) return;
		at.policy = (
			await makeThing(things, PolicyKind, { workspace: at.project, name: "Permissions", input: {}, by }, ctx)
		).thing;
	});
}

/** A vault of the notes in `folder` in the case's project or at Global, added by the owner; the folders `kept` from the agents. */
export async function keepVault(
	folder: string,
	kept: readonly string[],
	where: "project" | "everywhere" = "project",
): Promise<VaultId> {
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const input = { machine: at.device, folder, private: [...kept] };
		const workspace = where === "project" ? at.project : await things.pi({}, ctx);
		const { thing } = await makeThing(things, VaultKind, { workspace, name: "Notes", input, by }, ctx);
		return thing;
	});
}

/** A session in the project whose model answers `script` in turn. */
export async function sessionOfScript(...script: readonly string[]): Promise<SessionId> {
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const kind = plugin(MODEL_PLUGIN).id("faux") as KindName;
		const { thing } = await things.make({ kind, name: "Model", workspace: at.project, input: { script }, by }, ctx);
		const model = { provider: ids.thing(thing, ModelProvider), model: ids.model("faux-1"), thinking: "off" } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: at.project, name: "Task", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
}

/** Sends `parts` as the owner and waits for one more "Done."; the conversation's window then. */
export async function send(session: SessionId, ...parts: readonly SendPart[]): Promise<ConversationView> {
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
export function results(view: ConversationView): string {
	return JSON.stringify(view.entries.filter((entry) => entry.kind === "pi.tool-result") as unknown as JsonObject[]);
}

/** `session`'s main conversation, as the caller of `ctx` holds it. */
export async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The approval the owner is asked for: waits for it in their Inbox. */
export function asked() {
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

/** How many requests the owner may answer now. */
export function inboxCount() {
	return as(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
}

/** Runs `fn` as the server. */
export function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

/** Runs `fn` as the owner. */
export async function as<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** A message's reference to `uri`. */
export const ref = (uri: string, as: RefMode) => mentionPart(RefMention, { uri, as }, uri.slice(-20));

/** The last request the model got. */
export const last = async () => (await requests()).at(-1)!;
