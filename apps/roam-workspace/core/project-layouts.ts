// Where a project's layouts are kept: per person, device and project (a stored page slot), each mode's arrangement as last
// left and the ones the person saved by name. Every session of the project opens in them.

import { workspaceWeb } from "../web-plugin.ts";
import { type Arrangement, parseArrangement } from "./layout.ts";

/** An arrangement the person saved, by its name. */
export type SavedLayout = { readonly name: string; readonly arrangement: Arrangement };

/** A project's layouts: each mode's arrangement (`null`: as it starts) and the saved ones, by name. */
export type ProjectLayouts = {
	readonly workspace: Arrangement | null;
	readonly review: Arrangement | null;
	readonly saved: readonly SavedLayout[];
};

/** Nothing arranged and nothing saved. */
export const NO_LAYOUTS: ProjectLayouts = { workspace: null, review: null, saved: [] };

/** Every project's layouts, a part per project (its workspace id). */
export const Layouts = workspaceWeb.pageSlot<ProjectLayouts>("layouts", {
	initial: NO_LAYOUTS,
	stored: { version: 1, parse: parseLayouts },
});

/** Stored layouts read back (browser storage, a trust boundary): a part that isn't one starts anew, the others stay. */
export function parseLayouts(value: unknown): ProjectLayouts | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { workspace, review, saved } = value as Record<string, unknown>;
	return {
		workspace: parseArrangement(workspace) ?? null,
		review: parseArrangement(review) ?? null,
		saved: savedLayouts(saved),
	};
}

/** The stored saved layouts in `value`: each with a name and an arrangement, the first of a name. */
function savedLayouts(value: unknown): readonly SavedLayout[] {
	if (!Array.isArray(value)) return [];
	const read = new Map<string, SavedLayout>();
	for (const entry of value) {
		if (typeof entry !== "object" || entry === null) continue;
		const { name, arrangement } = entry as Record<string, unknown>;
		const parsed = parseArrangement(arrangement);
		if (typeof name === "string" && name !== "" && parsed !== undefined && !read.has(name))
			read.set(name, { name, arrangement: parsed });
	}
	return [...read.values()];
}

/** `layouts` with `arrangement` saved as `name`, in the place of one of that name. */
export function withSaved(layouts: ProjectLayouts, name: string, arrangement: Arrangement): ProjectLayouts {
	const entry = { name, arrangement };
	const at = layouts.saved.findIndex((each) => each.name === name);
	const saved = at < 0 ? [...layouts.saved, entry] : layouts.saved.with(at, entry);
	return { ...layouts, saved };
}

/** `layouts` without the saved layout `name`. */
export function withoutSaved(layouts: ProjectLayouts, name: string): ProjectLayouts {
	return { ...layouts, saved: layouts.saved.filter((each) => each.name !== name) };
}
