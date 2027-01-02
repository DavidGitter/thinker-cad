import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { addShape } from '../app/actions';
import { cancelSketch, startSketch } from '../app/sketching';
import { useSketch } from '../state/sketchStore';
import { SketchPad } from './SketchPad';
import { hasFreeformEdges } from '../document/bevel';
import {
  BACKGROUND, createGeometry, createLights, createMaterial, styleMaterial,
} from './appearance';
import { AxisButtons } from './AxisButtons';
import {
  angleAbout, RING_RADIUS, RotationRings, stepAt, wrapDegrees, type Axis, type RingHit,
} from './RotationRings';
import { ValueEditor, type Field } from './ValueEditor';
import { boundsOf, clean, toQuaternion, toRotation } from '../document/transform';
import type { PrimitiveKind, ShapeNode, Vec3 } from '../document/types';
import { getMesh, shapeKey } from '../geometry/client';
import { mapNodes, useDocument } from '../state/documentStore';
import { GROUND, useEditor } from '../state/editorStore';

export const SHAPE_DRAG_TYPE = 'application/x-thinker-shape';

const DRAG_THRESHOLD_PX = 4;
const Z = new THREE.Vector3(0, 0, 1);

interface Entry {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  edges: THREE.LineSegments;
  key: string;
}

interface Start {
  id: string;
  node: ShapeNode;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/** Several shapes being turned together about one point. */
interface Turn {
  axis: Axis;
  centre: THREE.Vector3;
  starts: Start[];
}

type Gesture =
  | { kind: 'click'; x: number; y: number }
  /** Drawing in a sketch. */
  | { kind: 'draw' }
  | {
      kind: 'rotate';
      x: number;
      y: number;
      moved: boolean;
      turn: Turn;
      step: number;
      /** The angle shown when the drag began, and how far it has got since (degrees). */
      from: number;
      degrees: number;
      /** Where the pointer last was on the ring; unused if the ring is seen edge on. */
      angle?: number;
      /** For a ring seen edge on: degrees per pixel along the screen. */
      slope: THREE.Vector2;
    }
  /** Shift held: a drag draws a selection rectangle, a mere click toggles the shape under it. */
  | { kind: 'box'; x: number; y: number; id?: string; moved: boolean }
  | {
      kind: 'resize';
      x: number;
      y: number;
      moved: boolean;
      knob: Knob;
      start: Start;
      plane: THREE.Plane;
      from: THREE.Vector3;
      size: Vec3;
      position: Vec3;
    }
  | {
      kind: 'move';
      x: number;
      y: number;
      plane: THREE.Plane;
      from: THREE.Vector3;
      starts: Start[];
      moved: boolean;
    };

/** The direction, in the world, of the side of a shape that currently counts as its height. */
function upOf(quaternion: THREE.Quaternion): THREE.Vector3 {
  const { up, direction } = frameOf(quaternion);
  return new THREE.Vector3().setComponent(up, direction).applyQuaternion(quaternion);
}

/** Highest point of a shape's (rotated) bounding box. */
function topOf({ node, quaternion }: Start): number {
  const reach = node.size.reduce((sum, size, axis) => {
    const direction = new THREE.Vector3().setComponent(axis, 1).applyQuaternion(quaternion);
    return sum + (Math.abs(direction.z) * size) / 2;
  }, 0);
  return node.position[2] + reach;
}

interface Knob {
  element: HTMLDivElement;
  /**
   * Where it sits as seen in the world: two level directions and up. 0 means that direction is
   * not resized. `localSign` maps this onto the sides of a turned shape.
   */
  sign: Vec3;
}

interface Frame {
  /** The shape's axis that is closest to vertical, and whether it points up (1) or down (-1). */
  up: number;
  direction: 1 | -1;
  /** The two other axes. */
  level: [number, number];
}

/** Which way round a turned shape is currently standing. */
function frameOf(quaternion: THREE.Quaternion): Frame {
  const rise = (axis: number) =>
    new THREE.Vector3().setComponent(axis, 1).applyQuaternion(quaternion).z;
  // At a tie, as at 45°, the shape's own height wins.
  const up = [2, 0, 1].reduce((best, axis) =>
    Math.abs(rise(axis)) > Math.abs(rise(best)) + 1e-6 ? axis : best,
  );
  const level = [0, 1, 2].filter((axis) => axis !== up) as [number, number];
  return { up, direction: rise(up) < 0 ? -1 : 1, level };
}

/** A position given as (level, level, up), in the shape's own axes. */
function toLocal([a, b, c]: Vec3, { up, direction, level }: Frame): Vec3 {
  const local: Vec3 = [0, 0, 0];
  local[level[0]] = a;
  local[level[1]] = b;
  local[up] = c * direction;
  return local;
}

/** Corners and edge midpoints of the underside resize width and depth; the top one, height. */
const KNOB_SIGNS: Vec3[] = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [0, -1, -1], [1, 0, -1], [0, 1, -1], [-1, 0, -1],
  [0, 0, 1],
];

/** How far the move arrows float above the shape, clear of the height knob. */
const GIZMO_LIFT_PX = 30;

/**
 * Where the centre goes when a shape is resized from one side: the opposite side stays put.
 * An axis whose size is unchanged does not move.
 */
function anchored(
  node: ShapeNode,
  position: THREE.Vector3,
  quaternion: THREE.Quaternion,
  sign: Vec3,
  size: Vec3,
): Vec3 {
  const shift = new THREE.Vector3(
    ...(size.map((s, i) => (sign[i] * (s - node.size[i])) / 2) as Vec3),
  ).applyQuaternion(quaternion);
  return position.clone().add(shift).toArray().map(clean) as Vec3;
}

export type View = 'home' | 'top' | 'front' | 'right' | 'fit';

export class SceneController {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private pivot = new THREE.Object3D();
  private grid = new THREE.Group();
  /** What the grid was last built for. */
  private gridKey = '';
  private ruler = new THREE.Group();
  private rulerPoints: THREE.Vector3[] = [];
  private rulerLabel = document.createElement('div');
  private entries = new Map<string, Entry>();
  private raycaster = new THREE.Raycaster();
  private gesture?: Gesture;
  private knobs: Knob[] = [];
  /** Width, depth and height written along the edges of the selected shape. */
  private dimensions = [0, 1, 2].map(() => document.createElement('button'));
  private axisButtons: AxisButtons;
  private rings: RotationRings;
  private sketch = new SketchPad();
  /** The plane of the sketch the camera was last turned to. */
  private facing?: object;
  private valueEditor: ValueEditor;
  /** How far a ring has been dragged, in degrees. */
  private swept = 0;
  private selectionBox = document.createElement('div');
  /** What the value editor was opened for; it is dropped if any of this changes. */
  private editing = '';
  private editedDoc?: object;
  private gizmoStarts: Start[] = [];
  private pivotStart = new THREE.Object3D();
  private cleanup: (() => void)[] = [];

