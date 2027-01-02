import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import {
  isSegment, planeMatrix, profileOf, samePoint, touches, type Segment,
} from '../document/sketch';
import { clean } from '../document/transform';
import type { Vec2 } from '../document/types';
import { useSketch } from '../state/sketchStore';

/** Half the width of the drawing grid around the middle of the face (mm). */
const GRID_HALF = 100;
const INK = '#0b6bcb';
const CLOSED = '#1f9d55';

interface Stroke {
  /** Pixels where the press began; a freehand line starts once the pointer has left them. */
  x: number;
  y: number;
  from: Vec2;
  /** The points drawn so far by dragging. */
  path?: Vec2[];
  /** The point being dragged with the move tool. */
  held?: Vec2;
}

/** Draws the sketch in the scene and turns the pointer into its lines. */
export class SketchPad {
  readonly object = new THREE.Group();
  private grid = new THREE.Group();
  private ink = new THREE.Group();
  private gridKey = '';
  private hover?: Vec2;
  private stroke?: Stroke;

  constructor() {
    this.object.add(this.grid, this.ink);
    this.object.visible = false;
  }

  /** Brings the picture up to date with the sketch. */
  sync(): void {
    const { plane, grid } = useSketch.getState();
    this.object.visible = !!plane;
    if (!plane) {
      this.stroke = this.hover = undefined;
      return;
    }
    planeMatrix(plane).decompose(this.object.position, this.object.quaternion, this.object.scale);
    const key = String(grid);
    if (key !== this.gridKey) {
      this.gridKey = key;
      this.buildGrid(grid);
    }
    this.paint();
  }

  private buildGrid(step: number): void {
    clear(this.grid);
    const lines = (step: number, color: string, opacity: number) => {
      const points: number[] = [];
      for (let i = -Math.floor(GRID_HALF / step); i * step <= GRID_HALF; i++) {
        points.push(i * step, -GRID_HALF, 0, i * step, GRID_HALF, 0, -GRID_HALF, i * step, 0, GRID_HALF, i * step, 0);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const material = new THREE.LineBasicMaterial({ color, opacity, transparent: true, depthTest: false });
      const object = new THREE.LineSegments(geometry, material);
      object.renderOrder = 5;
      this.grid.add(object);
    };
    lines(step, '#7f93ad', 0.3);
    lines(step * (step < 2 ? 10 : 5), '#5b7699', 0.55);
  }

  private paint(): void {
    clear(this.ink);
    const { segments, pen, tool } = useSketch.getState();
    const draw = (list: Segment[], color: string, linewidth: number, opacity = 1) => {
      if (!list.length) return;
      const geometry = new LineSegmentsGeometry().setPositions(list.flatMap(([a, b]) => [...a, 0, ...b, 0]));
      const material = new LineMaterial({ color, linewidth, opacity, transparent: true, depthTest: false });
      const object = new LineSegments2(geometry, material);
      object.renderOrder = 10;
      this.ink.add(object);
    };
    const dots = (points: Vec2[], color: string, size: number) => {
      const geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
      const material = new THREE.PointsMaterial({
        color, size: size * window.devicePixelRatio, sizeAttenuation: false, depthTest: false, transparent: true,
      });
      const object = new THREE.Points(geometry, material);
      object.renderOrder = 11;
      this.ink.add(object);
    };
    draw(segments, profileOf(segments).problem ? INK : CLOSED, 3);
    // Points are shown where they matter: to be moved, or where a line is still open.
    const ends = segments.flat();
    const loose = ends.filter((p) => ends.filter((q) => samePoint(p, q)).length === 1);
    dots(tool === 'move' ? ends : loose, INK, 7);
    if (tool === 'line' && this.hover) {
      if (pen) draw([[pen, this.hover]], INK, 2, 0.5);
      dots([this.hover], '#f5a300', 9);
    }
    if (pen) dots([pen], '#f5a300', 9);
  }

  /** The grid point nearest to where the pointer's ray meets the plane. */
  private point(ray: THREE.Ray): Vec2 | undefined {
    const { plane, grid } = useSketch.getState();
    if (!plane) return;
    const matrix = planeMatrix(plane);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(matrix);
    const surface = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(...plane.origin));
    const hit = ray.intersectPlane(surface, new THREE.Vector3());
    if (!hit) return;
    const { x, y } = hit.applyMatrix4(matrix.invert());
    return [clean(Math.round(x / grid) * grid), clean(Math.round(y / grid) * grid)];
  }

