import { describe, expect, it } from 'vitest';
import { createPrimitive } from '../src/document/factory';
import { alignOffsets, cloneNode, ungroup } from '../src/document/operations';
import type { ShapeNode } from '../src/document/types';
import { newProject, useDocument } from '../src/state/documentStore';

const child: ShapeNode = { ...createPrimitive('box', [5, 0, 0]), size: [10, 4, 2] };
const group: ShapeNode = {
  ...createPrimitive('box', [100, 0, 0]),
  kind: 'group',
  op: 'group',
  rotation: [0, 0, 90],
  size: [40, 4, 2],
  naturalSize: [20, 4, 2],
  children: [child],
};

describe('ungroup', () => {
  it('keeps children where they were, including group rotation and stretch', () => {
    const [released] = ungroup(group);
    expect(released.position).toEqual([100, 10, 0]);
    expect(released.rotation).toEqual([0, 0, 90]);
    expect(released.size).toEqual([20, 4, 2]);
  });

  it('maps stretch onto the right axis of a rotated child', () => {
    const [released] = ungroup({ ...group, rotation: [0, 0, 0], children: [{ ...child, rotation: [0, 0, 90] }] });
    expect(released.size).toEqual([10, 8, 2]);
  });
});

it('clones with fresh ids all the way down', () => {
  const copy = cloneNode(group, [1, 2, 3]);
  expect(copy.id).not.toBe(group.id);
  expect(copy.position).toEqual([101, 2, 3]);
  expect(copy.kind === 'group' && copy.children[0].id).not.toBe(child.id);
});

it('aligns boxes to a shared edge or centre', () => {
  const boxes = [{ min: 0, max: 10 }, { min: 20, max: 24 }];
  expect(alignOffsets(boxes, 'min')).toEqual([0, -20]);
  expect(alignOffsets(boxes, 'max')).toEqual([14, 0]);
  expect(alignOffsets(boxes, 'center')).toEqual([7, -10]);
});

it('undoes, redoes and merges rapid changes of one kind', () => {
  const store = useDocument.getState;
  store().load(newProject());
  const add = () => store().apply((d) => ({ ...d, nodes: [...d.nodes, createPrimitive('box')] }));
  add();
  add();
  store().undo();
  expect(store().doc.nodes).toHaveLength(1);
  store().redo();
  expect(store().doc.nodes).toHaveLength(2);

  const recolour = (color: string) =>
    store().apply((d) => ({ ...d, nodes: d.nodes.map((n) => ({ ...n, color })) }), 'color');
  recolour('#000001');
  recolour('#000002');
  store().undo();
  expect(store().doc.nodes[0].color).not.toMatch(/#00000/);
});
