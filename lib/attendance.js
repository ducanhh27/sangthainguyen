import { parseCsv } from './csv.js';

const WEEKDAYS_VI = [
  'Chủ nhật',
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
];

/**
 * Strips Vietnamese diacritics and normalizes whitespace for reliable matching.
 */
export function normalizeVietnamese(value) {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts the last 3 digits from a phone string.
 * Pads leading zeros if Google Sheets stripped them from a 3-digit entry (e.g. "007" -> "7").
 */
export function extractLast3Digits(phone) {
  if (phone === null || phone === undefined) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 3) {
    return digits.slice(-3);
  }
  return digits.padStart(3, '0');
}

export function buildDateObject(year, month, day) {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const jsDate = new Date(Date.UTC(year, month - 1, day));
  if (
    jsDate.getUTCFullYear() !== year ||
    jsDate.getUTCMonth() !== month - 1 ||
    jsDate.getUTCDate() !== day
  ) {
    return null;
  }

  const monthPadded = String(month).padStart(2, '0');
  const dayPadded = String(day).padStart(2, '0');

  return {
    day,
    month,
    year,
    display: `${day}/${month}/${year}`,
    iso: `${year}-${monthPadded}-${dayPadded}`,
    monthKey: `${year}-${monthPadded}`,
    monthLabel: `Tháng ${month}/${year}`,
    sortKey: year * 10000 + month * 100 + day,
    weekday: WEEKDAYS_VI[jsDate.getUTCDay()],
  };
}

/**
 * Extracts { year, month } from strings such as "Tháng 3/2026", "3/2026", "2026-03",
 * "T3-2026", or "BẢNG CÔNG THÁNG 12" (defaults to current year when year is omitted).
 */
