import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPrimitive } from '../src/document/factory';
import { mirrorNode, ungroup } from '../src/document/operations';
import { boundsOf, nodeMatrix } from '../src/document/transform';
import type { GroupOp, ShapeNode, Vec3 } from '../src/document/types';
import {
  buildMesh, evaluate, measureGroup, textAspect, withScope, type Kernel,
} from '../src/geometry/evaluate';
import { loadKernel } from './kernel';

let kernel: Kernel;
beforeAll(async () => {
  kernel = await loadKernel();
});

const volume = (node: ShapeNode) =>
  withScope((track) => evaluate(kernel, node, track).volume());

const sizeOf = (node: ShapeNode) => {
  const box = boundsOf(buildMesh(kernel, node).positions);
  return [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
};

const box = (size: Vec3, position: Vec3 = [0, 0, 0], hole = false): ShapeNode => ({
  ...createPrimitive('box', position),
  size,
  hole,
});

const group = (op: GroupOp, children: ShapeNode[]): ShapeNode => {
  const layout = measureGroup(kernel, op, children)!;
  return {
    ...createPrimitive('box'),
    kind: 'group',
    op,
    position: layout.center,
    size: layout.size,
    naturalSize: layout.size,
    children: children.map((c) => ({
      ...c,
      position: c.position.map((p, i) => p - layout.center[i]) as Vec3,
    })),
  };
};

describe('primitives', () => {
  it.each(['box', 'sphere', 'cylinder', 'cone', 'text'] as const)(
    '%s fills exactly its stated size',
    (kind) => {
      const node = { ...createPrimitive(kind), size: [12, 34, 5] as Vec3 };
      sizeOf(node).forEach((s, i) => expect(s).toBeCloseTo(node.size[i], 3));
      expect(volume(node)).toBeGreaterThan(0);
    },
  );

  it('measures text proportionally to its length', () => {
    expect(textAspect(kernel, 'WWWW')).toBeGreaterThan(textAspect(kernel, 'W') * 3);
  });
});

describe('solid operations', () => {
  const a = () => box([10, 10, 10]);
  const b = () => box([10, 10, 10], [5, 0, 0]);

  it('union, subtract and intersect give the expected volumes', () => {
    expect(volume(group('union', [a(), b()]))).toBeCloseTo(1500);
    expect(volume(group('subtract', [a(), b()]))).toBeCloseTo(500);
    expect(volume(group('intersect', [a(), b()]))).toBeCloseTo(500);
  });

  it('grouping cuts holes out of solids', () => {
    const plate = box([20, 20, 4]);
    const drill: ShapeNode = { ...createPrimitive('cylinder', [0, 0, 0]), size: [6, 6, 10], hole: true };
    const result = group('group', [plate, drill]);
    expect(volume(result)).toBeCloseTo(1600 - Math.PI * 9 * 4, -1);
    expect(sizeOf(result)).toEqual([20, 20, 4]);
  });

  it('treats a group of only holes as their union', () => {
    expect(volume(group('group', [box([2, 2, 2], [0, 0, 0], true), box([2, 2, 2], [5, 0, 0], true)]))).toBeCloseTo(16);
  });

  it('reports empty results', () => {
    expect(measureGroup(kernel, 'intersect', [a(), box([1, 1, 1], [50, 0, 0])])).toBeNull();
  });

  it('nests groups and resizes them', () => {
    const inner = group('union', [a(), b()]);
    const outer = group('subtract', [inner, box([4, 4, 20])]);
    expect(volume(outer)).toBeCloseTo(1500 - 160);
    expect(volume({ ...outer, size: [outer.size[0] * 2, outer.size[1], outer.size[2]] })).toBeCloseTo(2 * (1500 - 160));
  });
});

describe('mirroring', () => {
  const corners = (node: ShapeNode) => {
    const { positions } = buildMesh(kernel, node);
    const matrix = nodeMatrix(node);
    const points = [];
    for (let i = 0; i < positions.length; i += 3) {
      points.push(new Vector3().fromArray(positions, i).applyMatrix4(matrix));
    }
    return points;
  };

  /** Every vertex of `actual` is a vertex of `expected` and the other way round. */
  const expectSamePoints = (actual: Vector3[], expected: Vector3[]) => {
    for (const [from, to] of [[actual, expected], [expected, actual]]) {
      for (const p of from) expect(Math.min(...to.map((q) => p.distanceTo(q)))).toBeLessThan(1e-3);
    }
  };

  const flipped = (points: Vector3[], axis: number, at: number) =>
    points.map((p) => p.clone().setComponent(axis, 2 * at - p.getComponent(axis)));

  // A lopsided, tilted group: any wrong sign shows up as a moved vertex.
  const lopsided = (): ShapeNode => ({
    ...group('union', [
      box([10, 4, 2]),
      { ...box([2, 3, 8], [4, 1, 4]), rotation: [20, 35, 50] as Vec3 },
    ]),
    rotation: [15, 25, 40],
    position: [7, -3, 5],
  });

  it.each([0, 1, 2] as const)('reflects a rotated shape in axis %i', (axis) => {
    const node = lopsided();
    const mirrored = mirrorNode(node, axis, 2);
    expectSamePoints(corners(mirrored), flipped(corners(node), axis, 2));
    expect(volume(mirrored)).toBeCloseTo(volume(node), 3);
    expectSamePoints(corners(mirrorNode(mirrored, axis, 2)), corners(node));
  });

  it('survives ungrouping', () => {
    const node = mirrorNode(mirrorNode(lopsided(), 0, 0), 2, 1);
    const plain = lopsided();
    const expected = ungroup(plain)
      .map((child) => flipped(flipped(corners(child), 0, 0), 2, 1));
    ungroup(node).forEach((child, i) => expectSamePoints(corners(child), expected[i]));
  });
});

describe('ring and bevels', () => {
  const ring = (patch: object = {}): ShapeNode => ({
    ...(createPrimitive('ring') as Extract<ShapeNode, { kind: 'ring' }>),
    ...patch,
  });
  const expectSize = (node: ShapeNode) =>
    sizeOf(node).forEach((s, i) => expect(s).toBeCloseTo(node.size[i], 2));

  it('builds a ring with the stated radius, wall and resolution', () => {
    expectSize(ring());
    expect(volume(ring({ sides: 256 }))).toBeCloseTo(Math.PI * (10 ** 2 - 7 ** 2) * 5, -1);
    // A square "ring": two squares standing on their corners.
    expect(volume(ring({ sides: 4 }))).toBeCloseTo(2 * (10 ** 2 - 7 ** 2) * 5, 2);
  });

  it('keeps the wall thickness when the ring is made wider', () => {
    const wide = ring({ size: [40, 40, 5], sides: 256 });
    expect(volume(wide)).toBeCloseTo(Math.PI * (20 ** 2 - 17 ** 2) * 5, -1);
  });

  it('trims a cone rather than inflating it', () => {
    const cone = { ...createPrimitive('cone'), size: [20, 20, 10] as Vec3 };
    const chamfered = { ...cone, bevel: 1, bevelSteps: 1 };
    expect(volume(chamfered)).toBeLessThan(volume(cone));
    sizeOf(chamfered).forEach((s, i) => expect(s).toBeLessThanOrEqual(cone.size[i]));
  });

  it.each(['box', 'cylinder', 'ring'] as const)(
    'bevels a %s without changing its size',
    (kind) => {
      const node = { ...createPrimitive(kind), size: [20, 20, 10] as Vec3 };
      const chamfered = { ...node, bevel: 1, bevelSteps: 1 };
      const rounded = { ...node, bevel: 1, bevelSteps: 6 };
      expect(volume(chamfered)).toBeLessThan(volume(rounded));
      expect(volume(rounded)).toBeLessThan(volume(node));
      expectSize(rounded);
    },
  );

  it('cuts exactly a flat chamfer off a box with one step', () => {
    const cube = { ...box([10, 10, 10]), bevel: 1, bevelSteps: 1 };
    // Far less than the sharp cube, and the corners of the faces are where expected.
    const { positions } = buildMesh(kernel, cube);
    for (let i = 0; i < positions.length; i += 3) {
      const sorted = [0, 1, 2].map((a) => Math.abs(positions[i + a])).sort();
      expect(sorted).toEqual([4, 4, 5]);
    }
  });

  it('survives a bevel larger than the shape has room for', () => {
    expect(volume({ ...box([4, 4, 4]), bevel: 50 })).toBeGreaterThan(0);
    expect(volume(ring({ bevel: 50 }))).toBeGreaterThan(0);
  });

  it('rounds the edges of groups and text', () => {
    const union = group('union', [box([10, 10, 10]), box([10, 10, 10], [5, 0, 0])]);
    expect(volume({ ...union, bevel: 1 })).toBeLessThan(volume(union));
    expectSize({ ...union, bevel: 1 });
    const text = createPrimitive('text');
    expect(volume({ ...text, bevel: 0.3 })).toBeLessThan(volume(text));
  });
});
