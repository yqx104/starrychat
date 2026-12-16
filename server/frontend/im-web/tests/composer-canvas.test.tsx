import { render } from '@testing-library/react';
import { createRef, useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useComposerCanvas, type ComposerScene } from '../src/themes/seasons/useComposerCanvas';
import type { ComposerEffectHandle } from '../src/themes/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

function mountCanvas() {
  const scene = {
    resize: vi.fn(),
    draw: vi.fn(),
    drawStill: vi.fn(),
    interact: vi.fn(),
    busy: vi.fn(() => false),
  };
  const createScene = (): ComposerScene => scene;
  const ref = createRef<ComposerEffectHandle>();
  function Stage() {
    const composerBoxRef = useRef<HTMLDivElement>(null);
    const canvasRef = useComposerCanvas({ ref, composerBoxRef }, createScene);
    return (
      <div ref={composerBoxRef}>
        <canvas ref={canvasRef} />
      </div>
    );
  }

  let resize: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const motion = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => motion);
  let queued: FrameRequestCallback | undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queued = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    queued = undefined;
  });
  const ctx = { clearRect: vi.fn(), setTransform: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  const { container, unmount } = render(<Stage />);
  const canvas = container.querySelector('canvas')!;
  const measure = vi
    .spyOn(canvas, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 636, 220));
  const editor = vi
    .spyOn(canvas.parentElement!, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(18, 124, 600, 96));
  resize!();
  return {
    scene,
    ref,
    measure,
    editor,
    motion,
    disconnect,
    unmount,
    resize: () => resize(),
    pending: () => !!queued,
    tick: (time: number) => {
      const callback = queued;
      queued = undefined;
      callback!(time);
    },
  };
}

it('uses cached geometry for ambient frames and accelerates on interaction', () => {
  const { scene, tick, measure, editor, ref, resize } = mountCanvas();
  const now = performance.now();
  tick(now);
  tick(now + 1000 / 60);
  tick(now + 1000 / 30);
  expect(scene.draw).toHaveBeenCalledTimes(2);
  expect(scene.draw.mock.calls[1][1]).toBeCloseTo(2);
  ref.current?.onInteraction?.('type');
  tick(now + 50);
  expect(scene.interact).toHaveBeenCalledWith(
    { top: 124, left: 18, width: 600, height: 96 },
    'type',
  );
  expect(scene.draw).toHaveBeenCalledTimes(3);
  expect(measure).toHaveBeenCalledTimes(1);
  expect(editor).toHaveBeenCalledTimes(1);

  editor.mockReturnValue(new DOMRect(10, 124, 320, 96));
  measure.mockReturnValue(new DOMRect(0, 0, 340, 220));
  resize();
  ref.current?.onInteraction?.('send');
  expect(scene.interact).toHaveBeenLastCalledWith(
    { left: 10, top: 124, width: 320, height: 96 },
    'send',
  );
});

it('keeps 60 fps until interaction particles settle, bounded so idle drift stays at 30 fps', () => {
  const { scene, tick, ref } = mountCanvas();
  const now = performance.now();
  tick(now);
  ref.current?.onInteraction?.('send');
  expect(scene.draw).toHaveBeenCalledTimes(1);

  // Past the fixed active window, a busy scene still draws every 60 fps frame.
  scene.busy.mockReturnValue(true);
  tick(now + 1200);
  tick(now + 1200 + 1000 / 60);
  expect(scene.draw).toHaveBeenCalledTimes(3);

  // Once settled, ambient particles fall back to 30 fps.
  scene.busy.mockReturnValue(false);
  tick(now + 1200 + 2000 / 60);
  expect(scene.draw).toHaveBeenCalledTimes(3);
  tick(now + 1200 + 3000 / 60);
  expect(scene.draw).toHaveBeenCalledTimes(4);

  // Ambient bursts long after the interaction never pin the canvas at 60 fps.
  scene.busy.mockReturnValue(true);
  tick(now + 3000);
  tick(now + 3000 + 1000 / 60);
  expect(scene.draw).toHaveBeenCalledTimes(5);
});

it('pauses for hidden editors or reduced motion and cleans up on unmount', () => {
  const { scene, pending, editor, resize, motion, disconnect, unmount } = mountCanvas();
  editor.mockReturnValue(new DOMRect());
  resize();
  expect(pending()).toBe(false);
  editor.mockReturnValue(new DOMRect(18, 124, 600, 96));
  resize();
  expect(pending()).toBe(true);
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  expect(pending()).toBe(false);
  expect(scene.drawStill).toHaveBeenCalledOnce();
  motion.matches = false;
  motion.dispatchEvent(new Event('change'));
  expect(pending()).toBe(true);
  unmount();
  expect(pending()).toBe(false);
  expect(disconnect).toHaveBeenCalledOnce();
});
