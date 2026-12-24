// Keeps `terminalsNow` up to date for the terminals open in a session's workspace, and tells of a command that failed or
// took long where the person wasn't looking. Each terminal's output is read from where the last read ended, when its
// program printed, so an idle terminal costs nothing and a busy one a read a second.

import { IconButton, Notice } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	type TerminalId,
	type TerminalRow,
	type TerminalScreen,
	Terminals,
} from "@earendil-works/pi-roam/v1/terminals";
import { CloseIcon, useAction, useHeld, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { groupsOf, type PaneNode, zoomedGroup } from "@earendil-works/pi-roam/v1/web/layout";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AttachedRefs, withRef } from "../context/attached.ts";
import { formatRef } from "../context/uri.ts";
import type { Arrangement, OpenHow, View } from "../core/layout.ts";
import { messages } from "../messages.ts";
import { type Command, failed, MarkReader } from "./marks.ts";
import { setUp } from "./shell-setup.ts";
import styles from "./terminal.module.css";
import { terminalOf, terminalsNow, terminalView } from "./terminals-now.ts";

/** What it reads of the session's terminals; their screens change often and are read only while one is open. */
const TERMINALS_READ = ["terminals"] as const;
const SCREENS_READ = ["screens"] as const;

/** A command that ended out of sight. */
type Told = { readonly terminal: TerminalId; readonly command: Command };

/** How many are shown at once: the newest. */
const TOLD_MAX = 3;

/** A command that worked is told of only when it took this long. */
const LONG_MS = 10_000;

/** How long the word of a command that worked stays. */
const SHOWN_MS = 10_000;

