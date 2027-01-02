import { DEFAULT_CLEARANCE, nutSize } from './threads';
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
  torus: { label: 'Torus', color: '#0fa3a3', size: [20, 20, 5] },
  pyramid: { label: 'Pyramid', color: '#e8b10c', size: [20, 20, 20] },
  triangle: { label: 'Triangle', color: '#5b6ee1', size: [20, 17.32, 10] },
  // A hemisphere. The key is from its first form and stays so that saved projects load.
  wedge: { label: 'Hemisphere', color: '#a0622d', size: [20, 20, 10] },
  polygon: { label: 'Polygon', color: '#7cb518', size: [20, 17.32, 10] },
  star: { label: 'Star', color: '#f76808', size: [20, 20, 5] },
  maleThread: { label: 'Male thread', color: '#78879b', size: [10, 10, 20] },
  femaleThread: { label: 'Female thread', color: '#b08d57', size: nutSize('hex', 16, 8.4) },
  // Module 2 with 18 teeth.
  gear: { label: 'Gear', color: '#c28f2c', size: [40, 40, 8] },
  // Drawn on a face; see app/sketching.
  sketch: { label: 'Sketch extrusion', color: '#0f9d8a', size: [20, 20, 20] },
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
  const thread = {
    pitch: 1.5,
    clearance: DEFAULT_CLEARANCE,
    leftHand: false,
    chamfer: true,
    sides: 48,
  };
  switch (kind) {
    case 'cylinder':
      return { ...base, kind, sides: 64 };
    case 'cone':
      return { ...base, kind, sides: 64, topRatio: 0 };
    case 'ring':
      return { ...base, kind, sides: 64, thickness: 3 };
    case 'torus':
      return { ...base, kind, sides: 64, thickness: 5 };
    case 'pyramid':
      return { ...base, kind, sides: 4 };
    case 'polygon':
      return { ...base, kind, sides: 6 };
    case 'star':
      return { ...base, kind, points: 5, innerRatio: 0.45 };
    case 'maleThread':
      return { ...base, kind, ...thread };
    case 'femaleThread':
      return { ...base, kind, ...thread, diameter: 10, outline: 'hex' };
    case 'gear':
      return { ...base, kind, teeth: 18, bore: 8, pressureAngle: 20, helix: 0, backlash: 0.15 };
    case 'sketch':
      return { ...base, kind, loops: [[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]] };
    case 'text':
      return { ...base, kind, text: 'TEXT' };
    default:
      return { ...base, kind };
  }
}
