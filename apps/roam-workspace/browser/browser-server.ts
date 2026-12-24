// `Browser` on the server: who may do what, and the calls handed to the session's pages (`browsers.ts`). The browser runs
// on this device, so its machine rule decides, read anew at each call: Use steers, Read watches, and the agents need Work.
// What an agent reads or does never reaches a hidden page.

import {
	type AdmitSelf,
	allow,
	type Context,
	type Ctx,
	deny,
	type FacetHost,
	type FollowObserver,
	forbidden,
	invalid,
	Locate,
	NOT_ASKED,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAccess, machineAnswer, machineDenial } from "@earendil-works/pi-roam/v1/server/environments";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { messages } from "../messages.ts";
import { afterwards, doAct, judge } from "./act-page.ts";
import { addressOf, told } from "./address.ts";
import { type Browsers, type BrowsersNow, BrowsersRegistry } from "./browsers.ts";
import { clipPage } from "./clip.ts";
import { type ActAnswer, Browser, type PageId } from "./contract.ts";
import type { LivePage } from "./page.ts";
import { readPage } from "./read-page.ts";
import { pageSocketPath } from "./socket.ts";
import { thisDevice } from "./this-device.ts";

const HERE = allow({});
const NOT_HERE = deny("browser: not present in this session");

/** Serves `Browser` to people and agents present in the session. */
export function serveBrowser(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Browser,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const agent = caller.kind === "agent";
			const things = self.get(Things, {});
			const signIns = self.get(SignIns, {});
			const running = self.registry(BrowsersRegistry);
			// Its project as the server sees it, the same whoever asks; the session itself where it is in none.
			const { located } = self.get(Locate, { ...NOT_ASKED, workspace: session });
			const projectOf = async (ctx: Context) => {
				const at = await until(located, () => true, ctx);
				return (at.kind === "ready" ? at.path.at(-2)?.workspace : undefined) ?? session;
			};
			/** The browsers, once the caller is let at them: to steer (`use`) or to watch. */
			const reach = async (need: "use" | "read", ctx: Ctx<PiRoamPrincipal>): Promise<Reached> => {
				const device = await thisDevice(ctx);
				const answer = await machineAnswer(things, session, device, caller, ctx);
				const access = machineAccess(caller, answer);
				if (access === "none" || (need === "use" && access !== "use")) {
					const denial = machineDenial(device, caller, answer);
					if (denial === undefined) throw forbidden("browser: Use on this device is needed");
					throw forbidden(denial.text, { message: denial.message });
				}
				return { browsers: liveBrowsers(running.value) };
			};
			/** The page an agent reads or acts on. */
			const forAgent = async (id: PageId, { browsers }: Reached): Promise<LivePage> => {
				const kept = await browsers.kept(session, id);
				if (kept === undefined || kept.hidden)
					throw invalid("args", "browser: that page isn't open, or is kept from the agents");
				return browsers.live(session, id);
			};
			const now = self.follow(running, async (value, observer: FollowObserver<Now>, ctx) => {
				if (value.kind !== "live") return { value: NOTHING, detach: () => {} };
				const { browsers } = value;
				const project = await projectOf(ctx);
				const read = async (): Promise<Now> => {
					const all = await browsers.now(session, project);
					return agent
						? {
								...all,
								pages: all.pages.filter(({ hidden }) => !hidden).map((row) => ({ ...row, url: told(row.url) })),
								bookmarks: [],
								recent: [],
							}
						: all;
				};
				let [asked, reading, stopped] = [false, false, false];
				const again = async (): Promise<void> => {
					asked = true;
					if (reading) return;
					reading = true;
					while (asked && !stopped) {
						asked = false;
						const next = await read();
						if (!stopped)
							observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, ctx);
					}
					reading = false;
				};
				const unwatch = browsers.watch(session, () => void again());
				return {
					value: await read(),
					detach: () => {
						stopped = true;
						unwatch();
					},
				};
			});
			return {
				pages: self.derive([now], ([{ pages }]) => pages),
				program: self.derive([now], ([{ program }]) => program),
				bookmarks: self.derive([now], ([{ bookmarks }]) => bookmarks),
				recent: self.derive([now], ([{ recent }]) => recent),
				open: async ({ text }, ctx) => {
					const { browsers } = await reach("use", ctx);
					const address = addressOf(text, browsers.pi);
					if (address.kind === "refused")
						throw invalid("args", `browser: ${address.reason}`, { message: messages.message("notOpened") });
					return {
						page: await browsers.open(session, await projectOf(ctx), address.url, agent ? "agents" : "person"),
					};
				},
				go: async ({ page, to }, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					const live = await browsers.live(session, page);
					switch (to.kind) {
						case "address": {
							const address = addressOf(to.text, browsers.pi);
							if (address.kind === "refused")
								throw invalid("args", `browser: ${address.reason}`, { message: messages.message("notOpened") });
							await live.go(address.url);
							return null;
						}
						case "back":
							await live.step(-1);
							return null;
						case "forward":
							await live.step(1);
							return null;
						case "reload":
							await live.call("Page.reload");
							return null;
						case "stop":
							await live.call("Page.stopLoading");
							return null;
					}
				},
				close: async ({ page }, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					await browsers.close(session, page);
					return null;
				},
				answer: async ({ page, accept, text }, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					await (await browsers.live(session, page)).answer(accept, text);
					return null;
				},
				hide: async ({ page, hidden }, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					await browsers.hide(session, page, hidden);
					return null;
				},
				bookmark: async ({ link, on }, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					await browsers.bookmark(session, link, on);
					return null;
				},
				history: async ({ query }, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					return [...(await browsers.history(session, query))];
				},
				forget: async (_args, ctx) => {
					const { browsers } = await people(agent, reach, ctx);
					await browsers.forget(session);
					return null;
				},
				attach: async ({ page }, ctx) => {
					await reach("read", ctx);
					const signedIn = ctx.principal;
					if (signedIn?.kind !== "person" || signedIn.signIn === undefined)
						throw forbidden("browser: watching a page needs a sign-in");
					return signIns.urlToken({ signIn: signedIn.signIn, path: pageSocketPath(session, page) }, ctx);
				},
				read: async ({ page, read }, ctx) => {
					const reached = await reach("read", ctx);
					const live = agent ? await forAgent(page, reached) : await reached.browsers.live(session, page);
					return inTime(readPage(live, read), { kind: "failed", reason: SILENT });
				},
				clip: async ({ page }, ctx) =>
					clipPage(await (await people(agent, reach, ctx)).browsers.live(session, page)),
				judge: async ({ act }, ctx) => {
					const reached = await reach("use", ctx);
					const page = act.do === "open" ? undefined : await forAgent(act.page, reached);
					return inTime(judge(page, act, reached.browsers.pi), { kind: "refused", reason: SILENT });
				},
				act: async ({ act, what, always }, ctx) => {
					const reached = await reach("use", ctx);
					const { browsers } = reached;
					const target = act.do === "open" ? undefined : await forAgent(act.page, reached);
					const now = await inTime(judge(target, act, browsers.pi), { kind: "refused", reason: SILENT });
					if (now.kind === "refused") return { kind: "failed", reason: now.reason };
					if (now.what !== what || now.always !== always) return { kind: "failed", reason: CHANGED };
					if (act.do === "open") {
						const address = addressOf(act.url, browsers.pi);
						if (address.kind === "refused") return { kind: "failed", reason: address.reason };
						const opened = async (): Promise<ActAnswer> => {
							const page = await browsers.open(session, await projectOf(ctx), address.url, "agents");
							const after = await afterwards(await browsers.live(session, page));
							return { kind: "done", text: `page ${page}: ${after}` };
						};
						return inTime(opened(), UNSURE);
					}
					const page = await forAgent(act.page, reached);
					if (act.do === "close") {
						await browsers.close(session, act.page);
						return { kind: "done", text: "closed" };
					}
					const acted = async (): Promise<ActAnswer> => {
						const why = await doAct(page, act, browsers.pi);
						return why === undefined
							? { kind: "done", text: await afterwards(page) }
							: { kind: "failed", reason: why };
					};
					return inTime(acted(), UNSURE);
				},
			};
		},
		{
			admit: ({ session }, principal, self: AdmitSelf) =>
				self.derive([givesTo(self, session, callerOfPrincipal(principal))], ([given]) =>
					Object.hasOwn(given, session) ? HERE : NOT_HERE,
				),
		},
	);
}

