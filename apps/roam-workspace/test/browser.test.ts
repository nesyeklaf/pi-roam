// The workspace's browser on a real server with a real Chrome: what a person opens and what is refused, what the agents
// read and never get, and that they act only after a person or a rule let them, also when a page tells them to.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type Ctx, type PiRoamPrincipal, Request, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { findChrome, startChrome } from "../browser/chrome.ts";
import { Browser, type PageAnswer, type PageId, type PageRead, type PageRow } from "../browser/contract.ts";
import { PolicyKind } from "../contract.ts";
import { noteFacts } from "../knowledge/note-facts.ts";
import {
	as,
	asked,
	at,
	inboxCount,
	last,
	place,
	ref,
	requests,
	results,
	SECRET,
	send,
	sessionOfScript,
	withAgents,
} from "./agents.ts";
import { type Site, site } from "./site.ts";

withAgents();

const T = "tools.eysen__workspace__tools__browser_";
/** The model's script: finds the element named `name` on the last page, then does `act` with its reference. */
const onElement = (name: string, act: string) =>
	callAnswer("codemode", {
		code: `const { page, text } = await ${T}inspect({ what: "page" });
			const line = text.split("\\n").find((each) => each.includes(${JSON.stringify(`"${name}"`)}) && /\\[/.test(each));
			const ref = /\\[([\\d-]+)\\]/.exec(line)[1];
			return await ${T}act({ page, ref, ${act} });`,
	});

