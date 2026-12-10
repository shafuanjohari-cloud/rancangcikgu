# RancangCikgu

Sistem perancangan PdP untuk guru Malaysia. Guru isi kurikulum, takwim dan jadual waktu sekali. Selepas itu RPT diagih automatik ke minggu persekolahan sebenar, dan RPH setiap waktu terisi daripada RPT.

> "RancangCikgu" ialah nama sementara. Tukar melalui `APP_NAME` dalam `.env`, dan tukar logo "R" dalam `public/favicon.svg` serta `public/js/app.js`.

## Apa yang ada (versi 0.1)

| Modul | Fungsi |
|---|---|
| **Akaun** | Daftar, log masuk, tukar kata laluan, padam akaun (semua data dipadam) |
| **Kurikulum** | Subjek + senarai SK/SP. Tampal terus dari Excel (TAB) atau teks berformat `Tajuk \| Kod SK \| Tajuk SK \| Kod SP \| SP`. Ada data contoh untuk mencuba |
| **Takwim** | Tarikh sesi + cuti → minggu persekolahan bernombor (minggu cuti penuh dilangkau, minggu pendek ditanda) |
| **Jadual Waktu** | Kelas (satu kelas = satu subjek) + waktu mengajar. Waktu bertembung ditolak |
| **RPT** | Jana automatik: SP diagih berwajaran bilangan waktu sebenar setiap minggu. Pindah mana-mana SP ke minggu lain. Cetak |
| **RPH** | Draf setiap waktu daripada RPT (Tajuk, SK, SP, Objektif, Aktiviti, BBM, Pentaksiran, Refleksi). Sunting, simpan satu-satu atau sekali gus, cetak / PDF A4 |
| **Langganan** | Pelan Percuma (had kelas) dan Pro (bulanan/tahunan) melalui **BCL.my** (FPX, DuitNow, kad, e-dompet), tanpa pembaharuan automatik |
| **Admin** | Statistik, cari pengguna, tambah hari Pro secara manual, tamatkan Pro |

### Keselamatan yang sudah dibina
- Kata laluan di-hash dengan scrypt. Sesi disimpan dalam kuki HttpOnly + SameSite, dan hanya hash token disimpan dalam DB.
- Perlindungan CSRF menggunakan header tersuai.
- Had cubaan log masuk.
- Setiap pertanyaan DB disemak pemilikannya, jadi guru tidak boleh melihat data guru lain (ada ujian automatik untuk ini).
- Bayaran **disahkan semula dengan API BCL** (`GET /transaction/{order_number}`, status 3 = berjaya) sebelum Pro diaktifkan. BCL tidak menandatangani webhook, jadi webhook hanya mencetuskan semakan. Webhook palsu tidak memberi Pro, jumlah yang kurang daripada harga ditolak, dan webhook berulang tidak menggandakan tempoh.
- Header keselamatan + Content-Security-Policy yang ketat. Semua teks dipaparkan sebagai teks, bukan HTML (tiada XSS).

## Jalankan di komputer sendiri

Perlu Node.js 20 atau lebih baharu.

```bash
npm install
cp .env.example .env
npm start            # buka http://localhost:3000
npm test             # 20 ujian automatik
```

Jadikan akaun anda admin (daftar dulu melalui laman web):

```bash
npm run admin -- emel@anda.com
```

## Versi demo (tanpa server)

`npm run build:demo` menghasilkan folder `dist-demo/`: salinan statik aplikasi yang
menggunakan API tiruan dalam pelayar (`demo/mock-api.js`). Data disimpan dalam
localStorage pelayar sahaja, dan bayaran dimatikan. Sesuai untuk tunjuk kepada bakal
pelanggan; boleh dihoskan di mana-mana hos statik.

## Persediaan bayaran BCL.my

BCL.my ialah produk Bayarcash Sdn. Bhd. Wang diterima ke akaun Bayarcash anda.

1. Daftar di https://bcl.my, kemudian sambungkan akaun Bayarcash anda (dalam BCL: *Connect your Bayarcash account*).
2. **Token API:** dalam BCL, pergi ke **Platform Setup → Integrations → Developer → API tokens → Create new API token**. Tanda **API Read** dan **API Write**. Token bermula dengan `bcl_`.
3. **Portal key:** salin dari https://console.bayar.cash/portals (32 aksara). Cadangan: cipta satu portal khas untuk langganan sistem ini supaya laporan mudah disemak.
4. Jana token webhook rawak: `openssl rand -hex 24`.
5. Isi dalam `.env`:
   ```
   BASE_URL=https://domain-anda.my
   BCL_API_TOKEN=bcl_...
   BCL_PORTAL_KEY=...
   BCL_WEBHOOK_SECRET=...
   ```
