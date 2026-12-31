import * as THREE from 'three';
import { align, mirror } from '../app/actions';
import type { AlignMode } from '../document/operations';

type Axis = 0 | 1 | 2;

const AXIS_NAMES = ['X', 'Y', 'Z'];
const COLORS = ['#e5484d', '#30a46c', '#2e8fe0'];
const DOUBLE_ARROW =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>';
const ALIGN_MODES: AlignMode[] = ['min', 'center', 'max'];
const ALIGN_TITLES = [
  ['Align left', 'Align middle (X)', 'Align right'],
  ['Align front', 'Align middle (Y)', 'Align back'],
  ['Align bottom', 'Align middle (Z)', 'Align top'],
];
/** Gap between the selection and its buttons, and the closest two dots may get. */
const GAP_PX = 28;
const SPACING_PX = 28;

interface Button {
  element: HTMLButtonElement;
  mode: 'mirror' | 'align';
  axis: Axis;
  /** -1, 0 or 1: where along its axis an align dot sits. */
  side: number;
}

/** The buttons floating around the selection in mirror and align mode. */
export class AxisButtons {
  private buttons: Button[] = [];

  constructor(private host: HTMLElement) {
    for (const axis of [0, 1, 2] as Axis[]) {
      const arrow = this.add('mirror', axis, 0, `Mirror ${AXIS_NAMES[axis]}`, () => mirror(axis));
      arrow.innerHTML = DOUBLE_ARROW;
      arrow.className += ' flex size-9 items-center justify-center rounded-full border-2 bg-white shadow';
      arrow.style.borderColor = arrow.style.color = COLORS[axis];
      ALIGN_MODES.forEach((mode, i) => {
        const dot = this.add('align', axis, i - 1, ALIGN_TITLES[axis][i], () => align(axis, mode));
        dot.className += ' size-5 rounded-full border-2 border-white shadow after:absolute after:-inset-1 hover:!bg-slate-900';
        dot.style.background = COLORS[axis];
      });
    }
  }

  private add(
    mode: Button['mode'],
    axis: Axis,
    side: number,
    title: string,
    action: () => Promise<void>,
  ): HTMLButtonElement {
    const element = document.createElement('button');
    element.className = 'absolute hidden -translate-x-1/2 -translate-y-1/2 cursor-pointer';
    element.title = title;
    element.setAttribute('aria-label', title);
    element.addEventListener('click', () => void action());
    this.host.appendChild(element);
    this.buttons.push({ element, mode, axis, side });
    return element;
  }

  hide(): void {
    for (const { element } of this.buttons) element.classList.add('hidden');
  }

  /**
   * Lays the buttons out along the edges of `box` that face the camera: X along the near front or
   * back edge, Y along the near left or right edge, Z up the remaining near corner.
   */
  place(mode: Button['mode'], box: THREE.Box3, camera: THREE.PerspectiveCamera): void {
    const center = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const perPixel =
      (2 * camera.position.distanceTo(center) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
      Math.max(this.host.clientHeight, 1);
    const gap = GAP_PX * perPixel;
    const nearX = camera.position.x < center.x ? -1 : 1;
    const nearY = camera.position.y < center.y ? -1 : 1;
    const anchors = [
      new THREE.Vector3(center.x, center.y + nearY * (half.y + gap), box.min.z),
      new THREE.Vector3(center.x + nearX * (half.x + gap), center.y, box.min.z),
      new THREE.Vector3(center.x - nearX * (half.x + gap), center.y + nearY * (half.y + gap), center.z),
    ];
    const screen = (point: THREE.Vector3) => {
      const p = point.clone().project(camera);
      return {
        x: ((p.x + 1) / 2) * this.host.clientWidth,
        y: ((1 - p.y) / 2) * this.host.clientHeight,
      };
    };

    for (const button of this.buttons) {
      const { element, axis, side } = button;
      element.classList.toggle('hidden', button.mode !== mode);
      if (button.mode !== mode) continue;
      const point = anchors[axis].clone();
      const reach = Math.max(half.getComponent(axis), SPACING_PX * perPixel);
      point.setComponent(axis, point.getComponent(axis) + side * reach);
      const at = screen(point);
      element.style.left = `${at.x}px`;
      element.style.top = `${at.y}px`;
      if (mode === 'mirror') {
        // Turn the arrow to point along its axis as seen on screen.
        const ahead = screen(point.clone().setComponent(axis, point.getComponent(axis) + gap));
        element.style.rotate = `${Math.atan2(ahead.y - at.y, ahead.x - at.x)}rad`;
      }
    }
  }

  dispose(): void {
    for (const { element } of this.buttons) element.remove();
  }
}
