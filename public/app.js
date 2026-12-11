const STORAGE_KEY = 'tra_cuu_cong_saved_worker_v1';

const els = {
  appTitle: document.getElementById('appTitle'),
  appSubtitle: document.getElementById('appSubtitle'),
  demoBanner: document.getElementById('demoBanner'),
  trySampleBtn: document.getElementById('trySampleBtn'),
  installBtn: document.getElementById('installBtn'),
  form: document.getElementById('lookupForm'),
  nameInput: document.getElementById('nameInput'),
  phoneGroup: document.getElementById('phoneGroup'),
  phoneInput: document.getElementById('phoneInput'),
  submitBtn: document.getElementById('submitBtn'),
  submitLabel: document.querySelector('#submitBtn .btn-label'),
  submitSpinner: document.querySelector('#submitBtn .spinner'),
  resetBtn: document.getElementById('resetBtn'),
  errorBox: document.getElementById('errorBox'),
  candidatesBox: document.getElementById('candidatesBox'),
  resultSection: document.getElementById('resultSection'),
  monthTabs: document.getElementById('monthTabs'),
  workerHeader: document.getElementById('workerHeader'),
  monthBadge: document.getElementById('monthBadge'),
  totalHeroValue: document.getElementById('totalHeroValue'),
  daysCountLabel: document.getElementById('daysCountLabel'),
  entriesContainer: document.getElementById('entriesContainer'),
  totalRowValue: document.getElementById('totalRowValue'),
  extraHoursRow: document.getElementById('extraHoursRow'),
  extraHoursValue: document.getElementById('extraHoursValue'),
  updatedAtText: document.getElementById('updatedAtText'),
  refreshBtn: document.getElementById('refreshBtn'),
  copyBtn: document.getElementById('copyBtn'),
  toast: document.getElementById('toast'),
};

let currentState = {
  name: '',
  phone: '',
  month: '',
  requiresPhone: true,
  lastResult: null,
};

let deferredInstallPrompt = null;
let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2400);
}

function setLoading(loading) {
  els.submitBtn.disabled = loading;
  els.refreshBtn.disabled = loading;
  els.submitSpinner.classList.toggle('hidden', !loading);
  els.submitLabel.textContent = loading ? 'Đang tra cứu...' : 'Tra cứu công';
}

function showError(message, candidates = []) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove('hidden');

  els.candidatesBox.innerHTML = '';
  if (Array.isArray(candidates) && candidates.length > 0) {
    for (const candidateName of candidates) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'candidate-btn';
      btn.textContent = candidateName;
      btn.addEventListener('click', () => {
        els.nameInput.value = candidateName;
        performLookup({
          name: candidateName,
          phone: els.phoneInput.value,
          month: '',
          refresh: false,
        });
      });
      els.candidatesBox.appendChild(btn);
    }
    els.candidatesBox.classList.remove('hidden');
  } else {
    els.candidatesBox.classList.add('hidden');
  }
}

function hideError() {
  els.errorBox.textContent = '';
  els.errorBox.classList.add('hidden');
  els.candidatesBox.innerHTML = '';
  els.candidatesBox.classList.add('hidden');
}

function applyPhoneMode(requiresPhone) {
  currentState.requiresPhone = Boolean(requiresPhone);
  els.phoneGroup.classList.toggle('hidden', !currentState.requiresPhone);
  els.phoneInput.required = currentState.requiresPhone;
  els.appSubtitle.textContent = currentState.requiresPhone
    ? 'Nhập họ tên và 3 số cuối SĐT để xem công'
    : 'Nhập tên của bạn để xem ngày công';
}

function formatWorkNumber(num) {
  return Number.isInteger(num) ? String(num) : String(num);
}

function formatTimeVi(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function saveWorkerToStorage(name, phone) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ name, phone }));
  } catch {
    // Ignore private browsing storage errors
  }
}

function loadWorkerFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.name === 'string' && typeof parsed.phone === 'string') {
      return parsed;
    }
  } catch {
    // Ignore
  }
  return null;
}

