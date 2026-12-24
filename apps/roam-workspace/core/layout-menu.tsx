// The layout menu in the title bar and the built-in layouts' commands: the built-in layouts (Workspace Mode only), the person's saved ones, save the one shown,
// back to the start, and maximize the pane in focus.

import { Button, Input, Stack } from "@earendil-works/elanor-react";
import {
	type Command,
	Menu,
	SheetFrame,
	useCommand,
	useMessages,
	useSheet,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useState } from "react";
import type { Mode } from "../contract.ts";
import { PRESETS, type Preset } from "../contract.ts";
import { messages } from "../messages.ts";
import { workspacePlugin } from "../plugin.ts";
import type { SavedLayout } from "./project-layouts.ts";
import type { ArrangementActions } from "./use-arrangement.ts";

/** The message naming each built-in layout. */
const TITLES = {
	development: "layoutDevelopment",
	research: "layoutResearch",
	debugging: "layoutDebugging",
	knowledge: "layoutKnowledge",
} as const satisfies Record<Preset, string>;

/** A command per built-in layout. */
export const LAYOUT_COMMANDS = {
	development: layoutCommand("development", "openDevelopment"),
	research: layoutCommand("research", "openResearch"),
	debugging: layoutCommand("debugging", "openDebugging"),
	knowledge: layoutCommand("knowledge", "openKnowledge"),
} as const satisfies Record<Preset, Command>;

function layoutCommand(
	name: Preset,
	title: "openDevelopment" | "openResearch" | "openDebugging" | "openKnowledge",
): Command {
	return { id: workspacePlugin.id(`layout-${name}`), title: messages.message(title), icon: ViewColumn2Icon };
}

/** The menu, and the built-in layouts' commands while Workspace Mode shows (see the file's head). */
export function LayoutMenu({
	act,
	mode,
	saved,
	zoomed,
}: {
	readonly act: ArrangementActions;
	readonly mode: Mode;
	readonly saved: readonly SavedLayout[];
	readonly zoomed: boolean;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const presets = mode === "workspace";
	useCommand(LAYOUT_COMMANDS.development, presets ? () => act.preset("development") : undefined);
	useCommand(LAYOUT_COMMANDS.research, presets ? () => act.preset("research") : undefined);
	useCommand(LAYOUT_COMMANDS.debugging, presets ? () => act.preset("debugging") : undefined);
	useCommand(LAYOUT_COMMANDS.knowledge, presets ? () => act.preset("knowledge") : undefined);
	return (
		<TitleBarItem id={workspacePlugin.id("layouts")}>
			<Menu.Root>
				<Menu.Trigger render={<Button data-workspace-layouts="" density="compact" hierarchy="tertiary" />}>
					{t("layouts")}
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							{!presets
								? null
								: PRESETS.map((name) => (
										<Menu.Item data-workspace-preset={name} key={name} onClick={() => act.preset(name)}>
											{t(TITLES[name])}
										</Menu.Item>
									))}
							{saved.length === 0 ? null : (
								<Menu.Group>
									<Menu.GroupLabel>{t("saved")}</Menu.GroupLabel>
									{saved.map((layout) => (
										<Menu.Item
											data-workspace-saved={layout.name}
											key={layout.name}
											onClick={() => act.restore(layout)}
										>
											{layout.name}
										</Menu.Item>
									))}
									{saved.map(({ name }) => (
										<Menu.Item data-workspace-forget={name} key={name} onClick={() => act.forget(name)}>
											{t("remove", name)}
										</Menu.Item>
									))}
								</Menu.Group>
							)}
							<Menu.Item data-workspace-zoom="" onClick={act.zoom}>
								{t(zoomed ? "restore" : "maximize")}
							</Menu.Item>
							<Menu.Item data-workspace-save="" onClick={() => sheet.open("save")}>
								{t("save")}
							</Menu.Item>
							<Menu.Item data-workspace-reset="" onClick={() => act.preset()}>
								{t("reset")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{sheet.isOpen("save") ? (
				<SaveSheet
					onClose={sheet.close}
					onSave={(name) => {
						act.save(name);
						sheet.close();
					}}
					taken={saved.map(({ name }) => name)}
				/>
			) : null}
		</TitleBarItem>
	);
}

/** Names the arrangement shown and saves it; a name already taken is replaced, said before it happens. */
function SaveSheet({
	onSave,
	onClose,
	taken,
}: {
	readonly onSave: (name: string) => void;
	readonly onClose: () => void;
	readonly taken: readonly string[];
}) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useState("");
	const name = typed.trim();
	return (
		<SheetFrame onClose={onClose} title={t("saveTitle")}>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (name !== "") onSave(name);
				}}
			>
				<Stack gap="small">
					<Input
						aria-label={t("saveName")}
						data-workspace-save-name=""
						maxLength={60}
						onChange={(event) => setTyped(event.currentTarget.value)}
						placeholder={t("saveName")}
						value={typed}
					/>
					{taken.includes(name) ? <p>{t("saveReplaces")}</p> : null}
					<Button data-workspace-save-act="" disabled={name === ""} type="submit">
						{t("saveAct")}
					</Button>
				</Stack>
			</form>
		</SheetFrame>
	);
}