/** Watches the terminals open in `arrangement` and shows the notices (see the file's head). */
export function WatchTerminals({
	session,
	arrangement,
	open,
}: {
	readonly session: SessionId;
	readonly arrangement: Arrangement;
	readonly open: (view: View, how: OpenHow) => void;
}) {
	const hold = useHeld(Terminals, { session }, TERMINALS_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [told, setTold] = useState<readonly Told[]>([]);
	const inSight = useRef<ReadonlySet<TerminalId>>(new Set());
	useEffect(() => {
		inSight.current = shownTerminals(arrangement);
	});
	const plain = held?.plain;
	const read = useCallback(
		async (terminal: TerminalId, from: number) => {
			if (plain === undefined) return undefined;
			const answer = await overlap((ctx) => plain.output({ terminal, from }, ctx));
			return answer.kind === "done" ? answer.value : undefined;
		},
		[plain, overlap],
	);
	const ended = useCallback((terminal: TerminalId, command: Command, tookMs: number) => {
		if (document.visibilityState === "visible" && inSight.current.has(terminal)) return;
		if (!failed(command) && tookMs < LONG_MS) return;
		setTold((before) => [...before, { terminal, command }].slice(-TOLD_MAX));
	}, []);
	// The terminals there as this began; one a person opens later has a fresh shell, which is set up as its tab appears.
	const known = useRef<ReadonlySet<TerminalId>>(undefined);
	const rows = held?.data.terminals.rows;
	useEffect(() => {
		if (rows !== undefined) known.current ??= new Set(rows.map(({ terminal }) => terminal));
	}, [rows]);
	const started = useCallback(
		async (row: TerminalRow) => {
			const { terminal, opener, location } = row;
			if (plain === undefined || known.current?.has(terminal) !== false || opener.kind !== "person") return;
			known.current = new Set([...known.current, terminal]);
			terminalsNow.start(terminal, true);
			await overlap((ctx) => setUp(plain, terminal, location.folder, ctx));
			terminalsNow.start(terminal, false);
		},
		[plain, overlap],
	);
	const dismiss = useCallback((gone: Told) => setTold((before) => before.filter((each) => each !== gone)), []);
	if (held === undefined) return null;
	const opened = new Set(Object.values(arrangement.views).map(terminalOf));
	const watched = held.data.terminals.rows.filter(({ terminal }) => opened.has(terminal));
	return (
		<>
			{watched.length === 0 ? null : (
				<Watched onEnded={ended} onStart={started} read={read} rows={watched} session={session} />
			)}
			{told.length === 0 ? null : (
				<ul className={styles.notices} data-workspace-notices="">
					{told.map((each) => (
						<li key={`${each.terminal}/${each.command.n}`}>
							<CommandNotice onDismiss={dismiss} open={open} session={session} told={each} />
						</li>
					))}
				</ul>
			)}
		</>
	);
}

/** The terminals the person sees in the grid: the front tab of each group, or of the maximized one. */
export function shownTerminals({ tree, views }: Arrangement): ReadonlySet<TerminalId> {
	const zoomed = zoomedGroup(tree);
	const groups: readonly Extract<PaneNode, { kind: "group" }>[] = zoomed === undefined ? groupsOf(tree) : [zoomed];
	return new Set(
		groups.flatMap(({ active }) => {
			const view = active === null ? undefined : views[active];
			const terminal = view === undefined ? undefined : terminalOf(view);
			return terminal === undefined ? [] : [terminal];
		}),
	);
}

/** A terminal's output from an offset on; `undefined`: it can't be read now. */
type ReadOutput = (
	terminal: TerminalId,
	from: number,
) => Promise<{ readonly text: string; readonly end: number; readonly skipped: number } | undefined>;

/** The open terminals `rows`, each watched with its screen. */
function Watched({
	session,
	rows,
	...calls
}: {
	readonly session: SessionId;
	readonly rows: readonly TerminalRow[];
	readonly read: ReadOutput;
	readonly onEnded: (terminal: TerminalId, command: Command, tookMs: number) => void;
	readonly onStart: (row: TerminalRow) => Promise<void>;
}) {
	const hold = useHeld(Terminals, { session }, SCREENS_READ);
	if (hold.kind !== "ready") return null;
	const screens = hold.held.data.screens.rows;
	return rows.map((row) => (
		<WatchOne
			key={row.terminal}
			{...calls}
			row={row}
			screen={screens.find((each) => each.terminal === row.terminal)}
		/>
	));
}

const WatchOne = memo(function WatchOne({
	row,
	screen,
	read,
	onEnded,
	onStart,
}: {
	readonly row: TerminalRow;
	readonly screen: TerminalScreen | undefined;
	readonly read: ReadOutput;
	readonly onEnded: (terminal: TerminalId, command: Command, tookMs: number) => void;
	readonly onStart: (row: TerminalRow) => Promise<void>;
}) {
	const { terminal } = row;
	const [reading] = useState(() => ({
		reader: new MarkReader(terminal),
		end: undefined as number | undefined,
		busy: false,
		again: false,
		/** When each running command was first seen, by its number. */
		seen: new Map<number, number>(),
	}));
	const [version, setVersion] = useState(0);
	useEffect(() => void onStart(row), [row, onStart]);
	const { outputAt, title = "", reachable = false } = screen ?? {};
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when it printed or ended, which nothing here reads.
	useEffect(() => {
		const next = async (): Promise<void> => {
			if (reading.busy) {
				reading.again = true;
				return;
			}
			reading.busy = true;
			const first = reading.end === undefined;
			const answer = await read(terminal, reading.end ?? 0);
			reading.busy = false;
			if (answer === undefined) return;
			if (answer.skipped > 0) reading.reader.gap();
			reading.reader.add(answer.text);
			reading.end = answer.end;
			const now = performance.now();
			for (const command of reading.reader.commands) {
				const since = reading.seen.get(command.n);
				if (since === undefined) reading.seen.set(command.n, now);
				if (command.run.kind === "running") continue;
				// Ended for the first time while this page looked; what a first read brings is the past.
				if (since !== Number.NEGATIVE_INFINITY && !first) onEnded(terminal, command, now - (since ?? now));
				reading.seen.set(command.n, Number.NEGATIVE_INFINITY);
			}
			setVersion((before) => before + 1);
			if (reading.again) {
				reading.again = false;
				await next();
			}
		};
		void next();
	}, [terminal, read, reading, outputAt, row.run.kind, reachable]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `version` says the reader took more in.
	useEffect(() => {
		const { marked, commands, all } = reading.reader;
		terminalsNow.set(terminal, { row, title, reachable, marked, commands, all });
	}, [terminal, row, title, reachable, reading, version]);
	return null;
});

/** One command that ended out of sight: what it was, how it ended, to open or to take along. */
function CommandNotice({
	told,
	session,
	open,
	onDismiss,
}: {
	readonly told: Told;
	readonly session: SessionId;
	readonly open: (view: View, how: OpenHow) => void;
	readonly onDismiss: (told: Told) => void;
}) {
	const { t } = useMessages(messages);
	const [, setAttached] = usePageSlot(AttachedRefs, session);
	const { terminal, command } = told;
	const bad = failed(command);
	useEffect(() => {
		if (bad) return;
		const timer = setTimeout(() => onDismiss(told), SHOWN_MS);
		return () => clearTimeout(timer);
	}, [bad, told, onDismiss]);
	const name = command.text.split("\n")[0]?.slice(0, 80) ?? "";
	return (
		<Notice.Root data-workspace-notice={bad ? "failed" : "done"} semantic={bad ? "negative" : "information"}>
			<Notice.Icon />
			<Notice.Title>
				{bad && command.run.kind === "ended"
					? t("commandFailed", name, command.run.exitCode)
					: t("commandDone", name)}
			</Notice.Title>
			<Notice.Action
				data-workspace-notice-open=""
				onClick={() => {
					terminalsNow.reveal(terminal, command.n);
					open(terminalView(terminal), { focus: true });
					onDismiss(told);
				}}
			>
				{t("openCommand")}
			</Notice.Action>
			<Notice.Action
				data-workspace-notice-attach=""
				onClick={() => {
					const uri = formatRef({ kind: "terminal", terminal, part: { kind: "command", n: command.n } });
					setAttached((before) => withRef(before, { uri, as: "live" }));
					onDismiss(told);
				}}
			>
				{t("attachCommand")}
			</Notice.Action>
			<IconButton
				aria-label={t("dismiss")}
				data-workspace-notice-dismiss=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => onDismiss(told)}
			>
				<CloseIcon />
			</IconButton>
		</Notice.Root>
	);
}
