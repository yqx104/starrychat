import { useEffect, useRef } from 'react';
import {
  computeScenicRect,
  getContourTopY,
  isInWarmFocalRange,
  isPointOnScenicContour,
  prefersReducedMotion,
  shouldTriggerScenicBackdropClick,
} from '../seasons/sharedBackdrop';
import { SPRING_BACKDROP_ASSET, SPRING_MEADOW_CONTOUR } from './backdropAsset';

export function getSpringMeadowTopY(clientX: number, viewportW: number, viewportH: number): number {
  return getContourTopY(SPRING_BACKDROP_ASSET.groundContour, clientX, viewportW, viewportH);
}

export function isPointOnSpringMeadow(
  clientX: number,
  clientY: number,
  viewportW: number,
  viewportH: number,
): boolean {
  return isPointOnScenicContour(
    SPRING_BACKDROP_ASSET.groundContour,
    clientX,
    clientY,
    viewportW,
    viewportH,
  );
}

export function shouldTriggerSpringMeadowClick(target: EventTarget | null): boolean {
  return shouldTriggerScenicBackdropClick(target);
}

export interface GroundSpringPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  kind: 'sakura' | 'pale' | 'leaf';
  warm: boolean;
  angle: number;
  spin: number;
  flipPhase: number;
  flipSpeed: number;
  flutterPhase: number;
  flutterSpeed: number;
  opacity: number;
  life: number;
  maxLife: number;
  restY: number;
}

export interface GroundBreezeRing {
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

export class SpringGroundBurstSimulation {
  petals: GroundSpringPetal[] = [];
  rings: GroundBreezeRing[] = [];
  private readonly rand: () => number;

  constructor(rng: () => number = Math.random) {
    this.rand = rng;
  }

  get isActive(): boolean {
    return this.petals.length > 0 || this.rings.length > 0;
  }

  spawnBurst(x: number, y: number, viewportW: number, viewportH: number) {
    const nearWarmFocal = isInWarmFocalRange(
      SPRING_BACKDROP_ASSET.warmFocalRange,
      x,
      viewportW,
      viewportH,
    );

    this.rings.push({
      x,
      y: y + 1,
      rx: 7,
      ry: 2.4,
      maxRx: 30 + this.rand() * 14,
      warm: nearWarmFocal,
      opacity: 0.42,
      life: 0,
      maxLife: 28,
    });

    const count = 16 + Math.floor(this.rand() * 9);
    for (let i = 0; i < count; i++) {
      const spreadAngle = -Math.PI * (0.14 + this.rand() * 0.72);
      const speed = 2.0 + this.rand() * 3.5;
      const vx = Math.cos(spreadAngle) * speed * (0.75 + this.rand() * 0.5) + 0.45;
      const vy = Math.sin(spreadAngle) * speed - 0.75;
      const roll = this.rand();
      const kind: GroundSpringPetal['kind'] =
        roll < 0.58 ? 'sakura' : roll < 0.88 ? 'pale' : 'leaf';

      this.petals.push({
        x: x + (this.rand() - 0.5) * 16,
        y: y + (this.rand() - 0.5) * 4,
        vx,
        vy,
        size: kind === 'leaf' ? 6.5 + this.rand() * 3.4 : 8.2 + this.rand() * 4.8,
        kind,
        warm: nearWarmFocal && this.rand() < 0.42,
        angle: this.rand() * Math.PI * 2,
        spin: (this.rand() - 0.5) * 0.1,
        flipPhase: this.rand() * Math.PI * 2,
        flipSpeed: 0.08 + this.rand() * 0.07,
        flutterPhase: this.rand() * Math.PI * 2,
        flutterSpeed: 0.065 + this.rand() * 0.055,
        opacity: 0.78 + this.rand() * 0.2,
        life: 0,
        maxLife: 68 + this.rand() * 46,
        restY: Math.min(viewportH - 3, y + 4 + this.rand() * 16),
      });
    }

    if (this.petals.length > 320) {
      this.petals.splice(0, this.petals.length - 320);
    }
    if (this.rings.length > 24) {
      this.rings.splice(0, this.rings.length - 24);
    }
  }

  step(dt: number) {
    if (dt <= 0) return;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.rings.splice(i, 1);
        continue;
      }
      const progress = r.life / r.maxLife;
      r.rx = 7 + (r.maxRx - 7) * (1 - (1 - progress) ** 2.2);
      r.ry = r.rx * 0.3;
    }

    for (let i = this.petals.length - 1; i >= 0; i--) {
      const p = this.petals[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.petals.splice(i, 1);
        continue;
      }

      if (p.vy < 0) {
        p.vy += 0.12 * dt;
        p.vx *= Math.pow(0.972, dt);
      } else {
        p.vy = Math.min(1.05, p.vy + 0.042 * dt);
        p.vx = p.vx * Math.pow(0.95, dt) + 0.025 * dt;
      }

      p.flutterPhase += p.flutterSpeed * dt;
      p.flipPhase += p.flipSpeed * dt;
      const flutter = p.vy > -0.35 ? Math.sin(p.flutterPhase) * 0.45 : 0;

      p.x += (p.vx + flutter) * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;

      if (p.vy > 0 && p.y >= p.restY) {
        p.y = p.restY;
        p.vy = 0;
        p.vx *= 0.65;
        p.spin *= 0.75;
        p.life += 1.5 * dt;
      }
    }
  }
}

