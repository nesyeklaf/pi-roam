// What the page knows of the vaults the session shown has, kept while it lives, so the editor, the notes and the context
// ask one place whether a file is a note, whose, and whether the agents may see it. Written by `watch-vaults.tsx` alone.

import { appendedPath, pathBelow, type Static } from "@earendil-works/pi-roam/v1";
import type { Held } from "@earendil-works/pi-roam/v1/web";
import type { FileAt } from "../editor/open-files.ts";
import type { Embeddings, VaultId, VaultKind, VaultNow, VaultPlace } from "./contract.ts";
import { below } from "./vault-index.ts";

/** What the page reads of a vault. */
export const VAULT_READ = ["place", "privateFolders", "embeddings"] as const;

/** A vault as the page holds it. */
export type HeldVault = Held<typeof VaultKind.contract, typeof VAULT_READ>;

/** A vault of the session shown, the nearest first in a list of them. */
export type PageVault = VaultPlace & {
	readonly vault: VaultId;
	readonly name: string;
	readonly privateFolders: readonly string[];
	readonly embeddings: Static<typeof Embeddings> | null;
	/** How its index does; `undefined` while nothing is known. */
	readonly now: VaultNow | undefined;
	readonly read: NonNullable<HeldVault["can"]["read"]>;
	/** For a person who may write in it. */
	readonly write: HeldVault["can"]["write"];
};

/** A note: its vault, and its path in it. */
export type NoteOf = { readonly vault: PageVault; readonly path: string };

class VaultsNow {
	#now: readonly PageVault[] | undefined;
	readonly #listeners = new Set<() => void>();

	/** Calls `listener` at each change, until the answer is called. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** The vaults of the session shown; `undefined` while they load. */
	readonly all = (): readonly PageVault[] | undefined => this.#now;

	set(vaults: readonly PageVault[] | undefined): void {
		this.#now = vaults;
		for (const listener of this.#listeners) listener();
	}
}

/** The page's vaults. */
export const vaultsNow = new VaultsNow();

/** The note `file` is in one of `vaults`; the innermost when one vault holds another. */
export function noteOf(vaults: readonly PageVault[] | undefined, { machine, path }: FileAt): NoteOf | undefined {
	return (vaults ?? [])
		.flatMap((vault): NoteOf[] => {
			const names = vault.machine === machine ? pathBelow(vault.folder, path) : undefined;
			return names === undefined || names.length === 0 ? [] : [{ vault, path: names.join("/") }];
		})
		.sort((a, b) => a.path.length - b.path.length)[0];
}

/** Whether the agents are kept from `file`: any vault says so. */
export function isPrivateNote(vaults: readonly PageVault[] | undefined, { machine, path }: FileAt): boolean {
	return (vaults ?? []).some((vault) => {
		const names = vault.machine === machine ? pathBelow(vault.folder, path) : undefined;
		return names !== undefined && below(names.join("/"), vault.privateFolders);
	});
}

/** The file of the note at `path` in `vault`. */
export function fileOfNote({ machine, folder }: PageVault, path: string): FileAt {
	return { machine, path: appendedPath(folder, path) ?? path };
}

/** The number that moves with every change of the notes; `0` while they are read. */
export function revisionOf(vault: PageVault | undefined): number {
	return vault?.now?.kind === "ready" ? vault.now.revision : 0;
}
