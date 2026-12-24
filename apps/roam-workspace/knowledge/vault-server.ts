// The vaults on the server: the kind with its answers and writes, a vault's index live for the page, and every private
// folder for the sessions' workers. What an agent asks is answered from the notes outside the private folders alone.
//
// A write goes to the file and is taken into the index at once. One note's writes, as a vault's, go one after another; a
// new note is only made where nothing is. A folder in the vault that is a link leading out of it takes none.

import { createHash } from "node:crypto";
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	type FollowObserver,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	pathBelow,
	type Self,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOf, callerOfPrincipal, givesTo, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	type MachineHost,
	machineAnswer,
	placedLocation,
} from "@earendil-works/pi-roam/v1/server/environments";
import { ownWorker } from "../context/refs.ts";
import { messages } from "../messages.ts";
import { PrivateNotes, type VaultId, VaultKind, type VaultNow, VaultWatch } from "./contract.ts";
import { embeddingsUrl, ServerEmbedder } from "./embedder.ts";
import { MeaningStore } from "./meaning-store.ts";
import { dailyPath, dailySettings, dailyText, newNote, notePath } from "./note-text.ts";
import { below, type Sees } from "./vault-index.ts";
import { VaultStore } from "./vault-store.ts";
import { fullIn, type VaultAt, type Vaults, VaultsRegistry } from "./vaults.ts";

/** The most notes a graph shows: past it a picture says nothing. */
const GRAPH_MAX = 1_500;

/** The most a template or an appended note may hold. */
const FILE_MAX = 4 * 1024 * 1024;

/** Serves the vault kind, `VaultWatch` and `PrivateNotes`. */
export function serveKnowledge(host: FacetHost<PiRoamPrincipal>): void {
	serveVaultKind(host);
	host.serve(
		VaultWatch,
		({ vault }, _principal, _admitted, self) => {
			const kept = keptVault(self, vault);
			const vaults = self.registry(VaultsRegistry);
			const now = self.follow(vaults, async (running, observer: FollowObserver<VaultNow>, ctx) => {
				const at = kept.value;
				if (at === null || running.kind !== "live") return { value: READING, detach: () => {} };
				const watched = running.vaults.watch(vault, at, at.folders, (value) =>
					observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, ctx),
				);
				return { value: watched.now, detach: watched.stop };
			});
			return { now };
		},
		{ admit: admitReader },
	);
	host.serve(
		PrivateNotes,
		(_params, _principal, _admitted, self) => {
			const all = self.liveQuery(self.get(VaultStore, {}).vaults.all, {}, { first: 1_000 });
			return {
				vaults: self.derive([all], ([{ rows }]) =>
					rows.flatMap(({ machine, folder, folders }) =>
						folders.length === 0 ? [] : [{ machine, folder, folders }],
					),
				),
			};
		},
		{ admit: ownWorker },
	);
}

const READING: VaultNow = { kind: "reading" };

