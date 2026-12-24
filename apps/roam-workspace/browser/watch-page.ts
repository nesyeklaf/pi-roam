// One person at a page's socket: gets its pictures as fast as their page draws them, and steers it when they have Use on
// the device. With Read alone everything they send but "drew" is dropped.

import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	isChordError,
	type PiRoamPrincipal,
	SessionId,
} from "@earendil-works/pi-roam/v1";
import { Machines } from "@earendil-works/pi-roam/v1/environments";
import { Http, type HttpRequest, type WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { workspacePlugin } from "../plugin.ts";
import { type BrowsersNow, BrowsersRegistry } from "./browsers.ts";
import { number, record, text } from "./cdp.ts";
import { PageId } from "./contract.ts";
import { describe, look } from "./element.ts";
import type { LivePage, PageSize, Watcher } from "./page.ts";

import { SELECTED } from "./read-page.ts";
import { CLOSE_AGAIN, CLOSE_GONE, PAGE_SOCKET, type PageMessage, WatcherMessage } from "./socket.ts";
import { thisDevice } from "./this-device.ts";

/** How many pictures may be on their way to one watcher. */
const AHEAD = 2;

/** A silent page's socket still says something, so the watcher knows it is there. */
const PING_MS = 15_000;

/** Serves the pages' socket. */
export function servePageSocket(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, workspacePlugin.id("page-socket"), (self) => {
		const browsers = self.registry(BrowsersRegistry);
		self.contribute(Http, {
			sockets: {
				[`${PAGE_SOCKET}/:session/:page`]: (socket, request, ctx) => attach(socket, request, browsers.value, ctx),
			},
		});
	});
}

