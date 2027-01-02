import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.getByRole('button', { name: 'New workspace' }).click();
  await expect(count(page)).toHaveText('0 objects');
});

test.afterEach(() => expect(errors).toEqual([]));

const count = (page: Page) => page.getByTestId('object-count');
const inspector = (page: Page) => page.getByTestId('inspector');
const field = (page: Page, label: string, nth = 0) =>
  inspector(page).locator('label', { hasText: label }).nth(nth).locator('input');
const shape = (page: Page, name: string) =>
  page.locator('aside').first().getByRole('button', { name, exact: true });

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

test('ruler and switching workspaces', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Thinker CAD' }).click();
  await page.getByRole('button', { name: 'New workspace' }).click();
  await expect(count(page)).toHaveText('0 objects');
  await page.goBack();
  await page.getByRole('listitem').filter({ hasText: '1 object' }).getByRole('button', { name: /^Open/ }).click();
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
  // Seen from the top, the Z ring is a circle of 75 pixels around the shape; 105 is further out.
  const on = (radius: number, degrees: number): [number, number] => [
    radius * Math.cos((degrees * Math.PI) / 180),
    -radius * Math.sin((degrees * Math.PI) / 180),
  ];
  const angle = page.getByRole('textbox', { name: 'Rotate Z', exact: true });
  // Z is the third rotation field, after the position fields.
  const rotation = field(page, 'Z', 1);
  await expect(angle).toHaveValue('0');

  // Pulled outwards from the ring, it turns by single degrees.
  await drag(on(75, 20), on(105, 53));
  await expect(angle).toHaveValue('33');
  await expect(rotation).toHaveValue('33');
  // Along the ring it lands on multiples of 45°, whatever the angle was before.
  await drag(on(75, 20), on(75, 75));
  await expect(angle).toHaveValue('90');
  await expect(rotation).toHaveValue('90');
  // Further than half way round.
  await drag(on(75, 20), on(115, 150));
  await drag(on(75, 150), on(115, 260));
  await expect(angle).toHaveValue('-30');
  // Out and back in during one drag: what counts is where the pointer is.
  await page.mouse.move(x + on(75, 20)[0], y + on(75, 20)[1]);
  await page.mouse.down();
  await page.mouse.move(x + on(110, 63)[0], y + on(110, 63)[1], { steps: 8 });
  await expect(angle).toHaveValue('13');
  await page.screenshot({ path: 'test-results/rings-drag.png' });
  await page.mouse.move(x + on(70, 63)[0], y + on(70, 63)[1], { steps: 4 });
  await expect(angle).toHaveValue('0');
  await page.mouse.up();

  await angle.fill('12.5');
  await angle.press('Enter');
  await expect(rotation).toHaveValue('12.5');
  await angle.fill('70');
  // Clicking into the view applies it as well.
  await page.mouse.click(x, y);
  await expect(rotation).toHaveValue('70');
  await page.screenshot({ path: 'test-results/rings-top.png' });
  await page.keyboard.press('Control+z');
  await expect(rotation).toHaveValue('12.5');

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
    // The knobs move with the next frame drawn; read their position only after that.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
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
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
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

test('the start page previews, renames and deletes workspaces', async ({ page }) => {
  await shape(page, 'Box').click();
  await shape(page, 'Sphere').click();
  // Leave at once: the change still waiting for autosave must not be lost.
  await page.getByRole('button', { name: 'Thinker CAD' }).click();
  const card = page.getByRole('listitem');
  await expect(card).toContainText('2 objects');
  await expect(card.getByRole('img', { name: /^Preview of/ })).toBeVisible();

  await card.getByRole('button', { name: /^Rename/ }).click();
  await page.getByLabel('Workspace name').fill('Robot');
  await page.getByLabel('Workspace name').press('Enter');
  await expect(card.getByRole('heading')).toHaveText('Robot');

  // Sharing downloads the workspace in a form the editor can open again.
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Share Robot' }).click();
  const shared = await download;
  expect(shared.suggestedFilename()).toBe('Robot.tcad.json');
  const json = JSON.parse(await readFile(await shared.path(), 'utf8'));
  expect([json.format, json.name, json.nodes.length]).toEqual(['thinker-cad', 'Robot', 2]);

  await page.getByRole('button', { name: 'New workspace' }).click();
  await expect(count(page)).toHaveText('0 objects');
  await page.getByRole('button', { name: 'Thinker CAD' }).click();
  await expect(card).toHaveCount(2);
  await page.reload();
  await expect(card.getByRole('img', { name: 'Preview of Robot' })).toBeVisible();
  await page.screenshot({ path: 'test-results/start-page.png' });

  // Cancelling keeps the workspace; confirming removes it for good.
  const remove = page.getByRole('button', { name: 'Delete Untitled design' });
  page.once('dialog', (d) => void d.dismiss());
  await remove.click();
  await expect(card).toHaveCount(2);
  page.once('dialog', (d) => void d.accept());
  await remove.click();
  await expect(card).toHaveCount(1);
  await page.reload();
  await expect(card).toHaveCount(1);

  // Merely looking at a workspace, even twice in a row, does not change when it was last edited.
  const edited = await card.locator('p').textContent();
  await page.waitForTimeout(1100);
  for (let visit = 0; visit < 2; visit++) {
    await page.getByRole('button', { name: 'Open Robot' }).click();
    await expect(count(page)).toHaveText('2 objects');
    await expect(page.getByLabel('Project name')).toHaveValue('Robot');
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Thinker CAD' }).click();
    await expect(card.locator('p')).toHaveText(edited!);
  }
});

test('clicking a size label lets you type the value', async ({ page }) => {
  await shape(page, 'Box').click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  const label = (name: string) => page.getByTestId(`dimension-${name}`);
  const typed = (name: string) => page.getByTestId('viewport').getByRole('textbox', { name });

  // Width grows about the centre.
  await label('width').click();
  await typed('Width').fill('30');
  await typed('Width').press('Enter');
  await expect(field(page, 'Width')).toHaveValue('30');
  await expect(field(page, 'X')).toHaveValue('0');

  // Escape changes nothing.
  await label('depth').click();
  await typed('Depth').fill('99');
  await typed('Depth').press('Escape');
  await expect(typed('Depth')).toBeHidden();
  await expect(field(page, 'Depth')).toHaveValue('20');

  // Clicking elsewhere applies; a comma works, and the underside stays on the ground.
  await label('height').click();
  await typed('Height').fill('35,5');
  await page.screenshot({ path: 'test-results/typing.png' });
  await page.getByTestId('object-count').click();
  await expect(field(page, 'Height')).toHaveValue('35.5');
  await expect(field(page, 'Z')).toHaveValue('17.75');

  // Knobs are for dragging only.
  await page.getByTestId('knob-0,0,1').dblclick();
  await expect(typed('Height')).toBeHidden();
});

test('a selected shape shows its sizes', async ({ page }) => {
  await shape(page, 'Box').click();
  await setField(page, 'Width', 30);
  await setField(page, 'Height', 12.5);
  await expect(page.getByTestId('dimension-width')).toHaveText('30 mm');
  await expect(page.getByTestId('dimension-depth')).toHaveText('20 mm');
  await expect(page.getByTestId('dimension-height')).toHaveText('12.5 mm');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.screenshot({ path: 'test-results/dimensions.png' });

  // From straight above, the height has no visible edge to sit on.
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await expect(page.getByTestId('dimension-height')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.locator('body').press('Escape');
  await expect(page.getByTestId('dimension-width')).toBeHidden();
});

test('ring and bevel are set with sliders or typed numbers', async ({ page }) => {
  await shape(page, 'Ring').click();
  const input = (name: string) => inspector(page).getByRole('textbox', { name, exact: true });
  const slider = (name: string) => inspector(page).getByRole('slider', { name: `${name} slider` });
  const type = async (name: string, value: string) => {
    await input(name).fill(value);
    await input(name).press('Enter');
  };

  await type('Radius', '25');
  await expect(field(page, 'Width')).toHaveValue('50');
  await type('Wall', '8');
  await slider('Resolution').fill('6');
  await expect(input('Resolution')).toHaveValue('6');
  await type('Resolution', '48');
  await expect(slider('Resolution')).toHaveValue('48');

  await type('Bevel', '1,5');
  await expect(slider('Bevel')).toHaveValue('1.5');
  await slider('Roundness').fill('1');
  await expect(input('Roundness')).toHaveValue('1');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.screenshot({ path: 'test-results/ring.png' });

  // Text goes through the slow method, which still has to arrive.
  await shape(page, 'Text').click();
  await type('Bevel', '0.3');
  await expect(page.getByRole('status')).toHaveText('', { timeout: 20000 });
  await shape(page, 'Box').click();
  await type('Bevel', '4');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.screenshot({ path: 'test-results/bevel.png' });
});

test('shift-drag selects an area and escape returns to moving', async ({ page }) => {
  await shape(page, 'Box').click();
  await shape(page, 'Sphere').click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  const heading = (name: string) => inspector(page).getByRole('heading', { name });
  const area = (await page.getByTestId('viewport').boundingBox())!;
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.keyboard.down('Shift');
    await page.mouse.move(area.x + area.width * from[0], area.y + area.height * from[1]);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * to[0], area.y + area.height * to[1], { steps: 8 });
  };
  const release = async () => {
    await page.mouse.up();
    await page.keyboard.up('Shift');
  };
  await page.locator('body').press('Escape');
  await expect(heading('Properties')).toBeVisible();

  // A rectangle over empty ground selects nothing.
  await drag([0.05, 0.85], [0.2, 0.95]);
  await release();
  await expect(heading('Properties')).toBeVisible();

  await drag([0.15, 0.15], [0.9, 0.85]);
  await expect(page.getByTestId('selection-box')).toBeVisible();
  await page.screenshot({ path: 'test-results/box-select.png' });
  await release();
  await expect(page.getByTestId('selection-box')).toBeHidden();
  await expect(heading('2 shapes')).toBeVisible();

  // From rotate, and from another mode, Escape goes back to moving and keeps the selection.
  const move = page.getByRole('button', { name: 'Move', exact: true });
  for (const other of ['Rotate', 'Mirror']) {
    await page.getByRole('button', { name: other, exact: true }).click();
    await expect(move).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    await expect(heading('2 shapes')).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(heading('Properties')).toBeVisible();
});

test('dragging a corner of a merged shape leaves the other side alone', async ({ page }) => {
  await shape(page, 'Box').click();
  await shape(page, 'Box').click();
  // An offset that is not on the grid gives the merged shape a fractional depth.
  await setField(page, 'Y', 12.3);
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: 'Union' }).click();
  await expect(count(page)).toHaveText('1 object');
  await expect(field(page, 'Depth')).toHaveValue('32.3');
  await page.getByRole('button', { name: 'Top', exact: true }).click();

  // The knobs move with the next frame drawn; read their position only after that.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  // Seen from above, a sideways drag moves along X only.
  const knob = (await page.getByTestId('knob-1,-1,-1').boundingBox())!;
  const [x, y] = [knob.x + knob.width / 2, knob.y + knob.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 8 });
  await page.mouse.up();
  await expect(field(page, 'Width')).not.toHaveValue('40');
  await expect(field(page, 'Depth')).toHaveValue('32.3');
});

