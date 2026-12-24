// Command marks in a terminal's output: where each command starts and ends, its text and its exit code. A terminal has no
// such boundaries by itself, so a line typed into its shell when it opens (`setupLine`) makes the shell print them: the
// OSC 133 marks terminals share, the command's text as VS Code's OSC 633 does. Each mark carries the terminal's own key,
// and one without it is none: a file or a web answer printed there can't pass for a command or its success. Pure.
//
// PowerShell, bash (4.4 or newer) and zsh are supported. Any other shell prints no marks: its output is read as a whole.

import { plainText, type TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { secretInCommand } from "../context/secrets.ts";

/** A command run in a terminal. */
export type Command = {
	/** Its number in the terminal, counted by the shell: it stays the same when older output is no longer kept. */
	readonly n: number;
	readonly text: string;
	/** What it printed, escape sequences included; only the end of a long one. */
	readonly raw: string;
	readonly run: { readonly kind: "running" } | { readonly kind: "ended"; readonly exitCode: number };
};

/** The most characters kept of one command's output, and of all. */
const COMMAND_MAX = 256 * 1024;
const ALL_MAX = 1024 * 1024;

/** The longest mark looked for: a command's text may be long. */
const MARK_MAX = 16 * 1024;

// biome-ignore lint/suspicious/noControlCharactersInRegex: a mark is a control sequence.
const MARK = /\u001b\](?:133|633);([^\u0007\u001b]*)(?:\u0007|\u001b\\)/g;

/** The key terminal `terminal`'s marks carry. */
export function keyOf(terminal: TerminalId): string {
	return terminal.replace(/[^A-Za-z0-9]/g, "").slice(-12);
}

/** Reads a terminal's output as it comes, in pieces cut anywhere. */
export class MarkReader {
	readonly #key: string;
	/** The commands, oldest first; a new list at each change. */
	commands: readonly Command[] = [];
	/** Whether the shell prints marks. */
	marked = false;
	/** The end of all output, escape sequences included, for a terminal without marks. */
	all = "";
	/** The output's end not read yet: it may be the start of a mark. */
	#rest = "";
	/** What the person typed at the prompt, as the terminal echoed it, for a shell that can't tell the command. */
	#typed: string | undefined;
	#text: string | undefined;

	constructor(terminal: TerminalId) {
		this.#key = keyOf(terminal);
	}

	/** Takes the output's next piece. */
	add(piece: string): void {
		this.all = (this.all + piece).slice(-ALL_MAX);
		const all = this.#rest + piece;
		let at = 0;
		for (const found of all.matchAll(MARK)) {
			this.#between(all.slice(at, found.index));
			at = found.index + found[0].length;
			this.#mark(found[1] ?? "");
		}
		const cut = at + wholeLength(all.slice(at));
		this.#between(all.slice(at, cut));
		this.#rest = all.slice(cut);
	}

	/** Takes note that output is missing here: what ran then is not known any more. */
	gap(): void {
		this.#rest = "";
		this.#typed = undefined;
		this.#text = undefined;
		this.commands = this.commands.filter((command) => command.run.kind === "ended");
	}

	#between(text: string): void {
		if (text === "") return;
		if (this.#typed !== undefined) this.#typed = (this.#typed + text).slice(-COMMAND_MAX);
		const last = this.commands.at(-1);
		if (last?.run.kind !== "running") return;
		this.#replaceLast({ ...last, raw: (last.raw + text).slice(-COMMAND_MAX) });
	}

	/** A mark's parts: its letter, its value where it has one, the key. */
	#mark(content: string): void {
		const parts = content.split(";");
		if (parts.pop() !== `k=${this.#key}`) return;
		const [kind, value = ""] = parts;
		this.marked = true;
		switch (kind) {
			case "A":
				this.#typed = undefined;
				this.#text = undefined;
				break;
			case "B":
				this.#typed = "";
				break;
			case "E":
				this.#text = value.replace(/\\(\\|x3b|x0a)/g, (_all, code) =>
					code === "x3b" ? ";" : code === "x0a" ? "\n" : "\\",
				);
				break;
			case "C":
				this.#start(Number(value));
				break;
			case "D": {
				const last = this.commands.at(-1);
				if (last?.run.kind === "running")
					this.#replaceLast({ ...last, run: { kind: "ended", exitCode: Number(value) || 0 } });
				break;
			}
		}
	}

	#start(n: number): void {
		const text = this.#text ?? plainText(this.#typed ?? "").trim();
		this.#typed = undefined;
		this.#text = undefined;
		if (text === "" || !Number.isSafeInteger(n)) return;
		const kept: Command[] = [];
		let size = 0;
		for (const command of this.commands.toReversed()) {
			size += command.raw.length;
			if (size > ALL_MAX) break;
			kept.unshift(command);
		}
		this.commands = [...kept, { n, text, raw: "", run: { kind: "running" } }];
	}

	#replaceLast(command: Command): void {
		this.commands = [...this.commands.slice(0, -1), command];
	}
}

/** How much of `text` can be read: all but a control sequence at its end that is still arriving. */
function wholeLength(text: string): number {
	const open = text.lastIndexOf("\u001b]");
	const mark = open < 0 ? "" : text.slice(open);
	const arriving = open >= 0 && mark.length < MARK_MAX && !mark.includes("\u0007") && !mark.includes("\u001b\\");
	if (arriving) return open;
	return text.endsWith("\u001b") ? text.length - 1 : text.length;
}

/** Whether `command` ended with a failure. */
export function failed({ run }: Command): boolean {
	return run.kind === "ended" && run.exitCode !== 0;
}

