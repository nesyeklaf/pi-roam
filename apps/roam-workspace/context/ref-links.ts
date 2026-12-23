// The `workspace://` addresses the agent writes in an answer, made links in the workspace's chat: Pi Roam draws them as
// code, since an answer links only web addresses. Each code span that is exactly one address gets a link's role, its key
// and its press; the text stays the agent's. Marked from outside, as no part of an answer's drawing is a plugin's to
// replace, so it follows the transcript's changes.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useEffect } from "react";
import { opening } from "./ref-web.tsx";

const MARK = "data-workspace-link";

/** Links the addresses below `root`, opened in `side`, relative paths at `location`. */
export function useRefLinks(
	root: RefObject<HTMLElement | null>,
	side: SessionSide | undefined,
	location: Location | undefined,
): void {
	useEffect(() => {
		const within = root.current;
		if (within === null || side === undefined) return;
		const mark = (node: Node): void => {
			if (!(node instanceof HTMLElement)) return;
			const spans = node.tagName === "CODE" ? [node] : node.querySelectorAll("code");
			for (const span of spans) {
				if (!span.textContent?.startsWith("workspace://") || opening(span.textContent, location) === undefined)
					continue;
				span.setAttribute(MARK, "");
				span.setAttribute("role", "link");
				span.tabIndex = 0;
			}
		};
		mark(within);
		const observer = new MutationObserver((changes) => {
			for (const { target, addedNodes } of changes) {
				for (const node of addedNodes) mark(node);
				// An answer arriving word by word: its code span is there before the address in it is whole.
				const span = (target instanceof Element ? target : target.parentElement)?.closest("code");
				if (span) mark(span);
			}
		});
		observer.observe(within, { childList: true, subtree: true, characterData: true });
		const press = (event: MouseEvent | KeyboardEvent): void => {
			if (event instanceof KeyboardEvent && event.key !== "Enter") return;
			const span = event.target instanceof Element ? event.target.closest(`[${MARK}]`) : null;
			const open = span === null ? undefined : opening(span.textContent ?? "", location);
			if (open === undefined) return;
			event.preventDefault();
			open(side);
		};
		within.addEventListener("click", press);
		within.addEventListener("keydown", press);
		return () => {
			observer.disconnect();
			within.removeEventListener("click", press);
			within.removeEventListener("keydown", press);
		};
	}, [root, side, location]);
}
