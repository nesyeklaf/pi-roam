// The workspace's browser: one web page per tab, so the grid's own splits, drags and maximize arrange them. Its bar steers
// the page; what is on it, a picked element, the selection, its console, requests or picture go along with the message as
// references. Without a page it offers the session's, the project's bookmarks and its last pages. Closing a tab leaves the
// page open for the agents; closing the page ends it.

import { Button, IconButton, Input, List, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	ConfirmSheet,
	ErrorLine,
	type Held,
	KeepIcon,
	KeepOffIcon,
	Menu,
	MoreHorizIcon,
	NeurologyIcon,
	PublicIcon,
	RefreshIcon,
	ShapesIcon,
	SmartToyIcon,
	useAction,
	useCommandTakes,
	useHeld,
	useMessages,
	usePageSlot,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type SidePartProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { AttachedRefs, withRef } from "../context/attached.ts";
import type { RefSubject } from "../context/refs.ts";
import { type BrowserPart, formatRef } from "../context/uri.ts";
import type { SurfaceProps } from "../contract.web.ts";
import { useWorkspace } from "../editor/workspace-context.ts";
import { localDay } from "../knowledge/note-text.ts";
import { NotesShown } from "../knowledge/notes-shown.ts";
import { vaultsNow } from "../knowledge/vaults-now.ts";
import { messages } from "../messages.ts";
import styles from "./browser.module.css";
import { Browser, type Destination, type Link, type PageId, type PageRow } from "./contract.ts";
import { PageScreen } from "./page-screen.ts";
import { pageName, pageView } from "./pages-now.ts";

const READ = ["pages", "program"] as const;
/** What only its empty view, and a page's bookmark mark, need. */
const LINKS_READ = ["bookmarks", "recent"] as const;
const BOOKMARKS_READ = ["bookmarks"] as const;
type HeldBrowser = Held<typeof Browser, typeof READ>;

/** The browser beside a chat, opened by a reference to one of its pages. */
export function BrowserPaneView({ session, route }: SidePartProps<PageId | undefined>) {
	const { value, go } = route;
	const move = useCallback((piece: readonly string[]) => go(piece[0] as PageId | undefined), [go]);
	return <BrowserView onPage={move} piece={value === undefined ? [] : [value]} session={session} />;
}

/** The surface at its piece's page, or offering pages. */
export function BrowserSurface({ session, piece }: SurfaceProps) {
	const around = useWorkspace();
	const open = useCallback(
		([page]: readonly string[]) => around?.open(pageView(page as PageId), { focus: true }),
		[around],
	);
	return <BrowserView onPage={open} piece={piece} session={session} />;
}

function BrowserView({
	session,
	piece,
	onPage,
}: Pick<SurfaceProps, "session" | "piece"> & { readonly onPage: (piece: readonly string[]) => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Browser, { session }, READ);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("browserNoAccess")} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
	const [page] = piece;
	const row = hold.held.data.pages.find((each) => each.page === page);
	if (row === undefined)
		return <Offered closed={page !== undefined} held={hold.held} onPage={onPage} session={session} />;
	return <OnePage held={hold.held} key={row.page} row={row} session={session} />;
}

/** An address to type, and what is there to open; `closed`: the page this tab showed is gone. */
function Offered({
	session,
	held,
	closed,
	onPage,
}: {
	readonly session: SessionId;
	readonly held: HeldBrowser;
	readonly closed: boolean;
	readonly onPage: (piece: readonly string[]) => void;
}) {
	const { t } = useMessages(messages);
	const { run, pending, error } = useAction(held);
	const { pages, program } = held.data;
	const links = useHeld(Browser, { session }, LINKS_READ);
	const { bookmarks, recent } = links.kind === "ready" ? links.held.data : NO_LINKS;
	const open = (text: string) =>
		void run(async (ctx) => {
			const { page } = await held.plain.open({ text }, ctx);
			onPage([page]);
		});
	return (
		<div className={styles.offered} data-workspace-edge="" data-workspace-browser="">
			{closed ? <Text>{t("pageClosed")}</Text> : null}
			<AddressField busy={pending} held={held} onGo={open} url="" />
			<ErrorLine text={error} />
			{program.kind === "missing" ? <Text>{t("noBrowser")}</Text> : null}
			<Links
				links={pages.map((row) => ({ key: row.page, title: pageName(row) || t("emptyPage"), url: row.url }))}
				onOpen={(key) => onPage([key])}
				title={t("openPages")}
			/>
			<Links links={bookmarks.map(linkRow)} onOpen={open} title={t("bookmarks")} />
			<Links links={recent.map(linkRow)} onOpen={open} title={t("recentPages")} />
		</div>
	);
}

const NO_LINKS = { bookmarks: [], recent: [] } as const;