/** Lets in a person with Read on the vault there. */
function admitReader(
	{ workspace, vault }: { readonly workspace: WorkspaceId; readonly vault: VaultId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<{ by: "person" }>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(PEOPLE_ONLY);
	return self.derive([givesTo(self, workspace, caller)], ([given]) =>
		Object.hasOwn(given, vault) && given[vault]?.kind === VaultKind.name && given[vault].ticks.includes("read")
			? PERSON
			: NOT_READ,
	);
}

const PERSON: Admission<{ by: "person" }> = allow({ by: "person" });
const PEOPLE_ONLY: Admission<never> = deny("knowledge: a vault is watched by people");
const NOT_READ: Admission<never> = deny("knowledge: no vault to read here", messages.message("vaultNoAccess"));

type Kept = VaultAt & { readonly folders: readonly string[] };

/** What is kept of `vault`, live; `null` while there is none. */
function keptVault(
	self: Pick<Self<PiRoamPrincipal>, "get" | "liveQuery" | "derive">,
	vault: VaultId,
): Watchable<Kept | null> {
	const rows = self.liveQuery(self.get(VaultStore, {}).vaults.one, { vault }, { first: 1 });
	const models = self.liveQuery(self.get(MeaningStore, {}).model.one, { vault }, { first: 1 });
	return self.derive(
		[rows, models],
		([
			{
				rows: [row],
			},
			{
				rows: [named],
			},
		]) =>
			row === undefined
				? null
				: { ...row, embeddings: named === undefined ? null : { url: named.url, model: named.model } },
	);
}

function serveVaultKind(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, VaultKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const things = self.get(Things, {});
			const store = self.get(VaultStore, {});
			const models = self.get(MeaningStore, {});
			const kept = keptVault(self, thing);
			const running = self.registry(VaultsRegistry);
			const sees: Sees = caller.kind === "person" ? "all" : "public";
			const live = (): { readonly at: Kept; readonly vaults: Vaults } => {
				if (kept.value === null || running.value.kind !== "live")
					throw invalid("args", "knowledge: the vault isn't ready", {
						message: messages.message("vaultNotReady"),
					});
				return { at: kept.value, vaults: running.value.vaults };
			};
			const index = async () => {
				const { at, vaults } = live();
				return { at, open: await vaults.use(thing, at, at.folders) };
			};
			/** Writes into the vault, one write after another; `write` answers the note's path and its new text. */
			const writing = async (
				ctx: Context,
				write: (disk: Disk) => Promise<{ readonly path: string; readonly text: string | undefined }>,
			) => {
				const { at, vaults } = live();
				// An agent writes where its other tools do: on a machine it may work on.
				if (caller.kind === "agent")
					checkMachine(at.machine, caller, await machineAnswer(things, workspace, at.machine, caller, ctx));
				return inTurn(thing, async () => {
					const disk = new Disk(await vaults.reach(at, ctx), at, sees, ctx);
					const { path, text } = await write(disk);
					if (text !== undefined) {
						await disk.write(path, text);
						await (await vaults.use(thing, at, at.folders)).wrote(path);
					}
					return { path, full: fullIn(at.folder, path) };
				});
			};
			return {
				place: () =>
					self.derive([kept], ([row]) => (row === null ? null : { machine: row.machine, folder: row.folder })),
				privateFolders: () => self.derive([kept], ([row]) => (sees === "all" ? [...(row?.folders ?? [])] : [])),
				search: async ({ query, limit }) => {
					const { hits, total } = (await index()).open.index.search(query, limit, sees);
					return { hits: hits.map((hit) => ({ ...hit, tags: [...hit.tags] })), total };
				},
				embeddings: () => self.derive([kept], ([row]) => row?.embeddings ?? null),
				similar: async ({ query, limit }) => {
					const { index: notes, meaning } = (await index()).open;
					if (meaning === undefined) return null;
					const found = await meaning
						.search(query, limit, (path) => notes.has(path, sees))
						.catch((error: unknown) => {
							throw modelFailed(error);
						});
					return {
						hits: found.flatMap(({ path, line, quote }) => {
							const row = notes.row(path, sees);
							return row === undefined ? [] : [{ ...row, tags: [...row.tags], line, quote }];
						}),
						left: meaning.now.kind === "reading" ? meaning.now.left : 0,
					};
				},
				tags: async () => [...(await index()).open.index.tags(sees)],
				note: async ({ path }) => {
					const { at, open } = await index();
					const facts = open.index.facts(path, sees);
					if (facts === undefined) return null;
					return {
						path,
						full: fullIn(at.folder, path),
						name: facts.name,
						private: open.index.isPrivate(path),
						source: facts.source ?? null,
						tags: [...facts.tags],
						aliases: [...facts.aliases],
						headings: [...facts.headings],
						backlinks: [...open.index.backlinks(path, sees)],
						outgoing: [...open.index.outgoing(path, sees)],
					};
				},
				resolve: async ({ target, part, from }) => {
					const { at, open } = await index();
					const found = open.index.resolve(target, from, sees, part);
					return found === undefined ? null : { ...found, full: fullIn(at.folder, found.path) };
				},
				names: async () =>
					(await index()).open.index.names(sees).map((name) => ({ ...name, aliases: [...name.aliases] })),
				graph: async ({ around, steps }) => {
					const { notes, links, more } = (await index()).open.index.graph(around, steps, GRAPH_MAX, sees);
					return { notes: [...notes], links: [...links], more };
				},
				make: ({ note, today }, ctx) =>
					writing(ctx, async (disk) => {
						const { path, text } = newNote(note, today, hashOf);
						// A clip's or a decision's name is Pi's: another number when it is taken.
						return { path: note.kind === "note" ? await disk.fresh(path) : await disk.free(path), text };
					}),
				daily: ({ today, time }, ctx) =>
					writing(ctx, async (disk) => {
						const settings = dailySettings(await disk.text(".obsidian/daily-notes.json"));
						const path = dailyPath(settings, today);
						if (path === undefined || notePath(path) !== path)
							throw invalid("args", `knowledge: the daily notes' format ${settings.format} isn't one Pi knows`, {
								message: messages.message("dailyFormat", settings.format),
							});
						if (await disk.has(path)) return { path, text: undefined };
						const { template } = settings;
						const file = /\.md$/i.test(template) ? template : `${template}.md`;
						const filled = template === "" || notePath(file) !== file ? undefined : await disk.text(file);
						return { path, text: dailyText(filled ?? "", path, today, time) };
					}),
				append: ({ path, text }, ctx) =>
					writing(ctx, async (disk) => {
						const before = await disk.text(path);
						if (before === undefined) throw notThere(path);
						const lines = before.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text;
						const end = before === "" || before.endsWith("\n") ? "" : before.includes("\r\n") ? "\r\n" : "\n";
						return { path, text: `${before}${end}${lines.trimEnd()}\n` };
					}),
				setEmbeddings: async ({ embeddings }, ctx) => {
					const { at, vaults } = live();
					if (embeddings === null) {
						await models.clear({ vault: thing }, ctx);
						await vaults.use(thing, { ...at, embeddings: null }, at.folders);
						return null;
					}
					const url = embeddingsUrl(embeddings.url);
					if (url === undefined)
						throw invalid("args", `knowledge: ${embeddings.url} is no address on this device`, {
							message: messages.message("modelNotLocal"),
						});
					const named = { url, model: embeddings.model.trim() };
					await new ServerEmbedder(named)
						.embed(["a first try"], "query", ctx.abortSignal)
						.catch((error: unknown) => {
							throw modelFailed(error);
						});
					await models.setModel({ vault: thing, ...named }, ctx);
					await vaults.use(thing, { ...at, embeddings: named }, at.folders);
					return null;
				},
				setPrivate: async ({ folders }, ctx) => {
					const { at, vaults } = live();
					const disk = new Disk(await vaults.reach(at, ctx), at, "all", ctx);
					const placed = await privateFolders(disk, folders);
					await store.setPrivate({ vault: thing, folders: placed }, ctx);
					// The index of now, too: the row reaches the next question on its own way.
					(await vaults.use(thing, at, placed)).changed();
					return null;
				},
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			// Whoever reads the vault reads its notes: only one who may read the machine's files gives that.
			const caller = callerOf(by);
			const things = await ctx.get(Things, {});
			checkMachine(input.machine, caller, await machineAnswer(things, workspace, input.machine, caller, ctx));
			const place = await placedLocation(workspace, { machine: input.machine, folder: input.folder }, ctx);
			const folders = (input.private ?? []).map(inVault);
			await (await ctx.get(VaultStore, {})).put({ vault: thing, workspace, ...place, folders }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(VaultStore, {})).remove({ vault: thing }, ctx);
			await (await ctx.get(MeaningStore, {})).clear({ vault: thing }, ctx);
		},
	});
}

