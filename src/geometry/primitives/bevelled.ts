import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Vec3 } from '../../document/types';
import type { Track } from '../evaluate';

/** A sphere with four segments is an octahedron, which gives exactly a flat chamfer. */
const ball = (wasm: ManifoldToplevel, radius: number, steps: number, track: Track) =>
  track(wasm.Manifold.sphere(radius, 4 * steps));

/** A box is the hull of one ball tucked into each of its corners. */
export function bevelledBox(
  wasm: ManifoldToplevel,
  size: Vec3,
  bevel: number,
  steps: number,
  track: Track,
): Manifold {
  const corner = ball(wasm, bevel, steps, track);
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    track(
      corner.translate(
        size.map((s, axis) => ((i >> axis) & 1 ? 1 : -1) * (s / 2 - bevel)) as Vec3,
      ),
    ),
  );
  return track(wasm.Manifold.hull(corners));
}

/**
 * A solid of revolution from its (radius, height) outline, with the outline's corners rounded.
 * Outlines that reach the axis must be given mirrored across it, so no corner forms there.
 */
export function bevelledRevolve(
  wasm: ManifoldToplevel,
  outline: [number, number][],
  bevel: number,
  steps: number,
  sides: number,
  track: Track,
): Manifold {
  const { CrossSection } = wasm;
  let profile = track(CrossSection.nonZero([outline]));
  if (bevel > 0) {
    const shrunk = track(profile.offset(-bevel, 'Miter'));
    profile = track(shrunk.offset(bevel, 'Round', 2, 4 * steps));
  }
  const reach = Math.max(...outline.flat().map(Math.abs)) + 1;
  const rightHalf = track(track(CrossSection.square([reach, 2 * reach])).translate([0, -reach]));
  return track(track(profile.intersect(rightHalf)).revolve(sides));
}

/** Rounds the outward edges of any solid. Accurate but slow; parts thinner than the bevel vanish. */
export function roundEdges(
  wasm: ManifoldToplevel,
  shape: Manifold,
  bevel: number,
  steps: number,
  track: Track,
): Manifold {
  const tool = ball(wasm, bevel, steps, track);
  const rounded = track(track(shape.minkowskiDifference(tool)).minkowskiSum(tool));
  return rounded.isEmpty() ? shape : rounded;
}
