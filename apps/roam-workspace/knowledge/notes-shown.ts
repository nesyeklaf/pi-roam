// What a session's notes view shows, kept while the page lives, so a press on a tag in a note can ask the view for it.

import type { View } from "../core/layout.ts";
import { SURFACE } from "../core/presets.ts";
import { workspaceWeb } from "../web-plugin.ts";
import type { VaultId } from "./contract.ts";

/** The faces of the notes view. */
export const NOTES_FACES = ["notes", "tags", "links", "graph"] as const;

/** A face of the notes view (see `NOTES_FACES`). */
export type NotesFace = (typeof NOTES_FACES)[number];

/** What the view shows: `vault` `null`: the nearest one. */
export const NotesShown = workspaceWeb.pageSlot<{
	readonly vault: VaultId | null;
	readonly view: NotesFace;
	readonly query: string;
}>("notes-shown", { initial: { vault: null, view: "notes", query: "" } });

/** The notes view. */
export function notesView(): View {
	return { surface: SURFACE.notes, tabs: "one", piece: [] };
}
