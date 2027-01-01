import type { Vec3 } from './types';

/** ISO metric coarse threads with the width across flats and height of the matching nut (mm). */
export const METRIC = [
  { name: 'M3', diameter: 3, pitch: 0.5, flats: 5.5, nut: 2.4 },
  { name: 'M4', diameter: 4, pitch: 0.7, flats: 7, nut: 3.2 },
  { name: 'M5', diameter: 5, pitch: 0.8, flats: 8, nut: 4.7 },
  { name: 'M6', diameter: 6, pitch: 1, flats: 10, nut: 5.2 },
  { name: 'M8', diameter: 8, pitch: 1.25, flats: 13, nut: 6.8 },
  { name: 'M10', diameter: 10, pitch: 1.5, flats: 16, nut: 8.4 },
  { name: 'M12', diameter: 12, pitch: 1.75, flats: 18, nut: 10.8 },
  { name: 'M16', diameter: 16, pitch: 2, flats: 24, nut: 14.8 },
  { name: 'M20', diameter: 20, pitch: 2.5, flats: 30, nut: 18 },
];

/** Gap left on each part, so that printed threads still turn. */
export const DEFAULT_CLEARANCE = 0.15;

/** Dimensions of a nut's body; a hexagon is wider across its corners than across its flats. */
export const nutSize = (outline: 'hex' | 'round', flats: number, height: number): Vec3 => [
  outline === 'hex' ? Math.round((flats * 2e4) / Math.sqrt(3)) / 1e4 : flats,
  flats,
  height,
];
