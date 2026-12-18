import { describe, it, expect } from 'vitest';
import { actionErrorMessage } from '../../src/lib/messages';
import { billCountText, claimantsText, itemsSummary, portionLine, billHeadline, billStatesLine, billLine, debtLine, debtNote, billRateLine, billStatusLine, billTotalText, totalsLine, yourStatusLine, youOweNote, closeHint, guestMessage, lockedLine, personStatusIcon, personStatusLabel, remindedKind, remindedLine, positionLine, positionTone, totalsParts, shareDetail, shareStatusLine, sharePartsText, includesLine, mealHint, mealEstimateLine, nextStepOf, settledNote, settleOffers, type PositionTone } from '../../src/lib/bills/copy';
import type { BillPosition } from '../../src/lib/bills/read';

describe('positionLine', () => {
  it.each([
    [{ kind: 'enter_meal' }, 'Enter your meal'],
    [{ kind: 'waiting' }, 'Waiting for approval'],
    [{ kind: 'sent_back', note: 'you also had the drink' }, 'Sent back: you also had the drink'],
    [{ kind: 'sent_back', note: null }, 'Sent back'],
    [{ kind: 'payer_open', waiting: 2, ready: false }, '2 meals waiting for you'],
    [{ kind: 'payer_open', waiting: 1, ready: false }, '1 meal waiting for you'],
    [{ kind: 'payer_open', waiting: 0, ready: true }, 'Ready to close'],
    [{ kind: 'payer_open', waiting: 0, ready: false }, 'Waiting for meals'],
    [{ kind: 'waiting_for_close', payerName: 'Fariq' }, 'Waiting for Fariq to close'],
    [{ kind: 'not_on_bill' }, 'Not on this bill'],
    [{ kind: 'owe', amountSen: 5989, payerName: 'Aina' }, 'You owe Aina RM 59.89'],
    [{ kind: 'says_paid', payerName: 'Aina' }, 'Waiting for Aina to confirm'],
    [{ kind: 'paid' }, 'Paid'],
    [{ kind: 'payer_closed', unpaid: 3, toConfirm: 0 }, '3 still to pay'],
    [{ kind: 'payer_closed', unpaid: 0, toConfirm: 0 }, 'Everyone has paid'],
    [{ kind: 'payer_closed', unpaid: 2, toConfirm: 2 }, '2 to confirm'],
    [{ kind: 'payer_closed', unpaid: 3, toConfirm: 1 }, '1 to confirm · 2 still to pay'],
  ] as [BillPosition, string][])('%j reads %j', (position, line) => expect(positionLine(position)).toBe(line));
});

describe('positionTone', () => {
  // Where you stand on a bill, as a colour in a list: red is money you owe, amber is something for you to do, green is done, and the rest wait.
  it.each([
    [{ kind: 'owe', amountSen: 5989, payerName: 'Aina' }, 'bad'],
    [{ kind: 'paid' }, 'good'],
    [{ kind: 'not_on_bill' }, 'quiet'],
    [{ kind: 'enter_meal' }, 'action'],
    [{ kind: 'sent_back', note: null }, 'action'],
    [{ kind: 'sent_back', note: 'you also had the drink' }, 'action'],
    [{ kind: 'waiting' }, 'wait'],
    [{ kind: 'waiting_for_close', payerName: 'Fariq' }, 'wait'],
    [{ kind: 'says_paid', payerName: 'Aina' }, 'wait'],
    // The payer's open bill: meals to approve, or ready to close, is theirs to do; otherwise they wait for meals.
    [{ kind: 'payer_open', waiting: 2, ready: false }, 'action'],
    [{ kind: 'payer_open', waiting: 0, ready: true }, 'action'],
    [{ kind: 'payer_open', waiting: 0, ready: false }, 'wait'],
    // The payer's closed bill: everyone paid is done, a payment to confirm is theirs to do, and otherwise they wait to be paid.
    [{ kind: 'payer_closed', unpaid: 0, toConfirm: 0 }, 'good'],
    [{ kind: 'payer_closed', unpaid: 2, toConfirm: 1 }, 'action'],
    [{ kind: 'payer_closed', unpaid: 3, toConfirm: 0 }, 'wait'],
  ] as [BillPosition, PositionTone][])('%j is %s', (position, tone) => expect(positionTone(position)).toBe(tone));
});

