import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Font } from 'opentype.js';
import { Vector3 } from 'three';
import {
  DEFAULT_BEVEL_STEPS, hasFreeformEdges, maxBevel, maxBevelSteps,
} from '../document/bevel';
import { nodeMatrix } from '../document/transform';
import type { GroupOp, MeshAsset, ShapeNode, Vec3 } from '../document/types';
import { bevelledBox, bevelledRevolve, roundEdges } from './primitives/bevelled';
import { prism, pyramid, star, torus, triangle } from './primitives/solids';
import { spurGear } from './primitives/gear';
import { textContours } from './primitives/text';
import { femaleThread, maleThread } from './primitives/thread';

export interface Kernel {
  wasm: ManifoldToplevel;
  font: Font;
  assets: Record<string, MeshAsset>;
}

export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
}

/** Tracks WASM objects so they can all be freed after an evaluation. */
export type Track = <T extends { delete(): void }>(object: T) => T;

export function withScope<R>(run: (track: Track) => R): R {
  const objects: { delete(): void }[] = [];
  try {
    return run((object) => {
      objects.push(object);
      return object;
    });
  } finally {
    for (const object of objects) object.delete();
  }
}

export function meshToManifold(wasm: ManifoldToplevel, asset: MeshAsset): Manifold {
  const mesh = new wasm.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(asset.positions),
    triVerts: new Uint32Array(asset.indices),
  });
  mesh.merge();
  return new wasm.Manifold(mesh);
}

/**
 * Builds a shape with any size and then stretches it to exactly `size`, centred. The stretch is
 * measured on `reference`, so trimming a shape's tips does not inflate the rest of it.
 */
function fit(shape: Manifold, size: Vec3, track: Track, reference = shape): Manifold {
  const { min, max } = reference.boundingBox();
  const centred = track(
    shape.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -(min[2] + max[2]) / 2]),
  );
  const factor = size.map((s, i) => (max[i] - min[i] > 0 ? s / (max[i] - min[i]) : 1)) as Vec3;
  return track(centred.scale(factor));
}

function textShape(kernel: Kernel, text: string, track: Track): Manifold {
  const { CrossSection, Manifold } = kernel.wasm;
  const glyphs = textContours(kernel.font, text).map((contours) =>
    track(CrossSection.nonZero(contours)),
  );
  if (glyphs.length === 0) return track(Manifold.cube([1, 1, 1], true));
  return track(track(CrossSection.union(glyphs)).extrude(1));
}

/** Combines already-placed children. Returns an empty manifold if nothing is left. */
export function combine(
  kernel: Kernel,
  op: GroupOp,
  children: ShapeNode[],
  track: Track,
): Manifold {
  const { Manifold } = kernel.wasm;
  const placed = children.map((child) =>
    track(evaluate(kernel, child, track).transform(nodeMatrix(child).elements as never)),
  );
  const union = (list: Manifold[]) =>
    list.length ? track(Manifold.union(list)) : track(new Manifold(emptyMesh(kernel.wasm)));

  if (op === 'intersect') return track(Manifold.intersection(placed));
  if (op === 'subtract') return track(placed[0].subtract(union(placed.slice(1))));
  if (op === 'union') return union(placed);

  const solids = placed.filter((_, i) => !children[i].hole);
  const holes = placed.filter((_, i) => children[i].hole);
  // A group made only of holes is itself a hole, shaped like their union.
  if (solids.length === 0) return union(holes);
  return holes.length ? track(union(solids).subtract(union(holes))) : union(solids);
}

const emptyMesh = (wasm: ManifoldToplevel) =>
  new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(), triVerts: new Uint32Array() });

/** The shape in its own coordinates: centred on the origin, without position or rotation. */
export function evaluate(kernel: Kernel, node: ShapeNode, track: Track): Manifold {
  let shape = unmirrored(kernel, node, track);
  const { bevel, steps } = bevelOf(node);
  if (bevel > 0 && hasFreeformEdges(node)) {
    shape = roundEdges(kernel.wasm, shape, bevel, steps, track);
  }
  if (!node.mirror?.some(Boolean)) return shape;
  return track(shape.scale(node.mirror.map((flip) => (flip ? -1 : 1)) as Vec3));
}

