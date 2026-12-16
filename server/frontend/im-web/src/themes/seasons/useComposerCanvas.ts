import { useEffect, useImperativeHandle, useRef } from 'react';
import type { ComposerEffectProps, ComposerInteractionKind } from '../types';

type ComposerBox = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

export interface ComposerScene {
  resize(width: number, height: number, box: ComposerBox): void;
  interact(box: ComposerBox, kind: ComposerInteractionKind): void;
  draw(box: ComposerBox, dt: number): void;
  drawStill(box: ComposerBox): void;
  /** True while interaction particles (bursts, splashes, waves) are still on screen. */
  busy?(): boolean;
}

const FRAME_MS = 1000 / 60;
const ACTIVE_MS = 900;
/** Upper bound for the 60 fps tail; the longest interaction particle lives ~1.4 s. */
const SETTLE_MS = 2000;

export function useComposerCanvas(
  { ref, composerBoxRef }: ComposerEffectProps,
  createScene: (ctx: CanvasRenderingContext2D) => ComposerScene | null,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const interact = useRef<((kind: ComposerInteractionKind) => void) | null>(null);
  useImperativeHandle(
    ref,
    () => ({ onInteraction: (kind = 'type') => interact.current?.(kind) }),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const composer = composerBoxRef.current;
    if (!canvas || !composer) return;
    let ctx: CanvasRenderingContext2D | null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      return;
    }
    if (!ctx) return;
    const scene = createScene(ctx);
    if (!scene) return;

    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let box: ComposerBox | null = null;
    let frame = 0;
    let lastDraw: number | null = null;
    let dpr = 1;
    let lastInteraction = -Infinity;

    const render = (now: number) => {
      if (!box) return;
      frame = window.requestAnimationFrame(render);
      // Draw ambient particles at 30 fps. After an interaction keep 60 fps until its
      // particles settle (bounded, so ambient drifts never keep the canvas at 60 fps).
      // Physics uses elapsed time, and geometry comes from the cached resize measurement.
      const sinceInteraction = now - lastInteraction;
      const lively =
        sinceInteraction < ACTIVE_MS || (sinceInteraction < SETTLE_MS && scene.busy?.() === true);
      const interval = lively ? FRAME_MS : 2 * FRAME_MS;
      const elapsed = lastDraw === null ? null : now - lastDraw;
      if (elapsed !== null && elapsed < interval - 1) return;
      const dt = elapsed === null ? 1 : Math.min(2.2, elapsed / FRAME_MS);
      lastDraw = now;
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      scene.draw(box, dt);
    };

    interact.current = (kind) => {
      if (!box || motion?.matches) return;
      const now = performance.now();
      if (kind === 'type' && now - lastInteraction < 40) return;
      lastInteraction = now;
      scene.interact(box, kind);
    };

    // The canvas and editor share a positioning parent. Their relative geometry
    // only needs updating on resize, including when a hidden mobile chat opens.
    const sync = () => {
      window.cancelAnimationFrame(frame);
      lastDraw = null;
      box = null;
      if (document.visibilityState === 'hidden') return;
      const rect = canvas.getBoundingClientRect();
      const target = composer.getBoundingClientRect();
      if (!rect.width || !rect.height || !target.width || !target.height) return;
      box = {
        left: target.left - rect.left,
        top: target.top - rect.top,
        width: target.width,
        height: target.height,
      };
      dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene.resize(rect.width, rect.height, box);
      if (motion?.matches) {
        ctx.clearRect(0, 0, rect.width, rect.height);
        scene.drawStill(box);
        return;
      }
      frame = window.requestAnimationFrame(render);
    };

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    if (observer) {
      observer.observe(canvas);
      observer.observe(composer);
    } else {
      sync();
    }
    window.addEventListener('resize', sync);
    document.addEventListener('visibilitychange', sync);
    motion?.addEventListener('change', sync);

    return () => {
      interact.current = null;
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', sync);
      document.removeEventListener('visibilitychange', sync);
      motion?.removeEventListener('change', sync);
    };
  }, [composerBoxRef, createScene]);

  return canvasRef;
}
