import { useEffect, useRef } from 'react';
import {
  computeScenicRect,
  getContourTopY,
  isInWarmFocalRange,
  isPointOnScenicContour,
  prefersReducedMotion,
  shouldTriggerScenicBackdropClick,
} from '../seasons/sharedBackdrop';
import { AUTUMN_BACKDROP_ASSET, AUTUMN_SLOPE_CONTOUR } from './backdropAsset';
import type { AutumnLeafKind } from './leafPhysics';

export function getAutumnSlopeTopY(clientX: number, viewportW: number, viewportH: number): number {
  return getContourTopY(AUTUMN_BACKDROP_ASSET.groundContour, clientX, viewportW, viewportH);
}

export function isPointOnAutumnSlope(
  clientX: number,
  clientY: number,
  viewportW: number,
  viewportH: number,
): boolean {
  return isPointOnScenicContour(
    AUTUMN_BACKDROP_ASSET.groundContour,
    clientX,
    clientY,
    viewportW,
    viewportH,
  );
}

export function shouldTriggerAutumnSlopeClick(target: EventTarget | null): boolean {
  return shouldTriggerScenicBackdropClick(target);
}

export interface GroundAutumnLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  kind: AutumnLeafKind;
  warm: boolean;
  angle: number;
  spin: number;
  flipPhase: number;
  flipSpeed: number;
  swayPhase: number;
  swaySpeed: number;
  opacity: number;
  life: number;
  maxLife: number;
  restY: number;
}

export interface GroundAutumnPuff {
  x: number;
  y: number;
  rx: number;
  ry: number;
  maxRx: number;
  warm: boolean;
  opacity: number;
  life: number;
  maxLife: number;
}

export class AutumnGroundBurstSimulation {
  leaves: GroundAutumnLeaf[] = [];
  puffs: GroundAutumnPuff[] = [];
  private readonly rand: () => number;

  constructor(rng: () => number = Math.random) {
    this.rand = rng;
  }

  get isActive(): boolean {
    return this.leaves.length > 0 || this.puffs.length > 0;
  }

  spawnBurst(x: number, y: number, viewportW: number, viewportH: number) {
    const nearWarmWindow = isInWarmFocalRange(
      AUTUMN_BACKDROP_ASSET.warmFocalRange,
      x,
      viewportW,
      viewportH,
    );

    this.puffs.push({
      x,
      y: y + 1,
      rx: 7,
      ry: 2.3,
      maxRx: 28 + this.rand() * 12,
      warm: nearWarmWindow,
      opacity: 0.36,
      life: 0,
      maxLife: 26,
    });

    const count = 14 + Math.floor(this.rand() * 7);
    for (let i = 0; i < count; i++) {
      const spreadAngle = -Math.PI * (0.14 + this.rand() * 0.72);
      const speed = 2.1 + this.rand() * 3.6;
      const vx = Math.cos(spreadAngle) * speed * (0.72 + this.rand() * 0.55) + 0.35;
      const vy = Math.sin(spreadAngle) * speed - 0.8;
      const roll = this.rand();
      const kind: AutumnLeafKind =
        roll < 0.44 ? 'maple-crimson' : roll < 0.74 ? 'maple-amber' : 'ginkgo-gold';

      this.leaves.push({
        x: x + (this.rand() - 0.5) * 16,
        y: y + (this.rand() - 0.5) * 4,
        vx,
        vy,
        size: 9.2 + this.rand() * 5.2,
        kind,
        warm: nearWarmWindow && this.rand() < 0.45,
        angle: this.rand() * Math.PI * 2,
        spin: (this.rand() - 0.5) * 0.11,
        flipPhase: this.rand() * Math.PI * 2,
        flipSpeed: 0.07 + this.rand() * 0.06,
        swayPhase: this.rand() * Math.PI * 2,
        swaySpeed: 0.06 + this.rand() * 0.05,
        opacity: 0.8 + this.rand() * 0.2,
        life: 0,
        maxLife: 68 + this.rand() * 44,
        restY: Math.min(viewportH - 3, y + 4 + this.rand() * 16),
      });
    }

    if (this.leaves.length > 300) this.leaves.splice(0, this.leaves.length - 300);
    if (this.puffs.length > 24) this.puffs.splice(0, this.puffs.length - 24);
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
      p.rx = 7 + (p.maxRx - 7) * (1 - (1 - progress) ** 2.2);
      p.ry = p.rx * 0.31;
    }

    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const l = this.leaves[i];
      l.life += dt;
      if (l.life >= l.maxLife) {
        this.leaves.splice(i, 1);
        continue;
      }

