// The vaults' private folders as a session's worker keeps its agents out of them, in every session and with or without
// workspace permissions: a file tool on a note there is refused, a command naming one too, and what a person mentions of
// one never reaches a model. A command is judged by its text, best effort: a search over the whole vault still reads them.

import { type FolderPath, resolvedPath } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { CompactionTask, type Extension, GenerationTask, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { withoutMentions } from "../context/gate.ts";
import { actionOf } from "../context/policy.ts";

/** A vault's private folders: its machine, its folder and them, from it with `/`. */
export type PrivateFolders = {
	readonly machine: MachineId;
	readonly folder: FolderPath;
	readonly folders: readonly string[];
};

/** What a refused call and a refused reference say. */
export const PRIVATE = "a note kept from the agents";

/** Whether full path `path` on `machine` is in a private folder; compared without case, as Windows and macOS find files. */
export function isPrivatePath(vaults: readonly PrivateFolders[], machine: string, path: string): boolean {
	const own = `${plain(path)}/`;
	return vaults.some(
		(vault) =>
			vault.machine === machine &&
			vault.folders.some((folder) => own.startsWith(`${plain(vault.folder)}/${plain(folder)}/`)),
	);
}

/**
 * Whether `command`, run at `location`, names a private folder: by its full path, by its path from where the command runs,
 * or by its path in the vault.
 */
export function namesPrivate(
	vaults: readonly PrivateFolders[],
	location: Location | undefined,
	command: string,
): boolean {
	const text = plain(command);
	return vaults.some(({ machine, folder, folders }) => {
		if (location !== undefined && machine !== location.machine) return false;
		const root = plain(folder);
		const from = location === undefined ? undefined : plain(location.folder);
		return folders.some((each) => {
			const full = `${root}/${plain(each)}`;
			if (named(text, full)) return true;
			// Where the command runs in or above the vault, a shorter path leads there too.
			if (from === undefined || !(`${full}/`.startsWith(`${from}/`) || `${from}/`.startsWith(`${root}/`)))
				return false;
			return named(text, plain(each));
		});
	});
}

/** Whether `text` holds path `path` as a whole one. */
function named(text: string, path: string): boolean {
	for (let at = text.indexOf(path); at >= 0; at = text.indexOf(path, at + 1)) {
		const [before, after] = [text[at - 1] ?? " ", text[at + path.length] ?? " "];
		if (!/[\p{L}\p{N}_-]/u.test(before) && !/[\p{L}\p{N}_-]/u.test(after)) return true;
	}
	return false;
}

function plain(path: string): string {
	return path
		.replaceAll("\\", "/")
		.replace(/\/{2,}/g, "/")
		.replace(/(.)\/$/, "$1")
		.toLowerCase();
}

/** The hooks keeping the agents of the session whose harness is `harness`'s out of `vaults`' private folders. */
export function privateHooks(
	vaults: () => readonly PrivateFolders[],
	harness: () => OpenHarness | undefined,
): NonNullable<Extension["hooks"]> {
	const hidden = (path: string, machine: string) => (isPrivatePath(vaults(), machine, path) ? PRIVATE : undefined);
	return [
		hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				if (vaults().length === 0) return undefined;
				const action = actionOf(call.name, call.arguments);
				if (action.kind !== "read" && action.kind !== "write" && action.kind !== "run") return undefined;
				const open = harness();
				const location = await open?.location(conversationKey(api.conversationId), context);
				if (action.kind === "run")
					return namesPrivate(vaults(), location, action.command) ? { block: refusal("it names") } : undefined;
				if (location === undefined) return undefined;
				const written = resolvedPath(location.folder, action.path) ?? action.path;
				const real = await (await open?.env(location, context))?.canonicalPath(action.path, context);
				const paths = real?.ok ? [written, real.value] : [written];
				return paths.some((path) => isPrivatePath(vaults(), location.machine, path))
					? { block: refusal("it is") }
					: undefined;
			},
		}),
		hook(GenerationTask, {
			beforeRequest: ({ messages }) => {
				if (vaults().length === 0) return undefined;
				const kept = messages.map((message) => withoutMentions(message, hidden));
				return kept.some((message, index) => message !== messages[index]) ? { messages: kept } : undefined;
			},
		}),
		hook(CompactionTask, {
			beforeCompact: ({ messages }) =>
				messages.some((message) => withoutMentions(message, hidden) !== message) ? { kind: "decline" } : undefined,
		}),
	];
}

function refusal(how: string): string {
	return `Refused: ${how} ${PRIVATE}. Don't try to get it another way; ask the person for what you need.`;
}
