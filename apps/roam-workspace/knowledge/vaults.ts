// The vaults' indexes on this server, one per vault in use: built from the files at the first question, kept in step by the
// machine's watcher, and dropped once nobody asked for a while. Held for the plugin's life (`VaultsRegistry`).

import {
	appendedPath,
	BACKGROUND_CONTEXT,
	type ComposeContext,
	type Context,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	pathBelow,
	type RegistryTable,
	reportError,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import type { VaultId, VaultNow, VaultPlace } from "./contract.ts";
import { type Embeddings, ServerEmbedder } from "./embedder.ts";
import { Meaning, type VectorCache } from "./meaning.ts";
import { MeaningStore } from "./meaning-store.ts";
import { VaultIndex } from "./vault-index.ts";

/** How long an index stays after the last question, nobody watching it. */
const IDLE_MS = 10 * 60_000;

/** How long changes gather before they are read. */
const SETTLE_MS = 100;

/** The largest note read; a larger file is one links lead to, no more. */
const READ_MAX = 1024 * 1024;

/** How many files of a vault are looked at. */
const FILES_MAX = 50_000;

/** How many files are read at once. */
const AT_ONCE = 16;

/** Where a vault is: its folder, the workspace whose machines reach it, and the model of its notes' meaning. */
export type VaultAt = VaultPlace & {
	readonly workspace: WorkspaceId;
	readonly embeddings: Embeddings | null;
};

/** The vaults as the plugin's objects reach them: there, or restarting (a reload). */
export type VaultsNow = { readonly kind: "live"; readonly vaults: Vaults } | { readonly kind: "restarting" };

const RESTARTING: VaultsNow = { kind: "restarting" };

/** The vaults' one contribution. */
export const VaultsRegistry = workspacePlugin.registry<VaultsNow, VaultsNow>("vaults", { version: 1 });

/** The vaults' object: it holds them for its life. */
const VaultsObject = workspacePlugin.local("vaults-host", { version: 1, params: {}, members: {} });

/** Serves the vaults, held for the plugin's life. */
export function serveVaults(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VaultsRegistry, {
		compose: (table: RegistryTable<VaultsNow>, _: ComposeContext) => [...table][0]?.value ?? RESTARTING,
	});
	host.serve(VaultsObject, (_params, self) => {
		const things = self.get(Things, {});
		const connections = self.registry(MachineConnections);
		const store = self.get(MeaningStore, {});
		const published = self.writable<VaultsNow>(RESTARTING);
		const vaults = new Vaults(
			async ({ workspace, machine }, context) => {
				const host = await reachMachine(things, connections.value, workspace, machine, context);
				if (host === undefined)
					throw invalid("args", "knowledge: the vault's machine isn't there", {
						message: messages.message("vaultNoMachine"),
					});
				return host;
			},
			(vault) => ({
				all: () => store.vectors({ vault }, BACKGROUND_CONTEXT),
				put: async (rows) => void (await store.put({ vault, rows: [...rows] }, BACKGROUND_CONTEXT)),
				drop: async (hashes) => void (await store.drop({ vault, hashes: [...hashes] }, BACKGROUND_CONTEXT)),
			}),
		);
		self.contribute(VaultsRegistry, published);
		self.onLive(async (ctx) => {
			published.set({ kind: "live", vaults });
			await untilAborted(ctx);
		});
		self.open(
			async () => vaults,
			(opened) => opened.stop(),
		);
		return {};
	});
	contribute(host, workspacePlugin.id("vaults-held"), (self) => void self.get(VaultsObject, {}));
}

/** The vaults in use (see the file's head). */
export class Vaults {
	readonly #open = new Map<VaultId, OpenVault>();
	readonly #watchers = new Map<VaultId, Set<(now: VaultNow) => void>>();
	#revision = 0;
	readonly #reach: (at: VaultAt, context: Context) => Promise<MachineHost>;
	readonly #vectors: (vault: VaultId) => VectorCache;

	constructor(
		reach: (at: VaultAt, context: Context) => Promise<MachineHost>,
		vectors: (vault: VaultId) => VectorCache,
	) {
		this.#reach = reach;
		this.#vectors = vectors;
	}

	/** Vault `vault` at `at`, its files read. */
	async use(vault: VaultId, at: VaultAt, folders: readonly string[]): Promise<OpenVault> {
		const open = this.#at(vault, at, folders);
		this.#touch(vault);
		await open.ready;
		return open;
	}

