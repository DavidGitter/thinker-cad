import type { ShapeNode } from '../document/types';
import { PropertySlider } from './PropertySlider';

interface Props {
  node: Extract<ShapeNode, { kind: 'gear' }>;
  set(patch: Partial<ShapeNode>): void;
  resize(size: ShapeNode['size'], patch: Partial<ShapeNode>): void;
}

export function GearOptions({ node, set, resize }: Props) {
  const [width, , thickness] = node.size;
  const module = width / (node.teeth + 2);
  const pitchDiameter = module * node.teeth;
  /** The outer diameter follows from module and teeth. */
  const sized = (m: number, teeth: number): ShapeNode['size'] => {
    const outer = Math.round(m * (teeth + 2) * 1e4) / 1e4;
    return [outer, outer, thickness];
  };

  return (
    <>
      <PropertySlider label="Teeth" min={6} max={120} live={false} value={node.teeth} onCommit={(teeth) => set({ teeth, size: sized(module, teeth) })} />
      <PropertySlider label="Module" min={0.5} max={Math.max(5, module)} step={0.25} live={false} value={module} onCommit={(m) => set({ size: sized(m, node.teeth) })} />
      <PropertySlider label="Thickness" min={0.5} max={Math.max(40, thickness)} step={0.5} live={false} value={thickness} onCommit={(t) => resize([node.size[0], node.size[1], t], {})} />
      <PropertySlider label="Bore" min={0} max={Math.max(0, Math.floor(pitchDiameter - 3.5 * module))} step={0.5} live={false} value={node.bore} onCommit={(bore) => set({ bore })} />
      <PropertySlider label="Pressure °" min={14.5} max={25} step={0.5} live={false} value={node.pressureAngle} onCommit={(pressureAngle) => set({ pressureAngle })} />
      <PropertySlider label="Helix °" min={-45} max={45} live={false} value={node.helix} onCommit={(helix) => set({ helix })} />
      <PropertySlider label="Backlash" min={0} max={0.6} step={0.05} live={false} value={node.backlash} onCommit={(backlash) => set({ backlash })} />
      <p className="text-xs text-slate-500">
        Pitch diameter {+pitchDiameter.toFixed(2)} mm. Gears mesh with the same module and pressure
        angle, their centres half the sum of both pitch diameters apart.
        {node.helix !== 0 && ' The partner needs the opposite helix angle.'}
      </p>
    </>
  );
}