test('the additional shapes can be added and configured', async ({ page }) => {
  // The torus last, so that it is still selected further down.
  const names = ['Pyramid', 'Triangle', 'Hemisphere', 'Polygon', 'Star', 'Torus'];
  for (const name of names) await shape(page, name).click();
  await expect(count(page)).toHaveText('6 objects');
  const input = (name: string) => inspector(page).getByRole('textbox', { name, exact: true });
  const type = async (name: string, value: string) => {
    await input(name).fill(value);
    await input(name).press('Enter');
  };
  // A thicker tube makes the torus higher without sinking it into the ground.
  await type('Tube', '8');
  await expect(field(page, 'Height')).toHaveValue('8');
  await expect(field(page, 'Z')).toHaveValue('4');
  await expect(input('Bevel')).toHaveCount(0);

  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.screenshot({ path: 'test-results/shapes-more.png' });

  await shape(page, 'Star').click();
  await type('Points', '7');
  await type('Inner %', '60');
  await expect(input('Points')).toHaveValue('7');
  await expect(input('Inner %')).toHaveValue('60');
});

test('threads are set up by metric size or by hand', async ({ page }) => {
  const input = (name: string) => inspector(page).getByRole('textbox', { name, exact: true });
  const size = inspector(page).getByLabel('Size');
  await shape(page, 'Female thread').click();
  await expect(size).toHaveValue('M10');
  await size.selectOption('M6');
  await expect(field(page, 'Depth')).toHaveValue('10');
  await expect(field(page, 'Height')).toHaveValue('5.2');
  // Not `field(page, 'Z')`, which would also find the "Size" menu.
  const z = inspector(page).locator('label', { hasText: /^Z$/ }).first().locator('input');
  await expect(z).toHaveValue('2.6');
  await inspector(page).getByLabel('Outside').selectOption('round');
  await expect(field(page, 'Width')).toHaveValue('10');

  await shape(page, 'Male thread').click();
  await input('Pitch').fill('2');
  await input('Pitch').press('Enter');
  await expect(size).toHaveValue('');
  await inspector(page).getByLabel('Left-hand thread').check();
  await size.selectOption('M8');
  await expect(field(page, 'Width')).toHaveValue('8');
  await expect(input('Pitch')).toHaveValue('1.25');

  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/threads.png' });
});

