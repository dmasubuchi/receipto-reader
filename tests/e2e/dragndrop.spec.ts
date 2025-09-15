import { test, expect } from '@playwright/test';

// 1x1 transparent PNG
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAH+wKJc2gZTwAAAABJRU5ErkJggg==';

test('D&D route works and exports validate', async ({ page, context }) => {
  await page.addInitScript(() => { (window as any).__E2E_OVERRIDE = true; });
  await page.goto('/');

  // Prepare a DataTransfer with a File
  await page.evaluate(({ b64 }) => {
    const dt = new DataTransfer();
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const f = new File([bin], 'drag.png', { type: 'image/png' });
    dt.items.add(f);
    (window as any).__dt = dt;
  }, { b64: PNG_BASE64 });

  // Dispatch dragover/drop
  await page.dispatchEvent('#drop', 'dragover', { dataTransfer: (await page.evaluateHandle('window.__dt')) });
  await page.dispatchEvent('#drop', 'drop', { dataTransfer: (await page.evaluateHandle('window.__dt')) });

  await page.waitForFunction(() => (window as any).__runId, { timeout: 60000 });

  // Export CSV and validate header/line count
  const [dlCsv] = await Promise.all([page.waitForEvent('download'), page.click('#exportCsv')]);
  const csvPath = await dlCsv.path();
  const csv = await (await import('fs/promises')).readFile(csvPath!, 'utf-8');
  const lines = csv.trim().split(/\r?\n/);
  expect(lines[0]).toMatch('id,date,merchant_name,税抜き,税込,税率,合計,currency,confidence_overall,needs_review,review_reasons,source_path');
  expect(lines.length).toBeGreaterThanOrEqual(2);

  // Export NDJSON and validate keys exist
  const [dlNdj] = await Promise.all([page.waitForEvent('download'), page.click('#exportNdjson')]);
  const ndjPath = await dlNdj.path();
  const ndjBody = await (await import('fs/promises')).readFile(ndjPath!, 'utf-8');
  const first = JSON.parse(ndjBody.trim().split(/\r?\n/)[0]);
  for (const k of ['date','merchant_name','currency','confidence_overall','needs_review','source_path']) {
    expect(first).toHaveProperty(k);
  }
});

