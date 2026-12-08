import { useEffect, useImperativeHandle, useRef } from 'react';
import type { ComposerEffectProps } from '../types';
import { CORNER_INSET, MAX_PILE_HEIGHT, SnowSimulation, type BoxRect } from './snowPhysics';
import { registerWinterSnowReset } from './snowSession';

export const SNOW_BAND_ABOVE_PX = 124;

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

let sharedSimulation = new SnowSimulation();

export function resetSharedSnowSimulation() {
  sharedSimulation = new SnowSimulation();
}

registerWinterSnowReset(resetSharedSnowSimulation);

let cachedFrostUrl: string | null | undefined;

/**
 * Generates fine ice needles and powder at 2x resolution, then caches the texture.
 * Returns null in non-Canvas test environments (e.g. jsdom).
 */
export function getFrostTextureUrl(): string | null {
  if (cachedFrostUrl !== undefined) return cachedFrostUrl;
  if (typeof document === 'undefined') {
    cachedFrostUrl = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  const width = 240;
  const height = 160;
  canvas.width = width * 2;
  canvas.height = height * 2;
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

  ctx.scale(2, 2);
  ctx.lineCap = 'round';

  // Small, paired branches read as frost growing across glass rather than large snowflake icons.
  for (let i = 0; i < 190; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const angle = rand() * Math.PI * 2;
    const len = 4 + rand() ** 2 * 20;
    const alpha = 0.12 + rand() * 0.28;

    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;

    ctx.strokeStyle = `rgba(236, 246, 255, ${alpha})`;
    ctx.lineWidth = 0.25 + rand() * 0.35;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);

    const branches = 3 + Math.floor(rand() * 4);
    for (let b = 1; b <= branches; b++) {
      const t = b / (branches + 1);
      const bx = x + (x2 - x) * t;
      const by = y + (y2 - y) * t;
      for (const side of [-1, 1]) {
        const bLen = len * (1 - t) * (0.2 + rand() * 0.3);
        const bAngle = angle + side * (Math.PI / 3);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(bAngle) * bLen, by + Math.sin(bAngle) * bLen);
      }
    }
    ctx.stroke();
  }

  // 2. Fine powdery frost micro-crystals
  for (let i = 0; i < 4200; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 0.2 + rand() ** 2 * 0.65;
    const patch = 0.55 + 0.45 * Math.sin(x * 0.065 + Math.cos(y * 0.08) * 2) ** 2;
    const alpha = (0.1 + rand() * 0.38) * patch;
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

export function WinterComposerSurfaceEffect() {
  const frostTextureUrl = getFrostTextureUrl();
  return (
    <div
      className="composer-frost"
      aria-hidden="true"
      style={frostTextureUrl ? { backgroundImage: `url("${frostTextureUrl}")` } : undefined}
    />
  );
}

export function WinterComposerStageEffect({ ref, composerBoxRef }: ComposerEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastShakeAtRef = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      onInteraction: (kind = 'type') => {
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

    // A cached soft-edged sprite avoids hard white discs without adding a glowing halo.
    const flakeSprite = document.createElement('canvas');
    flakeSprite.width = 32;
    flakeSprite.height = 32;
    const spriteCtx = flakeSprite.getContext('2d');
    if (!spriteCtx) return;
    const softness = spriteCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
    softness.addColorStop(0, 'rgba(248, 251, 255, 1)');
    softness.addColorStop(0.5, 'rgba(248, 251, 255, 0.96)');
    softness.addColorStop(0.8, 'rgba(248, 251, 255, 0.7)');
    softness.addColorStop(1, 'rgba(248, 251, 255, 0)');
    spriteCtx.fillStyle = softness;
    spriteCtx.fillRect(0, 0, 32, 32);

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
      const box = measureRelativeBox(canvas, composerBoxRef.current);
      sharedSimulation.resizeViewport(rect.width, rect.height, box?.top ?? SNOW_BAND_ABOVE_PX);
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

      const baseY = box.top - 0.4;
      const startX = box.left + CORNER_INSET;
      const endX = box.left + len - 1 - CORNER_INSET;

      context.save();
      const grad = context.createLinearGradient(0, box.top - MAX_PILE_HEIGHT, 0, baseY + 1);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.68, '#f1f6fd');
      grad.addColorStop(1, '#d7e2f1');

      context.fillStyle = grad;
      context.shadowColor = 'rgba(214, 234, 255, 0.18)';
      context.shadowBlur = 0.8;

      context.beginPath();
      context.moveTo(startX, baseY);

      let prevX = startX;
      let prevY = baseY - pile[CORNER_INSET];
      context.lineTo(prevX, prevY);

      const step = 1;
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
        const topFade = smoothstep(0, 24, f.y);
        const sideFade = smoothstep(0, 18, f.x) * smoothstep(0, 18, bandW - f.x);
        const bottomFade = f.y <= boxTop ? 1 : 1 - smoothstep(boxTop + 4, bandH - 6, f.y);
        const alpha = f.opacity * topFade * sideFade * bottomFade;
        if (alpha <= 0.015) continue;

        ctx.globalAlpha = alpha;
        ctx.drawImage(flakeSprite, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
      ctx.globalAlpha = 1;

      // 2. Accumulated snowbank on top of the composer
      if (box) {
        drawSnowPile(ctx, box);
      }

      // 3. Bouncing splash snowflakes knocked loose by typing
      for (const s of sharedSimulation.splashes) {
        const fade = 1 - Math.pow(s.life / s.maxLife, 1.65);
        const alpha = Math.max(0, s.opacity * fade);
        if (alpha <= 0.02) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(flakeSprite, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
      }
      ctx.globalAlpha = 1;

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