test('a gear is set up by teeth and module', async ({ page }) => {
  await shape(page, 'Gear').click();
  const input = (name: string) => inspector(page).getByRole('textbox', { name, exact: true });
  const type = async (name: string, value: string) => {
    await input(name).fill(value);
    await input(name).press('Enter');
  };
  await expect(input('Module')).toHaveValue('2');
  await type('Teeth', '30');
  // The module stays, so the gear grows.
  await expect(field(page, 'Width')).toHaveValue('64');
  await type('Module', '1.5');
  await expect(field(page, 'Width')).toHaveValue('48');
  await type('Bore', '10');
  await type('Helix °', '20');
  await expect(inspector(page)).toContainText('Pitch diameter 45 mm');
  await expect(inspector(page)).toContainText('opposite helix');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/gear.png' });
});

test('a click on empty space returns to moving, orbiting does not', async ({ page }) => {
  await shape(page, 'Box').click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  const move = page.getByRole('button', { name: 'Move', exact: true });
  const area = (await page.getByTestId('viewport').boundingBox())!;
  const [x, y] = [area.x + area.width * 0.1, area.y + area.height * 0.9];

  for (const other of ['Align', 'Mirror', 'Rotate']) {
    const button = page.getByRole('button', { name: other, exact: true });
    await button.click();

    // Dragging the view around keeps the mode and the selection.
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y - 20, { steps: 5 });
    await page.mouse.up();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(inspector(page).getByRole('heading', { name: 'Box' })).toBeVisible();

    await page.mouse.click(x, y);
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    await expect(inspector(page).getByRole('heading', { name: 'Properties' })).toBeVisible();
    await page.keyboard.press('Control+a');
  }
});

