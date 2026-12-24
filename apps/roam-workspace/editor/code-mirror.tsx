// CodeMirror on the page for one open file: made once per buffer shown, in a shadow root, since the page's CSP takes no
// inline `<style>` and CodeMirror gives a shadow root's adopted style sheets instead. The text and undo steps are the
// buffer's: this component comes and goes with the tab.

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useRef } from "react";
import { LanguageServices } from "../contract.web.ts";
import { useNoteEditing } from "../knowledge/note-editing.tsx";
import { messages } from "../messages.ts";
import type { FileBuffer } from "./buffer.ts";
import styles from "./editor.module.css";
import { type FileAt, fileKey, openFiles, type Place } from "./open-files.ts";
import { LISTENER, NOTES, SERVICES, servicesOf, WORDS, WRITABLE } from "./setup.ts";

/** `buffer` of `file` in an editor, read-only without `writable`. */
export function CodeMirror({
	file,
	buffer,
	session,
	writable,
}: {
	readonly file: FileAt;
	readonly session: SessionId;
	readonly buffer: FileBuffer;
	readonly writable: boolean;
}) {
	const { t } = useMessages(messages);
	const services = useRegistry(LanguageServices);
	const parent = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const element = parent.current;
		if (element === null) return;
		const root = element.shadowRoot ?? shadowOf(element);
		const holder = element.ownerDocument.createElement("div");
		holder.style.height = "100%";
		root.append(holder);
		const view = new EditorView({ parent: holder, root, state: buffer.state });
		buffer.attach(view);
		view.dispatch({
			effects: [
				LISTENER.reconfigure(
					EditorView.updateListener.of((update) => {
						if (update.docChanged || update.selectionSet) buffer.edited();
						if (update.focusChanged && update.view.hasFocus) openFiles.focus(file, buffer);
					}),
				),
				EditorView.scrollIntoView(Math.min(buffer.top, buffer.state.doc.length), { y: "start" }),
			],
		});
		// The file last brought in sight, until another is worked on.
		openFiles.focus(file, buffer);
		const scrolled = () => {
			buffer.top = view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
		};
		view.scrollDOM.addEventListener("scroll", scrolled, { passive: true });
		return () => {
			view.scrollDOM.removeEventListener("scroll", scrolled);
			buffer.detach(view);
			view.destroy();
			holder.remove();
		};
	}, [buffer, file]);
	useLayoutEffect(() => {
		buffer.view?.dispatch({
			effects: WRITABLE.reconfigure(writable ? [] : [EditorState.readOnly.of(true), EditorView.editable.of(false)]),
		});
	}, [buffer, writable]);
	useLayoutEffect(() => {
		const name = file.path.slice(Math.max(file.path.lastIndexOf("/"), file.path.lastIndexOf("\\")) + 1);
		buffer.view?.dispatch({
			effects: WORDS.reconfigure([
				EditorView.contentAttributes.of({ "aria-label": t("editorLabel", name) }),
				EditorState.phrases.of({
					Find: t("find"),
					Replace: t("replace"),
					next: t("findNext"),
					previous: t("findPrevious"),
					all: t("findAll"),
					"match case": t("matchCase"),
					regexp: t("matchPattern"),
					"by word": t("matchWord"),
					replace: t("replaceOne"),
					"replace all": t("replaceAll"),
					close: t("close"),
				}),
			]),
		});
	}, [buffer, file, t]);
	const notes = useNoteEditing(session, file, buffer);
	useLayoutEffect(() => {
		buffer.view?.dispatch({ effects: NOTES.reconfigure(notes.extension) });
	}, [buffer, notes.extension]);
	useLayoutEffect(() => {
		buffer.view?.dispatch({ effects: SERVICES.reconfigure(servicesOf(services ?? [], file.path)) });
	}, [buffer, file, services]);
	useEffect(() => {
		const key = fileKey(file);
		let showing = false;
		const show = () => {
			// Moving the caret tells the open files' listeners, this one too.
			if (showing || buffer.view === undefined) return;
			const place = openFiles.place(key);
			if (place === undefined) return;
			showing = true;
			if (showPlace(buffer.view, place)) openFiles.shownPlace(key);
			showing = false;
		};
		show();
		return openFiles.subscribe(show);
	}, [buffer, file]);
	return (
		<>
			<ErrorLine text={notes.error} />
			<div className={styles.code} data-workspace-code={file.path} ref={parent} />
		</>
	);
}

/** Selects and scrolls to `place`; false while its text isn't there (yet). */
function showPlace(view: EditorView, { line, to, near }: Place): boolean {
	const { doc } = view.state;
	if (line !== undefined) {
		const first = doc.line(Math.min(line, doc.lines));
		const last = doc.line(Math.min(Math.max(to ?? line, line), doc.lines));
		// A single line gets the caret; more of them are selected.
		const range = to === undefined ? EditorSelection.cursor(first.from) : EditorSelection.range(first.from, last.to);
		view.dispatch({ selection: range, effects: EditorView.scrollIntoView(first.from, { y: "center" }) });
		return true;
	}
	if (near === undefined) return true;
	const at = doc.toString().indexOf(near.replaceAll("\r\n", "\n"));
	if (at < 0) return false;
	view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
	return true;
}

function shadowOf(element: HTMLElement): ShadowRoot {
	// The focus goes in with a press anywhere in it, and a Tab reaches it.
	const shadow = element.attachShadow({ mode: "open" });
	const host = new CSSStyleSheet();
	host.replaceSync(":host { display: block; height: 100%; }");
	shadow.adoptedStyleSheets = [host];
	return shadow;
}
