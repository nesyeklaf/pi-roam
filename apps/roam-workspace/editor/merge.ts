// Three texts merged: what the person typed and what came to the disk since, both from the same base. Pure. Changes of
// different lines both stay; changes touching the same or neighbouring lines are a conflict, never decided here.

import { diff } from "@codemirror/merge";
import { ChangeSet, type ChangeSpec, type Text } from "@codemirror/state";

/** The merge: the changes that bring `theirs`' into `mine`, or a conflict. */
export type Merged = { readonly kind: "merged"; readonly changes: ChangeSet } | { readonly kind: "conflict" };

type Range = { readonly from: number; readonly to: number };

/** How far the comparison looks before it takes a coarser answer: still right, larger pieces. */
const EFFORT = { scanLimit: 5_000, timeout: 500 };

/** Brings what changed from `base` to `theirs` into `mine`, which was changed from `base` too. */
export function merged(base: Text, mine: Text, theirs: Text): Merged {
	const ours = changed(base, mine);
	const other = changed(base, theirs);
	const lines = (specs: readonly ChangeSpec[]) => specs.map((spec) => linesOf(base, spec as Range));
	const [mineLines, theirLines] = [lines(ours), lines(other)];
	// Neighbouring lines too: an edit beside another is seldom meant without having seen it.
	if (mineLines.some((a) => theirLines.some((b) => a.from <= b.to + 1 && b.from <= a.to + 1)))
		return { kind: "conflict" };
	return { kind: "merged", changes: ChangeSet.of([...other], base.length).map(ChangeSet.of([...ours], base.length)) };
}

/** The changes from `before` to `after`, as small as they can be told. */
export function changed(before: Text, after: Text): readonly ChangeSpec[] {
	return diff(before.toString(), after.toString(), EFFORT).map(({ fromA, toA, fromB, toB }) => ({
		from: fromA,
		to: toA,
		insert: after.slice(fromB, toB),
	}));
}

function linesOf(text: Text, { from, to }: Range): Range {
	return { from: text.lineAt(from).number, to: text.lineAt(to).number };
}
