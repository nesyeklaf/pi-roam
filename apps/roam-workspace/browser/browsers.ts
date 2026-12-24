// Every project's browser on this server, one per Pi and held for the plugin's life: which pages each session has, live or
// asleep, and the browser process behind them. A process starts with the first page somebody looks at and ends with the
// server; its pages stay listed and load again when looked at.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	type ComposeContext,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type RegistryTable,
	reportError,
	type SessionId,
	untilAborted,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import type { PiAt } from "./address.ts";
import { type CdpEvent, record, text } from "./cdp.ts";
import { type Chrome, findChrome, startChrome } from "./chrome.ts";
import type { Link, PageId, PageRow } from "./contract.ts";
import { LivePage } from "./page.ts";
import { BrowserStore, type KeptPage } from "./store.ts";

/** How many pages a session has at most. */
const PAGES_MAX = 20;

/** How long a page's address and title settle before they are written down. */
const SETTLE_MS = 700;

/** How long a browser may take to end after its first page left. */
const LEFT_MS = 500;

/** How a project's browser is doing. */
export type ProgramState =
	| { readonly kind: "idle" }
	| { readonly kind: "starting" }
	| { readonly kind: "running" }
	| { readonly kind: "missing" }
	| { readonly kind: "failed"; readonly details: string };

/** The browsers as the plugin's objects reach them: there, or restarting (a reload). */
export type BrowsersNow = { readonly kind: "live"; readonly browsers: Browsers } | { readonly kind: "restarting" };

const RESTARTING: BrowsersNow = { kind: "restarting" };

/** The browsers' one contribution. */
export const BrowsersRegistry = workspacePlugin.registry<BrowsersNow, BrowsersNow>("browsers", { version: 1 });

/** The browsers' object: it holds them for its life. */
const BrowsersObject = workspacePlugin.local("browsers-host", { version: 1, params: {}, members: {} });

/** Serves the browsers, held for the plugin's life. */
export function serveBrowsers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BrowsersRegistry, {
		compose: (table: RegistryTable<BrowsersNow>, _: ComposeContext) => [...table][0]?.value ?? RESTARTING,
	});
	host.serve(BrowsersObject, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const published = self.writable<BrowsersNow>(RESTARTING);
		const browsers = new Browsers(
			self.get(BrowserStore, {}),
			() => join(runtime.value.dataDir, "eysen.workspace", "browser"),
			() => {
				const at = runtime.value.listening();
				return at === undefined ? undefined : { port: at.port, hostname: runtime.value.machine.hostname };
			},
		);
		self.contribute(BrowsersRegistry, published);
		self.onLive(async (ctx) => {
			published.set({ kind: "live", browsers });
			await untilAborted(ctx);
		});
		self.open(
			async () => browsers,
			(opened) => opened.stop(),
		);
		return {};
	});
	contribute(host, workspacePlugin.id("browsers-held"), (self) => {
		self.get(BrowsersObject, {});
		const now = self.registry(BrowsersRegistry);
		self.contribute(SessionRemoved, async (session) => {
			if (now.value.kind === "live") await now.value.browsers.remove(session);
		});
	});
}

/** A page of a session: what is kept of it, and its live side while it has one. */
type Page = { kept: KeptPage; live: LivePage | undefined; settle: ReturnType<typeof setTimeout> | undefined };

/** A session's pages, in the order they were opened. */
type SessionPages = { readonly session: SessionId; readonly profile: string; readonly pages: Map<PageId, Page> };

/** A project's browser process and what is read of its store. */
class Program {
	readonly profile: string;
	state: ProgramState = { kind: "idle" };
	chrome: Promise<Chrome> | undefined;
	/** The live pages by their protocol session, and where a target's session is told once it attached. */
	readonly live = new Map<string, { readonly of: SessionPages; readonly page: Page; readonly live: LivePage }>();
	readonly attached = new Map<string, PromiseWithResolvers<string>>();
	stopping = false;
	/** Its stored data being deleted: it starts again once that is done. */
	forgetting: Promise<void> = Promise.resolve();
	bookmarks: Link[] = [];
	recent: Link[] = [];

