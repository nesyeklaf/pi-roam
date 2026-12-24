// The plugin's contract for web facets: the registry of what a workspace pane can show.

import { collect, type FacetSelf, type MessageData, type SessionId, type TableItem } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { OnPiece } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { workspacePlugin } from "./plugin.ts";

/** What a surface is drawn with: the session, its main conversation, the surface's own piece and where its moves go. */
export type SurfaceProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
};

/**
 * What a pane can show. `surface` names it, `<plugin>.<short>`, as layouts store it. `tabs`: one tab whose piece moves, or a
 * tab per piece (an open file). `menu`: whether a pane's "+" offers it; one that only opens at something is left out there.
 * `keepMounted`: whether it stays mounted while another tab covers it.
 */
export type Surface = {
	readonly surface: string;
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly component: ComponentType<SurfaceProps>;
	readonly tabs: "one" | "each";
	readonly menu: boolean;
	readonly keepMounted: boolean;
	/** The tab's own title at `piece`; `undefined`: the surface's `title`. */
	readonly tabTitle?: (piece: readonly string[]) => string | undefined;
};

/** A problem in a file's text, by its places in it. */
export type Problem = {
	readonly from: number;
	readonly to: number;
	readonly severity: "error" | "warning" | "info" | "hint";
	readonly message: string;
};

/**
 * What a plugin knows of a language, asked with a file's text as it is in the editor: the seam for a language server.
 * `service` names it, `<plugin>.<short>`; `takes` says which files, by their full path.
 */
export type LanguageService = {
	readonly service: string;
	readonly takes: (path: string) => boolean;
	readonly complete?: (at: {
		readonly path: string;
		readonly text: string;
		readonly offset: number;
	}) => Promise<
		| { readonly from: number; readonly options: readonly { readonly label: string; readonly detail?: string }[] }
		| undefined
	>;
	readonly problems?: (file: { readonly path: string; readonly text: string }) => Promise<readonly Problem[]>;
};

/** Every language service, in plugin order. */
export const LanguageServices = workspacePlugin.registry<readonly LanguageService[], readonly LanguageService[]>(
	"language-services",
	{ version: 1 },
);

/** Adds `service` to what the editor asks. */
export function languageService(self: FacetSelf, service: LanguageService): void {
	collect(self, LanguageServices, [service]);
}

/** Every surface by its name, in plugin order (the first wins a name; a second is reported). */
export const Surfaces = workspacePlugin.registry<readonly Surface[], ReadonlyMap<string, TableItem<Surface>>>(
	"surfaces",
	{ version: 1 },
);

/** Adds `surface` to what a workspace pane can show. */
export function workspaceSurface(self: FacetSelf, surface: Surface): void {
	collect(self, Surfaces, [surface]);
}