  press(ray: THREE.Ray, x: number, y: number): void {
    const from = this.point(ray);
    if (!from) return;
    const { tool, segments, remember } = useSketch.getState();
    this.stroke = { x, y, from };
    if (tool === 'move' && touches(segments, from)) {
      remember();
      this.stroke.held = from;
    }
  }

  move(ray: THREE.Ray, x: number, y: number): void {
    const at = this.point(ray);
    if (!at) return;
    this.hover = at;
    const stroke = this.stroke;
    const { tool, segments, set, remember } = useSketch.getState();
    if (stroke?.held) {
      const moved = (p: Vec2) => (samePoint(p, stroke.held!) ? at : p);
      stroke.held = at;
      set({ segments: segments.map(([a, b]) => [moved(a), moved(b)] as Segment) });
    } else if (stroke && tool === 'line' && (stroke.path || Math.hypot(x - stroke.x, y - stroke.y) > 6)) {
      if (!stroke.path) {
        remember();
        stroke.path = [stroke.from];
        set({ pen: stroke.from });
      }
      this.extend(stroke.path, at);
    }
    this.paint();
  }

  /** Adds a grid point to a line drawn freehand. Going straight back takes the last piece away. */
  private extend(path: Vec2[], at: Vec2): void {
    const last = path.at(-1)!;
    if (samePoint(last, at)) return;
    const { segments, set } = useSketch.getState();
    const before = path.at(-2);
    if (before && samePoint(before, at)) {
      path.pop();
      set({ segments: segments.filter((s) => !isSegment(s, before, last)), pen: before });
      return;
    }
    path.push(at);
    const isNew = !segments.some((s) => isSegment(s, last, at));
    set({ segments: isNew ? [...segments, [last, at]] : segments, pen: at });
  }

  release(ray: THREE.Ray): void {
    const stroke = this.stroke;
    this.stroke = undefined;
    if (!stroke || stroke.held) return this.paint();
    const { tool, grid, pen, segments, set, remember } = useSketch.getState();
    const at = this.point(ray) ?? stroke.from;
    if (stroke.path) {
      const [start, end] = [stroke.path[0], stroke.path.at(-1)!];
      // A freehand line that comes back close to its start is meant to be closed.
      const gap = Math.hypot(end[0] - start[0], end[1] - start[1]);
      if (stroke.path.length > 3 && gap <= grid * 2.5) {
        const isClosed = samePoint(start, end) || segments.some((s) => isSegment(s, start, end));
        set({ segments: isClosed ? segments : [...segments, [end, start]], pen: undefined });
      }
    } else if (tool === 'line') {
      if (!pen) set({ pen: at });
      else if (samePoint(pen, at)) set({ pen: undefined });
      else if (!segments.some((s) => isSegment(s, pen, at))) {
        remember();
        // Joining a line that is there already ends this one.
        set({ segments: [...segments, [pen, at]], pen: touches(segments, at) ? undefined : at });
      }
    }
    this.paint();
  }

  dispose(): void {
    clear(this.grid);
    clear(this.ink);
  }
}

function clear(group: THREE.Group): void {
  for (const child of [...group.children] as THREE.LineSegments[]) {
    child.geometry.dispose();
    (child.material as THREE.Material).dispose();
    group.remove(child);
  }
}