	constructor(profile: string) {
		this.profile = profile;
	}

	/** Where target `target`'s protocol session is told. */
	attach(target: string): PromiseWithResolvers<string> {
		const known = this.attached.get(target) ?? Promise.withResolvers<string>();
		this.attached.set(target, known);
		return known;
	}
}

/** Every project's browser (see the file's head). */
export class Browsers {
	readonly #store: Reference<typeof BrowserStore>;
	readonly #folder: () => string;
	readonly #pi: () => PiAt;
	readonly #programs = new Map<string, Program>();
	readonly #sessions = new Map<SessionId, Promise<SessionPages>>();
	readonly #listeners = new Map<SessionId, Set<() => void>>();

	constructor(store: Reference<typeof BrowserStore>, folder: () => string, pi: () => PiAt) {
		this.#store = store;
		this.#folder = folder;
		this.#pi = pi;
	}

	/** Where Pi Roam itself answers. */
	get pi(): PiAt {
		return this.#pi();
	}

	/** Calls `listener` at each change of `session`'s pages or its browser, until the answer is called. */
	watch(session: SessionId, listener: () => void): () => void {
		const listeners = this.#listeners.get(session) ?? new Set();
		this.#listeners.set(session, listeners.add(listener));
		return () => listeners.delete(listener);
	}

	/** `session`'s pages, its project's browser and links; `project`: its project, for a session without pages yet. */
	async now(session: SessionId, project: string) {
		const { profile, pages } = await this.#pagesOf(session, project);
		const { state, bookmarks, recent } = this.#program(profile);
		return { pages: [...pages.values()].map(rowOf), program: state, bookmarks, recent: recent.slice(0, 12) };
	}

	/** Opens a page of `session` at `url`. */
	async open(session: SessionId, project: string, url: string, opener: PageRow["opener"]): Promise<PageId> {
		const of = await this.#pagesOf(session, project);
		if (of.pages.size >= PAGES_MAX)
			throw invalid("args", `browser: ${PAGES_MAX} pages are open; close one first`, {
				message: messages.message("tooManyPages", PAGES_MAX),
			});
		const page = this.#add(of, { url, title: "", hidden: false, opener });
		await this.#keep(of, page);
		if (url !== "about:blank") await this.#wake(of, page);
		return page.kept.page;
	}

