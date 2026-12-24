// Keys as Chrome takes them, from their names (`KeyboardEvent.key`), with modifiers in front: `Enter`, `a`, `Control+a`.

/** A key press for `Input.dispatchKeyEvent`. */
export type KeyPress = {
	readonly key: string;
	readonly code: string;
	readonly windowsVirtualKeyCode: number;
	readonly modifiers: number;
	readonly text: string | undefined;
};

/** The modifiers' bits. */
const MODIFIERS = new Map(Object.entries({ Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Shift: 8 }));

/** Keys without a character, by name: their codes. */
const NAMED = new Map(
	Object.entries({
		Backspace: 8,
		Tab: 9,
		Enter: 13,
		Escape: 27,
		PageUp: 33,
		PageDown: 34,
		End: 35,
		Home: 36,
		ArrowLeft: 37,
		ArrowUp: 38,
		ArrowRight: 39,
		ArrowDown: 40,
		Insert: 45,
		Delete: 46,
		F1: 112,
		F2: 113,
		F3: 114,
		F4: 115,
		F5: 116,
		F6: 117,
		F7: 118,
		F8: 119,
		F9: 120,
		F10: 121,
		F11: 122,
		F12: 123,
	}),
);

/** The press `name` names, or `undefined` for none. */
export function keyOf(name: string): KeyPress | undefined {
	const parts = name.length > 1 ? name.split("+") : [name];
	const last = parts.pop() ?? "";
	let modifiers = 0;
	for (const part of parts) {
		const bit = MODIFIERS.get(part);
		if (bit === undefined) return undefined;
		modifiers |= bit;
	}
	const key = last === "Space" ? " " : last;
	const code = NAMED.get(key);
	if (code !== undefined)
		return { key, code: key, windowsVirtualKeyCode: code, modifiers, text: key === "Enter" ? "\r" : undefined };
	if ([...key].length !== 1) return undefined;
	const upper = key.toUpperCase();
	const known = /^[A-Z0-9 ]$/.test(upper) ? upper.charCodeAt(0) : 0;
	return {
		key,
		code: /^[A-Z]$/.test(upper) ? `Key${upper}` : /^[0-9]$/.test(key) ? `Digit${key}` : key === " " ? "Space" : "",
		windowsVirtualKeyCode: known,
		modifiers,
		// With Control, Alt or Meta a key is a command and types nothing.
		text: (modifiers & 7) === 0 ? key : undefined,
	};
}
