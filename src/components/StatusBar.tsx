import { useDocument } from '../state/documentStore';
import { GROUND, useEditor } from '../state/editorStore';

const HINTS = {
  workplane: 'Click a face to put the workplane there; click empty space to reset it.',
  ruler: 'Click two points to measure. Esc to finish.',
  mirror: 'Click an arrow to mirror the selection along that axis. Esc to finish.',
  align: 'Select two or more shapes (Shift+click), then click a dot to line them up. Esc to finish.',
  select: '',
};

export function StatusBar() {
  const count = useDocument((s) => s.doc.nodes.length);
  const { snap, angleSnap, mode, message, saveState, workplane, set } = useEditor();

  return (
    <footer className="flex items-center gap-4 border-t border-slate-200 bg-white px-3 py-1.5 text-xs">
      <label className="flex items-center gap-1">
        Snap grid
        <select className="input" value={snap} onChange={(e) => set({ snap: Number(e.target.value) })}>
          <option value={0}>Off</option>
          {[0.1, 0.5, 1, 2, 5, 10].map((v) => <option key={v} value={v}>{v} mm</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1">
        Snap angle
        <select className="input" value={angleSnap} onChange={(e) => set({ angleSnap: Number(e.target.value) })}>
          <option value={0}>Off</option>
          {[1, 5, 15, 45, 90].map((v) => <option key={v} value={v}>{v}°</option>)}
        </select>
      </label>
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
