import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from 'react';
import { CORNER_INSET, MAX_PILE_HEIGHT, SnowSimulation, type BoxRect } from './snowPhysics';

export interface SnowOverlayHandle {
  shake: (kind?: 'type' | 'send') => void;
}

export const SNOW_BAND_ABOVE_PX = 124;

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const SNOW_STORAGE_KEY = 'starrychat.snow_enabled';

export function readSnowPreference(): boolean {
  try {
    const saved = window.localStorage.getItem(SNOW_STORAGE_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return true;
}

export function writeSnowPreference(enabled: boolean) {
  try {
    window.localStorage.setItem(SNOW_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage access errors.
  }
}

let sharedSimulation = new SnowSimulation();

export function resetSharedSnowSimulation() {
  sharedSimulation = new SnowSimulation();
}

let cachedFrostUrl: string | null | undefined;

/**
 * Generates a tileable dendritic ice-crystal frost texture once and caches it.
 * Returns null in non-Canvas test environments (e.g. jsdom).
 */
export function getFrostTextureUrl(): string | null {
  if (cachedFrostUrl !== undefined) return cachedFrostUrl;
  if (typeof document === 'undefined') {
    cachedFrostUrl = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 160;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) {
    cachedFrostUrl = null;
    return null;
  }

  // Deterministic PRNG so the frost crystal pattern always looks balanced and delicate.
  let seed = 0x51f15e;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = 'round';

  // 1. Fine dendritic frost needles with 60-degree crystal branches
  for (let i = 0; i < 85; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const angle = rand() * Math.PI * 2;
    const len = 7 + rand() * 19;
    const alpha = 0.08 + rand() * 0.22;

    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;

    ctx.strokeStyle = `rgba(236, 246, 255, ${alpha})`;
    ctx.lineWidth = 0.45 + rand() * 0.55;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);

    const branches = 1 + Math.floor(rand() * 3);
    for (let b = 0; b < branches; b++) {
      const t = 0.3 + rand() * 0.55;
      const bx = x + (x2 - x) * t;
      const by = y + (y2 - y) * t;
      const bLen = len * (0.28 + rand() * 0.28);
      const side = rand() > 0.5 ? 1 : -1;
      const bAngle = angle + side * (Math.PI / 3);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(bAngle) * bLen, by + Math.sin(bAngle) * bLen);
    }
    ctx.stroke();
  }

  // 2. Fine powdery frost micro-crystals
  for (let i = 0; i < 260; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const r = 0.35 + rand() * 0.95;
    const alpha = 0.06 + rand() * 0.24;
    ctx.fillStyle = `rgba(244, 250, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  cachedFrostUrl = canvas.toDataURL('image/png');
  return cachedFrostUrl;
}

function measureRelativeBox(canvas: HTMLCanvasElement, target: HTMLElement | null): BoxRect | null {
  if (!target) return null;
  const cRect = canvas.getBoundingClientRect();
  const tRect = target.getBoundingClientRect();
  if (cRect.width <= 0 || cRect.height <= 0 || tRect.width <= 0 || tRect.height <= 0) {
    return null;
  }
  return {
    left: tRect.left - cRect.left,
    top: tRect.top - cRect.top,
    width: tRect.width,
    height: tRect.height,
  };
}

export function SnowOverlay({
  ref,
  composerBoxRef,
}: {
  ref?: Ref<SnowOverlayHandle>;
  composerBoxRef: RefObject<HTMLDivElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastShakeAtRef = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      shake: (kind = 'type') => {
        const now = performance.now();
        if (kind === 'type' && now - lastShakeAtRef.current < 38) return;
        lastShakeAtRef.current = now;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const box = measureRelativeBox(canvas, composerBoxRef.current);
        if (box) {
          sharedSimulation.syncBoxWidth(box.width, true);
          sharedSimulation.shake(box, kind);
        }
      },
    }),
    [composerBoxRef],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let prevBoxTop: number | null = null;

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const pixelW = Math.round(rect.width * dpr);
      const pixelH = Math.round(rect.height * dpr);
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sharedSimulation.resizeViewport(rect.width, rect.height);
    };

    syncCanvasSize();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCanvasSize()) : null;
    observer?.observe(canvas);

    const drawSnowPile = (context: CanvasRenderingContext2D, box: BoxRect) => {
      const pile = sharedSimulation.pile;
      const len = pile.length;
      if (len <= CORNER_INSET * 2 + 8) return;

      let hasSnow = false;
      for (let i = CORNER_INSET; i < len - CORNER_INSET; i += 3) {
        if (pile[i] > 0.12) {
          hasSnow = true;
          break;
        }
      }
      if (!hasSnow) return;

      const baseY = box.top + 1.1;
      const startX = box.left + CORNER_INSET;
      const endX = box.left + len - 1 - CORNER_INSET;

      context.save();
      const grad = context.createLinearGradient(0, box.top - MAX_PILE_HEIGHT, 0, baseY + 1);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.68, '#f1f6fd');
      grad.addColorStop(1, '#d7e2f1');

      context.fillStyle = grad;
      context.shadowColor = 'rgba(214, 234, 255, 0.28)';
      context.shadowBlur = 5;

      context.beginPath();
      context.moveTo(startX, baseY);

      let prevX = startX;
      let prevY = baseY - pile[CORNER_INSET];
      context.lineTo(prevX, prevY);

      const step = 2;
      for (let i = CORNER_INSET + step; i < len - CORNER_INSET; i += step) {
        const currX = box.left + i;
        const currY = baseY - pile[i];
        const midX = (prevX + currX) * 0.5;
        const midY = (prevY + currY) * 0.5;
        context.quadraticCurveTo(prevX, prevY, midX, midY);
        prevX = currX;
        prevY = currY;
      }

      context.lineTo(endX, baseY);
      context.closePath();
      context.fill();
      context.restore();
    };

    const renderFrame = (now: number) => {
      const elapsed = now - lastTime;
      lastTime = now;
      const dtNorm = elapsed > 0 ? Math.min(2.2, elapsed / 16.6667) : 1;

      if (sharedSimulation.width <= 0 || sharedSimulation.height <= 0) {
        syncCanvasSize();
      }

      const box = measureRelativeBox(canvas, composerBoxRef.current);

      // If the composer box suddenly jumps upward (e.g. multi-line expand or quote added), give snow a gentle hop.
      if (box && prevBoxTop !== null && prevBoxTop - box.top > 12) {
        sharedSimulation.shake(box, 'type');
      }
      prevBoxTop = box ? box.top : null;

      sharedSimulation.step(dtNorm, box);

      ctx.clearRect(0, 0, sharedSimulation.width, sharedSimulation.height);

      // 1. Falling snowflakes (softly faded at top/sides/bottom of the localized band)
      const bandW = sharedSimulation.width;
      const bandH = sharedSimulation.height;
      const boxTop = box ? box.top : bandH;

      for (const f of sharedSimulation.flakes) {
        const topFade = smoothstep(0, 34, f.y);
        const sideFade = smoothstep(0, 18, f.x) * smoothstep(0, 18, bandW - f.x);
        const bottomFade = f.y <= boxTop ? 1 : 1 - smoothstep(boxTop + 4, bandH - 6, f.y);
        const alpha = f.opacity * topFade * sideFade * bottomFade;
        if (alpha <= 0.015) continue;

        ctx.beginPath();
        ctx.fillStyle = `rgba(248, 251, 255, ${alpha})`;
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Accumulated snowbank on top of the composer
      if (box) {
        drawSnowPile(ctx, box);
      }

      // 3. Bouncing splash snowflakes knocked loose by typing
      for (const s of sharedSimulation.splashes) {
        const fade = 1 - Math.pow(s.life / s.maxLife, 1.65);
        const alpha = Math.max(0, s.opacity * fade);
        if (alpha <= 0.02) continue;
        ctx.beginPath();
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [composerBoxRef]);

  return <canvas ref={canvasRef} className="chat-snow-canvas" aria-hidden="true" />;
}
