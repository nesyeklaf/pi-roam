// What Pi keeps for finding notes by meaning: which model a vault's owner named, and the vectors it made, so a restart
// doesn't ask it for every note again. The vectors are this device's alone, and go with the vault or its model.

import {
	arr,
	eq,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { workspacePlugin } from "../plugin.ts";
import { VaultId } from "./contract.ts";

const Models = workspacePlugin.table("vault-models", {
	version: 1,
	columns: { vault: str<VaultId>(), url: str(), model: str() },
	key: ["vault"],
});

const Vectors = workspacePlugin.table("vault-vectors", {
	version: 1,
	columns: { vault: str<VaultId>(), hash: str(), vector: str() },
	key: ["vault", "hash"],
});

const OF_VAULT = obj({ vault: VaultId });
const Rows = arr(obj({ hash: str(), vector: str() }));

/** The one owner of the rows. */
export const MeaningStore = workspacePlugin.local("meaning-store", {
	version: 1,
	params: {},
	members: {
		model: queries(obj({ vault: VaultId, url: str(), model: str() }), { one: OF_VAULT }),
		/** Names a vault's model; its vectors so far go when it is another one. */
		setModel: method(obj({ vault: VaultId, url: str(), model: str() })),
		/** Forgets a vault's model and its vectors. */
		clear: method(OF_VAULT),
		vectors: method(OF_VAULT, Rows),
		put: method(obj({ vault: VaultId, rows: Rows })),
		drop: method(obj({ vault: VaultId, hashes: arr(str()) })),
	},
});

/** Serves the store. */
export function serveMeaningStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MeaningStore, (_params, self) => {
		const models = self.table(Models);
		const vectors = self.table(Vectors);
		return {
			model: self.queries(
				models,
				{ map: ({ vault, url, model }) => ({ vault, url, model }) },
				{ one: ({ vault }: { vault: VaultId }) => query(Models).where((row) => eq(row.vault, vault)) },
			),
			setModel: ({ vault, url, model }, ctx) =>
				self.tx(async (tx) => {
					const before = await tx.get(models, { vault });
					if (before?.url !== url || before.model !== model)
						tx.deleteWhere(vectors, (row) => eq(row.vault, vault));
					tx.put(models, { vault, url, model });
					return null;
				}, ctx),
			clear: ({ vault }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(vectors, (row) => eq(row.vault, vault));
					tx.delete(models, { vault });
					return null;
				}, ctx),
			vectors: ({ vault }, ctx) =>
				self.tx(async (tx) => {
					const found: { hash: string; vector: string }[] = [];
					const own = query(Vectors).where((row) => eq(row.vault, vault));
					for await (const { hash, vector } of tx.rows(vectors, own)) found.push({ hash, vector });
					return found;
				}, ctx),
			put: ({ vault, rows }, ctx) =>
				self.tx(async (tx) => {
					// Written after the model was taken away: nobody would ever drop them.
					if ((await tx.get(models, { vault })) === undefined) return null;
					for (const row of rows) tx.put(vectors, { vault, ...row });
					return null;
				}, ctx),
			drop: ({ vault, hashes }, ctx) =>
				self.tx(async (tx) => {
					for (const hash of hashes) tx.delete(vectors, { vault, hash });
					return null;
				}, ctx),
		};
	});
}
