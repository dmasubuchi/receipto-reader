type Msg = {
  id: string;
  api: string;
  kind: 'ollama' | 'openai-compatible';
  model: string;
  imageData: ArrayBuffer;
  prompt: string;
  stage?: string;
};

self.onmessage = async (ev: MessageEvent<Msg>) => {
  const { id, api, kind, model, imageData, prompt, stage } = ev.data;
  const t0 = performance.now();
  try {
    const buf = new Uint8Array(imageData);
    const b64 = btoa(String.fromCharCode(...buf));
    let raw: string = '';
    let status = 0;
    if (kind === 'ollama') {
      const resp = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, prompt, images: [b64], stream: false }) });
      status = resp.status;
      const json = await resp.json().catch(() => ({}));
      raw = (json && json.response) ? String(json.response) : JSON.stringify(json);
    } else {
      const body = { model, messages: [ { role: 'system', content: 'Output JSON only. No extra text.' }, { role: 'user', content: [ { type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:application/octet-stream;base64,${b64}` } } ] } ] };
      const resp = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      status = resp.status;
      const json = await resp.json().catch(() => ({}));
      raw = (json && json.choices && json.choices[0]?.message?.content) ? String(json.choices[0].message.content) : JSON.stringify(json);
    }
    const dt = (performance.now() - t0) / 1000;
    (self as any).postMessage({ id, ok: true, raw, latencySec: dt, status, stage });
  } catch (e) {
    const dt = (performance.now() - t0) / 1000;
    (self as any).postMessage({ id, ok: false, error: String(e), latencySec: dt, stage });
  }
};
