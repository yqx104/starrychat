import { useEffect, useRef } from 'react';
import {
  computeScenicRect,
  getContourTopY,
  isInWarmFocalRange,
  isPointOnScenicContour,
  prefersReducedMotion,
  shouldTriggerScenicBackdropClick,
} from '../seasons/sharedBackdrop';
import { SUMMER_BACKDROP_ASSET, SUMMER_WATER_CONTOUR } from './backdropAsset';

export function getSummerWaterTopY(clientX: number, viewportW: number, viewportH: number): number {
  return getContourTopY(SUMMER_BACKDROP_ASSET.groundContour, clientX, viewportW, viewportH);
}

export function isPointOnSummerWater(
  clientX: number,
  clientY: number,
  viewportW: number,
  viewportH: number,
): boolean {
  return isPointOnScenicContour(
    SUMMER_BACKDROP_ASSET.groundContour,
    clientX,
    clientY,
    viewportW,
    viewportH,
  );
}

export function shouldTriggerSummerWaterClick(target: EventTarget | null): boolean {
  return shouldTriggerScenicBackdropClick(target);
}

export interface WaterRipple {
  x: number;
  y: number;
  rx: number;
  ry: number;
  maxRx: number;
  warm: boolean;
  opacity: number;
  delay: number;
  life: number;
  maxLife: number;
}

export interface WaterDroplet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  warm: boolean;
  opacity: number;
  life: number;
  maxLife: number;
  waterY: number;
}

export interface StartledWaterFirefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  warm: boolean;
  weavePhase: number;
  weaveSpeed: number;
  glowPhase: number;
  glowSpeed: number;
  life: number;
  maxLife: number;
}

export class SummerWaterRippleSimulation {
  ripples: WaterRipple[] = [];
  droplets: WaterDroplet[] = [];
  fireflies: StartledWaterFirefly[] = [];
  private readonly rand: () => number;

  constructor(rng: () => number = Math.random) {
    this.rand = rng;
  }

  get isActive(): boolean {
    return this.ripples.length > 0 || this.droplets.length > 0 || this.fireflies.length > 0;
  }

  spawnBurst(x: number, y: number, viewportW: number, viewportH: number) {
    const nearWarmReflection = isInWarmFocalRange(
      SUMMER_BACKDROP_ASSET.warmFocalRange,
      x,
      viewportW,
      viewportH,
    );

    // 1. Staggered perspective water ripples (ry / rx ≈ 0.30)
    const ringCount = 3;
    for (let i = 0; i < ringCount; i++) {
      this.ripples.push({
        x,
        y,
        rx: 5 + i * 2,
        ry: (5 + i * 2) * 0.3,
        maxRx: 34 + i * 16 + this.rand() * 10,
        warm: nearWarmReflection && (i === 0 || this.rand() < 0.65),
        opacity: 0.56 - i * 0.1,
        delay: i * 5.5,
        life: 0,
        maxLife: 44 + i * 10,
      });
    }

    // 2. Parabolic moonlit/golden water splash droplets
    const dropCount = 6 + Math.floor(this.rand() * 4);
    for (let i = 0; i < dropCount; i++) {
      const angle = -Math.PI * (0.2 + this.rand() * 0.6);
      const speed = 1.9 + this.rand() * 2.4;
      this.droplets.push({
        x: x + (this.rand() - 0.5) * 10,
        y: y - 1,
        vx: Math.cos(angle) * speed * 0.85,
        vy: Math.sin(angle) * speed - 0.45,
        r: 1.4 + this.rand() * 1.4,
        warm: nearWarmReflection && this.rand() < 0.55,
        opacity: 0.72 + this.rand() * 0.24,
        life: 0,
        maxLife: 30 + this.rand() * 18,
        waterY: Math.min(viewportH - 2, y + 2 + this.rand() * 6),
      });
    }

    // 3. Startled warm yellow-green fireflies rising gently from the cove
    const fireflyCount = 3 + Math.floor(this.rand() * 3);
    for (let i = 0; i < fireflyCount; i++) {
      this.fireflies.push({
        x: x + (this.rand() - 0.5) * 26,
        y: y - 2 - this.rand() * 8,
        vx: (this.rand() - 0.5) * 0.75,
        vy: -(0.55 + this.rand() * 0.75),
        r: 2.1 + this.rand() * 1.5,
        warm: nearWarmReflection || this.rand() < 0.72,
        weavePhase: this.rand() * Math.PI * 2,
        weaveSpeed: 0.055 + this.rand() * 0.045,
        glowPhase: this.rand() * Math.PI * 2,
        glowSpeed: 0.075 + this.rand() * 0.055,
        life: 0,
        maxLife: 120 + this.rand() * 70,
      });
    }

    if (this.ripples.length > 36) this.ripples.splice(0, this.ripples.length - 36);
    if (this.droplets.length > 120) this.droplets.splice(0, this.droplets.length - 120);
    if (this.fireflies.length > 64) this.fireflies.splice(0, this.fireflies.length - 64);
  }

