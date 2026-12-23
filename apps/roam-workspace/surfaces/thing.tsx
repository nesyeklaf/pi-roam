// The surface for a thing of the session (a document, a board, a widget), by its id: its view as a tab shows it. Its own
// moves stay inside the pane.

import type { ThingId } from "@earendil-works/pi-roam/v1";
import { HostedView, NotAvailable } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { SurfaceProps } from "../contract.web.ts";

/** The thing `piece` names, seen from the session. */
export function ThingSurface({ session, piece }: SurfaceProps) {
	const [inner, setInner] = useState<readonly string[]>([]);
	const thing = piece[0];
	if (thing === undefined) return <NotAvailable />;
	return (
		<HostedView
			onPiece={setInner}
			piece={inner}
			// The piece is an id an open wrote; one that names nothing the reader sees shows "Not available".
			target={{ kind: "thing", workspace: session, thing: thing as ThingId }}
		/>
	);
}
