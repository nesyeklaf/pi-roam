// Which paths hold secrets: environment files, private keys, credential stores, a browser's logins. Pure: the policy, the
// references and the tests share it. It reads names, never files, so a secret under an ordinary name isn't seen.

/** Folders whose every file is a credential store's. */
const SECRET_FOLDERS = new Set([".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".password-store", "gcloud"]);

/** Files that hold credentials, by their whole name. */
const SECRET_FILES = new Set([
	".netrc",
	"_netrc",
	".npmrc",
	".pypirc",
	".git-credentials",
	".htpasswd",
	".pgpass",
	".vault-token",
	"credentials",
	"credentials.json",
	"secrets.json",
	"secrets.yml",
	"secrets.yaml",
	"secrets.toml",
	"id_rsa",
	"id_dsa",
	"id_ecdsa",
	"id_ed25519",
	// A browser's logins and cookies (Chromium's, Firefox').
	"login data",
	"cookies",
	"cookies.sqlite",
	"logins.json",
	"key4.db",
]);

/** Extensions of private keys and key stores. */
const SECRET_EXTENSIONS = [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".ppk", ".kdbx"];

/** The endings of an environment file made to be read: its values are examples. */
const EXAMPLE_ENV = [".example", ".sample", ".template", ".dist"];

/** What kind of secret `path` names (words for a person and the model), or `undefined` for an ordinary path. */
export function secretPath(path: string): string | undefined {
	const names = path.split(/[\\/]+/).map(plainName);
	for (const [index, name] of names.entries()) {
		const last = index === names.length - 1;
		if (SECRET_FOLDERS.has(name)) return `a file of the credential folder ${name}`;
		// A short name (`ENVFIL~1`) says nothing of the file it stands for: refused where links weren't resolved.
		if (last && /~\d+(\.|$)/.test(name)) return "a short file name, which hides what it names";
		if (last && isEnv(name)) return "an environment file";
		if (last && SECRET_FILES.has(name)) return "a credentials file";
		if (last && SECRET_EXTENSIONS.some((extension) => name.endsWith(extension))) return "a key file";
	}
	return undefined;
}

/**
 * A path's name as Windows opens it: without case, a data stream (`.env::$DATA`) or the dots and spaces at its end. A
 * glob's `*` and `?` at its end are dropped too, so `.env*` in a command is seen.
 */
function plainName(name: string): string {
	const colon = name.indexOf(":", 2);
	return (colon < 0 ? name : name.slice(0, colon)).toLowerCase().replace(/[. *?]+$/, "");
}

function isEnv(name: string): boolean {
	if (EXAMPLE_ENV.some((ending) => name.endsWith(ending))) return false;
	return name === ".env" || name.startsWith(".env.") || name.endsWith(".env") || name === ".envrc";
}

/** The first secret path `command` names in one of its words, best effort: a shell can spell a path in endless ways. */
export function secretInCommand(command: string): string | undefined {
	return command.split(/[\s"'`=<>|;&(),{}[\]]+/).find((word) => word !== "" && secretPath(word) !== undefined);
}
