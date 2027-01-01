import * as THREE from 'three';
import { clean } from '../document/transform';

export type Axis = 0 | 1 | 2;

/** A circle of one axis: its step in degrees is 45 on the ring itself, 1 on the precision ring. */
export interface Circled {
  axis: Axis;
  step: number;
}

/** The ring under the pointer. */
export interface RingHit extends Circled {
  point: THREE.Vector3;
}

const NAMES = ['X', 'Y', 'Z'];
const COLORS = ['#e5484d', '#2f9e5b', '#2f6fe0'];
/** Radius on screen in pixels, step in degrees, spacing of the tick marks in degrees. */
const CIRCLES = [
  { radius: 75, step: 45, tick: 45 },
  { radius: 105, step: 1, tick: 5 },
];
export const RING_RADIUS = CIRCLES[0].radius;

/** Dragging further from the centre than halfway to the precision ring turns by single degrees. */
export const stepAt = (pixels: number) =>
  CIRCLES[pixels > (CIRCLES[0].radius + CIRCLES[1].radius) / 2 ? 1 : 0].step;

const unit = (axis: number) => new THREE.Vector3().setComponent(axis % 3, 1);

/** Into (-180, 180]. */
export const wrapDegrees = (degrees: number) => clean(degrees - 360 * Math.ceil((degrees - 180) / 360));

/**
 * How far a shape is turned about a world axis: the direction one of its own axes points in, seen
 * along that axis. Turning about the axis changes this by exactly the angle turned, and a shape
 * turned about one axis only reads the same as its rotation value.
 */
export function angleAbout(axis: Axis, quaternion: THREE.Quaternion): number {
  const seen = (own: number) => {
    const direction = unit(own).applyQuaternion(quaternion);
    const x = direction.getComponent((axis + 1) % 3);
    const y = direction.getComponent((axis + 2) % 3);
    return { length: Math.hypot(x, y), angle: THREE.MathUtils.radToDeg(Math.atan2(y, x)) };
  };
  const first = seen(axis + 1);
  // Nearly parallel to the axis it shows no direction, so the next one stands in for it.
  return wrapDegrees(first.length > 0.5 ? first.angle : seen(axis + 2).angle - 90);
}

interface Circle extends Circled {
  radius: number;
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  target: THREE.Mesh;
  handle: THREE.Mesh;
}

/**
 * A ring per axis to drag, and a box to type the angle into. While a ring is being dragged, a
 * precision ring appears around it.
 */
export class RotationRings {
  private group = new THREE.Group();
  private circles: Circle[] = [];
  private fields: { label: HTMLLabelElement; input: HTMLInputElement }[] = [];

  constructor(
    private host: HTMLElement,
    scene: THREE.Scene,
    onType: (axis: Axis, degrees: number) => void,
  ) {
    const material = (color: string, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false });
    const draw = (geometry: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.renderOrder = 10;
      parent.add(mesh);
      return mesh;
    };

    for (const axis of [0, 1, 2] as Axis[]) {
      // Drawn in its own XY plane, then turned so that X and Y become the two following axes.
      const plane = new THREE.Group();
      plane.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(unit(axis + 1), unit(axis + 2), unit(axis)),
      );
      this.group.add(plane);
      for (const { radius, step, tick } of CIRCLES) {
        const group = new THREE.Group();
        plane.add(group);
        const ring = material(COLORS[axis], 0.7);
        draw(new THREE.TorusGeometry(radius, 1.4, 6, 128), ring, group);
        const mark = new THREE.SphereGeometry(step > 1 ? 3.2 : 2.6, 8, 6);
        for (let degrees = 0; degrees < 360; degrees += tick) {
          const at = THREE.MathUtils.degToRad(degrees);
          draw(mark, ring, group).position.set(radius * Math.cos(at), radius * Math.sin(at), 0);
        }
        // Wider than what is drawn, so that it is easy to grab.
        const target = draw(
          new THREE.TorusGeometry(radius, 8, 6, 96),
          new THREE.MeshBasicMaterial({ visible: false }),
          group,
        );
        const handle = draw(new THREE.SphereGeometry(7, 16, 12), material(COLORS[axis], 1), group);
        this.circles.push({ axis, step, radius, group, material: ring, target, handle });
      }

