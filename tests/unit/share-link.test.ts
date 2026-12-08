import { describe, it, expect, vi, afterEach } from 'vitest';
import { initShareLinks } from '../../src/scripts/share-link';

const LINK = 'https://kaboom.example/join/0123456789abcdef0123456789abcdef';
function box(): void {
  document.body.innerHTML = `<div data-share-link data-share-title="Steamboat Night">
    <input data-link-input readonly value="${LINK}">
    <button type="button" data-copy-link hidden>Copy link</button>
    <button type="button" data-share-button hidden>Share…</button>
    <p data-copy-status aria-live="polite"></p></div>`;
}
const set = (name: 'clipboard' | 'share', value: unknown) => Object.defineProperty(navigator, name, { value, configurable: true });
const q = (selector: string) => document.querySelector<HTMLElement>(selector)!;
afterEach(() => { set('clipboard', undefined); set('share', undefined); });

describe('the invite link box', () => {
  it('offers Copy link where the clipboard can be written, and says Copied', async () => {
    const writeText = vi.fn(async () => {});
    set('clipboard', { writeText });
    box(); initShareLinks(); initShareLinks();
    expect(q('[data-copy-link]').hidden).toBe(false);
    q('[data-copy-link]').click();
    await vi.waitFor(() => expect(q('[data-copy-status]').textContent).toBe('Copied'));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(LINK);
  });

  it('shows Share only where the browser can share, and shares the link', () => {
    box(); initShareLinks();
    expect(q('[data-share-button]').hidden).toBe(true);
    const share = vi.fn(async () => {});
    set('share', share);
    box(); initShareLinks();
    q('[data-share-button]').click();
    expect(share).toHaveBeenCalledWith({ title: 'Steamboat Night', url: LINK });
  });

  // Review suggestion 4: a message for someone not on Kaboom is copied, or shared, as the words in it.
  it('copies and shares a message as text, and says Copied', async () => {
    const writeText = vi.fn(async () => {});
    const share = vi.fn(async () => {});
    set('clipboard', { writeText });
    set('share', share);
    document.body.innerHTML = `<div data-share-link data-share-text data-share-title="Message for Uncle Tan">
      <textarea data-link-input readonly>Hi Uncle Tan!\n\nThanks!</textarea>
      <button type="button" data-copy-link hidden>Copy message</button>
      <button type="button" data-share-button hidden>Share…</button>
      <p data-copy-status aria-live="polite"></p></div>`;
    initShareLinks();
    q('[data-copy-link]').click();
    await vi.waitFor(() => expect(q('[data-copy-status]').textContent).toBe('Copied'));
    expect(writeText).toHaveBeenCalledWith('Hi Uncle Tan!\n\nThanks!');
    q('[data-share-button]').click();
    expect(share).toHaveBeenCalledWith({ title: 'Message for Uncle Tan', text: 'Hi Uncle Tan!\n\nThanks!' });
  });
});
