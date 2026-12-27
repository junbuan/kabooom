import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { guestKey, inEventsOf, memberKey } from './bills/access';
import { listPendingBills } from './bills/read';
import type { Db } from './db/client';
import { billPeople, billShares, bills, eventDateOptions, eventDateVotes, events, participants, user } from './db/schema';
import { listEventsForUser, type EventTile } from './events';
import type { SessionUser } from './session';

/**
 * Activity's To do (spec §6.5): what's waiting on you, worked out live from how things stand. Each item names
 * the bill or event it's about; the page words it with `todoText` and offers its buttons.
 */

interface BillRef { billId: string; eventId: string; billDescription: string; eventTitle: string }

export type TodoItem =
  | { kind: 'invitation'; event: EventTile }
  | ({ kind: 'owe'; payerName: string; amountSen: number } & BillRef)
  | ({ kind: 'confirm'; personKey: string; name: string; amountSen: number } & BillRef)
  | ({ kind: 'approve'; personKey: string; name: string; mealSen: number; currency: string } & BillRef)
  | ({ kind: 'enter_meal' } & BillRef)
  | ({ kind: 'close' } & BillRef)
  | { kind: 'vote'; eventId: string; eventTitle: string };

const payer = alias(participants, 'payer');
const person = alias(participants, 'person');

/** A person on a bill: a member by their participant, or someone not on Kabooom by their row. */
const keyOf = (row: { participantId: string | null; billPersonId: string }) =>
  row.participantId ? memberKey(row.participantId) : guestKey(row.billPersonId);

/**
 * The people on one bill, as they were put on it. Closing a bill split equally puts everyone on it at the same moment, so those come in
 * the order they were invited, as on the bill's own page. Left unsaid, their order would depend on how Postgres went about finding them.
 */
const asPutOnBill = [asc(billPeople.createdAt), asc(person.invitedAt), asc(person.id)];

/** Payments marked as paid to the actor, on bills the actor paid, waiting for Got it. Only the payer can know. `limit` stops at that many. */
async function paymentsToConfirm(db: Db, actor: SessionUser, limit?: number) {
  const query = db.select({
    billId: bills.id, eventId: bills.eventId, billDescription: bills.description, eventTitle: events.title,
    billPersonId: billPeople.id, participantId: billPeople.participantId, guestName: billPeople.guestName,
    memberName: user.name, amountSen: billShares.amountSen,
  })
    .from(billShares)
    .innerJoin(bills, eq(bills.id, billShares.billId))
    .innerJoin(events, eq(events.id, bills.eventId))
    .innerJoin(payer, eq(payer.id, bills.payerParticipantId))
    .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId))
    .leftJoin(person, eq(person.id, billPeople.participantId))
    .leftJoin(user, eq(user.id, person.userId))
    .where(and(inEventsOf(actor), eq(payer.userId, actor.id), eq(bills.status, 'closed'), eq(billShares.paymentStatus, 'says_paid')))
    .orderBy(asc(bills.closedAt), asc(bills.id), ...asPutOnBill);
  const rows = await (limit === undefined ? query : query.limit(limit));
  return rows.map(row => ({
    kind: 'confirm' as const, billId: row.billId, eventId: row.eventId, billDescription: row.billDescription, eventTitle: row.eventTitle,
    personKey: keyOf(row), name: row.memberName ?? row.guestName ?? '', amountSen: row.amountSen,
  }));
}

