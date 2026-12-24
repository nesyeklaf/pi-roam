// A web page on this page: its pictures drawn on a canvas as the server sends them, and the person's pointer, keys and
// text sent back. Keys go through a hidden text field, so composed text (IME, dead keys, a phone's keyboard) and pasting
// work as in any field. The connection is made again when it drops.

import type { PageMessage, WatcherMessage } from "./socket.ts";
import { CLOSE_GONE } from "./socket.ts";

/** What the screen tells whoever shows it. */
export type ScreenEvents = {
	/** `lost`: being made again; `gone`: it can't be watched. */
	readonly state: (state: "connecting" | "shown" | "lost" | "gone") => void;
	readonly picked: (selector: string, label: string) => void;
	/** Whether a command of Pi Roam takes this press, so the web page doesn't. */
	readonly takes: (event: KeyboardEvent) => boolean;
	/** A key of the browser itself: its address field, a reload, a step back or forward. */
	readonly own: (what: "address" | "reload" | "back" | "forward") => void;
};

/** Tried again after this long, twice as long each time, at most the second. */
const RETRY_MS = 500;
const RETRY_MAX_MS = 10_000;
/** A connection silent for this long is lost: the server says something every 15 s. */
const SILENCE_MS = 40_000;

/** How far a finger moves before it scrolls instead of pressing. */
const TAP = 8;

const BUTTONS = ["left", "middle", "right"] as const;

/** The screen of one web page (see the file's head). */
export class PageScreen {
	readonly #canvas: HTMLCanvasElement;
	readonly #field: HTMLTextAreaElement;
	readonly #address: () => Promise<string>;
	readonly #events: ScreenEvents;
	readonly #off = new AbortController();
	readonly #sizes: ResizeObserver;
	#socket: WebSocket | undefined;
	#retry = RETRY_MS;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#silence: ReturnType<typeof setTimeout> | undefined;
	/** The web page's size in its own pixels, as of the last picture. */
	#size = { width: 1, height: 1 };
	#clicks = { count: 0, at: 0, x: 0, y: 0 };
	#finger: { readonly id: number; x: number; y: number; moved: boolean } | undefined;
	#picking = false;

	/** `address` answers the socket's address, good once. */
	constructor(
		canvas: HTMLCanvasElement,
		field: HTMLTextAreaElement,
		address: () => Promise<string>,
		events: ScreenEvents,
	) {
		this.#canvas = canvas;
		this.#field = field;
		this.#address = address;
		this.#events = events;
		this.#sizes = new ResizeObserver(() => this.#tellSize());
		this.#sizes.observe(canvas);
		this.#listen();
		void this.#connect();
	}

