// Keeps `vaultsNow` up to date for a session's workspace: the vaults of its project and those above it. While it is on the
// page their indexes stay in step with the files.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeldEach, useThings } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo } from "react";
import { type VaultId, VaultKind, VaultWatch } from "./contract.ts";
import { type PageVault, VAULT_READ, vaultsNow } from "./vaults-now.ts";

const WATCH_READ = ["now"] as const;

/** Watches `session`'s vaults; draws nothing (see the file's head). */
export function WatchVaults({ session }: { readonly session: SessionId }) {
	const things = useThings(session, { kind: VaultKind });
	const rows = things.kind === "ready" ? things.rows : undefined;
	const listed = useMemo(
		() =>
			rows
				?.filter((row) => row.letIn && row.available && !row.hidden)
				// The nearest first, and of this kind, as the list was asked.
				.map(({ thing, name }) => ({ vault: thing as VaultId, name }))
				.reverse(),
		[rows],
	);
	const params = useMemo(
		() => (listed ?? []).map(({ vault }) => ({ workspace: session, thing: vault })),
		[listed, session],
	);
	const watched = useMemo(() => (listed ?? []).map(({ vault }) => ({ workspace: session, vault })), [listed, session]);
	const holds = useHeldEach(VaultKind.contract, params, VAULT_READ);
	const watches = useHeldEach(VaultWatch, watched, WATCH_READ);
	const loading = listed === undefined || holds.some(({ kind }) => kind === "loading");
	useEffect(() => {
		if (loading) return;
		vaultsNow.set(
			listed.flatMap(({ vault, name }, at): PageVault[] => {
				const hold = holds[at];
				const watch = watches[at];
				if (hold?.kind !== "ready") return [];
				const { data, can } = hold.held;
				if (data.place === null || can.read === undefined) return [];
				const now = watch?.kind === "ready" ? watch.held.data.now : undefined;
				return [
					{
						...data.place,
						vault,
						name,
						privateFolders: data.privateFolders,
						embeddings: data.embeddings,
						now,
						read: can.read,
						write: can.write,
					},
				];
			}),
		);
	}, [loading, listed, holds, watches]);
	useEffect(() => () => vaultsNow.set(undefined), []);
	return null;
}
