// The workspace's terminal: one terminal per tab, so the grid's own splits, drags and maximize arrange them. Its bar says
// what runs and how the last command ended; its commands and their output are listed, searched and referenced beside the
// live screen (`command-list.tsx`). Without a terminal it offers the session's and a new one. Closing a tab ends nothing:
// a terminal lives on its machine until it is ended.

import { Button, Chip, IconButton, List, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { type TerminalId, type TerminalRow, Terminals } from "@earendil-works/pi-roam/v1/terminals";
import {
	AddIcon,
	ConfirmSheet,
	ErrorLine,
	type Held,
	HistoryIcon,
	Menu,
	MoreHorizIcon,
	SmartToyIcon,
	TerminalIcon,
	useAction,
	useHeld,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { SessionTerminal } from "@earendil-works/pi-roam/v1/web/terminals";
import { type DragEvent, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AttachedRefs, withRef } from "../context/attached.ts";
import { RefMention, type RefSubject } from "../context/refs.ts";
import { formatRef, type TerminalPart } from "../context/uri.ts";
import type { SurfaceProps } from "../contract.web.ts";
import { insertOnceThere, useWorkspace } from "../editor/workspace-context.ts";
import { messages } from "../messages.ts";
import { CommandList } from "./command-list.tsx";
import type { Command } from "./marks.ts";
import { useNewTerminal } from "./new-terminal.ts";
import { setUp } from "./shell-setup.ts";
import styles from "./terminal.module.css";
import { stateOf, type TerminalNow, type TerminalState, terminalsNow, terminalView } from "./terminals-now.ts";

/** What it reads: how each terminal is doing comes from `terminalsNow`. */
const TERMINALS_READ = ["terminals"] as const;

/** The surface at its piece's terminal, or offering the session's. */
export function TerminalSurface({ session, piece }: SurfaceProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(Terminals, { session }, TERMINALS_READ);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("terminalNoAccess")} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
	const [terminal] = piece;
	const { rows } = hold.held.data.terminals;
	if (terminal === undefined) return <Offered rows={rows} session={session} />;
	const row = rows.find((each) => each.terminal === terminal);
	if (row === undefined) return <Offered closed rows={rows} session={session} />;
	return <OneTerminal held={hold.held} row={row} session={session} />;
}

/** The session's terminals to open here, and a new one; `closed`: the one this tab showed is gone. */
function Offered({
	session,
	rows,
	closed = false,
}: {
	readonly session: SessionId;
	readonly rows: readonly TerminalRow[];
	readonly closed?: boolean;
}) {
	const { t } = useMessages(messages);
	const around = useWorkspace();
	const make = useNewTerminal(session);
	return (
		<div className={styles.offered} data-workspace-terminals="">
			{closed ? <Text>{t("terminalClosed")}</Text> : null}
			<Button
				data-workspace-terminal-new=""
				disabled={make.open === undefined || make.pending}
				hierarchy="secondary"
				onClick={() => make.open?.({ focus: true })}
			>
				<AddIcon />
				{t("newTerminal")}
			</Button>
			<ErrorLine text={make.error} />
			{rows.length === 0 ? null : (
				<List.Root aria-label={t("terminals")}>
					{rows.map((row) => (
						<List.Item key={row.terminal}>
							<Button
								data-workspace-terminal-offer={row.terminal}
								hierarchy="tertiary"
								onClick={() => around?.open(terminalView(row.terminal), { focus: true })}
							>
								{row.opener.kind === "person" ? <TerminalIcon /> : <SmartToyIcon />}
								{nameOf(row, "", t("terminalNumber", row.number))}
								{row.opener.kind === "person" ? null : ` (${t("openedByPi")})`}
								{row.run.kind === "ended" ? ` (${t("terminalEnded")})` : null}
							</Button>
						</List.Item>
					))}
				</List.Root>
			)}
		</div>
	);
}

/** A terminal's name: its own, else the title its program set, else `numbered`. */
function nameOf(row: TerminalRow, title: string, numbered: string): string {
	return row.name || title || numbered;
}

/** A tab's title for the terminal at `piece`: a mark for what it does, then its name; `undefined`: not known yet. */
export function terminalTitle(
	terminals: ReadonlyMap<TerminalId, TerminalNow>,
	piece: readonly string[],
	numbered: (n: number) => string,
): string | undefined {
	const now = terminals.get(piece[0] as TerminalId);
	if (now === undefined) return undefined;
	const { kind } = stateOf(now);
	const mark = kind === "running" && now.marked ? "● " : kind === "failed" ? "! " : "";
	// A program's title is often the folder's path: the number tells terminals apart better.
	return `${mark}${now.row.name || numbered(now.row.number)}`;
}

function OneTerminal({
	held,
	row,
	session,
}: {
	readonly held: Held<typeof Terminals, typeof TERMINALS_READ>;
	readonly row: TerminalRow;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const { terminal } = row;
	const now = useSyncExternalStore(terminalsNow.subscribe, terminalsNow.all).get(terminal);
	const starting = useSyncExternalStore(terminalsNow.subscribe, terminalsNow.starting).has(terminal);
	const wanted = useSyncExternalStore(terminalsNow.subscribe, terminalsNow.wanted);
	const [listing, setListing] = useState<{ readonly at: number | undefined }>();
	const { run, pending, error } = useAction(held);
	const [busy, setBusy] = useState<string>();
	const around = useWorkspace();
	const make = useNewTerminal(session);
	const [, setAttached] = usePageSlot(AttachedRefs, session);
	useEffect(() => {
		if (!wanted.has(terminal)) return;
		setListing({ at: wanted.get(terminal) });
		terminalsNow.revealed(terminal);
	}, [wanted, terminal]);
	const attach = useCallback(
		(part: TerminalPart) => setAttached((before) => withRef(before, terminalRef(terminal, part))),
		[terminal, setAttached],
	);
	const fix = useCallback(
		(command: Command) => {
			attach({ kind: "command", n: command.n });
			around?.toChat();
			insertOnceThere(session, () => around?.composer.current?.insert(t("fixCommandWords")));
		},
		[attach, around, session, t],
	);
	const drag = useCallback(
		(event: DragEvent, command: Command) => {
			const subject = terminalRef(terminal, { kind: "command", n: command.n });
			dragMentions(
				event.dataTransfer,
				{ from: session, mentions: [mentionPart(RefMention, subject, command.text.slice(0, 80))] },
				command.text,
			);
		},
		[terminal, session],
	);
	const { plain } = held;
	const end = () =>
		void run((ctx) => plain.close({ terminal }, ctx)).then((closed) => {
			if (closed.kind === "done" && closed.value.kind === "busy") setBusy(closed.value.program);
		});
	const state = now === undefined ? undefined : stateOf(now);
	return (
		<div
			className={styles.terminal}
			data-workspace-edge=""
			data-workspace-terminal={terminal}
			data-workspace-terminal-state={starting ? "starting" : state?.kind}
		>
			<div className={styles.bar}>
				{row.opener.kind === "person" ? null : (
					<Chip.Root title={t("openedByPi")} variant="outline">
						<Chip.Icon>
							<SmartToyIcon />
						</Chip.Icon>
						<Chip.Label>Pi</Chip.Label>
					</Chip.Root>
				)}
				<span className={styles.name}>{nameOf(row, now?.title ?? "", t("terminalNumber", row.number))}</span>
				{state === undefined ? null : <StateLine state={state} />}
				{state?.kind === "failed" && around !== undefined ? (
					<Button
						data-workspace-terminal-fix=""
						density="compact"
						hierarchy="secondary"
						onClick={() => fix(state.command)}
					>
						{t("fixCommand")}
					</Button>
				) : null}
				<IconButton
					aria-label={t(listing === undefined ? "showCommands" : "hideCommands")}
					aria-pressed={listing !== undefined}
					data-workspace-terminal-commands=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => setListing((before) => (before === undefined ? { at: undefined } : undefined))}
				>
					<HistoryIcon />
				</IconButton>
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("terminalMore")}
								data-workspace-terminal-menu=""
								density="compact"
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								<Menu.Item
									data-workspace-terminal-split="right"
									disabled={make.open === undefined || make.pending}
									onClick={() =>
										make.open?.({ focus: true, split: { from: terminalView(terminal), edge: "right" } })
									}
								>
									{t("splitRight")}
								</Menu.Item>
								<Menu.Item
									data-workspace-terminal-split="bottom"
									disabled={make.open === undefined || make.pending}
									onClick={() =>
										make.open?.({ focus: true, split: { from: terminalView(terminal), edge: "bottom" } })
									}
								>
									{t("splitDown")}
								</Menu.Item>
								<Menu.Item data-workspace-terminal-attach="" onClick={() => attach({ kind: "all" })}>
									{t("attachTerminal")}
								</Menu.Item>
								{now !== undefined && !now.marked && row.run.kind === "running" ? (
									<Menu.Item
										data-workspace-terminal-mark=""
										onClick={() => void run((ctx) => setUp(plain, terminal, row.location.folder, ctx))}
									>
										{t("markCommands")}
									</Menu.Item>
								) : null}
								<Menu.Item data-workspace-terminal-end="" disabled={pending} onClick={end}>
									{t(row.run.kind === "ended" ? "removeTerminal" : "endTerminal")}
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</div>
			<ErrorLine text={error ?? make.error} />
			<div className={styles.body}>
				{/* Drawn once its shell is set up: what a person typed before would run together with that line. */}
				{starting || now === undefined ? (
					<Text>{t("terminalStarting")}</Text>
				) : (
					<SessionTerminal session={session} terminal={terminal} />
				)}
				{listing === undefined || now === undefined ? null : (
					<CommandList
						at={listing.at}
						now={now}
						onAttach={(command) => attach({ kind: "command", n: command.n })}
						onClose={() => setListing(undefined)}
						onDrag={drag}
						onFix={around === undefined ? undefined : fix}
					/>
				)}
			</div>
			{busy === undefined ? null : (
				<ConfirmSheet
					act={t("endAct")}
					data={{ "data-workspace-terminal-busy": terminal }}
					onClose={() => setBusy(undefined)}
					onConfirm={(ctx) => plain.close({ terminal, force: true }, ctx)}
					text={busy === "" ? t("endUnknown") : t("endBusy", busy)}
					title={t("endTerminal")}
				/>
			)}
		</div>
	);
}

/** The live reference to `part` of `terminal`. */
export function terminalRef(terminal: TerminalId, part: TerminalPart): RefSubject {
	return { uri: formatRef({ kind: "terminal", terminal, part }), as: "live" };
}

/** What the terminal does, in words. */
function StateLine({ state }: { readonly state: TerminalState }) {
	const { t } = useMessages(messages);
	const words = () => {
		switch (state.kind) {
			case "ready":
				return t("terminalReady");
			case "running":
				return state.text === undefined ? undefined : t("terminalRuns", firstLine(state.text));
			case "failed": {
				const { command } = state;
				return command.run.kind === "ended"
					? t("commandFailed", firstLine(command.text), command.run.exitCode)
					: undefined;
			}
			case "ended":
				return state.exitCode === null ? t("terminalEnded") : t("terminalEndedWith", state.exitCode);
			case "unreachable":
				return t("terminalUnreachable");
		}
	};
	const said = words();
	return said === undefined ? null : (
		<output className={state.kind === "failed" ? styles.failed : styles.state} title={said}>
			{said}
		</output>
	);
}

function firstLine(text: string): string {
	return text.split("\n")[0] ?? "";
}
