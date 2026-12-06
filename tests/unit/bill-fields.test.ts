import { describe, it, expect } from 'vitest';
import { checkBillFields } from '../../src/lib/bills/write';
import { RINGGIT_REQUIRED } from '../../src/lib/messages';

/** The form's own checks on a bill's fields (spec §6.3), run before anything is saved so each message shows beside its field. */

const valid = { description: 'Berghotel', total: '54.50', splitMode: 'by_meal', photo: null, currency: 'CHF', ringgit: '267.30' };

describe('checkBillFields', () => {
  it('passes a bill in another currency with its ringgit amount, and a ringgit bill without one', () => {
    expect(checkBillFields(valid)).toEqual({});
    expect(checkBillFields({ ...valid, currency: 'MYR', total: '275.50', ringgit: undefined })).toEqual({});
    expect(checkBillFields({ description: 'Haidilao SS15', total: '275.50', splitMode: 'equal', photo: null })).toEqual({});
  });

  it('asks for the ringgit amount unless the rate will fill it in', () => {
    expect(checkBillFields({ ...valid, ringgit: '' })).toEqual({ ringgit: RINGGIT_REQUIRED });
    expect(checkBillFields({ ...valid, ringgit: '' }, { ringgitRequired: false })).toEqual({});
    // A typed amount is still checked.
    expect(checkBillFields({ ...valid, ringgit: 'lots' }, { ringgitRequired: false })).toEqual({ ringgit: 'Enter the amount in ringgit, like 267.30.' });
  });

  it("reads the total in the bill's currency", () => {
    expect(checkBillFields({ ...valid, currency: 'JPY', total: '12.5' })).toEqual({ total: 'Enter the total as a whole number, like 1,000.' });
    expect(checkBillFields({ ...valid, currency: 'JPY', total: '1,000' })).toEqual({});
    expect(checkBillFields({ ...valid, currency: 'XYZ' })).toEqual({ currency: 'Choose a currency.' });
  });
});
