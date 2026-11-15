import { formatAmount } from '../money';
import type { BillPosition, BillSummary, BillView, PaymentStatus, PersonStatus } from './read';

/** The words the bill screens use, kept in one place so the pages and the tests agree. */

/** Where you stand on a bill, as the event page's bill list says it (spec §6.9). */
export function positionLine(position: BillPosition): string {
  switch (position.kind) {
    case 'enter_meal': return 'Enter your meal';
    case 'waiting': return 'Waiting for approval';
    case 'sent_back': return position.note ? `Sent back: ${position.note}` : 'Sent back';
    case 'payer_open':
      if (position.waiting > 0) return `${position.waiting} ${position.waiting === 1 ? 'meal' : 'meals'} waiting for you`;
      return position.ready ? 'Ready to close' : 'Waiting for meals';
    case 'waiting_for_close': return `Waiting for ${position.payerName} to close`;
    case 'not_on_bill': return 'Not on this bill';
    case 'owe': return `You owe ${position.payerName} ${formatAmount(position.amountSen)}`;
    case 'says_paid': return `Waiting for ${position.payerName} to confirm`;
    case 'paid': return 'Paid';
    case 'payer_closed': {
      if (position.unpaid === 0) return 'Everyone has paid';
      const owing = position.unpaid - position.toConfirm;
      if (position.toConfirm === 0) return `${owing} still to pay`;
      return owing > 0 ? `${position.toConfirm} to confirm · ${owing} still to pay` : `${position.toConfirm} to confirm`;
    }
  }
}

/** A bill as the lists name it: "Haidilao SS15 · RM 275.50 · paid by Aina", plus " · equally" for an equal split. */
export function billLine(bill: Pick<BillSummary, 'description' | 'totalSen' | 'payerName' | 'splitMode'>): string {
  return `${bill.description} · ${formatAmount(bill.totalSen)} · paid by ${bill.payerName}${bill.splitMode === 'equal' ? ' · equally' : ''}`;
}

/** A bill's state and where you stand on it: "Open · Enter your meal", "Closed · You owe Aina RM 59.89". */
export function billStatusLine(bill: Pick<BillSummary, 'status' | 'position'>): string {
  return `${bill.status === 'open' ? 'Open' : 'Closed'} · ${positionLine(bill.position)}`;
}

const STATUS: Record<PersonStatus, string> = {
  not_entered: 'Not entered',
  waiting: 'Waiting',
  approved: 'Approved',
  sent_back: 'Sent back',
  not_on_bill: 'Not on this bill',
};

/** A person's status on the bill page. On an equal split nobody enters anything: they're on the bill or not. */
export function personStatusLabel(person: { status: PersonStatus; isGuest: boolean }, splitMode: BillView['splitMode']): string {
  const label = splitMode === 'equal'
    ? (person.status === 'not_on_bill' ? 'Not on this bill' : 'On this bill')
    : STATUS[person.status];
  return person.isGuest ? `${label} · not on Kaboom` : label;
}

/** Why the bill can't close yet, or a warning before closing it; null when there's nothing to say. */
export function closeHint(
  view: Pick<BillView, 'closeBlocker' | 'peopleLeft' | 'poolLeftSen'>,
  splitMode: BillView['splitMode'],
): string | null {
  switch (view.closeBlocker) {
    case 'people_left':
      return view.peopleLeft === 1
        ? '1 person still needs approving or marking as not on this bill.'
        : `${view.peopleLeft} people still need approving or marking as not on this bill.`;
    case 'nothing_entered': return 'Nobody has entered a meal yet. Switch to split equally?';
    case 'nobody_on_bill': return 'Nobody is on this bill.';
  }
  // Meals adding up to more than the bill don't stop it closing: the shares are scaled down, like a discount (spec §6.4).
  if (splitMode === 'by_meal' && view.poolLeftSen < 0) return "The meals add up to more than the bill, so everyone's share is scaled down.";
  return null;
}

export const PHOTO_REFUSED = "That photo can't be used. Try another.";
const SAYABLE = new Set(['BAD_REQUEST', 'CONFLICT', 'TOO_MANY_REQUESTS']);

/**
 * What a failed bill action says to the person. A rule's own refusals are written for people; anything
 * else (a form's raw input check, a bill that vanished, a crash) gets a plain "try again".
 */
export function actionErrorMessage(error: { code: string; message: string; type?: string }): string {
  if (error.code === 'CONTENT_TOO_LARGE' || error.code === 'PAYLOAD_TOO_LARGE') return PHOTO_REFUSED;
  if (error.type === 'AstroActionInputError') return 'Something went wrong. Try again.';
  return SAYABLE.has(error.code) ? error.message : 'Something went wrong. Try again.';
}

/** How a by-meal share came about: the meal, plus its part of what was left over (or less its part of a discount). */
export function shareDetail(mealSen: number, shareSen: number): string {
  const rest = shareSen - mealSen;
  return rest >= 0
    ? `(meal ${formatAmount(mealSen)} + ${formatAmount(rest)} of the rest)`
    : `(meal ${formatAmount(mealSen)} less ${formatAmount(-rest)} of the discount)`;
}

/** Where the viewer's own share of a closed bill stands; null while it is owed (the page shows I've paid). */
export function shareStatusLine(share: { amountSen: number; paymentStatus: PaymentStatus }, payerName: string): string | null {
  if (share.amountSen === 0) return 'Nothing to pay';
  if (share.paymentStatus === 'says_paid') return `Waiting for ${payerName} to confirm`;
  if (share.paymentStatus === 'paid') return 'Paid';
  return null;
}

/** The totals under a list of bills, showing only what isn't zero (spec §6.1); null when nothing is owed either way. */
export function totalsLine(youOweSen: number, owedToYouSen: number): string | null {
  const parts = [
    youOweSen > 0 ? `You owe ${formatAmount(youOweSen)}` : null,
    owedToYouSen > 0 ? `Owed to you ${formatAmount(owedToYouSen)}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Your own status, shown beside your meal box (or alone on an equal split) instead of a row in the list (spec §6.1). */
export function yourStatusLine(you: { status: PersonStatus; note: string | null }, splitMode: BillView['splitMode']): string {
  if (you.status === 'not_on_bill') return "You're not on this bill.";
  if (splitMode === 'equal') return "You're on this bill";
  switch (you.status) {
    case 'not_entered': return 'Not entered';
    case 'waiting': return 'Waiting for approval';
    case 'approved': return 'Approved';
    case 'sent_back': return you.note ? `Sent back: ${you.note}` : 'Sent back';
  }
}
