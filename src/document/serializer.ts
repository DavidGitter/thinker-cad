import { emptyDoc, type Doc, type MeshAsset, type ShapeNode } from './types';

const FORMAT = 'thinker-cad';
const VERSION = 1;

/** Drops mesh data that no shape refers to any more. */
export function pruneAssets(doc: Doc): Doc {
  const assets: Record<string, MeshAsset> = {};
  const visit = (node: ShapeNode) => {
    if (node.kind === 'mesh') assets[node.assetId] = doc.assets[node.assetId];
    if (node.kind === 'group') node.children.forEach(visit);
  };
  doc.nodes.forEach(visit);
  return { nodes: doc.nodes, assets };
}

export function serialize(name: string, doc: Doc, extra: object = {}): string {
  const { nodes, assets } = pruneAssets(doc);
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    ...extra,
    name,
    nodes,
    assets: Object.fromEntries(
      Object.entries(assets).map(([id, a]) => [
        id,
        { positions: Array.from(a.positions), indices: Array.from(a.indices) },
      ]),
    ),
  });
}

export function deserialize(text: string): { name: string; doc: Doc } {
  const data = JSON.parse(text);
  if (data?.format !== FORMAT || !Array.isArray(data.nodes)) {
    throw new Error('Not a Thinker CAD project file');
  }
  if (data.version > VERSION) throw new Error('This project was saved by a newer version');
  const doc = emptyDoc();
  doc.nodes = data.nodes;
  for (const [id, a] of Object.entries<{ positions: number[]; indices: number[] }>(
    data.assets ?? {},
  )) {
    doc.assets[id] = {
      positions: new Float32Array(a.positions),
      indices: new Uint32Array(a.indices),
    };
  }
  return { name: String(data.name ?? 'Untitled'), doc };
}