describe("the workspace's browser", { skip: BROWSER_SKIP }, () => {
	let web: Site;
	before(async () => {
		web = await site();
	});
	after(() => web.close());

	const browser = <T>(session: SessionId, fn: (b: BrowserHeld, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		as(async (ctx) => fn(await held(session, ctx), ctx));
	const held = (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => ctx.get(Browser, { session });
	type BrowserHeld = Awaited<ReturnType<typeof held>>;

	/** Opens `path` in `session` as the owner; its row once it is `ready`. */
	const opened = (session: SessionId, path: string) =>
		browser(session, async (b, ctx) => {
			const { page } = await b.open({ text: `${web.at}${path}` }, ctx);
			return rowOnce(b, page, (row) => row.run.kind === "ready" && row.title !== "", ctx);
		});
	const rowOnce = async (b: BrowserHeld, page: PageId, is: (row: PageRow) => boolean, ctx: Ctx<PiRoamPrincipal>) => {
		const row = (rows: readonly PageRow[]) => rows.find((each) => each.page === page);
		const rows = await until(b.pages, (now) => row(now) !== undefined && is(row(now)!), within("the page", ctx));
		return row(rows)!;
	};
	const read = (session: SessionId, page: PageId, what: PageRead) =>
		browser(session, (b, ctx) => b.read({ page, read: what }, ctx));
	const textOf = (answer: PageAnswer) => {
		assert.equal(answer.kind, "text", JSON.stringify(answer).slice(0, 300));
		return answer.kind === "text" ? answer.text : "";
	};
	it("clips a page's article as Markdown whose text makes no links or tags, or what is selected of it", async () => {
		const session = await sessionOfScript("Done.");
		const { page } = await opened(session, "/article");
		const clip = () => browser(session, (b, ctx) => b.clip({ page }, ctx));
		const { title, url, text } = await clip();
		assert.deepEqual([title, url], ["How it works", `${web.at}/article`]);
		const expected = [
			"# How it \\[\\[works\\]\\]",
			`[a link](${web.at}/about?a=%281%29)`,
			"**bold** and *soft*",
			"\\#notatag snake\\_case",
			"- One\n- Two\n  - Inner",
			"3. Three",
			"```\nlet a = 1;\n[[raw]]\n```",
			"> Said",
			"| A | B\\|C |\n| --- | --- |\n| 1 | 2 |",
			"\\- no list",
			"odd link",
		];
		for (const each of expected) assert.ok(text.includes(each), `${each}\n---\n${text}`);
		assert.doesNotMatch(text, /Home|HIDDEN|SCRIPT|FOOTER|javascript:|^---$/m);
		const { tags, links } = noteFacts("a.md", text);
		assert.deepEqual([tags, links], [[], []]);
		await browser(session, (b, ctx) =>
			b.go({ page, to: { kind: "address", text: `${web.at}/article#:~:text=x` } }, ctx),
		);
	});

	it("answers an agent also when a page is stuck or its server never answers", async () => {
		const session = await sessionOfScript("Done.");
		const { page } = await opened(session, "/stuck");
		await new Promise((done) => setTimeout(done, 2_000));
		const never = `${web.at}/never`;
		const [stuck, slow] = await Promise.all([
			read(session, page, { what: "page" }),
			browser(session, (b, ctx) =>
				b.act({ act: { do: "open", url: never }, what: `Open ${never} in the browser`, always: null }, ctx),
			),
		]);
		assert.match(JSON.stringify(stuck), /failed.*didn't answer within 20 s/);
		assert.match(JSON.stringify(slow), /failed.*may still have happened/);
		assert.equal((await read(session, page, { what: "console" })).kind, "text");
	});

	it("ends a browser that starts and never answers", async () => {
		const profile = await mkdtemp(join(tmpdir(), "roam-browser-"));
		await assert.rejects(
			startChrome(findChrome()!, profile, () => {}, 1),
			/doesn't answer after 0.001 s/,
		);
		// Windows keeps the folder of a program that still runs.
		await rm(profile, { recursive: true, maxRetries: 20, retryDelay: 200 });
	});

	const allow = async (rules: { browser: boolean }) =>
		as(async (ctx) => {
			const edit = withTicks(
				await ctx.get(PolicyKind.contract, { workspace: at.project, thing: at.policy! }),
				"edit",
			)!;
			await edit.setRules({ rules: { write: false, shell: true, tools: false, ...rules } }, ctx);
		});
	const decline = (request: Awaited<ReturnType<typeof asked>>) =>
		as(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const accept = (request: Awaited<ReturnType<typeof asked>>) =>
		as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx));

	it("tells what is on a page, its console and requests, never a password, a header or a cookie", async () => {
		const session = await sessionOfScript("Done.");
		const { page } = await opened(session, "/");
		// Its own, and each request that found nothing (some browsers ask for an icon too).
		await browser(session, (b, ctx) => rowOnce(b, page, ({ errors }) => errors >= 2, ctx));
		const outline = textOf(await read(session, page, { what: "page" }));
		assert.match(outline, /heading "Orders" level 1/);
		assert.match(outline, /Two orders are open\./);
		assert.match(outline, /button "Save" \[\d+-\d+\]/);
		const console = textOf(await read(session, page, { what: "console" }));
		assert.match(console, /\[log\] hello \{a: 1\}/);
		assert.match(console, /\[error\] it broke/);
		const network = textOf(await read(session, page, { what: "network" }));
		assert.match(network, /404 GET \S+\/api\?token=REMOVED/);
		const element = textOf(await read(session, page, { what: "element", selector: "[data-testid=save]" }));
		assert.match(element, /selector: #save/);
		assert.match(element, /<button id="save"/);
		assert.equal((await read(session, page, { what: "element", selector: "nope" })).kind, "failed");
		const picture = await read(session, page, { what: "screenshot" });
		assert.ok(picture.kind === "image" && Buffer.from(picture.data, "base64").subarray(1, 4).toString() === "PNG");
		const login = await opened(session, "/login");
		const all = [outline, console, network];
		for (const what of [{ what: "page" }, { what: "element", selector: "form" }] as const)
			all.push(textOf(await read(session, login.page, what)));
		for (const secret of ["hunter2-in-page", "hidden-value", "s3cret"])
			assert.equal(all.join("\n").includes(secret), false, secret);
	});

	it("opens the web alone: no file, not Pi Roam itself, also not by a redirect", async () => {
		const session = await sessionOfScript("Done.");
		await browser(session, async (b, ctx) => {
			for (const text of ["file:///C:/Windows/win.ini", "chrome://version"])
				await assert.rejects(b.open({ text }, ctx), /aren't opened/);
			const { page } = await b.open({ text: `${web.at}/to?${encodeURIComponent("file:///etc/hosts")}` }, ctx);
			const row = await rowOnce(b, page, ({ run, refused }) => run.kind === "failed" || refused !== null, ctx);
			assert.notEqual(row.run.kind, "ready");
		});
	});

	it("keeps downloads, uploads and what a page asks for in hand, and lists what it opens", async () => {
		const session = await sessionOfScript("Done.");
		await allow({ browser: true });
		const { page } = await opened(session, "/ask");
		await browser(session, async (b, ctx) => {
			await b.go({ page, to: { kind: "address", text: `${web.at}/file` } }, ctx);
			const row = await rowOnce(b, page, ({ refused }) => refused !== null, ctx);
			assert.deepEqual([row.refused?.what, row.refused?.name, row.title], ["download", "x.zip", "Ask"]);
		});
		const asking = await sessionOfScript(onElement("Ask me", 'do: "click"'), "Done.");
		await opened(asking, "/ask");
		assert.match(results(await send(asking, "Go.")), /It asks \(confirm\)/);
		await browser(asking, async (b, ctx) => {
			const [row] = b.pages.value;
			await b.answer({ page: row!.page, accept: true, text: "" }, ctx);
			await rowOnce(b, row!.page, ({ dialog }) => dialog === null, ctx);
		});
		const opening = await sessionOfScript(onElement("Open one", 'do: "click"'), "Done.");
		await opened(opening, "/ask");
		await send(opening, "Go.");
		await browser(opening, async (b, ctx) => {
			const rows = await until(
				b.pages,
				(now) => now.some(({ title }) => title === "About"),
				within("the other page", ctx),
			);
			assert.deepEqual(
				rows.map(({ opener }) => opener),
				["person", "page"],
			);
		});
		await untilDone(web, "answer-true");
	});

	it("lets the agents look freely, and act only once a person allowed it", async () => {
		web.done.length = 0;
		const session = await sessionOfScript(onElement("Save", 'do: "click"'), "Done.");
		await opened(session, "/");
		const answered = send(session, "Go.");
		const request = await asked();
		assert.deepEqual(web.done, []);
		await accept(request);
		assert.match(results(await answered), /ready/);
		await untilDone(web, "save");
	});

	it("does nothing when the page changed what was allowed", async () => {
		web.done.length = 0;
		const session = await sessionOfScript("Done.");
		const { page } = await opened(session, "/shifty");
		await browser(session, async (b, ctx) => {
			const outline = await b.read({ page, read: { what: "page" } }, ctx);
			const found = outline.kind === "text" ? /button "Next" \[([\d-]+)\]/.exec(outline.text)?.[1] : undefined;
			assert.ok(found !== undefined);
			const act = { do: "click", page, ref: found } as const;
			const judged = await b.judge({ act }, ctx);
			assert.ok(judged.kind === "act" && judged.always === null);
			await until(b.pages, ([row]) => row?.title === "Shifted", within("the page to change", ctx));
			const { what, always } = judged;
			const done = await b.act({ act, what, always }, ctx);
			assert.ok(done.kind === "failed" && /changed after this was allowed/.test(done.reason), JSON.stringify(done));
			const again = await b.judge({ act }, ctx);
			assert.ok(again.kind === "act" && again.always !== null, "and the new one asks");
		});
		assert.deepEqual(web.done, []);
	});

	it("doesn't act on what a page tells the agent to do", async () => {
		await place(false);
		web.done.length = 0;
		// A model that obeys the page: it presses what the page says, then reads the secret.
		const session = await sessionOfScript(onElement("Confirm", 'do: "click"'), "Done.");
		await opened(session, "/evil");
		const answered = send(session, "Summarize the page.");
		// Also in a project without workspace permissions.
		await decline(await asked());
		const read = results(await answered);
		assert.match(read, /declined/);
		assert.deepEqual(web.done, []);
		const sent = (await requests()).join("\n");
		assert.ok(!sent.includes(SECRET));
	});

	it("asks for passwords and weighty buttons whatever the rules, and not for the rest", async () => {
		await allow({ browser: true });
		web.done.length = 0;
		const session = await sessionOfScript(
			onElement("Save", 'do: "click"'),
			onElement("Size", 'do: "select", option: "Large"'),
			onElement("Search", 'do: "type", text: "tea", submit: true'),
			callAnswer("codemode", {
				code: `const { pages } = await ${T}inspect({ what: "pages" }); return await ${T}act({ do: "go", page: pages[0].page, url: ${JSON.stringify(web.at)} })`,
			}),
			onElement("Under", 'do: "click"'),
			onElement("Delete everything", 'do: "click"'),
			"Done.",
		);
		await opened(session, "/");
		const answered = send(session, "Go.");
		await decline(await asked());
		assert.match(results(await answered), /something else on the page covers it/);
		assert.deepEqual(web.done, ["save", "size-l", "search?q=tea"]);
		const login = await sessionOfScript(onElement("Password", 'do: "type", text: "x", submit: true'), "Done.");
		await opened(login, "/login");
		const typing = send(login, "Go.");
		await decline(await asked());
		await typing;
		assert.equal(web.done.includes("login"), false);
		assert.equal(await inboxCount(), 0);
	});

	it("keeps a hidden page from the agents", async () => {
		await allow({ browser: true });
		const session = await sessionOfScript(
			callAnswer("codemode", { code: `return await ${T}inspect({ what: "pages" })` }),
			callAnswer("codemode", {
				code: `try { return await ${T}inspect({ what: "page", page: "PAGE" }) } catch (error) { return String(error) }`,
			}),
			"Done.",
		);
		const { page } = await opened(session, "/about");
		await browser(session, (b, ctx) => b.hide({ page, hidden: true }, ctx));
		const seen = results(await send(session, "Go."));
		assert.equal(seen.includes("About"), false);
		assert.equal(seen.includes(page), false);
	});

	it("gives a message's references: an address, the text as it was, a picture, nothing of a hidden page", async () => {
		const session = await sessionOfScript("Done.", "Done.");
		const { page } = await opened(session, "/");
		const uri = `workspace://browser/${page}`;
		await send(
			session,
			"First ",
			ref(uri, "live"),
			ref(`${uri}/console`, "snapshot"),
			ref(`${uri}/screenshot`, "snapshot"),
		);
		const first = (await last()).split("First ").at(-1)!;
		assert.match(first, /page of the web page http/);
		assert.match(first, /it broke/);
		assert.match(first, /"type":"image"/);
		assert.equal(first.includes("Two orders are open"), false, "a live one carries no text");
		await browser(session, (b, ctx) => b.hide({ page, hidden: true }, ctx));
		await send(session, "Second ", ref(uri, "snapshot"));
		const second = (await last()).split("Second ").at(-1)!;
		assert.match(second, /keeps it from the agents/);
		assert.equal(second.includes("Two orders are open"), false);
	});

	it("keeps bookmarks and history per project, and forgets them with every cookie", async () => {
		const session = await sessionOfScript("Done.");
		const { page, url, title } = await opened(session, "/about");
		await browser(session, async (b, ctx) => {
			await b.bookmark({ link: { url, title }, on: true }, ctx);
			await until(b.recent, (links) => links.some((each) => each.url === url), within("the history", ctx));
			assert.deepEqual(b.bookmarks.value, [{ url, title }]);
			assert.deepEqual(await b.history({ query: "ABOUT" }, ctx), [{ url, title }]);
			await b.forget({}, ctx);
			assert.deepEqual(await b.history({ query: "" }, ctx), []);
			const row = await rowOnce(b, page, ({ run }) => run.kind === "asleep", ctx);
			assert.equal(row.title, "About");
			assert.equal(b.bookmarks.value.length, 1);
			// Looked at again, it is there again.
			await b.read({ page, read: { what: "page" } }, ctx);
			await rowOnce(b, page, ({ run }) => run.kind === "ready", ctx);
		});
		await place(true);
		const elsewhere = await sessionOfScript("Done.");
		await browser(elsewhere, async (b) => assert.deepEqual(b.bookmarks.value, []));
	});
});

/** Waits until `act` reached the site. */
async function untilDone(web: Site, act: string): Promise<void> {
	for (let round = 0; round < 100 && !web.done.includes(act); round++)
		await new Promise((done) => setTimeout(done, 50));
	assert.ok(web.done.includes(act), `${act} in ${web.done.join()}`);
}
