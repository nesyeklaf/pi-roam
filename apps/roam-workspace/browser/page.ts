// One live page: its protocol session, what happens on it (loading, its dialogs, what it was refused, its console and
// requests) and its pictures for whoever watches. The pictures are Chrome's own screencast; when the page stands still a
// sharp one follows, as a screencast has one pixel per CSS pixel whatever the screen.

import { blocked, type PiAt, told } from "./address.ts";
import { type Cdp, type CdpEvent, type CdpParams, list, number, record, text } from "./cdp.ts";
import type { PageRow } from "./contract.ts";

/** What a page tells of itself, but for what its session's row keeps. */
export type PageNow = Pick<PageRow, "url" | "title" | "run" | "back" | "forward" | "dialog" | "refused" | "errors">;

/** Who watches a page: takes pictures as fast as it can, and hears what the pointer is over. */
export type Watcher = {
	/** Whether it took the pictures sent so far. */
	readonly free: boolean;
	picture(jpeg: Buffer, size: PageSize): void;
	/** The page is no longer live: whoever still wants it looks at it anew, which loads it again. */
	ended(): void;
};

/** A page's size in CSS pixels, and how many pixels of a screen each has. */
export type PageSize = { readonly width: number; readonly height: number; readonly scale: number };

/** A line of the console, or an error of the page. */
export type ConsoleLine = { readonly level: string; readonly text: string; readonly at: string };

/** A request of the page: never a header, a cookie or a body. */
export type RequestLine = {
	readonly method: string;
	readonly url: string;
	readonly type: string;
	readonly status: string;
	readonly ms: number | undefined;
};

const LINES_KEPT = 300;
const REQUESTS_KEPT = 300;

/** A page nobody looked at yet. */
const FIRST_SIZE: PageSize = { width: 1280, height: 800, scale: 1 };

/** The page stands still when no picture came for this long. */
const STILL_MS = 250;

const NEW: PageNow = {
	url: "about:blank",
	title: "",
	run: { kind: "ready" },
	back: false,
	forward: false,
	dialog: null,
	refused: null,
	errors: 0,
};

/** One live page. */
export class LivePage {
	readonly #cdp: Cdp;
	readonly #session: string;
	readonly target: string;
	readonly #pi: () => PiAt;
	readonly #changed: (page: LivePage) => void;
	now: PageNow = NEW;
	console: ConsoleLine[] = [];
	requests = new Map<string, RequestLine & { readonly since: number }>();
	size: PageSize = FIRST_SIZE;
	/** Counts the page's documents: a reference to an element is good for one. */
	document = 0;
	readonly #watchers = new Set<Watcher>();
	#casting = false;
	/** A picture not acknowledged to Chrome yet, as nobody was free for it. */
	#owed: number | undefined;
	#still: ReturnType<typeof setTimeout> | undefined;
	/** Pictures before this time are a sharp picture's own doing. */
	#quietUntil = 0;
	#onPick: ((backendNode: number) => void) | undefined;
	#frame = "";

	constructor(cdp: Cdp, session: string, target: string, pi: () => PiAt, changed: (page: LivePage) => void) {
		this.#cdp = cdp;
		this.#session = session;
		this.target = target;
		this.#pi = pi;
		this.#changed = changed;
	}

	/** Calls `method` on the page. */
	call(method: string, params: CdpParams = {}): Promise<CdpParams> {
		return this.#cdp.call(method, params, this.#session);
	}

