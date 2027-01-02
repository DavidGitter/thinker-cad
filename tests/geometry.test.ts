import { extrusionOf, profileOf, type Segment } from '../src/document/sketch';
import { BufferAttribute, BufferGeometry, EdgesGeometry, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPrimitive } from '../src/document/factory';
import { mirrorNode, ungroup } from '../src/document/operations';
import { boundsOf, nodeMatrix } from '../src/document/transform';
import type { GroupOp, ShapeNode, Vec3 } from '../src/document/types';
import {
  buildMesh, evaluate, measureGroup, textAspect, withScope, type Kernel, restingHeight } from '../src/geometry/evaluate';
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

describe('more shapes', () => {
  const kinds = ['torus', 'pyramid', 'triangle', 'wedge', 'polygon', 'star'] as const;
  const shapeOf = (kind: (typeof kinds)[number], patch: object = {}) =>
    ({ ...createPrimitive(kind), ...patch }) as ShapeNode;

  it.each(kinds)('%s fills exactly its stated size', (kind) => {
    const node = shapeOf(kind, { size: [30, 24, 8] });
    sizeOf(node).forEach((s, i) => expect(s).toBeCloseTo(node.size[i], 2));
    expect(volume(node)).toBeGreaterThan(0);
  });

  it('have the expected volumes', () => {
    const size = [20, 20, 12];
    const box = 20 * 20 * 12;
    expect(volume(shapeOf('pyramid', { size }))).toBeCloseTo(box / 3, 2);
    expect(volume(shapeOf('triangle', { size }))).toBeCloseTo(box / 2, 2);
    // A hexagon covers three quarters of the rectangle around it.
    expect(volume(shapeOf('polygon', { size }))).toBeCloseTo(box * 0.75, 2);
    // Ring area times tube area: 2π·7.5 × π·2.5².
    const donut = volume(shapeOf('torus', { sides: 256 }));
    expect(donut).toBeGreaterThan(2 * Math.PI * 7.5 * Math.PI * 2.5 ** 2 * 0.98);
    expect(donut).toBeLessThan(2 * Math.PI * 7.5 * Math.PI * 2.5 ** 2 * 1.02);
  });

  it('a hemisphere is a ball cut in half', () => {
    const half = createPrimitive('wedge');
    expect(half.size).toEqual([20, 20, 10]);
    const ball = (4 / 3) * Math.PI * 10 ** 3;
    expect(volume(half)).toBeGreaterThan((ball / 2) * 0.99);
    expect(volume(half)).toBeLessThan(ball / 2);
    sizeOf(half).forEach((s, i) => expect(s).toBeCloseTo(half.size[i], 2));
    const rounded = { ...half, bevel: 1 };
    expect(volume(rounded)).toBeLessThan(volume(half));
    sizeOf(rounded).forEach((s, i) => expect(s).toBeCloseTo(half.size[i], 0));
  });

  it('a star with deeper notches is smaller', () => {
    expect(volume(shapeOf('star', { innerRatio: 0.2 }))).toBeLessThan(
      volume(shapeOf('star', { innerRatio: 0.8 })),
    );
  });

  it.each(['pyramid', 'triangle', 'polygon', 'star'] as const)('bevels a %s', (kind) => {
    const node = shapeOf(kind, { size: [20, 20, 10] });
    const rounded = { ...node, bevel: 0.5 };
    expect(volume(rounded)).toBeLessThan(volume(node));
    expect(volume(rounded)).toBeGreaterThan(volume(node) * 0.7);
  });
});

