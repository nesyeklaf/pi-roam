// "Search workspace" in ⌘K: the workspace's views, and for a typed query what every `@` source finds from this session
// (its files, its terminals, what is open, things and people), opened in the workspace. ⌘K's own search has no session,
// so it leaves out whatever opens beside one; this page has the session's area to open it in.

import { SearchDialog } from "@earendil-works/elanor-react";
import type { JsonValue, MessageData, SessionId, TableItem } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { type MentionWhere, rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	type Command,
	ErrorLine,
	SearchIcon,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import {
	type Found,
	groupOrder,
	groupRank,
	type ListGroup,
	type ListReport,
	type MentionTypeEntry,
	MentionTypes,
	type OpenAt,
	useReportedList,
} from "@earendil-works/pi-roam/v1/web/mentions";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, memo, useCallback, useMemo } from "react";
import type { Surface } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import { INSIDE_MIN, SearchInside } from "../search/search-inside.tsx";

/** Search workspace: a ⌘K page, also offered for what was typed there. */
export const SearchWorkspace: Command = {
	id: workspacePlugin.id("search"),
	title: messages.message("search"),
	icon: SearchIcon,
	keys: ["mod+shift+p"],
	forQuery: {
		title: (query) => messages.message("searchFor", query),
		placeholder: messages.message("searchPlaceholder"),
	},
};

/** What the page searches and where it opens what is picked. */
export type SearchPageProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	/** Where the conversation works. */
	readonly location: Location | undefined;
	readonly surfaces: readonly Surface[];
	readonly side: SessionSide;
	readonly openSurface: (surface: Surface) => void;
};

/** The page: views by their title, then each source's group once something is typed. */
export function SearchPage({ session, conversation, location, surfaces, side, openSurface }: SearchPageProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const query = useCommandMenuQuery().trim();
	const where = useMemo<MentionWhere>(
		() => ({ workspace: session, session, ...(conversation === undefined ? {} : { conversation }) }),
		[session, conversation],
	);
	const views = surfaces.filter(({ title }) => rankLabel(query, text(title)) > 0);
	return (
		<>
			{views.length === 0 ? null : (
				<CommandGroup title={messages.message("views")}>
					{views.map((surface) => (
						<CommandItem
							icon={surface.icon}
							key={surface.surface}
							onPick={() => openSurface(surface)}
							title={text(surface.title)}
						/>
					))}
				</CommandGroup>
			)}
			{query === "" ? null : (
				<>
					<Results
						none={views.length === 0 ? t(query.length < INSIDE_MIN ? "searchNothing" : "searchNoName") : ""}
						query={query}
						side={side}
						where={where}
					/>
					<SearchInside location={location} query={query} session={session} side={side} />
				</>
			)}
		</>
	);
}

type Row = {
	readonly key: string;
	readonly label: string;
	readonly hint: string | undefined;
	readonly icon: ComponentType;
	readonly score: number;
	readonly at: OpenAt;
};

type Source = {
	readonly key: string;
	readonly component: NonNullable<MentionTypeEntry["page"]["source"]>;
	readonly entry: MentionTypeEntry;
};

/** How many items a source's group shows. */
const LIMITS = { group: 10, step: 10 } as const;

function Results({
	query,
	where,
	side,
	none,
}: {
	readonly query: string;
	readonly where: MentionWhere;
	readonly side: SessionSide;
	/** What to say when nothing is found. */
	readonly none: string;
}) {
	const links = useLinks();
	const { t } = useMessages(messages);
	const types = useRegistry(MentionTypes);
	const groups = useMemo(() => groupsOf(types), [types]);
	const asked = useMemo(() => ({ query }), [query]);
	const { sources, reporterOf, shown, done } = useReportedList<Source, { readonly query: string }, Row, MessageData>(
		asked,
		groups,
		LIMITS,
	);
	const open = (at: OpenAt) => (at.kind === "side" ? at.show(side) : links.open(at.target, at.to));
	const current = shown?.asked.query === query;
	return (
		<>
			{sources.map((source) => (
				<TypeSource key={source.key} report={reporterOf(source)} source={source} query={query} where={where} />
			))}
			{shown?.groups.map((group) => (
				<CommandGroup key={group.key} title={group.title}>
					{group.items.map((row, index) => (
						<CommandItem
							disabled={!current || index >= group.found}
							hint={row.hint}
							icon={row.icon}
							key={row.key}
							onPick={() => open(row.at)}
							title={row.label}
						/>
					))}
				</CommandGroup>
			))}
			{shown?.errors.map((group) => (
				<CommandGroup key={group.key} title={group.title}>
					<ErrorLine text={group.error} />
				</CommandGroup>
			))}
			{(shown?.groups.length ?? 0) > 0 ? null : (
				<SearchDialog.Message role="status">{done ? none : t("searching")}</SearchDialog.Message>
			)}
		</>
	);
}

/** The types with a source and something to open, in the `@` list's groups and order. */
function groupsOf(
	types: ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined,
): readonly ListGroup<Source, MessageData>[] {
	const groups = new Map<
		string,
		{ key: string; title: MessageData; rank: number; plugin: string; sources: Source[] }
	>();
	for (const { value: entry, plugin } of types?.values() ?? []) {
		const component = entry.page.source;
		if (component === undefined || entry.page.open === undefined) continue;
		const key = entry.group === "own" ? entry.type.name : entry.group;
		const group = groups.get(key) ?? {
			key,
			title: entry.page.title,
			rank: groupRank(entry.group),
			plugin,
			sources: [],
		};
		group.sources.push({ key: entry.type.name, component, entry });
		groups.set(key, group);
	}
	return [...groups.values()].sort(groupOrder);
}

const TypeSource = memo(function TypeSource({
	source: { component: Component, entry },
	query,
	where,
	report,
}: {
	readonly source: Source;
	readonly query: string;
	readonly where: MentionWhere;
	readonly report: (found: ListReport<Row>) => void;
}) {
	const { open, icon } = entry.page;
	const mapped = useCallback(
		(found: Found<JsonValue>) => {
			const items = found.items.flatMap((item): Row[] => {
				const at = open?.(item.subject, item.label, where);
				if (at === undefined) return [];
				const { label, hint, score } = item;
				return [{ key: `${entry.type.name}:${item.key}`, label, hint, icon: item.icon ?? icon, score, at }];
			});
			report({ query: found.query, items, done: found.done, error: found.error });
		},
		[entry, open, icon, where, report],
	);
	return <Component base purpose="open" query={query} report={mapped} scope={where} where={where} />;
});