/** The bevel as it can actually be applied, whatever is stored. */
function bevelOf(node: ShapeNode): { bevel: number; steps: number } {
  return {
    bevel: Math.min(node.bevel ?? 0, maxBevel(node)),
    steps: Math.min(node.bevelSteps ?? DEFAULT_BEVEL_STEPS, maxBevelSteps(node)),
  };
}

/** Cylinders, cones, rings and hemispheres: built round at the node's width, then stretched to its depth. */
function revolved(
  kernel: Kernel,
  node: Extract<ShapeNode, { kind: 'cylinder' | 'cone' | 'ring' | 'wedge' }>,
  { bevel, steps }: { bevel: number; steps: number },
  track: Track,
): Manifold {
  const [width, depth, height] = node.size;
  const outer = width / 2;
  const low = -height / 2;
  const high = height / 2;
  let outline: [number, number][];
  if (node.kind === 'wedge') {
    // Half a circle standing on its flat side, as high as the shape.
    outline = Array.from({ length: 65 }, (_, i) => {
      const angle = (Math.PI * i) / 64;
      return [outer * Math.cos(angle), low + height * Math.sin(angle)];
    });
  } else if (node.kind === 'ring') {
    const inner = outer - Math.min(node.thickness, Math.min(width, depth) / 2 - 0.01);
    outline = [[inner, low], [outer, low], [outer, high], [inner, high]];
  } else {
    const top = outer * (node.kind === 'cone' ? node.topRatio : 1);
    outline = [[-outer, low], [outer, low], [top, high], [-top, high]];
  }
  return bevelledRevolve(kernel.wasm, outline, bevel, steps, node.kind === 'wedge' ? 64 : node.sides, track);
}

function unmirrored(kernel: Kernel, node: ShapeNode, track: Track): Manifold {
  const { Manifold } = kernel.wasm;
  switch (node.kind) {
    case 'box': {
      const { bevel, steps } = bevelOf(node);
      return bevel > 0
        ? bevelledBox(kernel.wasm, node.size, bevel, steps, track)
        : track(Manifold.cube(node.size, true));
    }
    case 'sphere':
      return fit(track(Manifold.sphere(1, 64)), node.size, track);
    case 'cylinder':
    case 'cone':
    case 'ring':
    case 'wedge':
    {
      const bevel = bevelOf(node);
      const sharp = revolved(kernel, node, { bevel: 0, steps: 1 }, track);
      const shape = bevel.bevel > 0 ? revolved(kernel, node, bevel, track) : sharp;
      return fit(shape, node.size, track, sharp);
    }
    case 'torus': {
      const [width, depth, height] = node.size;
      const tube = Math.min(node.thickness, Math.min(width, depth) / 2 - 0.01);
      return fit(torus(kernel.wasm, width / 2, tube, height, node.sides, track), node.size, track);
    }
    case 'pyramid':
      return fit(pyramid(kernel.wasm, node.sides, track), node.size, track);
    case 'triangle':
      return fit(triangle(kernel.wasm, track), node.size, track);
    case 'polygon':
      return fit(prism(kernel.wasm, node.sides, track), node.size, track);
    case 'star':
      return fit(star(kernel.wasm, node.points, node.innerRatio, track), node.size, track);
    case 'maleThread': {
      const [width, depth, height] = node.size;
      // Used as a hole it cuts a thread, which has to come out wider, not narrower.
      const gap = node.hole ? node.clearance : -node.clearance;
      const thread = { ...node, diameter: Math.max(width + 2 * gap, 0.5) };
      const screw = maleThread(kernel.wasm, thread, height, node.chamfer && !node.hole, track);
      return depth === width ? screw : track(screw.scale([1, depth / width, 1]));
    }
    case 'femaleThread': {
      const [width, depth, height] = node.size;
      const body =
        node.outline === 'hex'
          ? fit(prism(kernel.wasm, 6, track), node.size, track)
          : fit(track(Manifold.cylinder(1, 1, 1, 128, true)), node.size, track);
      // Always leaves a wall around the thread.
      const diameter = Math.min(node.diameter + 2 * node.clearance, Math.min(width, depth) - 0.4);
      return femaleThread(kernel.wasm, body, { ...node, diameter }, height, node.chamfer, track);
    }
    case 'gear': {
      const [width, depth, height] = node.size;
      const gear = { ...node, module: width / (node.teeth + 2) };
      const body = spurGear(kernel.wasm, gear, height, node.bore, node.helix, track);
      return depth === width ? body : track(body.scale([1, depth / width, 1]));
    }
    case 'sketch': {
      // Even-odd, so that an outline inside another cuts a hole.
      const outline = track(kernel.wasm.CrossSection.evenOdd(node.loops));
      return track(track(outline.extrude(node.size[2], 0, 0, [1, 1], true)).scale([node.size[0], node.size[1], 1]));
    }
    case 'text':
      return fit(textShape(kernel, node.text, track), node.size, track);
    case 'mesh':
      return fit(track(meshToManifold(kernel.wasm, kernel.assets[node.assetId])), node.size, track);
    case 'group': {
      const result = combine(kernel, node.op, node.children, track);
      const factor = node.size.map((s, i) => s / node.naturalSize[i]) as Vec3;
      return track(result.scale(factor));
    }
  }
}

