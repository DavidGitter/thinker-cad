import { useState } from 'react';

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Apply while the slider moves; turn off where recomputing the shape is slow. */
  live?: boolean;
  onCommit(value: number): void;
}

/** A slider with the number beside it, which can also be typed. */
export function PropertySlider({ label, value, min, max, step = 1, live = true, onCommit }: Props) {
  const [sliding, setSliding] = useState<number>();
  const [typed, setTyped] = useState<string>();
  const shown = Math.round((sliding ?? value) * 100) / 100;

  const commit = (next: number) => {
    const clamped = Math.min(max, Math.max(min, step >= 1 ? Math.round(next) : next));
    if (clamped !== value) onCommit(clamped);
  };
  const release = () => {
    if (sliding !== undefined) commit(sliding);
    setSliding(undefined);
  };
  const submit = () => {
    const parsed = Number(typed?.trim().replace(',', '.'));
    if (typed?.trim() && Number.isFinite(parsed)) commit(parsed);
    setTyped(undefined);
  };

  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-16 shrink-0 text-slate-500">{label}</span>
      <input
        type="range"
        aria-label={`${label} slider`}
        className="min-w-0 flex-1 cursor-pointer accent-sky-700"
        min={min}
        max={max}
        step={step}
        value={shown}
        onChange={(e) => {
          const next = Number(e.target.value);
          setSliding(next);
          if (live) commit(next);
        }}
        onPointerUp={release}
        onKeyUp={release}
        onBlur={release}
      />
      <input
        aria-label={label}
        className="input w-14"
        inputMode="decimal"
        value={typed ?? shown}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={submit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') setTyped(undefined);
        }}
      />
    </div>
  );
}