	/** Ends it for good. */
	stop(): void {
		this.#off.abort();
		this.#sizes.disconnect();
		clearTimeout(this.#timer);
		clearTimeout(this.#silence);
		this.#socket?.close();
	}

	/** The next press picks an element, or no more. */
	pick(on: boolean): void {
		this.#picking = on;
		this.#canvas.style.cursor = on ? "crosshair" : "";
		this.#send({ type: "pick", on });
	}

	async #connect(): Promise<void> {
		let address: string;
		try {
			address = await this.#address();
		} catch {
			this.#again();
			return;
		}
		if (this.#off.signal.aborted) return;
		const url = new URL(address, location.href);
		url.protocol = url.protocol.replace("http", "ws");
		const socket = new WebSocket(url);
		socket.binaryType = "arraybuffer";
		this.#socket = socket;
		socket.onopen = () => {
			this.#tellSize();
			this.#heard();
			if (this.#picking) this.pick(true);
		};
		socket.onmessage = ({ data }) => {
			this.#heard();
			if (data instanceof ArrayBuffer) void this.#draw(socket, data);
			// The server's text frames are its JSON messages (`socket.ts`).
			else this.#take(JSON.parse(String(data)) as PageMessage);
		};
		socket.onclose = ({ code }) => {
			if (this.#off.signal.aborted || this.#socket !== socket) return;
			this.#socket = undefined;
			if (code === CLOSE_GONE) this.#events.state("gone");
			else this.#again();
		};
	}

	#again(): void {
		if (this.#off.signal.aborted) return;
		this.#events.state("lost");
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.#connect(), this.#retry);
		this.#retry = Math.min(RETRY_MAX_MS, this.#retry * 2);
	}

	#heard(): void {
		clearTimeout(this.#silence);
		this.#silence = setTimeout(() => this.#socket?.close(), SILENCE_MS);
	}

	async #draw(socket: WebSocket, data: ArrayBuffer): Promise<void> {
		const head = new DataView(data);
		const size = { width: head.getUint16(0), height: head.getUint16(2) };
		try {
			const picture = await createImageBitmap(new Blob([new Uint8Array(data, 4)], { type: "image/jpeg" }));
			if (this.#off.signal.aborted) return;
			const canvas = this.#canvas;
			if (canvas.width !== picture.width || canvas.height !== picture.height) {
				canvas.width = picture.width;
				canvas.height = picture.height;
			}
			canvas.getContext("2d")?.drawImage(picture, 0, 0);
			picture.close();
			this.#size = size;
			this.#retry = RETRY_MS;
			this.#events.state("shown");
		} finally {
			if (socket.readyState === WebSocket.OPEN)
				socket.send(JSON.stringify({ type: "drew" } satisfies WatcherMessage));
		}
	}

	#take(message: PageMessage): void {
		switch (message.type) {
			case "ping":
				return;
			case "cursor":
				if (!this.#picking) this.#canvas.style.cursor = message.cursor;
				return;
			case "copied":
				// Refused where the browser keeps the clipboard from this page: then nothing is copied.
				if (message.text !== "") void navigator.clipboard?.writeText(message.text).catch(() => {});
				return;
			case "picked":
				this.#picking = false;
				this.#canvas.style.cursor = "";
				this.#events.picked(message.selector, message.label);
				return;
		}
	}

	#send(message: WatcherMessage): void {
		if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
	}

	#tellSize(): void {
		const { width, height } = this.#canvas.getBoundingClientRect();
		// Behind another tab it has none: the page keeps the size it had.
		if (width < 100 || height < 100) return;
		const scale = Math.min(3, Math.max(1, devicePixelRatio));
		this.#send({
			type: "size",
			width: Math.min(4_000, Math.round(width)),
			height: Math.min(4_000, Math.round(height)),
			scale,
		});
	}

	/** Where an event is on the web page: its picture is fitted into the canvas from the top left. */
	#at(event: { readonly clientX: number; readonly clientY: number }): { readonly x: number; readonly y: number } {
		const box = this.#canvas.getBoundingClientRect();
		const zoom = Math.min(box.width / this.#size.width, box.height / this.#size.height) || 1;
		return { x: (event.clientX - box.left) / zoom, y: (event.clientY - box.top) / zoom };
	}

	#listen(): void {
		const { signal } = this.#off;
		const canvas = this.#canvas;
		canvas.addEventListener("pointerdown", (event) => this.#down(event), { signal });
		canvas.addEventListener("pointermove", (event) => this.#move(event), { signal });
		canvas.addEventListener("pointerup", (event) => this.#up(event), { signal });
		canvas.addEventListener(
			"pointercancel",
			() => {
				this.#finger = undefined;
			},
			{ signal },
		);
		canvas.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
		canvas.addEventListener(
			"wheel",
			(event) => {
				// The wheel's own zoom of this page stays.
				if (event.ctrlKey) return;
				event.preventDefault();
				const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.#size.height : 1;
				this.#wheel(this.#at(event), event.deltaX * step, event.deltaY * step, modifiersOf(event));
			},
			{ signal, passive: false },
		);
		const field = this.#field;
		field.addEventListener("keydown", (event) => this.#key(event, true), { signal });
		field.addEventListener("keyup", (event) => this.#key(event, false), { signal });
		field.addEventListener("input", (event) => this.#typed(event as InputEvent), { signal });
		field.addEventListener("compositionend", () => this.#flush(), { signal });
		field.addEventListener(
			"paste",
			(event) => {
				event.preventDefault();
				const text = event.clipboardData?.getData("text/plain") ?? "";
				if (text !== "") this.#send({ type: "text", text: text.slice(0, 100_000) });
			},
			{ signal },
		);
	}

	#wheel({ x, y }: { readonly x: number; readonly y: number }, dx: number, dy: number, modifiers: number): void {
		const within = (each: number) => Math.max(-10_000, Math.min(10_000, each));
		this.#send({ type: "wheel", x, y, dx: within(dx), dy: within(dy), modifiers });
	}

	#down(event: PointerEvent): void {
		event.preventDefault();
		this.#field.focus({ preventScroll: true });
		this.#canvas.setPointerCapture(event.pointerId);
		if (event.pointerType === "touch") {
			this.#finger = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
			return;
		}
		this.#press(event, "down");
	}

	#move(event: PointerEvent): void {
		const finger = this.#finger;
		if (event.pointerType !== "touch") {
			const { x, y } = this.#at(event);
			const button =
				event.buttons & 1 ? "left" : event.buttons & 2 ? "right" : event.buttons & 4 ? "middle" : "none";
			this.#send({
				type: "pointer",
				how: "move",
				x,
				y,
				button,
				buttons: event.buttons & 31,
				clicks: 0,
				modifiers: modifiersOf(event),
			});
			return;
		}
		if (finger?.id !== event.pointerId) return;
		const [dx, dy] = [finger.x - event.clientX, finger.y - event.clientY];
		if (!finger.moved && Math.hypot(dx, dy) < TAP) return;
		this.#wheel(this.#at(event), dx, dy, 0);
		this.#finger = { id: finger.id, x: event.clientX, y: event.clientY, moved: true };
	}

	#up(event: PointerEvent): void {
		if (event.pointerType !== "touch") {
			this.#press(event, "up");
			return;
		}
		const finger = this.#finger;
		this.#finger = undefined;
		if (finger?.id !== event.pointerId || finger.moved) return;
		this.#press(event, "down");
		this.#press(event, "up");
	}

