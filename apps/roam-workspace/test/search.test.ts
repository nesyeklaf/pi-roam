// The agents' one search in a real server, over real files, notes, snapshots and the conversation: each find with an address
// that reads, secrets and private notes in none, and notes found by meaning through a server on this device.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { type Ctx, type JsonObject, type PiRoamPrincipal, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { READ_TOOL } from "../context/ref-worker.ts";
import { OPEN_TOOL, SEE_TOOL } from "../desk/desk-tools.ts";
import { type VaultId, VaultKind, VaultWatch } from "../knowledge/contract.ts";
import { embeddingsUrl } from "../knowledge/embedder.ts";
import { passagesOf } from "../knowledge/meaning.ts";
import { linesIn } from "../search/file-text.ts";
import { SEARCH_TOOL } from "../search/search-tool.ts";
import { as, at, keepVault, ref, results, send, sessionOfScript, withAgents } from "./agents.ts";
import { type EmbeddingServer, embeddingServer } from "./embeddings.ts";

withAgents();

const script = (tool: string, args: JsonObject) =>
	callAnswer("codemode", {
		code: `try { return await tools.${tool}(${JSON.stringify(args)}) } catch (error) { return String(error) }`,
	});

let vault: VaultId;
let model: EmbeddingServer;
before(async () => {
	model = await embeddingServer();
});
after(() => model.close());

beforeEach(async () => {
	model.broken = false;
	const notes = join(at.folder, "notes");
	await mkdir(join(notes, "Private"), { recursive: true });
	await mkdir(join(at.folder, "src"));
	await writeFile(join(at.folder, "src", "pay.ts"), "one\nexport const zebraRate = 3;\n");
	await writeFile(join(at.folder, ".env"), "ZEBRA_KEY=hidden-zebra\n");
	await writeFile(join(at.folder, ".gitignore"), "out/\n");
	await mkdir(join(at.folder, "out"));
	await writeFile(join(at.folder, "out", "built.js"), "zebra built\n");
	await writeFile(join(notes, "Garage.md"), "# Garage\n\nThe automobile needs a new engine. zebra\n");
	await writeFile(join(notes, "Dinner.md"), "# Dinner\n\nA soup recipe\n");
	await writeFile(join(notes, "Private", "Trip.md"), "# Trip\n\nThe automobile I hide, zebra too\n");
	vault = await keepVault(notes, ["Private"]);
});

