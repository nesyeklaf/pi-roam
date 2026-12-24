// What goes over a page's socket (`/x/eysen.workspace/browser/<session>/<page>`). To the watcher: pictures, each a binary
// message of the page's width and height (two bytes each) and a JPEG, and JSON for the rest. From it: its size, that it
// drew a picture, and, with Use, pointer, keys and text.

import {
	bool,
	int,
	lit,
	num,
	obj,
	oneOf,
	opt,
	type SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { workspacePlugin } from "../plugin.ts";
import type { PageId } from "./contract.ts";

/** The socket's route. */
export const PAGE_SOCKET = workspacePlugin.route("browser");

/** The socket's address of `page` in `session`. */
export function pageSocketPath(session: SessionId, page: PageId): string {
	return `${PAGE_SOCKET}/${encodeURIComponent(session)}/${encodeURIComponent(page)}`;
}

/** The page isn't open, or not the caller's to see: no new attempt helps. */
export const CLOSE_GONE = 4404;
/** What the caller may do changed, or the server restarts: attach again. */
export const CLOSE_AGAIN = 4409;

const Place = { x: num({ min: -10_000, max: 20_000 }), y: num({ min: -10_000, max: 20_000 }) };
const Modifiers = int({ min: 0, max: 15 });

/** A message of a watcher. */
export const WatcherMessage = union([
	/** Drew the last picture. */
	obj({ type: lit("drew") }),
	obj({
		type: lit("size"),
		width: int({ min: 100, max: 4_000 }),
		height: int({ min: 100, max: 4_000 }),
		scale: num({ min: 1, max: 3 }),
	}),
	obj({
		type: lit("pointer"),
		how: oneOf("down", "up", "move"),
		...Place,
		button: oneOf("none", "left", "middle", "right"),
		buttons: int({ min: 0, max: 31 }),
		clicks: int({ min: 0, max: 3 }),
		modifiers: Modifiers,
	}),
	obj({
		type: lit("wheel"),
		...Place,
		dx: num({ min: -10_000, max: 10_000 }),
		dy: num({ min: -10_000, max: 10_000 }),
		modifiers: Modifiers,
	}),
	obj({
		type: lit("key"),
		down: bool(),
		key: str({ max: 40 }),
		code: str({ max: 40 }),
		keyCode: int({ min: 0, max: 255 }),
		modifiers: Modifiers,
		text: opt(str({ max: 10 })),
		repeat: bool(),
	}),
	/** Text as a keyboard composed it, or pasted. */
	obj({ type: lit("text"), text: str({ min: 1, max: 100_000 }) }),
	/** Asks for what is selected (`copied`). */
	obj({ type: lit("copy") }),
	/** The next press picks an element instead of pressing it (`picked`), or no more. */
	obj({ type: lit("pick"), on: bool() }),
]);

/** A message of a watcher (see `WatcherMessage`). */
export type WatcherMessage = Static<typeof WatcherMessage>;

/** A message to a watcher, besides the pictures. */
export type PageMessage =
	| { readonly type: "ping" }
	/** The pointer's look over what is under it, as CSS names it. */
	| { readonly type: "cursor"; readonly cursor: string }
	| { readonly type: "copied"; readonly text: string }
	| { readonly type: "picked"; readonly selector: string; readonly label: string };