	#press(event: PointerEvent, how: "down" | "up"): void {
		const button = BUTTONS[event.button];
		if (button === undefined) {
			// The mouse's own back and forward.
			if (how === "down" && event.button === 3) this.#events.own("back");
			if (how === "down" && event.button === 4) this.#events.own("forward");
			return;
		}
		const { x, y } = this.#at(event);
		if (how === "down") {
			const { count, at, x: lastX, y: lastY } = this.#clicks;
			const again = event.timeStamp - at < 500 && Math.hypot(x - lastX, y - lastY) < 5;
			this.#clicks = { count: again ? (count % 3) + 1 : 1, at: event.timeStamp, x, y };
		}
		const { count: clicks } = this.#clicks;
		this.#send({
			type: "pointer",
			how,
			x,
			y,
			button,
			buttons: event.buttons & 31,
			clicks,
			modifiers: modifiersOf(event),
		});
	}

	#key(event: KeyboardEvent, down: boolean): void {
		// Composed text arrives as text (`input`, `compositionend`).
		if (event.isComposing || event.key === "Process" || event.key === "Dead" || event.key === "Unidentified") return;
		if (down && this.#events.takes(event)) return;
		const command = (event.ctrlKey || event.metaKey) && !event.getModifierState("AltGraph");
		const letter = event.key.toLowerCase();
		if (down && command && !event.altKey) {
			if (letter === "v") return;
			if (letter === "c" || letter === "x") {
				event.preventDefault();
				this.#send({ type: "copy" });
				if (letter === "x") for (const each of [true, false]) this.#send({ ...BACKSPACE, down: each });
				return;
			}
			if (letter === "l" || letter === "r") {
				event.preventDefault();
				this.#events.own(letter === "l" ? "address" : "reload");
				return;
			}
		}
		if (down && event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
			event.preventDefault();
			this.#events.own(event.key === "ArrowLeft" ? "back" : "forward");
			return;
		}
		if (down && event.key === "F5") {
			event.preventDefault();
			this.#events.own("reload");
			return;
		}
		event.preventDefault();
		const types = down && !command && [...event.key].length === 1;
		const text = event.key === "Enter" ? "\r" : types ? event.key : undefined;
		this.#send({
			type: "key",
			down,
			key: event.key.slice(0, 40),
			code: event.code.slice(0, 40),
			keyCode: Math.min(255, event.keyCode),
			// AltGr writes a character: its Control and Alt are no command.
			modifiers: event.getModifierState("AltGraph") ? 0 : modifiersOf(event),
			repeat: event.repeat,
			...(down && text !== undefined ? { text } : {}),
		});
	}

	#typed(event: InputEvent): void {
		if (event.isComposing) return;
		// A phone's keyboard deletes without saying a key.
		if (event.inputType.startsWith("delete")) for (const down of [true, false]) this.#send({ ...BACKSPACE, down });
		this.#flush();
	}

	#flush(): void {
		const { value } = this.#field;
		this.#field.value = "";
		if (value !== "") this.#send({ type: "text", text: value });
	}
}

const BACKSPACE = {
	type: "key",
	key: "Backspace",
	code: "Backspace",
	keyCode: 8,
	modifiers: 0,
	repeat: false,
} as const;

function modifiersOf(event: MouseEvent | KeyboardEvent): number {
	return (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);
}
