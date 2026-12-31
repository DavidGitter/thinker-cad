import type { PrimitiveKind, ShapeNode, Vec3 } from './types';

// Not crypto.randomUUID: browsers withhold it on plain http, as when opening the app over a LAN.
export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );

export const PRIMITIVES: Record<PrimitiveKind, { label: string; color: string; size: Vec3 }> = {
  box: { label: 'Box', color: '#e5484d', size: [20, 20, 20] },
  cylinder: { label: 'Cylinder', color: '#f28c28', size: [20, 20, 20] },
  sphere: { label: 'Sphere', color: '#2e8fe0', size: [20, 20, 20] },
  cone: { label: 'Cone', color: '#8e5bd9', size: [20, 20, 20] },
  ring: { label: 'Ring', color: '#d6409f', size: [20, 20, 5] },
  // Width is replaced by the measured width of the text.
  text: { label: 'Text', color: '#30a46c', size: [40, 10, 4] },
};

export function createPrimitive(kind: PrimitiveKind, position: Vec3 = [0, 0, 10]): ShapeNode {
  const { label, color, size } = PRIMITIVES[kind];
  const base = {
    id: newId(),
    name: label,
    color,
    hole: false,
    position,
    rotation: [0, 0, 0] as Vec3,
    size: [...size] as Vec3,
  };
  switch (kind) {
    case 'cylinder':
      return { ...base, kind, sides: 64 };
    case 'cone':
      return { ...base, kind, sides: 64, topRatio: 0 };
    case 'ring':
      return { ...base, kind, sides: 64, thickness: 3 };
    case 'text':
      return { ...base, kind, text: 'TEXT' };
    default:
      return { ...base, kind };
  }
}
