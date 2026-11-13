import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Field from '../../src/components/Field.astro';

describe('Field', () => {
  it('ties the label, and any hint or error, to the input', async () => {
    const html = await render(Field, { label: 'How to pay me', name: 'payDetails', hint: 'Shown to people who owe you.', error: 'Too long.' });
    expect(html).toMatch(/<label for="field-payDetails">How to pay me<\/label>/);
    expect(html).toMatch(/<input[^>]+aria-describedby="field-payDetails-hint field-payDetails-error"/);
    expect(html).toMatch(/<p class="field-hint" id="field-payDetails-hint">Shown to people who owe you\.<\/p>/);
    expect(html).toMatch(/aria-invalid="true"/);
  });

  it('describes the input by nothing when there is nothing to say', async () => {
    const html = await render(Field, { label: 'Display name', name: 'name' });
    expect(html).not.toContain('aria-describedby');
    expect(html).not.toContain('field-hint');
  });
});
