// The notes and their links as a picture: a circle per note, larger the more it is linked, a line per link. A drag moves
// the picture, the wheel and two fingers make it larger, a press opens a note. What it shows stands as lists in the view's
// other faces, for whoever can't see or point at it.

import type { Static } from "@earendil-works/pi-roam/v1";
import {
	forceCenter,
	forceLink,
	forceManyBody,
	forceSimulation,
	forceX,
	forceY,
	type SimulationLinkDatum,
	type SimulationNodeDatum,
} from "d3-force";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import type { Graph } from "./contract.ts";
import styles from "./notes.module.css";

type GraphNote = Static<typeof Graph>["notes"][number];
type Dot = SimulationNodeDatum & GraphNote & { readonly size: number };
type Line = SimulationLinkDatum<Dot>;

/** Notes named without pointing at them: more names than this cover each other. */
const NAMED_MAX = 40;

/** The picture of `graph`, the note at `around` marked. */
export function NoteGraph({
	graph,
	around,
	label,
	onOpen,
}: {
	readonly graph: Static<typeof Graph>;
	readonly around: string | undefined;
	readonly label: string;
	readonly onOpen: (path: string) => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const picture = useRef<Picture>(undefined);
	useEffect(() => {
		const element = canvas.current;
		if (element === null) return;
		const made = new Picture(element, graph, around);
		picture.current = made;
		return () => made.stop();
	}, [graph, around]);
	const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	};
	return (
		<canvas
			aria-label={label}
			className={styles.graph}
			data-workspace-graph={graph.notes.length}
			onPointerCancel={(event) => picture.current?.up(event.pointerId)}
			onPointerDown={(event) => {
				event.currentTarget.setPointerCapture(event.pointerId);
				picture.current?.down(event.pointerId, point(event));
			}}
			onPointerMove={(event) => picture.current?.move(event.pointerId, point(event))}
			onPointerUp={(event) => {
				const path = picture.current?.up(event.pointerId, point(event));
				if (path !== undefined) onOpen(path);
			}}
			ref={canvas}
			role="img"
		/>
	);
}

type Point = { readonly x: number; readonly y: number };

/** How far a finger may go and still press, in pixels. */
const PRESS_MAX = 6;

class Picture {
	readonly #canvas: HTMLCanvasElement;
	readonly #dots: Dot[];
	readonly #lines: Line[];
	readonly #around: string | undefined;
	readonly #run;
	readonly #sized: ResizeObserver;
	readonly #fingers = new Map<number, Point>();
	#from: Point | undefined;
	#moved = false;
	#at = { x: 0, y: 0, scale: 1 };
	/** Whether the person moved it: it fits itself until then. */
	#own = false;
	#over: Dot | undefined;
	#frame = 0;

