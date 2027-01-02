import { cancelSketch, finishSketch } from '../app/sketching';
import { profileOf, SKETCH_DEPTH } from '../document/sketch';
import { useEditor } from '../state/editorStore';
import { GRID_STEPS, useSketch } from '../state/sketchStore';

/** The drawing tools, shown in place of the properties while a sketch is open. */
export function SketchPanel() {
  const { segments, grid, tool, history, set, undo, clear } = useSketch();
  const message = useEditor((s) => s.message);
  const { problem } = profileOf(segments);

  return (
    <div className="space-y-3 text-xs text-slate-600">
      <h2 className="heading">Sketch extrusion</h2>
      <p>Click from point to point for straight lines, or hold and drag to draw freehand.</p>
      <div className="grid grid-cols-2 gap-1">
        {(['line', 'move'] as const).map((value) => (
          <button
            key={value}
            className={`btn ${tool === value ? 'btn-active' : ''}`}
            aria-pressed={tool === value}
            onClick={() => set({ tool: value, pen: undefined })}
          >
            {value === 'line' ? 'Draw' : 'Move points'}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-slate-500">Grid</span>
        <select className="input flex-1" aria-label="Drawing grid" value={grid} onChange={(e) => set({ grid: Number(e.target.value), pen: undefined })}>
          {[...new Set([...GRID_STEPS, grid])].sort((a, b) => a - b).map((step) => (
            <option key={step} value={step}>{step} mm</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-1">
        <button className="btn" disabled={!history.length} onClick={undo}>Undo</button>
        <button className="btn" disabled={!segments.length} onClick={clear}>Clear</button>
      </div>
      <p className={problem ? '' : 'text-emerald-700'}>{problem ?? 'The outline is closed.'}</p>
      {message && <p className="text-rose-600">{message}</p>}
      <div className="grid grid-cols-2 gap-1">
        <button className="btn btn-active" disabled={!!problem} onClick={finishSketch}>Create</button>
        <button className="btn" onClick={cancelSketch}>Cancel</button>
      </div>
      <p className="text-slate-500">
        The shape is {SKETCH_DEPTH} mm deep; change its height afterwards. Right-drag turns the view.
        Enter creates, Esc ends a line.
      </p>
    </div>
  );
}