export function parseMonthYear(raw, fallbackYear = new Date().getFullYear()) {
  if (!raw) return null;
  const text = normalizeVietnamese(raw);
  if (!text) return null;

  // YYYY-MM or YYYY/MM
  let m = text.match(/\b(20\d{2})\s*[-/]\s*(\d{1,2})\b/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // "thang 3/2026", "thang 3 nam 2026", "t3/2026", "03/2026", "3-2026"
  m = text.match(/(?:thang\s*|t)?(\d{1,2})\s*(?:[-/.]|nam\s*)\s*(20\d{2})\b/);
  if (m) {
    const month = Number(m[1]);
    const year = Number(m[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }

  // "bang cong thang 12" or "thang 12" (no year -> use fallbackYear)
  m = text.match(/\bthang\s*(\d{1,2})\b/);
  if (m) {
    const month = Number(m[1]);
    if (month >= 1 && month <= 12) return { year: fallbackYear, month };
  }

  return null;
}

/**
 * Parses common Vietnamese and ISO date strings into a normalized date object.
 * Supports: dd/mm/yyyy, d/m/yyyy, dd-mm-yyyy, dd/mm/yy, yyyy-mm-dd, yyyy/mm/dd.
 */
export function parseDateString(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;

  let day;
  let month;
  let year;

  // ISO format: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    // Vietnamese format: DD/MM/YYYY or D/M/YYYY or DD-MM-YYYY (with optional leading weekday)
    const vnMatch = text.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (!vnMatch) return null;

    let first = Number(vnMatch[1]);
    let second = Number(vnMatch[2]);
    year = Number(vnMatch[3]);
    if (year < 100) year += 2000;

    // Auto-handle accidental US M/D/YYYY if second number > 12 and first <= 12
    if (second > 12 && first <= 12) {
      month = first;
      day = second;
    } else {
      day = first;
      month = second;
    }
  }

  return buildDateObject(year, month, day);
}

/**
 * Parses a workday cell into a positive number, or 0 if empty/absent.
 * Supports: "1", "0.5", "0,5", "1 công", "x", "X", "1/2", "x/2".
 */
export function parseWorkValue(raw) {
  if (raw === null || raw === undefined) return 0;
  const text = String(raw).trim();
  if (!text) return 0;

  const norm = normalizeVietnamese(text);
  if (['0', '-', '--', 'nghi', 'p', 'kp', 'v', 'o', 'off', 'khong'].includes(norm)) {
    return 0;
  }
  if (['x', '✓', '✔', 'co', 'di lam'].includes(norm)) {
    return 1;
  }
  if (['x/2', '1/2', 'nua', 'nua cong'].includes(norm)) {
    return 0.5;
  }

  // Extract number, allowing Vietnamese comma decimal separator (e.g. "0,5 công")
  const numMatch = norm.match(/^(\d+(?:[.,]\d+)?)\s*(?:cong)?$/);
  if (numMatch) {
    const num = Number(numMatch[1].replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? roundWork(num) : 0;
  }

  return 0;
}

export function roundWork(num) {
  return Math.round(num * 100) / 100;
}

function matchesHeader(cell, patterns) {
  const norm = normalizeVietnamese(cell);
  return patterns.some((p) => norm === p || norm.includes(p));
}

function detectHeaderInfo(rows) {
  const namePatterns = ['ho ten', 'ho va ten', 'ten cong nhan', 'ten nhan vien', 'cong nhan', 'ten', 'name'];
  const phonePatterns = ['sdt', 'so dien thoai', 'dien thoai', '3 so', 'so cuoi', 'phone', 'tel'];
  const datePatterns = ['ngay', 'date', 'thoi gian'];
  const workPatterns = ['so cong', 'ngay cong', 'cong', 'work'];
  const notePatterns = ['ghi chu', 'note', 'mo ta', 'cong trinh', 'ca lam', 'noi dung'];

  const maxScan = Math.min(rows.length, 10);

  for (let r = 0; r < maxScan; r++) {
    const header = rows[r];
    const nameCol = header.findIndex((c) => matchesHeader(c, namePatterns));
    const phoneCol = header.findIndex((c) => matchesHeader(c, phonePatterns));

    if (nameCol === -1 || phoneCol === -1) continue;

    // Check for horizontal matrix layout (date columns in header)
    const dateCols = [];
    for (let c = 0; c < header.length; c++) {
      if (c === nameCol || c === phoneCol) continue;
      const parsed = parseDateString(header[c]);
      if (parsed) {
        dateCols.push({ index: c, date: parsed });
      }
    }

    if (dateCols.length > 0) {
      return {
        layout: 'horizontal',
        headerRowIndex: r,
        nameCol,
        phoneCol,
        dateCols,
      };
    }

    // Check for vertical log layout
    const dateCol = header.findIndex((c, idx) => idx !== nameCol && idx !== phoneCol && matchesHeader(c, datePatterns));
    const workCol = header.findIndex(
      (c, idx) => idx !== nameCol && idx !== phoneCol && idx !== dateCol && matchesHeader(c, workPatterns)
    );
    const noteCol = header.findIndex(
      (c, idx) =>
        idx !== nameCol && idx !== phoneCol && idx !== dateCol && idx !== workCol && matchesHeader(c, notePatterns)
    );

    if (dateCol !== -1 && workCol !== -1) {
      return {
        layout: 'vertical',
        headerRowIndex: r,
        nameCol,
        phoneCol,
        dateCol,
        workCol,
        noteCol,
      };
    }
  }

  return null;
}

function splitNameAndPhone(rawName) {
  const text = String(rawName || '').trim();
  if (!text) return { name: '', phoneLast3: '' };

  // Matches "Nguyễn Văn A - 721", "Nguyễn Văn A (721)", "Nguyễn Văn A - 0912345721"
  const sepMatch = text.match(/^(.+?)\s*[-–—|/(\[]\s*(\d{3,11})\s*[)\]]?\s*$/);
  if (sepMatch) {
    return {
      name: sepMatch[1].trim(),
      phoneLast3: extractLast3Digits(sepMatch[2]),
    };
  }

  // Matches trailing 3+ digits separated by space: "Nguyễn Văn A 721"
  const spaceMatch = text.match(/^(.+?)\s+(\d{3,11})$/);
  if (spaceMatch) {
    return {
      name: spaceMatch[1].trim(),
      phoneLast3: extractLast3Digits(spaceMatch[2]),
    };
  }

  return { name: text, phoneLast3: '' };
}

function isWeekdaySubheaderRow(row, dayCols) {
  if (!row || dayCols.length === 0) return false;
  let weekdayHits = 0;
  for (const dc of dayCols) {
    const norm = normalizeVietnamese(row[dc.index] || '');
    if (
      /^thu\s*[2-7]$/.test(norm) ||
      norm === 'chu nhat' ||
      norm === 'cn' ||
      /^t[2-7]$/.test(norm)
    ) {
      weekdayHits++;
    }
  }
  return weekdayHits >= Math.min(3, dayCols.length);
}

function isSummaryRowName(name) {
  const norm = normalizeVietnamese(name);
  return norm === 'tong' || norm === 'cong' || norm === 'total' || norm.startsWith('tong cong');
}

function detectCalendarLayout(rows, defaultMonth) {
  const phonePatterns = ['sdt', 'so dien thoai', 'dien thoai', '3 so', 'so cuoi', 'phone', 'tel'];
  const namePatterns = ['ho ten', 'ho va ten', 'ten', 'cong nhan', 'nhan vien', 'name', 'ngay'];
  const maxScan = Math.min(rows.length, 10);

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    const dayCols = [];
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] || '').trim();
      if (/^\d{1,2}$/.test(cell)) {
        const dayNum = Number(cell);
        if (dayNum >= 1 && dayNum <= 31) {
          dayCols.push({ index: c, day: dayNum });
        }
      }
    }

    if (dayCols.length < 5) continue;

    // Ensure day numbers look like a calendar sequence (at least 3 increasing pairs)
    let increasing = 0;
    for (let i = 1; i < dayCols.length; i++) {
      if (dayCols[i].day > dayCols[i - 1].day) increasing++;
    }
    if (increasing < 3) continue;

    const firstDayColIdx = dayCols[0].index;
    if (firstDayColIdx === 0) continue;

    const nextRow = rows[r + 1];
    const hasWeekdayRow = isWeekdaySubheaderRow(nextRow, dayCols);
    const dataStartRow = hasWeekdayRow ? r + 2 : r + 1;

    // Find nameCol and optional phoneCol among columns before firstDayColIdx
    let phoneCol = -1;
    let nameCol = -1;
    for (let c = 0; c < firstDayColIdx; c++) {
      const h1 = row[c] || '';
      const h2 = hasWeekdayRow ? nextRow[c] || '' : '';
      if (phoneCol === -1 && (matchesHeader(h1, phonePatterns) || matchesHeader(h2, phonePatterns))) {
        phoneCol = c;
      } else if (nameCol === -1 && (matchesHeader(h1, namePatterns) || matchesHeader(h2, namePatterns))) {
        nameCol = c;
      }
    }

    if (nameCol === -1) {
      nameCol = phoneCol === 0 ? 1 : 0;
    }
    if (phoneCol === -1 && firstDayColIdx >= 2) {
      // If there are 2 columns before day 1 (e.g. Name | SĐT), pick the other column if not STT
      const otherCol = nameCol === 0 ? 1 : 0;
      const h1 = normalizeVietnamese(row[otherCol] || '');
      const h2 = normalizeVietnamese(hasWeekdayRow ? nextRow[otherCol] || '' : '');
      if (h1 !== 'stt' && h2 !== 'stt') {
        phoneCol = otherCol;
      }
    }

    // Resolve month/year from defaultMonth, header rows, or current date
    let monthYear = parseMonthYear(defaultMonth);
    if (!monthYear) {
      outer: for (let hr = 0; hr <= (hasWeekdayRow ? r + 1 : r); hr++) {
        for (const cell of rows[hr] || []) {
          const parsed = parseMonthYear(cell);
          if (parsed) {
            monthYear = parsed;
            break outer;
          }
        }
      }
    }
    if (!monthYear) {
      const now = new Date();
      monthYear = { year: now.getFullYear(), month: now.getMonth() + 1 };
    }

    // Detect optional overtime / extra hours column (e.g. "Tiếng thêm", "Giờ thêm")
    const overtimePatterns = ['tieng them', 'gio them', 'tang ca', 'ot'];
    const overtimeCol = row.findIndex((c, idx) => {
      if (idx <= dayCols[dayCols.length - 1].index) return false;
      const h2 = hasWeekdayRow ? nextRow[idx] || '' : '';
      return matchesHeader(c, overtimePatterns) || matchesHeader(h2, overtimePatterns);
    });

    return {
      layout: 'calendar',
      headerRowIndex: r,
      dataStartRow,
      nameCol,
      phoneCol,
      dayCols,
      overtimeCol,
      year: monthYear.year,
      month: monthYear.month,
    };
  }

  return null;
}

