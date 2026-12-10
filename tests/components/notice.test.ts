import { describe, it, expect } from 'vitest';
import { render, dom } from './helpers';
import Notice from '../../src/components/Notice.astro';

const notice = async (props: Record<string, unknown> = {}, writing = 'Saved.') =>
  dom(await render(Notice, props, { default: writing })).querySelector('p.notice') as HTMLElement;

describe('Notice', () => {
  it.each([
    ['done', 'check-circle'],
    ['info', 'info'],
    ['warn', 'alert'],
    ['error', 'x-circle'],
  ] as const)('says %s with its own class and icon', async (kind, icon) => {
    const p = await notice({ kind });
    expect(p.classList.contains(`notice-${kind}`)).toBe(true);
    const svg = p.querySelector('svg');
    expect(svg?.getAttribute('data-icon')).toBe(icon);
    expect(svg?.classList.contains('notice-icon')).toBe(true);
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is a confirmation unless it says otherwise', async () => {
    const p = await notice();
    expect(p.classList.contains('notice-done')).toBe(true);
    expect(p.querySelector('svg')?.getAttribute('data-icon')).toBe('check-circle');
  });

  it('passes on the role, a data attribute and an extra class', async () => {
    const p = await notice({ kind: 'error', role: 'alert', class: 'activity-alert', 'data-carried-currency': 'CHF' });
    expect(p.getAttribute('role')).toBe('alert');
    expect(p.getAttribute('data-carried-currency')).toBe('CHF');
    expect([...p.classList]).toEqual(['notice', 'notice-error', 'activity-alert']);
  });

  it('leaves out a role that is not given', async () => {
    expect((await notice({ role: undefined })).hasAttribute('role')).toBe(false);
  });

  it('keeps the writing in one piece beside the icon, so a link in it is not split off', async () => {
    const p = await notice({ kind: 'info' }, 'Currency is CHF. <a href="#field-currency">Change</a>');
    expect([...p.children].map(child => child.tagName.toLowerCase())).toEqual(['svg', 'span']);
    const text = p.querySelector('.notice-text');
    expect(text?.textContent?.trim()).toBe('Currency is CHF. Change');
    expect(text?.querySelector('a')?.getAttribute('href')).toBe('#field-currency');
  });
});
