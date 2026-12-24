// Keeps `pagesNow` up to date for a session's workspace, and gives each page the agents or another page opened a tab, so
// nothing happens in a page that isn't in the grid. The tab opens behind what the person is doing.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import type { OpenHow, View } from "../core/layout.ts";
import { Browser, type PageId } from "./contract.ts";
import { pagesNow, pageView } from "./pages-now.ts";

const PAGES_READ = ["pages"] as const;

/** Watches `session`'s pages; draws nothing (see the file's head). */
export function WatchPages({
	session,
	open,
}: {
	readonly session: SessionId;
	readonly open: (view: View, how: OpenHow) => void;
}) {
	const hold = useHeld(Browser, { session }, PAGES_READ);
	const pages = hold.kind === "ready" ? hold.held.data.pages : undefined;
	/** The pages there as this began, and each one seen since. */
	const known = useRef<ReadonlySet<PageId>>(undefined);
	useEffect(() => {
		if (pages === undefined) return;
		pagesNow.set(pages);
		const before = known.current;
		known.current = new Set(pages.map(({ page }) => page));
		if (before === undefined) return;
		for (const { page, opener } of pages)
			if (!before.has(page) && opener !== "person") open(pageView(page), { focus: opener === "page" });
	}, [pages, open]);
	return null;
}
