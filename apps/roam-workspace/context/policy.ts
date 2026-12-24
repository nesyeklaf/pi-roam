// What the agents may do in a project with workspace permissions: one decision for every tool call and every reference.
// Pure: the worker's gate and the tests share it.
//
// Reading is free but for secrets, which are never read. Changing files, other plugins' and servers' tools, and the
// browser ask, unless a rule allows them; passwords, sign-in pages and weighty buttons there always do. Shell commands follow their own rule (allowed from the start, the owner's
// choice: docs/workspace-plan/DECISIONS.md D-009). Two things always ask, whatever the rules: a command recognized as
// destructive, and anything writing to or naming a secret. Recognizing a command is best effort, no sandbox.

import { bool, obj, type Static } from "@earendil-works/pi-roam/v1";
import { secretInCommand, secretPath } from "./secrets.ts";

/** What a project's rules let the agents do without asking. */
export const PolicyRules = obj({
	/** Change and create files. */
	write: bool(),
	/** Run commands and type into terminals. */
	shell: bool(),
	/** Use the tools of MCP servers and of plugins that aren't Pi Roam's own. */
	tools: bool(),
	/** Click, type and navigate in the workspace's browser. */
	browser: bool(),
});

/** What a project's rules let the agents do without asking (see `PolicyRules`). */
export type PolicyRules = Static<typeof PolicyRules>;

/** The rules a project starts with. */
export const DEFAULT_POLICY: PolicyRules = { write: false, shell: true, tools: false, browser: false };

/** What a tool call or a reference does, as the policy sees it. */
export type Action =
	| { readonly kind: "free" }
	| { readonly kind: "read"; readonly path: string }
	/** `replaces`: a whole file that is there is lost. `outside`: the file isn't in the folder the agent works in. */
	| { readonly kind: "write"; readonly path: string; readonly replaces?: boolean; readonly outside?: boolean }
	/** Writes into the person's notes; a private folder takes nothing, whatever the rules. */
	| { readonly kind: "note" }
	| { readonly kind: "run"; readonly command: string }
	| { readonly kind: "tool"; readonly tool: string }
	/** An act on a web page; what it is exactly, and why it asks whatever the rules, only the browser knows. */
	| { readonly kind: "browser"; readonly what: string; readonly always: string | null }
	| { readonly kind: "never"; readonly because: string };

/** The policy's answer; `because` is read by the person asked and by the model. */
export type Decision =
	| { readonly kind: "allow" }
	| { readonly kind: "ask"; readonly because: string }
	| { readonly kind: "deny"; readonly because: string };

const ALLOW: Decision = { kind: "allow" };

/**
 * What `rules` answer to `action`: with several (a policy per place), each must allow it, the strictest wins. Without any
 * nothing is held back but the browser: it is this plugin's own, and acts nowhere before somebody allowed it.
 */
export function decide(rules: readonly PolicyRules[], action: Action): Decision {
	if (rules.length === 0 && action.kind !== "browser" && action.kind !== "never") return ALLOW;
	switch (action.kind) {
		case "free":
			return ALLOW;
		case "read": {
			const secret = secretPath(action.path);
			return secret === undefined ? ALLOW : { kind: "deny", because: `it is ${secret}` };
		}
		case "write": {
			const secret = secretPath(action.path);
			if (secret !== undefined) return { kind: "ask", because: `it changes ${secret}` };
			const does = action.replaces ? "it replaces a whole file that is there" : "it changes a file";
			return allowed(rules, "write", action.outside ? `${does}, outside the project's folder` : does);
		}
		case "note":
			return allowed(rules, "write", "it writes a note");
		case "run": {
			const destroys = destructive(action.command);
			if (destroys !== undefined) return { kind: "ask", because: `it looks destructive (${destroys})` };
			const secret = secretInCommand(action.command);
			if (secret !== undefined) return { kind: "ask", because: `it names a secret (${secret.slice(0, 100)})` };
			return allowed(rules, "shell", "it runs a command");
		}
		case "tool":
			return allowed(rules, "tools", "the tool is not Pi Roam's own");
		case "browser":
			if (action.always !== null) return { kind: "ask", because: action.always };
			if (rules.length === 0) return { kind: "ask", because: "it acts on a web page" };
			return allowed(rules, "browser", "it acts on a web page");
		case "never":
			return { kind: "deny", because: action.because };
	}
}