function createSpringPetalSprite(
  kind: GroundSpringPetal['kind'],
  warm: boolean,
): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 48;
  sprite.height = 48;
  const sctx = sprite.getContext('2d');
  if (!sctx) return sprite;

  sctx.translate(24, 24);
  if (kind === 'leaf') {
    const grad = sctx.createLinearGradient(-14, -8, 14, 10);
    grad.addColorStop(0, warm ? '#a9de74' : '#8fd67c');
    grad.addColorStop(1, '#4ca860');
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.moveTo(-14, 2);
    sctx.quadraticCurveTo(0, -11, 14, -1);
    sctx.quadraticCurveTo(0, 11, -14, 2);
    sctx.closePath();
    sctx.fill();
    sctx.strokeStyle = 'rgba(42, 114, 62, 0.45)';
    sctx.lineWidth = 1.2;
    sctx.stroke();
    return sprite;
  }

  // Notched sakura petal with clear edge tint so it stays luminous against bright spring canvas
  const grad = sctx.createRadialGradient(-3, 2, 1, 0, 0, 16);
  if (kind === 'sakura') {
    grad.addColorStop(0, warm ? '#ffe8df' : '#ffe6ef');
    grad.addColorStop(0.55, warm ? '#f7b2b8' : '#f49ebb');
    grad.addColorStop(1, warm ? '#df7f8d' : '#d96c91');
  } else {
    grad.addColorStop(0, '#fff9fb');
    grad.addColorStop(0.68, warm ? '#ffe6dd' : '#ffdbe8');
    grad.addColorStop(1, warm ? '#e8a8a8' : '#e29bb4');
  }

  sctx.fillStyle = grad;
  sctx.beginPath();
  sctx.moveTo(0, 13);
  sctx.bezierCurveTo(-13, 8, -14, -8, -4, -13);
  sctx.quadraticCurveTo(0, -8, 4, -13);
  sctx.bezierCurveTo(14, -8, 13, 8, 0, 13);
  sctx.closePath();
  sctx.fill();
  sctx.strokeStyle = warm ? 'rgba(204, 112, 116, 0.36)' : 'rgba(196, 98, 132, 0.34)';
  sctx.lineWidth = 1.1;
  sctx.stroke();
  return sprite;
}

function SpringScenicPlaceholder() {
  return (
    <svg
      className="spring-backdrop-placeholder-svg"
      viewBox="0 0 1416 560"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="spring-ph-mist" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fdf8f9" stopOpacity="0" />
          <stop offset="28%" stopColor="#f5f8f2" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#e5f2e1" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="spring-ph-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#9ecda8" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#7dbb82" stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id="spring-ph-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8ed377" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#58ab62" stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id="spring-ph-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a7dd7a" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#65b867" stopOpacity="0.98" />
        </linearGradient>
        <radialGradient id="spring-ph-blossom" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#fff4f7" />
          <stop offset="55%" stopColor="#f7bfd2" />
          <stop offset="100%" stopColor="#e798b4" stopOpacity="0.9" />
        </radialGradient>
        <radialGradient id="spring-ph-sun" cx="30%" cy="52%" r="36%">
          <stop offset="0%" stopColor="#fff3dc" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#fff3dc" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="1416" height="560" fill="url(#spring-ph-mist)" />
      {/* Distant misty spring mountains */}
      <path
        d="M0,295 Q210,235 440,275 T910,255 Q1180,238 1416,272 L1416,560 L0,560 Z"
        fill="url(#spring-ph-far)"
      />
      {/* Rolling bright green spring meadow */}
      <path
        d="M0,326 Q230,272 480,312 T980,296 Q1210,282 1416,308 L1416,560 L0,560 Z"
        fill="url(#spring-ph-mid)"
      />
      {/* Warm spring sunlight wash near cabin path */}
      <ellipse cx="420" cy="340" rx="220" ry="96" fill="url(#spring-ph-sun)" />

      {/* Left blooming cherry trees & sunlit timber cottage silhouette */}
      <path d="M188,362 Q196,296 184,230" stroke="#7d5e58" strokeWidth="16" fill="none" />
      <path d="M190,268 Q242,240 282,216" stroke="#7d5e58" strokeWidth="8" fill="none" />
      <ellipse cx="176" cy="212" rx="108" ry="66" fill="url(#spring-ph-blossom)" opacity="0.95" />
      <ellipse cx="268" cy="222" rx="82" ry="50" fill="url(#spring-ph-blossom)" opacity="0.88" />
      <ellipse cx="110" cy="248" rx="74" ry="44" fill="url(#spring-ph-blossom)" opacity="0.82" />

      <g transform="translate(300, 224)">
        <polygon points="8,54 74,10 140,54 140,124 8,124" fill="#9a775b" />
        <polygon points="0,56 74,4 148,56 138,64 74,20 10,64" fill="#6d5952" />
        <rect
          x="64"
          y="64"
          width="26"
          height="24"
          rx="3"
          fill="#fff1d2"
          stroke="#6c5244"
          strokeWidth="2.5"
        />
        <line x1="77" y1="64" x2="77" y2="88" stroke="#856554" strokeWidth="2" />
        <line x1="64" y1="76" x2="90" y2="76" stroke="#856554" strokeWidth="2" />
        {/* Scattered cherry blossoms on cottage roof */}
        <circle cx="48" cy="34" r="3" fill="#ffdbe8" />
        <circle cx="96" cy="30" r="2.6" fill="#ffdbe8" />
        <circle cx="112" cy="44" r="2.8" fill="#f7bdd1" />
      </g>

      {/* Right-hand distant blossom shrub balance */}
      <ellipse cx="1220" cy="276" rx="56" ry="30" fill="#7ec678" opacity="0.82" />
      <ellipse cx="1264" cy="264" rx="44" ry="26" fill="url(#spring-ph-blossom)" opacity="0.72" />

      {/* Foreground sunlit green meadow ridge & fallen sakura petals */}
      <path
        d="M0,418 Q310,362 640,404 T1240,384 Q1338,376 1416,396 L1416,560 L0,560 Z"
        fill="url(#spring-ph-near)"
      />
      <g fill="#ffdbe8" opacity="0.78">
        <ellipse cx="458" cy="410" rx="5" ry="2.4" />
        <ellipse cx="520" cy="438" rx="4.5" ry="2.1" />
        <ellipse cx="690" cy="426" rx="5.2" ry="2.3" />
        <ellipse cx="834" cy="452" rx="4.6" ry="2.2" />
        <ellipse cx="972" cy="418" rx="5" ry="2.3" />
        <ellipse cx="1104" cy="444" rx="4.4" ry="2" />
      </g>
    </svg>
  );
}

