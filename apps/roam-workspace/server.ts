// The plugin's server facet: the workspace permissions' rules, the approval request's type, the
// snapshots, the editor's files, the browsers, the vaults of notes, the tools' switches.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { serveBrowser } from "./browser/browser-server.ts";
import { serveBrowsers } from "./browser/browsers.ts";
import { serveBrowserStore } from "./browser/store.ts";
import { servePageSocket } from "./browser/watch-page.ts";
import { DEFAULT_POLICY, PolicyRules } from "./context/policy.ts";
import { SnapshotStore, serveSnapshots } from "./context/snapshots.ts";
import { ActionApproval, PolicyKind, WORKSPACE_SWITCHES, WorkspaceToolsKind } from "./contract.ts";
import { serveEditorFiles } from "./editor/files-server.ts";
import { serveMeaningStore } from "./knowledge/meaning-store.ts";
import { serveKnowledge } from "./knowledge/vault-server.ts";
import { serveVaultStore } from "./knowledge/vault-store.ts";
import { serveVaults } from "./knowledge/vaults.ts";
import { workspacePlugin } from "./plugin.ts";

/** Each permissions thing's rules. */
const Rules = workspacePlugin.thingValue(PolicyKind, "rules", {
	version: 1,
	schema: PolicyRules,
	empty: DEFAULT_POLICY,
});

/** The workspace tools' switches. */
const Switches = workspacePlugin.thingValue(WorkspaceToolsKind, "switches", switchesValue(WORKSPACE_SWITCHES));

export default defineFacet((host, self) => {
	serveRequestTypes(self, [ActionApproval]);
	serveSnapshots(host);
	serveEditorFiles(host);
	serveBrowserStore(host);
	serveBrowsers(host);
	serveBrowser(host);
	servePageSocket(host);
	serveVaultStore(host);
	serveMeaningStore(host);
	serveVaults(host);
	serveKnowledge(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(SnapshotStore, {})).clear({ session }, ctx);
	});
	serveToolSwitches(host, WorkspaceToolsKind, WORKSPACE_SWITCHES, Switches);
	thingServer(host, PolicyKind, {
		values: [Rules],
		implement: ({ thing, self }) => {
			const rules = Rules.at(self, thing);
			return {
				rules: () => rules.value,
				setRules: ({ rules: next }, ctx) => rules.update(() => next, ctx),
			};
		},
	});
});
