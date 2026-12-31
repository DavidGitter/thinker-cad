import { readFileSync } from 'node:fs';
import Module from 'manifold-3d';
import { parse } from 'opentype.js';
import type { Kernel } from '../src/geometry/evaluate';

export async function loadKernel(): Promise<Kernel> {
  const wasm = await Module();
  wasm.setup();
  const bytes = readFileSync('node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
  const font = parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return { wasm, font, assets: {} };
}
