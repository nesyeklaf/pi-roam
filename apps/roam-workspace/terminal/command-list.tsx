// A terminal's commands with their output as text, over its live screen: searched by what was typed or printed, each one
// to attach, to drag into a message or to have fixed. A terminal whose shell prints no marks shows its output as one text.

import { Button, IconButton, Input, Text } from "@earendil-works/elanor-react";
import { plainText } from "@earendil-works/pi-roam/v1/terminals";
import { CloseIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type DragEvent, memo, useEffect, useMemo, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type Command, failed, outputOf } from "./marks.ts";
import styles from "./terminal.module.css";
import type { TerminalNow } from "./terminals-now.ts";

/** How many lines of one output the page draws: the last ones, or the first that match. */
const LINES_MAX = 500;

/** A command's output, each line with its number. */
type Line = { readonly n: number; readonly text: string };

/** The list; `at`: the command to bring in sight and open. */
export function CommandList({
	now,
	at,
	onAttach,
	onFix,
	onDrag,
	onClose,
}: {
	readonly now: TerminalNow;
	readonly at: number | undefined;
	readonly onAttach: (command: Command) => void;
	readonly onFix: ((command: Command) => void) | undefined;
	readonly onDrag: (event: DragEvent, command: Command) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const { marked, commands, all } = now;
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.focus(), []);
	const found = useMemo(() => (marked ? commandsWith(commands, query).toReversed() : []), [marked, commands, query]);
	const whole = useMemo(() => (marked ? [] : linesWith(plainText(all), query)), [marked, all, query]);
	const gone = at !== undefined && !commands.some(({ n }) => n === at);
	return (
		<section
			aria-label={t("commands")}
			className={styles.list}
			data-workspace-command-list=""
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				event.stopPropagation();
				onClose();
			}}
		>
			<div className={styles.bar}>
				<Input
					aria-label={t("searchOutput")}
					className={styles.search}
					data-workspace-command-search=""
					onChange={(event) => setQuery(event.target.value)}
					placeholder={t("searchOutput")}
					ref={field}
					value={query}
				/>
				<IconButton aria-label={t("hideCommands")} density="compact" hierarchy="tertiary" onClick={onClose}>
					<CloseIcon />
				</IconButton>
			</div>
			<div className={styles.results}>
				{gone ? <Text>{t("commandGone")}</Text> : null}
				{marked ? null : (
					<>
						<Text>{t("noMarks")}</Text>
						<Output lines={whole} />
					</>
				)}
				{marked && found.length === 0 ? <Text>{t(query === "" ? "noCommands" : "searchNothing")}</Text> : null}
				{found.map(({ command, lines }) => (
					<CommandEntry
						command={command}
						key={command.n}
						lines={lines}
						onAttach={onAttach}
						onDrag={onDrag}
						onFix={onFix}
						wanted={command.n === at}
					/>
				))}
			</div>
		</section>
	);
}

/** The commands whose text or output holds `query`, each with the lines to show; every one for an empty query. */
export function commandsWith(
	commands: readonly Command[],
	query: string,
): readonly { readonly command: Command; readonly lines: readonly Line[] }[] {
	return commands.flatMap((command) => {
		const lines = linesWith(outputOf(command), query);
		if (lines.length > 0 || command.text.toLowerCase().includes(query.toLowerCase())) return [{ command, lines }];
		return [];
	});
}

function linesWith(text: string, query: string): readonly Line[] {
	const lines = text === "" ? [] : text.split("\n").map((each, index) => ({ n: index + 1, text: each }));
	if (query === "") return lines.slice(-LINES_MAX);
	const wanted = query.toLowerCase();
	return lines.filter((line) => line.text.toLowerCase().includes(wanted)).slice(0, LINES_MAX);
}

const CommandEntry = memo(function CommandEntry({
	command,
	lines,
	wanted,
	onAttach,
	onFix,
	onDrag,
}: {
	readonly command: Command;
	readonly lines: readonly Line[];
	readonly wanted: boolean;
	readonly onAttach: (command: Command) => void;
	readonly onFix: ((command: Command) => void) | undefined;
	readonly onDrag: (event: DragEvent, command: Command) => void;
}) {
	const { t } = useMessages(messages);
	const entry = useRef<HTMLElement>(null);
	useEffect(() => {
		if (wanted) entry.current?.scrollIntoView({ block: "start" });
	}, [wanted]);
	const { run } = command;
	const how = run.kind === "running" ? "running" : failed(command) ? "failed" : "done";
	return (
		<article
			className={styles.entry}
			data-wanted={wanted ? "" : undefined}
			data-workspace-command={command.n}
			data-workspace-command-state={how}
			ref={entry}
		>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: a second way to attach it, beside the button. */}
			<header className={styles.command} draggable onDragStart={(event) => onDrag(event, command)}>
				<code className={styles.text}>{command.text}</code>
				<span className={how === "failed" ? styles.failed : styles.state}>
					{run.kind === "running" ? t("commandRunning") : t("exitCode", run.exitCode)}
				</span>
				{how === "failed" && onFix !== undefined ? (
					<Button density="compact" hierarchy="tertiary" onClick={() => onFix(command)}>
						{t("fixCommand")}
					</Button>
				) : null}
				<Button
					data-workspace-command-attach=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => onAttach(command)}
				>
					{t("attachCommand")}
				</Button>
			</header>
			<Output lines={lines} />
		</article>
	);
});

function Output({ lines }: { readonly lines: readonly Line[] }) {
	return lines.length === 0 ? null : <pre className={styles.output}>{lines.map(({ text }) => text).join("\n")}</pre>;
}
