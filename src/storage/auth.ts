import { useAuth, type User } from '../state/authStore';
import { usesServer } from './projectDatabase';
import { flush, retrySave } from './session';
import { startSettings } from './settings';

let settingsStarted = false;

function loadSettingsOnce(): void {
  if (settingsStarted) return;
  settingsStarted = true;
  void startSettings();
}

/** Finds out whether there are accounts, and whether someone is already signed in. */
export async function startAuth(): Promise<void> {
  useAuth.setState({ status: 'loading' });
  try {
    if (!(await usesServer())) {
      useAuth.setState({ status: 'browser' });
    } else {
      const response = await fetch('/api/session');
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      const { user, registration } = await response.json();
      useAuth.setState({ status: user ? 'signedIn' : 'signedOut', user, registration });
      if (!user) return;
    }
    loadSettingsOnce();
  } catch (error) {
    useAuth.setState({ status: 'error', error: (error as Error).message });
  }
}

async function post(path: string, body: object): Promise<Response> {
  const response = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const answer = await response.json().catch(() => undefined);
    throw new Error(answer?.error ?? `The server answered ${response.status}`);
  }
  return response;
}

export async function signIn(
  kind: 'login' | 'register',
  username: string,
  password: string,
): Promise<void> {
  const { user } = (await (await post(kind, { username, password })).json()) as { user: User };
  const previous = useAuth.getState();
  if (previous.status === 'expired' && previous.user?.id !== user.id) {
    // Nothing of the other account may stay in memory.
    location.hash = '#/';
    location.reload();
    return;
  }
  useAuth.setState({ status: 'signedIn', user });
  loadSettingsOnce();
  if (previous.status === 'expired') await retrySave();
}

export async function signOut(): Promise<void> {
  await flush();
  await post('logout', {});
  // A fresh page forgets the clipboard, previews and everything else of this account.
  location.hash = '#/';
  location.reload();
}
