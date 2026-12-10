import fs from 'node:fs';
import path from 'node:path';

// Muat fail .env ringkas (KEY=VALUE) jika ada, tanpa pakej tambahan.
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = process.env;

export function loadConfig(overrides = {}) {
  const cfg = {
    appName: env.APP_NAME || 'RancangCikgu',
    port: Number(env.PORT || 3000),
    baseUrl: (env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    dbFile: env.DB_FILE || path.resolve('data/app.db'),
    production: env.NODE_ENV === 'production',
    freeClassLimit: Number(env.FREE_CLASS_LIMIT || 2),
    prices: {
      monthly: { cents: Number(env.PRICE_MONTHLY_CENTS || 1190), days: 30, label: 'Pro Bulanan' },
      yearly: { cents: Number(env.PRICE_YEARLY_CENTS || 11900), days: 365, label: 'Pro Tahunan' },
    },
    bcl: {
      baseUrl: (env.BCL_API_BASE || 'https://api.bcl.my/v1').replace(/\/$/, ''),
      apiToken: env.BCL_API_TOKEN || '', // bermula "bcl_", perlukan kebenaran API Read + API Write
      portalKey: env.BCL_PORTAL_KEY || '', // 32 aksara, dari console.bayar.cash/portals
      paymentChannel: env.BCL_PAYMENT_CHANNEL || '', // kosong = pembayar pilih sendiri (FPX, DuitNow, kad...)
      webhookSecret: env.BCL_WEBHOOK_SECRET || '', // token rawak dalam URL webhook
    },
    ...overrides,
  };
  cfg.bcl.userAgent = `${cfg.appName.replace(/[^\w.-]/g, '')}/0.1`;
  cfg.bcl.enabled = Boolean(cfg.bcl.apiToken && cfg.bcl.portalKey);
  return cfg;
}
