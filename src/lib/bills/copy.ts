import { formatMinor, impliedRate, rateText, RINGGIT } from '../currency';
import type { ShareParts } from './breakdown';
import type { IconName } from '../icons';
import { formatAmount } from '../money';
import type { NoticeKind } from '../notice';
import type { Netted } from './net';
import type { BillItemView, BillPosition, BillSummary, BillView, CloseBlocker, OutstandingDebt, PaymentStatus, PersonStatus } from './read';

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

/** How a position is coloured in a list: something for you to do (amber), waiting on someone (quiet icon), money you owe (red), done (green), or nothing to flag (no icon). */
export type PositionTone = 'action' | 'wait' | 'bad' | 'good' | 'quiet';

/** The tone of where you stand on a bill, so a list can mark what needs you without a word changing. */
export function positionTone(position: BillPosition): PositionTone {
  switch (position.kind) {
    case 'owe': return 'bad';
    case 'not_on_bill': return 'quiet';
    case 'paid': return 'good';
    case 'enter_meal':
    case 'sent_back': return 'action';
    // The payer's open bill: meals to approve, or ready to close, is theirs to do; otherwise they are waiting for meals.
    case 'payer_open': return position.waiting > 0 || position.ready ? 'action' : 'wait';
    // The payer's closed bill: everyone paid is done; a payment to confirm is theirs to do; otherwise they wait to be paid.
    case 'payer_closed': return position.unpaid === 0 ? 'good' : position.toConfirm > 0 ? 'action' : 'wait';
    case 'waiting':
    case 'waiting_for_close':
    case 'says_paid': return 'wait';
  }
}

type Priced = Pick<BillSummary, 'totalSen' | 'currency' | 'foreignTotal'>;

/** A bill's total as a list says it: "RM 275.50", or its own amount first for another currency: "CHF 54.50 (RM 267.30)". */
export function billTotalText(bill: Priced): string {
  return bill.foreignTotal === null ? formatAmount(bill.totalSen) : `${formatMinor(bill.foreignTotal, bill.currency)} (${formatAmount(bill.totalSen)})`;
}

/** A bill's total as the top of its page says it: "RM 275.50", or "CHF 54.50 · RM 267.30". */
export function billHeadline(bill: Priced): string {
  return bill.foreignTotal === null ? formatAmount(bill.totalSen) : `${formatMinor(bill.foreignTotal, bill.currency)} · ${formatAmount(bill.totalSen)}`;
}

/** The rate a bill in another currency was settled at, worked out from its two amounts: "1 CHF = RM 4.9046"; null for ringgit. */
export function billRateLine(bill: Priced): string | null {
  if (bill.foreignTotal === null) return null;
  return rateText(bill.currency, impliedRate(bill.totalSen, bill.foreignTotal, bill.currency));
}

/** A bill as the lists name it: "Haidilao SS15 · RM 275.50 · paid by Aina", plus " · equally" for an equal split. */
export function billLine(bill: Priced & Pick<BillSummary, 'description' | 'payerName' | 'splitMode'>): string {
  return `${bill.description} · ${billTotalText(bill)} · paid by ${bill.payerName}${bill.splitMode === 'equal' ? ' · equally' : ''}`;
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
  return person.isGuest ? `${label} · not on Kabooom` : label;
}

/** The icon before a person's status on a split by meal: still waiting on the payer, approved, or sent back. Nothing else is a step, and an equal split has none. */
export function personStatusIcon(status: PersonStatus, splitMode: BillView['splitMode']): IconName | undefined {
  if (splitMode === 'equal') return undefined;
  switch (status) {
    case 'waiting': return 'clock';
    case 'approved': return 'check';
    case 'sent_back': return 'alert';
    case 'not_entered':
    case 'not_on_bill': return undefined;
  }
}

/** Why a bill can't close yet, as the bill page shows it and closing refuses with it; null when it can. */
export function closeBlockerText(closeBlocker: CloseBlocker, peopleLeft: number): string | null {
  switch (closeBlocker) {
    case 'people_left':
      return peopleLeft === 1
        ? '1 person still needs approving or marking as not on this bill.'
        : `${peopleLeft} people still need approving or marking as not on this bill.`;
    case 'nothing_entered': return 'Nobody has entered a meal yet. Switch to split equally?';
    case 'nobody_on_bill': return 'Nobody is on this bill.';
    case null: return null;
  }
}