const linkRow = ({ url, title }: Link) => ({ key: url, url, title: title || url });

function Links({
	title,
	links,
	onOpen,
}: {
	readonly title: string;
	readonly links: readonly { readonly key: string; readonly title: string; readonly url: string }[];
	readonly onOpen: (key: string) => void;
}) {
	const heading = useId();
	if (links.length === 0) return null;
	return (
		<section aria-labelledby={heading} className={styles.links}>
			<h3 className={styles.heading} id={heading}>
				{title}
			</h3>
			<List.Root>
				{links.map((link) => (
					<List.Item key={link.key}>
						<Button
							data-workspace-page-offer={link.key}
							hierarchy="tertiary"
							onClick={() => onOpen(link.key)}
							title={link.url}
						>
							<PublicIcon />
							<span className={styles.link}>{link.title}</span>
						</Button>
					</List.Item>
				))}
			</List.Root>
		</section>
	);
}

/** The address field: the page's address until something is typed, with the project's pages that match below it. */
function AddressField({
	url,
	held,
	busy,
	onGo,
	field,
}: {
	readonly url: string;
	readonly held: HeldBrowser;
	readonly busy: boolean;
	readonly onGo: (text: string) => void;
	readonly field?: React.RefObject<HTMLInputElement | null>;
}) {
	const { t } = useMessages(messages);
	const list = useId();
	const [typed, setTyped] = useState<string>();
	const [found, setFound] = useState<readonly Link[]>([]);
	const { overlap } = useAction(held);
	const { plain } = held;
	useEffect(() => {
		if (typed === undefined || typed.length < 2) return;
		const timer = setTimeout(async () => {
			const answer = await overlap((ctx) => plain.history({ query: typed.slice(0, 200) }, ctx));
			if (answer.kind === "done") setFound(answer.value.slice(0, 8));
		}, 150);
		return () => clearTimeout(timer);
	}, [typed, plain, overlap]);
	return (
		<form
			className={styles.address}
			onSubmit={(event) => {
				event.preventDefault();
				const text = (typed ?? url).trim();
				setTyped(undefined);
				if (text !== "") onGo(text);
			}}
		>
			<Input
				aria-label={t("address")}
				autoCapitalize="none"
				autoComplete="off"
				autoCorrect="off"
				data-workspace-address=""
				disabled={busy}
				enterKeyHint="go"
				inputMode="url"
				list={list}
				onBlur={() => setTyped(undefined)}
				onChange={(event) => setTyped(event.target.value)}
				onFocus={(event) => event.target.select()}
				onKeyDown={(event) => {
					if (event.key === "Escape") setTyped(undefined);
				}}
				placeholder={t("addressHint")}
				ref={field}
				spellCheck={false}
				value={typed ?? url}
			/>
			<datalist id={list}>
				{found.map((link) => (
					<option key={link.url} label={link.title} value={link.url} />
				))}
			</datalist>
		</form>
	);
}

/** The reference to `part` of `page`: what changes with a press is taken as it is when the message goes. */
export function pageRef(page: PageId, part: BrowserPart): RefSubject {
	const once = part.kind === "selection" || part.kind === "screenshot";
	return { uri: formatRef({ kind: "browser", page, part }), as: once ? "snapshot" : "live" };
}