	/** Follows how the index of `vault` does, also one started again after a failure; it stays while somebody does. */
	watch(vault: VaultId, at: VaultAt, folders: readonly string[], tell: (now: VaultNow) => void): Watched {
		const watchers = this.#watchers.get(vault) ?? new Set();
		this.#watchers.set(vault, watchers.add(tell));
		const { now } = this.#at(vault, at, folders);
		this.#touch(vault);
		return {
			now,
			stop: () => {
				watchers.delete(tell);
				if (watchers.size === 0 && this.#watchers.get(vault) === watchers) this.#watchers.delete(vault);
				this.#touch(vault);
			},
		};
	}

	/** Drops the index of `vault`: its folder changed, or it is gone. */
	async drop(vault: VaultId): Promise<void> {
		const open = this.#open.get(vault);
		this.#open.delete(vault);
		await open?.stop();
	}

	/** Reaches the machine of a vault, for a write. */
	reach(at: VaultAt, context: Context): Promise<MachineHost> {
		return this.#reach(at, context);
	}

	async stop(): Promise<void> {
		await Promise.all([...this.#open.keys()].map((vault) => this.drop(vault)));
	}

	/** Starts an unwatched index's time to its end anew. */
	#touch(vault: VaultId): void {
		this.#open.get(vault)?.touch(this.#watchers.has(vault));
	}

	#at(vault: VaultId, at: VaultAt, folders: readonly string[]): OpenVault {
		const there = this.#open.get(vault);
		if (there !== undefined && there.now.kind !== "failed") {
			there.index.setPrivate(folders);
			there.setModel(at.embeddings);
			return there;
		}
		void there?.stop();
		const open = new OpenVault(at, () => this.#reach(at, BACKGROUND_CONTEXT), {
			vectors: () => this.#vectors(vault),
			revision: () => ++this.#revision,
			told: (now) => {
				if (this.#open.get(vault) === open) for (const tell of this.#watchers.get(vault) ?? []) tell(now);
			},
			left: () => {
				if (this.#open.get(vault) === open) void this.drop(vault);
			},
		});
		open.index.setPrivate(folders);
		this.#open.set(vault, open);
		return open;
	}
}

/** A vault being watched: how it does at first, and what stops the watch. */
export type Watched = { readonly now: VaultNow; readonly stop: () => void };

/** What an index tells the vaults: how it does, and that nobody asked for a while; and the number of its next change. */
type Around = {
	readonly vectors: () => VectorCache;
	readonly revision: () => number;
	readonly told: (now: VaultNow) => void;
	readonly left: () => void;
};

/** One vault's index, in step with its folder. */
class OpenVault {
	readonly index = new VaultIndex();
	/** Settles once every file was read; rejects when the folder can't be. */
	readonly ready: Promise<void>;
	now: VaultNow = { kind: "reading" };
	readonly #folder: string;
	readonly #around: Around;
	#model: Embeddings | null;
	#meaning: Meaning | undefined;
	#revision = 0;
	#changed = new Set<string>();
	#settle: ReturnType<typeof setTimeout> | undefined;
	#idle: ReturnType<typeof setTimeout> | undefined;
	#work: Promise<void>;
	#host: MachineHost | undefined;
	#unwatch: (() => Promise<void>) | undefined;
	#more = false;
	#stopped = false;

	constructor({ folder, embeddings }: VaultAt, reach: () => Promise<MachineHost>, around: Around) {
		this.#folder = folder;
		this.#around = around;
		this.#model = embeddings;
		this.ready = this.#start(reach).catch((error: unknown) => {
			this.#fail(error);
			throw error;
		});
		this.#work = this.ready.catch(() => {});
	}

