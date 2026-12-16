export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type SpringPetalVariant = 'sakura' | 'pale' | 'leaf';

export interface FallingPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  variant: SpringPetalVariant;
  angle: number;
  spin: number;
  flipPhase: number;
  flipSpeed: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  opacity: number;
}

export interface PerchedPetal {
  /** Horizontal offset relative to `box.left`. */
  localX: number;
  size: number;
  variant: SpringPetalVariant;
  angle: number;
  flipScale: number;
  offsetY: number;
  opacity: number;
  age: number;
  maxAge: number;
}

export interface BurstPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  variant: SpringPetalVariant;
  angle: number;
  spin: number;
  flipPhase: number;
  flipSpeed: number;
  opacity: number;
  life: number;
  maxLife: number;
}

export interface SpringPollenMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  tint: 'pink' | 'mint';
  opacity: number;
  life: number;
  maxLife: number;
}

export const CORNER_INSET = 16;
export const MAX_PERCHED_PETALS = 15;
const MAX_BURSTS = 120;
const MAX_MOTES = 64;
const GRAVITY = 0.042;

export class SpringPetalSimulation {
  width = 0;
  height = 0;
  private fallHeight = 0;
  private boxWidth = 0;
  private seeded = false;
  petals: FallingPetal[] = [];
  perched: PerchedPetal[] = [];
  bursts: BurstPetal[] = [];
  motes: SpringPollenMote[] = [];
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  resizeViewport(width: number, height: number, fallHeight = height) {
    const nextW = Math.max(0, Math.floor(width));
    const nextH = Math.max(0, Math.floor(height));
    if (nextW === 0 || nextH === 0) return;

    const prevW = this.width;
    const prevH = this.fallHeight;
    this.width = nextW;
    this.height = nextH;
    this.fallHeight = Math.min(nextH, Math.max(1, fallHeight));

    const targetCount = Math.max(12, Math.min(34, Math.round((nextW * this.fallHeight) / 3600)));

    if (this.petals.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        this.petals.push(this.createPetal(true));
      }
      return;
    }

    if (prevW > 0 && prevH > 0) {
      const scaleX = nextW / prevW;
      const scaleY = this.fallHeight / prevH;
      for (const p of this.petals) {
        p.x *= scaleX;
        p.y *= scaleY;
      }
    }

