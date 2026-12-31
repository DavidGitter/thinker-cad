import { useSyncExternalStore } from 'react';

/** Hash routes, so the built files work from any static host without server rewrites. */
export const showWorkspaces = () => {
  location.hash = '#/';
};

export const showWorkspace = (id: string) => {
  location.hash = `#/workspace/${id}`;
};

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The id of the workspace in the address bar, or null on the landing page. */
export function useWorkspaceId(): string | null {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return /^#\/workspace\/(.+)$/.exec(hash)?.[1] ?? null;
}
