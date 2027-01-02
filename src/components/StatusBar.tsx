import { useDocument } from '../state/documentStore';
import { GROUND, PLATE, useEditor } from '../state/editorStore';
import { NumberField } from './NumberField';

const HINTS = {
  workplane: 'Click a face to put the workplane there; click empty space to reset it.',
  ruler: 'Click two points to measure. Esc to finish.',
  mirror: 'Click an arrow to mirror the selection along that axis. Esc to finish.',
  align: 'Select two or more shapes (Shift+click), then click a dot to line them up. Esc to finish.',
  sketch: 'Draw a closed outline, then press Create.',
  select: '',
};

export function StatusBar() {
  const count = useDocument((s) => s.doc.nodes.length);
  const { snap, plateWidth, plateDepth, mode, message, saveState, workplane, set } = useEditor();

  return (
    <footer className="flex items-center gap-4 border-t border-slate-200 bg-white px-3 py-1.5 text-xs">
      <label className="flex items-center gap-1">
        Snap grid
        <select className="input" value={snap} onChange={(e) => set({ snap: Number(e.target.value) })}>
          <option value={0}>Off</option>
          {[0.1, 0.5, 1, 2, 5, 10].map((v) => <option key={v} value={v}>{v} mm</option>)}
        </select>
      </label>
      <div className="flex items-center gap-1">
        <NumberField compact label="Plate" value={plateWidth} {...PLATE} step={10} onCommit={(plateWidth) => set({ plateWidth })} />
        <NumberField compact label="×" value={plateDepth} {...PLATE} step={10} onCommit={(plateDepth) => set({ plateDepth })} />
        mm
      </div>
      {workplane !== GROUND && (
        <button className="btn" onClick={() => set({ workplane: GROUND })}>Reset workplane</button>
      )}
      <span role="status" className="min-w-0 flex-1 truncate text-slate-600">{HINTS[mode] || message}</span>
      <span data-testid="object-count">{count} object{count === 1 ? '' : 's'}</span>
      <span data-testid="save-state" className="text-slate-500">
        {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Not saved!'}
      </span>
    </footer>
  );
}
