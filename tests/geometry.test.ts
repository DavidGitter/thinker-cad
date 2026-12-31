import { beforeAll, describe, expect, it } from 'vitest';
import { createPrimitive } from '../src/document/factory';
import { boundsOf } from '../src/document/transform';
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
