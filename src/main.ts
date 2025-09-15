import { preprocessFile } from './preprocess';
import { runOCR } from './ocr';
import { extractRecord } from './extract';
import type { OCREngine, ReceiptRecord } from './types';
import { renderTable, setLog, setProgress, renderFileProgress, type FileProgress, renderFinalRows, appendDebug, showBanner } from './ui';
import { runVlmPipeline } from './pipeline/stages';
import { pdfToImages } from './pdf';
import { startRun, saveFinal, listFinalByRun, toCsv, saveIntermediate, listRuns, deleteRun, listIntermediates } from './pipeline/store';
import type { FinalRecord } from './pipeline/types';

function getEngine(): OCREngine {
  const sel = document.getElementById('engine') as HTMLSelectElement | null;
  const env = (import.meta as any).env?.VITE_ENGINE as string | undefined;
  const v = sel?.value ?? env ?? 'hybrid';
  return (v as OCREngine) ?? 'hybrid';
}

function getEnhanced(): boolean {
  const el = document.getElementById('enhanced') as HTMLInputElement | null;
  return !!el?.checked;
}

async function handleFiles(files: FileList | null) {
  if (!files || !files.length) return;
  const engine = getEngine();
  setLog(`Preparing tasks for ${files.length} file(s) [engine=${engine}] ...`);
  setProgress(0, 0);
  const runId = new Date().toISOString().replace(/[:.]/g, '-') + '_' + engine;
  await startRun({ runId, createdAt: Date.now(), engine, stats: { totalFiles: 0, ok: 0, needs_review: 0, failed: 0 } });
  appendDebug(`run:create runId=${runId}`);

  // Prepare per-file progress and tasks (PDF expands into pages with per-page progress)
  const inputFiles = Array.from(files);
  const fileStates: FileProgress[] = inputFiles.map(f => ({ name: f.name, total: (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') ? 0 : 1, converted: 0, processed: 0 }));
  renderFileProgress(fileStates);

  type Task = { fileIndex: number; pageFile: File };
  const tasks: Task[] = [];
  for (let i = 0; i < inputFiles.length; i++) {
    const file = inputFiles[i];
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const blobs = await pdfToImages(file, {
        onInit: (total) => { fileStates[i].total = total; renderFileProgress(fileStates); },
        onProgress: (done, total) => { fileStates[i].converted = done; fileStates[i].total = total; renderFileProgress(fileStates); }
      });
      let pageIndex = 1;
      for (const blob of blobs) {
        tasks.push({ fileIndex: i, pageFile: new File([blob], `${file.name.replace(/\.pdf$/i, '')}-p${pageIndex++}.png`, { type: 'image/png' }) });
      }
    } else {
      fileStates[i].total = 1; fileStates[i].converted = 1; renderFileProgress(fileStates);
      tasks.push({ fileIndex: i, pageFile: file });
    }
  }

  const total = tasks.length;
  setLog(`Processing ${total} page(s)/file(s) ...`);
  setProgress(0, total);
  let done = 0;
  const out: ReceiptRecord[] = new Array(total);
  const finals: FinalRecord[] = [];

  const concurrency = Math.max(1, Math.min(2, (navigator.hardwareConcurrency ?? 2) - 1));
  let idx = 0;
  async function worker() {
    while (true) {
      const my = idx++;
      if (my >= total) break;
      const t = tasks[my];
      appendDebug(`file:added name=${t.pageFile.name}`);
      const pre = await preprocessFile(t.pageFile, { enhanced: getEnhanced() });
      // Save preprocessed image + thumb
      try {
        const imageId = await sha12(pre);
        const thumb = await makeThumb(pre, 256);
        await saveIntermediate({ id: `${runId}|${imageId}|image|blob|1`, runId, imageId, stage: 'image', kind: 'blob', attempt: 1, blob: pre });
        if (thumb) await saveIntermediate({ id: `${runId}|${imageId}|thumb|blob|1`, runId, imageId, stage: 'thumb', kind: 'blob', attempt: 1, blob: thumb });
      } catch {}
      const imageId = await sha12(pre);
      let chosen: FinalRecord | null = null;
      // E2E override: skip heavy OCR/VLM and produce a minimal final row
      if ((window as any).__E2E_OVERRIDE) {
        const finalRec: FinalRecord = {
          id: crypto.randomUUID(),
          date: null,
          merchant_name: null,
          税抜き: null,
          税込: null,
          税率: null,
          合計: null,
          currency: 'JPY',
          confidence_overall: 0.4,
          needs_review: true,
          review_reasons: ['e2e:stub'],
          source_path: t.pageFile.name
        };
        // add minimal intermediates for modal
        try {
          await saveIntermediate({ id: `${runId}|${imageId}|extract|resp|1`, runId, imageId, stage: 'extract', kind: 'resp', attempt: 1, payload: { e2e: 'extract' } });
          await saveIntermediate({ id: `${runId}|${imageId}|validate|report|1`, runId, imageId, stage: 'validate', kind: 'report', attempt: 1, payload: { e2e: 'validate' } });
        } catch {}
        await saveFinal(runId, imageId, finalRec, { attempts: { extract: 0, refine: 0 }, source_name: t.pageFile.name });
        finals.push(finalRec);
        done += 1; setProgress(done, total);
        fileStates[t.fileIndex].processed += 1; renderFileProgress(fileStates);
        appendDebug(`job:done imageId=${imageId}`);
        continue;
      }
      if (engine === 'tesseract') {
        const ocr = await runOCR(pre, engine);
        try { await saveIntermediate({ id: `${runId}|${imageId}|extract|resp|1`, runId, imageId, stage: 'extract', kind: 'resp', attempt: 1, payload: { ocr } }); } catch {}
        const rec = extractRecord(ocr, t.pageFile.name);
        out[my] = rec;
        // Map to fixed schema
        const totalV = rec.total_amount ?? null;
        const taxV = rec.tax_amount ?? null;
        const 合計 = totalV;
        const 税込 = totalV;
        let 税抜き: number | null = null; if (税込 != null && taxV != null) { const v = Number(税込) - Number(taxV); 税抜き = Number.isFinite(v) ? v : null; }
        let 税率: number | null = null; if (税抜き && taxV != null && 税抜き !== 0) { const r = Number(taxV) / Number(税抜き); 税率 = (r>=0 && r<=1.0)? r : null; }
        const cf_date = rec.date ? 0.8 : 0.0; const cf_merch = rec.merchant_name ? 0.8 : 0.0; const cf_total = 合計 != null ? 0.8 : 0.0;
        const confidence_overall = Math.min(1, Math.max(0, 0.4*cf_total + 0.3*cf_date + 0.3*cf_merch));
        const review_reasons: string[] = []; if (!rec.date) review_reasons.push('missing:date'); if (!rec.merchant_name) review_reasons.push('missing:merchant_name'); if (合計 == null) review_reasons.push('missing:total_amount');
        const needs_review = (confidence_overall < 0.7) || (合計 == null) || (!rec.merchant_name) || (!rec.date);
        chosen = { id: crypto.randomUUID(), date: rec.date ?? null, merchant_name: rec.merchant_name ?? null, 税抜き, 税込, 税率, 合計, currency: rec.currency ?? 'JPY', confidence_overall, needs_review, review_reasons, source_path: rec.source_filename };
        // Fallback to VLM if OCR yielded essentially nothing
        if (合計 == null && !rec.date && !rec.merchant_name) {
          try {
            const vlm = await runVlmPipeline(pre, runId, imageId, { api: (import.meta.env.VITE_QWEN_API as string|undefined), kind: ((import.meta.env.VITE_QWEN_API_KIND as any) ?? 'ollama'), model: (import.meta.env.VITE_QWEN_MODEL as string|undefined) });
            chosen = vlm;
          } catch {
            // keep tesseract result but mark review
          }
        }
        await saveIntermediate({ id: `${runId}|${imageId}|validate|report|1`, runId, imageId, stage: 'validate', kind: 'report', attempt: 1, payload: { review_reasons, confidence_overall } });
        await saveFinal(runId, imageId, chosen, { confidence_fields: { date: cf_date, merchant_name: cf_merch, total_amount: cf_total }, attempts: { extract: 1, refine: 0 }, source_name: t.pageFile.name });
      } else if (engine === 'qwen2-vl') {
        chosen = await runVlmPipeline(pre, runId, imageId, { api: (import.meta.env.VITE_QWEN_API as string|undefined), kind: ((import.meta.env.VITE_QWEN_API_KIND as any) ?? 'ollama'), model: (import.meta.env.VITE_QWEN_MODEL as string|undefined) });
      } else { // hybrid
        // First try tesseract quick heuristic
        const ocr = await runOCR(pre, 'tesseract');
        const rec = extractRecord(ocr, t.pageFile.name);
        const totalV = rec.total_amount ?? null; const taxV = rec.tax_amount ?? null;
        const 合計 = totalV; const 税込 = totalV; let 税抜き: number | null = null; if (税込 != null && taxV != null) { const v = Number(税込) - Number(taxV); 税抜き = Number.isFinite(v) ? v : null; }
        let 税率: number | null = null; if (税抜き && taxV != null && 税抜き !== 0) { const r = Number(taxV) / Number(税抜き); 税率 = (r>=0 && r<=1.0)? r : null; }
        const cf_date = rec.date ? 0.8 : 0.0; const cf_merch = rec.merchant_name ? 0.8 : 0.0; const cf_total = 合計 != null ? 0.8 : 0.0;
        const confT = Math.min(1, Math.max(0, 0.4*cf_total + 0.3*cf_date + 0.3*cf_merch));
        const tChosen: FinalRecord = { id: crypto.randomUUID(), date: rec.date ?? null, merchant_name: rec.merchant_name ?? null, 税抜き, 税込, 税率, 合計, currency: rec.currency ?? 'JPY', confidence_overall: confT, needs_review: (confT<0.7)||(合計==null)||(!rec.merchant_name)||(!rec.date), review_reasons: [], source_path: rec.source_filename };
        if (confT >= 0.75 && 合計 != null) {
          chosen = tChosen;
          await saveFinal(runId, imageId, chosen, { confidence_fields: { date: cf_date, merchant_name: cf_merch, total_amount: cf_total }, attempts: { extract: 1, refine: 0 }, source_name: t.pageFile.name });
        } else {
          const vlm = await runVlmPipeline(pre, runId, imageId, { api: (import.meta.env.VITE_QWEN_API as string|undefined), kind: ((import.meta.env.VITE_QWEN_API_KIND as any) ?? 'ollama'), model: (import.meta.env.VITE_QWEN_MODEL as string|undefined) });
          chosen = (vlm.confidence_overall >= confT) ? vlm : tChosen;
        }
      }
      if (chosen) finals.push(chosen);
      done += 1; setProgress(done, total);
      fileStates[t.fileIndex].processed += 1; renderFileProgress(fileStates);
      appendDebug(`job:done imageId=${imageId}`);
    }
  }
  await Promise.all(new Array(concurrency).fill(0).map(() => worker()));

  // Render from stored final records (with imageId)
  const combinedAll = (await listFinalByRun(runId)).map(r => ({ imageId: r.imageId, record: r.record }));
  const revOnly = document.getElementById('filterReviewOnly') as HTMLInputElement | null;
  const applyFilter = () => {
    const filtered = revOnly?.checked ? combinedAll.filter(r => r.record.needs_review) : combinedAll;
    renderFinalRows(filtered);
    wireTableView(runId);
  };
  revOnly?.addEventListener('change', applyFilter);
  applyFilter();
  setLog(`Done: ${done} / ${total}`);
  (window as any).__rows = out.filter(Boolean);
  (window as any).__runId = runId;
  try { (window as any).__loadRuns?.(); } catch {}
}

function initDrop() {
  const drop = document.getElementById('drop')!;
  const file = document.getElementById('file') as HTMLInputElement;
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', e => {
    e.preventDefault(); drop.classList.remove('drag');
    const dt = e.dataTransfer; handleFiles(dt?.files ?? null);
  });
  file.addEventListener('change', () => handleFiles(file.files));
}

function initExport() {
  const btnCsv = document.getElementById('exportCsv')!;
  const btnNdj = document.getElementById('exportNdjson')!;
  const btnRev = document.getElementById('exportReview')!;
  btnCsv.addEventListener('click', async () => {
    const runId = (window as any).__runId as string | undefined;
    if (!runId) { showBanner('No run available. Please process files first.'); return; }
    const rows = await listFinalByRun(runId);
    if (!rows.length) { showBanner('No records to export (0 rows).'); return; }
    const csv = toCsv(rows.map(r => r.record));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const { saveAs } = await import('file-saver');
    saveAs(blob, 'receipts.csv');
  });
  btnNdj.addEventListener('click', async () => {
    const runId = (window as any).__runId as string | undefined;
    if (!runId) { showBanner('No run available. Please process files first.'); return; }
    const rows = await listFinalByRun(runId);
    if (!rows.length) { showBanner('No records to export (0 rows).'); return; }
    const body = rows.map(r => JSON.stringify({ ...r.record, ...r.meta })).join('\n');
    const blob = new Blob([body], { type: 'application/x-ndjson' });
    const { saveAs } = await import('file-saver');
    saveAs(blob, 'receipts.ndjson');
  });
  btnRev.addEventListener('click', async () => {
    const runId = (window as any).__runId as string | undefined;
    if (!runId) { showBanner('No run available. Please process files first.'); return; }
    const rows = await listFinalByRun(runId);
    const filtered = rows.filter(r => r.record.needs_review).map(r => ({ ...r.record, ...r.meta }));
    if (!filtered.length) { showBanner('No review records.'); return; }
    const body = filtered.map(r => JSON.stringify(r)).join('\n');
    const blob = new Blob([body], { type: 'application/x-ndjson' });
    const { saveAs } = await import('file-saver');
    saveAs(blob, 'review_queue.ndjson');
  });
}

function initEngineSelect() {
  const sel = document.getElementById('engine') as HTMLSelectElement;
  sel.value = ((import.meta as any).env?.VITE_ENGINE as string | undefined) ?? 'hybrid';
}

initDrop();
initExport();
initEngineSelect();
initRunsUI();

// Debug UI wiring
const btnDbg = document.getElementById('toggleDebug');
btnDbg?.addEventListener('click', () => { import('./ui').then(m => m.toggleDebug()); });
const btnHealthVLM = document.getElementById('btnHealthVLM');
btnHealthVLM?.addEventListener('click', async () => {
  const base = (import.meta.env.VITE_QWEN_API as string | undefined) ?? 'http://localhost:11434/api/generate';
  const url = base.replace(/\/api\/generate$/, '/api/tags');
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 2000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(to);
    appendDebug(`health:vlm status=${res.status}`);
    if (!res.ok) showBanner(`VLM health check failed: ${res.status}`);
  } catch (e) {
    clearTimeout(to);
    appendDebug(`health:vlm error=${String(e)}`);
    showBanner('VLM unreachable. Check VITE_QWEN_API.');
  }
});
const btnAssets = document.getElementById('btnAssets');
btnAssets?.addEventListener('click', async () => {
  const urls = ['/pdf.worker.min.js', '/tesseract/tesseract.min.js', '/tesseract/worker.min.js', '/tesseract/lang-data/eng.traineddata', '/tesseract/lang-data/jpn.traineddata'];
  let bad = false;
  for (const u of urls) {
    try { const r = await fetch(u, { method: 'HEAD' }); appendDebug(`asset:${u} ${r.status}`); if (r.status === 404) bad = true; } catch (e) { appendDebug(`asset:${u} error=${String(e)}`); bad = true; }
  }
  if (bad) showBanner('Asset check failed. Some OCR/PDF assets missing.');
});

