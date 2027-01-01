import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const DATA = 'node_modules/.cache/e2e-data';
const ADMIN = ['boss', 'test-admin-password'] as const;

// The tests share one server and its files.
test.describe.configure({ mode: 'serial' });

async function signIn(page: Page, name: string, password: string) {
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function makeWorkspace(page: Page, name: string) {
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.locator('aside').first().getByRole('button', { name: 'Box' }).click();
  await page.getByLabel('Project name').fill(name);
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
}

const home = (page: Page) => page.getByRole('button', { name: 'Thinker CAD' }).click();

test('every account has its own workspaces and settings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await signIn(page, ADMIN[0], 'wrong-password');
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password');
  await signIn(page, ...ADMIN);
  await expect(page.getByTestId('account')).toContainText('boss');
  await expect(page.getByTestId('account')).toContainText('admin');
  await makeWorkspace(page, 'Admin plan');
  await page.getByLabel('Snap grid').selectOption('5');
  await expect(async () => {
    const text = await readFile(`${DATA}/accounts/admin/settings.json`, 'utf8');
    expect(JSON.parse(text).snap).toBe(5);
  }).toPass();
  await home(page);
  await page.getByRole('button', { name: 'Sign out' }).click();

  // A new account starts empty, with its own settings.
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill('Maria');
  await page.getByLabel('Password', { exact: true }).fill('marias-password');
  await page.getByLabel('Repeat password').fill('something else');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('alert')).toHaveText('The passwords do not match');
  await page.getByLabel('Repeat password').fill('marias-password');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByTestId('account')).toHaveText('Maria');
  await expect(page.getByText('No workspaces yet')).toBeVisible();
  await makeWorkspace(page, 'Marias part');
  await expect(page.getByLabel('Snap grid')).toHaveValue('1');

  // Stored hashed, never as typed.
  const users = await readFile(`${DATA}/users.json`, 'utf8');
  expect(users).toContain('Maria');
  expect(users).not.toContain('marias-password');

  await home(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, ...ADMIN);
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('img', { name: 'Preview of Admin plan' })).toBeVisible();

  // Still signed in after a reload.
  await page.reload();
  await expect(page.getByTestId('account')).toContainText('boss');
  expect(errors).toEqual([]);
});

test('an ended session asks for the password again and then saves', async ({ page, context }) => {
  await page.goto('/');
  await signIn(page, ...ADMIN);
  await page.getByRole('button', { name: 'Open Admin plan' }).click();
  await expect(page.getByTestId('object-count')).toHaveText('1 object');
  await context.clearCookies();
  await page.locator('aside').first().getByRole('button', { name: 'Sphere', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Your session ended');
  await signIn(page, ...ADMIN);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.reload();
  await expect(page.getByTestId('object-count')).toHaveText('2 objects');
});

test('the server keeps accounts apart and refuses harmful requests', async ({ playwright, baseURL }) => {
  const visitor = await playwright.request.newContext({ baseURL });
  expect((await visitor.get('/api/workspaces')).status()).toBe(401);
  expect((await visitor.get('/api/settings')).status()).toBe(401);

  const login = await visitor.post('/api/login', {
    data: { username: 'maria', password: 'marias-password' },
  });
  expect(login.headers()['set-cookie']).toMatch(/HttpOnly; SameSite=Strict/);
  const { user } = await login.json();
  const headers = { 'X-User': user.id };
  const [adminFile] = await readdir(`${DATA}/accounts/admin/workspaces`);
  const adminId = adminFile.replace('.json', '');
  expect((await visitor.get(`/api/workspaces/${adminId}`, { headers })).status()).toBe(404);
  // A page opened for one account cannot write into another.
  expect((await visitor.get('/api/workspaces', { headers: { 'X-User': 'admin' } })).status()).toBe(401);

  const put = (path: string, data: string, type = 'application/json') =>
    visitor.put(path, { data, headers: { ...headers, 'Content-Type': type } });
  const workspace = JSON.stringify({ format: 'thinker-cad', id: 'abc' });
  // A form on another website can only send types like this one.
  expect((await put('/api/workspaces/abc', workspace, 'text/plain')).status()).toBe(415);
  expect((await put('/api/workspaces/other', workspace)).status()).toBe(400);
  expect((await put('/api/workspaces/abc', '{')).status()).toBe(400);
  expect((await visitor.get('/api/workspaces/..%2Fsettings', { headers })).status()).toBe(404);
  expect((await visitor.get('/..%2Fpackage.json')).status()).toBe(404);
  expect((await visitor.get('/%E0%A4%A')).status()).toBe(400);

  const register = (username: string) =>
    visitor.post('/api/register', { data: { username, password: 'long-enough' } });
  expect((await register('BOSS')).status()).toBe(409);
  expect((await register('MARIA')).status()).toBe(409);
  expect((await register('../x')).status()).toBe(400);

  // Guessing is cut off.
  const guess = () => visitor.post('/api/login', { data: { username: 'nobody', password: 'x' } });
  for (let i = 0; i < 10; i++) expect((await guess()).status()).toBe(401);
  expect((await guess()).status()).toBe(429);
  await visitor.dispose();
});

test('registration can be off, old files go to the admin, and a password is required', async ({ playwright }) => {
  const dir = 'node_modules/.cache/e2e-closed';
  await rm(dir, { recursive: true, force: true });
  await mkdir(`${dir}/workspaces`, { recursive: true });
  await writeFile(`${dir}/workspaces/old.json`, '{"format":"thinker-cad","id":"old"}');
  const env = { ...process.env, DATA_DIR: dir, PORT: '4321' };

  const refused = spawnSync('node', ['server/index.mjs'], { env: { ...env, ADMIN_PASSWORD: '' }, timeout: 10_000 });
  expect(refused.status).toBe(1);
  expect(String(refused.stderr)).toContain('ADMIN_PASSWORD');

  const server = spawn('node', ['server/index.mjs'], { env: { ...env, ADMIN_PASSWORD: 'closed-password' } });
  try {
    const client = await playwright.request.newContext({ baseURL: 'http://127.0.0.1:4321' });
    await expect.poll(() => client.get('/api/health').then((r) => r.status(), () => 0)).toBe(200);
    expect(await (await client.get('/api/session')).json()).toEqual({ user: null, registration: false });
    const register = await client.post('/api/register', { data: { username: 'eve', password: 'long-enough' } });
    expect(register.status()).toBe(403);
    await client.post('/api/login', { data: { username: 'admin', password: 'closed-password' } });
    const list = await client.get('/api/workspaces', { headers: { 'X-User': 'admin' } });
    expect((await list.json()).map((w: { id: string }) => w.id)).toEqual(['old']);
    await client.dispose();
  } finally {
    server.kill();
  }
});