describe('bill lines', () => {
  it('writes a bill and its status as the lists show them', () => {
    expect(billLine({ description: 'Haidilao SS15', totalSen: 27550, currency: 'MYR', foreignTotal: null, payerName: 'Aina', splitMode: 'by_meal' })).toBe('Haidilao SS15 · RM 275.50 · paid by Aina');
    expect(billLine({ description: 'Grab', totalSen: 3000, currency: 'MYR', foreignTotal: null, payerName: 'Fariq', splitMode: 'equal' })).toBe('Grab · RM 30.00 · paid by Fariq · equally');
    expect(billStatusLine({ status: 'open', position: { kind: 'enter_meal' } })).toBe('Open · Enter your meal');
    expect(billStatusLine({ status: 'closed', position: { kind: 'owe', amountSen: 5989, payerName: 'Aina' } })).toBe('Closed · You owe Aina RM 59.89');
  });
});

describe('personStatusLabel', () => {
  it.each([
    ['not_entered', false, 'by_meal', 'Not entered'],
    ['waiting', false, 'by_meal', 'Waiting'],
    ['approved', false, 'by_meal', 'Approved'],
    ['approved', true, 'by_meal', 'Approved · not on Kabooom'],
    ['sent_back', false, 'by_meal', 'Sent back'],
    ['not_on_bill', false, 'by_meal', 'Not on this bill'],
    ['not_on_bill', true, 'by_meal', 'Not on this bill · not on Kabooom'],
    // Split equally, nobody enters anything: you're either on the bill or not.
    ['not_entered', false, 'equal', 'On this bill'],
    ['waiting', true, 'equal', 'On this bill · not on Kabooom'],
    ['not_on_bill', false, 'equal', 'Not on this bill'],
  ] as const)('%s (guest: %s, %s) reads %j', (status, isGuest, splitMode, label) =>
    expect(personStatusLabel({ status, isGuest }, splitMode)).toBe(label));
});

// The reminder summary is a notice too: green only when somebody was reminded.
describe('remindedKind', () => {
  it.each([
    [{ reminded: 1, already: 0, failed: 0 }, 'done'],
    [{ reminded: 3, already: 1, failed: 1 }, 'done'],
    // Nothing went out because there was nothing to do.
    [{ reminded: 0, already: 2, failed: 0 }, 'info'],
    [{ reminded: 0, already: 0, failed: 0 }, 'info'],
    // Nothing went out and an email could not be delivered: worth another look.
    [{ reminded: 0, already: 0, failed: 2 }, 'warn'],
    [{ reminded: 0, already: 1, failed: 1 }, 'warn'],
  ] as const)('%j looks %s', (outcome, kind) => expect(remindedKind(outcome)).toBe(kind));
});

describe('personStatusIcon', () => {
  it.each([
    ['waiting', 'clock'],
    ['approved', 'check'],
    ['sent_back', 'alert'],
  ] as const)('%s on a split by meal wears %s', (status, icon) =>
    expect(personStatusIcon(status, 'by_meal')).toBe(icon));

  it.each(['not_entered', 'not_on_bill'] as const)('%s on a split by meal wears none', status =>
    expect(personStatusIcon(status, 'by_meal')).toBeUndefined());

  // Split equally, nobody waits, is approved or is sent back: you're on the bill or not, so no status has an icon.
  it.each(['not_entered', 'waiting', 'approved', 'sent_back', 'not_on_bill'] as const)('%s on an equal split wears none', status =>
    expect(personStatusIcon(status, 'equal')).toBeUndefined());
});

describe('closeHint', () => {
  it.each([
    [{ closeBlocker: 'people_left', peopleLeft: 3, poolLeftSen: 100 }, '3 people still need approving or marking as not on this bill.'],
    [{ closeBlocker: 'people_left', peopleLeft: 1, poolLeftSen: 100 }, '1 person still needs approving or marking as not on this bill.'],
    [{ closeBlocker: 'nothing_entered', peopleLeft: 0, poolLeftSen: 100 }, 'Nobody has entered a meal yet. Switch to split equally?'],
    [{ closeBlocker: 'nobody_on_bill', peopleLeft: 0, poolLeftSen: 100 }, 'Nobody is on this bill.'],
    [{ closeBlocker: null, peopleLeft: 0, poolLeftSen: -450 }, "The meals add up to more than the bill, so everyone's share is scaled down."],
    [{ closeBlocker: null, peopleLeft: 0, poolLeftSen: 0 }, null],
  ] as const)('%j', (view, hint) => expect(closeHint(view, 'by_meal')).toBe(hint));

  it('says nothing about the meals on an equal split', () =>
    expect(closeHint({ closeBlocker: null, peopleLeft: 0, poolLeftSen: -450 }, 'equal')).toBeNull());
});

