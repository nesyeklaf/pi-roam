// The agents' tools on the workspace itself: see what the person has open, bring something in sight, choose a layout. They
// change what the person's page shows and nothing else, so they ask no permission; the page keeps the person's focus and
// offers the way back (`answer-desk.tsx`).

import { agentTool, bool, described, obj, oneOf, opt, resolvedPath, str } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { refInfo } from "../context/read-ref.ts";
import type { KeptOn } from "../context/ref-worker.ts";
import { formatRef, noAddress, parseRef, URI_MAX } from "../context/uri.ts";
import { PRESETS, WorkspaceToolsKind } from "../contract.ts";
import { type DeskAct, type DeskAnswer, VIEWS } from "./contract.ts";
import { DeskNow } from "./desk-server.ts";

/** The tools' names as the agents call them. */
export const SEE_TOOL = agentTool(WorkspaceToolsKind.name, "inspect");
export const OPEN_TOOL = agentTool(WorkspaceToolsKind.name, "open");
export const LAYOUT_TOOL = agentTool(WorkspaceToolsKind.name, "layout");

const NOBODY = "No page shows the workspace now, so there is nothing in sight; the person may be in Chat Mode.";
const KEPT = "The person keeps what the workspace shows to themselves.";

/** The agents' tools on the desk; `harness` is the session's, `kept` what its agents never read. */
export function deskTools(harness: () => OpenHarness | undefined, kept: KeptOn): readonly CodeModeTool[] {
	const ask = (act: DeskAct, context: Parameters<CodeModeTool["execute"]>[2]) =>
		chord(async (ctx) => (await ctx.get(DeskNow, {})).ask(act, ctx), context);
	return [
		defineTool({
			name: SEE_TOOL,
			description:
				"See what the person's workspace shows now: the mode, the focus, and each open view with its workspace:// address " +
				"(a file with the selected lines, a terminal with its last failed command, a web page). Read an address with the read " +
				"tool of the workspace. `selection`: the text selected in the editor, unsaved edits included.",
			parameters: obj({ selection: opt(bool()) }),
			structuredOutputSchema: obj({
				shows: opt(str()),
				selection: opt(obj({ uri: str(), text: str(), unsaved: bool() })),
				note: opt(str()),
			}),
			replay: "safe",
			execute: async ({ selection = false }, _api, context) => {
				const now = await chord(async (ctx) => (await ctx.get(DeskNow, {})).now({}, ctx), context);
				if (now.kind === "none") return answered({ note: NOBODY });
				if (now.text === null) return answered({ note: KEPT });
				const shows = now.text;
				if (!selection) return answered({ shows });
				const answer = await ask({ do: "selection" }, context);
				if (answer.kind === "selection") {
					const { uri, text, unsaved } = answer;
					return answered({ shows, selection: { uri, text, unsaved } });
				}
				return answered({ shows, note: answer.kind === "refused" ? `No selection: ${answer.why}.` : NOBODY });
			},
		}),
		defineTool({
			name: OPEN_TOOL,
			description:
				"Show the person something in their workspace: what a workspace:// address names (a file at its lines, a terminal, a " +
				"web page that is open, the changes), or a view by name. It comes in sight beside where they work; `focus` moves " +
				"their focus there too, unless they are typing. To open a new web page use the browser tool.",
			parameters: obj({
				uri: opt(described(str({ min: 1, max: URI_MAX }), "The address. Left out: name a `view`.")),
				view: opt(oneOf(...VIEWS)),
				focus: opt(bool()),
			}),
			structuredOutputSchema: obj({ opened: str(), focused: bool() }),
			execute: async ({ uri, view, focus = false }, api, context) => {
				if (uri === undefined) {
					if (view === undefined) return failed("Name a `uri` or a `view`.");
					return told(await ask({ do: "view", view, focus }, context), view);
				}
				const ref = parseRef(uri);
				if (ref === undefined) return failed(noAddress(uri));
				if (ref.kind !== "file") return told(await ask({ do: "open", uri, focus }, context), uri);
				const open = harness();
				const at = await open?.location(conversationKey(api.conversationId), context);
				const env = at === undefined ? undefined : await open?.env(at, context);
				if (at === undefined || env === undefined) return failed("There is no machine to open a file on.");
				// Said here rather than on the person's screen: a file that isn't there, or that the agents may not read.
				const info = await refInfo(ref, env, (path) => kept(at.machine, path), context);
				if (info.kind !== "info") return failed(`${uri}: ${info.reason}`);
				const path = resolvedPath(at.folder, ref.path) ?? ref.path;
				const full = formatRef({ ...ref, path: path.replaceAll("\\", "/") });
				return told(await ask({ do: "open", uri: full, at, focus }, context), uri);
			},
		}),
		defineTool({
			name: LAYOUT_TOOL,
			description:
				"Arrange the person's workspace for a kind of work: development (files, editor, terminals), research (browser, notes), " +
				"debugging (browser, editor, terminals), knowledge (notes, editor). What is open stays open. Do this when the work " +
				"changes its kind or the person asks, not for a single file; they can take it back.",
			parameters: obj({ layout: oneOf(...PRESETS) }),
			structuredOutputSchema: obj({ opened: str(), focused: bool() }),
			execute: async ({ layout }, _api, context) => told(await ask({ do: "layout", layout }, context), layout),
		}),
	];
}

/** An ask's answer as its tool's. */
function told(answer: DeskAnswer | { readonly kind: "none" }, opened: string) {
	switch (answer.kind) {
		case "none":
			return failed(NOBODY);
		case "refused":
			return failed(`${opened}: ${answer.why}`);
		default:
			return answered({ opened, focused: answer.kind === "done" && answer.focused });
	}
}

function failed(text: string) {
	return { output: [{ type: "text" as const, text }], isError: true as const };
}
