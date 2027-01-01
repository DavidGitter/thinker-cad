// Accounts, passwords and sessions. The admin comes from the environment; everyone else
// registers and is kept in users.json with a salted password hash.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { HttpError, readOptional, writeAtomic } from './util.mjs';

const hash = promisify(scrypt);

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const MAX_REGISTRATIONS = 20;
const NAME = /^[\w.-]{3,32}$/;
const COOKIE = 'thinker_session';

async function makeRecord(password) {
  const salt = randomBytes(16);
  return { salt: salt.toString('base64'), hash: (await hash(password, salt, 64)).toString('base64') };
}

async function matches(record, password) {
  const actual = await hash(password, Buffer.from(record.salt, 'base64'), 64);
  return timingSafeEqual(actual, Buffer.from(record.hash, 'base64'));
}

/** Counts attempts per key and refuses further ones for a while. */
function limiter(max) {
  const seen = new Map();
  const current = (key) => {
    const entry = seen.get(key);
    return entry && Date.now() < entry.until ? entry : undefined;
  };
  return {
    check(key) {
      if ((current(key)?.count ?? 0) >= max) {
        throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
      }
    },
    count(key) {
      if (seen.size > 10_000) seen.clear();
      const entry = current(key) ?? { count: 0, until: Date.now() + WINDOW_MS };
      entry.count++;
      seen.set(key, entry);
    },
    reset: (key) => seen.delete(key),
  };
}

export async function openAccounts({ dataDir, adminName, adminPassword, registration }) {
  if (!NAME.test(adminName)) {
    throw new Error('ADMIN_USERNAME needs 3 to 32 letters, digits, dots, dashes or underscores');
  }
  if (!adminPassword || adminPassword.length < 8) {
    throw new Error('Set ADMIN_PASSWORD to at least 8 characters');
  }
  const usersFile = join(dataDir, 'users.json');
  const users = JSON.parse((await readOptional(usersFile)) ?? '[]');
  const admin = { id: 'admin', name: adminName, ...(await makeRecord(adminPassword)) };
  // Compared against when a name is unknown, so that takes as long as a wrong password.
  const nobody = await makeRecord(randomBytes(16).toString('hex'));

  /** Hashed token → session. Kept in memory: a restart signs everyone out. */
  const sessions = new Map();
  const failures = limiter(MAX_FAILURES);
  const registrations = limiter(MAX_REGISTRATIONS);
  let writing = Promise.resolve();

  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const find = (name) =>
    same(name, admin.name) ? admin : users.find((user) => same(user.name, name));
  const publicUser = ({ id, name }) => ({ id, name, admin: id === admin.id });
  const digest = (token) => createHash('sha256').update(token).digest('base64');
  const tokenOf = (request) =>
    new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(request.headers.cookie ?? '')?.[1];

  function credentials(data) {
    const { username, password } = data ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 200) {
      throw new HttpError(400, 'Enter a username and a password');
    }
    return { username: username.trim(), password };
  }

  function cookie(request, value, maxAge) {
    const secure = request.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
  }

  function startSession(request, response, user) {
    for (const [key, session] of sessions) if (session.until < Date.now()) sessions.delete(key);
    const token = randomBytes(32).toString('base64url');
    sessions.set(digest(token), { user: publicUser(user), until: Date.now() + SESSION_MS });
    response.setHeader('Set-Cookie', cookie(request, token, SESSION_MS / 1000));
    return publicUser(user);
  }

  return {
    registration,

    userOf(request) {
      const token = tokenOf(request);
      const session = token && sessions.get(digest(token));
      return session && session.until > Date.now() ? session.user : null;
    },

    async login(request, response, data) {
      const { username, password } = credentials(data);
      const key = `${request.socket.remoteAddress} ${username.toLowerCase()}`;
      failures.check(key);
      // Counted before the slow comparison, so parallel guesses cannot slip past the limit.
      failures.count(key);
      const user = find(username);
      const right = await matches(user ?? nobody, password);
      if (!user || !right) throw new HttpError(401, 'Wrong username or password');
      failures.reset(key);
      return startSession(request, response, user);
    },

    async register(request, response, data) {
      if (!registration) throw new HttpError(403, 'Registration is turned off');
      const { username, password } = credentials(data);
      if (!NAME.test(username)) {
        throw new HttpError(400, 'Usernames are 3 to 32 letters, digits, dots, dashes or _');
      }
      if (password.length < 8) throw new HttpError(400, 'Passwords need at least 8 characters');
      const key = request.socket.remoteAddress;
      registrations.check(key);
      registrations.count(key);
      const record = await makeRecord(password);
      // One at a time, so two people cannot claim the same name at once.
      const added = writing.then(async () => {
        if (find(username)) throw new HttpError(409, 'That username is taken');
        const user = { id: randomBytes(16).toString('hex'), name: username, ...record };
        await writeAtomic(usersFile, JSON.stringify([...users, user], null, 2));
        users.push(user);
        return user;
      });
      writing = added.catch(() => {});
      return startSession(request, response, await added);
    },

    logout(request, response) {
      const token = tokenOf(request);
      if (token) sessions.delete(digest(token));
      response.setHeader('Set-Cookie', cookie(request, '', 0));
    },
  };
}
