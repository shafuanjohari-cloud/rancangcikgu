import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  school        TEXT NOT NULL DEFAULT '',
  plan          TEXT NOT NULL DEFAULT 'free',      -- free | pro
  plan_expires_at TEXT,                            -- ISO; null = tiada langganan
  is_admin      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Kurikulum: satu subjek (cth "Matematik Tahun 4") mempunyai senarai SK/SP berturutan.
CREATE TABLE IF NOT EXISTS subjects (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS standards (
  id         INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  topic      TEXT NOT NULL DEFAULT '',   -- Tajuk / Bidang
  sk_code    TEXT NOT NULL,
  sk_title   TEXT NOT NULL,
  sp_code    TEXT NOT NULL,
  sp_text    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_standards_subject ON standards(subject_id, position);

-- Takwim: satu baris setiap guru.
CREATE TABLE IF NOT EXISTS takwim (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holidays (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS slots (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id   INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  day        INTEGER NOT NULL CHECK (day BETWEEN 1 AND 7),  -- 1 = Isnin
  start_time TEXT NOT NULL,  -- HH:MM
  end_time   TEXT NOT NULL
);

-- RPT: SP mana diajar pada minggu persekolahan ke berapa, bagi setiap kelas.
CREATE TABLE IF NOT EXISTS rpt_items (
  id          INTEGER PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  week_no     INTEGER NOT NULL,
  standard_id INTEGER NOT NULL REFERENCES standards(id) ON DELETE CASCADE,
  UNIQUE (class_id, standard_id)
);
CREATE INDEX IF NOT EXISTS idx_rpt_class_week ON rpt_items(class_id, week_no);

-- RPH: satu rekod bagi setiap slot pada satu tarikh.
CREATE TABLE IF NOT EXISTS rph (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_id     INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  tajuk       TEXT NOT NULL DEFAULT '',
  sk          TEXT NOT NULL DEFAULT '',
  sp          TEXT NOT NULL DEFAULT '',
  objektif    TEXT NOT NULL DEFAULT '',
  aktiviti    TEXT NOT NULL DEFAULT '',
  bbm         TEXT NOT NULL DEFAULT '',
  pentaksiran TEXT NOT NULL DEFAULT '',
  refleksi    TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (slot_id, date)
);

CREATE TABLE IF NOT EXISTS payments (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_ref    TEXT NOT NULL UNIQUE,     -- order_number yang dihantar ke BCL
  payment_url  TEXT,
  package      TEXT NOT NULL,          -- monthly | yearly
  amount_cents INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending | paid | failed
  provider_ref TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at      TEXT
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}
