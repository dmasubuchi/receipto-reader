import { Prompts } from './prompts';
import { saveIntermediate, saveFinal } from './store';
import { appendDebug } from '../ui';
import type { FinalRecord } from './types';

export type VLMEnv = { api?: string; kind?: 'ollama' | 'openai-compatible'; model?: string };

export async function vlmCall(image: File, prompt: string, env: VLMEnv, stage: string, timeoutMs = 10000): Promise<{ raw: string; latencySec: number; status?: number }> {
  const w = new Worker(new URL('../workers/vlmWorker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const api = env.api ?? (import.meta.env.VITE_QWEN_API as string) ?? 'http://localhost:11434/api/generate';
    const kind = (env.kind ?? (import.meta.env.VITE_QWEN_API_KIND as any) ?? 'ollama') as 'ollama' | 'openai-compatible';
    const model = env.model ?? (import.meta.env.VITE_QWEN_MODEL as string) ?? 'qwen2.5-vl:7b';
    let settled = false;
    const to = setTimeout(() => {
      if (settled) return; settled = true;
      appendDebug(`vlm:timeout stage=${stage} model=${model}`);
      reject(new Error('timeout'));
      w.terminate();
    }, timeoutMs);
    w.onmessage = (ev: MessageEvent<any>) => {
      if (ev.data?.id === id) {
        w.terminate();
        if (settled) return; settled = true; clearTimeout(to);
        if (ev.data.ok) {
          resolve({ raw: ev.data.raw, latencySec: ev.data.latencySec, status: ev.data.status });
        } else {
          reject(new Error(ev.data.error ?? 'vlm error'));
        }
      }
    };
    image.arrayBuffer().then(buf => w.postMessage({ id, api, kind, model, imageData: buf, prompt, stage }));
  });
}

export function extractFirstJSON(text: string): any {
  const s = text.trim().replace(/^```[a-zA-Z0-9]*\n?|```$/g, '');
  let depth = 0, start = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') { if (depth === 0 && start === -1) start = i; depth++; }
    else if (ch === '}') { depth--; if (depth === 0 && start >= 0) { const cand = s.slice(start, i+1); try { return JSON.parse(cand); } catch { start = -1; } } }
  }
  throw new Error('No JSON');
}

