// What the workspace's search finds inside things, below what it finds by name: lines of the project's files, notes near in
// meaning, commands by what they printed, and messages. Asked once typing rests, each on its own, so a slow one holds up
// nothing. A press opens the place itself.

import { SearchDialog } from "@earendil-works/elanor-react";
import { type Context, type MessageData, resolvedPath, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionSearch } from "@earendil-works/pi-roam/v1/search";
import {
	ChatBubbleIcon,
	DescriptionIcon,
	ErrorLine,
	NeurologyIcon,
	TerminalIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, CommandResultContent } from "@earendil-works/pi-roam/v1/web/commands";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type SessionSide, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { opening } from "../context/ref-web.tsx";
import { TreeFolder } from "../editor/contract.ts";
import { fileKey, openFiles } from "../editor/open-files.ts";
import { fileOfNote, vaultsNow } from "../knowledge/vaults-now.ts";
import { messages } from "../messages.ts";
import { terminalsNow } from "../terminal/terminals-now.ts";
import { searchPrinted } from "./terminal-text.ts";

/** How long typing rests before anything is searched. */
const TYPED_MS = 250;

/** How long a text has to be: a letter or two are in every file. */
export const INSIDE_MIN = 3;

/** How many finds each group shows. */
const SHOWN = { files: 20, notes: 6, terminals: 8, messages: 5 } as const;

type Props = {
	readonly session: SessionId;
	/** Where the conversation works: the folder whose files are searched. */
	readonly location: Location | undefined;
	readonly query: string;
	readonly side: SessionSide;
};

/** The groups for `query` (see the file's head). */
export function SearchInside({ session, location, query, side }: Props) {
	const [rested, setRested] = useState("");
	useEffect(() => {
		const timer = setTimeout(() => setRested(query.slice(0, 500)), TYPED_MS);
		return () => clearTimeout(timer);
	}, [query]);
	if (rested.length < INSIDE_MIN) return null;
	return (
		<>
			<InFiles location={location} query={rested} session={session} side={side} />
			<ByMeaning query={rested} side={side} />
			<InTerminals query={rested} side={side} />
			<InMessages query={rested} />
		</>
	);
}

type Row = { readonly key: string; readonly title: string; readonly hint: string; readonly open: () => void };

function Group({
	title,
	icon,
	rows,
	more,
	error,
}: {
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly rows: readonly Row[];
	readonly more?: string | undefined;
	readonly error?: string | undefined;
}) {
	if (rows.length === 0 && error === undefined) return null;
	return (
		<CommandGroup title={title}>
			{rows.map(({ key, title: words, hint, open }) => (
				<CommandItem hint={hint} icon={icon} key={key} onPick={open} title={words} />
			))}
			{more === undefined ? null : <SearchDialog.Message>{more}</SearchDialog.Message>}
			<ErrorLine text={error} />
		</CommandGroup>
	);
}

/** What `ask` answers, the last answer standing until the next; `undefined` before the first. */
function useAnswer<T>(ask: ((ctx: Context) => Promise<T>) | undefined) {
	const { overlap, error } = useAction();
	const [answer, setAnswer] = useState<T>();
	useEffect(() => {
		if (ask === undefined) return;
		let left = false;
		void overlap(ask).then((asked) => {
			if (!left && asked.kind === "done") setAnswer(() => asked.value);
		});
		return () => {
			left = true;
		};
	}, [ask, overlap]);
	return { answer, error };
}

