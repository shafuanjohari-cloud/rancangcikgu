import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { toInternationalPhone } from '../src/payments/bcl.js';
import http from 'node:http';

let server;
let base;
let db;
let bclServer;

// ---- BCL olok-olok, mengikut spesifikasi OpenAPI api-reference.bcl.my ----
// Modul sebenar src/payments/bcl.js digunakan; hanya pelayan BCL yang diganti.
const bclTx = new Map(); // order_number -> { amount, status }
const bclRequests = [];
function startFakeBcl() {
  return new Promise((resolve) => {
    bclServer = http.createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      bclRequests.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
      const send = (code, obj) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
      if (req.headers.authorization !== 'Bearer bcl_test') return send(401, { message: 'Unauthenticated.' });
      if (req.method === 'POST' && req.url === '/v1/payment-link') {
        const b = JSON.parse(raw);
        if (!b.portal_key || b.portal_key.length !== 32) return send(422, { message: 'invalid', errors: { portal_key: ['The portal key must be 32 characters.'] } });
        bclTx.set(b.order_number, { amount: b.amount.toFixed(2), status: null });
        return send(201, { success: true, message: 'Payment link created successfully', data: { order_number: b.order_number, payment_link: `https://bcl.my/pay/${b.order_number}`, transaction: { amount: b.amount.toFixed(2), payer_name: b.payer_name, payer_email: b.payer_email, payer_telephone_number: b.payer_telephone_number, created_at: 'x', updated_at: 'x' } } });
      }
      const m = req.url.match(/^\/v1\/transaction\/(.+)$/);
      if (req.method === 'GET' && m) {
        const no = decodeURIComponent(m[1]);
        const t = bclTx.get(no);
        if (!t) return send(404, { success: false, message: 'Transaction not found' });
        return send(200, { success: true, data: { transaction: { order_number: no, amount: t.amount, payer_name: 'x', payer_email: 'x', payer_telephone_number: null, status: t.status, created_at: 'x', updated_at: 'x' }, short_link: null, payment_status: t.status === 3 ? 'Approved' : 'Pending' } });
      }
      send(404, { message: 'no route' });
    });
    bclServer.listen(0, resolve);
  });
}

before(async () => {
  await startFakeBcl();
  db = openDb(':memory:');
  const cfg = loadConfig({ baseUrl: 'http://test', production: false, freeClassLimit: 2 });
  cfg.bcl = { baseUrl: `http://127.0.0.1:${bclServer.address().port}/v1`, apiToken: 'bcl_test', portalKey: '0123456789abcdef0123456789abcdef', paymentChannel: '', webhookSecret: 'rahsia-webhook-panjang-123', userAgent: 'RancangCikgu/0.1', enabled: true };
  const app = createApp({ db, cfg });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  bclServer.close();
});

/** Klien kecil yang menyimpan kuki sesi. */
function client() {
  let cookie = '';
  return async (method, url, body, { csrf = true } = {}) => {
    const headers = { cookie };
    if (csrf) headers['X-Requested-With'] = 'rc';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data, headers: res.headers };
  };
}

async function registered(email) {
  const c = client();
  const r = await c('POST', '/api/auth/register', { email, password: 'katalaluan123', name: 'Cikgu Ujian', school: 'SK Ujian', agree: true });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return c;
}

