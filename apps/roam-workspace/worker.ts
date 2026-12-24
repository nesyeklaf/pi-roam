// The plugin's worker facet, a session's agents' side: what references become in a message, the workspace tools, and the
// policy's gate while the agents hold workspace permissions.

import { contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	HarnessPlugins,
	HeldThings,
	SessionHarness,
	switchedTools,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { browserTools } from "./browser/browser-tools.ts";
import { browserHook, type Passes, policyHooks } from "./context/gate.ts";
import { contextMentions, contextTools } from "./context/ref-worker.ts";
import { PolicyKind, WORKSPACE_SWITCHES, WorkspaceToolsKind } from "./contract.ts";
import { serveAgentFiles, tellTouched } from "./editor/agent-files.ts";
import { workspacePlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	const passes: Passes = new Map();
	serveAgentFiles(host);
	contribute(host, workspacePlugin.id("tell-touched"), (self) => {
		const harness = self.registry(SessionHarness);
		tellTouched(self, () => harness.value);
	});
	switchesTools(self, WorkspaceToolsKind, {
		description:
			"What the person's workspace shows: read files, changes, terminal output and snapshots by their workspace:// address, look at its browser and act in it.",
		names: WORKSPACE_SWITCHES,
		seed: "Workspace tools",
	});
	contribute(host, workspacePlugin.id("mentions"), (self) => {
		contextMentions(self, self.registry(WorkerRuntime).value.session);
	});
	contribute(host, workspacePlugin.id("tools"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		switchedTools(self, WorkspaceToolsKind, [
			...contextTools(session, () => harness.value),
			...browserTools(session, passes),
		]);
	});
	contribute(host, workspacePlugin.id("policy"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		const holding = self.registry(HeldThings);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: workspacePlugin.id("browser-gate"),
				hooks: [
					browserHook(
						session,
						() => (holding.value?.things.get(PolicyKind.name)?.length ?? 0) > 0,
						() => harness.value,
						passes,
					),
				],
			}),
		]);
		thingHarness(self, PolicyKind, (things) => {
			const readable = things.flatMap((held) => {
				const read = withTicks(held.ref, "read");
				return read === undefined ? [] : [read];
			});
			if (things.length === 0) return {};
			return {
				hooks: policyHooks(
					session,
					readable.map((read) => read.rules.value),
					() => harness.value,
					passes,
				),
				// A change gives the part again: a parked call is decided by the new rules at its next wake.
				again: againAll(...readable.map((read) => againWhen([read.rules], (rules) => rules))),
			};
		});
	});
});
