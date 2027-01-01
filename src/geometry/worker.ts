import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { parse } from 'opentype.js';
import fontUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url';
import {
  buildMesh, measureGroup, meshToManifold, restingHeight, textAspect, type Kernel,
} from './evaluate';
import type { Request, Response } from './protocol';

async function load(): Promise<Omit<Kernel, 'assets'>> {
  const wasm = await Module({ locateFile: () => wasmUrl });
  wasm.setup();
  const font = parse(await (await fetch(fontUrl)).arrayBuffer());
  return { wasm, font };
}

const ready = load();

function handle(kernel: Kernel, request: Request): unknown {
  switch (request.type) {
    case 'mesh':
      return buildMesh(kernel, request.node);
    case 'group':
      return measureGroup(kernel, request.op, request.children);
    case 'restingHeight':
      return restingHeight(kernel, request.node, request.supports);
    case 'textAspect':
      return textAspect(kernel, request.text);
    case 'isSolid':
      try {
        meshToManifold(kernel.wasm, request.asset).delete();
        return true;
      } catch {
        return false;
      }
  }
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  let response: Response;
  try {
    const kernel = { ...(await ready), assets: request.assets };
    response = { id: request.id, result: handle(kernel, request) };
  } catch (error) {
    response = { id: request.id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
};
