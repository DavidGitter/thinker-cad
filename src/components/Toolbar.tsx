import {
  AlignStartVertical, ArrowDownToLine, Blend, ClipboardPaste, Combine, Copy, CopyPlus, Download, FlipHorizontal2, Group, Layers, Move3d,
  Redo2, Rotate3d, Ruler, Save, SquareDashedBottom, SquaresSubtract, Trash2, Undo2,
  Ungroup, Upload, type LucideIcon,
} from 'lucide-react';
import { useRef } from 'react';
import * as actions from '../app/actions';
import { showWorkspaces } from '../app/routes';
import type { ExportFormat } from '../geometry/exporters';
import { IMPORT_EXTENSIONS } from '../geometry/importers';
import { useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';

function Tool({ icon: Icon, label, onClick, disabled, active }: {
  icon: LucideIcon;
  label: string;
  onClick(): void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      className={`btn p-1.5 ${active ? 'btn-active' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={18} />
    </button>
  );
}

const Divider = () => <span className="mx-1 h-6 w-px bg-slate-200" />;

export function Toolbar() {
  const file = useRef<HTMLInputElement>(null);
  const { name, rename, undo, redo, past, future, doc } = useDocument();
  const { selection, clipboard, tool, mode, set } = useEditor();
  const count = selection.length;
  const hasGroup = doc.nodes.some((n) => selection.includes(n.id) && n.kind === 'group');

  return (
    <header className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-3 py-2">
      <button
        className="mr-2 cursor-pointer rounded font-bold text-sky-600 hover:text-sky-800"
        title="All workspaces"
        onClick={showWorkspaces}
      >
        Thinker CAD
      </button>
      <input
        aria-label="Project name"
        className="input w-40"
        value={name}
        onChange={(e) => rename(e.target.value)}
      />
      <Divider />
      <Tool icon={Undo2} label="Undo" disabled={!past.length} onClick={undo} />
      <Tool icon={Redo2} label="Redo" disabled={!future.length} onClick={redo} />
      <Tool icon={Copy} label="Copy" disabled={!count} onClick={actions.copy} />
      <Tool icon={ClipboardPaste} label="Paste" disabled={!clipboard.length} onClick={actions.paste} />
      <Tool icon={CopyPlus} label="Duplicate" disabled={!count} onClick={actions.duplicate} />
      <Tool icon={Trash2} label="Delete" disabled={!count} onClick={actions.deleteSelection} />
      <button
        className="btn flex items-center gap-1 py-1.5"
        title="Drop onto the object beneath, or onto the ground (D)"
        disabled={!count}
        onClick={() => void actions.placeOnGround()}
      >
        <ArrowDownToLine size={16} />
        Place on ground
      </button>
      <Divider />
      <Tool icon={Group} label="Group" disabled={count < 2} onClick={() => void actions.groupSelection('group')} />
      <Tool icon={Ungroup} label="Ungroup" disabled={!hasGroup} onClick={actions.ungroupSelection} />
      <Tool icon={Combine} label="Union" disabled={count < 2} onClick={() => void actions.groupSelection('union')} />
      <Tool icon={SquaresSubtract} label="Subtract (first minus the rest)" disabled={count < 2} onClick={() => void actions.groupSelection('subtract')} />
      <Tool icon={Blend} label="Intersect" disabled={count < 2} onClick={() => void actions.groupSelection('intersect')} />
      <Divider />
      <Tool icon={Move3d} label="Move" active={tool === 'translate' && mode === 'select'} onClick={() => set({ tool: 'translate', mode: 'select' })} />
      <Tool icon={Rotate3d} label="Rotate" active={tool === 'rotate' && mode === 'select'} onClick={() => set({ tool: 'rotate', mode: 'select' })} />
      <Tool icon={FlipHorizontal2} label="Mirror" active={mode === 'mirror'} onClick={() => set({ mode: mode === 'mirror' ? 'select' : 'mirror' })} />
      <Tool icon={AlignStartVertical} label="Align" active={mode === 'align'} onClick={() => set({ mode: mode === 'align' ? 'select' : 'align' })} />
      <Tool icon={Layers} label="Workplane" active={mode === 'workplane'} onClick={() => set({ mode: mode === 'workplane' ? 'select' : 'workplane' })} />
      <Tool icon={Ruler} label="Ruler" active={mode === 'ruler'} onClick={() => set({ mode: mode === 'ruler' ? 'select' : 'ruler' })} />
      <Tool icon={SquareDashedBottom} label="Select all" disabled={!doc.nodes.length} onClick={actions.selectAll} />

      <span className="ml-auto" />
      <Tool icon={Upload} label="Import model or open project file" onClick={() => file.current?.click()} />
      <input
        ref={file}
        data-testid="file-input"
        type="file"
        className="hidden"
        accept={[...IMPORT_EXTENSIONS, '.json'].join(',')}
        onChange={(e) => {
          const selected = e.target.files?.[0];
          e.target.value = '';
          if (selected) void actions.openFile(selected);
        }}
      />
      <Tool icon={Save} label="Save project file" onClick={() => actions.saveProjectFile()} />
      <label className="flex items-center gap-1">
        <Download size={18} className="text-slate-500" />
        <select
          aria-label="Export"
          className="input"
          value=""
          onChange={(e) => void actions.exportAs(e.target.value as ExportFormat)}
        >
          <option value="" disabled>Export…</option>
          <option value="stl">STL</option>
          <option value="obj">OBJ</option>
          <option value="3mf">3MF</option>
          <option value="glb">GLB</option>
        </select>
      </label>
    </header>
  );
}
