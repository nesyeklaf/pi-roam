// What a web page's reference holds, read on the session's worker as its agents: a page kept from them, or gone, says so.

import type { Ctx, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import { isChordError } from "@earendil-works/pi-roam/v1";
import type { Unread } from "../context/read-ref.ts";
import type { Ref } from "../context/uri.ts";
import { Browser, type PageAnswer, type PageId } from "./contract.ts";

/** A reference to a web page. */
export type BrowserRef = Extract<Ref, { readonly kind: "browser" }>;

const REFUSED: Unread = { kind: "refused", reason: "the agents may not use this session's browser" };
const GONE: Unread = { kind: "failed", reason: "that page isn't open, or a person keeps it from the agents" };

/** What `ref` names now, in a few words, without reading it: nothing wakes a page that sleeps. */
export async function browserInfo(
	ref: BrowserRef,
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly kind: "info"; readonly about: string } | Unread> {
	const row = (await ctx.get(Browser, { session })).pages.value.find(({ page }) => page === ref.page);
	return row === undefined ? GONE : { kind: "info", about: `${ref.part.kind} of the web page ${row.url}` };
}

/** What `ref` holds now: text, or a picture. */
export async function readBrowser(
	ref: BrowserRef,
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Exclude<PageAnswer, { kind: "failed" }> | Unread> {
	const { part } = ref;
	const read = part.kind === "element" ? { what: part.kind, selector: part.selector } : { what: part.kind };
	try {
		// Its form was checked as the address was read (`parseRef`).
		const answer = await (await ctx.get(Browser, { session })).read({ page: ref.page as PageId, read }, ctx);
		return answer.kind === "failed" ? { kind: "failed", reason: answer.reason } : answer;
	} catch (error) {
		if (isChordError(error, "forbidden")) return REFUSED;
		if (isChordError(error, "invalid")) return GONE;
		throw error;
	}
}
