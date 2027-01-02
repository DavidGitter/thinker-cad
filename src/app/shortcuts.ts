import type { Vec3 } from '../document/types';
import { useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';
import * as actions from './actions';
import { useSketch } from '../state/sketchStore';
import { finishSketch } from './sketching';

export function handleKey(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  // Typing belongs to the field. Escape still works on sliders, colour pickers and menus.
  const typing = 'input:not([type=range], [type=color]), textarea';
  const ignored = event.key === 'Escape' ? typing : 'input, select, textarea';
  if (target.closest(ignored)) return;

  const editor = useEditor.getState();
  const key = event.key.toLowerCase();
  const command = event.ctrlKey || event.metaKey;
  const step = (editor.snap || 0.1) * (event.shiftKey ? 10 : 1);
  const nudge = (delta: Vec3) => () => actions.nudge(delta);

  // While drawing, keys act on the sketch and leave the design alone.
  if (editor.mode === 'sketch') {
    const sketch = useSketch.getState();
    if (key === 'escape') sketch.set({ pen: undefined });
    else if (key === 'enter' && !target.closest('button')) finishSketch();
    else if (key === 'backspace' || key === 'delete' || (command && key === 'z')) sketch.undo();
    else if (!command) return;
    event.preventDefault();
    return;
  }

  const { undo, redo } = useDocument.getState();
  const withCommand: Record<string, () => void> = {
    z: event.shiftKey ? redo : undo,
    y: redo,
    c: actions.copy,
    v: actions.paste,
    d: actions.duplicate,
    a: actions.selectAll,
    g: event.shiftKey ? actions.ungroupSelection : () => void actions.groupSelection('group'),
  };
  const plain: Record<string, () => void> = {
    delete: actions.deleteSelection,
    backspace: actions.deleteSelection,
    // First back to moving, keeping the selection; pressed again, it deselects.
    escape: () =>
      editor.mode === 'select' && editor.tool === 'translate'
        ? editor.select([])
        : editor.set({ tool: 'translate', mode: 'select' }),
    t: () => editor.set({ tool: 'translate', mode: 'select' }),
    r: () => editor.set({ tool: 'rotate', mode: 'select' }),
    d: () => void actions.placeOnGround(),
    f: () => editor.set({ mode: editor.mode === 'mirror' ? 'select' : 'mirror' }),
    l: () => editor.set({ mode: editor.mode === 'align' ? 'select' : 'align' }),
    w: () => editor.set({ mode: 'workplane' }),
    m: () => editor.set({ mode: 'ruler' }),
    h: () => actions.updateSelection({ hole: !actions.selectedNodes().every((n) => n.hole) }),
    arrowleft: nudge([-step, 0, 0]),
    arrowright: nudge([step, 0, 0]),
    arrowup: event.altKey ? nudge([0, 0, step]) : nudge([0, step, 0]),
    arrowdown: event.altKey ? nudge([0, 0, -step]) : nudge([0, -step, 0]),
  };

  const action = (command ? withCommand : plain)[key];
  if (!action) return;
  event.preventDefault();
  action();
}
