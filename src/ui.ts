import type { ReceiptRecord } from './types';

export function setLog(msg: string) {
  const el = document.getElementById('log');
  if (el) el.textContent = msg;
}

export function renderTable(rows: ReceiptRecord[]) {
  const table = document.getElementById('table') as HTMLTableElement | null;
  if (!table) return;
  const tbody = table.querySelector('tbody')!;
  tbody.innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td contenteditable data-key="date">${r.date ?? ''}</td>
      <td contenteditable data-key="merchant_name">${r.merchant_name ?? ''}</td>
      <td contenteditable data-key="total_amount">${r.total_amount ?? ''}</td>
      <td contenteditable data-key="tax_amount">${r.tax_amount ?? ''}</td>
      <td>${(r.confidence * 100).toFixed(0)}%</td>
      <td>${r.source_filename}</td>
    `;
    // wire inline edit
    tr.querySelectorAll('[contenteditable]').forEach((cell) => {
      cell.addEventListener('blur', () => {
        const key = (cell as HTMLElement).getAttribute('data-key')! as keyof ReceiptRecord;
        let val: any = (cell as HTMLElement).textContent?.trim() ?? '';
        if (key === 'total_amount' || key === 'tax_amount') {
          const n = Number(val.replace(/,/g, ''));
          val = Number.isFinite(n) ? n : null;
        }
        (r as any)[key] = val || null;
      });
    });
    tbody.appendChild(tr);
  }
  table.style.display = rows.length ? 'table' : 'none';
}

// Render final records (fixed schema) with review highlight
export function renderFinalRows(items: { imageId: string; record: any }[]) {
  const table = document.getElementById('table') as HTMLTableElement | null;
  if (!table) return;
  const thead = table.querySelector('thead')!;
  thead.innerHTML = '<tr><th>date</th><th>merchant</th><th>合計</th><th>税込</th><th>税抜き</th><th>税率</th><th>conf</th><th>review</th><th>src</th><th></th></tr>';
  const tbody = table.querySelector('tbody')!;
  tbody.innerHTML = '';
  for (const it of items) {
    const r = it.record;
    const tr = document.createElement('tr');
    if (r.needs_review) tr.style.background = 'rgba(255,0,0,0.08)';
    tr.innerHTML = `
      <td>${r.date ?? ''}</td>
      <td>${r.merchant_name ?? ''}</td>
      <td>${r.合計 ?? ''}</td>
      <td>${r.税込 ?? ''}</td>
      <td>${r.税抜き ?? ''}</td>
      <td>${r.税率 ?? ''}</td>
      <td>${Math.round((r.confidence_overall ?? 0)*100)}%</td>
      <td>${r.needs_review ? (r.review_reasons?.join(';') ?? 'yes') : ''}</td>
      <td>${r.source_path ?? ''}</td>
      <td><button class="btn btnView" data-image-id="${it.imageId}">View</button></td>
    `;
    tbody.appendChild(tr);
  }
  table.style.display = items.length ? 'table' : 'none';
}

export function setProgress(done: number, total: number) {
  const row = document.getElementById('progressRow');
  const bar = document.getElementById('progress') as HTMLProgressElement | null;
  const txt = document.getElementById('progressText');
  if (!row || !bar || !txt) return;
  if (total <= 0) {
    row.style.display = 'none';
    return;
  }
  row.style.display = 'block';
  const pct = Math.round((done / total) * 100);
  bar.max = 100; bar.value = pct;
  txt.textContent = `${done} / ${total} (${pct}%)`;
}

export type FileProgress = { name: string; total: number; converted: number; processed: number };

export function renderFileProgress(list: FileProgress[]) {
  const root = document.getElementById('fileList');
  if (!root) return;
  if (!list.length) { root.innerHTML = ''; return; }
  const html = list.map((f) => {
    const total = Math.max(1, f.total);
    const convPct = Math.round((f.converted / total) * 100);
    const procPct = Math.round((f.processed / total) * 100);
    return `
      <div style="margin:8px 0;padding:8px;border:1px solid #334155;border-radius:8px">
        <div style="display:flex;justify-content:space-between"><strong>${f.name}</strong><span>${f.processed}/${f.total}</span></div>
        <div style="font-size:12px;color:#94a3b8">convert ${f.converted}/${f.total}</div>
        <div style="height:6px;background:#0b1220;border-radius:4px;overflow:hidden;margin:4px 0"><div style="height:6px;width:${convPct}%;background:#64748b"></div></div>
        <div style="font-size:12px;color:#94a3b8">process ${f.processed}/${f.total}</div>
        <div style="height:6px;background:#0b1220;border-radius:4px;overflow:hidden"><div style="height:6px;width:${procPct}%;background:#22d3ee"></div></div>
      </div>
    `;
  }).join('');
  root.innerHTML = html;
}

export function showBanner(msg: string) {
  const el = document.getElementById('banner');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => { if (el.textContent === msg) el.style.display = 'none'; }, 5000);
}

export function appendDebug(line: string) {
  const body = document.getElementById('debugBody');
  if (!body) return;
  const ts = new Date().toISOString();
  body.textContent = `${ts} ${line}\n` + body.textContent;
}

export function toggleDebug() {
  const p = document.getElementById('debugPanel');
  if (!p) return;
  p.style.display = (p.style.display === 'none' || !p.style.display) ? 'block' : 'none';
}
