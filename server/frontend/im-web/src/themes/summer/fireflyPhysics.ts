export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type FireflyTint = 'lime' | 'mint';
export type FireflyMode = 'wander' | 'perch' | 'scatter';

export interface Firefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  tint: FireflyTint;
  mode: FireflyMode;
  steerPhase: number;
  steerSpeed: number;
  glowPhase: number;
  glowSpeed: number;
  excitement: number;
  perchLocalX: number;
  perchTimer: number;
  perchCooldown: number;
  scatterLife: number;
  scatterMaxLife: number;
}

export interface FireflySparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  tint: FireflyTint;
  opacity: number;
  life: number;
  maxLife: number;
}

export interface ComposerGlowWave {
  centerX: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

export const CORNER_INSET = 16;
export const MAX_PERCHED_FIREFLIES = 4;
const MAX_SPARKLES = 84;
const MAX_WAVES = 4;

export class SummerFireflySimulation {
  width = 0;
  height = 0;
  private bandHeight = 0;
  fireflies: Firefly[] = [];
  sparkles: FireflySparkle[] = [];
  waves: ComposerGlowWave[] = [];
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  resizeViewport(width: number, height: number, bandHeight = height) {
    const nextW = Math.max(0, Math.floor(width));
    const nextH = Math.max(0, Math.floor(height));
    if (nextW === 0 || nextH === 0) return;

    const prevW = this.width;
    const prevBand = this.bandHeight;
    this.width = nextW;
    this.height = nextH;
    this.bandHeight = Math.min(nextH, Math.max(24, bandHeight));

    const targetCount = Math.max(10, Math.min(16, Math.round((nextW * this.bandHeight) / 6800)));

    if (this.fireflies.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        this.fireflies.push(this.createFirefly(true));
      }
      return;
    }

    if (prevW > 0 && prevBand > 0) {
      const scaleX = nextW / prevW;
      const scaleY = this.bandHeight / prevBand;
      for (const f of this.fireflies) {
        f.x *= scaleX;
        f.y *= scaleY;
        if (f.mode === 'perch') {
          f.perchLocalX *= scaleX;
        }
      }
    }

    while (this.fireflies.length < targetCount) {
      this.fireflies.push(this.createFirefly(true));
    }
    if (this.fireflies.length > targetCount) {
      this.fireflies.length = targetCount;
    }
  }

