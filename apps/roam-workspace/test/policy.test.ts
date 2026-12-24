// The policy's decisions (`context/policy.ts`) and the secret paths (`context/secrets.ts`), pure: hostile spellings of a
// secret, destructive commands, which tool does what, and Pi's own file mention cut before the model (`context/gate.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import { changeText, withoutSecretMentions } from "../context/gate.ts";
import { actionOf, DEFAULT_POLICY, decide, destructive } from "../context/policy.ts";
import { secretInCommand, secretPath } from "../context/secrets.ts";

const FREE = { write: true, shell: true, tools: true, browser: true };

describe("secret paths", () => {
	for (const path of [
		".env",
		"/srv/app/.env",
		"C:\\app\\.ENV",
		"C:\\app\\.env::$DATA",
		"C:\\app\\.env. ",
		".env.production",
		"config/prod.env",
		"~/.ssh/config",
		"/home/a/.aws/credentials",
		"deploy/server.pem",
		"C:\\app\\ENV~1",
		"id_ed25519",
		"C:/Users/a/AppData/Local/Google/Chrome/User Data/Default/Login Data",
	])
		it(`are seen: ${path}`, () => assert.ok(secretPath(path) !== undefined));

	for (const path of [
		"src/env.ts",
		".env.example",
		"C:\\app\\src\\main.ts",
		"docs/environment.md",
		"src/keys.ts",
		"id_ed25519.pub",
		"~/notes.md",
	])
		it(`are not ordinary ones: ${path}`, () => assert.equal(secretPath(path), undefined));

	it("are found in a command's words", () => {
		assert.equal(secretInCommand("cat src/a.ts .env"), ".env");
		assert.equal(secretInCommand('type "C:\\app\\.env"'), "C:\\app\\.env");
		assert.equal(secretInCommand("grep KEY <.env.local"), ".env.local");
		assert.equal(secretInCommand("cat .env*"), ".env*");
		assert.equal(secretInCommand("npm test -- src/env.test.ts"), undefined);
	});
});

describe("destructive commands", () => {
	for (const command of [
		"rm -rf build",
		"cd x && rm -fr .",
		"rm --recursive x",
		"Remove-Item x -Recurse -Force",
		"git reset --hard HEAD~1",
		"git -C x push origin main --force",
		"git push origin +main",
		"git clean -fd",
		"find . -name '*.log' -delete",
		"psql -c 'DROP TABLE users'",
		"npm publish",
	])
		it(`are seen: ${command}`, () => assert.ok(destructive(command) !== undefined));

	for (const command of [
		"npm test",
		"git status",
		"git push origin main",
		"ls -la",
		"node scripts/format.ts",
		"git checkout main",
	])
		it(`are not ordinary ones: ${command}`, () => assert.equal(destructive(command), undefined));
});

describe("decisions", () => {
	it("read freely but for secrets, whatever the rules", () => {
		assert.equal(decide([DEFAULT_POLICY], { kind: "read", path: "src/a.ts" }).kind, "allow");
		assert.equal(decide([FREE], { kind: "read", path: ".env" }).kind, "deny");
	});

	it("ask for a write until a rule allows it, for a secret always", () => {
		assert.equal(decide([DEFAULT_POLICY], { kind: "write", path: "a.ts" }).kind, "ask");
		assert.equal(decide([FREE], { kind: "write", path: "a.ts" }).kind, "allow");
		assert.deepEqual(decide([DEFAULT_POLICY], { kind: "write", path: "/x/a.ts", replaces: true, outside: true }), {
			kind: "ask",
			because: "it replaces a whole file that is there, outside the project's folder",
		});
		assert.equal(decide([FREE], { kind: "write", path: ".env" }).kind, "ask");
	});

	it("run commands, but ask for a destructive one or one naming a secret, whatever the rules", () => {
		assert.equal(decide([DEFAULT_POLICY], { kind: "run", command: "npm test" }).kind, "allow");
		assert.equal(decide([FREE], { kind: "run", command: "rm -rf dist" }).kind, "ask");
		assert.equal(decide([FREE], { kind: "run", command: "cat .env" }).kind, "ask");
	});

	it("take the strictest of several places' rules", () => {
		assert.equal(decide([FREE, DEFAULT_POLICY], { kind: "write", path: "a.ts" }).kind, "ask");
	});

	it("know Pi's own tools from others'", () => {
		assert.equal(actionOf("handoff", {}).kind, "free");
		assert.equal(actionOf("reply", {}).kind, "free");
		assert.equal(actionOf("mcp__github__create_issue", {}).kind, "tool");
		assert.equal(actionOf("acme__mail__tools__send", {}).kind, "tool");
		assert.equal(actionOf("pi__markdown_documents__document__write", {}).kind, "free");
		assert.deepEqual(actionOf("pi__terminals__tools__send", { keys: ["rm -rf x", "Enter"] }), {
			kind: "run",
			command: "rm -rf x Enter",
		});
	});
});

describe("Pi's own file mention of a secret", () => {
	const text = (value: string) => ({ type: "text" as const, text: value });
	const open = (path: string) => text(`<mention n="1" type="pi__files__file" machine="m" path="${path}" label="x">`);
	const user = (...content: ReturnType<typeof text>[]): Message => ({ role: "user", content, timestamp: 0 });

	it("reaches the model without what was read of it", () => {
		const sent = user(text("Look at @x"), open("/app/.env"), text("KEY=1"), text("</mention>"), text("after"));
		const { content } = withoutSecretMentions(sent) as { content: { text: string }[] };
		assert.deepEqual(
			content.map((block) => block.text.includes("KEY=1")),
			[false, false, false],
		);
		assert.match(content[1]!.text, /withheld=.*\/>$/);
		assert.equal(content[2]!.text, "after");
	});

	it("leaves any other message as it is", () => {
		const sent = user(open("/app/main.ts"), text("KEY=1"), text("</mention>"));
		assert.equal(withoutSecretMentions(sent), sent);
	});
});

describe("what a person is shown of a change", () => {
	it("is the old and new lines, each marked", () => {
		const edits = [
			{ oldText: "a\nb", newText: "c" },
			{ oldText: "d", newText: "e\r+ f" },
		];
		assert.equal(changeText({ edits }), "- a\n- b\n+ c\n\n- d\n+ e\n+ + f");
		assert.equal(changeText({ content: "whole" }), "whole");
	});

	it("leaves out nothing it does not know", () => {
		for (const change of [
			{ content: "a", mode: 1 },
			{ edits: [{ oldText: "a", newText: "b", all: true }] },
			{ edits: "a" },
		])
			assert.deepEqual(JSON.parse(changeText(change)), change);
	});
});
