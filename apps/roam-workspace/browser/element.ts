// One element of a page: found by an outline's reference or a selector, described, and what of it matters before an act.
// Every look runs in a world of its own beside the page's scripts, so the page can't change what is said of it.

import { type CdpParams, number, record, text } from "./cdp.ts";
import type { LivePage } from "./page.ts";

/** An element as it is told. */
export type ElementInfo = {
	readonly tag: string;
	readonly role: string;
	/** What names it: its label, its text, its placeholder. */
	readonly label: string;
	readonly type: string;
	readonly text: string;
	/** Its markup, without scripts and without what password and hidden fields hold. */
	readonly html: string;
	readonly selector: string;
	readonly styles: string;
	readonly box: string;
	/** Whether it is a field for a password, a one-time code or a card. */
	readonly secret: boolean;
	/** Whether it is in a form, or on a page, that asks for a password. */
	readonly signIn: boolean;
	/** Where its form or link goes; `""`: nowhere. */
	readonly to: string;
};

/** The world's name, as Chrome lists it. */
const WORLD = "eysen-workspace";

/** The longest markup and text of one element told. */
const HTML_MAX = 6_000;
const TEXT_MAX = 4_000;

/** The reference of the node `node` in the page's document now: good until it goes to another one. */
export function refOf(page: LivePage, node: number): string {
	return `${page.document}-${node}`;
}

/** The node `ref` names, or `undefined` where the page has gone on since. */
export function nodeOf(page: LivePage, ref: string): number | undefined {
	const [document, node] = ref.split("-").map(Number);
	return document === page.document && Number.isSafeInteger(node) ? node : undefined;
}

/** Runs `declaration` with the page's own world left out; `this` is `node` when one is given. Answers what it returns. */
export async function look(
	page: LivePage,
	declaration: string,
	node?: number,
	args: readonly unknown[] = [],
): Promise<unknown> {
	const { frameTree } = await page.call("Page.getFrameTree");
	const { executionContextId } = await page.call("Page.createIsolatedWorld", {
		frameId: text(record(record(frameTree).frame).id),
		worldName: WORLD,
	});
	const at: CdpParams =
		node === undefined
			? { executionContextId }
			: {
					objectId: record(
						(await page.call("DOM.resolveNode", { backendNodeId: node, executionContextId })).object,
					).objectId,
				};
	const { result, exceptionDetails } = await page.call("Runtime.callFunctionOn", {
		...at,
		functionDeclaration: declaration,
		arguments: args.map((value) => ({ value })),
		returnByValue: true,
	});
	if (exceptionDetails !== undefined)
		throw new Error(text(record(exceptionDetails).text) || "the page could not be read");
	return record(result).value;
}

/** The node selector `selector` names first; `undefined`: none, or no selector. */
export async function nodeAt(page: LivePage, selector: string): Promise<number | undefined> {
	const { root } = await page.call("DOM.getDocument", { depth: 0 });
	try {
		const { nodeId } = await page.call("DOM.querySelector", { nodeId: number(record(root).nodeId), selector });
		if (number(nodeId) === 0) return undefined;
		const { node } = await page.call("DOM.describeNode", { nodeId });
		return number(record(node).backendNodeId);
	} catch {
		return undefined;
	}
}

/** What element `node` is. */
export async function describe(page: LivePage, node: number): Promise<ElementInfo> {
	const found = record(await look(page, DESCRIBE, node, [HTML_MAX, TEXT_MAX]));
	return {
		tag: text(found.tag),
		role: text(found.role),
		label: text(found.label),
		type: text(found.type),
		text: text(found.text),
		html: text(found.html),
		selector: text(found.selector),
		styles: text(found.styles),
		box: text(found.box),
		secret: found.secret === true,
		signIn: found.signIn === true,
		to: text(found.to),
	};
}

/** An element in a few words: its role and its name. */
export function inWords({ role, tag, label }: Pick<ElementInfo, "role" | "tag" | "label">): string {
	return `${role || tag} ${JSON.stringify(label)}`;
}

const DESCRIBE = `function (htmlMax, textMax) {
	const el = this.nodeType === 1 ? this : this.parentElement;
	const clean = (text) => (text ?? "").replace(/\\s+/g, " ").trim();
	const one = (selector) => { try { return document.querySelectorAll(selector).length === 1; } catch { return false; } };
	const path = () => {
		const parts = [];
		for (let at = el; at && at.nodeType === 1; at = at.parentElement) {
			for (const name of ["id", "data-testid", "name"]) {
				const value = at.getAttribute(name);
				if (!value) continue;
				const own = name === "id" ? "#" + CSS.escape(value) : at.localName + "[" + name + "=" + JSON.stringify(value) + "]";
				if (one(own)) return [own, ...parts].join(" > ");
			}
			const same = at.parentElement ? [...at.parentElement.children].filter((each) => each.localName === at.localName) : [at];
			parts.unshift(at.localName + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(at) + 1) + ")" : ""));
		}
		return parts.join(" > ");
	};
	const type = el.localName === "input" ? el.type : "";
	const fill = (field) => /^(cc-|one-time-code|current-password|new-password)/.test(field.getAttribute("autocomplete") ?? "");
	const asks = (within) => [...within.querySelectorAll("input")].some((each) => each.type === "password" || fill(each));
	const copy = el.cloneNode(true);
	for (const each of [copy, ...copy.querySelectorAll("*")]) {
		if (each.localName === "script" || each.localName === "style") each.textContent = "";
		if (each.localName === "input" && (each.type === "password" || each.type === "hidden" || fill(each))) each.removeAttribute("value");
	}
	const named = clean(el.getAttribute("aria-label")) || clean([...(el.labels ?? [])].map((each) => each.innerText).join(" "));
	const words = type === "submit" || type === "button" ? el.value : el.innerText;
	const style = getComputedStyle(el);
	const box = el.getBoundingClientRect();
	const form = el.form ?? el.closest("form");
	return {
		tag: el.localName,
		role: el.getAttribute("role") ?? ({ a: "link", button: "button", select: "combobox", textarea: "textbox", img: "image" })[el.localName]
			?? (el.localName === "input" ? (["submit", "button", "reset", "image"].includes(type) ? "button" : ["checkbox", "radio"].includes(type) ? type : "textbox") : ""),
		label: (named || clean(words) || clean(el.getAttribute("placeholder")) || clean(el.getAttribute("title")) || clean(el.getAttribute("alt")) || clean(el.getAttribute("name"))).slice(0, 200),
		type,
		text: clean(el.innerText).slice(0, textMax),
		html: copy.outerHTML.slice(0, htmlMax),
		selector: path(),
		styles: ["display", "position", "color", "background-color", "font-size", "font-weight", "margin", "padding", "z-index", "opacity", "visibility", "overflow"]
			.map((name) => name + ": " + style.getPropertyValue(name)).join("; "),
		box: [box.x, box.y, box.width, box.height].map(Math.round).join(" "),
		secret: type === "password" || (el.localName === "input" && fill(el)),
		signIn: asks(form ?? document) || asks(document),
		to: el.closest("a")?.href ?? form?.action ?? "",
	};
}`;
