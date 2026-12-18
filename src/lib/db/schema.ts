import { sql } from 'drizzle-orm';
import { bigint, bigserial, boolean, check, customType, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Every table in one place, so one migration system owns them all.
 *
 * `user`, `session`, `account`, `verification` and `rateLimit` belong to the sign-in library (Better Auth).
 * It finds them by these export names and by the camelCase property names, so neither may be renamed;
 * the column names in the database are free to be snake_case.
 */
const at = (name: string) => timestamp(name, { withTimezone: true });

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: at('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, t => [index('session_user_id_idx').on(t.userId)]);

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: at('access_token_expires_at'),
  refreshTokenExpiresAt: at('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull(),
}, t => [index('account_user_id_idx').on(t.userId)]);

/** Short-lived values such as sign-in codes. */
export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, t => [index('verification_identifier_idx').on(t.identifier)]);

/** The sign-in library's request counters, one row per network address and endpoint. */
export const rateLimit = pgTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  // Milliseconds since 1970: too large for a 32-bit integer.
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

/** An outing (Phase 1 §6.2). */
export const events = pgTable('events', {
  id: text('id').primaryKey(),
  hostId: text('host_id').notNull().references(() => user.id),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  location: text('location').notNull(),
  startsAt: at('starts_at').notNull(),
  // All day: the start of the last day of an event over several days. With times: the end. Null: no end (spec §6.4).
  endsAt: at('ends_at'),
  allDay: boolean('all_day').notNull().default(false),
  // The shareable invite link's secret (spec §6.7): 32 random hex characters from Postgres, for every event,
  // including the ones that existed before. Resetting the link sets it back to the default, drawing a new one.
  joinToken: text('join_token').notNull().unique().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  // The New event form's own token, so the same form sent twice (a double tap) makes one event. Null for an event made without one.
  submitToken: text('submit_token'),
  // When the organiser cancelled it; null while it is on. A cancelled event takes no answers, invitations or edits.
  cancelledAt: at('cancelled_at'),
  // Whether members, not only the organiser, see the invite link to pass on.
  membersCanInvite: boolean('members_can_invite').notNull().default(false),
  // Where the photos are (a Google Photos or iCloud album, say): a web address the organiser adds, usually once it is over. Null for none.
  albumUrl: text('album_url'),
  // The day (a Malaysian calendar date, `YYYY-MM-DD`) by which the organiser would like everyone to have answered. The daily job emails
  // each invited person with an account who still hasn't, once, the day before. Null for no deadline.
  answerBy: date('answer_by', { mode: 'string' }),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, t => [
  index('events_host_id_idx').on(t.hostId),
  check('events_album_url_length', sql`${t.albumUrl} is null or char_length(${t.albumUrl}) <= 500`),
  index('events_starts_at_idx').on(t.startsAt),
  uniqueIndex('events_host_submit_token_idx').on(t.hostId, t.submitToken).where(sql`${t.submitToken} is not null`),
]);

/**
 * One row per person per event (Phase 1 §6.3): an invitation until an account is attached, and a
 * membership once they have answered (`answer` 'going', 'maybe' or 'declined'; 'invited' until then).
 * `role` is 'host' or 'guest'.
 */
export const participants = pgTable('participants', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  role: text('role').notNull(),
  answer: text('answer').notNull().default('invited'),
  inviteTokenHash: text('invite_token_hash').unique(),
  sendStatus: text('send_status').notNull().default('pending'),
  lastSentAt: at('last_sent_at'),
  invitedAt: at('invited_at').notNull().defaultNow(),
  answeredAt: at('answered_at'),
  /**
   * Set when the person left the event, was removed by the organiser, or was taken off it after saying Can't go once its
   * date came. The row stays, so bills, shares and names already recorded keep their place; the person is no longer a
   * member. `leftReason` is 'left', 'removed' or 'auto'; both columns are set, or neither.
   */
  leftAt: at('left_at'),
  leftReason: text('left_reason'),
  /**
   * When the person muted this event; null while it isn't. A muted event sends them no emails about changes or reminders, and what
   * happens in it doesn't count on the bell. It still shows in their Notifications, and money still reaches them.
   */
  mutedAt: at('muted_at'),
}, t => [
  uniqueIndex('participants_event_email_idx').on(t.eventId, t.email),
  uniqueIndex('participants_event_user_idx').on(t.eventId, t.userId).where(sql`${t.userId} is not null`),
  index('participants_user_id_idx').on(t.userId),
  index('participants_email_idx').on(t.email),
  check('participants_left_at_with_reason', sql`(${t.leftAt} is null) = (${t.leftReason} is null)`),
]);