/**
 * Parses CSV text (vertical log, horizontal full-date matrix, or calendar 1..31 monthly grid)
 * into normalized attendance records.
 */
export function parseAttendanceCsv(csvText, { defaultMonth } = {}) {
  const rows = parseCsv(csvText);
  if (rows.length === 0) {
    return { layout: 'unknown', records: [], hasPhone: false };
  }

  const info = detectHeaderInfo(rows) || detectCalendarLayout(rows, defaultMonth);
  if (!info) {
    // Fallback: assume vertical 4-column CSV without recognized header (Name, Phone, Date, Work, [Note])
    const records = [];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (row.length < 4) continue;
      const name = String(row[0] || '').trim();
      const phoneLast3 = extractLast3Digits(row[1]);
      const date = parseDateString(row[2]);
      const work = parseWorkValue(row[3]);
      const note = row[4] ? String(row[4]).trim() : '';
      if (name && phoneLast3 && date && work > 0) {
        records.push({ name, phoneLast3, date, work, note });
      }
    }
    return {
      layout: 'fallback',
      records,
      hasPhone: records.some((rec) => Boolean(rec.phoneLast3)),
    };
  }

  const records = [];

  if (info.layout === 'vertical') {
    for (let r = info.headerRowIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      const name = String(row[info.nameCol] || '').trim();
      const phoneLast3 = extractLast3Digits(row[info.phoneCol]);
      const date = parseDateString(row[info.dateCol]);
      const work = parseWorkValue(row[info.workCol]);
      const note = info.noteCol !== -1 ? String(row[info.noteCol] || '').trim() : '';

      if (!name || !phoneLast3 || !date || work <= 0) continue;
      records.push({ name, phoneLast3, date, work, note });
    }
  } else if (info.layout === 'horizontal') {
    for (let r = info.headerRowIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      const name = String(row[info.nameCol] || '').trim();
      const phoneLast3 = extractLast3Digits(row[info.phoneCol]);
      if (!name || !phoneLast3) continue;

      for (const dc of info.dateCols) {
        const work = parseWorkValue(row[dc.index]);
        if (work > 0) {
          records.push({ name, phoneLast3, date: dc.date, work, note: '' });
        }
      }
    }
  } else if (info.layout === 'calendar') {
    const monthDateAnchor = buildDateObject(info.year, info.month, 1);

    for (let r = info.dataStartRow; r < rows.length; r++) {
      const row = rows[r];
      const rawName = String(row[info.nameCol] || '').trim();
      if (!rawName || isSummaryRowName(rawName)) continue;

      let name = rawName;
      let phoneLast3 = info.phoneCol !== -1 ? extractLast3Digits(row[info.phoneCol]) : '';
      if (!phoneLast3 && info.phoneCol === -1) {
        // Only split inline "- 721" if explicitly separated by dash/parens, not "Long 20"
        const explicitSep = rawName.match(/^(.+?)\s*[-–—|/(\[]\s*(\d{3,11})\s*[)\]]?\s*$/);
        if (explicitSep) {
          name = explicitSep[1].trim();
          phoneLast3 = extractLast3Digits(explicitSep[2]);
        }
      }

      if (!name) continue;

      const extraHours =
        info.overtimeCol !== -1 ? parseWorkValue(row[info.overtimeCol]) : 0;

      let addedWorkDays = 0;
      for (const dc of info.dayCols) {
        const work = parseWorkValue(row[dc.index]);
        if (work > 0) {
          const date = buildDateObject(info.year, info.month, dc.day);
          if (date) {
            records.push({
              name,
              phoneLast3,
              date,
              work,
              note: '',
              extraHours: addedWorkDays === 0 ? extraHours : 0,
            });
            addedWorkDays++;
          }
        }
      }

      // Preserve workers who have 0 workdays so far in the month (e.g. "0,0")
      if (addedWorkDays === 0 && monthDateAnchor) {
        records.push({
          name,
          phoneLast3,
          date: monthDateAnchor,
          work: 0,
          note: '',
          extraHours,
          isEmptyMonthMarker: true,
        });
      }
    }
  }

  return {
    layout: info.layout,
    records,
    hasPhone: records.some((rec) => Boolean(rec.phoneLast3)),
  };
}

