// The knowledge contract: a vault, a folder of Markdown notes as Obsidian keeps one, as a thing of a place, and its index
// live for the page. A vault at Global is everyone's below, one in a project the project's. The files are the notes:
// Pi keeps nothing of them but where the folder is and which folders in it the agents never see. Data only.

import {
	admin,
	arr,
	bool,
	editor,
	FolderPath,
	type IdOf,
	int,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	TypedPath,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";

/** The longest note text one call takes. */
export const NOTE_MAX = 1024 * 1024;

/** A path in a vault: from its folder, with `/`; whether a note may be there the server checks (`notePath`). */
export const InVault = str({ min: 1, max: 1_000 });

/** A folder of notes on a machine. */
export const VaultPlace = obj({ machine: MachineId, folder: FolderPath });

/** A folder of notes on a machine (see `VaultPlace`). */
export type VaultPlace = Static<typeof VaultPlace>;

const NAMED = { path: str(), name: str(), private: bool() };

/** A note a search found; `source`: where its text was taken from (a clip of a web page), `null` for one's own. */
export const FoundNote = obj({
	...NAMED,
	tags: arr(str()),
	changed: num(),
	source: union([str(), nul()]),
	line: union([int(), nul()]),
	quote: str(),
});

/** What a note says of itself, who links to it and where its own links lead. */
export const NoteView = obj({
	...NAMED,
	/** The file's full path on the vault's machine. */
	full: str(),
	source: union([str(), nul()]),
	tags: arr(str()),
	aliases: arr(str()),
	headings: arr(obj({ level: int(), text: str(), line: int() })),
	backlinks: arr(obj({ ...NAMED, line: int(), quote: str() })),
	outgoing: arr(obj({ target: str(), path: union([str(), nul()]), line: int() })),
});

/** What a note says of itself (see `NoteView`). */
export type NoteView = Static<typeof NoteView>;

/** Notes and the links between them, by their places in `notes`. */
export const Graph = obj({
	notes: arr(obj({ ...NAMED, links: int() })),
	links: arr(obj({ from: int(), to: int() })),
	more: int(),
});

/** What a note is made as: with its text, a clip of a web page, or a decision to be written down. */
export const NewNote = union([
	obj({ kind: lit("note"), path: InVault, text: str({ max: NOTE_MAX }) }),
	obj({ kind: lit("clip"), url: str({ min: 1, max: 8_000 }), title: str({ max: 500 }), text: str({ max: NOTE_MAX }) }),
	obj({
		kind: lit("decision"),
		title: str({ min: 1, max: 200 }),
		context: opt(str({ max: 20_000 })),
		decision: opt(str({ max: 20_000 })),
		consequences: opt(str({ max: 20_000 })),
	}),
]);

/** What a note is made as (see `NewNote`). */
export type NewNote = Static<typeof NewNote>;

/** A note's place: in its vault, and the file's full path. */
export const NoteAt = obj({ path: str(), full: str() });

/** A model that finds notes by their meaning: a server on this device, and the model's name there. */
export const Embeddings = obj({ url: str({ min: 1, max: 500 }), model: str({ min: 1, max: 200 }) });

/** How finding by meaning is doing: no model named, `left` notes to go, ready, or what is wrong. */
const Meaning = union([
	obj({ kind: lit("off") }),
	obj({ kind: lit("reading"), left: int() }),
	obj({ kind: lit("ready") }),
	obj({ kind: lit("failed"), details: str() }),
]);

/** How a vault's index is doing. `revision` moves with every change it took in. */
export const VaultNow = union([
	obj({ kind: lit("reading") }),
	obj({
		kind: lit("ready"),
		revision: int(),
		notes: int(),
		/** Notes past the room for text: found by name, tag and link alone. */
		unread: int(),
		/** Whether the folder holds more files than are looked at. */
		more: bool(),
		meaning: Meaning,
	}),
	obj({ kind: lit("failed"), details: str() }),
]);

/** How a vault's index is doing (see `VaultNow`). */
export type VaultNow = Static<typeof VaultNow>;

/**
 * A vault. Everything it answers an agent leaves the private folders out, as if they weren't there. Only a person who may
 * use the machine adds one: from then on whoever reads the thing reads its notes.
 */
export const VaultKind = workspacePlugin.thing("vault", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: {
		/** `null` only for the moment the vault goes. */
		place: union([VaultPlace, nul()]),
		/** The folders the agents never see; an agent is told none. */
		privateFolders: arr(str()),
		/** The model finding notes by their meaning; `null`: they are found by their words alone. */
		embeddings: union([Embeddings, nul()]),
	},
	methods: {
		/** The notes answering `query` (words, "a phrase", tag:name, path:part, -not), the best first; `""`: the newest. */
		search: method(
			obj({ query: str({ max: 1_000 }), limit: int({ min: 1, max: 200 }) }),
			obj({ hits: arr(FoundNote), total: int() }),
		),
		/**
		 * The notes nearest to `query` in meaning, the nearest first; `null`: no model is named. Refused with what is wrong
		 * while the model doesn't answer. `left`: notes the model hasn't read yet.
		 */
		similar: method(
			obj({ query: str({ min: 1, max: 1_000 }), limit: int({ min: 1, max: 100 }) }),
			union([obj({ hits: arr(FoundNote), left: int() }), nul()]),
		),
		tags: method(obj({}), arr(obj({ tag: str(), notes: int() }))),
		/** The note at `path`; `null`: none there. */
		note: method(obj({ path: InVault }), union([NoteView, nul()])),
		/** Where a link to `target` (its heading or block `part`) leads from note `from`; `null`: nowhere yet. */
		resolve: method(
			obj({ target: str({ max: 1_000 }), part: str({ max: 1_000 }), from: InVault }),
			union([obj({ path: str(), full: str(), line: union([int(), nul()]) }), nul()]),
		),
		/** What a link can be completed to. */
		names: method(obj({}), arr(obj({ path: str(), link: str(), aliases: arr(str()) }))),
		/** The notes and their links: all, or those within `steps` links of `around`. */
		graph: method(obj({ around: union([InVault, nul()]), steps: int({ min: 1, max: 4 }) }), Graph),
		/** Makes a note where none is. */
		make: method(obj({ note: NewNote, today: str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }) }), NoteAt),
		/** The daily note of `today`, as Obsidian's settings of the vault have it; made when it isn't there. */
		daily: method(
			obj({ today: str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }), time: str({ pattern: "^\\d{2}:\\d{2}$" }) }),
			NoteAt,
		),
		/** Adds `text` at the end of the note at `path`. */
		append: method(obj({ path: InVault, text: str({ min: 1, max: NOTE_MAX }) }), NoteAt),
		/** Says which folders the agents never see. */
		setPrivate: method(obj({ folders: arr(InVault, { max: 100 }) })),
		/** Names the model, asked once before it is taken; `null` forgets it. */
		setEmbeddings: method(obj({ embeddings: union([Embeddings, nul()]) })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"place",
				"privateFolders",
				"embeddings",
				"search",
				"similar",
				"tags",
				"note",
				"resolve",
				"names",
				"graph",
			],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "make", "daily", "append"],
			// The agents' writes pass the gate, as their other changes of files do.
			atLeast: { people: editor, agents: viewer },
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setPrivate"],
			atLeast: editor,
		},
		/** Pi's own server asks the address named, so not everyone who may edit may name one. */
		configure: {
			label: messages.message("tickModel"),
			for: "people",
			gives: ["edit", "setEmbeddings"],
			atLeast: admin,
		},
	},
	input: obj({ machine: MachineId, folder: TypedPath, private: opt(arr(InVault, { max: 100 })) }),
});

/** A vault's id. */
export type VaultId = IdOf<typeof VaultKind>;
export const VaultId = str<VaultId>();

/** A vault's index as a person at `workspace` with Read on it watches it: held, the index stays in step with the files. */
export const VaultWatch = workspacePlugin.remote("vault-watch", {
	version: 1,
	params: { workspace: WorkspaceId, vault: VaultId },
	hostAddress: () => Server(),
	admission: obj({ by: oneOf("person") }),
	state: { now: VaultNow },
});

/** Every vault's private folders on this Pi, for a session's own worker: no agent reads them, whatever vault it works by. */
export const PrivateNotes = workspacePlugin.remote("private-notes", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: { vaults: arr(obj({ machine: MachineId, folder: FolderPath, folders: arr(str()) })) },
});
