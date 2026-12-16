export const SCENIC_ASSET_WIDTH = 1416;
export const SCENIC_ASSET_HEIGHT = 560;
export const SCENIC_MIN_DRAW_WIDTH = 1040;
export const SCENIC_MAX_VIEWPORT_HEIGHT_RATIO = 0.56;

export interface ScenicRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Replaceable backdrop asset contract for seasonal oil paintings.
 *
 * When Codex delivers a final 1416x560 RGBA WebP painting, import it in the
 * theme's `backdropAsset.ts`, assign `imageUrl`, set `isPlaceholder: false`,
 * and (optionally) replace `groundContour` with the 33 normalized contour
 * samples extracted from the final artwork.
 */
export interface SeasonalBackdropAsset {
  /** Final painting URL (e.g. Vite static `.webp` import), or `null` while using placeholder. */
  imageUrl: string | null;
  /** Expected relative asset filename inside the theme directory. */
  expectedAssetFile: string;
  /** Normalized top contour of the interactive ground/water across x = 0..1 (33 samples). */
  groundContour: readonly number[];
  /** Normalized horizontal range [uMin, uMax] of the warm cabin window / sunlit focal area. */
  warmFocalRange: readonly [number, number];
  /** True while rendering the temporary painterly SVG placeholder instead of final `.webp`. */
  isPlaceholder: boolean;
}

export function computeScenicRect(viewportW: number, viewportH: number): ScenicRect {
  const width = Math.max(viewportW, SCENIC_MIN_DRAW_WIDTH);
  const naturalH = width * (SCENIC_ASSET_HEIGHT / SCENIC_ASSET_WIDTH);
  const height = Math.min(naturalH, Math.max(240, viewportH * SCENIC_MAX_VIEWPORT_HEIGHT_RATIO));
  return {
    left: 0,
    top: viewportH - height,
    width,
    height,
  };
}

export function getContourTopY(
  contour: readonly number[],
  clientX: number,
  viewportW: number,
  viewportH: number,
): number {
  const rect = computeScenicRect(viewportW, viewportH);
  const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const scaled = u * (contour.length - 1);
  const idx = Math.min(contour.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const v = contour[idx] * (1 - frac) + contour[idx + 1] * frac;
  return rect.top + v * rect.height;
}

export function isPointOnScenicContour(
  contour: readonly number[],
  clientX: number,
  clientY: number,
  viewportW: number,
  viewportH: number,
): boolean {
  if (viewportW <= 0 || viewportH <= 0) return false;
  if (clientX < 0 || clientX > viewportW || clientY < 0 || clientY > viewportH) return false;
  return clientY >= getContourTopY(contour, clientX, viewportW, viewportH);
}

export function isInWarmFocalRange(
  warmFocalRange: readonly [number, number],
  clientX: number,
  viewportW: number,
  viewportH: number,
): boolean {
  const rect = computeScenicRect(viewportW, viewportH);
  const u = (clientX - rect.left) / rect.width;
  return u >= warmFocalRange[0] && u <= warmFocalRange[1];
}

const INTERACTIVE_OR_CONTENT_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'label',
  'summary',
  '[role="button"]',
  '[role="radio"]',
  '[role="option"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '.composer',
  '.message-bubble',
  '.message-actions',
  '.conversation-row',
  '.contact-entry',
  '.rail-item',
  '.directory-header',
  '.directory-filter',
  '.chat-header',
  '.chat-search-bar',
  '.detail-panel',
  '.notice',
  '.jump-to-latest',
  '.history-control',
  '.settings-screen',
  '.auth-screen',
  '.connection-screen',
  '.modal-backdrop',
].join(', ');

export function shouldTriggerScenicBackdropClick(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (!target.closest('.workspace-layout')) return false;
  if (target.closest(INTERACTIVE_OR_CONTENT_SELECTOR)) return false;
  return true;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
