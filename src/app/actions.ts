import { Quaternion, Vector3 } from 'three';
import { createPrimitive, newId } from '../document/factory';
import { alignOffsets, cloneNode, mirrorNode, ungroup, type AlignMode } from '../document/operations';
import { deserialize, serialize } from '../document/serializer';
import { boundsOf, clean, nodeMatrix, toRotation } from '../document/transform';
import type { GroupOp, PrimitiveKind, Project, ShapeNode, Vec3 } from '../document/types';
import { call, getMesh } from '../geometry/client';
import { exporters, type ExportFormat, type ExportObject } from '../geometry/exporters';
import { importMeshes } from '../geometry/importers';
import { mapNodes, newProject, useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';
import { saveProject } from '../storage/projectDatabase';
import { showWorkspace } from './routes';

const doc = () => useDocument.getState().doc;
const apply = (...args: Parameters<ReturnType<typeof useDocument.getState>['apply']>) =>
  useDocument.getState().apply(...args);
const editor = () => useEditor.getState();

export const selectedNodes = (): ShapeNode[] => {
  const { selection } = editor();
  return doc().nodes.filter((n) => selection.includes(n.id));
};

/** Reports failures of async actions in the status bar instead of dropping them. */
async function guard(label: string, action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    editor().notify(`${label} failed: ${(error as Error).message}`);
  }
}

function add(nodes: ShapeNode[]): void {
  apply((d) => ({ ...d, nodes: [...d.nodes, ...nodes] }));
  editor().select(nodes.map((n) => n.id));
}

/** Where a shape of `height` rests on a surface point with the given normal. */
export function placement(point: Vector3, normal: Vector3, height: number) {
  return {
    position: point
      .clone()
      .addScaledVector(normal, height / 2)
      .toArray()
      .map(clean) as Vec3,
    rotation: toRotation(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal)),
  };
}

export function addShape(kind: PrimitiveKind, at?: { point: Vector3; normal: Vector3 }) {
  return guard('Adding the shape', async () => {
    const { workplane } = editor();
    const node = createPrimitive(kind);
    if (node.kind === 'text') {
      const aspect = await call('textAspect', { text: node.text });
      node.size = [clean(node.size[1] * aspect), node.size[1], node.size[2]];
    }
    let target = at;
    if (!target) {
      // Step sideways on the workplane until the shape no longer overlaps another.
      const normal = new Vector3(...workplane.normal);
      const along = new Vector3(1, 0, 0).applyQuaternion(
        new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal),
      );
      const point = new Vector3(...workplane.origin);
      const reach = (size: Vec3) => Math.max(size[0], size[1]) / 2;
      const taken = () => {
        const centre = point.clone().addScaledVector(normal, node.size[2] / 2);
        return doc().nodes.some(
          (n) => centre.distanceTo(new Vector3(...n.position)) < reach(node.size) + reach(n.size),
        );
      };
      while (taken()) point.addScaledVector(along, 5);
      target = { point, normal };
    }
    add([{ ...node, ...placement(target.point, target.normal, node.size[2]) }]);
  });
}

export function updateNode(id: string, patch: Partial<ShapeNode>, coalesceKey?: string): void {
  apply(mapNodes([id], (n) => ({ ...n, ...patch }) as ShapeNode), coalesceKey);
}

export function updateSelection(patch: { color?: string; hole?: boolean }, coalesceKey?: string) {
  apply(mapNodes(editor().selection, (n) => ({ ...n, ...patch })), coalesceKey);
}

/** New text keeps its height and depth; the width follows the lettering. */
export function setText(id: string, text: string) {
  return guard('Changing the text', async () => {
    if (!text.trim()) return;
    const aspect = await call('textAspect', { text });
    apply(
      mapNodes([id], (n) =>
        n.kind === 'text'
          ? { ...n, text, size: [clean(n.size[1] * aspect), n.size[1], n.size[2]] }
          : n,
      ),
    );
  });
}

export function deleteSelection(): void {
  const { selection } = editor();
  if (!selection.length) return;
  apply((d) => ({ ...d, nodes: d.nodes.filter((n) => !selection.includes(n.id)) }));
  editor().select([]);
}

export function duplicate(): void {
  const { snap } = editor();
  const step = Math.max(snap, 1) * 5;
  const copies = selectedNodes().map((n) => cloneNode(n, [step, step, 0]));
  if (copies.length) add(copies);
}

export function copy(): void {
  if (editor().selection.length) editor().set({ clipboard: selectedNodes() });
}