const held = <T>(fn: (it: Awaited<ReturnType<typeof open>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	as(async (ctx) => fn(await open(ctx), ctx));

async function open(ctx: Ctx<PiRoamPrincipal>) {
	const thing = await ctx.get(VaultKind.contract, { workspace: at.project, thing: vault });
	return { read: withTicks(thing, "read")!, configure: withTicks(thing, "configure")! };
}

/** Names the model and waits until it read every note. */
const named = () =>
	held(async ({ configure }, ctx) => {
		await configure.setEmbeddings({ embeddings: { url: model.at, model: "ideas" } }, ctx);
		const watch = await ctx.get(VaultWatch, { workspace: at.project, vault });
		await until(
			watch.now,
			(now) => now.kind === "ready" && now.meaning.kind === "ready",
			within("the notes' meaning", ctx),
		);
	});

describe("the agents' search", () => {
	it("finds in every place with addresses that read, and never a secret, an ignored file or a private note", async () => {
		const session = await sessionOfScript(
			"Done.",
			script(SEARCH_TOOL, { query: "zebra" }),
			script(READ_TOOL, { uri: "workspace://file/src/pay.ts#L2" }),
			"Done.",
		);
		await send(session, "Keep the zebra in mind ", ref("workspace://file/src/pay.ts", "snapshot"));
		const said = results(await send(session, "Go."));
		assert.match(said, /workspace:\/\/file\/src\/pay\.ts#L2/);
		assert.match(said, /workspace:\/\/file\/notes\/Garage\.md#L3/);
		assert.match(said, /workspace:\/\/snapshot\//);
		assert.match(said, /Keep the zebra in mind/);
		assert.doesNotMatch(said, /hidden-zebra|zebra built|I hide|Trip/);
		assert.doesNotMatch(said, /not searched/);
	});

	it("says nobody sees the workspace while no page shows it", async () => {
		const session = await sessionOfScript(
			script(SEE_TOOL, {}),
			script(OPEN_TOOL, { uri: "workspace://file/src/pay.ts" }),
			script(OPEN_TOOL, { uri: "workspace://file/.env" }),
			"Done.",
		);
		const said = results(await send(session, "Go."));
		assert.match(said, /No page shows the workspace now/);
		assert.match(said, /secret/);
	});
});

describe("notes found by meaning", () => {
	it("finds a note by other words, private ones for the person alone", async () => {
		await named();
		await held(async ({ read }, ctx) => {
			const found = await read.similar({ query: "my car", limit: 2 }, ctx);
			assert.deepEqual(found?.hits.map(({ path }) => path).sort(), ["Garage.md", "Private/Trip.md"]);
		});
		const said = results(
			await send(
				await sessionOfScript(script(SEARCH_TOOL, { query: "my car", in: ["notes"], limit: 1 }), "Done."),
				"Go.",
			),
		);
		assert.match(said, /Garage/);
		assert.match(said, /meaning/);
		assert.doesNotMatch(said, /Trip|I hide/);
	});

	it("asks the model for changed passages alone", async () => {
		await named();
		const before = model.asked.length;
		await writeFile(join(at.folder, "notes", "Dinner.md"), "# Dinner\n\nA database\n");
		await held(async ({ read }, ctx) => {
			for (;;) {
				const found = await read.similar({ query: "sqlite", limit: 1 }, ctx);
				if (found?.hits[0]?.quote !== undefined && found.hits[0].path === "Dinner.md") break;
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		});
		const texts = model.asked.slice(before).filter((text) => text !== "sqlite");
		assert.deepEqual(texts, ["Dinner\n# Dinner\n\nA database"]);
	});

	it("goes on by words when the model is gone, and says so", async () => {
		await named();
		model.broken = true;
		const said = results(
			await send(await sessionOfScript(script(SEARCH_TOOL, { query: "automobile", in: ["notes"] }), "Done."), "Go."),
		);
		assert.match(said, /Garage/);
		assert.match(said, /found by words only/);
	});

	it("takes no address off this device, and no model that doesn't answer", () =>
		held(async ({ configure, read }, ctx) => {
			const name = (url: string) => configure.setEmbeddings({ embeddings: { url, model: "m" } }, ctx);
			await assert.rejects(name("https://api.example.com/v1"), /no address on this device/);
			await assert.rejects(name("http://127.0.0.1:1"), /nothing answers/);
			assert.equal(await read.similar({ query: "car", limit: 1 }, ctx), null);
		}));
});

describe("the parts of a search", () => {
	it("know this device's addresses", () => {
		assert.equal(embeddingsUrl("http://localhost:11434"), "http://localhost:11434/v1/embeddings");
		assert.equal(embeddingsUrl("http://127.0.0.1:1234/v1/"), "http://127.0.0.1:1234/v1/embeddings");
		for (const bad of ["http://127.0.0.1.evil.com", "http://a@127.0.0.1", "file:///x", "http://10.0.0.1", "x"])
			assert.equal(embeddingsUrl(bad), undefined, bad);
	});

	it("cut a note into passages with their lines", () => {
		const long = "word ".repeat(150).trim();
		const text = `---\ntags: a\n---\n\n# One\n\n${long}\n\n# Two\n\nshort`;
		assert.deepEqual(
			passagesOf(text).map(({ line, quote }) => [line, quote.slice(0, 5)]),
			[
				[5, "# One"],
				[9, "# Two"],
			],
		);
		assert.deepEqual(passagesOf("---\na: 1\n---\n"), []);
	});

	it("read Git's answer without secrets and without a cut line", () => {
		const printed = "a.ts\x001\x00x\n.env\x002\x00KEY\nb.ts\x003\x00half";
		assert.deepEqual(linesIn(printed, true), {
			kind: "found",
			lines: [{ path: "a.ts", line: 1, text: "x" }],
			partial: true,
		});
	});
});
