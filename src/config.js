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
    toyyibpay: {
      // Sandbox: https://dev.toyyibpay.com   Produksi: https://toyyibpay.com
      baseUrl: (env.TOYYIBPAY_BASE_URL || 'https://dev.toyyibpay.com').replace(/\/$/, ''),
      secretKey: env.TOYYIBPAY_SECRET_KEY || '',
      categoryCode: env.TOYYIBPAY_CATEGORY_CODE || '',
    },
    ...overrides,
  };
  cfg.toyyibpay.enabled = Boolean(cfg.toyyibpay.secretKey && cfg.toyyibpay.categoryCode);
  return cfg;
}
