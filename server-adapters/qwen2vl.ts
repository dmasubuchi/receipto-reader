export type QwenClientOptions = {
  api: string;
  kind: 'ollama' | 'openai-compatible';
  model: string;
  timeoutMs?: number;
};

export async function callQwenForTextFromImage(file: File, opts: QwenClientOptions): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const b64 = btoa(String.fromCharCode(...buf));

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 60000);
  try {
    if (opts.kind === 'ollama') {
      const resp = await fetch(opts.api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({ model: opts.model, prompt: 'OCR this image. Output raw text only.', images: [b64] })
      });
      const json = await resp.json();
      return json?.response ?? '';
    }
    const resp = await fetch(opts.api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: opts.model,
        messages: [
          { role: 'system', content: 'Return OCR text only.' },
          { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:application/octet-stream;base64,${b64}` } }] }
        ]
      })
    });
    const json = await resp.json();
    return json?.choices?.[0]?.message?.content ?? '';
  } finally {
    clearTimeout(t);
  }
}

