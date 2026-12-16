import { useEffect, useImperativeHandle, useRef } from 'react';
import { prefersReducedMotion, smoothstep } from '../seasons/sharedBackdrop';
import type { ComposerEffectProps } from '../types';
import { type BoxRect, SpringPetalSimulation, type SpringPetalVariant } from './petalPhysics';
import { registerSpringPetalReset } from './petalSession';

export const SPRING_BAND_ABOVE_PX = 124;

let sharedSimulation = new SpringPetalSimulation();

export function resetSharedSpringSimulation() {
  sharedSimulation = new SpringPetalSimulation();
}

registerSpringPetalReset(resetSharedSpringSimulation);

let cachedSurfaceUrl: string | null | undefined;

/**
 * Generates delicate translucent sakura blossom shadows and morning dew highlights at 2x resolution.
 * Returns null in non-Canvas test environments (e.g. jsdom).
 */
export function getSpringSurfaceTextureUrl(): string | null {
  if (cachedSurfaceUrl !== undefined) return cachedSurfaceUrl;
  if (typeof document === 'undefined') {
    cachedSurfaceUrl = null;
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
    cachedSurfaceUrl = null;
    return null;
  }

  let seed = 0x5a6b7c;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  ctx.scale(2, 2);
  ctx.lineCap = 'round';

  // 1. Whisper-soft sakura branch & blossom watercolor shadows
  ctx.strokeStyle = 'rgba(184, 96, 126, 0.08)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    const sx = rand() * width;
    const sy = rand() * height;
    const ex = sx + (rand() - 0.5) * 90;
    const ey = sy + (rand() - 0.5) * 48;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo((sx + ex) * 0.5, sy - 14 + rand() * 28, ex, ey);
    ctx.stroke();
  }

  for (let i = 0; i < 42; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 3.5 + rand() * 8;
    const isMint = rand() > 0.78;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    if (isMint) {
      grad.addColorStop(0, 'rgba(122, 204, 142, 0.14)');
      grad.addColorStop(1, 'rgba(122, 204, 142, 0)');
    } else {
      grad.addColorStop(0, 'rgba(240, 152, 182, 0.16)');
      grad.addColorStop(1, 'rgba(240, 152, 182, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Tiny sunlit dewdrop glints
  for (let i = 0; i < 140; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 0.5 + rand() * 1.1;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.28 + rand() * 0.35})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  cachedSurfaceUrl = canvas.toDataURL('image/png');
  return cachedSurfaceUrl;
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

function createStagePetalSprite(variant: SpringPetalVariant): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 40;
  sprite.height = 40;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  sctx.translate(20, 20);
  if (variant === 'leaf') {
    const grad = sctx.createLinearGradient(-12, -6, 12, 8);
    grad.addColorStop(0, '#9cd97a');
    grad.addColorStop(1, '#4ca860');
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.moveTo(-11, 2);
    sctx.quadraticCurveTo(0, -9, 11, -1);
    sctx.quadraticCurveTo(0, 9, -11, 2);
    sctx.closePath();
    sctx.fill();
    sctx.strokeStyle = 'rgba(42, 118, 66, 0.42)';
    sctx.lineWidth = 1;
    sctx.stroke();
    return sprite;
  }

  const grad = sctx.createRadialGradient(-2, 2, 1, 0, 0, 14);
  if (variant === 'sakura') {
    grad.addColorStop(0, '#ffe8f0');
    grad.addColorStop(0.55, '#f29bb8');
    grad.addColorStop(1, '#d96b90');
  } else {
    grad.addColorStop(0, '#fff9fb');
    grad.addColorStop(0.65, '#ffdce7');
    grad.addColorStop(1, '#e195b0');
  }

  sctx.fillStyle = grad;
  sctx.beginPath();
  sctx.moveTo(0, 11);
  sctx.bezierCurveTo(-11, 7, -12, -7, -3.5, -11);
  sctx.quadraticCurveTo(0, -7, 3.5, -11);
  sctx.bezierCurveTo(12, -7, 11, 7, 0, 11);
  sctx.closePath();
  sctx.fill();
  sctx.strokeStyle = 'rgba(196, 98, 132, 0.34)';
  sctx.lineWidth = 1;
  sctx.stroke();
  return sprite;
}

export function SpringComposerSurfaceEffect() {
  const surfaceUrl = getSpringSurfaceTextureUrl();
  return (
    <div
      className="composer-spring-surface"
      aria-hidden="true"
      style={surfaceUrl ? { backgroundImage: `url("${surfaceUrl}")` } : undefined}
    />
  );
}

export function SpringComposerStageEffect({ ref, composerBoxRef }: ComposerEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastShakeAtRef = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      onInteraction: (kind = 'type') => {
        if (prefersReducedMotion()) return;
        const now = performance.now();
        if (kind === 'type' && now - lastShakeAtRef.current < 42) return;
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

    const sprites: Record<SpringPetalVariant, HTMLCanvasElement> = {
      sakura: createStagePetalSprite('sakura'),
      pale: createStagePetalSprite('pale'),
      leaf: createStagePetalSprite('leaf'),
    };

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
      sharedSimulation.resizeViewport(rect.width, rect.height, box?.top ?? SPRING_BAND_ABOVE_PX);
    };

    syncCanvasSize();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCanvasSize()) : null;
    observer?.observe(canvas);

    const drawPetal = (
      x: number,
      y: number,
      size: number,
      variant: SpringPetalVariant,
      angle: number,
      flipScale: number,
      alpha: number,
    ) => {
      if (alpha <= 0.015) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(1, flipScale);
      ctx.drawImage(sprites[variant], -size * 0.5, -size * 0.5, size, size);
      ctx.restore();
    };

    const renderStatic = () => {
      const box = measureRelativeBox(canvas, composerBoxRef.current);
      if (box) sharedSimulation.syncBoxWidth(box.width, true);
      ctx.clearRect(0, 0, sharedSimulation.width, sharedSimulation.height);
      if (box) {
        for (const p of sharedSimulation.perched) {
          drawPetal(
            box.left + p.localX,
            box.top - p.offsetY,
            p.size,
            p.variant,
            p.angle,
            p.flipScale,
            p.opacity,
          );
        }
      }
    };

    if (prefersReducedMotion()) {
      renderStatic();
      return () => {
        observer?.disconnect();
      };
    }

    const renderFrame = (now: number) => {
      const elapsed = now - lastTime;
      lastTime = now;
      const dtNorm = elapsed > 0 ? Math.min(2.2, elapsed / 16.6667) : 1;

      if (sharedSimulation.width <= 0 || sharedSimulation.height <= 0) {
        syncCanvasSize();
      }

      const box = measureRelativeBox(canvas, composerBoxRef.current);
      if (box && prevBoxTop !== null && prevBoxTop - box.top > 12) {
        sharedSimulation.shake(box, 'type');
      }
      prevBoxTop = box ? box.top : null;

      sharedSimulation.step(dtNorm, box);
      ctx.clearRect(0, 0, sharedSimulation.width, sharedSimulation.height);

      const bandW = sharedSimulation.width;
      const bandH = sharedSimulation.height;
      const boxTop = box ? box.top : bandH;

      // 1. Falling cherry petals with smooth localized band fade
      for (const p of sharedSimulation.petals) {
        const topFade = smoothstep(0, 26, p.y);
        const sideFade = smoothstep(0, 20, p.x) * smoothstep(0, 20, bandW - p.x);
        const bottomFade = p.y <= boxTop ? 1 : 1 - smoothstep(boxTop + 4, bandH - 6, p.y);
        const flipScale = 0.34 + 0.66 * Math.abs(Math.cos(p.flipPhase));
        drawPetal(
          p.x,
          p.y,
          p.size,
          p.variant,
          p.angle,
          flipScale,
          p.opacity * topFade * sideFade * bottomFade,
        );
      }

      // 2. Discretely perched petals resting lightly on the composer top edge
      if (box) {
        for (const p of sharedSimulation.perched) {
          drawPetal(
            box.left + p.localX,
            box.top - p.offsetY,
            p.size,
            p.variant,
            p.angle,
            p.flipScale,
            p.opacity,
          );
        }
      }

      // 3. Fluttering burst petals lifted by typing/sending
      for (const b of sharedSimulation.bursts) {
        const fade = 1 - Math.pow(b.life / b.maxLife, 1.55);
        const flipScale = 0.34 + 0.66 * Math.abs(Math.cos(b.flipPhase));
        drawPetal(b.x, b.y, b.size, b.variant, b.angle, flipScale, Math.max(0, b.opacity * fade));
      }

      // 4. Sunlit sakura & sprout pollen motes
      for (const m of sharedSimulation.motes) {
        const fade = 1 - m.life / m.maxLife;
        const alpha = Math.max(0, m.opacity * fade);
        if (alpha <= 0.02) continue;
        ctx.fillStyle =
          m.tint === 'pink' ? `rgba(232, 128, 164, ${alpha})` : `rgba(88, 186, 114, ${alpha})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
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

  return <canvas ref={canvasRef} className="chat-spring-canvas" aria-hidden="true" />;
}
