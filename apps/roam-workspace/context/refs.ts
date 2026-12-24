// The context's data for every host: the mention a reference travels as, the workspace's state sent with a message, and
// the store of snapshots. Data only.

import {
	allow,
	arr,
	constant,
	deny,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { workspacePlugin } from "../plugin.ts";
import { URI_MAX } from "./uri.ts";

/**
 * How a reference goes with a message. `live`: its address and size, read by the agent when it needs it, as it is then.
 * `snapshot`: what it holds as the message is sent, kept unchanged under an address of its own.
 */
export const RefMode = oneOf("live", "snapshot");

/** How a reference goes with a message (see `RefMode`). */
export type RefMode = Static<typeof RefMode>;

/**
 * What a reference's mention names: its address, how it goes, and where its relative path starts (`at`: where the
 * conversation worked as it was attached; left out: where it works now).
 */
export const RefSubject = obj({ uri: str({ min: 1, max: URI_MAX }), as: RefMode, at: opt(Location) });

/** What a reference's mention names (see `RefSubject`). */
export type RefSubject = Static<typeof RefSubject>;

/** The mention a reference travels as. */
export const RefMention = defineMentionType(workspacePlugin.id("ref"), RefSubject);

/** The mention a note picked in the `@` list travels as: a reference to its file, listed in the notes' own group. */
export const NoteMention = defineMentionType(workspacePlugin.id("note"), RefSubject);

/** The longest state text: metadata, never content. */
export const STATE_MAX = 2_000;

/** What the workspace shows as a message is sent, as the person saw it in the context bar (`context/state.ts`). */
export const StateSubject = obj({ text: str({ min: 1, max: STATE_MAX }) });

/** The mention the workspace's state travels as. */
export const StateMention = defineMentionType(workspacePlugin.id("state"), StateSubject);

/** The longest text a snapshot keeps, in characters. */
export const SNAPSHOT_MAX = 256 * 1024;

/** What a snapshot keeps: where it was read, when, its text and that text's hash (SHA-256, hex). */
export const Snapshot = obj({
	uri: str({ min: 1, max: URI_MAX }),
	taken: EpochMs,
	hash: str({ min: 64, max: 64 }),
	text: str({ max: SNAPSHOT_MAX }),
});

/** What a snapshot keeps (see `Snapshot`). */
export type Snapshot = Static<typeof Snapshot>;

/** A snapshot's id: its address's last part. */
export const SnapshotId = str({ min: 36, max: 36 });

/** How many snapshots a session keeps: past it the oldest go. */
export const SNAPSHOTS_MAX = 100;

/** A search of the snapshots. */
export const SnapshotQuery = obj({ query: str({ min: 1, max: 500 }), limit: int({ min: 1, max: 50 }) });

/** A snapshot found: what it was taken of, and the line. */
export const SnapshotHit = obj({ id: SnapshotId, uri: str(), quote: str() });

/** A session's snapshots, written and read by its own worker: a message's expansion takes them, the agent's tool reads them. */
export const Snapshots = workspacePlugin.remote("snapshots", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		put: method(Snapshot, SnapshotId),
		get: method(obj({ id: SnapshotId }), union([Snapshot, nul()])),
		/** The snapshots with a line holding every word of `query`, the newest first. */
		search: method(SnapshotQuery, arr(SnapshotHit)),
	},
});

/** Admits a session's worker to its own session's snapshots. */
export function ownWorker(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("workspace: a session's worker only"),
	);
}

/** How many lines the agent's tool answers at most. */
export const LINES_MAX = 2_000;

/** How many lines a call asks for. */
export const LineCount = int({ min: 1, max: LINES_MAX });
