import { api } from '../api.js';
import { el, field, formData, busy, rm } from '../ui.js';
import { state, refreshMe, go } from '../app.js';

function topbar() {
  return el(
    'header',
    { class: 'topbar' },
    el('a', { href: '#/', class: 'brand' }, el('span', { class: 'brand-mark' }, 'R'), state.appName),
    el('nav', {}, el('a', { href: '#/', class: 'link' }, 'Utama'), el('a', { href: '#/masuk', class: 'btn btn-ghost' }, 'Log masuk'), el('a', { href: '#/daftar', class: 'btn btn-primary' }, 'Daftar percuma'))
  );
}

function footer() {
  return el(
    'footer',
    { class: 'site-foot' },
    el('span', {}, `© ${new Date().getFullYear()} ${state.appName}`),
    el('a', { href: '/legal/terma.html' }, 'Terma & Syarat'),
    el('a', { href: '/legal/privasi.html' }, 'Dasar Privasi')
  );
}

export function landingView() {
  const p = state.prices || { monthly: { cents: 1190 }, yearly: { cents: 11900 } };
  const limit = state.limits.freeClassLimit ?? 2;
  const step = (n, title, text) => el('div', { class: 'step' }, el('span', { class: 'step-n' }, n), el('h3', {}, title), el('p', {}, text));
  return el(
    'div',
    { class: 'public' },
    topbar(),
    el(
      'section',
      { class: 'hero' },
      el('p', { class: 'eyebrow' }, 'Untuk guru Malaysia'),
      el('h1', {}, 'Isi jadual sekali. RPT dan RPH menyusul sendiri.'),
      el('p', { class: 'lead' }, 'Masukkan SK & SP subjek anda, tetapkan takwim dan jadual waktu. Sistem mengagih SP ke minggu persekolahan sebenar dan menyediakan draf RPH setiap waktu, sedia untuk disunting dan dicetak.'),
      el('div', { class: 'actions' }, el('a', { href: '#/daftar', class: 'btn btn-primary btn-lg' }, 'Mula percuma'), el('a', { href: '#/masuk', class: 'btn btn-ghost btn-lg' }, 'Saya sudah ada akaun')),
      el('p', { class: 'muted small' }, 'Tiada kad bank diperlukan.')
    ),
    el(
      'section',
      { class: 'steps' },
      step('1', 'Kurikulum', 'Tampal senarai SK/SP dari Excel atau DSKP panitia. Satu baris, satu SP.'),
      step('2', 'Takwim & jadual', 'Tarikh sesi, cuti, dan waktu mengajar setiap kelas. Diisi sekali setahun.'),
      step('3', 'RPT automatik', 'SP diagih ikut minggu sebenar, berwajaran bilangan waktu. Ubah minggu bila perlu.'),
      step('4', 'RPH mingguan', 'Draf RPH setiap waktu terisi daripada RPT. Sunting, simpan, cetak.')
    ),
    el(
      'section',
      { class: 'pricing', id: 'harga' },
      el('h2', {}, 'Harga'),
      el(
        'div',
        { class: 'price-grid' },
        el('div', { class: 'price-card' }, el('h3', {}, 'Percuma'), el('p', { class: 'price' }, 'RM0'), el('ul', {}, el('li', {}, `Sehingga ${limit} kelas`), el('li', {}, 'Kurikulum, takwim, jadual, RPT & RPH'), el('li', {}, 'Cetak RPH (dengan nota kaki)'))),
        el(
          'div',
          { class: 'price-card featured' },
          el('h3', {}, 'Pro'),
          el('p', { class: 'price' }, rm(p.yearly.cents), el('small', {}, ' /tahun')),
          el('p', { class: 'muted small' }, `atau ${rm(p.monthly.cents)} sebulan`),
          el('ul', {}, el('li', {}, 'Kelas tanpa had'), el('li', {}, 'Cetakan tanpa nota kaki'), el('li', {}, 'Bayar dengan FPX, DuitNow atau e-dompet. Tiada pembaharuan automatik'))
        )
      )
    ),
    footer()
  );
}

function authCard(title, form, alt) {
  return el('div', { class: 'public' }, topbar(), el('div', { class: 'auth-wrap' }, el('div', { class: 'card auth-card' }, el('h1', {}, title), form, alt)), footer());
}

export function loginView() {
  const form = el(
    'form',
    { class: 'stack' },
    field('E-mel', el('input', { name: 'email', type: 'email', required: true, autocomplete: 'email' })),
    field('Kata laluan', el('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Log masuk')
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('button'), async () => {
      await api.post('/api/auth/login', formData(form));
      await refreshMe();
      go('#/');
    });
  });
  return authCard('Log masuk', form, el('p', { class: 'muted' }, 'Belum ada akaun? ', el('a', { href: '#/daftar' }, 'Daftar percuma')));
}

export function registerView() {
  const form = el(
    'form',
    { class: 'stack' },
    field('Nama penuh', el('input', { name: 'name', required: true, maxlength: 120, autocomplete: 'name' })),
    field('Sekolah', el('input', { name: 'school', maxlength: 160 }), 'Dipaparkan pada cetakan RPH.'),
    field('E-mel', el('input', { name: 'email', type: 'email', required: true, autocomplete: 'email' })),
    field('Kata laluan', el('input', { name: 'password', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), 'Sekurang-kurangnya 8 aksara.'),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'agree', required: true }), ' Saya bersetuju dengan ', el('a', { href: '/legal/terma.html', target: '_blank' }, 'Terma & Syarat'), ' dan ', el('a', { href: '/legal/privasi.html', target: '_blank' }, 'Dasar Privasi'), '.'),
    el('button', { class: 'btn btn-primary', type: 'submit' }, 'Daftar akaun')
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('button[type=submit]'), async () => {
      const d = formData(form);
      await api.post('/api/auth/register', { ...d, agree: d.agree === 'on' });
      await refreshMe();
      go('#/');
    });
  });
  return authCard('Daftar akaun', form, el('p', { class: 'muted' }, 'Sudah ada akaun? ', el('a', { href: '#/masuk' }, 'Log masuk')));
}
