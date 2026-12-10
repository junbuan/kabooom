import { describe, it, expect } from 'vitest';
import { placeErrors, sentValues, type BillFormValues } from '../../src/lib/bills/form';

/** Turning a failed add or edit back into the form (spec §6.2): what was typed, and where each message goes. */

const defaults: BillFormValues = { description: '', total: '', splitMode: 'by_meal', payerParticipantId: 'p1', currency: 'CHF', ringgit: '', service: '', tax: '' };

describe('sentValues', () => {
  it('reads the currency and the ringgit amount as sent, over the defaults', () => {
    const sent = new FormData();
    sent.set('description', 'Fjord lunch');
    sent.set('total', '100');
    sent.set('currency', 'NOK');
    sent.set('ringgit', '45.00');
    expect(sentValues(sent, defaults)).toEqual({ description: 'Fjord lunch', total: '100', splitMode: 'by_meal', payerParticipantId: 'p1', currency: 'NOK', ringgit: '45.00', service: '', tax: '' });
  });

  it('reads the service charge and tax as sent', () => {
    const sent = new FormData();
    sent.set('service', '25.00');
    sent.set('tax', '15.00');
    expect(sentValues(sent, defaults)).toMatchObject({ service: '25.00', tax: '15.00' });
  });

  it('keeps the defaults for what was not sent', () => {
    expect(sentValues(new FormData(), defaults)).toMatchObject({ currency: 'CHF', ringgit: '' });
  });
});

describe('placeErrors', () => {
  it('puts a message about the ringgit amount or the currency beside its field', () => {
    const failed = { code: 'BAD_REQUEST', message: 'x', type: 'AstroActionInputError', fields: { ringgit: ['Enter the amount in ringgit.'], currency: ['Choose a currency.'] } };
    expect(placeErrors(failed)).toEqual({ errors: { ringgit: 'Enter the amount in ringgit.', currency: 'Choose a currency.' } });
  });

  it('puts a message about the service charge or tax beside its box', () => {
    const failed = { code: 'BAD_REQUEST', message: 'x', type: 'AstroActionInputError', fields: { tax: ['The service charge and tax come to RM 300.00, more than the total.'] } };
    expect(placeErrors(failed).errors.tax).toBe('The service charge and tax come to RM 300.00, more than the total.');
  });
});
