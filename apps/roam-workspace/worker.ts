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
import { contextMentions, contextTools, type KeptOn } from "./context/ref-worker.ts";
import { PolicyKind, WORKSPACE_SWITCHES, WorkspaceToolsKind } from "./contract.ts";
import { serveDesk } from "./desk/desk-server.ts";
import { deskTools } from "./desk/desk-tools.ts";
import { serveAgentFiles, tellTouched } from "./editor/agent-files.ts";
import { PrivateNotes, VaultKind } from "./knowledge/contract.ts";
import { type HeldVault, knowledgeTools } from "./knowledge/knowledge-tools.ts";
import { isPrivatePath, privateHooks } from "./knowledge/private-notes.ts";
import { workspacePlugin } from "./plugin.ts";
import { searchTool } from "./search/search-tool.ts";

export default defineFacet((host, self) => {
	const passes: Passes = new Map();
	serveAgentFiles(host);
	serveDesk(host);
	contribute(host, workspacePlugin.id("tell-touched"), (self) => {
		const harness = self.registry(SessionHarness);
		tellTouched(self, () => harness.value);
	});
	switchesTools(self, WorkspaceToolsKind, {
		description:
			"What the person's workspace shows: see, search and arrange it, read files, changes, terminal output and snapshots by their workspace:// address, look at its browser and act in it, find and write notes.",
		names: WORKSPACE_SWITCHES,
		seed: "Workspace tools",
	});
	contribute(host, workspacePlugin.id("mentions"), (self) => {
		const notes = self.get(PrivateNotes, {});
		const keptOn: KeptOn = (machine, path) => isPrivatePath(notes.vaults.value, machine, path);
		contextMentions(self, self.registry(WorkerRuntime).value.session, keptOn);
	});
	let vaults: readonly HeldVault[] = [];
	contribute(host, workspacePlugin.id("vaults"), (self) => {
		thingHarness(self, VaultKind, (things) => {
			vaults = things;
			return {};
		});
	});
	contribute(host, workspacePlugin.id("private-notes-kept"), (self) => {
		const notes = self.get(PrivateNotes, {});
		const harness = self.registry(SessionHarness);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: workspacePlugin.id("private-notes"),
				hooks: privateHooks(
					() => notes.vaults.value,
					() => harness.value,
				),
			}),
		]);
	});
	contribute(host, workspacePlugin.id("tools"), (self) => {
		const notes = self.get(PrivateNotes, {});
		const keptOn: KeptOn = (machine, path) => isPrivatePath(notes.vaults.value, machine, path);
		const { session } = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		switchedTools(self, WorkspaceToolsKind, [
			...contextTools(session, () => harness.value, keptOn),
			...deskTools(() => harness.value, keptOn),
			searchTool(
				session,
				() => harness.value,
				() => vaults,
				keptOn,
			),
			...browserTools(session, passes),
			...knowledgeTools(() => vaults),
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
