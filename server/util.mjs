import { readFile, rename, writeFile } from 'node:fs/promises';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Replaces a file in one step, so a crash never leaves half a file behind. */
let writes = 0;
export async function writeAtomic(path, text) {
  const temporary = `${path}.${process.pid}.${writes++}.tmp`;
  await writeFile(temporary, text, { mode: 0o600 });
  await rename(temporary, path);
}

export const readOptional = (path) =>
  readFile(path, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
