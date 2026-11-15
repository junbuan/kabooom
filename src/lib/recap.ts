import { eq } from 'drizzle-orm';
import type { Db } from './db/client';
import { events } from './db/schema';
import { listBillsForEvent } from './bills/read';
import { listMembers } from './events';
import { formatAmount } from './money';
import type { SessionUser } from './session';

/** The History card's numbers for one past event (spec §6.3). */
export interface EventRecap {
  /** Members, in bill order. */
  names: string[];
  planExcerpt: string;
  billCount: number;
  spentSen: number;
  openCount: number;
  /** Your shares you've said you paid that the payer hasn't confirmed yet. */
  confirmingCount: number;
  youOweSen: number;
  owedToYouSen: number;
}

/** One event summed up for the actor, who must have joined it (anyone else gets not_found). */
export async function getEventRecap(db: Db, actor: SessionUser, eventId: string): Promise<EventRecap> {
  const sheet = await listBillsForEvent(db, actor, eventId);
  const [members, [event]] = await Promise.all([
    listMembers(db, eventId),
    db.select({ plan: events.description }).from(events).where(eq(events.id, eventId)),
  ]);
  return {
    names: members.map(member => member.name),
    planExcerpt: planExcerpt(event?.plan ?? ''),
    billCount: sheet.bills.length,
    spentSen: sheet.bills.reduce((total, bill) => total + bill.totalSen, 0),
    openCount: sheet.bills.filter(bill => bill.status === 'open').length,
    confirmingCount: sheet.bills.filter(bill => bill.position.kind === 'says_paid').length,
    youOweSen: sheet.youOweSen,
    owedToYouSen: sheet.owedToYouSen,
  };
}

/** "Aina, Fariq, Sam", or the first `max` names and "+ N more". */
export function namesLine(names: string[], max = 8): string {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} + ${names.length - max} more` : shown;
}

/** "2 bills · RM 312.40 spent". */
export function spentLine(recap: Pick<EventRecap, 'billCount' | 'spentSen'>): string {
  return `${recap.billCount === 1 ? '1 bill' : `${recap.billCount} bills`} · ${formatAmount(recap.spentSen)} spent`;
}

/**
 * Where you stand on the event, counted as on Home: "You owe RM 12.00 · 1 bill still open", "All settled" or
 * "No bills". A payment you've marked as paid isn't settled until the payer confirms it.
 */
export function standingLine(recap: EventRecap): string {
  if (recap.billCount === 0) return 'No bills';
  const parts: string[] = [];
  if (recap.youOweSen > 0) parts.push(`You owe ${formatAmount(recap.youOweSen)}`);
  if (recap.owedToYouSen > 0) parts.push(`You're owed ${formatAmount(recap.owedToYouSen)}`);
  if (recap.confirmingCount > 0) {
    parts.push(`${recap.confirmingCount} ${recap.confirmingCount === 1 ? 'payment' : 'payments'} waiting to be confirmed`);
  }
  if (recap.openCount > 0) parts.push(recap.openCount === 1 ? '1 bill still open' : `${recap.openCount} bills still open`);
  return parts.length > 0 ? parts.join(' · ') : 'All settled';
}

const EXCERPT_LINES = 3;
const EXCERPT_CHARS = 240;

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * The start of a plan: its first 3 lines, at most 240 characters, with "…" when there's more. Characters are
 * counted as people see them, so an emoji or a flag is never cut in half.
 */
export function planExcerpt(plan: string): string {
  const lines = plan.split('\n');
  const excerpt = lines.slice(0, EXCERPT_LINES).join('\n');
  const characters = Array.from(graphemes.segment(excerpt), part => part.segment);
  if (characters.length > EXCERPT_CHARS) return `${characters.slice(0, EXCERPT_CHARS).join('').trimEnd()}…`;
  return lines.length > EXCERPT_LINES ? `${excerpt}…` : excerpt;
}
