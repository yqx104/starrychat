import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../seasons/sharedBackdrop';
import snowfieldCabinUrl from './snowfield-cabin.webp';

const ASSET_WIDTH = 1416;
const ASSET_HEIGHT = 560;
const MIN_DRAW_WIDTH = 1040;
const MAX_VIEWPORT_HEIGHT_RATIO = 0.56;

/**
 * Normalized top contour of the snowfield ground across x = 0..1 (33 samples)
 * extracted directly from `snowfield-cabin.webp`.
 */
export const SNOW_GROUND_CONTOUR: readonly number[] = [
  0.543, 0.536, 0.5, 0.523, 0.412, 0.411, 0.414, 0.464, 0.452, 0.421, 0.443, 0.473, 0.514, 0.532,
  0.527, 0.532, 0.537, 0.489, 0.475, 0.498, 0.502, 0.564, 0.504, 0.536, 0.534, 0.523, 0.418, 0.473,
  0.505, 0.486, 0.48, 0.512, 0.489,
];

export interface SnowfieldRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function computeSnowfieldRect(viewportW: number, viewportH: number): SnowfieldRect {
  const width = Math.max(viewportW, MIN_DRAW_WIDTH);
  const naturalH = width * (ASSET_HEIGHT / ASSET_WIDTH);
  const height = Math.min(naturalH, Math.max(240, viewportH * MAX_VIEWPORT_HEIGHT_RATIO));
  return {
    left: 0,
    top: viewportH - height,
    width,
    height,
  };
}

