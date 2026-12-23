import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { account, activity, billShares, bills, emailLog, eventDateVotes, events, eventUpdates, participants, profiles, session, user, verification } from './db/schema';
import { conflict, notFound } from './errors';
import { holdsMoney } from './membership';
import type { SessionUser } from './session';

/**
 * Deleting an account (review #19). The person goes, and what other people have with them stays whole: the account is
 * anonymised, not removed, so a bill that was settled keeps its lines and its totals, and shows "Former member" where the name
 * was. Nobody's debt may vanish this way (the same rule as leaving an event), and nobody's event may be left without an
 * organiser: an event they organise that other people are in must be handed over or deleted first. An event they organise
 * on their own goes with them.
 */

/** What a person who deleted their account is called, on the bills and in the lines that remember them. */
export const FORMER_MEMBER = 'Former member';

/** The address that takes the place of theirs: unique to them, and one that mail can never reach (".invalid" is reserved). */
export const deletedEmail = (userId: string) => `deleted-${userId.toLowerCase()}@deleted.invalid`;

/** What the sign-in library sends codes for. Kabooom only uses the first, but anyone can ask its endpoint for the others. */
const OTP_KINDS = ['sign-in', 'email-verification', 'forget-password'];

export interface Blocker { id: string; title: string }
export interface DeletionBlockers {
  /** Events they organise with other people in them: each is to hand over, or delete. */
  organising: Blocker[];
  /** Events where a bill that isn't settled still ties them to money. */
  money: Blocker[];
}

/** "Steamboat Night", "Penang trip" and 2 more: up to three names in quotes. */
export function titlesText(titles: string[]): string {
  const shown = titles.slice(0, 3).map(title => `"${title}"`);
  const rest = titles.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('');
}

/** What is in the way, said to the person: what to do about each kind. Empty when nothing is. */
export function blockersMessage(blockers: DeletionBlockers): string {
  const parts: string[] = [];
  const { organising, money } = blockers;
  if (organising.length > 0) {
    const one = organising.length === 1;
    parts.push(`You organise ${titlesText(organising.map(event => event.title))}, with other people in ${one ? 'it' : 'them'}. Hand ${one ? 'it' : 'each'} over to someone else, or delete ${one ? 'it' : 'them'}, first.`);
  }
  if (money.length > 0) {
    parts.push(`You're still on a bill in ${titlesText(money.map(event => event.title))} that isn't settled. Once it's all paid up, you can delete your account.`);
  }
  return parts.join(' ');
}

/**
 * What stands in the way of deleting the account, for the Account page to show (and for the rule itself to check, under its
 * locks). Reads only. One question covers every event they have ever been in, and settles those whose bills are all finished,
 * so only an event with an unfinished bill needs a closer look.
 */
export async function deletionBlockers(db: Db, actor: SessionUser): Promise<DeletionBlockers> {
  const mine = await db.select({
    eventId: participants.eventId, participantId: participants.id, role: participants.role, title: events.title,
    others: sql<boolean>`exists (select 1 from ${participants} o where o.event_id = ${events.id} and o.user_id <> ${actor.id} and o.answer <> 'invited' and o.left_at is null)`,
    openBill: sql<boolean>`exists (select 1 from ${bills} b where b.event_id = ${events.id} and b.status = 'open')`,
    unsettled: sql<boolean>`exists (select 1 from ${billShares} s join ${bills} b on b.id = s.bill_id where b.event_id = ${events.id} and s.payment_status <> 'paid')`,
  })
    .from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(eq(participants.userId, actor.id))
    .orderBy(asc(events.startsAt), asc(events.id));

  const result: DeletionBlockers = { organising: [], money: [] };
  for (const row of mine) {
    const blocker = { id: row.eventId, title: row.title };
    if (row.role === 'host') {
      // Handing it over comes first; money is looked at again then, when they are one member among others.
      if (row.others) result.organising.push(blocker);
      // On their own, the event goes with the account, and deleting an event is refused while anything on it is unsettled.
      else if (row.unsettled) result.money.push(blocker);
    } else if ((row.openBill || row.unsettled) && await holdsMoney(db, row.eventId, row.participantId)) {
      result.money.push(blocker);
    }
  }
  return result;
}

/**
 * Takes a person's name out of the lines that say who paid a bill changed. They note both accounts beside the names; lines written
 * before they did hold only names, so those go by the name, within the events the person was in.
 */
async function forgetAsPayer(tx: Db, actor: SessionUser): Promise<void> {
  const isThem = (end: 'from' | 'to') => sql`case when change ? ${sql.raw(`'${end}UserId'`)} then change->>${sql.raw(`'${end}UserId'`)} = ${actor.id} else change->>${sql.raw(`'${end}'`)} = ${actor.name} end`;
  const changes = sql`jsonb_array_elements(${activity.details}->'changes')`;
  await tx.update(activity)
    .set({
      details: sql`jsonb_set(${activity.details}, '{changes}', (
        select jsonb_agg(
          change
            || case when change->>'field' = 'payer' and ${isThem('from')} then jsonb_build_object('from', ${FORMER_MEMBER}::text) else '{}'::jsonb end
            || case when change->>'field' = 'payer' and ${isThem('to')} then jsonb_build_object('to', ${FORMER_MEMBER}::text) else '{}'::jsonb end
          order by place)
        from ${changes} with ordinality as listed(change, place)))`,
    })
    .where(and(
      eq(activity.kind, 'bill_edited'),
      inArray(activity.eventId, tx.select({ id: participants.eventId }).from(participants).where(eq(participants.userId, actor.id))),
      sql`exists (select 1 from ${changes} as listed(change) where change->>'field' = 'payer' and (${isThem('from')} or ${isThem('to')}))`,
    ));
}