export function SpringBackdropEffect() {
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

    const sim = new SpringGroundBurstSimulation();
    const sprites = ctx
      ? {
          sakuraCool: createSpringPetalSprite('sakura', false),
          sakuraWarm: createSpringPetalSprite('sakura', true),
          paleCool: createSpringPetalSprite('pale', false),
          paleWarm: createSpringPetalSprite('pale', true),
          leafCool: createSpringPetalSprite('leaf', false),
          leafWarm: createSpringPetalSprite('leaf', true),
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

      // 1. Soft sunlit breeze rings on the spring meadow
      for (const r of sim.rings) {
        const t = r.life / r.maxLife;
        const alpha = r.opacity * (1 - t) ** 1.5;
        if (alpha <= 0.01) continue;
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.scale(1, r.ry / Math.max(1, r.rx));
        ctx.strokeStyle = r.warm
          ? `rgba(244, 174, 168, ${alpha})`
          : `rgba(226, 134, 166, ${alpha})`;
        ctx.lineWidth = 2.2 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, r.rx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Fluttering 3D-tumbling sakura petals & meadow leaves
      if (sprites) {
        for (const p of sim.petals) {
          const progress = p.life / p.maxLife;
          const fadeOut = progress < 0.68 ? 1 : 1 - (progress - 0.68) / 0.32;
          const alpha = Math.max(0, p.opacity * fadeOut);
          if (alpha <= 0.015) continue;

          const sprite =
            p.kind === 'leaf'
              ? p.warm
                ? sprites.leafWarm
                : sprites.leafCool
              : p.kind === 'sakura'
                ? p.warm
                  ? sprites.sakuraWarm
                  : sprites.sakuraCool
                : p.warm
                  ? sprites.paleWarm
                  : sprites.paleCool;

          const flipY = 0.34 + 0.66 * Math.abs(Math.cos(p.flipPhase));
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.scale(1, flipY);
          ctx.drawImage(sprite, -p.size * 0.5, -p.size * 0.5, p.size, p.size);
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
      if (!shouldTriggerSpringMeadowClick(event.target)) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!isPointOnSpringMeadow(event.clientX, event.clientY, vw, vh)) return;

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

  const hasImage = SPRING_BACKDROP_ASSET.imageUrl !== null;

  return (
    <div className="spring-backdrop" aria-hidden="true">
      <div
        ref={artRef}
        className="spring-backdrop-art"
        data-placeholder={SPRING_BACKDROP_ASSET.isPlaceholder ? 'true' : undefined}
        style={
          hasImage ? { backgroundImage: `url("${SPRING_BACKDROP_ASSET.imageUrl}")` } : undefined
        }
      >
        {!hasImage && <SpringScenicPlaceholder />}
      </div>
      <canvas ref={canvasRef} className="spring-backdrop-fx" />
    </div>
  );
}

export { SPRING_MEADOW_CONTOUR };
