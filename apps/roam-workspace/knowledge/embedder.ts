// What turns texts into vectors, so notes are found by what they mean. `Embedder` is all the index knows of a model; the one
// there is asks a server on this device that speaks OpenAI's embeddings call, as Ollama, LM Studio and llama.cpp do. Another
// kind of model is another `Embedder`.

/** What a text is embedded for: many models want to be told. */
export type EmbedFor = "query" | "note";

/** A model of meaning. */
export interface Embedder {
	/** Names the model and how texts are given to it: vectors of another id say nothing here. */
	readonly id: string;
	/** A vector per text, all of one length; rejects with words a person understands. */
	embed(texts: readonly string[], what: EmbedFor, signal?: AbortSignal): Promise<readonly (readonly number[])[]>;
}

/** Where a server's embeddings are, and which of its models. */
export type Embeddings = { readonly url: string; readonly model: string };

/** How long a server may take over one call: the first one loads the model. */
const WAIT_MS = 120_000;

/**
 * The address of the embeddings call for what a person wrote: a server on this device alone, so no note leaves it.
 * `undefined` for any other.
 */
export function embeddingsUrl(written: string): string | undefined {
	let url: URL;
	try {
		url = new URL(written.trim());
	} catch {
		return undefined;
	}
	const { protocol, hostname, username, password, pathname } = url;
	if (protocol !== "http:" && protocol !== "https:") return undefined;
	if (!/^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(hostname) || username !== "" || password !== "")
		return undefined;
	const path = pathname.replace(/\/+$/, "");
	if (path === "") return `${url.origin}/v1/embeddings`;
	return path.endsWith("/embeddings") ? `${url.origin}${path}` : `${url.origin}${path}/embeddings`;
}

/** What a model wants before a text, by its name; the others take it as it is. */
function wrapped(model: string, what: EmbedFor): string {
	const name = model.toLowerCase();
	const query = what === "query";
	if (name.includes("embeddinggemma")) return query ? "task: search result | query: " : "title: none | text: ";
	if (name.includes("nomic")) return query ? "search_query: " : "search_document: ";
	if (/(?:^|[^a-z0-9])e5(?:[^a-z0-9]|$)/.test(name)) return query ? "query: " : "passage: ";
	return "";
}

/** The model `model` of the server at `url` (from `embeddingsUrl`). */
export class ServerEmbedder implements Embedder {
	readonly id: string;
	readonly #at: Embeddings;

	constructor(at: Embeddings) {
		this.#at = at;
		this.id = `${at.url}\n${at.model}`;
	}

	async embed(texts: readonly string[], what: EmbedFor, signal?: AbortSignal): Promise<readonly number[][]> {
		const { url, model } = this.#at;
		const before = wrapped(model, what);
		const wait = AbortSignal.timeout(WAIT_MS);
		let answer: Response;
		try {
			answer = await fetch(url, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ model, input: texts.map((text) => before + text) }),
				// Another address could be another machine's.
				redirect: "error",
				signal: signal === undefined ? wait : AbortSignal.any([wait, signal]),
			});
		} catch {
			throw new Error(`nothing answers at ${url}`);
		}
		if (!answer.ok) {
			await answer.body?.cancel();
			throw new Error(`${url} answered ${answer.status} for the model ${model}`);
		}
		const vectors = vectorsIn(await answer.json().catch(() => undefined), texts.length);
		if (vectors === undefined) throw new Error(`${url} answered no vectors for the model ${model}`);
		return vectors;
	}
}

/** The vectors a server answered: another program's words, so looked at whole. */
function vectorsIn(answer: unknown, count: number): number[][] | undefined {
	const data = (answer as { readonly data?: unknown } | undefined)?.data;
	if (!Array.isArray(data) || data.length !== count) return undefined;
	const vectors: number[][] = [];
	for (const [at, row] of data.entries()) {
		const { index = at, embedding } = (row ?? {}) as { readonly index?: unknown; readonly embedding?: unknown };
		if (typeof index !== "number" || !Array.isArray(embedding) || embedding.length === 0) return undefined;
		if (!embedding.every((each): each is number => typeof each === "number" && Number.isFinite(each)))
			return undefined;
		vectors[index] = embedding;
	}
	const [first] = vectors;
	const whole = Object.keys(vectors).length === count && vectors.every((each) => each.length === first?.length);
	return whole ? vectors : undefined;
}
