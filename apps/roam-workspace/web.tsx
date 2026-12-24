// The plugin's page facet: the app, the mode switch, the commands, the surface for things and the permissions' settings.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CheckRow,
	CodeIcon,
	command,
	DescriptionIcon,
	FolderOpenIcon,
	LockIcon,
	NeurologyIcon,
	PublicIcon,
	pageHold,
	requestForm,
	TerminalIcon,
	thingPage,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BrowserPaneView, BrowserSurface } from "./browser/browser-surface.tsx";
import { BrowserPane } from "./browser/contract.web.ts";
import { pageRoute } from "./browser/page-route.ts";
import { ContextBar } from "./context/context-bar.tsx";
import { POLICY_READ, PolicySettings } from "./context/policy-settings.tsx";
import { contextMentionPages } from "./context/ref-web.tsx";
import { SearchWorkspace } from "./context/search.tsx";
import { ActionApproval, PolicyKind, WORKSPACE_SWITCHES, WorkspaceApp, WorkspaceToolsKind } from "./contract.ts";
import { LanguageServices, type Surface, Surfaces, workspaceSurface } from "./contract.web.ts";
import { LAYOUT_COMMANDS } from "./core/layout-menu.tsx";
import { ModeSwitch, OpenChat, OpenReview, OpenWorkspace } from "./core/mode-switch.tsx";
import { SURFACE } from "./core/presets.ts";
import { modeRoute } from "./core/route.ts";
import { MaximizePane, WorkspaceAppView } from "./core/workspace-app.tsx";
import { CompareFile, FollowAgent, SaveFile } from "./editor/editor-commands.tsx";
import { EditorSurface } from "./editor/editor-surface.tsx";
import { ExplorerSurface } from "./editor/explorer.tsx";
import { VaultMake } from "./knowledge/add-vault.tsx";
import { VaultKind } from "./knowledge/contract.ts";
import { NotesSurface } from "./knowledge/notes-surface.tsx";
import { VaultSettings } from "./knowledge/vault-settings.tsx";
import { VAULT_READ } from "./knowledge/vaults-now.ts";
import { messages } from "./messages.ts";
import { workspacePlugin } from "./plugin.ts";
import { ThingSurface } from "./surfaces/thing.tsx";
import { SearchOutput } from "./terminal/terminal-commands.tsx";
import { TerminalSurface } from "./terminal/terminal-surface.tsx";

export default defineFacet((host, self) => {
	host.serve(LanguageServices, { compose: (table) => table.flatMap(({ value }) => value) });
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
	thingPage(self, VaultKind, {
		title: messages.message("vault"),
		icon: NeurologyIcon,
		views: [],
		configuration: true,
		settings: { component: VaultSettings, read: VAULT_READ },
		make: { component: VaultMake },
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
		labels: {
			read: { label: messages.message("toolRead") },
			"browser-inspect": { label: messages.message("toolBrowserInspect") },
			inspect: { label: messages.message("toolInspect") },
			search: { label: messages.message("toolSearch") },
			open: { label: messages.message("toolOpen") },
			layout: { label: messages.message("toolLayout") },
			"knowledge-query": { label: messages.message("toolKnowledgeQuery") },
			"knowledge-write": { label: messages.message("toolKnowledgeWrite") },
			"browser-act": { label: messages.message("toolBrowserAct"), line: messages.message("toolBrowserActLine") },
		},
	});
	pageHold(self, ModeSwitch);
	for (const each of [
		OpenChat,
		OpenWorkspace,
		OpenReview,
		MaximizePane,
		SearchWorkspace,
		SaveFile,
		CompareFile,
		FollowAgent,
		SearchOutput,
		...Object.values(LAYOUT_COMMANDS),
	])
		command(self, each);
	workspaceSurface(self, {
		surface: SURFACE.files,
		title: messages.message("explorer"),
		icon: FolderOpenIcon,
		component: ExplorerSurface,
		tabs: "one",
		menu: true,
		keepMounted: true,
	});
	workspaceSurface(self, {
		surface: SURFACE.editor,
		title: messages.message("editor"),
		icon: CodeIcon,
		component: EditorSurface,
		tabs: "each",
		menu: false,
		keepMounted: false,
		tabTitle: (piece) => piece.at(-1),
	});
	workspaceSurface(self, {
		surface: SURFACE.terminals,
		title: messages.message("terminal"),
		icon: TerminalIcon,
		component: TerminalSurface,
		tabs: "each",
		menu: true,
		// Drawing it again attaches anew and loses the page's scrollback.
		keepMounted: true,
	});
	workspaceSurface(self, {
		surface: SURFACE.browser,
		title: messages.message("browser"),
		icon: PublicIcon,
		component: BrowserSurface,
		tabs: "each",
		menu: true,
		keepMounted: false,
	});
	self.contribute(SessionParts, [
		sidePart({
			token: BrowserPane,
			title: messages.message("browser"),
			icon: PublicIcon,
			component: BrowserPaneView,
			route: pageRoute,
			tabs: "each",
			opens: "open",
		}),
	]);
	workspaceSurface(self, {
		surface: SURFACE.notes,
		title: messages.message("notes"),
		icon: NeurologyIcon,
		component: NotesSurface,
		tabs: "one",
		menu: true,
		keepMounted: false,
	});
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
