import { readFileSync } from 'node:fs';
import {
  normalizeGoogleSheetUrl,
  buildGoogleSheetTabCsvUrl,
  extractGoogleSheetId,
  parseGoogleSheetHtmlViewTabs,
} from '../lib/csv.js';
import { parseAttendanceCsv, lookupWorkerAttendance } from '../lib/attendance.js';

const DEFAULT_CACHE_SECONDS = 30;
let cachedSheet = {
  cacheKey: null,
  fetchedAt: 0,
  records: null,
};

function getSampleCsv() {
  const sampleUrl = new URL('../data/sample.csv', import.meta.url);
  return readFileSync(sampleUrl, 'utf8');
}

function getQueryParams(req) {
  if (req.query && typeof req.query === 'object') {
    return req.query;
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const params = {};
  for (const [k, v] of url.searchParams.entries()) {
    params[k] = v;
  }
  return params;
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function parseSheetSources(rawSheetUrl, rawTabs, defaultMonth) {
  const baseUrl = normalizeGoogleSheetUrl(rawSheetUrl);
  if (!baseUrl) return [];

  const tabsRaw = String(rawTabs || '').trim();
  if (!tabsRaw) {
    return [{ url: baseUrl, defaultMonth: defaultMonth || '' }];
  }

  // Supports "Tháng 3/2026, Tháng 4/2026" or "3/2026:0, 4/2026:123456"
  return tabsRaw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const colonIdx = entry.indexOf(':');
      if (colonIdx !== -1) {
        const label = entry.slice(0, colonIdx).trim();
        const tabSpec = entry.slice(colonIdx + 1).trim();
        return {
          url: buildGoogleSheetTabCsvUrl(rawSheetUrl, tabSpec),
          defaultMonth: label,
        };
      }
      return {
        url: buildGoogleSheetTabCsvUrl(rawSheetUrl, entry),
        defaultMonth: entry,
      };
    })
    .filter((item) => Boolean(item.url));
}

async function fetchCsvText(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  let response;
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'TraCuuCongApp/1.0',
        Accept: 'text/csv,text/plain,*/*',
      },
    });
  } catch (err) {
    throw new Error(
      err?.name === 'AbortError'
        ? 'Kết nối tới Google Sheets quá chậm. Vui lòng thử lại sau vài giây.'
        : 'Không thể kết nối tới Google Sheets. Vui lòng kiểm tra đường dẫn hoặc mạng.'
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error(
      `Google Sheets trả về lỗi (${response.status}). Kiểm tra lại quyền chia sẻ "Bất kỳ ai có đường liên kết đều có thể xem".`
    );
  }

  const csvText = await response.text();
  const trimmedHead = csvText.trimStart().slice(0, 200).toLowerCase();
  if (trimmedHead.startsWith('<!doctype html') || trimmedHead.startsWith('<html')) {
    throw new Error(
      'File Google Sheets chưa mở quyền xem công khai hoặc chưa xuất bản dạng CSV. Hãy kiểm tra lại bước chia sẻ.'
    );
  }

  return csvText;
}

async function discoverGoogleSheetTabs(rawSheetUrl) {
  const sheetId = extractGoogleSheetId(rawSheetUrl);
  if (!sheetId) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'TraCuuCongApp/1.0',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const tabs = parseGoogleSheetHtmlViewTabs(html);
    return tabs.map((t) => ({
      url: `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${t.gid}`,
      defaultMonth: t.name,
      tabName: t.name,
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function loadAttendanceRecords({ forceRefresh = false } = {}) {
  const rawSheetUrl = process.env.GOOGLE_SHEET_CSV_URL || '';
  const rawTabs = process.env.GOOGLE_SHEET_TABS || '';
  const defaultMonth = process.env.DEFAULT_MONTH || '';
  const explicitSources = parseSheetSources(rawSheetUrl, rawTabs, defaultMonth);

  if (explicitSources.length === 0) {
    const csvText = getSampleCsv();
    const parsed = parseAttendanceCsv(csvText);
    return {
      source: 'demo',
      fetchedAt: Date.now(),
      records: parsed.records,
    };
  }

  const cacheKey = `${rawSheetUrl}::${rawTabs}::${defaultMonth}`;
  const cacheSeconds = Math.max(
    0,
    Number(process.env.SHEET_CACHE_SECONDS || DEFAULT_CACHE_SECONDS) || DEFAULT_CACHE_SECONDS
  );
  const now = Date.now();

  if (
    !forceRefresh &&
    cachedSheet.cacheKey === cacheKey &&
    cachedSheet.records &&
    now - cachedSheet.fetchedAt < cacheSeconds * 1000
  ) {
    return {
      source: 'google_sheets',
      fetchedAt: cachedSheet.fetchedAt,
      records: cachedSheet.records,
    };
  }

  try {
    // Auto-discover all tabs when user did not manually restrict GOOGLE_SHEET_TABS
    let sources = explicitSources;
    if (!String(rawTabs).trim()) {
      const discovered = await discoverGoogleSheetTabs(rawSheetUrl);
      if (discovered.length > 0) {
        sources = discovered;
      }
    }

    const allChunks = await Promise.all(
      sources.map(async (src) => {
        const csvText = await fetchCsvText(src.url);
        return parseAttendanceCsv(csvText, {
          defaultMonth: src.defaultMonth || defaultMonth,
        }).records;
      })
    );
    const records = allChunks.flat();
    cachedSheet = {
      cacheKey,
      fetchedAt: now,
      records,
    };

    return {
      source: 'google_sheets',
      fetchedAt: now,
      records,
    };
  } catch (err) {
    if (cachedSheet.cacheKey === cacheKey && cachedSheet.records) {
      return {
        source: 'google_sheets_stale',
        fetchedAt: cachedSheet.fetchedAt,
        records: cachedSheet.records,
      };
    }
    throw err;
  }
}

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Phương thức không được hỗ trợ.' });
  }

  const query = getQueryParams(req);
  const appTitle = (process.env.APP_TITLE || '').trim() || 'Tra Cứu Công';
  const isDemo = !normalizeGoogleSheetUrl(process.env.GOOGLE_SHEET_CSV_URL || '');

  // Metadata endpoint for initial UI state
  if (query.meta === '1') {
    let requiresPhone = true;
    try {
      const data = await loadAttendanceRecords({ forceRefresh: false });
      requiresPhone = data.records.some((r) => Boolean(r.phoneLast3));
    } catch {
      // Keep default if sheet fails during initial meta check
    }
    return sendJson(res, 200, {
      ok: true,
      appTitle,
      isDemo,
      requiresPhone,
    });
  }

  const name = query.name || '';
  const phone = query.phone || '';
  const month = query.month || '';
  const forceRefresh = query.refresh === '1';

  try {
    const data = await loadAttendanceRecords({ forceRefresh });
    const result = lookupWorkerAttendance(data.records, { name, phone, month });

    if (!result.ok) {
      const status =
        result.code === 'NOT_FOUND' || result.code === 'AMBIGUOUS' ? 404 : 400;
      return sendJson(res, status, {
        ...result,
        source: data.source,
        updatedAt: new Date(data.fetchedAt).toISOString(),
      });
    }

    return sendJson(res, 200, {
      ...result,
      source: data.source,
      updatedAt: new Date(data.fetchedAt).toISOString(),
    });
  } catch (err) {
    return sendJson(res, 502, {
      ok: false,
      code: 'SHEET_ERROR',
      error: err?.message || 'Lỗi khi tải dữ liệu chấm công.',
    });
  }
}
