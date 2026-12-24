// The desk on the session's worker: which pages show the workspace and what the one last used has open, and the agents'
// asks, each answered by that page or given up after a while.

import {
	event,
	type FacetHost,
	lit,
	method,
	obj,
	type PiRoamPrincipal,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { workspacePlugin } from "../plugin.ts";
import { Desk, DeskAct, DeskAnswer, DeskAsked, DeskDid, DeskId, DeskText, DeskTold } from "./contract.ts";

/** How long a page has to answer: past it the page is taken for closed. */
const ANSWER_MS = 5_000;

/** How long an ask waits for a first page: a session's worker often starts with the message that asks. */
const ARRIVE_MS = 2_000;

/** Nobody has the workspace open. */
const NoPage = obj({ kind: lit("none") });

/** The worker's one desk. */
export const DeskNow = workspacePlugin.local("desk-now", {
	version: 1,
	params: {},
	members: {
		asked: event(DeskAsked),
		tell: method(DeskTold),
		leave: method(obj({ page: DeskId })),
		did: method(DeskDid),
		/** What the page last used shows. */
		now: method(obj({}), union([NoPage, obj({ kind: lit("page"), text: DeskText })])),
		/** Asks that page, and answers what it says. */
		ask: method(DeskAct, union([NoPage, DeskAnswer])),
	},
});

/** Serves the desk. */
export function serveDesk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DeskNow, (_params, self) => {
		const asked = self.events<{ page: string; call: string; act: DeskAct }>();
		/** The pages by their ids, the last one to tell last. */
		const pages = new Map<string, string | null>();
		const waiting = new Map<string, (answer: DeskAnswer) => void>();
		/** Called as a page tells. */
		const arrivals = new Set<() => void>();
		/** The page last used, awaited a moment when there is none. */
		const last = async (): Promise<readonly [string, string | null] | undefined> => {
			const now = [...pages].at(-1);
			if (now !== undefined) return now;
			const { promise, resolve } = Promise.withResolvers<void>();
			arrivals.add(resolve);
			const timer = setTimeout(resolve, ARRIVE_MS);
			await promise;
			clearTimeout(timer);
			arrivals.delete(resolve);
			return [...pages].at(-1);
		};
		return {
			asked,
			tell: async ({ page, text }) => {
				pages.delete(page);
				pages.set(page, text);
				for (const arrived of arrivals) arrived();
				return null;
			},
			leave: async ({ page }) => {
				pages.delete(page);
				return null;
			},
			did: async ({ call, answer }) => {
				waiting.get(call)?.(answer);
				return null;
			},
			now: async () => {
				const page = await last();
				return page === undefined ? { kind: "none" } : { kind: "page", text: page[1] };
			},
			ask: async (act) => {
				for (;;) {
					const page = (await last())?.[0];
					if (page === undefined) return { kind: "none" };
					const call = uuidv7();
					const { promise, resolve } = Promise.withResolvers<DeskAnswer | undefined>();
					waiting.set(call, resolve);
					const timer = setTimeout(resolve, ANSWER_MS);
					asked.emit({ page, call, act });
					const answer = await promise;
					clearTimeout(timer);
					waiting.delete(call);
					if (answer !== undefined) return answer;
					// Closed without a word: the page used before it is asked next.
					pages.delete(page);
				}
			},
		};
	});
	host.serve(
		Desk,
		(_params, _principal, _admitted, self) => {
			const desk = self.get(DeskNow, {});
			return {
				asked: () => desk.asked,
				tell: (told, ctx) => desk.tell(told, ctx),
				leave: (told, ctx) => desk.leave(told, ctx),
				did: (did, ctx) => desk.did(did, ctx),
			};
		},
		{ admit: admitBySessionAccess(Desk) },
	);
}