function allowed(rules: readonly PolicyRules[], rule: keyof PolicyRules, because: string): Decision {
	return rules.every((each) => each[rule]) ? ALLOW : { kind: "ask", because };
}

/** Commands that destroy work or can't be taken back, each with the words a person reads. */
const DESTRUCTIVE: readonly (readonly [RegExp, string])[] = [
	[/\brm\s+(-\S+\s+)*-{1,2}\S*[rRf]/, "rm"],
	[/\b(rmdir|rd)\s+\/s/i, "rmdir /s"],
	[/\b(del|erase)\s+.*\/[sqf]\b/i, "del"],
	[/\b(remove-item|ri)\b.*\s-(r|fo)/i, "Remove-Item"],
	[/\bclear-content\b|\bformat-volume\b|\bclear-disk\b|\bdiskpart\b/i, "erases data"],
	[/\bfind\b.*\s-delete\b/, "find -delete"],
	[/\bgit\b.*\sreset\b.*--hard/, "git reset --hard"],
	[/\bgit\b.*\sclean\b.*\s-\S*f/, "git clean"],
	[/\bgit\b.*\spush\b.*\s(--force\S*|-f\b|--mirror|--delete|\+\S)/, "git push --force"],
	[/\bgit\b.*\s(checkout|restore)\b.*\s\.(\s|$)/, "git checkout ."],
	[/\bgit\b.*\sbranch\b.*\s-D\b/, "git branch -D"],
	[/\bgit\b.*\sstash\s+(drop|clear)\b/, "git stash drop"],
	[/\b(mkfs\S*|shutdown|reboot|halt|poweroff)\b/, "stops or erases the machine"],
	[/\bdd\b.*\bof=/, "dd"],
	[/>\s*\/dev\/(sd|nvme|disk)/, "writes to a disk"],
	[/\b(drop\s+(table|database|schema)|truncate\s+table|delete\s+from)\b/i, "deletes database rows"],
	[/\bkubectl\b.*\sdelete\b|\bterraform\b.*\sdestroy\b|\bhelm\b.*\suninstall\b/, "deletes infrastructure"],
	[/\bdocker\b.*\s(prune|rm|rmi)\b/, "docker rm"],
	[/\b(npm|pnpm|yarn)\s+(un)?publish\b|\bgh\s+(repo|release)\s+delete\b/, "publishes or deletes a release"],
];

/** What makes `command` destructive, or `undefined`: best effort by its text. */
export function destructive(command: string): string | undefined {
	return DESTRUCTIVE.find(([pattern]) => pattern.test(command))?.[1];
}

/** The tool acting in the workspace's browser. */
const BROWSER_ACT = "eysen__workspace__tools__browser_act";

/** The tool writing into the notes. */
const KNOWLEDGE_WRITE = "eysen__workspace__tools__knowledge_write";

/** Pi Roam's own tools that act on the machine rather than on Pi's things, by the name they are installed under. */
const TERMINALS = "pi__terminals__tools__";

/**
 * What calling `tool` with `args` does. Durable's coding tools and the terminals' act on the machine; every other tool
 * of Pi Roam's own works on Pi's things, whose roles decide; this plugin's say themselves (`own`). The rest, an MCP
 * server's or another plugin's, is unknown, so it is an action.
 */
export function actionOf(tool: string, args: Readonly<Record<string, unknown>>): Action {
	const text = (name: string): string => (typeof args[name] === "string" ? args[name] : "");
	switch (tool) {
		case "read":
			return { kind: "read", path: text("path") };
		case "write":
		case "edit":
			return { kind: "write", path: text("path") };
		case "bash":
		case "powershell":
			return { kind: "run", command: text("command") };
		case "codemode":
			// The calls a script makes pass the gate one by one.
			return { kind: "free" };
		case "handoff":
		case "reply":
			// The harness's own, named without a prefix: they work on the conversation alone.
			return { kind: "free" };
		case BROWSER_ACT:
			return { kind: "browser", what: "", always: null };
		case KNOWLEDGE_WRITE:
			return { kind: "note" };
		case `${TERMINALS}open`:
			return { kind: "run", command: text("command") };
		case `${TERMINALS}send`:
			return { kind: "run", command: Array.isArray(args.keys) ? args.keys.join(" ") : "" };
	}
	if (tool.startsWith("pi__") || tool.startsWith("eysen__workspace__")) return { kind: "free" };
	return { kind: "tool", tool };
}
