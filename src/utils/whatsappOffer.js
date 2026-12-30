export const STOP_FOOTER = 'Reply STOP to not receive offers.';

export const DEFAULT_DAILY_CAP = 200;
export const HARD_DAILY_CAP_WARN = 300;
export const COOLDOWN_EVERY_DEFAULT = 35;
export const COOLDOWN_MIN_MS = 120000; // 2 min
export const COOLDOWN_MAX_MS = 180000; // 3 min

/**
 * Normalize Indian mobile numbers per plan:
 * - Strip spaces, +, -, ()
 * - Strip single leading 0 from 11-digit 0XXXXXXXXXX
 * - 10 digits starting with 6-9 -> prepend 91
 * - 12 digits starting with 91 + 6-9 -> keep
 * - Anything else -> null (skip)
 */
export function normalizeIndianPhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/[\s+\-()]/g, '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 12 && /^91[6-9]/.test(digits)) {
    return digits;
  }
  return null;
}

/**
 * Build personalized offer message with mandatory STOP footer.
 */
export function buildOfferMessage(template, customerName, shopName) {
  const safeName = (customerName || 'Customer').trim();
  const safeShop = (shopName || '').trim();
  let body = String(template || '')
    .replace(/\{name\}/gi, safeName)
    .replace(/\{shop_name\}/gi, safeShop)
    .trim();

  if (!body.toLowerCase().includes('reply stop')) {
    body = `${body}\n\n${STOP_FOOTER}`;
  }
  return body;
}

/**
 * Local YYYY-MM-DD key for global daily send cap.
 */
export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildWaUrl(phone, message) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
