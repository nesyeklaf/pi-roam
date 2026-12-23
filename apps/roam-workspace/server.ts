// The plugin's server facet: the workspace permissions' rules and the approval request's type.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { DEFAULT_POLICY, PolicyRules } from "./context/policy.ts";
import { ActionApproval, PolicyKind } from "./contract.ts";
import { workspacePlugin } from "./plugin.ts";

/** Each permissions thing's rules. */
const Rules = workspacePlugin.thingValue(PolicyKind, "rules", {
	version: 1,
	schema: PolicyRules,
	empty: DEFAULT_POLICY,
});

export default defineFacet((host, self) => {
	serveRequestTypes(self, [ActionApproval]);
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
