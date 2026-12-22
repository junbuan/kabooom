import { describe, expect, it } from 'vitest';
import { billsCsv, billsSummaryText, csvCell, csvFileName, plainRinggit } from '../../src/lib/bills/summary';
import type { BillView, BillsDashboard, EventBill, OutstandingDebt } from '../../src/lib/bills/read';

/** An event's bills written down to keep or send. */

const bill = (over: Partial<EventBill> = {}): EventBill => ({
  id: 'b1', eventId: 'e1', eventTitle: 'Steamboat Night', description: 'Haidilao SS15', totalSen: 27550, currency: 'MYR', foreignTotal: null,
  status: 'closed', splitMode: 'by_meal', payerName: 'Aina', position: { kind: 'paid' },
  ...over,
} as EventBill);
const debt = (over: Partial<OutstandingDebt> = {}): OutstandingDebt => ({
  debtor: 'Fariq', debtorIsYou: false, payer: 'Aina', payerIsYou: false, amountSen: 8320, billCount: 2, sayPaidCount: 0,
  debtorParticipantId: 'p-fariq', payerParticipantId: 'p-aina', owedCount: 2, owedSen: 8320, saysPaidSen: 0, ...over,
});
const dash = (over: Partial<BillsDashboard> = {}): Pick<BillsDashboard, 'eventTitle' | 'bills' | 'spentSen' | 'stillOwedSen' | 'debts'> => ({
  eventTitle: 'Steamboat Night', bills: [bill(), bill({ id: 'b2', description: 'Boba run', totalSen: 9000, status: 'open', payerName: 'Fariq' })],
  spentSen: 36550, stillOwedSen: 8320, debts: [debt()], ...over,
});

describe('billsSummaryText', () => {
  it('says what was spent, each bill, and who still owes whom, by name, ending on the link', () => {
    expect(billsSummaryText(dash(), 'https://kabooom.example/events/e1/bills')).toBe([
      'Steamboat Night: the bills',
      'RM 365.50 spent across 2 bills.',
      '',
      'Haidilao SS15 · RM 275.50 · paid by Aina · closed',
      'Boba run · RM 90.00 · paid by Fariq · still open',
      '',
      'Still to be paid: RM 83.20',
      'Fariq owes Aina RM 83.20',
      '',
      'See it in Kabooom: https://kabooom.example/events/e1/bills',
    ].join('\n'));
  });

  it('never says "you", whoever is looking', () => {
    const text = billsSummaryText(dash({ debts: [debt({ debtorIsYou: true }), debt({ debtor: 'Mei', payerIsYou: true, payer: 'Aina' })] }), 'https://x.example');
    expect(text).toContain('Fariq owes Aina RM 83.20');
    expect(text).toContain('Mei owes Aina RM 83.20');
    expect(text).not.toMatch(/\byou\b/i);
  });

  it('says when nothing is owed, and whether that is because it is all settled or a bill is still open', () => {
    expect(billsSummaryText(dash({ debts: [], stillOwedSen: 0, bills: [bill()], spentSen: 27550 }), 'l')).toContain('Everything is settled.');
    expect(billsSummaryText(dash({ debts: [], stillOwedSen: 0, bills: [bill({ status: 'open' })], spentSen: 27550 }), 'l')).toContain('Nobody owes anything yet.');
  });

  it('counts one bill as one bill', () => {
    expect(billsSummaryText(dash({ bills: [bill()], spentSen: 27550 }), 'l')).toContain('RM 275.50 spent across 1 bill.');
  });

  it('writes a bill in another currency as the list does: its own amount first, then ringgit', () => {
    const swiss = bill({ description: 'Fondue', currency: 'CHF', foreignTotal: 5450, totalSen: 26730 });
    expect(billsSummaryText(dash({ bills: [swiss] }), 'l')).toContain('Fondue · CHF 54.50 (RM 267.30) · paid by Aina · closed');
  });
});

