import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { billPeople, billPhotos, billShares, bills, events, participants } from '../db/schema';
import { notFound } from '../errors';
import { listMembers, requireMember, type EventMember, type MemberContext } from '../events';
import { getPayDetails, getPayQr, hasPayQr } from '../profiles';
import type { SessionUser } from '../session';
import { guestKey, memberKey } from './access';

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
}

export interface BillView {
  id: string;
  eventId: string;
  eventTitle: string;
  description: string;
  totalSen: number;
  splitMode: 'by_meal' | 'equal';
  status: 'open' | 'closed';
  hasPhoto: boolean;
  /** `payDetails` is the payer's "How to pay me", '' when they haven't set one; `hasPayQr` says they added a QR code. */
  payer: { participantId: string; name: string; isYou: boolean; payDetails: string; hasPayQr: boolean };
  /**
   * In bill order: the organiser, then members by when they were invited, then people not on Kaboom by
   * when they were added. Open: everyone in the event. Closed: exactly the people with shares, frozen.
   */
  people: BillPersonView[];
  you: BillPersonView | null;
  approvedSen: number;
  waitingSen: number;
  /** The total less approved meals. Negative when the meals add up to more than the bill. */
  poolLeftSen: number;
  /** The payer or the organiser. */
  canManage: boolean;
  /** Closed, you may manage it, and nobody but the payer has paid yet. */
  canReopen: boolean;
  closeBlocker: CloseBlocker;
  /** By meal: people still neither approved nor marked as not on this bill. */
  peopleLeft: number;
  /** Everyone in the event, for choosing who paid. */
  members: { participantId: string; name: string }[];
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
  | { kind: 'payer_closed'; unpaid: number };

export interface BillSummary {
  id: string;
  description: string;
  totalSen: number;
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
  /** The event participant; null for someone not on Kaboom. */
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
 * The people on a bill in bill order. Open: every member of the event (someone with no entry yet is
 * "Not entered", including people who joined after the bill was added), then the people not on Kaboom.
 * Closed: exactly the people with shares, so later joiners never appear.
 */
function assemblePeople(members: EventMember[], rows: BillPersonRow[], shares: ShareRow[] | null): BillPerson[] {
  const shareOf = new Map((shares ?? []).map(share => [share.billPersonId, share]));
  const byParticipant = new Map(rows.filter(row => row.participantId !== null).map(row => [row.participantId!, row]));
  const guests = rows.filter(row => row.guestName !== null);
  const toShare = (rowId: string | null): BillPerson['share'] => {
    const share = rowId ? shareOf.get(rowId) : undefined;
    return share ? { amountSen: share.amountSen, paymentStatus: share.paymentStatus as PaymentStatus } : null;
  };
  const people: BillPerson[] = [
    ...members.map(m => {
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
  return assemblePeople(await listMembers(db, eventId), await rowsOf(db, [billId]), null);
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

/** The bill, if the actor has joined its event. Anyone else gets not_found, as for a bill that doesn't exist. */
async function billForMember(db: Db, actor: SessionUser, billId: string): Promise<{ bill: BillRow; me: MemberContext }> {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw notFound();
  const me = await requireMember(db, actor, bill.eventId);
  return { bill, me };
}

/** One bill as the actor sees it. */
export async function getBillForUser(db: Db, actor: SessionUser, billId: string): Promise<BillView> {
  const { bill, me } = await billForMember(db, actor, billId);
  const [event] = await db.select({ title: events.title }).from(events).where(eq(events.id, bill.eventId));
  const [photo] = await db.select({ billId: billPhotos.billId }).from(billPhotos).where(eq(billPhotos.billId, bill.id));
  const [payerRow] = await db.select({ userId: participants.userId }).from(participants).where(eq(participants.id, bill.payerParticipantId));
  const members = await listMembers(db, bill.eventId);
  const status = bill.status as BillView['status'];
  const splitMode = bill.splitMode as BillView['splitMode'];
  const records = assemblePeople(members, await rowsOf(db, [bill.id]), status === 'closed' ? await sharesOf(db, [bill.id]) : null);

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
  }));
  const approvedSen = sum(people.filter(p => p.status === 'approved').map(p => p.mealSen ?? 0));
  const waitingSen = sum(people.filter(p => p.status === 'waiting').map(p => p.mealSen ?? 0));
  const canManage = me.isOrganiser || me.participantId === bill.payerParticipantId;
  const blocker = status === 'open' ? closeBlockerOf(splitMode, people) : { closeBlocker: null, peopleLeft: 0 };

  return {
    id: bill.id,
    eventId: bill.eventId,
    eventTitle: event?.title ?? '',
    description: bill.description,
    totalSen: bill.totalSen,
    splitMode,
    status,
    hasPhoto: photo !== undefined,
    payer: {
      participantId: bill.payerParticipantId,
      name: members.find(m => m.participantId === bill.payerParticipantId)?.name ?? '',
      isYou: bill.payerParticipantId === me.participantId,
      payDetails: payerRow?.userId ? await getPayDetails(db, payerRow.userId) : '',
      hasPayQr: payerRow?.userId ? await hasPayQr(db, payerRow.userId) : false,
    },
    people,
    you: people.find(p => p.isYou) ?? null,
    approvedSen,
    waitingSen,
    poolLeftSen: bill.totalSen - approvedSen,
    canManage,
    canReopen: status === 'closed' && canManage
      && !someonePaid(records.map(p => ({ participantId: p.participantId, paymentStatus: p.share?.paymentStatus ?? 'owed', amountSen: p.share?.amountSen ?? 0 })), bill.payerParticipantId),
    ...blocker,
    members: members.map(m => ({ participantId: m.participantId, name: m.name })),
  };
}

/** The payer's payment QR code, for members of the bill's event; null when the payer hasn't added one. */
export async function getBillPayerQr(db: Db, actor: SessionUser, billId: string): Promise<{ contentType: string; data: Buffer } | null> {
  const { bill } = await billForMember(db, actor, billId);
  const [payer] = await db.select({ userId: participants.userId }).from(participants).where(eq(participants.id, bill.payerParticipantId));
  return payer?.userId ? getPayQr(db, payer.userId) : null;
}

/** A bill's receipt photo, for members of its event; null when it has none. */
export async function getBillPhoto(db: Db, actor: SessionUser, billId: string): Promise<{ contentType: string; data: Buffer } | null> {
  const { bill } = await billForMember(db, actor, billId);
  const [photo] = await db.select({ contentType: billPhotos.contentType, data: billPhotos.data })
    .from(billPhotos).where(eq(billPhotos.billId, bill.id));
  return photo ?? null;
}

/** Where `me` stands on one bill (spec §6.9). */
function positionOn(bill: BillRow, people: BillPerson[], me: MemberContext, payerName: string): BillPosition {
  const mine = people.find(p => p.participantId === me.participantId);
  const isPayer = bill.payerParticipantId === me.participantId;
  if (bill.status === 'closed') {
    if (isPayer) return { kind: 'payer_closed', unpaid: people.filter(p => p.participantId !== me.participantId && p.share?.paymentStatus !== 'paid').length };
    if (!mine?.share) return { kind: 'not_on_bill' };
    if (mine.share.paymentStatus === 'owed') return { kind: 'owe', amountSen: mine.share.amountSen, payerName };
    if (mine.share.paymentStatus === 'says_paid') return { kind: 'says_paid', payerName };
    return { kind: 'paid' };
  }
  if (isPayer) {
    const waiting = people.filter(p => p.status === 'waiting').length;
    return { kind: 'payer_open', waiting, ready: closeBlockerOf(bill.splitMode as BillView['splitMode'], people).closeBlocker === null };
  }
  const status = mine?.status ?? 'not_entered';
  if (status === 'not_on_bill') return { kind: 'not_on_bill' };
  if (bill.splitMode === 'equal' || status === 'approved') return { kind: 'waiting_for_close', payerName };
  if (status === 'waiting') return { kind: 'waiting' };
  if (status === 'sent_back') return { kind: 'sent_back', note: mine?.note ?? null };
  return { kind: 'enter_meal' };
}

/**
 * An event's bills, newest first, each with where the actor stands, plus what they owe and are owed on
 * closed bills. The totals are not netted across bills (spec §6.9).
 */
export async function listBillsForEvent(
  db: Db,
  actor: SessionUser,
  eventId: string,
): Promise<{ bills: BillSummary[]; youOweSen: number; owedToYouSen: number }> {
  const me = await requireMember(db, actor, eventId);
  const rows = await db.select().from(bills).where(eq(bills.eventId, eventId)).orderBy(desc(bills.createdAt), desc(bills.id));
  const ids = rows.map(bill => bill.id);
  const [members, people, shares] = await Promise.all([listMembers(db, eventId), rowsOf(db, ids), sharesOf(db, ids)]);
  const nameOf = new Map(members.map(m => [m.participantId, m.name]));

  let youOweSen = 0;
  let owedToYouSen = 0;
  const summaries = rows.map(bill => {
    const closed = bill.status === 'closed';
    const onBill = assemblePeople(
      members,
      people.filter(row => row.billId === bill.id),
      closed ? shares.filter(share => share.billId === bill.id) : null,
    );
    if (closed) {
      const unpaid = (p: BillPerson) => p.share !== null && p.share.paymentStatus !== 'paid';
      if (bill.payerParticipantId === me.participantId) {
        owedToYouSen += sum(onBill.filter(p => p.participantId !== me.participantId && unpaid(p)).map(p => p.share!.amountSen));
      } else {
        youOweSen += sum(onBill.filter(p => p.participantId === me.participantId && unpaid(p)).map(p => p.share!.amountSen));
      }
    }
    const payerName = nameOf.get(bill.payerParticipantId) ?? '';
    return {
      id: bill.id,
      description: bill.description,
      totalSen: bill.totalSen,
      payerName,
      splitMode: bill.splitMode as BillSummary['splitMode'],
      status: bill.status as BillSummary['status'],
      position: positionOn(bill, onBill, me, payerName),
    };
  });
  return { bills: summaries, youOweSen, owedToYouSen };
}
