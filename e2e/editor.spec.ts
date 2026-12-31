import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
});

test.afterEach(() => expect(errors).toEqual([]));

const count = (page: Page) => page.getByTestId('object-count');
const inspector = (page: Page) => page.getByTestId('inspector');
const field = (page: Page, label: string, nth = 0) =>
  inspector(page).locator('label', { hasText: label }).nth(nth).locator('input');
const shape = (page: Page, name: string) =>
  page.locator('aside').first().getByRole('button', { name });

async function setField(page: Page, label: string, value: number, nth = 0) {
  await field(page, label, nth).fill(String(value));
  await field(page, label, nth).press('Enter');
}

async function exportSTL(page: Page): Promise<number> {
  const download = page.waitForEvent('download');
  await page.getByLabel('Export', { exact: true }).selectOption('stl');
  return (await readFile(await (await download).path())).readUInt32LE(80);
}

test('build a plate with a hole, undo, export and reload', async ({ page }) => {
  await shape(page, 'Box').click();
  await setField(page, 'Width', 40);
  await setField(page, 'Depth', 40);
  await setField(page, 'Height', 8);
  await setField(page, 'Z', 4);

  await shape(page, 'Cylinder').click();
  await expect(count(page)).toHaveText('2 objects');
  await setField(page, 'X', 0);
  await inspector(page).getByRole('button', { name: 'Hole' }).click();
  await page.screenshot({ path: 'test-results/before-group.png' });

  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Group', exact: true }).click();
  await expect(count(page)).toHaveText('1 object');
  await expect(field(page, 'Width')).toHaveValue('40');
  await page.screenshot({ path: 'test-results/grouped.png' });

  // A box has 12 triangles; a box with a round hole has far more.
  expect(await exportSTL(page)).toBeGreaterThan(100);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(count(page)).toHaveText('2 objects');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(count(page)).toHaveText('1 object');

  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.reload();
  await expect(count(page)).toHaveText('1 object');
});

test('drag a shape in, move it with the mouse, and use text and import', async ({ page }) => {
  const viewport = page.getByTestId('viewport');
  const box = (await viewport.boundingBox())!;
  const centre = { x: box.width / 2, y: box.height / 2 };

  await shape(page, 'Box').dragTo(viewport, { targetPosition: centre });
  await expect(count(page)).toHaveText('1 object');
  const startX = await field(page, 'X').inputValue();
  // Autosave takes longer than the first mesh, so the shape is on screen after this.
  await expect(page.getByTestId('save-state')).toHaveText('Saved');

  // The box stands on the drop point. Grab the lower part of its body.
  const grab = { x: box.x + centre.x - 25, y: box.y + centre.y + 5 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 120, grab.y, { steps: 8 });
  await page.mouse.up();
  await expect(field(page, 'X')).not.toHaveValue(startX);
  await expect(field(page, 'Z')).toHaveValue('10');

  await shape(page, 'Text').click();
  await inspector(page).getByLabel('Text').fill('Hallo');
  await inspector(page).getByLabel('Text').press('Enter');
  await shape(page, 'Sphere').click();
  await shape(page, 'Cone').click();
  await expect(count(page)).toHaveText('4 objects');
  await page.screenshot({ path: 'test-results/shapes.png' });

  const download = page.waitForEvent('download');
  await page.getByLabel('Export', { exact: true }).selectOption('3mf');
  const file = await (await download).path();
  await page.getByTestId('file-input').setInputFiles({
    name: 'again.3mf',
    mimeType: 'model/3mf',
    buffer: await readFile(file),
  });
  // Only the selected cone was exported, so one object comes back.
  await expect(count(page)).toHaveText('5 objects');
  await expect(page.getByRole('status')).toHaveText('Imported 1 object(s)');
});

test('ruler, workplane and projects', async ({ page }) => {
  await shape(page, 'Box').click();
  await page.getByRole('button', { name: 'Top' }).click();
  await page.keyboard.press('m');
  const box = (await page.getByTestId('viewport').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await expect(page.getByTestId('viewport')).toContainText('mm');
  await page.screenshot({ path: 'test-results/ruler.png' });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New design' }).click();
  await expect(count(page)).toHaveText('0 objects');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: /1 object/ }).click();
  await expect(count(page)).toHaveText('1 object');
});

test('rotate with the gizmo, then align', async ({ page }) => {
  await shape(page, 'Box').click();
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  const box = (await page.getByTestId('viewport').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(x + from[0], y + from[1], { steps: 2 });
    await page.mouse.down();
    await page.mouse.move(x + to[0], y + to[1], { steps: 8 });
    await page.mouse.up();
  };

  await page.getByRole('button', { name: 'Rotate' }).click();
  await drag([48, 48], [-48, 48]);
  // Z is the third rotation field, after the position fields.
  await expect(field(page, 'Z', 1)).not.toHaveValue('0');

  await shape(page, 'Sphere').click();
  await page.keyboard.press('Control+a');
  await inspector(page).getByRole('button', { name: 'Align X center' }).click();
  await page.locator('aside').last().getByRole('heading', { name: '2 shapes' }).waitFor();
  await page.screenshot({ path: 'test-results/aligned.png' });
});