	/** `session`'s page `id` live, started and loaded when it isn't. */
	async live(session: SessionId, id: PageId): Promise<LivePage> {
		const of = await this.#pagesOf(session);
		const page = pageIn(of, id);
		if (page.live !== undefined && page.live.now.run.kind === "crashed") await this.#end(of, page);
		return page.live ?? (await this.#wake(of, page));
	}

	/** What is kept of `session`'s page `id`. */
	async kept(session: SessionId, id: PageId): Promise<KeptPage | undefined> {
		return (await this.#pagesOf(session)).pages.get(id)?.kept;
	}

	async close(session: SessionId, id: PageId): Promise<void> {
		const of = await this.#pagesOf(session);
		const page = pageIn(of, id);
		of.pages.delete(id);
		clearTimeout(page.settle);
		this.#tell(of.session);
		await this.#store.remove({ session, page: id }, BACKGROUND_CONTEXT);
		await this.#end(of, page);
	}

	async hide(session: SessionId, id: PageId, hidden: boolean): Promise<void> {
		const of = await this.#pagesOf(session);
		const page = pageIn(of, id);
		page.kept = { ...page.kept, hidden };
		await this.#keep(of, page);
		this.#tell(session);
	}

	async bookmark(session: SessionId, link: Link, on: boolean): Promise<void> {
		const program = this.#program((await this.#pagesOf(session)).profile);
		await this.#store.bookmark({ profile: program.profile, link, on }, BACKGROUND_CONTEXT);
		program.bookmarks = await this.#store.bookmarks({ profile: program.profile }, BACKGROUND_CONTEXT);
		await this.#tellProfile(program.profile);
	}

	/** The project's last pages that hold `query`. */
	async history(session: SessionId, query: string): Promise<readonly Link[]> {
		const { recent } = this.#program((await this.#pagesOf(session)).profile);
		const wanted = query.toLowerCase();
		return recent.filter(({ url, title }) => `${url} ${title}`.toLowerCase().includes(wanted)).slice(0, 50);
	}

	/** Forgets the project's history and everything its browser stored; its pages load again when looked at. */
	async forget(session: SessionId): Promise<void> {
		const program = this.#program((await this.#pagesOf(session)).profile);
		await this.#store.forget({ profile: program.profile }, BACKGROUND_CONTEXT);
		program.recent = [];
		program.forgetting = this.#stop(program).then(() =>
			rm(this.#profileFolder(program), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }),
		);
		try {
			await program.forgetting;
		} finally {
			program.forgetting = Promise.resolve();
		}
		await this.#tellProfile(program.profile);
	}

	/** Ends every page of removed session `session`. */
	async remove(session: SessionId): Promise<void> {
		const known = await this.#sessions.get(session);
		this.#sessions.delete(session);
		await this.#store.clear({ session }, BACKGROUND_CONTEXT);
		if (known !== undefined) await Promise.all([...known.pages.values()].map((page) => this.#end(known, page)));
	}

	/** Ends every browser. */
	async stop(): Promise<void> {
		await Promise.all([...this.#programs.values()].map((program) => this.#stop(program)));
	}

	#pagesOf(session: SessionId, project?: string): Promise<SessionPages> {
		const known = this.#sessions.get(session);
		if (known !== undefined) return known;
		const loading = this.#load(session, project);
		this.#sessions.set(session, loading);
		loading.catch(() => this.#sessions.delete(session));
		return loading;
	}

	async #load(session: SessionId, project: string | undefined): Promise<SessionPages> {
		const context = BACKGROUND_CONTEXT;
		const profile = (await this.#store.profile({ session }, context)) ?? project;
		// Only a session without any page has none yet: whoever names one of its pages names none that is there.
		if (profile === undefined) throw invalid("args", "browser: that page isn't open in this session");
		const program = this.#program(profile);
		program.bookmarks = await this.#store.bookmarks({ profile }, context);
		program.recent = await this.#store.history({ profile }, context);
		const pages = new Map<PageId, Page>();
		for (const kept of await this.#store.pages({ session }, context))
			pages.set(kept.page, { kept, live: undefined, settle: undefined });
		return { session, profile, pages };
	}

	#program(profile: string): Program {
		const known = this.#programs.get(profile) ?? new Program(profile);
		this.#programs.set(profile, known);
		return known;
	}

	#add(of: SessionPages, { url, title, hidden, opener }: Omit<KeptPage, "page">): Page {
		// An id is made in the order of time, so pages stay in the order they were opened.
		const kept = { page: uuidv7() as string as PageId, url, title, hidden, opener };
		const page: Page = { kept, live: undefined, settle: undefined };
		of.pages.set(kept.page, page);
		return page;
	}

	async #keep(of: SessionPages, page: Page): Promise<void> {
		if (of.pages.size === 1)
			await this.#store.setProfile({ session: of.session, profile: of.profile }, BACKGROUND_CONTEXT);
		await this.#store.put({ session: of.session, page: page.kept }, BACKGROUND_CONTEXT);
	}

	async #wake(of: SessionPages, page: Page): Promise<LivePage> {
		const program = this.#program(of.profile);
		const { cdp } = await this.#started(program);
		if (page.live !== undefined) return page.live;
		// A window of its own: a page behind another one in the same window draws nothing.
		const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank", newWindow: true });
		const target = text(targetId);
		const live = await this.#join(program, of, page, target, await program.attach(target).promise);
		await live.start();
		if (page.kept.url !== "about:blank") await live.go(page.kept.url);
		return live;
	}

	async #join(program: Program, of: SessionPages, page: Page, target: string, session: string): Promise<LivePage> {
		const { cdp } = await this.#started(program);
		const live = new LivePage(cdp, session, target, this.#pi, () => this.#changed(program, of, page));
		page.live = live;
		program.live.set(session, { of, page, live });
		return live;
	}

	/** What a live page tells of itself: shown at once, kept once it settled. */
	#changed(program: Program, of: SessionPages, page: Page): void {
		this.#tell(of.session);
		clearTimeout(page.settle);
		page.settle = setTimeout(() => {
			void this.#settled(program, of, page).catch((error: unknown) =>
				reportError("workspace: keeping a page", error, BACKGROUND_CONTEXT),
			);
		}, SETTLE_MS);
	}

	async #settled(program: Program, of: SessionPages, page: Page): Promise<void> {
		const now = page.live?.now;
		if (now === undefined || !of.pages.has(page.kept.page) || now.run.kind !== "ready") return;
		const { url, title } = now;
		if (url === page.kept.url && title === page.kept.title) return;
		page.kept = { ...page.kept, url, title };
		await this.#keep(of, page);
		if (!url.startsWith("http")) return;
		const { profile } = program;
		await this.#store.visited({ profile, link: { url: url.slice(0, 4_000), title } }, BACKGROUND_CONTEXT);
		program.recent = await this.#store.history({ profile }, BACKGROUND_CONTEXT);
		await this.#tellProfile(profile);
	}

