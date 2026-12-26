export type ExportFormat = 'image/jpeg' | 'image/png';

export interface CropRect {
  /** Normalized coordinates [0..1] relative to the rotated/flipped base frame */
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FilterPresetId =
  | 'original'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'bw'
  | 'vintage'
  | 'fade'
  | 'drama';

export interface EditState {
  rotation: number; // 0, 90, 180, 270
  straighten: number; // -45 to 45 degrees
  flipH: boolean;
  flipV: boolean;
  crop: CropRect | null;
  brightness: number; // 0 to 200 (100 = default)
  contrast: number; // 0 to 200 (100 = default)
  saturation: number; // 0 to 200 (100 = default)
  warmth: number; // -100 to 100 (0 = default)
  sepia: number; // 0 to 100 (0 = default)
  blur: number; // 0 to 20 px (0 = default)
  sharpen: number; // 0 to 100 (0 = default)
  preset: FilterPresetId;
}

export const DEFAULT_EDIT_STATE: EditState = {
  rotation: 0,
  straighten: 0,
  flipH: false,
  flipV: false,
  crop: null,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  sepia: 0,
  blur: 0,
  sharpen: 0,
  preset: 'original',
};

export interface FilterPreset {
  id: FilterPresetId;
  labelEn: string;
  labelHi: string;
  values: Partial<EditState>;
}

export const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'original',
    labelEn: 'Original',
    labelHi: 'मूल',
    values: {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      warmth: 0,
      sepia: 0,
      sharpen: 0,
    },
  },
  {
    id: 'vivid',
    labelEn: 'Vivid',
    labelHi: 'जीवंत',
    values: {
      brightness: 105,
      contrast: 118,
      saturation: 138,
      warmth: 8,
      sepia: 0,
      sharpen: 18,
    },
  },
  {
    id: 'warm',
    labelEn: 'Warm Glow',
    labelHi: 'वार्म ग्लो',
    values: {
      brightness: 106,
      contrast: 104,
      saturation: 115,
      warmth: 38,
      sepia: 16,
      sharpen: 0,
    },
  },
  {
    id: 'cool',
    labelEn: 'Cool Mist',
    labelHi: 'कूल मिस्ट',
    values: {
      brightness: 103,
      contrast: 108,
      saturation: 92,
      warmth: -34,
      sepia: 0,
      sharpen: 10,
    },
  },
  {
    id: 'bw',
    labelEn: 'B&W',
    labelHi: 'ब्लैक & व्हाइट',
    values: {
      brightness: 102,
      contrast: 124,
      saturation: 0,
      warmth: 0,
      sepia: 0,
      sharpen: 22,
    },
  },
  {
    id: 'vintage',
    labelEn: 'Vintage',
    labelHi: 'विंटेज',
    values: {
      brightness: 104,
      contrast: 94,
      saturation: 78,
      warmth: 24,
      sepia: 48,
      sharpen: 0,
    },
  },
  {
    id: 'fade',
    labelEn: 'Fade Film',
    labelHi: 'फ़ेड फ़िल्म',
    values: {
      brightness: 110,
      contrast: 86,
      saturation: 84,
      warmth: 10,
      sepia: 12,
      sharpen: 0,
    },
  },
  {
    id: 'drama',
    labelEn: 'Drama',
    labelHi: 'ड्रामा',
    values: {
      brightness: 94,
      contrast: 140,
      saturation: 92,
      warmth: -6,
      sepia: 4,
      sharpen: 35,
    },
  },
];