export function getSnowGroundTopY(clientX: number, viewportW: number, viewportH: number): number {
  const rect = computeSnowfieldRect(viewportW, viewportH);
  const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const scaled = u * (SNOW_GROUND_CONTOUR.length - 1);
  const idx = Math.min(SNOW_GROUND_CONTOUR.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const v = SNOW_GROUND_CONTOUR[idx] * (1 - frac) + SNOW_GROUND_CONTOUR[idx + 1] * frac;
  return rect.top + v * rect.height;
}

export function isPointOnSnowfield(
  clientX: number,
  clientY: number,
  viewportW: number,
  viewportH: number,
): boolean {
  if (viewportW <= 0 || viewportH <= 0) return false;
  if (clientX < 0 || clientX > viewportW || clientY < 0 || clientY > viewportH) return false;
  return clientY >= getSnowGroundTopY(clientX, viewportW, viewportH);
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

export function shouldTriggerSnowfieldClick(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  // Only trigger inside the active workspace shell
  if (!target.closest('.workspace-layout')) return false;
  if (target.closest(INTERACTIVE_OR_CONTENT_SELECTOR)) return false;
  return true;
}

export interface GroundSnowBurstFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  kind: 'powder' | 'crystal';
  warm: boolean;
  angle: number;
  spin: number;
  flutterPhase: number;
  flutterSpeed: number;
  opacity: number;
  life: number;
  maxLife: number;
  restY: number;
}

export interface GroundSnowPuff {
  x: number;
  y: number;
  rx: number;
  ry: number;
  maxRx: number;
  opacity: number;
  life: number;
  maxLife: number;
}

export class SnowGroundBurstSimulation {
  flakes: GroundSnowBurstFlake[] = [];
  puffs: GroundSnowPuff[] = [];
  private readonly rand: () => number;

  constructor(rng: () => number = Math.random) {
    this.rand = rng;
  }

  get isActive(): boolean {
    return this.flakes.length > 0 || this.puffs.length > 0;
  }

  spawnBurst(x: number, y: number, viewportW: number, viewportH: number) {
    const rect = computeSnowfieldRect(viewportW, viewportH);
    const u = (x - rect.left) / rect.width;
    // Near the cozy cabin's warm window reflection on the snow slope
    const nearWarmWindow = u >= 0.2 && u <= 0.34;

    this.puffs.push({
      x,
      y: y + 1,
      rx: 6,
      ry: 2.2,
      maxRx: 26 + this.rand() * 10,
      opacity: 0.34,
      life: 0,
      maxLife: 24,
    });

    const count = 20 + Math.floor(this.rand() * 8);
    for (let i = 0; i < count; i++) {
      const isCrystal = i % 3 === 0 || this.rand() < 0.36;
      // Upward fan angle (-PI * 0.86 to -PI * 0.14)
      const spreadAngle = -Math.PI * (0.15 + this.rand() * 0.7);
      const speed = 2.2 + this.rand() * 3.9;
      const vx = Math.cos(spreadAngle) * speed * (0.7 + this.rand() * 0.55);
      const vy = Math.sin(spreadAngle) * speed - 0.85;

      this.flakes.push({
        x: x + (this.rand() - 0.5) * 14,
        y: y + (this.rand() - 0.5) * 4,
        vx,
        vy,
        size: isCrystal ? 5.2 + this.rand() * 4.8 : 2.2 + this.rand() * 3.0,
        kind: isCrystal ? 'crystal' : 'powder',
        warm: nearWarmWindow && this.rand() < 0.32,
        angle: this.rand() * Math.PI * 2,
        spin: (this.rand() - 0.5) * 0.08,
        flutterPhase: this.rand() * Math.PI * 2,
        flutterSpeed: 0.07 + this.rand() * 0.06,
        opacity: isCrystal ? 0.78 + this.rand() * 0.22 : 0.65 + this.rand() * 0.32,
        life: 0,
        maxLife: 62 + this.rand() * 44,
        restY: Math.min(viewportH - 2, y + 4 + this.rand() * 14),
      });
    }

    if (this.flakes.length > 360) {
      this.flakes.splice(0, this.flakes.length - 360);
    }
    if (this.puffs.length > 24) {
      this.puffs.splice(0, this.puffs.length - 24);
    }
  }

  step(dt: number) {
    if (dt <= 0) return;

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.puffs.splice(i, 1);
        continue;
      }
      const progress = p.life / p.maxLife;
      p.rx = 6 + (p.maxRx - 6) * (1 - (1 - progress) ** 2.2);
      p.ry = p.rx * 0.32;
    }

    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        this.flakes.splice(i, 1);
        continue;
      }

      // Rising phase decelerates under gravity; falling phase glides softly like real snowflakes
      if (f.vy < 0) {
        f.vy += 0.145 * dt;
        f.vx *= Math.pow(0.968, dt);
      } else {
        f.vy = Math.min(1.28, f.vy + 0.055 * dt);
        f.vx *= Math.pow(0.94, dt);
      }

      f.flutterPhase += f.flutterSpeed * dt;
      const flutter = f.vy > -0.4 ? Math.sin(f.flutterPhase) * 0.36 : 0;

      f.x += (f.vx + flutter) * dt;
      f.y += f.vy * dt;
      f.angle += f.spin * dt;

      // Once descending back onto the snow slope, settle gently
      if (f.vy > 0 && f.y >= f.restY) {
        f.y = f.restY;
        f.vy = 0;
        f.vx *= 0.7;
        f.spin *= 0.8;
        f.life += 1.6 * dt;
      }
    }
  }
}

function createPowderSprite(warm: boolean): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 32;
  sprite.height = 32;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;
  const rgb = warm ? '255, 241, 214' : '244, 250, 255';
  const grad = sctx.createRadialGradient(16, 16, 0, 16, 16, 15);
  grad.addColorStop(0, `rgba(${rgb}, 1)`);
  grad.addColorStop(0.5, `rgba(${rgb}, 0.92)`);
  grad.addColorStop(0.82, `rgba(${rgb}, 0.45)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 32, 32);
  return sprite;
}

function createCrystalSnowflakeSprite(warm: boolean): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 48;
  sprite.height = 48;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  const rgb = warm ? '255, 242, 218' : '242, 249, 255';
  sctx.translate(24, 24);
  sctx.lineCap = 'round';

  // Soft center glow
  const glow = sctx.createRadialGradient(0, 0, 0, 0, 0, 18);
  glow.addColorStop(0, `rgba(${rgb}, 0.45)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  sctx.fillStyle = glow;
  sctx.beginPath();
  sctx.arc(0, 0, 18, 0, Math.PI * 2);
  sctx.fill();

  sctx.strokeStyle = `rgba(${rgb}, 0.96)`;
  sctx.lineWidth = 2.1;

  for (let arm = 0; arm < 6; arm++) {
    sctx.save();
    sctx.rotate((arm * Math.PI) / 3);
    sctx.beginPath();
    sctx.moveTo(0, 0);
    sctx.lineTo(0, -16);
    // Two delicate dendritic side branches
    sctx.moveTo(0, -7.5);
    sctx.lineTo(-4.2, -11.2);
    sctx.moveTo(0, -7.5);
    sctx.lineTo(4.2, -11.2);
    sctx.moveTo(0, -12);
    sctx.lineTo(-2.8, -14.6);
    sctx.moveTo(0, -12);
    sctx.lineTo(2.8, -14.6);
    sctx.stroke();
    sctx.restore();
  }
  return sprite;
}

