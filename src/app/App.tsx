import { LandingPage } from '../components/LandingPage';
import { Editor } from './Editor';
import { useWorkspaceId } from './routes';

export function App() {
  const id = useWorkspaceId();
  return id ? <Editor key={id} id={id} /> : <LandingPage />;
}