function matchesWorkerName(workerNormName, queryNormName) {
  if (workerNormName === queryNormName) return 'exact';

  const queryTokens = queryNormName.split(' ').filter(Boolean);
  const workerTokens = workerNormName.split(' ').filter(Boolean);
  if (queryTokens.length === 0) return null;

  // Prefer whole-word match over arbitrary substring (so "an" prefers "An" over "Thân" / "Lan")
  const allWholeWords = queryTokens.every((qt) => workerTokens.includes(qt));
  if (allWholeWords) return 'word';

  if (workerNormName.includes(queryNormName)) return 'substring';

  const allPrefixWords = queryTokens.every((qt) =>
    workerTokens.some((wt) => wt.startsWith(qt))
  );
  return allPrefixWords ? 'tokens' : null;
}

/**
 * Looks up a single worker's attendance by name (+ optional last 3 phone digits when sheet has phones),
 * with optional month filtering ("YYYY-MM" or "all").
 */
export function lookupWorkerAttendance(records, { name, phone, month } = {}) {
  const queryNormName = normalizeVietnamese(name);
  const queryPhone = String(phone || '').replace(/\D/g, '');
  const datasetHasPhone = records.some((r) => Boolean(r.phoneLast3));

  if (queryNormName.length < 2) {
    return {
      ok: false,
      code: 'INVALID_NAME',
      error: 'Vui lòng nhập tên công nhân (ít nhất 2 ký tự).',
    };
  }

  if (datasetHasPhone && queryPhone.length !== 3) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Vui lòng nhập đúng 3 số cuối điện thoại.',
    };
  }

  // Group records by unique worker (normalized name + phone last 3)
  const workersMap = new Map();
  for (const rec of records) {
    const normName = normalizeVietnamese(rec.name);
    const key = `${normName}::${rec.phoneLast3 || ''}`;
    if (!workersMap.has(key)) {
      workersMap.set(key, {
        displayName: rec.name,
        normalizedName: normName,
        phoneLast3: rec.phoneLast3 || '',
        entries: [],
      });
    }
    workersMap.get(key).entries.push(rec);
  }

  const exactMatches = [];
  const wordMatches = [];
  const partialMatches = [];

  for (const worker of workersMap.values()) {
    if (datasetHasPhone && worker.phoneLast3 !== queryPhone) continue;
    const matchType = matchesWorkerName(worker.normalizedName, queryNormName);
    if (matchType === 'exact') {
      exactMatches.push(worker);
    } else if (matchType === 'word') {
      wordMatches.push(worker);
    } else if (matchType) {
      partialMatches.push(worker);
    }
  }

  let matchedWorker = null;
  let ambiguousPool = [];

  if (exactMatches.length === 1) {
    matchedWorker = exactMatches[0];
  } else if (exactMatches.length > 1) {
    ambiguousPool = exactMatches;
  } else if (wordMatches.length === 1) {
    matchedWorker = wordMatches[0];
  } else if (wordMatches.length > 1) {
    ambiguousPool = wordMatches;
  } else if (partialMatches.length === 1) {
    matchedWorker = partialMatches[0];
  } else if (partialMatches.length > 1) {
    ambiguousPool = partialMatches;
  }

  if (ambiguousPool.length > 1) {
    return {
      ok: false,
      code: 'AMBIGUOUS',
      error: datasetHasPhone
        ? 'Có nhiều người trùng tên gần giống và 3 số cuối SĐT. Vui lòng nhập đầy đủ họ và tên.'
        : 'Có nhiều công nhân trùng tên gần giống. Chọn đúng tên của bạn bên dưới:',
      candidates: datasetHasPhone
        ? undefined
        : ambiguousPool.map((w) => w.displayName).slice(0, 10),
    };
  }

  if (!matchedWorker) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      error: datasetHasPhone
        ? 'Không tìm thấy công nhân khớp với tên và 3 số cuối SĐT này. Vui lòng kiểm tra lại.'
        : 'Không tìm thấy công nhân tên này trong bảng công. Vui lòng kiểm tra lại.',
    };
  }

  // Collect all months for this worker (sorted descending: newest first)
  const monthMap = new Map();
  for (const entry of matchedWorker.entries) {
    if (!monthMap.has(entry.date.monthKey)) {
      monthMap.set(entry.date.monthKey, {
        key: entry.date.monthKey,
        label: entry.date.monthLabel,
      });
    }
  }
  const availableMonths = Array.from(monthMap.values()).sort((a, b) => b.key.localeCompare(a.key));

  // Determine active month filter
  let selectedMonth = 'all';
  if (month && month !== 'all') {
    selectedMonth = month;
  } else if (!month && availableMonths.length > 0) {
    selectedMonth = availableMonths[0].key;
  }

  // Filter entries by selected month
  const filteredAll =
    selectedMonth === 'all'
      ? matchedWorker.entries
      : matchedWorker.entries.filter((e) => e.date.monthKey === selectedMonth);

  const extraHours = roundWork(
    filteredAll.reduce((sum, e) => sum + (Number(e.extraHours) || 0), 0)
  );

  const filteredWork = filteredAll.filter((e) => !e.isEmptyMonthMarker && e.work > 0);

  // Sort chronologically ascending and combine identical dates without notes
  const sorted = [...filteredWork].sort((a, b) => a.date.sortKey - b.date.sortKey);
  const entries = [];
  for (const item of sorted) {
    const prev = entries[entries.length - 1];
    if (prev && prev.dateIso === item.date.iso && !prev.note && !item.note) {
      prev.work = roundWork(prev.work + item.work);
    } else {
      entries.push({
        date: item.date.display,
        dateIso: item.date.iso,
        weekday: item.date.weekday,
        monthKey: item.date.monthKey,
        work: item.work,
        note: item.note || '',
      });
    }
  }

  const totalWork = roundWork(entries.reduce((sum, e) => sum + e.work, 0));
  const uniqueDates = new Set(entries.map((e) => e.dateIso)).size;

  const selectedMonthLabel =
    selectedMonth === 'all'
      ? 'Tất cả các tháng'
      : availableMonths.find((m) => m.key === selectedMonth)?.label || selectedMonth;

  const header = matchedWorker.phoneLast3
    ? `${matchedWorker.displayName} - ${matchedWorker.phoneLast3}`
    : matchedWorker.displayName;

  return {
    ok: true,
    worker: {
      name: matchedWorker.displayName,
      phoneLast3: matchedWorker.phoneLast3,
      header,
    },
    requiresPhone: datasetHasPhone,
    selectedMonth,
    selectedMonthLabel,
    availableMonths,
    entries,
    totalWork,
    extraHours,
    daysCount: uniqueDates,
  };
}