describe('threads', () => {
  type Male = Extract<ShapeNode, { kind: 'maleThread' }>;
  type Female = Extract<ShapeNode, { kind: 'femaleThread' }>;
  const screw = (patch: Partial<Male> = {}) =>
    ({ ...createPrimitive('maleThread', [0, 0, 0]), ...patch }) as Male;
  const nut = (patch: Partial<Female> = {}) =>
    ({ ...createPrimitive('femaleThread', [0, 0, 0]), ...patch }) as Female;

  /** Volume shared by a screw and a nut on the same centre. */
  const clash = (a: ShapeNode, b: ShapeNode) =>
    withScope((track) => evaluate(kernel, a, track).intersect(evaluate(kernel, b, track)).volume());

  it('screw has the metric profile between core and outer diameter', () => {
    const node = screw({ clearance: 0, chamfer: false, sides: 96 });
    const minor = 10 - 2 * 0.5413 * 1.5;
    expect(volume(node)).toBeGreaterThan((Math.PI / 4) * minor ** 2 * 20);
    expect(volume(node)).toBeLessThan((Math.PI / 4) * 10 ** 2 * 20);
    const [width, depth, length] = sizeOf(node);
    expect(width).toBeCloseTo(10, 1);
    expect(depth).toBeCloseTo(10, 1);
    expect(length).toBeCloseTo(20, 3);
  });

  it('a screw and a nut mesh without touching, thanks to the clearance', () => {
    expect(clash(screw(), nut())).toBeLessThan(0.01);
    // Turned half a turn out of step they collide.
    expect(clash({ ...screw(), rotation: [0, 0, 0], leftHand: true }, nut())).toBeGreaterThan(5);
  });

  it.each([false, true])('has smooth flanks (left hand: %s)', (leftHand) => {
    const { positions, indices } = buildMesh(kernel, screw({ leftHand, chamfer: false }));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(indices, 1));
    // Only crest, root and the two cut ends may show as edges, not every facet.
    const edges = new EdgesGeometry(geometry, 40).getAttribute('position').count / 2;
    expect(edges).toBeLessThan((indices.length / 3) * 0.25);
  });

  it('turns the right way', () => {
    // A quarter pitch up, the crest of a right-hand thread has moved from +X to +Y.
    const crestAt = (node: ShapeNode, x: number, y: number) =>
      withScope((track) =>
        evaluate(kernel, node, track)
          .intersect(track(kernel.wasm.Manifold.cube([0.2, 0.2, 0.05], true).translate([x, y, 0.375])))
          .volume(),
      );
    const right = screw({ clearance: 0, sides: 96 });
    expect(crestAt(right, 0, 4.7)).toBeGreaterThan(0.001);
    expect(crestAt(right, 0, -4.7)).toBeCloseTo(0, 6);
    expect(crestAt({ ...right, leftHand: true }, 0, -4.7)).toBeGreaterThan(0.001);
  });

  it('a screw used as a hole is cut wider than the screw itself', () => {
    expect(volume(screw({ hole: true, chamfer: false }))).toBeGreaterThan(
      volume(screw({ chamfer: false })),
    );
    const plate = box([20, 20, 8]);
    expect(volume(group('group', [plate, screw({ hole: true })]))).toBeLessThan(3200 - 400);
  });

  it('keeps long fine threads manageable', () => {
    const long = screw({ size: [6, 6, 200], pitch: 0.5, sides: 128 });
    expect(buildMesh(kernel, long).indices.length / 3).toBeLessThan(300_000);
  });
});

describe('gears', () => {
  type Gear = Extract<ShapeNode, { kind: 'gear' }>;
  const gear = (patch: Partial<Gear> = {}) =>
    ({ ...createPrimitive('gear', [0, 0, 0]), ...patch }) as Gear;
  const clash = (a: ShapeNode, b: ShapeNode) =>
    withScope((track) =>
      evaluate(kernel, a, track)
        .intersect(track(evaluate(kernel, b, track).transform(nodeMatrix(b).elements as never)))
        .volume(),
    );

  it('has the outer diameter its module and teeth give', () => {
    // With 18 teeth, tips point both ways along X but none along Y.
    const [width, depth, height] = sizeOf(gear());
    expect(width).toBeCloseTo(40, 1);
    expect(depth).toBeCloseTo(40 * Math.sin((80 * Math.PI) / 180), 0);
    expect(height).toBeCloseTo(8, 3);
  });

  it('two gears mesh at the right distance without running into each other', () => {
    // Module 2, 18 teeth: pitch diameter 36, so the centres are 36 apart.
    const other = (turn: number): ShapeNode => ({ ...gear(), position: [36, 0, 0], rotation: [0, 0, turn] });
    // Turned so that a gap faces the first gear's tooth, then half a tooth further.
    expect(clash(gear(), other(10))).toBeLessThan(0.5);
    expect(clash(gear(), other(0))).toBeGreaterThan(20);
  });

  it('drills the bore and slants helical teeth', () => {
    expect(volume(gear({ bore: 0 })) - volume(gear({ bore: 8 }))).toBeCloseTo(Math.PI * 16 * 8, -1);
    const helical = gear({ helix: 20 });
    expect(volume(helical)).toBeCloseTo(volume(gear()), -2);
    expect(buildMesh(kernel, helical).positions.length).toBeGreaterThan(
      buildMesh(kernel, gear()).positions.length,
    );
  });

  it('can be bevelled', () => {
    const started = Date.now();
    expect(volume(gear({ bevel: 0.4, bevelSteps: 1 }))).toBeLessThan(volume(gear()));
    console.log(`bevelling the default gear took ${Date.now() - started} ms`);
  }, 120_000);
});

