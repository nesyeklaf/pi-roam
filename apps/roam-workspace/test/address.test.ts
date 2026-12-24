// Web addresses (`browser/address.ts`): what a typed text opens, what is never opened, what is told of one. And the
// judging of keys (`browser/keys.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addressOf, checked, told } from "../browser/address.ts";
import { keyOf } from "../browser/keys.ts";

const PI = { port: 4871, hostname: "Desk" };
const opens = (typed: string) => {
	const address = addressOf(typed, PI);
	return address.kind === "url" ? address.url : `refused: ${address.reason}`;
};

describe("the address field", () => {
	it("opens addresses, hosts and this device's ports, and searches the rest", () => {
		assert.equal(opens(" https://a.example/x?y#z "), "https://a.example/x?y#z");
		assert.equal(opens("a.example/x"), "https://a.example/x");
		assert.equal(opens("localhost:3000/app"), "http://localhost:3000/app");
		assert.equal(opens("127.0.0.1:80"), "http://127.0.0.1/");
		assert.equal(opens("[::1]:3000"), "http://[::1]:3000/");
		assert.equal(opens("devbox:3000"), "https://devbox:3000/");
		assert.equal(opens(""), "about:blank");
		for (const words of ["how to: cook", "chrome", "what is a.b c"])
			assert.match(opens(words), /^https:\/\/duckduckgo\.com/);
	});

	it("never opens files, the browser's own pages or scripts", () => {
		for (const typed of [
			"file:///etc/passwd",
			"chrome://settings",
			"javascript:alert(1)",
			"data:text/html,x",
			"view-source:https://a.example",
			"devtools://x",
		])
			assert.match(opens(typed), /^refused/, typed);
	});

	it("never opens Pi Roam's own page, however it is written", () => {
		for (const host of [
			"localhost",
			"LOCALHOST.",
			"a.localhost",
			"127.0.0.1",
			"127.1",
			"2130706433",
			"0x7f.1",
			"0.0.0.0",
			"[::1]",
			"[::ffff:127.0.0.1]",
			"desk",
		])
			assert.equal(checked(`http://${host}:4871/w/x`, PI).kind, "refused", host);
		assert.equal(checked("http://localhost:4872/", PI).kind, "url");
		assert.equal(checked("https://a.example:4871/", PI).kind, "url");
	});
});

describe("an address told to a model", () => {
	it("has no user, password or value named as a secret", () => {
		assert.equal(
			told("https://u:p@a.example/x?q=1&access_token=abc&code=9"),
			"https://a.example/x?q=1&access_token=REMOVED&code=REMOVED",
		);
		assert.equal(told("https://a.example/#id_token=abc"), "https://a.example/#REMOVED");
		assert.equal(told("https://a.example/#part-2"), "https://a.example/#part-2");
	});
});

describe("keys by name", () => {
	it("are characters, named keys and those with modifiers, nothing else", () => {
		assert.deepEqual(keyOf("a"), { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 0, text: "a" });
		assert.deepEqual(keyOf("Control+a"), {
			key: "a",
			code: "KeyA",
			windowsVirtualKeyCode: 65,
			modifiers: 2,
			text: undefined,
		});
		assert.equal(keyOf("Enter")?.text, "\r");
		assert.equal(keyOf("+")?.key, "+");
		for (const name of ["", "Nope", "Hyper+a", "constructor"]) assert.equal(keyOf(name), undefined, name);
	});
});
