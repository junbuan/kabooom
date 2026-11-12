import { describe, it, expect, vi } from 'vitest';
import { makeContentSwap } from '../../src/scripts/swap';

const page = (title: string) =>
  `<!doctype html><html><head></head><body><aside class="rail"><nav aria-label="Main"></nav></aside><main class="page"><h1>${title}</h1></main></body></html>`;

const fns = () => ({
  deselectScripts: vi.fn(),
  swapRootAttributes: vi.fn(),
  swapHeadElements: vi.fn(),
  saveFocus: vi.fn(() => vi.fn()),
  swapBodyElement: vi.fn(),
});

describe('makeContentSwap', () => {
  it('replaces only the page content and never moves the rail', () => {
    document.documentElement.innerHTML = new DOMParser().parseFromString(page('Home'), 'text/html').documentElement.innerHTML;
    const rail = document.querySelector('.rail');
    const f = fns();
    makeContentSwap(new DOMParser().parseFromString(page('About'), 'text/html'), f)();
    expect(document.querySelector('.rail')).toBe(rail);
    expect(document.querySelector('main h1')?.textContent).toBe('About');
    expect(f.swapBodyElement).not.toHaveBeenCalled();
    expect(f.swapHeadElements).toHaveBeenCalledOnce();
    expect(f.swapRootAttributes).toHaveBeenCalledOnce();
  });

  it('restores focus after the swap', () => {
    document.documentElement.innerHTML = new DOMParser().parseFromString(page('Home'), 'text/html').documentElement.innerHTML;
    const restore = vi.fn();
    const f = { ...fns(), saveFocus: vi.fn(() => restore) };
    makeContentSwap(new DOMParser().parseFromString(page('About'), 'text/html'), f)();
    expect(restore).toHaveBeenCalledOnce();
  });

  it('falls back to a full body swap when the next page has a different layout', () => {
    document.documentElement.innerHTML = new DOMParser().parseFromString(page('Home'), 'text/html').documentElement.innerHTML;
    const other = new DOMParser().parseFromString('<!doctype html><html><body><p>plain</p></body></html>', 'text/html');
    const f = fns();
    makeContentSwap(other, f)();
    expect(f.swapBodyElement).toHaveBeenCalledWith(other.body, document.body);
  });
});
