import { create } from 'zustand';

export interface User {
  id: string;
  name: string;
  admin: boolean;
}

interface AuthState {
  /**
   * `browser` means there is no server and so no accounts. `expired` means the session ran out
   * while the app was open: it stays on screen behind the sign-in form.
   */
  status: 'loading' | 'browser' | 'signedOut' | 'signedIn' | 'expired' | 'error';
  user: User | null;
  registration: boolean;
  error: string;
}

export const useAuth = create<AuthState>()(() => ({
  status: 'loading',
  user: null,
  registration: false,
  error: '',
}));
