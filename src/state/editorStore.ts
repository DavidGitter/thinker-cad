import { create } from 'zustand';
import type { ShapeNode, Vec3 } from '../document/types';

export type Tool = 'translate' | 'rotate';
export type Mode = 'select' | 'workplane' | 'ruler' | 'mirror' | 'align' | 'sketch';

export interface Workplane {
  origin: Vec3;
  normal: Vec3;
}

/** Limits for the width and depth of the build plate in mm. */
export const PLATE = { min: 20, max: 1000 };

export const GROUND: Workplane = { origin: [0, 0, 0], normal: [0, 0, 1] };

interface EditorState {
  selection: string[];
  tool: Tool;
  mode: Mode;
  /** Grid snapping step in mm; 0 turns it off. */
  snap: number;
  /** Size of the build plate in mm, along X and Y. */
  plateWidth: number;
  plateDepth: number;
  /** The properties panel can be folded away to give the view more room. */
  propertiesHidden: boolean;
  workplane: Workplane;
  clipboard: ShapeNode[];
  message: string;
  saveState: 'saved' | 'saving' | 'error';
  select(ids: string[]): void;
  toggle(id: string): void;
  set(patch: Partial<EditorState>): void;
  notify(message: string): void;
}

export const useEditor = create<EditorState>()((set) => ({
  selection: [],
  tool: 'translate',
  mode: 'select',
  snap: 1,
  plateWidth: 200,
  plateDepth: 200,
  propertiesHidden: false,
  workplane: GROUND,
  clipboard: [],
  message: '',
  saveState: 'saved',
  select: (selection) => set({ selection }),
  toggle: (id) =>
    set((s) => ({
      selection: s.selection.includes(id)
        ? s.selection.filter((x) => x !== id)
        : [...s.selection, id],
    })),
  set: (patch) => set(patch),
  notify: (message) => set({ message }),
}));
