// Web addresses: what a typed text means, which addresses the browser never opens, and how one is told without what may
// be a secret in it. Pure.

/** Where words that are no address are searched. */
const SEARCH = "https://duckduckgo.com/?q=";

/** An address to open, or why it isn't one. */
export type Address =
	| { readonly kind: "url"; readonly url: string }
	| { readonly kind: "refused"; readonly reason: string };

/** Where Pi Roam itself answers: its port, and its device's own name. */
export type PiAt = { readonly port: number; readonly hostname: string } | undefined;

/** What the text `typed` into an address field opens: an address, a host as the web's or this device's, else a search. */
export function addressOf(typed: string, pi: PiAt): Address {
	const text = typed.trim();
	if (text === "" || text === "about:blank") return { kind: "url", url: "about:blank" };
	const spaced = /\s/.test(text);
	const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])(:\d+)?([/?#]|$)/i.test(text);
	const host = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(:\d+)?([/?#]|$)|^[\p{L}\p{N}-]+:\d+([/?#]|$)/u.test(text);
	const schemed = /^[a-z][a-z0-9+.-]*:/i.test(text) && !host && !local;
	if (!spaced && local) return checked(`http://${text}`, pi);
	if (!spaced && host) return checked(`https://${text}`, pi);
	if (schemed && (!spaced || /^https?:/i.test(text))) return checked(text, pi);
	return { kind: "url", url: SEARCH + encodeURIComponent(text) };
}

/** The address `url` when the browser may open it. */
export function checked(url: string, pi: PiAt): Address {
	const parsed = URL.parse(url);
	if (parsed === null) return { kind: "refused", reason: "that is no web address" };
	const why = blocked(parsed, pi);
	return why === undefined ? { kind: "url", url: parsed.href } : { kind: "refused", reason: why };
}

/**
 * Why the browser doesn't open `url`, for people and agents alike: only the web is, never this device's files (which would
 * go around what is refused of them), and never Pi Roam's own page.
 */
export function blocked(url: URL, pi: PiAt): string | undefined {
	if (url.href === "about:blank" || url.href === "about:srcdoc") return undefined;
	if (url.protocol !== "http:" && url.protocol !== "https:") return `${url.protocol} addresses aren't opened`;
	if (pi === undefined) return undefined;
	const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
	if (port !== pi.port) return undefined;
	const host = url.hostname.toLowerCase().replace(/\.$/, "");
	// The address parser already wrote every spelling of an IPv4 address the one way.
	const own =
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.startsWith("127.") ||
		host === "0.0.0.0" ||
		host === "[::1]" ||
		host === "[::]" ||
		/^\[::ffff:7f/.test(host) ||
		host === pi.hostname.toLowerCase();
	return own ? "Pi Roam's own page isn't opened here" : undefined;
}

/** Names of an address's parts whose values may be secrets. */
const SECRET =
	/token|secret|password|passwd|pwd|api_?key|^key$|auth|session|^sid$|^code$|signature|^sig$|credential|jwt/i;

/** `url` as it may be told to a model: no user and password, and no value whose name says it is a secret. */
export function told(url: string): string {
	const parsed = URL.parse(url);
	if (parsed === null) return url.slice(0, 200);
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url.slice(0, 200);
	parsed.username = "";
	parsed.password = "";
	for (const name of new Set(parsed.searchParams.keys()))
		if (SECRET.test(name)) parsed.searchParams.set(name, "REMOVED");
	const fragment = parsed.hash.slice(1);
	if (fragment.includes("=") && fragment.split(/[&;?]/).some((each) => SECRET.test(each.split("=")[0] ?? "")))
		parsed.hash = "REMOVED";
	return parsed.href.slice(0, 2_000);
}
