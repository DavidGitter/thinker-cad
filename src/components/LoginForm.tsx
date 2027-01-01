import { useState, type FormEvent } from 'react';
import { useAuth } from '../state/authStore';
import { signIn } from '../storage/auth';

export function LoginForm({ title }: { title?: string }) {
  const registration = useAuth((s) => s.registration);
  const [registering, setRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (registering && password !== repeated) return setError('The passwords do not match');
    setBusy(true);
    setError('');
    try {
      await signIn(registering ? 'register' : 'login', username, password);
    } catch (cause) {
      setError((cause as Error).message);
    }
    setBusy(false);
  };

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    autoComplete: string,
    type = 'password',
  ) => (
    <label className="block text-xs text-slate-500">
      {label}
      <input
        className="input mt-1 w-full py-2 text-sm text-slate-800"
        type={type}
        autoComplete={autoComplete}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );

  return (
    <form onSubmit={submit} className="w-72 space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <strong className="text-lg text-sky-600">Thinker CAD</strong>
        <h1 className="text-sm font-semibold">{title ?? (registering ? 'Create an account' : 'Sign in')}</h1>
      </div>
      {field('Username', username, setUsername, 'username', 'text')}
      {field('Password', password, setPassword, registering ? 'new-password' : 'current-password')}
      {registering && field('Repeat password', repeated, setRepeated, 'new-password')}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <button
        className="w-full cursor-pointer rounded-full bg-sky-500 py-2 text-sm font-medium text-white hover:bg-sky-600 disabled:opacity-50"
        disabled={busy}
      >
        {registering ? 'Register' : 'Sign in'}
      </button>
      {registration && (
        <button
          type="button"
          className="w-full cursor-pointer text-xs text-sky-700 hover:underline"
          onClick={() => {
            setRegistering(!registering);
            setError('');
          }}
        >
          {registering ? 'I already have an account' : 'Create an account'}
        </button>
      )}
    </form>
  );
}
