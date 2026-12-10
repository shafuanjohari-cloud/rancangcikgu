/**
 * Hurai teks kurikulum yang ditampal (daripada Excel, Google Sheets atau fail teks).
 *
 * Satu baris = satu SP. Lajur dipisahkan dengan TAB (tampal dari Excel) atau '|':
 *   Tajuk | Kod SK | Tajuk SK | Kod SP | Pernyataan SP
 *
 * Tajuk boleh dikosongkan; jika Kod SK / Tajuk SK kosong, nilai baris sebelumnya
 * diguna (sel bercantum dalam Excel). Baris kepala (bermula "Tajuk") dan baris kosong
 * diabaikan.
 *
 * @returns {{rows: object[], errors: string[]}}
 */
export function parseCurriculum(text) {
  const rows = [];
  const errors = [];
  let prev = { topic: '', sk_code: '', sk_title: '' };
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((raw, idx) => {
    // Jangan trim di hadapan: tab di awal baris bermaksud sel kosong (sel bercantum Excel).
    const line = raw.replace(/[\s]+$/, '').replace(/^ +/, '');
    if (!line.trim() || line.trim().startsWith('#')) return;
    const cols = (line.includes('\t') ? line.split('\t') : line.split('|')).map((c) => c.trim());
    if (/^tajuk$/i.test(cols[0]) && /sk/i.test(cols[1] || '')) return; // baris kepala
    if (cols.length < 5) {
      errors.push(`Baris ${idx + 1}: perlu 5 lajur (Tajuk | Kod SK | Tajuk SK | Kod SP | SP), dapat ${cols.length}.`);
      return;
    }
    const [topic, skCode, skTitle, spCode, spText] = cols;
    const row = {
      topic: topic || prev.topic,
      sk_code: skCode || prev.sk_code,
      sk_title: skTitle || prev.sk_title,
      sp_code: spCode,
      sp_text: cols.slice(4).join(' | ').trim() || spText,
    };
    if (!row.sk_code || !row.sk_title || !row.sp_code || !row.sp_text) {
      errors.push(`Baris ${idx + 1}: Kod SK, Tajuk SK, Kod SP dan SP wajib diisi.`);
      return;
    }
    for (const k of Object.keys(row)) row[k] = row[k].slice(0, 1000);
    prev = row;
    rows.push(row);
  });
  if (rows.length > 2000) errors.push('Maksimum 2000 SP bagi satu subjek.');
  return { rows, errors };
}

/** Data contoh supaya guru baharu boleh terus cuba aliran Jadual → RPT → RPH.
 *  BUKAN kandungan DSKP sebenar — guru perlu menggantikannya dengan DSKP subjek mereka. */
export const SAMPLE_CURRICULUM = `Tajuk | Kod SK | Tajuk SK | Kod SP | Pernyataan SP
Contoh Tajuk 1 | 1.1 | Contoh Standard Kandungan A | 1.1.1 | Menyatakan konsep asas A dengan betul.
 | | | 1.1.2 | Memberi contoh A dalam kehidupan harian.
 | | | 1.1.3 | Menyelesaikan masalah mudah melibatkan A.
 | 1.2 | Contoh Standard Kandungan B | 1.2.1 | Mengenal pasti ciri-ciri B.
 | | | 1.2.2 | Membandingkan B dengan A.
Contoh Tajuk 2 | 2.1 | Contoh Standard Kandungan C | 2.1.1 | Menerangkan proses C.
 | | | 2.1.2 | Menjalankan aktiviti amali C.
 | | | 2.1.3 | Merumuskan dapatan aktiviti C.
 | 2.2 | Contoh Standard Kandungan D | 2.2.1 | Mengaplikasi D dalam situasi baharu.
 | | | 2.2.2 | Menilai penyelesaian masalah D.`;
