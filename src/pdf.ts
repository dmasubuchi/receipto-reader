// PDF -> image conversion using pdfjs-dist
export type PdfProgressCallbacks = { onInit?: (total: number) => void; onProgress?: (done: number, total: number) => void };

export async function pdfToImages(file: File, cb?: PdfProgressCallbacks): Promise<Blob[]> {
  const [{ GlobalWorkerOptions, getDocument }] = await Promise.all([
    import('pdfjs-dist') as any,
    // worker URL is resolved and set at runtime
  ]);
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?worker&url')).default as unknown as string;
  GlobalWorkerOptions.workerSrc = workerUrl;

  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await getDocument({ data }).promise as any;
  const images: Blob[] = [];
  const maxSide = 2200;
  const total = doc.numPages as number;
  cb?.onInit?.(total);
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const scale = Math.min(1, maxSide / Math.max(viewport.width, viewport.height));
    const vp = page.getViewport({ scale: 2 * scale });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await page.render({ canvasContext: ctx as any, viewport: vp }).promise;
    const blob: Blob = await new Promise(res => canvas.toBlob(b => res(b!), 'image/png', 1));
    images.push(blob);
    page.cleanup?.();
    cb?.onProgress?.(i, total);
  }
  doc.cleanup?.();
  return images;
}