async function attach(socket: WebSocketHandle, request: HttpRequest, browsers: BrowsersNow, ctx: Ctx): Promise<void> {
	const { session: asked, page: named } = request.params;
	// The address is the caller's: checked against the brands' schemas.
	if (checkValue(SessionId, asked) !== undefined || checkValue(PageId, named) !== undefined) {
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	if (browsers.kind !== "live") {
		socket.close(CLOSE_AGAIN, "restart");
		return;
	}
	const session = asked as SessionId;
	const id = named as PageId;
	if (ctx.principal?.kind !== "person") {
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	const access = await followedAccess(session, socket, ctx);
	if (access === "none") {
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	let page: LivePage;
	try {
		page = await browsers.browsers.live(session, id);
	} catch {
		// Why is in the session's own state (`Browser.program`, the page's row), for everyone who looks.
		socket.close(CLOSE_GONE, "gone");
		return;
	}
	if (socket.readyState === socket.OPEN) new PageWatcher(socket, page, access === "use").start();
}

/**
 * The person's access to this device now; `socket` closes once it is another one, or can't be followed any more, so what
 * it lets through never outlives a withdrawal.
 */
async function followedAccess(session: SessionId, socket: WebSocketHandle, ctx: Ctx): Promise<"use" | "read" | "none"> {
	const device = await thisDevice(ctx);
	try {
		const machines = await ctx.get(Machines, { workspace: session });
		const watch = await machines.machines.watch(ctx);
		const accessIn = (rows: typeof watch.value.rows) =>
			rows.find(({ machine }) => machine === device)?.access ?? "none";
		const access = accessIn(watch.value.rows);
		watch.start(async (call) => {
			if (call.kind === "failed" || accessIn(call.value.rows) !== access) socket.close(CLOSE_AGAIN, "access");
		});
		void watch.closed.then(({ kind }) => {
			if (kind !== "stopped") socket.close(CLOSE_AGAIN, "access");
		});
		socket.once("close", () => {
			void watch.stop();
			machines.release();
		});
		return access;
	} catch (error) {
		if (isChordError(error, "forbidden")) return "none";
		throw error;
	}
}

/** A person's socket on a page (see the file's head). */
class PageWatcher implements Watcher {
	readonly #socket: WebSocketHandle;
	readonly #page: LivePage;
	readonly #steers: boolean;
	#ahead = 0;
	#cursorAt = 0;
	#picking = false;
	#cursor = "";

	constructor(socket: WebSocketHandle, page: LivePage, steers: boolean) {
		this.#socket = socket;
		this.#page = page;
		this.#steers = steers;
	}

	get free(): boolean {
		return this.#ahead < AHEAD;
	}

	start(): void {
		const unwatch = this.#page.watch(this);
		const ping = setInterval(() => this.#send({ type: "ping" }), PING_MS);
		this.#socket.on("message", (data, binary) => {
			if (!binary) this.#take(String(data));
		});
		this.#socket.once("close", () => {
			clearInterval(ping);
			unwatch();
			void this.#page.pick(undefined).catch(() => {});
		});
		void this.#page.front().catch(() => {});
	}

	ended(): void {
		this.#socket.close(CLOSE_AGAIN, "ended");
	}

	picture(jpeg: Buffer, { width, height }: PageSize): void {
		if (this.#socket.readyState !== this.#socket.OPEN) return;
		const head = Buffer.alloc(4);
		head.writeUInt16BE(width, 0);
		head.writeUInt16BE(height, 2);
		this.#ahead++;
		this.#socket.send(Buffer.concat([head, jpeg]), { binary: true });
	}

	#take(data: string): void {
		let message: unknown;
		try {
			message = JSON.parse(data);
		} catch {
			return;
		}
		if (checkValue(WatcherMessage, message) !== undefined) return;
		// Its page may be gone, or between two documents: what it does then reaches nothing.
		void this.#do(message as WatcherMessage).catch(() => {});
	}

	async #do(message: WatcherMessage): Promise<void> {
		const page = this.#page;
		if (message.type === "drew") {
			this.#ahead = Math.max(0, this.#ahead - 1);
			page.took();
			return;
		}
		if (!this.#steers || this.#socket.readyState !== this.#socket.OPEN) return;
		switch (message.type) {
			case "size": {
				const { width, height, scale } = message;
				await page.resize({ width, height, scale });
				return;
			}
			case "pointer": {
				const { how, x, y, button, buttons, clicks, modifiers } = message;
				const type = how === "down" ? "mousePressed" : how === "up" ? "mouseReleased" : "mouseMoved";
				if (how === "down") void page.front().catch(() => {});
				// A finger comes without moving there first, and picking takes what the pointer is over.
				if (how === "down" && this.#picking)
					await page.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
				await page.call("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount: clicks, modifiers });
				if (how === "move") await this.#overWhat(x, y);
				return;
			}
			case "wheel": {
				const { x, y, dx, dy, modifiers } = message;
				await page.call("Input.dispatchMouseEvent", {
					type: "mouseWheel",
					x,
					y,
					deltaX: dx,
					deltaY: dy,
					modifiers,
				});
				return;
			}
			case "key": {
				const { down, key, code, keyCode, modifiers, text: typed, repeat } = message;
				await page.call("Input.dispatchKeyEvent", {
					type: !down ? "keyUp" : typed === undefined ? "rawKeyDown" : "keyDown",
					key,
					code,
					windowsVirtualKeyCode: keyCode,
					modifiers,
					autoRepeat: repeat,
					...(typed === undefined ? {} : { text: typed }),
					// Chrome edits by these words, not by the keys, on some systems.
					...(down && (modifiers & 6) !== 0 && key.toLowerCase() === "a" ? { commands: ["selectAll"] } : {}),
				});
				return;
			}
			case "text":
				await page.call("Input.insertText", { text: message.text });
				return;
			case "copy":
				this.#send({ type: "copied", text: text(await look(page, SELECTED)) });
				return;
			case "pick":
				this.#picking = message.on;
				await page.pick(message.on ? (node) => void this.#picked(node).catch(() => {}) : undefined);
				return;
		}
	}

	async #picked(node: number): Promise<void> {
		this.#picking = false;
		await this.#page.pick(undefined);
		const { selector, role, tag, label } = await describe(this.#page, node);
		this.#send({ type: "picked", selector, label: `${role || tag} ${label}`.trim() });
	}

	/** Says how the pointer looks over what is at a point, ten times a second at most. */
	async #overWhat(x: number, y: number): Promise<void> {
		const now = performance.now();
		if (now - this.#cursorAt < 100) return;
		this.#cursorAt = now;
		const { result } = await this.#page.call("Runtime.evaluate", {
			expression: `(() => { const at = document.elementFromPoint(${number(x)}, ${number(y)}); if (!at) return "default"; const { cursor } = getComputedStyle(at); return cursor !== "auto" ? cursor : at.closest("a[href]") ? "pointer" : /^(input|textarea)$/.test(at.localName) ? "text" : "default"; })()`,
			returnByValue: true,
		});
		const cursor = text(record(result).value);
		if (cursor === this.#cursor) return;
		this.#cursor = cursor;
		this.#send({ type: "cursor", cursor });
	}

	#send(message: PageMessage): void {
		if (this.#socket.readyState === this.#socket.OPEN) this.#socket.send(JSON.stringify(message));
	}
}
