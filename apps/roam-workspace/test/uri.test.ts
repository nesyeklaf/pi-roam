// `workspace://` addresses (`context/uri.ts`): each reference reads back from its own address, also for generated paths,
// and what isn't exactly one is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatRef, isFullRefPath, noAddress, parseRef, type Ref, refLabel, refPath } from "../context/uri.ts";

describe("what is no address", () => {
	it("is told with the address it most likely meant", () => {
		assert.match(noAddress("./web\\cart.js"), /a file is workspace:\/\/file\/web\/cart\.js$/);
		assert.match(noAddress("C:\\a b\\c.md"), /a file is workspace:\/\/file\/C:\/a%20b\/c\.md$/);
		for (const text of ["null", "http://a.b/c.js"]) assert.match(noAddress(text), /file\/src\/a\.ts$/);
	});
});

describe("references", () => {
	const refs: readonly (readonly [Ref, string])[] = [
		[{ kind: "file", path: "src/a.ts" }, "workspace://file/src/a.ts"],
		[{ kind: "file", path: "src/a.ts", lines: { from: 3, to: 3 } }, "workspace://file/src/a.ts#L3"],
		[{ kind: "file", path: "src/a.ts", lines: { from: 3, to: 9 } }, "workspace://file/src/a.ts#L3-L9"],
		[{ kind: "file", path: "/etc/hosts" }, "workspace://file//etc/hosts"],
		[{ kind: "file", path: "C:/a b/ü#1.ts" }, "workspace://file/C:/a%20b/%C3%BC%231.ts"],
		[{ kind: "file", path: "//server/share/x" }, "workspace://file///server/share/x"],
		[{ kind: "file", path: "app/(shop)/[id].tsx" }, "workspace://file/app/%28shop%29/%5Bid%5D.tsx"],
		[{ kind: "changes" }, "workspace://changes/"],
		[{ kind: "changes", path: "src" }, "workspace://changes/src"],
		[{ kind: "terminal", terminal: "0a-_Z", part: { kind: "all" } }, "workspace://terminal/0a-_Z"],
		[{ kind: "terminal", terminal: "t1", part: { kind: "command", n: 12 } }, "workspace://terminal/t1/command/12"],
		[{ kind: "terminal", terminal: "t1", part: { kind: "failed" } }, "workspace://terminal/t1/failed"],
		[{ kind: "browser", page: "p1", part: { kind: "page" } }, "workspace://browser/p1"],
		[{ kind: "browser", page: "p1", part: { kind: "console" } }, "workspace://browser/p1/console"],
		[
			{ kind: "browser", page: "p1", part: { kind: "element", selector: 'a[href="/x#y"] > b' } },
			"workspace://browser/p1/element/a%5Bhref%3D%22/x%23y%22%5D%20%3E%20b",
		],
		[
			{ kind: "snapshot", id: "0198c0de-0000-7000-8000-000000000000" },
			"workspace://snapshot/0198c0de-0000-7000-8000-000000000000",
		],
	];
	for (const [ref, uri] of refs)
		it(`write and read back ${uri}`, () => {
			assert.equal(formatRef(ref), uri);
			assert.deepEqual(parseRef(uri), ref);
		});

	it("read back for any path", () => {
		// A fixed sequence, so a failure repeats.
		let seed = 7;
		const next = (below: number) => {
			seed = (seed * 48_271) % 2_147_483_647;
			return seed % below;
		};
		const letters = [..."ab .-_~%#?&=+:;,@$!'()*[]{}|\\^`\"<>äß日🙂"];
		for (let round = 0; round < 2_000; round++) {
			const names = Array.from({ length: 1 + next(5) }, () =>
				Array.from({ length: 1 + next(8) }, () => letters[next(letters.length)]).join(""),
			);
			if (names.some((name) => name === "." || name === "..")) continue;
			const ref: Ref = { kind: "file", path: names.join("/"), lines: { from: 1 + next(9), to: 10 + next(90) } };
			assert.deepEqual(parseRef(formatRef(ref)), ref);
		}
	});

	for (const uri of [
		"",
		"file:///etc/passwd",
		"workspace://",
		"workspace://file",
		"workspace://file/",
		"workspace://file//",
		"workspace://file/../secret",
		"workspace://file/a/../../secret",
		"workspace://file/a/%2e%2e/secret",
		"workspace://file/a%2F..%2Fb",
		"workspace://file/a//b",
		"workspace://file/a%00b",
		"workspace://file/a%0Ab",
		"workspace://file/%E0%A4%A",
		"workspace://file/a#L0",
		"workspace://file/a#L9-L3",
		"workspace://file/a#x",
		"workspace://file/a#L1#L2",
		"workspace://changes/#L1",
		"workspace://snapshot/../x",
		"workspace://other/a",
		"workspace://terminal/",
		"workspace://browser/",
		"workspace://browser/p1/cookies",
		"workspace://browser/p1/console/x",
		"workspace://browser/p1/element/",
		"workspace://browser/p1/element/%E0%A4%A",
		"workspace://terminal/a b",
		"workspace://terminal/a/",
		"workspace://terminal/a/command/0",
		"workspace://terminal/a/command/1/x",
		"workspace://terminal/a#L1",
		`workspace://file/${"a".repeat(9_000)}`,
	])
		it(`are not ${JSON.stringify(uri.slice(0, 50))}`, () => assert.equal(parseRef(uri), undefined));
});

describe("a reference's path", () => {
	it("is relative below the folder, else full, always with /", () => {
		assert.equal(refPath("C:\\app\\src\\a.ts", "C:\\app"), "src/a.ts");
		assert.equal(refPath("c:\\App\\src\\a.ts", "C:\\app\\"), "src/a.ts");
		assert.equal(refPath("C:\\application\\a.ts", "C:\\app"), "C:/application/a.ts");
		assert.equal(refPath("/srv/app/a\\b.ts", "/srv/app"), "a\\b.ts");
		assert.equal(refPath("/srv/App/a.ts", "/srv/app"), "/srv/App/a.ts");
		assert.equal(refPath("/srv/app", "/srv/app"), "/srv/app");
		assert.deepEqual(["C:/a", "/a", "//s/a", "a", "a/C:/b"].map(isFullRefPath), [true, true, true, false, false]);
	});

	it("names a chip by its file and lines", () => {
		assert.equal(refLabel({ kind: "file", path: "src/a.ts", lines: { from: 2, to: 4 } }), "a.ts:2-4");
	});
});
