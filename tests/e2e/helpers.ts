import { expect, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import pg from 'pg';
import { formatEventWhen, parseEventWhen, type WhenFields } from '../../src/lib/datetime';
import { readCaptured } from '../../src/lib/mail/capture';
import { AINA_SESSION, BASE_URL, E2E_DATABASE_URL, MAIL_DIR } from './e2e-env.mjs';

/**
 * A date `days` from today in Malaysia, as a date field takes it (YYYY-MM-DD). Events the tests expect to be
 * upcoming use it, so the tests keep passing whatever day they run on.
 */
export function daysAhead(days: number, from = new Date()): string {
  return new Date(from.getTime() + (8 + days * 24) * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** The day of Steamboat Night, the event the helpers create: 60 days from today. */
export const EVENT_DATE = daysAhead(60);

/** How Kabooom writes an event's time for these When fields, so a test can expect it on any day. */
export function writtenWhen(fields: Partial<WhenFields>): string {
  const read = parseEventWhen({ startDate: '', startTime: '', endDate: '', endTime: '', ...fields }, new Date());
  if (!read.ok) throw new Error(`Not a valid When: ${JSON.stringify(read.errors)}`);
  return formatEventWhen(read.when);
}

/** A saved signed-in session for Aina, made once per run by auth.setup.ts. Use: `test.use({ storageState: AINA })`. */
export const AINA = AINA_SESSION;

/** Fails the test if axe finds any WCAG 2.2 A or AA problem (2.0's and 2.1's included) on the page once it has settled. */
export async function expectAccessible(page: Page): Promise<void> {
  // After a page change the new content fades in; half-faded text would fail the contrast check.
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), undefined, { timeout: 5000 });
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const problems = results.violations.flatMap(({ id, nodes }) => nodes
    // The bell is called "Alerts", which is what its name starts with; axe takes the count drawn beside the word for a part of the word.
    .filter(node => !(id === 'label-content-name-mismatch' && node.html.includes('data-nav="notifications"')))
    // The nav floats over the page and a bill's next step stays at its top: a button half under either only has to be scrolled out.
    .filter(node => !node.any.some(check => check.id === 'target-size' && check.data?.messageKey === 'partiallyObscured'))
    .map(node => `${id}: ${node.target.join(' ')} (${[...node.any, ...node.all, ...node.none][0]?.message})`));
  expect(problems).toEqual([]);
}

let serial = 0;

/** An address no other test uses, so tests never share an account or a sending limit. */
export function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${serial++}@example.com`;
}

async function sql(text: string, params: unknown[] = []): Promise<void> {
  const client = new pg.Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  try {
    await client.query(text, params);
  } finally {
    await client.end();
  }
}

/** The newest sign-in code emailed to an address. Waits up to five seconds for it to arrive. */
export async function codeFor(email: string): Promise<string> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const mail = (await readCaptured(MAIL_DIR)).filter(m => m.to === email.toLowerCase()).at(-1);
    const code = mail?.subject.match(/^(\d{6}) /)?.[1];
    if (code) return code;
    if (Date.now() > deadline) throw new Error(`No sign-in code arrived for ${email}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/** Moves every logged email back in time, so the per-address sending limits see it as older. */
export async function ageEmailLog(interval: string): Promise<void> {
  await sql('update email_log set created_at = created_at - $1::interval', [interval]);
}

/** Makes every invitation that has been sent look `interval` older, so one that went out "just now" may be sent again. */
export async function ageInvitations(interval: string): Promise<void> {
  await sql('update participants set last_sent_at = last_sent_at - $1::interval where last_sent_at is not null', [interval]);
}

/** Forgets the per-network request counts. Every test comes from one address, so they would add up. */
export async function resetRateLimits(): Promise<void> {
  await sql('delete from rate_limit');
}

/**
 * Signs in through the page, the way a person does. Opens /signin unless the page is already there
 * (so a `next` in the address bar is kept), and completes the name step when a name is given.
 */
export async function signIn(page: Page, email: string, name?: string): Promise<void> {
  await resetRateLimits();
  if (!new URL(page.url(), BASE_URL).pathname.startsWith('/signin')) await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  // The box sends itself once six digits are in: no tap on Sign in.
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.waitForURL(url => !url.pathname.startsWith('/signin'));
  if (name !== undefined) {
    await expect(page).toHaveURL(/\/welcome/);
    await page.getByLabel('Display name').fill(name);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.waitForURL(url => !url.pathname.startsWith('/welcome'));
  }
}

/**
 * Makes a person's session look 29 days old: it expires in a day and was last renewed long ago, so the
 * next request that loads it should renew it.
 */
export async function ageSession(email: string): Promise<void> {
  await sql(
    `update session set expires_at = now() + interval '1 day', updated_at = now() - interval '29 days'
     where user_id = (select id from "user" where email = $1)`,
    [email],
  );
}

/** The path of the invitation link (`/invite/<token>`) in the newest invitation emailed to an address. */
export async function inviteLinkFor(email: string): Promise<string> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const mail = (await readCaptured(MAIL_DIR)).filter(m => m.to === email.toLowerCase() && m.subject.includes(' invited you to ')).at(-1);
    const path = mail?.text.match(/\/invite\/[A-Za-z0-9_-]+/)?.[0];
    if (path) return path;
    if (Date.now() > deadline) throw new Error(`No invitation arrived for ${email}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * Gives the account at `email` `count` notifications, "Mei created Old outing 1." to "… N.", a minute apart and two days old, so the
 * newest is the highest number. They are Mei's doing, not the account's, so they show as notifications; they are already read, so
 * they don't count on the bell; and they lead nowhere: they have no event.
 */
export async function seedActivityLines(email: string, count: number): Promise<void> {
  await sql(
    `insert into activity (user_id, actor_user_id, kind, details, created_at, read_at)
     select u.id, null, 'event_created', jsonb_build_object('actorName', 'Mei', 'eventTitle', 'Old outing ' || n),
            now() - interval '2 days' - ($2::int - n) * interval '1 minute', now() - interval '1 day'
     from "user" u, generate_series(1, $2::int) as n
     where u.email = $1
     order by n`,
    [email.toLowerCase(), count],
  );
}

/**
 * Gives the account at `email` `count` notifications that are still new, "Mei created Fresh outing 1." to "… N.", a minute apart and
 * ending a minute ago, so the newest is the highest number. They count on the bell until the page showing them has been looked at.
 */
export async function seedFreshNotifications(email: string, count: number): Promise<void> {
  await sql(
    `insert into activity (user_id, actor_user_id, kind, details, created_at)
     select u.id, null, 'event_created', jsonb_build_object('actorName', 'Mei', 'eventTitle', 'Fresh outing ' || n),
            now() - interval '1 minute' - ($2::int - n) * interval '1 minute'
     from "user" u, generate_series(1, $2::int) as n
     where u.email = $1
     order by n`,
    [email.toLowerCase(), count],
  );
}

/**
 * Moves an event to tomorrow at 7 PM Malaysian time, with no end and not all day, so the daily job emails everyone going to it the
 * day before.
 */
export async function moveEventToTomorrow(eventId: string): Promise<void> {
  await sql(
    `update events
     set starts_at = (date_trunc('day', now() at time zone 'Asia/Kuala_Lumpur') + interval '1 day 19 hours') at time zone 'Asia/Kuala_Lumpur',
         ends_at = null, all_day = false
     where id = $1`,
    [eventId],
  );
}

/** Moves an event to three days ago at 7 PM Malaysian time, so it has ended. */
export async function moveEventToPast(eventId: string): Promise<void> {
  await sql(
    `update events
     set starts_at = (date_trunc('day', now() at time zone 'Asia/Kuala_Lumpur') - interval '3 days' + interval '19 hours') at time zone 'Asia/Kuala_Lumpur',
         ends_at = null, all_day = false
     where id = $1`,
    [eventId],
  );
}

/**
 * Gives the account at `email` `count` past events it organised, "Old outing 1" to "… N", a day apart and from 40 days ago back,
 * so the newest is the highest number. No bills, no one else: enough for History to have a long list.
 */
export async function seedPastEvents(email: string, count: number): Promise<void> {
  await sql(
    `with made as (
       insert into events (id, host_id, title, location, starts_at, all_day)
       select 'seedpast' || n || substr(u.id, 1, 6), u.id, 'Old outing ' || n, 'SS15',
              now() - interval '40 days' - ($2::int - n) * interval '1 day', false
       from "user" u, generate_series(1, $2::int) as n
       where u.email = $1
       returning id, host_id
     )
     insert into participants (id, event_id, email, user_id, role, answer, send_status, invited_at, answered_at)
     select 'p' || made.id, made.id, $1, made.host_id, 'host', 'going', 'sent', clock_timestamp(), clock_timestamp() from made`,
    [email.toLowerCase(), count],
  );
}

/** Puts a person straight into an event as a joined member, without signing them in. */
export async function seedMember(eventId: string, name: string): Promise<{ userId: string; email: string }> {
  const userId = `seed${Date.now()}${serial++}`;
  const email = uniqueEmail(name.toLowerCase().replace(/[^a-z0-9]+/g, '.'));
  await sql(`insert into "user" (id, name, email, email_verified, created_at, updated_at) values ($1, $2, $3, true, now(), now())`, [userId, name, email]);
  await sql(
    `insert into participants (id, event_id, email, user_id, role, answer, send_status, invited_at, answered_at)
     values ($1, $2, $3, $4, 'guest', 'going', 'sent', clock_timestamp(), clock_timestamp())`,
    [`p${userId}`, eventId, email, userId],
  );
  return { userId, email };
}

/**
 * Puts each of these people into the event of an open bill, going, with a meal typed in and waiting for approval: RM 10.00 for the
 * first, RM 11.00 for the next, and so on. The bill lists them in this order, after whoever was in the event already.
 */
export async function seedWaitingMeals(billUrl: string, names: string[]): Promise<void> {
  const [, eventId, billId] = new URL(billUrl).pathname.match(/^\/events\/([^/]+)\/bills\/([^/]+)$/)!;
  for (const [i, name] of names.entries()) {
    const { userId } = await seedMember(eventId, name);
    await sql(
      `insert into bill_people (id, bill_id, participant_id, meal_sen, status, entered_by_participant_id) values ($1, $2, $3, $4, 'waiting', $3)`,
      [`b${userId}`, billId, `p${userId}`, 1000 + i * 100],
    );
  }
}

/** Changes a waiting meal behind the back of whoever has the bill open, as its owner would from their own phone. */
export async function changeWaitingMeal(name: string, billUrl: string, mealSen: number): Promise<void> {
  await sql(
    `update bill_people set meal_sen = $1 where bill_id = $2 and participant_id in
     (select p.id from participants p join "user" u on u.id = p.user_id where u.name = $3)`,
    [mealSen, new URL(billUrl).pathname.split('/').at(-1), name],
  );
}

/**
 * Signs in a new address as `organiserName` and creates "Steamboat Night" on EVENT_DATE (60 days ahead) at 7 PM at
 * Haidilao SS15 through the New event page. Returns the event's address.
 */
export async function newEventAsOrganiser(page: Page, organiserName = 'Aina'): Promise<string> {
  await signIn(page, uniqueEmail('organiser'), organiserName);
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Steamboat Night');
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  return page.url();
}

/**
 * Invites a new address from the organiser's event page, then opens that invitation in a fresh browser and
 * signs in there as `name`. Returns the friend's page, on the event, not yet answered.
 */
export async function invitedFriend(browser: Browser, organiser: Page, eventUrl: string, name: string): Promise<Page> {
  const email = uniqueEmail(name.toLowerCase().replace(/[^a-z0-9]+/g, '.'));
  await organiser.goto(eventUrl);
  await organiser.getByLabel('Email addresses').fill(email);
  await organiser.getByRole('button', { name: 'Send invitations' }).click();
  await expect(organiser.getByRole('status')).toHaveText('1 invited');
  const page = await (await browser.newContext()).newPage();
  await page.goto(await inviteLinkFor(email));
  await page.getByRole('link', { name: 'Sign in to respond' }).click();
  await page.waitForURL(/\/signin\?next=/);
  await signIn(page, email, name);
  await expect(page).toHaveURL(eventUrl);
  return page;
}

/** As invitedFriend, then answers Going. Returns the friend's page, on the event. */
export async function joinedFriend(browser: Browser, organiser: Page, eventUrl: string, name: string): Promise<Page> {
  const page = await invitedFriend(browser, organiser, eventUrl, name);
  await page.getByRole('button', { name: 'Going' }).click();
  await expect(page.getByRole('heading', { level: 3, name: /^Going \(/ })).toBeVisible();
  return page;
}

/** Every email captured so far to an address whose subject contains `part`, oldest first. */
export async function mailsTo(email: string, part: string) {
  return (await readCaptured(MAIL_DIR)).filter(m => m.to === email.toLowerCase() && m.subject.includes(part));
}

/** Waits up to five seconds for an email to an address whose subject contains `part`, and returns the newest. */
export async function mailArrives(email: string, part: string) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const found = (await mailsTo(email, part)).at(-1);
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`No email about "${part}" arrived for ${email}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