function OnePage({
	held,
	row,
	session,
}: {
	readonly held: HeldBrowser;
	readonly row: PageRow;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const { page, url, run: state } = row;
	const { plain, data } = held;
	const { run, error } = useAction(held);
	const [, setAttached] = usePageSlot(AttachedRefs, session);
	const [picking, setPicking] = useState(false);
	const [forgetting, setForgetting] = useState(false);
	const address = useRef<HTMLInputElement>(null);
	const go = useCallback((to: Destination) => void run((ctx) => plain.go({ page, to }, ctx)), [run, plain, page]);
	const attach = useCallback(
		(part: BrowserPart) => setAttached((before) => withRef(before, pageRef(page, part))),
		[page, setAttached],
	);
	const own = useCallback(
		(what: "address" | "reload" | "back" | "forward") => {
			if (what === "address") address.current?.focus();
			else go({ kind: what });
		},
		[go],
	);
	const picked = useCallback(
		(selector: string) => {
			setPicking(false);
			attach({ kind: "element", selector });
		},
		[attach],
	);
	const vaults = useSyncExternalStore(vaultsNow.subscribe, vaultsNow.all);
	const [shownNotes] = usePageSlot(NotesShown, session);
	// The one the notes show, else the nearest a note can be written to.
	const writable = (vaults ?? []).filter(({ write }) => write !== undefined);
	const notes = writable.find(({ vault }) => vault === shownNotes.vault) ?? writable[0];
	const side = useSessionSide();
	const clip = () =>
		void run(async (ctx) => {
			const { url: from, title, text } = await plain.clip({ page }, ctx);
			const made = await notes?.write?.make(
				{ note: { kind: "clip", url: from, title, text }, today: localDay(new Date()) },
				ctx,
			);
			if (notes !== undefined && made !== undefined)
				side?.open(FilePane, { machine: notes.machine, path: made.full });
		});
	const marked = useHeld(Browser, { session }, BOOKMARKS_READ);
	const kept = marked.kind === "ready" && marked.held.data.bookmarks.some((link) => link.url === url);
	const loading = state.kind === "loading";
	return (
		<div
			className={styles.browser}
			data-workspace-edge=""
			data-workspace-page={page}
			data-workspace-page-state={state.kind}
		>
			<div className={styles.bar}>
				<IconButton
					aria-label={t("back")}
					data-workspace-page-back=""
					density="compact"
					disabled={!row.back}
					hierarchy="tertiary"
					onClick={() => go({ kind: "back" })}
				>
					<ChevronLeftIcon />
				</IconButton>
				<IconButton
					aria-label={t("forward")}
					data-workspace-page-forward=""
					density="compact"
					disabled={!row.forward}
					hierarchy="tertiary"
					onClick={() => go({ kind: "forward" })}
				>
					<ChevronRightIcon />
				</IconButton>
				<IconButton
					aria-label={t(loading ? "stopLoading" : "reload")}
					data-workspace-page-reload=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => go({ kind: loading ? "stop" : "reload" })}
				>
					{loading ? <CloseIcon /> : <RefreshIcon />}
				</IconButton>
				<AddressField
					busy={false}
					field={address}
					held={held}
					onGo={(text) => go({ kind: "address", text })}
					url={url === "about:blank" ? "" : url}
				/>
				{row.hidden ? <VisibilityOffIcon aria-label={t("pageHidden")} role="img" /> : null}
				<IconButton
					aria-label={t("pickElement")}
					aria-pressed={picking}
					data-workspace-page-pick=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => setPicking((before) => !before)}
				>
					<ShapesIcon />
				</IconButton>
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("pageMore")}
								data-workspace-page-menu=""
								density="compact"
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{PARTS.map(([kind, words]) => (
									<Menu.Item data-workspace-page-attach={kind} key={kind} onClick={() => attach({ kind })}>
										{t(words)}
									</Menu.Item>
								))}
								{notes === undefined ? null : (
									<Menu.Item data-workspace-page-clip="" onClick={clip}>
										<NeurologyIcon />
										{t("clipPage")}
									</Menu.Item>
								)}
								<Menu.Item
									data-workspace-page-bookmark=""
									onClick={() =>
										void run((ctx) => plain.bookmark({ link: { url, title: row.title }, on: !kept }, ctx))
									}
								>
									{kept ? <KeepOffIcon /> : <KeepIcon />}
									{t(kept ? "removeBookmark" : "addBookmark")}
								</Menu.Item>
								<Menu.Item
									data-workspace-page-hide=""
									onClick={() => void run((ctx) => plain.hide({ page, hidden: !row.hidden }, ctx))}
								>
									<SmartToyIcon />
									{t(row.hidden ? "showToPi" : "hideFromPi")}
								</Menu.Item>
								<Menu.Item data-workspace-page-forget="" onClick={() => setForgetting(true)}>
									{t("forgetBrowser")}
								</Menu.Item>
								<Menu.Item
									data-workspace-page-close=""
									onClick={() => void run((ctx) => plain.close({ page }, ctx))}
								>
									{t("closePage")}
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</div>
			<ErrorLine text={error} />
			{row.refused === null ? null : <Refused key={row.refused.n} refused={row.refused} />}
			<div className={styles.body}>
				{data.program.kind === "missing" ? (
					<Text>{t("noBrowser")}</Text>
				) : data.program.kind === "failed" ? (
					<ErrorLine text={`${t("browserFailed")} ${data.program.details}`} />
				) : (
					<Screen held={held} onOwn={own} onPicked={picked} page={page} picking={picking} state={state} />
				)}
				{row.dialog === null ? null : (
					<Dialog
						dialog={row.dialog}
						onAnswer={(accept, text) => void run((ctx) => plain.answer({ page, accept, text }, ctx))}
					/>
				)}
			</div>
			{forgetting ? (
				<ConfirmSheet
					act={t("forgetAct")}
					data={{ "data-workspace-browser-forget": "" }}
					onClose={() => setForgetting(false)}
					onConfirm={(ctx) => plain.forget({}, ctx)}
					text={t("forgetText")}
					title={t("forgetBrowser")}
				/>
			) : null}
		</div>
	);
}