    while (this.petals.length < targetCount) {
      this.petals.push(this.createPetal(true));
    }
    if (this.petals.length > targetCount) {
      this.petals.length = targetCount;
    }
  }

  syncBoxWidth(boxWidth: number, seedInitial = true) {
    const nextW = Math.max(0, Math.floor(boxWidth));
    if (nextW === this.boxWidth) return;
    if (nextW <= CORNER_INSET * 2 + 24) {
      this.boxWidth = nextW;
      this.perched = [];
      return;
    }

    if (this.boxWidth > CORNER_INSET * 2 + 24 && this.perched.length > 0) {
      const oldSpan = this.boxWidth - CORNER_INSET * 2;
      const newSpan = nextW - CORNER_INSET * 2;
      for (const p of this.perched) {
        const ratio = (p.localX - CORNER_INSET) / Math.max(1, oldSpan);
        p.localX = CORNER_INSET + Math.max(0, Math.min(1, ratio)) * newSpan;
      }
    } else if (seedInitial && !this.seeded) {
      this.seedInitialPerched(nextW);
      this.seeded = true;
    }

    this.boxWidth = nextW;
  }

  private pickVariant(allowLeaf = true): SpringPetalVariant {
    const roll = this.rng();
    if (allowLeaf && roll > 0.88) return 'leaf';
    return roll < 0.6 ? 'sakura' : 'pale';
  }

  private seedInitialPerched(boxWidth: number) {
    const span = boxWidth - CORNER_INSET * 2;
    const count = Math.max(5, Math.min(8, Math.round(boxWidth / 95)));
    for (let i = 0; i < count; i++) {
      const slot = (i + 0.25 + this.rng() * 0.5) / count;
      const localX = CORNER_INSET + slot * span;
      this.perched.push({
        localX,
        size: 6.5 + this.rng() * 3.8,
        variant: this.pickVariant(i % 4 === 2),
        angle: (this.rng() - 0.5) * 0.65,
        flipScale: 0.62 + this.rng() * 0.34,
        offsetY: 0.6 + this.rng() * 2.1,
        opacity: 0.82 + this.rng() * 0.16,
        age: this.rng() * 260,
        maxAge: 520 + this.rng() * 440,
      });
    }
  }

  private createPetal(randomY: boolean): FallingPetal {
    const depth = this.rng() ** 1.15;
    return {
      x: this.rng() * Math.max(1, this.width),
      y: randomY ? this.rng() * this.fallHeight : -8 - this.rng() * 22,
      vx: 0.22 + depth * 0.36 + this.rng() * 0.18,
      vy: 0.28 + depth * 0.4 + this.rng() * 0.12,
      size: 6.2 + depth * 4.4,
      variant: this.pickVariant(true),
      angle: this.rng() * Math.PI * 2,
      spin: (this.rng() - 0.5) * 0.045,
      flipPhase: this.rng() * Math.PI * 2,
      flipSpeed: 0.045 + this.rng() * 0.045,
      swayPhase: this.rng() * Math.PI * 2,
      swaySpeed: 0.014 + this.rng() * 0.012,
      swayAmp: 0.28 + depth * 0.36,
      opacity: 0.62 + depth * 0.34,
    };
  }

  private tryPerch(localX: number, petal: FallingPetal): boolean {
    if (this.perched.length >= MAX_PERCHED_PETALS) return false;
    if (localX <= CORNER_INSET + 4 || localX >= this.boxWidth - CORNER_INSET - 4) return false;

    // Prevent dense clumping at a single horizontal point so the border stays airy.
    let neighbors = 0;
    for (const existing of this.perched) {
      if (Math.abs(existing.localX - localX) < 18) neighbors++;
    }
    if (neighbors >= 2) return false;

    this.perched.push({
      localX,
      size: Math.max(6.2, petal.size * 0.94),
      variant: petal.variant,
      angle: (this.rng() - 0.5) * 0.72,
      flipScale: 0.58 + this.rng() * 0.38,
      offsetY: 0.5 + this.rng() * 2.2,
      opacity: Math.min(0.96, petal.opacity + 0.12),
      age: 0,
      maxAge: 460 + this.rng() * 440,
    });
    return true;
  }

  private launchPetal(
    x: number,
    y: number,
    size: number,
    variant: SpringPetalVariant,
    vx: number,
    vy: number,
    opacity: number,
  ) {
    if (this.bursts.length >= MAX_BURSTS) {
      this.bursts.shift();
    }
    this.bursts.push({
      x,
      y,
      vx,
      vy,
      size,
      variant,
      angle: this.rng() * Math.PI * 2,
      spin: (this.rng() - 0.5) * 0.12,
      flipPhase: this.rng() * Math.PI * 2,
      flipSpeed: 0.08 + this.rng() * 0.06,
      opacity,
      life: 0,
      maxLife: 48 + this.rng() * 34,
    });
  }

  private spawnMotes(x: number, y: number, count: number, gustVx: number) {
    for (let i = 0; i < count; i++) {
      if (this.motes.length >= MAX_MOTES) {
        this.motes.shift();
      }
      this.motes.push({
        x: x + (this.rng() - 0.5) * 28,
        y: y - this.rng() * 6,
        vx: gustVx * (0.4 + this.rng() * 0.7) + (this.rng() - 0.5) * 0.8,
        vy: -(0.6 + this.rng() * 1.4),
        r: 1.2 + this.rng() * 1.6,
        tint: this.rng() < 0.65 ? 'pink' : 'mint',
        opacity: 0.55 + this.rng() * 0.32,
        life: 0,
        maxLife: 34 + this.rng() * 26,
      });
    }
  }

  shake(box: BoxRect | null, kind: 'type' | 'send' = 'type') {
    if (!box || box.width <= CORNER_INSET * 2 + 24) return;
    this.syncBoxWidth(box.width, true);

    if (kind === 'send') {
      // Gentle left-to-right spring gust sweeps most perched petals diagonally aloft.
      const keepCount = Math.min(2, Math.floor(this.perched.length * 0.18));
      while (this.perched.length > keepCount) {
        const idx = Math.floor(this.rng() * this.perched.length);
        const [p] = this.perched.splice(idx, 1);
        this.launchPetal(
          box.left + p.localX,
          box.top - p.offsetY,
          p.size,
          p.variant,
          1.4 + this.rng() * 2.1,
          -(1.55 + this.rng() * 1.85),
          p.opacity,
        );
      }
      const gustAnchors = 4;
      for (let i = 0; i < gustAnchors; i++) {
        const ax =
          box.left + CORNER_INSET + ((i + 0.5) / gustAnchors) * (box.width - CORNER_INSET * 2);
        this.spawnMotes(ax, box.top - 2, 3, 1.5);
      }
      return;
    }

    // Typing gently startles 2-4 perched petals into a short fluttering hop.
    const liftCount = Math.min(this.perched.length, 2 + Math.floor(this.rng() * 2));
    for (let i = 0; i < liftCount; i++) {
      const idx = Math.floor(this.rng() * this.perched.length);
      const [p] = this.perched.splice(idx, 1);
      this.launchPetal(
        box.left + p.localX,
        box.top - p.offsetY,
        p.size,
        p.variant,
        0.55 + (this.rng() - 0.3) * 1.5,
        -(1.15 + this.rng() * 1.35),
        p.opacity,
      );
    }

    // Even when the edge is momentarily bare, emit 1-2 stray flutter petals from near the rim.
    if (liftCount === 0) {
      const localX = CORNER_INSET + this.rng() * (box.width - CORNER_INSET * 2);
      this.launchPetal(
        box.left + localX,
        box.top - 2,
        7 + this.rng() * 2.5,
        this.pickVariant(false),
        0.6 + this.rng() * 1.1,
        -(1.1 + this.rng() * 1.1),
        0.85,
      );
    }
  }

  step(dtNorm: number, box: BoxRect | null) {
    const dt = Math.max(0, Math.min(2.4, dtNorm));
    if (dt === 0) return;

    if (box) {
      this.syncBoxWidth(box.width, true);
    }

    // 1. Age perched petals and gently blow older ones away on the spring breeze.
    for (let i = this.perched.length - 1; i >= 0; i--) {
      const p = this.perched[i];
      p.age += dt;
      if (p.age >= p.maxAge && box) {
        this.perched.splice(i, 1);
        this.launchPetal(
          box.left + p.localX,
          box.top - p.offsetY,
          p.size,
          p.variant,
          0.95 + this.rng() * 0.9,
          -(0.55 + this.rng() * 0.55),
          p.opacity,
        );
      }
    }

    // 2. Update falling petals.
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      const prevY = p.y;
      p.swayPhase += p.swaySpeed * dt;
      p.flipPhase += p.flipSpeed * dt;
      p.angle += p.spin * dt;

      const swayX = Math.sin(p.swayPhase) * p.swayAmp;
      p.x += (p.vx + swayX) * dt;
      p.y += p.vy * dt;

      if (p.x > this.width + 12) p.x = -10;
      else if (p.x < -12) p.x = this.width + 10;

      if (box && prevY <= box.top + 3 && p.y >= box.top - 1) {
        const localX = p.x - box.left;
        if (this.tryPerch(localX, p)) {
          this.petals[i] = this.createPetal(false);
          continue;
        }
      }

      if (p.y > this.height + 14) {
        this.petals[i] = this.createPetal(false);
      }
    }

    // 3. Update startled bursting petals.
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life += dt;
      b.flipPhase += b.flipSpeed * dt;
      b.angle += b.spin * dt;
      b.vy += GRAVITY * dt;
      b.vx = b.vx * Math.pow(0.988, dt) + 0.018 * dt;
      b.x += (b.vx + Math.sin(b.flipPhase) * 0.28) * dt;
      b.y += b.vy * dt;

      if (b.life >= b.maxLife || b.y > this.height + 18 || b.x > this.width + 24) {
        this.bursts.splice(i, 1);
      }
    }

    // 4. Update sunlit pollen motes.
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.vx *= Math.pow(0.96, dt);
      m.vy *= Math.pow(0.95, dt);
      if (m.life >= m.maxLife) {
        this.motes.splice(i, 1);
      }
    }
  }
}
