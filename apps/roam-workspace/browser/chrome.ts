// The browser's process: an installed Chrome, Edge or Chromium found on this device and started without a window, with a
// profile folder of its own. Nothing of the person's own browser is in it: no sign-in, no cookie, no extension.
// It ends with its pipe, so one whose server died doesn't stay.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { Cdp, type CdpEvent } from "./cdp.ts";

/** A running browser. */
export type Chrome = {
	readonly cdp: Cdp;
	/** Settles once its process is gone. */
	readonly ended: Promise<void>;
	/** Ends it, by force when it doesn't end by itself. */
	stop(): Promise<void>;
};

/** How long it may take until it speaks the protocol; one that never does is ended. */
const START_MS = 30_000;

/** How long it may take to end by itself. */
const STOP_MS = 5_000;

/** The browser to use on this device: the one `CHROMIUM_BIN` names, else an installed one; `undefined`: none. */
export function findChrome(
	env: NodeJS.ProcessEnv = process.env,
	there: (path: string) => boolean = existsSync,
): string | undefined {
	if (env.CHROMIUM_BIN) return env.CHROMIUM_BIN;
	return candidates(env).find(there);
}

function candidates(env: NodeJS.ProcessEnv): readonly string[] {
	switch (process.platform) {
		case "win32": {
			const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(
				(root) => root !== undefined,
			);
			const programs = [
				"Google\\Chrome\\Application\\chrome.exe",
				"Microsoft\\Edge\\Application\\msedge.exe",
				"Chromium\\Application\\chrome.exe",
			];
			return programs.flatMap((program) => roots.map((root) => join(root, program)));
		}
		case "darwin":
			return ["Google Chrome", "Microsoft Edge", "Chromium"].map(
				(name) => `/Applications/${name}.app/Contents/MacOS/${name}`,
			);
		default: {
			const names = [
				"google-chrome-stable",
				"google-chrome",
				"chromium",
				"chromium-browser",
				"microsoft-edge-stable",
			];
			const folders = (env.PATH ?? "").split(":").filter((folder) => folder !== "");
			return names.flatMap((name) => folders.map((folder) => join(folder, name)));
		}
	}
}

/** Starts `program` with profile folder `profile`. */
export async function startChrome(
	program: string,
	profile: string,
	onEvent: (event: CdpEvent) => void,
	startMs = START_MS,
): Promise<Chrome> {
	await mkdir(profile, { recursive: true, mode: 0o700 });
	const child: ChildProcess = spawn(
		program,
		[
			"--headless=new",
			"--remote-debugging-pipe",
			`--user-data-dir=${profile}`,
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-background-networking",
			"--disable-component-update",
			"--disable-extensions",
			"--disable-sync",
			"--password-store=basic",
			"--use-mock-keychain",
			"about:blank",
		],
		{ stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true },
	);
	// The two pipes the protocol speaks over, as `stdio` made them.
	const cdp = new Cdp(child.stdio[3] as Writable, child.stdio[4] as Readable, onEvent);
	const failed = Promise.withResolvers<never>();
	const ended = new Promise<void>((resolve) => {
		child.once("exit", () => resolve());
		child.once("error", (error) => {
			failed.reject(error);
			resolve();
		});
	});
	void ended.then(() => cdp.close());
	// Answered once it speaks the protocol; one that can't start says why.
	const late = setTimeout(
		() => failed.reject(new Error(`${program} started but doesn't answer after ${startMs / 1_000} s`)),
		startMs,
	);
	try {
		await Promise.race([cdp.call("Browser.getVersion"), failed.promise]);
	} catch (error) {
		child.kill("SIGKILL");
		throw error;
	} finally {
		clearTimeout(late);
	}
	return {
		cdp,
		ended,
		stop: async () => {
			const timer = setTimeout(() => child.kill("SIGKILL"), STOP_MS);
			await cdp.call("Browser.close").catch(() => child.kill());
			await ended;
			clearTimeout(timer);
		},
	};
}