/** The parts of a page to take along from its menu, with their words. */
const PARTS = [
	["page", "attachPage"],
	["selection", "attachSelection"],
	["screenshot", "attachScreenshot"],
	["console", "attachConsole"],
	["network", "attachNetwork"],
] as const;

/** The page's picture, live. */
function Screen({
	held,
	page,
	state,
	picking,
	onPicked,
	onOwn,
}: {
	readonly held: HeldBrowser;
	readonly page: PageId;
	readonly state: PageRow["run"];
	readonly picking: boolean;
	readonly onPicked: (selector: string) => void;
	readonly onOwn: (what: "address" | "reload" | "back" | "forward") => void;
}) {
	const { t } = useMessages(messages);
	const canvas = useRef<HTMLCanvasElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const screen = useRef<PageScreen>(undefined);
	const [shown, setShown] = useState<"connecting" | "shown" | "lost" | "gone">("connecting");
	const [round, setRound] = useState(0);
	const { overlap } = useAction(held);
	const { plain } = held;
	const takes = useCommandTakes();
	const latest = useRef({ takes, onPicked, onOwn });
	useEffect(() => {
		latest.current = { takes, onPicked, onOwn };
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: `round` is a new try the person asked for.
	useEffect(() => {
		if (canvas.current === null || field.current === null) return;
		setShown("connecting");
		const made = new PageScreen(
			canvas.current,
			field.current,
			async () => {
				const answer = await overlap((ctx) => plain.attach({ page }, ctx));
				if (answer.kind !== "done") throw new Error("not attached");
				return answer.value.url;
			},
			{
				state: setShown,
				picked: (selector) => latest.current.onPicked(selector),
				takes: (event) => latest.current.takes(event),
				own: (what) => latest.current.onOwn(what),
			},
		);
		screen.current = made;
		return () => made.stop();
	}, [plain, overlap, page, round]);
	useEffect(() => screen.current?.pick(picking), [picking]);
	const said =
		state.kind === "crashed"
			? t("pageCrashed")
			: state.kind === "failed"
				? t("pageFailed", state.details)
				: shown === "gone"
					? t("pageNotShown")
					: shown === "lost"
						? t("pageReconnecting")
						: undefined;
	return (
		<>
			<canvas className={styles.screen} data-workspace-screen={shown} ref={canvas} />
			<textarea
				aria-label={t("pageKeys")}
				autoCapitalize="none"
				autoComplete="off"
				autoCorrect="off"
				className={styles.keys}
				data-workspace-screen-keys=""
				ref={field}
				spellCheck={false}
			/>
			{said === undefined ? null : (
				<output className={styles.over}>
					<Text>{said}</Text>
					{state.kind === "crashed" || shown === "gone" ? (
						<Button hierarchy="secondary" onClick={() => setRound((before) => before + 1)}>
							{t("tryAgain")}
						</Button>
					) : null}
				</output>
			)}
		</>
	);
}

/** The page's own question, over it until it is answered. */
function Dialog({
	dialog,
	onAnswer,
}: {
	readonly dialog: NonNullable<PageRow["dialog"]>;
	readonly onAnswer: (accept: boolean, text: string) => void;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(dialog.fallback);
	const words = useId();
	return (
		<div
			aria-describedby={words}
			aria-label={t("pageAsks")}
			className={styles.over}
			data-workspace-page-dialog={dialog.kind}
			role="alertdialog"
		>
			<strong>{t("pageAsks")}</strong>
			<p className={styles.message} id={words}>
				{dialog.message}
			</p>
			{dialog.kind === "prompt" ? (
				<Input aria-label={t("pageAnswer")} onChange={(event) => setText(event.target.value)} value={text} />
			) : null}
			<div className={styles.bar}>
				{dialog.kind === "alert" ? null : (
					<Button data-workspace-dialog-no="" hierarchy="secondary" onClick={() => onAnswer(false, "")}>
						{t("cancel")}
					</Button>
				)}
				<Button autoFocus data-workspace-dialog-yes="" onClick={() => onAnswer(true, text)}>
					{t("ok")}
				</Button>
			</div>
		</div>
	);
}

/** What the page was last refused, until it is put away. */
function Refused({ refused }: { readonly refused: NonNullable<PageRow["refused"]> }) {
	const { t } = useMessages(messages);
	const [away, setAway] = useState(false);
	if (away) return null;
	const { what, name } = refused;
	const words =
		what === "download"
			? t("downloadRefused", name)
			: what === "upload"
				? t("uploadRefused")
				: t("addressRefused", name);
	return (
		<output className={styles.bar} data-workspace-page-refused={what}>
			<span className={styles.refused}>{words}</span>
			<IconButton aria-label={t("dismiss")} density="compact" hierarchy="tertiary" onClick={() => setAway(true)}>
				<CloseIcon />
			</IconButton>
		</output>
	);
}
