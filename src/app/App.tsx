import { useEffect, useState } from 'react';
import { Inspector } from '../components/Inspector';
import { ProjectsDialog } from '../components/ProjectsDialog';
import { ShapeLibrary } from '../components/ShapeLibrary';
import { StatusBar } from '../components/StatusBar';
import { Toolbar } from '../components/Toolbar';
import { Viewport } from '../editor/Viewport';
import { handleKey } from './shortcuts';

export function App() {
  const [showProjects, setShowProjects] = useState(false);

  useEffect(() => {
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-800">
      <Toolbar onShowProjects={() => setShowProjects(true)} />
      <div className="flex min-h-0 flex-1">
        <ShapeLibrary />
        <Viewport />
        <Inspector />
      </div>
      <StatusBar />
      {showProjects && <ProjectsDialog onClose={() => setShowProjects(false)} />}
    </div>
  );
}
