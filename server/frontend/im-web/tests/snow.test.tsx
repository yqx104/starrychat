import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import type { Conversation, Participant } from '../src/api/types';
import { App } from '../src/app/App';
import { Composer } from '../src/features/chat/Composer';
import { CORNER_INSET, SnowSimulation, type BoxRect } from '../src/features/chat/snowPhysics';
import { testID } from './ids';

function createDeterministicRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

const people: Participant[] = [
  { participant_id: testID(1), kind: 'human', name: '陈言', created_at: 1 },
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

describe('winter snow composer effect', () => {
  beforeEach(() => {
    window.localStorage.removeItem('starrychat.snow_enabled');
  });

  afterEach(() => {
    window.localStorage.removeItem('starrychat.snow_enabled');
  });

  it('accumulates falling snowflakes on the composer top edge and tapers rounded corners', () => {
    const sim = new SnowSimulation(createDeterministicRng(7));
    sim.resizeViewport(800, 600);
    const box: BoxRect = { left: 100, top: 480, width: 600, height: 96 };
    sim.syncBoxWidth(box.width, false);

    expect(sim.totalPileMass()).toBe(0);

    // Position a snowflake right above the middle of the composer box.
    sim.flakes[0] = {
      x: 400,
      y: 479.5,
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
    sim.resizeViewport(800, 600);
    const box: BoxRect = { left: 100, top: 480, width: 600, height: 96 };
    sim.syncBoxWidth(box.width, true);

    const initialMass = sim.totalPileMass();
    expect(initialMass).toBeGreaterThan(100);
    expect(sim.splashes).toHaveLength(0);

    sim.shake(box, 'type');

    const afterTypeMass = sim.totalPileMass();
    expect(afterTypeMass).toBeLessThan(initialMass);
    expect(sim.splashes.length).toBeGreaterThan(0);
    expect(sim.splashes.every((s) => s.vy < 0)).toBe(true);

    // Advance frames so bounced particles arc upward and eventually return under gravity.
    const startY = sim.splashes[0].y;
    sim.step(1, box);
    expect(sim.splashes[0].y).toBeLessThan(startY);

    // Send burst knocks loose an even larger amount of snow.
    sim.shake(box, 'send');
    expect(sim.totalPileMass()).toBeLessThan(afterTypeMass * 0.75);
  });

  it('triggers typing and send snow shakes from the Composer input lifecycle', async () => {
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
    const onSnowShake = vi.fn();
    const user = userEvent.setup();

    render(
      <Composer
        conversationId={testID(12)}
        group={false}
        members={people}
        participants={people}
        quote={null}
        setQuote={() => {}}
        onSent={() => {}}
        disabled={false}
        snowEnabled
        onSnowShake={onSnowShake}
      />,
    );

    expect(document.querySelector('.composer-frost')).toBeTruthy();

    const input = screen.getByRole('textbox', { name: '消息内容' });
    await user.type(input, '下雪啦');
    expect(onSnowShake).toHaveBeenCalledWith('type');

    await user.keyboard('{Enter}');
    await waitFor(() => expect(onSnowShake).toHaveBeenCalledWith('send'));
  });

  it('renders snow stage and frost by default and persists hide/show toggles in ChatView', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(people[0]);
    vi.spyOn(api, 'participants').mockResolvedValue(people);
    vi.spyOn(api, 'conversations').mockResolvedValue([direct]);
    vi.spyOn(api, 'getConversation').mockResolvedValue(direct);
    vi.spyOn(api, 'members').mockResolvedValue(people);
    vi.spyOn(api, 'messages').mockResolvedValue({ messages: [], has_more: false });

    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole('textbox', { name: '消息内容' });
    const stage = document.querySelector('.composer-stage');
    expect(stage).toBeTruthy();
    expect(stage?.querySelector('.chat-snow-canvas')).toBeTruthy();
    expect(stage?.querySelector('.snow-hide-pill')).toBeTruthy();
    expect(stage?.querySelector('.composer-frost')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '隐藏飘雪' }));
    expect(document.querySelector('.chat-snow-canvas')).toBeNull();
    expect(document.querySelector('.composer-frost')).toBeNull();
    expect(window.localStorage.getItem('starrychat.snow_enabled')).toBe('false');

    await user.click(screen.getByRole('button', { name: '开启飘雪动效' }));
    expect(document.querySelector('.chat-snow-canvas')).toBeTruthy();
    expect(document.querySelector('.composer-frost')).toBeTruthy();
    expect(window.localStorage.getItem('starrychat.snow_enabled')).toBe('true');
  });
});
