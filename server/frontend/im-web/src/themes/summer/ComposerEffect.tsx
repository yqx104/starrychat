import { useEffect, useImperativeHandle, useRef } from 'react';
import { prefersReducedMotion, smoothstep } from '../seasons/sharedBackdrop';
import type { ComposerEffectProps } from '../types';
import { type BoxRect, SummerFireflySimulation } from './fireflyPhysics';
import { registerSummerFireflyReset } from './fireflySession';

export const SUMMER_BAND_ABOVE_PX = 124;

let sharedSimulation = new SummerFireflySimulation();

export function resetSharedSummerSimulation() {
  sharedSimulation = new SummerFireflySimulation();
}

registerSummerFireflyReset(resetSharedSummerSimulation);

let cachedSurfaceUrl: string | null | undefined;

/**
 * Generates shimmering blue-hour water caustics and soft twilight mist at 2x resolution.
 * Returns null in non-Canvas test environments (e.g. jsdom).
 */
export function getSummerSurfaceTextureUrl(): string | null {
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

  let seed = 0x2468ac;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  ctx.scale(2, 2);
  ctx.lineCap = 'round';

  // 1. Delicate undulating water caustic filaments
  for (let i = 0; i < 42; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const rx = 10 + rand() * 24;
    const ry = 4 + rand() * 11;
    const rot = (rand() - 0.5) * 0.7;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.strokeStyle = `rgba(148, 228, 248, ${0.06 + rand() * 0.1})`;
    ctx.lineWidth = 0.55 + rand() * 0.55;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Subtle twilight dew & firefly micro-shimmer specks
  for (let i = 0; i < 220; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 0.35 + rand() ** 2 * 0.9;
    const warm = rand() > 0.76;
    ctx.fillStyle = warm
      ? `rgba(234, 246, 152, ${0.12 + rand() * 0.24})`
      : `rgba(164, 232, 250, ${0.12 + rand() * 0.26})`;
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

function createFireflySprite(tint: 'lime' | 'mint'): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 48;
  sprite.height = 48;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  const rgb = tint === 'lime' ? '230, 245, 152' : '156, 239, 224';
  const grad = sctx.createRadialGradient(24, 24, 0, 24, 24, 22);
  grad.addColorStop(0, 'rgba(255, 255, 242, 1)');
  grad.addColorStop(0.22, `rgba(${rgb}, 0.85)`);
  grad.addColorStop(0.55, `rgba(${rgb}, 0.28)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 48, 48);
  return sprite;
}

export function SummerComposerSurfaceEffect() {
  const surfaceUrl = getSummerSurfaceTextureUrl();
  return (
    <div
      className="composer-summer-surface"
      aria-hidden="true"
      style={surfaceUrl ? { backgroundImage: `url("${surfaceUrl}")` } : undefined}
    />
  );
}

export function SummerComposerStageEffect({ ref, composerBoxRef }: ComposerEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastDisturbAtRef = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      onInteraction: (kind = 'type') => {
        if (prefersReducedMotion()) return;
        const now = performance.now();
        if (kind === 'type' && now - lastDisturbAtRef.current < 44) return;
        lastDisturbAtRef.current = now;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const box = measureRelativeBox(canvas, composerBoxRef.current);
        if (box) {
          sharedSimulation.disturb(box, kind);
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

    const sprites = {
      lime: createFireflySprite('lime'),
      mint: createFireflySprite('mint'),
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
      sharedSimulation.resizeViewport(rect.width, rect.height, box?.top ?? SUMMER_BAND_ABOVE_PX);
    };

    syncCanvasSize();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCanvasSize()) : null;
    observer?.observe(canvas);

    if (prefersReducedMotion()) {
      ctx.clearRect(0, 0, sharedSimulation.width, sharedSimulation.height);
      for (let i = 0; i < Math.min(6, sharedSimulation.fireflies.length); i++) {
        const f = sharedSimulation.fireflies[i];
        const drawSize = f.radius * 7;
        ctx.globalAlpha = 0.65;
        ctx.drawImage(
          sprites[f.tint],
          f.x - drawSize * 0.5,
          f.y - drawSize * 0.5,
          drawSize,
          drawSize,
        );
      }
      ctx.globalAlpha = 1;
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
        sharedSimulation.disturb(box, 'type');
      }
      prevBoxTop = box ? box.top : null;

      sharedSimulation.step(dtNorm, box);
      ctx.clearRect(0, 0, sharedSimulation.width, sharedSimulation.height);

      const bandW = sharedSimulation.width;

      // 1. Soft cyan-gold send pulse wave sweeping along composer top edge
      for (const w of sharedSimulation.waves) {
        const t = w.life / w.maxLife;
        const alpha = 0.42 * (1 - t) ** 1.4;
        if (alpha <= 0.015) continue;
        const grad = ctx.createRadialGradient(w.centerX, w.y, 0, w.centerX, w.y, w.radius);
        grad.addColorStop(0, `rgba(230, 245, 152, ${alpha * 0.55})`);
        grad.addColorStop(0.65, `rgba(127, 219, 240, ${alpha})`);
        grad.addColorStop(1, 'rgba(127, 219, 240, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(w.centerX, w.y, w.radius, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Wandering, perched & scattering fireflies
      for (const f of sharedSimulation.fireflies) {
        const topFade = smoothstep(0, 20, f.y);
        const sideFade = smoothstep(0, 18, f.x) * smoothstep(0, 18, bandW - f.x);
        const scatterFade =
          f.mode === 'scatter' ? Math.max(0, 1 - f.scatterLife / f.scatterMaxLife) : 1;
        const breath = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(f.glowPhase));
        const alpha = Math.min(
          1,
          (breath + f.excitement * 0.45) * topFade * sideFade * scatterFade,
        );
        if (alpha <= 0.02) continue;

        // Perched fireflies cast a tiny gentle pool of glow on the composer rim
        if (f.mode === 'perch') {
          const halo = ctx.createRadialGradient(f.x, f.y + 1, 0, f.x, f.y + 1, 18);
          const rgb = f.tint === 'lime' ? '230, 245, 152' : '156, 239, 224';
          halo.addColorStop(0, `rgba(${rgb}, ${alpha * 0.34})`);
          halo.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y + 1, 18, 6, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        const drawSize = f.radius * (6.8 + f.excitement * 2.2);
        ctx.globalAlpha = alpha;
        ctx.drawImage(
          sprites[f.tint],
          f.x - drawSize * 0.5,
          f.y - drawSize * 0.5,
          drawSize,
          drawSize,
        );
      }
      ctx.globalAlpha = 1;

      // 3. Typing/sending sparkle wake motes
      for (const s of sharedSimulation.sparkles) {
        const fade = 1 - s.life / s.maxLife;
        const alpha = Math.max(0, s.opacity * fade);
        if (alpha <= 0.02) continue;
        ctx.fillStyle =
          s.tint === 'lime' ? `rgba(234, 246, 152, ${alpha})` : `rgba(156, 239, 224, ${alpha})`;
        ctx.beginPath();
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

  return <canvas ref={canvasRef} className="chat-summer-canvas" aria-hidden="true" />;
}
