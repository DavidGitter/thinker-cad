import type { Font, PathCommand } from 'opentype.js';

type Point = [number, number];

const CURVE_STEPS = 8;

function flatten(commands: PathCommand[]): Point[][] {
  const contours: Point[][] = [];
  let contour: Point[] = [];
  let last: Point = [0, 0];
  const push = (x: number, y: number) => {
    // Font paths are y-down.
    last = [x, y];
    contour.push([x, -y]);
  };
  const close = () => {
    if (contour.length > 2) contours.push(contour);
    contour = [];
  };

  for (const c of commands) {
    if (c.type === 'M') {
      close();
      push(c.x, c.y);
    } else if (c.type === 'L') {
      push(c.x, c.y);
    } else if (c.type === 'Q' || c.type === 'C') {
      const [x0, y0] = last;
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        if (c.type === 'Q') {
          push(
            u * u * x0 + 2 * u * t * c.x1 + t * t * c.x,
            u * u * y0 + 2 * u * t * c.y1 + t * t * c.y,
          );
        } else {
          push(
            u ** 3 * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x,
            u ** 3 * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y,
          );
        }
      }
    } else {
      close();
    }
  }
  close();
  return contours;
}

/** One set of closed contours per glyph; glyphs without outlines are skipped. */
export function textContours(font: Font, text: string): Point[][][] {
  return font
    .getPaths(text, 0, 0, 100)
    .map((path) => flatten(path.commands))
    .filter((contours) => contours.length > 0);
}
