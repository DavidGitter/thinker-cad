import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Track } from '../evaluate';

export interface Thread {
  /** Outer (major) diameter of the thread as it is to be built, clearance included. */
  diameter: number;
  pitch: number;
  leftHand: boolean;
  /** Facets per turn. */
  sides: number;
}

/** Upper bound on facets around times facets along, to keep long fine threads workable. */
const FACET_BUDGET = 100_000;

/** Depth of the ISO metric profile, kept shallow enough to leave a core. */
export const threadDepth = ({ diameter, pitch }: Thread) =>
  Math.min(0.5413 * pitch, 0.4 * diameter);

/**
 * Radius along one pitch, `u` from 0 to 1: a flat crest of 1/8, a 60° flank down, a flat root
 * of 1/4 and a flank back up.
 */
function profile(u: number, thread: Thread): number {
  const fromCrest = Math.min(u, 1 - u);
  const down = Math.min(1, Math.max(0, (fromCrest - 1 / 16) / (5 / 16)));
  return thread.diameter / 2 - down * threadDepth(thread);
}

/**
 * A threaded rod of at least `length`, centred on the origin. At height 0 the crest points along
 * +X, whatever the length, so a rod and a nut placed on the same centre mesh.
 *
 * The surface is a grid of corners around and up, each at the radius the profile has there. One
 * layer climbs exactly pitch / corners, so the crest moves on by one corner per layer, and
 * splitting each face along that diagonal keeps the flanks smooth.
 */
export function threadedRod(
  wasm: ManifoldToplevel,
  thread: Thread,
  length: number,
  track: Track,
): Manifold {
  const turns = length / thread.pitch;
  const around = Math.max(
    12,
    Math.min(thread.sides, Math.floor(Math.sqrt(FACET_BUDGET / Math.max(turns, 1)))),
  );
  const hand = thread.leftHand ? -1 : 1;
  const layers = Math.ceil(turns * around);
  const rise = thread.pitch / around;
  const bottom = (-layers * rise) / 2;

  const positions: number[] = [];
  for (let k = 0; k <= layers; k++) {
    const z = bottom + k * rise;
    for (let i = 0; i < around; i++) {
      const u = i / around - (hand * z) / thread.pitch;
      const radius = profile(u - Math.floor(u), thread);
      const angle = (2 * Math.PI * i) / around;
      positions.push(radius * Math.cos(angle), radius * Math.sin(angle), z);
    }
  }
  const at = (i: number, k: number) => k * around + (i % around);
  const indices: number[] = [];
  for (let k = 0; k < layers; k++) {
    for (let i = 0; i < around; i++) {
      const [a, b, c, d] = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)];
      if (hand > 0) indices.push(a, b, c, a, c, d);
      else indices.push(a, b, d, b, c, d);
    }
  }
  // Both ends are closed with a fan around a point on the axis.
  const low = positions.length / 3;
  positions.push(0, 0, bottom, 0, 0, bottom + layers * rise);
  for (let i = 0; i < around; i++) {
    indices.push(low, at(i + 1, 0), at(i, 0));
    indices.push(low + 1, at(i, layers), at(i + 1, layers));
  }
  return track(
    new wasm.Manifold(
      new wasm.Mesh({
        numProp: 3,
        vertProperties: new Float32Array(positions),
        triVerts: new Uint32Array(indices),
      }),
    ),
  );
}

/** A screw thread of exactly `length`, with ends tapered to the core if `chamfer`. */
export function maleThread(
  wasm: ManifoldToplevel,
  thread: Thread,
  length: number,
  chamfer: boolean,
  track: Track,
): Manifold {
  const radius = thread.diameter / 2;
  const taper = chamfer ? Math.min(threadDepth(thread), length / 3) : 0;
  const half = length / 2;
  const outline: [number, number][] = [
    [0, -half],
    [radius + 0.01 - taper, -half],
    [radius + 0.01, -half + taper],
    [radius + 0.01, half - taper],
    [radius + 0.01 - taper, half],
    [0, half],
  ];
  const trim = track(track(wasm.CrossSection.nonZero([outline])).revolve(128));
  return track(threadedRod(wasm, thread, length + thread.pitch, track).intersect(trim));
}

/** `body` (centred, `length` high) with a threaded hole through it, countersunk if `chamfer`. */
export function femaleThread(
  wasm: ManifoldToplevel,
  body: Manifold,
  thread: Thread,
  length: number,
  chamfer: boolean,
  track: Track,
): Manifold {
  const tools = [threadedRod(wasm, thread, length + 2 * thread.pitch, track)];
  if (chamfer) {
    const radius = thread.diameter / 2;
    const depth = Math.min(threadDepth(thread), length / 3);
    for (const end of [-1, 1]) {
      // Reaches a little past the face so that no skin is left behind.
      const cone = track(
        wasm.Manifold.cylinder(depth + 0.1, radius - depth, radius + 0.1, 128),
      );
      const top = track(cone.translate([0, 0, length / 2 - depth]));
      tools.push(end > 0 ? top : track(top.mirror([0, 0, 1])));
    }
  }
  return track(body.subtract(track(wasm.Manifold.union(tools))));
}