export function paste(): void {
  const { clipboard } = editor();
  if (!clipboard.length) return;
  const copies = clipboard.map((n) => cloneNode(n, [5, 5, 0]));
  editor().set({ clipboard: copies });
  add(copies);
}

export function selectAll(): void {
  editor().select(doc().nodes.map((n) => n.id));
}

export function nudge(delta: Vec3): void {
  apply(
    mapNodes(editor().selection, (n) => ({
      ...n,
      position: n.position.map((p, i) => clean(p + delta[i])) as Vec3,
    })),
    'nudge',
  );
}

const GROUP_NAMES: Record<GroupOp, string> = {
  group: 'Group',
  union: 'Union',
  subtract: 'Difference',
  intersect: 'Intersection',
};

export function groupSelection(op: GroupOp) {
  return guard(GROUP_NAMES[op], async () => {
    // Selection order matters: subtraction removes the later shapes from the first.
    const { selection } = editor();
    const before = doc();
    const members = selection
      .map((id) => before.nodes.find((n) => n.id === id))
      .filter((n) => n !== undefined);
    if (members.length < 2) return;

    const layout = await call('group', { op, children: members }, before.assets);
    if (!layout) throw new Error('the result would be empty');
    if (doc() !== before) throw new Error('the design changed while computing, please retry');

    const first = members.find((m) => !m.hole) ?? members[0];
    const group: ShapeNode = {
      id: newId(),
      kind: 'group',
      op,
      name: GROUP_NAMES[op],
      color: first.color,
      hole: op === 'group' && members.every((m) => m.hole),
      position: layout.center.map(clean) as Vec3,
      rotation: [0, 0, 0],
      size: layout.size.map(clean) as Vec3,
      naturalSize: layout.size.map(clean) as Vec3,
      children: members.map((m) => ({
        ...m,
        position: m.position.map((p, i) => p - layout.center[i]) as Vec3,
      })),
    };
    apply((d) => ({
      ...d,
      nodes: [...d.nodes.filter((n) => !selection.includes(n.id)), group],
    }));
    editor().select([group.id]);
  });
}

export function ungroupSelection(): void {
  const groups = selectedNodes().filter((n) => n.kind === 'group');
  if (!groups.length) return;
  const released = groups.map((g) => ({ id: g.id, children: ungroup(g) }));
  apply((d) => ({
    ...d,
    nodes: d.nodes.flatMap((n) => released.find((r) => r.id === n.id)?.children ?? [n]),
  }));
  editor().select(released.flatMap((r) => r.children.map((c) => c.id)));
}

async function worldBounds(node: ShapeNode) {
  const { positions } = await getMesh(node, doc().assets);
  return boundsOf(positions, nodeMatrix(node));
}

/**
 * Moves each selected shape straight down (or up) until it rests on what is beneath it: another
 * shape, or else the ground. "Beneath" means starting lower and covering some of the same area.
 */
export function placeOnGround() {
  return guard('Place on ground', async () => {
    const before = doc();
    const { selection } = editor();
    const solids = before.nodes.filter((n) => !n.hole || selection.includes(n.id));
    const boxes = new Map(
      await Promise.all(solids.map(async (n) => [n.id, await worldBounds(n)] as const)),
    );
    const bottom = (n: ShapeNode) => boxes.get(n.id)!.min.z;
    // Lowest first, so that a selected stack lands as a stack.
    const moving = solids.filter((n) => selection.includes(n.id)).sort((a, b) => bottom(a) - bottom(b));
    const moved = new Map<string, ShapeNode>();

    for (const node of moving) {
      const box = boxes.get(node.id)!;
      const supports = solids.filter((other) => {
        const under = boxes.get(other.id)!;
        return (
          !other.hole &&
          bottom(other) < bottom(node) - 0.001 &&
          under.min.x < box.max.x && under.max.x > box.min.x &&
          under.min.y < box.max.y && under.max.y > box.min.y
        );
      });
      const placed = supports.map((n) => moved.get(n.id) ?? n);
      let height = 0;
      if (supports.length) {
        height = await call('restingHeight', { node, supports: placed }, before.assets).catch(
          // Imports that are not watertight have no solid to test; their outer box has to do.
          async () => Math.max(0, ...(await Promise.all(placed.map(worldBounds))).map((b) => b.max.z)),
        );
      }
      const [x, y, z] = node.position;
      const drop = clean(bottom(node) - height);
      if (drop) moved.set(node.id, { ...node, position: [x, y, clean(z - drop)] });
    }

    if (!moved.size) return;
    if (doc() !== before) throw new Error('the design changed while computing, please retry');
    apply(mapNodes([...moved.keys()], (n) => moved.get(n.id)!));
  });
}

