// A file open in the editor (`editor/buffer.ts`), without a page: what the person typed is never lost to what comes to the
// disk, line ends come back as they were, and a draft continues where it was.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FileBuffer } from "../editor/buffer.ts";

const BASE = "one\ntwo\nthree\nfour\nfive\n";
const open = (text = BASE, hash = "h1") => new FileBuffer(text, hash, []);

/** Types `to` over `from`, as the person would. The state is the buffer's own while no view shows it. */
function type(buffer: FileBuffer, from: string, to: string): FileBuffer {
	const at = buffer.state.doc.toString().indexOf(from);
	const next = buffer.state.update({ changes: { from: at, to: at + from.length, insert: to } }).state;
	// A stand-in for the view: it only holds the state here.
	const stub = {
		state: next,
		dispatch: (transaction: { readonly state: typeof next }) => {
			stub.state = transaction.state;
		},
	};
	buffer.attach(stub as never);
	buffer.edited();
	buffer.detach(stub as never);
	return buffer;
}

describe("a buffer", () => {
	it("takes the disk's change when nothing is unsaved", () => {
		const buffer = open();
		buffer.disk("new\n", "h2");
		assert.equal(buffer.text(), "new\n");
		assert.deepEqual([buffer.read().dirty, buffer.read().trouble.kind, buffer.hash], [false, "none", "h2"]);
	});

	it("merges a change of other lines into unsaved text and stays unsaved", () => {
		const buffer = type(open(), "one", "ONE");
		buffer.disk(BASE.replace("five", "FIVE"), "h2");
		assert.equal(buffer.text(), BASE.replace("one", "ONE").replace("five", "FIVE"));
		assert.deepEqual([buffer.read().dirty, buffer.read().merged, buffer.hash], [true, true, "h2"]);
	});

	it("keeps the person's text in a conflict until they choose", () => {
		const buffer = type(open(), "two", "mine");
		buffer.disk(BASE.replace("two", "theirs"), "h2");
		assert.equal(buffer.read().trouble.kind, "conflict");
		assert.equal(buffer.text(), BASE.replace("two", "mine"));
		assert.equal(buffer.hash, "h1", "a save would still be refused");
		type(buffer, "five", "5");
		assert.equal(buffer.read().trouble.kind, "conflict", "typing on settles nothing");
		buffer.keepMine();
		assert.deepEqual([buffer.read().dirty, buffer.read().trouble.kind, buffer.hash], [true, "none", "h2"]);
		assert.equal(buffer.text(), BASE.replace("two", "mine").replace("five", "5"));
	});

	it("takes the disk's text when they choose it", () => {
		const buffer = type(open(), "two", "mine");
		buffer.disk(BASE.replace("two", "theirs"), "h2");
		buffer.takeTheirs();
		assert.equal(buffer.text(), BASE.replace("two", "theirs"));
		assert.deepEqual([buffer.read().dirty, buffer.hash], [false, "h2"]);
	});

	it("keeps the text of a deleted file, to be written again as a new one", () => {
		const buffer = open();
		buffer.disk(null, null);
		assert.deepEqual([buffer.read().trouble.kind, buffer.read().dirty, buffer.text()], ["gone", true, BASE]);
		buffer.keepMine();
		assert.deepEqual([buffer.hash, buffer.read().dirty], [null, true]);
		buffer.saved(BASE, "h1");
		assert.equal(buffer.read().dirty, false);
	});

	it("keeps what was typed during a save unsaved", () => {
		const buffer = type(open(), "one", "1");
		const written = buffer.text();
		type(buffer, "two", "2");
		buffer.saved(written, "h2");
		assert.deepEqual([buffer.read().dirty, buffer.hash], [true, "h2"]);
		assert.equal(buffer.draft()?.base, written);
	});

	it("writes Windows line ends back, and leaves mixed ones as they are", () => {
		const windows = type(open("one\r\ntwo\r\n"), "two", "2\n3");
		assert.equal(windows.text(), "one\r\n2\r\n3\r\n");
		const mixed = type(open("one\r\ntwo\nthree\r"), "two", "2");
		assert.equal(mixed.text(), "one\r\n2\nthree\r");
	});

	it("continues a draft, with what came to the disk meanwhile", () => {
		const draft = type(open(), "one", "ONE").draft()!;
		const same = new FileBuffer(BASE, "h1", [], draft);
		assert.deepEqual([same.text(), same.read().dirty], [BASE.replace("one", "ONE"), true]);
		const moved = new FileBuffer(BASE.replace("five", "5"), "h2", [], draft);
		assert.equal(moved.text(), BASE.replace("one", "ONE").replace("five", "5"));
		const against = new FileBuffer(BASE.replace("one", "uno"), "h2", [], draft);
		assert.equal(against.read().trouble.kind, "conflict");
		assert.equal(against.text(), BASE.replace("one", "ONE"));
		const gone = new FileBuffer("", null, [], draft);
		assert.equal(gone.read().trouble.kind, "gone");
		assert.equal(gone.text(), BASE.replace("one", "ONE"));
	});

	it("gives up unsaved text only when asked", () => {
		const buffer = type(open(), "one", "1");
		buffer.discard();
		assert.deepEqual([buffer.text(), buffer.read().dirty, buffer.draft()], [BASE, false, undefined]);
	});
});
