// Notes read as Obsidian reads them: two vaults of ordinary and odd notes against what Obsidian itself found in them
// (`fixtures/obsidian.json`), and what no reading of a note may do.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type NoteFacts, noteFacts } from "../knowledge/note-facts.ts";
import { VaultPaths } from "../knowledge/note-links.ts";

type Read = {
	readonly files: Readonly<Record<string, string>>;
	readonly resolved: Readonly<Record<string, Readonly<Record<string, number>>>>;
	readonly unresolved: Readonly<Record<string, Readonly<Record<string, number>>>>;
	readonly headings: Readonly<Record<string, readonly string[]>>;
	readonly blocks: Readonly<Record<string, readonly string[]>>;
	readonly tags: readonly string[];
};

const fixture = JSON.parse(readFileSync(new URL("fixtures/obsidian.json", import.meta.url), "utf8")) as Readonly<
	Record<"written" | "generated", Read>
>;

/** Where Obsidian reads otherwise, known and left: neither breaks a link. */
const HEADINGS_LEFT = new Set(["Notes/Alpha.md"]);
const BLOCKS_LEFT = new Set(["odd/o27.md"]);

for (const name of ["written", "generated"] as const) {
	const vault = fixture[name];
	const paths = new VaultPaths();
	for (const path of Object.keys(vault.files)) paths.add(path);
	const notes = Object.entries(vault.files)
		.filter(([path]) => path.endsWith(".md"))
		.map(([path, text]): [string, NoteFacts] => [path, noteFacts(path, text)]);

	describe(`the ${name} vault, read as Obsidian reads it`, () => {
		it("links lead where Obsidian's lead, and the same ones lead nowhere", () => {
			for (const [path, { links }] of notes) {
				const [resolved, unresolved]: Record<string, number>[] = [{}, {}];
				for (const { target } of links) {
					const to = paths.resolve(target, path);
					const [counts, key] = to === undefined ? [unresolved!, target.replace(/\.md$/i, "")] : [resolved!, to];
					counts[key] = (counts[key] ?? 0) + 1;
				}
				assert.deepEqual(resolved, vault.resolved[path], path);
				assert.deepEqual(unresolved, vault.unresolved[path], path);
			}
		});

		it("has the same headings, blocks and tags", () => {
			for (const [path, { headings, blocks }] of notes) {
				const shown = headings.map(({ level, text }) => `${level} ${text}`);
				if (!HEADINGS_LEFT.has(path)) assert.deepEqual(shown, vault.headings[path], path);
				const ids = blocks.map(({ id }) => id).sort();
				if (!BLOCKS_LEFT.has(path)) assert.deepEqual(ids, [...vault.blocks[path]!].sort(), path);
			}
			const all = new Set<string>();
			for (const [, { tags }] of notes)
				for (const tag of tags) {
					const parts = tag.toLowerCase().split("/");
					for (let n = 1; n <= parts.length; n++) all.add(`#${parts.slice(0, n).join("/")}`);
				}
			const theirs = new Set(vault.tags.map((tag) => tag.toLowerCase().replaceAll(/\/+/g, "/").replace("#/", "#")));
			assert.deepEqual([...all].sort(), [...theirs].sort());
		});
	});
}

describe("a note's text", () => {
	it("gives each link its line, its part and its words", () => {
		const { links } = noteFacts("a.md", "---\nup: '[[Top]]'\n---\none\n![[B#Part two|there]]\n[m](C%20d.md#x%20y)\n");
		assert.deepEqual(links, [
			{ target: "B", part: "Part two", words: "there", embed: true, line: 5 },
			{ target: "C d.md", part: "x y", words: "m", embed: false, line: 6 },
			{ target: "Top", part: "", words: undefined, embed: false, line: 2 },
		]);
	});

	it("whose properties are huge or broken reads as a note without them", () => {
		const bomb = [
			"a: &a [x,x,x,x,x,x,x,x,x]",
			...Array.from(
				{ length: 9 },
				(_, n) =>
					`${String.fromCharCode(98 + n)}: &${String.fromCharCode(98 + n)} [${`*${String.fromCharCode(97 + n)},`.repeat(9)}]`,
			),
		].join("\n");
		const started = performance.now();
		assert.deepEqual(noteFacts("a.md", `---\n${bomb}\ntags: x\n---\n#y`).tags, ["y"]);
		assert.ok(performance.now() - started < 1_000);
		assert.deepEqual(
			noteFacts("a.md", "---\nnever: closed\n# Head\n#t").headings.map(({ text }) => text),
			["Head"],
		);
	});

	it("shortest links lead back, by the whole path where names are shared", () => {
		const paths = new VaultPaths();
		for (const path of ["A/One.md", "A/Two.md", "B/Two.md", "p.png"]) paths.add(path);
		assert.deepEqual(
			["A/One.md", "B/Two.md", "p.png"].map((path) => paths.linkTo(path)),
			["One", "B/Two", "p.png"],
		);
		assert.equal(paths.resolve("B/Two", "A/One.md"), "B/Two.md");
		paths.delete("B/Two.md");
		assert.equal(paths.linkTo("A/Two.md"), "Two");
	});
});
