// The browser's piece of an address: the web page shown, or none.

import { checkValue } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { PageId } from "./contract.ts";

/** The view's route shape: a page's id, or none. */
export const pageRoute: RouteShape<PageId | undefined> = {
	parse: ([page, ...rest]) => {
		if (page === undefined) return { value: undefined, inner: [] };
		// A segment of the address: checked against the brand's schema before it is taken as one.
		if (rest.length > 0 || checkValue(PageId, page) !== undefined) return undefined;
		return { value: page as PageId, inner: [] };
	},
	format: (page) => (page === undefined ? [] : [page]),
};
