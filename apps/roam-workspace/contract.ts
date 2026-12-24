// The plugin's contract for every host: the app's id and its modes, the workspace permissions and the approval a person
// gives. Data only.

import { admin, bool, method, obj, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { PolicyRules } from "./context/policy.ts";
import { messages } from "./messages.ts";
import { workspacePlugin } from "./plugin.ts";

/** The app showing a session in Workspace and Review Mode. */
export const WorkspaceApp = workspacePlugin.app("app");

/** The app's modes: the free grid, and the agent's changes beside the chat. */
export const MODES = ["workspace", "review"] as const;

/** One of the app's modes (see `MODES`). Chat Mode is the coding app, none of this app's. */
export type Mode = (typeof MODES)[number];

/** The built-in layouts of Workspace Mode, in the order the menu shows them. */
export const PRESETS = ["development", "research", "debugging", "knowledge"] as const;

/** A built-in layout's name (see `PRESETS`). */
export type Preset = (typeof PRESETS)[number];

/** The agents' workspace tools, one switch each. */
export const WORKSPACE_SWITCHES = [
	"inspect",
	"search",
	"open",
	"layout",
	"read",
	"browser-inspect",
	"browser-act",
	"knowledge-query",
	"knowledge-write",
] as const;

/** The agents' workspace tools (`eysen__workspace__tools__…`): in effect everywhere from Pi down, off by its switches. */
export const WorkspaceToolsKind = workspacePlugin.thing("tools", toolSwitches(WORKSPACE_SWITCHES, "Workspace tools"));

/**
 * Workspace permissions: what the agents may do at and below its place without asking (`context/policy.ts`). A place
 * without one is unchanged; adding it to a project is how a project takes the policy, in every mode.
 */
export const PolicyKind = workspacePlugin.thing("policy", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	state: { rules: PolicyRules },
	methods: {
		/** Replaces the rules. */
		setRules: method(obj({ rules: PolicyRules })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["rules"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setRules"], atLeast: admin },
	},
	input: obj({}),
});

/**
 * May the agent do this? A person in the session (Participant or above) answers on its card or in the Inbox; the first
 * answer settles it. The parked call learns the answer itself, so it starts no turn of its own.
 */
export const ActionApproval = workspacePlugin.request("action", {
	version: 1,
	input: obj({ action: str({ max: 20_000 }), because: str({ max: 400 }) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("approvalTitle"),
	describe: ({ action }) => action,
	waiting: "Waiting for a person to approve this",
});
