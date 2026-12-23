// The plugin's worker facet, a session's agents' side: the policy's gate while they hold workspace permissions.

import { contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { againAll, againWhen, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { policyHooks } from "./context/gate.ts";
import { PolicyKind } from "./contract.ts";
import { workspacePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, workspacePlugin.id("policy"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		thingHarness(self, PolicyKind, (things) => {
			const readable = things.flatMap((held) => {
				const read = withTicks(held.ref, "read");
				return read === undefined ? [] : [read];
			});
			if (readable.length === 0) return {};
			return {
				hooks: policyHooks(
					session,
					readable.map((read) => read.rules.value),
					() => harness.value,
				),
				// A change gives the part again: a parked call is decided by the new rules at its next wake.
				again: againAll(...readable.map((read) => againWhen([read.rules], (rules) => rules))),
			};
		});
	});
});
