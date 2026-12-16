export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type AutumnLeafKind = 'maple-crimson' | 'maple-amber' | 'ginkgo-gold';

export interface FallingLeaf {
  x: number;
  y: number;
  baseVy: number;
  driftVx: number;
  size: number;
  kind: AutumnLeafKind;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  tiltAmp: number;
  flipPhase: number;
  flipSpeed: number;
  opacity: number;
}

export interface RestingLeaf {
  /** Horizontal offset relative to `box.left`. */
  localX: number;
  size: number;
  kind: AutumnLeafKind;
  angle: number;
  offsetY: number;
  rustleOffset: number;
  rustleAngle: number;
  opacity: number;
  age: number;
  maxAge: number;
}

export interface SweptLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  kind: AutumnLeafKind;
  angle: number;
  spin: number;
  flipPhase: number;
  flipSpeed: number;
  opacity: number;
  life: number;
  maxLife: number;
}

export interface AutumnDustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  opacity: number;
  life: number;
  maxLife: number;
}

export const CORNER_INSET = 16;
export const MAX_RESTING_LEAVES = 13;
const MAX_SWEPT = 110;
const MAX_DUST = 60;
const GRAVITY = 0.058;

export class AutumnLeafSimulation {
  width = 0;
  height = 0;
  private fallHeight = 0;
  private boxWidth = 0;
  private seeded = false;
  leaves: FallingLeaf[] = [];
  resting: RestingLeaf[] = [];
  swept: SweptLeaf[] = [];
  dust: AutumnDustMote[] = [];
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

    const targetCount = Math.max(10, Math.min(26, Math.round((nextW * this.fallHeight) / 4400)));

