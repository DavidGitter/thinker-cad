export type Vec3 = [number, number, number];

export type PrimitiveKind = 'box' | 'cylinder' | 'sphere' | 'cone' | 'ring' | 'text';

export type GroupOp = 'group' | 'union' | 'subtract' | 'intersect';

/** Euler order used everywhere: matrix = Rz * Ry * Rx (X applied first). Z is up. */
export const ROTATION_ORDER = 'ZYX';

interface NodeBase {
  id: string;
  name: string;
  color: string;
  hole: boolean;
  /** Centre of the shape's local bounding box, in parent coordinates (mm). */
  position: Vec3;
  /** Degrees. */
  rotation: Vec3;
  /** Dimensions along the shape's own axes (mm). */
  size: Vec3;
  /** Which of the shape's own axes are flipped. Applied before rotation. */
  mirror?: [boolean, boolean, boolean];
  /** Radius by which edges are rounded off (mm). */
  bevel?: number;
  /** Facets across a bevelled edge: 1 is a flat chamfer, more is rounder. */
  bevelSteps?: number;
}

export type ShapeNode = NodeBase &
  (
    | { kind: 'box' }
    | { kind: 'sphere' }
    | { kind: 'cylinder'; sides: number }
    | { kind: 'cone'; sides: number; topRatio: number }
    /** A short tube. Its outer radius is half the width; the wall keeps its thickness in mm. */
    | { kind: 'ring'; sides: number; thickness: number }
    | { kind: 'text'; text: string }
    | { kind: 'mesh'; assetId: string }
    | {
        kind: 'group';
        op: GroupOp;
        /** Positioned relative to the group's centre. */
        children: ShapeNode[];
        /** Size of the combined result before the group was resized. */
        naturalSize: Vec3;
      }
  );

export type NodeKind = ShapeNode['kind'];

/** An imported triangle mesh. Never mutated once created. */
export interface MeshAsset {
  positions: Float32Array;
  indices: Uint32Array;
}

export interface Doc {
  nodes: ShapeNode[];
  assets: Record<string, MeshAsset>;
}

export interface Project {
  id: string;
  name: string;
  updatedAt: number;
  doc: Doc;
}

export const emptyDoc = (): Doc => ({ nodes: [], assets: {} });