function clearSavedWorker() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function renderMonthTabs(availableMonths, selectedMonth) {
  els.monthTabs.innerHTML = '';

  const tabs = [
    ...availableMonths.map((m) => ({ key: m.key, label: m.label })),
    { key: 'all', label: 'Tất cả' },
  ];

  for (const tab of tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.className = `month-tab${tab.key === selectedMonth ? ' active' : ''}`;
    btn.setAttribute('aria-selected', String(tab.key === selectedMonth));
    btn.textContent = tab.label;
    btn.addEventListener('click', () => {
      if (tab.key === currentState.month) return;
      performLookup({
        name: currentState.name,
        phone: currentState.phone,
        month: tab.key,
        refresh: false,
      });
    });
    els.monthTabs.appendChild(btn);
  }
}

function renderResult(data) {
  currentState.lastResult = data;
  currentState.month = data.selectedMonth;

  els.workerHeader.textContent = data.worker.header;
  els.monthBadge.textContent = data.selectedMonthLabel;
  els.totalHeroValue.textContent = formatWorkNumber(data.totalWork);
  els.daysCountLabel.textContent = `${data.daysCount} ngày`;
  els.totalRowValue.textContent = `${formatWorkNumber(data.totalWork)} công`;

  if (data.extraHours && data.extraHours > 0) {
    els.extraHoursValue.textContent = `${formatWorkNumber(data.extraHours)} tiếng`;
    els.extraHoursRow.classList.remove('hidden');
  } else {
    els.extraHoursRow.classList.add('hidden');
  }

  renderMonthTabs(data.availableMonths || [], data.selectedMonth);

  els.entriesContainer.innerHTML = '';
  if (!data.entries || data.entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-month';
    empty.textContent = 'Không có ngày công nào trong khoảng thời gian này.';
    els.entriesContainer.appendChild(empty);
  } else {
    for (const entry of data.entries) {
      const row = document.createElement('div');
      row.className = 'entry-row';

      const left = document.createElement('div');
      left.className = 'entry-date-wrap';

      const dateEl = document.createElement('span');
      dateEl.className = 'entry-date';
      dateEl.textContent = entry.date;

      const metaParts = [entry.weekday];
      if (entry.note) metaParts.push(entry.note);
      const metaEl = document.createElement('span');
      metaEl.className = 'entry-meta';
      metaEl.textContent = metaParts.join(' · ');

      left.appendChild(dateEl);
      left.appendChild(metaEl);

      const badge = document.createElement('span');
      badge.className = 'entry-work-badge';
      badge.textContent = `${formatWorkNumber(entry.work)} công`;

      row.appendChild(left);
      row.appendChild(badge);
      els.entriesContainer.appendChild(row);
    }
  }

  const timeStr = formatTimeVi(data.updatedAt);
  const sourceLabel =
    data.source === 'demo' ? 'Dữ liệu mẫu' : 'Đồng bộ từ Google Sheets';
  els.updatedAtText.textContent = timeStr
    ? `${sourceLabel} · Cập nhật lúc ${timeStr}`
    : sourceLabel;

  els.resultSection.classList.remove('hidden');
  els.resetBtn.classList.remove('hidden');
}

function buildCopyText(data) {
  const lines = [`${data.worker.header} (${data.selectedMonthLabel})`];
  for (const entry of data.entries || []) {
    const noteSuffix = entry.note ? ` (${entry.note})` : '';
    lines.push(`${entry.date} : ${formatWorkNumber(entry.work)} công${noteSuffix}`);
  }
  lines.push(`Tổng: ${formatWorkNumber(data.totalWork)} công`);
  if (data.extraHours && data.extraHours > 0) {
    lines.push(`Tiếng thêm: ${formatWorkNumber(data.extraHours)} tiếng`);
  }
  return lines.join('\n');
}

