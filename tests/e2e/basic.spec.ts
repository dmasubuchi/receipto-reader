import { test, expect } from '@playwright/test';

// 1x1 transparent PNG
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAH+wKJc2gZTwAAAABJRU5ErkJggg==';

test('UI smoke: elements exist and upload processes', async ({ page, context }) => {
  // Enable E2E override BEFORE any scripts run
  await page.addInitScript(() => { (window as any).__E2E_OVERRIDE = true; });
  await page.goto('/');

  // Core UI elements
  await expect(page.locator('#engine')).toBeVisible();
  await expect(page.locator('#exportCsv')).toBeVisible();
  await expect(page.locator('#exportNdjson')).toBeVisible();
  await expect(page.locator('#exportReview')).toBeVisible();
  await expect(page.locator('#filterReviewOnly')).toBeVisible();
  await expect(page.locator('#drop')).toBeVisible();

  // Ensure table shows updated headers (fixed schema)
  const headers = page.locator('#table thead th');
  await expect(headers.nth(0)).toHaveText(/date/i);
  await expect(headers.nth(1)).toHaveText(/merchant/i);
  await expect(headers.nth(2)).toHaveText('合計');
  await expect(headers.nth(3)).toHaveText('税込');
  await expect(headers.nth(4)).toHaveText('税抜き');
  await expect(headers.nth(5)).toHaveText('税率');

  // Switch to tesseract for deterministic local run
  await page.selectOption('#engine', 'tesseract');

  // Upload a tiny PNG
  const fileInput = page.locator('input#file');
  await fileInput.setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(PNG_BASE64, 'base64') });

  // Wait for processing to register a runId (signals pipeline finished)
  await page.waitForFunction(() => (window as any).__runId, { timeout: 90000 });

  // Runs select should have at least 1 item
  await expect(page.locator('#runSelect option')).toHaveCount(1, { timeout: 30000 });

  // Open intermediates modal from first row
  await page.click('#table tbody tr:first-child button.btnView');
  await expect(page.locator('#modal')).toBeVisible();
  await expect(page.locator('#modalBody')).toContainText('validate');
  await page.click('#modalClose');

  // Delete run and see table cleared
  await page.click('#deleteRun');
  await expect(page.locator('#runSelect option')).toHaveCount(0, { timeout: 30000 });

  // Export CSV should trigger a download
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportCsv')
  ]);
  const csvName = await csvDownload.suggestedFilename();
  expect(csvName).toMatch(/receipts\.csv$/);

  // Export NDJSON
  const [ndjDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportNdjson')
  ]);
  const ndjName = await ndjDownload.suggestedFilename();
  expect(ndjName).toMatch(/receipts\.ndjson$/);

  // Export Review (may be empty but should download)
  const [revDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportReview')
  ]);
  const revName = await revDownload.suggestedFilename();
  expect(revName).toMatch(/review_queue\.ndjson$/);
});
