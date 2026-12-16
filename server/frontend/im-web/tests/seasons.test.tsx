import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Participant } from '../src/api/types';
import { Composer } from '../src/features/chat/Composer';
import { AUTUMN_BACKDROP_ASSET } from '../src/themes/autumn/backdropAsset';
import {
  AutumnGroundBurstSimulation,
  isPointOnAutumnSlope,
  shouldTriggerAutumnSlopeClick,
} from '../src/themes/autumn/BackdropEffect';
import {
  AutumnLeafSimulation,
  MAX_RESTING_LEAVES,
  type BoxRect as AutumnBoxRect,
} from '../src/themes/autumn/leafPhysics';
import { getTheme, isThemeAvailable, THEME_STORAGE_KEY } from '../src/themes/registry';
import { SPRING_BACKDROP_ASSET } from '../src/themes/spring/backdropAsset';
import {
  isPointOnSpringMeadow,
  shouldTriggerSpringMeadowClick,
  SpringGroundBurstSimulation,
} from '../src/themes/spring/BackdropEffect';
import {
  MAX_PERCHED_PETALS,
  SpringPetalSimulation,
  type BoxRect as SpringBoxRect,
} from '../src/themes/spring/petalPhysics';
import { SUMMER_BACKDROP_ASSET } from '../src/themes/summer/backdropAsset';
import {
  isPointOnSummerWater,
  shouldTriggerSummerWaterClick,
  SummerWaterRippleSimulation,
} from '../src/themes/summer/BackdropEffect';
import {
  MAX_PERCHED_FIREFLIES,
  SummerFireflySimulation,
  type BoxRect as SummerBoxRect,
} from '../src/themes/summer/fireflyPhysics';
import { ThemeProvider } from '../src/themes/ThemeContext';
import { testID } from './ids';

function createDeterministicRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

const people: Participant[] = [
  { participant_id: testID(1), kind: 'human', name: '夜千星', created_at: 1 },
  { participant_id: testID(2), kind: 'agent', name: 'Mia', created_at: 1 },
];