async function sha12(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const dig = await crypto.subtle.digest('SHA-256', buf);
  const bytes = Array.from(new Uint8Array(dig));
  const hex = bytes.map(b => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 12);
}

async function makeThumb(file: File, maxSide: number): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const long = Math.max(bmp.width, bmp.height);
    const scale = long > maxSide ? (maxSide / long) : 1;
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise(res => canvas.toBlob(b => res(b), 'image/jpeg', 0.8));
  } catch {
    return null;
  }
}

function initRunsUI() {
  const sel = document.getElementById('runSelect') as HTMLSelectElement | null;
  const btnRefresh = document.getElementById('refreshRuns');
  const btnDelete = document.getElementById('deleteRun');
  const load = async () => {
    if (!sel) return;
    const items = await listRuns();
    items.sort((a,b)=> (b.createdAt||0)-(a.createdAt||0));
    sel.innerHTML = items.map(it => `<option value="${it.runId}">${new Date(it.createdAt).toLocaleString()} — ${it.engine} — ${it.runId}</option>`).join('');
  };
  btnRefresh?.addEventListener('click', load);
  sel?.addEventListener('change', async () => {
    const runId = sel.value; if (!runId) return;
    const combined = (await listFinalByRun(runId)).map(r => ({ imageId: r.imageId, record: r.record }));
    const revOnly = document.getElementById('filterReviewOnly') as HTMLInputElement | null;
    const filtered = revOnly?.checked ? combined.filter(r => r.record.needs_review) : combined;
    renderFinalRows(filtered); wireTableView(runId);
    (window as any).__runId = runId;
  });
  btnDelete?.addEventListener('click', async () => {
    if (!sel) return; const runId = sel.value; if (!runId) return;
    await deleteRun(runId); await load();
    const tbody = document.querySelector('#table tbody') as HTMLElement | null; if (tbody) tbody.innerHTML='';
  });
  (window as any).__loadRuns = load;
  load();
}

function wireTableView(runId: string) {
  const tbody = document.querySelector('#table tbody');
  if (!tbody) return;
  tbody.querySelectorAll('button.btnView').forEach(btn => {
    (btn as HTMLButtonElement).onclick = async () => {
      const imageId = (btn as HTMLButtonElement).getAttribute('data-image-id')!;
      const items = await listIntermediates(runId, imageId);
      const body = document.getElementById('modalBody')!;
      body.textContent = items.map((x: any) => `${x.stage}/${x.kind}${x.attempt?`#${x.attempt}`:''}:\n${JSON.stringify(x.payload ?? { blob: x.blob ? '[blob]' : null }, null, 2)}`).join('\n\n');
      const modal = document.getElementById('modal')!; modal.style.display='flex';
      document.getElementById('modalClose')!.onclick = () => { modal.style.display='none'; };
    };
  });
}
