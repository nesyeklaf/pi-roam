// The plugin's page facet: the app, the mode switch, the commands and the surface for things.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, command, DescriptionIcon, pageHold, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import { WorkspaceApp } from "./contract.ts";
import { type Surface, Surfaces, workspaceSurface } from "./contract.web.ts";
import { LAYOUT_COMMANDS } from "./core/layout-menu.tsx";
import { ModeSwitch, OpenChat, OpenReview, OpenWorkspace } from "./core/mode-switch.tsx";
import { SURFACE } from "./core/presets.ts";
import { modeRoute } from "./core/route.ts";
import { MaximizePane, WorkspaceAppView } from "./core/workspace-app.tsx";
import { messages } from "./messages.ts";
import { ThingSurface } from "./surfaces/thing.tsx";

export default defineFacet((host, self) => {
	host.serve(Surfaces, {
		compose: (table, { report }) => collectedByKey<Surface>(table, (entry) => entry.surface, report),
	});
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: WorkspaceApp,
		title: messages.message("app"),
		icon: ViewColumn2Icon,
		component: WorkspaceAppView,
		route: modeRoute,
	});
	pageHold(self, ModeSwitch);
	for (const each of [OpenChat, OpenWorkspace, OpenReview, MaximizePane, ...Object.values(LAYOUT_COMMANDS)])
		command(self, each);
	workspaceSurface(self, {
		surface: SURFACE.thing,
		title: messages.message("thing"),
		icon: DescriptionIcon,
		component: ThingSurface,
		tabs: "each",
		menu: false,
		keepMounted: false,
	});
});
