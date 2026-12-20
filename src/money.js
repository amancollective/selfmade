// Totals, tax and rounding. Every amount is a whole number of the currency's smallest unit
// (cents for dollars, pence for pounds, yen for yen), so nothing is lost to rounding errors.

/** How many digits after the point a currency uses: 2 for USD, 0 for JPY, 3 for KWD. */
export function minorDigits(currency) {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits; } catch { return 2; }
}

export function validCurrency(code) {
  if (!/^[A-Z]{3}$/.test(String(code))) return false;
  try { new Intl.NumberFormat('en', { style: 'currency', currency: code }); return true; } catch { return false; }
}

/** Rounds half away from zero, so 0.5 cents goes up. */
const roundHalf = (x) => Math.sign(x) * Math.round(Math.abs(x) + 1e-9);

/** "12.50" or "12,50" typed by a person, in major units, to minor units. Returns null if it isn't a number. */
export function parseAmount(text, currency = 'USD') {
  const digits = minorDigits(currency);
  let s = String(text ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!s || !/\d/.test(s)) return null;
  const neg = s.startsWith('-');
  s = s.replace(/-/g, '');
  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  let whole = s;
  let frac = '';
  // A separator followed by 1 or 2 (or the currency's) digits at the end is the decimal point.
  if (lastSep >= 0 && s.length - lastSep - 1 <= Math.max(digits, 2) && s.length - lastSep - 1 > 0) {
    whole = s.slice(0, lastSep);
    frac = s.slice(lastSep + 1);
  }
  whole = whole.replace(/[.,]/g, '');
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(frac)) return null;
  const scale = 10 ** digits;
  const value = Number(whole || '0') * scale + Math.round(Number(`0.${frac || '0'}`) * scale);
  if (!Number.isSafeInteger(value)) return null;
  return neg ? -value : value;
}

/** A quantity such as 1.5 hours: up to 3 decimal places. */
export function parseQty(v) {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 1e6) return null;
  return Math.round(n * 1000) / 1000;
}

export function lineTotal(line) {
  return roundHalf((Number(line.qty) || 0) * (Number(line.price) || 0));
}

/**
 * Totals for a quote or invoice.
 * Tax is worked out on the total of taxable lines (after any discount on them), then rounded once.
 * taxRate is a percentage such as 8.25. discount is in minor units, taken off before tax.
 */
export function totals(doc) {
  const lines = doc.lines ?? [];
  const subtotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const taxableBefore = lines.filter((l) => l.taxable !== false).reduce((s, l) => s + lineTotal(l), 0);
  const discount = Math.min(Math.max(0, Math.round(Number(doc.discount) || 0)), Math.max(0, subtotal));
  // The discount is shared across taxable and untaxed lines in proportion to their size.
  const taxableDiscount = subtotal > 0 ? roundHalf(discount * (taxableBefore / subtotal)) : 0;
  const taxable = Math.max(0, taxableBefore - taxableDiscount);
  const rate = Number(doc.taxRate) || 0;
  const tax = roundHalf((taxable * rate) / 100);
  const total = subtotal - discount + tax;
  const paid = Math.min(total, (doc.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
  return { subtotal, discount, taxable, tax, total, paid, due: total - paid };
}

/** $1,234.50 in the business's own currency and number style. */
export function formatMoney(minor, currency = 'USD', locale = 'en-US') {
  const digits = minorDigits(currency);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / 10 ** digits);
  } catch {
    return `${currency} ${(minor / 10 ** digits).toFixed(digits)}`;
  }
}

/** A minor-units amount as plain digits, such as 1234.50, for forms and CSV files. */
export function plainAmount(minor, currency = 'USD') {
  const digits = minorDigits(currency);
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 10 ** digits);
  const frac = digits ? '.' + String(abs % 10 ** digits).padStart(digits, '0') : '';
  return `${neg ? '-' : ''}${whole}${frac}`;
}

/** Adds days to a 'YYYY-MM-DD' date. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Whether an invoice is overdue on a date, and by how many days. */
export function overdueDays(doc, today) {
  if (doc.kind !== 'invoice' || doc.status !== 'sent' || !doc.dueDate || doc.dueDate >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${doc.dueDate}T00:00:00Z`)) / 86400e3);
}