/** What the person who runs an open bill should do next: the line under the bill's title that follows them down the page. */
export type NextStep =
  /** Meals are waiting for approval. */
  | { kind: 'approve'; count: number; text: string }
  | { kind: 'close'; text: string }
  /** Something other people have to do first. */
  | { kind: 'wait'; text: string };

/**
 * The next step for the payer or the organiser of an open bill: approve what is waiting, then close it, or say what is being waited for.
 * `waiting` is how many meals wait for approval; null when there is nothing to say (nobody is on the bill).
 */
export function nextStepOf(view: Pick<BillView, 'closeBlocker' | 'peopleLeft'>, waiting: number, byItem: boolean): NextStep | null {
  if (waiting > 0) return { kind: 'approve', count: waiting, text: waiting === 1 ? '1 meal waiting for you' : `${waiting} meals waiting for you` };
  switch (view.closeBlocker) {
    case null: return { kind: 'close', text: 'Ready to close' };
    case 'people_left': {
      const people = view.peopleLeft === 1 ? '1 person' : `${view.peopleLeft} people`;
      return { kind: 'wait', text: byItem ? `Waiting for ${people} to tick what they had` : `Waiting for ${people} to enter their ${view.peopleLeft === 1 ? 'meal' : 'meals'}` };
    }
    case 'nothing_entered': return { kind: 'wait', text: 'Nobody has entered a meal yet' };
    case 'nobody_on_bill': return null;
  }
}

/** Why the bill can't close yet, or a warning before closing it; null when there's nothing to say. */
export function closeHint(
  view: Pick<BillView, 'closeBlocker' | 'peopleLeft' | 'poolLeftSen'>,
  splitMode: BillView['splitMode'],
): string | null {
  const blocked = closeBlockerText(view.closeBlocker, view.peopleLeft);
  if (blocked) return blocked;
  // Meals adding up to more than the bill don't stop it closing: the shares are scaled down, like a discount (spec §6.4).
  if (splitMode === 'by_meal' && view.poolLeftSen < 0) return "The meals add up to more than the bill, so everyone's share is scaled down.";
  return null;
}

/**
 * How a by-meal share came about. In ringgit: the meal, plus its part of what was left over (or less its part of a
 * discount). In another currency the meal is in that currency and the share isn't, so only the meal is named.
 */
export function shareDetail(mealMinor: number, shareSen: number, currency = RINGGIT): string {
  if (currency !== RINGGIT) return `from your meal of ${formatMinor(mealMinor, currency)}`;
  const rest = shareSen - mealMinor;
  return rest >= 0
    ? `(meal ${formatAmount(mealMinor)} + ${formatAmount(rest)} of the rest)`
    : `(meal ${formatAmount(mealMinor)} less ${formatAmount(-rest)} of the discount)`;
}

/**
 * How a share comes about from the receipt: "meal RM 40.00 + service charge RM 4.00 + tax RM 2.64". A part of nothing is left out, and
 * what is left over after them is called what it is (`leftover`: the receipt's rounding, usually).
 */
export function sharePartsText(parts: ShareParts, leftover: 'rounding' | 'other charges' | null = 'rounding'): string {
  const bits = [`meal ${formatAmount(parts.meal)}`];
  if (parts.service > 0) bits.push(`service charge ${formatAmount(parts.service)}`);
  if (parts.tax > 0) bits.push(`tax ${formatAmount(parts.tax)}`);
  if (parts.other > 0) bits.push(`${leftover ?? 'rounding'} ${formatAmount(parts.other)}`);
  return bits.join(' + ');
}

