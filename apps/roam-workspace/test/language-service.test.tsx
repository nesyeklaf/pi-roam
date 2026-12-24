// A language service (`LanguageServices`, `editor/setup.ts`) in a real editor: its problems are marked, its completions
// offered beside the text's own words, and a file it doesn't take is not its to answer for. In a page, as CodeMirror needs one.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { completionStatus, currentCompletions, startCompletion } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { waitFor } from "@testing-library/dom";
import type { LanguageService } from "../contract.web.ts";
import { editorSetup, SERVICES, servicesOf } from "../editor/setup.ts";

const asked: string[] = [];
const SERVICE: LanguageService = {
	service: "test.service",
	takes: (path) => path.endsWith(".ts"),
	complete: async ({ path, offset }) => {
		asked.push(path);
		return { from: offset - 2, options: [{ label: "answerFromService" }] };
	},
	problems: async ({ text }) => [{ from: 0, to: text.length, severity: "error", message: "wrong" }],
};

function editor(path: string): EditorView {
	const view = new EditorView({
		parent: document.body,
		state: EditorState.create({ doc: "an", selection: { anchor: 2 }, extensions: editorSetup(path) }),
	});
	view.dispatch({ effects: SERVICES.reconfigure(servicesOf([SERVICE], path)) });
	return view;
}

describe("a language service", () => {
	it("marks its problems and offers its completions", async () => {
		const view = editor("/a.ts");
		await waitFor(() => assert.ok(view.dom.querySelector(".cm-lintRange-error") !== null), { timeout: 5_000 });
		startCompletion(view);
		await waitFor(() => assert.equal(completionStatus(view.state), "active"));
		assert.ok(currentCompletions(view.state).some(({ label }) => label === "answerFromService"));
		view.destroy();
	});

	it("is not asked about a file it doesn't take", async () => {
		asked.length = 0;
		const view = editor("/a.md");
		startCompletion(view);
		await new Promise((done) => setTimeout(done, 900));
		assert.deepEqual(asked, []);
		assert.ok(view.dom.querySelector(".cm-lintRange-error") === null);
		view.destroy();
	});
});
