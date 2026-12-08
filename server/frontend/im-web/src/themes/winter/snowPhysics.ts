export interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  windAmp: number;
  windSpeed: number;
  phase: number;
  opacity: number;
}

export interface SplashFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  opacity: number;
  life: number;
  maxLife: number;
  bounced: boolean;
}

export const CORNER_INSET = 15;
export const EDGE_TAPER = 22;
export const MAX_PILE_HEIGHT = 5.5;
const GRAVITY = 0.095;
const MAX_SPLASHES = 140;

export class SnowSimulation {
  width = 0;
  height = 0;
  private fallHeight = 0;
  pile = new Float32Array(0);
  flakes: Flake[] = [];
  splashes: SplashFlake[] = [];
  private rng: () => number;
  private seeded = false;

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

    // The snowfall density belongs to the air above the editor, not its textarea height.
    const targetCount = Math.max(18, Math.min(58, Math.round((nextW * this.fallHeight) / 2200)));

    if (this.flakes.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        this.flakes.push(this.createFlake(true));
      }
      return;
    }

    if (prevW > 0 && prevH > 0) {
      const scaleX = nextW / prevW;
      const scaleY = this.fallHeight / prevH;
      for (const flake of this.flakes) {
        flake.x *= scaleX;
        flake.y *= scaleY;
      }
    }

    while (this.flakes.length < targetCount) {
      this.flakes.push(this.createFlake(true));
    }
    if (this.flakes.length > targetCount) {
      this.flakes.length = targetCount;
    }
  }

  syncBoxWidth(boxWidth: number, seedInitial = true) {
    const nextLen = Math.max(0, Math.floor(boxWidth));
    if (nextLen === this.pile.length) return;
    if (nextLen <= CORNER_INSET * 2 + 8) {
      this.pile = new Float32Array(nextLen);
      return;
    }

    const nextPile = new Float32Array(nextLen);
    if (this.pile.length > CORNER_INSET * 2 + 8) {
      // Resample existing snowbank smoothly on resize.
      const oldSpan = this.pile.length - 1;
      const newSpan = nextLen - 1;
      for (let i = CORNER_INSET; i < nextLen - CORNER_INSET; i++) {
        const src = (i / newSpan) * oldSpan;
        const i0 = Math.floor(src);
        const i1 = Math.min(oldSpan, i0 + 1);
        const t = src - i0;
        nextPile[i] = (this.pile[i0] * (1 - t) + this.pile[i1] * t) * this.edgeFactor(i, nextLen);
      }
    } else if (seedInitial && !this.seeded) {
      this.seedOrganicDrift(nextPile);
      this.seeded = true;
    }

    this.pile = nextPile;
  }

  private edgeFactor(idx: number, len = this.pile.length): number {
    const distLeft = idx - CORNER_INSET;
    const distRight = len - 1 - CORNER_INSET - idx;
    const minDist = Math.min(distLeft, distRight);
    if (minDist <= 0) return 0;
    if (minDist >= EDGE_TAPER) return 1;
    const t = minDist / EDGE_TAPER;
    return t * t * (3 - 2 * t);
  }

  private seedOrganicDrift(target: Float32Array) {
    const len = target.length;
    const p1 = this.rng() * Math.PI * 2;
    const p2 = this.rng() * Math.PI * 2;
    const p3 = this.rng() * Math.PI * 2;
    for (let i = CORNER_INSET; i < len - CORNER_INSET; i++) {
      const wave =
        1.9 +
        Math.sin(i * 0.045 + p1) * 0.5 +
        Math.sin(i * 0.19 + p2) * 0.4 +
        Math.cos(i * 0.47 + p3) * 0.25 +
        (this.rng() - 0.5) * 0.28;
      target[i] = Math.max(0, wave * this.edgeFactor(i, len));
    }
    this.relaxPile(target);
  }

  private createFlake(randomY: boolean): Flake {
    const depth = this.rng() ** 1.3; // Mostly fine distant snow, with a few larger near flakes.
    const r = 0.5 + depth * 1.3;
    return {
      x: this.rng() * Math.max(1, this.width),
      y: randomY ? this.rng() * this.fallHeight : -4 - this.rng() * 18,
      r,
      vy: 0.23 + depth * 0.45 + this.rng() * 0.1,
      windAmp: 0.08 + depth * 0.16,
      windSpeed: 0.004 + this.rng() * 0.006,
      phase: this.rng() * Math.PI * 2,
      opacity: 0.35 + depth * 0.5,
    };
  }

  depositSnow(localX: number, amount: number) {
    const len = this.pile.length;
    if (len <= CORNER_INSET * 2) return;
    const center = Math.round(localX);
    const radius = 4;
    for (let d = -radius; d <= radius; d++) {
      const idx = center + d;
      if (idx <= CORNER_INSET || idx >= len - CORNER_INSET) continue;
      const kernel = 0.5 * (1 + Math.cos((d / radius) * Math.PI));
      const next = this.pile[idx] + amount * kernel * this.edgeFactor(idx, len);
      this.pile[idx] = Math.min(MAX_PILE_HEIGHT, next);
    }
    this.relaxRange(
      Math.max(CORNER_INSET + 1, center - radius - 2),
      Math.min(len - CORNER_INSET - 2, center + radius + 2),
    );
  }

  private relaxPile(arr: Float32Array = this.pile) {
    if (arr.length <= CORNER_INSET * 2 + 4) return;
    this.relaxRange(CORNER_INSET + 1, arr.length - CORNER_INSET - 2, arr);
  }

  private relaxRange(start: number, end: number, arr: Float32Array = this.pile) {
    // Granular angle-of-repose relaxation preserves bumpy snow drifts while preventing sharp spikes.
    const maxSlope = 0.72;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = start; i <= end; i++) {
        const diff = arr[i] - arr[i + 1];
        if (Math.abs(diff) > maxSlope) {
          const shift = (Math.abs(diff) - maxSlope) * 0.45 * Math.sign(diff);
          arr[i] -= shift;
          arr[i + 1] += shift;
        }
      }
    }
  }

  totalPileMass(): number {
    let sum = 0;
    for (let i = 0; i < this.pile.length; i++) sum += this.pile[i];
    return sum;
  }

  shake(box: BoxRect | null, kind: 'type' | 'send' = 'type') {
    const len = this.pile.length;
    if (!box || len <= CORNER_INSET * 2 + 8) return;

    const isSend = kind === 'send';
    const settleScale = isSend ? 0.66 : 0.986;
    const settleFlat = isSend ? 0.28 : 0.008;

    // Collect candidate indices that currently hold snow so bounces originate from visible snowbanks.
    const candidates: number[] = [];
    for (let i = CORNER_INSET + 6; i < len - CORNER_INSET - 6; i += 4) {
      if (this.pile[i] > 0.22) candidates.push(i);
    }

    const spotCount = isSend ? 6 : 2 + Math.floor(this.rng() * 2);
    const chosenSpots: Array<{ idx: number; height: number }> = [];

    for (let s = 0; s < spotCount; s++) {
      let idx: number;
      if (candidates.length > 0) {
        // Pick two random snow-covered candidates and prefer the thicker drift.
        const a = candidates[Math.floor(this.rng() * candidates.length)];
        const b = candidates[Math.floor(this.rng() * candidates.length)];
        idx = this.pile[a] >= this.pile[b] ? a : b;
      } else {
        idx = CORNER_INSET + 8 + Math.floor(this.rng() * Math.max(1, len - (CORNER_INSET + 8) * 2));
      }
      chosenSpots.push({ idx, height: this.pile[idx] });

      // Carve a soft crater at the shaken spot.
      const radius = isSend ? 20 : 9;
      const depth = isSend ? 1.45 : 0.28 + this.rng() * 0.2;
      for (let d = -radius; d <= radius; d++) {
        const p = idx + d;
        if (p <= CORNER_INSET || p >= len - CORNER_INSET) continue;
        const kernel = 0.5 * (1 + Math.cos((d / radius) * Math.PI));
        this.pile[p] = Math.max(0, this.pile[p] - depth * kernel);
      }
    }

    // Gentle global vibration settle across the entire ridge.
    for (let i = CORNER_INSET; i < len - CORNER_INSET; i++) {
      if (this.pile[i] > 0) {
        this.pile[i] = Math.max(0, this.pile[i] * settleScale - settleFlat);
      }
    }
    this.relaxPile();

    // Launch upward-bouncing snow particles from the shaken spots.
    for (const spot of chosenSpots) {
      if (spot.height < 0.12) continue;
      const strength = Math.min(1.25, 0.45 + spot.height / 6);
      const burstCount = isSend ? 4 + Math.floor(this.rng() * 3) : 2 + Math.floor(this.rng() * 3);

      for (let k = 0; k < burstCount; k++) {
        if (this.splashes.length >= MAX_SPLASHES) {
          this.splashes.shift();
        }
        const jitterX = (this.rng() - 0.5) * 14;
        const maxLife = 26 + Math.floor(this.rng() * 20);
        this.splashes.push({
          x: box.left + spot.idx + jitterX,
          y: box.top - spot.height * 0.85,
          vx: (this.rng() - 0.5) * (isSend ? 3.4 : 2.35),
          vy: -(1.35 + this.rng() * (isSend ? 2.85 : 2.05)) * strength,
          r: 0.5 + this.rng() * 0.95,
          opacity: 0.55 + this.rng() * 0.3,
          life: 0,
          maxLife,
          bounced: false,
        });
      }
    }
  }

  step(dtNorm: number, box: BoxRect | null) {
    const dt = Math.max(0, Math.min(2.4, dtNorm));
    if (box) {
      this.syncBoxWidth(box.width, true);
    }

    const pileLen = this.pile.length;
    // Slow settling keeps long-running snowfall from turning the ridge into a flat white bar.
    const settling = Math.pow(0.99985, dt);
    for (let i = CORNER_INSET; i < pileLen - CORNER_INSET; i++) {
      this.pile[i] *= settling;
    }

    // 1. Update falling snowflakes
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      const prevY = f.y;
      f.phase += f.windSpeed * dt;
      f.y += f.vy * dt;
      f.x += Math.sin(f.phase) * f.windAmp * dt;

      if (f.x < -6) f.x = this.width + 5;
      else if (f.x > this.width + 6) f.x = -5;

      if (box && pileLen > CORNER_INSET * 2) {
        const localX = Math.round(f.x - box.left);
        if (localX > CORNER_INSET && localX < pileLen - CORNER_INSET) {
          const surfaceY = box.top - this.pile[localX];
          if (prevY <= surfaceY + 4 && f.y >= surfaceY) {
            this.depositSnow(localX, 0.18 + f.r * 0.16);
            this.flakes[i] = this.createFlake(false);
            continue;
          }
        }
      }

      if (f.y > this.height + 8) {
        this.flakes[i] = this.createFlake(false);
      }
    }

    // 2. Update bouncing splash particles
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += GRAVITY * dt;
      s.vx *= Math.pow(0.985, dt);

      if (box && !s.bounced && s.vy > 0) {
        const localX = Math.round(s.x - box.left);
        if (localX > CORNER_INSET && localX < pileLen - CORNER_INSET) {
          const surfaceY = box.top - this.pile[localX];
          if (s.y >= surfaceY) {
            s.y = surfaceY;
            s.vy = -s.vy * 0.34;
            s.vx *= 0.72;
            s.bounced = true;
          }
        }
      }

      if (s.life >= s.maxLife || s.y > this.height + 12) {
        this.splashes.splice(i, 1);
      }
    }
  }
}
