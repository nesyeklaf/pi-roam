// The three-way merge (`editor/merge.ts`) and the reading of `git status` (`editor/git-status.ts`), pure.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Text } from "@codemirror/state";
import { repositoryIn } from "../editor/git-status.ts";
import { changed, merged } from "../editor/merge.ts";

const text = (value: string) => Text.of(value.split("\n"));
const BASE = ["one", "two", "three", "four", "five", "six", "seven"].join("\n");

function merge(mine: string, theirs: string): string {
	const result = merged(text(BASE), text(mine), text(theirs));
	return result.kind === "conflict" ? "conflict" : result.changes.apply(text(mine)).toString();
}

describe("a merge", () => {
	it("keeps both sides' changes of different lines", () => {
		assert.equal(
			merge(BASE.replace("two", "TWO"), BASE.replace("six", "SIX")),
			BASE.replace("two", "TWO").replace("six", "SIX"),
		);
		assert.equal(merge(`zero\n${BASE}`, BASE.replace("six\n", "")), `zero\n${BASE.replace("six\n", "")}`);
		assert.equal(merge(`${BASE}\neight`, BASE.replace("one\ntwo\n", "")), `${BASE.replace("one\ntwo\n", "")}\neight`);
	});

	it("is a conflict in the same line, in a neighbouring one, and where one side deleted", () => {
		assert.equal(merge(BASE.replace("two", "2"), BASE.replace("two", "II")), "conflict");
		assert.equal(merge(BASE.replace("two", "2"), BASE.replace("three", "3")), "conflict");
		assert.equal(merge(BASE.replace("two", "2"), BASE.replace("two\nthree\n", "")), "conflict");
		assert.equal(merge(BASE.replace("two", "2"), ""), "conflict");
	});

	it("never loses or invents a line, for generated edits", () => {
		// A fixed sequence, so a failure repeats.
		let seed = 11;
		const next = (below: number) => {
			seed = (seed * 48_271) % 2_147_483_647;
			return seed % below;
		};
		const base = Array.from({ length: 40 }, (_, i) => `line ${i}`);
		let both = 0;
		for (let round = 0; round < 500; round++) {
			const [a, b] = [next(40), next(40)];
			const mine = base.with(a, `mine ${round}`);
			const theirs = next(2) === 0 ? base.with(b, `theirs ${round}`) : base.toSpliced(b, 1);
			const result = merged(text(base.join("\n")), text(mine.join("\n")), text(theirs.join("\n")));
			if (result.kind === "conflict") {
				assert.ok(Math.abs(a - b) <= 2, `a conflict only side by side: ${a}, ${b}`);
				continue;
			}
			both++;
			const expected = theirs.length === 40 ? mine.with(b, theirs[b]!) : mine.toSpliced(b, 1);
			assert.equal(result.changes.apply(text(mine.join("\n"))).toString(), expected.join("\n"));
		}
		assert.ok(both > 300);
	});

	it("tells changes that turn one text into the other", () => {
		const [before, after] = [text(BASE), text(BASE.replace("two", "2").replace("six\n", ""))];
		let now = before;
		for (const change of [...changed(before, after)].reverse()) {
			const { from, to, insert } = change as { from: number; to: number; insert: Text };
			now = now.replace(from, to, insert);
		}
		assert.equal(now.toString(), after.toString());
	});
});

describe("git status", () => {
	it("is read with renames, odd names and conflicts", () => {
		const status = [
			"## main...origin/main [ahead 1]",
			" M a b.ts",
			"R  new.ts",
			"old.ts",
			"?? dir/",
			"UU c.ts",
			" D d.ts",
			"A  e.ts",
			"",
		].join("\0");
		assert.deepEqual(repositoryIn("/r", status, 10), {
			kind: "repository",
			root: "/r",
			branch: "main",
			marks: [
				{ path: "a b.ts", mark: "changed" },
				{ path: "new.ts", mark: "changed" },
				{ path: "dir/", mark: "new" },
				{ path: "c.ts", mark: "conflict" },
				{ path: "d.ts", mark: "deleted" },
				{ path: "e.ts", mark: "new" },
			],
		});
		assert.equal(repositoryIn("/r", "## No commits yet on dev\0", 10).kind, "repository");
	});
});