export async function runVlmPipeline(file: File, runId: string, imageId: string, env: VLMEnv = {}): Promise<FinalRecord> {
  // Gate
  appendDebug(`vlm:gate:start imageId=${imageId}`);
  let g: { raw: string; latencySec: number; status?: number } | null = null;
  try {
    g = await vlmCall(file, Prompts.gateText, env, 'gate', 8000);
    appendDebug(`vlm:gate:done status=${g.status ?? 0} latency=${g.latencySec.toFixed(2)}s`);
  } catch (e) {
    appendDebug(`vlm:gate:error ${String(e)}`);
  }
  await saveIntermediate({ id: `${runId}|${imageId}|gate|resp|1`, runId, imageId, stage: 'gate', kind: 'resp', attempt: 1, latencySec: g?.latencySec, payload: { raw: g?.raw, error: !g ? 'timeout' : undefined } });
  let gateObj: any = {};
  try { if (g?.raw) gateObj = extractFirstJSON(g.raw); } catch {}
  const isReceipt = gateObj?.class === 'receipt' && (Number(gateObj?.confidence ?? 0) >= 0.6);

  // Detect
  appendDebug(`vlm:detect:start imageId=${imageId}`);
  let d: { raw: string; latencySec: number; status?: number } | null = null;
  try { d = await vlmCall(file, Prompts.detectText, env, 'detect', 8000); appendDebug(`vlm:detect:done status=${d.status ?? 0} latency=${d.latencySec.toFixed(2)}s`); } catch (e) { appendDebug(`vlm:detect:error ${String(e)}`); }
  await saveIntermediate({ id: `${runId}|${imageId}|detect|resp|1`, runId, imageId, stage: 'detect', kind: 'resp', attempt: 1, latencySec: d?.latencySec, payload: { raw: d?.raw } });
  let detectObj: any = {}; try { detectObj = extractFirstJSON(d.raw); } catch {}

  // Extract (null-first schema)
  let extracted: any = { date: null, merchant_name: null, 税抜き: null, 税込: null, 税率: null, 合計: null, currency: 'JPY', confidence: 0 };
  if (isReceipt) {
    appendDebug(`vlm:extract:start imageId=${imageId}`);
    let e: { raw: string; latencySec: number; status?: number } | null = null;
    try { e = await vlmCall(file, Prompts.extractText, env, 'extract', 12000); appendDebug(`vlm:extract:done status=${e.status ?? 0} latency=${e.latencySec.toFixed(2)}s`); } catch (err) { appendDebug(`vlm:extract:error ${String(err)}`); }
    await saveIntermediate({ id: `${runId}|${imageId}|extract|resp|1`, runId, imageId, stage: 'extract', kind: 'resp', attempt: 1, latencySec: e?.latencySec, payload: { raw: e?.raw } });
    try { if (e?.raw) extracted = { ...extracted, ...extractFirstJSON(e.raw) }; } catch {}
  }

  // Derive 合計/税込/税抜き/税率
  if (extracted.合計 == null && extracted.税込 != null) extracted.合計 = extracted.税込;
  if (extracted.税込 == null && extracted.合計 != null) extracted.税込 = extracted.合計;
  if (extracted.税抜き == null && extracted.税込 != null && extracted.tax_amount != null) {
    try { extracted.税抜き = Number(extracted.税込) - Number(extracted.tax_amount); } catch {}
  }
  if (extracted.税率 == null && extracted.税抜き && extracted.tax_amount != null) {
    try { const r = Number(extracted.tax_amount)/Number(extracted.税抜き); extracted.税率 = (r>=0 && r<=1)? r : null; } catch {}
  }

  // Validate
  const cf_date = extracted.date ? 0.8 : 0.0;
  const cf_merch = extracted.merchant_name ? 0.8 : 0.0;
  const cf_total = extracted.合計 != null ? 0.8 : 0.0;
  const confidence_overall = Math.min(1, Math.max(0, 0.4*cf_total + 0.3*cf_date + 0.3*cf_merch));
  const review_reasons: string[] = [];
  if (!extracted.date) review_reasons.push('missing:date');
  if (!extracted.merchant_name) review_reasons.push('missing:merchant_name');
  if (extracted.合計 == null) review_reasons.push('missing:total_amount');
  let needs_review = (confidence_overall < 0.7) || (extracted.合計 == null) || (!extracted.merchant_name) || (!extracted.date);
  await saveIntermediate({ id: `${runId}|${imageId}|validate|report|1`, runId, imageId, stage: 'validate', kind: 'report', attempt: 1, payload: { review_reasons, confidence_overall } });

  // Optional Refine when needed
  let refineAttempts = 0;
  if (needs_review) {
    const targets: string[] = [];
    if (!extracted.date) targets.push('date');
    if (!extracted.merchant_name) targets.push('merchant_name');
    if (extracted.合計 == null) targets.push('合計');
    if (targets.length) {
      const refPrompt = Prompts.refineText + '\n\n' + JSON.stringify({ targets, current: extracted, hints: detectObj });
      const r = await vlmCall(file, refPrompt, env, 'refine', 8000); refineAttempts = 1;
      await saveIntermediate({ id: `${runId}|${imageId}|refine|resp|1`, runId, imageId, stage: 'refine', kind: 'resp', attempt: 1, latencySec: r.latencySec, payload: { raw: r.raw } });
      try { const upd = extractFirstJSON(r.raw); if (upd && typeof upd === 'object') Object.assign(extracted, upd); } catch {}
    }
  }

  // Recompute confidence
  const cf2_total = extracted.合計 != null ? 0.8 : 0.0;
  let overall = Math.min(1, Math.max(0, 0.4*cf2_total + 0.3*cf_date + 0.3*cf_merch));
  if (refineAttempts > 0) overall = Math.max(0, overall - 0.02*refineAttempts);
  needs_review = (overall < 0.7) || (extracted.合計 == null) || (!extracted.merchant_name) || (!extracted.date);

  const record: FinalRecord = {
    id: crypto.randomUUID(),
    date: extracted.date ?? null,
    merchant_name: extracted.merchant_name ?? null,
    税抜き: extracted.税抜き ?? null,
    税込: extracted.税込 ?? null,
    税率: extracted.税率 ?? null,
    合計: extracted.合計 ?? null,
    currency: extracted.currency ?? 'JPY',
    confidence_overall: overall,
    needs_review,
    review_reasons,
    source_path: file.name
  };

  await saveFinal(runId, imageId, record, { confidence_fields: { date: cf_date, merchant_name: cf_merch, total_amount: cf2_total }, attempts: { extract: 1, refine: refineAttempts }, source_name: file.name });
  return record;
}
