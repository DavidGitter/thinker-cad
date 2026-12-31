import { Matrix4, Quaternion, Vector3 } from 'three';
import { newId } from './factory';
import { clean, nodeMatrix, toQuaternion, toRotation } from './transform';
import type { ShapeNode, Vec3 } from './types';

/** A deep copy with fresh ids. Mesh assets are shared, not copied. */
export function cloneNode(node: ShapeNode, offset: Vec3 = [0, 0, 0]): ShapeNode {
  const copy = {
    ...node,
    id: newId(),
    position: node.position.map((p, i) => p + offset[i]) as Vec3,
  };
  if (copy.kind === 'group') copy.children = copy.children.map((c) => cloneNode(c));
  return copy;
}

type Flags = NonNullable<ShapeNode['mirror']>;

const NOT_MIRRORED: Flags = [false, false, false];

/** The rotation as seen in a mirror that flips `axis`: turns about the other two axes reverse. */
function reflect({ x, y, z, w }: Quaternion, axis: number): Quaternion {
  const sign = [0, 1, 2].map((i) => (i === axis ? 1 : -1));
  return new Quaternion(x * sign[0], y * sign[1], z * sign[2], w);
}

/**
 * Mirrors a shape in the plane where coordinate `axis` equals `at`. A reflected rotation is the
 * mirrored rotation applied to the mirrored shape, so no other distortion is ever needed.
 */
export function mirrorNode(node: ShapeNode, axis: 0 | 1 | 2, at: number): ShapeNode {
  const position = [...node.position] as Vec3;
  position[axis] = clean(2 * at - position[axis]);
  return {
    ...node,
    position,
    rotation: toRotation(reflect(toQuaternion(node.rotation), axis)),
    mirror: (node.mirror ?? NOT_MIRRORED).map((m, i) => (i === axis ? !m : m)) as Flags,
  };
}

/**
 * Returns the group's children in the group's parent space. Exact unless the group was
 * stretched unevenly while a child is rotated off-axis: that would need shear, which shapes
 * cannot express, so such children are approximated.
 */
export function ungroup(group: ShapeNode): ShapeNode[] {
  if (group.kind !== 'group') return [group];
  const factor = new Vector3(...(group.size.map((s, i) => s / group.naturalSize[i]) as Vec3));
  const matrix: Matrix4 = nodeMatrix(group);
  const rotation = toQuaternion(group.rotation);
  const flipped = group.mirror ?? NOT_MIRRORED;

  return group.children.map((child) => {
    const childRotation = toQuaternion(child.rotation);
    const size = child.size.map((s, axis) => {
      const direction = new Vector3().setComponent(axis, 1).applyQuaternion(childRotation);
      return clean(s * direction.multiply(factor).length());
    }) as Vec3;
    const local = new Vector3(...child.position).multiply(factor);
    let turned = childRotation;
    flipped.forEach((flip, axis) => {
      if (!flip) return;
      local.setComponent(axis, -local.getComponent(axis));
      turned = reflect(turned, axis);
    });
    const position = local.applyMatrix4(matrix);
    return {
      ...child,
      size,
      position: position.toArray().map(clean) as Vec3,
      rotation: toRotation(rotation.clone().multiply(turned)),
      mirror: (child.mirror ?? NOT_MIRRORED).map((m, i) => m !== flipped[i]) as Flags,
    };
  });
}

export type AlignMode = 'min' | 'center' | 'max';

/** Offsets that line up boxes along one axis, relative to the box around all of them. */
export function alignOffsets(
  boxes: { min: number; max: number }[],
  mode: AlignMode,
): number[] {
  const lo = Math.min(...boxes.map((b) => b.min));
  const hi = Math.max(...boxes.map((b) => b.max));
  return boxes.map((b) => {
    if (mode === 'min') return lo - b.min;
    if (mode === 'max') return hi - b.max;
    return (lo + hi - b.min - b.max) / 2;
  });
}
