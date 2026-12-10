import crypto from 'node:crypto';

const SESSION_DAYS = 30;
export const COOKIE = 'rc_session';

// ---- Kata laluan: scrypt (terbina dalam Node), format "scrypt$salt$hash" ----
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [alg, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---- Sesi: token rawak dalam kuki HttpOnly; hanya hash disimpan dalam DB ----
export function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
  return { token, expires };
}

export function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function userFromToken(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.school, u.plan, u.plan_expires_at, u.is_admin, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    )
    .get(sha256(token));
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    destroySession(db, token);
    return null;
  }
  delete row.expires_at;
  return row;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(token, expires, secure) {
  const attrs = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Expires=${new Date(expires).toUTCString()}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function clearCookie(secure) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure ? '; Secure' : ''}`;
}

/** Pelan berkesan: 'pro' hanya jika langganan belum tamat. */
export function effectivePlan(user) {
  if (user.plan === 'pro' && user.plan_expires_at && user.plan_expires_at > new Date().toISOString()) return 'pro';
  return 'free';
}

// ---- Had cubaan log masuk ringkas (dalam memori, setiap IP+e-mel) ----
const attempts = new Map();
export function tooManyAttempts(key, { max = 8, windowMs = 15 * 60e3 } = {}) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (!rec || now - rec.first > windowMs) return false;
  return rec.count >= max;
}
export function recordFailure(key) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (!rec || now - rec.first > 15 * 60e3) attempts.set(key, { first: now, count: 1 });
  else rec.count++;
  if (attempts.size > 10000) attempts.clear();
}
export function clearFailures(key) {
  attempts.delete(key);
}
