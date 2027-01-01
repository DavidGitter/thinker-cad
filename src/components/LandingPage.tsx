import { LogOut, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { saveProjectFile } from '../app/actions';
import { showWorkspace } from '../app/routes';
import type { Project } from '../document/types';
import { thumbnail } from '../editor/thumbnail';
import { useAuth } from '../state/authStore';
import { newProject } from '../state/documentStore';
import { signOut } from '../storage/auth';
import { deleteProject, listProjects, saveProject } from '../storage/projectDatabase';
import { flush } from '../storage/session';

function Preview({ project }: { project: Project }) {
  const [image, setImage] = useState<string>();
  const [failed, setFailed] = useState(false);
  const empty = project.doc.nodes.length === 0;

  useEffect(() => {
    if (empty) return;
    let current = true;
    thumbnail(project.id, project.updatedAt, project.doc).then(
      (url) => current && setImage(url),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [project.id, project.updatedAt]);

  if (image) {
    return <img src={image} alt={`Preview of ${project.name}`} className="size-full object-cover" />;
  }
  return (
    <span className="text-xs text-slate-400">
      {empty ? 'Empty' : failed ? 'No preview' : 'Loading preview…'}
    </span>
  );
}

function Card({ project, onRename, onDelete }: {
  project: Project;
  onRename(name: string): void;
  onDelete(): void;
}) {
  const [draft, setDraft] = useState<string>();
  const name = project.name || 'Untitled design';
  const count = project.doc.nodes.length;

  const commit = () => {
    const next = draft?.trim();
    setDraft(undefined);
    if (next && next !== project.name) onRename(next);
  };

  return (
    <li className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-sky-300 hover:shadow-md">
      <button
        aria-label={`Open ${name}`}
        className="flex aspect-[4/3] w-full cursor-pointer items-center justify-center bg-[#eef1f5]"
        onClick={() => showWorkspace(project.id)}
      >
        <Preview project={project} />
      </button>
      <div className="flex items-center gap-1 p-3">
        <div className="min-w-0 flex-1">
          {draft === undefined ? (
            <h2 className="truncate text-sm font-semibold">{name}</h2>
          ) : (
            <input
              autoFocus
              aria-label="Workspace name"
              className="input w-full"
              value={draft}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') setDraft(undefined);
              }}
            />
          )}
          <p className="text-xs text-slate-500">
            <span className="block">
              {count} object{count === 1 ? '' : 's'}
            </span>
            <span className="block truncate">{new Date(project.updatedAt).toLocaleString()}</span>
          </p>
        </div>
        <button
          className="btn p-1.5"
          title="Share: download as a JSON file"
          aria-label={`Share ${name}`}
          onClick={() => saveProjectFile(project)}
        >
          <Share2 size={15} />
        </button>
        <button className="btn p-1.5" title="Rename" aria-label={`Rename ${name}`} onClick={() => setDraft(project.name)}>
          <Pencil size={15} />
        </button>
        <button className="btn p-1.5" title="Delete" aria-label={`Delete ${name}`} onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </div>
    </li>
  );
}

export function LandingPage() {
  const [projects, setProjects] = useState<Project[]>();
  const [error, setError] = useState('');
  const { user, status } = useAuth();

  const report = (cause: Error) => setError(`Storage problem: ${cause.message}`);
  // A change made just before leaving the editor may still be waiting to be saved.
  const refresh = () =>
    flush()
      .then(listProjects)
      .then((list) => {
        setProjects(list);
        setError('');
      })
      .catch(report);

  // Also after signing in again, when the list could not be read before.
  useEffect(() => {
    if (status !== 'expired') void refresh();
  }, [status]);

  const create = async () => {
    const project = newProject();
    await saveProject(project).then(() => showWorkspace(project.id), report);
  };

  const rename = (project: Project, name: string) =>
    void saveProject({ ...project, name }).then(refresh, report);

  const remove = (project: Project) => {
    if (!confirm(`Delete "${project.name}"? This cannot be undone.`)) return;
    void deleteProject(project.id).then(refresh, report);
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-800">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <strong className="text-lg text-sky-600">Thinker CAD</strong>
        {user && (
          <div className="flex items-center gap-3 text-sm">
            <span data-testid="account">
              {user.name}
              {user.admin && <span className="ml-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-700">admin</span>}
            </span>
            <button className="btn flex items-center gap-1" onClick={() => void signOut().catch(report)}>
              <LogOut size={14} />
              Sign out
            </button>
          </div>
        )}
      </header>
      <main className="mx-auto max-w-6xl p-6">
        <div className="mb-5 flex items-center justify-between">
          <h1 className="text-xl font-semibold">Your workspaces</h1>
          <button
            className="flex cursor-pointer items-center gap-1 rounded-full bg-sky-500 px-4 py-2 text-sm font-medium text-white hover:bg-sky-600"
            onClick={() => void create()}
          >
            <Plus size={16} />
            New workspace
          </button>
        </div>
        {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
        {projects?.length === 0 && (
          <p className="text-sm text-slate-500">No workspaces yet. Create one to start modelling.</p>
        )}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-5">
          {projects?.map((project) => (
            <Card
              key={project.id}
              project={project}
              onRename={(name) => rename(project, name)}
              onDelete={() => remove(project)}
            />
          ))}
        </ul>
      </main>
    </div>
  );
}
