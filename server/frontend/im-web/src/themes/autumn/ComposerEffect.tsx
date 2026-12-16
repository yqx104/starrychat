import { useEffect, useImperativeHandle, useRef } from 'react';
import { prefersReducedMotion, smoothstep } from '../seasons/sharedBackdrop';
import type { ComposerEffectProps } from '../types';
import { type AutumnLeafKind, AutumnLeafSimulation, type BoxRect } from './leafPhysics';
import { registerAutumnLeafReset } from './leafSession';

export const AUTUMN_BAND_ABOVE_PX = 124;

let sharedSimulation = new AutumnLeafSimulation();

export function resetSharedAutumnSimulation() {
  sharedSimulation = new AutumnLeafSimulation();
}

registerAutumnLeafReset(resetSharedAutumnSimulation);

let cachedSurfaceUrl: string | null | undefined;

/**
 * Generates ultra-fine golden leaf-vein filigree and warm sunset dusk mist at 2x resolution.
 * Returns null in non-Canvas test environments (e.g. jsdom).
 */
export function getAutumnSurfaceTextureUrl(): string | null {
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

  let seed = 0xa77011;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  ctx.scale(2, 2);
  ctx.lineCap = 'round';

  // 1. Delicate golden leaf-vein filigree
  for (let i = 0; i < 64; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const angle = rand() * Math.PI * 2;
    const len = 8 + rand() ** 1.6 * 26;
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;

    ctx.strokeStyle = `rgba(242, 192, 118, ${0.08 + rand() * 0.14})`;
    ctx.lineWidth = 0.35 + rand() * 0.35;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);

    const veins = 3 + Math.floor(rand() * 3);
    for (let v = 1; v <= veins; v++) {
      const t = v / (veins + 1);
      const vx = x + (x2 - x) * t;
      const vy = y + (y2 - y) * t;
      for (const side of [-1, 1]) {
        const vLen = len * (1 - t) * (0.24 + rand() * 0.24);
        const vAngle = angle + side * 0.65;
        ctx.moveTo(vx, vy);
        ctx.lineTo(vx + Math.cos(vAngle) * vLen, vy + Math.sin(vAngle) * vLen);
      }
    }
    ctx.stroke();
  }

  // 2. Warm amber dusk grain motes
  for (let i = 0; i < 240; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 0.35 + rand() ** 2 * 0.9;
    ctx.fillStyle = `rgba(246, 202, 134, ${0.1 + rand() * 0.22})`;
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

function createStageLeafSprite(kind: AutumnLeafKind): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 44;
  sprite.height = 44;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  sctx.translate(22, 22);
  sctx.lineCap = 'round';
  sctx.lineJoin = 'round';

  if (kind === 'ginkgo-gold') {
    const grad = sctx.createRadialGradient(0, 7, 1, 0, -2, 16);
    grad.addColorStop(0, '#f7d886');
    grad.addColorStop(0.65, '#e2a642');
    grad.addColorStop(1, '#b67420');
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.moveTo(0, 12);
    sctx.lineTo(0, 5);
    sctx.bezierCurveTo(-13, 2, -14, -10, -2.5, -11);
    sctx.quadraticCurveTo(0, -7, 2.5, -11);
    sctx.bezierCurveTo(14, -10, 13, 2, 0, 5);
    sctx.closePath();
    sctx.fill();
    return sprite;
  }

  const grad = sctx.createRadialGradient(0, 2, 1, 0, 0, 15);
  if (kind === 'maple-crimson') {
    grad.addColorStop(0, '#ee7c52');
    grad.addColorStop(0.6, '#cf4d2e');
    grad.addColorStop(1, '#8c2a18');
  } else {
    grad.addColorStop(0, '#f5ba64');
    grad.addColorStop(0.65, '#dc7b34');
    grad.addColorStop(1, '#9c481c');
  }

  sctx.fillStyle = grad;
  sctx.beginPath();
  sctx.moveTo(0, 12);
  sctx.lineTo(-1.8, 6);
  sctx.lineTo(-10.5, 7);
  sctx.lineTo(-7, 1.8);
  sctx.lineTo(-14, -2.5);
  sctx.lineTo(-6, -4.5);
  sctx.lineTo(-8, -10.5);
  sctx.lineTo(-2.5, -7.8);
  sctx.lineTo(0, -14);
  sctx.lineTo(2.5, -7.8);
  sctx.lineTo(8, -10.5);
  sctx.lineTo(6, -4.5);
  sctx.lineTo(14, -2.5);
  sctx.lineTo(7, 1.8);
  sctx.lineTo(10.5, 7);
  sctx.lineTo(1.8, 6);
  sctx.closePath();
  sctx.fill();
  return sprite;
}