6. Dalam BCL, pergi ke **Platform Setup → Link Configuration** dan tetapkan dua perkara (tetapan ini terpakai untuk semua payment link):
   - **Thank-you page / redirect:** `https://domain-anda.my/bayar/selesai`
   - **Webhook:** `https://domain-anda.my/api/billing/bcl/webhook/<BCL_WEBHOOK_SECRET>`
7. Uji dengan **Test Mode** BCL dahulu (bayaran ke sandbox Bayarcash), kemudian matikan Test Mode untuk bayaran sebenar.

Cara pengesahan berfungsi:
- Guru tekan "Bayar sekarang", dan sistem mencipta payment link BCL (`POST /payment-link`).
- Selepas bayar, guru kembali ke `/bayar/selesai` dan sistem menyemak status dengan API BCL.
- Webhook juga mencetuskan semakan yang sama, supaya Pro tetap aktif walaupun guru menutup tab sebelum kembali.
- Butang **"Semak status bayaran"** di halaman Langganan menjadi sandaran jika kedua-duanya terlepas.

Harga ditetapkan dalam `.env` (`PRICE_MONTHLY_CENTS`, `PRICE_YEARLY_CENTS`, dalam sen). Caj gateway ditetapkan dalam BCL (*Set your gateway fees*).

## Deploy (cadangan)

Sistem ini satu proses Node + satu fail SQLite. Ia mudah dan murah, dan cukup untuk ribuan guru.

1. Sewa VPS kecil (1 vCPU / 1 GB RAM), sebaiknya di Malaysia atau Singapura.
2. Pasang Node 20+, salin projek, kemudian jalankan `npm install --omit=dev`.
3. Tetapkan `.env` dengan `NODE_ENV=production` dan `BASE_URL=https://domain-anda.my`.
4. Jalankan sebagai servis (`systemd` atau `pm2 start src/server.js --name rancangcikgu`).
5. Letak **Caddy** di hadapan untuk HTTPS automatik:
   ```
   domain-anda.my {
     reverse_proxy localhost:3000
   }
   ```
6. **Sandaran harian** fail `data/app.db` (penting!):
   ```bash
   sqlite3 data/app.db ".backup 'backup/app-$(date +%F).db'"
   ```
   Simpan salinan di luar pelayan.

## Sebelum mula menjual: senarai semak

- [ ] Daftar perniagaan dengan SSM dan lengkapkan pengesahan akaun Bayarcash/BCL.
- [ ] Isi `public/legal/terma.html` dan `public/legal/privasi.html` (bahagian berlatar kuning) dan dapatkan semakan peguam. Termasuk polisi bayaran balik.
- [ ] Domain + HTTPS + sandaran automatik.
- [ ] Uji bayaran dalam Test Mode BCL dari mula hingga akhir, termasuk webhook.
- [ ] **Kandungan DSKP:** DSKP ialah hak cipta KPM. Pada masa ini setiap guru memasukkan SK/SP sendiri. Jika anda mahu menyediakan DSKP siap untuk semua guru, dapatkan nasihat tentang kebenaran penggunaan dahulu.
- [ ] Fungsi "lupa kata laluan" (perlu servis e-mel, lihat pelan seterusnya). Buat masa ini admin boleh membantu secara manual.

## Pelan seterusnya (cadangan turutan)

1. **Lupa kata laluan melalui e-mel** (perlu SMTP / Resend / Brevo).
2. **Log masuk Google / DELIMa.**
3. **Bank kurikulum dikongsi**: admin memasukkan SK/SP sekali, dan semua guru memilih daripada senarai.
4. **Penjana AI** untuk objektif, aktiviti dan refleksi RPH (Pro). Kos API dikira setiap penggunaan.
5. **Eksport Word / Google Drive** dan templat RPH sekolah.
6. **PBD**: senarai murid, TP1–TP6 bagi setiap SP, laporan. Data murid memerlukan semakan PDPA yang lebih ketat.

## Struktur kod

```
src/
  server.js            titik mula
  app.js               semua laluan API
  db.js                skema SQLite
  auth.js              kata laluan, sesi, had cubaan
  config.js            tetapan daripada .env
  lib/takwim.js        kira minggu persekolahan
  lib/planner.js       agihan RPT & draf RPH
  lib/curriculum.js    hurai SK/SP yang ditampal
  payments/bcl.js       integrasi BCL.my (payment link + semakan status)
public/                antara muka (JavaScript biasa, tanpa langkah build)
  js/views/            satu fail bagi setiap halaman
  legal/               templat Terma & Dasar Privasi
test/                  ujian logik + API (node --test)
```
