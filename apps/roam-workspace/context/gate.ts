// The gate on the agents' tool calls while they hold workspace permissions (`PolicyKind`), nested calls of scripts
// included, and the guard on Pi's own file mentions. Follows Pi Roam's approvals recipe: a call to ask about raises
// `ActionApproval` from itself, parks until it is settled, and is decided anew at each wake.
//
// A file tool's path is resolved on the call's machine first, so a link to a secret is seen as one. A process that
// swaps a link between this check and the tool's own read isn't caught.

import type { Context, JsonValue, RequestId, SessionId } from "@earendil-works/pi-roam/v1";
import { SessionRequestWrites } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	CompactionTask,
	chord,
	type Extension,
	GenerationTask,
	hook,
	type Message,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ActionApproval } from "../contract.ts";
import { workspacePlugin } from "../plugin.ts";
import { type Action, actionOf, type Decision, decide, type PolicyRules } from "./policy.ts";
import { secretPath } from "./secrets.ts";

/** The longest action a person is asked about: a longer one can't be shown whole. */
const SHOWN_MAX = 20_000;

/** What the gate asked about in a call's task: the request, and the action a person reads in it. */
type Asked = { readonly request: RequestId; readonly shown: string };

/** The memo of a call's task holding its `Asked`. */
const ASKED = workspacePlugin.id("asked");

/** The hooks holding `session`'s agents to `rules` (one per policy held); `harness` is the session's, read when asked. */
export function policyHooks(
	session: SessionId,
	rules: readonly PolicyRules[],
	harness: () => OpenHarness | undefined,
): NonNullable<Extension["hooks"]> {
	return [
		hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				const action = await resolved(actionOf(call.name, call.arguments), harness(), api.conversationId, context);
				const shown = shownOf(call.name, action, call.arguments);
				const asked = await api.memo<Asked>(ASKED, context);
				if (asked !== undefined && asked.shown !== shown)
					return { block: "The call changed after a person was asked about it." };
				const decision = decide(rules, action);
				if (decision.kind !== "ask") {
					if (asked !== undefined) await withdraw(session, asked.request, context);
					return decision.kind === "allow" ? undefined : { block: refused(decision) };
				}
				if (shown.length > SHOWN_MAX)
					return {
						block: `Workspace permissions: this call is too long to show a person (${shown.length} characters).`,
					};
				const settled =
					asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
				if (settled?.kind === "value") return answered(settled.value);
				const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
				let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
				try {
					receipt = await raiseAsAgents(
						ActionApproval,
						{
							input: { action: shown, because: decision.because },
							why: `Workspace permissions: ${decision.because}.`,
						},
						withRequestInvocation(gated, context),
					);
				} catch (error) {
					// A pass while the type isn't back (its plugin reloading) waits on the request already asked.
					if (asked === undefined) throw error;
					return { sleep: { signals: [RequestSettled.key(asked.request)] } };
				}
				if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, shown }, context);
				// Closed with no wake to come (its session archived while it waited): refused, never parked for good.
				if (receipt.status !== "open" && receipt.status !== "resolved") return answered({ status: receipt.status });
				return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
			},
		}),
		hook(GenerationTask, {
			beforeRequest: ({ messages }) => {
				const kept = messages.map(withoutSecretMentions);
				return kept.some((message, index) => message !== messages[index]) ? { messages: kept } : undefined;
			},
		}),
		// A summary is asked of a model with the entries as stored, past `beforeRequest`, and a hook can't change them: none
		// is made of a secret. The conversation then stays as long as it is.
		hook(CompactionTask, {
			beforeCompact: ({ messages }) =>
				messages.some((message) => withoutSecretMentions(message) !== message) ? { kind: "decline" } : undefined,
		}),
	];
}

/** `action` with a file's path resolved on the machine conversation `conversation` works on; a new file by its folder. */
async function resolved(
	action: Action,
	open: OpenHarness | undefined,
	conversation: Parameters<typeof conversationKey>[0],
	context: Context,
): Promise<Action> {
	if (action.kind !== "read" && action.kind !== "write") return action;
	// The path as written names a secret: no look at the machine changes that.
	if (open === undefined || secretPath(action.path) !== undefined) return action;
	const location = await open.location(conversationKey(conversation), context);
	const env = location === undefined ? undefined : await open.env(location, context);
	if (env === undefined) return action;
	const real = await env.canonicalPath(action.path, context);
	return real.ok ? { ...action, path: real.value } : action;
}

