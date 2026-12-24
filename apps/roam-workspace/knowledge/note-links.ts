// Where a note's links lead, by Obsidian's rules: a full path from the vault, one from the note's folder, or the end of a
// path, the nearest file winning. And the other way: the shortest text that links to a file. Pure.

/** The files of a vault, found by the end of their path. Paths go from the vault, with `/`. */
export class VaultPaths {
	/** By their name without case, each the paths as they are. */
	readonly #byName = new Map<string, Set<string>>();

	add(path: string): void {
		const name = lastName(path).toLowerCase();
		const there = this.#byName.get(name);
		if (there === undefined) this.#byName.set(name, new Set([path]));
		else there.add(path);
	}

	delete(path: string): void {
		const name = lastName(path).toLowerCase();
		const there = this.#byName.get(name);
		there?.delete(path);
		if (there?.size === 0) this.#byName.delete(name);
	}

	/** The file `target` names in a link of note `from`; `undefined`: none, so the link waits for one. */
	resolve(target: string, from: string): string | undefined {
		if (target === "") return from;
		return this.#ending(target, from) ?? this.#ending(`${target}.md`, from);
	}

	#ending(target: string, from: string): string | undefined {
		const folder = from.slice(0, from.lastIndexOf("/") + 1);
		const relative = /^\.\.?\//.test(target);
		const wanted = (relative ? joined(folder, target) : target.replace(/^\/+/, "")).toLowerCase();
		const named = [...(this.#byName.get(lastName(wanted)) ?? [])];
		const exact = named.find((path) => path.toLowerCase() === wanted);
		if (exact !== undefined) return exact;
		// From the vault's own folder, and only there.
		if (target.startsWith("/")) return undefined;
		const near = folder.toLowerCase();
		return named
			.filter((path) => `/${path.toLowerCase()}`.endsWith(`/${wanted}`))
			.sort((a, b) => {
				const [below, beside] = [a.toLowerCase().startsWith(near), b.toLowerCase().startsWith(near)];
				return Number(beside) - Number(below) || a.length - b.length || (a < b ? -1 : 1);
			})[0];
	}

	/** The shortest link text that leads to file `path` from any note: its name, or its whole path when others share it. */
	linkTo(path: string): string {
		const shown = path.replace(/\.md$/i, "");
		return (this.#byName.get(lastName(path).toLowerCase())?.size ?? 0) > 1 ? shown : lastName(shown);
	}
}

function lastName(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1);
}

/** `path` from `folder` (ending in `/`, or empty), its `.` and `..` gone; what climbs out of the vault stays in it. */
function joined(folder: string, path: string): string {
	const names: string[] = [];
	for (const name of `${folder}${path}`.split("/")) {
		if (name === "..") names.pop();
		else if (name !== "." && name !== "") names.push(name);
	}
	return names.join("/");
}
