// What a page is as text, for the agents and for references: an outline of what is on it, one element, its console, its
// requests, what is selected; and its picture. What a password field holds is in none of them.

import { told } from "./address.ts";
import { type CdpParams, list, record, text } from "./cdp.ts";
import type { PageAnswer, PageRead } from "./contract.ts";
import { describe, look, nodeAt, nodeOf, refOf } from "./element.ts";
import type { LivePage } from "./page.ts";

/** The longest text one read gives. */
const READ_MAX = 60_000;

/** Reads `read` of `page`. */
export async function readPage(page: LivePage, read: PageRead): Promise<PageAnswer> {
	const url = told(page.now.url);
	const answer = (all: string): PageAnswer => ({
		kind: "text",
		url,
		text: all.length > READ_MAX ? `${all.slice(0, READ_MAX)}\n[cut: ${all.length - READ_MAX} more characters]` : all,
	});
	if (page.now.dialog !== null && read.what !== "console" && read.what !== "network")
		return answer(
			`The page stands still: it asks (${page.now.dialog.kind}) ${JSON.stringify(page.now.dialog.message)}`,
		);
	switch (read.what) {
		case "page":
			return answer(await outline(page));
		case "console":
			return answer(consoleText(page) || "(the console is empty)");
		case "network":
			return answer(networkText(page) || "(no requests since the page was opened)");
		case "selection": {
			const selected = text(await look(page, SELECTED));
			return selected === "" ? { kind: "failed", reason: "nothing is selected on that page" } : answer(selected);
		}
		case "element": {
			const node = read.ref === undefined ? await nodeAt(page, read.selector ?? "") : nodeOf(page, read.ref);
			if (node === undefined) return { kind: "failed", reason: GONE };
			const { tag, role, label, box, selector, styles, html, text: words, to } = await describe(page, node);
			return answer(
				[
					`${role || tag} ${JSON.stringify(label)} [${refOf(page, node)}]`,
					`selector: ${selector}`,
					`box (x y width height): ${box}`,
					...(to === "" ? [] : [`goes to: ${told(to)}`]),
					`styles: ${styles}`,
					...(words === "" ? [] : [`text: ${words}`]),
					`markup:\n${html}`,
				].join("\n"),
			);
		}
		case "screenshot": {
			const { data } = await page.call("Page.captureScreenshot", { format: "png" });
			return { kind: "image", url, data: text(data), mimeType: "image/png" };
		}
	}
}

/** Said of an element that can't be found any more. */
export const GONE = "that element isn't on the page any more: read the page again for new references";

/** What the console holds, a line each. */
export function consoleText(page: LivePage): string {
	return page.console
		.map(({ level, text: line, at }) => `[${level}] ${line}${at === "" ? "" : ` (${at})`}`)
		.join("\n");
}

/** The page's requests, a line each. */
export function networkText(page: LivePage): string {
	return [...page.requests.values()]
		.map(
			({ method, url, type, status, ms }) =>
				`${status} ${method} ${url} ${type}${ms === undefined ? "" : ` ${ms} ms`}`,
		)
		.join("\n");
}

/** The selected text; what a password field holds never. */
export const SELECTED = `function () {
	const field = document.activeElement;
	if ((field?.localName === "textarea" || field?.localName === "input") && field.type !== "password" && typeof field.selectionStart === "number")
		return field.value.slice(field.selectionStart, field.selectionEnd) || getSelection().toString();
	return getSelection().toString();
}`;

/** Roles a person acts on: each such element gets a reference. */
const ACTED = new Set(
	"button link textbox searchbox combobox checkbox radio switch tab menuitem menuitemcheckbox menuitemradio option slider spinbutton listbox treeitem".split(
		" ",
	),
);

/** Roles that only hold others: their children stand for them. */
const PLAIN = new Set(
	"none generic RootWebArea InlineTextBox LineBreak paragraph group LayoutTable LayoutTableRow LayoutTableCell".split(
		" ",
	),
);

type AxNode = { readonly role: string; readonly name: string; readonly raw: CdpParams };

/** The page as the browser tells it to a screen reader: its texts, and what can be acted on with its reference. */
async function outline(page: LivePage): Promise<string> {
	const { nodes } = await page.call("Accessibility.getFullAXTree");
	const all = new Map<string, AxNode>();
	const roots: string[] = [];
	for (const each of list(nodes)) {
		const raw = record(each);
		const id = text(raw.nodeId);
		all.set(id, { role: text(record(raw.role).value), name: String(record(raw.name).value ?? ""), raw });
		if (raw.parentId === undefined) roots.push(id);
	}
	const lines: string[] = [];
	let size = 0;
	const walk = (id: string, depth: number, within: string): void => {
		const node = all.get(id);
		if (node === undefined || size > READ_MAX) return;
		const { role, name, raw } = node;
		const hidden = raw.ignored === true || PLAIN.has(role) || (role === "StaticText" && within.includes(name));
		let below = depth;
		if (!hidden && (name !== "" || ACTED.has(role))) {
			const line = `${"  ".repeat(depth)}${lineOf(page, node)}`;
			lines.push(line);
			size += line.length + 1;
			below = depth + 1;
		}
		for (const child of list(raw.childIds)) walk(String(child), below, hidden ? within : name || within);
	};
	for (const root of roots) walk(root, 0, "");
	return lines.length === 0 ? "(the page is empty)" : lines.join("\n");
}

function lineOf(page: LivePage, { role, name, raw }: AxNode): string {
	if (role === "StaticText") return name;
	const parts = [role, JSON.stringify(name.slice(0, 500))];
	if (ACTED.has(role)) parts.push(`[${refOf(page, Number(raw.backendDOMNodeId))}]`);
	const value = String(record(raw.value).value ?? "");
	// A password is told as dots: how many is nobody's business either.
	if (value !== "" && value !== name && !/^[•*]+$/.test(value))
		parts.push(`value ${JSON.stringify(value.slice(0, 500))}`);
	for (const each of list(raw.properties)) {
		const { name: property, value: held } = record(each);
		const state = record(held).value;
		if (property === "level") parts.push(`level ${String(state)}`);
		if ((property === "checked" || property === "expanded" || property === "selected") && state !== undefined)
			parts.push(`${property} ${String(state)}`);
		if (property === "disabled" && state === true) parts.push("disabled");
	}
	return parts.join(" ");
}