// Which size field points upwards after each turn.
for (const [turn, angle, upward] of [['X', 90, 'Depth'], ['Y', 90, 'Width'], ['X', 180, 'Height']] as const) {
  test(`resize points stay level after turning ${angle}° about ${turn}`, async ({ page }) => {
    await shape(page, 'Box').click();
    await setField(page, turn, angle, 1);
    await expect(page.getByTestId('save-state')).toHaveText('Saved');
    const drag = async (knob: string, dx: number, dy: number) => {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const at = (await page.getByTestId(`knob-${knob}`).boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width / 2 + dx, at.y + at.height / 2 + dy, { steps: 8 });
      await page.mouse.up();
    };
    const z = () => inspector(page).locator('label', { hasText: /^Z$/ }).first().locator('input').inputValue();
    const sizes = async () =>
      Object.fromEntries(
        await Promise.all(['Width', 'Depth', 'Height'].map(async (n) => [n, Number(await field(page, n).inputValue())])),
      );

    // Every underside point changes only level sides, and the shape stays on the ground.
    for (const knob of ['1,0,-1', '0,-1,-1', '1,-1,-1']) {
      const before = await sizes();
      await drag(knob, 45, 25);
      const after = await sizes();
      expect(after).not.toEqual(before);
      expect(after[upward]).toBe(before[upward]);
      expect(await z()).toBe('10');
    }

    // The top point changes only the upward side, and the underside stays where it is.
    const before = await sizes();
    await drag('0,0,1', 0, -60);
    const after = await sizes();
    expect(after[upward]).toBeGreaterThan(before[upward]);
    expect({ ...after, [upward]: 0 }).toEqual({ ...before, [upward]: 0 });
    expect(Number(await z()) - after[upward] / 2).toBeCloseTo(0);
  });
}