describe('actionErrorMessage', () => {
  it.each([
    [{ code: 'CONFLICT', message: 'This bill is closed.' }, 'This bill is closed.'],
    [{ code: 'BAD_REQUEST', message: 'Enter an amount, like 12.50.' }, 'Enter an amount, like 12.50.'],
    [{ code: 'TOO_MANY_REQUESTS', message: 'A bill can have 10 people not on Kabooom at most.' }, 'A bill can have 10 people not on Kabooom at most.'],
    [{ code: 'CONTENT_TOO_LARGE', message: 'Request body exceeds 2097152 bytes' }, "That photo can't be used. Try another."],
    [{ code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds 2097152 bytes' }, "That photo can't be used. Try another."],
    [{ code: 'NOT_FOUND', message: 'Not found' }, 'Something went wrong. Try again.'],
    [{ code: 'INTERNAL_SERVER_ERROR', message: 'connect ECONNREFUSED' }, 'Something went wrong. Try again.'],
    // A form that failed its own checks carries zod's wording, which isn't for people.
    [{ code: 'BAD_REQUEST', message: 'Failed to validate: [...]', type: 'AstroActionInputError' }, 'Something went wrong. Try again.'],
  ])('%j reads %j', (error, text) => expect(actionErrorMessage(error)).toBe(text));
});

describe('shareDetail', () => {
  it.each([
    [5000, 5989, '(meal RM 50.00 + RM 9.89 of the rest)'],
    [6000, 6000, '(meal RM 60.00 + RM 0.00 of the rest)'],
    // Meals adding up to more than the bill: the share is less than the meal.
    [5000, 4800, '(meal RM 50.00 less RM 2.00 of the discount)'],
  ])('a meal of %i sen and a share of %i sen reads %j', (meal, share, text) => expect(shareDetail(meal, share)).toBe(text));
});

describe('shareStatusLine', () => {
  it.each([
    [{ amountSen: 5989, paymentStatus: 'owed' }, null],
    [{ amountSen: 5989, paymentStatus: 'says_paid' }, 'Waiting for Aina to confirm'],
    [{ amountSen: 5989, paymentStatus: 'paid' }, 'Paid'],
    [{ amountSen: 0, paymentStatus: 'paid' }, 'Nothing to pay'],
  ] as const)('%j', (share, line) => expect(shareStatusLine(share, 'Aina')).toBe(line));
});

describe('totals', () => {
  it('totals only what is owed', () => {
    expect(totalsLine(0, 0)).toBeNull();
    expect(totalsLine(5989, 0)).toBe('You owe RM 59.89');
    expect(totalsLine(0, 1200)).toBe('Owed to you RM 12.00');
    expect(totalsLine(5989, 1200)).toBe('You owe RM 59.89 · Owed to you RM 12.00');
  });

  it('gives each half of the totals on its own, and nothing for a half that is zero', () => {
    expect(totalsParts(5989, 1200)).toEqual({ owe: 'You owe RM 59.89', owed: 'Owed to you RM 12.00' });
    expect(totalsParts(5989, 0)).toEqual({ owe: 'You owe RM 59.89', owed: null });
    expect(totalsParts(0, 1200)).toEqual({ owe: null, owed: 'Owed to you RM 12.00' });
    expect(totalsParts(0, 0)).toEqual({ owe: null, owed: null });
  });
});

describe('your own status on a bill', () => {
  it.each([
    [{ status: 'not_entered', note: null }, 'by_meal', 'Not entered'],
    [{ status: 'waiting', note: null }, 'by_meal', 'Waiting for approval'],
    [{ status: 'approved', note: null }, 'by_meal', 'Approved'],
    [{ status: 'sent_back', note: 'the drink' }, 'by_meal', 'Sent back: the drink'],
    [{ status: 'sent_back', note: null }, 'by_meal', 'Sent back'],
    [{ status: 'not_on_bill', note: null }, 'by_meal', "You're not on this bill."],
    [{ status: 'not_on_bill', note: null }, 'equal', "You're not on this bill."],
    [{ status: 'not_entered', note: null }, 'equal', "You're on this bill"],
  ])('%j on %s reads %s', (you, split, line) => expect(yourStatusLine(you as never, split as never)).toBe(line));
});

describe('bills in other currencies', () => {
  const swiss = { description: 'Berghotel', totalSen: 26730, currency: 'CHF', foreignTotal: 5450, payerName: 'Aina', splitMode: 'equal' } as const;
  const ringgit = { description: 'Haidilao SS15', totalSen: 27550, currency: 'MYR', foreignTotal: null, payerName: 'Aina', splitMode: 'by_meal' } as const;

  it('shows the bill\'s own amount with the ringgit one beside it', () => {
    expect(billLine(swiss)).toBe('Berghotel · CHF 54.50 (RM 267.30) · paid by Aina · equally');
    expect(billLine(ringgit)).toBe('Haidilao SS15 · RM 275.50 · paid by Aina');
    expect(billTotalText(swiss)).toBe('CHF 54.50 (RM 267.30)');
    expect(billTotalText(ringgit)).toBe('RM 275.50');
    expect(billHeadline(swiss)).toBe('CHF 54.50 · RM 267.30');
    expect(billHeadline(ringgit)).toBe('RM 275.50');
  });

  it('says the rate a bill was settled at, only for a bill in another currency', () => {
    expect(billRateLine(swiss)).toBe('1 CHF = RM 4.9046');
    expect(billRateLine(ringgit)).toBeNull();
  });

  it("words a share from the meal in the bill's currency, and a ringgit share as before", () => {
    expect(shareDetail(2000, 9809, 'CHF')).toBe('from your meal of CHF 20.00');
    expect(shareDetail(4000, 4320)).toBe('(meal RM 40.00 + RM 3.20 of the rest)');
  });
});

describe('the dashboard lines', () => {
  it('says where the bills stand, leaving out what is zero', () => {
    expect(billStatesLine({ total: 0, open: 0, settled: 0 })).toBe('No bills');
    expect(billStatesLine({ total: 4, open: 1, settled: 1 })).toBe('1 open · 2 being paid · 1 settled');
    // A closed bill with someone still to pay is neither open nor settled.
    expect(billStatesLine({ total: 1, open: 0, settled: 0 })).toBe('1 being paid');
    expect(billStatesLine({ total: 2, open: 0, settled: 2 })).toBe('2 settled');
  });

  const debt = { debtor: 'Mei', debtorIsYou: false, payer: 'Aina', payerIsYou: false, amountSen: 3000, billCount: 1, sayPaidCount: 0 };

  it('words who owes whom from the viewer\'s side', () => {
    expect(debtLine(debt)).toBe('Mei owes Aina RM 30.00');
    expect(debtLine({ ...debt, payerIsYou: true })).toBe('Mei owes you RM 30.00');
    expect(debtLine({ ...debt, debtor: 'Fariq', debtorIsYou: true })).toBe('You owe Aina RM 30.00');
  });

  it('says how many bills it is across, and what is waiting to be confirmed', () => {
    expect(billCountText(1)).toBe('1 bill');
    expect(billCountText(3)).toBe('3 bills');
    expect(debtNote(debt)).toBe('across 1 bill');
    expect(debtNote({ billCount: 3, sayPaidCount: 1 })).toBe('across 3 bills · 1 marked as paid, waiting to be confirmed');
    expect(debtNote({ billCount: 3, sayPaidCount: 2 })).toBe('across 3 bills · 2 marked as paid, waiting to be confirmed');
  });

  it('explains the "You owe" tile, naming what was paid and is waiting to be confirmed', () => {
    expect(youOweNote(1560, 0)).toBe('on closed bills');
    expect(youOweNote(0, 0)).toBe('nothing to pay');
    // The tile counts only what is still to pay, so what is waiting is said beside it, whether or not anything else is owed.
    expect(youOweNote(1560, 8715)).toBe('RM 87.15 paid, waiting to be confirmed');
    expect(youOweNote(0, 8715)).toBe('RM 87.15 paid, waiting to be confirmed');
  });
});

describe('lockedLine (review F1)', () => {
  it.each([
    [['Mei'], "Mei has already paid, so this bill is locked and its shares can't change."],
    [['Mei', 'Ben'], "Mei and Ben have already paid, so this bill is locked and its shares can't change."],
    [['Mei', 'Ben', 'Chloe'], "Mei, Ben and 1 other have already paid, so this bill is locked and its shares can't change."],
    [['Mei', 'Ben', 'Chloe', 'Dev'], "Mei, Ben and 2 others have already paid, so this bill is locked and its shares can't change."],
  ])('%j reads %j', (names, line) => expect(lockedLine(names)).toBe(line));
});

describe('guestMessage (review suggestion 4)', () => {
  const input = { name: 'Uncle Tan', billDescription: 'Haidilao SS15', eventTitle: 'Steamboat Night', amountSen: 2599, payerName: 'Aina', payDetails: 'DuitNow 012-345 6789' };

  it('asks for the share and says how to pay', () => {
    expect(guestMessage(input)).toBe(
      'Hi Uncle Tan! Your share of Haidilao SS15 (Steamboat Night) is RM 25.99.\n\nHow to pay Aina: DuitNow 012-345 6789\n\nThanks!',
    );
  });

  it('keeps the lines of a note with several ways to pay', () => {
    expect(guestMessage({ ...input, payDetails: 'DuitNow 012-345 6789\nMaybank 1234 5678' })).toContain('How to pay Aina: DuitNow 012-345 6789\nMaybank 1234 5678\n\nThanks!');
  });

  it('asks them to pay the payer when the payer has not said how', () => {
    expect(guestMessage({ ...input, payDetails: '  ' })).toBe('Hi Uncle Tan! Your share of Haidilao SS15 (Steamboat Night) is RM 25.99.\n\nPlease pay Aina when you can.\n\nThanks!');
  });
});

describe('remindedLine', () => {
  it.each([
    [{ reminded: 1, already: 0, failed: 0 }, 'Reminder sent.'],
    [{ reminded: 3, already: 0, failed: 0 }, 'Reminded 3 people.'],
    [{ reminded: 0, already: 1, failed: 0 }, 'That person was already reminded today.'],
    [{ reminded: 0, already: 3, failed: 0 }, 'Everyone who owes was already reminded today.'],
    [{ reminded: 2, already: 1, failed: 0 }, 'Reminded 2 people. 1 had already been reminded today.'],
    [{ reminded: 2, already: 0, failed: 1 }, "Reminded 2 people. 1 couldn't be reached by email."],
    [{ reminded: 0, already: 2, failed: 1 }, "2 had already been reminded today. 1 couldn't be reached by email."],
    [{ reminded: 0, already: 0, failed: 0 }, 'Nobody is left to remind.'],
  ])('%j reads %j', (outcome, text) => expect(remindedLine(outcome)).toBe(text));
});

describe('split by item', () => {
  const who = (name: string, isYou = false) => ({ key: `member:${name}`, name, isYou });

  it('says who ticked an item, the viewer first', () => {
    expect(claimantsText({ claimants: [] })).toBe('Nobody yet');
    expect(claimantsText({ claimants: [who('Aina')] })).toBe('Aina');
    expect(claimantsText({ claimants: [who('Fariq', true)] })).toBe('You');
    expect(claimantsText({ claimants: [who('Aina'), who('Fariq', true)] })).toBe('You and Aina');
    expect(claimantsText({ claimants: [who('Aina'), who('Fariq', true), who('Mei')] })).toBe('You, Aina and Mei');
    expect(claimantsText({ claimants: [who('Aina'), who('Fariq'), who('Mei'), who('Sam')] })).toBe('Aina, Fariq, Mei and Sam');
  });

  it('sums the items up, and names what nobody ticked', () => {
    const items = [{} as never, {} as never];
    expect(itemsSummary({ items, itemsTotalMinor: 7850, unclaimedMinor: 0, currency: 'MYR' })).toBe('2 items, RM 78.50.');
    expect(itemsSummary({ items, itemsTotalMinor: 7850, unclaimedMinor: 3000, currency: 'MYR' })).toBe('2 items, RM 78.50. RM 30.00 of it has not been ticked by anyone.');
    expect(itemsSummary({ items: [{} as never], itemsTotalMinor: 5450, unclaimedMinor: 0, currency: 'CHF' })).toBe('1 item, CHF 54.50.');
  });

  it('says what the viewer\'s part of a dish came to', () => {
    const shared = { amountMinor: 1000, claimants: [who('Aina'), who('Fariq', true), who('Mei')], yourPortionMinor: 333 };
    expect(portionLine(shared, 'MYR')).toBe('Your part: RM 3.33 of RM 10.00, shared by 3');
    expect(portionLine({ amountMinor: 500, claimants: [who('Fariq', true)], yourPortionMinor: 500 }, 'MYR')).toBe('Your part: all of it');
    expect(portionLine({ amountMinor: 500, claimants: [who('Aina')], yourPortionMinor: null }, 'MYR')).toBeNull();
    expect(portionLine({ amountMinor: 120000, claimants: [who('Fariq', true), who('Mei')], yourPortionMinor: 60000 }, 'JPY')).toBe('Your part: JPY 60,000 of JPY 120,000, shared by 2');
  });
});

// The receipt's service charge and tax, and how a share comes about from them.
describe('how a share comes about', () => {
  it('writes the parts that are there, and leaves out the ones that are not', () => {
    expect(sharePartsText({ meal: 4000, service: 400, tax: 264, other: 0 })).toBe('meal RM 40.00 + service charge RM 4.00 + tax RM 2.64');
    expect(sharePartsText({ meal: 4000, service: 400, tax: 0, other: 0 })).toBe('meal RM 40.00 + service charge RM 4.00');
    expect(sharePartsText({ meal: 4000, service: 0, tax: 240, other: 0 })).toBe('meal RM 40.00 + tax RM 2.40');
    expect(sharePartsText({ meal: 4000, service: 400, tax: 264, other: 2 })).toBe('meal RM 40.00 + service charge RM 4.00 + tax RM 2.64 + rounding RM 0.02');
    expect(sharePartsText({ meal: 4000, service: 400, tax: 264, other: 250 }, 'other charges')).toBe('meal RM 40.00 + service charge RM 4.00 + tax RM 2.64 + other charges RM 2.50');
  });

  it('says what the total includes, in the bill\'s own currency', () => {
    expect(includesLine({ serviceMinor: 2500, taxMinor: 1500, currency: 'MYR' })).toBe('Includes RM 25.00 service charge and RM 15.00 tax');
    expect(includesLine({ serviceMinor: 2500, taxMinor: null, currency: 'MYR' })).toBe('Includes RM 25.00 service charge');
    expect(includesLine({ serviceMinor: null, taxMinor: 136, currency: 'JPY' })).toBe('Includes JPY 136 tax');
    expect(includesLine({ serviceMinor: null, taxMinor: null, currency: 'MYR' })).toBeNull();
  });

  it('tells people not to type the service charge and tax in, and that Kabooom adds their share', () => {
    expect(mealHint({ serviceMinor: 2500, taxMinor: 1500, currency: 'MYR' }))
      .toBe('As printed on the receipt, without the service charge and tax: Kabooom adds your share of them.');
    expect(mealHint({ serviceMinor: null, taxMinor: null, currency: 'MYR' }))
      .toBe('As printed on the receipt, without any service charge or tax: they are shared out in proportion when the bill closes.');
  });

  it('says about what a meal comes to with them', () => expect(mealEstimateLine(4664)).toBe('With your share of the service charge and tax, about RM 46.64.'));

  it('puts how a guest\'s share comes about into the message to them', () => {
    const input = { name: 'Uncle Lim', billDescription: 'Haidilao SS15', eventTitle: 'Steamboat Night', amountSen: 4664, payerName: 'Aina', payDetails: '' };
    expect(guestMessage({ ...input, made: 'meal RM 40.00 + service charge RM 4.00 + tax RM 2.64' }))
      .toBe('Hi Uncle Lim! Your share of Haidilao SS15 (Steamboat Night) is RM 46.64 (meal RM 40.00 + service charge RM 4.00 + tax RM 2.64).\n\nPlease pay Aina when you can.\n\nThanks!');
    expect(guestMessage(input)).toContain('is RM 46.64.\n\n');
  });
});

// The next step for whoever runs an open bill, kept at the top as they scroll (review #7).
describe('nextStepOf', () => {
  const view = (closeBlocker: Parameters<typeof nextStepOf>[0]['closeBlocker'], peopleLeft = 0) => ({ closeBlocker, peopleLeft });

  it('says to approve what is waiting, first, however the rest stands', () => {
    expect(nextStepOf(view('people_left', 3), 1, false)).toEqual({ kind: 'approve', count: 1, text: '1 meal waiting for you' });
    expect(nextStepOf(view('people_left', 3), 4, false)).toEqual({ kind: 'approve', count: 4, text: '4 meals waiting for you' });
    expect(nextStepOf(view(null), 2, true)).toEqual({ kind: 'approve', count: 2, text: '2 meals waiting for you' });
  });
  it('says the bill is ready to close when nothing waits and nobody is left', () => expect(nextStepOf(view(null), 0, false)).toEqual({ kind: 'close', text: 'Ready to close' }));
  it('says who is being waited for, by meal and by item', () => {
    expect(nextStepOf(view('people_left', 1), 0, false)).toEqual({ kind: 'wait', text: 'Waiting for 1 person to enter their meal' });
    expect(nextStepOf(view('people_left', 3), 0, false)).toEqual({ kind: 'wait', text: 'Waiting for 3 people to enter their meals' });
    expect(nextStepOf(view('people_left', 2), 0, true)).toEqual({ kind: 'wait', text: 'Waiting for 2 people to tick what they had' });
  });
  it('says when nobody has entered anything, and has nothing to say when nobody is on the bill', () => {
    expect(nextStepOf(view('nothing_entered'), 0, false)).toEqual({ kind: 'wait', text: 'Nobody has entered a meal yet' });
    expect(nextStepOf(view('nobody_on_bill'), 0, false)).toBeNull();
  });
});


describe('settleOffers', () => {
  const debt = (over: Partial<Parameters<typeof settleOffers>[0]> = {}): Parameters<typeof settleOffers>[0] => ({
    debtor: 'Fariq', debtorIsYou: false, payer: 'Aina', payerIsYou: false, debtorParticipantId: 'p-fariq', payerParticipantId: 'p-aina',
    owedCount: 3, owedSen: 8320, sayPaidCount: 0, saysPaidSen: 0, ...over,
  });

  it('offers the one who owes a single tap for what they owe across two bills or more', () => {
    expect(settleOffers(debt({ debtorIsYou: true }))).toEqual([{
      side: 'debtor', withId: 'p-aina', summary: 'Settle with Aina: RM 83.20 across 3 bills',
      question: "Tell Aina you've paid RM 83.20 across 3 bills? Aina is asked to confirm that it arrived.", confirmLabel: "Yes, I've paid",
    }]);
  });

  it('offers nothing for one bill: the bill itself has its button', () => {
    expect(settleOffers(debt({ debtorIsYou: true, owedCount: 1, owedSen: 3000 }))).toEqual([]);
  });

  it('offers the payer "Got it" for what was said paid, even one bill, and "Mark as paid" for two or more still owed', () => {
    const offers = settleOffers(debt({ payerIsYou: true, sayPaidCount: 1, saysPaidSen: 3000, owedCount: 2, owedSen: 5320 }));
    expect(offers.map(offer => [offer.side, offer.mode, offer.withId])).toEqual([['payer', 'confirm', 'p-fariq'], ['payer', 'mark', 'p-fariq']]);
    expect(offers[0].summary).toBe("Got it: Fariq's RM 30.00 across 1 bill");
    expect(offers[0].confirmLabel).toBe('Yes, it arrived');
    expect(offers[1].summary).toBe("Mark Fariq's RM 53.20 across 2 bills as paid");
    expect(offers[1].question).toContain("They haven't said they paid it in Kabooom.");
  });

  it('offers nothing to someone who is neither, and nothing for a person who is not on Kabooom', () => {
    expect(settleOffers(debt())).toEqual([]);
    expect(settleOffers(debt({ payerIsYou: true, debtorParticipantId: null, sayPaidCount: 2, saysPaidSen: 100 }))).toEqual([]);
  });
});

describe('settledNote', () => {
  it('says how many bills and how much, in the words of what was done', () => {
    expect(settledNote({ count: 3, totalSen: 8320, as: 'paid' })).toBe('Done: RM 83.20 across 3 bills marked as paid. The payer has been told, and is asked to confirm that it arrived.');
    expect(settledNote({ count: 1, totalSen: 3000, as: 'confirmed' })).toBe('Confirmed: RM 30.00 across 1 bill.');
    expect(settledNote({ count: 2, totalSen: 5320, as: 'marked' })).toBe('Marked as paid: RM 53.20 across 2 bills.');
  });

  it('says when there was nothing left', () => {
    expect(settledNote({ count: 0, totalSen: 0, as: 'paid' })).toBe('Nothing was left to settle: those bills had already changed.');
  });
});