/** How long a page may take to answer an agent: its own script can keep it from answering at all. */
const ANSWER_MS = 20_000;

const SILENT = `the page didn't answer within ${ANSWER_MS / 1_000} s: it is busy, or stuck in a script of its own`;

/** An act that got no answer: it is not known whether it happened. */
const UNSURE: ActAnswer = {
	kind: "failed",
	reason: `${SILENT}. What you did may still have happened: look at the page before doing it again.`,
};

/** What `asked` gives, or `late` when that takes too long: an agent's turn never waits on a page for good. */
async function inTime<T>(asked: Promise<T>, late: NoInfer<T>): Promise<T> {
	const { promise, resolve } = Promise.withResolvers<T>();
	const timer = setTimeout(() => resolve(late), ANSWER_MS);
	try {
		return await Promise.race([asked, promise]);
	} finally {
		clearTimeout(timer);
	}
}

const CHANGED = "the page changed after this was allowed: look at it again";

type Reached = { readonly browsers: Browsers };
type Now = Awaited<ReturnType<Browsers["now"]>>;

const NOTHING: Now = { pages: [], program: { kind: "idle" }, bookmarks: [], recent: [] };

/** Reaches the browsers for a person steering: an agent's way is `act`, which its gate watches. */
function people(
	agent: boolean,
	reach: (need: "use" | "read", ctx: Ctx<PiRoamPrincipal>) => Promise<Reached>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Reached> {
	if (agent) throw forbidden("browser: the agents act through their tool");
	return reach("use", ctx);
}

function liveBrowsers(running: BrowsersNow): Browsers {
	if (running.kind === "live") return running.browsers;
	throw invalid("args", "browser: it is restarting; try again");
}
