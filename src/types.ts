export type ReceiptRecord = {
  id: string;
  source_filename: string;
  date: string | null; // YYYY-MM-DD
  merchant_name: string | null;
  total_amount: number | null;
  tax_amount?: number | null;
  currency: string; // 'JPY' | 'USD' | ...
  confidence: number; // 0..1
  notes?: string;
};

export type OCREngine = 'tesseract' | 'qwen2-vl' | 'hybrid';

export type OCRText = {
  text: string;
  confidence?: number; // 0..1
};