      if (l.vy < 0) {
        l.vy += 0.135 * dt;
        l.vx *= Math.pow(0.97, dt);
      } else {
        l.vy = Math.min(1.18, l.vy + 0.048 * dt);
        l.vx = l.vx * Math.pow(0.945, dt) + 0.02 * dt;
      }

      l.swayPhase += l.swaySpeed * dt;
      l.flipPhase += l.flipSpeed * dt;
      const sway = l.vy > -0.35 ? Math.sin(l.swayPhase) * 0.52 : 0;

      l.x += (l.vx + sway) * dt;
      l.y += l.vy * dt;
      l.angle += l.spin * dt;

      if (l.vy > 0 && l.y >= l.restY) {
        l.y = l.restY;
        l.vy = 0;
        l.vx *= 0.65;
        l.spin *= 0.75;
        l.life += 1.5 * dt;
      }
    }
  }
}

export function createAutumnLeafSprite(kind: AutumnLeafKind, warm: boolean): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 48;
  sprite.height = 48;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  sctx.translate(24, 24);
  sctx.lineCap = 'round';
  sctx.lineJoin = 'round';

  if (kind === 'ginkgo-gold') {
    const grad = sctx.createRadialGradient(0, 8, 2, 0, -2, 18);
    grad.addColorStop(0, warm ? '#ffe8a4' : '#f5d278');
    grad.addColorStop(0.65, warm ? '#f2ba54' : '#e0a23e');
    grad.addColorStop(1, '#b87620');
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.moveTo(0, 14);
    sctx.lineTo(0, 6);
    sctx.bezierCurveTo(-15, 2, -16, -12, -3, -13);
    sctx.quadraticCurveTo(0, -8, 3, -13);
    sctx.bezierCurveTo(16, -12, 15, 2, 0, 6);
    sctx.closePath();
    sctx.fill();
    if (warm) {
      sctx.strokeStyle = 'rgba(255, 232, 174, 0.72)';
      sctx.lineWidth = 1.2;
      sctx.stroke();
    }
    return sprite;
  }

  // Five-lobed maple leaf silhouette
  const grad = sctx.createRadialGradient(0, 2, 1, 0, 0, 17);
  if (kind === 'maple-crimson') {
    grad.addColorStop(0, warm ? '#ffad6c' : '#e8724a');
    grad.addColorStop(0.6, warm ? '#e05a32' : '#c9492c');
    grad.addColorStop(1, '#8c2818');
  } else {
    grad.addColorStop(0, warm ? '#ffd684' : '#f2b15c');
    grad.addColorStop(0.65, warm ? '#e88b3a' : '#d67432');
    grad.addColorStop(1, '#9c451c');
  }

  sctx.fillStyle = grad;
  sctx.beginPath();
  sctx.moveTo(0, 14);
  sctx.lineTo(-2, 7);
  sctx.lineTo(-12, 8);
  sctx.lineTo(-8, 2);
  sctx.lineTo(-16, -3);
  sctx.lineTo(-7, -5);
  sctx.lineTo(-9, -12);
  sctx.lineTo(-3, -9);
  sctx.lineTo(0, -16);
  sctx.lineTo(3, -9);
  sctx.lineTo(9, -12);
  sctx.lineTo(7, -5);
  sctx.lineTo(16, -3);
  sctx.lineTo(8, 2);
  sctx.lineTo(12, 8);
  sctx.lineTo(2, 7);
  sctx.closePath();
  sctx.fill();

  if (warm) {
    sctx.strokeStyle = 'rgba(255, 218, 146, 0.72)';
    sctx.lineWidth = 1.1;
    sctx.stroke();
  }
  return sprite;
}

