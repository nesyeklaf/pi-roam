// What Pi keeps of a vault: where its folder is and which folders in it the agents never see.

import {
	arr,
	eq,
	type FacetHost,
	FolderColumn,
	FolderPath,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { workspacePlugin } from "../plugin.ts";
import { VaultId } from "./contract.ts";

const ROW = { vault: VaultId, workspace: WorkspaceId, machine: MachineId, folder: FolderPath, folders: arr(str()) };

/** A vault as it is kept; `workspace`: the place it was added to, whose machines reach it. */
export const KeptVault = obj(ROW);

const Vaults = workspacePlugin.table("vaults", {
	version: 1,
	columns: {
		vault: str<VaultId>(),
		workspace: WorkspaceId,
		machine: str<MachineId>(),
		folder: FolderColumn,
		folders: json(arr(str()), { version: 1 }),
	},
	key: ["vault"],
});

/** The one owner of the rows. */
export const VaultStore = workspacePlugin.local("vault-store", {
	version: 1,
	params: {},
	members: {
		vaults: queries(KeptVault, { one: obj({ vault: VaultId }), all: obj({}) }),
		put: method(KeptVault),
		setPrivate: method(obj({ vault: VaultId, folders: arr(str()) })),
		remove: method(obj({ vault: VaultId })),
	},
});

/** Serves the store. */
export function serveVaultStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VaultStore, (_params, self) => {
		const rows = self.table(Vaults);
		return {
			vaults: self.queries(
				rows,
				{
					map: ({ vault, workspace, machine, folder, folders }) => ({
						vault,
						workspace,
						machine,
						folder,
						folders,
					}),
				},
				{
					one: ({ vault }: { vault: VaultId }) => query(Vaults).where((row) => eq(row.vault, vault)),
					all: (_args: Record<never, never>) => query(Vaults),
				},
			),
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
			setPrivate: ({ vault, folders }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { vault });
					if (row !== undefined) tx.put(rows, { ...row, folders });
					return null;
				}, ctx),
			remove: ({ vault }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { vault });
					return null;
				}, ctx),
		};
	});
}
