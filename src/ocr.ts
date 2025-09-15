import type { OCRText, OCREngine } from './types';
import { appendDebug } from './ui';

type Job = {
  id: string;
  fileData: ArrayBuffer;
  name: string;
  engine: OCREngine;
  resolve: (r: OCRText) => void;
};

let pool: Worker[] = [];
const busy = new Map<Worker, boolean>();
const queue: Job[] = [];

function ensurePool() {
  if (pool.length) return;
  const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 2)));
  for (let i = 0; i < size; i++) {
    const w = new Worker(new URL('./workers/ocrWorker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (ev: MessageEvent<any>) => {
      const job = (w as any)._currentJob as Job | undefined;
      if (!job) return;
      if (ev.data && ev.data.id === job.id) {
        busy.set(w, false);
        (w as any)._currentJob = undefined;
        const res: OCRText = ev.data.ok ? (ev.data.result as OCRText) : { text: '', confidence: 0 };
        job.resolve(res);
        pump();
      }
    });
    pool.push(w);
    busy.set(w, false);
    appendDebug(`worker:ready index=${i}`);
  }
}

function pump() {
  for (const w of pool) {
    if (queue.length === 0) return;
    if (busy.get(w)) continue;
    const job = queue.shift()!;
    busy.set(w, true);
    (w as any)._currentJob = job;
    (w as any).postMessage({
      id: job.id,
      engine: job.engine,
      fileData: job.fileData,
      name: job.name,
      env: {
        qwenApi: (import.meta.env.VITE_QWEN_API as string | undefined) ?? undefined,
        qwenKind: ((import.meta.env.VITE_QWEN_API_KIND as string | undefined) ?? 'ollama') as any,
        qwenModel: (import.meta.env.VITE_QWEN_MODEL as string | undefined) ?? 'qwen2.5-vl:7b'
      }
    });
  }
}

export async function runOCR(file: File, engine: OCREngine): Promise<OCRText> {
  ensurePool();
  const id = crypto.randomUUID();
  const fileData = await file.arrayBuffer();
  return new Promise<OCRText>((resolve) => {
    let settled = false;
    const timeoutMs = 20000; // 20s safety timeout to avoid UI stall
    const to = setTimeout(() => {
      if (settled) return;
      settled = true;
      appendDebug(`job:timeout id=${id} name=${file.name}`);
      resolve({ text: '', confidence: 0 });
    }, timeoutMs);
    const wrapResolve = (r: OCRText) => { if (!settled) { settled = true; clearTimeout(to); resolve(r); } };
    queue.push({ id, fileData, name: file.name, engine, resolve: wrapResolve });
    appendDebug(`job:queued id=${id} name=${file.name} engine=${engine}`);
    pump();
  });
}
