import { HttpError, email } from './validation.js';

const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
export const randomHex = (length) => hex(crypto.getRandomValues(new Uint8Array(length)));
export const digest = async (value) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const cookieName = (env) => env.NEXUS_LOCAL === '1' ? 'nexus_local' : '__Host-nexus_session';
const lifetime = 8 * 60 * 60;

export const passwordHash = (password, salt) => digest(salt + ':' + password);

function accounts(env) {
  const list = JSON.parse(env.ADMIN_ACCOUNTS || '[]');
  if (!Array.isArray(list)) throw new Error('Invalid account configuration');
  return list.filter((item) => item && typeof item.email === 'string' &&
    /^[a-f0-9]{32}$/.test(item.salt) && /^[a-f0-9]{64}$/.test(item.hash));
}

function compareHashes(actual, expected) {
  let difference = 0;
  for (let index = 0; index < 64; index++) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function session(request, env) {
  const cookie = (request.headers.get('cookie') || '').split(/;\s*/).find((entry) => entry.startsWith(cookieName(env) + '='));
  const value = cookie?.split('=')[1];
  if (!value || !/^[a-f0-9]{64}$/.test(value)) return null;
  const token = await digest(value);
  const row = await env.DB.prepare('SELECT email, verifier, expires FROM sessions WHERE token = ?').bind(token).first();
  if (!row || row.expires <= Date.now() || !accounts(env).some((account) => account.email === row.email && account.hash === row.verifier)) return null;
  return { email: row.email, token };
}

function makeCookie(env, value, age) {
  return cookieName(env) + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age +
    (env.NEXUS_LOCAL === '1' ? '' : '; Secure');
}

export async function signIn(data, request, env) {
  let address;
  try { address = email(data.email); } catch { address = ''; }
  const password = data.password;
  if (typeof password !== 'string' || !/^[a-f0-9]{48}$/.test(password)) {
    throw new HttpError(401, 'Correo o contraseña incorrectos.');
  }
  const account = accounts(env).find((item) => item.email === address);
  const actual = await passwordHash(password, account?.salt || '0'.repeat(32));
  if (!compareHashes(actual, account?.hash || '0'.repeat(64)) || !account) {
    throw new HttpError(401, 'Correo o contraseña incorrectos.');
  }
  const previous = await session(request, env);
  const value = randomHex(32);
  const token = await digest(value);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires <= ? OR token = ?').bind(now, previous?.token || ''),
    env.DB.prepare('INSERT INTO sessions(token, email, verifier, expires) VALUES (?, ?, ?, ?)').bind(token, address, account.hash, now + lifetime * 1000)
  ]);
  return { cookie: makeCookie(env, value, lifetime), email: address };
}

export async function signOut(env, current) {
  await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(current.token).run();
  return makeCookie(env, '', 0);
}

export async function limit(request, env, key, maximum) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const scope = await digest(key + ':' + ip);
  const bucket = Math.floor(Date.now() / 900000);
  const [, result] = await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits WHERE bucket < ?').bind(bucket - 1),
    env.DB.prepare(`INSERT INTO rate_limits(scope, bucket, count) VALUES (?, ?, 1)
      ON CONFLICT(scope, bucket) DO UPDATE SET count = min(rate_limits.count + 1, ?)
      RETURNING count`).bind(scope, bucket, maximum + 1)
  ]);
  if (result.results[0].count > maximum) throw new HttpError(429, 'Demasiados intentos. Intenta de nuevo más tarde.');
}