describe('spring, summer, and autumn seasonal themes (v3 spec)', () => {
  beforeEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    delete document.documentElement.dataset.theme;
  });

  it('registers spring (light), summer (blue-hour dark), and autumn (chestnut-dusk dark) with replaceable backdrop slots', () => {
    const spring = getTheme('spring');
    const summer = getTheme('summer');
    const autumn = getTheme('autumn');

    expect(isThemeAvailable(spring)).toBe(true);
    expect(isThemeAvailable(summer)).toBe(true);
    expect(isThemeAvailable(autumn)).toBe(true);

    expect(spring.colorScheme).toBe('light');
    expect(spring.themeColor).toBe('#fdf8f9');
    expect(summer.colorScheme).toBe('dark');
    expect(summer.themeColor).toBe('#102233');
    expect(autumn.colorScheme).toBe('dark');
    expect(autumn.themeColor).toBe('#1d1410');

    // Backdrop assets wire the final 1416x560 WebP paintings with 33-sample contours
    for (const asset of [SPRING_BACKDROP_ASSET, SUMMER_BACKDROP_ASSET, AUTUMN_BACKDROP_ASSET]) {
      expect(asset.groundContour).toHaveLength(33);
      expect(asset.warmFocalRange[0]).toBeLessThan(asset.warmFocalRange[1]);
      expect(asset.expectedAssetFile).toMatch(/\.webp$/);
      expect(asset.isPlaceholder).toBe(false);
      expect(asset.imageUrl).toBeTruthy();
      expect(asset.imageUrl).toContain('.webp');
    }
  });

  it('simulates Spring sakura petal flight, discrete perching cap, typing/send gusts, and meadow click bursts', () => {
    const sim = new SpringPetalSimulation(createDeterministicRng(17));
    sim.resizeViewport(800, 220, 124);
    const initialCoords = sim.petals.map(({ x, y }) => ({ x, y }));

    // Multiline editor expansion preserves the localized air-band positions
    sim.resizeViewport(800, 420, 124);
    expect(sim.petals.map(({ x, y }) => ({ x, y }))).toEqual(initialCoords);

    // Zero-time frame does not advance state
    const box: SpringBoxRect = { left: 18, top: 124, width: 600, height: 96 };
    sim.step(0, box);
    expect(sim.petals.map(({ x, y }) => ({ x, y }))).toEqual(initialCoords);

    // Prolonged gentle snowfall of petals caps discrete perched count cleanly
    for (let frame = 0; frame < 600; frame++) sim.step(1, box);
    expect(sim.perched.length).toBeGreaterThan(0);
    expect(sim.perched.length).toBeLessThanOrEqual(MAX_PERCHED_PETALS);

    // Typing and sending lift perched petals upward
    const burstsBeforeType = sim.bursts.length;
    sim.shake(box, 'type');
    const newlyLifted = sim.bursts.slice(burstsBeforeType);
    expect(newlyLifted.length).toBeGreaterThan(0);
    expect(newlyLifted.every((b) => b.vy < 0)).toBe(true);

    const beforeSend = sim.perched.length;
    sim.shake(box, 'send');
    expect(sim.perched.length).toBeLessThanOrEqual(Math.max(2, beforeSend));
    expect(sim.motes.length).toBeGreaterThan(0);

    // Backdrop meadow hit-testing & click burst settles to idle
    expect(isPointOnSpringMeadow(240, 120, 1440, 900)).toBe(false);
    expect(isPointOnSpringMeadow(880, 820, 1440, 900)).toBe(true);

    const wrapper = document.createElement('div');
    wrapper.className = 'workspace-layout';
    wrapper.innerHTML = `<div class="message-scroll"><div class="message-bubble">春风</div></div>`;
    document.body.appendChild(wrapper);
    expect(shouldTriggerSpringMeadowClick(wrapper.querySelector('.message-scroll'))).toBe(true);
    expect(shouldTriggerSpringMeadowClick(wrapper.querySelector('.message-bubble'))).toBe(false);
    wrapper.remove();

    const burst = new SpringGroundBurstSimulation(createDeterministicRng(29));
    expect(burst.isActive).toBe(false);
    burst.spawnBurst(400, 780, 1440, 900);
    expect(burst.isActive).toBe(true);
    expect(burst.petals.length).toBeGreaterThanOrEqual(16);
    expect(burst.petals.some((p) => p.warm)).toBe(true);
    for (let frame = 0; frame < 160; frame++) burst.step(1);
    expect(burst.isActive).toBe(false);
  });

  it('simulates Summer firefly wandering, rim perching, send glow-wave scatter, and water ripples with startled fireflies', () => {
    const sim = new SummerFireflySimulation(createDeterministicRng(31));
    sim.resizeViewport(800, 220, 124);
    const initialCoords = sim.fireflies.map(({ x, y }) => ({ x, y }));

    sim.resizeViewport(800, 420, 124);
    expect(sim.fireflies.map(({ x, y }) => ({ x, y }))).toEqual(initialCoords);

    const box: SummerBoxRect = { left: 18, top: 124, width: 600, height: 96 };
    sim.step(0, box);
    expect(sim.fireflies.map(({ x, y }) => ({ x, y }))).toEqual(initialCoords);

    for (let frame = 0; frame < 500; frame++) sim.step(1, box);
    expect(sim.perchedCount).toBeLessThanOrEqual(MAX_PERCHED_FIREFLIES);

    sim.disturb(box, 'type');
    expect(sim.sparkles.length).toBeGreaterThan(0);

    sim.disturb(box, 'send');
    expect(sim.waves.length).toBeGreaterThan(0);
    expect(sim.fireflies.some((f) => f.mode === 'scatter')).toBe(true);

    // Backdrop water contour hit-testing & ripple + droplet + firefly burst settles cleanly
    expect(isPointOnSummerWater(400, 140, 1440, 900)).toBe(false);
    expect(isPointOnSummerWater(780, 810, 1440, 900)).toBe(true);

    const wrapper = document.createElement('div');
    wrapper.className = 'workspace-layout';
    wrapper.innerHTML = `<div class="message-scroll"><button type="button">btn</button></div>`;
    document.body.appendChild(wrapper);
    expect(shouldTriggerSummerWaterClick(wrapper.querySelector('.message-scroll'))).toBe(true);
    expect(shouldTriggerSummerWaterClick(wrapper.querySelector('button'))).toBe(false);
    wrapper.remove();

    const rippleSim = new SummerWaterRippleSimulation(createDeterministicRng(53));
    expect(rippleSim.isActive).toBe(false);
    // Click near warm pier lantern reflection (u ≈ 0.27)
    rippleSim.spawnBurst(390, 800, 1440, 900);
    expect(rippleSim.isActive).toBe(true);
    expect(rippleSim.ripples).toHaveLength(3);
    expect(rippleSim.ripples.some((r) => r.warm)).toBe(true);
    expect(rippleSim.droplets.length).toBeGreaterThanOrEqual(6);
    expect(rippleSim.fireflies.length).toBeGreaterThanOrEqual(3);

    for (let frame = 0; frame < 240; frame++) rippleSim.step(1);
    expect(rippleSim.isActive).toBe(false);
  });

  it('simulates Autumn pendulum leaf descent, rim resting cap, typing rustle/send cross-breeze, and slope click bursts', () => {
    const sim = new AutumnLeafSimulation(createDeterministicRng(71));
    sim.resizeViewport(800, 220, 124);
    const initialCoords = sim.leaves.map(({ x, y }) => ({ x, y }));

    sim.resizeViewport(800, 420, 124);
    expect(sim.leaves.map(({ x, y }) => ({ x, y }))).toEqual(initialCoords);

    const box: AutumnBoxRect = { left: 18, top: 124, width: 600, height: 96 };
    sim.step(0, box);
    expect(sim.leaves.map(({ x, y }) => ({ x, y }))).toEqual(initialCoords);

    for (let frame = 0; frame < 600; frame++) sim.step(1, box);
    expect(sim.resting.length).toBeGreaterThan(0);
    expect(sim.resting.length).toBeLessThanOrEqual(MAX_RESTING_LEAVES);

    const sweptBeforeType = sim.swept.length;
    sim.shake(box, 'type');
    const newlySwept = sim.swept.slice(sweptBeforeType);
    expect(newlySwept.length).toBeGreaterThan(0);
    expect(newlySwept.every((s) => s.vy < 0)).toBe(true);

    sim.shake(box, 'send');
    expect(sim.dust.length).toBeGreaterThan(0);

    // Backdrop slope contour hit-testing & leaf burst settles cleanly
    expect(isPointOnAutumnSlope(420, 120, 1440, 900)).toBe(false);
    expect(isPointOnAutumnSlope(860, 820, 1440, 900)).toBe(true);

    const wrapper = document.createElement('div');
    wrapper.className = 'workspace-layout';
    wrapper.innerHTML = `<div class="message-scroll"><div class="composer"></div></div>`;
    document.body.appendChild(wrapper);
    expect(shouldTriggerAutumnSlopeClick(wrapper.querySelector('.message-scroll'))).toBe(true);
    expect(shouldTriggerAutumnSlopeClick(wrapper.querySelector('.composer'))).toBe(false);
    wrapper.remove();

    const burst = new AutumnGroundBurstSimulation(createDeterministicRng(83));
    expect(burst.isActive).toBe(false);
    burst.spawnBurst(380, 790, 1440, 900);
    expect(burst.isActive).toBe(true);
    expect(burst.leaves.length).toBeGreaterThanOrEqual(14);
    expect(burst.leaves.some((l) => l.warm)).toBe(true);
    for (let frame = 0; frame < 160; frame++) burst.step(1);
    expect(burst.isActive).toBe(false);
  });

  it.each([
    {
      id: 'spring' as const,
      expectedScheme: 'light',
      backdropSelector: '.spring-backdrop-art',
      backdropFxSelector: '.spring-backdrop-fx',
      surfaceSelector: '.composer-spring-surface',
      stageSelector: '.chat-spring-canvas',
      sampleText: '樱花开了',
    },
    {
      id: 'summer' as const,
      expectedScheme: 'dark',
      backdropSelector: '.summer-backdrop-art',
      backdropFxSelector: '.summer-backdrop-fx',
      surfaceSelector: '.composer-summer-surface',
      stageSelector: '.chat-summer-canvas',
      sampleText: '流萤起舞',
    },
    {
      id: 'autumn' as const,
      expectedScheme: 'dark',
      backdropSelector: '.autumn-backdrop-art',
      backdropFxSelector: '.autumn-backdrop-fx',
      surfaceSelector: '.composer-autumn-surface',
      stageSelector: '.chat-autumn-canvas',
      sampleText: '红叶飘落',
    },
  ])(
    'mounts $id backdrop and composer effects and handles typing/sending interactions',
    async ({
      id,
      expectedScheme,
      backdropSelector,
      backdropFxSelector,
      surfaceSelector,
      stageSelector,
      sampleText,
    }) => {
      vi.spyOn(api, 'send').mockResolvedValue({
        message_seq: 1,
        message_id: testID(101),
        conversation_id: testID(12),
        sender_id: testID(1),
        content: sampleText,
        created_at: 1,
        mentioned_agent_ids: [],
        quoted_message_id: null,
      });
      const onInteraction = vi.fn();
      const user = userEvent.setup();

      render(
        <ThemeProvider initialThemeId={id}>
          <Composer
            conversationId={testID(12)}
            group={false}
            members={people}
            participants={people}
            quote={null}
            setQuote={() => {}}
            onSent={() => {}}
            disabled={false}
            onInteraction={onInteraction}
          />
        </ThemeProvider>,
      );

      expect(document.documentElement.dataset.theme).toBe(id);
      expect(document.documentElement.style.colorScheme).toBe(expectedScheme);

      await waitFor(() => {
        const backdropArt = document.querySelector<HTMLElement>(backdropSelector);
        expect(backdropArt).toBeTruthy();
        expect(backdropArt?.dataset.placeholder).toBeUndefined();
        expect(backdropArt?.style.backgroundImage).toContain('.webp');
        expect(document.querySelector(backdropFxSelector)).toBeTruthy();
        expect(document.querySelector(surfaceSelector)).toBeTruthy();
        expect(document.querySelector(stageSelector)).toBeTruthy();
      });

      const input = screen.getByRole('textbox', { name: '消息内容' });
      await user.type(input, sampleText);
      expect(onInteraction).toHaveBeenCalledWith('type');

      await user.keyboard('{Enter}');
      await waitFor(() => expect(onInteraction).toHaveBeenCalledWith('send'));
    },
  );
});