function AutumnScenicPlaceholder() {
  return (
    <svg
      className="autumn-backdrop-placeholder-svg"
      viewBox="0 0 1416 560"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="autumn-ph-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1d1410" stopOpacity="0" />
          <stop offset="28%" stopColor="#3b2319" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#693924" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="autumn-ph-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#613322" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#462519" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="autumn-ph-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a4572c" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#6c341d" stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id="autumn-ph-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c67836" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#77391e" stopOpacity="0.98" />
        </linearGradient>
        <radialGradient id="autumn-ph-hearth" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#f9be64" stopOpacity="0.74" />
          <stop offset="55%" stopColor="#dc7f38" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#dc7f38" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="1416" height="560" fill="url(#autumn-ph-sky)" />
      {/* Warm hazy sunset distant treeline */}
      <path
        d="M0,292 Q220,236 470,276 T960,256 Q1200,242 1416,274 L1416,560 L0,560 Z"
        fill="url(#autumn-ph-far)"
      />
      {/* Midground autumn leaf-carpeted hills */}
      <path
        d="M0,330 Q250,276 510,316 T1010,296 Q1230,282 1416,312 L1416,560 L0,560 Z"
        fill="url(#autumn-ph-mid)"
      />

      {/* Left crimson maple & golden birch framing warm-hearth timber cabin */}
      <path d="M184,368 Q192,294 180,224" stroke="#42261a" strokeWidth="16" fill="none" />
      <ellipse cx="172" cy="210" rx="104" ry="64" fill="#b43e27" opacity="0.94" />
      <ellipse cx="264" cy="224" rx="76" ry="48" fill="#d98c38" opacity="0.9" />
      <ellipse cx="108" cy="248" rx="68" ry="42" fill="#8f2d1e" opacity="0.88" />

      <ellipse cx="426" cy="364" rx="156" ry="70" fill="url(#autumn-ph-hearth)" />
      <g transform="translate(300, 224)">
        {/* Faint hearth smoke wisp */}
        <path
          d="M98,16 Q104,0 112,-14 Q118,-26 112,-38"
          stroke="#e8c8b0"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
          opacity="0.22"
        />
        <rect x="92" y="14" width="12" height="22" fill="#4f3325" />
        <polygon points="8,54 74,10 140,54 140,124 8,124" fill="#4c3123" />
        <polygon points="0,56 74,4 148,56 138,64 74,20 10,64" fill="#684430" />
        <rect
          x="64"
          y="64"
          width="26"
          height="24"
          rx="3"
          fill="#f9bb5e"
          stroke="#45281c"
          strokeWidth="2.5"
        />
        <line x1="77" y1="64" x2="77" y2="88" stroke="#683820" strokeWidth="2" />
        <line x1="64" y1="76" x2="90" y2="76" stroke="#683820" strokeWidth="2" />
      </g>

      {/* Right distant autumn foliage balance */}
      <ellipse cx="1220" cy="276" rx="56" ry="34" fill="#9a3a22" opacity="0.86" />
      <ellipse cx="1272" cy="264" rx="44" ry="26" fill="#cf8a38" opacity="0.78" />

      {/* Foreground rich russet & golden leaf ridge */}
      <path
        d="M0,418 Q320,362 660,404 T1250,382 Q1342,374 1416,396 L1416,560 L0,560 Z"
        fill="url(#autumn-ph-near)"
      />
      <g opacity="0.72">
        <ellipse cx="476" cy="414" rx="7" ry="3" fill="#e6a54a" />
        <ellipse cx="628" cy="436" rx="6" ry="2.8" fill="#c9492c" />
        <ellipse cx="790" cy="422" rx="7" ry="3" fill="#ebb658" />
        <ellipse cx="964" cy="448" rx="6.5" ry="2.8" fill="#d96336" />
        <ellipse cx="1110" cy="426" rx="6" ry="2.6" fill="#ebb658" />
      </g>
    </svg>
  );
}

