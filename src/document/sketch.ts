/*
 * Sketches: lines drawn on a face that become a shape.
 * The search for closed outlines is adapted from TinkerShape (MIT), Copyright (c) 2026 thmsklg.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { clean, toRotation } from './transform';
import type { Vec2, Vec3 } from './types';

/** A straight piece of a drawing, in millimetres on the sketch's plane. */
export type Segment = [Vec2, Vec2];

export interface SketchPlane {
  origin: Vec3;
  normal: Vec3;
}

/** How thick a finished sketch is to begin with (mm). */
export const SKETCH_DEPTH = 20;

const keyOf = ([x, y]: Vec2) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
export const samePoint = (a: Vec2, b: Vec2) => keyOf(a) === keyOf(b);

export const isSegment = ([a, b]: Segment, from: Vec2, to: Vec2) =>
  (samePoint(a, from) && samePoint(b, to)) || (samePoint(a, to) && samePoint(b, from));

export const touches = (segments: Segment[], point: Vec2) =>
  segments.some((s) => s.some((end) => samePoint(end, point)));

/** Across is level, and up is as upright as the plane allows. */
export function planeTurn({ normal }: SketchPlane): Quaternion {
  const z = new Vector3(...normal).normalize();
  const x = Math.abs(z.z) > 0.999999 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1).cross(z).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

/** From the sketch's own coordinates to the scene's. */
export const planeMatrix = (plane: SketchPlane): Matrix4 =>
  new Matrix4().compose(new Vector3(...plane.origin), planeTurn(plane), new Vector3(1, 1, 1));

// ---- outlines -------------------------------------------------------------

/** Follows lines that meet end to end. Loose ends are ignored, as they enclose nothing. */
function loopsOf(segments: Segment[]): Vec2[][] | undefined {
  let open = [...segments];
  const meeting = () => {
    const ends = new Map<string, Segment[]>();
    for (const s of open) for (const end of s) ends.set(keyOf(end), [...(ends.get(keyOf(end)) ?? []), s]);
    return ends;
  };
  let ends = meeting();
  for (let before = -1; before !== open.length; ends = meeting()) {
    before = open.length;
    open = open.filter((s) => s.every((end) => ends.get(keyOf(end))!.length > 1));
  }
  if ([...ends.values()].some((list) => list.length > 2)) return undefined;

  const left = new Set(open);
  const loops: Vec2[][] = [];
  for (const first of open) {
    if (!left.has(first)) continue;
    const loop: Vec2[] = [];
    let segment: Segment | undefined = first;
    let from = first[0];
    while (segment && left.delete(segment)) {
      loop.push(from);
      from = samePoint(segment[0], from) ? segment[1] : segment[0];
      segment = ends.get(keyOf(from))!.find((s) => left.has(s));
    }
    loops.push(loop);
  }
  return loops;
}

const side = (a: Vec2, b: Vec2, p: Vec2) =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

const apart = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) =>
  [0, 1].some((i) => Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i]));

const meet = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) =>
  side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0 && !apart(a, b, c, d);

/** Whether any two of these closed outlines cross or touch, or one meets itself. */
function anyMeet(loops: Vec2[][]): boolean {
  const edges = loops.flatMap((loop, l) =>
    loop.map((from, i) => ({ l, i, n: loop.length, from, to: loop[(i + 1) % loop.length] })),
  );
  return edges.some((a, index) =>
    edges.slice(index + 1).some((b) => {
      // Neighbours in one outline share an end.
      if (a.l === b.l && (b.i === a.i + 1 || (a.i === 0 && b.i === a.n - 1))) return false;
      return meet(a.from, a.to, b.from, b.to);
    }),
  );
}

export interface Profile {
  /** Closed outlines. One inside another is a hole in it, and so on. */
  loops: Vec2[][];
  /** Why there is nothing to make a shape from. */
  problem?: string;
}

export function profileOf(segments: Segment[]): Profile {
  const loops = loopsOf(segments);
  const none = (problem: string) => ({ loops: [], problem });
  if (!loops) return none('More than two lines meet at one point.');
  if (!loops.length) return none('Draw until the outline is closed.');
  // Three points in a row enclose nothing.
  const flat = loops.some((loop) => loop.length < 3 || loop.every((p) => side(loop[0], loop[1], p) === 0));
  if (flat || anyMeet(loops)) return none('Lines of the outline cross or touch each other.');
  return { loops };
}

/**
 * The shape a drawing makes: its outlines scaled into a square from -0.5 to 0.5, so that the
 * shape's width and depth can be changed, and where it stands on the plane.
 */
export function extrusionOf(loops: Vec2[][], plane: SketchPlane, depth = SKETCH_DEPTH) {
  const points = loops.flat();
  const min = [0, 1].map((i) => Math.min(...points.map((p) => p[i])));
  const size = [0, 1].map((i) => Math.max(...points.map((p) => p[i])) - min[i]);
  const middle = [0, 1].map((i) => min[i] + size[i] / 2);
  return {
    loops: loops.map((loop) => loop.map((p) => p.map((v, i) => (v - middle[i]) / size[i]) as Vec2)),
    size: [clean(size[0]), clean(size[1]), depth] as Vec3,
    position: new Vector3(middle[0], middle[1], depth / 2).applyMatrix4(planeMatrix(plane)).toArray().map(clean) as Vec3,
    rotation: toRotation(planeTurn(plane)),
  };
}
