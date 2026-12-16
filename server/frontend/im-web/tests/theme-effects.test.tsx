import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate, formatRelativeTimestamp, formatTime } from '../src/lib/format';
import {
  AutumnBackdropEffect,
  AutumnGroundBurstSimulation,
} from '../src/themes/autumn/BackdropEffect';
import { createEffectLoader, EffectBoundary, lazyEffect } from '../src/themes/lazyEffect';
import {
  SpringBackdropEffect,
  SpringGroundBurstSimulation,
} from '../src/themes/spring/BackdropEffect';
import {
  SummerBackdropEffect,
  SummerWaterRippleSimulation,
} from '../src/themes/summer/BackdropEffect';
import {
  SnowGroundBurstSimulation,
  WinterBackdropEffect,
} from '../src/themes/winter/BackdropEffect';

// Vitest stubs CSS modules, so read stylesheet sources directly.
const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const css = (path: string) => readFileSync(resolve(srcDir, path), 'utf8');
const messagesCss = css('features/chat/messages.css');
const settingsCss = css('features/settings/settings.css');
const navigationCss = css('styles/navigation.css');
const springCss = css('themes/spring/theme.css');
const summerCss = css('themes/summer/theme.css');
const autumnCss = css('themes/autumn/theme.css');
const winterCss = css('themes/winter/theme.css');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('decorative theme layers fail safely', () => {
  it('skips an effect whose chunk fails to load instead of blanking the app', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Broken = lazyEffect<Record<string, never>>(() =>
      Promise.reject(new Error('chunk failed')),
    );
    const { container } = render(
      <div>
        <EffectBoundary>
          <Broken />
        </EffectBoundary>
        <p>聊天正文</p>
      </div>,
    );
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.getByText('聊天正文')).toBeTruthy();
    expect(container.firstElementChild?.childElementCount).toBe(1);
  });

  it('contains runtime errors thrown by an effect layer', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function Crash(): null {
      throw new Error('canvas exploded');
    }
    render(
      <div>
        <EffectBoundary>
          <Crash />
        </EffectBoundary>
        <p>聊天正文</p>
      </div>,
    );
    expect(screen.getByText('聊天正文')).toBeTruthy();
  });

  it('retries a failed effect chunk on the next load and caches a success', async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('module');
    const loader = createEffectLoader(load);
    await expect(loader()).rejects.toThrow('offline');
    await expect(loader()).resolves.toBe('module');
    await loader();
    expect(load).toHaveBeenCalledTimes(2);
  });
});

const backdrops: ReadonlyArray<[string, ComponentType, { prototype: { spawnBurst: unknown } }]> = [
  ['winter', WinterBackdropEffect, SnowGroundBurstSimulation],
  ['spring', SpringBackdropEffect, SpringGroundBurstSimulation],
  ['summer', SummerBackdropEffect, SummerWaterRippleSimulation],
  ['autumn', AutumnBackdropEffect, AutumnGroundBurstSimulation],
];

describe.each(backdrops)('%s backdrop click', (_name, Effect, Simulation) => {
  it('respects prefers-reduced-motion', () => {
    const spawn = vi.spyOn(
      Simulation.prototype as { spawnBurst: (...args: number[]) => void },
      'spawnBurst',
    );
    let reduce = true;
    vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
    const layout = document.createElement('div');
    layout.className = 'workspace-layout';
    document.body.append(layout);
    render(<Effect />);
    const click = () =>
      layout.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          button: 0,
          clientX: 500,
          clientY: window.innerHeight - 4,
        }),
      );

    click();
    expect(spawn).not.toHaveBeenCalled();
    reduce = false;
    click();
    expect(spawn).toHaveBeenCalledOnce();
    layout.remove();
  });
});

describe('layout contracts that jsdom cannot compute', () => {
  it('lifts an open mention menu above every seasonal particle canvas', () => {
    const lifted = /\.composer:has\(\.mention-menu--open\)\s*\{[^}]*z-index:\s*(\d+)/.exec(
      messagesCss,
    );
    expect(lifted).not.toBeNull();
    for (const sheet of [springCss, summerCss, autumnCss, winterCss]) {
      const canvas = /\.chat-[a-z]+-canvas\s*\{[^}]*z-index:\s*(\d+)/.exec(sheet);
      expect(Number(lifted![1])).toBeGreaterThan(Number(canvas![1]));
    }
  });

  it('keeps the spring selected conversation background, including on hover', () => {
    expect(springCss).toMatch(
      /\[data-theme="spring"\] \.conversation-row\.is-selected,\s*\[data-theme="spring"\] \.conversation-row\.is-selected:hover\s*\{\s*background: var\(--bg-active-gradient\);/,
    );
    // The stable hover layout from the earlier fix stays in place.
    expect(navigationCss).toMatch(/\.conversation-entry:has\(\+ \.conversation-close\)/);
  });

  it('reserves the theme card header height so descriptions do not jump', () => {
    expect(settingsCss).toMatch(/\.skin-card-head\s*\{[^}]*min-height:\s*24px;/);
  });
});

it('reuses date formatters instead of constructing one per call', () => {
  const construct = vi.spyOn(Intl, 'DateTimeFormat');
  const now = Date.now();
  expect(formatTime(now)).toMatch(/^\d{2}:\d{2}$/);
  formatDate(now - 3 * 86_400_000);
  formatDate(new Date(2001, 0, 2).getTime());
  formatRelativeTimestamp(now - 3 * 86_400_000);
  expect(construct).not.toHaveBeenCalled();
});
