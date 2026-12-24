// A server speaking OpenAI's embeddings call, for the tests (test code): a text's vector counts the ideas its words belong
// to. It shows that notes are found by the vectors and never what a real model finds: that was tried by hand (phase 07).

import { createServer } from "node:http";

const IDEAS = [
	["car", "automobile", "vehicle", "engine"],
	["soup", "cooking", "recipe", "kitchen"],
	["database", "sqlite", "storage"],
];

export type EmbeddingServer = {
	readonly at: string;
	/** Every text embedded so far. */
	readonly asked: string[];
	/** Whether it answers with an error. */
	broken: boolean;
	close(): Promise<void>;
};

/** Starts the server on this device. */
export async function embeddingServer(): Promise<EmbeddingServer> {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (piece) => {
			body += piece;
		});
		request.on("end", () => {
			if (made.broken) return void response.writeHead(503).end();
			const { input } = JSON.parse(body) as { readonly input: readonly string[] };
			asked.push(...input);
			const data = input.map((text, index) => {
				const words = text.toLowerCase();
				return {
					index,
					embedding: [0.05, ...IDEAS.map((idea) => idea.filter((word) => words.includes(word)).length)],
				};
			});
			response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	const made: EmbeddingServer = {
		at: `http://127.0.0.1:${typeof address === "object" ? address?.port : ""}`,
		asked,
		broken: false,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
	return made;
}