  private createFirefly(randomPos: boolean): Firefly {
    const fromLeft = this.rng() < 0.5;
    const x = randomPos
      ? 24 + this.rng() * Math.max(1, this.width - 48)
      : fromLeft
        ? 6 + this.rng() * 18
        : Math.max(8, this.width - 24 + this.rng() * 16);
    const y = 16 + this.rng() * Math.max(12, this.bandHeight - 24);
    const angle = randomPos
      ? this.rng() * Math.PI * 2
      : fromLeft
        ? (this.rng() - 0.5) * 1.1
        : Math.PI + (this.rng() - 0.5) * 1.1;
    const speed = 0.22 + this.rng() * 0.34;
    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.65,
      radius: 1.8 + this.rng() * 1.6,
      tint: this.rng() < 0.7 ? 'lime' : 'mint',
      mode: 'wander',
      steerPhase: this.rng() * Math.PI * 2,
      steerSpeed: 0.018 + this.rng() * 0.018,
      glowPhase: this.rng() * Math.PI * 2,
      glowSpeed: 0.024 + this.rng() * 0.022,
      excitement: 0,
      perchLocalX: 0,
      perchTimer: 0,
      perchCooldown: 40 + this.rng() * 120,
      scatterLife: 0,
      scatterMaxLife: 54,
    };
  }

  get perchedCount(): number {
    let count = 0;
    for (const f of this.fireflies) {
      if (f.mode === 'perch') count++;
    }
    return count;
  }

  private emitSparkles(x: number, y: number, count: number, tint: FireflyTint) {
    for (let i = 0; i < count; i++) {
      if (this.sparkles.length >= MAX_SPARKLES) {
        this.sparkles.shift();
      }
      this.sparkles.push({
        x: x + (this.rng() - 0.5) * 10,
        y: y + (this.rng() - 0.5) * 6,
        vx: (this.rng() - 0.5) * 1.25,
        vy: -(0.35 + this.rng() * 1.15),
        r: 0.9 + this.rng() * 1.4,
        tint,
        opacity: 0.72 + this.rng() * 0.25,
        life: 0,
        maxLife: 24 + this.rng() * 22,
      });
    }
  }

  disturb(box: BoxRect | null, kind: 'type' | 'send' = 'type') {
    if (!box || box.width <= CORNER_INSET * 2 + 20) return;

    if (kind === 'send') {
      if (this.waves.length >= MAX_WAVES) {
        this.waves.shift();
      }
      this.waves.push({
        centerX: box.left + box.width * 0.5,
        y: box.top,
        radius: 18,
        maxRadius: box.width * 0.54,
        life: 0,
        maxLife: 34,
      });

      for (const f of this.fireflies) {
        if (f.mode === 'perch' || f.y >= box.top - 58) {
          f.mode = 'scatter';
          f.scatterLife = 0;
          f.scatterMaxLife = 46 + this.rng() * 28;
          f.vx = (this.rng() - 0.5) * 2.4;
          f.vy = -(1.15 + this.rng() * 1.45);
          f.excitement = 1;
          this.emitSparkles(f.x, f.y, 2, f.tint);
        }
      }
      return;
    }

    // Typing gently nudges 2-3 perched or low-hovering fireflies upward with a brief glow boost.
    const candidates = this.fireflies
      .filter((f) => f.mode !== 'scatter')
      .sort((a, b) => {
        const aScore = a.mode === 'perch' ? -100 : Math.abs(box.top - a.y);
        const bScore = b.mode === 'perch' ? -100 : Math.abs(box.top - b.y);
        return aScore - bScore;
      });

    const nudgeCount = Math.min(candidates.length, 2 + Math.floor(this.rng() * 2));
    for (let i = 0; i < nudgeCount; i++) {
      const f = candidates[i];
      f.mode = 'wander';
      f.perchCooldown = 80 + this.rng() * 90;
      f.vx += (this.rng() - 0.5) * 0.85;
      f.vy = -(0.75 + this.rng() * 0.95);
      f.excitement = 1;
      this.emitSparkles(f.x, f.y, 2, f.tint);
    }
  }

  step(dtNorm: number, box: BoxRect | null) {
    const dt = Math.max(0, Math.min(2.4, dtNorm));
    if (dt === 0) return;

    const topLimit = 14;
    const bottomLimit = Math.max(topLimit + 18, (box ? box.top : this.bandHeight) - 3);
    let perchedNow = this.perchedCount;

    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      f.glowPhase += f.glowSpeed * dt;
      f.steerPhase += f.steerSpeed * dt;
      f.excitement = Math.max(0, f.excitement - 0.025 * dt);
      if (f.perchCooldown > 0) {
        f.perchCooldown = Math.max(0, f.perchCooldown - dt);
      }

      if (f.mode === 'perch') {
        if (!box) {
          f.mode = 'wander';
          continue;
        }
        f.x = box.left + Math.max(CORNER_INSET, Math.min(box.width - CORNER_INSET, f.perchLocalX));
        f.y = box.top - 1.5;
        f.perchTimer -= dt;
        if (f.perchTimer <= 0) {
          f.mode = 'wander';
          f.perchCooldown = 120 + this.rng() * 140;
          f.vx = (this.rng() - 0.5) * 0.65;
          f.vy = -(0.45 + this.rng() * 0.45);
          perchedNow = Math.max(0, perchedNow - 1);
        }
        continue;
      }

      if (f.mode === 'scatter') {
        f.scatterLife += dt;
        f.vx = f.vx * Math.pow(0.975, dt) + Math.sin(f.steerPhase * 2.2) * 0.05 * dt;
        f.vy = Math.min(-0.35, f.vy * Math.pow(0.985, dt));
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.scatterLife >= f.scatterMaxLife || f.y < -10) {
          this.fireflies[i] = this.createFirefly(false);
        }
        continue;
      }

      // Organic wandering curve inside the localized composer air band
      f.vx += Math.cos(f.steerPhase) * 0.022 * dt;
      f.vy += Math.sin(f.steerPhase * 1.3) * 0.018 * dt;

      const speed = Math.hypot(f.vx, f.vy);
      const maxSpeed = 0.62 + f.excitement * 0.7;
      if (speed > maxSpeed) {
        const scale = maxSpeed / speed;
        f.vx *= scale;
        f.vy *= scale;
      }

      f.x += f.vx * dt;
      f.y += f.vy * dt;

      // Soft horizontal boundaries
      if (f.x < 16) f.vx += 0.045 * dt;
      else if (f.x > this.width - 16) f.vx -= 0.045 * dt;

      // Soft vertical boundaries & optional gentle landing on composer top edge
      if (f.y < topLimit) {
        f.y = topLimit;
        f.vy = Math.abs(f.vy) * 0.7 + 0.08;
      } else if (f.y >= bottomLimit) {
        if (
          box &&
          perchedNow < MAX_PERCHED_FIREFLIES &&
          f.perchCooldown <= 0 &&
          f.x > box.left + CORNER_INSET + 12 &&
          f.x < box.left + box.width - CORNER_INSET - 12 &&
          this.rng() < 0.28
        ) {
          f.mode = 'perch';
          f.perchLocalX = f.x - box.left;
          f.perchTimer = 150 + this.rng() * 170;
          f.vx = 0;
          f.vy = 0;
          f.y = box.top - 1.5;
          perchedNow++;
        } else {
          f.y = bottomLimit;
          f.vy = -Math.abs(f.vy) * 0.75 - 0.08;
        }
      }
    }

    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const s = this.sparkles[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.pow(0.96, dt);
      s.vy *= Math.pow(0.96, dt);
      if (s.life >= s.maxLife) {
        this.sparkles.splice(i, 1);
      }
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.life += dt;
      const progress = w.life / w.maxLife;
      w.radius = 18 + (w.maxRadius - 18) * (1 - (1 - progress) ** 2.1);
      if (w.life >= w.maxLife) {
        this.waves.splice(i, 1);
      }
    }
  }
}
