import { create } from 'zustand';
import type { Segment, SketchPlane } from '../document/sketch';
import type { Vec2 } from '../document/types';

export type SketchTool = 'line' | 'move';

export const GRID_STEPS = [0.5, 1, 2, 5, 10];

/** The sketch being drawn. It is only part of the design once it has become a shape. */
interface SketchState {
  plane?: SketchPlane;
  /** The shape that was drawn on. */
  target?: string;
  tool: SketchTool;
  grid: number;
  segments: Segment[];
  /** Where the next line starts. */
  pen?: Vec2;
  /** Earlier states, for undo. */
  history: Segment[][];
  start(plane: SketchPlane, target: string, grid: number): void;
  /** Keeps the current drawing for undo, before it is changed. */
  remember(): void;
  undo(): void;
  clear(): void;
  close(): void;
  set(patch: Partial<Pick<SketchState, 'tool' | 'grid' | 'segments' | 'pen'>>): void;
}

const EMPTY = { segments: [], history: [], pen: undefined };

export const useSketch = create<SketchState>()((set) => ({
  ...EMPTY,
  tool: 'line',
  grid: 1,
  start: (plane, target, grid) => set({ ...EMPTY, plane, target, grid, tool: 'line' }),
  remember: () => set((s) => ({ history: [...s.history, s.segments] })),
  undo: () =>
    set((s) =>
      s.history.length
        ? { segments: s.history.at(-1)!, history: s.history.slice(0, -1), pen: undefined }
        : { pen: undefined },
    ),
  clear: () => set((s) => ({ segments: [], pen: undefined, history: [...s.history, s.segments] })),
  close: () => set({ ...EMPTY, plane: undefined, target: undefined }),
  set: (patch) => set(patch),
}));
