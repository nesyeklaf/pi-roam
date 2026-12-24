// A vault's notes by what they mean: each note in passages, a vector per passage, the nearest ones to a question's vector.
// Made in the background after the index read the notes, a passage once: its vector is kept (`VectorCache`) until no note
// has it. While the model isn't there the notes are found by their words as ever.

import { createHash } from "node:crypto";
import type { Embedder } from "./embedder.ts";

/** How the meaning of a vault's notes is doing. */
export type MeaningNow =
	/** No model was named. */
	| { readonly kind: "off" }
	/** `left` notes to go. */
	| { readonly kind: "reading"; readonly left: number }
	| { readonly kind: "ready" }
	| { readonly kind: "failed"; readonly details: string };

/** Vectors kept over a restart, by a passage's hash; made again when they are gone. */
export type VectorCache = {
	readonly all: () => Promise<readonly KeptVector[]>;
	readonly put: (rows: readonly KeptVector[]) => Promise<void>;
	readonly drop: (hashes: readonly string[]) => Promise<void>;
};

/** A passage's vector, each number a byte, as base64. */
export type KeptVector = { readonly hash: string; readonly vector: string };

/** A note to find by its meaning. */
export type MeaningNote = { readonly path: string; readonly name: string; readonly text: string };

/** A passage near a question: `near` from -1 to 1. */
export type Near = {
	readonly path: string;
	readonly line: number;
	readonly quote: string;
	readonly near: number;
};

/** A passage of a note: its first line's number, that line, and its text. */
export type Passage = { readonly line: number; readonly quote: string; readonly text: string };

type Kept = Omit<Passage, "text"> & { readonly hash: string; readonly vector: Int8Array };

/** How long a passage gets, in characters: models take about 500 tokens. */
const PASSAGE_MAX = 1_000;

/** How many passages of one note are read. */
const PASSAGES_MAX = 200;

/** How many passages go to the model at once. */
const BATCH = 16;

/** How long a model that failed is left alone, unless somebody asks. */
const AGAIN_MS = 60_000;

/** The passages of `text`: its paragraphs, together while they are short, a heading with what follows it. */
export function passagesOf(text: string): readonly Passage[] {
	const lines = text.split(/\r?\n/);
	let at = 0;
	if (lines[0]?.trim() === "---") {
		const end = lines.indexOf("---", 1);
		if (end > 0) at = end + 1;
	}
	const passages: Passage[] = [];
	let own: string[] = [];
	let from = at;
	const done = () => {
		const first = own.findIndex((line) => line.trim() !== "");
		if (first >= 0) {
			const whole = own.slice(first).join("\n").trimEnd();
			passages.push({ line: from + first + 1, quote: whole.split("\n")[0]!.trim().slice(0, 240), text: whole });
		}
		own = [];
	};
	let size = 0;
	for (; at < lines.length && passages.length < PASSAGES_MAX; at++) {
		const line = lines[at]!;
		const heading = /^#{1,6}\s/.test(line);
		if (own.length > 0 && (size + line.length > PASSAGE_MAX || (heading && size > PASSAGE_MAX / 4))) done();
		if (own.length === 0) {
			from = at;
			size = 0;
		}
		// A line longer than a passage is cut: its start says what it is about.
		own.push(line.slice(0, PASSAGE_MAX));
		size += line.length + 1;
	}
	if (passages.length < PASSAGES_MAX) done();
	return passages;
}

/** The meaning of one vault's notes (see the file's head). */
export class Meaning {
	now: MeaningNow = { kind: "reading", left: 0 };
	readonly #embedder: Embedder;
	readonly #cache: VectorCache;
	readonly #told: () => void;
	readonly #ended = new AbortController();
	readonly #notes = new Map<string, { readonly text: string; readonly passages: readonly Kept[] }>();
	/** Every vector known by its passage's hash. */
	#known: Map<string, Int8Array> | undefined;
	#wanted: readonly MeaningNote[] | undefined;
	#running = false;
	#failedAt = 0;
	/** The last notes asked for, to go on with after a failure. */
	#last: readonly MeaningNote[] = [];

	/** `told` is called whenever `now` changed. */
	constructor(embedder: Embedder, cache: VectorCache, told: () => void) {
		this.#embedder = embedder;
		this.#cache = cache;
		this.#told = told;
	}

