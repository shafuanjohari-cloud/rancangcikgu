import { addDays, isoDay, mondayOf } from './dates.js';

/**
 * Kira minggu persekolahan daripada tarikh mula/tamat sesi dan senarai cuti.
 *
 * Minggu bermula hari Isnin. Minggu yang semua hari persekolahannya jatuh pada cuti
 * tidak diberi nombor (contoh: cuti penggal). Hasil:
 *   [{ week_no, monday, school_days: ['YYYY-MM-DD', ...] }]
 *
 * @param {string} startDate
 * @param {string} endDate
 * @param {{start_date:string,end_date:string}[]} holidays
 * @param {number[]} workDays hari bekerja (1=Isnin). Lalai Isnin–Jumaat.
 */
export function schoolWeeks(startDate, endDate, holidays = [], workDays = [1, 2, 3, 4, 5]) {
  if (!startDate || !endDate || startDate > endDate) return [];
  const isHoliday = (d) => holidays.some((h) => d >= h.start_date && d <= h.end_date);
  const weeks = [];
  let weekNo = 0;
  for (let monday = mondayOf(startDate); monday <= endDate; monday = addDays(monday, 7)) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(monday, i);
      if (d < startDate || d > endDate) continue;
      if (!workDays.includes(isoDay(d))) continue;
      if (isHoliday(d)) continue;
      days.push(d);
    }
    if (days.length > 0) weeks.push({ week_no: ++weekNo, monday, school_days: days });
    // Had keselamatan: sesi lebih 2 tahun tidak masuk akal.
    if (weeks.length > 110) break;
  }
  return weeks;
}

/**
 * Senarai waktu mengajar sebenar bagi satu kelas: setiap slot jadual pada setiap
 * hari persekolahan, disusun ikut tarikh dan masa.
 * @returns {{week_no:number,date:string,slot:object}[]}
 */
export function classOccurrences(weeks, slots) {
  const out = [];
  for (const w of weeks) {
    for (const date of w.school_days) {
      const day = isoDay(date);
      for (const slot of slots) {
        if (slot.day === day) out.push({ week_no: w.week_no, date, slot });
      }
    }
  }
  out.sort((a, b) => (a.date === b.date ? a.slot.start_time.localeCompare(b.slot.start_time) : a.date.localeCompare(b.date)));
  return out;
}
