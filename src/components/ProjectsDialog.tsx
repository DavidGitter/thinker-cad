import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Project } from '../document/types';
import { newProject, useDocument } from '../state/documentStore';
import { useEditor } from '../state/editorStore';
import { deleteProject, listProjects, saveProject } from '../storage/projectDatabase';
import { flush, openProject } from '../storage/session';

export function ProjectsDialog({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useDocument((s) => s.projectId);
  const [projects, setProjects] = useState<Project[]>([]);

  const report = (error: Error) => useEditor.getState().notify(`Projects: ${error.message}`);
  const refresh = () => flush().then(listProjects).then(setProjects).catch(report);

  useEffect(() => {
    dialog.current?.showModal();
    void refresh();
  }, []);

  const open = async (project: Project) => {
    await openProject(project);
    onClose();
  };

  const create = async () => {
    const project = newProject();
    await saveProject(project).catch(report);
    await open(project);
  };

  return (
    <dialog ref={dialog} onClose={onClose} className="m-auto w-96 rounded-xl p-4 shadow-xl backdrop:bg-black/30">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Projects</h2>
        <div className="flex gap-1">
          <button className="btn btn-active" onClick={() => void create()}>New design</button>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
      <ul className="max-h-80 space-y-1 overflow-y-auto">
        {projects.map((p) => (
          <li key={p.id} className="flex items-center gap-1">
            <button className={`btn flex-1 text-left ${p.id === current ? 'btn-active' : ''}`} onClick={() => void open(p)}>
              <span className="block text-sm">{p.name || 'Untitled design'}</span>
              <span className="text-slate-500">
                {p.doc.nodes.length} object(s), {new Date(p.updatedAt).toLocaleString()}
              </span>
            </button>
            <button
              className="btn"
              aria-label={`Delete ${p.name}`}
              disabled={p.id === current}
              onClick={() => {
                if (confirm(`Delete "${p.name}"? This cannot be undone.`)) {
                  void deleteProject(p.id).then(refresh).catch(report);
                }
              }}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
