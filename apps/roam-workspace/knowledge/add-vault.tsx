// Adding a folder of notes: the folder, and the folders in it kept from the agents. The same fields as a make step (the
// workspace's pages, Global's among them) and in the notes view of a session that has none.

import { Button, Input, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	RowList,
	useAction,
	useMakeIn,
	useMakeState,
	useMessages,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { useId, useState } from "react";
import { messages } from "../messages.ts";
import { VaultKind } from "./contract.ts";
import { folderName } from "./note-text.ts";
import styles from "./notes.module.css";

type VaultInput = { readonly machine: Location["machine"]; readonly folder: string; readonly private?: string[] };

/** The folders `text` names, one a line or between commas. */
export function foldersIn(text: string): string[] {
	return text
		.split(/[\n,]/)
		.map((each) => each.trim())
		.filter((each) => each !== "");
}

function Fields({
	workspace,
	location,
	onLocation,
	kept,
	onKept,
}: {
	readonly workspace: WorkspaceId;
	readonly location: Location | null;
	readonly onLocation: (location: Location) => void;
	readonly kept: string;
	readonly onKept: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const label = useId();
	return (
		<>
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							empty={messages.message("chooseVault")}
							look="row"
							onChange={onLocation}
							value={location}
							workspace={workspace}
						/>
					}
					data={{ "data-workspace-vault-folder": "" }}
					label={t("vaultFolder")}
				/>
			</RowList>
			<label className={styles.field} htmlFor={label}>
				{t("privateFolders")}
				<Input
					data-workspace-vault-private=""
					id={label}
					onChange={(event) => onKept(event.currentTarget.value)}
					placeholder={t("privateHint")}
					value={kept}
				/>
			</label>
			<Text>{t("privateLine")}</Text>
		</>
	);
}

/** The make step's form. */
export function VaultMake({ workspace, onState }: MakeProps<VaultInput>) {
	const { t } = useMessages(messages);
	const [location, setLocation] = useState<Location | null>(null);
	const [kept, setKept] = useState("");
	useMakeState(
		onState,
		() =>
			location === null
				? { kind: "missing", line: t("chooseVaultLine") }
				: { kind: "ready", input: inputOf(location, kept), name: folderName(location.folder) },
		[location, kept, t],
	);
	return <Fields kept={kept} location={location} onKept={setKept} onLocation={setLocation} workspace={workspace} />;
}

function inputOf({ machine, folder }: Location, kept: string): VaultInput {
	const folders = foldersIn(kept);
	return { machine, folder, ...(folders.length === 0 ? {} : { private: folders }) };
}

const INFO = ["info"] as const;

/** The notes view's own: for `project` alone, or for every project. */
export function AddVault({ project, start }: { readonly project: WorkspaceId; readonly start: Location | undefined }) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const { run, pending, error } = useAction();
	const [location, setLocation] = useState<Location | null>(start ?? null);
	const [kept, setKept] = useState("");
	const [everywhere, setEverywhere] = useState(false);
	// Global by its id: `PI_WORKSPACE` is for reading only. Not there for somebody Global isn't open to.
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const root = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	return (
		<form
			className={styles.add}
			data-workspace-add-vault=""
			onSubmit={(event) => {
				event.preventDefault();
				if (location === null) return;
				const input = inputOf(location, kept);
				void run((ctx) =>
					makeIn(
						everywhere && root !== undefined ? root : project,
						VaultKind,
						{ name: folderName(location.folder), input },
						ctx,
					),
				);
			}}
		>
			<Text>{t("noVault")}</Text>
			<Fields kept={kept} location={location} onKept={setKept} onLocation={setLocation} workspace={project} />
			{root === undefined ? null : (
				<RowList>
					<CheckRow
						checked={everywhere}
						data={{ "data-workspace-vault-everywhere": "" }}
						label={t("vaultEverywhere")}
						onChange={setEverywhere}
					/>
				</RowList>
			)}
			<Button data-workspace-vault-add="" disabled={location === null || pending} hierarchy="primary" type="submit">
				{t("addVault")}
			</Button>
			<ErrorLine text={error} />
		</form>
	);
}
