import { createPrimitive } from '../document/factory';
import { extrusionOf, profileOf, type SketchPlane } from '../document/sketch';
import { useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';
import { useSketch } from '../state/sketchStore';

/** Opens the drawing editor on a face of the shape `target`. */
export function startSketch(plane: SketchPlane, target: string): void {
  const { snap, set } = useEditor.getState();
  useSketch.getState().start(plane, target, snap >= 0.5 ? snap : 1);
  // The panel holds the drawing tools, so it is opened.
  set({ mode: 'sketch', tool: 'translate', selection: [], message: '', propertiesHidden: false });
}

export function cancelSketch(): void {
  useSketch.getState().close();
  if (useEditor.getState().mode === 'sketch') useEditor.getState().set({ mode: 'select' });
}

/** Turns the drawing into a shape. The editor stays open if that is not possible. */
export function finishSketch(): void {
  const { plane, segments } = useSketch.getState();
  if (!plane) return;
  const { loops, problem } = profileOf(segments);
  if (problem) return useEditor.getState().notify(problem);
  const shape = extrusionOf(loops, plane);
  const node = { ...createPrimitive('sketch'), ...shape };
  useDocument.getState().apply((d) => ({ ...d, nodes: [...d.nodes, node] }));
  cancelSketch();
  useEditor.getState().select([node.id]);
}
