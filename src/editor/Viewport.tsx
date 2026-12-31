import { useEffect, useRef } from 'react';
import { SceneController, type View } from './SceneController';

const VIEWS: [View, string][] = [
  ['home', 'Home'],
  ['top', 'Top'],
  ['front', 'Front'],
  ['right', 'Right'],
  ['fit', 'Fit'],
];

export function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<SceneController>(null);

  useEffect(() => {
    const scene = new SceneController(host.current!);
    controller.current = scene;
    return () => scene.dispose();
  }, []);

  return (
    <main className="relative min-w-0 flex-1">
      <div ref={host} data-testid="viewport" className="absolute inset-0 overflow-hidden" />
      <div className="absolute left-3 top-3 flex flex-col gap-1">
        {VIEWS.map(([view, label]) => (
          <button key={view} className="btn bg-white shadow" onClick={() => controller.current?.setView(view)}>
            {label}
          </button>
        ))}
      </div>
    </main>
  );
}
