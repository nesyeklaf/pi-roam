// What the page knows of the session's web pages, kept while it lives, so the tabs, the context and the references read it
// without a hold of their own. Written by `watch-pages.tsx` alone.

import type { View } from "../core/layout.ts";
import { SURFACE } from "../core/presets.ts";
import type { PageId, PageRow } from "./contract.ts";

/** The browser view of `page`, or the one offering pages. */
export function pageView(page?: PageId): View {
	return { surface: SURFACE.browser, tabs: "each", piece: page === undefined ? [] : [page] };
}

/** The page `view` shows, if it shows one. */
export function pageOf(view: View): PageId | undefined {
	// Checked where it is used: the server refuses an id that is no page of the session.
	return view.surface === SURFACE.browser ? (view.piece[0] as PageId | undefined) : undefined;
}

/** What a page is called: its title, else its host. */
export function pageName({ title, url }: Pick<PageRow, "title" | "url">): string {
	if (title !== "") return title;
	return url === "about:blank" ? "" : (URL.parse(url)?.host ?? url);
}

class PagesNow {
	#now: ReadonlyMap<PageId, PageRow> = new Map();
	readonly #listeners = new Set<() => void>();

	/** Calls `listener` at each change, until the answer is called. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** The pages of the session shown; another map at each change. */
	readonly all = (): ReadonlyMap<PageId, PageRow> => this.#now;

	set(rows: readonly PageRow[]): void {
		this.#now = new Map(rows.map((row) => [row.page, row]));
		for (const listener of this.#listeners) listener();
	}
}

/** The page's web pages. */
export const pagesNow = new PagesNow();