test('aliran penuh: kurikulum → takwim → jadual → RPT → RPH', async () => {
  const c = await registered('guru1@contoh.my');

  const sub = await c('POST', '/api/subjects', { name: 'Subjek Contoh', sample: true });
  assert.equal(sub.status, 201);
  assert.equal(sub.data.sp_count, 10);

  assert.equal((await c('PUT', '/api/takwim', { start_date: '2027-01-11', end_date: '2027-03-19' })).status, 200);
  assert.equal((await c('POST', '/api/holidays', { name: 'Cuti', start_date: '2027-02-08', end_date: '2027-02-12' })).status, 201);
  const tk = await c('GET', '/api/takwim');
  assert.equal(tk.data.weeks.length, 9);

  const cls = await c('POST', '/api/classes', { name: '4 Bestari', subject_id: sub.data.id });
  assert.equal(cls.status, 201);
  assert.equal((await c('POST', '/api/slots', { class_id: cls.data.id, day: 1, start_time: '08:00', end_time: '09:00' })).status, 201);
  assert.equal((await c('POST', '/api/slots', { class_id: cls.data.id, day: 3, start_time: '10:00', end_time: '11:00' })).status, 201);

  // Slot bertembung ditolak
  const clash = await c('POST', '/api/slots', { class_id: cls.data.id, day: 1, start_time: '08:30', end_time: '09:30' });
  assert.equal(clash.status, 409);

  const gen = await c('POST', `/api/rpt/${cls.data.id}/generate`);
  assert.equal(gen.status, 200);
  assert.equal(gen.data.assigned, 10);
  const rpt = await c('GET', `/api/rpt/${cls.data.id}`);
  assert.ok(rpt.data.standards.every((s) => s.week_no >= 1 && s.week_no <= 9));

  const rph = await c('GET', '/api/rph?week=1');
  assert.equal(rph.status, 200);
  assert.equal(rph.data.entries.length, 2);
  assert.equal(rph.data.entries[0].saved, false);
  assert.match(rph.data.entries[0].sp, /1\.1\.1/);
  assert.equal(rph.data.entries[0].rpt_missing, false);

  // Simpan satu RPH dengan suntingan
  const e = rph.data.entries[0];
  const put = await c('PUT', '/api/rph', { slot_id: e.slot_id, date: e.date, ...e, refleksi: '20/24 murid menguasai.' });
  assert.equal(put.status, 200);
  // Tarikh yang tidak sepadan dengan hari slot ditolak
  assert.equal((await c('PUT', '/api/rph', { slot_id: e.slot_id, date: '2027-01-12' })).status, 400);

  const save = await c('POST', '/api/rph/save-week', { week: 1 });
  assert.equal(save.data.saved, 1);
  const after = await c('GET', '/api/rph?week=1');
  assert.ok(after.data.entries.every((x) => x.saved));
  assert.equal(after.data.entries[0].refleksi, '20/24 murid menguasai.');

  // Kelas tanpa RPT: draf ditanda, dan tidak disimpan kosong oleh "simpan semua".
  const cls2 = await c('POST', '/api/classes', { name: '5 Arif', subject_id: sub.data.id });
  await c('POST', '/api/slots', { class_id: cls2.data.id, day: 2, start_time: '08:00', end_time: '09:00' });
  const w1 = await c('GET', '/api/rph?week=1');
  const noRpt = w1.data.entries.find((x) => x.class_id === cls2.data.id);
  assert.equal(noRpt.rpt_missing, true);
  assert.equal((await c('POST', '/api/rph/save-week', { week: 1 })).data.saved, 0);
  await c('POST', `/api/rpt/${cls2.data.id}/generate`);
  const filled = (await c('GET', '/api/rph?week=1')).data.entries.find((x) => x.class_id === cls2.data.id);
  assert.equal(filled.saved, false);
  assert.match(filled.sp, /1\.1\.1/);

  // Pindah satu SP secara manual
  const sp = rpt.data.standards[0];
  assert.equal((await c('PUT', `/api/rpt/${cls.data.id}/item`, { standard_id: sp.id, week_no: 5 })).status, 200);
  const moved = await c('GET', `/api/rpt/${cls.data.id}`);
  assert.equal(moved.data.standards.find((s) => s.id === sp.id).week_no, 5);
});

