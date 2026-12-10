// API olok-olok untuk VERSI DEMO (tanpa pelayan).
// Meniru laluan src/app.js dan menggunakan modul logik yang sama (takwim, planner,
// curriculum), dengan data disimpan dalam localStorage pelayar ini sahaja.
import { isIsoDate, isoDay, DAY_NAMES } from './lib/dates.js';
import { schoolWeeks, classOccurrences } from './lib/takwim.js';
import { distributeRpt, splitAcrossOccurrences, draftRph } from './lib/planner.js';
import { parseCurriculum, SAMPLE_CURRICULUM } from './lib/curriculum.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const KEY = 'rancangcikgu-demo-v1';
const FREE_CLASS_LIMIT = 2;
const PRICES = {
  monthly: { cents: 1190, days: 30, label: 'Pro Bulanan' },
  yearly: { cents: 11900, days: 365, label: 'Pro Tahunan' },
};
const RPH_FIELDS = ['tajuk', 'sk', 'sp', 'objektif', 'aktiviti', 'bbm', 'pentaksiran', 'refleksi'];
export const DEMO_EMAIL = 'demo@contoh.my';
export const DEMO_PASSWORD = 'demo1234';

// ---------------- Simpanan ----------------
function emptyState() {
  return { seq: 1, session: null, users: [], subjects: [], standards: [], takwim: [], holidays: [], classes: [], slots: [], rpt: [], rph: [] };
}
let S = emptyState();
function init() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      S = JSON.parse(raw);
      return;
    }
  } catch {
    /* localStorage tiada: guna memori */
  }
  seed();
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch {
    /* abaikan */
  }
}
export function resetDemo() {
  seed();
  S.session = S.users[0].id; // kekal log masuk sebagai akaun demo
  save();
}
const nextId = () => S.seq++;
const now = () => new Date().toISOString();

// ---------------- Data contoh ----------------
function seed() {
  S = emptyState();
  const uid = nextId();
  S.users.push({ id: uid, email: DEMO_EMAIL, password: DEMO_PASSWORD, name: 'Cikgu Aminah binti Ali', school: 'SK Taman Contoh', plan: 'free', plan_expires_at: null, created_at: now() });
  const sid = nextId();
  S.subjects.push({ id: sid, user_id: uid, name: 'Subjek Contoh' });
  insertStandards(sid, parseCurriculum(SAMPLE_CURRICULUM).rows);
  S.takwim.push({ user_id: uid, start_date: '2027-01-11', end_date: '2027-05-28' });
  S.holidays.push({ id: nextId(), user_id: uid, name: 'Cuti umum (contoh)', start_date: '2027-02-01', end_date: '2027-02-01' });
  S.holidays.push({ id: nextId(), user_id: uid, name: 'Cuti penggal (contoh)', start_date: '2027-03-15', end_date: '2027-03-19' });
  const c1 = nextId();
  const c2 = nextId();
  S.classes.push({ id: c1, user_id: uid, name: '4 Bestari', subject_id: sid }, { id: c2, user_id: uid, name: '4 Cemerlang', subject_id: sid });
  for (const [cid, day, s, e] of [[c1, 1, '07:30', '08:30'], [c1, 3, '10:00', '11:00'], [c2, 2, '08:30', '09:30'], [c2, 4, '11:00', '12:00']]) {
    S.slots.push({ id: nextId(), user_id: uid, class_id: cid, day, start_time: s, end_time: e });
  }
  generateRpt(uid, c1);
  generateRpt(uid, c2);
  const first = rphForWeek(uid, 1).entries[0];
  if (first) upsertRph(uid, { ...first, refleksi: '22/24 murid mencapai objektif. 2 murid perlu bimbingan lanjut.' });
  S.session = null;
}

