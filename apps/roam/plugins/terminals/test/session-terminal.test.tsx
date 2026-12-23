// One terminal for another plugin's page (`session-terminal.tsx`), over two real terminals of a session on This device:
// both placed at once are live, each showing its own program's output only; for a person who may only watch the field is
// read-only; a terminal the session doesn't list is "Not available".
// roam-test: server plugins/terminals/test/terminals.server.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import type { TerminalId } from "../contract.ts";
import { SessionTerminalView } from "../session-terminal.tsx";
import { typeAsAgents } from "./terminals-case.node.ts";
import { terminalsPage } from "./terminals-page.tsx";

const view = (terminal: TerminalId) => document.querySelector(`[data-terminal="${terminal}"]`);
const screen = (terminal: TerminalId) => view(terminal)?.querySelector("[data-terminal-screen]")?.textContent ?? "";
const live = (terminal: TerminalId) => view(terminal)?.getAttribute("data-terminal-state") === "connected";

describe("a session's terminal by itself", () => {
	it("shows two at once, each its own program's output", async () => {
		const { page, session, terminals } = await terminalsPage({ count: 2 });
		const [one, two] = terminals as [TerminalId, TerminalId];
		page.render(
			<>
				<SessionTerminalView session={session} terminal={one} />
				<SessionTerminalView session={session} terminal={two} />
			</>,
		);
		await waitFor(() => assert.ok(live(one) && live(two)));
		await typeAsAgents(session, one, "echo one-$((6*7))", "one-42");
		await typeAsAgents(session, two, "echo two-$((6*8))", "two-48");
		await waitFor(() => assert.ok(screen(one).includes("one-42") && screen(two).includes("two-48")));
		assert.equal(screen(one).includes("two-48"), false);
		assert.equal(screen(two).includes("one-42"), false);
	});

	it("takes no keys from a person who may only watch", async () => {
		const { page, session, terminals } = await terminalsPage({ count: 1, access: "read" });
		const [one] = terminals as [TerminalId];
		page.render(<SessionTerminalView session={session} terminal={one} />);
		await waitFor(() => assert.ok(live(one)));
		assert.equal(view(one)?.querySelector<HTMLTextAreaElement>("[data-terminal-input]")?.readOnly, true);
	});

	it("says a terminal the session doesn't list is not available", async () => {
		const { page, session } = await terminalsPage();
		page.render(<SessionTerminalView session={session} terminal={"gone" as TerminalId} />);
		await waitFor(() => assert.ok(document.body.textContent?.includes("Not available")));
		assert.ok(document.querySelector("[data-terminal]") === null);
	});
});