export function AutumnBackdropEffect() {
  const artRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const art = artRef.current;
    if (!canvas || !art) return;

    const syncArtLayout = () => {
      const rect = computeScenicRect(window.innerWidth, window.innerHeight);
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

    const sim = new AutumnGroundBurstSimulation();
    const sprites = ctx
      ? {
          crimsonCool: createAutumnLeafSprite('maple-crimson', false),
          crimsonWarm: createAutumnLeafSprite('maple-crimson', true),
          amberCool: createAutumnLeafSprite('maple-amber', false),
          amberWarm: createAutumnLeafSprite('maple-amber', true),
          ginkgoCool: createAutumnLeafSprite('ginkgo-gold', false),
          ginkgoWarm: createAutumnLeafSprite('ginkgo-gold', true),
        }
      : null;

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

      // 1. Warm amber-ochre leaf dust puffs
      for (const p of sim.puffs) {
        const t = p.life / p.maxLife;
        const alpha = p.opacity * (1 - t) ** 1.5;
        if (alpha <= 0.01) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(1, p.ry / Math.max(1, p.rx));
        const rgb = p.warm ? '252, 206, 128' : '226, 152, 86';
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.rx);
        grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
        grad.addColorStop(0.6, `rgba(${rgb}, ${alpha * 0.42})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 2. Swirling maple & ginkgo leaves
      if (sprites) {
        for (const l of sim.leaves) {
          const progress = l.life / l.maxLife;
          const fadeOut = progress < 0.68 ? 1 : 1 - (progress - 0.68) / 0.32;
          const alpha = Math.max(0, l.opacity * fadeOut);
          if (alpha <= 0.015) continue;

          const sprite =
            l.kind === 'maple-crimson'
              ? l.warm
                ? sprites.crimsonWarm
                : sprites.crimsonCool
              : l.kind === 'maple-amber'
                ? l.warm
                  ? sprites.amberWarm
                  : sprites.amberCool
                : l.warm
                  ? sprites.ginkgoWarm
                  : sprites.ginkgoCool;

          const flipY = 0.36 + 0.64 * Math.abs(Math.cos(l.flipPhase));
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(l.x, l.y);
          ctx.rotate(l.angle);
          ctx.scale(1, flipY);
          ctx.drawImage(sprite, -l.size * 0.5, -l.size * 0.5, l.size, l.size);
          ctx.restore();
        }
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
      if (!shouldTriggerAutumnSlopeClick(event.target)) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!isPointOnAutumnSlope(event.clientX, event.clientY, vw, vh)) return;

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

  const hasImage = AUTUMN_BACKDROP_ASSET.imageUrl !== null;

  return (
    <div className="autumn-backdrop" aria-hidden="true">
      <div
        ref={artRef}
        className="autumn-backdrop-art"
        data-placeholder={AUTUMN_BACKDROP_ASSET.isPlaceholder ? 'true' : undefined}
        style={
          hasImage ? { backgroundImage: `url("${AUTUMN_BACKDROP_ASSET.imageUrl}")` } : undefined
        }
      >
        {!hasImage && <AutumnScenicPlaceholder />}
      </div>
      <canvas ref={canvasRef} className="autumn-backdrop-fx" />
    </div>
  );
}

export { AUTUMN_SLOPE_CONTOUR };