    if (this.leaves.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        this.leaves.push(this.createLeaf(true));
      }
      return;
    }

    if (prevW > 0 && prevH > 0) {
      const scaleX = nextW / prevW;
      const scaleY = this.fallHeight / prevH;
      for (const leaf of this.leaves) {
        leaf.x *= scaleX;
        leaf.y *= scaleY;
      }
    }

    while (this.leaves.length < targetCount) {
      this.leaves.push(this.createLeaf(true));
    }
    if (this.leaves.length > targetCount) {
      this.leaves.length = targetCount;
    }
  }

  syncBoxWidth(boxWidth: number, seedInitial = true) {
    const nextW = Math.max(0, Math.floor(boxWidth));
    if (nextW === this.boxWidth) return;
    if (nextW <= CORNER_INSET * 2 + 24) {
      this.boxWidth = nextW;
      this.resting = [];
      return;
    }

    if (this.boxWidth > CORNER_INSET * 2 + 24 && this.resting.length > 0) {
      const oldSpan = this.boxWidth - CORNER_INSET * 2;
      const newSpan = nextW - CORNER_INSET * 2;
      for (const r of this.resting) {
        const ratio = (r.localX - CORNER_INSET) / Math.max(1, oldSpan);
        r.localX = CORNER_INSET + Math.max(0, Math.min(1, ratio)) * newSpan;
      }
    } else if (seedInitial && !this.seeded) {
      this.seedInitialResting(nextW);
      this.seeded = true;
    }

    this.boxWidth = nextW;
  }

  private pickKind(): AutumnLeafKind {
    const roll = this.rng();
    if (roll < 0.42) return 'maple-crimson';
    if (roll < 0.72) return 'maple-amber';
    return 'ginkgo-gold';
  }

  private seedInitialResting(boxWidth: number) {
    const span = boxWidth - CORNER_INSET * 2;
    // Gently favor natural leaf accumulation near the left & right shoulders of the composer
    const anchors = [0.08, 0.17, 0.34, 0.64, 0.82, 0.91];
    for (const anchor of anchors) {
      const jitter = (this.rng() - 0.5) * 0.06;
      const clamped = Math.max(0.04, Math.min(0.96, anchor + jitter));
      this.resting.push({
        localX: CORNER_INSET + clamped * span,
        size: 8.4 + this.rng() * 3.8,
        kind: this.pickKind(),
        angle: (this.rng() - 0.5) * 0.85,
        offsetY: 1 + this.rng() * 2.4,
        rustleOffset: 0,
        rustleAngle: 0,
        opacity: 0.82 + this.rng() * 0.16,
        age: this.rng() * 260,
        maxAge: 580 + this.rng() * 440,
      });
    }
  }

  private createLeaf(randomY: boolean): FallingLeaf {
    const depth = this.rng() ** 1.1;
    return {
      x: this.rng() * Math.max(1, this.width),
      y: randomY ? this.rng() * this.fallHeight : -10 - this.rng() * 24,
      baseVy: 0.36 + depth * 0.42 + this.rng() * 0.12,
      driftVx: 0.12 + this.rng() * 0.2,
      size: 8.2 + depth * 4.8,
      kind: this.pickKind(),
      swayPhase: this.rng() * Math.PI * 2,
      swaySpeed: 0.028 + this.rng() * 0.02,
      swayAmp: 0.65 + depth * 0.55,
      tiltAmp: 0.48 + this.rng() * 0.32,
      flipPhase: this.rng() * Math.PI * 2,
      flipSpeed: 0.035 + this.rng() * 0.035,
      opacity: 0.68 + depth * 0.3,
    };
  }

  private tryRest(localX: number, leaf: FallingLeaf): boolean {
    if (this.resting.length >= MAX_RESTING_LEAVES) return false;
    if (localX <= CORNER_INSET + 5 || localX >= this.boxWidth - CORNER_INSET - 5) return false;

    let neighbors = 0;
    for (const r of this.resting) {
      if (Math.abs(r.localX - localX) < 22) neighbors++;
    }
    if (neighbors >= 2) return false;

    this.resting.push({
      localX,
      size: Math.max(8, leaf.size * 0.94),
      kind: leaf.kind,
      angle: (this.rng() - 0.5) * 0.9,
      offsetY: 0.8 + this.rng() * 2.5,
      rustleOffset: 0,
      rustleAngle: 0,
      opacity: Math.min(0.96, leaf.opacity + 0.1),
      age: 0,
      maxAge: 520 + this.rng() * 440,
    });
    return true;
  }

  private launchSwept(
    x: number,
    y: number,
    size: number,
    kind: AutumnLeafKind,
    vx: number,
    vy: number,
    opacity: number,
  ) {
    if (this.swept.length >= MAX_SWEPT) {
      this.swept.shift();
    }
    this.swept.push({
      x,
      y,
      vx,
      vy,
      size,
      kind,
      angle: this.rng() * Math.PI * 2,
      spin: (this.rng() - 0.5) * 0.14,
      flipPhase: this.rng() * Math.PI * 2,
      flipSpeed: 0.075 + this.rng() * 0.055,
      opacity,
      life: 0,
      maxLife: 48 + this.rng() * 34,
    });
  }

  private spawnDust(x: number, y: number, count: number, gustVx: number) {
    for (let i = 0; i < count; i++) {
      if (this.dust.length >= MAX_DUST) {
        this.dust.shift();
      }
      this.dust.push({
        x: x + (this.rng() - 0.5) * 28,
        y: y - this.rng() * 6,
        vx: gustVx * (0.4 + this.rng() * 0.7) + (this.rng() - 0.5) * 0.85,
        vy: -(0.55 + this.rng() * 1.3),
        r: 1.1 + this.rng() * 1.5,
        opacity: 0.55 + this.rng() * 0.34,
        life: 0,
        maxLife: 32 + this.rng() * 24,
      });
    }
  }

  shake(box: BoxRect | null, kind: 'type' | 'send' = 'type') {
    if (!box || box.width <= CORNER_INSET * 2 + 24) return;
    this.syncBoxWidth(box.width, true);

    if (kind === 'send') {
      // Crisp autumn cross-breeze sweeps nearly all resting leaves swirling sideways & upward
      const keepCount = Math.min(2, Math.floor(this.resting.length * 0.18));
      while (this.resting.length > keepCount) {
        const idx = Math.floor(this.rng() * this.resting.length);
        const [r] = this.resting.splice(idx, 1);
        this.launchSwept(
          box.left + r.localX,
          box.top - r.offsetY,
          r.size,
          r.kind,
          1.7 + this.rng() * 2.4,
          -(1.65 + this.rng() * 1.95),
          r.opacity,
        );
      }
      for (let i = 0; i < 4; i++) {
        const ax = box.left + CORNER_INSET + ((i + 0.5) / 4) * (box.width - CORNER_INSET * 2);
        this.spawnDust(ax, box.top - 2, 3, 1.8);
      }
      return;
    }

    // Typing rustles resting leaves and pops 1-2 loose into a short tumbling arc
    for (const r of this.resting) {
      r.rustleOffset = 1.6 + this.rng() * 2.2;
      r.rustleAngle = (this.rng() - 0.5) * 0.42;
    }

    const liftCount = Math.min(this.resting.length, 1 + Math.floor(this.rng() * 2));
    for (let i = 0; i < liftCount; i++) {
      const idx = Math.floor(this.rng() * this.resting.length);
      const [r] = this.resting.splice(idx, 1);
      this.launchSwept(
        box.left + r.localX,
        box.top - r.offsetY,
        r.size,
        r.kind,
        0.55 + (this.rng() - 0.35) * 1.7,
        -(1.25 + this.rng() * 1.35),
        r.opacity,
      );
    }

    if (liftCount === 0) {
      const localX = CORNER_INSET + this.rng() * (box.width - CORNER_INSET * 2);
      this.launchSwept(
        box.left + localX,
        box.top - 2,
        9 + this.rng() * 2.5,
        this.pickKind(),
        0.7 + this.rng() * 1.2,
        -(1.15 + this.rng() * 1.1),
        0.86,
      );
    }
  }

  step(dtNorm: number, box: BoxRect | null) {
    const dt = Math.max(0, Math.min(2.4, dtNorm));
    if (dt === 0) return;

    if (box) {
      this.syncBoxWidth(box.width, true);
    }

    // 1. Relax rustling resting leaves and gently blow old ones off the edge
    for (let i = this.resting.length - 1; i >= 0; i--) {
      const r = this.resting[i];
      r.age += dt;
      r.rustleOffset *= Math.pow(0.84, dt);
      r.rustleAngle *= Math.pow(0.86, dt);
      if (r.age >= r.maxAge && box) {
        this.resting.splice(i, 1);
        this.launchSwept(
          box.left + r.localX,
          box.top - r.offsetY,
          r.size,
          r.kind,
          1.05 + this.rng() * 0.95,
          -(0.5 + this.rng() * 0.55),
          r.opacity,
        );
      }
    }

    // 2. Pendulum-swaying falling leaves
    for (let i = 0; i < this.leaves.length; i++) {
      const leaf = this.leaves[i];
      const prevY = leaf.y;
      leaf.swayPhase += leaf.swaySpeed * dt;
      leaf.flipPhase += leaf.flipSpeed * dt;

      // Pendulum motion slows vertical descent near each horizontal turning point
      const swayCos = Math.cos(leaf.swayPhase);
      const swaySin = Math.sin(leaf.swayPhase);
      const vx = leaf.driftVx + swayCos * leaf.swayAmp;
      const vy = leaf.baseVy * (0.55 + 0.65 * Math.abs(swaySin));

      leaf.x += vx * dt;
      leaf.y += vy * dt;

      if (leaf.x > this.width + 14) leaf.x = -12;
      else if (leaf.x < -14) leaf.x = this.width + 12;

      if (box && prevY <= box.top + 3 && leaf.y >= box.top - 1) {
        const localX = leaf.x - box.left;
        if (this.tryRest(localX, leaf)) {
          this.leaves[i] = this.createLeaf(false);
          continue;
        }
      }

      if (leaf.y > this.height + 16) {
        this.leaves[i] = this.createLeaf(false);
      }
    }

    // 3. Swept tumbling leaves
    for (let i = this.swept.length - 1; i >= 0; i--) {
      const s = this.swept[i];
      s.life += dt;
      s.flipPhase += s.flipSpeed * dt;
      s.angle += s.spin * dt;
      s.vy += GRAVITY * dt;
      s.vx = s.vx * Math.pow(0.986, dt) + 0.02 * dt;
      s.x += (s.vx + Math.sin(s.flipPhase) * 0.34) * dt;
      s.y += s.vy * dt;

      if (s.life >= s.maxLife || s.y > this.height + 20 || s.x > this.width + 26) {
        this.swept.splice(i, 1);
      }
    }

    // 4. Warm golden autumn dust motes
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.life += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.pow(0.96, dt);
      d.vy *= Math.pow(0.95, dt);
      if (d.life >= d.maxLife) {
        this.dust.splice(i, 1);
      }
    }
  }
}
