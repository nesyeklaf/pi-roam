// A web page as Markdown, for a note: its article (or what the person selected) with headings, lists, tables, code and
// links, without its navigation, forms and scripts. What Markdown and Obsidian would read as marks is escaped, so a page's
// text makes no link, tag or property in the vault.

import { told } from "./address.ts";
import { look } from "./element.ts";
import type { LivePage } from "./page.ts";

/** The longest text clipped, in characters. */
const CLIP_MAX = 500_000;

/** What of `page` a note keeps. */
export async function clipPage(
	page: LivePage,
): Promise<{ readonly url: string; readonly title: string; readonly text: string }> {
	const read = await look(page, MARKDOWN, undefined, [CLIP_MAX]);
	return { url: told(page.now.url), title: page.now.title.slice(0, 500), text: typeof read === "string" ? read : "" };
}

/** Run in the page's isolated world: the page's own scripts can't change what these functions do. */
const MARKDOWN = `function (max) {
	const SKIP = new Set("SCRIPT STYLE NOSCRIPT TEMPLATE NAV ASIDE FOOTER FORM BUTTON INPUT SELECT TEXTAREA IFRAME SVG CANVAS VIDEO AUDIO OBJECT DIALOG".split(" "));
	const BLOCK = new Set("ADDRESS ARTICLE BLOCKQUOTE DD DETAILS DIV DL DT FIGCAPTION FIGURE H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN OL P PRE SECTION SUMMARY TABLE UL".split(" "));
	const selection = getSelection();
	const range = selection && !selection.isCollapsed && selection.toString().trim() !== "" ? selection.getRangeAt(0) : undefined;
	const long = (node) => node && node.innerText && node.innerText.trim().length > 200;
	const root = range
		? (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)
		: [...document.querySelectorAll("article"), ...document.querySelectorAll("main, [role=main]")].filter(long)
			.sort((a, b) => b.innerText.length - a.innerText.length)[0] || document.body;
	let size = 0;
	const kept = (node) => {
		if (range && !range.intersectsNode(node)) return false;
		if (node.nodeType !== 1) return true;
		if (SKIP.has(node.tagName.toUpperCase()) || node.hidden || node.getAttribute("aria-hidden") === "true") return false;
		const style = getComputedStyle(node);
		return style.display !== "none" && style.visibility !== "hidden";
	};
	const textOf = (node) => {
		let text = node.data;
		if (range) {
			const from = node === range.startContainer ? range.startOffset : 0;
			const to = node === range.endContainer ? range.endOffset : text.length;
			text = text.slice(from, to);
		}
		size += text.length;
		return size > max ? "" : text;
	};
	const escaped = (text) => text.replace(/[\\\\\`*_\\[\\]<>|$]|#(?=[^\\s#])|%(?=%)|=(?==)|~(?=~)/g, "\\\\$&");
	const target = (value) => {
		try {
			const url = new URL(value, document.baseURI);
			return /^https?:$/.test(url.protocol) ? url.href.replace(/[()\\s<>]/g, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")) : "";
		} catch {
			return "";
		}
	};
	const wrap = (text, mark) => {
		const inner = text.trim();
		return inner === "" ? text : text.replace(inner, () => mark + inner + mark);
	};
	const coded = (text) => {
		const ticks = "\`".repeat(Math.max(0, ...(text.match(/\`+/g) || []).map((run) => run.length)) + 1);
		return ticks + (/^\`|\`$/.test(text) ? " " + text + " " : text) + ticks;
	};
	const raw = (node) => {
		let out = "";
		for (const child of node.childNodes) if (kept(child)) out += child.nodeType === 3 ? textOf(child) : child.nodeName === "BR" ? "\\n" : child.nodeType === 1 ? raw(child) : "";
		return out;
	};
	const inline = (node) => {
		if (node.nodeType === 3) return escaped(textOf(node).replace(/\\s+/g, " "));
		if (node.nodeType !== 1 || !kept(node)) return "";
		const inner = () => [...node.childNodes].map(inline).join("");
		switch (node.tagName) {
			case "BR": return "\\n";
			case "STRONG": case "B": return wrap(inner(), "**");
			case "EM": case "I": return wrap(inner(), "*");
			case "DEL": case "S": return wrap(inner(), "~~");
			case "CODE": case "KBD": case "SAMP": { const text = raw(node).replace(/\\s+/g, " "); return text.trim() === "" ? "" : coded(text); }
			case "IMG": { const to = target(node.currentSrc || node.src); return to === "" ? "" : "![" + escaped((node.alt || "").replace(/\\s+/g, " ")) + "](" + to + ")"; }
			case "A": {
				const text = inner();
				const to = node.hasAttribute("href") ? target(node.getAttribute("href")) : "";
				return to === "" || text.trim() === "" ? text : text.replace(text.trim(), () => "[" + text.trim().replace(/\\n+/g, " ") + "](" + to + ")");
			}
			default: return inner();
		}
	};
	// A line that would start a list, a quote or a rule is no mark either.
	const line = (text) => text.split("\\n").map((each) => each.trim().replace(/^([-+]|#{1,6}|\\d+[.)])(?=\\s|$)/, (mark) => /\\d/.test(mark) ? mark.slice(0, -1) + "\\\\" + mark.at(-1) : "\\\\" + mark).replace(/^(-{3,})$/, "\\\\$1")).filter((each) => each !== "").join("  \\n");
	const indent = (text, by) => text.split("\\n").map((each, at) => at === 0 || each === "" ? each : by + each).join("\\n");
	const blocks = (node) => {
		const out = [];
		let run = "";
		const flush = () => { const text = line(run); if (text !== "") out.push(text); run = ""; };
		for (const child of node.childNodes) {
			if (!kept(child)) continue;
			const own = child.nodeType === 1 && (BLOCK.has(child.tagName) || [...child.children].some((each) => BLOCK.has(each.tagName)));
			if (!own) { run += inline(child); continue; }
			flush();
			const made = block(child);
			if (made !== "") out.push(made);
		}
		flush();
		return out.join("\\n\\n");
	};
	const block = (node) => {
		const heading = /^H([1-6])$/.exec(node.tagName);
		if (heading) { const text = line(inline(node)).replace(/\\s*\\n/g, " "); return text === "" ? "" : "#".repeat(Number(heading[1])) + " " + text; }
		switch (node.tagName) {
			case "HR": return "---";
			case "PRE": {
				const text = raw(node).replace(/\\n+$/, "");
				const fence = "\`".repeat(Math.max(2, ...(text.match(/\`+/g) || []).map((run) => run.length)) + 1);
				return text.trim() === "" ? "" : fence + "\\n" + text + "\\n" + fence;
			}
			case "BLOCKQUOTE": { const text = blocks(node); return text === "" ? "" : text.split("\\n").map((each) => each === "" ? ">" : "> " + each).join("\\n"); }
			case "UL": case "OL": {
				let n = node.tagName === "OL" ? node.start : 0;
				return [...node.children].filter(kept).map((item) => {
					const mark = node.tagName === "OL" ? n++ + ". " : "- ";
					const text = blocks(item).replace(/\\n\\n(?=(?:- |\\d+\\. ))/g, "\\n");
					return text === "" ? "" : mark + indent(text, " ".repeat(mark.length));
				}).filter((each) => each !== "").join("\\n");
			}
			case "TABLE": {
				const rows = [...node.rows].filter(kept).map((row) => [...row.cells].map((cell) => line(inline(cell)).replace(/\\s*\\n/g, " ")));
				const width = Math.max(0, ...rows.map((row) => row.length));
				// A table that only places things is its blocks.
				if (width < 2 || node.querySelector("table")) return [...node.rows].filter(kept).flatMap((row) => [...row.cells].map(blocks)).filter((each) => each !== "").join("\\n\\n");
				const shown = rows.map((row) => "| " + Array.from({ length: width }, (_, at) => row[at] || "").join(" | ") + " |");
				return [shown[0], "|" + " --- |".repeat(width), ...shown.slice(1)].join("\\n");
			}
			default: return blocks(node);
		}
	};
	return block(root).slice(0, max);
}`;