test('resize with the knobs and place on the ground', async ({ page }) => {
  await shape(page, 'Box').click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');

  const drag = async (knob: string, dx: number, dy: number) => {
    const at = (await page.getByTestId(`knob-${knob}`).boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.screenshot({ path: 'test-results/knobs.png' });
    await page.mouse.up();
  };
  const value = async (label: string) => Number(await field(page, label).inputValue());

  // Right-hand edge: only the width changes, and the left side stays at -10.
  await drag('1,0,-1', 60, 20);
  const width = await value('Width');
  expect(width).toBeGreaterThan(20);
  await expect(field(page, 'Depth')).toHaveValue('20');
  await expect(field(page, 'Height')).toHaveValue('20');
  expect((await value('X')) - width / 2).toBeCloseTo(-10);

  // A corner changes width and depth together.
  await drag('1,-1,-1', 40, 40);
  expect(await value('Depth')).not.toBe(20);
  await expect(field(page, 'Height')).toHaveValue('20');

  // The top knob changes the height and keeps the underside on the ground.
  await drag('0,0,1', 0, -60);
  const height = await value('Height');
  expect(height).toBeGreaterThan(20);
  expect((await value('Z')) - height / 2).toBeCloseTo(0);

  // Shift scales all three sides by the same factor.
  const before = [await value('Width'), await value('Depth'), height];
  await page.keyboard.down('Shift');
  await drag('0,0,1', 0, -30);
  await page.keyboard.up('Shift');
  const factor = (await value('Height')) / height;
  expect(factor).toBeGreaterThan(1);
  expect((await value('Width')) / before[0]).toBeCloseTo(factor, 3);
  expect((await value('Depth')) / before[1]).toBeCloseTo(factor, 3);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(field(page, 'Height')).toHaveValue(String(height));

  await setField(page, 'Z', 55);
  await page.getByRole('button', { name: 'Place on ground' }).click();
  await expect(field(page, 'Z')).toHaveValue(String(height / 2));

  // A tilted box rests on its lowest edge.
  await setField(page, 'X', 45, 1);
  await setField(page, 'Z', 80);
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('d');
  await expect(field(page, 'Z')).not.toHaveValue('80');
  const depth = await value('Depth');
  expect(await value('Z')).toBeCloseTo(((depth + height) / 2) * Math.SQRT1_2, 3);
  await page.screenshot({ path: 'test-results/tilted.png' });
});

test('mirror mode flips the selection with an arrow per axis', async ({ page }) => {
  await shape(page, 'Box').click();
  await setField(page, 'X', 30, 1);
  await page.getByRole('button', { name: 'Mirror', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Mirror [XYZ]$/ })).toHaveCount(3);
  await page.screenshot({ path: 'test-results/mirror.png' });

  // Mirroring a box tilted about X in Y or Z reverses the tilt.
  await page.getByRole('button', { name: 'Mirror Y' }).click();
  await expect(field(page, 'X', 1)).toHaveValue('-30');
  await page.getByRole('button', { name: 'Mirror Z' }).click();
  await expect(field(page, 'X', 1)).toHaveValue('30');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Mirror Y' })).toBeHidden();
});

test('align mode lines shapes up on every axis', async ({ page }) => {
  await shape(page, 'Box').click();
  await setField(page, 'Width', 40);
  await shape(page, 'Sphere').click();
  await setField(page, 'Y', 30);
  await setField(page, 'Z', 40);
  await page.getByRole('button', { name: 'Align', exact: true }).click();
  const dot = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(dot('Align left')).toBeHidden();
  await page.keyboard.press('Control+a');
  await expect(page.getByTestId('viewport').getByRole('button', { name: /^Align / })).toHaveCount(9);
  await page.screenshot({ path: 'test-results/align-mode.png' });

  await dot('Align left').click();
  await dot('Align back').click();
  await dot('Align bottom').click();
  await page.screenshot({ path: 'test-results/align-done.png' });

  // Both now start at the same X and Z and end at the same Y.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<{ position: number[]; size: number[] }[]>((resolve) => {
          indexedDB.open('thinker-cad').onsuccess = (e) => {
            const db = (e.target as IDBOpenDBRequest).result;
            db.transaction('projects').objectStore('projects').getAll().onsuccess = (r) =>
              resolve((r.target as IDBRequest).result[0].doc.nodes);
          };
        }),
    );
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  const edge = async (axis: number, side: number) =>
    (await stored()).map((n) => n.position[axis] + (side * n.size[axis]) / 2);
  for (const [axis, side] of [[0, -1], [1, 1], [2, -1]]) {
    const [a, b] = await edge(axis, side);
    expect(a).toBeCloseTo(b, 3);
  }
});
