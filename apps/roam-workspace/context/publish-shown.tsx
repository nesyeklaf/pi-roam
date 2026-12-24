// Publishes what a session's workspace shows (`ShownNow`) while it is on the page: its state's text, its open files with
// the lines selected in them, its terminals and its web pages. A component of its own, so a selection growing renders
// nothing else of the workspace.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { useMessageText, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { pageRef } from "../browser/browser-surface.tsx";
import type { PageId } from "../browser/contract.ts";
import { pageOf, pagesNow } from "../browser/pages-now.ts";
import type { Mode } from "../contract.ts";
import type { Arrangement, View } from "../core/layout.ts";
import type { SurfaceMap } from "../core/surfaces.ts";
import { fileKey, fileOf, openFiles } from "../editor/open-files.ts";
import { isPrivateNote, vaultsNow } from "../knowledge/vaults-now.ts";
import { failed } from "../terminal/marks.ts";
import { terminalRef } from "../terminal/terminal-surface.tsx";
import { stateOf, terminalOf, terminalsNow } from "../terminal/terminals-now.ts";
import { fileRef, type Shown, ShownNow } from "./attached.ts";
import type { RefSubject } from "./refs.ts";
import { stateText } from "./state.ts";

/** Publishes `arrangement` of `session` in `mode`; `surfaces` undefined: not known yet, nothing is published. */
export function PublishShown({
	session,
	mode,
	arrangement,
	surfaces,
	location,
}: {
	readonly session: SessionId;
	readonly mode: Mode;
	readonly arrangement: Arrangement;
	readonly surfaces: SurfaceMap | undefined;
	readonly location: Location | undefined;
}) {
	const [, setShown] = usePageSlot(ShownNow, session);
	const text = useMessageText();
	// What the editor knows of its files, as one text: a caret moving or a letter typed is no change of it.
	const files = useSyncExternalStore(openFiles.subscribe, () => editing(arrangement));
	const terminals = useSyncExternalStore(terminalsNow.subscribe, () => running(arrangement));
	const pages = useSyncExternalStore(pagesNow.subscribe, () => browsing(arrangement));
	const vaults = useSyncExternalStore(vaultsNow.subscribe, vaultsNow.all);
	const shown = useMemo((): Shown => {
		// Before the vaults are known nothing says which notes the agents are kept from.
		if (surfaces === undefined || vaults === undefined) return null;
		const known = new Map(
			files
				.split("\n\n")
				.map((each) => each.split("\t") as [string, string, string])
				.map(([key, ...rest]) => [key, rest]),
		);
		const ran = new Map(
			terminals.split("\n").map((each) => {
				const [terminal = "", ...rest] = each.split("\t");
				return [terminal as TerminalId, rest];
			}),
		);
		const open = new Map(
			pages.split("\n").map((each) => {
				const [page = "", ...rest] = each.split("\t");
				return [page as PageId, rest];
			}),
		);
		const refsOf = (view: View): readonly RefSubject[] => {
			const terminal = terminalOf(view);
			if (terminal !== undefined) {
				const [, last, bad] = ran.get(terminal) ?? [];
				const commands = [...new Set([bad, last])].filter((n) => n !== undefined && n !== "");
				return [
					...commands.map((n) => terminalRef(terminal, { kind: "command", n: Number(n) })),
					terminalRef(terminal, { kind: "all" }),
				];
			}
			const page = pageOf(view);
			if (page !== undefined) {
				const [state] = open.get(page) ?? [];
				// Kept from the agents: nothing of it is offered to a message.
				return state === undefined || state === "hidden"
					? []
					: [pageRef(page, { kind: "page" }), pageRef(page, { kind: "console" })];
			}
			const file = fileOf(view);
			if (file === undefined || isPrivateNote(vaults, file)) return [];
			const [from, to] = (known.get(fileKey(file))?.[0] ?? "").split("-").map(Number);
			const whole = fileRef(file.machine, file.path, location);
			const lines = from && to ? fileRef(file.machine, file.path, location, { from, to }) : undefined;
			return [lines, whole].filter((ref) => ref !== undefined);
		};
		const unsaved = (view: View) => {
			const file = fileOf(view);
			return file !== undefined && known.get(fileKey(file))?.[1] === "unsaved";
		};
		return {
			text: stateText(
				mode,
				arrangement,
				(view) => {
					const surface = surfaces.get(view.surface);
					return surface === undefined ? undefined : text(surface.title);
				},
				(view) => {
					const terminal = terminalOf(view);
					if (terminal !== undefined) {
						// How it stands, never a command's text: that may hold a secret, and is read by its address.
						const [state, , bad] = ran.get(terminal) ?? [];
						const { uri } = terminalRef(terminal, { kind: "all" });
						const failure = terminalRef(terminal, { kind: "failed" }).uri;
						return state === "failed" && bad
							? `${uri} (last command failed: ${failure})`
							: `${uri} (${state ?? "closed"})`;
					}
					const page = pageOf(view);
					if (page !== undefined) {
						// How it stands, never its title or address: those are the page's own words.
						const [state = "closed", errors] = open.get(page) ?? [];
						if (state === "hidden") return "a page kept from you";
						return `${pageRef(page, { kind: "page" }).uri} (${state}${errors ? `, ${errors} console errors` : ""})`;
					}
					const file = fileOf(view);
					if (file !== undefined && isPrivateNote(vaults, file)) return "a note kept from you";
					// The lines selected when there are some, else the file.
					const address = refsOf(view)[0]?.uri;
					return address !== undefined && unsaved(view) ? `${address} (unsaved edits)` : address;
				},
			),
			refs: Object.values(arrangement.views).flatMap(refsOf),
		};
	}, [arrangement, surfaces, location, mode, text, files, terminals, pages, vaults]);
	useEffect(() => setShown(shown), [shown, setShown]);
	// Gone from the page: nothing is in sight any more.
	useEffect(() => () => setShown(null), [setShown]);
	return null;
}

/** What the arrangement's terminals do, with their last and their last failed command's numbers, as one text. */
function running({ views }: Arrangement): string {
	return Object.values(views)
		.flatMap((view) => {
			const terminal = terminalOf(view);
			const now = terminal === undefined ? undefined : terminalsNow.all().get(terminal);
			if (now === undefined) return [];
			const { commands } = now;
			return [[terminal, stateOf(now).kind, commands.at(-1)?.n, commands.findLast(failed)?.n].join("\t")];
		})
		.join("\n");
}

/** How the arrangement's web pages stand, with how many errors their consoles hold, as one text. */
function browsing({ views }: Arrangement): string {
	return Object.values(views)
		.flatMap((view) => {
			const page = pageOf(view);
			const row = page === undefined ? undefined : pagesNow.all().get(page);
			return row === undefined ? [] : [[page, row.hidden ? "hidden" : row.run.kind, row.errors || ""].join("\t")];
		})
		.join("\n");
}

/** The selected lines and unsaved text of the arrangement's open files, as one text. */
function editing({ views }: Arrangement): string {
	return Object.values(views)
		.flatMap((view) => {
			const file = fileOf(view);
			const key = file === undefined ? undefined : fileKey(file);
			const shown = key === undefined ? undefined : openFiles.shown(key);
			if (shown === undefined) return [];
			return [`${key}\t${shown.selecting ? `${shown.from}-${shown.to}` : ""}\t${shown.dirty ? "unsaved" : ""}`];
		})
		.join("\n\n");
}
