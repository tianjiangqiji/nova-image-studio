import type { PointerEvent } from 'react';

const pending = new WeakMap<HTMLElement, { x: number; y: number; raf: number }>();

export function movePointerLight(event: PointerEvent<HTMLElement>) {
  if (
    event.pointerType === 'touch' ||
    document.documentElement.dataset.motion === 'off' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const surface = event.currentTarget;
  const entry = pending.get(surface);
  if (entry) {
    entry.x = event.clientX;
    entry.y = event.clientY;
    return;
  }
  const state = { x: event.clientX, y: event.clientY, raf: 0 };
  state.raf = requestAnimationFrame(() => {
    pending.delete(surface);
    const bounds = surface.getBoundingClientRect();
    surface.style.setProperty('--light-x', `${state.x - bounds.left}px`);
    surface.style.setProperty('--light-y', `${state.y - bounds.top}px`);
  });
  pending.set(surface, state);
}