function InFiles({ location, query, session, side }: Props) {
	const { t } = useMessages(messages);
	const params = useMemo(
		() =>
			location === undefined ? undefined : { workspace: session, machine: location.machine, path: location.folder },
		[session, location],
	);
	const hold = useHeld(TreeFolder, params, []);
	const search = hold.kind === "ready" ? hold.held.plain.search : undefined;
	const ask = useMemo(
		() => (search === undefined ? undefined : (ctx: Context) => search({ query }, ctx)),
		[search, query],
	);
	const { answer, error } = useAnswer(ask);
	if (location === undefined || answer === undefined)
		return error === undefined ? null : (
			<Group error={error} icon={DescriptionIcon} rows={[]} title={messages.message("inFiles")} />
		);
	if (answer.kind === "none")
		return (
			<Group
				error={t("filesNotSearched", answer.why)}
				icon={DescriptionIcon}
				rows={[]}
				title={messages.message("inFiles")}
			/>
		);
	const rows = answer.lines.slice(0, SHOWN.files).map(({ path, line, text }): Row => {
		const file = { machine: location.machine, path: resolvedPath(location.folder, path) ?? path };
		return {
			key: `${path}\n${line}`,
			title: text || path,
			hint: `${path}:${line}`,
			open: () => {
				openFiles.reveal(fileKey(file), { line });
				side.open(FilePane, file, { pending: true });
			},
		};
	});
	const more = answer.partial || answer.lines.length > rows.length ? t("searchPartial") : undefined;
	return <Group error={error} icon={DescriptionIcon} more={more} rows={rows} title={messages.message("inFiles")} />;
}

function ByMeaning({ query, side }: Pick<Props, "query" | "side">) {
	const vaults = useSyncExternalStore(vaultsNow.subscribe, vaultsNow.all);
	const ask = useCallback(
		async (ctx: Context) => {
			const found = await Promise.all(
				(vaults ?? [])
					.filter(({ embeddings }) => embeddings !== null)
					.map(async (vault) => {
						const near = await vault.read.similar({ query, limit: SHOWN.notes }, ctx);
						return (near?.hits ?? []).map((hit) => ({ hit, file: fileOfNote(vault, hit.path) }));
					}),
			);
			return found.flat();
		},
		[vaults, query],
	);
	const { answer = [], error } = useAnswer(ask);
	const rows = answer.map(
		({ hit: { name, quote, path, line }, file }): Row => ({
			key: fileKey(file),
			title: name,
			hint: quote || path,
			open: () => {
				if (line !== null) openFiles.reveal(fileKey(file), { line });
				side.open(FilePane, file, { pending: true });
			},
		}),
	);
	return <Group error={error} icon={NeurologyIcon} rows={rows} title={messages.message("similarNotes")} />;
}

function InTerminals({ query, side }: Pick<Props, "query" | "side">) {
	const terminals = useSyncExternalStore(terminalsNow.subscribe, terminalsNow.all);
	const rows = useMemo(
		() =>
			[...terminals]
				.flatMap(([terminal, now]) =>
					searchPrinted(terminal, now, query).map(
						({ uri, name, quote }): Row => ({
							key: uri,
							title: quote,
							hint: name || now.row.name || `Terminal ${now.row.number}`,
							open: () => opening(uri, undefined)?.(side),
						}),
					),
				)
				.slice(0, SHOWN.terminals),
		[terminals, query, side],
	);
	return <Group icon={TerminalIcon} rows={rows} title={messages.message("inTerminals")} />;
}

function InMessages({ query }: Pick<Props, "query">) {
	const hold = useHeld(SessionSearch, {}, []);
	const search = hold.kind === "ready" ? hold.held.plain.search : undefined;
	const ask = useMemo(
		() => (search === undefined ? undefined : (ctx: Context) => search({ query, limit: SHOWN.messages }, ctx)),
		[search, query],
	);
	const { answer = [] } = useAnswer(ask);
	if (answer.length === 0) return null;
	return (
		<CommandGroup title={messages.message("inMessages")}>
			{answer.map((hit) => (
				<TranscriptEntryLink
					conversation={hit.conversation}
					entry={hit.entry}
					key={`${hit.session}/${hit.entry}`}
					session={hit.session}
				>
					{(href) => (
						<SearchDialog.Result data-pi-roam-reactivate="" href={href}>
							<CommandResultContent icon={<ChatBubbleIcon />} timestamp={hit.messageAt}>
								{hit.place.title === "" ? hit.snippet : `${hit.place.title}: ${hit.snippet}`}
							</CommandResultContent>
						</SearchDialog.Result>
					)}
				</TranscriptEntryLink>
			))}
		</CommandGroup>
	);
}
