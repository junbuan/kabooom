import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { billPeople, billPhotos, bills, events } from '../db/schema';
import { notFound } from '../errors';
import { listMembers, requireMember, type MemberContext } from '../events';
import type { SessionUser } from '../session';
import { guestKey, joinedMemberName, memberKey } from './access';

/** Reading bills as a member sees them (spec §6, §9). */

export type PersonStatus = 'not_entered' | 'waiting' | 'approved' | 'sent_back' | 'not_on_bill';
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
  share: { amountSen: number; paymentStatus: 'owed' | 'says_paid' | 'paid' } | null;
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
  payer: { participantId: string; name: string; isYou: boolean; payDetails: string };
  /** In bill order: the organiser, then members by when they were invited, then people not on Kaboom by when they were added. */
  people: BillPersonView[];
  you: BillPersonView | null;
  approvedSen: number;
  waitingSen: number;
  /** The total less approved meals. Negative when the meals add up to more than the bill. */
  poolLeftSen: number;
  /** The payer or the organiser. */
  canManage: boolean;
  canReopen: boolean;
  closeBlocker: CloseBlocker;
  /** By meal: people still neither approved nor marked as not on this bill. */
  peopleLeft: number;
  /** Everyone in the event, for choosing who paid. */
  members: { participantId: string; name: string }[];
}

type BillRow = typeof bills.$inferSelect;

/** The bill, if the actor has joined its event. Anyone else gets not_found, as for a bill that doesn't exist. */
async function billForMember(db: Db, actor: SessionUser, billId: string): Promise<{ bill: BillRow; me: MemberContext }> {
  const [bill] = await db.select().from(bills).where(eq(bills.id, billId));
  if (!bill) throw notFound();
  const me = await requireMember(db, actor, bill.eventId);
  return { bill, me };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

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
 * Everyone on an open bill, in bill order: every member of the event (someone with no entry yet is
 * "Not entered", including people who joined after the bill was added), then the people not on Kaboom.
 */
async function openBillPeople(db: Db, bill: BillRow, me: MemberContext): Promise<{ people: BillPersonView[]; members: { participantId: string; name: string }[] }> {
  const members = await listMembers(db, bill.eventId);
  const rows = await db.select().from(billPeople).where(eq(billPeople.billId, bill.id)).orderBy(asc(billPeople.createdAt), asc(billPeople.id));
  const byParticipant = new Map(rows.filter(row => row.participantId !== null).map(row => [row.participantId!, row]));
  const people: BillPersonView[] = [
    ...members.map(m => {
      const row = byParticipant.get(m.participantId);
      return {
        key: memberKey(m.participantId),
        name: m.name,
        isGuest: false,
        isYou: m.participantId === me.participantId,
        isPayer: m.participantId === bill.payerParticipantId,
        status: (row?.status ?? 'not_entered') as PersonStatus,
        mealSen: row?.mealSen ?? null,
        note: row?.note ?? null,
        share: null,
      };
    }),
    ...rows.filter(row => row.guestName !== null).map(row => ({
      key: guestKey(row.id),
      name: row.guestName!,
      isGuest: true,
      isYou: false,
      isPayer: false,
      status: row.status as PersonStatus,
      mealSen: row.mealSen,
      note: row.note,
      share: null,
    })),
  ];
  return { people, members: members.map(m => ({ participantId: m.participantId, name: m.name })) };
}

/** One bill as the actor sees it. */
export async function getBillForUser(db: Db, actor: SessionUser, billId: string): Promise<BillView> {
  const { bill, me } = await billForMember(db, actor, billId);
  const [event] = await db.select({ title: events.title }).from(events).where(eq(events.id, bill.eventId));
  const [photo] = await db.select({ billId: billPhotos.billId }).from(billPhotos).where(eq(billPhotos.billId, bill.id));
  const { people, members } = await openBillPeople(db, bill, me);
  const splitMode = bill.splitMode as BillView['splitMode'];
  const status = bill.status as BillView['status'];
  const approvedSen = sum(people.filter(p => p.status === 'approved').map(p => p.mealSen ?? 0));
  const waitingSen = sum(people.filter(p => p.status === 'waiting').map(p => p.mealSen ?? 0));
  const blocker = status === 'open' ? closeBlockerOf(splitMode, people) : { closeBlocker: null, peopleLeft: 0 };
  const payerName = members.find(m => m.participantId === bill.payerParticipantId)?.name
    ?? await joinedMemberName(db, bill.eventId, bill.payerParticipantId).catch(() => '');

  return {
    id: bill.id,
    eventId: bill.eventId,
    eventTitle: event?.title ?? '',
    description: bill.description,
    totalSen: bill.totalSen,
    splitMode,
    status,
    hasPhoto: photo !== undefined,
    payer: { participantId: bill.payerParticipantId, name: payerName, isYou: bill.payerParticipantId === me.participantId, payDetails: '' },
    people,
    you: people.find(p => p.isYou) ?? null,
    approvedSen,
    waitingSen,
    poolLeftSen: bill.totalSen - approvedSen,
    canManage: me.isOrganiser || me.participantId === bill.payerParticipantId,
    canReopen: false,
    ...blocker,
    members,
  };
}

/** A bill's receipt photo, for members of its event; null when it has none. */
export async function getBillPhoto(db: Db, actor: SessionUser, billId: string): Promise<{ contentType: string; data: Buffer } | null> {
  const { bill } = await billForMember(db, actor, billId);
  const [photo] = await db.select({ contentType: billPhotos.contentType, data: billPhotos.data })
    .from(billPhotos).where(eq(billPhotos.billId, bill.id));
  return photo ?? null;
}
