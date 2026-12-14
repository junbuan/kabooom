import { describe, it, expect } from 'vitest';
import { dom, render } from './helpers';
import BillForm from '../../src/components/BillForm.astro';
import { CURRENCIES } from '../../src/lib/currency';

const values = { description: '', total: '', splitMode: 'by_meal', payerParticipantId: '', currency: 'MYR', ringgit: '', service: '', tax: '' };
const props = { action: '?_action=bills.add', eventId: 'evt1', scanUrl: '/api/receipts/scan', values, currencies: CURRENCIES, errors: {}, payers: null, submitLabel: 'Save bill' };
const form = async (extra: Record<string, unknown> = {}) => dom(await render(BillForm, { ...props, ...extra }));

describe('BillForm: the photo field', () => {
  it('keeps the plain picker as the form field, with its label, and adds two buttons hidden until a script shows them', async () => {
    const doc = await form();
    const input = doc.querySelector('input#field-photo')!;
    expect([input.getAttribute('type'), input.getAttribute('name'), input.getAttribute('accept')]).toEqual(['file', 'photo', 'image/*']);
    expect(doc.querySelector('label[for="field-photo"]')?.textContent).toBe('Receipt photo');
    const pick = doc.querySelector('[data-photo-pick]')!;
    expect(pick.hasAttribute('hidden')).toBe(true);
    const [camera, gallery] = [...pick.querySelectorAll('button[type="button"]')];
    expect([camera.getAttribute('data-pick'), camera.textContent?.trim()]).toEqual(['camera', 'Take a photo']);
    expect(gallery.getAttribute('data-pick')).toBe('gallery');
    // Both wordings are in the library button; the stylesheet shows one, by whether the screen has touch.
    expect(gallery.textContent).toContain('Choose from gallery');
    expect(gallery.textContent).toContain('Choose a photo');
    // The picker is hidden once they show, so they carry its hint.
    for (const button of [camera, gallery]) expect(button.getAttribute('aria-describedby')).toBe('photo-hint');
  });

  it('shows them on Edit bill too, beside Remove photo', async () => {
    const doc = await form({ billId: 'b1', hasPhoto: true, fixedCurrency: true });
    expect(doc.querySelectorAll('[data-photo-pick] button')).toHaveLength(2);
    expect(doc.querySelector('input[name="removePhoto"]')).not.toBeNull();
  });

  // Global Constraint: the browser tests find the picker by label and the form's status by role.
  it('adds no second "Receipt photo" label and no second status, and the attached line is a live region with no role', async () => {
    const doc = await form();
    const named = [...doc.querySelectorAll('label, [aria-label]')].filter(el => /receipt photo/i.test(el.getAttribute('aria-label') ?? el.textContent ?? ''));
    expect(named).toHaveLength(1);
    expect(doc.querySelectorAll('[role="status"]')).toHaveLength(1);
    const line = doc.querySelector('[data-photo-attached]')!;
    expect(line.getAttribute('aria-live')).toBe('polite');
    expect(line.hasAttribute('role')).toBe(false);
  });
});