describe('csvCell', () => {
  it('leaves plain words and numbers as they are', () => {
    expect(csvCell('Haidilao SS15')).toBe('Haidilao SS15');
    expect(csvCell(83.2)).toBe('83.2');
  });

  it('quotes a cell with a comma, a quote or a line break, doubling the quotes', () => {
    expect(csvCell('Mala, hot pot')).toBe('"Mala, hot pot"');
    expect(csvCell('The "big" one')).toBe('"The ""big"" one"');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('keeps a spreadsheet from working out a name that starts like a formula', () => {
    for (const risky of ['=1+1', '+60123456789', '-1', '@SUM(A1)', '\tx', '\rx']) expect(csvCell(risky).replace(/^"/, '')).toMatch(/^'/);
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });
});

describe('plainRinggit', () => {
  it('writes whole sen as a number of ringgit to the sen', () => {
    expect(plainRinggit(8320)).toBe('83.20');
    expect(plainRinggit(5)).toBe('0.05');
    expect(plainRinggit(0)).toBe('0.00');
    expect(plainRinggit(15743)).toBe('157.43');
  });
});

const person = (over: Partial<BillView['people'][number]> = {}): BillView['people'][number] => ({
  key: 'p1', name: 'Fariq', isGuest: false, isYou: false, isPayer: false, status: 'approved', mealSen: 3000, note: null,
  share: { amountSen: 3498, paymentStatus: 'owed' }, hasSlip: false, canUndo: false, ticked: [], parts: null, ...over,
});
const view = (over: Partial<BillView> = {}): BillView => ({
  ...bill(), payer: { participantId: 'x', name: 'Aina', isYou: false, payDetails: '', qrVersion: null },
  people: [person({ name: 'Aina', isPayer: true, share: { amountSen: 8162, paymentStatus: 'paid' } }), person()], ...over,
} as unknown as BillView);

describe('billsCsv', () => {
  it('starts with a byte-order mark and a header, ends each line with CRLF, and has a row for each person on each bill', () => {
    const csv = billsCsv([view()]);
    expect(csv.startsWith('﻿Bill,Paid by,Bill total,Total (RM),Bill status,Person,Share (RM),Payment\r\n')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines).toEqual([
      'Bill,Paid by,Bill total,Total (RM),Bill status,Person,Share (RM),Payment',
      'Haidilao SS15,Aina,RM 275.50,275.50,Closed,Aina,81.62,Paid the bill',
      'Haidilao SS15,Aina,RM 275.50,275.50,Closed,Fariq,34.98,Owes',
      '',
    ]);
  });

  it('says where each person stands: owes, says paid, paid, owes nothing, or the bill is still open', () => {
    const rows = billsCsv([view({ people: [
      person({ name: 'A', share: { amountSen: 100, paymentStatus: 'owed' } }),
      person({ name: 'B', share: { amountSen: 100, paymentStatus: 'says_paid' } }),
      person({ name: 'C', share: { amountSen: 100, paymentStatus: 'paid' } }),
      person({ name: 'D', share: { amountSen: 0, paymentStatus: 'owed' } }),
    ] })]).trim().split('\r\n').slice(1).map(line => line.split(',').at(-1));
    expect(rows).toEqual(['Owes', 'Says paid (not confirmed yet)', 'Paid', 'Owes nothing']);
    const open = billsCsv([view({ status: 'open', people: [person({ share: null })] })]).trim().split('\r\n')[1];
    expect(open).toBe('Haidilao SS15,Aina,RM 275.50,275.50,Open,Fariq,,Bill still open');
  });

  it('leaves out someone who is not on the bill, and writes another currency with its own amount', () => {
    const csv = billsCsv([view({ currency: 'CHF', foreignTotal: 5450, totalSen: 26730, people: [person({ status: 'not_on_bill', share: null }), person({ name: 'Mei' })] })]);
    const rows = csv.trim().split('\r\n').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(',CHF 54.50,267.30,Closed,Mei,34.98,Owes');
  });

  it('is safe with names that look like formulas or hold commas', () => {
    const csv = billsCsv([view({ description: '=cmd|\' /C calc\'!A0', people: [person({ name: 'Tan, Ah Kow' })] })]);
    expect(csv).toContain(`'=cmd|' /C calc'!A0`);
    expect(csv).toContain('"Tan, Ah Kow"');
  });
});

describe('csvFileName', () => {
  it('is the title in lowercase letters and digits, then -bills.csv', () => {
    expect(csvFileName('Steamboat Night!')).toBe('steamboat-night-bills.csv');
    expect(csvFileName('日本旅行')).toBe('event-bills.csv');
    expect(csvFileName('x'.repeat(80)).length).toBe(40 + '-bills.csv'.length);
  });
});
