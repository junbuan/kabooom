import { bigint, bigserial, boolean, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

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

/**
 * One row per email Kaboom tried to send. It enforces the sending limits and helps diagnose delivery.
 * `kind` is 'signin_code' or 'invite'; `status` is 'sent' or 'failed'.
 */
export const emailLog = pgTable('email_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  kind: text('kind').notNull(),
  toEmail: text('to_email').notNull(),
  sentBy: text('sent_by').references(() => user.id, { onDelete: 'set null' }),
  status: text('status').notNull(),
  error: text('error'),
  createdAt: at('created_at').notNull().defaultNow(),
}, t => [
  index('email_log_to_created_idx').on(t.toEmail, t.createdAt),
  index('email_log_by_created_idx').on(t.sentBy, t.createdAt),
]);