	/** Makes it ready, then lets it run: nothing of it loaded before every request for a page is looked at. */
	async start(): Promise<void> {
		await Promise.all([
			this.call("Page.enable"),
			this.call("Runtime.enable"),
			this.call("Log.enable"),
			this.call("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }),
			this.call("DOM.enable"),
			this.call("Overlay.enable"),
			this.call("Inspector.enable"),
			this.call("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document" }] }),
			this.call("Page.setInterceptFileChooserDialog", { enabled: true }),
			this.call("Emulation.setFocusEmulationEnabled", { enabled: true }),
			this.#sized(),
		]);
		await this.call("Runtime.runIfWaitingForDebugger");
	}

	/** Sends it to `url`, which `checked` let by. */
	async go(url: string): Promise<void> {
		this.#set({ run: { kind: "loading" }, url });
		const { errorText } = await this.call("Page.navigate", { url });
		// What a download or a refused address stops stays the page it was.
		if (text(errorText) === "" || text(errorText) === "net::ERR_ABORTED") return this.#look();
		this.#set({ run: { kind: "failed", details: text(errorText).replace("net::", "") } });
	}

	/** Goes `by` steps in its history. */
	async step(by: -1 | 1): Promise<void> {
		const { currentIndex, entries } = await this.call("Page.getNavigationHistory");
		const entry = record(list(entries)[number(currentIndex) + by]);
		if (entry.id !== undefined) await this.call("Page.navigateToHistoryEntry", { entryId: entry.id });
	}

	/** Shows it to `watcher` until the answer is called. */
	watch(watcher: Watcher): () => void {
		this.#watchers.add(watcher);
		void this.#cast();
		this.#soon();
		return () => {
			this.#watchers.delete(watcher);
			if (this.#watchers.size > 0) return;
			clearTimeout(this.#still);
			this.#casting = false;
			void this.call("Page.stopScreencast").catch(() => {});
		};
	}

	/** `watcher` took its pictures: the next one goes on. */
	took(): void {
		if (this.#owed === undefined) return;
		const sessionId = this.#owed;
		this.#owed = undefined;
		void this.call("Page.screencastFrameAck", { sessionId }).catch(() => {});
	}

	/** Gives it the size of who looks at it now. */
	async resize(size: PageSize): Promise<void> {
		if (size.width === this.size.width && size.height === this.size.height && size.scale === this.size.scale) return;
		this.size = size;
		await this.#sized();
		this.#soon();
	}

	/** Brings it to the front of its window: a page behind another one draws nothing. */
	async front(): Promise<void> {
		await this.call("Page.bringToFront");
		this.#soon();
	}

	/** Tells `picked` the next element pressed, in place of the page; `undefined`: no more. */
	async pick(picked: ((backendNode: number) => void) | undefined): Promise<void> {
		this.#onPick = picked;
		await this.call("Overlay.setInspectMode", {
			mode: picked === undefined ? "none" : "searchForNode",
			highlightConfig: {
				showInfo: true,
				contentColor: { r: 80, g: 140, b: 255, a: 0.35 },
				borderColor: { r: 80, g: 140, b: 255, a: 1 },
			},
		});
	}

	/** Answers its question. */
	async answer(accept: boolean, promptText: string): Promise<void> {
		await this.call("Page.handleJavaScriptDialog", { accept, promptText });
	}

	/** Tells that something was refused it. */
	refuse(what: "download" | "upload" | "address", name: string): void {
		this.#set({ refused: { n: (this.now.refused?.n ?? 0) + 1, what, name: name.slice(0, 300) } });
	}

	/** It is no longer live: its browser ended, or it was closed. */
	end(): void {
		clearTimeout(this.#still);
		for (const watcher of this.#watchers) watcher.ended();
		this.#watchers.clear();
	}

	/** Its process ended. */
	crashed(): void {
		clearTimeout(this.#still);
		this.#set({ run: { kind: "crashed" }, dialog: null });
	}

	/** Takes an event of the page's session. */
	take({ method, params }: CdpEvent): void {
		switch (method) {
			case "Page.screencastFrame":
				this.#picture(params);
				return;
			case "Fetch.requestPaused":
				this.#request(params);
				return;
			case "Page.frameNavigated": {
				const frame = record(params.frame);
				if (frame.parentId !== undefined) return;
				this.#frame = text(frame.id);
				this.document++;
				this.console = [];
				this.requests.clear();
				const url = text(frame.unreachableUrl) || text(frame.url);
				this.#set({ url, title: "", errors: 0, dialog: null });
				// A new process starts with no pictures.
				if (this.#watchers.size > 0) void this.#cast();
				void this.#look();
				return;
			}
			case "Page.navigatedWithinDocument":
				if (text(params.frameId) !== this.#frame) return;
				this.#set({ url: text(params.url) });
				void this.#look();
				return;
			case "Page.frameStartedLoading":
				if (text(params.frameId) === this.#frame) this.#set({ run: { kind: "loading" } });
				return;
			case "Page.frameStoppedLoading":
				if (text(params.frameId) !== this.#frame) return;
				if (this.now.run.kind === "loading") this.#set({ run: { kind: "ready" } });
				this.#soon();
				void this.#look();
				return;
			case "Page.javascriptDialogOpening":
				this.#dialog(params);
				return;
			case "Page.javascriptDialogClosed":
				this.#set({ dialog: null });
				return;
			case "Page.fileChooserOpened":
				this.refuse("upload", "");
				return;
			case "Inspector.targetCrashed":
				this.crashed();
				return;
			case "Overlay.inspectNodeRequested":
				this.#onPick?.(number(params.backendNodeId));
				return;
			case "Runtime.consoleAPICalled":
				this.#say(text(params.type), list(params.args).map(shown).join(" "), params.stackTrace);
				return;
			case "Runtime.exceptionThrown": {
				const { text: what, exception, stackTrace } = record(params.exceptionDetails);
				this.#say("error", `${text(what)} ${shown(exception)}`.trim(), stackTrace);
				return;
			}
			case "Log.entryAdded": {
				const entry = record(params.entry);
				const from = text(entry.url) === "" ? "" : ` (${told(text(entry.url))})`;
				this.#say(text(entry.level), text(entry.text) + from, undefined);
				return;
			}
			case "Network.requestWillBeSent":
			case "Network.responseReceived":
			case "Network.loadingFinished":
			case "Network.loadingFailed":
				this.#network(method, params);
				return;
		}
	}

	#set(next: Partial<PageNow>): void {
		this.now = { ...this.now, ...next };
		this.#changed(this);
	}

	/** Reads its title and where its history stands. */
	async #look(): Promise<void> {
		try {
			const { currentIndex, entries } = await this.call("Page.getNavigationHistory");
			const at = number(currentIndex);
			const title = text(record(list(entries)[at]).title);
			this.#set({ title: title.slice(0, 500), back: at > 0, forward: at < list(entries).length - 1 });
		} catch {
			// It went meanwhile: its end tells.
		}
	}

	#dialog(params: CdpParams): void {
		const kind = text(params.type);
		// "Leave this page?": the person already said where to go.
		if (kind === "beforeunload") void this.answer(true, "").catch(() => {});
		else if (kind === "alert" || kind === "confirm" || kind === "prompt")
			this.#set({
				dialog: {
					kind,
					message: text(params.message).slice(0, 2_000),
					fallback: text(params.defaultPrompt).slice(0, 2_000),
				},
			});
	}

	/** Lets a page's or a frame's request go on, each step of a redirect too, unless its address is never opened. */
	#request(params: CdpParams): void {
		const { requestId } = params;
		const url = text(record(params.request).url);
		const parsed = URL.parse(url);
		const why = parsed === null ? "no address" : blocked(parsed, this.#pi());
		if (why === undefined) {
			void this.call("Fetch.continueRequest", { requestId }).catch(() => {});
			return;
		}
		void this.call("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
		this.refuse("address", told(url));
	}

	#say(level: string, line: string, stack: unknown): void {
		const top = record(list(record(stack).callFrames)[0]);
		const url = text(top.url);
		const at = url === "" ? "" : `${told(url)}:${number(top.lineNumber) + 1}`;
		const known = level === "assert" ? "error" : level;
		this.console = [...this.console, { level: known, text: line.slice(0, 4_000), at }].slice(-LINES_KEPT);
		if (known === "error") this.#set({ errors: this.now.errors + 1 });
	}

	#network(method: string, params: CdpParams): void {
		const id = text(params.requestId);
		const seconds = number(params.timestamp);
		const known = this.requests.get(id);
		if (method === "Network.requestWillBeSent") {
			const request = record(params.request);
			this.requests.delete(id);
			this.requests.set(id, {
				method: text(request.method),
				url: told(text(request.url)),
				type: text(params.type),
				status: "pending",
				ms: undefined,
				since: seconds,
			});
			const oldest = this.requests.keys().next();
			if (this.requests.size > REQUESTS_KEPT && !oldest.done) this.requests.delete(oldest.value);
			return;
		}
		if (known === undefined) return;
		if (method === "Network.responseReceived")
			this.requests.set(id, { ...known, status: String(number(record(params.response).status)) });
		else {
			const status = method === "Network.loadingFailed" ? `failed ${text(params.errorText)}` : known.status;
			this.requests.set(id, { ...known, status, ms: Math.round((seconds - known.since) * 1000) });
		}
	}

	async #sized(): Promise<void> {
		const { width, height, scale } = this.size;
		await this.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
	}

	async #cast(): Promise<void> {
		this.#casting = true;
		try {
			await this.call("Page.startScreencast", { format: "jpeg", quality: 75 });
		} catch {
			// Between two documents there is nothing to show: the next one starts it again.
		}
	}

	#picture(params: CdpParams): void {
		const sessionId = number(params.sessionId);
		const jpeg = Buffer.from(text(params.data), "base64");
		const free = [...this.#watchers].filter((watcher) => watcher.free);
		for (const watcher of free) watcher.picture(jpeg, this.size);
		// Chrome sends the next picture once this one is acknowledged: a slow watcher slows it, and none piles up.
		if (free.length > 0 || this.#watchers.size === 0)
			void this.call("Page.screencastFrameAck", { sessionId }).catch(() => {});
		else this.#owed = sessionId;
		if (performance.now() < this.#quietUntil) return;
		this.#soon();
	}

	/** Asks for a sharp picture once the page stood still: also where Chrome sends none, as the page never moved. */
	#soon(): void {
		clearTimeout(this.#still);
		this.#still = setTimeout(() => void this.#sharp(), STILL_MS);
	}

	/** One picture with every pixel of the watchers' screens. */
	async #sharp(): Promise<void> {
		if (this.#watchers.size === 0 || !this.#casting || this.now.dialog !== null) return;
		this.#quietUntil = Number.POSITIVE_INFINITY;
		try {
			const { size } = this;
			const { data } = await this.call("Page.captureScreenshot", { format: "jpeg", quality: 90 });
			const jpeg = Buffer.from(text(data), "base64");
			for (const watcher of this.#watchers) watcher.picture(jpeg, size);
		} catch {
			// It went, or is between two documents.
		} finally {
			this.#quietUntil = performance.now() + STILL_MS;
		}
	}
}

/** A console value as text. */
function shown(value: unknown): string {
	const { type, value: plain, description, unserializableValue, preview } = record(value);
	if (typeof plain === "string") return plain;
	if (plain !== undefined) return JSON.stringify(plain);
	const parts = list(record(preview).properties).map(
		(each) => `${text(record(each).name)}: ${text(record(each).value)}`,
	);
	if (parts.length > 0 && record(preview).subtype !== "error") return `{${parts.join(", ")}}`;
	return text(description) || text(unserializableValue) || text(type);
}