/** Meals waiting for approval on open bills split by meal, where the actor paid or organises. `limit` stops at that many. */
async function mealsToApprove(db: Db, actor: SessionUser, limit?: number) {
  const query = db.select({
    billId: bills.id, eventId: bills.eventId, billDescription: bills.description, eventTitle: events.title,
    billPersonId: billPeople.id, participantId: billPeople.participantId, guestName: billPeople.guestName,
    memberName: user.name, mealSen: billPeople.mealSen, currency: bills.currency,
  })
    .from(billPeople)
    .innerJoin(bills, eq(bills.id, billPeople.billId))
    .innerJoin(events, eq(events.id, bills.eventId))
    .innerJoin(payer, eq(payer.id, bills.payerParticipantId))
    .leftJoin(person, eq(person.id, billPeople.participantId))
    .leftJoin(user, eq(user.id, person.userId))
    .where(and(
      inEventsOf(actor), eq(bills.status, 'open'), eq(bills.splitMode, 'by_meal'), eq(billPeople.status, 'waiting'),
      or(eq(payer.userId, actor.id), eq(events.hostId, actor.id)),
    ))
    .orderBy(asc(bills.createdAt), asc(bills.id), ...asPutOnBill);
  const rows = await (limit === undefined ? query : query.limit(limit));
  return rows.map(row => ({
    kind: 'approve' as const, billId: row.billId, eventId: row.eventId, billDescription: row.billDescription, eventTitle: row.eventTitle,
    personKey: keyOf(row), name: row.memberName ?? row.guestName ?? '', mealSen: row.mealSen ?? 0, currency: row.currency,
  }));
}

/**
 * Open bills split by meal that the actor paid, where the actor's own meal isn't in yet or was sent back. The
 * payer's place on a bill speaks for the payer's job (approving, closing), not their own meal, so it's looked up
 * here. The payer is on the bill as the bill page lists people: Going, or with an entry of their own already
 * (see assemblePeople in bills/read.ts). A cleared meal leaves no entry; closing a bill split equally leaves a
 * not_entered row that reopening keeps; one marked not on the bill is not asked.
 */
async function payersOwnMealsToEnter(db: Db, actor: SessionUser): Promise<Set<string>> {
  const rows = await db.select({ billId: bills.id })
    .from(bills)
    .innerJoin(events, eq(events.id, bills.eventId))
    .innerJoin(payer, eq(payer.id, bills.payerParticipantId))
    .leftJoin(billPeople, and(eq(billPeople.billId, bills.id), eq(billPeople.participantId, payer.id)))
    .where(and(
      inEventsOf(actor), eq(payer.userId, actor.id), eq(bills.status, 'open'), eq(bills.splitMode, 'by_meal'),
      or(and(isNull(billPeople.id), eq(payer.answer, 'going')), inArray(billPeople.status, ['not_entered', 'sent_back'])),
    ));
  return new Set(rows.map(row => row.billId));
}

/** Events with an open date vote where the actor has answered and hasn't ticked any date yet. `limit` stops at that many. */
async function votesToTick(db: Db, actor: SessionUser, limit?: number) {
  const query = db.select({ eventId: events.id, eventTitle: events.title })
    .from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(and(
      eq(participants.userId, actor.id), ne(participants.answer, 'invited'), isNull(participants.leftAt), isNull(events.cancelledAt),
      sql`exists (select 1 from ${eventDateOptions} o where o.event_id = ${events.id})`,
      sql`not exists (select 1 from ${eventDateVotes} v join ${eventDateOptions} o on o.id = v.option_id where o.event_id = ${events.id} and v.participant_id = ${participants.id})`,
    ))
    .orderBy(asc(events.startsAt), asc(events.id));
  const rows = await (limit === undefined ? query : query.limit(limit));
  return rows.map(row => ({ kind: 'vote' as const, eventId: row.eventId, eventTitle: row.eventTitle }));
}

/** Whether the actor has an invitation to answer, as `listEventsForUser` would list it: any date, but not one to a cancelled event. */
async function hasInvitation(db: Db, actor: SessionUser): Promise<boolean> {
  const [row] = await db.select({ id: participants.id }).from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(and(eq(participants.userId, actor.id), eq(participants.answer, 'invited'), isNull(participants.leftAt), isNull(events.cancelledAt)))
    .limit(1);
  return row !== undefined;
}