/** A date offered in an event's date vote (spec §6.3). An event has a vote open exactly while it has options. */
export const eventDateOptions = pgTable('event_date_options', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  startsAt: at('starts_at').notNull(),
  endsAt: at('ends_at'),
  allDay: boolean('all_day').notNull().default(false),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [index('event_date_options_event_id_idx').on(t.eventId)]);

/**
 * What an organiser told everyone in an event ("Post an update"): shown on the event page, newest first, and emailed when posted.
 * It keeps the author's name as it was, for when their account is gone.
 */
export const eventUpdates = pgTable('event_updates', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  authorUserId: text('author_user_id').references(() => user.id, { onDelete: 'set null' }),
  authorName: text('author_name').notNull(),
  body: text('body').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [
  index('event_updates_event_idx').on(t.eventId, t.createdAt),
  check('event_updates_body_length', sql`char_length(${t.body}) between 1 and 1000`),
]);

/** A member's "I can make it" on a date option. */
export const eventDateVotes = pgTable('event_date_votes', {
  optionId: text('option_id').notNull().references(() => eventDateOptions.id, { onDelete: 'cascade' }),
  participantId: text('participant_id').notNull().references(() => participants.id, { onDelete: 'cascade' }),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.optionId, t.participantId] })]);

/**
 * One row per email Kabooom tried to send. It enforces the sending limits and helps diagnose delivery.
 * `kind` is 'signin_code', 'invite', 'reminder', 'notice' (a change someone should know about), 'nudge' (a friend asking
 * for a meal), 'event_reminder' (the day before an event), 'vote_nudge' (asking someone to tick the dates that work) or 'answer_by_nudge' (the day
 * before an event's answer-by date, to someone who hasn't answered); `status` is 'pending' (a sign-in code or a nudge being sent), 'sent' or 'failed'.
 */
export const emailLog = pgTable('email_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  kind: text('kind').notNull(),
  toEmail: text('to_email').notNull(),
  sentBy: text('sent_by').references(() => user.id, { onDelete: 'set null' }),
  participantId: text('participant_id').references(() => participants.id, { onDelete: 'set null' }),
  /** For a nudge: the bill it was about, so each person is nudged once a day per bill. */
  billId: text('bill_id').references(() => bills.id, { onDelete: 'set null' }),
  status: text('status').notNull(),
  error: text('error'),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [
  index('email_log_to_created_idx').on(t.toEmail, t.createdAt),
  index('email_log_by_created_idx').on(t.sentBy, t.createdAt),
  // Someone is reminded of an event once: a second run of the daily job, or two at once, finds this row and leaves them. A failed one doesn't count.
  uniqueIndex('email_log_event_reminder_once_idx').on(t.participantId).where(sql`${t.kind} = 'event_reminder' and ${t.status} <> 'failed'`),
  // Likewise for the one nudge before an answer-by date.
  uniqueIndex('email_log_answer_by_once_idx').on(t.participantId).where(sql`${t.kind} = 'answer_by_nudge' and ${t.status} <> 'failed'`),
]);

