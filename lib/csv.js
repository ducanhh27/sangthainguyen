/**
 * RFC 4180 compliant CSV parser (handles UTF-8 BOM, quoted values,
 * embedded commas, escaped quotes, and CRLF/LF line endings).
 */
export function parseCsv(input) {
  if (!input || typeof input !== 'string') return [];

  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/**
 * Normalizes any Google Sheets URL (share link, edit link, pubhtml link,
 * or export CSV link) into a direct CSV download URL.
 */
export function normalizeGoogleSheetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.hostname !== 'docs.google.com' || !url.pathname.includes('/spreadsheets/')) {
    return trimmed;
  }

  // Extract gid from query string or hash (#gid=12345)
  let gid = url.searchParams.get('gid');
  if (!gid && url.hash) {
    const hashMatch = url.hash.match(/gid=(\d+)/);
    if (hashMatch) gid = hashMatch[1];
  }

  // Case 1: Published link (/spreadsheets/d/e/2PACX-.../pubhtml or /pub)
  const pubMatch = url.pathname.match(/\/spreadsheets\/d\/e\/([^/]+)/);
  if (pubMatch) {
    const pubId = pubMatch[1];
    const out = new URL(`https://docs.google.com/spreadsheets/d/e/${pubId}/pub`);
    out.searchParams.set('output', 'csv');
    if (gid) {
      out.searchParams.set('gid', gid);
      out.searchParams.set('single', 'true');
    }
    return out.toString();
  }

  // Case 2: Standard spreadsheet link (/spreadsheets/d/<ID>/edit...)
  const idMatch = url.pathname.match(/\/spreadsheets\/d\/([^/]+)/);
  if (idMatch) {
    const sheetId = idMatch[1];
    const out = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
    out.searchParams.set('format', 'csv');
    if (gid) {
      out.searchParams.set('gid', gid);
    }
    return out.toString();
  }

  return trimmed;
}

/**
 * Builds a CSV URL for a specific tab (by tab name or numeric gid) of a Google Spreadsheet.
 */
export function buildGoogleSheetTabCsvUrl(rawUrl, tabSpec) {
  if (!rawUrl || !tabSpec) return normalizeGoogleSheetUrl(rawUrl);

  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  const idMatch = url.pathname.match(/\/spreadsheets\/d\/(?!e\/)([^/]+)/);
  if (!idMatch) {
    return normalizeGoogleSheetUrl(rawUrl);
  }

  const sheetId = idMatch[1];
  const cleanTab = String(tabSpec).trim();

  if (/^\d+$/.test(cleanTab)) {
    const out = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
    out.searchParams.set('format', 'csv');
    out.searchParams.set('gid', cleanTab);
    return out.toString();
  }

  const out = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq`);
  out.searchParams.set('tqx', 'out:csv');
  out.searchParams.set('sheet', cleanTab);
  return out.toString();
}

/**
 * Extracts the Google Spreadsheet ID from a standard /spreadsheets/d/<ID>/... URL.
 * Returns null for /d/e/ published URLs or non-Google URLs.
 */
export function extractGoogleSheetId(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.hostname !== 'docs.google.com') return null;
  const idMatch = url.pathname.match(/\/spreadsheets\/d\/(?!e\/)([^/]+)/);
  return idMatch ? idMatch[1] : null;
}

/**
 * Extracts all tab names and numeric gids from a Google Sheets /htmlview HTML page.
 */
export function parseGoogleSheetHtmlViewTabs(html) {
  if (!html || typeof html !== 'string') return [];
  const tabs = [];
  const seenGids = new Set();
  const regex = /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)",\s*pageUrl:[^}]+?gid:\s*"(\d+)"/g;

  for (const match of html.matchAll(regex)) {
    let name = match[1];
    try {
      name = JSON.parse(`"${name}"`);
    } catch {
      name = name.replace(/\\\//g, '/');
    }
    const gid = match[2];
    if (!seenGids.has(gid)) {
      seenGids.add(gid);
      tabs.push({ name, gid });
    }
  }

  return tabs;
}