      const label = document.createElement('label');
      label.className =
        'absolute hidden -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border-2 bg-white/95 py-0.5 pl-2 pr-1.5 text-xs font-semibold shadow';
      label.style.borderColor = label.style.color = COLORS[axis];
      const input = document.createElement('input');
      input.className = 'w-11 bg-transparent text-right font-normal text-slate-800 outline-none';
      input.inputMode = 'decimal';
      input.setAttribute('aria-label', `Rotate ${NAMES[axis]}`);
      label.append(NAMES[axis], input, '°');

      const commit = () => {
        const text = input.value.trim().replace(',', '.');
        const typed = Number(text);
        if (input.value === input.dataset.shown || !text || !Number.isFinite(typed)) return;
        input.dataset.shown = input.value;
        onType(axis, typed);
      };
      input.addEventListener('focus', () => input.select());
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') input.value = input.dataset.shown ?? '';
        if (event.key === 'Enter' || event.key === 'Escape') input.blur();
        event.stopPropagation();
      });
      host.appendChild(label);
      this.fields.push({ label, input });
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  hide(): void {
    this.group.visible = false;
    for (const { label } of this.fields) {
      label.classList.add('hidden');
      label.classList.remove('flex');
    }
  }

  /** World length of one pixel at the rings' centre. */
  get pixel(): number {
    return this.group.scale.x;
  }

  /**
   * Lays the rings around `centre` at a constant size on screen, showing `angles`. While one is
   * `dragged`, only its axis is shown, with both rings and the one in use lit up.
   */
  place(
    centre: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
    angles: number[],
    dragged?: Circled,
  ): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    const perPixel =
      (2 * camera.position.distanceTo(centre) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
      Math.max(height, 1);
    this.group.visible = true;
    this.group.position.copy(centre);
    this.group.scale.setScalar(perPixel);

    if (dragged) this.highlight(dragged);
    for (const { axis, step, radius, group, handle } of this.circles) {
      group.visible = dragged ? axis === dragged.axis : step > 1;
      handle.visible = !dragged || step === dragged.step;
      const at = THREE.MathUtils.degToRad(angles[axis]);
      handle.position.set(radius * Math.cos(at), radius * Math.sin(at), 0);
    }

    // Each box sits outside its ring, between the two other axes, on the camera's side.
    const near = camera.position.clone().sub(centre).toArray().map((v) => (v < 0 ? -1 : 1));
    this.fields.forEach(({ label, input }, axis) => {
      const out = new THREE.Vector3();
      for (const other of [(axis + 1) % 3, (axis + 2) % 3]) {
        out.setComponent(other, other === 2 ? 1 : near[other]);
      }
      const reach = (CIRCLES[1].radius + 30) * perPixel;
      const p = out.setLength(reach).add(centre).project(camera);
      label.classList.remove('hidden');
      label.classList.add('flex');
      const x = Math.min(Math.max(((p.x + 1) / 2) * width, 45), width - 45);
      const y = Math.min(Math.max(((1 - p.y) / 2) * height, 16), height - 16);
      label.style.left = `${x}px`;
      label.style.top = `${y}px`;
      if (document.activeElement !== input) {
        input.value = input.dataset.shown = String(+angles[axis].toFixed(2));
      }
    });
  }

  /** Handles win over rings; of several rings, the one seen most face on. */
  pick(raycaster: THREE.Raycaster): RingHit | undefined {
    if (!this.group.visible) return;
    this.group.updateMatrixWorld();
    let best: RingHit | undefined;
    let bestScore = 0;
    for (const { axis, step, target, handle } of this.circles) {
      // The precision ring is only reached by dragging outwards.
      if (step === 1) continue;
      const onHandle = raycaster.intersectObject(handle, false)[0];
      const hit = onHandle ?? raycaster.intersectObject(target, false)[0];
      if (!hit) continue;
      const score = Math.abs(raycaster.ray.direction.getComponent(axis)) + (onHandle ? 2 : 0) + 0.001;
      if (score > bestScore) {
        best = { axis, step, point: hit.point };
        bestScore = score;
      }
    }
    return best;
  }

  highlight(hit?: Circled): void {
    for (const { axis, step, material } of this.circles) {
      const active = hit?.axis === axis && hit.step === step;
      material.opacity = active ? 1 : 0.7;
      material.color.set(active ? '#f5a300' : COLORS[axis]);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    });
    for (const { label } of this.fields) label.remove();
  }
}