// ---------------- Pembantu ----------------
const bad = (m) => new ApiError(400, m);
function str(v, name, { max = 200, required = true } = {}) {
  const s = v == null ? '' : String(v).trim();
  if (required && !s) throw bad(`${name} wajib diisi.`);
  if (s.length > max) throw bad(`${name} terlalu panjang (maks ${max} aksara).`);
  return s;
}
function int(v, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw bad(`${name} tidak sah.`);
  return n;
}
function time(v, name) {
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad(`${name} mesti dalam format HH:MM.`);
  return v;
}
function date(v, name) {
  if (!isIsoDate(v)) throw bad(`${name} tidak sah.`);
  return v;
}
function me() {
  const u = S.users.find((x) => x.id === S.session);
  if (!u) throw new ApiError(401, 'Sila log masuk.');
  return u;
}
const plan = (u) => (u.plan === 'pro' && u.plan_expires_at > now() ? 'pro' : 'free');
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, school: u.school, is_admin: false, plan: plan(u), plan_expires_at: u.plan_expires_at });
function own(list, uid, id, what) {
  const r = S[list].find((x) => x.id === id && x.user_id === uid);
  if (!r) throw new ApiError(404, `${what} tidak dijumpai.`);
  return r;
}
const standardsOf = (sid) => S.standards.filter((s) => s.subject_id === sid).sort((a, b) => a.position - b.position);
function insertStandards(sid, rows) {
  const old = new Set(standardsOf(sid).map((s) => s.id));
  S.standards = S.standards.filter((s) => s.subject_id !== sid);
  S.rpt = S.rpt.filter((r) => !old.has(r.standard_id));
  rows.forEach((r, i) => S.standards.push({ id: nextId(), subject_id: sid, position: i + 1, ...r }));
}
function getWeeks(uid) {
  const t = S.takwim.find((x) => x.user_id === uid);
  if (!t) return [];
  return schoolWeeks(t.start_date, t.end_date, S.holidays.filter((h) => h.user_id === uid));
}
function deleteClass(id) {
  const slotIds = new Set(S.slots.filter((s) => s.class_id === id).map((s) => s.id));
  S.classes = S.classes.filter((c) => c.id !== id);
  S.slots = S.slots.filter((s) => s.class_id !== id);
  S.rpt = S.rpt.filter((r) => r.class_id !== id);
  S.rph = S.rph.filter((r) => !slotIds.has(r.slot_id));
}
function generateRpt(uid, classId) {
  const c = own('classes', uid, classId, 'Kelas');
  const weeks = getWeeks(uid);
  if (!weeks.length) throw bad('Tetapkan Takwim (tarikh mula & tamat sesi) dahulu.');
  const slots = S.slots.filter((s) => s.class_id === c.id);
  if (!slots.length) throw bad('Kelas ini belum ada slot dalam Jadual Waktu.');
  const stds = standardsOf(c.subject_id);
  if (!stds.length) throw bad('Subjek kelas ini belum ada SK/SP. Isi di menu Kurikulum.');
  const p = distributeRpt(stds, weeks, slots);
  S.rpt = S.rpt.filter((r) => r.class_id !== c.id).concat(p.map((x) => ({ class_id: c.id, ...x })));
  return p.length;
}
function rphForWeek(uid, weekNo) {
  const weeks = getWeeks(uid);
  const week = weeks.find((w) => w.week_no === weekNo);
  if (!week) return { weeks, week: null, entries: [] };
  const slots = S.slots
    .filter((s) => s.user_id === uid)
    .map((sl) => {
      const c = S.classes.find((x) => x.id === sl.class_id);
      return { ...sl, class_name: c.name, subject_id: c.subject_id, subject_name: S.subjects.find((x) => x.id === c.subject_id)?.name };
    });
  const occ = classOccurrences([week], slots);
  const drafts = new Map();
  const hasRpt = new Map();
  for (const classId of new Set(occ.map((o) => o.slot.class_id))) {
    hasRpt.set(classId, S.rpt.some((r) => r.class_id === classId));
    const sps = S.rpt
      .filter((r) => r.class_id === classId && r.week_no === weekNo)
      .map((r) => S.standards.find((s) => s.id === r.standard_id))
      .filter(Boolean)
      .sort((a, b) => a.position - b.position);
    const classOcc = occ.filter((o) => o.slot.class_id === classId);
    const parts = splitAcrossOccurrences(sps, classOcc.length);
    classOcc.forEach((o, i) => drafts.set(`${o.slot.id}|${o.date}`, parts[i]));
  }
  const entries = occ.map((o) => {
    const key = `${o.slot.id}|${o.date}`;
    const base = { slot_id: o.slot.id, date: o.date, day: o.slot.day, start_time: o.slot.start_time, end_time: o.slot.end_time, class_id: o.slot.class_id, class_name: o.slot.class_name, subject_name: o.slot.subject_name };
    const s = S.rph.find((r) => r.slot_id === o.slot.id && r.date === o.date);
    if (s) return { ...base, saved: true, ...Object.fromEntries(RPH_FIELDS.map((f) => [f, s[f]])) };
    return { ...base, saved: false, rpt_missing: !hasRpt.get(o.slot.class_id), ...draftRph(drafts.get(key) || []) };
  });
  return { weeks, week, entries };
}
function upsertRph(uid, e) {
  const row = { user_id: uid, slot_id: e.slot_id, date: e.date, updated_at: now() };
  for (const f of RPH_FIELDS) row[f] = str(e[f], f, { max: 5000, required: false });
  S.rph = S.rph.filter((r) => !(r.slot_id === e.slot_id && r.date === e.date)).concat(row);
}

