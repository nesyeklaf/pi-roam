// Has a terminal's shell tell its commands apart (`marks.ts`), before the person types into it.

import type { Context } from "@earendil-works/pi-roam/v1";
import { plainText, type TerminalId, type Terminals } from "@earendil-works/pi-roam/v1/terminals";
import type { Held } from "@earendil-works/pi-roam/v1/web";
import { isMarked, setupLine } from "./marks.ts";

/** What a new shell's prompt ends with, in most of them. */
const PROMPT = /[>$%#❯]\s*$/;

/** How long the first prompt is waited for, and the marks after the line that asks for them. */
const PROMPT_MS = 5_000;
const MARKS_MS = 3_000;

type Calls = Pick<Held<typeof Terminals, readonly []>["plain"], "output" | "type">;

/**
 * Has the shell of `terminal`, which works in `folder`, tell its commands apart. A shell may drop what is typed while it
 * loads its line editor, so a line that brought no marks is typed once more; the second of two changes nothing.
 */
export async function setUp(plain: Calls, terminal: TerminalId, folder: string, ctx: Context): Promise<void> {
	const read = async (until: (text: string) => boolean, withinMs: number): Promise<boolean> => {
		for (const start = performance.now(); performance.now() - start < withinMs; ) {
			if (until((await plain.output({ terminal }, ctx)).text)) return true;
			await new Promise((done) => setTimeout(done, 100));
		}
		return false;
	};
	await read((text) => PROMPT.test(plainText(text)), PROMPT_MS);
	for (let round = 0; round < 2; round++) {
		await plain.type({ terminal, text: setupLine(terminal, folder) }, ctx);
		if (await read((text) => isMarked(terminal, text), MARKS_MS)) return;
	}
}
