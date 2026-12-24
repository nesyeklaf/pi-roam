// The workspace's browser on the whole page: a web page is opened, seen, pressed and typed into through its picture; an
// element, its console and its picture go along with the message; the page's own question, and what a reload brings back.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { type Site, site } from "./site.ts";
import { pageErrors, press, serverErrors, shows, type World, world } from "./world.ts";

const WIDE = { ...DESKTOP, width: 1500, height: 950 };
const READY = '[data-workspace-page-state="ready"]';
const SHOWN = '[data-workspace-screen="shown"]';

describe("the workspace's browser on the page", { skip: BROWSER_SKIP }, () => {
	let web: Site;
	before(async () => {
		web = await site();
	});
	after(() => web.close());

	async function inWorld(
		script: readonly string[],
		test: (w: World) => Promise<void>,
		viewport: typeof WIDE | typeof PHONE = WIDE,
	): Promise<void> {
		web.done.length = 0;
		const w = await world(script, { viewport });
		try {
			await test(w);
			assert.deepEqual([pageErrors(w), serverErrors(w)], [[], []]);
		} finally {
			await w.close();
		}
	}

	/** Opens the web page at `path` from the browser's empty view, or from the open page's address field. */
	const visit = async (w: World, path: string) => {
		await w.b.click("[data-workspace-address]");
		await press(w, "a", { ctrl: true });
		await w.b.call("Input.insertText", { text: `${web.at}${path}` });
		await press(w, "Enter");
		await w.b.wait(
			`document.querySelector("[data-workspace-address]")?.value === ${JSON.stringify(`${web.at}${path}`)}`,
		);
		await w.b.wait(shows(`${READY} ${SHOWN}`));
	};
	const research = async (w: World) => {
		await w.page.open(w.at());
		await w.b.click("[data-workspace-layouts]");
		await w.b.click('[data-workspace-preset="research"]');
		// On a phone one view shows at a time: the chat first.
		await w.b.evaluate(
			`void (document.querySelector("[data-workspace-browser]") ?? [...document.querySelectorAll("button, [role=tab]")].find((each) => each.textContent.trim() === "Browser")?.click())`,
		);
		await w.b.wait(shows("[data-workspace-browser]"));
	};
	/** Presses the web page's element `selector` where its picture shows it. */
	const pressOn = async (w: World, x: number, y: number) => {
		const at = await w.b.evaluate<{ x: number; y: number }>(
			`(() => { const { left, top } = document.querySelector("[data-workspace-screen]").getBoundingClientRect(); return { x: left + ${x}, y: top + ${y} }; })()`,
		);
		for (const type of ["mousePressed", "mouseReleased"])
			await w.b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
	};
	const did = async (act: string) => {
		for (let round = 0; round < 200 && !web.done.includes(act); round++)
			await new Promise((done) => setTimeout(done, 50));
		assert.ok(web.done.includes(act), `${act} in ${web.done.join()}`);
	};

	it("shows a page as it is, takes presses and typed text, and comes back after a reload", () =>
		inWorld([], async (w) => {
			await research(w);
			await visit(w, "/form");
			// What is drawn is the page's own: its colour, read from the canvas.
			await w.b.wait(
				`(() => { const c = document.querySelector("[data-workspace-screen]"); const [r, g, b] = c.getContext("2d").getImageData(c.width - 20, c.height - 20, 1, 1).data; return r < 60 && g > 100 && b < 60; })()`,
			);
			await pressOn(w, 100, 25);
			await w.b.call("Input.insertText", { text: "gr\u00fc\u00dfe" });
			await press(w, "x");
			await press(w, "Backspace");
			await press(w, "Enter");
			await did(`typed?q=${encodeURIComponent("gr\u00fc\u00dfe")}`);
			await visit(w, "/form");
			await pressOn(w, 100, 75);
			await did("pressed");
			if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-browser.png"));
			await w.b.click("[data-workspace-page-back]");
			await w.b.wait(`document.querySelector("[data-workspace-address]").value.includes("/did/typed")`);
			await w.page.open(w.at());
			await w.b.wait(shows(`${READY} ${SHOWN}`));
			await w.b.wait(`document.querySelector("[data-workspace-address]").value.includes("/did/typed")`);
			// Another layout with a browser shows the page that is open, not an empty one.
			await w.b.click("[data-workspace-layouts]");
			await w.b.click('[data-workspace-preset="debugging"]');
			await w.b.wait(shows("[data-workspace-terminal-new]"));
			await w.b.wait(shows(`${READY} ${SHOWN}`));
			await w.b.wait(`document.querySelector("[data-workspace-address]").value.includes("/did/typed")`);
		}));

	it("takes an element, the console and a picture along with the message", () =>
		inWorld(["Seen."], async (w) => {
			await research(w);
			await visit(w, "/form");
			await w.b.click("[data-workspace-page-pick]");
			await pressOn(w, 100, 75);
			await w.b.wait(shows('[data-workspace-ref*="/element/"]'));
			assert.equal(web.done.includes("pressed"), false, "picked, not pressed");
			for (const part of ["console", "screenshot"]) {
				await w.b.click("[data-workspace-page-menu]");
				await w.b.click(`[data-workspace-page-attach="${part}"]`);
				await w.b.wait(shows(`[data-workspace-ref$="/${part}"]`));
			}
			if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-browser-refs.png"));
			await w.b.click("[data-composer-field] [contenteditable]");
			await w.b.call("Input.insertText", { text: "Look" });
			await w.b.click("[data-composer-send]");
			await w.b.wait(`document.querySelector("[data-workspace-chat]").innerText.includes("Seen.")`);
		}));

	it("shows the page's own question and what it is refused, and a page it opens as a tab", () =>
		inWorld([], async (w) => {
			await research(w);
			await visit(w, "/ask-here");
			await pressOn(w, 50, 25);
			await w.b.wait(shows('[data-workspace-page-dialog="confirm"]'));
			await w.b.click("[data-workspace-dialog-yes]");
			await did("answer-true");
			await pressOn(w, 50, 125);
			await w.b.wait(shows('[data-workspace-page-refused="download"]'));
			await pressOn(w, 50, 75);
			await w.b.wait(`document.querySelector("[data-workspace-address]").value.endsWith("/about")`);
			await w.b.wait(shows(`${READY} ${SHOWN}`));
		}));

	it("comes back by itself after its browser crashed, and after its data was deleted", () =>
		inWorld([], async (w) => {
			await research(w);
			await visit(w, "/form");
			// The next picture is a new one: this canvas is cleared by hand.
			const blank = () =>
				w.b.evaluate(
					`(() => { const c = document.querySelector("[data-workspace-screen]"); c.getContext("2d").clearRect(0, 0, c.width, c.height); })()`,
				);
			const drawn = `(() => { const c = document.querySelector("[data-workspace-screen]"); return c.width > 0 && c.getContext("2d").getImageData(c.width - 20, c.height - 20, 1, 1).data[1] > 100; })()`;
			await blank();
			assert.equal(killBrowser(w.page.server.dataDir), 0);
			await w.b.wait(drawn);
			await w.b.wait(shows(`${READY} ${SHOWN}`));
			await blank();
			await w.b.click("[data-workspace-page-menu]");
			await w.b.click("[data-workspace-page-forget]");
			await w.b.click("[data-things-confirm-go]");
			await w.b.wait(drawn);
			await w.b.wait(shows(`${READY} ${SHOWN}`));
		}));

	it("fits a phone", () =>
		inWorld(
			[],
			async (w) => {
				await research(w);
				await visit(w, "/form");
				assert.equal(await w.b.evaluate("document.documentElement.scrollWidth > innerWidth"), false);
				if (SHOTS) await w.b.screenshot(join(SHOTS, "workspace-browser-phone.png"));
			},
			PHONE,
		));
});

/** Kills the browser whose profile is under `dataDir`, as a crash would; answers the killing command's exit code. */
function killBrowser(dataDir: string): number | null {
	const profile = join(dataDir, "eysen.workspace");
	const [program, args] =
		process.platform === "win32"
			? ([
					"powershell",
					[
						"-NoProfile",
						"-Command",
						`$found = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*user-data-dir=${profile}*' -and $_.CommandLine -notlike '*--type=*' }; if (!$found) { exit 1 }; $found | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`,
					],
				] as const)
			: (["pkill", ["-9", "-f", `user-data-dir=${profile}`]] as const);
	return spawnSync(program, args).status;
}
