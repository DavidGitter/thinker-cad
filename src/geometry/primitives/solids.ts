import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Track } from '../evaluate';

/** Corners of a regular polygon with a flat side facing the front. */
function regular(sides: number): [number, number][] {
  return Array.from({ length: sides }, (_, i) => {
    const angle = -Math.PI / 2 + Math.PI / sides + (2 * Math.PI * i) / sides;
    return [Math.cos(angle), Math.sin(angle)];
  });
}

/** Points up and down alternate between the outer and inner radius; the first tip faces back. */
function starOutline(points: number, innerRatio: number): [number, number][] {
  return Array.from({ length: 2 * points }, (_, i) => {
    const angle = Math.PI / 2 + (Math.PI * i) / points;
    const radius = i % 2 ? innerRatio : 1;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
}

function extrude(
  wasm: ManifoldToplevel,
  outline: [number, number][],
  track: Track,
  scaleTop = 1,
): Manifold {
  const profile = track(wasm.CrossSection.nonZero([outline]));
  return track(profile.extrude(1, 0, 0, [scaleTop, scaleTop], true));
}

export const prism = (wasm: ManifoldToplevel, sides: number, track: Track) =>
  extrude(wasm, regular(sides), track);

export const pyramid = (wasm: ManifoldToplevel, sides: number, track: Track) =>
  extrude(wasm, regular(sides), track, 0);

export const triangle = (wasm: ManifoldToplevel, track: Track) =>
  extrude(wasm, [[-1, -1], [1, -1], [0, 1]], track);

export const star = (wasm: ManifoldToplevel, points: number, innerRatio: number, track: Track) =>
  extrude(wasm, starOutline(points, innerRatio), track);

export const wedge = (wasm: ManifoldToplevel, track: Track) =>
  track(
    wasm.Manifold.hull(
      [-1, 1].flatMap((y) => [
        [-1, y, -1],
        [1, y, -1],
        [-1, y, 1],
      ]) as [number, number, number][],
    ),
  );

/** A circle of the tube's width and the shape's height, swept around the middle. */
export function torus(
  wasm: ManifoldToplevel,
  outer: number,
  tube: number,
  height: number,
  sides: number,
  track: Track,
): Manifold {
  const circle = track(wasm.CrossSection.circle(1, 48));
  const section = track(track(circle.scale([tube / 2, height / 2])).translate([outer - tube / 2, 0]));
  return track(section.revolve(sides));
}
