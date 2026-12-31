import type { ShapeNode } from './types';

export const DEFAULT_BEVEL_STEPS = 4;

/** These have edges that can only be rounded by the slow general-purpose method. */
export const hasFreeformEdges = (node: ShapeNode): boolean =>
  node.kind === 'text' || node.kind === 'group' || node.kind === 'mesh';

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
