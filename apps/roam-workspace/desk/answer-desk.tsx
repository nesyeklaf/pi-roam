// The page's side of the desk: tells what the workspace shows (`ShownNow`, the text the context bar shows too), and does
// what an agent asks. The person stays in charge of their screen: what an agent opens comes in sight beside where they
// work, the focus moves only when they aren't typing, and a layout an agent chose is taken back with one press.

import { IconButton, Notice } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { CloseIcon, useAction, useEvents, useHeld, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { AttachedRefs, fileRef, ShownNow } from "../context/attached.ts";
import { opening } from "../context/ref-web.tsx";
import { secretPath } from "../context/secrets.ts";
import type { Mode } from "../contract.ts";
import type { Arrangement, View } from "../core/layout.ts";
import { SURFACE } from "../core/presets.ts";
import type { SurfaceMap } from "../core/surfaces.ts";
import { type ArrangementActions, useWorkspaceSide } from "../core/use-arrangement.ts";
import { openFiles } from "../editor/open-files.ts";
import { useWorkspace } from "../editor/workspace-context.ts";
import { isPrivateNote, vaultsNow } from "../knowledge/vaults-now.ts";
import { messages } from "../messages.ts";
import { Desk, type DeskAct, type DeskAnswer, SELECTED_MAX } from "./contract.ts";
import styles from "./desk.module.css";

/** How long the state rests before it is told: a drag of a pane is many changes. */
const REST_MS = 200;

const DONE: DeskAnswer = { kind: "done", focused: false };

/** Tells and answers for `session` while its workspace shows; draws only the way back from an agent's layout. */
export function AnswerDesk({
	session,
	mode,
	arrangement,
	surfaces,
	act,
}: {
	readonly session: SessionId;
	readonly mode: Mode;
	readonly arrangement: Arrangement;
	readonly surfaces: SurfaceMap;
	readonly act: ArrangementActions;
}) {
	const { t } = useMessages(messages);
	const [page] = useState(() => uuidv7());
	const [shown] = usePageSlot(ShownNow, session);
	const [{ state }] = usePageSlot(AttachedRefs, session);
	const hold = useHeld(Desk, { session }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const send = held?.can.send;
	const { overlap } = useAction();
	const around = useWorkspace();
	const [before, setBefore] = useState<Arrangement>();
	const quiet = useAgentSide(act, false);
	const focusing = useAgentSide(act, true);

	const text = !state ? null : shown?.text;
	const tell = useEffectEvent(() => {
		if (send !== undefined && text !== undefined) void overlap((ctx) => send.tell({ page, text }, ctx));
	});
	useEffect(() => {
		if (send === undefined || text === undefined) return;
		const timer = setTimeout(tell, REST_MS);
		return () => clearTimeout(timer);
	}, [send, text]);
	useEffect(() => {
		// The page used last is the one asked.
		window.addEventListener("focus", tell);
		return () => window.removeEventListener("focus", tell);
	}, []);
	const leave = useEffectEvent(() => {
		if (send !== undefined) void overlap((ctx) => send.leave({ page }, ctx));
	});
	useEffect(() => () => leave(), []);

	const answer = (asked: DeskAct): DeskAnswer => {
		switch (asked.do) {
			case "open": {
				const open = opening(asked.uri, asked.at ?? around?.location);
				if (open === undefined) return { kind: "refused", why: "nothing in the workspace shows that address" };
				const focused = asked.focus && !typing();
				open(focused ? focusing : quiet);
				return { kind: "done", focused };
			}
			case "view": {
				const surface = surfaces.get(SURFACE[asked.view]);
				if (surface === undefined) return { kind: "refused", why: "that view isn't there" };
				const focused = asked.focus && !typing();
				act.open({ surface: surface.surface, tabs: surface.tabs, piece: [] }, { focus: focused, show: true });
				return { kind: "done", focused };
			}
			case "layout":
				if (mode === "review")
					return { kind: "refused", why: "the person is in Review Mode, which has one layout" };
				setBefore((first) => first ?? arrangement);
				act.rearrange(asked.layout);
				return DONE;
			case "selection":
				return selected(around?.location);
		}
	};
	useEvents(held?.can.read?.asked, ({ value }) => {
		if (value.page !== page || send === undefined) return;
		const did = { call: value.call, answer: answer(value.act) };
		void overlap((ctx) => send.did(did, ctx));
	});

	if (before === undefined) return null;
	return (
		<div className={styles.notice} data-workspace-arranged="">
			<Notice.Root semantic="information">
				<Notice.Icon />
				<Notice.Title>{t("arranged")}</Notice.Title>
				<Notice.Action
					data-workspace-put-back=""
					onClick={() => {
						act.restore({ name: "", arrangement: before });
						setBefore(undefined);
					}}
				>
					{t("putBack")}
				</Notice.Action>
				<IconButton
					aria-label={t("dismiss")}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setBefore(undefined)}
				>
					<CloseIcon />
				</IconButton>
			</Notice.Root>
		</div>
	);
}

/** The session's area as an agent opens in it: each view its own tab, in sight beside where the person works. */
function useAgentSide(act: ArrangementActions, focus: boolean): SessionSide {
	const own = useMemo(
		(): ArrangementActions => ({ ...act, open: (view: View) => act.open(view, { focus, show: true }) }),
		[act, focus],
	);
	return useWorkspaceSide(own);
}

/** Whether the person's keys go into a text now, also inside the editor's or a terminal's own root. */
function typing(): boolean {
	let at: Element | null = document.activeElement;
	while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
	return at instanceof HTMLElement && (at.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(at.tagName));
}

/** What is selected in the file last worked on; no secret's, and no private note's. */
function selected(location: Parameters<typeof fileRef>[2]): DeskAnswer {
	const now = openFiles.current;
	if (now === undefined) return { kind: "refused", why: "no file is open in the editor" };
	const { file, buffer } = now;
	const { from, to, selecting, dirty } = buffer.read();
	const ref = fileRef(file.machine, file.path, location, { from, to });
	if (ref === undefined) return { kind: "refused", why: "the file last worked on is on another machine" };
	if (secretPath(file.path) !== undefined || isPrivateNote(vaultsNow.all(), file) || vaultsNow.all() === undefined)
		return { kind: "refused", why: "the file last worked on is kept from the agents" };
	if (!selecting) return { kind: "refused", why: `nothing is selected; the caret is at ${ref.uri}` };
	const { main } = buffer.state.selection;
	const text = buffer.state.sliceDoc(main.from, main.to).slice(0, SELECTED_MAX);
	return { kind: "selection", uri: ref.uri, text, unsaved: dirty };
}