export function AutumnComposerSurfaceEffect() {
  const surfaceUrl = getAutumnSurfaceTextureUrl();
  return (
    <div
      className="composer-autumn-surface"
      aria-hidden="true"
      style={surfaceUrl ? { backgroundImage: `url("${surfaceUrl}")` } : undefined}
    />
  );
}

export function AutumnComposerStageEffect({ ref, composerBoxRef }: ComposerEffectProps) {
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

    const sprites: Record<AutumnLeafKind, HTMLCanvasElement> = {
      'maple-crimson': createStageLeafSprite('maple-crimson'),
      'maple-amber': createStageLeafSprite('maple-amber'),
      'ginkgo-gold': createStageLeafSprite('ginkgo-gold'),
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
      sharedSimulation.resizeViewport(rect.width, rect.height, box?.top ?? AUTUMN_BAND_ABOVE_PX);
    };

    syncCanvasSize();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCanvasSize()) : null;
    observer?.observe(canvas);

    const drawLeaf = (
      x: number,
      y: number,
      size: number,
      kind: AutumnLeafKind,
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
      ctx.drawImage(sprites[kind], -size * 0.5, -size * 0.5, size, size);
      ctx.restore();
    };

    if (prefersReducedMotion()) {
      const box = measureRelativeBox(canvas, composerBoxRef.current);
      if (box) sharedSimulation.syncBoxWidth(box.width, true);
      ctx.clearRect(0, 0, sharedSimulation.width, sharedSimulation.height);
      if (box) {
        for (const r of sharedSimulation.resting) {
          drawLeaf(
            box.left + r.localX,
            box.top - r.offsetY,
            r.size,
            r.kind,
            r.angle,
            0.88,
            r.opacity,
          );
        }
      }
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

      // 1. Pendulum-swaying falling autumn leaves
      for (const leaf of sharedSimulation.leaves) {
        const topFade = smoothstep(0, 26, leaf.y);
        const sideFade = smoothstep(0, 20, leaf.x) * smoothstep(0, 20, bandW - leaf.x);
        const bottomFade = leaf.y <= boxTop ? 1 : 1 - smoothstep(boxTop + 4, bandH - 6, leaf.y);
        const tilt = Math.sin(leaf.swayPhase) * leaf.tiltAmp;
        const flipScale = 0.42 + 0.58 * Math.abs(Math.cos(leaf.flipPhase));
        drawLeaf(
          leaf.x,
          leaf.y,
          leaf.size,
          leaf.kind,
          tilt,
          flipScale,
          leaf.opacity * topFade * sideFade * bottomFade,
        );
      }

      // 2. Lightly accumulated leaves resting along the composer rim
      if (box) {
        for (const r of sharedSimulation.resting) {
          drawLeaf(
            box.left + r.localX,
            box.top - r.offsetY - r.rustleOffset,
            r.size,
            r.kind,
            r.angle + r.rustleAngle,
            0.86,
            r.opacity,
          );
        }
      }

      // 3. Swept tumbling leaves launched by typing or send cross-breeze
      for (const s of sharedSimulation.swept) {
        const fade = 1 - Math.pow(s.life / s.maxLife, 1.55);
        const flipScale = 0.4 + 0.6 * Math.abs(Math.cos(s.flipPhase));
        drawLeaf(s.x, s.y, s.size, s.kind, s.angle, flipScale, Math.max(0, s.opacity * fade));
      }

      // 4. Warm golden autumn dust motes
      for (const d of sharedSimulation.dust) {
        const fade = 1 - d.life / d.maxLife;
        const alpha = Math.max(0, d.opacity * fade);
        if (alpha <= 0.02) continue;
        ctx.fillStyle = `rgba(244, 198, 118, ${alpha})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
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

  return <canvas ref={canvasRef} className="chat-autumn-canvas" aria-hidden="true" />;
}
