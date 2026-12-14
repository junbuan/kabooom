import { describe, it, expect } from 'vitest';
import { dom, render } from './helpers';
import PhotoViewer from '../../src/components/PhotoViewer.astro';

const props = { id: 'receipt-viewer', src: '/events/e1/bills/b1/photo', label: 'Receipt photo', alt: 'Receipt photo for Haidilao SS15' };

describe('PhotoViewer', () => {
  it('is a closed dialog named for what it shows, with the X first, and the photo waiting in data-src', async () => {
    const dialog = dom(await render(PhotoViewer, props)).querySelector('dialog#receipt-viewer')!;
    expect(dialog.getAttribute('aria-label')).toBe('Receipt photo');
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(dialog.firstElementChild!.matches('button[type="button"][data-photo-viewer-close][aria-label="Close receipt photo"]')).toBe(true);
    expect(dialog.querySelector('svg[data-icon="x"]')).not.toBeNull();
    expect(dialog.querySelector('.photo-viewer-scroll')!.getAttribute('tabindex')).toBe('0');
    const img = dialog.querySelector('.photo-viewer-scroll img')!;
    expect(img.getAttribute('src')).toBeNull(); // not asked for until it is opened
    expect(img.getAttribute('data-src')).toBe('/events/e1/bills/b1/photo');
    expect(img.getAttribute('alt')).toBe('Receipt photo for Haidilao SS15');
  });

  it("adds no status or alert role (the browser tests read a page's own by role)", async () => {
    expect(dom(await render(PhotoViewer, props)).querySelector('[role="status"], [role="alert"]')).toBeNull();
  });
});
