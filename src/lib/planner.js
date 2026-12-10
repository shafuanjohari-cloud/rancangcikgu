import { classOccurrences } from './takwim.js';

/**
 * Agih SP kepada minggu persekolahan, berwajaran bilangan waktu sebenar.
 *
 * Kelas yang ada 4 waktu seminggu mendapat lebih banyak SP seminggu berbanding minggu
 * yang hanya ada 1 waktu (contoh: minggu yang terpotong cuti umum). Setiap SP diletak
 * pada minggu di mana "titik tengah" bahagiannya jatuh dalam jumlah waktu kumulatif.
 *
 * @param {{id:number}[]} standards  SP mengikut turutan
 * @param {object[]} weeks           hasil schoolWeeks()
 * @param {object[]} slots           slot jadual bagi kelas ini
 * @returns {{standard_id:number, week_no:number}[]}
 */
export function distributeRpt(standards, weeks, slots) {
  const occ = classOccurrences(weeks, slots);
  if (standards.length === 0 || occ.length === 0) return [];
  const total = occ.length;
  const n = standards.length;
  return standards.map((s, i) => {
    const target = Math.floor(((i + 0.5) / n) * total); // indeks waktu 0..total-1
    return { standard_id: s.id, week_no: occ[Math.min(target, total - 1)].week_no };
  });
}

/**
 * Bahagi SP minggu ini kepada waktu-waktu kelas dalam minggu yang sama, ikut turutan.
 * Jika SP lebih sedikit daripada waktu, waktu kemudian meneruskan SP terakhir
 * (pengukuhan); jika lebih banyak, beberapa SP dikongsi satu waktu.
 *
 * @param {object[]} sps          SP minggu ini (turutan)
 * @param {number} occurrenceCount bilangan waktu kelas minggu ini
 * @returns {object[][]} senarai SP bagi setiap waktu
 */
export function splitAcrossOccurrences(sps, occurrenceCount) {
  const out = Array.from({ length: occurrenceCount }, () => []);
  if (occurrenceCount === 0 || sps.length === 0) return out;
  if (sps.length <= occurrenceCount) {
    for (let k = 0; k < occurrenceCount; k++) {
      out[k].push(sps[Math.min(Math.floor((k * sps.length) / occurrenceCount), sps.length - 1)]);
    }
  } else {
    sps.forEach((sp, i) => out[Math.floor((i * occurrenceCount) / sps.length)].push(sp));
  }
  return out;
}

/** Draf RPH awal daripada SP. Guru boleh sunting semua medan selepas itu. */
export function draftRph(sps) {
  if (sps.length === 0) {
    return { tajuk: '', sk: '', sp: '', objektif: '', aktiviti: '', bbm: '', pentaksiran: '', refleksi: '' };
  }
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];
  return {
    tajuk: uniq(sps.map((s) => s.topic || s.sk_title)).join('; '),
    sk: uniq(sps.map((s) => `${s.sk_code} ${s.sk_title}`)).join('\n'),
    sp: sps.map((s) => `${s.sp_code} ${s.sp_text}`).join('\n'),
    objektif: 'Pada akhir PdP, murid dapat:\n' + sps.map((s, i) => `${i + 1}. ${lowerFirst(s.sp_text)}`).join('\n'),
    aktiviti: '1. Set induksi\n2. \n3. \n4. Penutup / rumusan',
    bbm: '',
    pentaksiran: 'Pemerhatian; lembaran kerja',
    refleksi: '',
  };
}

function lowerFirst(s) {
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}
