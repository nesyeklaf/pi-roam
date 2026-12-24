// What `git status --porcelain=v1 --branch -z` prints, read into the explorer's marks. Pure.

import type { Mark, RepositoryNow } from "./contract.ts";

/** The repository at `root` as `status` says it, at most `max` files of it. */
export function repositoryIn(root: string, status: string, max: number): RepositoryNow {
	const parts = status.split("\0");
	const marks: { path: string; mark: Mark }[] = [];
	let branch = "";
	for (let at = 0; at < parts.length && marks.length < max; at++) {
		const part = parts[at]!;
		if (part.startsWith("## ")) {
			branch = part
				.slice(3)
				.replace(/^No commits yet on /, "")
				.replace(/\.\.\..*$/, "");
			continue;
		}
		if (part.length < 4) continue;
		const [staged, unstaged] = [part[0]!, part[1]!];
		marks.push({ path: part.slice(3), mark: markOf(staged, unstaged) });
		// A renamed or copied file's old name is a part of its own.
		if (staged === "R" || staged === "C") at++;
	}
	return { kind: "repository", root, branch, marks };
}

function markOf(staged: string, unstaged: string): Mark {
	const both = staged + unstaged;
	if (staged === "U" || unstaged === "U" || both === "AA" || both === "DD") return "conflict";
	if (staged === "?" || staged === "A") return "new";
	return staged === "D" || unstaged === "D" ? "deleted" : "changed";
}