  constructor(private host: HTMLElement) {
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setClearColor(BACKGROUND);
    host.appendChild(this.renderer.domElement);
    this.rulerLabel.className =
      'pointer-events-none absolute hidden -translate-x-1/2 -translate-y-full whitespace-pre rounded bg-slate-900/90 px-2 py-1 text-xs text-white';
    host.appendChild(this.rulerLabel);

    this.selectionBox.className =
      'pointer-events-none absolute hidden border border-sky-500 bg-sky-300/20';
    this.selectionBox.dataset.testid = 'selection-box';
    host.appendChild(this.selectionBox);

    this.buildKnobs();
    this.axisButtons = new AxisButtons(host);
    this.valueEditor = new ValueEditor(host);

    this.camera.up.copy(Z);
    this.scene.add(...createLights());

    this.scene.add(this.grid, this.ruler, this.pivot, this.sketch.object);
    this.rings = new RotationRings(host, this.scene, (axis, degrees) => this.typeAngle(axis, degrees));

    // Registered before the controls so it can claim presses on shapes first.
    this.listen(this.renderer.domElement, 'pointerdown', this.onPointerDown);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.ROTATE,
    };

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.size = 0.75;
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('mouseDown', this.onGizmoStart);
    this.gizmo.addEventListener('objectChange', this.onGizmoChange);
    this.gizmo.addEventListener('mouseUp', this.onGizmoEnd);

    this.listen(window, 'pointermove', this.onPointerMove);
    this.listen(window, 'pointerup', this.onPointerUp);
    this.listen(window, 'pointercancel', this.cancelGesture);
    this.listen(host, 'dragover', (e: DragEvent) => {
      if (e.dataTransfer?.types.includes(SHAPE_DRAG_TYPE)) e.preventDefault();
    });
    this.listen(host, 'drop', this.onDrop);

