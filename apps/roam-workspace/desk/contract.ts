// The desk: what the page showing a session's workspace has open, told to the session's worker, and what the agents ask that
// page to bring in sight. Nothing is kept: with no page open nobody sees the workspace, and the agents are told so.

import {
	bool,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { STATE_MAX } from "../context/refs.ts";
import { URI_MAX } from "../context/uri.ts";
import { PRESETS } from "../contract.ts";
import { workspacePlugin } from "../plugin.ts";

/** The workspace's views an agent names; what is open in one it names by its address. */
export const VIEWS = ["files", "editor", "terminals", "browser", "notes", "changes"] as const;

/** The longest selection answered, in characters. */
export const SELECTED_MAX = 100_000;

/** What an agent asks the page for. `focus`: the person's focus too, unless they are typing. */
export const DeskAct = union([
	/** What `uri` names, its relative path at `at`. */
	obj({ do: lit("open"), uri: str({ min: 1, max: URI_MAX }), at: opt(Location), focus: bool() }),
	obj({ do: lit("view"), view: oneOf(...VIEWS), focus: bool() }),
	/** A built-in layout; what is open stays open in it. */
	obj({ do: lit("layout"), layout: oneOf(...PRESETS) }),
	/** The text selected in the editor, unsaved edits included. */
	obj({ do: lit("selection") }),
]);

/** What an agent asks the page for (see `DeskAct`). */
export type DeskAct = Static<typeof DeskAct>;

/** The page's answer. */
export const DeskAnswer = union([
	/** Done; `focused`: the person's focus went along. */
	obj({ kind: lit("done"), focused: bool() }),
	obj({ kind: lit("selection"), uri: str({ max: URI_MAX }), text: str({ max: SELECTED_MAX }), unsaved: bool() }),
	obj({ kind: lit("refused"), why: str({ max: 400 }) }),
]);

/** The page's answer (see `DeskAnswer`). */
export type DeskAnswer = Static<typeof DeskAnswer>;

/** One page's id, made as it opens, and one ask's. */
export const DeskId = str({ min: 1, max: 64 });

/** What a page shows: the state's text, or `null` when the person keeps it to themselves in the context bar. */
export const DeskText = union([str({ max: STATE_MAX }), nul()]);

/** A page and what it shows. */
export const DeskTold = obj({ page: DeskId, text: DeskText });

/** An ask for page `page`, answered under `call`. */
export const DeskAsked = obj({ page: DeskId, call: DeskId, act: DeskAct });

/** An answer to `call`. */
export const DeskDid = obj({ call: DeskId, answer: DeskAnswer });

/** The desk as the session's pages hold it: a page of somebody who may send tells and answers. */
export const Desk = workspacePlugin.remote("desk", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	events: { asked: DeskAsked },
	methods: {
		/** The page as it is now; the last one to tell is the one asked. */
		tell: method(DeskTold),
		leave: method(obj({ page: DeskId })),
		did: method(DeskDid),
	},
	ticks: { read: { gives: ["asked"] }, send: { gives: ["tell", "leave", "did"] } },
});
