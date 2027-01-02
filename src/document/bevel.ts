import type { ShapeNode } from './types';

export const DEFAULT_BEVEL_STEPS = 4;

const FREEFORM = ['text', 'group', 'mesh', 'pyramid', 'triangle', 'polygon', 'star', 'gear', 'sketch'];

/** These have edges that can only be rounded by the slower general-purpose method. */
export const hasFreeformEdges = (node: ShapeNode): boolean => FREEFORM.includes(node.kind);

const NO_BEVEL = ['sphere', 'torus', 'maleThread', 'femaleThread'];

/** Spheres and donuts are smooth all over; threads have their own chamfer setting. */
export const hasEdges = (node: ShapeNode): boolean => !NO_BEVEL.includes(node.kind);

export const maxBevelSteps = (node: ShapeNode): number => (hasFreeformEdges(node) ? 3 : 8);

/** The largest bevel the shape has room for. */
export function maxBevel(node: ShapeNode): number {
  const [width, depth, height] = node.size;
  const room =
    node.kind === 'ring'
      ? Math.min(node.thickness, height)
      : Math.min(width, depth, height);
  return Math.max(0, room / 2 - 0.01);
}
