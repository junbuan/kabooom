import { vi } from 'vitest';

/** Replaces requestAnimationFrame with a manual queue so tests can step through frames. */
export function manualFrames() {
  let queue: FrameRequestCallback[] = [];
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.push(cb);
    return queue.length;
  });
  return {
    flush(frames: number) {
      for (let i = 0; i < frames && queue.length; i++) {
        const run = queue;
        queue = [];
        now += 1000 / 60;
        run.forEach(cb => cb(now));
      }
    },
  };
}