/** Raw bytes; node-postgres hands them over as a Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** A bill: amounts are whole sen. `splitMode` is 'by_meal' or 'equal'; `status` is 'open' or 'closed'. */
export const bills = pgTable('bills', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
  payerParticipantId: text('payer_participant_id').notNull().references(() => participants.id),
  createdByParticipantId: text('created_by_participant_id').notNull().references(() => participants.id),
  description: text('description').notNull(),
  /** The bill's total in ringgit, always: everything that settles or adds up money reads this. */
  totalSen: integer('total_sen').notNull(),
  /** The bill's currency, a code like 'CHF' ('MYR' for ringgit). Meals (`bill_people.meal_sen`) are in this currency. */
  currency: text('currency').notNull().default('MYR'),
  /** The total in the currency's smallest unit; null for a ringgit bill (spec §6.0). */
  foreignTotal: integer('foreign_total'),
  /**
   * The receipt's service charge and tax, in the bill's currency (its smallest unit), when it lists them: read off the photo or
   * typed. They are already in the total. They change nothing about who owes what; they only let the bill say how a share
   * comes about. Null when the receipt has none.
   */
  serviceMinor: integer('service_minor'),
  taxMinor: integer('tax_minor'),
  splitMode: text('split_mode').notNull().default('by_meal'),
  status: text('status').notNull().default('open'),
  closedAt: at('closed_at'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, t => [
  index('bills_event_id_idx').on(t.eventId),
  // A bill has a foreign total exactly when it isn't in ringgit.
  check('bills_currency_foreign_total', sql`(${t.currency} = 'MYR') = (${t.foreignTotal} is null)`),
  // Service charge and tax are part of the total, never more than it.
  check('bills_service_tax_within_total', sql`coalesce(${t.serviceMinor}, 0) >= 0 and coalesce(${t.taxMinor}, 0) >= 0 and coalesce(${t.serviceMinor}, 0) + coalesce(${t.taxMinor}, 0) <= coalesce(${t.foreignTotal}, ${t.totalSen})`),
]);

/** A bill's receipt photo, kept apart so reading bills never loads the bytes. */
export const billPhotos = pgTable('bill_photos', {
  billId: text('bill_id').primaryKey().references(() => bills.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  data: bytea('data').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

/**
 * A person on a bill: a member of the event, or someone not on Kabooom (by name), never both.
 * `status` is 'not_entered', 'waiting', 'approved', 'sent_back' or 'not_on_bill'.
 */
export const billPeople = pgTable('bill_people', {
  id: text('id').primaryKey(),
  billId: text('bill_id').notNull().references(() => bills.id, { onDelete: 'cascade' }),
  participantId: text('participant_id').references(() => participants.id),
  guestName: text('guest_name'),
  mealSen: integer('meal_sen'),
  status: text('status').notNull().default('not_entered'),
  note: text('note'),
  enteredByParticipantId: text('entered_by_participant_id'),
  decidedByParticipantId: text('decided_by_participant_id'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, t => [
  check('bill_people_member_or_guest', sql`(${t.participantId} is null) <> (${t.guestName} is null)`),
  uniqueIndex('bill_people_bill_participant_idx').on(t.billId, t.participantId).where(sql`${t.participantId} is not null`),
  index('bill_people_bill_id_idx').on(t.billId),
]);

/** What each person owes on a closed bill. `paymentStatus` is 'owed', 'says_paid' or 'paid'. */
export const billShares = pgTable('bill_shares', {
  billPersonId: text('bill_person_id').primaryKey().references(() => billPeople.id, { onDelete: 'cascade' }),
  billId: text('bill_id').notNull().references(() => bills.id, { onDelete: 'cascade' }),
  amountSen: integer('amount_sen').notNull(),
  paymentStatus: text('payment_status').notNull(),
  saysPaidAt: at('says_paid_at'),
  paidAt: at('paid_at'),
  paidByParticipantId: text('paid_by_participant_id'),
  /** When the person was last reminded about this share, automatically or by a Remind (spec §6.4). */
  remindedAt: at('reminded_at'),
  /** How many automatic reminders went out for this share; they stop at 5. */
  autoReminders: integer('auto_reminders').notNull().default(0),
}, t => [index('bill_shares_bill_id_idx').on(t.billId)]);

/**
 * What a bill lists, when it is split by item (split-by-item design). `amountMinor` is in the bill's currency, like a meal.
 * A bill is split by item exactly while it has items; what each person ticked is in `billItemClaims`.
 */
export const billItems = pgTable('bill_items', {
  id: text('id').primaryKey(),
  billId: text('bill_id').notNull().references(() => bills.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  amountMinor: integer('amount_minor').notNull(),
  position: integer('position').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [index('bill_items_bill_id_idx').on(t.billId, t.position)]);

/** One person's tick on one item. A person without a row on the bill can't have one: ticking is what gives a member their row. */
export const billItemClaims = pgTable('bill_item_claims', {
  itemId: text('item_id').notNull().references(() => billItems.id, { onDelete: 'cascade' }),
  billPersonId: text('bill_person_id').notNull().references(() => billPeople.id, { onDelete: 'cascade' }),
}, t => [
  primaryKey({ columns: [t.itemId, t.billPersonId] }),
  index('bill_item_claims_person_idx').on(t.billPersonId),
]);

/**
 * A transfer slip (review #21): the photo of a bank transfer someone attached to "I've paid", for the payer to match against their
 * bank. Kept only while the payer hasn't answered: "Got it" or "Not yet" removes it, and so does deleting the bill.
 */
export const billSlips = pgTable('bill_slips', {
  billPersonId: text('bill_person_id').primaryKey().references(() => billPeople.id, { onDelete: 'cascade' }),
  billId: text('bill_id').notNull().references(() => bills.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  data: bytea('data').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [index('bill_slips_bill_id_idx').on(t.billId)]);

/** "How to pay me", kept apart from the sign-in library's user table. */
export const profiles = pgTable('profiles', {
  userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  payDetails: text('pay_details').notNull().default(''),
  /** A DuitNow or bank QR code, stored as the image type its bytes showed. Both columns are set, or neither. */
  payQrType: text('pay_qr_type'),
  payQr: bytea('pay_qr'),
  /** True when the person turned off automatic reminders about money they owe (spec §6.4). */
  autoRemindersOff: boolean('auto_reminders_off').notNull().default(false),
  /** True when the person turned off emails about changes: a date picked, an event changed or cancelled, a bill closed. */
  noticesOff: boolean('notices_off').notNull().default(false),
  /** True when the person turned off the email the day before an event they are going to. */
  eventRemindersOff: boolean('event_reminders_off').notNull().default(false),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

/**
 * One line in one person's Notifications (spec §6.6; it was called the Activity log). Each action writes a row for every person who
 * should see it, in the same transaction as the action. An event's lines go with it; a deleted bill's stay, without the bill.
 */
export const activity = pgTable('activity', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  eventId: text('event_id').references(() => events.id, { onDelete: 'cascade' }),
  billId: text('bill_id').references(() => bills.id, { onDelete: 'set null' }),
  /** Who did it; null for Kabooom itself (automatic reminders) or someone whose account is gone. */
  actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
  kind: text('kind').notNull(),
  /** The names, titles and amounts the line shows, as they were at the time. */
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: at('created_at').notNull().defaultNow(),
  /**
   * When the person saw it as a notification; null while it is new. What someone did themselves is written already read:
   * it is history, not news. Lines from before notifications existed were marked read when the column was added.
   */
  readAt: at('read_at'),
}, t => [
  index('activity_user_id_idx').on(t.userId, t.id),
  // The nav's count of new notifications asks for these on every page, so they have an index of their own.
  index('activity_unread_idx').on(t.userId).where(sql`${t.readAt} is null`),
  // Deleting an event or a bill finds its lines through these, rather than reading the whole log.
  index('activity_event_id_idx').on(t.eventId).where(sql`${t.eventId} is not null`),
  index('activity_bill_id_idx').on(t.billId).where(sql`${t.billId} is not null`),
]);
