// Client-side preprocessing using Canvas; opencv.js can be integrated later.

function isHeic(name: string, type: string | undefined): boolean {
  return /\.(heic|heif)$/i.test(name) || (type?.includes('heic') ?? false) || (type?.includes('heif') ?? false);
}

async function convertHeicToJpeg(file: File): Promise<File> {
  const mod = await import('heic2any');
  const out = await (mod.default as any)({ blob: file, toType: 'image/jpeg', quality: 0.9 });
  const blob = Array.isArray(out) ? out[0] : out;
  return new File([blob], file.name.replace(/\.(heic|heif)$/i, '.jpg'), { type: 'image/jpeg' });
}

async function toImageBitmap(file: File): Promise<ImageBitmap> {
  const blob = file;
  return await createImageBitmap(blob);
}

function canvasBinarize(img: ImageBitmap): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const maxSide = 2200; // downscale large images for speed
  let { width, height } = img;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  width = Math.round(width * scale);
  height = Math.round(height * scale);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  // simple adaptive-ish threshold: compute mean luminance, then threshold
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    sum += y;
  }
  const mean = sum / (d.length / 4);
  const th = mean * 0.9; // slightly darker threshold to favor text
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const v = y > th ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(imageData, 0, 0);
  return new Promise(resolve => canvas.toBlob(b => resolve(b!), 'image/png', 1));
}

type PreprocessOptions = { enhanced?: boolean };

function loadOpenCV(): Promise<any> {
  const g: any = window as any;
  if (g.cv) return Promise.resolve(g.cv);
  return new Promise((resolve, reject) => {
    const url = (import.meta as any).env?.VITE_OPENCV_URL || '/vendor/opencv.js';
    const el = document.createElement('script');
    el.src = url;
    el.async = true;
    el.onload = () => resolve(g.cv);
    el.onerror = () => {
      // fallback CDN (may require network)
      const cdn = 'https://docs.opencv.org/4.x/opencv.js';
      const el2 = document.createElement('script');
      el2.src = cdn; el2.async = true;
      el2.onload = () => resolve(g.cv);
      el2.onerror = () => reject(new Error('Failed to load OpenCV'));
      document.head.appendChild(el2);
    };
    document.head.appendChild(el);
  });
}

async function opencvBinarize(img: ImageBitmap): Promise<Blob> {
  try {
    const cv: any = await loadOpenCV();
    const canvas = document.createElement('canvas');
    const maxSide = 2200;
    let { width, height } = img;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    width = Math.round(width * scale);
    height = Math.round(height * scale);
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);

    const src = cv.matFromImageData(imageData);
    const gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    // deskew by minAreaRect of non-zero pixels
    let rotGray = gray;
    try {
      const thr = new cv.Mat();
      cv.threshold(gray, thr, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
      const pts = new cv.Mat();
      cv.findNonZero(thr, pts);
      if (!pts.empty()) {
        const rect = cv.minAreaRect(pts);
        let angle: number = rect.angle;
        if (angle < -45) angle += 90;
        if (Math.abs(angle) > 0.5) {
          const center = new cv.Point(width / 2, height / 2);
          const M = cv.getRotationMatrix2D(center, angle, 1);
          const rotated = new cv.Mat();
          cv.warpAffine(gray, rotated, M, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
          rotGray = rotated;
          M.delete();
        }
      }
      thr.delete(); pts.delete();
    } catch (_) {
      // ignore deskew failure
    }

    // Noise reduction + contrast boost (Gaussian + CLAHE) before threshold
    let work = rotGray;
    try {
      const blurred = new cv.Mat();
      cv.GaussianBlur(work, blurred, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);
      work = blurred;
    } catch (_) { /* ignore */ }
    try {
      const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
      const eq = new cv.Mat();
      clahe.apply(work, eq);
      work = eq;
    } catch (_) { /* ignore (CLAHE may not exist) */ }

    const dst = new cv.Mat();
    cv.adaptiveThreshold(work, dst, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, 25, 10);
    const out = new ImageData(new Uint8ClampedArray(dst.data), dst.cols, dst.rows);
    ctx.putImageData(out, 0, 0);
    if (work !== rotGray) work.delete?.();
    if (rotGray !== gray) rotGray.delete();
    src.delete(); gray.delete(); dst.delete();
    return new Promise(resolve => canvas.toBlob(b => resolve(b!), 'image/png', 1));
  } catch {
    // fallback to simple canvas method
    return canvasBinarize(img);
  }
}

export async function preprocessFile(file: File, opts: PreprocessOptions = {}): Promise<File> {
  let f = file;
  if (isHeic(f.name, f.type)) {
    try { f = await convertHeicToJpeg(f); } catch { /* ignore */ }
  }
  try {
    const bmp = await toImageBitmap(f);
    const blob = opts.enhanced ? await opencvBinarize(bmp) : await canvasBinarize(bmp);
    return new File([blob], f.name.replace(/\.(png|jpg|jpeg)$/i, '.png'), { type: 'image/png' });
  } catch {
    return f; // fallback to original on any error
  }
}
