import { useEffect, useRef } from 'react';
import { LandingPage } from '../components/LandingPage';
import { LoginForm } from '../components/LoginForm';
import { useAuth } from '../state/authStore';
import { startAuth } from '../storage/auth';
import { Editor } from './Editor';
import { useWorkspaceId } from './routes';

/** A modal dialog, so that keys and clicks cannot reach the app behind it. */
function SignInAgain() {
  const dialog = useRef<HTMLDialogElement>(null);
  const show = () => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  };
  useEffect(show, []);
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => e.preventDefault()}
      onClose={show}
      className="m-auto bg-transparent backdrop:bg-black/40"
    >
      <LoginForm title="Your session ended. Sign in again." />
    </dialog>
  );
}

const Centered = ({ children }: { children: React.ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-50 text-slate-800">
    {children}
  </div>
);

export function App() {
  const id = useWorkspaceId();
  const { status, error } = useAuth();

  if (status === 'loading') return null;
  if (status === 'error') {
    return (
      <Centered>
        <p role="alert" className="text-sm">Cannot reach the server: {error}</p>
        <button className="btn" onClick={() => void startAuth()}>Try again</button>
      </Centered>
    );
  }
  if (status === 'signedOut') {
    return (
      <Centered>
        <LoginForm />
      </Centered>
    );
  }
  return (
    <>
      {id ? <Editor key={id} id={id} /> : <LandingPage />}
      {status === 'expired' && <SignInAgain />}
    </>
  );
}
