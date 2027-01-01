import { METRIC, nutSize } from '../document/threads';
import type { ShapeNode } from '../document/types';
import { PropertySlider } from './PropertySlider';

type ThreadNode = Extract<ShapeNode, { kind: 'maleThread' | 'femaleThread' }>;

interface Props {
  node: ThreadNode;
  set(patch: Partial<ShapeNode>): void;
  /** Resizes the shape while keeping it on the surface it rests on. */
  resize(size: ShapeNode['size'], patch: Partial<ShapeNode>): void;
}

export function ThreadOptions({ node, set, resize }: Props) {
  const female = node.kind === 'femaleThread';
  const diameter = female ? node.diameter : node.size[0];
  const preset = METRIC.find((m) => m.diameter === diameter && m.pitch === node.pitch);

  const setDiameter = (value: number) =>
    female ? set({ diameter: value }) : set({ size: [value, value, node.size[2]] });

  const choose = (name: string) => {
    const metric = METRIC.find((m) => m.name === name);
    if (!metric) return;
    const { diameter, pitch, flats, nut } = metric;
    if (node.kind === 'femaleThread') {
      resize(nutSize(node.outline, flats, nut), { diameter, pitch });
    } else {
      set({ size: [diameter, diameter, node.size[2]], pitch });
    }
  };

  const check = (label: string, checked: boolean, onChange: (value: boolean) => void) => (
    <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <>
      <label className="flex items-center gap-2 text-xs">
        <span className="w-16 shrink-0 text-slate-500">Size</span>
        <select className="input flex-1" value={preset?.name ?? ''} onChange={(e) => choose(e.target.value)}>
          <option value="" disabled>Custom</option>
          {METRIC.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name} × {m.pitch}
            </option>
          ))}
        </select>
      </label>
      <PropertySlider label="Diameter" min={2} max={Math.max(50, diameter)} step={0.5} live={false} value={diameter} onCommit={setDiameter} />
      <PropertySlider label="Pitch" min={0.35} max={Math.max(6, node.pitch)} step={0.05} live={false} value={node.pitch} onCommit={(pitch) => set({ pitch })} />
      <PropertySlider label="Length" min={1} max={Math.max(100, node.size[2])} step={0.5} live={false} value={node.size[2]} onCommit={(length) => resize([node.size[0], node.size[1], length], {})} />
      <PropertySlider label="Clearance" min={0} max={0.6} step={0.05} live={false} value={node.clearance} onCommit={(clearance) => set({ clearance })} />
      <PropertySlider label="Resolution" min={12} max={128} live={false} value={node.sides} onCommit={(sides) => set({ sides })} />
      {node.kind === 'femaleThread' && (
        <label className="flex items-center gap-2 text-xs">
          <span className="w-16 shrink-0 text-slate-500">Outside</span>
          <select
            className="input flex-1"
            value={node.outline}
            onChange={(e) => {
              const outline = e.target.value as 'hex' | 'round';
              resize(nutSize(outline, node.size[1], node.size[2]), { outline });
            }}
          >
            <option value="hex">Hexagon</option>
            <option value="round">Round</option>
          </select>
        </label>
      )}
      {check('Left-hand thread', node.leftHand, (leftHand) => set({ leftHand }))}
      {check(female ? 'Countersunk hole' : 'Chamfered ends', node.chamfer, (chamfer) => set({ chamfer }))}
      {!female && (
        <p className="text-xs text-slate-500">
          For a threaded hole, set this to Hole and group it with a part.
        </p>
      )}
    </>
  );
}