test('each axis keeps its own angle while turning', async ({ page }) => {
  await shape(page, 'Box').click();
  await page.getByRole('button', { name: 'Rotate' }).click();
  const angle = (axis: string) => page.getByRole('textbox', { name: `Rotate ${axis}`, exact: true });
  const type = async (axis: string, value: string) => {
    await angle(axis).fill(value);
    await angle(axis).press('Enter');
    await expect(angle(axis)).toHaveValue(value);
  };
  // Tipped over on its side, it can still be turned about every axis.
  await type('Y', '90');
  await type('Z', '30');
  await type('X', '45');
  await type('Y', '-20');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/rings.png' });
});

test('a hemisphere looks like a dome', async ({ page }) => {
  await shape(page, 'Hemisphere').click();
  await expect(field(page, 'Height')).toHaveValue('10');
  await expect(inspector(page).getByRole('textbox', { name: 'Bevel', exact: true })).toHaveValue('0');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/dome.png' });
});

test('place on ground stacks onto the object beneath', async ({ page }) => {
  const place = page.getByRole('button', { name: 'Place on ground' });
  await shape(page, 'Box').click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await shape(page, 'Cylinder').click();
  await setField(page, 'X', 0);
  await setField(page, 'Z', 60);
  await place.click();
  // On top of the 20 mm box.
  await expect(field(page, 'Z')).toHaveValue('30');
  await place.click();
  await expect(field(page, 'Z')).toHaveValue('30');
  // Moved off the box, it goes all the way down.
  await setField(page, 'X', 50);
  await place.click();
  await expect(field(page, 'Z')).toHaveValue('10');

  // A selected stack in the air lands as a stack.
  await setField(page, 'X', 0);
  await setField(page, 'Z', 80);
  // Take the focus out of the field, then use the shortcuts.
  await place.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('d');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  await page.waitForTimeout(1000);
  // The box went to the ground first, the cylinder onto it.
  await page.locator('aside').last().getByRole('heading').first().waitFor();
  await page.screenshot({ path: 'test-results/stacked.png' });
});