	#started(program: Program): Promise<Chrome> {
		program.chrome ??= program.forgetting
			.then(() => this.#start(program))
			.catch((error: unknown) => {
				program.chrome = undefined;
				throw error;
			});
		return program.chrome;
	}

	async #start(program: Program): Promise<Chrome> {
		const found = findChrome();
		if (found === undefined) {
			await this.#say(program, { kind: "missing" });
			throw invalid("args", "browser: no Chrome, Edge or Chromium is installed on this device", {
				message: messages.message("noBrowser"),
			});
		}
		await this.#say(program, { kind: "starting" });
		try {
			const chrome = await startChrome(found, this.#profileFolder(program), (event) => this.#take(program, event));
			const { cdp } = chrome;
			await cdp.call("Target.setAutoAttach", {
				autoAttach: true,
				waitForDebuggerOnStart: true,
				flatten: true,
				filter: [{ type: "page" }, { exclude: true }],
			});
			await cdp.call("Browser.setDownloadBehavior", { behavior: "deny", eventsEnabled: true });
			// What a page would ask the person for, it doesn't get: nobody sees such a question here.
			for (const name of DENIED)
				await cdp.call("Browser.setPermission", { permission: { name }, setting: "denied" }).catch(() => {});
			void chrome.ended.then(() => this.#ended(program));
			await this.#say(program, { kind: "running" });
			return chrome;
		} catch (error) {
			await this.#say(program, { kind: "failed", details: String(error).slice(0, 500) });
			throw error;
		}
	}

	#profileFolder({ profile }: Program): string {
		return join(this.#folder(), profile.replace(/[^A-Za-z0-9_-]/g, "_"));
	}

	#take(program: Program, event: CdpEvent): void {
		const { method, params, session } = event;
		if (session !== undefined) {
			program.live.get(session)?.live.take(event);
			return;
		}
		switch (method) {
			case "Target.attachedToTarget": {
				const info = record(params.targetInfo);
				const target = text(info.targetId);
				const opener = [...program.live.values()].find(({ live }) => live.target === text(info.openerId));
				if (opener === undefined) program.attach(target).resolve(text(params.sessionId));
				else void this.#popup(program, opener.of, opener.page, target, text(params.sessionId)).catch(() => {});
				return;
			}
			case "Target.detachedFromTarget": {
				const gone = program.live.get(text(params.sessionId));
				program.live.delete(text(params.sessionId));
				if (gone !== undefined) void this.#left(program, gone.of, gone.page).catch(() => {});
				return;
			}
			case "Browser.downloadWillBegin": {
				const from = [...program.live.values()].find(({ live }) => live.target === text(params.frameId));
				from?.live.refuse("download", text(params.suggestedFilename) || text(params.url));
				return;
			}
		}
	}

