import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Font } from 'opentype.js';
import { Vector3 } from 'three';
import { nodeMatrix } from '../document/transform';
import type { GroupOp, MeshAsset, ShapeNode, Vec3 } from '../document/types';
import { textContours } from './primitives/text';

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
type Track = <T extends { delete(): void }>(object: T) => T;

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

/** Builds a shape with any size and then stretches it to exactly `size`, centred. */
function fit(shape: Manifold, size: Vec3, track: Track): Manifold {
  const { min, max } = shape.boundingBox();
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
  const shape = unmirrored(kernel, node, track);
  if (!node.mirror?.some(Boolean)) return shape;
  return track(shape.scale(node.mirror.map((flip) => (flip ? -1 : 1)) as Vec3));
}

function unmirrored(kernel: Kernel, node: ShapeNode, track: Track): Manifold {
  const { Manifold } = kernel.wasm;
  switch (node.kind) {
    case 'box':
      return track(Manifold.cube(node.size, true));
    case 'sphere':
      return fit(track(Manifold.sphere(1, 64)), node.size, track);
    case 'cylinder':
      return fit(track(Manifold.cylinder(1, 1, 1, node.sides, true)), node.size, track);
    case 'cone':
      return fit(
        track(Manifold.cylinder(1, 1, node.topRatio, node.sides, true)),
        node.size,
        track,
      );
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
