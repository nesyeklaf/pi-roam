// What the agents do on a page: judged first, for the person asked and the rules (`context/gate.ts`), then done as a person
// would do it, with real presses and keys. A press goes only to the element it names: one that is covered is refused.

import { addressOf, type PiAt, told } from "./address.ts";
import { list, number } from "./cdp.ts";
import type { Judged, PageAct } from "./contract.ts";
import { describe, type ElementInfo, inWords, look, nodeOf } from "./element.ts";
import { keyOf } from "./keys.ts";
import type { LivePage } from "./page.ts";
import { GONE } from "./read-page.ts";

/** An act on a page that is there: any but opening one. */
export type ActOnPage = Exclude<PageAct, { readonly do: "open" }>;

/** Words on a button that take something away, spend money or tell the world. Best effort, English and German. */
const WEIGHTY =
	/(?<!\p{L})(delete|remove|erase|destroy|drop|reset|revoke|cancel (subscription|account)|deactivate|pay|buy|purchase|order|checkout|subscribe|donate|transfer|send|publish|post|deploy|merge|approve|authorize|allow|accept|grant|confirm|löschen|entfernen|zurücksetzen|kündigen|bezahlen|kaufen|bestellen|überweisen|senden|veröffentlichen|genehmigen|zulassen|akzeptieren|bestätigen)(?!\p{L})/iu;

/** What `act` is, in the words a person is asked with. */
export async function judge(page: LivePage | undefined, act: PageAct, pi: PiAt): Promise<Judged> {
	if (act.do === "open" || act.do === "go") {
		const address = addressOf(act.url, pi);
		if (address.kind === "refused") return { kind: "refused", reason: address.reason };
		return { kind: "act", what: `Open ${address.url} in the browser`, always: null };
	}
	if (page === undefined) return { kind: "refused", reason: "that page isn't open" };
	const at = `on ${told(page.now.url)}`;
	switch (act.do) {
		case "back":
		case "forward":
		case "reload":
		case "close":
			return { kind: "act", what: `Browser: ${act.do} ${at}`, always: null };
		case "scroll":
			return { kind: "act", what: `Scroll ${act.by} pixels ${at}`, always: null };
		case "press": {
			if (keyOf(act.key) === undefined) return { kind: "refused", reason: `${act.key} is no key it knows` };
			return { kind: "act", what: `Press ${act.key} ${at}`, always: (await signsIn(page)) ? SIGN_IN : null };
		}
		case "answer": {
			const { dialog } = page.now;
			if (dialog === null) return { kind: "refused", reason: "the page asks nothing" };
			const answer = act.accept ? `Accept${act.text === "" ? "" : ` with ${JSON.stringify(act.text)}`}` : "Dismiss";
			return {
				kind: "act",
				what: `${answer} ${at}: ${JSON.stringify(dialog.message)}`,
				always: act.accept && dialog.kind !== "alert" ? "it answers the page's own question" : null,
			};
		}
		case "click":
		case "type":
		case "select": {
			const node = nodeOf(page, act.ref);
			if (node === undefined) return { kind: "refused", reason: GONE };
			const element = await describe(page, node);
			if (element.type === "file") return { kind: "refused", reason: "files aren't given to web pages" };
			const always = why(element, act.do);
			if (act.do === "click") return { kind: "act", what: `Click ${inWords(element)} ${at}`, always };
			if (act.do === "select")
				return { kind: "act", what: `Choose ${JSON.stringify(act.option)} in ${inWords(element)} ${at}`, always };
			const enter = act.submit ? ", then press Enter" : "";
			return { kind: "act", what: `Type into ${inWords(element)} ${at}${enter}:\n\n${act.text}`, always };
		}
	}
}

const SIGN_IN = "the page asks for a password";

function why(element: ElementInfo, how: "click" | "type" | "select"): string | null {
	if (element.secret) return "it is a field for a password, a code or a card";
	if (element.signIn) return SIGN_IN;
	return how === "click" && WEIGHTY.test(element.label)
		? `the button says ${JSON.stringify(element.label.slice(0, 60))}`
		: null;
}

async function signsIn(page: LivePage): Promise<boolean> {
	return (
		(await look(page, `function () { return document.querySelector("input[type=password]") !== null; }`)) !== false
	);
}

