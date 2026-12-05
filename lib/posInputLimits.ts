/**
 * Centralized input length, digit, and word limits for POS Billing:
 * 1. Customer Details
 * 2. Inventory (Add / Edit SKU)
 * 3. Store Setup
 */

export const POS_FIELD_LIMITS = {
  // 1. Customer Details
  customerNameChars: 25,
  customerPhoneDigits: 10,
  invoiceNoteWords: 30,
  invoiceNoteChars: 300,

  // 2. Inventory (Add / Edit SKU)
  productNameChars: 25,
  skuCodeChars: 10,
  sellingPriceDigits: 15,
  costPriceDigits: 15,
  taxPercentDigits: 5,
  currentStockDigits: 10,
  lowStockAlertDigits: 10,
  unitChars: 10,

  // 3. Store Setup
  storeNameChars: 25,
  storePhoneDigits: 10,
  taxIdChars: 15,
  upiIdChars: 30,
  storeAddressChars: 50,
  currencySymbolChars: 5,
  defaultTaxDigits: 5,
  receiptFooterWords: 30,
  receiptFooterChars: 300,

  // 4. Billing Adjustments, Custom Item & Search
  customItemNameChars: 60,
  searchChars: 120,
  amountDigits: 15,
  qtyDigits: 10,
} as const;

export function limitChars(raw: string, maxChars: number): string {
  if (!raw) return '';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '');
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned;
}

export function limitDigits(raw: string, maxDigits: number): string {
  if (!raw) return '';
  return raw.replace(/\D/g, '').slice(0, maxDigits);
}

export function limitAlphanumeric(raw: string, maxChars: number): string {
  if (!raw) return '';
  return raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, maxChars);
}

/**
 * Allows non-negative decimal numbers while strictly capping total numeric digits
 * to `maxDigits` and permitting at most one decimal point.
 */
export function limitDecimalDigits(raw: string, maxDigits: number): string {
  if (!raw) return '';
  let result = '';
  let digits = 0;
  let hasDot = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch >= '0' && ch <= '9') {
      if (digits < maxDigits) {
        result += ch;
        digits += 1;
      }
    } else if (ch === '.' && !hasDot) {
      if (digits < maxDigits) {
        result += ch;
        hasDot = true;
      }
    }
  }
  return result;
}

export function countWords(value: string): number {
  if (!value) return 0;
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Enforces a maximum word count (and optional hard character cap) cleanly while
 * preserving natural typing (spaces between words) and truncating pasted overflow text.
 */
export function limitWords(raw: string, maxWords: number, maxChars?: number): string {
  if (!raw) return '';
  const sanitized = raw.replace(/[\u0000-\u001F\u007F]/g, '');
  const bounded =
    typeof maxChars === 'number' && maxChars > 0 && sanitized.length > maxChars
      ? sanitized.slice(0, maxChars)
      : sanitized;

  const words = bounded.trim().split(/\s+/).filter(Boolean);
  if (words.length < maxWords) {
    return bounded;
  }
  if (words.length === maxWords) {
    return bounded.replace(/\s+$/, '');
  }

  let seen = 0;
  let inWord = false;
  let endIndex = bounded.length;
  for (let i = 0; i < bounded.length; i++) {
    const isSpace = /\s/.test(bounded[i]);
    if (!isSpace && !inWord) {
      seen += 1;
      inWord = true;
      if (seen > maxWords) {
        endIndex = i;
        break;
      }
    } else if (isSpace) {
      inWord = false;
    }
  }
  return bounded.slice(0, endIndex).replace(/\s+$/, '');
}
