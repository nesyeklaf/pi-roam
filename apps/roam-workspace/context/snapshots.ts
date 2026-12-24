// The snapshots' store on the server: a session's rows, the oldest dropped past `SNAPSHOTS_MAX`, all gone with the session.

import {
	arr,
	EpochMs,
	eq,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { workspacePlugin } from "../plugin.ts";
import { wordsIn } from "../search/file-text.ts";
import { ownWorker, SNAPSHOTS_MAX, Snapshot, SnapshotHit, SnapshotId, SnapshotQuery, Snapshots } from "./refs.ts";

/** Every session's snapshots. An id is made in the order of time, so a session's first row is its oldest. */
const Rows = workspacePlugin.table("snapshots", {
	version: 1,
	// Bounded where they are written (`Snapshot`): a column takes no bounds.
	columns: { session: SessionId, id: str(), uri: str(), taken: EpochMs, hash: str(), text: str() },
	key: ["session", "id"],
});

/** The one owner of the rows, for the session's worker (`Snapshots`) and the session's end. */
export const SnapshotStore = workspacePlugin.local("snapshot-store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ session: SessionId, snapshot: Snapshot }), SnapshotId),
		get: method(obj({ session: SessionId, id: SnapshotId }), union([Snapshot, nul()])),
		search: method(obj({ session: SessionId, asked: SnapshotQuery }), arr(SnapshotHit)),
		clear: method(obj({ session: SessionId })),
	},
});

/** Serves the store and each worker's view of its own session's rows. */
export function serveSnapshots(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SnapshotStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			put: ({ session, snapshot }, ctx) =>
				self.tx(async (tx) => {
					const id = uuidv7();
					tx.put(rows, { session, id, ...snapshot });
					const old: string[] = [];
					const oldestFirst = query(Rows)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.id, "asc");
					for await (const row of tx.rows(rows, oldestFirst)) old.push(row.id);
					for (const gone of old.slice(0, Math.max(0, old.length - SNAPSHOTS_MAX)))
						tx.delete(rows, { session, id: gone });
					return id;
				}, ctx),
			get: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session, id });
					return row === undefined ? null : { uri: row.uri, taken: row.taken, hash: row.hash, text: row.text };
				}, ctx),
			search: ({ session, asked: { query: text, limit } }, ctx) =>
				self.tx(async (tx) => {
					const words = wordsIn(text).map((word) => word.toLowerCase());
					const found: { id: string; uri: string; quote: string }[] = [];
					const newestFirst = query(Rows)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.id, "desc");
					for await (const row of tx.rows(rows, newestFirst)) {
						if (found.length >= limit) break;
						const line = row.text.split("\n").find((each) => {
							const own = each.toLowerCase();
							return words.every((word) => own.includes(word));
						});
						if (line !== undefined) found.push({ id: row.id, uri: row.uri, quote: line.trim().slice(0, 240) });
					}
					return found;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
	host.serve(
		Snapshots,
		(_params, _principal, { session }, self) => {
			const store = self.get(SnapshotStore, {});
			return {
				put: (snapshot, ctx) => store.put({ session, snapshot }, ctx),
				get: ({ id }, ctx) => store.get({ session, id }, ctx),
				search: (asked, ctx) => store.search({ session, asked }, ctx),
			};
		},
		{ admit: ownWorker },
	);
}