export function toMeshData(shape: Manifold): MeshData {
  const mesh = shape.getMesh();
  const count = mesh.vertProperties.length / mesh.numProp;
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    for (let a = 0; a < 3; a++) positions[v * 3 + a] = mesh.vertProperties[v * mesh.numProp + a];
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

export const buildMesh = (kernel: Kernel, node: ShapeNode): MeshData =>
  withScope((track) => toMeshData(evaluate(kernel, node, track)));

export interface GroupLayout {
  center: Vec3;
  size: Vec3;
}

/** Where a new group of `children` sits and how big it is, or null if the result is empty. */
export function measureGroup(
  kernel: Kernel,
  op: GroupOp,
  children: ShapeNode[],
): GroupLayout | null {
  return withScope((track) => {
    const result = combine(kernel, op, children, track);
    if (result.isEmpty()) return null;
    const { min, max } = result.boundingBox();
    const lo = new Vector3(...min);
    const hi = new Vector3(...max);
    return {
      center: lo.clone().add(hi).multiplyScalar(0.5).toArray(),
      size: hi.sub(lo).toArray(),
    };
  });
}

/** Width of `text` relative to its height, used to size new text shapes. */
export function textAspect(kernel: Kernel, text: string): number {
  return withScope((track) => {
    const { min, max } = textShape(kernel, text, track).boundingBox();
    return (max[0] - min[0]) / (max[1] - min[1] || 1);
  });
}

/**
 * How high `node` comes to rest when lowered onto `supports`: the highest point any of them has
 * inside the area `node` covers seen from above, or the ground at 0. Exact for flat undersides.
 */
export function restingHeight(kernel: Kernel, node: ShapeNode, supports: ShapeNode[]): number {
  return withScope((track) => {
    const place = (n: ShapeNode) =>
      track(evaluate(kernel, n, track).transform(nodeMatrix(n).elements as never));
    // Drawn in a hair, so that a neighbour which merely touches the side does not count.
    const shadow = track(track(place(node).project()).offset(-0.001, 'Miter'));
    const column = track(track(shadow.extrude(2e4)).translate([0, 0, -1e4]));
    let height = 0;
    for (const support of supports) {
      const under = track(place(support).intersect(column));
      if (!under.isEmpty()) height = Math.max(height, under.boundingBox().max[2]);
    }
    return height;
  });
}