/** What the top of a bill says about the receipt's service charge and tax: "Includes RM 25.00 service charge and RM 15.00 tax"; null when it has neither. */
export function includesLine(bill: Pick<BillView, 'serviceMinor' | 'taxMinor' | 'currency'>): string | null {
  const parts = [
    bill.serviceMinor ? `${formatMinor(bill.serviceMinor, bill.currency)} service charge` : null,
    bill.taxMinor ? `${formatMinor(bill.taxMinor, bill.currency)} tax` : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Includes ${parts.join(' and ')}` : null;
}

/**
 * What is said under the Your meal box, so nobody wonders whether to type the service charge and tax in: leave them out, Kabooom adds
 * each person's share of them.
 */
export function mealHint(bill: Pick<BillView, 'serviceMinor' | 'taxMinor' | 'currency'>): string {
  // The top of the page already says what they come to.
  if (includesLine(bill)) return 'As printed on the receipt, without the service charge and tax: Kabooom adds your share of them.';
  return 'As printed on the receipt, without any service charge or tax: they are shared out in proportion when the bill closes.';
}

/** About what a share will be, once the receipt's service charge and tax are added to a meal (see `estimateShare`). */
export const mealEstimateLine = (estimateSen: number): string => `With your share of the service charge and tax, about ${formatAmount(estimateSen)}.`;

/** Where the viewer's own share of a closed bill stands; null while it is owed (the page shows I've paid). */
export function shareStatusLine(share: { amountSen: number; paymentStatus: PaymentStatus }, payerName: string): string | null {
  if (share.amountSen === 0) return 'Nothing to pay';
  if (share.paymentStatus === 'says_paid') return `Waiting for ${payerName} to confirm`;
  if (share.paymentStatus === 'paid') return 'Paid';
  return null;
}

/**
 * What to send someone who isn't on Kabooom, to ask for their share (review suggestion 4): a message to copy into a chat. They have
 * no address here, so the payer sends it. How to pay is the payer's own note, line breaks and all, when they have written one.
 */
export function guestMessage(input: { name: string; billDescription: string; eventTitle: string; amountSen: number; payerName: string; payDetails: string; made?: string }): string {
  const how = input.payDetails.trim() ? `How to pay ${input.payerName}: ${input.payDetails.trim()}` : `Please pay ${input.payerName} when you can.`;
  // How the share comes about, when the receipt's service charge and tax are known: "(meal RM 40.00 + service charge RM 4.00 + tax RM 2.64)".
  const made = input.made ? ` (${input.made})` : '';
  return `Hi ${input.name}! Your share of ${input.billDescription} (${input.eventTitle}) is ${formatAmount(input.amountSen)}${made}.\n\n${how}\n\nThanks!`;
}

/** How a round of Remind everyone unpaid went, in one line. */
export function remindedLine({ reminded, already, failed }: { reminded: number; already: number; failed: number }): string {
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const parts: string[] = [];
  if (reminded === 1 && already === 0 && failed === 0) return 'Reminder sent.';
  if (reminded > 0) parts.push(`Reminded ${people(reminded)}.`);
  if (already > 0) parts.push(reminded === 0 && failed === 0 ? `${already === 1 ? 'That person was' : 'Everyone who owes was'} already reminded today.` : `${already} had already been reminded today.`);
  if (failed > 0) parts.push(`${failed} couldn't be reached by email.`);
  return parts.length > 0 ? parts.join(' ') : 'Nobody is left to remind.';
}

/** The kind of notice a round of Remind everyone makes: green if anyone was reminded; otherwise amber if an email could not be delivered, blue if there was nobody left to remind. */
export function remindedKind({ reminded, failed }: { reminded: number; already: number; failed: number }): NoticeKind {
  if (reminded > 0) return 'done';
  return failed > 0 ? 'warn' : 'info';
}

/**
 * Why a closed bill can't be reopened any more, for the people who run it (review F1): who has paid, so its shares are
 * locked. Names more than two are cut to two and a count.
 */
export function lockedLine(names: readonly string[]): string {
  const rest = names.length - 2;
  const who = names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
  return `${who} ${names.length === 1 ? 'has' : 'have'} already paid, so this bill is locked and its shares can't change.`;
}

/** The two halves of the totals under a list of bills, each only when it isn't zero (spec §6.1), so a page can colour them apart. */
export function totalsParts(youOweSen: number, owedToYouSen: number): { owe: string | null; owed: string | null } {
  return {
    owe: youOweSen > 0 ? `You owe ${formatAmount(youOweSen)}` : null,
    owed: owedToYouSen > 0 ? `Owed to you ${formatAmount(owedToYouSen)}` : null,
  };
}

/** The totals under a list of bills as one line; null when nothing is owed either way. */
export function totalsLine(youOweSen: number, owedToYouSen: number): string | null {
  const { owe, owed } = totalsParts(youOweSen, owedToYouSen);
  const parts = [owe, owed].filter(Boolean);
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

/**
 * Who ticked an item, for the line under it: "Nobody yet", "Aina", "You and Mei", "Aina, You and Mei" is never said: the viewer is
 * always put first. Names run in bill order otherwise.
 */
export function claimantsText(item: Pick<BillItemView, 'claimants'>): string {
  if (item.claimants.length === 0) return 'Nobody yet';
  const names = [...item.claimants.filter(c => c.isYou).map(() => 'You'), ...item.claimants.filter(c => !c.isYou).map(c => c.name)];
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The line under the items: what they come to, and what nobody has ticked, which is shared like the service charge and tax
 * (Spec §3.3). `own` writes an amount in the bill's currency.
 */
export function itemsSummary(bill: Pick<BillView, 'items' | 'itemsTotalMinor' | 'unclaimedMinor' | 'currency'>): string {
  const count = bill.items.length === 1 ? '1 item' : `${bill.items.length} items`;
  const total = `${count}, ${formatMinor(bill.itemsTotalMinor, bill.currency)}`;
  return bill.unclaimedMinor > 0 ? `${total}. ${formatMinor(bill.unclaimedMinor, bill.currency)} of it has not been ticked by anyone.` : `${total}.`;
}

/** What happens to the part nobody ticked, said once under the summary. */
export const UNCLAIMED_NOTE = 'What nobody ticks is shared like the service charge and tax, in proportion to what everyone had.';

/** Someone's part of a dish: "Your part: RM 3.34 of RM 10.00, shared by 3", or "Your part: all of it" when it was theirs alone. */
export function portionLine(item: Pick<BillItemView, 'amountMinor' | 'claimants' | 'yourPortionMinor'>, currency: string): string | null {
  if (item.yourPortionMinor === null) return null;
  if (item.claimants.length <= 1) return 'Your part: all of it';
  return `Your part: ${formatMinor(item.yourPortionMinor, currency)} of ${formatMinor(item.amountMinor, currency)}, shared by ${item.claimants.length}`;
}

/** "1 bill" or "3 bills". */
export const billCountText = (n: number): string => (n === 1 ? '1 bill' : `${n} bills`);

/**
 * Where an event's bills stand, for the dashboard: "1 open · 2 being paid · 1 settled", leaving out what's zero. A closed
 * bill is "being paid" until everyone on it has paid, and "settled" after.
 */
export function billStatesLine(counts: { total: number; open: number; settled: number }): string {
  const beingPaid = counts.total - counts.open - counts.settled;
  const parts = [
    counts.open > 0 ? `${counts.open} open` : null,
    beingPaid > 0 ? `${beingPaid} being paid` : null,
    counts.settled > 0 ? `${counts.settled} settled` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'No bills';
}

/** One line of the dashboard's "Who still owes": "You owe Aina RM 60.00", "Mei owes you RM 30.00", "Mei owes Aina RM 30.00". */
export function debtLine(debt: Pick<OutstandingDebt, 'debtor' | 'debtorIsYou' | 'payer' | 'payerIsYou' | 'amountSen'>): string {
  const who = debt.debtorIsYou ? 'You owe' : `${debt.debtor} owes`;
  const to = debt.payerIsYou ? 'you' : debt.payer;
  return `${who} ${to} ${formatAmount(debt.amountSen)}`;
}

/** One tap that settles several bills with one person at once: what it is called, what it asks, and what it sends. */
export interface SettleOffer {
  /** Who is tapping: the one who owes, or the payer. */
  side: 'debtor' | 'payer';
  /** For the payer: "Got it" for what was said paid, or "Mark as paid" for what was not. */
  mode?: 'confirm' | 'mark';
  /** The participant the tap settles with: the payer, for the one who owes; the one who owes, for the payer. */
  withId: string;
  summary: string;
  question: string;
  confirmLabel: string;
}

const billsText = (count: number) => `${count} ${count === 1 ? 'bill' : 'bills'}`;

/**
 * The "Settle with" taps a line of "Who still owes" offers the viewer. Only where it saves tapping: the one who owes gets one when
 * they owe on two bills or more; the payer gets "Got it" for anything the other person said they paid, and "Mark as paid" for two
 * bills or more still plainly owed. Someone who isn't on Kabooom has no tap: their rows are bill by bill.
 */
export function settleOffers(debt: Pick<OutstandingDebt, 'debtor' | 'debtorIsYou' | 'payer' | 'payerIsYou' | 'debtorParticipantId' | 'payerParticipantId' | 'owedCount' | 'owedSen' | 'sayPaidCount' | 'saysPaidSen'>): SettleOffer[] {
  const offers: SettleOffer[] = [];
  if (debt.debtorIsYou && debt.owedCount >= 2) {
    const what = `${formatAmount(debt.owedSen)} across ${billsText(debt.owedCount)}`;
    offers.push({
      side: 'debtor', withId: debt.payerParticipantId, summary: `Settle with ${debt.payer}: ${what}`,
      question: `Tell ${debt.payer} you've paid ${what}? ${debt.payer} is asked to confirm that it arrived.`, confirmLabel: "Yes, I've paid",
    });
  }
  if (debt.payerIsYou && debt.debtorParticipantId !== null) {
    if (debt.sayPaidCount >= 1) {
      const what = `${formatAmount(debt.saysPaidSen)} across ${billsText(debt.sayPaidCount)}`;
      offers.push({
        side: 'payer', mode: 'confirm', withId: debt.debtorParticipantId, summary: `Got it: ${debt.debtor}'s ${what}`,
        question: `Confirm that ${debt.debtor}'s ${what} has arrived?`, confirmLabel: 'Yes, it arrived',
      });
    }
    if (debt.owedCount >= 2) {
      const what = `${formatAmount(debt.owedSen)} across ${billsText(debt.owedCount)}`;
      offers.push({
        side: 'payer', mode: 'mark', withId: debt.debtorParticipantId, summary: `Mark ${debt.debtor}'s ${what} as paid`,
        question: `Mark ${debt.debtor}'s ${what} as paid, for instance because they paid in cash? They haven't said they paid it in Kabooom.`, confirmLabel: 'Yes, mark them paid',
      });
    }
  }
  return offers;
}

/** Green when something was settled, blue when there was nothing left to settle. */
export const settledKind = (count: number): NoticeKind => (count === 0 ? 'info' : 'done');

/** What the Bills page says once a "Settle with" tap has run: how many bills and how much, or that there was nothing left to do. */
export function settledNote(outcome: { count: number; totalSen: number; as: 'paid' | 'confirmed' | 'marked' }): string {
  if (outcome.count === 0) return 'Nothing was left to settle: those bills had already changed.';
  const what = `${formatAmount(outcome.totalSen)} across ${billsText(outcome.count)}`;
  switch (outcome.as) {
    case 'paid': return `Done: ${what} marked as paid. The payer has been told, and is asked to confirm that it arrived.`;
    case 'confirmed': return `Confirmed: ${what}.`;
    case 'marked': return `Marked as paid: ${what}.`;
  }
}

/**
 * One line of a netted pair (review #21): "You owe Fariq RM 20.00", "Fariq owes you RM 20.00", "Fariq owes Mei RM 20.00", or, when
 * what each owes the other cancels out, "You and Fariq are square". `youKey` is the viewer's own key, if they are one of the two.
 */
export function nettedLine(net: Netted, youKey: string | null): string {
  const fromIsYou = net.fromKey === youKey;
  const toIsYou = net.toKey === youKey;
  if (net.netSen === 0) {
    if (fromIsYou) return `You and ${net.toName} are square`;
    if (toIsYou) return `You and ${net.fromName} are square`;
    return `${net.fromName} and ${net.toName} are square`;
  }
  return `${fromIsYou ? 'You owe' : `${net.fromName} owes`} ${toIsYou ? 'you' : net.toName} ${formatAmount(net.netSen)}`;
}

/** What sits under a netted pair: the two amounts set against each other. */
export function nettedNote(net: Netted, youKey: string | null): string {
  const owes = formatAmount(net.owesSen);
  const owed = formatAmount(net.owedSen);
  if (net.netSen === 0) return `${owes} each way cancels out`;
  if (net.fromKey === youKey) return `${owes} you owe, less ${owed} owed to you`;
  if (net.toKey === youKey) return `${owes} owed to you, less ${owed} you owe`;
  return `${owes} owed, less ${owed} owed back`;
}

/**
 * What sits under the "You owe" tile. That tile counts only what you still have to pay, so what you've said you paid and the
 * payer hasn't confirmed is named here: it is still in "Who still owes", and the two would otherwise look at odds.
 */
export function youOweNote(oweSen: number, waitingSen: number): string {
  if (waitingSen > 0) return `${formatAmount(waitingSen)} paid, waiting to be confirmed`;
  return oweSen > 0 ? 'on closed bills' : 'nothing to pay';
}

/** What sits under a debt: how many bills it's across, and any the debtor says they've paid and are waiting to be confirmed. */
export function debtNote(debt: Pick<OutstandingDebt, 'billCount' | 'sayPaidCount'>): string {
  const parts = [`across ${billCountText(debt.billCount)}`];
  if (debt.sayPaidCount > 0) parts.push(debt.sayPaidCount === 1 ? '1 marked as paid, waiting to be confirmed' : `${debt.sayPaidCount} marked as paid, waiting to be confirmed`);
  return parts.join(' · ');
}
