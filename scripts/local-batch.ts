/**
 * Local batch processing (test-phase helper).
 * Scans ./data/Input, processes files, writes NDJSON/CSV under ./data/Out.
 * NOTE: Minimal placeholder; wire actual OCR when running under Node with canvas or external APIs.
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIRS = {
  input: path.join(ROOT, 'data', 'Input'),
  out: path.join(ROOT, 'data', 'Out')
};

function ensureDirs() {
  for (const p of Object.values(DIRS)) fs.mkdirSync(p, { recursive: true });
}

async function main() {
  ensureDirs();
  const entries = fs.readdirSync(DIRS.input);
  for (const name of entries) {
    const fp = path.join(DIRS.input, name);
    const stat = fs.statSync(fp);
    if (!stat.isFile()) continue;
    // Placeholder: just emit a dummy line so the pipeline is visible
    const rec = {
      id: crypto.randomUUID(),
      source_filename: name,
      date: null,
      merchant_name: null,
      total_amount: null,
      tax_amount: null,
      currency: 'JPY',
      confidence: 0,
      notes: 'TODO: wire OCR'
    };
    const outPath = path.join(DIRS.out, 'receipts.ndjson');
    fs.appendFileSync(outPath, JSON.stringify(rec) + '\n');
    console.log('Wrote', outPath, 'for', name);
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});

