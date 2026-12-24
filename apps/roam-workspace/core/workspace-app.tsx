// The workspace app: a session's chat and views in the pane grid, in Workspace or Review Mode (the app's piece). On a phone
// the grid shows one pane at a time under its chips, the same arrangement. What the agents show the people viewing the
// session opens here as in the coding app: behind, never taking the focus.

import { IconButton, Text } from "@earendil-works/elanor-react";
import { Pi, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, type Location, ShownThings } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import {
	AddIcon,
	AppCannotShow,
	type AppProps,
	type Command,
	Menu,
	OpenInFullIcon,
	type SidePartToken,
	useCommand,
	useEvents,
	useHeld,
	useMessages,
	useMessageText,
	useNames,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import {
	type Pane,
	type PaneGroupId,
	type PaneId,
	PaneLayout,
	zoomedGroup,
} from "@earendil-works/pi-roam/v1/web/layout";
import {
	MainConversationOf,
	type MainConversationTold,
	NOT_TOLD,
	useConversationLocation,
} from "@earendil-works/pi-roam/v1/web/sessions";
import { SubagentPane } from "@earendil-works/pi-roam/v1/web/subagents";
import {
	type OpenConversation,
	OpenConversationProvider,
	SessionCommands,
	type SessionComposerHandle,
	type SessionSide,
	SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PageId } from "../browser/contract.ts";
import { pageName, pageOf, pagesNow } from "../browser/pages-now.ts";
import { WatchPages } from "../browser/watch-pages.tsx";
import { PublishShown } from "../context/publish-shown.tsx";
import { SearchPage, SearchWorkspace } from "../context/search.tsx";
import { type Mode, WorkspaceApp } from "../contract.ts";
import type { Surface } from "../contract.web.ts";
import { AnswerDesk } from "../desk/answer-desk.tsx";
import { EditorCommands } from "../editor/editor-commands.tsx";
import { fileKey, fileOf, openFiles } from "../editor/open-files.ts";
import { type WorkspaceAround, WorkspaceContext } from "../editor/workspace-context.ts";
import { WatchVaults } from "../knowledge/watch-vaults.tsx";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import { ChatPane } from "../surfaces/chat.tsx";
import { TerminalCommands } from "../terminal/terminal-commands.tsx";
import { terminalTitle } from "../terminal/terminal-surface.tsx";
import { terminalOf, terminalsNow } from "../terminal/terminals-now.ts";
import { WatchTerminals } from "../terminal/watch-terminals.tsx";
import { type Arrangement, CHAT, type View } from "./layout.ts";
import { LayoutMenu } from "./layout-menu.tsx";
import { type SurfaceMap, useSurfaces } from "./surfaces.ts";
import { type ArrangementActions, addTo, useArrangement, useWorkspaceSide } from "./use-arrangement.ts";
import styles from "./workspace.module.css";

/** Maximize pane: the focused group fills the grid; run again, every pane is back. */
export const MaximizePane: Command = {
	id: workspacePlugin.id("maximize-pane"),
	title: messages.message("maximize"),
	icon: OpenInFullIcon,
	keys: ["mod+shift+e"],
};

/** The app: the workspace of the session in focus, else what to do. */
export function WorkspaceAppView({ focus, path, route }: AppProps<Mode>) {
	const { t } = useMessages(messages);
	const names = useNames();
	const last = path.at(-1);
	const above = path.at(-2);
	if (focus === null)
		return (
			<div className={styles.empty}>
				<Text>{t("pickSession")}</Text>
			</div>
		);
	if (focus.kind !== "workspace" || last?.kind !== SessionWorkspace.name)
		return <AppCannotShow app={WorkspaceApp} target={focus} />;
	// The path's last row is a session: its id is one.
	const session = focus.workspace as WorkspaceId & SessionId;
	const project = above?.workspace ?? session;
	return (
		<>
			{/* No sidebar names the session here, so the bar does, as in the coding app without its sidebar. */}
			<TitleBarTitle
				subtitle={above === undefined || above.kind === Pi.name ? undefined : names.place(above.kind, above.name)}
				title={<span data-workspace-title="">{names.place(last.kind, last.name)}</span>}
			/>
			<SessionWorkspaceView key={session} mode={route.value} project={project} session={session} />
		</>
	);
}

function SessionWorkspaceView({
	session,
	project,
	mode,
}: {
	readonly session: SessionId;
	readonly project: WorkspaceId;
	readonly mode: Mode;
}) {
	const [{ main }, tell] = useState<MainConversationTold>(NOT_TOLD);
	const { arrangement, saved, ready, act } = useArrangement(project, mode);
	const surfaces = useSurfaces();
	const side = useWorkspaceSide(act);
	const works = useConversationLocation(session, main);
	const location = works.kind === "ready" ? (works.chosen ?? undefined) : undefined;
	const composer = useRef<SessionComposerHandle>(null);
	const around = useMemo(
		(): WorkspaceAround => ({ composer, project, location, open: act.open, toChat: () => act.focus(CHAT) }),
		[project, location, act],
	);
	useShown(session, side);
	useCommand(MaximizePane, act.zoom);
	useCommand(
		SearchWorkspace,
		surfaces === undefined
			? undefined
			: () => ({
					page: (
						<SearchPage
							conversation={main}
							location={location}
							openSurface={({ surface, tabs }) => act.open({ surface, tabs, piece: [] }, { focus: true })}
							session={session}
							side={side}
							surfaces={[...surfaces.values()].filter((surface) => surface.menu)}
						/>
					),
				}),
	);
	const open = useCallback<OpenConversation>(
		(conversation) => {
			if (conversation === main) act.focus(CHAT);
			else side.open(SubagentPane, conversation);
		},
		[act, side, main],
	);
	return (
		<OpenConversationProvider value={open}>
			<SessionSideProvider value={side}>
				<WorkspaceContext value={around}>
					<div className={styles.workspace} data-workspace={mode} data-workspace-session={session}>
						<MainConversationOf onTold={tell} session={session} />
						<PublishShown
							arrangement={arrangement}
							location={location}
							mode={mode}
							session={session}
							surfaces={ready ? surfaces : undefined}
						/>
						<EditorCommands open={act.open} session={session} />
						<TerminalCommands focused={terminalIn(arrangement)} />
						<WatchTerminals arrangement={arrangement} open={act.open} session={session} />
						<WatchVaults session={session} />
						<WatchPages open={act.open} session={session} />
						<LayoutMenu
							act={act}
							mode={mode}
							saved={saved}
							zoomed={zoomedGroup(arrangement.tree) !== undefined}
						/>
						{!ready || surfaces === undefined ? null : (
							<AnswerDesk
								act={act}
								arrangement={arrangement}
								mode={mode}
								session={session}
								surfaces={surfaces}
							/>
						)}
						{/* Drawn once the stored layout is read: the first one would flash, and a press then would replace it. */}
						{!ready || surfaces === undefined ? null : (
							<Grid
								act={act}
								arrangement={arrangement}
								location={location}
								main={main}
								session={session}
								surfaces={surfaces}
							/>
						)}
						{main === undefined ? null : <SessionCommands conversation={main} session={session} />}
					</div>
				</WorkspaceContext>
			</SessionSideProvider>
		</OpenConversationProvider>
	);
}

/** The terminal in focus, when one is. */
function terminalIn({ views, focused }: Arrangement): TerminalId | undefined {
	const view = views[focused];
	return view === undefined ? undefined : terminalOf(view);
}

/** Opens what the agents show the people viewing `session`, without the focus. */
function useShown(session: SessionId, side: SessionSide): void {
	const hold = useHeld(ShownThings, { session }, []);
	const read = hold.kind === "ready" ? hold.held.can.read : undefined;
	useEvents(read?.shown, ({ value }) => side.open(value.thing, { focus: false }));
	useEvents(read?.shownPart, ({ value }) =>
		// A token is its part's name; the value is what that part's own route formats.
		side.open({ part: value.part } as SidePartToken<string>, value.value, { focus: false }),
	);
}

function Grid({
	session,
	main,
	arrangement,
	surfaces,
	act,
	location,
}: {
	readonly session: SessionId;
	readonly main: ConversationKey | undefined;
	readonly arrangement: ReturnType<typeof useArrangement>["arrangement"];
	readonly surfaces: SurfaceMap;
	readonly act: ArrangementActions;
	readonly location: Location | undefined;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { tree, views, focused } = arrangement;
	const dirty = useSyncExternalStore(openFiles.subscribe, openFiles.dirty);
	const titles = useTitles(views);
	const chat = useMemo(
		() => <ChatPane location={location} main={main} session={session} />,
		[location, main, session],
	);
	const panes = useMemo((): readonly Pane[] => {
		const shown: Pane[] = [{ pane: CHAT, title: t("chat"), closable: false, keepMounted: true, content: chat }];
		for (const [pane, view] of Object.entries(views) as [PaneId, View][]) {
			const surface = surfaces.get(view.surface);
			// Its plugin is away: the tree keeps its place, the grid leaves it out.
			if (surface === undefined) continue;
			const file = fileOf(view);
			shown.push({
				pane,
				title: `${file !== undefined && dirty.has(fileKey(file)) ? "● " : ""}${titles.get(pane) ?? surface.tabTitle?.(view.piece) ?? text(surface.title)}`,
				icon: surface.icon,
				closable: true,
				keepMounted: surface.keepMounted,
				content: (
					<SurfaceView act={act} main={main} pane={pane} piece={view.piece} session={session} surface={surface} />
				),
			});
		}
		return shown;
	}, [views, surfaces, chat, dirty, titles, t, text, act, main, session]);
	const offered = useMemo(
		() =>
			[...surfaces.values()].filter(
				(surface) =>
					surface.menu &&
					(surface.tabs === "each" || !Object.values(views).some((view) => view.surface === surface.surface)),
			),
		[surfaces, views],
	);
	const groupEnd = useCallback(
		(group: PaneGroupId) => (offered.length === 0 ? null : <AddView act={act} group={group} offered={offered} />),
		[offered, act],
	);
	return (
		<PaneLayout
			focused={focused}
			groupEnd={groupEnd}
			onChange={act.edit}
			onClose={act.close}
			onFocus={act.focus}
			panes={panes}
			tree={tree}
		/>
	);
}

/** The titles of the terminals' and web pages' tabs, by pane; the same map while none changed. */
function useTitles(views: Arrangement["views"]): ReadonlyMap<PaneId, string> {
	const { t } = useMessages(messages);
	const all = useSyncExternalStore(terminalsNow.subscribe, terminalsNow.all);
	const pages = useSyncExternalStore(pagesNow.subscribe, pagesNow.all);
	const titles = useMemo(() => {
		const found = new Map<PaneId, string>();
		for (const [pane, view] of Object.entries(views) as [PaneId, View][]) {
			const row = pages.get(pageOf(view) as PageId);
			const name = row === undefined ? "" : pageName(row);
			if (name !== "") found.set(pane, name.slice(0, 60));
			if (terminalOf(view) === undefined) continue;
			const title = terminalTitle(all, view.piece, (n) => t("terminalNumber", n));
			if (title !== undefined) found.set(pane, title);
		}
		return found;
	}, [all, pages, views, t]);
	const [kept, setKept] = useState(titles);
	const same = kept.size === titles.size && [...titles].every(([pane, title]) => kept.get(pane) === title);
	if (!same) setKept(titles);
	return same ? kept : titles;
}

/** One surface in its pane; memoized over its view, so another pane's change renders nothing of it. */
const SurfaceView = memo(function SurfaceView({
	surface,
	session,
	main,
	pane,
	piece,
	act,
}: {
	readonly surface: Surface;
	readonly session: SessionId;
	readonly main: ConversationKey | undefined;
	readonly pane: PaneId;
	readonly piece: readonly string[];
	readonly act: ArrangementActions;
}) {
	const { t } = useMessages(messages);
	const onPiece = useCallback((next: readonly string[]) => act.piece(pane, next), [act, pane]);
	return (
		<div className={styles.surface} data-workspace-surface={surface.surface}>
			{main === undefined ? (
				<Text>{t("loading")}</Text>
			) : (
				<surface.component conversation={main} onPiece={onPiece} piece={piece} session={session} />
			)}
		</div>
	);
});

/** The "+" after a group's tabs: the surfaces not open yet, each opened in that group. */
function AddView({
	group,
	offered,
	act,
}: {
	readonly group: PaneGroupId;
	readonly offered: readonly Surface[];
	readonly act: ArrangementActions;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (
		<Menu.Root>
			<Menu.Trigger
				render={<IconButton aria-label={t("addView")} data-workspace-add={group} hierarchy="tertiary" />}
			>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup>
						{offered.map(({ surface, tabs, title, icon: Icon }) => (
							<Menu.Item
								data-workspace-add-surface={surface}
								key={surface}
								onClick={() => act.open({ surface, tabs, piece: [] }, addTo(group))}
							>
								<Icon />
								{text(title)}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
