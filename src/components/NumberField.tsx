import { useState } from 'react';

interface Props {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** Only as wide as its parts, for use in a row. */
  compact?: boolean;
  onCommit(value: number): void;
}

/** Commits on Enter or blur so half-typed numbers never reach the model. */
export function NumberField({ label, value, min = -Infinity, max = Infinity, step = 1, compact, onCommit }: Props) {
  const [draft, setDraft] = useState<string>();

  const commit = () => {
    if (draft === undefined) return;
    const parsed = Number(draft.replace(',', '.'));
    setDraft(undefined);
    if (draft.trim() && Number.isFinite(parsed)) {
      const clamped = Math.min(max, Math.max(min, parsed));
      if (clamped !== value) onCommit(clamped);
    }
  };

  return (
    <label className={`flex items-center text-xs ${compact ? 'gap-1' : 'gap-2'}`}>
      <span className={compact ? '' : 'w-12 shrink-0 text-slate-500'}>{label}</span>
      <input
        className={`input ${compact ? 'w-16' : 'w-full min-w-0'}`}
        type="number"
        step={step}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(undefined);
        }}
      />
    </label>
  );
}
