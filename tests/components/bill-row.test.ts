import { describe, it, expect } from 'vitest';
import { render, dom } from './helpers';
import BillRow from '../../src/components/BillRow.astro';
import type { BillPosition } from '../../src/lib/bills/read';

const props = { href: '/events/e1/bills/b1', title: 'Haidilao SS15 · RM 275.50 · paid by Aina', status: 'Closed · You owe Aina RM 59.89', statusKind: 'closed' };
const row = async (extra: Record<string, unknown> = {}) => dom(await render(BillRow, { ...props, ...extra }));
const statusOf = (doc: Document) => doc.querySelector('.bill-row-status') as HTMLElement;

describe('BillRow', () => {
  it.each([
    [{ kind: 'owe', amountSen: 5989, payerName: 'Aina' }, 'bad', 'arrow-up-right'],
    [{ kind: 'enter_meal' }, 'action', 'pencil'],
    [{ kind: 'payer_open', waiting: 2, ready: false }, 'action', 'pencil'],
    [{ kind: 'waiting' }, 'wait', 'clock'],
    [{ kind: 'payer_open', waiting: 0, ready: false }, 'wait', 'clock'],
    [{ kind: 'paid' }, 'good', 'check'],
    [{ kind: 'payer_closed', unpaid: 0, toConfirm: 0 }, 'good', 'check'],
  ] as [BillPosition, string, string][])('shows %j in its tone with its icon, so it is never colour alone', async (position, tone, icon) => {
    const status = statusOf(await row({ position }));
    expect(status.getAttribute('data-tone')).toBe(tone);
    expect(status.querySelector('svg')?.getAttribute('data-icon')).toBe(icon);
    expect(status.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  it('says "Not on this bill" quietly, with no icon', async () => {
    const status = statusOf(await row({ position: { kind: 'not_on_bill' }, status: 'Open · Not on this bill' }));
    expect(status.getAttribute('data-tone')).toBe('quiet');
    expect(status.querySelector('svg')).toBeNull();
  });

  it('draws no tone and no icon for a row given no position', async () => {
    const status = statusOf(await row());
    expect(status.hasAttribute('data-tone')).toBe(false);
    expect(status.querySelector('svg')).toBeNull();
  });

  it('keeps the link, the words and the event name as they were', async () => {
    const doc = await row({ position: { kind: 'owe', amountSen: 5989, payerName: 'Aina' }, eventTitle: 'Steamboat Night' });
    const link = doc.querySelector('a.bill-row');
    expect(link?.getAttribute('href')).toBe(props.href);
    expect(link?.querySelector('.bill-row-title')?.textContent).toBe(props.title);
    expect(link?.querySelector('.bill-row-event')?.textContent).toBe('Steamboat Night');
    expect(statusOf(doc).textContent?.trim()).toBe(props.status);
    expect(statusOf(doc).getAttribute('data-status')).toBe('closed');
  });
});
