// Opening a terminal of the workspace where the conversation works. Its shell is set up as its tab appears
// (`watch-terminals.tsx`), so one opened by Pi Roam's own command is too.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Terminals } from "@earendil-works/pi-roam/v1/terminals";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { OpenHow } from "../core/layout.ts";
import { useWorkspace } from "../editor/workspace-context.ts";
import { terminalView } from "./terminals-now.ts";

/** Its first size; its view fits it to the pane at once. */
const SIZE = { cols: 80, rows: 24 };

/** Opens a new terminal of `session`: `open` undefined where the conversation works nowhere; the last refusal in words. */
export function useNewTerminal(session: SessionId): {
	readonly open: ((how: OpenHow) => void) | undefined;
	readonly pending: boolean;
	readonly error: string | undefined;
} {
	const hold = useHeld(Terminals, { session }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { run, pending, error } = useAction(held);
	const around = useWorkspace();
	const location = around?.location;
	const show = around?.open;
	const plain = held?.plain;
	const open = useMemo(() => {
		if (plain === undefined || location === undefined || show === undefined) return undefined;
		return (how: OpenHow) => {
			void run(async (ctx) => {
				const { terminal } = await plain.open({ at: location, size: SIZE }, ctx);
				show(terminalView(terminal), how);
			});
		};
	}, [plain, location, show, run]);
	return { open, pending, error };
}