/** What a person reads of a call: the file and what is written, the command, or the tool with its arguments. */
function shownOf(tool: string, action: Action, args: Readonly<Record<string, unknown>>): string {
	switch (action.kind) {
		case "free":
		case "read":
			return "";
		case "write": {
			const { path: _path, ...change } = args;
			return `${tool === "edit" ? "Edit" : "Write"} ${action.path}\n\n${changeText(change)}`;
		}
		case "run":
			return `Run: ${action.command}`;
		case "tool":
			return `${action.tool} ${JSON.stringify(args)}`;
		case "browser":
			return action.what;
	}
}

/**
 * A change as a person reads it: a new file's text, or an edit's old lines marked `-` and new ones `+`. Every line carries
 * its mark, so no text in it can pass for another part; arguments of any other shape are shown as they came.
 */
export function changeText(change: Readonly<Record<string, unknown>>): string {
	const { content, edits, ...others } = change;
	if (Object.keys(others).length > 0) return JSON.stringify(change, null, 1);
	if (typeof content === "string" && edits === undefined) return content;
	if (content !== undefined || !Array.isArray(edits)) return JSON.stringify(change, null, 1);
	const parts = edits.map((edit: unknown) => {
		if (typeof edit !== "object" || edit === null || !("oldText" in edit) || !("newText" in edit)) return undefined;
		const { oldText, newText, ...more } = edit;
		if (typeof oldText !== "string" || typeof newText !== "string" || Object.keys(more).length > 0) return undefined;
		return [marked("-", oldText), marked("+", newText)].join("\n");
	});
	return parts.includes(undefined) ? JSON.stringify(change, null, 1) : parts.join("\n\n");
}

function marked(mark: string, text: string): string {
	return text
		.split(/\r\n|[\n\r\u2028\u2029]/)
		.map((line) => `${mark} ${line}`)
		.join("\n");
}

function refused({ because }: Exclude<Decision, { kind: "allow" }>): string {
	return `Workspace permissions refuse this: ${because}. Don't try to get it another way; ask the person for what you need.`;
}

/** What a settled request means for its call: go on, or why not. */
function answered({ status, result }: Pick<RequestSettledValue, "status" | "result">): { block: string } | undefined {
	if (status === "resolved" && isAllow(result)) return undefined;
	if (status === "expired") return { block: "Nobody approved this in time." };
	if (status === "closed") return { block: "The approval request was closed." };
	return { block: "A person declined this." };
}

/** Whether a resolved request's result is a yes: stored JSON. */
function isAllow(result: JsonValue | undefined): boolean {
	return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}

/** Withdraws request `request` of `session`: nobody is asked any more. One that can't be stays open. */
async function withdraw(session: SessionId, request: RequestId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => {
			await (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx);
		}, context);
	} catch {
		// Only the question stays: the call is decided by the rules either way.
	}
}

/** The opening of a file mention's block and its path, as Pi Roam's mentions plugin writes it. */
const FILE_MENTION = /^<mention n="\d+" type="pi__files__file" machine="[^"]*" path="([^"]*)"/;

/**
 * `message` without what Pi Roam's own `@file` mentions read of secrets: the block says why instead. The mention was
 * read as it was sent, before any hook, so the session's own store keeps it; it never reaches the model.
 */
export function withoutSecretMentions(message: Message): Message {
	if (message.role !== "user" || typeof message.content === "string") return message;
	const kept: typeof message.content = [];
	let dropping = false;
	let changed = false;
	for (const block of message.content) {
		if (dropping) {
			dropping = !(block.type === "text" && block.text === "</mention>");
			continue;
		}
		const path = block.type === "text" ? FILE_MENTION.exec(block.text)?.[1] : undefined;
		if (path === undefined || block.type !== "text" || block.text.endsWith("/>") || secretPath(path) === undefined) {
			kept.push(block);
			continue;
		}
		dropping = true;
		changed = true;
		kept.push({ type: "text", text: `${block.text.slice(0, -1)} withheld="workspace permissions: a secret"/>` });
	}
	return changed ? { ...message, content: kept } : message;
}
