import { useState } from 'react';
import { align, setText, updateNode, updateSelection } from '../app/actions';
import type { AlignMode } from '../document/operations';
import type { ShapeNode, Vec3 } from '../document/types';
import { useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';
import { NumberField } from './NumberField';

const SWATCHES = ['#e5484d', '#f28c28', '#f5d90a', '#30a46c', '#2e8fe0', '#8e5bd9', '#9aa4b2', '#2b2f36'];
const AXES = ['X', 'Y', 'Z'] as const;
const SIZE_LABELS = ['Width', 'Depth', 'Height'];

function VectorFields({ node, field, labels, min }: {
  node: ShapeNode;
  field: 'position' | 'rotation' | 'size';
  labels: readonly string[];
  min?: number;
}) {
  return labels.map((label, i) => (
    <NumberField
      key={`${node.id}-${field}-${i}`}
      label={label}
      min={min}
      value={node[field][i]}
      onCommit={(v) => {
        const next = [...node[field]] as Vec3;
        next[i] = v;
        updateNode(node.id, { [field]: next });
      }}
    />
  ));
}

function TextField({ node }: { node: Extract<ShapeNode, { kind: 'text' }> }) {
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    if (draft !== undefined && draft !== node.text) void setText(node.id, draft);
    setDraft(undefined);
  };
  return (
    <input
      aria-label="Text"
      className="input w-full"
      maxLength={60}
      value={draft ?? node.text}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

function ShapeOptions({ node }: { node: ShapeNode }) {
  if (node.kind === 'text') return <TextField key={node.id} node={node} />;
  if (node.kind !== 'cylinder' && node.kind !== 'cone') return null;
  return (
    <>
      <NumberField
        key={`${node.id}-sides`}
        label="Sides"
        min={3}
        max={256}
        value={node.sides}
        onCommit={(v) => updateNode(node.id, { sides: Math.round(v) })}
      />
      {node.kind === 'cone' && (
        <NumberField
          key={`${node.id}-top`}
          label="Top %"
          min={0}
          max={100}
          value={Math.round(node.topRatio * 100)}
          onCommit={(v) => updateNode(node.id, { topRatio: v / 100 })}
        />
      )}
    </>
  );
}

export function Inspector() {
  const nodes = useDocument((s) => s.doc.nodes);
  const selection = useEditor((s) => s.selection);
  const selected = nodes.filter((n) => selection.includes(n.id));
  const node = selected.length === 1 ? selected[0] : undefined;

  return (
    <aside data-testid="inspector" className="w-60 shrink-0 space-y-4 overflow-y-auto border-l border-slate-200 bg-white p-3">
      {!selected.length && (
        <div className="space-y-2 text-xs text-slate-500">
          <h2 className="heading">Properties</h2>
          <p>Select a shape to edit it. Shift+click selects several.</p>
          <p>Right-drag orbits, middle-drag pans, the wheel zooms.</p>
          <p>Click a size label next to a shape to type a new value.</p>
          <p>Keys: T move, R rotate, W workplane, M ruler, H hole, D place on ground, F mirror, L align, arrows nudge.</p>
        </div>
      )}

      {selected.length > 0 && (
        <>
          <section className="space-y-2">
            <h2 className="heading">{node ? node.name : `${selected.length} shapes`}</h2>
            <div className="grid grid-cols-2 gap-1">
              <button
                className={`btn ${selected.every((n) => !n.hole) ? 'btn-active' : ''}`}
                onClick={() => updateSelection({ hole: false })}
              >
                Solid
              </button>
              <button
                className={`btn ${selected.every((n) => n.hole) ? 'btn-active' : ''}`}
                onClick={() => updateSelection({ hole: true })}
              >
                Hole
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {SWATCHES.map((color) => (
                <button
                  key={color}
                  aria-label={`Colour ${color}`}
                  className="size-6 cursor-pointer rounded border border-black/10"
                  style={{ background: color }}
                  onClick={() => updateSelection({ color, hole: false })}
                />
              ))}
              <input
                aria-label="Custom colour"
                type="color"
                className="size-6 cursor-pointer"
                value={selected[0].color}
                onChange={(e) => updateSelection({ color: e.target.value, hole: false }, 'color')}
              />
            </div>
          </section>

          {node && (
            <>
              <section className="space-y-1">
                <h3 className="heading">Dimensions (mm)</h3>
                <VectorFields node={node} field="size" labels={SIZE_LABELS} min={0.01} />
                <ShapeOptions node={node} />
              </section>
              <section className="space-y-1">
                <h3 className="heading">Position (centre)</h3>
                <VectorFields node={node} field="position" labels={AXES} />
              </section>
              <section className="space-y-1">
                <h3 className="heading">Rotation (°)</h3>
                <VectorFields node={node} field="rotation" labels={AXES} />
              </section>
            </>
          )}

          {selected.length > 1 && (
            <section className="space-y-1">
              <h3 className="heading">Align</h3>
              {AXES.map((axis, i) => (
                <div key={axis} className="grid grid-cols-[1rem_1fr_1fr_1fr] items-center gap-1 text-xs">
                  <span className="text-slate-500">{axis}</span>
                  {(['min', 'center', 'max'] as AlignMode[]).map((mode) => (
                    <button
                      key={mode}
                      aria-label={`Align ${axis} ${mode}`}
                      className="btn"
                      onClick={() => void align(i as 0 | 1 | 2, mode)}
                    >
                      {mode === 'center' ? 'Mid' : mode === 'min' ? 'Min' : 'Max'}
                    </button>
                  ))}
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </aside>
  );
}