test('the build plate can be resized and stays that way', async ({ page }) => {
  const width = page.getByRole('spinbutton', { name: 'Plate' });
  const depth = page.getByRole('spinbutton', { name: '×' });
  await expect(width).toHaveValue('200');
  await width.fill('300');
  await width.press('Enter');
  await depth.fill('5');
  await depth.press('Enter');
  // Kept within sensible limits.
  await expect(depth).toHaveValue('20');
  await depth.fill('125');
  await depth.press('Enter');
  await page.waitForTimeout(500);
  await page.reload();
  await expect(width).toHaveValue('300');
  await expect(depth).toHaveValue('125');
  await page.getByRole('button', { name: 'Home' }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'test-results/plate.png' });
});

test('draw on a face with Sketch extrusion', async ({ page }) => {
  await shape(page, 'Box').click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  const view = page.getByTestId('viewport');
  const area = (await view.boundingBox())!;
  const start = () => shape(page, 'Sketch extrusion').dragTo(view);
  const create = page.getByRole('button', { name: 'Create' });
  const [x, y] = [area.x + area.width / 2, area.y + area.height / 2];
  const click = async (...points: [number, number][]) => {
    for (const [dx, dy] of points) await page.mouse.click(x + dx, y + dy);
  };

  await start();
  await expect(page.getByRole('heading', { name: 'Sketch extrusion' })).toBeVisible();
  await expect(create).toBeDisabled();
  await page.waitForTimeout(500);
  await click([-100, 80], [100, 80], [0, -90], [-100, 80]);
  await expect(page.getByText('The outline is closed.')).toBeVisible();
  await page.screenshot({ path: 'test-results/sketch.png' });
  // Undo takes back one line and leaves the design alone.
  await page.keyboard.press('Control+z');
  await expect(create).toBeDisabled();
  await expect(count(page)).toHaveText('1 object');
  await page.getByRole('button', { name: 'Clear' }).click();

  // Freehand: a rough ring that stops just short of its start closes itself.
  await page.getByLabel('Drawing grid').selectOption('2');
  const at = (degrees: number): [number, number] => [
    x + 90 * Math.cos((degrees * Math.PI) / 180),
    y + 90 * Math.sin((degrees * Math.PI) / 180),
  ];
  await page.mouse.move(...at(0));
  await page.mouse.down();
  for (let degrees = 5; degrees <= 355; degrees += 5) await page.mouse.move(...at(degrees));
  await page.mouse.up();
  await expect(page.getByText('The outline is closed.')).toBeVisible();
  await page.screenshot({ path: 'test-results/sketch-free.png' });
  await create.click();
  await expect(count(page)).toHaveText('2 objects');
  await expect(field(page, 'Height')).toHaveValue('20');
  // It stands on top of the 20 mm box.
  await expect(inspector(page).locator('label', { hasText: /^Z$/ }).first().locator('input')).toHaveValue('30');
  await page.getByRole('button', { name: 'Home' }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test-results/sketch-made.png' });

  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await start();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(count(page)).toHaveText('2 objects');
});

test('the properties panel folds away and comes back', async ({ page }) => {
  await shape(page, 'Box').click();
  const view = page.getByTestId('viewport');
  const width = async () => (await view.boundingBox())!.width;
  const before = await width();
  await page.getByRole('button', { name: 'Hide properties' }).click();
  await expect(inspector(page)).toHaveCount(0);
  expect(await width()).toBeGreaterThan(before + 200);
  await page.screenshot({ path: 'test-results/folded.png' });

  // At the right-hand edge of the window.
  const show = page.getByRole('button', { name: 'Show properties' });
  const box = (await show.boundingBox())!;
  expect(box.x + box.width).toBeCloseTo(page.viewportSize()!.width, 0);
  await show.click();
  await expect(field(page, 'Width')).toHaveValue('20');

  // Drawing needs the panel, so it opens by itself.
  await page.getByRole('button', { name: 'Hide properties' }).click();
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await shape(page, 'Sketch extrusion').dragTo(view);
  await expect(page.getByRole('heading', { name: 'Sketch extrusion' })).toBeVisible();
});
