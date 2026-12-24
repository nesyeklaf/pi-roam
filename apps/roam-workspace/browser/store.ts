// What stays of the browser when the server stops: each session's pages (address, title), its project's bookmarks and
// history. What a page holds besides, its cookies and stored data, is in the browser's own profile folder.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	SessionId,
	type Static,
	str,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { workspacePlugin } from "../plugin.ts";
import { Link, PageId } from "./contract.ts";

/** How many of a project's last pages are kept. */
const HISTORY_MAX = 2_000;

/** A session's page as it is kept. */
export const KeptPage = obj({ page: PageId, url: str(), title: str(), hidden: bool(), opener: str() });

/** A session's page as it is kept (see `KeptPage`). */
export type KeptPage = Static<typeof KeptPage>;

const Pages = workspacePlugin.table("browser-pages", {
	version: 1,
	columns: { session: SessionId, page: str(), url: str(), title: str(), hidden: bool(), opener: str() },
	key: ["session", "page"],
});

/** Which profile a session's pages use: its project's, from its first page on. */
const Profiles = workspacePlugin.table("browser-profiles", {
	version: 1,
	columns: { session: SessionId, profile: str() },
	key: ["session"],
});

const History = workspacePlugin.table("browser-history", {
	version: 1,
	columns: { profile: str(), id: str(), url: str(), title: str(), at: EpochMs },
	key: ["profile", "id"],
});

const Bookmarks = workspacePlugin.table("browser-bookmarks", {
	version: 1,
	columns: { profile: str(), url: str(), title: str(), at: EpochMs },
	key: ["profile", "url"],
});

const OF_PROFILE = obj({ profile: str() });

/** The one owner of the rows. */
export const BrowserStore = workspacePlugin.local("browser-store", {
	version: 1,
	params: {},
	members: {
		profile: method(obj({ session: SessionId }), union([str(), nul()])),
		setProfile: method(obj({ session: SessionId, profile: str() })),
		pages: method(obj({ session: SessionId }), arr(KeptPage)),
		put: method(obj({ session: SessionId, page: KeptPage })),
		remove: method(obj({ session: SessionId, page: PageId })),
		clear: method(obj({ session: SessionId })),
		visited: method(obj({ profile: str(), link: Link })),
		history: method(OF_PROFILE, arr(Link)),
		bookmarks: method(OF_PROFILE, arr(Link)),
		bookmark: method(obj({ profile: str(), link: Link, on: bool() })),
		forget: method(OF_PROFILE),
	},
});

/** Serves the store. */
export function serveBrowserStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BrowserStore, (_params, self) => {
		const pages = self.table(Pages);
		const profiles = self.table(Profiles);
		const history = self.table(History);
		const bookmarks = self.table(Bookmarks);
		return {
			profile: ({ session }, ctx) =>
				self.tx(async (tx) => (await tx.get(profiles, { session }))?.profile ?? null, ctx),
			setProfile: ({ session, profile }, ctx) =>
				self.tx(async (tx) => {
					tx.put(profiles, { session, profile });
					return null;
				}, ctx),
			pages: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const found: KeptPage[] = [];
					const oldestFirst = query(Pages)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.page, "asc");
					// Written from a `PageId` alone.
					for await (const { page, url, title, hidden, opener } of tx.rows(pages, oldestFirst))
						found.push({ page: page as PageId, url, title, hidden, opener });
					return found;
				}, ctx),
			put: ({ session, page }, ctx) =>
				self.tx(async (tx) => {
					tx.put(pages, { session, ...page });
					return null;
				}, ctx),
			remove: ({ session, page }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(pages, { session, page });
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(pages, (row) => eq(row.session, session));
					tx.delete(profiles, { session });
					return null;
				}, ctx),
			visited: ({ profile, link }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(history, (row) => and(eq(row.profile, profile), eq(row.url, link.url)));
					tx.put(history, { profile, id: uuidv7(), ...link, at: epochNow() });
					const ids: string[] = [];
					const oldestFirst = query(History)
						.where((row) => eq(row.profile, profile))
						.orderBy((row) => row.id, "asc");
					for await (const row of tx.rows(history, oldestFirst)) ids.push(row.id);
					for (const id of ids.slice(0, Math.max(0, ids.length - HISTORY_MAX)))
						tx.delete(history, { profile, id });
					return null;
				}, ctx),
			history: ({ profile }, ctx) =>
				self.tx(async (tx) => {
					const found: Link[] = [];
					const newestFirst = query(History)
						.where((row) => eq(row.profile, profile))
						.orderBy((row) => row.id, "desc");
					for await (const { url, title } of tx.rows(history, newestFirst)) found.push({ url, title });
					return found;
				}, ctx),
			bookmarks: ({ profile }, ctx) =>
				self.tx(async (tx) => {
					const found: (Link & { readonly at: number })[] = [];
					const all = query(Bookmarks)
						.where((row) => eq(row.profile, profile))
						.orderBy((row) => row.url, "asc");
					for await (const { url, title, at } of tx.rows(bookmarks, all)) found.push({ url, title, at });
					return found.sort((a, b) => a.at - b.at).map(({ url, title }) => ({ url, title }));
				}, ctx),
			bookmark: ({ profile, link, on }, ctx) =>
				self.tx(async (tx) => {
					if (on) tx.put(bookmarks, { profile, ...link, at: epochNow() });
					else tx.delete(bookmarks, { profile, url: link.url });
					return null;
				}, ctx),
			forget: ({ profile }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(history, (row) => eq(row.profile, profile));
					return null;
				}, ctx),
		};
	});
}