async function performLookup({ name, phone, month = '', refresh = false, silentError = false }) {
  const trimmedName = name.trim();
  const cleanPhone = (phone || '').replace(/\D/g, '').slice(-3);

  if (trimmedName.length < 2) {
    if (!silentError) showError('Vui lòng nhập tên công nhân (ít nhất 2 ký tự).');
    els.nameInput.focus();
    return;
  }

  if (currentState.requiresPhone && cleanPhone.length !== 3) {
    if (!silentError) showError('Vui lòng nhập đủ 3 số cuối điện thoại.');
    els.phoneInput.focus();
    return;
  }

  hideError();
  setLoading(true);

  const params = new URLSearchParams({
    name: trimmedName,
  });
  if (cleanPhone) params.set('phone', cleanPhone);
  if (month) params.set('month', month);
  if (refresh) params.set('refresh', '1');

  try {
    const res = await fetch(`/api/lookup?${params.toString()}`, {
      cache: 'no-store',
    });
    const data = await res.json();

    if (!res.ok || !data.ok) {
      els.resultSection.classList.add('hidden');
      if (!silentError) {
        showError(data.error || 'Không tìm thấy dữ liệu công.', data.candidates);
      }
      return;
    }

    if (typeof data.requiresPhone === 'boolean') {
      applyPhoneMode(data.requiresPhone);
    }

    currentState.name = data.worker.name;
    currentState.phone = data.worker.phoneLast3 || '';
    els.nameInput.value = data.worker.name;
    els.phoneInput.value = data.worker.phoneLast3 || '';
    saveWorkerToStorage(data.worker.name, data.worker.phoneLast3 || '');

    renderResult(data);
    if (refresh) {
      showToast('Đã cập nhật dữ liệu mới nhất');
    }
  } catch {
    if (!silentError) {
      showError('Không kết nối được máy chủ. Vui lòng kiểm tra sóng 4G/Wi-Fi rồi thử lại.');
    }
  } finally {
    setLoading(false);
  }
}

// Keep phone field strictly 3 digits
els.phoneInput.addEventListener('input', () => {
  const digits = els.phoneInput.value.replace(/\D/g, '').slice(0, 3);
  if (els.phoneInput.value !== digits) {
    els.phoneInput.value = digits;
  }
});

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  performLookup({
    name: els.nameInput.value,
    phone: els.phoneInput.value,
    month: '',
    refresh: false,
  });
});

els.resetBtn.addEventListener('click', () => {
  clearSavedWorker();
  currentState = { name: '', phone: '', month: '', lastResult: null };
  els.nameInput.value = '';
  els.phoneInput.value = '';
  els.resultSection.classList.add('hidden');
  els.resetBtn.classList.add('hidden');
  hideError();
  els.nameInput.focus();
});

els.refreshBtn.addEventListener('click', () => {
  if (!currentState.name) return;
  if (currentState.requiresPhone && !currentState.phone) return;
  performLookup({
    name: currentState.name,
    phone: currentState.phone,
    month: currentState.month,
    refresh: true,
  });
});

els.copyBtn.addEventListener('click', async () => {
  if (!currentState.lastResult) return;
  const text = buildCopyText(currentState.lastResult);
  try {
    await navigator.clipboard.writeText(text);
    showToast('Đã sao chép bảng công');
  } catch {
    // Fallback for older mobile WebViews (e.g. Zalo in-app browser)
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('Đã sao chép bảng công');
  }
});

els.trySampleBtn.addEventListener('click', () => {
  els.nameInput.value = 'Nguyễn Văn A';
  els.phoneInput.value = '721';
  performLookup({ name: 'Nguyễn Văn A', phone: '721', month: '', refresh: false });
});

// PWA install button support (Android Chrome / Edge)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  els.installBtn.classList.remove('hidden');
});

els.installBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  els.installBtn.classList.add('hidden');
});

// Register Service Worker for fast mobile loading
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Initial boot: load metadata & auto-lookup saved worker
async function init() {
  try {
    const res = await fetch('/api/lookup?meta=1', { cache: 'no-store' });
    if (res.ok) {
      const meta = await res.json();
      if (meta.appTitle) {
        els.appTitle.textContent = meta.appTitle;
        document.title = meta.appTitle;
      }
      if (typeof meta.requiresPhone === 'boolean') {
        applyPhoneMode(meta.requiresPhone);
      }
      if (meta.isDemo) {
        els.demoBanner.classList.remove('hidden');
      }
    }
  } catch {
    // Ignore metadata fetch errors
  }

  const saved = loadWorkerFromStorage();
  if (saved && saved.name && (!currentState.requiresPhone || saved.phone)) {
    els.nameInput.value = saved.name;
    els.phoneInput.value = saved.phone || '';
    performLookup({
      name: saved.name,
      phone: saved.phone || '',
      month: '',
      refresh: false,
      silentError: true,
    });
  }
}

init();