// ---------------- Laluan ----------------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

on('GET', '/api/me', () => {
  const u = S.users.find((x) => x.id === S.session);
  if (!u) return { user: null, appName: 'RancangCikgu', prices: PRICES, limits: { freeClassLimit: FREE_CLASS_LIMIT } };
  const cls = S.classes.filter((c) => c.user_id === u.id);
  return {
    user: publicUser(u), appName: 'RancangCikgu', limits: { freeClassLimit: FREE_CLASS_LIMIT },
    counts: {
      subjects: S.subjects.filter((s) => s.user_id === u.id).length,
      classes: cls.length,
      slots: S.slots.filter((s) => s.user_id === u.id).length,
      rpt: S.rpt.filter((r) => cls.some((c) => c.id === r.class_id)).length,
      takwim: S.takwim.some((t) => t.user_id === u.id) ? 1 : 0,
    },
  };
});
on('POST', '/api/auth/register', (b) => {
  const email = str(b.email, 'E-mel', { max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('E-mel tidak sah.');
  if (String(b.password || '').length < 8) throw bad('Kata laluan mesti sekurang-kurangnya 8 aksara.');
  if (b.agree !== true) throw bad('Sila bersetuju dengan Terma & Dasar Privasi.');
  if (S.users.some((u) => u.email === email)) throw new ApiError(409, 'E-mel ini sudah didaftarkan.');
  const u = { id: nextId(), email, password: String(b.password), name: str(b.name, 'Nama', { max: 120 }), school: str(b.school, 'Sekolah', { max: 160, required: false }), plan: 'free', plan_expires_at: null, created_at: now() };
  S.users.push(u);
  S.session = u.id;
  return { user: publicUser(u) };
});
on('POST', '/api/auth/login', (b) => {
  const u = S.users.find((x) => x.email === String(b.email || '').trim().toLowerCase());
  if (!u || u.password !== String(b.password || '')) throw new ApiError(401, 'E-mel atau kata laluan salah.');
  S.session = u.id;
  return { user: publicUser(u) };
});
on('POST', '/api/auth/logout', () => {
  S.session = null;
  return { ok: true };
});
on('PUT', '/api/me', (b) => {
  const u = me();
  u.name = str(b.name, 'Nama', { max: 120 });
  u.school = str(b.school, 'Sekolah', { max: 160, required: false });
  return { ok: true };
});
on('POST', '/api/me/password', (b) => {
  const u = me();
  if (u.password !== String(b.current || '')) throw bad('Kata laluan semasa salah.');
  if (String(b.next || '').length < 8) throw bad('Kata laluan baharu mesti 8–200 aksara.');
  u.password = String(b.next);
  return { ok: true };
});
on('DELETE', '/api/me', (b) => {
  const u = me();
  if (u.password !== String(b?.password || '')) throw bad('Kata laluan salah.');
  for (const c of S.classes.filter((x) => x.user_id === u.id)) deleteClass(c.id);
  for (const s of S.subjects.filter((x) => x.user_id === u.id)) insertStandards(s.id, []);
  S.subjects = S.subjects.filter((x) => x.user_id !== u.id);
  S.takwim = S.takwim.filter((x) => x.user_id !== u.id);
  S.holidays = S.holidays.filter((x) => x.user_id !== u.id);
  S.users = S.users.filter((x) => x.id !== u.id);
  S.session = null;
  return { ok: true };
});

on('GET', '/api/subjects', () => {
  const u = me();
  return { subjects: S.subjects.filter((s) => s.user_id === u.id).map((s) => ({ id: s.id, name: s.name, sp_count: standardsOf(s.id).length })).sort((a, b) => a.name.localeCompare(b.name)) };
});
on('POST', '/api/subjects', (b) => {
  const u = me();
  const name = str(b.name, 'Nama subjek', { max: 120 });
  const text = b.sample ? SAMPLE_CURRICULUM : str(b.text, 'Senarai SK/SP', { max: 500000, required: false });
  const { rows, errors } = text ? parseCurriculum(text) : { rows: [], errors: [] };
  if (errors.length) throw bad(errors.slice(0, 5).join('\n'));
  const id = nextId();
  S.subjects.push({ id, user_id: u.id, name });
  insertStandards(id, rows);
  return { id, sp_count: rows.length };
});
on('GET', '/api/subjects/:id', (b, p) => {
  const s = own('subjects', me().id, int(p.id, 'ID'), 'Subjek');
  return { subject: s, standards: standardsOf(s.id) };
});
on('PUT', '/api/subjects/:id', (b, p) => {
  const s = own('subjects', me().id, int(p.id, 'ID'), 'Subjek');
  s.name = str(b.name, 'Nama subjek', { max: 120 });
  if (typeof b.text === 'string') {
    const { rows, errors } = parseCurriculum(b.text);
    if (errors.length) throw bad(errors.slice(0, 5).join('\n'));
    insertStandards(s.id, rows);
  }
  return { ok: true };
});
on('DELETE', '/api/subjects/:id', (b, p) => {
  const s = own('subjects', me().id, int(p.id, 'ID'), 'Subjek');
  for (const c of S.classes.filter((x) => x.subject_id === s.id)) deleteClass(c.id);
  insertStandards(s.id, []);
  S.subjects = S.subjects.filter((x) => x.id !== s.id);
  return { ok: true };
});

on('GET', '/api/takwim', () => {
  const u = me();
  const t = S.takwim.find((x) => x.user_id === u.id);
  return { takwim: t ? { start_date: t.start_date, end_date: t.end_date } : null, holidays: S.holidays.filter((h) => h.user_id === u.id).sort((a, b) => a.start_date.localeCompare(b.start_date)), weeks: getWeeks(u.id) };
});
on('PUT', '/api/takwim', (b) => {
  const u = me();
  const start = date(b.start_date, 'Tarikh mula');
  const end = date(b.end_date, 'Tarikh tamat');
  if (start > end) throw bad('Tarikh tamat mesti selepas tarikh mula.');
  S.takwim = S.takwim.filter((x) => x.user_id !== u.id).concat({ user_id: u.id, start_date: start, end_date: end });
  return { ok: true };
});
on('POST', '/api/holidays', (b) => {
  const u = me();
  const start = date(b.start_date, 'Tarikh mula cuti');
  const end = b.end_date ? date(b.end_date, 'Tarikh tamat cuti') : start;
  if (start > end) throw bad('Tarikh tamat cuti mesti selepas tarikh mula.');
  const id = nextId();
  S.holidays.push({ id, user_id: u.id, name: str(b.name, 'Nama cuti', { max: 120 }), start_date: start, end_date: end });
  return { id };
});
on('DELETE', '/api/holidays/:id', (b, p) => {
  const u = me();
  S.holidays = S.holidays.filter((h) => !(h.id === Number(p.id) && h.user_id === u.id));
  return { ok: true };
});

on('GET', '/api/jadual', () => {
  const u = me();
  return {
    classes: S.classes.filter((c) => c.user_id === u.id).map((c) => ({ ...c, subject_name: S.subjects.find((s) => s.id === c.subject_id)?.name })).sort((a, b) => a.name.localeCompare(b.name)),
    slots: S.slots.filter((s) => s.user_id === u.id).sort((a, b) => a.day - b.day || a.start_time.localeCompare(b.start_time)),
  };
});
on('POST', '/api/classes', (b) => {
  const u = me();
  const name = str(b.name, 'Nama kelas', { max: 60 });
  const subject = own('subjects', u.id, int(b.subject_id, 'Subjek'), 'Subjek');
  if (plan(u) !== 'pro' && S.classes.filter((c) => c.user_id === u.id).length >= FREE_CLASS_LIMIT) {
    throw new ApiError(402, `Pelan Percuma terhad kepada ${FREE_CLASS_LIMIT} kelas. Naik taraf ke Pro untuk kelas tanpa had.`);
  }
  const id = nextId();
  S.classes.push({ id, user_id: u.id, name, subject_id: subject.id });
  return { id };
});
on('DELETE', '/api/classes/:id', (b, p) => {
  const c = own('classes', me().id, int(p.id, 'ID'), 'Kelas');
  deleteClass(c.id);
  return { ok: true };
});
on('POST', '/api/slots', (b) => {
  const u = me();
  const c = own('classes', u.id, int(b.class_id, 'Kelas'), 'Kelas');
  const day = Number(b.day);
  if (!Number.isInteger(day) || day < 1 || day > 7) throw bad('Hari tidak sah.');
  const start = time(b.start_time, 'Masa mula');
  const end = time(b.end_time, 'Masa tamat');
  if (start >= end) throw bad('Masa tamat mesti selepas masa mula.');
  const clash = S.slots.find((s) => s.user_id === u.id && s.day === day && s.start_time < end && s.end_time > start);
  if (clash) throw new ApiError(409, `Bertembung dengan kelas ${S.classes.find((x) => x.id === clash.class_id)?.name} pada ${DAY_NAMES[day]}.`);
  const id = nextId();
  S.slots.push({ id, user_id: u.id, class_id: c.id, day, start_time: start, end_time: end });
  return { id };
});
on('DELETE', '/api/slots/:id', (b, p) => {
  const s = own('slots', me().id, int(p.id, 'ID'), 'Slot');
  S.slots = S.slots.filter((x) => x.id !== s.id);
  S.rph = S.rph.filter((r) => r.slot_id !== s.id);
  return { ok: true };
});

on('GET', '/api/rpt/:id', (b, p) => {
  const u = me();
  const c = own('classes', u.id, int(p.id, 'Kelas'), 'Kelas');
  const weeks = getWeeks(u.id);
  const occ = classOccurrences(weeks, S.slots.filter((s) => s.class_id === c.id));
  const periods = {};
  for (const o of occ) periods[o.week_no] = (periods[o.week_no] || 0) + 1;
  return {
    class: { ...c, subject_name: S.subjects.find((s) => s.id === c.subject_id)?.name },
    weeks: weeks.map((w) => ({ week_no: w.week_no, monday: w.monday, days: w.school_days.length, periods: periods[w.week_no] || 0 })),
    standards: standardsOf(c.subject_id).map((s) => ({ ...s, week_no: S.rpt.find((r) => r.class_id === c.id && r.standard_id === s.id)?.week_no || null })),
  };
});
on('POST', '/api/rpt/:id/generate', (b, p) => ({ ok: true, assigned: generateRpt(me().id, int(p.id, 'Kelas')) }));
on('PUT', '/api/rpt/:id/item', (b, p) => {
  const u = me();
  const c = own('classes', u.id, int(p.id, 'Kelas'), 'Kelas');
  const stdId = int(b.standard_id, 'SP');
  S.rpt = S.rpt.filter((r) => !(r.class_id === c.id && r.standard_id === stdId));
  if (b.week_no != null && b.week_no !== '') S.rpt.push({ class_id: c.id, standard_id: stdId, week_no: int(b.week_no, 'Minggu') });
  return { ok: true };
});

on('GET', '/api/rph', (b, p, q) => {
  const u = me();
  const weeks = getWeeks(u.id);
  let weekNo = Number(q.get('week'));
  if (!Number.isInteger(weekNo) || weekNo < 1) {
    const today = new Date().toISOString().slice(0, 10);
    weekNo = (weeks.find((w) => w.school_days[w.school_days.length - 1] >= today) || weeks[0])?.week_no || 1;
  }
  const { week, entries } = rphForWeek(u.id, weekNo);
  return { week: week ? { week_no: week.week_no, monday: week.monday, school_days: week.school_days } : null, total_weeks: weeks.length, entries, plan: plan(u), appName: 'RancangCikgu', teacher: { name: u.name, school: u.school } };
});
on('PUT', '/api/rph', (b) => {
  const u = me();
  const slot = own('slots', u.id, int(b.slot_id, 'Slot'), 'Slot');
  const d = date(b.date, 'Tarikh');
  if (isoDay(d) !== slot.day) throw bad('Tarikh tidak sepadan dengan hari slot.');
  upsertRph(u.id, { ...b, slot_id: slot.id, date: d });
  return { ok: true };
});
on('POST', '/api/rph/save-week', (b) => {
  const u = me();
  const drafts = rphForWeek(u.id, int(b.week, 'Minggu')).entries.filter((e) => !e.saved && !e.rpt_missing);
  for (const e of drafts) upsertRph(u.id, e);
  return { ok: true, saved: drafts.length };
});
on('DELETE', '/api/rph', (b) => {
  const u = me();
  S.rph = S.rph.filter((r) => !(r.user_id === u.id && r.slot_id === Number(b?.slot_id) && r.date === b?.date));
  return { ok: true };
});

on('GET', '/api/billing', () => {
  const u = me();
  return { plan: plan(u), plan_expires_at: u.plan_expires_at, prices: PRICES, enabled: true, freeClassLimit: FREE_CLASS_LIMIT, history: [] };
});
on('POST', '/api/billing/checkout', () => {
  throw new ApiError(400, 'Ini versi demo: bayaran BCL tidak disambungkan. Dalam sistem sebenar, butang ini membuka halaman bayaran BCL.');
});
on('POST', '/api/billing/refresh', () => ({ paid: 0 }));

async function request(method, url, body) {
  await new Promise((r) => setTimeout(r, 60)); // rasa rangkaian kecil
  const u = new URL(url, 'http://demo');
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = u.pathname.match(r.re);
    if (!m) continue;
    try {
      const out = r.fn(body ? JSON.parse(JSON.stringify(body)) : {}, m.groups || {}, u.searchParams);
      save();
      return JSON.parse(JSON.stringify(out));
    } catch (e) {
      if (e.status === 401) window.dispatchEvent(new Event('rc:logout'));
      throw e instanceof ApiError ? e : new ApiError(500, e.message);
    }
  }
  throw new ApiError(404, 'Tidak dijumpai.');
}

// Mulakan selepas semua fungsi & pemalar diisytiharkan.
init();

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url, body) => request('DELETE', url, body),
};
