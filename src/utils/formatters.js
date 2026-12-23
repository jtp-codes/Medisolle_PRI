// ============================================================================
// Medisolle ERP — formatters.js
// Indian (en-IN) number/currency formatting, DateTime ID generators,
// date helpers, QR data-url helper, and small DOM utilities.
// ============================================================================

/**
 * Format a number as Indian Rupees: ₹1,23,456.00
 * @param {number} amount
 * @param {boolean} withSymbol
 */
export function formatINR(amount, withSymbol = true) {
  const n = typeof amount === 'number' && isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(n);
  return withSymbol ? `₹${formatted}` : formatted;
}

/** Format a plain number with Indian digit grouping: 1,23,456 */
export function formatNum(amount) {
  const n = typeof amount === 'number' && isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2
  }).format(n);
}

/** Zero-padded 2-digit. */
function p2(n) { return String(n).padStart(2, '0'); }

/** Zero-padded 4-digit year (short YY used in IDs). */
function p2y(fullYear) { return String(fullYear).slice(-2); }

/** ddMMYYhhmm pattern used across entity IDs. */
export function ddMMYYhhmm(d = new Date()) {
  return `${p2(d.getDate())}${p2(d.getMonth() + 1)}${p2y(d.getFullYear())}${p2(d.getHours())}${p2(d.getMinutes())}`;
}

/** Generate an Equipment ID: EQ-ddMMYYhhmm */
export function genEqId(d = new Date()) { return `EQ-${ddMMYYhhmm(d)}`; }

/** Generate a Customer ID: CUST-ddMMYYhhmm */
export function genCustId(d = new Date()) { return `CUST-${ddMMYYhhmm(d)}`; }

/** Generate a Rental ID: RNT-YYYY-ddMMYYhhmm */
export function genRntId(d = new Date()) {
  return `RNT-${d.getFullYear()}-${ddMMYYhhmm(d)}`;
}

/** Generic unique id with prefix. */
export function uid(prefix = 'ID') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------
export function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value) ? null : value;
  if (typeof value === 'number') return new Date(value);
  // normalize yyyy-mm-dd to local midnight to avoid TZ shift
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(value);
  return isNaN(d) ? null : d;
}

export function fmtDate(d, withYear = true) {
  const dt = parseDate(d);
  if (!dt) return '—';
  const opts = withYear
    ? { day: '2-digit', month: 'short', year: 'numeric' }
    : { day: '2-digit', month: 'short' };
  return dt.toLocaleDateString('en-IN', opts);
}

export function fmtDateTime(d) {
  const dt = parseDate(d);
  if (!dt) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

/** ISO yyyy-mm-dd (local) for <input type=date> values. */
export function toISODate(d) {
  const dt = parseDate(d) || new Date();
  return `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`;
}

export function addDays(d, days) {
  const dt = parseDate(d) || new Date();
  const r = new Date(dt);
  r.setDate(r.getDate() + days);
  return r;
}

/** Whole days from a (start) to b (end). Negative if b is before a. */
export function daysBetween(a, b) {
  const da = parseDate(a); const db = parseDate(b);
  if (!da || !db) return 0;
  return Math.round((db.setHours(0, 0, 0, 0) - da.setHours(0, 0, 0, 0)) / 86400000);
}

/** Days until due from today (negative = overdue). */
export function daysUntil(dueDate) {
  return daysBetween(new Date(), dueDate);
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------
/** Strict 10-digit Indian mobile (starts 6-9). */
export function isValidIndianPhone(phone) {
  if (!phone) return false;
  const cleaned = String(phone).replace(/[\s\-+()]/g, '');
  return /^[6-9]\d{9}$/.test(cleaned);
}

/** Strip to 10 digits. */
export function normalizePhone(phone) {
  if (!phone) return '';
  const cleaned = String(phone).replace(/\D/g, '');
  return cleaned.slice(-10);
}

// ---------------------------------------------------------------------------
// Small DOM / misc utilities
// ---------------------------------------------------------------------------
/** Escape text for safe insertion into HTML. */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Debounce helper. */
export function debounce(fn, ms = 300) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/** Format bytes for storage display. */
export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/** Generate a QR code data URL from text using the vendored qrcode-generator. */
export function qrDataURL(text, opts = {}) {
  const Q = window.qrcode;
  if (!Q) {
    // Fallback: transparent pixel so callers never crash.
    return 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  }
  const cell = opts.cellSize || 6;
  const margin = opts.margin != null ? opts.margin : 4;
  try {
    const qr = Q(0, 'M'); // typeNumber 0 => auto-select
    qr.addData(String(text || ''));
    qr.make();
    return qr.createDataURL(cell, margin);
  } catch (e) {
    // Text too long for auto type — retry with higher error correction.
    try {
      const qr = Q(0, 'L');
      qr.addData(String(text || ''));
      qr.make();
      return qr.createDataURL(cell, margin);
    } catch (e2) {
      return 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    }
  }
}
