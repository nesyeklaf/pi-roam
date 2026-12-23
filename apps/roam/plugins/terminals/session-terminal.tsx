// One terminal of a session for another plugin's page (`SessionTerminal`): the pane's own live view (`terminal-view.tsx`)
// over the session's `Terminals`, without the pane's list, switcher and footer, so a page can place several at once. The
// person's access to the terminal's machine decides what it carries, as in the pane: keyed by it, a change of the access
// is another session of the view.

import { ErrorLine, NotAvailable, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import type { SessionTerminalProps } from "./contract.web.ts";
import { Terminals } from "./own.ts";
import { TerminalView } from "./terminal-view.tsx";
import { useViewConnection } from "./view-connection.ts";

/** What it reads of the session's `Terminals`: the list, for the terminal's machine and its program's run. */
const TERMINALS_READ = ["terminals"] as const;

/** Terminal `terminal` of `session`, live (see the file's head); "Not available" once it is no longer listed. */
export function SessionTerminalView({ session, terminal }: SessionTerminalProps) {
	const hold = useHeld(Terminals, { session }, TERMINALS_READ);
	const machines = useMachines(session);
	const connection = useViewConnection();
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return hold.why === undefined ? <NotAvailable /> : <ErrorLine text={hold.why} />;
	if (hold.kind === "loading" || machines.kind === "loading") return null;
	const row = hold.held.data.terminals.rows.find((each) => each.terminal === terminal);
	if (row === undefined) return <NotAvailable />;
	// Without a list of machines or a row in it: no access, drawn too, as its attach is refused with the rule's words.
	const access =
		(machines.kind === "ready"
			? machines.rows.find((each) => each.machine === row.location.machine)?.access
			: undefined) ?? "none";
	return (
		<TerminalView
			access={access === "use" ? "use" : "read"}
			key={`${terminal}:${access}`}
			offerFit={connection.offer}
			onState={connection.tell}
			run={row.run}
			terminal={terminal}
			terminals={hold.held.plain}
		/>
	);
}
