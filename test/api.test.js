import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';

let server;
let base;
let db;
const paidBills = new Set();
const fakePayments = {
  async createBill(cfg, { orderRef, amountCents }) {
    return { billCode: `BILL-${orderRef}`, paymentUrl: `https://dev.toyyibpay.com/BILL-${orderRef}`, amountCents };
  },
  async findPaidTransaction(cfg, billCode) {
    return paidBills.has(billCode) ? { billpaymentStatus: '1', billpaymentAmount: '119.00', billpaymentInvoiceNo: 'INV1' } : null;
  },
};

before(async () => {
  db = openDb(':memory:');
  const cfg = loadConfig({ baseUrl: 'http://test', production: false, freeClassLimit: 2 });
  cfg.toyyibpay = { baseUrl: 'https://dev.toyyibpay.com', secretKey: 'x', categoryCode: 'y', enabled: true };
  const app = createApp({ db, cfg, payments: fakePayments });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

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
  const co = await c('POST', '/api/billing/checkout', { package: 'yearly', phone: '0123456789' });
  assert.equal(co.status, 200);
  assert.match(co.data.url, /dev\.toyyibpay\.com\/BILL-RC/);
  const orderRef = co.data.url.split('BILL-')[1];

  // Callback palsu sebelum bayaran sebenar: tiada perubahan pelan.
  await fetch(`${base}/api/billing/toyyibpay/callback`, { method: 'POST', body: new URLSearchParams({ order_id: orderRef, status: '1' }) });
  assert.equal((await c('GET', '/api/me')).data.user.plan, 'free');

  // ToyyibPay mengesahkan bayaran.
  paidBills.add(`BILL-${orderRef}`);
  const ret = await c('GET', `/bayar/selesai?ref=${orderRef}&status_id=1`);
  assert.equal(ret.status, 302);
  assert.match(ret.headers.get('location'), /status=paid/);
  const me = (await c('GET', '/api/me')).data.user;
  assert.equal(me.plan, 'pro');
  const days = (Date.parse(me.plan_expires_at) - Date.now()) / 864e5;
  assert.ok(days > 364 && days <= 365);

  // Callback berulang tidak melanjutkan tempoh dua kali.
  await fetch(`${base}/api/billing/toyyibpay/callback`, { method: 'POST', body: new URLSearchParams({ order_id: orderRef, status: '1' }) });
  assert.equal((await c('GET', '/api/me')).data.user.plan_expires_at, me.plan_expires_at);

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
