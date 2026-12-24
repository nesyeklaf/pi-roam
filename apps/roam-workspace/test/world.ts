// The full-page tests' world (test code): a real server with this plugin, a project on a folder of the case's own, a session in
// it whose model answers from a script, and the owner's page.

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Terminals } from "@earendil-works/pi-roam/v1/terminals";
import {
	type Browser,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

export type World = {
	readonly page: OpenedPage;
	readonly b: Browser;
	readonly session: SessionId;
	readonly project: WorkspaceId;
	readonly device: MachineId;
	readonly dir: string;
	/** The session's address in the workspace app (`mode` left out: Workspace) or the coding app. */
	at(mode?: "chat" | "review"): string;
	/** Runs `fn` on the server as the owner. */
	asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T>;
	/** Types `text` into the composer; with `send`, sends it. */
	write(text: string, send?: boolean): Promise<void>;
	close(): Promise<void>;
};

/** The world at `viewport`, its model answering `script` in turn. */
export async function world(
	script: readonly string[],
	{ viewport = DESKTOP, plugins = [] }: { readonly viewport?: Viewport; readonly plugins?: readonly string[] } = {},
): Promise<World> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "workspace-")));
	const made = { pi: "", project: "", session: "", device: "" };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, PLUGIN, ...plugins],
			ownServer: "a server with this plugin, and terminals that outlive a case",
			viewport,
			as: async (server, ctx) => {
				const owner = await machineOwner(server, ctx);
				await server.host.root(async (root) => {
					const one = await root.get(OneThing, { kind: ThisDevice.name });
					made.device = await until(one.thing, (thing) => thing !== "", within("This device", root));
					const things = await root.get(Things, {});
					const by = { kind: "person", person: owner.person } as const;
					const pi = await things.pi({}, root);
					const input = { folder: dir as FolderPath };
					const project = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, root);
					const provider = await testModelProvider(
						server,
						{ workspace: project.workspace, by: owner, script },
						root,
					);
					const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
					const session = await makeWorkspace(
						things,
						SessionWorkspace,
						{ workspace: project.workspace, name: "Fix login", input: { model }, by },
						root,
					);
					Object.assign(made, { pi, project: project.workspace, session: sessionOf(session.workspace) });
				}, ctx);
				return owner;
			},
		},
		context,
	);
	const b = page.browser;
	const field = "[data-composer-field] [contenteditable]";
	return {
		page,
		b,
		dir,
		session: made.session as SessionId,
		project: made.project as WorkspaceId,
		device: made.device as MachineId,
		at: (mode) => {
			const path = `/w/${made.pi}/${made.project}/${made.session}`;
			if (mode === "chat") return `${path}?app=pi.coding.app`;
			return `${path}${mode === "review" ? "/-/review" : ""}?app=eysen.workspace.app`;
		},
		asOwner: (fn) => page.server.host.root(fn, context, { principal: page.as }),
		write: async (text, send = false) => {
			await b.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			await b.click(field);
			await b.call("Input.insertText", { text });
			if (send) await b.click("[data-composer-send]");
		},
		close: async () => {
			try {
				// A shell holds its folder on Windows, and outlives the page and the server.
				await page.server.host.root((ctx) => endTerminals(made.session as SessionId, ctx), context, {
					principal: page.as,
				});
				await page.close(context);
			} finally {
				// A program of the case may still hold the folder on Windows for a moment.
				await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
			}
		},
	};
}

/** Ends every terminal of `session`. */
export async function endTerminals(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const terminals = await ctx.get(Terminals, { session });
	const { rows } = await until(terminals.terminals, () => true, within("the session's terminals", ctx));
	for (const { terminal } of rows) await terminals.close({ terminal, force: true }, ctx);
}

/** The server's errors but the one every Windows server has: Pi Roam has no SSH hosts there yet. */
export function serverErrors(w: World): readonly unknown[] {
	return w.page.server.errors.filter((error) => !JSON.stringify(error).includes("pi.ssh.access"));
}

/**
 * The page's errors but a known one of Pi Roam's own Changes pane: it holds the review's comments
 * and returns before reading them until the repository has loaded, which the page warns about.
 */
export function pageErrors(w: World): readonly string[] {
	return w.b.errors.filter((error) => !error.includes('reads "comments" but never uses it'));
}

/** Whether the page shows `selector`, as an expression to wait for. */
export const shows = (selector: string): string => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** The text of the editor in sight, as an expression; `undefined` when none is. CodeMirror is in a shadow root. */
export const CODE =
	'[...(document.querySelector("[data-workspace-code]")?.shadowRoot.querySelectorAll(".cm-line") ?? [])].map((line) => line.textContent).join("\\n")';

/** Opens the explorer's file `name` in the editor and waits for it. */
export async function openFile(w: World, name: string): Promise<void> {
	await w.b.wait(shows(`[data-workspace-entry="${name}"]`));
	await w.b.click(`[data-workspace-entry="${name}"]`);
	await w.b.wait(shows(`[data-workspace-code$="${name}"]`));
}

/** Presses `key` with Control (`ctrl`) and Shift (`shift`) as asked. */
export async function press(
	w: World,
	key: string,
	{ ctrl = false, shift = false }: { readonly ctrl?: boolean; readonly shift?: boolean } = {},
): Promise<void> {
	const code = KEYS[key] ?? key.toUpperCase().charCodeAt(0);
	const event = {
		key,
		code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
		windowsVirtualKeyCode: code,
		modifiers: (ctrl ? 2 : 0) + (shift ? 8 : 0),
	};
	// Without its character, Enter submits no form.
	const typed = key === "Enter" ? { type: "keyDown", text: "\r" } : { type: "rawKeyDown" };
	await w.b.call("Input.dispatchKeyEvent", { ...typed, ...event });
	await w.b.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

const KEYS: Readonly<Record<string, number>> = {
	Home: 36,
	End: 35,
	ArrowDown: 40,
	ArrowUp: 38,
	Escape: 27,
	Enter: 13,
	Backspace: 8,
};

/** Puts the caret at line `line`'s start and types `text` there. */
export async function typeAt(w: World, line: number, text: string): Promise<void> {
	await w.b.click("[data-workspace-code]");
	await press(w, "Home", { ctrl: true });
	for (let at = 1; at < line; at++) await press(w, "ArrowDown");
	await press(w, "Home");
	await w.b.call("Input.insertText", { text });
}
