export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type PrimitiveKind =
  | 'box'
  | 'cylinder'
  | 'sphere'
  | 'cone'
  | 'ring'
  | 'torus'
  | 'pyramid'
  | 'triangle'
  | 'wedge'
  | 'polygon'
  | 'star'
  | 'maleThread'
  | 'femaleThread'
  | 'gear'
  | 'sketch'
  | 'text';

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

interface ThreadSettings {
  pitch: number;
  /** Taken off a screw and added to a nut, so that the two turn freely (mm). */
  clearance: number;
  leftHand: boolean;
  /** Taper the ends of a screw, countersink the hole of a nut. */
  chamfer: boolean;
  /** Facets per turn. */
  sides: number;
}

export type ShapeNode = NodeBase &
  (
    | { kind: 'box' }
    | { kind: 'sphere' }
    | { kind: 'cylinder'; sides: number }
    | { kind: 'cone'; sides: number; topRatio: number }
    /** A short tube. Its outer radius is half the width; the wall keeps its thickness in mm. */
    | { kind: 'ring'; sides: number; thickness: number }
    /** A donut. `thickness` is the tube's width; its height is the shape's height. */
    | { kind: 'torus'; sides: number; thickness: number }
    | { kind: 'pyramid'; sides: number }
    /** A prism standing on a triangle. */
    | { kind: 'triangle' }
    /** Half a box, cut diagonally from the top of the left side to the bottom of the right. */
    | { kind: 'wedge' }
    | { kind: 'polygon'; sides: number }
    | { kind: 'star'; points: number; innerRatio: number }
    /** A drawing given a depth. Outlines are scaled into -0.5 to 0.5; one inside another is a hole. */
    | { kind: 'sketch'; loops: Vec2[][] }
    /** A spur or helical gear. Width is its outer diameter, which gives the module. */
    | {
        kind: 'gear';
        teeth: number;
        bore: number;
        pressureAngle: number;
        helix: number;
        backlash: number;
      }
    /** A screw. Width is the thread's diameter, height its length. */
    | ({ kind: 'maleThread' } & ThreadSettings)
    /** A nut. The size is that of its body; `diameter` is the thread's. */
    | ({ kind: 'femaleThread'; diameter: number; outline: 'hex' | 'round' } & ThreadSettings)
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
