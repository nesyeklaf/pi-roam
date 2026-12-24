// What a session's agents touch, told to the pages showing the session as it happens (`AgentFiles`): the editor and the
// explorer then look at once instead of at the watcher's next round, and Follow Agent opens the file. Seen at the file
// tools' results, nested calls of scripts included; a file a command changes is the watcher's to find. Nothing is kept.

import {
	event,
	type FacetHost,
	type FacetSelf,
	method,
	type PiRoamPrincipal,
	resolvedPath,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, chord, defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { workspacePlugin } from "../plugin.ts";
import { AgentFiles, Touched } from "./contract.ts";

/** The worker's one emitter of touched files. */
const Touches = workspacePlugin.local("touches", {
	version: 1,
	params: {},
	members: { touched: event(Touched), tell: method(Touched) },
});

/** Serves `AgentFiles` on the session's worker. */
export function serveAgentFiles(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Touches, (_params, self) => {
		const touched = self.events<Touched>();
		return {
			touched,
			tell: async (file) => {
				touched.emit(file);
				return null;
			},
		};
	});
	host.serve(
		AgentFiles,
		(_params, _principal, _admitted, self) => {
			const touches = self.get(Touches, {});
			return { touched: () => touches.touched };
		},
		{ admit: admitBySessionAccess(AgentFiles) },
	);
}

/** Tells what every agent's file tools touch; `harness` is the session's, read when asked. */
export function tellTouched(self: FacetSelf, harness: () => OpenHarness | undefined): void {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: workspacePlugin.id("tell-touched"),
			hooks: [
				hook(ToolTask, {
					afterTool: async (call, result, api, context) => {
						const touch = result.isError === true ? undefined : touchOf(call.name, call.arguments);
						if (touch === undefined) return undefined;
						const location = await harness()?.location(conversationKey(api.conversationId), context);
						const path = location === undefined ? undefined : resolvedPath(location.folder, touch.path);
						if (location === undefined || path === undefined) return undefined;
						await chord(
							async (ctx) =>
								(await ctx.get(Touches, {})).tell({ ...touch, machine: location.machine, path }, ctx),
							context,
						);
						return undefined;
					},
				}),
			],
		}),
	]);
}

/** What a call of a file tool touches: the arguments are the model's, so each is looked at before it is used. */
export function touchOf(
	tool: string,
	args: Readonly<Record<string, unknown>>,
): Pick<Touched, "path" | "how" | "line" | "near"> | undefined {
	const path = args.path;
	if (typeof path !== "string" || path === "") return undefined;
	switch (tool) {
		case "read": {
			const line = typeof args.offset === "number" && args.offset >= 1 ? { line: Math.floor(args.offset) } : {};
			return { path, how: "read", ...line };
		}
		case "write":
			return { path, how: "changed" };
		case "edit": {
			const first: unknown = Array.isArray(args.edits) ? args.edits[0] : args;
			const text = typeof first === "object" && first !== null && "newText" in first ? first.newText : undefined;
			const near = typeof text === "string" && text.trim() !== "" ? { near: text.slice(0, 200) } : {};
			return { path, how: "changed", ...near };
		}
		default:
			return undefined;
	}
}