export const CROP_RATIOS: { id: string; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function statesEqual(a: EditState, b: EditState): boolean {
  const cropEq =
    a.crop === b.crop ||
    (a.crop !== null &&
      b.crop !== null &&
      Math.abs(a.crop.x - b.crop.x) < 0.001 &&
      Math.abs(a.crop.y - b.crop.y) < 0.001 &&
      Math.abs(a.crop.w - b.crop.w) < 0.001 &&
      Math.abs(a.crop.h - b.crop.h) < 0.001);

  return (
    cropEq &&
    a.rotation === b.rotation &&
    a.straighten === b.straighten &&
    a.flipH === b.flipH &&
    a.flipV === b.flipV &&
    a.brightness === b.brightness &&
    a.contrast === b.contrast &&
    a.saturation === b.saturation &&
    a.warmth === b.warmth &&
    a.sepia === b.sepia &&
    a.blur === b.blur &&
    a.sharpen === b.sharpen &&
    a.preset === b.preset
  );
}

/**
 * Loads an uploaded File into an HTMLImageElement safely.
 * Returns a clean object URL that the caller should revoke when replacing/unmounting.
 */
export function loadImageFile(
  file: File
): Promise<{
  img: HTMLImageElement;
  objectUrl: string;
  name: string;
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, WebP, etc.).'));
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      reject(new Error('Please select an image smaller than 25 MB.'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        img,
        objectUrl,
        name: file.name || 'photo.jpg',
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not open this image. Try another photo from your gallery.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Applies a real 3x3 sharpening convolution kernel to an ImageData buffer.
 * amount is 0..100.
 */
function applySharpenConvolution(imageData: ImageData, amount: number): ImageData {
  if (amount <= 0) return imageData;

  const w = imageData.width;
  const h = imageData.height;
  const src = imageData.data;
  const out = new Uint8ClampedArray(src.length);

  // Subtle controlled kernel weight (0..1.2) so sharpening looks crisp, never harsh
  const k = (amount / 100) * 1.15;
  const center = 1 + 4 * k;
  const edge = -k;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
        out[idx] = src[idx];
        out[idx + 1] = src[idx + 1];
        out[idx + 2] = src[idx + 2];
        out[idx + 3] = src[idx + 3];
        continue;
      }

      const up = ((y - 1) * w + x) * 4;
      const down = ((y + 1) * w + x) * 4;
      const left = (y * w + (x - 1)) * 4;
      const right = (y * w + (x + 1)) * 4;

      out[idx] = clamp(
        src[idx] * center + (src[up] + src[down] + src[left] + src[right]) * edge,
        0,
        255
      );
      out[idx + 1] = clamp(
        src[idx + 1] * center +
          (src[up + 1] + src[down + 1] + src[left + 1] + src[right + 1]) * edge,
        0,
        255
      );
      out[idx + 2] = clamp(
        src[idx + 2] * center +
          (src[up + 2] + src[down + 2] + src[left + 2] + src[right + 2]) * edge,
        0,
        255
      );
      out[idx + 3] = src[idx + 3];
    }
  }

  return new ImageData(out, w, h);
}

/**
 * Applies warmth (color temperature shift) directly to pixels so it works smoothly
 * across Android Chrome, Safari, and desktop browsers.
 */
function applyWarmthShift(imageData: ImageData, warmth: number): ImageData {
  if (warmth === 0) return imageData;
  const data = imageData.data;
  const deltaR = (warmth / 100) * 32;
  const deltaG = (warmth / 100) * 8;
  const deltaB = -(warmth / 100) * 32;

  for (let i = 0; i < data.length; i += 4) {
    data[i] = clamp(data[i] + deltaR, 0, 255);
    data[i + 1] = clamp(data[i + 1] + deltaG, 0, 255);
    data[i + 2] = clamp(data[i + 2] + deltaB, 0, 255);
  }
  return imageData;
}

