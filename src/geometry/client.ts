import type { MeshAsset, ShapeNode } from '../document/types';
import type { MeshData } from './evaluate';
import type { Requests, Response } from './protocol';

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      const request = pending.get(data.id);
      pending.delete(data.id);
      if (data.error !== undefined) request?.reject(new Error(data.error));
      else request?.resolve(data.result);
    };
    worker.onerror = (event) => {
      for (const request of pending.values()) request.reject(new Error(event.message));
      pending.clear();
      worker = undefined;
    };
  }
  return worker;
}

export function call<T extends keyof Requests>(
  type: T,
  params: Requests[T]['params'],
  assets: Record<string, MeshAsset> = {},
): Promise<Requests[T]['result']> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ id, type, assets, ...params });
  });
}

/** Everything that affects a node's local geometry. Placement and colour are excluded. */
export function shapeKey(node: ShapeNode): string {
  const own =
    node.kind === 'cylinder'
      ? [node.sides]
      : node.kind === 'cone'
        ? [node.sides, node.topRatio]
        : node.kind === 'ring' || node.kind === 'torus'
          ? [node.sides, node.thickness]
          : node.kind === 'pyramid' || node.kind === 'polygon'
            ? [node.sides]
            : node.kind === 'star'
              ? [node.points, node.innerRatio]
              : node.kind === 'sketch'
                ? node.loops
                : node.kind === 'gear'
                ? [node.teeth, node.bore, node.pressureAngle, node.helix, node.backlash]
                : node.kind === 'maleThread' || node.kind === 'femaleThread'
                ? [
                    node.pitch,
                    node.clearance,
                    node.leftHand,
                    node.chamfer,
                    node.sides,
                    node.kind === 'femaleThread' ? [node.diameter, node.outline] : node.hole,
                  ]
        : node.kind === 'text'
          ? [node.text]
          : node.kind === 'mesh'
            ? [node.assetId]
            : node.kind === 'group'
              ? [
                  node.op,
                  node.naturalSize,
                  node.children.map((c) => [shapeKey(c), c.position, c.rotation, c.hole]),
                ]
              : [];
  const bevel = node.bevel ? [node.bevel, node.bevelSteps] : 0;
  return JSON.stringify([node.kind, node.size, node.mirror?.map(Number), bevel, own]);
}

const CACHE_LIMIT = 500;
const cache = new Map<string, Promise<MeshData>>();

function assetsFor(
  node: ShapeNode,
  assets: Record<string, MeshAsset>,
  into: Record<string, MeshAsset> = {},
): Record<string, MeshAsset> {
  if (node.kind === 'mesh') into[node.assetId] = assets[node.assetId];
  if (node.kind === 'group') for (const child of node.children) assetsFor(child, assets, into);
  return into;
}

export function getMesh(node: ShapeNode, assets: Record<string, MeshAsset>): Promise<MeshData> {
  const key = shapeKey(node);
  let mesh = cache.get(key);
  if (!mesh) {
    // Imported meshes that are not watertight cannot go through the kernel; show them as-is.
    mesh = call('mesh', { node }, assetsFor(node, assets)).catch((error) => {
      if (node.kind === 'mesh') return scaledAsset(assets[node.assetId], node);
      cache.delete(key);
      throw error;
    });
    cache.set(key, mesh);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  }
  return mesh;
}

function scaledAsset(asset: MeshAsset, { size, mirror }: ShapeNode): MeshData {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  asset.positions.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const positions = asset.positions.map((v, i) => {
    const a = i % 3;
    const sign = mirror?.[a] ? -1 : 1;
    return (v - (min[a] + max[a]) / 2) * sign * (size[a] / (max[a] - min[a] || 1));
  });
  // An odd number of flips turns the triangles inside out, so reverse their winding.
  const indices = asset.indices.slice();
  if ((mirror?.filter(Boolean).length ?? 0) % 2) {
    for (let t = 0; t < indices.length; t += 3) {
      [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
    }
  }
  return { positions, indices };
}
