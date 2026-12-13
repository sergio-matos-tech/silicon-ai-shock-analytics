export interface AdaptiveAlphaOptions {
  readonly minAlpha?: number;
  readonly maxAlpha?: number;
  readonly sparseThreshold?: number;
  readonly denseThreshold?: number;
}

export interface HiDpiCanvasSurface {
  readonly ctx: CanvasRenderingContext2D;
  readonly dpr: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Configures a <canvas> for HiDPI rendering using a capped devicePixelRatio,
 * applies a clean scale transform, and returns the 2D rendering context.
 */
export function setupHiDpiCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  maxDpr = 2,
): HiDpiCanvasSurface | null {
  const width = Math.max(1, Math.floor(cssWidth));
  const height = Math.max(1, Math.floor(cssHeight));
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const dpr = Math.min(Math.max(1, rawDpr), maxDpr);

  const backingW = Math.max(1, Math.round(width * dpr));
  const backingH = Math.max(1, Math.round(height * dpr));

  if (canvas.width !== backingW || canvas.height !== backingH) {
    canvas.width = backingW;
    canvas.height = backingH;
  }
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, dpr, width, height };
}

/**
 * Resets transform to the logical HiDPI coordinate frame and clears the canvas.
 */
export function resetAndClearCanvas(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
}

/**
 * Observes a container element with ResizeObserver and invokes `onResize`
 * whenever its integer dimensions change to a non-zero size.
 */
export function observeContainerSize(
  container: HTMLElement,
  onResize: (width: number, height: number) => void,
): () => void {
  let lastW = 0;
  let lastH = 0;

  const measure = () => {
    const rect = container.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w <= 0 || h <= 0 || (w === lastW && h === lastH)) return;
    lastW = w;
    lastH = h;
    onResize(w, h);
  };

  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(container);

  return () => {
    observer.disconnect();
  };
}

/**
 * Smooth log-scaled adaptive alpha for dense Canvas line rendering:
 * - Returns `maxAlpha` (~0.45) when activeCount <= sparseThreshold (150)
 * - Returns `minAlpha` (~0.07) when activeCount >= denseThreshold (9,787)
 * - Strictly monotonic and clamped to [minAlpha, maxAlpha].
 */
export function computeAdaptiveAlpha(
  activeCount: number,
  options: AdaptiveAlphaOptions = {},
): number {
  const {
    minAlpha = 0.07,
    maxAlpha = 0.45,
    sparseThreshold = 150,
    denseThreshold = 9787,
  } = options;

  if (!Number.isFinite(activeCount) || activeCount <= sparseThreshold) {
    return maxAlpha;
  }
  if (activeCount >= denseThreshold) {
    return minAlpha;
  }

  const logSparse = Math.log(Math.max(1, sparseThreshold));
  const logDense = Math.log(Math.max(sparseThreshold + 1, denseThreshold));
  const t = (Math.log(activeCount) - logSparse) / (logDense - logSparse);
  const clampedT = Math.max(0, Math.min(1, t));
  return maxAlpha - clampedT * (maxAlpha - minAlpha);
}

/**
 * Adaptive alpha tuned for Scatterplot circles (slightly higher floor than polylines
 * so overlapping circles keep clear chromatic density at 9,787 kits).
 */
export function computeScatterAlpha(activeCount: number): number {
  return computeAdaptiveAlpha(activeCount, {
    minAlpha: 0.32,
    maxAlpha: 0.85,
    sparseThreshold: 150,
    denseThreshold: 9787,
  });
}
