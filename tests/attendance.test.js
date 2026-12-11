import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseCsv,
  normalizeGoogleSheetUrl,
  buildGoogleSheetTabCsvUrl,
  parseGoogleSheetHtmlViewTabs,
} from '../lib/csv.js';
import {
  normalizeVietnamese,
  extractLast3Digits,
  parseDateString,
  parseWorkValue,
  parseAttendanceCsv,
  lookupWorkerAttendance,
} from '../lib/attendance.js';
import lookupHandler from '../api/lookup.js';

const sampleCsv = readFileSync(new URL('../data/sample.csv', import.meta.url), 'utf8');
const horizontalCsv = readFileSync(
  new URL('../templates/mau-cham-cong-ngang.csv', import.meta.url),
  'utf8'
);
const calendarCsv = readFileSync(
  new URL('../templates/mau-cham-cong-theo-ngay.csv', import.meta.url),
  'utf8'
);

test('normalizeVietnamese removes accents and handles đ/Đ', () => {
  assert.equal(normalizeVietnamese('  Nguyễn   Văn   Đức '), 'nguyen van duc');
  assert.equal(normalizeVietnamese('TRẦN THỊ BÌNH'), 'tran thi binh');
});

test('extractLast3Digits handles full phones and leading-zero stripping', () => {
  assert.equal(extractLast3Digits('0912345721'), '721');
  assert.equal(extractLast3Digits('0901.234.008'), '008');
  assert.equal(extractLast3Digits('721'), '721');
  assert.equal(extractLast3Digits('8'), '008');
  assert.equal(extractLast3Digits('08'), '008');
});

test('parseDateString supports Vietnamese and ISO formats', () => {
  const d1 = parseDateString('21/3/2026');
  assert.equal(d1.display, '21/3/2026');
  assert.equal(d1.monthKey, '2026-03');
  assert.equal(d1.monthLabel, 'Tháng 3/2026');

  const d2 = parseDateString('2026-03-26');
  assert.equal(d2.display, '26/3/2026');
  assert.equal(d2.monthKey, '2026-03');

  const d3 = parseDateString('3/21/2026');
  assert.equal(d3.display, '21/3/2026');
});

test('parseWorkValue handles integers, comma decimals, and marks', () => {
  assert.equal(parseWorkValue('1'), 1);
  assert.equal(parseWorkValue('0,5'), 0.5);
  assert.equal(parseWorkValue('1.5 công'), 1.5);
  assert.equal(parseWorkValue('x'), 1);
  assert.equal(parseWorkValue('x/2'), 0.5);
  assert.equal(parseWorkValue('0'), 0);
  assert.equal(parseWorkValue('nghỉ'), 0);
});

test('normalizeGoogleSheetUrl converts share and pubhtml links to CSV', () => {
  assert.equal(
    normalizeGoogleSheetUrl('https://docs.google.com/spreadsheets/d/abc123XYZ/edit#gid=456'),
    'https://docs.google.com/spreadsheets/d/abc123XYZ/export?format=csv&gid=456'
  );
  assert.equal(
    normalizeGoogleSheetUrl('https://docs.google.com/spreadsheets/d/e/2PACX-test/pubhtml?gid=0'),
    'https://docs.google.com/spreadsheets/d/e/2PACX-test/pub?output=csv&gid=0&single=true'
  );
});