export function buildCssFilterString(state: EditState, scaleBlur = 1): string {
  const parts: string[] = [];
  if (state.brightness !== 100) parts.push(`brightness(${state.brightness}%)`);
  if (state.contrast !== 100) parts.push(`contrast(${state.contrast}%)`);
  if (state.saturation !== 100) parts.push(`saturate(${state.saturation}%)`);
  if (state.sepia > 0) parts.push(`sepia(${state.sepia}%)`);
  if (state.blur > 0) {
    const px = Math.max(0.1, state.blur * scaleBlur);
    parts.push(`blur(${px.toFixed(2)}px)`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Renders the rotated/flipped/straightened base image (before crop) onto a canvas.
 */
export function renderTransformedBaseCanvas(
  img: HTMLImageElement,
  state: Pick<EditState, 'rotation' | 'straighten' | 'flipH' | 'flipV'>,
  maxDimension: number
): HTMLCanvasElement {
  const normRot = ((state.rotation % 360) + 360) % 360;
  const swap = normRot === 90 || normRot === 270;

  const baseW = swap ? img.naturalHeight : img.naturalWidth;
  const baseH = swap ? img.naturalWidth : img.naturalHeight;

  const scale = Math.min(1, maxDimension / Math.max(baseW, baseH, 1));
  const outW = Math.max(1, Math.round(baseW * scale));
  const outH = Math.max(1, Math.round(baseH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(outW / 2, outH / 2);

  // Subtle zoom compensation when straightening so corners stay filled cleanly
  if (state.straighten !== 0) {
    const rad = (Math.abs(state.straighten) * Math.PI) / 180;
    const aspect = outW / outH;
    const autoZoom =
      Math.max(
        Math.cos(rad) + Math.sin(rad) * aspect,
        Math.cos(rad) + Math.sin(rad) / aspect
      );
    ctx.scale(autoZoom, autoZoom);
    ctx.rotate((state.straighten * Math.PI) / 180);
  }

  ctx.rotate((normRot * Math.PI) / 180);
  ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);

  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Renders the full edited image (geometry + crop + color/blur/warmth/sharpen)
 * onto an HTMLCanvasElement.
 */
export function renderEditedCanvas(
  img: HTMLImageElement,
  state: EditState,
  maxDimension: number,
  options?: { ignoreCrop?: boolean; bypassFilters?: boolean }
): HTMLCanvasElement {
  const baseCanvas = renderTransformedBaseCanvas(img, state, maxDimension);

  const crop = options?.ignoreCrop ? null : state.crop;
  const sx = crop ? Math.round(clamp(crop.x, 0, 0.99) * baseCanvas.width) : 0;
  const sy = crop ? Math.round(clamp(crop.y, 0, 0.99) * baseCanvas.height) : 0;
  const sw = crop
    ? Math.max(1, Math.round(clamp(crop.w, 0.01, 1 - sx / baseCanvas.width) * baseCanvas.width))
    : baseCanvas.width;
  const sh = crop
    ? Math.max(1, Math.round(clamp(crop.h, 0.01, 1 - sy / baseCanvas.height) * baseCanvas.height))
    : baseCanvas.height;

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  if (options?.bypassFilters) {
    ctx.drawImage(baseCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvas;
  }

  // Scale blur relative to a 1000px reference so preview and full-res export match visually
  const blurScale = Math.max(sw, sh) / 1000;
  ctx.filter = buildCssFilterString(state, blurScale);
  ctx.drawImage(baseCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.filter = 'none';

  if (state.warmth !== 0 || state.sharpen > 0) {
    let imageData = ctx.getImageData(0, 0, sw, sh);
    if (state.warmth !== 0) {
      imageData = applyWarmthShift(imageData, state.warmth);
    }
    if (state.sharpen > 0) {
      imageData = applySharpenConvolution(imageData, state.sharpen);
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return canvas;
}

export function exportCanvasToBlob(
  canvas: HTMLCanvasElement,
  format: ExportFormat,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const q = format === 'image/jpeg' ? clamp(quality, 0.5, 1) : undefined;
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not export the edited image.'));
          return;
        }
        resolve(blob);
      },
      format,
      q
    );
  });
}

export function getSuggestedDownloadName(
  originalName: string,
  format: ExportFormat
): string {
  const base = originalName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f_-]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42);
  const ext = format === 'image/png' ? 'png' : 'jpg';
  return `moana-${base || 'edited-photo'}.${ext}`;
}