describe('resting on what is beneath', () => {
  const at = (node: ShapeNode, x: number, y: number, z: number): ShapeNode => ({
    ...node,
    position: [x, y, z],
  });
  const floating = at(box([4, 4, 4]), 0, 0, 40);
  const table = at(box([20, 20, 10]), 0, 0, 5);

  it('stops on the highest thing under it, else on the ground', () => {
    const shelf = at(box([6, 6, 2]), 0, 0, 20);
    expect(restingHeight(kernel, floating, [])).toBe(0);
    expect(restingHeight(kernel, floating, [table])).toBeCloseTo(10, 4);
    expect(restingHeight(kernel, floating, [table, shelf])).toBeCloseTo(21, 4);
  });

  it('ignores what is only beside it', () => {
    expect(restingHeight(kernel, floating, [at(table, 12, 0, 5)])).toBe(0);
    expect(restingHeight(kernel, floating, [at(table, 11.9, 0, 5)])).toBeCloseTo(10, 4);
  });

  it('goes by the real shape, not the box around it', () => {
    const ring = at(createPrimitive('ring'), 0, 0, 5);
    const top = 5 + ring.size[2] / 2;
    const pin = at(box([2, 2, 2]), 0, 0, 40);
    // Through the hole, and onto the wall.
    expect(restingHeight(kernel, pin, [ring])).toBe(0);
    expect(restingHeight(kernel, at(pin, ring.size[0] / 2 - 1, 0, 40), [ring])).toBeCloseTo(top, 4);
  });
});

describe('sketch extrusion', () => {
  const ring = (points: [number, number][]): Segment[] =>
    points.map((p, i) => [p, points[(i + 1) % points.length]]);
  const top = { origin: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number] };
  const square = ring([[-5, -5], [5, -5], [5, 5], [-5, 5]]);
  const make = (segments: Segment[], plane = top) =>
    ({ ...createPrimitive('sketch'), ...extrusionOf(profileOf(segments).loops, plane) }) as ShapeNode;

  it('stands on the face it was drawn on, as deep as the default', () => {
    const node = make(square);
    expect(node.size).toEqual([10, 10, 20]);
    expect(node.position).toEqual([0, 0, 30]);
    expect(volume(node)).toBeCloseTo(2000, 2);
  });

  it('grows sideways out of an upright face', () => {
    const node = make(square, { origin: [10, 0, 10], normal: [1, 0, 0] });
    expect(node.position).toEqual([20, 0, 10]);
  });

  it('cuts a hole for an outline inside another', () => {
    const hole = ring([[-2, -2], [2, -2], [2, 2], [-2, 2]]);
    expect(volume(make([...square, ...hole]))).toBeCloseTo((100 - 16) * 20, 2);
  });

  it('says why a drawing makes no shape', () => {
    expect(profileOf(square.slice(1)).problem).toMatch('closed');
    expect(profileOf(ring([[0, 0], [10, 10], [10, 0], [0, 10]])).problem).toMatch('cross');
    expect(profileOf([...square, [[-5, -5], [0, -9]], [[0, -9], [-5, -5]]]).problem).toBeDefined();
    expect(profileOf(ring([[0, 0], [5, 0], [10, 0]])).problem).toBeDefined();
    // A loose line is simply left out.
    expect(profileOf([...square, [[20, 0], [30, 0]]]).loops).toHaveLength(1);
  });
});
