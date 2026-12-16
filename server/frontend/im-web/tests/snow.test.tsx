import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Conversation, Participant } from '../src/api/types';
import { App } from '../src/app/App';
import { Composer } from '../src/features/chat/Composer';
import {
  LEGACY_SKIN_STORAGE_KEY,
  readThemePreference,
  THEME_STORAGE_KEY,
  THEMES,
} from '../src/themes/registry';
import { ThemeProvider } from '../src/themes/ThemeContext';
import {
  isPointOnSnowfield,
  SnowGroundBurstSimulation,
  shouldTriggerSnowfieldClick,
} from '../src/themes/winter/BackdropEffect';
import {
  CORNER_INSET,
  MAX_PILE_HEIGHT,
  SnowSimulation,
  type BoxRect,
} from '../src/themes/winter/snowPhysics';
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

const direct: Conversation = {
  conversation_id: testID(12),
  kind: 'direct',
  title: 'Mia',
  created_at: 1_700_000_000_000,
  dissolved_at: null,
  hidden: false,
};

describe('theme architecture and winter snow composer effect', () => {
  beforeEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_SKIN_STORAGE_KEY);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_SKIN_STORAGE_KEY);
    delete document.documentElement.dataset.theme;
  });

  it('migrates legacy preferences and falls back to dark for unknown or unimplemented themes', () => {
    expect(readThemePreference()).toBe('dark');

    window.localStorage.setItem(THEME_STORAGE_KEY, 'none');
    expect(readThemePreference()).toBe('dark');

    window.localStorage.setItem(LEGACY_SKIN_STORAGE_KEY, 'winter');
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    expect(readThemePreference()).toBe('winter');

    window.localStorage.setItem(THEME_STORAGE_KEY, 'non-existent-theme');
    expect(readThemePreference()).toBe('winter');

    // Implemented seasonal themes restore cleanly
    window.localStorage.setItem(THEME_STORAGE_KEY, 'spring');
    expect(readThemePreference()).toBe('spring');

    window.localStorage.setItem(THEME_STORAGE_KEY, 'summer');
    expect(readThemePreference()).toBe('summer');

    window.localStorage.removeItem(LEGACY_SKIN_STORAGE_KEY);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'autumn');
    expect(readThemePreference()).toBe('autumn');

    // Unknown theme still falls back cleanly to dark
    window.localStorage.setItem(THEME_STORAGE_KEY, 'unknown-season');
    expect(readThemePreference()).toBe('dark');

    // Implemented light theme restores cleanly
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(readThemePreference()).toBe('light');
  });

  it('keeps the same snowfall band and density when a multiline editor grows', () => {
    const sim = new SnowSimulation(createDeterministicRng(7));
    sim.resizeViewport(800, 220, 124);
    const positions = sim.flakes.map(({ x, y }) => ({ x, y }));
    expect(positions.every(({ y }) => y >= 0 && y < 124)).toBe(true);

    sim.resizeViewport(800, 420, 124);
    expect(sim.flakes.map(({ x, y }) => ({ x, y }))).toEqual(positions);
  });

  it('uses elapsed time for falling speed and does not advance on a zero-time frame', () => {
    const travel = (dt: number) => {
      const sim = new SnowSimulation(createDeterministicRng(3));
      sim.resizeViewport(800, 220, 124);
      sim.flakes = [{ ...sim.flakes[0], x: 400, y: 0 }];
      for (let i = 0; i < 60 / dt; i++) sim.step(dt, null);
      const y = sim.flakes[0].y;
      sim.step(0, null);
      expect(sim.flakes[0].y).toBe(y);
      return y;
    };
    expect(travel(0.5)).toBeCloseTo(travel(1), 8);
  });

  it('rebuilds a shaken ridge without growing past the thin snow cap during prolonged snowfall', () => {
    const sim = new SnowSimulation(createDeterministicRng(99));
    const box: BoxRect = { left: 18, top: 124, width: 600, height: 96 };
    sim.resizeViewport(636, 220, box.top);
    sim.syncBoxWidth(box.width);
    for (let i = 0; i < 25; i++) sim.shake(box, 'type');
    const shakenMass = sim.totalPileMass();
    for (let frame = 0; frame < 60 * 180; frame++) sim.step(1, box);

    expect(sim.totalPileMass()).toBeGreaterThan(shakenMass);
    expect(Math.max(...sim.pile)).toBeLessThanOrEqual(MAX_PILE_HEIGHT);
    const ridge = sim.pile.slice(CORNER_INSET + 22, -CORNER_INSET - 22);
    expect(Math.max(...ridge) - Math.min(...ridge)).toBeGreaterThan(0.5);
  });

  it('accumulates falling snowflakes on the composer top edge and tapers rounded corners', () => {
    const sim = new SnowSimulation(createDeterministicRng(7));
    sim.resizeViewport(800, 220);
    const box: BoxRect = { left: 100, top: 124, width: 600, height: 96 };
    sim.syncBoxWidth(box.width, false);

    expect(sim.totalPileMass()).toBe(0);

    sim.flakes[0] = {
      x: 400,
      y: 123.5,
      r: 2.4,
      vy: 1.5,
      windAmp: 0,
      windSpeed: 0,
      phase: 0,
      opacity: 0.9,
    };

    sim.step(1, box);

    expect(sim.totalPileMass()).toBeGreaterThan(0);
    expect(sim.pile[300]).toBeGreaterThan(0.5);
    expect(sim.pile[0]).toBe(0);
    expect(sim.pile[CORNER_INSET - 1]).toBe(0);
    expect(sim.pile[sim.pile.length - 1]).toBe(0);
  });

  it('decreases accumulated snow and spawns upward-bouncing snow splashes on typing and sending', () => {
    const sim = new SnowSimulation(createDeterministicRng(99));
    sim.resizeViewport(800, 220);
    const box: BoxRect = { left: 100, top: 124, width: 600, height: 96 };
    sim.syncBoxWidth(box.width, true);

    const initialMass = sim.totalPileMass();
    expect(initialMass).toBeGreaterThan(100);
    expect(sim.splashes).toHaveLength(0);

    sim.shake(box, 'type');

    const afterTypeMass = sim.totalPileMass();
    expect(afterTypeMass).toBeLessThan(initialMass);
    expect(sim.splashes.length).toBeGreaterThan(0);
    expect(sim.splashes.every((s) => s.vy < 0)).toBe(true);

    const startY = sim.splashes[0].y;
    sim.step(1, box);
    expect(sim.splashes[0].y).toBeLessThan(startY);

    sim.shake(box, 'send');
    expect(sim.totalPileMass()).toBeLessThan(afterTypeMass * 0.75);
  });

  it('spawns upward-bouncing snowflakes on left-clicking the snowfield (including left sidebar snow) while ignoring UI controls', () => {
    const vw = 1440;
    const vh = 900;

    // Upper black sky does not trigger snow bounce; lower snowfield across left sidebar & chat does
    expect(isPointOnSnowfield(200, 120, vw, vh)).toBe(false);
    expect(isPointOnSnowfield(140, 820, vw, vh)).toBe(true);
    expect(isPointOnSnowfield(920, 830, vw, vh)).toBe(true);

    // Hit-target filtering protects interactive controls and message bubbles
    const wrapper = document.createElement('div');
    wrapper.className = 'workspace-layout';
    wrapper.innerHTML = `
      <aside class="conversation-directory"><div class="conversation-row"><button type="button">Chat</button></div></aside>
      <main class="chat-area">
        <div class="message-scroll"><div class="message-bubble">Hello</div></div>
        <div class="composer"><textarea></textarea></div>
      </main>
    `;
    document.body.appendChild(wrapper);

    expect(shouldTriggerSnowfieldClick(wrapper.querySelector('.conversation-directory'))).toBe(
      true,
    );
    expect(shouldTriggerSnowfieldClick(wrapper.querySelector('.message-scroll'))).toBe(true);
    expect(shouldTriggerSnowfieldClick(wrapper.querySelector('.message-bubble'))).toBe(false);
    expect(shouldTriggerSnowfieldClick(wrapper.querySelector('.composer'))).toBe(false);
    expect(shouldTriggerSnowfieldClick(wrapper.querySelector('.conversation-row'))).toBe(false);
    expect(shouldTriggerSnowfieldClick(wrapper.querySelector('button'))).toBe(false);
    wrapper.remove();

    // Burst physics pops snowflakes upward first, then settles and idles cleanly
    const burst = new SnowGroundBurstSimulation(createDeterministicRng(21));
    expect(burst.isActive).toBe(false);

    burst.spawnBurst(480, 780, vw, vh);
    expect(burst.isActive).toBe(true);
    expect(burst.flakes.length).toBeGreaterThanOrEqual(20);
    expect(burst.flakes.some((f) => f.kind === 'crystal')).toBe(true);
    expect(burst.flakes.every((f) => f.vy < 0)).toBe(true);

    const initialMeanY = burst.flakes.reduce((acc, f) => acc + f.y, 0) / burst.flakes.length;
    burst.step(2);
    const risenMeanY = burst.flakes.reduce((acc, f) => acc + f.y, 0) / burst.flakes.length;
    expect(risenMeanY).toBeLessThan(initialMeanY);

    for (let frame = 0; frame < 140; frame++) burst.step(1);
    expect(burst.isActive).toBe(false);
  });

  it('mounts theme composer effects and triggers interaction events on typing and sending', async () => {
    vi.spyOn(api, 'send').mockResolvedValue({
      message_seq: 1,
      message_id: testID(99),
      conversation_id: testID(12),
      sender_id: testID(1),
      content: '下雪啦',
      created_at: 1,
      mentioned_agent_ids: [],
      quoted_message_id: null,
    });
    const onInteraction = vi.fn();
    const user = userEvent.setup();

    render(
      <ThemeProvider initialThemeId="winter">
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

    expect(document.documentElement.dataset.theme).toBe('winter');
    await waitFor(() => {
      expect(document.querySelector('.composer-frost')).toBeTruthy();
      expect(document.querySelector('.chat-snow-canvas')).toBeTruthy();
    });

    const input = screen.getByRole('textbox', { name: '消息内容' });
    await user.type(input, '下雪啦');
    expect(onInteraction).toHaveBeenCalledWith('type');

    await user.keyboard('{Enter}');
    await waitFor(() => expect(onInteraction).toHaveBeenCalledWith('send'));
  });

  it('renders two peer theme rows in Settings (默认主题: 明/暗, 四季主题: 春/夏/秋/冬) and switches active themes', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(people[0]);
    vi.spyOn(api, 'participants').mockResolvedValue(people);
    vi.spyOn(api, 'conversations').mockResolvedValue([direct]);
    vi.spyOn(api, 'getConversation').mockResolvedValue(direct);
    vi.spyOn(api, 'members').mockResolvedValue(people);
    vi.spyOn(api, 'messages').mockResolvedValue({ messages: [], has_more: false });

    const user = userEvent.setup();
    render(<App />);

    const input = await screen.findByRole('textbox', { name: '消息内容' });
    // Default is 暗色 (dark)
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('.chat-snow-canvas')).toBeNull();
    expect(document.querySelector('.composer-frost')).toBeNull();

    // Type a draft before entering Settings to ensure returning preserves chat state
    await user.type(input, '草稿保留测试');

    // Click bottom-left Settings button next to profile
    const footer = document.querySelector('footer.directory-profile') as HTMLElement;
    expect(footer).toBeTruthy();
    await user.click(within(footer).getByRole('button', { name: '设置' }));

    // Full-screen Settings covers the workspace, which stays mounted but hidden
    const layout = document.querySelector<HTMLElement>('.workspace-layout');
    expect(layout?.hidden).toBe(true);
    expect(layout?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.settings-screen')).toBeTruthy();

    const settingsNav = screen.getByRole('navigation', { name: '设置菜单' });
    const navButtons = within(settingsNav).getAllByRole('button');
    expect(navButtons[0].textContent).toBe('主题');
    expect(navButtons[0].getAttribute('aria-current')).toBe('page');

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(THEMES.length);
    expect(THEMES).toHaveLength(6);

    // Row 1: 默认主题 (明亮, 暗色)
    const defaultSection = screen.getByRole('region', { name: '默认主题' });
    const defaultRadios = within(defaultSection).getAllByRole('radio');
    expect(defaultRadios.map((el) => el.getAttribute('aria-label'))).toEqual(['明亮', '暗色']);

    // Row 2: 四季主题 (春日, 夏日, 秋日, 冬日)
    const seasonsSection = screen.getByRole('region', { name: '四季主题' });
    const seasonsRadios = within(seasonsSection).getAllByRole('radio');
    expect(seasonsRadios.map((el) => el.getAttribute('aria-label'))).toEqual([
      '春日',
      '夏日',
      '秋日',
      '冬日',
    ]);

    // All seasonal themes are enabled and selectable
    for (const seasonName of ['春日', '夏日', '秋日', '冬日']) {
      const seasonCard = screen.getByRole('radio', { name: seasonName });
      expect((seasonCard as HTMLButtonElement).disabled).toBe(false);
      expect(seasonCard.getAttribute('aria-checked')).toBe('false');
      expect(within(seasonCard).queryByText('即将推出')).toBeNull();
    }

    const lightRadio = screen.getByRole('radio', { name: '明亮' });
    const darkRadio = screen.getByRole('radio', { name: '暗色' });
    const springRadio = screen.getByRole('radio', { name: '春日' });
    const winterRadio = screen.getByRole('radio', { name: '冬日' });
    expect((lightRadio as HTMLButtonElement).disabled).toBe(false);
    expect(lightRadio.getAttribute('aria-checked')).toBe('false');
    expect(darkRadio.getAttribute('aria-checked')).toBe('true');
    expect(winterRadio.getAttribute('aria-checked')).toBe('false');

    // Switch to 明亮 (light mode)
    await user.click(lightRadio);
    expect(lightRadio.getAttribute('aria-checked')).toBe('true');
    expect(darkRadio.getAttribute('aria-checked')).toBe('false');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    // Switch to 春日 (light seasonal theme)
    await user.click(springRadio);
    expect(springRadio.getAttribute('aria-checked')).toBe('true');
    expect(document.documentElement.dataset.theme).toBe('spring');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('spring');

    // Choose 冬日
    await user.click(winterRadio);
    expect(winterRadio.getAttribute('aria-checked')).toBe('true');
    expect(springRadio.getAttribute('aria-checked')).toBe('false');
    expect(document.documentElement.dataset.theme).toBe('winter');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('winter');

    // Return to workspace and verify draft + Winter theme are active
    await user.click(screen.getByRole('button', { name: '返回对话' }));
    expect(document.querySelector('.settings-screen')).toBeNull();
    expect(document.querySelector<HTMLElement>('.workspace-layout')?.hidden).toBe(false);

    const restoredInput = await screen.findByRole('textbox', { name: '消息内容' });
    expect((restoredInput as HTMLTextAreaElement).value).toBe('草稿保留测试');
    await waitFor(() => {
      const stage = document.querySelector('.composer-stage');
      expect(stage?.querySelector('.chat-snow-canvas')).toBeTruthy();
      expect(stage?.querySelector('.composer-frost')).toBeTruthy();
      expect(document.querySelector('.winter-backdrop-art')).toBeTruthy();
      expect(document.querySelector('.winter-backdrop-fx')).toBeTruthy();
    });

    // Re-open Settings, switch back to 暗色, and press Escape to return
    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.click(screen.getByRole('radio', { name: '暗色' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    await user.keyboard('{Escape}');

    expect(document.querySelector('.chat-snow-canvas')).toBeNull();
    expect(document.querySelector('.composer-frost')).toBeNull();
    expect(document.querySelector('.winter-backdrop-art')).toBeNull();
  });
});
