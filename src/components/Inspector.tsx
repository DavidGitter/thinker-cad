import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Vector3 } from 'three';
import { align, setText, updateNode, updateSelection } from '../app/actions';
import {
  DEFAULT_BEVEL_STEPS, hasEdges, hasFreeformEdges, maxBevel, maxBevelSteps,
} from '../document/bevel';
import type { AlignMode } from '../document/operations';
import { clean, toQuaternion } from '../document/transform';
import type { ShapeNode, Vec3 } from '../document/types';
import { useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';
import { NumberField } from './NumberField';
import { GearOptions } from './GearOptions';
import { PropertySlider } from './PropertySlider';
import { SketchPanel } from './SketchPanel';
import { ThreadOptions } from './ThreadOptions';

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

/** The position moved along the shape's own up direction. */
function liftBy(node: ShapeNode, distance: number): Vec3 {
  const up = new Vector3(0, 0, distance).applyQuaternion(toQuaternion(node.rotation));
  return node.position.map((p, i) => clean(p + up.getComponent(i))) as Vec3;
}

function ShapeOptions({ node }: { node: ShapeNode }) {
  // Changes from one drag of a slider merge into a single undo step.
  const set = (patch: Partial<ShapeNode>) =>
    updateNode(node.id, patch, `${node.id}-${Object.keys(patch).join()}`);
  const bevelLimit = Math.floor(maxBevel(node) * 10) / 10;
  const live = !hasFreeformEdges(node);

  return (
    <div key={node.id} className="space-y-1">
      {node.kind === 'text' && <TextField node={node} />}
      {node.kind === 'ring' && (
        <>
          <PropertySlider
            label="Radius"
            min={1}
            max={Math.max(100, node.size[0] / 2)}
            step={0.5}
            value={node.size[0] / 2}
            onCommit={(r) => set({ size: [2 * r, 2 * r, node.size[2]] })}
          />
          <PropertySlider
            label="Wall"
            min={0.1}
            max={Math.floor((Math.min(node.size[0], node.size[1]) / 2 - 0.01) * 10) / 10}
            step={0.1}
            value={node.thickness}
            onCommit={(thickness) => set({ thickness })}
          />
        </>
      )}
      {(node.kind === 'cylinder' || node.kind === 'cone' || node.kind === 'ring') && (
        <PropertySlider
          label={node.kind === 'ring' ? 'Resolution' : 'Sides'}
          min={3}
          max={256}
          value={node.sides}
          onCommit={(sides) => set({ sides })}
        />
      )}
      {node.kind === 'torus' && (
        <>
          <PropertySlider
            label="Radius"
            min={1}
            max={Math.max(100, node.size[0] / 2)}
            step={0.5}
            value={node.size[0] / 2}
            onCommit={(r) => set({ size: [2 * r, 2 * r, node.size[2]] })}
          />
          <PropertySlider
            label="Tube"
            min={0.1}
            max={Math.floor((Math.min(node.size[0], node.size[1]) / 2 - 0.01) * 10) / 10}
            step={0.1}
            value={node.thickness}
            // A round tube: as high as it is wide, still resting on the same surface.
            onCommit={(thickness) =>
              set({
                thickness,
                size: [node.size[0], node.size[1], thickness],
                position: liftBy(node, (thickness - node.size[2]) / 2),
              })
            }
          />
          <PropertySlider
            label="Resolution"
            min={3}
            max={256}
            value={node.sides}
            onCommit={(sides) => set({ sides })}
          />
        </>
      )}
      {(node.kind === 'polygon' || node.kind === 'pyramid') && (
        <PropertySlider
          label="Sides"
          min={3}
          max={node.kind === 'polygon' ? 64 : 32}
          value={node.sides}
          onCommit={(sides) => set({ sides })}
        />
      )}
      {node.kind === 'star' && (
        <>
          <PropertySlider
            label="Points"
            min={3}
            max={32}
            value={node.points}
            onCommit={(points) => set({ points })}
          />
          <PropertySlider
            label="Inner %"
            min={5}
            max={95}
            value={node.innerRatio * 100}
            onCommit={(v) => set({ innerRatio: v / 100 })}
          />
        </>
      )}
      {node.kind === 'gear' && (
        <GearOptions
          node={node}
          set={set}
          resize={(size, patch) =>
            set({ ...patch, size, position: liftBy(node, (size[2] - node.size[2]) / 2) })
          }
        />
      )}
      {(node.kind === 'maleThread' || node.kind === 'femaleThread') && (
        <ThreadOptions
          node={node}
          set={set}
          resize={(size, patch) =>
            set({ ...patch, size, position: liftBy(node, (size[2] - node.size[2]) / 2) })
          }
        />
      )}
      {node.kind === 'cone' && (
        <PropertySlider
          label="Top %"
          min={0}
          max={100}
          value={node.topRatio * 100}
          onCommit={(v) => set({ topRatio: v / 100 })}
        />
      )}
      {hasEdges(node) && (
        <>
          <PropertySlider
            label="Bevel"
            min={0}
            max={bevelLimit}
            step={0.1}
            live={live}
            value={Math.min(node.bevel ?? 0, bevelLimit)}
            onCommit={(bevel) => set({ bevel })}
          />
          {!!node.bevel && (
            <PropertySlider
              label="Roundness"
              min={1}
              max={maxBevelSteps(node)}
              live={live}
              value={Math.min(node.bevelSteps ?? DEFAULT_BEVEL_STEPS, maxBevelSteps(node))}
              onCommit={(bevelSteps) => set({ bevelSteps })}
            />
          )}
        </>
      )}
    </div>
  );
}

export function Inspector() {
  const nodes = useDocument((s) => s.doc.nodes);
  const selection = useEditor((s) => s.selection);
  const selected = nodes.filter((n) => selection.includes(n.id));
  const node = selected.length === 1 ? selected[0] : undefined;
  const sketching = useEditor((s) => s.mode === 'sketch');
  const hidden = useEditor((s) => s.propertiesHidden);
  const setHidden = (propertiesHidden: boolean) => useEditor.getState().set({ propertiesHidden });

  if (hidden) {
    return (
      <div className="relative w-0">
        <button
          className="absolute right-0 top-1/2 z-10 flex h-14 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-l-lg border border-r-0 border-slate-300 bg-white text-slate-600 shadow-md hover:bg-sky-50"
          aria-label="Show properties"
          title="Show properties"
          onClick={() => setHidden(false)}
        >
          <ChevronLeft size={18} />
        </button>
      </div>
    );
  }

  return (
    <aside data-testid="inspector" className="relative w-60 shrink-0 space-y-4 overflow-y-auto border-l border-slate-200 bg-white p-3">
      <button
        className="absolute right-2 top-2 cursor-pointer rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        aria-label="Hide properties"
        title="Hide properties"
        onClick={() => setHidden(true)}
      >
        <ChevronRight size={18} />
      </button>
      {sketching && <SketchPanel />}

      {!sketching && !selected.length && (
        <div className="space-y-2 text-xs text-slate-500">
          <h2 className="heading">Properties</h2>
          <p>Select a shape to edit it. Shift+click or Shift+drag selects several.</p>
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