/** What `command` printed, as plain text; a full-screen program's drawing is none. */
export function outputOf({ raw }: Command): string {
	if (raw.includes("\u001b[?1049h")) return "(a full-screen program ran here)";
	return plainText(raw).replace(/\s+$/, "");
}

/** `command` as its text, its output and how it ended: what a reference to it holds. */
export function commandText(command: Command): string {
	const secret = secretInCommand(command.text);
	const output = secret === undefined ? outputOf(command) : `(output left out: the command names a secret, ${secret})`;
	const { run } = command;
	const end = run.kind === "running" ? "[still running]" : `[exit code ${run.exitCode}]`;
	return [`$ ${command.text}`, ...(output === "" ? [] : [output]), end].join("\n");
}

/** Whether `output` of terminal `terminal` holds a mark of its shell. */
export function isMarked(terminal: TerminalId, output: string): boolean {
	const reader = new MarkReader(terminal);
	reader.add(output);
	return reader.marked;
}

/** What a terminal printed, as text: its commands, or everything where its shell prints no marks. */
export function terminalText(reader: Pick<MarkReader, "marked" | "commands" | "all">): string {
	return reader.marked ? reader.commands.map(commandText).join("\n\n") : plainText(reader.all).trim();
}

/**
 * The line that makes a shell print marks for terminal `terminal`, typed once into it and cleared from the screen; for
 * PowerShell where its folder `folder` is a Windows path, else for bash and zsh. The prompt and its look stay the person's. Typed again
 * into the same shell it changes nothing.
 */
export function setupLine(terminal: TerminalId, folder: string): string {
	const line = /^([A-Za-z]:|\\\\)/.test(folder) ? POWERSHELL : POSIX;
	// A space first keeps it out of the history where the shell is set so.
	return ` ${line.replaceAll("KEY", keyOf(terminal))}\r`;
}

// `$?` and the exit code are read before anything else runs. A cmdlet's failure leaves an older program's exit code in
// place, so that one counts only when no new error was recorded. Without PSReadLine, or where the language is constrained,
// it leaves the shell as it is.
const POWERSHELL = [
	"if(!$__wk -and $function:PSConsoleHostReadLine -and $ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage'){",
	"$__wk=1;$__wp=$function:prompt;$__wr=$function:PSConsoleHostReadLine;$__wn=0;",
	"function prompt{$q=$?;$c=$global:LASTEXITCODE;$e=[char]27;$b=[char]7;",
	"$x=if($q){0}elseif($c -and [object]::ReferenceEquals($Error[0],$global:__we)){$c}else{1};",
	"$t=& $__wp;$global:LASTEXITCODE=$c;",
	'"$e]133;D;$x;k=KEY$b$e]133;A;k=KEY$b$t"};',
	"function PSConsoleHostReadLine{$l=& $__wr;$e=[char]27;$b=[char]7;$global:__wn++;$global:__we=$Error[0];",
	"$s=$l -replace '[\\x07\\x1b]','' -replace '\\\\','\\\\' -replace ';','\\x3b' -replace '\\r?\\n','\\x0a';",
	'[Console]::Write("$e]633;E;$s;k=KEY$b$e]133;C;$($global:__wn);k=KEY$b");$l}',
	"};Clear-Host",
].join("");

// biome-ignore-start lint/suspicious/noTemplateCurlyInString: the shells' own.
// bash tells the command from its history. One its history doesn't take (the same again, or with a space first) leaves the
// entry before it there, so then the text is left out and read from the prompt's echo.
const BASH = [
	"__wn=0;__wh=;__wz=x;",
	"__we(){ local h=$(HISTTIMEFORMAT= history 1);",
	'if [ "${h%%[^0-9 ]*}" != "$__wh" ];then h=${h#*[0-9][* ] };h=${h//[$\'\\a\\e\']/};h=${h//\\\\/\\\\\\\\};h=${h//;/\\\\x3b};',
	"printf '\\033]633;E;%s;k=KEY\\007' \"${h//$'\\n'/\\\\x0a}\";fi;",
	"printf '\\033]133;C;%s;k=KEY\\007' \"$__wn\";};",
	"__wp(){ local c=$? h=$(HISTTIMEFORMAT= history 1);__wh=${h%%[^0-9 ]*};",
	"printf '\\033]133;D;%s;k=KEY\\007\\033]133;A;k=KEY\\007' \"$c\";",
	"case $PS1 in *'133;B;k=KEY'*);;*)PS1=$PS1'\\[\\e]133;B;k=KEY\\a\\]';;esac;return $c;};",
	"PROMPT_COMMAND=__wp${PROMPT_COMMAND:+;$PROMPT_COMMAND};PS0='${__wz:$((__wn+=1,0)):0}$(__we)'$PS0;",
].join("");

const ZSH = [
	"__wn=0;autoload -Uz add-zsh-hook;",
	"__we(){ local h=${1//[$'\\a\\e']/};h=${h//\\\\/\\\\\\\\};h=${h//;/\\\\x3b};((__wn+=1));",
	"printf '\\033]633;E;%s;k=KEY\\007\\033]133;C;%s;k=KEY\\007' \"${h//$'\\n'/\\\\x0a}\" \"$__wn\";};",
	"__wp(){ local c=$?;printf '\\033]133;D;%s;k=KEY\\007\\033]133;A;k=KEY\\007' \"$c\";return $c;};",
	"add-zsh-hook precmd __wp;add-zsh-hook preexec __we;",
].join("");

// biome-ignore-end lint/suspicious/noTemplateCurlyInString: the shells' own.

const POSIX = `if [ -n "$__wk" ];then :;elif [ -n "$BASH_VERSION" ];then __wk=1;${BASH}elif [ -n "$ZSH_VERSION" ];then __wk=1;${ZSH}fi;clear`;
