import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShapeNode } from '../document/types';
import type { MeshData } from '../geometry/evaluate';

/** How shapes look, shared by the editor viewport and the workspace previews. */

export const BACKGROUND = '#eef1f5';
const HOLE_COLOR = '#8b93a1';

export function createLights(): THREE.Light[] {
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(0.4, -0.6, 1);
  const fill = new THREE.DirectionalLight('#ffffff', 0.5);
  fill.position.set(-0.7, 0.5, 0.2);
  return [new THREE.HemisphereLight('#ffffff', '#8a8f98', 1.4), sun, fill];
}

export const createMaterial = () => new THREE.MeshStandardMaterial({ roughness: 0.65 });

export function styleMaterial(material: THREE.MeshStandardMaterial, node: ShapeNode): void {
  material.color.set(node.hole ? HOLE_COLOR : node.color);
  material.transparent = node.hole;
  material.opacity = node.hole ? 0.45 : 1;
  material.depthWrite = !node.hole;
}

/** `indexed` shares vertices (for edge detection); `shaded` has hard edges where it should. */
export function createGeometry({ positions, indices }: MeshData) {
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  indexed.setIndex(new THREE.BufferAttribute(indices, 1));
  return { indexed, shaded: toCreasedNormals(indexed, Math.PI / 6) };
}
