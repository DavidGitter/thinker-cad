import { pruneAssets } from '../document/serializer';
import type { Project } from '../document/types';
import { newProject, useDocument } from '../state/documentStore';
import { GROUND, useEditor } from '../state/editorStore';
import { listProjects, saveProject } from './projectDatabase';

const AUTOSAVE_MS = 500;
let timer: ReturnType<typeof setTimeout> | undefined;

async function save(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const { projectId, name, doc } = useDocument.getState();
  try {
    await saveProject({ id: projectId, name, doc: pruneAssets(doc), updatedAt: Date.now() });
    if (!timer) useEditor.getState().set({ saveState: 'saved' });
  } catch (error) {
    useEditor.getState().set({ saveState: 'error' });
    useEditor.getState().notify(`Could not save: ${(error as Error).message}`);
  }
}

/** Writes any pending change immediately. */
export const flush = async () => {
  if (timer) await save();
};

export async function openProject(project: Project): Promise<void> {
  await flush();
  useEditor.getState().set({ selection: [], workplane: GROUND, mode: 'select' });
  useDocument.getState().load(project);
}

/** Reopens the last project and saves every later change. */
export async function startSession(): Promise<() => void> {
  try {
    const [latest] = await listProjects();
    useDocument.getState().load(latest ?? newProject());
  } catch (error) {
    useEditor.getState().notify(`Local storage is unavailable: ${(error as Error).message}`);
  }
  const unsubscribe = useDocument.subscribe((state, previous) => {
    const switched = state.projectId !== previous.projectId;
    if (!switched && state.doc === previous.doc && state.name === previous.name) return;
    clearTimeout(timer);
    useEditor.getState().set({ saveState: 'saving' });
    timer = setTimeout(save, AUTOSAVE_MS);
  });
  const onHide = () => void flush();
  window.addEventListener('pagehide', onHide);
  return () => {
    unsubscribe();
    window.removeEventListener('pagehide', onHide);
  };
}
