// A vault's Settings part: where its folder is, and the folders in it kept from the agents.

import { Button, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { messages } from "../messages.ts";
import { foldersIn } from "./add-vault.tsx";
import type { VaultKind } from "./contract.ts";
import styles from "./notes.module.css";
import type { VAULT_READ } from "./vaults-now.ts";

export function VaultSettings({ held, readOnly }: ThingSettingsProps<typeof VaultKind, typeof VAULT_READ>) {
	const { t } = useMessages(messages);
	const { place, privateFolders } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const { run, pending, error } = useAction(held);
	const field = useId();
	const [typed, setTyped] = useState<string>();
	const shown = typed ?? privateFolders.join("\n");
	return (
		<>
			<Text>{place?.folder ?? ""}</Text>
			<label className={styles.field} htmlFor={field}>
				{t("privateFolders")}
				<TextArea
					data-workspace-vault-private=""
					id={field}
					onValueChange={(value: string) => setTyped(value)}
					placeholder={t("privateHint")}
					readOnly={edit === undefined}
					value={shown}
				/>
			</label>
			<Text>{t("privateLine")}</Text>
			{edit === undefined ? null : (
				<Button
					data-workspace-vault-save=""
					disabled={pending || typed === undefined}
					hierarchy="secondary"
					onClick={() =>
						void run(async (ctx) => {
							await edit.setPrivate({ folders: foldersIn(shown) }, ctx);
							setTyped(undefined);
						})
					}
				>
					{t("saveFile")}
				</Button>
			)}
			<ErrorLine text={error} />
		</>
	);
}
