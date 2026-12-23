// The plugin's page facet: the app, the mode switch, the commands, the surface for things and the permissions' settings.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CheckRow,
	command,
	DescriptionIcon,
	LockIcon,
	pageHold,
	requestForm,
	thingPage,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ContextBar } from "./context/context-bar.tsx";
import { POLICY_READ, PolicySettings } from "./context/policy-settings.tsx";
import { contextMentionPages } from "./context/ref-web.tsx";
import { SearchWorkspace } from "./context/search.tsx";
import { ActionApproval, PolicyKind, WORKSPACE_SWITCHES, WorkspaceApp, WorkspaceToolsKind } from "./contract.ts";
import { type Surface, Surfaces, workspaceSurface } from "./contract.web.ts";
import { LAYOUT_COMMANDS } from "./core/layout-menu.tsx";
import { ModeSwitch, OpenChat, OpenReview, OpenWorkspace } from "./core/mode-switch.tsx";
import { SURFACE } from "./core/presets.ts";
import { modeRoute } from "./core/route.ts";
import { MaximizePane, WorkspaceAppView } from "./core/workspace-app.tsx";
import { messages } from "./messages.ts";
import { workspacePlugin } from "./plugin.ts";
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
	thingPage(self, PolicyKind, {
		title: messages.message("policy"),
		icon: LockIcon,
		views: [],
		configuration: true,
		settings: { component: PolicySettings, read: POLICY_READ },
	});
	requestForm(self, ActionApproval);
	contextMentionPages(self);
	composerPart(self, { slot: "context", part: workspacePlugin.id("context-bar"), component: ContextBar });
	switchesPage(self, WorkspaceToolsKind, {
		makeRow: CheckRow,
		title: messages.message("tools"),
		icon: ViewColumn2Icon,
		switches: WORKSPACE_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { read: { label: messages.message("toolRead") } },
	});
	pageHold(self, ModeSwitch);
	for (const each of [
		OpenChat,
		OpenWorkspace,
		OpenReview,
		MaximizePane,
		SearchWorkspace,
		...Object.values(LAYOUT_COMMANDS),
	])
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