/** Does `act` on `page`; answers why it couldn't, else `undefined`. */
export async function doAct(page: LivePage, act: ActOnPage, pi: PiAt): Promise<string | undefined> {
	switch (act.do) {
		case "go": {
			const address = addressOf(act.url, pi);
			if (address.kind === "refused") return address.reason;
			await page.go(address.url);
			return undefined;
		}
		case "back":
			await page.step(-1);
			return undefined;
		case "forward":
			await page.step(1);
			return undefined;
		case "reload":
			await page.call("Page.reload");
			return undefined;
		case "close":
			return undefined;
		case "scroll":
			await page.call("Input.dispatchMouseEvent", {
				type: "mouseWheel",
				x: page.size.width / 2,
				y: page.size.height / 2,
				deltaX: 0,
				deltaY: act.by,
			});
			return undefined;
		case "press":
			return press(page, act.key);
		case "answer":
			await page.answer(act.accept, act.text);
			return undefined;
		case "click":
		case "type":
		case "select": {
			const node = nodeOf(page, act.ref);
			if (node === undefined) return GONE;
			if (act.do === "click") return click(page, node);
			if (act.do === "select")
				return (await look(page, SELECT, node, [act.option])) === true ? undefined : "it has no such option";
			await page.call("DOM.focus", { backendNodeId: node });
			await look(
				page,
				`function () { if (typeof this.select === "function") this.select(); else getSelection().selectAllChildren(this); }`,
				node,
			);
			if (act.text === "") await press(page, "Backspace");
			else await page.call("Input.insertText", { text: act.text });
			return act.submit ? press(page, "Enter") : undefined;
		}
	}
}

async function press(page: LivePage, name: string): Promise<string | undefined> {
	const key = keyOf(name);
	if (key === undefined) return `${name} is no key it knows`;
	await page.call("Input.dispatchKeyEvent", { type: key.text === undefined ? "rawKeyDown" : "keyDown", ...key });
	await page.call("Input.dispatchKeyEvent", { ...key, text: undefined, type: "keyUp" });
	return undefined;
}

async function click(page: LivePage, node: number): Promise<string | undefined> {
	await page.call("DOM.scrollIntoViewIfNeeded", { backendNodeId: node });
	const { quads } = await page.call("DOM.getContentQuads", { backendNodeId: node });
	const quad = list(list(quads)[0]).map(number);
	if (quad.length !== 8) return "it has no place on the page to press";
	const x = (quad[0]! + quad[2]! + quad[4]! + quad[6]!) / 4;
	const y = (quad[1]! + quad[3]! + quad[5]! + quad[7]!) / 4;
	if ((await look(page, HIT, node, [x, y])) !== true) return "something else on the page covers it";
	const at = { x, y, button: "left", clickCount: 1 };
	await page.call("Input.dispatchMouseEvent", { ...at, type: "mouseMoved", button: "none", clickCount: 0 });
	await page.call("Input.dispatchMouseEvent", { ...at, type: "mousePressed" });
	// A question the page asks at once holds the answer back until it is settled: the press is done either way.
	const released = page.call("Input.dispatchMouseEvent", { ...at, type: "mouseReleased" });
	await Promise.race([released.catch(() => {}), new Promise((done) => setTimeout(done, 1_000))]);
	return undefined;
}

/** Whether a press at a point reaches the element: itself, something in it, or the label that stands for it. */
const HIT = `function (x, y) {
	let hit = document.elementFromPoint(x, y);
	while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y);
	for (let at = hit; at; at = at.parentElement ?? at.getRootNode().host) if (at === this || [...(this.labels ?? [])].includes(at)) return true;
	return false;
}`;

const SELECT = `function (wanted) {
	const option = [...(this.options ?? [])].find((each) => each.label.trim() === wanted || each.value === wanted);
	if (!option) return false;
	this.value = option.value;
	this.dispatchEvent(new Event("input", { bubbles: true }));
	this.dispatchEvent(new Event("change", { bubbles: true }));
	return true;
}`;

/** How long an act's effect is waited for, and how long a page that then loads. */
const SETTLE_MS = 400;
const LOAD_MS = 8_000;

/** How `page` stands once what an act set going has come to rest. */
export async function afterwards(page: LivePage): Promise<string> {
	const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
	await wait(SETTLE_MS);
	for (let waited = 0; page.now.run.kind === "loading" && page.now.dialog === null && waited < LOAD_MS; waited += 100)
		await wait(100);
	const { url, title, run, dialog, errors } = page.now;
	return [
		`${told(url)} ${JSON.stringify(title)}: ${run.kind === "failed" ? `failed, ${run.details}` : run.kind}`,
		...(errors === 0 ? [] : [`${errors} errors in its console`]),
		...(dialog === null ? [] : [`It asks (${dialog.kind}): ${JSON.stringify(dialog.message)}`]),
	].join("\n");
}
