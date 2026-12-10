import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';

const cfg = loadConfig();
const db = openDb(cfg.dbFile);
const app = createApp({ db, cfg });

// Buang sesi tamat tempoh setiap 6 jam.
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString()), 6 * 3600e3).unref();

app.listen(cfg.port, () => {
  console.log(`${cfg.appName} berjalan di ${cfg.baseUrl} (port ${cfg.port})`);
  if (!cfg.toyyibpay.enabled) console.log('Nota: ToyyibPay belum dikonfigurasi; butang bayar akan dinyahaktifkan.');
});
