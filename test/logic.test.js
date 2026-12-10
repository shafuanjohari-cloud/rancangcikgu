import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schoolWeeks, classOccurrences } from '../src/lib/takwim.js';
import { distributeRpt, splitAcrossOccurrences, draftRph } from '../src/lib/planner.js';
import { parseCurriculum, SAMPLE_CURRICULUM } from '../src/lib/curriculum.js';
import { isIsoDate, isoDay } from '../src/lib/dates.js';

test('isIsoDate menolak tarikh tidak wujud', () => {
  assert.equal(isIsoDate('2027-01-11'), true);
  assert.equal(isIsoDate('2027-02-30'), false);
  assert.equal(isIsoDate('11/01/2027'), false);
});

test('isoDay: Isnin = 1, Ahad = 7', () => {
  assert.equal(isoDay('2027-01-11'), 1); // Isnin
  assert.equal(isoDay('2027-01-17'), 7); // Ahad
});

test('schoolWeeks: minggu cuti penuh tidak dinomborkan, minggu pendek dikira', () => {
  // Isnin 4 Jan 2027 hingga Jumaat 29 Jan 2027 = 4 minggu
  const weeks = schoolWeeks('2027-01-04', '2027-01-29', [
    { start_date: '2027-01-11', end_date: '2027-01-15' }, // seminggu cuti
    { start_date: '2027-01-20', end_date: '2027-01-20' }, // cuti umum (Rabu)
  ]);
  assert.equal(weeks.length, 3);
  assert.deepEqual(weeks.map((w) => w.week_no), [1, 2, 3]);
  assert.equal(weeks[1].monday, '2027-01-18');
  assert.equal(weeks[1].school_days.length, 4);
  assert.ok(!weeks[1].school_days.includes('2027-01-20'));
});

test('schoolWeeks: sesi bermula pertengahan minggu', () => {
  const weeks = schoolWeeks('2027-01-06', '2027-01-15'); // Rabu
  assert.equal(weeks.length, 2);
  assert.deepEqual(weeks[0].school_days, ['2027-01-06', '2027-01-07', '2027-01-08']);
});

test('distributeRpt: semua SP diagih, turutan minggu tidak menurun, ikut wajaran waktu', () => {
  const weeks = schoolWeeks('2027-01-04', '2027-02-26'); // 8 minggu
  const slots = [{ id: 1, day: 1, start_time: '08:00' }, { id: 2, day: 3, start_time: '08:00' }]; // 2 waktu seminggu
  const standards = Array.from({ length: 16 }, (_, i) => ({ id: i + 1 }));
  const plan = distributeRpt(standards, weeks, slots);
  assert.equal(plan.length, 16);
  for (let i = 1; i < plan.length; i++) assert.ok(plan[i].week_no >= plan[i - 1].week_no);
  const perWeek = {};
  for (const p of plan) perWeek[p.week_no] = (perWeek[p.week_no] || 0) + 1;
  assert.deepEqual(Object.values(perWeek), [2, 2, 2, 2, 2, 2, 2, 2]);
});

test('distributeRpt: minggu yang kehilangan waktu akibat cuti menerima kurang SP', () => {
  // Minggu 2 hilang hari Isnin (cuti) -> 1 waktu sahaja
  const weeks = schoolWeeks('2027-01-04', '2027-01-22', [{ start_date: '2027-01-11', end_date: '2027-01-11' }]);
  const slots = [{ id: 1, day: 1, start_time: '08:00' }, { id: 2, day: 2, start_time: '08:00' }];
  const standards = Array.from({ length: 5 }, (_, i) => ({ id: i + 1 }));
  const plan = distributeRpt(standards, weeks, slots);
  const count = (w) => plan.filter((p) => p.week_no === w).length;
  assert.equal(count(1) + count(2) + count(3), 5);
  assert.ok(count(2) <= count(1));
});

test('distributeRpt: kosong jika tiada slot atau SP', () => {
  const weeks = schoolWeeks('2027-01-04', '2027-01-29');
  assert.deepEqual(distributeRpt([{ id: 1 }], weeks, []), []);
  assert.deepEqual(distributeRpt([], weeks, [{ day: 1, start_time: '08:00' }]), []);
});

test('classOccurrences disusun ikut tarikh dan masa', () => {
  const weeks = schoolWeeks('2027-01-04', '2027-01-08');
  const occ = classOccurrences(weeks, [{ id: 2, day: 1, start_time: '10:00' }, { id: 1, day: 1, start_time: '08:00' }, { id: 3, day: 5, start_time: '07:30' }]);
  assert.deepEqual(occ.map((o) => o.slot.id), [1, 2, 3]);
});

test('splitAcrossOccurrences: lebih waktu daripada SP, dan sebaliknya', () => {
  assert.deepEqual(splitAcrossOccurrences(['a'], 3), [['a'], ['a'], ['a']]);
  assert.deepEqual(splitAcrossOccurrences(['a', 'b'], 4), [['a'], ['a'], ['b'], ['b']]);
  assert.deepEqual(splitAcrossOccurrences(['a', 'b', 'c'], 2), [['a', 'b'], ['c']]);
  assert.deepEqual(splitAcrossOccurrences([], 2), [[], []]);
});

test('draftRph mengisi SK, SP dan objektif', () => {
  const d = draftRph([{ topic: 'Nombor', sk_code: '1.1', sk_title: 'Nilai Nombor', sp_code: '1.1.1', sp_text: 'Menamakan nombor.' }]);
  assert.equal(d.tajuk, 'Nombor');
  assert.equal(d.sk, '1.1 Nilai Nombor');
  assert.equal(d.sp, '1.1.1 Menamakan nombor.');
  assert.match(d.objektif, /menamakan nombor/);
});

test('parseCurriculum: TAB dan |, sel bercantum diwarisi, baris kepala diabaikan', () => {
  const { rows, errors } = parseCurriculum('Tajuk\tKod SK\tTajuk SK\tKod SP\tSP\nNombor\t1.1\tNilai\t1.1.1\tSatu\n\t\t\t1.1.2\tDua\nX | 2.1 | Wang | 2.1.1 | Tiga | dengan paip');
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].sk_code, '1.1');
  assert.equal(rows[1].topic, 'Nombor');
  assert.equal(rows[2].sp_text, 'Tiga | dengan paip');
});

test('parseCurriculum melaporkan baris rosak', () => {
  const { errors } = parseCurriculum('1.1 | Nilai');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Baris 1/);
});

test('data contoh boleh dihurai', () => {
  const { rows, errors } = parseCurriculum(SAMPLE_CURRICULUM);
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 10);
});