  step(dt: number) {
    if (dt <= 0) return;

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      if (r.delay > 0) {
        r.delay -= dt;
        continue;
      }
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.ripples.splice(i, 1);
        continue;
      }
      const progress = r.life / r.maxLife;
      r.rx = 5 + (r.maxRx - 5) * (1 - (1 - progress) ** 2.1);
      r.ry = r.rx * 0.3;
    }

    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life += dt;
      d.vy += 0.14 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.life >= d.maxLife || (d.vy > 0 && d.y >= d.waterY)) {
        this.droplets.splice(i, 1);
      }
    }

    for (let i = this.fireflies.length - 1; i >= 0; i--) {
      const f = this.fireflies[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        this.fireflies.splice(i, 1);
        continue;
      }
      f.weavePhase += f.weaveSpeed * dt;
      f.glowPhase += f.glowSpeed * dt;
      f.vx *= Math.pow(0.985, dt);
      f.vy = Math.min(-0.18, f.vy * Math.pow(0.992, dt));
      f.x += (f.vx + Math.sin(f.weavePhase) * 0.42) * dt;
      f.y += f.vy * dt;
    }
  }
}

function SummerScenicPlaceholder() {
  return (
    <svg
      className="summer-backdrop-placeholder-svg"
      viewBox="0 0 1416 560"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="summer-ph-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#102233" stopOpacity="0" />
          <stop offset="28%" stopColor="#163550" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#1c496b" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="summer-ph-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#266482" stopOpacity="0.92" />
          <stop offset="48%" stopColor="#1c4c6d" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#143652" stopOpacity="1" />
        </linearGradient>
        <radialGradient id="summer-ph-reflect" cx="50%" cy="22%" r="55%">
          <stop offset="0%" stopColor="#f6c16c" stopOpacity="0.64" />
          <stop offset="45%" stopColor="#d9a054" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#d9a054" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="1416" height="560" fill="url(#summer-ph-sky)" />
      {/* Distant blue-hour slate mountains */}
      <path
        d="M0,278 Q240,224 510,264 T1030,248 Q1250,234 1416,262 L1416,560 L0,560 Z"
        fill="#193d5a"
        opacity="0.88"
      />
      {/* Expansive translucent cerulean-teal twilight cove water */}
      <rect x="0" y="290" width="1416" height="270" fill="url(#summer-ph-water)" />

      {/* Horizontal moonlit water brushstrokes */}
      <g stroke="#7fdbf0" strokeLinecap="round" opacity="0.22">
        <line x1="510" y1="336" x2="680" y2="336" strokeWidth="3" />
        <line x1="780" y1="364" x2="960" y2="364" strokeWidth="2.5" />
        <line x1="620" y1="418" x2="840" y2="418" strokeWidth="3.5" />
        <line x1="940" y1="452" x2="1170" y2="452" strokeWidth="3" />
        <line x1="480" y1="494" x2="710" y2="494" strokeWidth="4" />
      </g>

      {/* Broken-gold lantern & window reflection on water */}
      <ellipse cx="395" cy="406" rx="115" ry="96" fill="url(#summer-ph-reflect)" />
      <g stroke="#f7c876" strokeLinecap="round" opacity="0.52">
        <line x1="354" y1="342" x2="436" y2="342" strokeWidth="3.5" />
        <line x1="366" y1="364" x2="424" y2="364" strokeWidth="3" />
        <line x1="348" y1="390" x2="438" y2="390" strokeWidth="2.6" />
        <line x1="370" y1="418" x2="420" y2="418" strokeWidth="2.2" />
      </g>

      {/* Left emerald shore slope, willow trees & warm-lit lakeside cottage with pier */}
      <path d="M0,294 Q170,276 340,298 Q420,308 468,326 L0,342 Z" fill="#1d4f44" />
      <ellipse cx="164" cy="218" rx="102" ry="62" fill="#235c4e" />
      <ellipse cx="246" cy="232" rx="76" ry="48" fill="#2b6b58" opacity="0.92" />
      <g transform="translate(292, 224)">
        <polygon points="8,48 70,8 132,48 132,102 8,102" fill="#463831" />
        <polygon points="0,50 70,2 140,50 130,57 70,18 10,57" fill="#2b3d4a" />
        <rect x="64" y="56" width="24" height="22" rx="2.5" fill="#f7c26b" />
        {/* Timber pier + tiny warm lantern */}
        <rect x="128" y="88" width="66" height="9" rx="2" fill="#3f342e" />
        <rect x="184" y="72" width="4" height="18" fill="#3f342e" />
        <circle cx="186" cy="69" r="5" fill="#ffd98a" />
      </g>

      {/* Right reeds & subtle firefly specks */}
      <g stroke="#1b4d44" strokeWidth="4" strokeLinecap="round">
        <path d="M1230,560 Q1222,470 1236,396" fill="none" />
        <path d="M1260,560 Q1270,464 1252,380" fill="none" />
        <path d="M1316,560 Q1306,466 1326,390" fill="none" />
        <path d="M1354,560 Q1362,472 1344,404" fill="none" />
      </g>
      <g fill="#e6f598" opacity="0.72">
        <circle cx="1212" cy="408" r="3.2" />
        <circle cx="1288" cy="378" r="2.6" />
        <circle cx="1338" cy="422" r="3" />
        <circle cx="242" cy="284" r="2.6" />
      </g>
    </svg>
  );
}

