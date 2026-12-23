// The composer's `context` parts (`ComposerParts`), above the field: each shows what it adds to the next send and gives
// it when the send leaves (`ComposerContext.take`), so what goes is what showed. Only in a session, where a send reaches
// its agent at once; a new-session screen has none.

import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { memo, useCallback, useEffect } from "react";
import { type ComposerContext, type ComposerPart, ComposerParts } from "./contract.web.ts";

/** What each `context` part shown reported, by the part's name. */
export type Contexts = Map<string, ComposerContext>;

/** The `context` parts, each keeping its report in `contexts` while it shows. */
export const ContextParts = memo(function ContextParts({
	where,
	contexts,
}: {
	readonly where: MentionWhere;
	readonly contexts: Contexts;
}) {
	const parts = useRegistry(ComposerParts);
	return [...(parts?.values() ?? [])].map(({ value }) =>
		value.slot === "context" ? (
			<ContextPart
				component={value.component}
				contexts={contexts}
				key={value.part}
				name={value.part}
				where={where}
			/>
		) : null,
	);
});

function ContextPart({
	name,
	component: Part,
	where,
	contexts,
}: {
	readonly name: string;
	readonly component: Extract<ComposerPart, { readonly slot: "context" }>["component"];
	readonly where: MentionWhere;
	readonly contexts: Contexts;
}) {
	const report = useCallback(
		(context: ComposerContext | undefined) => {
			if (context === undefined) contexts.delete(name);
			else contexts.set(name, context);
		},
		[contexts, name],
	);
	// A part that went (its plugin off, the conversation left) adds nothing to a later send.
	useEffect(() => () => void contexts.delete(name), [contexts, name]);
	return <Part report={report} where={where} />;
}

/**
 * What the parts add to the send leaving now: `with` puts it after the message's words, on a line of its own; `back`
 * gives it back to its parts, for a send that didn't go.
 */
export function takeContext(contexts: Contexts): {
	readonly with: (parts: readonly SendPart[]) => readonly SendPart[];
	readonly back: () => void;
} {
	const taken = [...contexts.values()].map((context) => context.take());
	const added = taken.flatMap(({ parts }) => parts).flatMap((part, index) => [index === 0 ? "\n" : " ", part]);
	return {
		with: (parts) => (added.length === 0 ? parts : [...parts, ...added]),
		back: () => {
			for (const each of taken) each.back();
		},
	};
}