	/** Brings the vectors in step with `notes`, all of the vault's, in the background. */
	sync(notes: readonly MeaningNote[]): void {
		this.#last = notes;
		if (this.now.kind === "failed" && Date.now() - this.#failedAt < AGAIN_MS) return;
		this.#wanted = notes;
		void this.#run();
	}

	/** The passages nearest to `query`, one per note, of the notes `seen` lets through. Asks a model that failed again. */
	async search(query: string, limit: number, seen: (path: string) => boolean): Promise<readonly Near[]> {
		const [asked] = await this.#embedder.embed([query.slice(0, PASSAGE_MAX)], "query", this.#ended.signal);
		if (this.now.kind === "failed") {
			this.#wanted = this.#last;
			void this.#run();
		}
		const wanted = small(asked!);
		const found: Near[] = [];
		for (const [path, { passages }] of this.#notes) {
			if (!seen(path)) continue;
			let best: Near | undefined;
			for (const { line, quote, vector } of passages) {
				// Another model's: its vectors are of another length.
				if (vector.length !== wanted.length) continue;
				const near = nearness(wanted, vector);
				if (best === undefined || near > best.near) best = { path, line, quote, near };
			}
			if (best !== undefined) found.push(best);
		}
		return found.sort((a, b) => b.near - a.near).slice(0, limit);
	}

	stop(): void {
		this.#ended.abort();
	}

	async #run(): Promise<void> {
		if (this.#running) return;
		this.#running = true;
		try {
			for (let notes = this.#wanted; notes !== undefined; notes = this.#wanted) {
				this.#wanted = undefined;
				await this.#take(notes);
			}
			this.#say({ kind: "ready" });
		} catch (error) {
			this.#failedAt = Date.now();
			this.#say({ kind: "failed", details: error instanceof Error ? error.message : String(error) });
		} finally {
			this.#running = false;
		}
	}

	#say(now: MeaningNow): void {
		if (this.#ended.signal.aborted) return;
		this.now = now;
		this.#told();
	}

	async #take(notes: readonly MeaningNote[]): Promise<void> {
		this.#known ??= new Map((await this.#cache.all()).map(({ hash, vector }) => [hash, bytesOf(vector)]));
		const there = new Set(notes.map(({ path }) => path));
		for (const path of this.#notes.keys()) if (!there.has(path)) this.#notes.delete(path);
		const changed = notes.filter(({ path, text }) => this.#notes.get(path)?.text !== text);
		let left = changed.length;
		if (left > 0) this.#say({ kind: "reading", left });
		for (const { path, name, text } of changed) {
			// Newer notes wait: they are asked for as a whole again.
			if (this.#ended.signal.aborted || this.#wanted !== undefined) return;
			const passages = passagesOf(text).map(({ text: own, ...at }) => {
				// The note's name says what a passage without one is about.
				const said = `${name}\n${own}`;
				return { ...at, said, hash: createHash("sha256").update(`${this.#embedder.id}\n${said}`).digest("hex") };
			});
			await this.#learn(passages);
			this.#notes.set(path, {
				text,
				passages: passages.map(({ said: _, ...at }) => ({ ...at, vector: this.#known!.get(at.hash)! })),
			});
			left--;
			if (left > 0 && left % 25 === 0) this.#say({ kind: "reading", left });
		}
		const used = new Set([...this.#notes.values()].flatMap(({ passages }) => passages.map(({ hash }) => hash)));
		const gone = [...this.#known.keys()].filter((hash) => !used.has(hash));
		for (const hash of gone) this.#known.delete(hash);
		if (gone.length > 0) await this.#cache.drop(gone);
	}

	/** Gets the vectors of the `passages` that have none yet. */
	async #learn(passages: readonly { readonly said: string; readonly hash: string }[]): Promise<void> {
		const known = this.#known!;
		const missing = [
			...new Map(passages.filter(({ hash }) => !known.has(hash)).map((each) => [each.hash, each])).values(),
		];
		for (let at = 0; at < missing.length; at += BATCH) {
			const batch = missing.slice(at, at + BATCH);
			const vectors = await this.#embedder.embed(
				batch.map(({ said }) => said),
				"note",
				this.#ended.signal,
			);
			const rows = batch.map(({ hash }, index) => ({ hash, vector: small(vectors[index]!) }));
			await this.#cache.put(
				rows.map(({ hash, vector }) => ({ hash, vector: Buffer.from(vector.buffer).toString("base64") })),
			);
			for (const { hash, vector } of rows) known.set(hash, vector);
		}
	}
}

/** `vector` at length one, each number as a byte: a quarter of the room, and as good for telling what is near. */
function small(vector: readonly number[]): Int8Array {
	const length = Math.hypot(...vector) || 1;
	return Int8Array.from(vector, (each) => Math.round((each / length) * 127));
}

function bytesOf(kept: string): Int8Array {
	const bytes = Buffer.from(kept, "base64");
	return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
}

function nearness(a: Int8Array, b: Int8Array): number {
	let sum = 0;
	for (let at = 0; at < a.length; at++) sum += a[at]! * b[at]!;
	return sum / (127 * 127);
}