/** Whether the actor is in an event with a bill that isn't finished: open, or closed with money not yet paid. */
async function onUnfinishedBill(db: Db, actor: SessionUser): Promise<boolean> {
  const [row] = await db.select({ id: bills.id }).from(bills)
    .innerJoin(participants, and(eq(participants.eventId, bills.eventId), eq(participants.userId, actor.id), ne(participants.answer, 'invited'), isNull(participants.leftAt)))
    .where(or(
      eq(bills.status, 'open'),
      sql`exists (select 1 from ${billShares} s where s.bill_id = ${bills.id} and s.payment_status <> 'paid' and s.amount_sen > 0)`,
    ))
    .limit(1);
  return row !== undefined;
}

/** What `listPendingBills` gives, for a caller that has already asked for it. */
type PendingBills = ReturnType<typeof listPendingBills>;

/** What the actor's unfinished bills ask of them: money owed, their own meals to enter, and bills ready to close. */
async function billTodos(db: Db, actor: SessionUser, reading: PendingBills = listPendingBills(db, actor)): Promise<{ owe: TodoItem[]; enterMeal: TodoItem[]; close: TodoItem[] }> {
  const [pending, ownMeals] = await Promise.all([reading, payersOwnMealsToEnter(db, actor)]);
  const ref = (bill: (typeof pending.bills)[number]): BillRef => ({ billId: bill.id, eventId: bill.eventId, billDescription: bill.description, eventTitle: bill.eventTitle });
  const owe: TodoItem[] = [];
  const enterMeal: TodoItem[] = [];
  const close: TodoItem[] = [];
  for (const bill of pending.bills) {
    const position = bill.position;
    if (position.kind === 'owe') owe.push({ kind: 'owe', ...ref(bill), payerName: position.payerName, amountSen: position.amountSen });
    else if (position.kind === 'enter_meal' || position.kind === 'sent_back') enterMeal.push({ kind: 'enter_meal', ...ref(bill) });
    // A payer still to enter their own meal can't close yet: that meal is what's left.
    else if (position.kind === 'payer_open' && ownMeals.has(bill.id)) enterMeal.push({ kind: 'enter_meal', ...ref(bill) });
    else if (position.kind === 'payer_open' && position.ready) close.push({ kind: 'close', ...ref(bill) });
  }
  return { owe, enterMeal, close };
}

/**
 * Whether anything is waiting on the actor: the dot on Activity's icon, which every page asks for. So it asks the cheap
 * questions first, one row each is enough (an invitation, a payment to confirm, a meal to approve, a date to tick), and only
 * when none says yes and the actor is on a bill that isn't finished does it look at the bills themselves, for what only they can
 * tell: money owed, a meal to enter, a bill ready to close. It never says anything `listTodo` wouldn't. `bills` is the actor's
 * pending bills, from a page that reads them anyway.
 */
export async function hasTodo(db: Db, actor: SessionUser, bills?: PendingBills): Promise<boolean> {
  const [invited, confirm, approve, vote] = await Promise.all([
    hasInvitation(db, actor), paymentsToConfirm(db, actor, 1), mealsToApprove(db, actor, 1), votesToTick(db, actor, 1),
  ]);
  if (invited || confirm.length > 0 || approve.length > 0 || vote.length > 0) return true;
  if (!bills && !(await onUnfinishedBill(db, actor))) return false;
  const { owe, enterMeal, close } = await billTodos(db, actor, bills);
  return owe.length + enterMeal.length + close.length > 0;
}

/**
 * What's waiting on the actor, in this order: invitations to answer, money owed, payments to confirm, meals to
 * approve, meals to enter, bills ready to close, and date votes to tick (spec §6.5).
 */
export async function listTodo(db: Db, actor: SessionUser, now = new Date()): Promise<TodoItem[]> {
  const [lists, { owe, enterMeal, close }, confirm, approve, vote] = await Promise.all([
    listEventsForUser(db, actor, now, 'current'), billTodos(db, actor), paymentsToConfirm(db, actor), mealsToApprove(db, actor), votesToTick(db, actor),
  ]);
  return [
    ...lists.invitations.map(event => ({ kind: 'invitation' as const, event })),
    ...owe, ...confirm, ...approve, ...enterMeal, ...close, ...vote,
  ];
}
