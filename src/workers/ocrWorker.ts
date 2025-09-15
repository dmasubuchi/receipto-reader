
type Msg = {
  id: string;
  engine: 'tesseract' | 'qwen2-vl' | 'hybrid';
  fileData: ArrayBuffer;
  name: string;
  env: {
    qwenApi?: string;
    qwenKind?: 'ollama' | 'openai-compatible';
    qwenModel?: string;
  };
};

self.onmessage = async (ev: MessageEvent<Msg>) => {
  const { id, engine, fileData, env } = ev.data;
  try {
    const runTesseract = async () => {
      const mod: any = await import('tesseract.js');
      const createWorker: any = mod.createWorker ?? mod.default?.createWorker ?? mod;
      // Try to hint asset paths under /tesseract if available; otherwise let defaults apply
      const opts: any = { logger: () => {} };
      try {
        // These files should be served from public/tesseract/* if present
        (opts as any).workerPath = '/tesseract/worker.min.js';
        (opts as any).langPath = '/tesseract/lang-data';
        // corePath optional; tesseract.js resolves internally
      } catch {}
      const worker: any = await createWorker(opts);
      await worker.loadLanguage('eng+jpn');
      await worker.initialize('eng+jpn');
      const blob = new Blob([fileData]);
      const { data } = await worker.recognize(blob);
      await worker.terminate();
      return { text: data.text ?? '', confidence: data.confidence ? data.confidence / 100 : undefined };
    };

    const runQwen = async () => {
      if (!env.qwenApi) return { text: '', confidence: 0 } as const;
      const buf = new Uint8Array(fileData);
      const b64 = btoa(String.fromCharCode(...buf));
      if (env.qwenKind === 'ollama' || !env.qwenKind) {
        const resp = await fetch(env.qwenApi, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: env.qwenModel ?? 'qwen2.5-vl:7b', prompt: 'OCR this image. Output raw text only.', images: [b64] })
        });
        const json = await resp.json();
        return { text: json?.response ?? '', confidence: 0.7 } as const;
      }
      const resp = await fetch(env.qwenApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: env.qwenModel ?? 'qwen2.5-vl:7b',
          messages: [
            { role: 'system', content: 'Return OCR text only.' },
            { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:application/octet-stream;base64,${b64}` } }] }
          ]
        })
      });
      const json = await resp.json();
      return { text: json?.choices?.[0]?.message?.content ?? '', confidence: 0.7 } as const;
    };

    let result: { text: string; confidence?: number };
    if (engine === 'tesseract') {
      result = await runTesseract();
    } else if (engine === 'qwen2-vl') {
      result = await runQwen();
    } else {
      const t = await runTesseract();
      if ((t.text?.trim()?.length ?? 0) >= 10) result = t; else result = await runQwen();
    }
    (self as any).postMessage({ id, ok: true, result });
  } catch (e) {
    (self as any).postMessage({ id, ok: false, error: String(e) });
  }
};