    const resize = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = host;
      this.renderer.setSize(clientWidth, clientHeight);
      this.camera.aspect = clientWidth / Math.max(clientHeight, 1);
      this.camera.updateProjectionMatrix();
    });
    resize.observe(host);

    this.cleanup.push(
      () => resize.disconnect(),
      useDocument.subscribe(() => this.sync()),
      useEditor.subscribe(() => this.sync()),
      useSketch.subscribe(() => this.sketch.sync()),
    );

    this.setView('home');
    this.sync();
    this.renderer.setAnimationLoop(() => {
      this.liftGizmo();
      this.renderer.render(this.scene, this.camera);
      this.placeRulerLabel();
      this.placeKnobs();
      this.placeDimensions();
      this.placeAxisButtons();
      this.placeRings();
    });
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.cleanup.forEach((f) => f());
    for (const id of [...this.entries.keys()]) this.remove(id);
    this.gizmo.dispose();
    this.orbit.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.rulerLabel.remove();
    this.dimensions.forEach((label) => label.remove());
    this.axisButtons.dispose();
    this.rings.dispose();
    this.sketch.dispose();
    // An unfinished drawing does not follow to another workspace.
    cancelSketch();
    this.selectionBox.remove();
    this.valueEditor.close();
    this.knobs.forEach((k) => k.element.remove());
  }

  setView(view: View): void {
    const directions: Record<Exclude<View, 'fit'>, [number, number, number]> = {
      home: [0.55, -0.75, 0.6],
      top: [0, -0.001, 1],
      front: [0, -1, 0],
      right: [1, 0, 0],
    };
    const box = new THREE.Box3();
    for (const { mesh } of this.entries.values()) box.expandByObject(mesh);
    const center = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    const radius = box.isEmpty() ? 60 : Math.max(box.getSize(new THREE.Vector3()).length() / 2, 50);
    const direction =
      view === 'fit'
        ? this.camera.position.clone().sub(this.orbit.target)
        : new THREE.Vector3(...directions[view]);
    const { plateWidth, plateDepth } = useEditor.getState();
    // Home shows the whole plate.
    const distance = view === 'home' ? 1.3 * Math.max(plateWidth, plateDepth) : radius * 3.2;
    const target = view === 'home' ? new THREE.Vector3() : center;
    this.orbit.target.copy(target);
    this.camera.position.copy(target).addScaledVector(direction.normalize(), distance);
    this.orbit.update();
  }

  /** Looks straight at a face, from far enough to have room for drawing. */
  private face(origin: Vec3, normal: Vec3): void {
    const direction = new THREE.Vector3(...normal).normalize();
    // Looking exactly along the up axis leaves the camera's turn undefined.
    if (Math.abs(direction.z) > 0.999) direction.y -= 0.001;
    this.orbit.target.set(...origin);
    this.camera.position.copy(this.orbit.target).addScaledVector(direction.normalize(), 110);
    this.orbit.update();
  }

  /** The flat face under the pointer, as a plane to draw on, and the shape it belongs to. */
  private flatFace(): { origin: Vec3; normal: Vec3; id: string } | undefined {
    const hit = this.hitShape();
    if (!hit?.face) return;
    const mesh = hit.object as THREE.Mesh;
    // On a curved surface the shading normals differ from corner to corner.
    const normals = mesh.geometry.getAttribute('normal');
    const [a, b, c] = [hit.face.a, hit.face.b, hit.face.c].map((i) =>
      new THREE.Vector3().fromBufferAttribute(normals, i),
    );
    if (a.distanceTo(b) > 0.01 || a.distanceTo(c) > 0.01) return;
    const normal = hit.face.normal.clone().transformDirection(mesh.matrixWorld);
    // The grid is centred where the shape's middle meets the face.
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
    const origin = plane.projectPoint(mesh.position, new THREE.Vector3());
    return {
      origin: origin.toArray().map(clean) as Vec3,
      normal: normal.toArray().map(clean) as Vec3,
      id: mesh.userData.id as string,
    };
  }

  private listen(
    target: EventTarget,
    type: string,
    handler: (event: never) => void,
  ): void {
    target.addEventListener(type, handler as EventListener);
    this.cleanup.push(() => target.removeEventListener(type, handler as EventListener));
  }

  /** The build plate: fine lines per snap step, stronger ones every 10 mm, and its border. */
  private buildGrid(step: number, width: number, depth: number): void {
    for (const child of [...this.grid.children] as THREE.LineSegments[]) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      this.grid.remove(child);
    }
    const [x, y] = [width / 2, depth / 2];
    const lines = (step: number, color: string) => {
      const points: number[] = [];
      // Counted outwards from the middle, so there is always a line through the origin.
      for (let i = -Math.floor(x / step); i * step <= x; i++) {
        points.push(i * step, -y, 0, i * step, y, 0);
      }
      for (let i = -Math.floor(y / step); i * step <= y; i++) {
        points.push(-x, i * step, 0, x, i * step, 0);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color }));
    };
    const minor = lines(step, '#d5dde8');
    const major = lines(10, '#9fb0c7');
    // Ordinary lines are one pixel wide whatever is asked for; these can be wider.
    const corners = [-x, -y, x, -y, x, y, -x, y];
    const border = new LineSegments2(
      new LineSegmentsGeometry().setPositions(
        [0, 1, 2, 3].flatMap((i) => {
          const next = (i + 1) % 4;
          return [corners[2 * i], corners[2 * i + 1], 0, corners[2 * next], corners[2 * next + 1], 0];
        }),
      ),
      new LineMaterial({ color: '#5b7699', linewidth: 3 }),
    );
    minor.position.z = -0.04;
    major.position.z = -0.02;
    border.position.z = -0.01;
    this.grid.add(minor, major, border);
  }

  // ---- document → scene -------------------------------------------------

  private sync(): void {
    const { doc } = useDocument.getState();
    const { selection, workplane, mode, snap, plateWidth, plateDepth } = useEditor.getState();

    if (doc !== this.editedDoc || this.editing !== `${selection}|${mode}`) {
      this.valueEditor.close();
    }

    const present = new Set(doc.nodes.map((n) => n.id));
    for (const id of [...this.entries.keys()]) if (!present.has(id)) this.remove(id);

    for (const node of doc.nodes) {
      let entry = this.entries.get(node.id);
      if (!entry) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), createMaterial());
        mesh.userData.id = node.id;
        const edges = new THREE.LineSegments(
          new THREE.BufferGeometry(),
          new THREE.LineBasicMaterial({ color: '#00a8ff' }),
        );
        mesh.add(edges);
        this.scene.add(mesh);
        entry = { mesh, edges, key: '' };
        this.entries.set(node.id, entry);
      }
      const { mesh, edges } = entry;
      mesh.position.set(...node.position);
      mesh.quaternion.copy(toQuaternion(node.rotation));
      mesh.scale.set(1, 1, 1);
      const wasSeeThrough = mesh.material.transparent;
      styleMaterial(mesh.material, node);
      // Behind a drawing the shapes are faint, the one drawn on less so than the others.
      if (mode === 'sketch') {
        mesh.material.transparent = true;
        mesh.material.depthWrite = false;
        mesh.material.opacity = node.id === useSketch.getState().target ? 0.3 : 0.08;
      }
      // Switching between opaque and see-through only takes effect in a rebuilt material.
      if (mesh.material.transparent !== wasSeeThrough) mesh.material.needsUpdate = true;
      edges.visible = selection.includes(node.id);

      const key = shapeKey(node);
      if (entry.key !== key) {
        entry.key = key;
        this.loadGeometry(node, entry, doc.assets);
      }
    }

    // One square is one snap step. Finer than 1 mm would be an unreadable mesh of lines.
    const step = Math.max(snap, 1);
    const gridKey = `${step},${plateWidth},${plateDepth}`;
    if (gridKey !== this.gridKey) {
      this.gridKey = gridKey;
      this.buildGrid(step, plateWidth, plateDepth);
    }

    const normal = new THREE.Vector3(...workplane.normal);
    this.grid.position.set(...workplane.origin);
    this.grid.quaternion.setFromUnitVectors(Z, normal);

    this.grid.visible = mode !== 'sketch';
    const { plane } = useSketch.getState();
    if (mode !== 'sketch' && plane) useSketch.getState().close();
    else if (plane && plane !== this.facing) this.face(plane.origin, plane.normal);
    this.facing = mode === 'sketch' ? plane : undefined;
    if (mode !== 'ruler' && this.rulerPoints.length) this.setRuler([]);
    this.renderer.domElement.style.cursor =
      mode === 'workplane' || mode === 'ruler' || mode === 'sketch' ? 'crosshair' : '';

    // Leave the gizmo alone while the user is holding it.
    if (!this.gizmo.dragging) this.attachGizmo();
  }

  private loadGeometry(
    node: ShapeNode,
    entry: Entry,
    assets: Parameters<typeof getMesh>[1],
  ): void {
    const { key } = entry;
    const slow = !!node.bevel && hasFreeformEdges(node);
    const done = () => {
      if (slow) useEditor.getState().notify('');
    };
    if (slow) useEditor.getState().notify('Rounding edges, this can take a few seconds…');
    getMesh(node, assets).then(
      (data) => {
        done();
        if (entry.key !== key || this.entries.get(node.id) !== entry) return;
        const { indexed, shaded } = createGeometry(data);
        entry.mesh.geometry.dispose();
        entry.edges.geometry.dispose();
        entry.mesh.geometry = shaded;
        entry.edges.geometry = new THREE.EdgesGeometry(indexed, 25);
        indexed.dispose();
      },
      (error: Error) => useEditor.getState().notify(`Geometry failed: ${error.message}`),
    );
  }

  private remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.scene.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    entry.mesh.material.dispose();
    entry.edges.geometry.dispose();
    (entry.edges.material as THREE.Material).dispose();
    this.entries.delete(id);
  }

  // ---- gizmo ------------------------------------------------------------

  private startsFor(ids: string[]): Start[] {
    return useDocument
      .getState()
      .doc.nodes.filter((n) => ids.includes(n.id))
      .map((node) => ({
        id: node.id,
        node,
        position: new THREE.Vector3(...node.position),
        quaternion: toQuaternion(node.rotation),
      }));
  }

  private attachGizmo(): void {
    const { selection, tool, mode } = useEditor.getState();
    const starts = this.startsFor(selection);
    // Turning has rings of its own.
    if (!starts.length || mode !== 'select' || tool !== 'translate') {
      this.gizmo.detach();
      return;
    }
    if (starts.length === 1) {
      this.pivot.position.copy(starts[0].position);
      this.pivot.quaternion.copy(starts[0].quaternion);
    } else {
      const center = new THREE.Box3().setFromPoints(starts.map((s) => s.position));
      center.getCenter(this.pivot.position);
      this.pivot.quaternion.identity();
    }
    this.gizmo.attach(this.pivot);
  }

  // ---- rotation rings ---------------------------------------------------

  private turnFor(axis: Axis): Turn | null {
    const starts = this.startsFor(useEditor.getState().selection);
    if (!starts.length) return null;
    const centre =
      starts.length === 1
        ? starts[0].position.clone()
        : new THREE.Box3().setFromPoints(starts.map((s) => s.position)).getCenter(new THREE.Vector3());
    return { axis, centre, starts };
  }

  /** The angle a ring's box shows. Several shapes have none in common, so it starts at 0. */
  private angleOf(turn: Turn): number {
    return turn.starts.length === 1 ? angleAbout(turn.axis, turn.starts[0].quaternion) : 0;
  }

  /** Where each shape ends up after turning by `degrees`. */
  private turned({ axis, centre, starts }: Turn, degrees: number) {
    const turn = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3().setComponent(axis, 1),
      THREE.MathUtils.degToRad(degrees),
    );
    return starts.map(({ id, position, quaternion }) => ({
      id,
      position: position.clone().sub(centre).applyQuaternion(turn).add(centre),
      quaternion: turn.clone().multiply(quaternion),
    }));
  }

  private applyTurn(turn: Turn, degrees: number): void {
    const result = new Map(
      this.turned(turn, degrees).map(({ id, position, quaternion }) => [
        id,
        { position: position.toArray().map(clean) as Vec3, rotation: toRotation(quaternion) },
      ]),
    );
    useDocument
      .getState()
      .apply(mapNodes([...result.keys()], (n) => ({ ...n, ...result.get(n.id) }) as ShapeNode));
  }

  private typeAngle(axis: Axis, degrees: number): void {
    const turn = this.turnFor(axis);
    if (!turn) return;
    const change = wrapDegrees(degrees - this.angleOf(turn));
    if (change) this.applyTurn(turn, change);
  }

  private placeRings(): void {
    const { tool, mode } = useEditor.getState();
    const turns = [0, 1, 2].map((axis) => this.turnFor(axis as Axis));
    const moving = this.gesture?.kind === 'move' && this.gesture.moved;
    if (tool !== 'rotate' || mode !== 'select' || moving || !turns[0]) {
      this.rings.hide();
      return;
    }
    const dragged = this.gesture?.kind === 'rotate' ? this.gesture : undefined;
    const angles = turns.map((turn) => {
      if (!dragged) return this.angleOf(turn!);
      // While dragging, show the angle the shapes are at now.
      const [first] = this.turned(dragged.turn, dragged.degrees);
      return turn!.starts.length === 1
        ? angleAbout(turn!.axis, first.quaternion)
        : turn!.axis === dragged.turn.axis
          ? wrapDegrees(dragged.degrees)
          : 0;
    });
    this.rings.place(
      turns[0].centre,
      this.camera,
      angles,
      dragged && { axis: dragged.turn.axis, step: dragged.step },
    );
  }

  /** The pointer's direction around the ring's axis, in degrees. */
  private angleOnRing(event: PointerEvent, { axis, centre }: Turn): number | undefined {
    this.aim(event);
    const normal = new THREE.Vector3().setComponent(axis, 1);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, centre);
    const point = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3())?.sub(centre);
    if (!point) return;
    return THREE.MathUtils.radToDeg(
      Math.atan2(point.getComponent((axis + 2) % 3), point.getComponent((axis + 1) % 3)),
    );
  }

  private grabRing(event: PointerEvent, hit: RingHit): void {
    const turn = this.turnFor(hit.axis);
    if (!turn) return;
    const axis = new THREE.Vector3().setComponent(hit.axis, 1);
    const edgeOn = Math.abs(this.raycaster.ray.direction.dot(axis)) < 0.25;
    // Which way on screen the grabbed point of the ring moves, and how fast.
    const arm = hit.point.clone().sub(turn.centre);
    const from = this.toScreen(hit.point);
    const to = this.toScreen(hit.point.clone().addScaledVector(axis.clone().cross(arm), 0.01));
    const along = new THREE.Vector2(to.x - from.x, to.y - from.y);
    this.orbit.enabled = false;
    this.gesture = {
      kind: 'rotate',
      x: event.clientX,
      y: event.clientY,
      moved: false,
      turn,
      step: hit.step,
      from: this.angleOf(turn),
      degrees: 0,
      angle: edgeOn ? undefined : this.angleOnRing(event, turn),
      slope: along.setLength(THREE.MathUtils.radToDeg(1 / RING_RADIUS)),
    };
    // Where the pointer has been, before snapping.
    this.swept = 0;
  }

  /** How far the pointer is from the ring's centre, in the ring's own pixels. */
  private reach(event: PointerEvent, gesture: Extract<Gesture, { kind: 'rotate' }>): number {
    const { axis, centre } = gesture.turn;
    this.aim(event);
    if (gesture.angle !== undefined) {
      const normal = new THREE.Vector3().setComponent(axis, 1);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, centre);
      const point = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
      if (point) return point.distanceTo(centre) / this.rings.pixel;
    }
    // Seen edge on, the ring has no inside; the distance on screen has to do.
    const rect = this.renderer.domElement.getBoundingClientRect();
    const at = this.toScreen(centre);
    return Math.hypot(event.clientX - rect.left - at.x, event.clientY - rect.top - at.y);
  }

  private dragRing(event: PointerEvent, gesture: Extract<Gesture, { kind: 'rotate' }>): void {
    const travelled = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
    if (!gesture.moved && travelled < DRAG_THRESHOLD_PX) return;
    gesture.moved = true;
    if (gesture.angle === undefined) {
      this.swept = gesture.slope.dot(
        new THREE.Vector2(event.clientX - gesture.x, event.clientY - gesture.y),
      );
    } else {
      const angle = this.angleOnRing(event, gesture.turn);
      if (angle === undefined) return;
      // Added up step by step, so that going past 180° does not jump.
      this.swept += wrapDegrees(angle - gesture.angle);
      gesture.angle = angle;
    }
    gesture.step = stepAt(this.reach(event, gesture));
    // The resulting angle lands on a step: 0, 45, 90… near the ring, whole degrees further out.
    const wanted = Math.round((gesture.from + this.swept) / gesture.step) * gesture.step;
    gesture.degrees = clean(wanted - gesture.from);
    for (const { id, position, quaternion } of this.turned(gesture.turn, gesture.degrees)) {
      const mesh = this.entries.get(id)?.mesh;
      mesh?.position.copy(position);
      mesh?.quaternion.copy(quaternion);
    }
  }

  /** Move handles sit above the selection so the body stays free for direct dragging. */
  private liftGizmo(): void {
    const { selection, tool } = useEditor.getState();
    if (tool !== 'translate' || !this.gizmo.object || this.gizmo.dragging) return;
    const starts = this.startsFor(selection);
    if (!starts.length) return;
    const perPixel =
      (2 *
        this.camera.position.distanceTo(this.pivot.position) *
        Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) /
      Math.max(this.host.clientHeight, 1);
    this.pivot.position.z = Math.max(...starts.map(topOf)) + GIZMO_LIFT_PX * perPixel;
  }

  // ---- resize knobs -----------------------------------------------------

  private placeAxisButtons(): void {
    const { selection, mode } = useEditor.getState();
    const needed = mode === 'mirror' ? 1 : mode === 'align' ? 2 : Infinity;
    const meshes = selection.flatMap((id) => this.entries.get(id)?.mesh ?? []);
    // Hidden while shapes are being dragged, so the buttons never trail behind them.
    const dragging = this.gesture?.kind === 'move' && this.gesture.moved;
    if (meshes.length < needed || dragging) {
      this.axisButtons.hide();
      return;
    }
    const box = new THREE.Box3();
    // The geometry's own box is cached, which keeps this cheap enough to run every frame.
    for (const mesh of meshes) box.union(this.worldBox(mesh));
    // Nothing to surround until the geometry worker has delivered the shapes.
    if (box.isEmpty()) {
      this.axisButtons.hide();
      return;
    }
    this.axisButtons.place(mode as 'mirror' | 'align', box, this.camera);
  }

  private boxes = new WeakMap<THREE.BufferGeometry, { at: string; box: THREE.Box3 }>();

  /** Tight bounds of a rotated mesh, recomputed only when it moves or changes shape. */
  private worldBox(mesh: Entry['mesh']): THREE.Box3 {
    mesh.updateMatrixWorld();
    const at = mesh.matrixWorld.elements.join();
    let cached = this.boxes.get(mesh.geometry);
    if (cached?.at !== at) {
      const positions = mesh.geometry.getAttribute('position');
      cached = { at, box: boundsOf(positions?.array ?? [], mesh.matrixWorld) };
      this.boxes.set(mesh.geometry, cached);
    }
    return cached.box;
  }

  private buildKnobs(): void {
    for (const sign of KNOB_SIGNS) {
      const element = document.createElement('div');
      const corner = sign[0] !== 0 && sign[1] !== 0;
      // The invisible ::after margin makes the clickable area larger than the square.
      element.className = `absolute hidden -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-white bg-sky-300 shadow-md after:absolute after:-inset-0.5 ${
        corner || sign[2] > 0 ? 'size-4' : 'size-3.5'
      } hover:bg-sky-500`;
      element.style.cursor = sign[2] > 0 ? 'ns-resize' : 'pointer';
      element.title = `Drag to ${sign[2] > 0 ? 'change the height' : 'resize'}, Shift keeps proportions`;
      element.dataset.testid = `knob-${sign.join(',')}`;
      const knob = { element, sign };
      this.listen(element, 'pointerdown', (e: PointerEvent) => this.onKnobDown(e, knob));
      this.host.appendChild(element);
      this.knobs.push(knob);
    }
    this.dimensions.forEach((label, axis) => {
      label.className =
        'absolute hidden -translate-x-1/2 -translate-y-1/2 cursor-text select-none whitespace-nowrap rounded-full border border-sky-200 bg-white/90 px-1.5 text-[11px] leading-4 text-slate-600 hover:border-sky-500 hover:text-slate-900';
      const name = ['width', 'depth', 'height'][axis];
      label.dataset.testid = `dimension-${name}`;
      label.title = `Click to type the ${name}`;
      this.listen(label, 'click', () => this.editSize(axis));
      this.host.appendChild(label);
    });
  }

  /** The single shape that can be resized right now, if any. */
  private resizable(): { node: ShapeNode; entry: Entry } | null {
    const { selection, mode, tool } = useEditor.getState();
    // While rotating, the knobs would sit on top of the rotation rings.
    if (mode !== 'select' || tool === 'rotate' || selection.length !== 1) return null;
    const node = useDocument.getState().doc.nodes.find((n) => n.id === selection[0]);
    const entry = node && this.entries.get(node.id);
    return node && entry ? { node, entry } : null;
  }

  private knobPoint(knob: Knob, node: ShapeNode, mesh: THREE.Mesh): THREE.Vector3 {
    mesh.updateMatrixWorld();
    const sign = toLocal(knob.sign, frameOf(mesh.quaternion));
    return mesh.localToWorld(
      new THREE.Vector3(...(sign.map((s, i) => (s * node.size[i]) / 2) as Vec3)),
    );
  }

  /** Runs every frame so the knobs follow the camera and any drag in progress. */
  private placeKnobs(): void {
    const target = this.resizable();
    for (const knob of this.knobs) {
      knob.element.classList.toggle('hidden', !target);
      if (!target) continue;
      const point = this.knobPoint(knob, target.node, target.entry.mesh);
      // Seen end-on, the height axis has no length on screen and cannot be dragged.
      if (knob.sign[2] > 0) {
        const axis = upOf(target.entry.mesh.quaternion);
        const view = this.camera.position.clone().sub(point).normalize();
        knob.element.classList.toggle('hidden', Math.abs(axis.dot(view)) > 0.98);
      }
      const { x, y } = this.toScreen(point);
      knob.element.style.left = `${x}px`;
      knob.element.style.top = `${y}px`;
    }
  }

  private placeDimensions(): void {
    const { selection, mode, tool } = useEditor.getState();
    const node =
      mode === 'select' && tool !== 'rotate' && selection.length === 1
        ? useDocument.getState().doc.nodes.find((n) => n.id === selection[0])
        : undefined;
    const mesh = node && this.entries.get(node.id)?.mesh;
    if (!node || !mesh) {
      for (const label of this.dimensions) {
        label.classList.add('hidden');
        label.textContent = '';
      }
      return;
    }
    mesh.updateMatrixWorld();
    const eye = mesh.worldToLocal(this.camera.position.clone());
    const frame = frameOf(mesh.quaternion);
    const [first, second] = frame.level;
    const nearFirst = eye.getComponent(first) < 0 ? -1 : 1;
    const nearSecond = eye.getComponent(second) < 0 ? -1 : 1;
    // For each axis, the edge running along it: the near underside ones, and a side corner.
    const edges: Vec3[] = [];
    edges[first] = toLocal([0, nearSecond, -1], frame);
    edges[second] = toLocal([nearFirst, 0, -1], frame);
    edges[frame.up] = toLocal([-nearFirst, nearSecond, 0], frame);
    const size = this.gesture?.kind === 'resize' ? this.gesture.size : node.size;
    const onScreen = (local: Vec3) =>
      this.toScreen(
        mesh.localToWorld(
          new THREE.Vector3(...(local.map((v, i) => (v * node.size[i]) / 2) as Vec3)),
        ),
      );
    const centre = onScreen([0, 0, 0]);

    this.dimensions.forEach((label, axis) => {
      const edge = edges[axis];
      const from = onScreen(edge.map((v, i) => (i === axis ? -1 : v)) as Vec3);
      const to = onScreen(edge.map((v, i) => (i === axis ? 1 : v)) as Vec3);
      // An edge seen nearly end-on, or too short on screen, has no room for a label.
      const along = new THREE.Vector3().setComponent(axis, 1).applyQuaternion(mesh.quaternion);
      const view = this.camera.position
        .clone()
        .sub(mesh.localToWorld(new THREE.Vector3()))
        .normalize();
      label.classList.toggle(
        'hidden',
        Math.abs(along.dot(view)) > 0.98 || Math.hypot(to.x - from.x, to.y - from.y) < 8,
      );
      label.textContent = `${+size[axis].toFixed(2)} mm`;
      // Straight out from the middle of the edge, leaving the same gap whichever way it runs.
      const middle = onScreen(edge);
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      let [outX, outY] = [(from.y - to.y) / length, (to.x - from.x) / length];
      if (outX * (middle.x - centre.x) + outY * (middle.y - centre.y) < 0) {
        [outX, outY] = [-outX, -outY];
      }
      // The underside edges have a knob in the middle to stay clear of.
      const gap = axis === frame.up ? 5 : 11;
      const reach =
        gap + (Math.abs(outX) * label.offsetWidth + Math.abs(outY) * label.offsetHeight) / 2;
      label.style.left = `${middle.x + outX * reach}px`;
      label.style.top = `${middle.y + outY * reach}px`;
    });
  }

  private onKnobDown(event: PointerEvent, knob: Knob): void {
    this.valueEditor.commit();
    const target = this.resizable();
    if (event.button !== 0 || !target) return;
    event.preventDefault();
    const [start] = this.startsFor([target.node.id]);
    const point = this.knobPoint(knob, target.node, target.entry.mesh);
    const axis = upOf(start.quaternion);
    let normal = axis;
    if (knob.sign[2] > 0) {
      // A plane that contains the height axis and faces the camera as much as possible.
      const view = this.camera.position.clone().sub(point).normalize();
      normal = view.addScaledVector(axis, -view.dot(axis)).normalize();
    }
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point);
    this.aim(event);
    const from = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!from) return;
    this.orbit.enabled = false;
    this.gizmo.detach();
    this.gesture = {
      kind: 'resize',
      x: event.clientX,
      y: event.clientY,
      moved: false,
      knob,
      start,
      plane,
      from,
      size: target.node.size,
      position: target.node.position,
    };
  }

  /** New size and centre for the pointer position; the opposite side stays where it is. */
  private resize(event: PointerEvent, gesture: Extract<Gesture, { kind: 'resize' }>): void {
    // A click or double-click that wobbles must not snap the size to the grid.
    const travelled = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
    if (!gesture.moved && travelled < DRAG_THRESHOLD_PX) return;
    gesture.moved = true;
    this.aim(event);
    const to = this.raycaster.ray.intersectPlane(gesture.plane, new THREE.Vector3());
    const entry = this.entries.get(gesture.start.id);
    if (!to || !entry) return;
    const { snap } = useEditor.getState();
    const { node, position, quaternion } = gesture.start;
    const moved = to.sub(gesture.from).applyQuaternion(quaternion.clone().invert());
    const frame = frameOf(quaternion);
    const sides = toLocal(gesture.knob.sign, frame);
    let size = node.size.map((old, i) => {
      const sign = sides[i];
      // The underside knobs only resize the level sides.
      if (!sign || (i === frame.up && gesture.knob.sign[2] < 0)) return old;
      const change = sign * moved.getComponent(i);
      // A side the pointer has not moved keeps its exact size, even one that is off the grid.
      if (Math.abs(change) < (snap || 0.1) / 2) return old;
      const wanted = old + change;
      return clean(Math.max(snap ? Math.round(wanted / snap) * snap : wanted, snap || 0.1));
    }) as Vec3;
    const sign = [...sides] as Vec3;
    if (event.shiftKey) {
      // Keep the proportions, following whichever dragged side changed the most.
      const factor = size
        .map((s, i) => s / node.size[i])
        .reduce((a, b) => (Math.abs(b - 1) > Math.abs(a - 1) ? b : a));
      size = node.size.map((s) => clean(s * factor)) as Vec3;
      // Height grows upwards, so the shape stays on its surface.
      sign[frame.up] = frame.direction;
    }
    gesture.size = size;
    gesture.position = anchored(node, position, quaternion, sign, size);
    entry.mesh.position.set(...gesture.position);
    entry.mesh.scale.set(
      size[0] / node.size[0],
      size[1] / node.size[1],
      size[2] / node.size[2],
    );
  }

  // ---- typed values -------------------------------------------------------

  private openEditor(
    at: { x: number; y: number },
    fields: Field[],
    onCommit: (values: (number | undefined)[]) => void,
  ): void {
    const { selection, mode } = useEditor.getState();
    this.valueEditor.open(at, fields, onCommit);
    this.editing = `${selection}|${mode}`;
    this.editedDoc = useDocument.getState().doc;
  }

  /** Lets one size be typed. Level sides grow about the centre, the upright one upwards. */
  private editSize(axis: number): void {
    const { selection } = useEditor.getState();
    const [start] = this.startsFor(selection);
    if (!start) return;
    const { node } = start;
    const label = this.dimensions[axis];
    const name = ['Width', 'Depth', 'Height'][axis];
    this.openEditor(
      // Over the label itself.
      { x: label.offsetLeft, y: label.offsetTop - 36 },
      [{ label: name, value: node.size[axis] }],
      ([value]) => {
        if (value === undefined) return;
        const size = [...node.size] as Vec3;
        size[axis] = clean(Math.max(value, 0.01));
        const upwards = toLocal([0, 0, 1], frameOf(start.quaternion));
        const position = anchored(node, start.position, start.quaternion, upwards, size);
        useDocument.getState().apply(mapNodes([node.id], (n) => ({ ...n, size, position })));
      },
    );
  }

  // ---- area selection -----------------------------------------------------

  /** The rectangle between where the drag began and the pointer, in viewport pixels. */
  private dragArea(from: { x: number; y: number }, event: PointerEvent): THREE.Box2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Box2().setFromPoints(
      [from, { x: event.clientX, y: event.clientY }].map(
        (p) => new THREE.Vector2(p.x - rect.left, p.y - rect.top),
      ),
    );
  }

  private drawSelectionBox(event: PointerEvent, gesture: Extract<Gesture, { kind: 'box' }>): void {
    const travelled = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
    if (!gesture.moved && travelled < DRAG_THRESHOLD_PX) return;
    gesture.moved = true;
    const { min, max } = this.dragArea(gesture, event);
    Object.assign(this.selectionBox.style, {
      left: `${min.x}px`,
      top: `${min.y}px`,
      width: `${max.x - min.x}px`,
      height: `${max.y - min.y}px`,
    });
    this.selectionBox.classList.remove('hidden');
  }

  /** Adds every shape the rectangle touches, going by the shape's outline box on screen. */
  private selectArea(from: { x: number; y: number }, event: PointerEvent): void {
    const area = this.dragArea(from, event);
    const vertex = new THREE.Vector3();
    const touched = [...this.entries].filter(([, { mesh }]) => {
      const positions = mesh.geometry.getAttribute('position');
      const outline = new THREE.Box2();
      mesh.updateMatrixWorld();
      for (let i = 0; i < (positions?.count ?? 0); i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
        const screen = this.toScreen(vertex);
        outline.expandByPoint(new THREE.Vector2(screen.x, screen.y));
      }
      return !outline.isEmpty() && outline.intersectsBox(area);
    });
    const { selection, select } = useEditor.getState();
    select([...new Set([...selection, ...touched.map(([id]) => id)])]);
  }

  private cancelGesture = (): void => {
    this.selectionBox.classList.add('hidden');
    this.gesture = undefined;
    this.orbit.enabled = true;
    this.pivot.visible = true;
    this.sync();
  };

  private onGizmoStart = (): void => {
    this.orbit.enabled = false;
    this.gizmoStarts = this.startsFor(useEditor.getState().selection);
    this.pivotStart.copy(this.pivot, false);
  };

  /** The nodes as they would be if the gizmo were released now. */
  private gizmoResult(): Map<string, Partial<ShapeNode>> {
    const { snap } = useEditor.getState();
    const snapped = (v: number) => clean(snap ? Math.round(v / snap) * snap : v);
    const delta = this.pivot.position.clone().sub(this.pivotStart.position);
    delta.set(snapped(delta.x), snapped(delta.y), snapped(delta.z));
    return new Map(
      this.gizmoStarts.map(({ id, position }) => [
        id,
        { position: position.clone().add(delta).toArray().map(clean) as Vec3 },
      ]),
    );
  }

  private onGizmoChange = (): void => {
    if (!this.gizmo.dragging) return;
    for (const [id, patch] of this.gizmoResult()) {
      const entry = this.entries.get(id);
      if (!entry) continue;
      if (patch.position) entry.mesh.position.set(...patch.position);
    }
  };

  private onGizmoEnd = (): void => {
    this.orbit.enabled = true;
    const result = this.gizmoResult();
    const changed = this.gizmoStarts.some((s) =>
      Object.entries(result.get(s.id) ?? {}).some(
        ([key, value]) => String(value) !== String(s.node[key as keyof ShapeNode]),
      ),
    );
    this.gizmoStarts = [];
    if (changed) {
      useDocument.getState().apply(
        mapNodes([...result.keys()], (n) => ({ ...n, ...result.get(n.id) }) as ShapeNode),
      );
    }
    // mouseUp fires while `dragging` is still true.
    queueMicrotask(() => this.sync());
  };

  // ---- pointer ----------------------------------------------------------

  private aim(event: { clientX: number; clientY: number }): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
  }

  private hitShape(): THREE.Intersection | undefined {
    const meshes = [...this.entries.values()].map((e) => e.mesh);
    return this.raycaster.intersectObjects(meshes, false)[0];
  }

  private workplanePlane(): THREE.Plane {
    const { origin, normal } = useEditor.getState().workplane;
    return new THREE.Plane().setFromNormalAndCoplanarPoint(
      new THREE.Vector3(...normal),
      new THREE.Vector3(...origin),
    );
  }

  /** The surface under the pointer: a shape face, else the workplane. */
  private surface(): { point: THREE.Vector3; normal: THREE.Vector3; onShape: boolean } | null {
    const hit = this.hitShape();
    if (hit?.face) {
      const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      return { point: hit.point, normal, onShape: true };
    }
    const plane = this.workplanePlane();
    const point = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    return point ? { point, normal: plane.normal, onShape: false } : null;
  }

  private snapOnPlane(point: THREE.Vector3, normal: THREE.Vector3): THREE.Vector3 {
    const { snap } = useEditor.getState();
    if (!snap) return point;
    const frame = new THREE.Quaternion().setFromUnitVectors(Z, normal);
    const local = point.clone().applyQuaternion(frame.clone().invert());
    local.x = Math.round(local.x / snap) * snap;
    local.y = Math.round(local.y / snap) * snap;
    return local.applyQuaternion(frame);
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.valueEditor.commit();
    // A press in the view does not move the focus by itself, and a typed angle applies on blur.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (event.button !== 0 || this.gizmo?.axis) return;
    const { mode, selection, select } = useEditor.getState();
    this.aim(event);
    if (mode === 'sketch') {
      this.orbit.enabled = false;
      this.gesture = { kind: 'draw' };
      this.sketch.press(this.raycaster.ray, event.clientX, event.clientY);
      return;
    }
    const ring = this.rings.pick(this.raycaster);
    if (ring) {
      this.grabRing(event, ring);
      return;
    }
    const hit = this.hitShape();
    const picking = mode !== 'workplane' && mode !== 'ruler';
    if (picking && event.shiftKey) {
      // Otherwise the camera would pan along.
      this.orbit.enabled = false;
      this.gesture = {
        kind: 'box',
        x: event.clientX,
        y: event.clientY,
        id: hit?.object.userData.id,
        moved: false,
      };
      return;
    }
    if (!picking || !hit) {
      this.gesture = { kind: 'click', x: event.clientX, y: event.clientY };
      return;
    }

    this.orbit.enabled = false;
    const id = hit.object.userData.id as string;
    if (!selection.includes(id)) select([id]);
    const normal = new THREE.Vector3(...useEditor.getState().workplane.normal);
    this.gesture = {
      kind: 'move',
      x: event.clientX,
      y: event.clientY,
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point),
      from: hit.point.clone(),
      starts: this.startsFor(useEditor.getState().selection),
      moved: false,
    };
  };

  private dragDelta(
    event: PointerEvent,
    gesture: Extract<Gesture, { kind: 'move' }>,
  ): THREE.Vector3 | null {
    this.aim(event);
    const to = this.raycaster.ray.intersectPlane(gesture.plane, new THREE.Vector3());
    if (!to) return null;
    return this.snapOnPlane(to.sub(gesture.from), gesture.plane.normal);
  }

  private onPointerMove = (event: PointerEvent): void => {
    const gesture = this.gesture;
    const over = event.target === this.renderer.domElement;
    if (useEditor.getState().mode === 'sketch' && (gesture?.kind === 'draw' || (!gesture && over))) {
      this.aim(event);
      this.sketch.move(this.raycaster.ray, event.clientX, event.clientY);
      return;
    }
    if (!gesture) {
      this.aim(event);
      const ring = event.target === this.renderer.domElement ? this.rings.pick(this.raycaster) : undefined;
      this.rings.highlight(ring);
      if (useEditor.getState().tool === 'rotate') {
        this.renderer.domElement.style.cursor = ring ? 'grab' : '';
      }
    }
    if (gesture?.kind === 'rotate') this.dragRing(event, gesture);
    if (gesture?.kind === 'resize') this.resize(event, gesture);
    if (gesture?.kind === 'box') this.drawSelectionBox(event, gesture);
    if (gesture?.kind !== 'move') return;
    const travelled = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
    if (!gesture.moved && travelled < DRAG_THRESHOLD_PX) return;
    gesture.moved = true;
    const delta = this.dragDelta(event, gesture);
    if (!delta) return;
    for (const start of gesture.starts) {
      this.entries.get(start.id)?.mesh.position.copy(start.position).add(delta);
    }
    this.pivot.visible = false;
    this.gizmo.detach();
  };

  private onPointerUp = (event: PointerEvent): void => {
    const gesture = this.gesture;
    this.gesture = undefined;
    this.orbit.enabled = true;
    this.pivot.visible = true;
    this.selectionBox.classList.add('hidden');
    if (!gesture || event.button !== 0) return;

    if (gesture.kind === 'draw') {
      this.aim(event);
      this.sketch.release(this.raycaster.ray);
      return;
    }

    if (gesture.kind === 'box') {
      if (gesture.moved) this.selectArea(gesture, event);
      else if (gesture.id) useEditor.getState().toggle(gesture.id);
      return;
    }

    if (gesture.kind === 'rotate') {
      this.rings.highlight();
      if (gesture.degrees) this.applyTurn(gesture.turn, gesture.degrees);
      else this.sync();
      return;
    }

    if (gesture.kind === 'resize') {
      const { size, position, start } = gesture;
      if (String(size) !== String(start.node.size)) {
        useDocument.getState().apply(mapNodes([start.id], (n) => ({ ...n, size, position })));
      }
      this.sync();
      return;
    }

    if (gesture.kind === 'move') {
      const delta = gesture.moved ? this.dragDelta(event, gesture) : null;
      if (delta && delta.lengthSq() > 0) {
        useDocument.getState().apply(
          mapNodes(
            gesture.starts.map((s) => s.id),
            (n) => ({
              ...n,
              position: n.position.map((p, i) => clean(p + delta.getComponent(i))) as Vec3,
            }),
          ),
        );
      } else {
        this.sync();
      }
      return;
    }
    // A press that turned into an orbit is not a click.
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < DRAG_THRESHOLD_PX) {
      this.click(event);
    }
  };

  private click(event: PointerEvent): void {
    const editor = useEditor.getState();
    this.aim(event);
    if (editor.mode !== 'workplane' && editor.mode !== 'ruler') {
      // A click on nothing puts everything down: no selection, back to plain moving.
      if (!event.shiftKey) editor.set({ selection: [], mode: 'select', tool: 'translate' });
    } else if (editor.mode === 'workplane') {
      const surface = this.surface();
      const workplane = surface?.onShape
        ? {
            origin: surface.point.toArray().map(clean) as Vec3,
            normal: surface.normal.toArray().map(clean) as Vec3,
          }
        : GROUND;
      editor.set({ workplane, mode: 'select', tool: 'translate' });
    } else {
      const point = this.rulerTarget(event);
      if (point) {
        this.setRuler(this.rulerPoints.length === 1 ? [this.rulerPoints[0], point] : [point]);
      }
    }
  }

  private onDrop = (event: DragEvent): void => {
    const kind = event.dataTransfer?.getData(SHAPE_DRAG_TYPE) as PrimitiveKind | undefined;
    if (!kind) return;
    event.preventDefault();
    this.aim(event);
    if (kind === 'sketch') {
      const face = this.flatFace();
      if (face) startSketch(face, face.id);
      else useEditor.getState().notify('Drop Sketch extrusion onto a flat face of a shape.');
      return;
    }
    const surface = this.surface();
    if (!surface) return;
    const point = surface.onShape
      ? surface.point
      : this.snapOnPlane(surface.point, surface.normal);
    void addShape(kind, { point, normal: surface.normal });
  };

  // ---- ruler ------------------------------------------------------------

  /** Snaps to a vertex of the clicked face when the pointer is close to one. */
  private rulerTarget(event: PointerEvent): THREE.Vector3 | null {
    const hit = this.hitShape();
    if (!hit?.face) {
      const surface = this.surface();
      return surface ? this.snapOnPlane(surface.point, surface.normal) : null;
    }
    const mesh = hit.object as THREE.Mesh;
    const rect = this.renderer.domElement.getBoundingClientRect();
    let best = hit.point;
    let bestDistance = 12;
    for (const index of [hit.face.a, hit.face.b, hit.face.c]) {
      const vertex = new THREE.Vector3()
        .fromBufferAttribute(mesh.geometry.getAttribute('position'), index)
        .applyMatrix4(mesh.matrixWorld);
      const screen = this.toScreen(vertex);
      const distance = Math.hypot(
        screen.x - (event.clientX - rect.left),
        screen.y - (event.clientY - rect.top),
      );
      if (distance < bestDistance) {
        best = vertex;
        bestDistance = distance;
      }
    }
    return best;
  }

  private setRuler(points: THREE.Vector3[]): void {
    this.rulerPoints = points;
    for (const child of [...this.ruler.children] as THREE.Line[]) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      this.ruler.remove(child);
    }
    if (!points.length) return;
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const style = { color: '#d6007a', depthTest: false };
    this.ruler.add(
      new THREE.Points(
        geometry,
        new THREE.PointsMaterial({ ...style, size: 8, sizeAttenuation: false }),
      ),
      new THREE.Line(geometry.clone(), new THREE.LineBasicMaterial(style)),
    );
  }

  private toScreen(point: THREE.Vector3): { x: number; y: number } {
    const p = point.clone().project(this.camera);
    return {
      x: ((p.x + 1) / 2) * this.host.clientWidth,
      y: ((1 - p.y) / 2) * this.host.clientHeight,
    };
  }

  private placeRulerLabel(): void {
    const [a, b] = this.rulerPoints;
    this.rulerLabel.classList.toggle('hidden', !b);
    if (!b) return;
    const d = b.clone().sub(a);
    const { x, y } = this.toScreen(a.clone().add(b).multiplyScalar(0.5));
    this.rulerLabel.style.left = `${x}px`;
    this.rulerLabel.style.top = `${y - 6}px`;
    const axes = d.toArray().map((v) => Math.abs(v).toFixed(2));
    this.rulerLabel.textContent = `${d.length().toFixed(2)} mm\nX ${axes[0]}  Y ${axes[1]}  Z ${axes[2]}`;
  }
}