/**
 * Deletes the account. Refused, with what to do about it, while they organise an event that other people are in or while money
 * still ties them to a bill. Otherwise, in one go: the events they organise alone are deleted; they leave every other event
 * (each organiser is told in Activity); their email, name, pay details, QR code, Activity log, sign-in sessions and linked
 * Google account are removed; their name in other people's Activity lines, on bills and on the updates they posted becomes "Former
 * member"; and invitations sent to their address that nobody took are taken back. Signing up again with the same address starts a new, empty account.
 */
export async function deleteAccount(db: Db, actor: SessionUser, now = new Date()): Promise<void> {
  await db.transaction(async tx => {
    const [self] = await tx.select({ email: user.email }).from(user).where(eq(user.id, actor.id));
    if (!self) throw notFound();

    // Hold what is about to change, in the order every rule holds it: each event, then the people in them, then their bills, and
    // the account's own row last: its address is about to change, which only a lock on the whole row allows, and taking that
    // first would make it wait for rules that hold an event and are about to write a line for this person.
    const mine = await tx.select({ eventId: participants.eventId }).from(participants).where(eq(participants.userId, actor.id));
    const eventIds = [...new Set(mine.map(row => row.eventId))];
    if (eventIds.length > 0) {
      await tx.select({ id: events.id }).from(events).where(inArray(events.id, eventIds)).orderBy(asc(events.id)).for('no key update');
      await tx.select({ id: participants.id }).from(participants).where(inArray(participants.eventId, eventIds)).orderBy(asc(participants.id)).for('no key update');
      await tx.select({ id: bills.id }).from(bills).where(inArray(bills.eventId, eventIds)).orderBy(asc(bills.id)).for('no key update');
    }
    await tx.select({ id: user.id }).from(user).where(eq(user.id, actor.id)).for('update');

    const blockers = await deletionBlockers(tx, actor);
    if (blockers.organising.length > 0 || blockers.money.length > 0) throw conflict(blockersMessage(blockers));

    // The events they organise are all on their own now: they go, with their invitations, bills and photos.
    const hosted = await tx.select({ id: events.id }).from(events).where(eq(events.hostId, actor.id));
    if (hosted.length > 0) await tx.delete(events).where(inArray(events.id, hosted.map(event => event.id)));

    // Every other event they were in: they leave it, as if they had left it themselves.
    const staying = await tx.select({ id: participants.id, eventId: participants.eventId, answer: participants.answer, title: events.title, hostId: events.hostId })
      .from(participants)
      .innerJoin(events, eq(events.id, participants.eventId))
      .where(and(eq(participants.userId, actor.id), isNull(participants.leftAt)));
    for (const row of staying) {
      await tx.update(participants).set({ leftAt: now, leftReason: 'left' }).where(eq(participants.id, row.id));
      if (row.answer === 'invited') continue;
      await tx.delete(eventDateVotes).where(eq(eventDateVotes.participantId, row.id));
      await recordActivity(tx, {
        kind: 'left_event', eventId: row.eventId, actorUserId: actor.id,
        details: { actorName: actor.name, eventTitle: row.title, subjectUserId: actor.id, subjectName: actor.name },
        to: [row.hostId],
      }, now);
    }

    // Their address comes off the rows that keep their place in an event, and invitations sent to it that nobody took are gone.
    await tx.update(participants).set({ email: deletedEmail(actor.id) }).where(eq(participants.userId, actor.id));
    await tx.delete(participants).where(and(isNull(participants.userId), sql`lower(${participants.email}) = ${self.email.toLowerCase()}`));

    // What Activity remembers of them: their own log goes, and their name in everyone else's lines is replaced.
    await tx.delete(activity).where(eq(activity.userId, actor.id));
    const former = JSON.stringify(FORMER_MEMBER);
    await tx.update(activity).set({ details: sql`jsonb_set(${activity.details}, '{actorName}', ${former}::jsonb)` })
      .where(and(eq(activity.actorUserId, actor.id), sql`${activity.details} ? 'actorName'`));
    await tx.update(activity).set({ details: sql`jsonb_set(${activity.details}, '{subjectName}', ${former}::jsonb)` })
      .where(sql`${activity.details}->>'subjectUserId' = ${actor.id}`);
    await tx.update(activity).set({ details: sql`jsonb_set(${activity.details}, '{payerName}', ${former}::jsonb)` })
      .where(sql`${activity.details}->>'payerUserId' = ${actor.id}`);
    await forgetAsPayer(tx, actor);
    // What they told everyone in an event stays, as a bill's lines do, without their name.
    await tx.update(eventUpdates).set({ authorName: FORMER_MEMBER }).where(eq(eventUpdates.authorUserId, actor.id));

    // Their details, and every way of signing in as them.
    await tx.delete(profiles).where(eq(profiles.userId, actor.id));
    await tx.delete(emailLog).where(sql`lower(${emailLog.toEmail}) = ${self.email.toLowerCase()}`);
    await tx.delete(session).where(eq(session.userId, actor.id));
    await tx.delete(account).where(eq(account.userId, actor.id));
    // Codes sent to their address, by the names the sign-in library gives them. Never by looking for the address inside a name: it can be
    // the end of somebody else's ("jo" + "ann@example.com").
    await tx.delete(verification).where(inArray(verification.identifier, OTP_KINDS.map(kind => `${kind}-otp-${self.email.toLowerCase()}`)));

    // The account itself stays, as nobody: other people's bills and lines point at it.
    await tx.update(user).set({ name: FORMER_MEMBER, email: deletedEmail(actor.id), emailVerified: false, image: null, updatedAt: now }).where(eq(user.id, actor.id));
  });
}
