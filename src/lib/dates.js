// Utiliti tarikh. Semua tarikh disimpan sebagai 'YYYY-MM-DD' dan dikira dalam UTC
// supaya tiada masalah zon waktu / DST.

export const DAY_NAMES = ['', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu', 'Ahad'];

export function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function parse(s) {
  return new Date(s + 'T00:00:00Z');
}

export function fmt(d) {
  return d.toISOString().slice(0, 10);
}

export function addDays(s, n) {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

/** 1 = Isnin ... 7 = Ahad */
export function isoDay(s) {
  const wd = parse(s).getUTCDay();
  return wd === 0 ? 7 : wd;
}

export function mondayOf(s) {
  return addDays(s, 1 - isoDay(s));
}
