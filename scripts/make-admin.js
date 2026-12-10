// Guna: npm run admin -- emel@contoh.com
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

const email = process.argv[2];
if (!email) {
  console.error('Guna: npm run admin -- emel@contoh.com');
  process.exit(1);
}
const db = openDb(loadConfig().dbFile);
const r = db.prepare('UPDATE users SET is_admin = 1 WHERE email = ?').run(email.toLowerCase());
console.log(r.changes ? `${email} kini admin.` : `Tiada pengguna dengan e-mel ${email}. Daftar dahulu melalui laman web.`);
