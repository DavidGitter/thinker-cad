import { useEffect, useState } from 'react';
import { Inspector } from '../components/Inspector';
import { ShapeLibrary } from '../components/ShapeLibrary';
import { StatusBar } from '../components/StatusBar';
import { Toolbar } from '../components/Toolbar';
import { Viewport } from '../editor/Viewport';
import { loadProject } from '../storage/session';
import { showWorkspaces } from './routes';
import { handleKey } from './shortcuts';

export function Editor({ id }: { id: string }) {
  const [loaded, setLoaded] = useState(false);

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
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <ShapeLibrary />
        <Viewport />
        <Inspector />
      </div>
      <StatusBar />
    </div>
  );
}
