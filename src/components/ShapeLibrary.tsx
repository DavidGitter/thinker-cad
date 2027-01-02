import {
  Bolt, Box, Circle, Cog, Screw, CircleDot, Cone, Cylinder, Hexagon, Pyramid, Star, Torus, Triangle,
  PenLine, Type, createLucideIcon,
} from 'lucide-react';
import { addShape } from '../app/actions';
import { PRIMITIVES } from '../document/factory';
import { useEditor } from '../state/editorStore';
import type { PrimitiveKind } from '../document/types';
import { SHAPE_DRAG_TYPE } from '../editor/SceneController';

/** A flat half disc, drawn like the other icons. */
const HalfBall = createLucideIcon('half-ball', [
  ['path', { d: 'M2 17a10 10 0 0 1 20 0Z', key: 'half-ball' }],
]);

const ICONS = {
  box: Box,
  cylinder: Cylinder,
  sphere: Circle,
  cone: Cone,
  ring: CircleDot,
  torus: Torus,
  pyramid: Pyramid,
  triangle: Triangle,
  wedge: HalfBall,
  polygon: Hexagon,
  star: Star,
  maleThread: Screw,
  femaleThread: Bolt,
  gear: Cog,
  sketch: PenLine,
  text: Type,
};

export function ShapeLibrary() {
  return (
    <aside className="w-44 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-3">
      <h2 className="heading">Shapes</h2>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(PRIMITIVES) as PrimitiveKind[]).map((kind) => {
          const Icon = ICONS[kind];
          return (
            <button
              key={kind}
              draggable
              onDragStart={(e) => e.dataTransfer.setData(SHAPE_DRAG_TYPE, kind)}
              title={kind === 'sketch' ? 'Drag onto a flat face of a shape, then draw on it' : undefined}
              onClick={() =>
                kind === 'sketch'
                  ? useEditor.getState().notify('Drag Sketch extrusion onto a flat face of a shape.')
                  : void addShape(kind)
              }
              className="flex aspect-square cursor-grab flex-col items-center justify-center gap-1 rounded-lg border border-slate-200 text-xs hover:border-sky-400 hover:bg-sky-50"
            >
              <Icon size={30} color={PRIMITIVES[kind].color} />
              {PRIMITIVES[kind].label}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-slate-500">Click to add, or drag onto the scene.</p>
    </aside>
  );
}
