// A vault's Settings part: where its folder is, the folders in it kept from the agents, and the model finding notes by
// their meaning.

import { Button, Input, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { messages } from "../messages.ts";
import { foldersIn } from "./add-vault.tsx";
import type { VaultKind } from "./contract.ts";
import styles from "./notes.module.css";
import type { VAULT_READ } from "./vaults-now.ts";

type Props = ThingSettingsProps<typeof VaultKind, typeof VAULT_READ>;

export function VaultSettings({ held, readOnly }: Props) {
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
			<Model held={held} readOnly={readOnly} />
		</>
	);
}

/** The model finding the notes by meaning. */
function Model({ held, readOnly }: Pick<Props, "held" | "readOnly">) {
	const { t } = useMessages(messages);
	const { embeddings } = held.data;
	const configure = readOnly ? undefined : held.can.configure;
	const { run, pending, error } = useAction(held);
	const [urlField, modelField] = [useId(), useId()];
	const [url, setUrl] = useState(embeddings?.url ?? "");
	const [model, setModel] = useState(embeddings?.model ?? "");
	if (configure === undefined && embeddings === null) return null;
	const same = embeddings?.url === url.trim() && embeddings.model === model.trim();
	return (
		<section aria-label={t("meaning")} className={styles.field}>
			<h3 className={styles.heading}>{t("meaning")}</h3>
			<Text>{t("meaningLine")}</Text>
			<label className={styles.field} htmlFor={urlField}>
				{t("modelUrl")}
				<Input
					data-workspace-model-url=""
					id={urlField}
					onChange={(event) => setUrl(event.currentTarget.value)}
					placeholder="http://127.0.0.1:11434"
					readOnly={configure === undefined}
					value={url}
				/>
			</label>
			<label className={styles.field} htmlFor={modelField}>
				{t("modelName")}
				<Input
					data-workspace-model-name=""
					id={modelField}
					onChange={(event) => setModel(event.currentTarget.value)}
					placeholder="embeddinggemma"
					readOnly={configure === undefined}
					value={model}
				/>
			</label>
			{configure === undefined ? null : (
				<div className={styles.bar}>
					<Button
						data-workspace-model-save=""
						disabled={pending || same || url.trim() === "" || model.trim() === ""}
						hierarchy="secondary"
						onClick={() =>
							void run((ctx) =>
								configure.setEmbeddings({ embeddings: { url: url.trim(), model: model.trim() } }, ctx),
							)
						}
					>
						{t("saveFile")}
					</Button>
					{embeddings === null ? null : (
						<Button
							data-workspace-model-off=""
							disabled={pending}
							hierarchy="tertiary"
							onClick={() => void run((ctx) => configure.setEmbeddings({ embeddings: null }, ctx))}
						>
							{t("meaningOff")}
						</Button>
					)}
				</div>
			)}
			<ErrorLine text={error} />
		</section>
	);
}