test('parseCsv handles quoted fields with commas and BOM', () => {
  const rows = parseCsv('\uFEFF"Họ tên","Ghi chú"\r\n"Nguyễn Văn A","Làm ca 1, ca 2"\r\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], 'Họ tên');
  assert.equal(rows[1][1], 'Làm ca 1, ca 2');
});

test('vertical sample CSV lookup matches Nguyễn Văn A - 721 for latest month and month filter', () => {
  const parsed = parseAttendanceCsv(sampleCsv);
  assert.equal(parsed.layout, 'vertical');

  // Default lookup -> newest month (Tháng 3/2026)
  const march = lookupWorkerAttendance(parsed.records, {
    name: 'nguyen van a',
    phone: '721',
  });
  assert.equal(march.ok, true);
  assert.equal(march.worker.header, 'Nguyễn Văn A - 721');
  assert.equal(march.selectedMonth, '2026-03');
  assert.equal(march.totalWork, 2);
  assert.deepEqual(
    march.entries.map((e) => `${e.date} : ${e.work}`),
    ['21/3/2026 : 1', '26/3/2026 : 1']
  );

  // Filter February
  const feb = lookupWorkerAttendance(parsed.records, {
    name: 'Nguyễn Văn A',
    phone: '721',
    month: '2026-02',
  });
  assert.equal(feb.ok, true);
  assert.equal(feb.totalWork, 1.5);
  assert.equal(feb.entries.length, 2);

  // Filter all months
  const all = lookupWorkerAttendance(parsed.records, {
    name: 'van a',
    phone: '721',
    month: 'all',
  });
  assert.equal(all.ok, true);
  assert.equal(all.totalWork, 3.5);
  assert.equal(all.entries.length, 4);
});

test('horizontal matrix CSV auto-detects date columns and totals workdays', () => {
  const parsed = parseAttendanceCsv(horizontalCsv);
  assert.equal(parsed.layout, 'horizontal');

  const res = lookupWorkerAttendance(parsed.records, {
    name: 'Nguyễn Văn A',
    phone: '721',
  });
  assert.equal(res.ok, true);
  assert.equal(res.totalWork, 2);
  assert.deepEqual(
    res.entries.map((e) => `${e.date} : ${e.work}`),
    ['21/3/2026 : 1', '26/3/2026 : 1']
  );
});

test('rejects wrong phone digits and handles ambiguous partial names safely', () => {
  const parsed = parseAttendanceCsv(sampleCsv);
  const wrongPhone = lookupWorkerAttendance(parsed.records, {
    name: 'Nguyễn Văn A',
    phone: '999',
  });
  assert.equal(wrongPhone.ok, false);
  assert.equal(wrongPhone.code, 'NOT_FOUND');

  const ambiguousCsv = `Họ tên,SĐT,Ngày,Số công
Nguyễn Văn An,0901234721,21/3/2026,1
Nguyễn Văn Anh,0909876721,21/3/2026,1`;
  const ambParsed = parseAttendanceCsv(ambiguousCsv);
  const ambRes = lookupWorkerAttendance(ambParsed.records, {
    name: 'Nguyễn Văn',
    phone: '721',
  });
  assert.equal(ambRes.ok, false);
  assert.equal(ambRes.code, 'AMBIGUOUS');
});

test('API handler serves lookup and metadata endpoints cleanly', async () => {
  const prevUrl = process.env.GOOGLE_SHEET_CSV_URL;
  delete process.env.GOOGLE_SHEET_CSV_URL;

  try {
    const createMockRes = () => {
      const headers = {};
      let body = '';
      return {
        statusCode: 200,
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        end(chunk) {
          body += chunk || '';
        },
        get json() {
          return JSON.parse(body);
        },
      };
    };

    const metaRes = createMockRes();
    await lookupHandler({ method: 'GET', url: '/api/lookup?meta=1' }, metaRes);
    assert.equal(metaRes.statusCode, 200);
    assert.equal(metaRes.json.isDemo, true);

    const lookupRes = createMockRes();
    await lookupHandler(
      { method: 'GET', url: '/api/lookup?name=Nguyen+Van+A&phone=721' },
      lookupRes
    );
    assert.equal(lookupRes.statusCode, 200);
    assert.equal(lookupRes.json.ok, true);
    assert.equal(lookupRes.json.worker.header, 'Nguyễn Văn A - 721');
    assert.equal(lookupRes.json.totalWork, 2);
  } finally {
    if (prevUrl !== undefined) process.env.GOOGLE_SHEET_CSV_URL = prevUrl;
  }
});

test('calendar 1..31 monthly grid template parses Nguyễn Văn A and Long 20 accurately', () => {
  const parsed = parseAttendanceCsv(calendarCsv);
  assert.equal(parsed.layout, 'calendar');

  const resA = lookupWorkerAttendance(parsed.records, {
    name: 'Nguyễn Văn A',
    phone: '721',
  });
  assert.equal(resA.ok, true);
  assert.equal(resA.selectedMonth, '2026-03');
  assert.equal(resA.totalWork, 2);
  assert.deepEqual(
    resA.entries.map((e) => `${e.date} : ${e.work}`),
    ['21/3/2026 : 1', '26/3/2026 : 1']
  );

  const resLong = lookupWorkerAttendance(parsed.records, {
    name: 'Long 20',
    phone: '201',
  });
  assert.equal(resLong.ok, true);
  assert.equal(resLong.totalWork, 13);
  assert.equal(resLong.entries.length, 11);
});

test('calendar 1..31 layout without separate SĐT column splits inline "Tên - 721"', () => {
  const inlineCsv = `Ngày,1,2,3,4,5,6,7
Tên / Thứ,Thứ 3,Thứ 4,Thứ 5,Thứ 6,Thứ 7,Chủ nhật,Thứ 2
Mẫn - 305,,,,,,,"1,0"
Nguyễn Văn A - 721,"1,5",,"0,5",,,,
Tổng,1.5,0,0.5,0,0,0,1.0`;

  const parsed = parseAttendanceCsv(inlineCsv, { defaultMonth: 'Tháng 3/2026' });
  assert.equal(parsed.layout, 'calendar');

  const res = lookupWorkerAttendance(parsed.records, {
    name: 'nguyen van a',
    phone: '721',
  });
  assert.equal(res.ok, true);
  assert.equal(res.worker.header, 'Nguyễn Văn A - 721');
  assert.equal(res.totalWork, 2);
  assert.deepEqual(
    res.entries.map((e) => `${e.date} : ${e.work}`),
    ['1/3/2026 : 1.5', '3/3/2026 : 0.5']
  );
});

test('buildGoogleSheetTabCsvUrl handles tab names and numeric gids', () => {
  const base = 'https://docs.google.com/spreadsheets/d/SHEET123/edit#gid=0';
  assert.equal(
    buildGoogleSheetTabCsvUrl(base, 'Tháng 3/2026'),
    'https://docs.google.com/spreadsheets/d/SHEET123/gviz/tq?tqx=out%3Acsv&sheet=Th%C3%A1ng+3%2F2026'
  );
  assert.equal(
    buildGoogleSheetTabCsvUrl(base, '98765'),
    'https://docs.google.com/spreadsheets/d/SHEET123/export?format=csv&gid=98765'
  );
});

test('real sheet structure (BẢNG CÔNG THÁNG 12, no phone, Tiếng thêm, 0 công, candidates)', () => {
  const realStyleCsv = `BẢNG CÔNG THÁNG 12,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,
Ngày,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,Tổng,Tiếng thêm
Tên / Thứ,Thứ 3,Thứ 4,Thứ 5,Thứ 6,Thứ 7,Chủ nhật,Thứ 2,Thứ 3,Thứ 4,Thứ 5,Thứ 6,Thứ 7,Chủ nhật,Thứ 2,Thứ 3,Thứ 4,Thứ 5,Thứ 6,Thứ 7,Chủ nhật,Thứ 2,Thứ 3,Thứ 4,Thứ 5,Thứ 6,Thứ 7,Chủ nhật,Thứ 2,Thứ 3,Thứ 4,Thứ 5,,
Long 20,"1,5","1,0","1,5","1,0","1,5","1,0","1,5","1,0","1,0","1,0","1,0",,,,,,,,,,,,,,,,,,,,,"13,0","2,0"
Vàng A Phong,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,"0,0",
Phàn A Dương,,,,,,,"0,5",,"0,5",,,,,,,,,,,,,,,,,,,,,,,"1,0",
An,,,,,,,,"0,5","1,0",,,,,,,,,,,,,,,,,,,,,,,"1,5",
Dương ( Liên),,,,,,"1,0","1,0","0,5","1,0",,,,,,,,,,,,,,,,,,,,,,,"3,5",`;

  const parsed = parseAttendanceCsv(realStyleCsv);
  assert.equal(parsed.layout, 'calendar');
  assert.equal(parsed.hasPhone, false);

  // Lookup Long 20 without phone -> includes Tiếng thêm
  const longRes = lookupWorkerAttendance(parsed.records, { name: 'long 20' });
  assert.equal(longRes.ok, true);
  assert.equal(longRes.requiresPhone, false);
  assert.equal(longRes.worker.header, 'Long 20');
  assert.equal(longRes.totalWork, 13);
  assert.equal(longRes.extraHours, 2);
  assert.equal(longRes.entries[0].date, `1/12/${new Date().getFullYear()}`);

  // Lookup 0-work worker Vàng A Phong -> found cleanly with 0 công
  const zeroRes = lookupWorkerAttendance(parsed.records, { name: 'vang a phong' });
  assert.equal(zeroRes.ok, true);
  assert.equal(zeroRes.totalWork, 0);
  assert.equal(zeroRes.entries.length, 0);

  // Exact match "An" beats partial matches like "Phàn A Dương"
  const anRes = lookupWorkerAttendance(parsed.records, { name: 'an' });
  assert.equal(anRes.ok, true);
  assert.equal(anRes.worker.name, 'An');
  assert.equal(anRes.totalWork, 1.5);

  // Multiple matches "Dương" returns tappable candidates
  const duongRes = lookupWorkerAttendance(parsed.records, { name: 'duong' });
  assert.equal(duongRes.ok, false);
  assert.equal(duongRes.code, 'AMBIGUOUS');
  assert.deepEqual(duongRes.candidates, ['Phàn A Dương', 'Dương ( Liên)']);
});

test('parseGoogleSheetHtmlViewTabs extracts unescaped tab names and gids', () => {
  const sampleHtml = `
    items.push({name: "12\\/2026", pageUrl: "https://example.com/1", gid: "0"});
    items.push({name: "1\\/2027", pageUrl: "https://example.com/2", gid: "907269021"});
    items.push({name: "2\\/2027", pageUrl: "https://example.com/3", gid: "1982377909"});
  `;
  assert.deepEqual(parseGoogleSheetHtmlViewTabs(sampleHtml), [
    { name: '12/2026', gid: '0' },
    { name: '1/2027', gid: '907269021' },
    { name: '2/2027', gid: '1982377909' },
  ]);
});