	/** Puts off the end by another while; it has none while somebody watches. */
	touch(watched: boolean): void {
		clearTimeout(this.#idle);
		if (!watched && !this.#stopped) this.#idle = setTimeout(this.#around.left, IDLE_MS).unref();
	}

	/** The meaning of the notes, while a model is named. */
	get meaning(): Meaning | undefined {
		return this.#meaning;
	}

	/** Reads the notes' meaning with another model, or with none. */
	setModel(model: Embeddings | null): void {
		const [now, next] = [this.#model, model];
		if (now === next || (now !== null && next !== null && now.url === next.url && now.model === next.model)) return;
		this.#model = model;
		this.#meaning?.stop();
		this.#meaning = undefined;
		if (this.now.kind !== "ready") return;
		this.#mean();
		this.#say();
	}

	/** Tells whoever watches that answers changed though no file did: which notes are private. */
	changed(): void {
		if (this.now.kind === "ready") this.#told();
	}

	/** Takes in what is at `path` now, after Pi wrote it: the watcher tells later. */
	async wrote(path: string): Promise<void> {
		this.#changed.add(path);
		await this.#take();
	}

	async stop(): Promise<void> {
		this.#stopped = true;
		clearTimeout(this.#settle);
		clearTimeout(this.#idle);
		this.#meaning?.stop();
		await this.#unwatch?.();
	}

	async #start(reach: () => Promise<MachineHost>): Promise<void> {
		const host = await reach();
		this.#host = host;
		// Before the first read, so no change is missed.
		const watcher = await host.env.watch(
			[{ path: this.#folder, recursive: true, exclude: { hidden: true, names: ["node_modules"] } }],
			(change) => {
				switch (change.kind) {
					case "paths":
						for (const path of change.paths) {
							const names = pathBelow(this.#folder, path);
							if (names !== undefined) this.#changed.add(names.join("/"));
						}
						break;
					case "overflow":
						this.#changed.add("");
						break;
					case "failed":
						return this.#fail(change.error);
				}
				this.#settle ??= setTimeout(() => {
					this.#settle = undefined;
					this.#take().catch((error: unknown) => this.#fail(error));
				}, SETTLE_MS);
			},
			BACKGROUND_CONTEXT,
		);
		if (!watcher.ok) throw watcher.error;
		this.#unwatch = () => watcher.value.stop(BACKGROUND_CONTEXT);
		if (this.#stopped) return this.#unwatch();
		await this.#read(await this.#listed(""));
		this.#told();
	}

	/** Reads what changed since the last time, one round after another. */
	#take(): Promise<void> {
		this.#work = this.#work.then(async () => {
			const changed = [...this.#changed];
			this.#changed = new Set();
			if (this.#stopped || changed.length === 0) return;
			const files = new Set<string>();
			for (const path of changed) {
				const kind = path === "" ? "directory" : await this.#kindOf(path);
				if (kind === "file") files.add(path);
				if (kind !== "file") {
					const there = kind === "directory" ? new Set(await this.#listed(path)) : new Set<string>();
					for (const known of this.index.paths())
						if ((path === "" || known === path || known.startsWith(`${path}/`)) && !there.has(known))
							this.index.delete(known);
					for (const file of there) files.add(file);
				}
			}
			await this.#read([...files]);
			this.#told();
		});
		return this.#work;
	}

	/** The files below `folder` (from the vault), hidden ones left out. */
	async #listed(folder: string): Promise<readonly string[]> {
		const { env } = this.#host!;
		const at = this.#full(folder);
		const listed = await env.listFiles?.(
			at,
			{ hidden: false, gitignore: false, exclude: ["node_modules"], maxEntries: FILES_MAX },
			BACKGROUND_CONTEXT,
		);
		if (listed === undefined) throw new Error("knowledge: the machine can't list a folder");
		if (!listed.ok) throw listed.error;
		if (folder === "") this.#more = listed.value.truncated;
		return listed.value.entries
			.filter(({ kind }) => kind === "file")
			.map(({ path }) => (folder === "" ? path : `${folder}/${path}`));
	}

	async #kindOf(path: string): Promise<"file" | "directory" | "gone"> {
		if (path.split("/").some((name) => name.startsWith("."))) return "gone";
		const info = await this.#host!.env.fileInfo(this.#full(path), BACKGROUND_CONTEXT);
		return !info.ok || info.value.kind === "symlink" ? "gone" : info.value.kind;
	}

	async #read(paths: readonly string[]): Promise<void> {
		const left = [...paths];
		const reader = async () => {
			for (let path = left.pop(); path !== undefined && !this.#stopped; path = left.pop())
				await this.#takeFile(path);
		};
		await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, reader));
	}

	async #takeFile(path: string): Promise<void> {
		if (!/\.md$/i.test(path)) return this.index.putFile(path);
		const { env } = this.#host!;
		const opened = await env.openBinaryReader(this.#full(path), { noFollow: true }, BACKGROUND_CONTEXT);
		if (!opened.ok) return this.index.delete(path);
		try {
			const info = await opened.value.info(BACKGROUND_CONTEXT);
			if (!info.ok) return this.index.delete(path);
			if (info.value.size > READ_MAX) return this.index.putFile(path);
			const bytes = await opened.value.read(0, info.value.size, BACKGROUND_CONTEXT);
			if (bytes.ok) this.index.put(path, TEXT.decode(bytes.value), info.value.mtimeMs);
		} finally {
			await opened.value.close(BACKGROUND_CONTEXT);
		}
	}

	#full(path: string): string {
		return path === "" ? this.#folder : fullIn(this.#folder, path);
	}

	#told(): void {
		if (this.#stopped) return;
		this.#revision = this.#around.revision();
		this.#mean();
		this.#say();
	}

	/** Has the model read what changed, in the background. */
	#mean(): void {
		if (this.#model === null) return;
		// How far the model is moves no revision: the answers by words stay the same.
		this.#meaning ??= new Meaning(new ServerEmbedder(this.#model), this.#around.vectors(), () => this.#say());
		this.#meaning.sync(this.index.texts());
	}

	#say(): void {
		if (this.#stopped) return;
		this.now = {
			kind: "ready",
			revision: this.#revision,
			...this.index.count("all"),
			more: this.#more,
			meaning: this.#meaning?.now ?? { kind: "off" },
		};
		this.#around.told(this.now);
	}

	#fail(error: unknown): void {
		if (this.#stopped) return;
		// A folder that is gone, or a drive that isn't there, is no fault of the program's: the page says it.
		if (!(error instanceof Error && error.name === "FileError"))
			reportError("knowledge: a vault can't be read", error);
		this.now = { kind: "failed", details: error instanceof Error ? error.message : String(error) };
		this.#around.told(this.now);
	}
}

export type { OpenVault };

const TEXT = new TextDecoder("utf-8", { ignoreBOM: true });

/** The full path of `path` (from the vault, with `/`) in folder `folder`. */
export function fullIn(folder: string, path: string): string {
	const full = appendedPath(folder, path);
	if (full === undefined) throw new Error(`knowledge: ${folder} is no full path`);
	return full;
}