export function WinterBackdropEffect() {
  const artRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const art = artRef.current;
    if (!canvas || !art) return;

    const syncArtLayout = () => {
      const rect = computeSnowfieldRect(window.innerWidth, window.innerHeight);
      art.style.width = `${rect.width}px`;
      art.style.height = `${rect.height}px`;
    };
    syncArtLayout();

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }

    const sim = new SnowGroundBurstSimulation();
    const coolPowder = ctx ? createPowderSprite(false) : null;
    const warmPowder = ctx ? createPowderSprite(true) : null;
    const coolCrystal = ctx ? createCrystalSnowflakeSprite(false) : null;
    const warmCrystal = ctx ? createCrystalSnowflakeSprite(true) : null;

    let rafId = 0;
    let lastTime = 0;

    const syncCanvasSize = () => {
      syncArtLayout();
      if (!ctx) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw <= 0 || vh <= 0) return;
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const pw = Math.round(vw * dpr);
      const ph = Math.round(vh * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncCanvasSize();

    const renderFrame = (now: number) => {
      rafId = 0;
      if (!ctx) return;
      const elapsed = lastTime > 0 ? now - lastTime : 16.6667;
      lastTime = now;
      const dt = elapsed > 0 ? Math.min(2.2, elapsed / 16.6667) : 1;

      sim.step(dt);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      // 1. Soft expanding snow puff ripples on the ground
      for (const p of sim.puffs) {
        const t = p.life / p.maxLife;
        const alpha = p.opacity * (1 - t) ** 1.6;
        if (alpha <= 0.01) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(1, p.ry / Math.max(1, p.rx));
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.rx);
        grad.addColorStop(0, `rgba(232, 243, 255, ${alpha})`);
        grad.addColorStop(0.6, `rgba(214, 232, 252, ${alpha * 0.45})`);
        grad.addColorStop(1, 'rgba(214, 232, 252, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 2. Bouncing & fluttering snowflakes
      for (const f of sim.flakes) {
        const progress = f.life / f.maxLife;
        const fadeOut = progress < 0.65 ? 1 : 1 - (progress - 0.65) / 0.35;
        const alpha = Math.max(0, f.opacity * fadeOut);
        if (alpha <= 0.015) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(f.x, f.y);
        if (f.kind === 'crystal') {
          ctx.rotate(f.angle);
          const sprite = f.warm ? warmCrystal : coolCrystal;
          if (sprite) {
            ctx.drawImage(sprite, -f.size * 0.5, -f.size * 0.5, f.size, f.size);
          }
        } else {
          const sprite = f.warm ? warmPowder : coolPowder;
          if (sprite) {
            ctx.drawImage(sprite, -f.size * 0.5, -f.size * 0.5, f.size, f.size);
          }
        }
        ctx.restore();
      }

      if (sim.isActive) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        lastTime = 0;
      }
    };

    const startLoopIfNeeded = () => {
      if (!ctx || rafId !== 0) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (event.button !== 0 || prefersReducedMotion()) return;
      if (!shouldTriggerSnowfieldClick(event.target)) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!isPointOnSnowfield(event.clientX, event.clientY, vw, vh)) return;

      sim.spawnBurst(event.clientX, event.clientY, vw, vh);
      startLoopIfNeeded();
    };

    window.addEventListener('resize', syncCanvasSize);
    window.addEventListener('mousedown', handlePointerDown);

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncCanvasSize);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, []);

  return (
    <div className="winter-backdrop" aria-hidden="true">
      <div
        ref={artRef}
        className="winter-backdrop-art"
        style={{ backgroundImage: `url("${snowfieldCabinUrl}")` }}
      />
      <canvas ref={canvasRef} className="winter-backdrop-fx" />
    </div>
  );
}