test('guru tidak boleh mengakses data guru lain', async () => {
  const a = await registered('a@contoh.my');
  const b = await registered('b@contoh.my');
  const sub = await a('POST', '/api/subjects', { name: 'Rahsia A', sample: true });
  const cls = await a('POST', '/api/classes', { name: 'A1', subject_id: sub.data.id });

  assert.equal((await b('GET', `/api/subjects/${sub.data.id}`)).status, 404);
  assert.equal((await b('DELETE', `/api/subjects/${sub.data.id}`)).status, 404);
  assert.equal((await b('GET', `/api/rpt/${cls.data.id}`)).status, 404);
  assert.equal((await b('POST', '/api/classes', { name: 'curi', subject_id: sub.data.id })).status, 404);
  assert.equal((await b('POST', '/api/slots', { class_id: cls.data.id, day: 1, start_time: '08:00', end_time: '09:00' })).status, 404);
  const list = await b('GET', '/api/subjects');
  assert.equal(list.data.subjects.length, 0);
});

test('had kelas pelan Percuma, dan Pro selepas bayaran disahkan', async () => {
  const c = await registered('bayar@contoh.my');
  const sub = await c('POST', '/api/subjects', { name: 'S', sample: true });
  assert.equal((await c('POST', '/api/classes', { name: 'K1', subject_id: sub.data.id })).status, 201);
  assert.equal((await c('POST', '/api/classes', { name: 'K2', subject_id: sub.data.id })).status, 201);
  assert.equal((await c('POST', '/api/classes', { name: 'K3', subject_id: sub.data.id })).status, 402);

  assert.equal((await c('POST', '/api/billing/checkout', { package: 'yearly', phone: '12' })).status, 400);
  const co = await c('POST', '/api/billing/checkout', { package: 'yearly', phone: '012-345 6789' });
  assert.equal(co.status, 200, JSON.stringify(co.data));
  assert.match(co.data.url, /^https:\/\/bcl\.my\/pay\/RC-/);
  const orderRef = co.data.url.split('/pay/')[1];

  // Permintaan ke BCL ikut spesifikasi: token, User-Agent sendiri, jumlah dalam RM, telefon antarabangsa.
  const sent = bclRequests.find((r) => r.method === 'POST');
  assert.equal(sent.headers['user-agent'], 'RancangCikgu/0.1');
  assert.equal(sent.body.amount, 119);
  assert.equal(sent.body.payer_telephone_number, '+60123456789');
  assert.equal(sent.body.order_number, orderRef);
  assert.equal(sent.body.let_user_choose_payment, true);
  assert.ok(!/^LINK-/.test(orderRef) && /^[A-Za-z0-9._\-/]{1,64}$/.test(orderRef));

  // Webhook dengan token salah ditolak; webhook palsu "payment-success" sebelum BCL sahkan: tiada perubahan.
  const hook = (token, body) => fetch(`${base}/api/billing/bcl/webhook/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const fakeEvent = { event: 'payment-success', data: { record_id: orderRef, main_data: { order_number: orderRef, status: 3, is_paid: 1 } } };
  assert.equal((await hook('salah', fakeEvent)).status, 404);
  assert.equal((await hook('rahsia-webhook-panjang-123', fakeEvent)).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await c('GET', '/api/me')).data.user.plan, 'free');

  // Semak status sebelum bayar: tiada perubahan.
  assert.equal((await c('POST', '/api/billing/refresh')).data.paid, 0);

  // BCL mengesahkan bayaran (status 3 = Approved). Guru kembali ke halaman thank-you
  // akaun BCL (tanpa nombor pesanan dalam URL): sistem menyemak bayaran guru itu.
  bclTx.get(orderRef).status = 3;
  const ret = await c('GET', '/bayar/selesai');
  assert.equal(ret.status, 302);
  assert.match(ret.headers.get('location'), /status=paid/);
  const me = (await c('GET', '/api/me')).data.user;
  assert.equal(me.plan, 'pro');
  const days = (Date.parse(me.plan_expires_at) - Date.now()) / 864e5;
  assert.ok(days > 364 && days <= 365);

  // Webhook berulang tidak melanjutkan tempoh dua kali.
  await hook('rahsia-webhook-panjang-123', fakeEvent);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await c('GET', '/api/me')).data.user.plan_expires_at, me.plan_expires_at);
  const hist = (await c('GET', '/api/billing')).data.history;
  assert.equal(hist[0].status, 'paid');

  assert.equal((await c('POST', '/api/classes', { name: 'K3', subject_id: sub.data.id })).status, 201);
});

test('keselamatan: CSRF, log masuk, kata laluan lemah, admin', async () => {
  const c = await registered('sec@contoh.my');
  const noCsrf = await c('POST', '/api/subjects', { name: 'X', sample: true }, { csrf: false });
  assert.equal(noCsrf.status, 403);

  const anon = client();
  assert.equal((await anon('GET', '/api/subjects')).status, 401);
  assert.equal((await anon('POST', '/api/auth/login', { email: 'sec@contoh.my', password: 'salah-salah' })).status, 401);
  assert.equal((await anon('POST', '/api/auth/login', { email: 'sec@contoh.my', password: 'katalaluan123' })).status, 200);
  assert.equal((await anon('POST', '/api/auth/register', { email: 'lemah@contoh.my', password: '123', name: 'L', agree: true })).status, 400);
  assert.equal((await anon('POST', '/api/auth/register', { email: 'sec@contoh.my', password: 'katalaluan123', name: 'L', agree: true })).status, 409);

  assert.equal((await c('GET', '/api/admin/users')).status, 403);
  db.prepare("UPDATE users SET is_admin = 1 WHERE email = 'sec@contoh.my'").run();
  const users = await c('GET', '/api/admin/users');
  assert.equal(users.status, 200);
  assert.ok(users.data.users.length >= 1);
  const target = users.data.users.find((u) => u.email === 'a@contoh.my');
  assert.equal((await c('PUT', `/api/admin/users/${target.id}`, { add_days: 30 })).status, 200);

  // Log keluar membatalkan sesi
  await c('POST', '/api/auth/logout');
  assert.equal((await c('GET', '/api/subjects')).status, 401);
});

test('padam akaun memadam semua data', async () => {
  const c = await registered('padam@contoh.my');
  await c('POST', '/api/subjects', { name: 'S', sample: true });
  const uid = db.prepare("SELECT id FROM users WHERE email = 'padam@contoh.my'").get().id;
  assert.equal((await c('DELETE', '/api/me', { password: 'salah' })).status, 400);
  assert.equal((await c('DELETE', '/api/me', { password: 'katalaluan123' })).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM subjects WHERE user_id = ?').get(uid).n, 0);
});

test('bayaran gagal ditanda, dan bayaran kurang daripada harga tidak diterima', async () => {
  const c = await registered('gagal@contoh.my');
  const a = await c('POST', '/api/billing/checkout', { package: 'monthly', phone: '0123456789' });
  const refA = a.data.url.split('/pay/')[1];
  bclTx.get(refA).status = 2; // gagal
  const r1 = await c('GET', `/bayar/selesai?order_number=${refA}`);
  assert.match(r1.headers.get('location'), /status=failed/);
  assert.equal((await c('GET', '/api/billing')).data.history[0].status, 'failed');

  const b = await c('POST', '/api/billing/checkout', { package: 'monthly', phone: '0123456789' });
  const refB = b.data.url.split('/pay/')[1];
  bclTx.set(refB, { amount: '1.00', status: 3 }); // jumlah dimanipulasi
  assert.equal((await c('POST', '/api/billing/refresh')).data.paid, 0);
  assert.equal((await c('GET', '/api/me')).data.user.plan, 'free');
});

test('toInternationalPhone', () => {
  assert.equal(toInternationalPhone('0123456789'), '+60123456789');
  assert.equal(toInternationalPhone('012-345 6789'), '+60123456789');
  assert.equal(toInternationalPhone('60123456789'), '+60123456789');
  assert.equal(toInternationalPhone('+60123456789'), '+60123456789');
});
