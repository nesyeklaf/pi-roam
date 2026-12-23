// The workspace permissions' Settings part: a switch per rule, and what always asks or is never read, said plainly.

import { Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { PolicyKind } from "../contract.ts";
import { messages } from "../messages.ts";
import type { PolicyRules } from "./policy.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const POLICY_READ = ["rules"] as const;

/** The rules in the order shown, each with its label and what it covers. */
const ROWS = [
	["write", "ruleWrite", "ruleWriteLine"],
	["shell", "ruleShell", "ruleShellLine"],
	["tools", "ruleTools", "ruleToolsLine"],
	["browser", "ruleBrowser", "ruleBrowserLine"],
] as const satisfies readonly (readonly [keyof PolicyRules, string, string])[];

export function PolicySettings({ held, readOnly }: ThingSettingsProps<typeof PolicyKind, typeof POLICY_READ>) {
	const { t } = useMessages(messages);
	const { rules } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	return (
		<>
			<Text>{t("policyAlways")}</Text>
			<RowList>
				{ROWS.map(([rule, label, line]) => (
					<SwitchRow
						checked={rules[rule]}
						data={{ "data-workspace-rule": rule }}
						description={t(line)}
						disabled={action.pending}
						key={rule}
						label={t(label)}
						onChange={
							edit === undefined
								? undefined
								: (on) => void action.run((ctx) => edit.setRules({ rules: { ...rules, [rule]: on } }, ctx))
						}
					/>
				))}
			</RowList>
			<Text>{t("policyLimit")}</Text>
			<ErrorLine text={action.error} />
		</>
	);
}
