import { formatMinor } from '../currency';
import { formatAmount } from '../money';
import { billLine } from './copy';
import type { BillView, BillsDashboard } from './read';

/**
 * An event's bills, written down to keep or send: a short text for a group chat (what was spent, who still owes whom, with
 * names for everyone and never "you") and a spreadsheet file with one row for each person on each bill. Both only say what the
 * Bills page already says; nothing here changes a bill.
 */

/** The text the Bills page offers to copy or send. `link` goes to the page itself, for those in the event. */
export function billsSummaryText(
  dash: Pick<BillsDashboard, 'eventTitle' | 'bills' | 'spentSen' | 'stillOwedSen' | 'debts'>,
  link: string,
): string {
  const lines: string[] = [`${dash.eventTitle}: the bills`];
  const count = dash.bills.length;
  lines.push(`${formatAmount(dash.spentSen)} spent across ${count} ${count === 1 ? 'bill' : 'bills'}.`, '');
  for (const bill of dash.bills) lines.push(`${billLine(bill)} · ${bill.status === 'open' ? 'still open' : 'closed'}`);
  lines.push('');
  if (dash.debts.length === 0) {
    lines.push(dash.bills.some(bill => bill.status === 'open') ? 'Nobody owes anything yet.' : 'Everything is settled.');
  } else {
    lines.push(`Still to be paid: ${formatAmount(dash.stillOwedSen)}`);
    for (const debt of dash.debts) lines.push(`${debt.debtor} owes ${debt.payer} ${formatAmount(debt.amountSen)}`);
  }
  lines.push('', `See it in Kabooom: ${link}`);
  return lines.join('\n');
}

/**
 * One cell of a spreadsheet file. A cell that starts with a character a spreadsheet reads as a formula gets an apostrophe in
 * front, so a bill named "=1+1" is shown as written and never worked out; one with a comma, quote or line break is quoted.
 */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Whole sen as a plain number of ringgit a spreadsheet can add up, to the sen: 8320 is "83.20". */
export const plainRinggit = (sen: number): string => (sen / 100).toFixed(2);

const COLUMNS = ['Bill', 'Paid by', 'Bill total', 'Total (RM)', 'Bill status', 'Person', 'Share (RM)', 'Payment'] as const;

/** What a person's row says about their payment on the bill. */
function paymentText(person: BillView['people'][number], billOpen: boolean): string {
  if (billOpen || person.share === null) return 'Bill still open';
  if (person.isPayer) return 'Paid the bill';
  if (person.share.amountSen === 0) return 'Owes nothing';
  switch (person.share.paymentStatus) {
    case 'paid': return 'Paid';
    case 'says_paid': return 'Says paid (not confirmed yet)';
    default: return 'Owes';
  }
}

/** The file: a header, then a row for each person on each bill, the way a person would lay it out by hand. Lines end in CRLF and it starts with a byte-order mark, so a spreadsheet reads the names in any alphabet. */
export function billsCsv(bills: readonly BillView[]): string {
  const rows: (string | number)[][] = [[...COLUMNS]];
  for (const bill of bills) {
    const own = bill.foreignTotal === null ? formatAmount(bill.totalSen) : formatMinor(bill.foreignTotal, bill.currency);
    const open = bill.status === 'open';
    for (const person of bill.people.filter(p => p.status !== 'not_on_bill')) {
      rows.push([
        bill.description, bill.payer.name, own, plainRinggit(bill.totalSen), open ? 'Open' : 'Closed',
        person.name, person.share ? plainRinggit(person.share.amountSen) : '', paymentText(person, open),
      ]);
    }
  }
  return `﻿${rows.map(row => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** A file name for the download: the title in lowercase letters and digits joined by hyphens, at most 40 of them, then "-bills.csv". */
export function csvFileName(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return `${slug || 'event'}-bills.csv`;
}