	/** A page opened another one: it is a page of the same session, as hidden as the one that opened it. */
	async #popup(program: Program, of: SessionPages, opener: Page, target: string, session: string): Promise<void> {
		if (of.pages.size >= PAGES_MAX) {
			await (await this.#started(program)).cdp.call("Target.closeTarget", { targetId: target });
			return;
		}
		const page = this.#add(of, { url: "about:blank", title: "", hidden: opener.kept.hidden, opener: "page" });
		const live = await this.#join(program, of, page, target, session);
		await live.start();
		await this.#keep(of, page);
		this.#tell(of.session);
	}

	/** A page left the browser: gone from the session when it closed itself (a sign-in's own window), asleep when the browser ends. */
	async #left(program: Program, of: SessionPages, page: Page): Promise<void> {
		clearTimeout(page.settle);
		const { live } = page;
		page.live = undefined;
		const { chrome } = program;
		// A browser that ends lets go of its pages first.
		await new Promise((done) => setTimeout(done, LEFT_MS));
		live?.end();
		if (program.stopping || program.chrome !== chrome || chrome === undefined) return;
		if (!of.pages.delete(page.kept.page)) return;
		this.#tell(of.session);
		await this.#store.remove({ session: of.session, page: page.kept.page }, BACKGROUND_CONTEXT);
	}

	async #end(of: SessionPages, page: Page): Promise<void> {
		const { live } = page;
		page.live = undefined;
		if (live === undefined) return;
		live.end();
		const program = this.#program(of.profile);
		for (const [session, each] of program.live) if (each.live === live) program.live.delete(session);
		const chrome = await program.chrome?.catch(() => undefined);
		await chrome?.cdp.call("Target.closeTarget", { targetId: live.target }).catch(() => {});
	}

	async #stop(program: Program): Promise<void> {
		const chrome = await program.chrome?.catch(() => undefined);
		if (chrome === undefined) return;
		program.stopping = true;
		await chrome.stop();
	}

	/** The process is gone, asked or not: its pages are asleep. */
	#ended(program: Program): void {
		const pages = [...program.live.values()];
		for (const { page } of pages) {
			clearTimeout(page.settle);
			page.live = undefined;
		}
		program.live.clear();
		program.attached.clear();
		program.chrome = undefined;
		program.stopping = false;
		for (const { live } of pages) live.end();
		void this.#say(program, { kind: "idle" });
	}

	async #say(program: Program, state: ProgramState): Promise<void> {
		program.state = state;
		await this.#tellProfile(program.profile);
	}

	async #tellProfile(profile: string): Promise<void> {
		for (const [session, loading] of this.#sessions) {
			const known = await loading.catch(() => undefined);
			if (known?.profile === profile) this.#tell(session);
		}
	}

	#tell(session: SessionId): void {
		for (const listener of this.#listeners.get(session) ?? []) listener();
	}
}

/** What a page may ask a person for, refused to every page. */
const DENIED = [
	"geolocation",
	"notifications",
	"camera",
	"microphone",
	"clipboard-read",
	"midi",
	"local-fonts",
	"display-capture",
	"storage-access",
] as const;

function pageIn(of: SessionPages, id: PageId): Page {
	const page = of.pages.get(id);
	if (page === undefined) throw invalid("args", "browser: that page isn't open in this session");
	return page;
}

const ASLEEP: Omit<PageRow, "page" | "url" | "title" | "opener" | "hidden"> = {
	run: { kind: "asleep" },
	back: false,
	forward: false,
	dialog: null,
	refused: null,
	errors: 0,
};

function rowOf({ kept, live }: Page): PageRow {
	const { page, url, title, hidden } = kept;
	// Written by `#add` alone.
	const opener = kept.opener as PageRow["opener"];
	return live === undefined ? { page, url, title, opener, hidden, ...ASLEEP } : { page, opener, hidden, ...live.now };
}
