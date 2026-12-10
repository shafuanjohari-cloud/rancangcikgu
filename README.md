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
| **Langganan** | Pelan Percuma (had kelas) dan Pro (bulanan/tahunan) melalui ToyyibPay FPX, tanpa pembaharuan automatik |
| **Admin** | Statistik, cari pengguna, tambah hari Pro secara manual, tamatkan Pro |

### Keselamatan yang sudah dibina
- Kata laluan di-hash dengan scrypt. Sesi disimpan dalam kuki HttpOnly + SameSite, dan hanya hash token disimpan dalam DB.
- Perlindungan CSRF menggunakan header tersuai.
- Had cubaan log masuk.
- Setiap pertanyaan DB disemak pemilikannya, jadi guru tidak boleh melihat data guru lain (ada ujian automatik untuk ini).
- Bayaran **disahkan semula dengan ToyyibPay** (`getBillTransactions`) sebelum Pro diaktifkan. Callback palsu tidak memberi Pro, dan callback berulang tidak menggandakan tempoh.
- Header keselamatan + Content-Security-Policy yang ketat. Semua teks dipaparkan sebagai teks, bukan HTML (tiada XSS).

## Jalankan di komputer sendiri

Perlu Node.js 20 atau lebih baharu.

```bash
npm install
cp .env.example .env
npm start            # buka http://localhost:3000
npm test             # 18 ujian automatik
```

Jadikan akaun anda admin (daftar dulu melalui laman web):

```bash
npm run admin -- emel@anda.com
```

## Persediaan ToyyibPay

1. Daftar akaun di https://dev.toyyibpay.com (sandbox) untuk menguji.
2. Cipta **Category**, kemudian salin **Category Code**.
3. Salin **User Secret Key** daripada profil akaun.
4. Isi dalam `.env`:
   ```
   TOYYIBPAY_BASE_URL=https://dev.toyyibpay.com
   TOYYIBPAY_SECRET_KEY=...
   TOYYIBPAY_CATEGORY_CODE=...
   BASE_URL=https://domain-anda.my
   ```
   `BASE_URL` mesti URL awam sebenar supaya ToyyibPay boleh memanggil callback.
5. Uji bayaran dalam sandbox. Bila berjaya, daftar akaun sebenar di https://toyyibpay.com (perlu SSM) dan tukar `TOYYIBPAY_BASE_URL` kepada `https://toyyibpay.com`.

Harga ditetapkan dalam `.env` (`PRICE_MONTHLY_CENTS`, `PRICE_YEARLY_CENTS`, dalam sen). Caj FPX kini ditanggung pembayar (`billChargeToCustomer` dalam `src/payments/toyyibpay.js`). Tukar mengikut polisi anda.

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

- [ ] Daftar perniagaan dengan SSM (diperlukan untuk akaun ToyyibPay sebenar).
- [ ] Isi `public/legal/terma.html` dan `public/legal/privasi.html` (bahagian berlatar kuning) dan dapatkan semakan peguam. Termasuk polisi bayaran balik.
- [ ] Domain + HTTPS + sandaran automatik.
- [ ] Uji bayaran sandbox dari mula hingga akhir.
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
  payments/toyyibpay.js
public/                antara muka (JavaScript biasa, tanpa langkah build)
  js/views/            satu fail bagi setiap halaman
  legal/               templat Terma & Dasar Privasi
test/                  ujian logik + API (node --test)
```
