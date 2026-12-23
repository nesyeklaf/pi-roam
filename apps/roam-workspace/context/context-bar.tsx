// The context bar above a session's field: exactly what the next message takes along besides its words, each to take off.
// The workspace's state (what is open, sent when it changed since the last message; a press shows its text), and the
// references attached: `live` (its address, read by the agent when needed) or `snapshot` (its content as it is sent),
// switched by a press. What showed as Send was pressed is what goes (`ComposerContext.take`), and comes back when the send
// is refused. In Chat Mode it shows only what is attached.

import { Button, Chip, IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type MentionWhere, mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import {
	AddIcon,
	DescriptionIcon,
	HistoryIcon,
	Menu,
	Popover,
	useMessages,
	usePageSlot,
	ViewColumn2Icon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerContext, ComposerContextProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useRef } from "react";
import { messages } from "../messages.ts";
import {
	type Attached,
	AttachedRefs,
	givenBack,
	type Shown,
	ShownNow,
	withOtherMode,
	withoutRef,
	withRef,
} from "./attached.ts";
import styles from "./context-bar.module.css";
import { CHANGES, labelOf } from "./ref-web.tsx";
import { RefMention, type RefSubject, StateMention } from "./refs.ts";

/** The bar as the composer's `context` part. */
export function ContextBar({ where, report }: ComposerContextProps) {
	return where.session === undefined ? null : <SessionBar report={report} session={where.session} where={where} />;
}

function SessionBar({
	session,
	where,
	report,
}: {
	readonly session: SessionId;
	readonly where: MentionWhere;
	readonly report: (context: ComposerContext | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const [attached, setAttached] = usePageSlot(AttachedRefs, session);
	const [shown] = usePageSlot(ShownNow, session);
	// What this render shows, read when the send leaves.
	const now = useRef({ attached, shown });
	useLayoutEffect(() => {
		now.current = { attached, shown };
	});
	const [stateLabel, changes] = [t("state"), t("changes")];
	useEffect(() => {
		report({
			take: () => {
				const { attached: taken, shown: seen } = now.current;
				const text = stateToSend(taken, seen);
				const refs = taken.refs.map((ref) => mentionPart(RefMention, ref, labelOf(ref.uri, changes)));
				setAttached((before) => ({
					...before,
					refs: before.refs.filter((ref) => !taken.refs.includes(ref)),
					said: text ?? before.said,
				}));
				return {
					parts: text === undefined ? refs : [mentionPart(StateMention, { text }, stateLabel), ...refs],
					back: () => setAttached((after) => givenBack(after, taken)),
				};
			},
		});
		return () => report(undefined);
	}, [report, setAttached, stateLabel, changes]);
	if (shown === null && attached.refs.length === 0) return null;
	return (
		<ul aria-label={t("contextBar")} className={styles.bar} data-workspace-context={session}>
			{shown === null ? null : (
				<li>
					<StateChip
						attached={attached}
						onToggle={() => setAttached((before) => ({ ...before, state: !before.state }))}
						text={shown.text}
					/>
				</li>
			)}
			{attached.refs.map((ref) => (
				<li key={ref.uri}>
					<RefChip
						label={labelOf(ref.uri, changes)}
						onRemove={() => setAttached((before) => withoutRef(before, ref.uri))}
						onSwitch={() => setAttached((before) => withOtherMode(before, ref.uri))}
						subject={ref}
					/>
				</li>
			))}
			<li>
				<AddRef
					attached={attached}
					onAdd={(ref) => setAttached((before) => withRef(before, ref))}
					session={session}
					shown={shown}
					where={where}
				/>
			</li>
		</ul>
	);
}

/** The state the next message takes: none while it is off, not there, or the same as last sent. */
function stateToSend({ state, said }: Attached, shown: Shown): string | undefined {
	return state && shown !== null && shown.text !== said ? shown.text : undefined;
}

/** The workspace's state: whether it goes with the next message, and its exact text. */
function StateChip({
	attached,
	text,
	onToggle,
}: {
	readonly attached: Attached;
	readonly text: string;
	readonly onToggle: () => void;
}) {
	const { t } = useMessages(messages);
	const how = !attached.state ? "off" : attached.said === text ? "same" : "goes";
	const line = t(({ off: "stateOff", same: "stateSame", goes: "stateGoes" } as const)[how]);
	return (
		<Popover.Root>
			<Popover.Trigger
				render={
					<Chip.Root
						className={how === "goes" ? undefined : styles.quiet}
						data-workspace-state={how}
						render={<button type="button" />}
						variant="outline"
					/>
				}
			>
				<Chip.Icon>{how === "off" ? <VisibilityOffIcon /> : <ViewColumn2Icon />}</Chip.Icon>
				<Chip.Label>{t("state")}</Chip.Label>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={4}>
					<Popover.Popup className={styles.popup}>
						<p>{line}</p>
						<pre className={styles.text} data-workspace-state-text="">
							{text}
						</pre>
						<Button data-workspace-state-toggle="" density="compact" hierarchy="secondary" onClick={onToggle}>
							{t(attached.state ? "stateTurnOff" : "stateTurnOn")}
						</Button>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** An attached reference: a press switches between live and snapshot. */
function RefChip({
	subject,
	label,
	onSwitch,
	onRemove,
}: {
	readonly subject: RefSubject;
	readonly label: string;
	readonly onSwitch: () => void;
	readonly onRemove: () => void;
}) {
	const { t } = useMessages(messages);
	const mode = t(subject.as === "live" ? "modeLive" : "modeSnapshot");
	return (
		<Chip.Root
			data-workspace-ref={subject.uri}
			data-workspace-ref-mode={subject.as}
			title={subject.uri}
			variant="outline"
		>
			<button
				aria-label={t("switchMode", label, mode)}
				className={styles.press}
				data-workspace-ref-switch=""
				onClick={onSwitch}
				title={t(subject.as === "live" ? "liveLine" : "snapshotLine")}
				type="button"
			>
				<Chip.Icon>{subject.as === "live" ? <DescriptionIcon /> : <HistoryIcon />}</Chip.Icon>
				<Chip.Label>{mode}</Chip.Label>
				<Chip.Separator />
				<Chip.Label>{label}</Chip.Label>
			</button>
			<Chip.Remove aria-label={t("takeOff", label)} data-workspace-ref-remove="" onClick={onRemove} />
		</Chip.Root>
	);
}

/** The bar's "+": what the workspace shows and isn't attached yet, and the uncommitted changes. */
function AddRef({
	session,
	where,
	attached,
	shown,
	onAdd,
}: {
	readonly session: SessionId;
	readonly where: MentionWhere;
	readonly attached: Attached;
	readonly shown: Shown;
	readonly onAdd: (ref: RefSubject) => void;
}) {
	const { t } = useMessages(messages);
	const works = useConversationLocation(session, where.conversation);
	const location = works.kind === "ready" ? (works.chosen ?? undefined) : undefined;
	const changes = location === undefined ? [] : [{ uri: CHANGES, as: "snapshot" as const, at: location }];
	const offered = [...(shown?.files ?? []), ...changes].filter(
		({ uri }) => !attached.refs.some((ref) => ref.uri === uri),
	);
	if (offered.length === 0) return null;
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton aria-label={t("attach")} data-workspace-attach="" density="compact" hierarchy="tertiary" />
				}
			>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" side="top" sideOffset={4}>
					<Menu.Popup>
						{offered.map((ref) => (
							<Menu.Item data-workspace-attach-ref={ref.uri} key={ref.uri} onClick={() => onAdd(ref)}>
								<DescriptionIcon />
								{labelOf(ref.uri, t("changes"))}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