	constructor(canvas: HTMLCanvasElement, { notes, links }: Static<typeof Graph>, around: string | undefined) {
		this.#canvas = canvas;
		this.#around = around;
		this.#dots = notes.map((note) => ({ ...note, size: 4 + Math.min(12, Math.sqrt(note.links) * 2) }));
		this.#lines = links.map(({ from, to }) => ({ source: from, target: to }));
		this.#run = forceSimulation(this.#dots)
			.force("links", forceLink<Dot, Line>(this.#lines).distance(50))
			.force("apart", forceManyBody().strength(-90).distanceMax(400))
			.force("middle", forceCenter(0, 0))
			.force("x", forceX(0).strength(0.04))
			.force("y", forceY(0).strength(0.04))
			.on("tick", () => this.#draw());
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
			this.#run.stop().tick(200);
			this.#draw();
		}
		this.#sized = new ResizeObserver(() => this.#draw());
		this.#sized.observe(canvas);
		// Not React's: it listens passively, and the page would scroll along.
		canvas.addEventListener("wheel", this.#wheel, { passive: false });
	}

	stop(): void {
		this.#run.stop();
		this.#sized.disconnect();
		this.#canvas.removeEventListener("wheel", this.#wheel);
		cancelAnimationFrame(this.#frame);
	}

	down(finger: number, at: Point): void {
		this.#fingers.set(finger, at);
		this.#moved = this.#fingers.size > 1;
		this.#from = at;
	}

	move(finger: number, at: Point): void {
		const before = this.#fingers.get(finger);
		if (before === undefined) {
			const over = this.#dotAt(at);
			if (over === this.#over) return;
			this.#over = over;
			this.#canvas.style.cursor = over === undefined ? "" : "pointer";
			this.#draw();
			return;
		}
		const other = [...this.#fingers].find(([id]) => id !== finger)?.[1];
		this.#fingers.set(finger, at);
		if (this.#from !== undefined && Math.hypot(at.x - this.#from.x, at.y - this.#from.y) > PRESS_MAX)
			this.#moved = true;
		if (!this.#moved) return;
		if (other !== undefined) {
			const [far, was] = [at, before].map(({ x, y }) => Math.hypot(x - other.x, y - other.y));
			if (far && was) this.#zoom(other, far / was);
			return;
		}
		this.#own = true;
		this.#at = { ...this.#at, x: this.#at.x + at.x - before.x, y: this.#at.y + at.y - before.y };
		this.#draw();
	}

	/** Answers the path of the note pressed, if one was. */
	up(finger: number, at?: Point): string | undefined {
		this.#fingers.delete(finger);
		return at === undefined || this.#moved ? undefined : this.#dotAt(at)?.path;
	}

	readonly #wheel = (event: WheelEvent): void => {
		event.preventDefault();
		const box = this.#canvas.getBoundingClientRect();
		this.#zoom({ x: event.clientX - box.left, y: event.clientY - box.top }, Math.exp(-event.deltaY / 500));
	};

	#zoom({ x, y }: Point, by: number): void {
		const scale = Math.min(8, Math.max(0.05, this.#at.scale * by));
		const kept = scale / this.#at.scale;
		this.#own = true;
		this.#at = { scale, x: x - (x - this.#at.x) * kept, y: y - (y - this.#at.y) * kept };
		this.#draw();
	}

	#dotAt({ x, y }: Point): Dot | undefined {
		const { scale } = this.#at;
		const [left, top] = [(x - this.#at.x) / scale, (y - this.#at.y) / scale];
		let near: { dot: Dot; far: number } | undefined;
		for (const dot of this.#dots) {
			const far = Math.hypot((dot.x ?? 0) - left, (dot.y ?? 0) - top);
			// A finger needs more room than the circle.
			if (far <= Math.max(dot.size + 2, 14 / scale) && (near === undefined || far < near.far)) near = { dot, far };
		}
		return near?.dot;
	}

	#draw(): void {
		if (this.#frame !== 0) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#paint();
		});
	}

	#fit(width: number, height: number): void {
		if (this.#own || this.#dots.length === 0) return;
		const [xs, ys] = [this.#dots.map(({ x = 0 }) => x), this.#dots.map(({ y = 0 }) => y)];
		const [left, right] = [Math.min(...xs), Math.max(...xs)];
		const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
		const room = 40;
		const scale = Math.min(
			2,
			(width - 2 * room) / Math.max(1, right - left),
			(height - 2 * room) / Math.max(1, bottom - top),
		);
		const kept = Math.max(0.05, scale);
		this.#at = {
			scale: kept,
			x: width / 2 - ((left + right) / 2) * kept,
			y: height / 2 - ((top + bottom) / 2) * kept,
		};
	}

	#paint(): void {
		const { clientWidth: width, clientHeight: height } = this.#canvas;
		const pen = this.#canvas.getContext("2d");
		if (pen === null || width === 0 || height === 0) return;
		const dense = devicePixelRatio;
		const [across, down] = [Math.round(width * dense), Math.round(height * dense)];
		if (this.#canvas.width !== across) this.#canvas.width = across;
		if (this.#canvas.height !== down) this.#canvas.height = down;
		this.#fit(width, height);
		const look = getComputedStyle(this.#canvas);
		const { x, y, scale } = this.#at;
		pen.setTransform(dense, 0, 0, dense, 0, 0);
		pen.clearRect(0, 0, width, height);
		const [quiet, accent] = [look.getPropertyValue("--graph-line"), look.getPropertyValue("--graph-accent")];
		const onScreen = (dot: Dot) => [x + (dot.x ?? 0) * scale, y + (dot.y ?? 0) * scale] as const;
		pen.lineWidth = 1;
		pen.strokeStyle = quiet;
		pen.beginPath();
		for (const { source, target } of this.#lines) {
			// The simulation put the notes there for their places.
			pen.moveTo(...onScreen(source as Dot));
			pen.lineTo(...onScreen(target as Dot));
		}
		pen.stroke();
		const small = Math.min(1.5, Math.max(0.5, scale));
		for (const dot of this.#dots) {
			const own = dot.path === this.#around;
			pen.beginPath();
			pen.arc(...onScreen(dot), dot.size * small, 0, 2 * Math.PI);
			pen.fillStyle = own || dot === this.#over ? accent : look.color;
			pen.globalAlpha = own || dot === this.#over ? 1 : 0.65;
			pen.fill();
			pen.globalAlpha = 1;
		}
		pen.font = `12px ${look.fontFamily}`;
		pen.fillStyle = look.color;
		pen.textAlign = "center";
		const every = this.#dots.length <= NAMED_MAX || scale > 1.2;
		for (const dot of this.#dots) {
			if (!every && dot !== this.#over && dot.path !== this.#around) continue;
			const [left, top] = onScreen(dot);
			if (left < 0 || top < 0 || left > width || top > height) continue;
			pen.fillText(dot.name.slice(0, 40), left, top + dot.size * small + 14);
		}
	}
}
