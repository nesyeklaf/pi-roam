// The Chrome DevTools Protocol over the browser's own pipe (`--remote-debugging-pipe`): JSON messages, each ended by a
// zero byte. No port is opened, so no other program of this machine can drive the browser.

import type { Readable, Writable } from "node:stream";

/** An event of the browser: of one of its pages where `session` names one. */
export type CdpEvent = { readonly method: string; readonly params: CdpParams; readonly session: string | undefined };

/** An event's or a call's fields, as Chrome sent them: read through `text`, `number` and `record`, never trusted. */
export type CdpParams = Readonly<Record<string, unknown>>;

/** One browser's protocol. */
export class Cdp {
	readonly #to: Writable;
	readonly #onEvent: (event: CdpEvent) => void;
	readonly #calls = new Map<
		number,
		{ resolve(result: CdpParams): void; reject(error: Error): void; method: string }
	>();
	#last = 0;
	#parts: Buffer[] = [];
	#closed = false;

	constructor(to: Writable, from: Readable, onEvent: (event: CdpEvent) => void) {
		this.#to = to;
		this.#onEvent = onEvent;
		from.on("data", (chunk: Buffer) => this.#take(chunk));
		// The browser's end tells of itself (`Chrome`): a write that fails as it goes is no error of its own.
		to.on("error", () => this.close());
		from.on("error", () => this.close());
	}

	/** Calls `method`, on the page attached as `session` or on the browser. */
	call(method: string, params: CdpParams = {}, session?: string): Promise<CdpParams> {
		if (this.#closed) return Promise.reject(new Error(`${method}: the browser is closed`));
		this.#last++;
		const id = this.#last;
		return new Promise((resolve, reject) => {
			this.#calls.set(id, { resolve, reject, method });
			this.#to.write(
				`${JSON.stringify({ id, method, params, ...(session === undefined ? {} : { sessionId: session }) })}\0`,
			);
		});
	}

	/** Ends every call still waiting: the browser is gone. */
	close(): void {
		this.#closed = true;
		for (const { reject, method } of this.#calls.values()) reject(new Error(`${method}: the browser closed`));
		this.#calls.clear();
	}

	#take(chunk: Buffer): void {
		let from = 0;
		for (let at = chunk.indexOf(0); at >= 0; at = chunk.indexOf(0, from)) {
			const message = Buffer.concat([...this.#parts, chunk.subarray(from, at)]).toString("utf8");
			this.#parts = [];
			from = at + 1;
			this.#message(JSON.parse(message) as CdpParams);
		}
		if (from < chunk.length) this.#parts.push(chunk.subarray(from));
	}

	#message(message: CdpParams): void {
		const { id, method } = message;
		if (typeof id !== "number") {
			if (typeof method !== "string") return;
			this.#onEvent({ method, params: record(message.params), session: text(message.sessionId) || undefined });
			return;
		}
		const call = this.#calls.get(id);
		this.#calls.delete(id);
		if (message.error === undefined) call?.resolve(record(message.result));
		else call?.reject(new Error(`${call.method}: ${text(record(message.error).message)}`));
	}
}

/** `value` when it is an object, else an empty one. */
export function record(value: unknown): CdpParams {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as CdpParams) : {};
}

/** `value` when it is text, else `""`. */
export function text(value: unknown): string {
	return typeof value === "string" ? value : "";
}

/** `value` when it is a number, else 0. */
export function number(value: unknown): number {
	return typeof value === "number" ? value : 0;
}

/** `value` when it is a list, else an empty one. */
export function list(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}
