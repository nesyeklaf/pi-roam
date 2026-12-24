// Command marks (`terminal/marks.ts`): commands read from output cut anywhere, no other mark believed, gaps, and what a
// reference to a command holds. That real shells print them is `terminal.test.ts`'s.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { commandText, failed, keyOf, MarkReader, outputOf, terminalText } from "../terminal/marks.ts";

const TERMINAL = "0198c0de-0000-7000-8000-00000000abcd" as TerminalId;
const KEY = keyOf(TERMINAL);
const osc = (family: number, content: string, key = KEY) => `\u001b]${family};${content};k=${key}\u0007`;

/** What a shell prints for command `n`, its text said by the shell unless `echoed`. */
function ran(n: number, text: string, output: string, code: number, echoed = false): string {
	const said = echoed
		? ""
		: osc(633, `E;${text.replaceAll("\\", "\\\\").replaceAll(";", "\\x3b").replaceAll("\n", "\\x0a")}`);
	return `${osc(133, "A")}$ ${osc(133, "B")}${text}\r\n${said}${osc(133, `C;${n}`)}${output}${osc(133, `D;${code}`)}`;
}

function read(...pieces: readonly string[]): MarkReader {
	const reader = new MarkReader(TERMINAL);
	for (const piece of pieces) reader.add(piece);
	return reader;
}

const seen = (reader: MarkReader) => reader.commands.map((each) => [each.n, each.text, outputOf(each), each.run]);

describe("command marks", () => {
	const output =
		ran(1, "echo a; echo 'b\\c'", "a\r\nb\\c\r\n", 0) + ran(2, "npm test", "\u001b[31mbad\u001b[0m\r\n", 1);
	const commands = [
		[1, "echo a; echo 'b\\c'", "a\nb\\c", { kind: "ended", exitCode: 0 }],
		[2, "npm test", "bad", { kind: "ended", exitCode: 1 }],
	];

	it("give each command's text, output and exit code, wherever the output is cut", () => {
		assert.deepEqual(seen(read(output)), commands);
		assert.deepEqual(seen(read(...output)), commands);
		for (let at = 0; at < output.length; at += 7)
			assert.deepEqual(seen(read(output.slice(0, at), output.slice(at))), commands);
	});

	it("tell a running command, and take its text from the prompt's echo where the shell can't say it", () => {
		const reader = read(ran(1, "make all", "", 0, true).split(osc(133, "D;0"))[0]!, "half");
		assert.deepEqual(seen(reader), [[1, "make all", "half", { kind: "running" }]]);
		assert.equal(commandText(reader.commands[0]!), "$ make all\nhalf\n[still running]");
	});

	it("of another key are none: what a program prints can't end a command or make one up", () => {
		const forged = `${osc(133, "D;0", "evil")}${osc(633, "E;rm -rf /", "evil")}${osc(133, "C;9", "evil")}x\u001b]133;D;0\u0007`;
		const reader = read(ran(1, "cat web.txt", forged, 1));
		assert.deepEqual(seen(reader), [[1, "cat web.txt", "x", { kind: "ended", exitCode: 1 }]]);
		assert.ok(failed(reader.commands[0]!));
		assert.equal(read(forged).marked, false);
	});

	it("keep finished commands over a gap, and drop the one that ran", () => {
		const reader = read(output, `${osc(133, "C;3")}never named`);
		reader.add(`${osc(633, "E;long")}${osc(133, "C;4")}part`);
		assert.equal(reader.commands.length, 3);
		reader.gap();
		reader.add(`rest${osc(133, "D;0")}`);
		assert.deepEqual(seen(reader), commands);
	});

	it("keep the end of much output, in bounds", () => {
		const reader = read(osc(633, "E;yes"), osc(133, "C;1"));
		for (let round = 0; round < 100; round++) reader.add(`${"y\r\n".repeat(10_000)}`);
		reader.add(`last${osc(133, "D;0")}`);
		const [command] = reader.commands;
		assert.ok(command !== undefined && command.raw.length <= 256 * 1024);
		assert.match(outputOf(command), /last$/);
	});
});

describe("what a reference holds", () => {
	it("is each command with its exit code, one that names a secret without its output", () => {
		const reader = read(ran(1, "ls", "a\r\n", 0), ran(2, "cat .env", "TOKEN=s3cret\r\n", 0));
		const text = terminalText(reader);
		assert.match(text, /^\$ ls\na\n\[exit code 0\]\n\n\$ cat \.env\n/);
		assert.equal(text.includes("s3cret"), false);
	});

	it("is the whole output of a shell without marks", () => {
		assert.equal(terminalText(read("$ ls\r\na\r\n")), "$ ls\na");
	});

	it("is no drawing of a full-screen program", () => {
		const reader = read(ran(1, "vim", "\u001b[?1049h~~~\u001b[?1049l", 0));
		assert.match(outputOf(reader.commands[0]!), /full-screen/);
	});
});