export function SummerBackdropEffect() {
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

    const sim = new SummerWaterRippleSimulation();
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

      // 1. Concentric perspective ripples
      for (const r of sim.ripples) {
        if (r.delay > 0) continue;
        const t = r.life / r.maxLife;
        const alpha = r.opacity * (1 - t) ** 1.45;
        if (alpha <= 0.015) continue;

        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.scale(1, r.ry / Math.max(1, r.rx));
        ctx.strokeStyle = r.warm
          ? `rgba(248, 212, 134, ${alpha})`
          : `rgba(146, 224, 246, ${alpha})`;
        ctx.lineWidth = 2.0 * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(0, 0, r.rx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Splash droplets
      for (const d of sim.droplets) {
        const alpha = d.opacity * (1 - d.life / d.maxLife);
        if (alpha <= 0.02) continue;
        ctx.fillStyle = d.warm ? `rgba(255, 228, 168, ${alpha})` : `rgba(196, 242, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Startled luminous fireflies rising over the twilight cove
      for (const f of sim.fireflies) {
        const progress = f.life / f.maxLife;
        const fade = progress < 0.12 ? progress / 0.12 : progress > 0.7 ? (1 - progress) / 0.3 : 1;
        const pulse = 0.52 + 0.48 * Math.sin(f.glowPhase);
        const alpha = Math.max(0, fade * pulse);
        if (alpha <= 0.02) continue;

        const haloR = f.r * 5.2;
        const rgb = f.warm ? '234, 246, 152' : '156, 239, 224';
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, haloR);
        grad.addColorStop(0, `rgba(255, 255, 236, ${alpha})`);
        grad.addColorStop(0.28, `rgba(${rgb}, ${alpha * 0.72})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(f.x, f.y, haloR, 0, Math.PI * 2);
        ctx.fill();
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
      if (!shouldTriggerSummerWaterClick(event.target)) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!isPointOnSummerWater(event.clientX, event.clientY, vw, vh)) return;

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

  const hasImage = SUMMER_BACKDROP_ASSET.imageUrl !== null;

  return (
    <div className="summer-backdrop" aria-hidden="true">
      <div
        ref={artRef}
        className="summer-backdrop-art"
        data-placeholder={SUMMER_BACKDROP_ASSET.isPlaceholder ? 'true' : undefined}
        style={
          hasImage ? { backgroundImage: `url("${SUMMER_BACKDROP_ASSET.imageUrl}")` } : undefined
        }
      >
        {!hasImage && <SummerScenicPlaceholder />}
      </div>
      <canvas ref={canvasRef} className="summer-backdrop-fx" />
    </div>
  );
}

export { SUMMER_WATER_CONTOUR };
