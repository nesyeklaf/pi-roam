// The composer's `context` parts (`composer-context.tsx`): a session's send carries what they give after its words, once,
// a refused send gives it back with its message, a part that shows nothing or went adds nothing, and a new-session
// screen shows none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, invalid, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { mentionPart, PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { type SendPart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Composer,
	type ComposerContext,
	type ComposerContextProps,
	composerPart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { worldPage } from "../../../test/world-page.tsx";

/** What the test's part gives the next send, and how often it was given back. */
const given = { parts: [] as ReturnType<typeof mentionPart>[], back: 0 };

/** The part: says what waits, gives it once and takes it back. */
function Part({ report, where }: ComposerContextProps) {
	useEffect(() => {
		const context: ComposerContext = {
			take: () => {
				const { parts } = given;
				given.parts = [];
				return {
					parts,
					back: () => {
						given.parts = parts;
						given.back++;
					},
				};
			},
		};
		report(context);
		return () => report(undefined);
	}, [report]);
	return <output data-test-context={where.session} />;
}

const facet = defineFacet((_host, self) =>
	composerPart(self, { slot: "context", part: "test.context", component: Part }),
);

/** A composer writing in a session (`inSession`) or where none is yet; the sends that reached it, answered by `answer`. */
async function composer(inSession: boolean, answer: () => Promise<null> = async () => null) {
	const { page, workspace } = await worldPage(
		{
			builtIns: ["things", "preferences", "transcript", "mentions", "providers"],
			facets: [{ name: "test-context", facet }],
		},
		async ({ team, place }) => ({ workspace: await place("Deploy fix", team, SessionWorkspace) }),
	);
	const sent: (readonly SendPart[])[] = [];
	page.render(
		<Composer
			draft="context"
			send={async (parts) => {
				sent.push(parts);
				return answer();
			}}
			where={inSession ? { workspace, session: sessionOf(workspace) } : { workspace: workspace as WorkspaceId }}
		/>,
	);
	const field = await page.screen.findByRole("textbox", { name: "Message" });
	const send = async (text: string) => {
		await page.user.click(field);
		await page.user.keyboard(text);
		await page.user.click(document.querySelector("[data-composer-send]")!);
	};
	return { page, sent, send, field };
}

const mention = (session: string) =>
	mentionPart(PartyMention, { kind: "agent", session: session as never }, "The console");

describe("the composer's context parts", () => {
	it("add their mentions after a send's words, once", async () => {
		const { page, sent, send } = await composer(true);
		await waitFor(() => assert.ok(document.querySelector("[data-test-context]") !== null));
		const [a, b] = [mention("a"), mention("b")];
		given.parts = [a, b];
		await send("Look");
		await waitFor(() => assert.equal(sent.length, 1));
		assert.deepEqual(sent[0], ["Look", "\n", a, " ", b]);
		await send("Again");
		await waitFor(() => assert.equal(sent.length, 2));
		assert.deepEqual(sent[1], ["Again"]);
		assert.deepEqual(page.errors, []);
	});

	it("get them back with a refused send's message", async () => {
		const { sent, send, field } = await composer(true, () => Promise.reject(invalid("args", "no")));
		await waitFor(() => assert.ok(document.querySelector("[data-test-context]") !== null));
		const parts = [mention("a")];
		given.parts = parts;
		given.back = 0;
		await send("Look");
		await waitFor(() => assert.equal(given.back, 1));
		assert.equal(sent.length, 1);
		assert.equal(given.parts, parts);
		await waitFor(() => assert.equal(field.textContent, "Look"));
	});

	it("don't show where no session is, and add nothing there", async () => {
		const { sent, send } = await composer(false);
		given.parts = [mention("a")];
		await send("Look");
		await waitFor(() => assert.equal(sent.length, 1));
		assert.deepEqual(sent[0], ["Look"]);
		assert.equal(document.querySelector("[data-test-context]"), null);
	});
});
