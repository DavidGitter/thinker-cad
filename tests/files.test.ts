import { beforeAll, describe, expect, it } from 'vitest';
import { createPrimitive } from '../src/document/factory';
import { deserialize, serialize } from '../src/document/serializer';
import { boundsOf } from '../src/document/transform';
import { buildMesh, meshToManifold, type Kernel } from '../src/geometry/evaluate';
import { exporters, type ExportFormat, type ExportObject } from '../src/geometry/exporters';
import { importMeshes } from '../src/geometry/importers';
import { loadKernel } from './kernel';

let kernel: Kernel;
let objects: ExportObject[];
beforeAll(async () => {
  kernel = await loadKernel();
  const box = buildMesh(kernel, { ...createPrimitive('box'), size: [10, 20, 30] });
  objects = [{ name: 'My <box>', color: '#ff0000', ...box }];
});

describe.each(['stl', 'obj', '3mf', 'glb'] as ExportFormat[])('%s', (format) => {
  it('round-trips a watertight solid with the same size and orientation', () => {
    const [mesh] = importMeshes(`part.${format}`, exporters[format](objects));
    const { min, max } = boundsOf(mesh.positions);
    [10, 20, 30].forEach((s, i) => expect(max.getComponent(i) - min.getComponent(i)).toBeCloseTo(s, 3));
    const solid = meshToManifold(kernel.wasm, mesh);
    // Positive volume also proves the triangles still face outwards.
    expect(solid.volume()).toBeCloseTo(6000, 1);
    solid.delete();
  });
});

describe('import errors', () => {
  it('rejects unknown types and empty files', () => {
    expect(() => importMeshes('a.step', new Uint8Array())).toThrow(/Unsupported/);
    expect(() => importMeshes('a.stl', new Uint8Array())).toThrow(/No triangles/);
  });
});

describe('project files', () => {
  it('round-trips shapes and only the mesh data still in use', () => {
    const asset = { positions: new Float32Array([0, 0, 0]), indices: new Uint32Array([0, 0, 0]) };
    const node = { ...createPrimitive('box'), kind: 'mesh' as const, assetId: 'used' };
    const text = serialize('Demo', { nodes: [node], assets: { used: asset, unused: asset } });
    const { name, doc } = deserialize(text);
    expect(name).toBe('Demo');
    expect(doc.nodes).toEqual([node]);
    expect(Object.keys(doc.assets)).toEqual(['used']);
    expect(doc.assets.used.positions).toBeInstanceOf(Float32Array);
  });

  it('rejects other JSON', () => {
    expect(() => deserialize('{"hello":1}')).toThrow(/Not a Thinker CAD/);
  });
});
