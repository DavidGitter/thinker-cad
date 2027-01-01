import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Track } from '../evaluate';

export interface Gear {
  teeth: number;
  /** Pitch diameter divided by the number of teeth (mm). Gears mesh only if this matches. */
  module: number;
  /** Degrees. */
  pressureAngle: number;
  /** Taken off each tooth's thickness at the pitch circle (mm). */
  backlash: number;
}

const FLANK_STEPS = 8;

/** Outline of a spur gear with involute teeth, the first tooth centred on +X. */
export function gearOutline({ teeth, module, pressureAngle, backlash }: Gear): [number, number][] {
  const alpha = (pressureAngle * Math.PI) / 180;
  const pitch = (module * teeth) / 2;
  const base = pitch * Math.cos(alpha);
  const tip = pitch + module;
  const root = Math.max(pitch - 1.25 * module, module / 2);
  const involute = (a: number) => Math.tan(a) - a;
  const halfAtPitch = ((Math.PI * module) / 2 - backlash) / 2 / pitch;
  const spacing = (2 * Math.PI) / teeth;

  /** Half the angle a tooth covers at radius `r`. */
  const half = (r: number) => {
    const angle =
      halfAtPitch + involute(alpha) - involute(Math.acos(Math.min(1, base / Math.max(r, base))));
    // Pointed tips and touching roots are cut off.
    return Math.min(Math.max(angle, 0.001), 0.48 * spacing);
  };

  const start = Math.max(root, base);
  const flank = Array.from(
    { length: FLANK_STEPS + 1 },
    (_, i) => start + ((tip - start) * i) / FLANK_STEPS,
  );
  const points: [number, number][] = [];
  const add = (radius: number, angle: number) =>
    points.push([radius * Math.cos(angle), radius * Math.sin(angle)]);

  for (let t = 0; t < teeth; t++) {
    const middle = t * spacing;
    add(root, middle - half(start));
    for (const r of flank) add(r, middle - half(r));
    add(tip, middle);
    for (const r of [...flank].reverse()) add(r, middle + half(r));
    add(root, middle + half(start));
    // Along the root circle to the next tooth.
    const gap = spacing - 2 * half(start);
    for (let i = 1; i < 4; i++) add(root, middle + half(start) + (gap * i) / 4);
  }
  return points;
}

/** A gear centred on the origin; `helix` degrees slants the teeth, `bore` is the shaft hole. */
export function spurGear(
  wasm: ManifoldToplevel,
  gear: Gear,
  thickness: number,
  bore: number,
  helix: number,
  track: Track,
): Manifold {
  const pitch = (gear.module * gear.teeth) / 2;
  const twist = ((thickness * Math.tan((helix * Math.PI) / 180)) / pitch) * (180 / Math.PI);
  const layers = Math.ceil(Math.abs(twist) / 2);
  const outline = track(wasm.CrossSection.nonZero([gearOutline(gear)]));
  const body = track(outline.extrude(thickness, layers, twist, [1, 1], true));
  // Keep some material between the hole and the roots of the teeth.
  const hole = Math.min(bore / 2, pitch - 1.75 * gear.module);
  if (hole <= 0) return body;
  const shaft = track(wasm.Manifold.cylinder(thickness + 2, hole, hole, 96, true));
  return track(body.subtract(shaft));
}
