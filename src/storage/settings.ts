import { useEditor } from '../state/editorStore';
import { loadSettings, saveSettings } from './projectDatabase';

/** The editor preferences that are kept between visits. */
const KEYS = ['snap', 'plateWidth', 'plateDepth'] as const;

const report = (error: Error) => useEditor.getState().notify(`Settings: ${error.message}`);

export async function startSettings(): Promise<void> {
  try {
    const stored = (await loadSettings()) as Partial<Record<(typeof KEYS)[number], unknown>>;
    for (const key of KEYS) {
      const value = stored?.[key];
      if (typeof value === 'number' && value >= 0) useEditor.getState().set({ [key]: value });
    }
  } catch (error) {
    report(error as Error);
  }
  let saving = Promise.resolve();
  useEditor.subscribe((state, previous) => {
    if (KEYS.every((key) => state[key] === previous[key])) return;
    const settings = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
    saving = saving.then(() => saveSettings(settings)).catch(report);
  });
}
