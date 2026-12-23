import { and, asc, desc, eq, getTableColumns, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { billItemClaims, billItems, billPeople, billPhotos, billShares, billSlips, bills, events, participants } from '../db/schema';
import { ownTotalOf } from '../currency';
import { notFound } from '../errors';
import { listMembers, listMembersByEvent, memberContext, requireMember, type EventMember, type MemberContext } from '../events';
import { getPayQrOfParticipant, getProfileOfParticipant, type PayQr } from '../profiles';
import type { SessionUser } from '../session';
import { guestKey, memberKey, parsePersonKey } from './access';
import { breakdownShares, type ShareParts } from './breakdown';
import { itemPortions } from './item-split';
import { netBetweenPeople, type Netted } from './net';

/** Reading bills as a member sees them (spec §6, §9). */

export type PersonStatus = 'not_entered' | 'waiting' | 'approved' | 'sent_back' | 'not_on_bill';
export type PaymentStatus = 'owed' | 'says_paid' | 'paid';
export type CloseBlocker = null | 'people_left' | 'nothing_entered' | 'nobody_on_bill';

export interface BillPersonView {
  key: string;
  name: string;
  isGuest: boolean;
  isYou: boolean;
  isPayer: boolean;
  status: PersonStatus;
  mealSen: number | null;
  note: string | null;
  /** What they owe once the bill is closed; null while it's open. */
  share: { amountSen: number; paymentStatus: PaymentStatus } | null;
  /** They said they'd paid with a photo of the transfer slip, which the payer hasn't answered yet; true only for those who may see it (review #21). */
  hasSlip: boolean;
  /** Whether the viewer may undo their payment (see `undoPaid` in settle.ts). */
  canUndo: boolean;
  /** The ids of the items they ticked, on a bill split by item. */
  ticked: string[];
  /**
   * Once the bill is closed: how their share comes about from the receipt's service charge and tax, to the sen. Null when the
   * bill has neither, is in another currency, or the numbers don't allow saying it honestly.
   */
  parts: ShareParts | null;
}

/** One item of a bill split by item, with who ticked it. */
export interface BillItemView {
  id: string;
  name: string;
  /** In the bill's currency, like a meal. */
  amountMinor: number;
  /** Who ticked it, in bill order. */
  claimants: { key: string; name: string; isYou: boolean }[];
  /** The viewer's portion of it, to the smallest unit; null when they didn't tick it. */
  yourPortionMinor: number | null;
}

export interface BillView {
  id: string;
  eventId: string;
  eventTitle: string;
  description: string;
  /** The total in ringgit. A bill in another currency also has its own total: see `currency` and `foreignTotal`. */
  totalSen: number;
  currency: string;
  /** The total in the bill's currency, in its smallest unit; null for a ringgit bill. Meals are in that currency too. */
  foreignTotal: number | null;
  /** The receipt's service charge and tax, in the bill's currency; null when it has none. They are part of the total. */
  serviceMinor: number | null;
  taxMinor: number | null;
  /** On a closed ringgit bill whose shares can be broken down: what the sen left after meals, service charge and tax are called. */
  leftover: 'rounding' | 'other charges' | null;
  splitMode: 'by_meal' | 'equal';
  status: 'open' | 'closed';
  hasPhoto: boolean;
  /**
   * `payDetails` is the payer's "How to pay me", '' when they haven't set one. `qrVersion` is when their QR code
   * last changed, for its address, or null when they haven't added one.
   */
  payer: { participantId: string; name: string; isYou: boolean; payDetails: string; qrVersion: number | null };
  /**
   * In bill order: the organiser, then members by when they were invited, then people not on Kabooom by
   * when they were added. Open: the people going and anyone with an entry. Closed: exactly the people with
   * shares, frozen.
   */
  people: BillPersonView[];
  you: BillPersonView | null;
  /** Approved and waiting meals, in the bill's currency. */
  approvedSen: number;
  waitingSen: number;
  /** The total less approved meals, in the bill's currency. Negative when the meals add up to more than the bill. */
  poolLeftSen: number;
  /** The payer or the organiser. */
  canManage: boolean;
  /** Closed, you may manage it, and nobody but the payer has paid yet. */
  canReopen: boolean;
  closeBlocker: CloseBlocker;
  /** By meal: people still neither approved nor marked as not on this bill. */
  peopleLeft: number;
  /** Who can be chosen as the payer: the people going, and whoever paid already, whatever they answered. */
  members: { participantId: string; name: string }[];
  /** What was ordered, when the bill is split by item (it is, exactly while this isn't empty). */
  items: BillItemView[];
  /** What the items add up to, and the part of it nobody has ticked; both in the bill's currency. */
  itemsTotalMinor: number;
  unclaimedMinor: number;
}

/** Where the actor stands on one bill, for the event page's list (spec §6.9). */
export type BillPosition =
  | { kind: 'enter_meal' }
  | { kind: 'waiting' }
  | { kind: 'sent_back'; note: string | null }
  | { kind: 'payer_open'; waiting: number; ready: boolean }
  | { kind: 'waiting_for_close'; payerName: string }
  | { kind: 'not_on_bill' }
  | { kind: 'owe'; amountSen: number; payerName: string }
  | { kind: 'says_paid'; payerName: string }
  | { kind: 'paid' }
  /** `unpaid` counts everyone else not yet confirmed as paid; `toConfirm`, those of them who say they've paid. */
  | { kind: 'payer_closed'; unpaid: number; toConfirm: number };

export interface BillSummary {
  id: string;
  description: string;
  totalSen: number;
  currency: string;
  foreignTotal: number | null;
  payerName: string;
  splitMode: 'by_meal' | 'equal';
  status: 'open' | 'closed';
  position: BillPosition;
}

/** A person on a bill with what the rules need: their row (members have none until their first entry). */
export interface BillPerson {
  key: string;
  /** The bill_people row; null for a member who hasn't entered anything. */
  rowId: string | null;
  /** The event participant; null for someone not on Kabooom. */
  participantId: string | null;
  name: string;
  isGuest: boolean;
  status: PersonStatus;
  mealSen: number | null;
  note: string | null;
  share: BillPersonView['share'];
}

type BillRow = typeof bills.$inferSelect;
type BillPersonRow = typeof billPeople.$inferSelect;
type ShareRow = typeof billShares.$inferSelect;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * The people on a bill in bill order. Open: the members going (someone with no entry yet is "Not entered",
 * including people who joined after the bill was added) and any member with an entry whatever they answer,
 * then the people not on Kabooom. Closed: exactly the people with shares, so later joiners never appear, and
 * people who have since left the event stay, with their shares. An open bill never lists someone who has left.
 */
function assemblePeople(members: EventMember[], rows: BillPersonRow[], shares: ShareRow[] | null): BillPerson[] {
  const shareOf = new Map((shares ?? []).map(share => [share.billPersonId, share]));
  const byParticipant = new Map(rows.filter(row => row.participantId !== null).map(row => [row.participantId!, row]));
  // `members` is everyone who answered, in bill order. An open bill lists the Going ones, and anyone who
  // already has an entry whatever they answer now; a closed bill keeps exactly its shares (spec §6.2.4).
  const listed = members.filter(member => (shares !== null || !member.left) && (member.answer === 'going' || byParticipant.has(member.participantId)));
  const guests = rows.filter(row => row.guestName !== null);
  const toShare = (rowId: string | null): BillPerson['share'] => {
    const share = rowId ? shareOf.get(rowId) : undefined;
    return share ? { amountSen: share.amountSen, paymentStatus: share.paymentStatus as PaymentStatus } : null;
  };
  const people: BillPerson[] = [
    ...listed.map(m => {
      const row = byParticipant.get(m.participantId);
      return {
        key: memberKey(m.participantId),
        rowId: row?.id ?? null,
        participantId: m.participantId,
        name: m.name,
        isGuest: false,
        status: (row?.status ?? 'not_entered') as PersonStatus,
        mealSen: row?.mealSen ?? null,
        note: row?.note ?? null,
        share: toShare(row?.id ?? null),
      };
    }),
    ...guests.map(row => ({
      key: guestKey(row.id),
      rowId: row.id,
      participantId: null,
      name: row.guestName!,
      isGuest: true,
      status: row.status as PersonStatus,
      mealSen: row.mealSen,
      note: row.note,
      share: toShare(row.id),
    })),
  ];
  return shares === null ? people : people.filter(person => person.share !== null);
}

async function rowsOf(db: Db, billIds: string[]): Promise<BillPersonRow[]> {
  if (billIds.length === 0) return [];
  return db.select().from(billPeople).where(inArray(billPeople.billId, billIds)).orderBy(asc(billPeople.createdAt), asc(billPeople.id));
}

async function sharesOf(db: Db, billIds: string[]): Promise<ShareRow[]> {
  if (billIds.length === 0) return [];
  return db.select().from(billShares).where(inArray(billShares.billId, billIds));
}

/** Everyone on an open bill, in bill order, as the closing rule sees them (settle.ts). */
export async function loadOpenPeople(db: Db, eventId: string, billId: string): Promise<BillPerson[]> {
  return assemblePeople(await listMembers(db, eventId, 'answered'), await rowsOf(db, [billId]), null);
}

/** What stops a bill from closing (spec §6.6), and how many people are still left on a by-meal bill. */
export function closeBlockerOf(
  splitMode: 'by_meal' | 'equal',
  people: readonly { status: PersonStatus; mealSen: number | null }[],
): { closeBlocker: CloseBlocker; peopleLeft: number } {
  if (splitMode === 'equal') {
    const onBill = people.filter(p => p.status !== 'not_on_bill').length;
    return { closeBlocker: onBill === 0 ? 'nobody_on_bill' : null, peopleLeft: 0 };
  }
  const peopleLeft = people.filter(p => p.status !== 'approved' && p.status !== 'not_on_bill').length;
  if (peopleLeft > 0) return { closeBlocker: 'people_left', peopleLeft };
  const approved = sum(people.filter(p => p.status === 'approved').map(p => p.mealSen ?? 0));
  return { closeBlocker: approved === 0 ? 'nothing_entered' : null, peopleLeft: 0 };
}

/**
 * Whether anyone other than the payer has said they paid or been marked paid, which stops a reopen (spec §6.6).
 * A share of RM 0.00 starts settled without anyone paying, so it doesn't count.
 */
export function someonePaid(
  shares: readonly { participantId: string | null; paymentStatus: string; amountSen: number }[],
  payerParticipantId: string,
): boolean {
  return shares.some(share => share.participantId !== payerParticipantId && share.amountSen > 0 && share.paymentStatus !== 'owed');
}

/**
 * The bill and its event's title, if the actor has joined its event, read with the actor's place in one query. Anyone
 * else gets not_found, as for a bill that doesn't exist; so does a bill asked for under another event's address.
 */
async function billForMember(db: Db, actor: SessionUser, billId: string, inEvent?: string): Promise<{ bill: BillRow; eventTitle: string; me: MemberContext }> {
  const [found] = await db.select({
    bill: bills, eventTitle: events.title, me: { id: participants.id, role: participants.role, answer: participants.answer, leftAt: participants.leftAt },
  })
    .from(bills)
    .innerJoin(events, eq(events.id, bills.eventId))
    .leftJoin(participants, and(eq(participants.eventId, bills.eventId), eq(participants.userId, actor.id)))
    .where(eq(bills.id, billId));
  if (!found || (inEvent !== undefined && found.bill.eventId !== inEvent)) throw notFound();
  return { bill: found.bill, eventTitle: found.eventTitle, me: memberContext(found.bill.eventId, found.me) };
}

/** One bill as the actor sees it. Once the actor is let in, everything else is read at once. */
export async function getBillForUser(db: Db, actor: SessionUser, billId: string): Promise<BillView> {
  const { bill, eventTitle, me } = await billForMember(db, actor, billId);
  const status = bill.status as BillView['status'];
  const splitMode = bill.splitMode as BillView['splitMode'];
  const [[photo], payTo, members, rows, shares, slips, itemRows, tickRows] = await Promise.all([
    db.select({ billId: billPhotos.billId }).from(billPhotos).where(eq(billPhotos.billId, bill.id)),
    getProfileOfParticipant(db, bill.payerParticipantId),
    // Everyone who ever answered, so a payer or a person with a share who has since left keeps their place and name.
    listMembers(db, bill.eventId, 'ever'),
    rowsOf(db, [bill.id]),
    status === 'closed' ? sharesOf(db, [bill.id]) : null,
    // Who has a transfer slip waiting (review #21): a person on Kabooom, since someone who isn't can't say they've paid.
    status === 'closed'
      ? db.select({ participantId: billPeople.participantId }).from(billSlips).innerJoin(billPeople, eq(billPeople.id, billSlips.billPersonId)).where(eq(billSlips.billId, bill.id))
      : [],
    // What was ordered, and who ticked what, when the bill is split by item.
    db.select().from(billItems).where(eq(billItems.billId, bill.id)).orderBy(asc(billItems.position), asc(billItems.id)),
    db.select({ itemId: billItemClaims.itemId, billPersonId: billItemClaims.billPersonId })
      .from(billItemClaims).innerJoin(billItems, eq(billItems.id, billItemClaims.itemId)).where(eq(billItems.billId, bill.id)),
  ]);
  const records = assemblePeople(members, rows, shares);
  const canManage = me.isOrganiser || me.participantId === bill.payerParticipantId;
  const withSlip = new Set(slips.flatMap(slip => (slip.participantId ? [slip.participantId] : [])));
  // Who ticked each item, in bill order, and each person's ticks.
  const tickedBy = new Map<string, Set<string>>();
  const ticksOfRow = new Map<string, string[]>();
  for (const tick of tickRows) {
    tickedBy.set(tick.itemId, (tickedBy.get(tick.itemId) ?? new Set()).add(tick.billPersonId));
    ticksOfRow.set(tick.billPersonId, [...(ticksOfRow.get(tick.billPersonId) ?? []), tick.itemId]);
  }
  const items: BillItemView[] = itemRows.map(item => {
    const claimants = records.filter(p => p.rowId !== null && tickedBy.get(item.id)?.has(p.rowId));
    const portions = itemPortions(item.amountMinor, claimants.map(p => p.key));
    const yours = records.find(p => p.participantId === me.participantId);
    return {
      id: item.id,
      name: item.name,
      amountMinor: item.amountMinor,
      claimants: claimants.map(p => ({ key: p.key, name: p.name, isYou: p.participantId === me.participantId })),
      yourPortionMinor: yours && portions.has(yours.key) ? portions.get(yours.key)! : null,
    };
  });

  const goneIds = new Set(members.filter(m => m.left).map(m => m.participantId));
  const payerGone = goneIds.has(bill.payerParticipantId);
  const people: BillPersonView[] = records.map(p => ({
    key: p.key,
    name: p.name,
    isGuest: p.isGuest,
    isYou: p.participantId === me.participantId,
    isPayer: p.participantId === bill.payerParticipantId,
    status: p.status,
    mealSen: p.mealSen,
    note: p.note,
    share: p.share,
    // Only the person who sent it, the payer and the organiser may know there is one.
    hasSlip: p.participantId !== null && withSlip.has(p.participantId) && (canManage || p.participantId === me.participantId),
    canUndo: canManage && p.share?.paymentStatus === 'paid' && p.share.amountSen > 0 && p.participantId !== bill.payerParticipantId
      && !payerGone && !(p.participantId !== null && goneIds.has(p.participantId)),
    ticked: p.rowId ? ticksOfRow.get(p.rowId) ?? [] : [],
    parts: null,
  }));
  // How each share of a closed ringgit bill comes about, when the receipt's service charge or tax is known (the breakdown only
  // explains the shares; the shares themselves were worked out at closing and don't change).
  let leftover: BillView['leftover'] = null;
  if (status === 'closed') {
    const explained = breakdownShares({ ...bill, splitMode }, people.flatMap(p => (p.share ? [{ key: p.key, mealSen: p.mealSen, shareSen: p.share.amountSen }] : [])));
    for (const person of people) person.parts = explained.parts.get(person.key) ?? null;
    if (explained.parts.size > 0) leftover = explained.leftover;
  }
  const approvedSen = sum(people.filter(p => p.status === 'approved').map(p => p.mealSen ?? 0));
  const waitingSen = sum(people.filter(p => p.status === 'waiting').map(p => p.mealSen ?? 0));
  const blocker = status === 'open' ? closeBlockerOf(splitMode, people) : { closeBlocker: null, peopleLeft: 0 };

  return {
    id: bill.id,
    eventId: bill.eventId,
    eventTitle,
    description: bill.description,
    totalSen: bill.totalSen,
    currency: bill.currency,
    foreignTotal: bill.foreignTotal,
    serviceMinor: bill.serviceMinor,
    taxMinor: bill.taxMinor,
    leftover,
    splitMode,
    status,
    hasPhoto: photo !== undefined,
    payer: {
      participantId: bill.payerParticipantId,
      name: members.find(m => m.participantId === bill.payerParticipantId)?.name ?? '',
      isYou: bill.payerParticipantId === me.participantId,
      payDetails: payTo.payDetails,
      qrVersion: payTo.qrVersion,
    },
    people,
    you: people.find(p => p.isYou) ?? null,
    approvedSen,
    waitingSen,
    poolLeftSen: ownTotalOf(bill) - approvedSen,
    canManage,
    canReopen: status === 'closed' && canManage
      && !someonePaid(records.map(p => ({ participantId: p.participantId, paymentStatus: p.share?.paymentStatus ?? 'owed', amountSen: p.share?.amountSen ?? 0 })), bill.payerParticipantId),
    ...blocker,
    // Someone Going can be chosen to pay; whoever already paid stays a choice whatever they answer or if they've left
    // (spec §6.2.4), or the Edit form would quietly hand the bill to someone else.
    members: members.filter(m => m.participantId === bill.payerParticipantId || (!m.left && m.answer === 'going'))
      .map(m => ({ participantId: m.participantId, name: m.name })),
    items,
    itemsTotalMinor: sum(items.map(item => item.amountMinor)),
    unclaimedMinor: sum(items.filter(item => item.claimants.length === 0).map(item => item.amountMinor)),
  };
}

/**
 * The payer's payment QR code, for members of the bill's event; null when the payer hasn't added one. With `inEvent`,
 * a bill in any other event is not_found.
 */
export async function getBillPayerQr(db: Db, actor: SessionUser, billId: string, inEvent?: string): Promise<PayQr | null> {
  const { bill } = await billForMember(db, actor, billId, inEvent);
  return getPayQrOfParticipant(db, bill.payerParticipantId);
}

/** A bill's receipt photo, for members of its event; null when it has none. With `inEvent`, as for getBillPayerQr. */
export async function getBillPhoto(db: Db, actor: SessionUser, billId: string, inEvent?: string): Promise<{ contentType: string; data: Buffer } | null> {
  const { bill } = await billForMember(db, actor, billId, inEvent);
  const [photo] = await db.select({ contentType: billPhotos.contentType, data: billPhotos.data })
    .from(billPhotos).where(eq(billPhotos.billId, bill.id));
  return photo ?? null;
}

/**
 * The transfer slip someone attached to "I've paid" (review #21), for the person who sent it, the payer and the organiser; null
 * when there is none (it is gone once the payer has answered). Anyone else, a person who isn't on Kabooom included, is
 * not_found. With `inEvent`, as for getBillPayerQr.
 */
export async function getBillSlip(db: Db, actor: SessionUser, billId: string, personKey: string, inEvent?: string): Promise<{ contentType: string; data: Buffer } | null> {
  const { bill, me } = await billForMember(db, actor, billId, inEvent);
  const { kind, id: participantId } = parsePersonKey(personKey);
  if (kind !== 'member' || !(me.isOrganiser || me.participantId === bill.payerParticipantId || me.participantId === participantId)) throw notFound();
  const [slip] = await db.select({ contentType: billSlips.contentType, data: billSlips.data })
    .from(billSlips)
    .innerJoin(billPeople, eq(billPeople.id, billSlips.billPersonId))
    .where(and(eq(billSlips.billId, bill.id), eq(billPeople.participantId, participantId)));
  return slip ?? null;
}

/** Where `me` stands on one bill (spec §6.9). */
function positionOn(bill: BillRow, people: BillPerson[], me: MemberContext, payerName: string): BillPosition {
  const mine = people.find(p => p.participantId === me.participantId);
  const isPayer = bill.payerParticipantId === me.participantId;
  if (bill.status === 'closed') {
    if (isPayer) {
      const others = people.filter(p => p.participantId !== me.participantId);
      return {
        kind: 'payer_closed',
        unpaid: others.filter(p => p.share?.paymentStatus !== 'paid').length,
        toConfirm: others.filter(p => p.share?.paymentStatus === 'says_paid').length,
      };
    }
    if (!mine?.share) return { kind: 'not_on_bill' };
    if (mine.share.paymentStatus === 'owed') return { kind: 'owe', amountSen: mine.share.amountSen, payerName };
    if (mine.share.paymentStatus === 'says_paid') return { kind: 'says_paid', payerName };
    return { kind: 'paid' };
  }
  if (isPayer) {
    const waiting = people.filter(p => p.status === 'waiting').length;
    return { kind: 'payer_open', waiting, ready: closeBlockerOf(bill.splitMode as BillView['splitMode'], people).closeBlocker === null };
  }
  // A member who isn't Going and has no entry isn't on this open bill (spec §6.2.4).
  if (!mine) return { kind: 'not_on_bill' };
  const status = mine.status;
  if (status === 'not_on_bill') return { kind: 'not_on_bill' };
  if (bill.splitMode === 'equal' || status === 'approved') return { kind: 'waiting_for_close', payerName };
  if (status === 'waiting') return { kind: 'waiting' };
  if (status === 'sent_back') return { kind: 'sent_back', note: mine.note };
  return { kind: 'enter_meal' };
}

/** A bill in a list, with the event it belongs to. */
export interface EventBill extends BillSummary { eventId: string; eventTitle: string }
/** A bill that isn't finished for you, for Home (spec §6.2). */
export interface PendingBill extends EventBill { needsYou: boolean }

/** Whether a bill still asks anything of you or of the people who owe you (spec §6.2). */
export function isPending(position: BillPosition): boolean {
  switch (position.kind) {
    case 'paid':
    case 'not_on_bill':
      return false;
    case 'payer_closed':
      return position.unpaid > 0;
    default:
      return true;
  }
}

/** Whether the next move on a bill is yours (spec §6.2). */
export function needsYou(position: BillPosition): boolean {
  switch (position.kind) {
    case 'enter_meal':
    case 'sent_back':
    case 'owe':
      return true;
    case 'payer_open':
      return position.waiting > 0 || position.ready;
    case 'payer_closed':
      return position.toConfirm > 0;
    default:
      return false;
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

/**
 * The bills of the events in `memberships` (the actor's place in each), newest first, each with where the
 * actor stands, plus what they owe and are owed on closed bills (spec §6.2, Bill split §6.9). Totals aren't
 * netted across bills. It takes the same few queries however many events there are. `outstanding` reads only bills
 * with something left to do: open, or closed with a share not yet confirmed as paid. Settled bills owe nothing and
 * ask nothing of anyone, so the totals are the same either way.
 */
async function billSheet(
  db: Db,
  memberships: MemberContext[],
  opts: { outstanding?: boolean } = {},
): Promise<{ bills: EventBill[]; youOweSen: number; owedToYouSen: number }> {
  const eventIds = memberships.map(m => m.eventId);
  if (eventIds.length === 0) return { bills: [], youOweSen: 0, owedToYouSen: 0 };
  // The bills, their entries and shares are each found through the bills of these events, so all five are read at once.
  const theirs = and(
    inArray(bills.eventId, eventIds),
    opts.outstanding
      ? or(eq(bills.status, 'open'), sql`exists (select 1 from ${billShares} s where s.bill_id = ${bills.id} and s.payment_status <> 'paid')`)
      : undefined,
  );
  const [rows, membersByEvent, titles, people, shares] = await Promise.all([
    db.select().from(bills).where(theirs).orderBy(desc(bills.createdAt), desc(bills.id)),
    listMembersByEvent(db, eventIds, 'ever'),
    db.select({ id: events.id, title: events.title }).from(events).where(inArray(events.id, eventIds)),
    db.select(getTableColumns(billPeople)).from(billPeople).innerJoin(bills, eq(bills.id, billPeople.billId)).where(theirs)
      .orderBy(asc(billPeople.createdAt), asc(billPeople.id)),
    db.select(getTableColumns(billShares)).from(billShares).innerJoin(bills, eq(bills.id, billShares.billId)).where(theirs),
  ]);
  const titleOf = new Map(titles.map(event => [event.id, event.title]));
  const meIn = new Map(memberships.map(m => [m.eventId, m]));
  const peopleOf = groupBy(people, row => row.billId);
  const sharesByBill = groupBy(shares, share => share.billId);

  let youOweSen = 0;
  let owedToYouSen = 0;
  const summaries = rows.map((bill): EventBill => {
    const me = meIn.get(bill.eventId)!;
    const members = membersByEvent.get(bill.eventId) ?? [];
    const closed = bill.status === 'closed';
    const onBill = assemblePeople(members, peopleOf.get(bill.id) ?? [], closed ? sharesByBill.get(bill.id) ?? [] : null);
    if (closed) {
      if (bill.payerParticipantId === me.participantId) {
        // Owed to you until you confirm it, including shares people say they've paid.
        owedToYouSen += sum(onBill.filter(p => p.participantId !== me.participantId && p.share !== null && p.share.paymentStatus !== 'paid').map(p => p.share!.amountSen));
      } else {
        // You owe only what you haven't said you've paid (spec §6.2).
        youOweSen += sum(onBill.filter(p => p.participantId === me.participantId && p.share?.paymentStatus === 'owed').map(p => p.share!.amountSen));
      }
    }
    const payerName = members.find(m => m.participantId === bill.payerParticipantId)?.name ?? '';
    return {
      id: bill.id,
      description: bill.description,
      totalSen: bill.totalSen,
      currency: bill.currency,
      foreignTotal: bill.foreignTotal,
      payerName,
      splitMode: bill.splitMode as BillSummary['splitMode'],
      status: bill.status as BillSummary['status'],
      position: positionOn(bill, onBill, me, payerName),
      eventId: bill.eventId,
      eventTitle: titleOf.get(bill.eventId) ?? '',
    };
  });
  return { bills: summaries, youOweSen, owedToYouSen };
}

/** The currency of an event's most recent bill, which the next Add a bill form starts on; ringgit when it has none (spec §6.3). */
export async function lastBillCurrency(db: Db, eventId: string): Promise<string> {
  const [latest] = await db.select({ currency: bills.currency }).from(bills).where(eq(bills.eventId, eventId))
    .orderBy(desc(bills.createdAt), desc(bills.id)).limit(1);
  return latest?.currency ?? 'MYR';
}

/** How an event's most recent bill was split, which the next Add a bill form starts on, like its currency; by meal when it has none. */
export async function lastBillSplitMode(db: Db, eventId: string): Promise<'by_meal' | 'equal'> {
  const [latest] = await db.select({ splitMode: bills.splitMode }).from(bills).where(eq(bills.eventId, eventId))
    .orderBy(desc(bills.createdAt), desc(bills.id)).limit(1);
  return latest?.splitMode === 'equal' ? 'equal' : 'by_meal';
}

/** An event's bills, newest first, each with where the actor stands, plus the totals for that event (Bill split §6.9). */
export async function listBillsForEvent(
  db: Db,
  actor: SessionUser,
  eventId: string,
): Promise<{ bills: EventBill[]; youOweSen: number; owedToYouSen: number }> {
  return billSheet(db, [await requireMember(db, actor, eventId)]);
}

/** The bills that aren't finished for you: the ones whose next move is yours first, then the rest, each in the order given. */
function toSortOut(sheetBills: EventBill[]): PendingBill[] {
  const pending = sheetBills.filter(bill => isPending(bill.position)).map(bill => ({ ...bill, needsYou: needsYou(bill.position) }));
  return [...pending.filter(bill => bill.needsYou), ...pending.filter(bill => !bill.needsYou)];
}

/**
 * Every bill that isn't finished for you, across the events you've joined (spec §6.2):
 * the ones whose next move is yours first, then the rest, newest first within each; plus the totals.
 */
export async function listPendingBills(db: Db, actor: SessionUser): Promise<{ bills: PendingBill[]; youOweSen: number; owedToYouSen: number }> {
  const memberships = await db
    .select({ eventId: participants.eventId, participantId: participants.id, role: participants.role })
    .from(participants)
    .where(and(eq(participants.userId, actor.id), ne(participants.answer, 'invited'), isNull(participants.leftAt)));
  const sheet = await billSheet(db, memberships.map(m => ({ eventId: m.eventId, participantId: m.participantId, isOrganiser: m.role === 'host' })),
    { outstanding: true });
  return { bills: toSortOut(sheet.bills), youOweSen: sheet.youOweSen, owedToYouSen: sheet.owedToYouSen };
}

/** What one person still owes one payer across an event's closed bills, with nothing netted off (Bill split §6.9). */
export interface OutstandingDebt {
  debtor: string;
  debtorIsYou: boolean;
  payer: string;
  payerIsYou: boolean;
  /** Everything they owe the payer that the payer hasn't confirmed, including what they say they've paid. */
  amountSen: number;
  /** How many bills it's across, and how many of those the debtor says they've paid and are waiting to be confirmed. */
  billCount: number;
  sayPaidCount: number;
  /** Who they are in the event: the debtor's place (null for someone who isn't on Kabooom) and the payer's, to say whom to settle with. */
  debtorParticipantId: string | null;
  payerParticipantId: string;
  /** What is still plainly owed (not yet said paid): how many shares and how much. "Settle with" marks these as paid by the debtor. */
  owedCount: number;
  owedSen: number;
  /** What the debtor has said they paid, waiting for the payer: how much. "Got it" confirms these. */
  saysPaidSen: number;
}

/** Everything about an event's bills on one page, as the actor sees it: Home's "Bills to sort out", for one event, and more. */
export interface BillsDashboard {
  eventId: string;
  eventTitle: string;
  /** Every bill, newest first. */
  bills: EventBill[];
  /** The ones that aren't finished for you, as on Home. */
  toSort: PendingBill[];
  /** The total of every bill in ringgit, and how many are still open. */
  spentSen: number;
  openCount: number;
  /** Bills that are closed with nothing left to pay, and the ringgit still to be paid across all the closed ones. */
  settledCount: number;
  stillOwedSen: number;
  youOweSen: number;
  owedToYouSen: number;
  /** What you've said you paid that the payer hasn't confirmed: not in `youOweSen`, still in `debts`. */
  youWaitingSen: number;
  /** Who still owes whom, largest first. */
  debts: OutstandingDebt[];
  /** The same debts where two people owe each other both ways, set against each other (review #21). */
  netted: Netted[];
  /** The viewer's own key in `netted`: their place in the event. */
  youKey: string;
}

/** An event's bills as a dashboard, for a member of the event (anyone else gets not_found). */
export async function getBillsDashboard(db: Db, actor: SessionUser, eventId: string): Promise<BillsDashboard> {
  const me = await requireMember(db, actor, eventId);
  const [sheet, [event], members, unpaid] = await Promise.all([
    billSheet(db, [me]),
    db.select({ title: events.title }).from(events).where(eq(events.id, eventId)),
    // Everyone who ever answered, so a debt to or from someone who has since left still names them.
    listMembers(db, eventId, 'ever'),
    db.select({
      billId: bills.id, payerParticipantId: bills.payerParticipantId, amountSen: billShares.amountSen, paymentStatus: billShares.paymentStatus,
      participantId: billPeople.participantId, billPersonId: billPeople.id, guestName: billPeople.guestName,
    })
      .from(billShares)
      .innerJoin(bills, eq(bills.id, billShares.billId))
      .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId))
      .where(and(eq(bills.eventId, eventId), ne(billShares.paymentStatus, 'paid'), gt(billShares.amountSen, 0))),
  ]);
  if (!event) throw notFound();
  const nameOf = new Map(members.map(m => [m.participantId, m.name]));

  const grouped = new Map<string, OutstandingDebt & { billIds: Set<string> }>();
  for (const row of unpaid) {
    // A person on Kabooom is told apart by their place in the event; someone who isn't, by their row on the bill.
    const key = `${row.participantId ?? `guest:${row.billPersonId}`}>${row.payerParticipantId}`;
    const debt = grouped.get(key) ?? {
      debtor: row.participantId ? nameOf.get(row.participantId) ?? '' : row.guestName ?? '',
      debtorIsYou: row.participantId === me.participantId,
      payer: nameOf.get(row.payerParticipantId) ?? '',
      payerIsYou: row.payerParticipantId === me.participantId,
      amountSen: 0, billCount: 0, sayPaidCount: 0, billIds: new Set<string>(),
      debtorParticipantId: row.participantId, payerParticipantId: row.payerParticipantId, owedCount: 0, owedSen: 0, saysPaidSen: 0,
    };
    debt.amountSen += row.amountSen;
    debt.billIds.add(row.billId);
    if (row.paymentStatus === 'says_paid') {
      debt.sayPaidCount += 1;
      debt.saysPaidSen += row.amountSen;
    } else {
      debt.owedCount += 1;
      debt.owedSen += row.amountSen;
    }
    grouped.set(key, debt);
  }
  const debts = [...grouped.values()]
    .map(({ billIds, ...debt }) => ({ ...debt, billCount: billIds.size }))
    .sort((a, b) => b.amountSen - a.amountSen || a.debtor.localeCompare(b.debtor) || a.payer.localeCompare(b.payer));

  const billsWithDebt = new Set(unpaid.map(row => row.billId));
  return {
    eventId,
    eventTitle: event.title,
    bills: sheet.bills,
    toSort: toSortOut(sheet.bills),
    spentSen: sum(sheet.bills.map(bill => bill.totalSen)),
    openCount: sheet.bills.filter(bill => bill.status === 'open').length,
    settledCount: sheet.bills.filter(bill => bill.status === 'closed' && !billsWithDebt.has(bill.id)).length,
    stillOwedSen: sum(unpaid.map(row => row.amountSen)),
    youOweSen: sheet.youOweSen,
    owedToYouSen: sheet.owedToYouSen,
    youWaitingSen: sum(unpaid.filter(row => row.participantId === me.participantId && row.paymentStatus === 'says_paid').map(row => row.amountSen)),
    debts,
    youKey: me.participantId,
    netted: netBetweenPeople(unpaid.map(row => ({
      fromKey: row.participantId ?? `guest:${row.billPersonId}`,
      fromName: row.participantId ? nameOf.get(row.participantId) ?? '' : row.guestName ?? '',
      toKey: row.payerParticipantId,
      toName: nameOf.get(row.payerParticipantId) ?? '',
      amountSen: row.amountSen,
    }))),
  };
}
