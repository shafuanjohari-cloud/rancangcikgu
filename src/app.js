import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COOKIE, hashPassword, verifyPassword, createSession, destroySession, userFromToken, parseCookies,
  sessionCookie, clearCookie, effectivePlan, tooManyAttempts, recordFailure, clearFailures,
} from './auth.js';
import { isIsoDate, DAY_NAMES } from './lib/dates.js';
import { schoolWeeks, classOccurrences } from './lib/takwim.js';
import { distributeRpt, splitAcrossOccurrences, draftRph } from './lib/planner.js';
import { parseCurriculum, SAMPLE_CURRICULUM } from './lib/curriculum.js';
import * as bcl from './payments/bcl.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const RPH_FIELDS = ['tajuk', 'sk', 'sp', 'objektif', 'aktiviti', 'bbm', 'pentaksiran', 'refleksi'];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);

// ---- Pengesahan input ----
function str(v, name, { max = 200, required = true } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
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

export function createApp({ db, cfg, payments = bcl }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  // ---- Header keselamatan ----
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    if (cfg.production) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  app.use('/api', express.json({ limit: '1mb' }));

  // Webhook BCL (server ke server, tanpa kuki/CSRF). BCL tidak menandatangani webhook,
  // jadi: (1) URL mengandungi token rahsia, (2) status sentiasa disemak semula dengan
  // API BCL dalam settlePayment(). Balas 200 segera, kerja berat selepas itu.
  app.post('/api/billing/bcl/webhook/:token', (req, res) => {
    const secret = cfg.bcl.webhookSecret;
    const given = String(req.params.token || '');
    const ok = secret && given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
    if (!ok) return res.status(404).json({ error: 'Tidak dijumpai.' });
    res.json({ ok: true });
    const orderRef = String(req.body?.data?.record_id || req.body?.data?.main_data?.order_number || '');
    if (orderRef) settlePayment(orderRef).catch((e) => console.error('Webhook BCL:', e.message));
  });

  // ---- Sesi + perlindungan CSRF ----
  // Kuki SameSite=Lax + header tersuai: pelayar tidak membenarkan laman lain
  // menghantar header ini tanpa kebenaran CORS (yang kita tidak beri).
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.get('X-Requested-With') !== 'rc') {
      return res.status(403).json({ error: 'Permintaan ditolak.' });
    }
    const token = parseCookies(req.get('cookie'))[COOKIE];
    req.token = token;
    req.user = userFromToken(db, token);
    if (req.user) req.user.effective_plan = effectivePlan(req.user);
    next();
  });

  const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Sila log masuk.' }));
  const admin = (req, res, next) => (req.user?.is_admin ? next() : res.status(403).json({ error: 'Akses admin sahaja.' }));
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ---- Pemilikan data: setiap rekod mesti milik pengguna semasa ----
  const own = {
    subject: (uid, id) => {
      const r = db.prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?').get(id, uid);
      if (!r) throw new HttpError(404, 'Subjek tidak dijumpai.');
      return r;
    },
    class: (uid, id) => {
      const r = db.prepare('SELECT * FROM classes WHERE id = ? AND user_id = ?').get(id, uid);
      if (!r) throw new HttpError(404, 'Kelas tidak dijumpai.');
      return r;
    },
    slot: (uid, id) => {
      const r = db.prepare('SELECT * FROM slots WHERE id = ? AND user_id = ?').get(id, uid);
      if (!r) throw new HttpError(404, 'Slot tidak dijumpai.');
      return r;
    },
  };

  const getWeeks = (uid) => {
    const t = db.prepare('SELECT * FROM takwim WHERE user_id = ?').get(uid);
    if (!t) return [];
    const hols = db.prepare('SELECT start_date, end_date FROM holidays WHERE user_id = ?').all(uid);
    return schoolWeeks(t.start_date, t.end_date, hols);
  };

  const publicUser = (u) => ({
    id: u.id, email: u.email, name: u.name, school: u.school, is_admin: !!u.is_admin,
    plan: effectivePlan(u), plan_expires_at: u.plan_expires_at,
  });

  // ================= AUTH =================
  const loginUser = (res, userId) => {
    const { token, expires } = createSession(db, userId);
    res.set('Set-Cookie', sessionCookie(token, expires, cfg.production));
  };

  app.post('/api/auth/register', h((req, res) => {
    const email = str(req.body.email, 'E-mel', { max: 160 }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('E-mel tidak sah.');
    const password = String(req.body.password || '');
    if (password.length < 8) throw bad('Kata laluan mesti sekurang-kurangnya 8 aksara.');
    if (password.length > 200) throw bad('Kata laluan terlalu panjang.');
    const name = str(req.body.name, 'Nama', { max: 120 });
    const school = str(req.body.school, 'Sekolah', { max: 160, required: false });
    if (req.body.agree !== true) throw bad('Sila bersetuju dengan Terma & Dasar Privasi.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'E-mel ini sudah didaftarkan.');
    const info = db.prepare('INSERT INTO users (email, password_hash, name, school) VALUES (?, ?, ?, ?)').run(email, hashPassword(password), name, school);
    loginUser(res, info.lastInsertRowid);
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)) });
  }));

  app.post('/api/auth/login', h((req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const key = `${req.ip}|${email}`;
    if (tooManyAttempts(key)) throw new HttpError(429, 'Terlalu banyak cubaan. Cuba lagi selepas 15 minit.');
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash)) {
      recordFailure(key);
      throw new HttpError(401, 'E-mel atau kata laluan salah.');
    }
    clearFailures(key);
    loginUser(res, u.id);
    res.json({ user: publicUser(u) });
  }));

  app.post('/api/auth/logout', (req, res) => {
    destroySession(db, req.token);
    res.set('Set-Cookie', clearCookie(cfg.production)).json({ ok: true });
  });

  app.get('/api/me', (req, res) => {
    if (!req.user) return res.json({ user: null, appName: cfg.appName, prices: cfg.prices, limits: { freeClassLimit: cfg.freeClassLimit } });
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const t = db.prepare('SELECT 1 FROM takwim WHERE user_id = ?').get(u.id);
    const counts = {
      subjects: db.prepare('SELECT COUNT(*) n FROM subjects WHERE user_id = ?').get(u.id).n,
      classes: db.prepare('SELECT COUNT(*) n FROM classes WHERE user_id = ?').get(u.id).n,
      slots: db.prepare('SELECT COUNT(*) n FROM slots WHERE user_id = ?').get(u.id).n,
      rpt: db.prepare('SELECT COUNT(*) n FROM rpt_items r JOIN classes c ON c.id = r.class_id WHERE c.user_id = ?').get(u.id).n,
      takwim: t ? 1 : 0,
    };
    res.json({ user: publicUser(u), appName: cfg.appName, counts, limits: { freeClassLimit: cfg.freeClassLimit } });
  });

  app.put('/api/me', auth, h((req, res) => {
    const name = str(req.body.name, 'Nama', { max: 120 });
    const school = str(req.body.school, 'Sekolah', { max: 160, required: false });
    db.prepare('UPDATE users SET name = ?, school = ? WHERE id = ?').run(name, school, req.user.id);
    res.json({ ok: true });
  }));

  app.post('/api/me/password', auth, h((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(req.body.current || ''), u.password_hash)) throw bad('Kata laluan semasa salah.');
    const next = String(req.body.next || '');
    if (next.length < 8 || next.length > 200) throw bad('Kata laluan baharu mesti 8–200 aksara.');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), u.id);
    // Log keluar semua peranti lain.
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    loginUser(res, u.id);
    res.json({ ok: true });
  }));

  app.delete('/api/me', auth, h((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(req.body.password || ''), u.password_hash)) throw bad('Kata laluan salah.');
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id); // CASCADE padam semua data
    res.set('Set-Cookie', clearCookie(cfg.production)).json({ ok: true });
  }));

  // ================= KURIKULUM =================
  const insertStandards = db.transaction((subjectId, rows) => {
    db.prepare('DELETE FROM standards WHERE subject_id = ?').run(subjectId);
    const ins = db.prepare('INSERT INTO standards (subject_id, position, topic, sk_code, sk_title, sp_code, sp_text) VALUES (?, ?, ?, ?, ?, ?, ?)');
    rows.forEach((r, i) => ins.run(subjectId, i + 1, r.topic, r.sk_code, r.sk_title, r.sp_code, r.sp_text));
  });

  const parseOrThrow = (text) => {
    const { rows, errors } = parseCurriculum(text);
    if (errors.length) throw bad(errors.slice(0, 5).join('\n'));
    return rows;
  };

  app.get('/api/subjects', auth, (req, res) => {
    const rows = db.prepare(
      `SELECT s.id, s.name, (SELECT COUNT(*) FROM standards WHERE subject_id = s.id) AS sp_count
         FROM subjects s WHERE s.user_id = ? ORDER BY s.name`
    ).all(req.user.id);
    res.json({ subjects: rows });
  });

  app.post('/api/subjects', auth, h((req, res) => {
    const name = str(req.body.name, 'Nama subjek', { max: 120 });
    const text = req.body.sample ? SAMPLE_CURRICULUM : str(req.body.text, 'Senarai SK/SP', { max: 500_000, required: false });
    const rows = text ? parseOrThrow(text) : [];
    if (db.prepare('SELECT COUNT(*) n FROM subjects WHERE user_id = ?').get(req.user.id).n >= 50) throw bad('Maksimum 50 subjek.');
    const id = db.transaction(() => {
      const sid = db.prepare('INSERT INTO subjects (user_id, name) VALUES (?, ?)').run(req.user.id, name).lastInsertRowid;
      insertStandards(sid, rows);
      return sid;
    })();
    res.status(201).json({ id, sp_count: rows.length });
  }));

  app.get('/api/subjects/:id', auth, h((req, res) => {
    const s = own.subject(req.user.id, int(req.params.id, 'ID'));
    const standards = db.prepare('SELECT id, position, topic, sk_code, sk_title, sp_code, sp_text FROM standards WHERE subject_id = ? ORDER BY position').all(s.id);
    res.json({ subject: s, standards });
  }));

  app.put('/api/subjects/:id', auth, h((req, res) => {
    const s = own.subject(req.user.id, int(req.params.id, 'ID'));
    const name = str(req.body.name, 'Nama subjek', { max: 120 });
    db.prepare('UPDATE subjects SET name = ? WHERE id = ?').run(name, s.id);
    if (typeof req.body.text === 'string') {
      // Menggantikan senarai SP memadam RPT bagi subjek ini (SP lama tiada lagi).
      insertStandards(s.id, parseOrThrow(str(req.body.text, 'Senarai SK/SP', { max: 500_000, required: false })));
    }
    res.json({ ok: true });
  }));

  app.delete('/api/subjects/:id', auth, h((req, res) => {
    const s = own.subject(req.user.id, int(req.params.id, 'ID'));
    db.prepare('DELETE FROM subjects WHERE id = ?').run(s.id);
    res.json({ ok: true });
  }));

  // ================= TAKWIM =================
  app.get('/api/takwim', auth, (req, res) => {
    const t = db.prepare('SELECT start_date, end_date FROM takwim WHERE user_id = ?').get(req.user.id) || null;
    const holidays = db.prepare('SELECT id, name, start_date, end_date FROM holidays WHERE user_id = ? ORDER BY start_date').all(req.user.id);
    res.json({ takwim: t, holidays, weeks: getWeeks(req.user.id) });
  });

  app.put('/api/takwim', auth, h((req, res) => {
    const start = date(req.body.start_date, 'Tarikh mula');
    const end = date(req.body.end_date, 'Tarikh tamat');
    if (start > end) throw bad('Tarikh tamat mesti selepas tarikh mula.');
    if ((new Date(end) - new Date(start)) / 864e5 > 730) throw bad('Sesi tidak boleh melebihi 2 tahun.');
    db.prepare('INSERT INTO takwim (user_id, start_date, end_date) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET start_date = excluded.start_date, end_date = excluded.end_date')
      .run(req.user.id, start, end);
    res.json({ ok: true });
  }));

  app.post('/api/holidays', auth, h((req, res) => {
    const name = str(req.body.name, 'Nama cuti', { max: 120 });
    const start = date(req.body.start_date, 'Tarikh mula cuti');
    const end = req.body.end_date ? date(req.body.end_date, 'Tarikh tamat cuti') : start;
    if (start > end) throw bad('Tarikh tamat cuti mesti selepas tarikh mula.');
    if (db.prepare('SELECT COUNT(*) n FROM holidays WHERE user_id = ?').get(req.user.id).n >= 200) throw bad('Terlalu banyak cuti.');
    const id = db.prepare('INSERT INTO holidays (user_id, name, start_date, end_date) VALUES (?, ?, ?, ?)').run(req.user.id, name, start, end).lastInsertRowid;
    res.status(201).json({ id });
  }));

  app.delete('/api/holidays/:id', auth, h((req, res) => {
    db.prepare('DELETE FROM holidays WHERE id = ? AND user_id = ?').run(int(req.params.id, 'ID'), req.user.id);
    res.json({ ok: true });
  }));

  // ================= JADUAL WAKTU =================
  app.get('/api/jadual', auth, (req, res) => {
    const classes = db.prepare(
      `SELECT c.id, c.name, c.subject_id, s.name AS subject_name FROM classes c JOIN subjects s ON s.id = c.subject_id
        WHERE c.user_id = ? ORDER BY c.name`
    ).all(req.user.id);
    const slots = db.prepare('SELECT id, class_id, day, start_time, end_time FROM slots WHERE user_id = ? ORDER BY day, start_time').all(req.user.id);
    res.json({ classes, slots });
  });

  app.post('/api/classes', auth, h((req, res) => {
    const name = str(req.body.name, 'Nama kelas', { max: 60 });
    const subject = own.subject(req.user.id, int(req.body.subject_id, 'Subjek'));
    const n = db.prepare('SELECT COUNT(*) n FROM classes WHERE user_id = ?').get(req.user.id).n;
    if (req.user.effective_plan !== 'pro' && n >= cfg.freeClassLimit) {
      throw new HttpError(402, `Pelan Percuma terhad kepada ${cfg.freeClassLimit} kelas. Naik taraf ke Pro untuk kelas tanpa had.`);
    }
    if (n >= 60) throw bad('Maksimum 60 kelas.');
    const id = db.prepare('INSERT INTO classes (user_id, name, subject_id) VALUES (?, ?, ?)').run(req.user.id, name, subject.id).lastInsertRowid;
    res.status(201).json({ id });
  }));

  app.put('/api/classes/:id', auth, h((req, res) => {
    const c = own.class(req.user.id, int(req.params.id, 'ID'));
    const name = str(req.body.name, 'Nama kelas', { max: 60 });
    const subject = own.subject(req.user.id, int(req.body.subject_id, 'Subjek'));
    db.transaction(() => {
      if (subject.id !== c.subject_id) db.prepare('DELETE FROM rpt_items WHERE class_id = ?').run(c.id);
      db.prepare('UPDATE classes SET name = ?, subject_id = ? WHERE id = ?').run(name, subject.id, c.id);
    })();
    res.json({ ok: true });
  }));

  app.delete('/api/classes/:id', auth, h((req, res) => {
    const c = own.class(req.user.id, int(req.params.id, 'ID'));
    db.prepare('DELETE FROM classes WHERE id = ?').run(c.id);
    res.json({ ok: true });
  }));

  app.post('/api/slots', auth, h((req, res) => {
    const c = own.class(req.user.id, int(req.body.class_id, 'Kelas'));
    const day = Number(req.body.day);
    if (!Number.isInteger(day) || day < 1 || day > 7) throw bad('Hari tidak sah.');
    const start = time(req.body.start_time, 'Masa mula');
    const end = time(req.body.end_time, 'Masa tamat');
    if (start >= end) throw bad('Masa tamat mesti selepas masa mula.');
    const clash = db.prepare(
      `SELECT c.name FROM slots s JOIN classes c ON c.id = s.class_id
        WHERE s.user_id = ? AND s.day = ? AND s.start_time < ? AND s.end_time > ?`
    ).get(req.user.id, day, end, start);
    if (clash) throw new HttpError(409, `Bertembung dengan kelas ${clash.name} pada ${DAY_NAMES[day]}.`);
    if (db.prepare('SELECT COUNT(*) n FROM slots WHERE user_id = ?').get(req.user.id).n >= 300) throw bad('Terlalu banyak slot.');
    const id = db.prepare('INSERT INTO slots (user_id, class_id, day, start_time, end_time) VALUES (?, ?, ?, ?, ?)').run(req.user.id, c.id, day, start, end).lastInsertRowid;
    res.status(201).json({ id });
  }));

  app.delete('/api/slots/:id', auth, h((req, res) => {
    const s = own.slot(req.user.id, int(req.params.id, 'ID'));
    db.prepare('DELETE FROM slots WHERE id = ?').run(s.id);
    res.json({ ok: true });
  }));

  // ================= RPT =================
  app.get('/api/rpt/:classId', auth, h((req, res) => {
    const c = own.class(req.user.id, int(req.params.classId, 'Kelas'));
    const weeks = getWeeks(req.user.id);
    const slots = db.prepare('SELECT * FROM slots WHERE class_id = ?').all(c.id);
    const occ = classOccurrences(weeks, slots);
    const periods = {};
    for (const o of occ) periods[o.week_no] = (periods[o.week_no] || 0) + 1;
    const standards = db.prepare(
      `SELECT st.id, st.position, st.topic, st.sk_code, st.sk_title, st.sp_code, st.sp_text, r.week_no
         FROM standards st LEFT JOIN rpt_items r ON r.standard_id = st.id AND r.class_id = ?
        WHERE st.subject_id = ? ORDER BY st.position`
    ).all(c.id, c.subject_id);
    const subject = db.prepare('SELECT name FROM subjects WHERE id = ?').get(c.subject_id);
    res.json({
      class: { ...c, subject_name: subject.name },
      weeks: weeks.map((w) => ({ week_no: w.week_no, monday: w.monday, days: w.school_days.length, periods: periods[w.week_no] || 0 })),
      standards,
    });
  }));

  app.post('/api/rpt/:classId/generate', auth, h((req, res) => {
    const c = own.class(req.user.id, int(req.params.classId, 'Kelas'));
    const weeks = getWeeks(req.user.id);
    if (!weeks.length) throw bad('Tetapkan Takwim (tarikh mula & tamat sesi) dahulu.');
    const slots = db.prepare('SELECT * FROM slots WHERE class_id = ?').all(c.id);
    if (!slots.length) throw bad('Kelas ini belum ada slot dalam Jadual Waktu.');
    const standards = db.prepare('SELECT id FROM standards WHERE subject_id = ? ORDER BY position').all(c.subject_id);
    if (!standards.length) throw bad('Subjek kelas ini belum ada SK/SP. Isi di menu Kurikulum.');
    const plan = distributeRpt(standards, weeks, slots);
    db.transaction(() => {
      db.prepare('DELETE FROM rpt_items WHERE class_id = ?').run(c.id);
      const ins = db.prepare('INSERT INTO rpt_items (class_id, week_no, standard_id) VALUES (?, ?, ?)');
      for (const p of plan) ins.run(c.id, p.week_no, p.standard_id);
    })();
    res.json({ ok: true, assigned: plan.length });
  }));

  app.put('/api/rpt/:classId/item', auth, h((req, res) => {
    const c = own.class(req.user.id, int(req.params.classId, 'Kelas'));
    const stdId = int(req.body.standard_id, 'SP');
    const st = db.prepare('SELECT id FROM standards WHERE id = ? AND subject_id = ?').get(stdId, c.subject_id);
    if (!st) throw new HttpError(404, 'SP tidak dijumpai.');
    if (req.body.week_no == null || req.body.week_no === '') {
      db.prepare('DELETE FROM rpt_items WHERE class_id = ? AND standard_id = ?').run(c.id, stdId);
    } else {
      const week = int(req.body.week_no, 'Minggu');
      if (week > getWeeks(req.user.id).length) throw bad('Minggu di luar takwim.');
      db.prepare('INSERT INTO rpt_items (class_id, week_no, standard_id) VALUES (?, ?, ?) ON CONFLICT(class_id, standard_id) DO UPDATE SET week_no = excluded.week_no')
        .run(c.id, week, stdId);
    }
    res.json({ ok: true });
  }));

  // ================= RPH =================
  /** Bina senarai RPH bagi satu minggu: rekod tersimpan, atau draf daripada RPT. */
  function rphForWeek(uid, weekNo) {
    const weeks = getWeeks(uid);
    const week = weeks.find((w) => w.week_no === weekNo);
    if (!week) return { weeks, week: null, entries: [] };
    const slots = db.prepare(
      `SELECT sl.*, c.name AS class_name, c.subject_id, s.name AS subject_name
         FROM slots sl JOIN classes c ON c.id = sl.class_id JOIN subjects s ON s.id = c.subject_id
        WHERE sl.user_id = ?`
    ).all(uid);
    const occ = classOccurrences([week], slots);
    const saved = db.prepare(`SELECT * FROM rph WHERE user_id = ? AND date >= ? AND date <= ?`)
      .all(uid, week.school_days[0], week.school_days[week.school_days.length - 1]);
    const savedKey = new Map(saved.map((r) => [`${r.slot_id}|${r.date}`, r]));

    // Draf SP bagi setiap kelas: SP minggu ini dibahagi ikut waktu kelas tersebut.
    const draftsByClass = new Map();
    const spStmt = db.prepare(
      `SELECT st.* FROM rpt_items r JOIN standards st ON st.id = r.standard_id
        WHERE r.class_id = ? AND r.week_no = ? ORDER BY st.position`
    );
    const hasRpt = new Map();
    const rptCount = db.prepare('SELECT COUNT(*) n FROM rpt_items WHERE class_id = ?');
    for (const classId of new Set(occ.map((o) => o.slot.class_id))) {
      hasRpt.set(classId, rptCount.get(classId).n > 0);
      const classOcc = occ.filter((o) => o.slot.class_id === classId);
      const parts = splitAcrossOccurrences(spStmt.all(classId, weekNo), classOcc.length);
      classOcc.forEach((o, i) => draftsByClass.set(`${o.slot.id}|${o.date}`, parts[i]));
    }

    const entries = occ.map((o) => {
      const key = `${o.slot.id}|${o.date}`;
      const base = {
        slot_id: o.slot.id, date: o.date, day: o.slot.day, start_time: o.slot.start_time, end_time: o.slot.end_time,
        class_id: o.slot.class_id, class_name: o.slot.class_name, subject_name: o.slot.subject_name,
      };
      const s = savedKey.get(key);
      if (s) return { ...base, saved: true, updated_at: s.updated_at, ...Object.fromEntries(RPH_FIELDS.map((f) => [f, s[f]])) };
      return { ...base, saved: false, rpt_missing: !hasRpt.get(o.slot.class_id), ...draftRph(draftsByClass.get(key) || []) };
    });
    return { weeks, week, entries };
  }

  app.get('/api/rph', auth, h((req, res) => {
    const weeks = getWeeks(req.user.id);
    let weekNo = Number(req.query.week);
    if (!Number.isInteger(weekNo) || weekNo < 1) {
      // Lalai: minggu semasa, atau minggu pertama.
      const today = new Date().toISOString().slice(0, 10);
      weekNo = (weeks.find((w) => w.school_days[w.school_days.length - 1] >= today) || weeks[0])?.week_no || 1;
    }
    const { week, entries } = rphForWeek(req.user.id, weekNo);
    res.json({
      week: week ? { week_no: week.week_no, monday: week.monday, school_days: week.school_days } : null,
      total_weeks: weeks.length,
      entries,
      plan: req.user.effective_plan,
      appName: cfg.appName,
      teacher: { name: req.user.name, school: req.user.school },
    });
  }));

  const upsertRph = db.prepare(
    `INSERT INTO rph (user_id, slot_id, date, ${RPH_FIELDS.join(', ')}, updated_at)
     VALUES (@user_id, @slot_id, @date, ${RPH_FIELDS.map((f) => '@' + f).join(', ')}, datetime('now'))
     ON CONFLICT(slot_id, date) DO UPDATE SET ${RPH_FIELDS.map((f) => `${f} = excluded.${f}`).join(', ')}, updated_at = datetime('now')`
  );

  app.put('/api/rph', auth, h((req, res) => {
    const slot = own.slot(req.user.id, int(req.body.slot_id, 'Slot'));
    const d = date(req.body.date, 'Tarikh');
    const week = getWeeks(req.user.id).find((w) => w.school_days.includes(d));
    if (!week) throw bad('Tarikh bukan hari persekolahan dalam takwim.');
    const dayOk = new Date(d + 'T00:00:00Z').getUTCDay() === slot.day % 7;
    if (!dayOk) throw bad('Tarikh tidak sepadan dengan hari slot.');
    const row = { user_id: req.user.id, slot_id: slot.id, date: d };
    for (const f of RPH_FIELDS) row[f] = str(req.body[f], f, { max: 5000, required: false });
    upsertRph.run(row);
    res.json({ ok: true });
  }));

  app.post('/api/rph/save-week', auth, h((req, res) => {
    const weekNo = int(req.body.week, 'Minggu');
    const { entries } = rphForWeek(req.user.id, weekNo);
    // Draf kelas yang belum ada RPT dilangkau: jika disimpan kosong, ia tidak akan
    // terisi apabila RPT dijana kemudian.
    const drafts = entries.filter((e) => !e.saved && !e.rpt_missing);
    db.transaction(() => {
      for (const e of drafts) {
        upsertRph.run({ user_id: req.user.id, slot_id: e.slot_id, date: e.date, ...Object.fromEntries(RPH_FIELDS.map((f) => [f, e[f]])) });
      }
    })();
    res.json({ ok: true, saved: drafts.length });
  }));

  app.delete('/api/rph', auth, h((req, res) => {
    const slot = own.slot(req.user.id, int(req.body.slot_id, 'Slot'));
    db.prepare('DELETE FROM rph WHERE slot_id = ? AND date = ?').run(slot.id, date(req.body.date, 'Tarikh'));
    res.json({ ok: true });
  }));

  // ================= LANGGANAN & BAYARAN =================
  function activate(userId, days) {
    const u = db.prepare('SELECT plan, plan_expires_at FROM users WHERE id = ?').get(userId);
    const now = Date.now();
    const from = u.plan === 'pro' && u.plan_expires_at && Date.parse(u.plan_expires_at) > now ? Date.parse(u.plan_expires_at) : now;
    const expires = new Date(from + days * 864e5).toISOString();
    db.prepare("UPDATE users SET plan = 'pro', plan_expires_at = ? WHERE id = ?").run(expires, userId);
    return expires;
  }

  /** Sahkan status dengan API BCL dan aktifkan langganan. Idempoten. */
  async function settlePayment(orderRef) {
    const p = db.prepare('SELECT * FROM payments WHERE order_ref = ?').get(orderRef);
    if (!p || p.status === 'paid') return p;
    const tx = await payments.getTransactionStatus(cfg.bcl, p.order_ref);
    if (!tx) return p;
    if (tx.status === 'failed') {
      db.prepare("UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'pending'").run(p.id);
      return db.prepare('SELECT * FROM payments WHERE id = ?').get(p.id);
    }
    if (tx.status !== 'paid') return p;
    // Jumlah dibayar mungkin lebih (caj pembayar), tetapi tidak boleh kurang.
    if (tx.amountCents != null && tx.amountCents < p.amount_cents) {
      console.error(`Bayaran ${orderRef}: jumlah ${tx.amountCents} kurang daripada ${p.amount_cents}`);
      return p;
    }
    const price = cfg.prices[p.package];
    return db.transaction(() => {
      // Kunci status supaya webhook + halaman pulangan serentak tidak mengaktifkan dua kali.
      // Bayaran "failed" yang kemudian berjaya (pembayar cuba semula) juga diterima.
      const upd = db.prepare("UPDATE payments SET status = 'paid', paid_at = datetime('now'), provider_ref = ? WHERE id = ? AND status != 'paid'")
        .run(JSON.stringify(tx.raw), p.id);
      if (upd.changes) activate(p.user_id, price.days);
      return db.prepare('SELECT * FROM payments WHERE id = ?').get(p.id);
    })();
  }

  /** Semak semua bayaran belum selesai milik guru (7 hari terakhir). */
  async function settlePendingFor(userId) {
    const rows = db.prepare(
      "SELECT order_ref FROM payments WHERE user_id = ? AND status IN ('pending', 'failed') AND created_at >= datetime('now', '-7 days') ORDER BY id DESC LIMIT 5"
    ).all(userId);
    const results = [];
    for (const r of rows) {
      try {
        results.push(await settlePayment(r.order_ref));
      } catch (e) {
        console.error('Semak BCL:', e.message);
      }
    }
    return results.filter(Boolean);
  }

  app.get('/api/billing', auth, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const history = db.prepare('SELECT order_ref, package, amount_cents, status, payment_url, created_at, paid_at FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(u.id);
    res.json({
      plan: effectivePlan(u), plan_expires_at: u.plan_expires_at,
      prices: cfg.prices, enabled: cfg.bcl.enabled, freeClassLimit: cfg.freeClassLimit, history,
    });
  });

  app.post('/api/billing/checkout', auth, h(async (req, res) => {
    if (!cfg.bcl.enabled) throw new HttpError(503, 'Pembayaran belum dikonfigurasi. Hubungi admin.');
    const pkg = req.body.package;
    const price = cfg.prices[pkg];
    if (!price) throw bad('Pakej tidak sah.');
    const phone = String(req.body.phone || '').replace(/[\s-]/g, '');
    if (!/^(\+?6?01)\d{8,9}$/.test(phone)) throw bad('No. telefon tidak sah (cth 0123456789).');
    // Format order_number BCL: maks 64 aksara [A-Za-z0-9._-/], tidak bermula "LINK-".
    const orderRef = `RC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    db.prepare('INSERT INTO payments (user_id, order_ref, package, amount_cents) VALUES (?, ?, ?, ?)').run(req.user.id, orderRef, pkg, price.cents);
    let link;
    try {
      link = await payments.createPaymentLink(cfg.bcl, {
        orderRef,
        amountCents: price.cents,
        payorName: req.user.name,
        payorEmail: req.user.email,
        payorPhone: phone,
        remarks: `${cfg.appName} ${price.label} (${price.days} hari)`,
      });
    } catch (e) {
      db.prepare("UPDATE payments SET status = 'failed' WHERE order_ref = ?").run(orderRef);
      console.error(e.message);
      throw new HttpError(502, 'Gagal mencipta pautan bayaran. Cuba lagi sebentar.');
    }
    db.prepare('UPDATE payments SET payment_url = ? WHERE order_ref = ?').run(link.paymentUrl, orderRef);
    res.json({ url: link.paymentUrl });
  }));

  // Butang "Semak status bayaran" (jika webhook lambat atau tidak ditetapkan).
  app.post('/api/billing/refresh', auth, h(async (req, res) => {
    if (!cfg.bcl.enabled) throw new HttpError(503, 'Pembayaran belum dikonfigurasi.');
    const results = await settlePendingFor(req.user.id);
    res.json({ paid: results.filter((p) => p.status === 'paid').length });
  }));

  // Halaman "thank-you" BCL (ditetapkan sekali dalam BCL: Platform Setup → Link Configuration).
  // URL itu sama untuk semua bayaran, jadi kita semak semua bayaran belum selesai guru ini.
  // Jangan percaya parameter URL: status disemak dengan API BCL.
  app.get('/bayar/selesai', h(async (req, res) => {
    let status = 'pending';
    try {
      const user = userFromToken(db, parseCookies(req.get('cookie'))[COOKIE]);
      const ref = String(req.query.order_number || req.query.ref || '');
      let results = [];
      if (ref) {
        const p = db.prepare('SELECT user_id FROM payments WHERE order_ref = ?').get(ref);
        if (p) results = [await settlePayment(ref)];
      } else if (user) {
        results = await settlePendingFor(user.id);
      }
      if (results.some((p) => p?.status === 'paid')) status = 'paid';
      else if (results.length && results.every((p) => p?.status === 'failed')) status = 'failed';
    } catch (e) {
      console.error('Pulangan BCL:', e.message);
    }
    res.redirect(`/#/langganan?status=${status}`);
  }));

  // ================= ADMIN =================
  app.get('/api/admin/stats', auth, admin, (req, res) => {
    const one = (sql) => db.prepare(sql).get().n;
    res.json({
      users: one('SELECT COUNT(*) n FROM users'),
      pro: db.prepare("SELECT COUNT(*) n FROM users WHERE plan = 'pro' AND plan_expires_at > ?").get(new Date().toISOString()).n,
      users_7d: one("SELECT COUNT(*) n FROM users WHERE created_at >= datetime('now', '-7 days')"),
      revenue_cents: one("SELECT COALESCE(SUM(amount_cents), 0) n FROM payments WHERE status = 'paid'"),
      rph: one('SELECT COUNT(*) n FROM rph'),
    });
  });

  app.get('/api/admin/users', auth, admin, (req, res) => {
    const q = `%${String(req.query.q || '').trim()}%`;
    const users = db.prepare(
      `SELECT id, email, name, school, plan, plan_expires_at, is_admin, created_at,
              (SELECT COUNT(*) FROM classes WHERE user_id = users.id) AS classes
         FROM users WHERE email LIKE ? OR name LIKE ? OR school LIKE ? ORDER BY id DESC LIMIT 200`
    ).all(q, q, q);
    res.json({ users });
  });

  app.put('/api/admin/users/:id', auth, admin, h((req, res) => {
    const id = int(req.params.id, 'ID');
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw new HttpError(404, 'Pengguna tidak dijumpai.');
    const addDays = Number(req.body.add_days);
    if (req.body.plan === 'free') {
      db.prepare("UPDATE users SET plan = 'free', plan_expires_at = NULL WHERE id = ?").run(id);
    } else if (Number.isInteger(addDays) && addDays > 0 && addDays <= 3650) {
      activate(id, addDays);
    } else {
      throw bad('Nyatakan add_days (1–3650) atau plan "free".');
    }
    res.json({ ok: true });
  }));

  // ================= FAIL STATIK & RALAT =================
  app.use(express.static(PUBLIC_DIR, { index: 'index.html', maxAge: cfg.production ? '1h' : 0 }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Tidak dijumpai.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON tidak sah.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Data terlalu besar.' });
    console.error(err);
    res.status(500).json({ error: 'Ralat pelayan. Sila cuba lagi.' });
  });

  return app;
}
