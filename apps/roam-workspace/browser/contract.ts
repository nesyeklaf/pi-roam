// The browser's contract for every host: a session's web pages, in one real browser per project, which people see and
// steer over a socket and agents read and act on through their tools. Pages belong to a session; the profile (sign-ins,
// history, bookmarks) belongs to its project.

import {
	arr,
	type Brand,
	bool,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { workspacePlugin } from "../plugin.ts";

/** A page's id: one per opened page, never used again. */
export type PageId = Brand<string, "eysen.workspace.page">;

/** A page's id, checked at the wire. */
export const PageId = str<PageId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/** The longest address taken or told. */
export const ADDRESS_MAX = 4_000;

/** A page of a session as people see it. */
export const PageRow = obj({
	page: PageId,
	url: str(),
	title: str(),
	/** Who opened it: a person, the agents, or another page. */
	opener: oneOf("person", "agents", "page"),
	/** Whether it is kept from the agents. */
	hidden: bool(),
	run: union([
		/** Not loaded since the browser last started: it loads when somebody looks. */
		obj({ kind: lit("asleep") }),
		obj({ kind: lit("loading") }),
		obj({ kind: lit("ready") }),
		obj({ kind: lit("failed"), details: str() }),
		obj({ kind: lit("crashed") }),
	]),
	back: bool(),
	forward: bool(),
	/** The page's own question, which stops it until it is answered. */
	dialog: union([nul(), obj({ kind: oneOf("alert", "confirm", "prompt"), message: str(), fallback: str() })]),
	/** The last thing it was refused, counted so the same again is told again. */
	refused: union([nul(), obj({ n: int(), what: oneOf("download", "upload", "address"), name: str() })]),
	/** How many errors its console holds. */
	errors: int(),
});

/** A page of a session as people see it (see `PageRow`). */
export type PageRow = Static<typeof PageRow>;

/** An address with its page's title. */
export const Link = obj({ url: str({ max: ADDRESS_MAX }), title: str({ max: 500 }) });

/** An address with its page's title. */
export type Link = Static<typeof Link>;

/** What of a page is read. */
export const PageRead = union([
	/** What is on it, as an outline with a reference to each element that can be acted on. */
	obj({ what: lit("page") }),
	obj({ what: lit("console") }),
	obj({ what: lit("network") }),
	/** The text the person selected on it. */
	obj({ what: lit("selection") }),
	/** One element: by an outline's reference, or a CSS selector. */
	obj({ what: lit("element"), ref: opt(str({ max: 40 })), selector: opt(str({ max: 2_000 })) }),
	obj({ what: lit("screenshot") }),
]);

/** What of a page is read (see `PageRead`). */
export type PageRead = Static<typeof PageRead>;

/** What a read gives: text, a picture, or why nothing. */
export const PageAnswer = union([
	obj({ kind: lit("text"), url: str(), text: str() }),
	obj({ kind: lit("image"), url: str(), data: str(), mimeType: str() }),
	obj({ kind: lit("failed"), reason: str() }),
]);

/** What a read gives (see `PageAnswer`). */
export type PageAnswer = Static<typeof PageAnswer>;

/** What an act gives: what the page is after it, or why it wasn't done. */
export const ActAnswer = union([obj({ kind: lit("done"), text: str() }), obj({ kind: lit("failed"), reason: str() })]);

/** What an act gives (see `ActAnswer`). */
export type ActAnswer = Static<typeof ActAnswer>;

/** An agent's act on a page. */
export const PageAct = union([
	/** Opens a new page. */
	obj({ do: lit("open"), url: str({ min: 1, max: ADDRESS_MAX }) }),
	obj({ do: lit("go"), page: PageId, url: str({ min: 1, max: ADDRESS_MAX }) }),
	obj({ do: oneOf("back", "forward", "reload", "close"), page: PageId }),
	obj({ do: lit("click"), page: PageId, ref: str({ max: 40 }) }),
	/** Replaces what a field holds; `submit` presses Enter after it. */
	obj({ do: lit("type"), page: PageId, ref: str({ max: 40 }), text: str({ max: 20_000 }), submit: bool() }),
	obj({ do: lit("select"), page: PageId, ref: str({ max: 40 }), option: str({ max: 500 }) }),
	obj({ do: lit("press"), page: PageId, key: str({ min: 1, max: 40 }) }),
	obj({ do: lit("scroll"), page: PageId, by: int({ min: -20_000, max: 20_000 }) }),
	/** Answers the page's own question. */
	obj({ do: lit("answer"), page: PageId, accept: bool(), text: str({ max: 2_000 }) }),
]);

/** An agent's act on a page (see `PageAct`). */
export type PageAct = Static<typeof PageAct>;

/** What an act is, for the person asked about it: its words, and why it asks whatever the rules (`null`: it doesn't). */
export const Judged = union([
	obj({ kind: lit("act"), what: str(), always: union([str(), nul()]) }),
	obj({ kind: lit("refused"), reason: str() }),
]);

/** What an act is, for the person asked about it (see `Judged`). */
export type Judged = Static<typeof Judged>;

/** Where a page is sent. */
export const Destination = union([
	/** What was typed into the address field. */
	obj({ kind: lit("address"), text: str({ min: 1, max: ADDRESS_MAX }) }),
	obj({ kind: oneOf("back", "forward", "reload", "stop") }),
]);

/** Where a page is sent (see `Destination`). */
export type Destination = Static<typeof Destination>;

/**
 * A session's browser. A person needs Use on the device Pi Roam runs on to steer it, and Read to watch; the agents need
 * Work there, never see a hidden page, and act through `act`, which their tool's gate (`context/gate.ts`) lets by.
 */
export const Browser = workspacePlugin.remote("browser", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		pages: arr(PageRow),
		program: union([
			obj({ kind: lit("idle") }),
			obj({ kind: lit("starting") }),
			obj({ kind: lit("running") }),
			/** No Chrome, Edge or Chromium is installed on the device. */
			obj({ kind: lit("missing") }),
			obj({ kind: lit("failed"), details: str() }),
		]),
		/** The project's bookmarks, and its last pages. */
		bookmarks: arr(Link),
		recent: arr(Link),
	},
	methods: {
		/** Opens a page at what was typed (`""`: an empty one). */
		open: method(obj({ text: str({ max: ADDRESS_MAX }) }), obj({ page: PageId })),
		go: method(obj({ page: PageId, to: Destination })),
		close: method(obj({ page: PageId })),
		answer: method(obj({ page: PageId, accept: bool(), text: str({ max: 2_000 }) })),
		/** Keeps a page from the agents, or shows it to them again. */
		hide: method(obj({ page: PageId, hidden: bool() })),
		bookmark: method(obj({ link: Link, on: bool() })),
		/** The project's last pages whose address or title holds `query`. */
		history: method(obj({ query: str({ max: 200 }) }), arr(Link)),
		/** Forgets the project's history, cookies and stored site data: every sign-in ends. */
		forget: method(obj({})),
		/** The address of a page's socket (`socket.ts`), good once for the calling sign-in. */
		attach: method(obj({ page: PageId }), obj({ url: str() })),
		read: method(obj({ page: PageId, read: PageRead }), PageAnswer),
		/** What a note keeps of a page: its article, or what is selected on it, as Markdown. */
		clip: method(obj({ page: PageId }), obj({ url: str(), title: str(), text: str() })),
		judge: method(obj({ act: PageAct }), Judged),
		/**
		 * Does an agent's act, which was let by as `what` and `always` (`judge`): refused when the page changed what it is
		 * since. Answers how the page stands after it.
		 */
		act: method(obj({ act: PageAct, what: str(), always: union([str(), nul()]) }), ActAnswer),
	},
});
