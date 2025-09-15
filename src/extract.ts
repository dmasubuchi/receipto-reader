import type { OCRText, ReceiptRecord } from './types';

const DATE_PATTERNS = [
  /(?<y>20\d{2}|19\d{2})[.\/-](?<m>0?[1-9]|1[0-2])[.\/-](?<d>0?[1-9]|[12]\d|3[01])/, // YYYY-MM-DD
  /(?<m>0?[1-9]|1[0-2])[\/.-](?<d>0?[1-9]|[12]\d|3[01])[\/.-](?<y>20\d{2}|19\d{2})/ // MM/DD/YYYY
];

const TOTAL_HINTS = /(合計|お買上げ合計|合計金額|TOTAL|AMOUNT DUE)/i;
const TAX_HINTS = /(税|消費税|TAX)/i;

function pickDate(text: string): string | null {
  for (const r of DATE_PATTERNS) {
    const m = text.match(r);
    if (m && (m.groups as any)) {
      const { y, m: mm, d } = (m.groups as any);
      const Y = y ?? '2000';
      const M = String(mm).padStart(2, '0');
      const D = String(d).padStart(2, '0');
      return `${Y}-${M}-${D}`;
    }
  }
  return null;
}

function pickAmountNear(text: string, hint: RegExp): number | null {
  const lines = text.split(/\r?\n/);
  let best: number | null = null;
  for (const line of lines) {
    if (hint.test(line)) {
      const nums = line.match(/([0-9]+[.,][0-9]{2}|[0-9]+)/g);
      if (nums && nums.length) {
        const v = Number(String(nums[nums.length - 1]).replace(/,/g, ''));
        if (!Number.isNaN(v)) best = v;
      }
    }
  }
  return best;
}

function pickMerchant(text: string): string | null {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // Heuristic: first non-numeric, non-address-like line near the top
  for (let i = 0; i < Math.min(8, lines.length); i++) {
    const ln = lines[i];
    if (/^(TEL|電話|住所|〒|No\.|#)/i.test(ln)) continue;
    if (/^[-+]?\d+[\d\s-]*$/.test(ln)) continue;
    if (ln.length >= 3) return ln;
  }
  return null;
}

export function extractRecord(ocr: OCRText, source_filename: string): ReceiptRecord {
  const date = pickDate(ocr.text);
  const total = pickAmountNear(ocr.text, TOTAL_HINTS);
  const tax = pickAmountNear(ocr.text, TAX_HINTS);
  const merchant = pickMerchant(ocr.text);

  return {
    id: crypto.randomUUID(),
    source_filename,
    date,
    merchant_name: merchant,
    total_amount: total ?? null,
    tax_amount: tax ?? null,
    currency: /[¥円]/.test(ocr.text) ? 'JPY' : 'USD',
    confidence: ocr.confidence ?? 0.5
  };
}

