import { useEffect, useState } from 'react';
import { Inspector } from '../components/Inspector';
import { ShapeLibrary } from '../components/ShapeLibrary';
import { StatusBar } from '../components/StatusBar';
import { Toolbar } from '../components/Toolbar';
import { Viewport } from '../editor/Viewport';
import { useEditor } from '../state/editorStore';
import { loadProject } from '../storage/session';
import { showWorkspaces } from './routes';
import { handleKey } from './shortcuts';

export function Editor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState(false);
  const sketching = useEditor((s) => s.mode === 'sketch');

  useEffect(() => {
    let current = true;
    loadProject(id).then(
      (found) => {
        if (!current) return;
        if (found) setLoaded(true);
        else showWorkspaces();
      },
      // The landing page reports why storage cannot be read.
      () => current && showWorkspaces(),
    );
    return () => {
      current = false;
    };
  }, [id]);

  useEffect(() => {
    if (!loaded) return;
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [loaded]);

  // Nothing is shown until the design has loaded, so nothing can be edited and then overwritten.
  if (!loaded) return null;

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-800">
      {/* While drawing, only the sketch can be worked on. */}
      <div inert={sketching} className={sketching ? 'opacity-50' : ''}>
        <Toolbar />
      </div>
      <div className="flex min-h-0 flex-1">
        <div inert={sketching} className={`flex ${sketching ? 'opacity-50' : ''}`}>
          <ShapeLibrary />
        </div>
        <Viewport />
        <Inspector />
      </div>
      <StatusBar />
    </div>
  );
}
