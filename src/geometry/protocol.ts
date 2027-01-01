import type { GroupOp, MeshAsset, ShapeNode } from '../document/types';
import type { GroupLayout, MeshData } from './evaluate';

export interface Requests {
  mesh: { params: { node: ShapeNode }; result: MeshData };
  group: { params: { op: GroupOp; children: ShapeNode[] }; result: GroupLayout | null };
  restingHeight: { params: { node: ShapeNode; supports: ShapeNode[] }; result: number };
  textAspect: { params: { text: string }; result: number };
  isSolid: { params: { asset: MeshAsset }; result: boolean };
}

export type Request = {
  [T in keyof Requests]: {
    id: number;
    type: T;
    assets: Record<string, MeshAsset>;
  } & Requests[T]['params'];
}[keyof Requests];

export type Response = { id: number; result?: unknown; error?: string };