/** The writes of a vault, one after another over every caller's object of it. */
const TURNS = new Map<VaultId, Promise<unknown>>();

async function inTurn<T>(vault: VaultId, act: () => Promise<T>): Promise<T> {
	const mine = (TURNS.get(vault) ?? Promise.resolve()).then(act);
	const settled = mine.catch(() => {});
	TURNS.set(vault, settled);
	void settled.then(() => {
		if (TURNS.get(vault) === settled) TURNS.delete(vault);
	});
	return mine;
}

/** A vault's files as one call reaches them. */
class Disk {
	readonly #host: MachineHost;
	readonly #at: Kept;
	readonly #sees: Sees;
	readonly #context: Context;

	constructor(host: MachineHost, at: Kept, sees: Sees, context: Context) {
		this.#host = host;
		this.#at = at;
		this.#sees = sees;
		this.#context = context;
	}

	/** The text of the file at `path`; `undefined` when there is none to read. */
	async text(path: string): Promise<string | undefined> {
		if ((await this.real(path)) === undefined) return undefined;
		const opened = await this.#host.env.openBinaryReader(
			fullIn(this.#at.folder, path),
			{ noFollow: true },
			this.#context,
		);
		if (!opened.ok) return undefined;
		try {
			const info = await opened.value.info(this.#context);
			if (!info.ok || info.value.size > FILE_MAX) return undefined;
			const bytes = await opened.value.read(0, info.value.size, this.#context);
			return bytes.ok ? new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(bytes.value) : undefined;
		} finally {
			await opened.value.close(this.#context);
		}
	}

	async has(path: string): Promise<boolean> {
		const there = await this.#host.env.exists(fullIn(this.#at.folder, path), this.#context);
		if (!there.ok) throw there.error;
		return there.value;
	}

	/** The path of a new note asked for at `path`, refused when something is there. */
	async fresh(path: string): Promise<string> {
		const placed = notePath(path);
		if (placed === undefined)
			throw invalid("args", `knowledge: ${path} is no path for a note`, {
				message: messages.message("noteBadPath"),
			});
		if (await this.has(placed))
			throw invalid("args", `knowledge: ${placed} is there already`, {
				message: messages.message("noteThere", placed),
			});
		return placed;
	}

	/** `path`, or the first with a number that is free. */
	async free(path: string): Promise<string> {
		const stem = path.replace(/\.md$/, "");
		for (let n = 1; ; n++) {
			const tried = n === 1 ? path : `${stem} ${n}.md`;
			if (!(await this.has(tried))) return tried;
		}
	}

	/** Writes `text` at `path`, its folder made when it isn't there. */
	async write(path: string, text: string): Promise<void> {
		const slash = path.lastIndexOf("/");
		const folder = slash < 0 ? "" : path.slice(0, slash);
		await this.#inside(folder);
		if ((await this.has(path)) && (await this.real(path)) === undefined) throw notThere(path);
		if (folder !== "") {
			const made = await this.#host.env.createDir(
				fullIn(this.#at.folder, folder),
				{ recursive: true },
				this.#context,
			);
			if (!made.ok) throw made.error;
		}
		const wrote = await this.#host.env.writeFile(fullIn(this.#at.folder, path), text, this.#context);
		if (!wrote.ok) throw wrote.error;
	}

	/** Where `path` really is, from the vault; `undefined`: nowhere, out of it, or not for whoever asks. */
	async real(path: string): Promise<string | undefined> {
		if (this.#sees === "public" && below(path, this.#at.folders)) return undefined;
		const real = await this.#host.env.canonicalPath(fullIn(this.#at.folder, path), this.#context);
		const names = real.ok ? pathBelow(this.#at.folder, real.value) : undefined;
		if (names === undefined) return undefined;
		const found = names.join("/");
		return this.#sees === "public" && below(found, this.#at.folders) ? undefined : found;
	}

	/** Refuses to write in `folder` when it, or the folder on its way that exists, isn't this vault's. */
	async #inside(folder: string): Promise<void> {
		if (this.#sees === "public" && below(folder, this.#at.folders)) throw kept();
		for (let on = folder; on !== ""; on = on.slice(0, Math.max(0, on.lastIndexOf("/")))) {
			if (!(await this.has(on))) continue;
			if ((await this.real(on)) === undefined) throw kept();
			return;
		}
	}
}

/** The private folders asked for as `folders`, each one that is there in its own spelling and no link. */
async function privateFolders(disk: Disk, folders: readonly string[]): Promise<string[]> {
	const placed: string[] = [];
	for (const folder of folders.map(inVault)) {
		const real = (await disk.has(folder)) ? await disk.real(folder) : folder;
		if (real === undefined || real.toLowerCase() !== folder.toLowerCase())
			throw invalid("args", `knowledge: ${folder} is a link: name the folder it leads to`, {
				message: messages.message("privateLink", folder),
			});
		if (!placed.includes(real)) placed.push(real);
	}
	return placed;
}

/** A folder of the vault as it is kept: with `/`, none at its ends; refused when it climbs out. */
function inVault(folder: string): string {
	const names = folder
		.trim()
		.replaceAll("\\", "/")
		.split("/")
		.filter((name) => name !== "");
	if (names.length === 0 || names.some((name) => name === "." || name === ".."))
		throw invalid("args", `knowledge: ${folder} is no folder of the vault`, {
			message: messages.message("noteBadPath"),
		});
	return names.join("/");
}

/** What is wrong with the model, as `ServerEmbedder` says it. */
function modelFailed(error: unknown) {
	const details = error instanceof Error ? error.message : String(error);
	return invalid("args", `knowledge: ${details}`, { message: messages.message("modelFailed", details) });
}

function notThere(path: string) {
	return invalid("args", `knowledge: there is no note ${path}`, { message: messages.message("noteGone") });
}

/** The same words whether the folder is private or a link: neither says what is there. */
function kept() {
	return forbidden("knowledge: nothing can be written there", { message: messages.message("noteNotWritten") });
}

function hashOf(text: string): string {
	return createHash("sha256").update(text).digest("hex");
}