/** Mirrors the selection as a whole, so it stays in the space it already occupies. */
export function mirror(axis: 0 | 1 | 2) {
  return guard('Mirror', async () => {
    const nodes = selectedNodes();
    if (!nodes.length) return;
    const all = (await Promise.all(nodes.map(worldBounds))).reduce((a, b) => a.union(b));
    const middle = (all.min.getComponent(axis) + all.max.getComponent(axis)) / 2;
    apply(
      mapNodes(
        nodes.map((n) => n.id),
        (n) => mirrorNode(n, axis, middle),
      ),
    );
  });
}

export function align(axis: 0 | 1 | 2, mode: AlignMode) {
  return guard('Align', async () => {
    const nodes = selectedNodes();
    if (nodes.length < 2) return;
    const boxes = await Promise.all(nodes.map(worldBounds));
    const offsets = alignOffsets(
      boxes.map((b) => ({ min: b.min.getComponent(axis), max: b.max.getComponent(axis) })),
      mode,
    );
    apply(
      mapNodes(
        nodes.map((n) => n.id),
        (n) => {
          const position = [...n.position] as Vec3;
          position[axis] = clean(position[axis] + offsets[nodes.findIndex((m) => m.id === n.id)]);
          return { ...n, position };
        },
      ),
    );
  });
}

function download(filename: string, data: Uint8Array | string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart]));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileName = (extension: string, name = useDocument.getState().name) =>
  `${name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'design'}.${extension}`;

/** Exports the selection, or everything if nothing is selected. Holes are never exported. */
export function exportAs(format: ExportFormat) {
  return guard('Export', async () => {
    const selected = selectedNodes();
    const nodes = (selected.length ? selected : doc().nodes).filter((n) => !n.hole);
    if (!nodes.length) throw new Error('there are no solid shapes to export');
    const objects: ExportObject[] = await Promise.all(
      nodes.map(async (node) => {
        const mesh = await getMesh(node, doc().assets);
        const matrix = nodeMatrix(node);
        const point = new Vector3();
        const positions = new Float32Array(mesh.positions.length);
        for (let i = 0; i < positions.length; i += 3) {
          point.fromArray(mesh.positions, i).applyMatrix4(matrix).toArray(positions, i);
        }
        return { name: node.name, color: node.color, positions, indices: mesh.indices };
      }),
    );
    download(fileName(format), exporters[format](objects));
    editor().notify(`Exported ${objects.length} object(s) as ${format.toUpperCase()}`);
  });
}

/** Downloads a workspace as a JSON file that can be opened again here or elsewhere. */
export function saveProjectFile({ name, doc }: Pick<Project, 'name' | 'doc'> = useDocument.getState()) {
  download(fileName('tcad.json', name), serialize(name, doc));
}

export function openFile(file: File) {
  return guard(`Opening ${file.name}`, async () => {
    if (file.name.toLowerCase().endsWith('.json')) {
      const { name, doc } = deserialize(await file.text());
      const project = { ...newProject(name), doc };
      await saveProject(project);
      showWorkspace(project.id);
      return;
    }
    const meshes = importMeshes(file.name, new Uint8Array(await file.arrayBuffer()));
    const assets: Record<string, { positions: Float32Array; indices: Uint32Array }> = {};
    const nodes: ShapeNode[] = [];
    let open = 0;
    for (const { name, positions, indices } of meshes) {
      const assetId = newId();
      const asset = { positions, indices };
      if (!(await call('isSolid', { asset }))) open++;
      assets[assetId] = asset;
      const box = boundsOf(positions);
      // Shapes need a non-zero extent on every axis to be resizable.
      const size = box.getSize(new Vector3()).toArray().map((s) => Math.max(s, 0.001)) as Vec3;
      nodes.push({
        id: newId(),
        kind: 'mesh',
        assetId,
        name,
        color: '#9aa4b2',
        hole: false,
        position: box.getCenter(new Vector3()).toArray() as Vec3,
        rotation: [0, 0, 0],
        size,
      });
    }
    apply((d) => ({ nodes: [...d.nodes, ...nodes], assets: { ...d.assets, ...assets } }));
    editor().select(nodes.map((n) => n.id));
    editor().notify(
      open
        ? `Imported ${nodes.length} object(s); ${open} not watertight, so they cannot be grouped`
        : `Imported ${nodes.length} object(s)`,
    );
  });
}
