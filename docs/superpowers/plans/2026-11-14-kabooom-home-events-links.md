# Kabooom Home, Events Tabs, Date Ranges, Plans and Invite Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When signed in, `/` is a Home dashboard and events live on an Events page with Upcoming and History tabs. Events gain:
- a start date and an optional end date, each with or without a time;
- a Plan;
- an Edit event page for the organiser;
- one invite link that anyone can use to join after signing in.

**Architecture:** The same shape as before:
- pages rendered on the server;
- every change is a form post to an Astro Action;
- the rules in `src/lib` take `(db, actor, …)` and check permission themselves;
- Postgres through Drizzle.

What's new:
- Pure modules: date ranges in `datetime.ts`, `linkify.ts`, and the lines in `recap.ts`.
- Bills across all your events are read by generalising the loader behind `listBillsForEvent`, with a fixed number of queries however many events there are.
- The join link is a column whose value Postgres generates.

**Tech Stack:** Astro 7, Better Auth, Drizzle ORM + `pg`, Zod 4, Vitest (unit, components, integration), Playwright + axe. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-kabooom-home-events-links-design.md` (approved), cited as "§n". It builds on the Phase 1 and Bill split specs in the same folder.

**Starting point:** branch `claude/nice-goldberg-0zlo2l` at `a0c44e1`. Run `bash scripts/setup-test-db.sh` before any integration or browser test.

## Global Constraints

**Pages and rules**
- Pages are rendered on the server, and every change is a form post to an Astro Action.
- Every rule lives in `src/lib` and checks permission itself. Someone outside an event gets 404 (`notFound()`), and `forbidden` reads as 404 in actions (`runRule`).

**Time and money**
- Times are stored in UTC and always read and shown in Malaysia time (`Asia/Kuala_Lumpur`, UTC+8 all year).
- Money is whole sen, shown with `formatAmount` ("RM 1,234.50").

**Safety and copy**
- User text is never rendered as HTML; `set:html` is only for icons.
- Plan links are http/https only, with `target="_blank" rel="noopener noreferrer nofollow"`.
- Copy never assumes anyone's pronouns.
- A refused form comes back holding what was typed, with each message beside its field.

**Tests and tooling**
- Every new or changed page passes `expectAccessible` in both Playwright projects (desktop and phone).
- No new dependencies.
- Migrations come from `npm run db:generate` and are committed.

**Limits**

| Limit | Value |
|---|---|
| Title | 80 characters |
| Place | 120 characters |
| Plan | 4,000 characters, each line break counted once |
| People per event | 50, counting every participant row |
| Past events listed | 30 |
| Upcoming events on Home | 3 |
| Names on the History card | 8, then "+ N more" |

**Commits:** every commit message ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011DCP5xBqMFYZqpvGcxRVEK
```

**Exact copy (§6). Use these strings as written.**

| Where | Copy |
|---|---|
| Home | "Hi, {name}" · "Coming up" · "All events" · "Bills to sort out" · "You owe RM x · Owed to you RM y" · "Invitations" · "Join" · "Nothing planned yet." · "Create an event" |
| Events | "Events" · "New event" · tabs "Upcoming" and "History" · "No upcoming events." · "No past events yet." · "Only your 30 most recent past events are shown." · "Event deleted." |
| History card | "1 bill · RM X spent" / "N bills · RM X spent" · "You owe RM x" · "You're owed RM y" · "1 bill still open" / "N bills still open" · "All settled" · "No bills" · "+ N more" |
| When fields | labels "Start date", "Start time (optional)", "End date (optional)", "End time (optional)" · hint "Leave the times empty for an all-day plan." |
| When checks | "Pick a start date." · "Add a start time, or leave the end time empty." · "Add an end time, or leave the end date empty." · "The end must be after the start." · "That's more than five years away." |
| Plan | label "Plan" · hint "Itinerary, meeting point, what to bring… Everyone in the event can see it." · "Keep the plan to 4,000 characters or fewer." |
| Edit | "Edit event" · "Save changes" |
| Invite link box | "Invite link" · "Copy link" · "Copied" · "Share…" · "Anyone with this link can join after signing in." · "Reset link" · "Make a new link? The old one stops working. People already in stay." |
| Join page | "{organiser} invited you to {title}" · "Sign in to join" · "Join" · "This event is full" · "Ask the organiser to make room." · "This invite link doesn't work" · "Ask the organiser for a new link." · "This event was cancelled" |
| Landing | the first feature is "Invite by email or link" |

**Builder copy** (the spec leaves it to us):
- "Pick a time, or leave it empty." and "Pick a date, or leave it empty." for an unreadable time or end date.
- "Make a new link" (the reset button) and "New link made. The old one no longer works."
- The History headings "Most recent" and "Earlier".
- "With {names}" on the History card.

## Decisions this plan makes within the spec

1. **Join tokens come from the database.** `join_token` defaults to `replace(gen_random_uuid()::text, '-', '')`: 32 hex characters with 122 random bits.
   - Postgres fills it for every new event, and for every existing event when the column is added, so the migration needs no hand editing.
   - Tests and seeds that insert events directly keep working.
   - Reset sets the column back to `DEFAULT`.
   - This replaces §6.7's "24-byte base64url token at creation". It is just as unguessable and has one source.
2. **"You owe" means shares still owed, everywhere.** It leaves out shares the person has said they paid, as §6.2 says. The event page's total, which counted them until confirmed, changes to match so the two pages never disagree. "Owed to you" is unchanged: it counts until confirmed.
3. **An end date equal to the start date adds nothing.** With a start time and no end time, it reads as no end rather than "Add an end time…".
4. **Where the end's errors go.** "The end must be after the start." and the five-year message for the end go beside **End date** when one was typed, and beside **End time** otherwise.
5. **The payer's closed-bill line names confirmations.** It reads "N to confirm", and "N to confirm · M still to pay" when others still owe. This is how Home's "needs you" ordering explains itself.

## Review Focus

1. **Existing events going through both migrations.** Production already has events. They must keep their time, have no end, stay timed (`all_day` false), and each get a different working link. → Task 7 Step 10 runs migration 0004 against existing rows on a scratch database; Task 2's migration only adds a nullable column and a default.
2. **Browsers send CRLF.** A plan typed in a browser arrives with CRLF line breaks. It must be stored with `\n`, and the 4,000-character cap must count each line break once. → Task 3, `the plan` integration tests.
3. **Saving an untouched event.** Opening Edit on an event made before this change and saving without touching anything must store exactly what was there. → Task 4, `saving an untouched event keeps it exactly`.
4. **HTML and unsafe addresses in a plan.** HTML or a `javascript:` address shows as plain text; only http(s) addresses become links. → Task 3, linkify unit tests and the e2e plan test.
5. **A new account opening a join link.** Someone who signs in with an email code has no name yet. They are asked for one, then come back to the join page. → Task 7, a `decide` unit test.

## File map

| File | Responsibility | Task |
|---|---|---|
| `src/lib/datetime.ts` | Reading, writing and judging an event's start and end | 1, 2 |
| `src/lib/db/schema.ts`, `drizzle/0003_*`, `drizzle/0004_*` | `ends_at`, `all_day`, `join_token` | 2, 7 |
| `src/lib/events.ts` | Event fields and checks; create, update, list and view | 2, 3, 4, 5, 7 |
| `src/lib/event-form.ts` (new) | The event form's field list, refill and error helpers | 2, 3, 4 |
| `src/components/EventForm.astro` (new) | The New/Edit event form | 2, 3 |
| `src/lib/linkify.ts` (new) | A plan's text, split into text and http(s) links | 3 |
| `src/components/PlanText.astro` (new) | Renders a plan with its links | 3 |
| `src/pages/events/[id]/edit.astro` (new) | Edit event | 4 |
| `src/lib/bills/read.ts`, `src/lib/bills/copy.ts` | Bills across events; pending and needs-you; bill lines | 5 |
| `src/lib/recap.ts` (new) | The History card's data and lines | 5 |
| `src/lib/nav.ts`, `src/lib/icons.ts`, `src/scripts/icon-motion.ts` | Home, Events, Account; the home icon | 6 |
| `src/pages/index.astro` | Landing (signed out) and Home (signed in) | 6, 7 |
| `src/pages/events/index.astro` (new) | Events with Upcoming and History | 6 |
| `src/components/InvitationList.astro`, `BillRow.astro`, `RecapCard.astro` (new) | Pieces shared by Home and Events | 6 |
| `src/lib/join-links.ts` (new), `src/pages/join/[token].astro` (new) | Joining by link | 7 |
| `src/scripts/share-link.ts` (new) | Copy link and Share… | 7 |

---

### Task 1: Date ranges and how "when" is written

**Files:**
- Modify: `src/lib/datetime.ts`
- Test: `tests/unit/datetime.test.ts`

**Interfaces:**
- Produces:
  - `interface EventWhen { startsAt: Date; endsAt: Date | null; allDay: boolean }`
  - `interface WhenFields { startDate: string; startTime: string; endDate: string; endTime: string }`
  - `type WhenErrors = Partial<Record<keyof WhenFields, string>>`
  - `parseEventWhen(fields: WhenFields, now: Date): { ok: true; when: EventWhen } | { ok: false; errors: WhenErrors }`
  - `whenFields(when: EventWhen): WhenFields`: the fields that give back `when`, for Edit event.
  - `formatEventWhen(when: EventWhen, now?: Date): string`
  - `isPastEvent(when: Pick<EventWhen, 'startsAt' | 'endsAt'>, now: Date): boolean`
- `formatEventTime` stays until Task 2 moves its callers.

- [ ] **Step 1: Write the failing tests** (append to `tests/unit/datetime.test.ts`; import the new names)

```ts
// Noon on Saturday 14 November 2026 in Malaysia.
const now = new Date('2026-11-14T04:00:00Z');
const at = (iso: string) => new Date(iso);
const blank: WhenFields = { startDate: '', startTime: '', endDate: '', endTime: '' };
const read = (fields: Partial<WhenFields>) => parseEventWhen({ ...blank, ...fields }, now);
const stored = (fields: Partial<WhenFields>) => {
  const result = read(fields);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return [result.when.startsAt.toISOString(), result.when.endsAt?.toISOString() ?? null, result.when.allDay];
};

describe('reading the When fields', () => {
  it('reads a single all-day date', () =>
    expect(stored({ startDate: '2026-12-05' })).toEqual(['2026-12-04T16:00:00.000Z', null, true]));
  it('reads an all-day range, ending at the start of its last day', () =>
    expect(stored({ startDate: '2026-12-05', endDate: '2026-12-07' })).toEqual(['2026-12-04T16:00:00.000Z', '2026-12-06T16:00:00.000Z', true]));
  it('treats an end date equal to the start date as no end', () => {
    expect(stored({ startDate: '2026-12-05', endDate: '2026-12-05' })).toEqual(['2026-12-04T16:00:00.000Z', null, true]);
    expect(stored({ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-05' })).toEqual(['2026-12-05T11:00:00.000Z', null, false]);
  });
  it('reads a start time alone, and a time range on one day', () => {
    expect(stored({ startDate: '2026-12-05', startTime: '19:00' })).toEqual(['2026-12-05T11:00:00.000Z', null, false]);
    expect(stored({ startDate: '2026-12-05', startTime: '19:00', endTime: '22:00' })).toEqual(['2026-12-05T11:00:00.000Z', '2026-12-05T14:00:00.000Z', false]);
  });
  it('ends a late night on the next day when no end date is given', () =>
    expect(stored({ startDate: '2026-12-05', startTime: '22:00', endTime: '02:00' })).toEqual(['2026-12-05T14:00:00.000Z', '2026-12-05T18:00:00.000Z', false]));
  it('reads times across several days', () =>
    expect(stored({ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-07', endTime: '11:00' })).toEqual(['2026-12-05T11:00:00.000Z', '2026-12-07T03:00:00.000Z', false]));
  it('allows dates in the past', () => expect(read({ startDate: '2026-01-10' }).ok).toBe(true));
  it.each([
    [{}, { startDate: 'Pick a start date.' }],
    [{ startDate: '2026-02-30' }, { startDate: 'Pick a start date.' }],
    [{ startDate: '2026-12-05', startTime: '25:00' }, { startTime: 'Pick a time, or leave it empty.' }],
    [{ startDate: '2026-12-05', endDate: '05/12/2026' }, { endDate: 'Pick a date, or leave it empty.' }],
    [{ startDate: '2026-12-05', endTime: '22:00' }, { endTime: 'Add a start time, or leave the end time empty.' }],
    [{ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-07' }, { endTime: 'Add an end time, or leave the end date empty.' }],
    [{ startDate: '2026-12-05', endDate: '2026-12-04' }, { endDate: 'The end must be after the start.' }],
    [{ startDate: '2026-12-05', startTime: '19:00', endTime: '19:00' }, { endTime: 'The end must be after the start.' }],
    [{ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-04', endTime: '20:00' }, { endDate: 'The end must be after the start.' }],
    [{ startDate: '2031-11-15' }, { startDate: "That's more than five years away." }],
    [{ startDate: '2026-12-05', endDate: '2031-11-15' }, { endDate: "That's more than five years away." }],
  ])('refuses %j', (fields, errors) => expect(read(fields)).toEqual({ ok: false, errors }));
});

describe('filling the When fields back in', () => {
  it.each([
    { startDate: '2026-12-05', startTime: '', endDate: '', endTime: '' },
    { startDate: '2026-12-05', startTime: '', endDate: '2026-12-07', endTime: '' },
    { startDate: '2026-12-05', startTime: '19:00', endDate: '', endTime: '' },
    { startDate: '2026-12-05', startTime: '19:00', endDate: '', endTime: '22:00' },
    { startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-07', endTime: '11:00' },
  ])('gives back %j', fields => {
    const result = parseEventWhen(fields, now);
    expect(result.ok && whenFields(result.when)).toEqual(fields);
  });
  it('writes a late night out with its end date', () => {
    const result = parseEventWhen({ startDate: '2026-12-05', startTime: '22:00', endDate: '', endTime: '02:00' }, now);
    expect(result.ok && whenFields(result.when)).toEqual({ startDate: '2026-12-05', startTime: '22:00', endDate: '2026-12-06', endTime: '02:00' });
  });
});

describe('writing when', () => {
  it.each([
    [{ startsAt: at('2026-12-04T16:00:00Z'), endsAt: null, allDay: true }, 'Sat, 5 Dec'],
    [{ startsAt: at('2026-12-03T16:00:00Z'), endsAt: at('2026-12-05T16:00:00Z'), allDay: true }, 'Fri, 4 Dec – Sun, 6 Dec'],
    [{ startsAt: at('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, 'Sat, 5 Dec · 7:00 PM'],
    [{ startsAt: at('2026-12-05T11:00:00Z'), endsAt: at('2026-12-05T14:00:00Z'), allDay: false }, 'Sat, 5 Dec · 7:00 PM – 10:00 PM'],
    [{ startsAt: at('2026-12-04T11:00:00Z'), endsAt: at('2026-12-06T03:00:00Z'), allDay: false }, 'Fri, 4 Dec, 7:00 PM – Sun, 6 Dec, 11:00 AM'],
    [{ startsAt: at('2026-12-05T14:00:00Z'), endsAt: at('2026-12-05T18:00:00Z'), allDay: false }, 'Sat, 5 Dec, 10:00 PM – Sun, 6 Dec, 2:00 AM'],
    [{ startsAt: at('2027-01-29T16:00:00Z'), endsAt: null, allDay: false }, 'Sat, 30 Jan 2027 · 12:00 AM'],
    [{ startsAt: at('2026-12-30T16:00:00Z'), endsAt: at('2026-12-31T16:00:00Z'), allDay: true }, 'Thu, 31 Dec – Fri, 1 Jan 2027'],
    [{ startsAt: at('2025-12-04T16:00:00Z'), endsAt: null, allDay: true }, 'Fri, 5 Dec 2025'],
  ])('writes %j as %s', (when, text) => expect(formatEventWhen(when, now)).toBe(text));
  it('leaves the year out once it is that year in Malaysia', () =>
    expect(formatEventWhen({ startsAt: at('2027-01-30T11:00:00Z'), endsAt: null, allDay: false }, at('2026-12-31T17:00:00Z'))).toBe('Sat, 30 Jan · 7:00 PM'));
});

describe('past or upcoming', () => {
  it.each([
    ['last night', { startsAt: at('2026-11-13T11:00:00Z'), endsAt: null }, true],
    ['this morning', { startsAt: at('2026-11-14T01:00:00Z'), endsAt: null }, false],
    ['a range whose last day is today', { startsAt: at('2026-11-12T16:00:00Z'), endsAt: at('2026-11-13T16:00:00Z') }, false],
    ['a range that ended yesterday', { startsAt: at('2026-11-11T16:00:00Z'), endsAt: at('2026-11-12T16:00:00Z') }, true],
    ['a trip still going', { startsAt: at('2026-11-13T11:00:00Z'), endsAt: at('2026-11-15T03:00:00Z') }, false],
  ])('%s is past: %s', (_, when, past) => expect(isPastEvent(when, now)).toBe(past));
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/datetime.test.ts`
Expected: FAIL. `parseEventWhen` and the other new names are not exported.

- [ ] **Step 3: Implement the four functions in `src/lib/datetime.ts`**

`parseEventWhen` follows these rules in order:

1. Trim all four fields.
2. Check each field on its own. Stop with every field error found:
   - **Start date** must read as a date (parse it at `00:00`). Otherwise: `startDate` "Pick a start date."
   - **Start time**, if typed, must be a real `HH:MM`. Otherwise: `startTime` "Pick a time, or leave it empty."
   - **End date**, if typed, must read as a date. Otherwise: `endDate` "Pick a date, or leave it empty."
   - **End time**, if typed, must be a real `HH:MM`. Otherwise: `endTime` "Pick a time, or leave it empty."
3. **No start time: the event is all day.**
   - If there's an end time: `endTime` "Add a start time, or leave the end time empty."
   - `startsAt` is the start date at midnight.
   - `endsAt` is null when the end date is empty or equals the start date. Otherwise it's the end date at midnight, and an end date before the start gives "The end must be after the start." beside `endDate`.
4. **A start time: the event has times.**
   - `startsAt` is the start date at the start time.
   - **No end time:** if the end date is neither empty nor the start date, give `endTime` "Add an end time, or leave the end date empty." Otherwise `endsAt` is null.
   - **An end time:**
     - The end is the end date (or the start date) at the end time.
     - With no end date and an end time strictly earlier than the start time (compare the `HH:MM` strings), add 24 hours.
     - If the end isn't after the start: "The end must be after the start." beside `endDate` when one was typed, else beside `endTime`.
5. **Five years.** Use `isWithinFiveYears`. A start too far ahead: `startDate`. An end too far ahead: the end field as in rule 4, unless that field already has an error.

The other three:
- **`formatEventWhen`**
  - Build each date as `Sat, 5 Dec` from `Intl.DateTimeFormat` parts in `Asia/Kuala_Lumpur`.
  - Add ` YYYY` when its Malaysian year differs from `now`'s.
  - Times read `7:00 PM`.
  - Join the pieces as the tests show: ` · ` before a time on the same day, ` – ` between start and end, and `, ` between a date and its time when the days differ.
- **`whenFields`**
  - Writes Malaysian `YYYY-MM-DD` and `HH:MM`.
  - The start time is empty for all-day events.
  - The end date is empty when the end falls on the start date.
- **`isPastEvent`** is `(endsAt ?? startsAt) < startOfMalaysiaDay(now)`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/datetime.test.ts`
Expected: PASS, including the existing `formatEventTime` cases.

- [ ] **Step 5: Commit**

```bash
git add src/lib/datetime.ts tests/unit/datetime.test.ts
git commit -m "feat: read, write and judge event date ranges"
```

---

### Task 2: Events with a start and an optional end

**Files:**
- Modify: `src/lib/db/schema.ts`, `src/lib/events.ts`, `src/lib/invites.ts`, `src/lib/mail/templates.ts`, `src/lib/datetime.ts` (remove `formatEventTime`)
- Create: `drizzle/0003_*.sql` and its `drizzle/meta` files (generated), `src/lib/event-form.ts`, `src/components/EventForm.astro`
- Modify: `src/pages/events/new.astro`, `src/components/EventTile.astro`, `src/pages/events/[id]/index.astro`, `src/pages/invite/[token].astro`, `src/styles/pages.css`
- Test:
  - `tests/integration/events.test.ts`
  - `tests/integration/helpers/people.ts`
  - `tests/integration/invites.test.ts`
  - `tests/unit/mail.test.ts` (if it builds `inviteEmail`)
  - `tests/unit/datetime.test.ts` (drop the `formatEventTime` cases)
  - `tests/e2e/helpers.ts`
  - `tests/e2e/events.spec.ts`

**Interfaces:**
- Consumes (Task 1): `EventWhen`, `WhenFields`, `parseEventWhen`, `formatEventWhen`, `isPastEvent`.
- Produces from `schema.ts`, on `events`:
  - `endsAt: at('ends_at')`, nullable;
  - `allDay: boolean('all_day').notNull().default(false)`.
- Produces from `events.ts`:
  - **`eventFields`:** the plain `z.object` of the form: `title`, `place` (as now), and `startDate`, `startTime`, `endDate`, `endTime` as `z.string().max(20).optional()`. Astro sends an empty field as `undefined` to an optional string; read it as `''`.
  - **`checkEvent(now?: Date)`:** the `superRefine` callback. It adds one issue per `parseEventWhen` error, with the path set to the field, and reads `now ?? new Date()` when it runs.
  - **The input schema:** `eventInputSchemaAt(now?) = eventFields.superRefine(checkEvent(now))`, and `eventInputSchema` as before.
  - **`EventInput`:** `{ title: string; place: string; startDate?: string; startTime?: string; endDate?: string; endTime?: string }`.
  - **`EventTile` and `EventView`** gain `endsAt: Date | null; allDay: boolean`, so an `EventTile` is an `EventWhen`.
  - **`createEvent`** stores `startsAt`, `endsAt` and `allDay`.
  - **`listEventsForUser`** puts joined events in Upcoming when `!isPastEvent(…)`, soonest start first. Past holds the rest, by `endsAt ?? startsAt` newest first, then `startsAt` newest first. It keeps the 30-event cap.
- Produces from `invites.ts` and `templates.ts`:
  - The `OpenInviteResult` summary is `{ kind: 'summary'; title: string; when: EventWhen; place: string; hostName: string }`.
  - `inviteEmail(input: { hostName: string; title: string; when: EventWhen; place: string; link: string })`.
- Produces from `event-form.ts`, with no `astro:*` imports, so it stays unit-testable:
  - `EVENT_FIELDS = ['title', 'startDate', 'startTime', 'endDate', 'endTime', 'place'] as const`.
  - `type EventFieldName` and `type EventFormValues = Record<EventFieldName, string>`.
  - `emptyEventForm(): EventFormValues`
  - `sentEventForm(request: Request): Promise<EventFormValues>`: reads a clone of the posted form.
  - `eventFormErrors(error: { code: string; message: string; fields?: Record<string, string[] | undefined> }): { errors: Partial<Record<EventFieldName, string>>; formError?: string }`:
    - with `fields`, the first message of each field;
    - a `BAD_REQUEST` without fields shows its message;
    - anything else is "Something went wrong. Try again."
- Produces `EventForm.astro`, with props `{ action: string; values: EventFormValues; errors: Partial<Record<EventFieldName, string>>; formError?: string; submitLabel: string; eventId?: string }`. It renders, in order:
  - Title;
  - a `<fieldset class="when">` with the legend "When", holding:
    - Start date (required) and Start time;
    - End date and End time;
    - the hint;
  - Place;
  - the form error;
  - the submit button.

- [ ] **Step 1: Write the failing integration tests** (`tests/integration/events.test.ts`)

Change `details` to `{ title: 'Steamboat Night', startDate: '2026-12-05', startTime: '19:00', place: 'Haidilao SS15' }` and rename every `date:`/`time:` in the file to `startDate:`/`startTime:`. In the refusal table, replace the two date rows with:

```ts
[{ startDate: '2026-02-30' }, 'Pick a start date.'],
[{ startDate: '2032-01-01' }, "That's more than five years away."],
[{ endDate: '2026-12-04', endTime: '20:00' }, 'The end must be after the start.'],
```

Add:

```ts
it('stores an all-day range, and times without an end', async () => {
  const aina = await addUser(t.db, 'Aina');
  const trip = await createEvent(t.db, aina, { title: 'Penang trip', startDate: '2026-12-11', endDate: '2026-12-13', place: 'George Town' }, now);
  const dinner = await createEvent(t.db, aina, details, now);
  const rows = await t.db.select().from(events).where(inArray(events.id, [trip.id, dinner.id]));
  const byId = new Map(rows.map(r => [r.id, r]));
  expect(byId.get(trip.id)).toMatchObject({ startsAt: new Date('2026-12-10T16:00:00Z'), endsAt: new Date('2026-12-12T16:00:00Z'), allDay: true });
  expect(byId.get(dinner.id)).toMatchObject({ startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false });
});

it('keeps a trip in progress under Upcoming and orders History by when events ended', async () => {
  const aina = await addUser(t.db, 'Aina');
  const make = (title: string, fields: Partial<EventInput>) => createEvent(t.db, aina, { title, place: 'Somewhere', ...fields }, now);
  await make('Penang trip', { startDate: '2026-11-12', endDate: '2026-11-14' });
  await make('Camping', { startDate: '2026-11-01', endDate: '2026-11-08' });
  await make('Karaoke', { startDate: '2026-11-10', startTime: '19:00' });
  await make('Long weekend', { startDate: '2026-11-05', endDate: '2026-11-11' });
  const lists = await listEventsForUser(t.db, aina, now);
  expect(lists.upcoming.map(e => e.title)).toEqual(['Penang trip']);
  expect(lists.upcoming[0]).toMatchObject({ allDay: true, endsAt: new Date('2026-11-13T16:00:00Z') });
  expect(lists.past.map(e => e.title)).toEqual(['Long weekend', 'Karaoke', 'Camping']);
});
```

(`now` in this file is noon on Friday 13 November 2026 in Malaysia.)

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project integration tests/integration/events.test.ts`
Expected: FAIL. The new fields aren't read, and `endsAt`/`allDay` are missing.

- [ ] **Step 3: Add the columns and generate migration 0003**

Add `endsAt` and `allDay` to `events` in `src/lib/db/schema.ts`, then run `npm run db:generate`.
Expected: a new `drizzle/0003_*.sql` with `ADD COLUMN "ends_at" timestamp with time zone` and `ADD COLUMN "all_day" boolean DEFAULT false NOT NULL`, plus its snapshot and journal entry.

- [ ] **Step 4: Update `src/lib/events.ts` as the Interfaces say.** `createEvent` re-reads the input with `eventInputSchemaAt(now)` and calls `parseEventWhen`. Then update the test inputs elsewhere:
  - `helpers/people.ts`: `eventWithMembers` uses `{ title, startDate: '2027-01-30', startTime: '19:00', place }`, and gains an optional 4th parameter `title = 'Steamboat Night'`. Task 5 needs it.
  - `invites.test.ts`: its event details use the same new field names.

- [ ] **Step 5: Run the integration tests to verify they pass**

Run: `npx vitest run --project integration tests/integration/events.test.ts tests/integration/invites.test.ts`
Expected: PASS.

- [ ] **Step 6: Write "when" everywhere and swap the form**
  - `invites.ts`:
    - `openInvite`'s summary returns `when`;
    - the invitation email gets `when`.
  - `templates.ts` writes `${formatEventWhen(input.when)} · ${place}`.
  - The same `when · place` line goes in `EventTile.astro`, the event page header and `invite/[token].astro`.
  - Delete `formatEventTime`, its unit cases and its imports. Then `grep -rn formatEventTime src tests` must print nothing.
  - `new.astro` renders `EventForm` with:
    - `action={actions.events.create}`, `submitLabel="Create event"`;
    - `values`: `emptyEventForm()`, or `await sentEventForm(Astro.request)` after an error;
    - `errors`/`formError` from `eventFormErrors(result.error)`.
  - The labels and hint come from the copy table.
  - `.when` CSS: a borderless fieldset whose legend looks like a field label. The two `.field-pair` rows stack on phones.
  - Fix any `inviteEmail` call in `tests/unit/mail.test.ts`: pass `when: { startsAt, endsAt: null, allDay: false }`. Expected text: `Sat, 31 Oct · 7:00 PM` for 2026-10-31T11:00Z.

- [ ] **Step 7: Update the browser tests and add one for a range**
  - `tests/e2e/helpers.ts` (`newEventAsOrganiser`) and `tests/e2e/events.spec.ts` fill `getByLabel('Start date')` and `getByLabel('Start time')` instead of Date/Time.
  - The event's when line is matched with `/^Sat, 30 Jan( 2027)? · 7:00 PM · Haidilao SS15$/`, since the year shows while it isn't 2027.
  - Add:

```ts
test('a trip over several days shows as a date range, and an end before the start is explained', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Penang trip');
  await page.getByLabel('Start date').fill('2027-02-05');
  await page.getByLabel('End date').fill('2027-02-04');
  await page.getByLabel('Place').fill('George Town');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText('The end must be after the start.')).toBeVisible();
  await expect(page.getByLabel('Place')).toHaveValue('George Town');
  await expectAccessible(page);
  await page.getByLabel('End date').fill('2027-02-07');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Penang trip' })).toBeVisible();
  await expect(page.getByText(/^Fri, 5 Feb( 2027)? – Sun, 7 Feb( 2027)? · George Town$/)).toBeVisible();
});
```

- [ ] **Step 8: Run everything this task touched**

Run: `npx vitest run && npx astro check && npx playwright test tests/e2e/events.spec.ts tests/e2e/bills.spec.ts --trace off`
Expected: all PASS; `astro check` reports 0 errors.

- [ ] **Step 9: Commit**

```bash
git add -A src drizzle tests
git commit -m "feat: events take a start and an optional end, with or without times"
```

---

### Task 3: The plan

**Files:**
- Create: `src/lib/linkify.ts`, `src/components/PlanText.astro`
- Modify: `src/lib/events.ts`, `src/lib/event-form.ts`, `src/components/EventForm.astro`, `src/pages/events/[id]/index.astro`, `src/styles/pages.css`
- Test: `tests/unit/linkify.test.ts` (new), `tests/integration/events.test.ts`, `tests/e2e/events.spec.ts`

**Interfaces:**
- Consumes (Task 2): `eventFields`, `checkEvent`, `EventInput`, `EventView`, `EVENT_FIELDS`, `EventForm.astro`.
- Produces:
  - `type PlanPiece = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }`
  - `linkify(text: string): PlanPiece[]`: neighbouring text pieces are merged, and joining every piece's `text` gives back the input.
  - In `events.ts`:
    - `PLAN_MAX = 4000`.
    - `normalisePlan(plan: string): string` turns `\r\n` and `\r` into `\n`, then trims the ends.
    - `eventFields.plan` is `z.string().max(10_000).optional()`.
    - `checkEvent` adds `plan` "Keep the plan to 4,000 characters or fewer." when the normalised plan is longer than 4,000.
    - `EventInput.plan?: string`, and `createEvent` stores `description: normalisePlan(plan ?? '')`.
    - `EventView.plan: string` is `''` unless you've joined.
  - `EVENT_FIELDS` gains `'plan'`.
  - `PlanText.astro`, with props `{ text: string }`, renders the pieces: links get `target="_blank" rel="noopener noreferrer nofollow"`, and text is plain.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/linkify.test.ts
import { describe, it, expect } from 'vitest';
import { linkify } from '../../src/lib/linkify';

const text = (t: string) => ({ kind: 'text', text: t });
const link = (href: string) => ({ kind: 'link', text: href, href });

describe('linkify', () => {
  it('turns web addresses into links and keeps the rest as text', () =>
    expect(linkify('Photos: https://drive.google.com/drive/folders/abc?usp=sharing\nBring cash'))
      .toEqual([text('Photos: '), link('https://drive.google.com/drive/folders/abc?usp=sharing'), text('\nBring cash')]));
  it('leaves trailing punctuation and unmatched brackets outside the link', () => {
    expect(linkify('See https://example.com/a.')).toEqual([text('See '), link('https://example.com/a'), text('.')]);
    expect(linkify('(https://example.com/a)')).toEqual([text('('), link('https://example.com/a'), text(')')]);
    expect(linkify('https://en.wikipedia.org/wiki/Penang_(state)')).toEqual([link('https://en.wikipedia.org/wiki/Penang_(state)')]);
  });
  it('links only http and https addresses', () => {
    for (const plain of ['javascript:alert(1)', 'ftp://example.com/x', 'www.example.com', 'https://', '<b>bold</b>']) {
      expect(linkify(plain)).toEqual([text(plain)]);
    }
  });
  it('gives back the whole text when the pieces are joined', () => {
    const plan = 'Day 1: https://a.example/x, https://b.example/y!\nDay 2: rest';
    expect(linkify(plan).map(piece => piece.text).join('')).toBe(plan);
  });
  it('returns nothing for an empty plan', () => expect(linkify('')).toEqual([]));
});
```

```ts
// tests/integration/events.test.ts
describe('the plan', () => {
  it('is stored with plain line breaks counted once, and only members see it', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    const typed = `  ${'a'.repeat(1999)}\r\n${'b'.repeat(2000)}  `;
    const { id } = await createEvent(t.db, aina, { ...details, plan: typed }, now);
    const [row] = await t.db.select().from(events).where(eq(events.id, id));
    expect(row.description).toBe(`${'a'.repeat(1999)}\n${'b'.repeat(2000)}`);
    expect((await getEventForUser(t.db, aina, id, now)).plan).toBe(row.description);
    await invite(id, mei);
    expect((await getEventForUser(t.db, mei, id, now)).plan).toBe('');
  });
  it('refuses a plan over 4,000 characters', async () => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...details, plan: `${'a'.repeat(2000)}\n${'b'.repeat(2000)}` }, now))
      .rejects.toMatchObject({ kind: 'validation', fields: { plan: 'Keep the plan to 4,000 characters or fewer.' } });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project unit tests/unit/linkify.test.ts && npx vitest run --project integration tests/integration/events.test.ts`
Expected: FAIL. There is no `linkify` module and no plan field yet.

- [ ] **Step 3: Implement `linkify` and the plan field**

`linkify`:
- Finds candidates with `/https?:\/\/[^\s<>"]+/gi`.
- Peels trailing characters into the following text while the candidate ends with:
  - one of `.,;:!?'"`, or
  - a `)` that has more `)` than `(` in the candidate.
- Keeps a link only when `new URL(candidate)` succeeds with protocol `http:` or `https:` and a hostname. Anything else stays text.

Then update `events.ts` as the Interfaces say.

- [ ] **Step 4: Run them to verify they pass**

Run: the Step 2 commands.
Expected: PASS.

- [ ] **Step 5: Show the plan in the form and on the event page**
  - `EventForm.astro` gets a **Plan** textarea after Place: `name="plan"`, `rows="6"`, `maxlength="4000"`, the hint from the copy table, and an error line. It uses the same `field` markup and `aria-describedby` pattern as the invite box.
  - On the event page, joined members with a non-empty `event.plan` see `<section class="event-section" aria-labelledby="plan-heading">` with `<h2 id="plan-heading">Plan</h2>` and `<PlanText text={event.plan} />`, placed under the header and before Bills.
  - CSS: `.plan-text { white-space: pre-wrap; overflow-wrap: anywhere; }`.

- [ ] **Step 6: Add the browser test** (`tests/e2e/events.spec.ts`)

```ts
test('the plan keeps its lines, shows HTML as text and opens links in a new tab', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Steamboat Night');
  await page.getByLabel('Start date').fill('2027-01-30');
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByLabel('Plan').fill('Meet at the LRT at 6\nPhotos: https://drive.google.com/drive/folders/abc\n<b>not bold</b>');
  await page.getByRole('button', { name: 'Create event' }).click();
  const plan = page.getByRole('region', { name: 'Plan' });
  const drive = plan.getByRole('link', { name: 'https://drive.google.com/drive/folders/abc' });
  await expect(drive).toHaveAttribute('target', '_blank');
  await expect(drive).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(plan).toContainText('<b>not bold</b>');
  await expect(plan.locator('b')).toHaveCount(0);
  await expectAccessible(page);
});
```

- [ ] **Step 7: Run the task's tests**

Run: `npx vitest run && npx astro check && npx playwright test tests/e2e/events.spec.ts --trace off`
Expected: all PASS.

- [ ] **Step 8: Commit**

```bash
git add -A src tests
git commit -m "feat: give events a plan whose links can be opened"
```

---

### Task 4: Edit event

**Files:**
- Modify: `src/lib/events.ts`, `src/actions/events.ts`, `src/lib/event-form.ts`, `src/pages/events/[id]/index.astro`
- Create: `src/pages/events/[id]/edit.astro`
- Test: `tests/integration/edit-event.test.ts` (new), `tests/unit/event-form.test.ts` (new), `tests/e2e/events.spec.ts`

**Interfaces:**
- Consumes: `eventFields`, `checkEvent`, `EventInput`, `normalisePlan`, `EventView` (Tasks 2–3); `whenFields` (Task 1).
- Produces:
  - `updateEvent(db: Db, actor: SessionUser, eventId: string, input: EventInput, now?: Date): Promise<void>`. It:
    - refuses someone outside the event with `not_found`, and anyone in it but not the organiser with `forbidden`;
    - refuses bad input exactly like `createEvent`;
    - sets `title`, `location`, `startsAt`, `endsAt`, `allDay`, `description` and `updatedAt`.
  - The `events.update` action: input `eventFields.extend({ eventId: id }).superRefine(checkEvent())`, and it returns nothing.
  - `eventFormValues(event: Pick<EventView, 'title' | 'place' | 'plan' | 'startsAt' | 'endsAt' | 'allDay'>): EventFormValues`, from `whenFields`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/integration/edit-event.test.ts — createTestDb / addUser / eventWithMembers set up as in the other files.
const now = new Date('2026-11-13T04:00:00Z');
const row = async (id: string) => (await t.db.select().from(events).where(eq(events.id, id)))[0];

it('the organiser changes the title, the dates, the place and the plan', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
  await updateEvent(t.db, aina, eventId, { title: 'Penang trip', startDate: '2027-02-05', endDate: '2027-02-07', place: 'George Town', plan: 'Ferry at 9' }, now);
  expect(await row(eventId)).toMatchObject({
    title: 'Penang trip', location: 'George Town', description: 'Ferry at 9', allDay: true,
    startsAt: new Date('2027-02-04T16:00:00Z'), endsAt: new Date('2027-02-06T16:00:00Z'),
  });
});

it('saving an untouched event keeps it exactly', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  const before = await row(eventId);
  await updateEvent(t.db, aina, eventId, eventFormValues(await getEventForUser(t.db, aina, eventId, now)), now);
  const after = await row(eventId);
  expect({ ...after, updatedAt: null }).toEqual({ ...before, updatedAt: null });
});

it('clearing the end removes it', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  const base = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' };
  await updateEvent(t.db, aina, eventId, { ...base, endTime: '22:00' }, now);
  expect((await row(eventId)).endsAt).toEqual(new Date('2027-01-30T14:00:00Z'));
  await updateEvent(t.db, aina, eventId, base, now);
  expect((await row(eventId)).endsAt).toBeNull();
});

it('only the organiser may, and bad input is refused as when creating', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
  const input = { title: 'x', startDate: '2027-01-30', place: 'y' };
  expect((await refusal(updateEvent(t.db, fariq, eventId, input, now))).kind).toBe('forbidden');
  expect((await refusal(updateEvent(t.db, sam, eventId, input, now))).kind).toBe('not_found');
  expect(await refusal(updateEvent(t.db, aina, eventId, { ...input, endDate: '2027-01-29' }, now)))
    .toMatchObject({ kind: 'validation', fields: { endDate: 'The end must be after the start.' } });
});
```

```ts
// tests/unit/event-form.test.ts
it('fills the form back in from an event', () =>
  expect(eventFormValues({
    title: 'Penang trip', place: 'George Town', plan: 'Ferry at 9', allDay: true,
    startsAt: new Date('2027-02-04T16:00:00Z'), endsAt: new Date('2027-02-06T16:00:00Z'),
  })).toEqual({ title: 'Penang trip', startDate: '2027-02-05', startTime: '', endDate: '2027-02-07', endTime: '', place: 'George Town', plan: 'Ferry at 9' }));
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project integration tests/integration/edit-event.test.ts && npx vitest run --project unit tests/unit/event-form.test.ts`
Expected: FAIL. `updateEvent` and `eventFormValues` don't exist yet.

- [ ] **Step 3: Implement `updateEvent`, `eventFormValues` and the `events.update` action**

- [ ] **Step 4: Run them to verify they pass**

Run: the Step 2 commands.
Expected: PASS.

- [ ] **Step 5: Build the page and the link**
  - `edit.astro` loads `getEventForUser`. It returns `new Response(null, { status: 404 })` on `not_found`, and when `!event.you.isOrganiser`.
  - It renders `<h1 class="page-title">Edit event</h1>` and `EventForm` with:
    - `action={actions.events.update}`, `eventId={event.id}`, `submitLabel="Save changes"`;
    - values from `eventFormValues(event)`, or `sentEventForm` after an error;
    - a "Cancel" link back to the event.
  - On success it redirects to `/events/${id}`.
  - The event page shows `<a class="btn secondary small" href={`/events/${id}/edit`}>Edit event</a>` to the organiser, in the header.

- [ ] **Step 6: Add the browser test** (`tests/e2e/events.spec.ts`)

```ts
test('the organiser edits an event, and nobody else can', async ({ browser, page }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  await host.getByRole('link', { name: 'Edit event' }).click();
  await expect(host.getByLabel('Start date')).toHaveValue('2027-01-30');
  await expect(host.getByLabel('Start time')).toHaveValue('19:00');
  await expectAccessible(host);
  await host.getByLabel('Start time').fill('');
  await host.getByLabel('End date').fill('2027-01-31');
  await host.getByLabel('Plan').fill('Bring snacks');
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(url);
  await expect(host.getByText(/^Sat, 30 Jan( 2027)? – Sun, 31 Jan( 2027)? · Haidilao SS15$/)).toBeVisible();
  await expect(host.getByRole('region', { name: 'Plan' })).toContainText('Bring snacks');
  await signIn(page, uniqueEmail('outsider'), 'Sam');
  expect((await page.goto(`${url}/edit`))?.status()).toBe(404);
});
```

- [ ] **Step 7: Run the task's tests**

Run: `npx vitest run && npx astro check && npx playwright test tests/e2e/events.spec.ts --trace off`
Expected: all PASS.

- [ ] **Step 8: Commit**

```bash
git add -A src tests
git commit -m "feat: let the organiser edit an event"
```

---

### Task 5: Bills across events, and the History card's numbers

**Files:**
- Modify: `src/lib/events.ts`, `src/lib/bills/read.ts`, `src/lib/bills/copy.ts`, `src/pages/events/[id]/index.astro`
- Create: `src/lib/recap.ts`
- Test: `tests/integration/pending-bills.test.ts` (new), `tests/integration/settle.test.ts`, `tests/unit/bill-copy.test.ts`, `tests/unit/recap.test.ts` (new)

**Interfaces:**
- Consumes: `eventWithMembers(db, organiser, members, title?)` (Task 2); `billFor`, `enterMeal`, `closeBill`, `markIPaid` and `confirmPaid` from the bill-split code; `memberKey` from `src/lib/bills/access.ts`.
- Produces from `events.ts`:
  - `listMembersByEvent(db: Db, eventIds: string[]): Promise<Map<string, EventMember[]>>`, in `listMembers`'s order. `listMembers` now calls it.
- Produces from `read.ts`:
  - `BillPosition`'s `payer_closed` becomes `{ kind: 'payer_closed'; unpaid: number; toConfirm: number }`, where `toConfirm` counts the others who say they've paid.
  - `youOweSen` counts only your shares still `owed` (decision 2).
  - `interface PendingBill extends BillSummary { eventId: string; eventTitle: string; needsYou: boolean }`
  - `isPending(position: BillPosition): boolean` is false for `paid`, `not_on_bill`, and `payer_closed` with `unpaid === 0`.
  - `needsYou(position: BillPosition): boolean` is true for:
    - `enter_meal`, `sent_back` and `owe`;
    - `payer_open` with `waiting > 0` or `ready`;
    - `payer_closed` with `toConfirm > 0`.
  - `listPendingBills(db: Db, actor: SessionUser): Promise<{ bills: PendingBill[]; youOweSen: number; owedToYouSen: number }>`:
    - covers every event the actor has joined that isn't cancelled;
    - lists the pending bills, those needing you first, then newest first within each part;
    - totals cover all those events;
    - uses a fixed number of queries.
  - One internal loader serves both `listBillsForEvent` and `listPendingBills`. It takes the actor's `MemberContext`s and loads, for all the events at once:
    - the bills (newest first);
    - the members (`listMembersByEvent`);
    - the event titles;
    - the bill people rows;
    - the shares.
- Produces from `copy.ts`:
  - `billLine(bill: Pick<BillSummary, 'description' | 'totalSen' | 'payerName' | 'splitMode'>): string`, moved from the event page.
  - `billStatusLine(bill: Pick<BillSummary, 'status' | 'position'>): string`: "Open · …" or "Closed · …".
  - `positionLine` for `payer_closed` (decision 5).
- Produces from `recap.ts`:
  - `interface EventRecap { names: string[]; planExcerpt: string; billCount: number; spentSen: number; openCount: number; youOweSen: number; owedToYouSen: number }`
  - `getEventRecap(db: Db, actor: SessionUser, eventId: string): Promise<EventRecap>`: members only; it uses `listBillsForEvent` and `listMembers`.
  - `namesLine(names: string[], max = 8): string`
  - `spentLine(recap: Pick<EventRecap, 'billCount' | 'spentSen'>): string`
  - `standingLine(recap: EventRecap): string`
  - `planExcerpt(plan: string): string`: the first 3 lines, at most 240 characters, with "…" when cut.

- [ ] **Step 1: Write the failing unit tests**

```ts
// tests/unit/bill-copy.test.ts — replace the payer_closed rows
[{ kind: 'payer_closed', unpaid: 3, toConfirm: 0 }, '3 still to pay'],
[{ kind: 'payer_closed', unpaid: 0, toConfirm: 0 }, 'Everyone has paid'],
[{ kind: 'payer_closed', unpaid: 2, toConfirm: 2 }, '2 to confirm'],
[{ kind: 'payer_closed', unpaid: 3, toConfirm: 1 }, '1 to confirm · 2 still to pay'],
// and add
it('writes a bill and its status as the lists show them', () => {
  expect(billLine({ description: 'Haidilao SS15', totalSen: 27550, payerName: 'Aina', splitMode: 'by_meal' })).toBe('Haidilao SS15 · RM 275.50 · paid by Aina');
  expect(billLine({ description: 'Grab', totalSen: 3000, payerName: 'Fariq', splitMode: 'equal' })).toBe('Grab · RM 30.00 · paid by Fariq · equally');
  expect(billStatusLine({ status: 'open', position: { kind: 'enter_meal' } })).toBe('Open · Enter your meal');
  expect(billStatusLine({ status: 'closed', position: { kind: 'owe', amountSen: 5989, payerName: 'Aina' } })).toBe('Closed · You owe Aina RM 59.89');
});
```

```ts
// tests/unit/recap.test.ts
const recap = (over: Partial<EventRecap> = {}): EventRecap =>
  ({ names: [], planExcerpt: '', billCount: 2, spentSen: 31240, openCount: 0, youOweSen: 0, owedToYouSen: 0, ...over });

it('names up to eight people', () => {
  expect(namesLine(['Aina', 'Fariq', 'Sam'])).toBe('Aina, Fariq, Sam');
  const eleven = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
  expect(namesLine(eleven)).toBe('A, B, C, D, E, F, G, H + 3 more');
});
it('counts bills and what was spent', () => {
  expect(spentLine({ billCount: 1, spentSen: 3000 })).toBe('1 bill · RM 30.00 spent');
  expect(spentLine({ billCount: 2, spentSen: 31240 })).toBe('2 bills · RM 312.40 spent');
});
it.each([
  [{ billCount: 0, spentSen: 0 }, 'No bills'],
  [{}, 'All settled'],
  [{ youOweSen: 1200 }, 'You owe RM 12.00'],
  [{ owedToYouSen: 500, openCount: 1 }, "You're owed RM 5.00 · 1 bill still open"],
  [{ youOweSen: 100, owedToYouSen: 200, openCount: 2 }, "You owe RM 1.00 · You're owed RM 2.00 · 2 bills still open"],
])('says where you stand: %j', (over, line) => expect(standingLine(recap(over))).toBe(line));
it('keeps the start of a plan', () => {
  expect(planExcerpt('')).toBe('');
  expect(planExcerpt('One\nTwo')).toBe('One\nTwo');
  expect(planExcerpt('One\nTwo\nThree\nFour')).toBe('One\nTwo\nThree…');
  expect(planExcerpt('x'.repeat(300))).toBe(`${'x'.repeat(240)}…`);
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project unit tests/unit/bill-copy.test.ts tests/unit/recap.test.ts`
Expected: FAIL. `billLine`, `billStatusLine` and `recap.ts` don't exist yet.

- [ ] **Step 3: Write the failing integration tests** (`tests/integration/pending-bills.test.ts`)

**Setup:** Aina, Fariq, Mei, Sam.
- **Event A, "Steamboat Night":** organised by Aina, with Fariq and Mei.
- **Event B, "Bubble tea run":** organised by Fariq, with Aina.
- **Event C:** organised by Fariq, with Aina invited by a bare participant row but not joined. Fariq adds a bill to it.

**Bills**, created in this order:
- **A1:** Aina pays, by meal, left open. Fariq enters `'50'`.
- **A2:** Aina pays, `{ splitMode: 'equal', total: '90' }`, closed. Mei says she paid (`markIPaid`).
- **B1:** Fariq pays, `{ splitMode: 'equal', total: '40' }`, closed.
- **B2:** Fariq pays, `{ splitMode: 'equal', total: '20' }`, closed. Aina pays (`markIPaid`) and Fariq confirms it (`confirmPaid` with `memberKey(pid(aina))`).

```ts
it('lists what needs you first, newest first, across your events', async () => {
  const forAina = await listPendingBills(t.db, aina);
  expect(forAina.bills.map(b => [b.id, b.needsYou])).toEqual([[b1, true], [a2, true], [a1, true]]);
  expect(forAina.bills[0]).toMatchObject({ eventId: eventB, eventTitle: 'Bubble tea run', position: { kind: 'owe', amountSen: 2000, payerName: 'Fariq' } });
  expect(forAina.bills[1].position).toEqual({ kind: 'payer_closed', unpaid: 2, toConfirm: 1 });
  expect([forAina.youOweSen, forAina.owedToYouSen]).toEqual([2000, 6000]);

  const forMei = await listPendingBills(t.db, mei);
  expect(forMei.bills.map(b => [b.id, b.needsYou, b.position.kind])).toEqual([[a1, true, 'enter_meal'], [a2, false, 'says_paid']]);
  // Mei said she paid: it's no longer counted as owed, though Aina still counts it until she confirms.
  expect(forMei.youOweSen).toBe(0);

  expect(await listPendingBills(t.db, sam)).toEqual({ bills: [], youOweSen: 0, owedToYouSen: 0 });
});

it('sums up one event for its History card', async () => {
  expect(await getEventRecap(t.db, aina, eventA)).toEqual({
    names: ['Aina', 'Fariq', 'Mei'], planExcerpt: '', billCount: 2, spentSen: 27550 + 9000,
    openCount: 1, youOweSen: 0, owedToYouSen: 6000,
  });
  expect((await refusal(getEventRecap(t.db, sam, eventA))).kind).toBe('not_found');
});
```

In `settle.test.ts`, add `toConfirm: 0` to every `payer_closed` expectation (lines 147, 338 and 339).

- [ ] **Step 4: Run them to verify they fail**

Run: `npx vitest run --project integration tests/integration/pending-bills.test.ts tests/integration/settle.test.ts`
Expected: FAIL. `listPendingBills`, `getEventRecap` and `toConfirm` don't exist yet.

- [ ] **Step 5: Implement it as the Interfaces say.** The event page switches to `billLine` and `billStatusLine`, with no change in what it shows.

- [ ] **Step 6: Run all the tests**

Run: `npx vitest run && npx astro check`
Expected: all PASS, 0 errors.

- [ ] **Step 7: Commit**

```bash
git add -A src tests
git commit -m "feat: read bills across all your events, and sum up a past event"
```

---

### Task 6: Home, Events and the nav

**Files:**
- Modify: `src/lib/nav.ts`, `src/lib/icons.ts`, `src/scripts/icon-motion.ts`, `src/pages/index.astro`, `src/pages/events/[id]/index.astro`, `src/components/EventTile.astro`, `src/styles/pages.css`
- Create: `src/pages/events/index.astro`, `src/components/InvitationList.astro`, `src/components/BillRow.astro`, `src/components/RecapCard.astro`
- Test:
  - `tests/unit/nav.test.ts`
  - `tests/components/rail.test.ts`
  - `tests/unit/icon-motion.test.ts`
  - `tests/e2e/home.spec.ts` (new)
  - `tests/e2e/events.spec.ts`
  - `tests/e2e/shell.spec.ts`
  - `tests/e2e/signin.spec.ts`

**Interfaces:**
- Consumes:
  - from Task 2: `listEventsForUser`, `formatEventWhen`;
  - from Task 5: `listPendingBills`, `billLine`, `billStatusLine`, `getEventRecap`, `namesLine`, `spentLine` and `standingLine`.
- Produces:
  - `type Section = 'home' | 'events' | 'account'`.
  - `NAV_ITEMS` as in Step 1.
  - `sectionForPath` returns:
    - `'/'` → home;
    - `/events`, `/events/` and `/events/…` → events;
    - account as now;
    - anything else → null.
  - `ICON_BODIES.home`: a house of roof, walls and door in the 24×24 line style.
  - `ICON_MOTION.home`: the roof hops up and settles, about 600 ms.
  - Components:
    - `InvitationList.astro` takes `{ invitations: EventTile[] }`: each tile with its Join form, as on today's page.
    - `BillRow.astro` takes `{ href: string; title: string; status: string; eventTitle?: string; statusKind?: string }`.
    - `RecapCard.astro` takes `{ event: EventTile; recap: EventRecap }`.
    - `EventTile.astro` gains `compact?: boolean`.

- [ ] **Step 1: Write the failing unit and component tests**

```ts
// tests/unit/nav.test.ts
it('has Home, Events and Account, in that order', () =>
  expect(NAV_ITEMS).toEqual([
    { key: 'home', href: '/', label: 'Home', icon: 'home' },
    { key: 'events', href: '/events', label: 'Events', icon: 'calendar' },
    { key: 'account', href: '/account', label: 'Account', icon: 'person' },
  ]));
it.each([
  ['/', 'home'], ['/events', 'events'], ['/events/', 'events'], ['/events/new', 'events'], ['/events/abc', 'events'],
  ['/events/abc/bills/x', 'events'], ['/account', 'account'], ['/account/', 'account'], ['/invite/abc', null],
  ['/join/abc', null], ['/signin', null], ['/eventsx', null], ['/nope', null],
])('%s belongs to %s', (path, section) => expect(sectionForPath(path)).toBe(section));
```

```ts
// tests/components/rail.test.ts — the first test becomes
const html = await render(Rail, { current: 'home' });
expect(html).toMatch(/<a[^>]+href="\/"[^>]+data-nav="home"[^>]+aria-label="Home"[^>]+aria-current="page"/);
expect(html).toMatch(/<a[^>]+href="\/events"[^>]+data-nav="events"[^>]+aria-label="Events"/);
expect(html).toMatch(/<a[^>]+href="\/account"[^>]+data-nav="account"[^>]+aria-label="Account"/);
expect(html.match(/aria-current="page"/g)).toHaveLength(1);
expect(html.match(/data-icon="/g)).toHaveLength(3);
```

In `tests/unit/icon-motion.test.ts`, the covered keys become `['calendar', 'home', 'person', 'plus']`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project unit tests/unit/nav.test.ts tests/unit/icon-motion.test.ts && npx vitest run --project components tests/components/rail.test.ts`
Expected: FAIL. The nav still has Events, New event and Account.

- [ ] **Step 3: Update the nav, the icon and its motion, then run Step 2's commands.** Expected: PASS.

- [ ] **Step 4: Build the pages**

**Events (`src/pages/events/index.astro`)**
- The tab is `history` when `?tab=history`, else `upcoming`.
- **Header:** a `.section-head` holding `<h1 class="page-title">Events</h1>` and `<a class="btn" href="/events/new" data-lift><Icon name="plus" /> New event</a>`.
- The "Event deleted." notice shows when `?deleted=1`.
- **Tabs:** `<nav class="tabs" aria-label="Events">` with two links. Upcoming (`/events`) and History (`/events?tab=history`) each carry `aria-current="page"` when theirs is the current tab.
- **Upcoming tab:**
  - `<h2>Invitations</h2>` with `InvitationList`, when there are any;
  - `<h2>Upcoming</h2>` with the tiles;
  - with neither: "No upcoming events." and a **New event** button.
- **History tab:**
  - `<h2>Most recent</h2>` with `RecapCard` for `past[0]`, whose recap comes from `getEventRecap`;
  - `<h2>Earlier</h2>` with the rest as compact `EventTile`s;
  - the 30-event note;
  - with no past events: "No past events yet."
- `RecapCard` shows these lines:
  - the title, linking to the event;
  - `formatEventWhen(event) · place`;
  - `With {namesLine}`;
  - the plan excerpt, if any;
  - `spentLine`, only when there are bills;
  - `standingLine`.

**Home (`src/pages/index.astro`, signed in)**
- `<h1 class="page-title">Hi, {user.name}</h1>`.
- Then, each section only when it has something in it, each a `<section aria-labelledby>`:
  1. **Coming up:** the first 3 of `upcoming`, with an `All events` link to `/events` in the `.section-head`.
  2. **Bills to sort out:**
     - one `BillRow` per pending bill, with `href=/events/{eventId}/bills/{id}`, `title=billLine(bill)`, `status=billStatusLine(bill)` and `eventTitle`;
     - then `<p class="bill-totals">You owe … · Owed to you …</p>`.
  3. **Invitations:** `InvitationList`.
- With all three empty: "Nothing planned yet." and `<a class="btn" href="/events/new" data-lift>Create an event</a>`.
- The signed-out landing is unchanged.

**The event page**
- Its bill list uses `BillRow`.
- A successful delete redirects to `/events?deleted=1`.
- The `deleted` notice moves off `index.astro`.

**CSS**
- `.tabs`: a row of two pill links; the current one is filled.
- `.home-sections`: like `.event-groups`.
- `.recap-card`: a larger tile.
- `.event-tile.compact`: a single-row layout.

- [ ] **Step 5: Update the browser tests and add Home's**
  - `shell.spec.ts`:
    - the first test becomes "Home is shown with Home marked current";
    - its h1 is `{ level: 1, name: 'Hi, Aina' }`, and the `Home` nav link has `aria-current="page"`.
  - `signin.spec.ts` line 29 expects `{ level: 1, name: /^Hi, / }`.
  - `events.spec.ts`:
    - `organiserWithEvent` clicks the `Events` nav link, then the `New event` link;
    - the first test, after creating, clicks `Events` and expects the `Upcoming` tab link to have `aria-current="page"` and the event's link to be visible;
    - the delete test expects `toHaveURL(/\/events\?deleted=1$/)` and the "Event deleted." status.
  - Add to `events.spec.ts`:

```ts
test('History shows the most recent past event in more detail', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  for (const [title, date] of [['Karaoke', '2026-01-03'], ['Bubble tea run', '2026-01-10']]) {
    await page.goto('/events/new');
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Start date').fill(date);
    await page.getByLabel('Place').fill('SS15');
    await page.getByRole('button', { name: 'Create event' }).click();
    await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  }
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Upcoming' })).toHaveCount(0);
  await expect(page.getByText('No upcoming events.')).toBeVisible();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/\/events\?tab=history$/);
  await expect(page.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  const recent = page.getByRole('region', { name: 'Most recent' });
  await expect(recent.getByRole('link', { name: 'Bubble tea run' })).toBeVisible();
  await expect(recent).toContainText('With Aina');
  await expect(recent).toContainText('No bills');
  await expect(page.getByRole('region', { name: 'Earlier' }).getByRole('link', { name: /Karaoke/ })).toBeVisible();
  await expectAccessible(page);
});
```

```ts
// tests/e2e/home.spec.ts
test('a new account is invited to create an event', async ({ page }) => {
  await signIn(page, uniqueEmail('new'), 'Mei');
  await expect(page.getByRole('heading', { level: 1, name: 'Hi, Mei' })).toBeVisible();
  await expect(page.getByText('Nothing planned yet.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Create an event' }).click();
  await expect(page).toHaveURL('/events/new');
});

test('Home shows what is coming up and the bills to sort out', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bills to sort out' })).toHaveCount(0);
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByLabel('Total').fill('275.50');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await page.goto('/');
  const bills = page.getByRole('region', { name: 'Bills to sort out' });
  await expect(bills.getByRole('link', { name: /Haidilao SS15 · RM 275.50 · paid by Aina/ })).toBeVisible();
  await expect(bills).toContainText('Steamboat Night');
  await expect(bills).toContainText('Open · Waiting for meals');
  await expect(bills).toContainText('You owe RM 0.00 · Owed to you RM 0.00');
  await expectAccessible(page);
});
```

- [ ] **Step 6: Run everything**

Run: `npx vitest run && npx astro check && npx playwright test --trace off`
Expected: all PASS. `motion.spec.ts` and `transitions.spec.ts` still find a `[data-lift]` element and the Account link on `/`.

- [ ] **Step 7: Commit**

```bash
git add -A src tests
git commit -m "feat: add Home and the Events page with Upcoming and History tabs"
```

---

### Task 7: Invite links

**Files:**
- Modify: `src/lib/db/schema.ts`, `src/lib/events.ts`, `src/lib/session.ts`, `src/actions/events.ts`, `src/pages/events/[id]/index.astro`, `src/scripts/main.ts`, `src/styles/pages.css`, `src/pages/index.astro` (landing copy), `README.md`
- Create: `drizzle/0004_*.sql` (generated), `src/lib/join-links.ts`, `src/pages/join/[token].astro`, `src/scripts/share-link.ts`
- Test:
  - `tests/integration/join-links.test.ts` (new)
  - `tests/unit/session.test.ts`
  - `tests/unit/share-link.test.ts` (new)
  - `tests/e2e/join-link.spec.ts` (new)
  - `tests/e2e/landing.spec.ts`

**Interfaces:**
- Consumes: `EventWhen` (Task 1); `MAX_PEOPLE` from `invites.ts`; `myRow`-style lookups in `events.ts`.
- Produces from `schema.ts`, on `events`:
  - `joinToken: text('join_token').notNull().unique().default(sql\`replace(gen_random_uuid()::text, '-', '')\`)`. See decision 1.
- Produces from `join-links.ts`:
  - `type JoinLinkPage = { kind: 'invalid' } | { kind: 'cancelled' } | { kind: 'full' } | { kind: 'member'; eventId: string } | { kind: 'summary'; title: string; when: EventWhen; place: string; hostName: string }`
  - **`openJoinLink(db: Db, token: string, actor: SessionUser | null): Promise<JoinLinkPage>`:**

    | Situation | Result |
    |---|---|
    | Unknown token | invalid |
    | Cancelled event | cancelled |
    | Signed out | summary |
    | Signed in and joined | member |
    | Signed in, with a row of theirs (by account, or a free row for their address) | summary |
    | Otherwise, with 50 rows already | full |
    | Otherwise | summary |

  - **`joinByLink(db: Db, actor: SessionUser, token: string, now?: Date): Promise<{ eventId: string }>`:** one transaction that first locks the event row (`for('update')`, found by `join_token`).
    1. Unknown token or cancelled event: `notFound()`.
    2. Their own row (by `userId`): marked going if it isn't.
    3. Otherwise, a row for their lower-cased address with no account: given their `userId` and marked going.
    4. Otherwise, with 50 rows already: `limitExceeded('This event is full.')`.
    5. Otherwise, insert a row: role `guest`, answer `going`, `sendStatus` `'sent'`, `invitedAt` and `answeredAt` set to `now`, and no email.
  - **`resetJoinLink(db: Db, actor: SessionUser, eventId: string): Promise<void>`:** outside the event is `not_found`; a member who isn't the organiser is `forbidden`. It sets `joinToken: sql\`default\``.
- Produces elsewhere:
  - `EventView.joinToken: string | null` holds the organiser's link token, and is null for everyone else.
  - Actions:
    - `events.joinByLink`: input `{ token: z.string().min(1).max(200) }`, returns `{ eventId }`.
    - `events.resetLink`: input `{ eventId }`.
  - `classifyPath('/join/…')` returns `'public'`.
  - `initShareLinks(root: ParentNode = document): void`: wires each `[data-share-link]` box once, with:
    - `[data-link-input]`: the read-only link.
    - `[data-copy-link]`: unhidden when `navigator.clipboard?.writeText` exists. It writes the link and sets `[data-copy-status]` to "Copied". If writing fails, it selects the input and says "Select the link and copy it."
    - `[data-share-button]`: unhidden when `navigator.share` exists. It calls `navigator.share({ title: box.dataset.shareTitle, url })` and ignores a cancel.

- [ ] **Step 1: Write the failing integration tests** (`tests/integration/join-links.test.ts`)

```ts
const tokenOf = async (eventId: string) => (await t.db.select({ token: events.joinToken }).from(events).where(eq(events.id, eventId)))[0].token;
const rowsIn = async (eventId: string) => t.db.select().from(participants).where(eq(participants.eventId, eventId));
const fill = (eventId: string, n: number) => t.db.insert(participants).values(
  Array.from({ length: n }, (_, i) => ({ id: newId(), eventId, email: `filler${i}-${eventId}@example.com`, role: 'guest' })));

it('gives every event its own link', async () => {
  const [a, b] = [await eventWithMembers(t.db, aina, []), await eventWithMembers(t.db, aina, [])];
  expect(await tokenOf(a.eventId)).toMatch(/^[0-9a-f]{32}$/);
  expect(await tokenOf(a.eventId)).not.toBe(await tokenOf(b.eventId));
});

it('shows only the basics before joining, and sends a member straight in', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  const token = await tokenOf(eventId);
  expect(await openJoinLink(t.db, token, null)).toEqual({
    kind: 'summary', title: 'Steamboat Night', place: 'Haidilao SS15', hostName: 'Aina',
    when: { startsAt: new Date('2027-01-30T11:00:00Z'), endsAt: null, allDay: false },
  });
  expect(await openJoinLink(t.db, token, aina)).toEqual({ kind: 'member', eventId });
  expect(await openJoinLink(t.db, 'nope', mei)).toEqual({ kind: 'invalid' });
});

it('adds a newcomer as a joined guest once, however many times they tap, without sending email', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  const token = await tokenOf(eventId);
  const emails = async () => (await t.db.select({ n: count() }).from(emailLog))[0].n;
  const before = await emails();
  await Promise.all([joinByLink(t.db, mei, token), joinByLink(t.db, mei, token)]);
  const mine = (await rowsIn(eventId)).filter(r => r.userId === mei.id);
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({ role: 'guest', answer: 'going', email: mei.email.toLowerCase() });
  expect(await joinByLink(t.db, mei, token)).toEqual({ eventId });
  expect(await emails()).toBe(before);
  expect((await getEventForUser(t.db, mei, eventId)).joinToken).toBeNull();
  expect((await getEventForUser(t.db, aina, eventId)).joinToken).toBe(token);
});

it('uses an invitation already sent to the person', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email.toLowerCase(), role: 'guest' });
  await joinByLink(t.db, mei, await tokenOf(eventId));
  const rows = await rowsIn(eventId);
  expect(rows).toHaveLength(2);
  expect(rows.find(r => r.email === mei.email.toLowerCase())).toMatchObject({ userId: mei.id, answer: 'going' });
});

it('stops at 50 people, but lets someone already invited in', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email.toLowerCase(), userId: sam.id, role: 'guest' });
  await fill(eventId, 48);
  const token = await tokenOf(eventId);
  expect(await openJoinLink(t.db, token, mei)).toEqual({ kind: 'full' });
  expect(await refusal(joinByLink(t.db, mei, token))).toMatchObject({ kind: 'limit', message: 'This event is full.' });
  await joinByLink(t.db, sam, token);
  expect((await rowsIn(eventId)).find(r => r.userId === sam.id)?.answer).toBe('going');
});

it('lets only one of two newcomers take the last place', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  await fill(eventId, 48);
  const token = await tokenOf(eventId);
  const results = await Promise.allSettled([joinByLink(t.db, mei, token), joinByLink(t.db, sam, token)]);
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await rowsIn(eventId)).toHaveLength(50);
});

it('resets the link: the old one stops working; only the organiser may', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
  const old = await tokenOf(eventId);
  expect((await refusal(resetJoinLink(t.db, fariq, eventId))).kind).toBe('forbidden');
  expect((await refusal(resetJoinLink(t.db, sam, eventId))).kind).toBe('not_found');
  await resetJoinLink(t.db, aina, eventId);
  expect(await tokenOf(eventId)).not.toBe(old);
  expect(await openJoinLink(t.db, old, null)).toEqual({ kind: 'invalid' });
  expect((await refusal(joinByLink(t.db, mei, old))).kind).toBe('not_found');
});
```

(Each test uses fresh users from `addUser`, so the 50-people tests don't collide.)

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project integration tests/integration/join-links.test.ts`
Expected: FAIL. There's no `join_token` column and no `join-links` module.

- [ ] **Step 3: Add the column and generate migration 0004**

Add `joinToken` to `events`, then run `npm run db:generate`.
Expected: `drizzle/0004_*.sql` adds `"join_token" text DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL` and the unique constraint `events_join_token_unique`.

- [ ] **Step 4: Implement `join-links.ts`, `EventView.joinToken` and the two actions. Then run Step 2's command.** Expected: PASS.

- [ ] **Step 5: Write the failing unit tests**

```ts
// tests/unit/session.test.ts
// classifyPath table gains:
['/join/abc', 'public'],
// and decide gains:
it('asks a nameless user opening a join link for a name, then comes back', () =>
  expect(at('public', nameless, '/join/abc')).toEqual(go('/welcome?next=%2Fjoin%2Fabc')));
```

```ts
// tests/unit/share-link.test.ts (happy-dom)
const LINK = 'https://kabooom.example/join/0123456789abcdef0123456789abcdef';
function box(): void {
  document.body.innerHTML = `<div data-share-link data-share-title="Steamboat Night">
    <input data-link-input readonly value="${LINK}">
    <button type="button" data-copy-link hidden>Copy link</button>
    <button type="button" data-share-button hidden>Share…</button>
    <p data-copy-status role="status"></p></div>`;
}
const set = (name: 'clipboard' | 'share', value: unknown) => Object.defineProperty(navigator, name, { value, configurable: true });
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
afterEach(() => { set('clipboard', undefined); set('share', undefined); });

it('offers Copy link where the clipboard can be written, and says Copied', async () => {
  const writeText = vi.fn(async () => {});
  set('clipboard', { writeText });
  box(); initShareLinks(); initShareLinks();
  expect(q('[data-copy-link]').hidden).toBe(false);
  q('[data-copy-link]').click();
  await vi.waitFor(() => expect(q('[data-copy-status]').textContent).toBe('Copied'));
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith(LINK);
});

it('shows Share only where the browser can share, and shares the link', async () => {
  box(); initShareLinks();
  expect(q('[data-share-button]').hidden).toBe(true);
  const share = vi.fn(async () => {});
  set('share', share);
  box(); initShareLinks();
  q('[data-share-button]').click();
  expect(share).toHaveBeenCalledWith({ title: 'Steamboat Night', url: LINK });
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `npx vitest run --project unit tests/unit/session.test.ts tests/unit/share-link.test.ts`
Expected: FAIL. `/join/abc` is still private, and there's no `share-link` module.

- [ ] **Step 7: Add `/join/` to `classifyPath`, write `share-link.ts`, call it from `main.ts` on `astro:page-load`, then run Step 6's command.** Expected: PASS.

- [ ] **Step 8: Build the pages**

**`/join/[token].astro`** uses `PlainLayout`, like the invitation page.
- A successful `joinByLink` redirects to `/events/{eventId}`.
- Otherwise it renders `openJoinLink(getDb(), token, user)`:

  | Result | Page |
  |---|---|
  | member | Redirect to the event |
  | invalid | Status 404, and an `ErrorPanel`: "This invite link doesn't work" / "Ask the organiser for a new link." |
  | cancelled | `ErrorPanel` "This event was cancelled", same text |
  | full | `ErrorPanel` "This event is full" / "Ask the organiser to make room." |
  | summary | `<h1>{hostName} invited you to {title}</h1>`, the `when · place` lead, then the action below |

- The summary's action:
  - **Signed out:** `<a class="btn" href="/signin?next=/join/{token}">Sign in to join</a>`, with `next` URL-encoded.
  - **Signed in:** a form posting `events.joinByLink` with the hidden token and a **Join** button.
- Any other action error shows "Something went wrong. Try again."

**The event page, organiser only, above Invite by email**
- `<section aria-labelledby="link-heading">` with `<h2 id="link-heading">Invite link</h2>`.
- A `[data-share-link]` box (`data-share-title={event.title}`) holding:
  - `<input readonly aria-labelledby="link-heading" data-link-input value={link}>`, where `link` is `${BETTER_AUTH_URL without a trailing slash}/join/${event.joinToken}`;
  - **Copy link** and **Share…**, both `hidden` until the script shows them;
  - the status line.
- The hint "Anyone with this link can join after signing in."
- A `<details class="confirm">` with the summary "Reset link", the question from the copy table, and a form posting `events.resetLink` with the button "Make a new link".
- A successful reset redirects to `/events/{id}?newlink=1`, which shows the notice "New link made. The old one no longer works."

**Elsewhere**
- The landing's first feature becomes `{ title: 'Invite by email or link', text: "Send invitations to your friends' inboxes, or share one link in your group chat." }`. Update `landing.spec.ts`'s title list.
- The README feature list gains Home, the Events tabs, date ranges, plans, Edit event and invite links.

- [ ] **Step 9: Add the browser test** (`tests/e2e/join-link.spec.ts`)

```ts
test('a friend joins through the shared link after signing in', async ({ browser }) => {
  const host = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const link = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();
  expect(link).toMatch(/\/join\/[0-9a-f]{32}$/);
  await host.getByRole('button', { name: 'Copy link' }).click();
  await expect(host.getByText('Copied')).toBeVisible();
  await expectAccessible(host);

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(link);
  await expect(friend.getByRole('heading', { level: 1, name: 'Aina invited you to Steamboat Night' })).toBeVisible();
  await expectAccessible(friend);
  await friend.getByRole('link', { name: 'Sign in to join' }).click();
  await friend.waitForURL(/\/signin\?next=%2Fjoin%2F/);
  await signIn(friend, uniqueEmail('friend'), 'Fariq');
  await expect(friend).toHaveURL(new URL(link).pathname);
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend).toHaveURL(eventUrl);
  await expect(friend.getByRole('heading', { level: 2, name: 'Members (2)' })).toBeVisible();
});

test('resetting the link turns the old one off', async ({ browser, page }) => {
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  const old = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();
  await host.getByText('Reset link', { exact: true }).click();
  await expect(host.getByText('Make a new link? The old one stops working. People already in stay.')).toBeVisible();
  await host.getByRole('button', { name: 'Make a new link' }).click();
  await expect(host.getByText('New link made. The old one no longer works.')).toBeVisible();
  expect(await host.getByRole('textbox', { name: 'Invite link' }).inputValue()).not.toBe(old);
  expect((await page.goto(old))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: "This invite link doesn't work" })).toBeVisible();
});
```

- [ ] **Step 10: Check migration 0004 against existing rows** (Review Focus 1)

```bash
ADMIN=postgres://kabooom:kabooom@localhost:5432/postgres
URL=postgres://kabooom:kabooom@localhost:5432/kabooom_mig_check
psql "$ADMIN" -c 'drop database if exists kabooom_mig_check' -c 'create database kabooom_mig_check'
DATABASE_URL="$URL" npx drizzle-kit migrate
psql "$URL" -c 'alter table events drop column join_token' \
  -c "insert into \"user\" (id, name, email, email_verified, created_at, updated_at) values ('u1', 'A', 'a@example.com', true, now(), now())" \
  -c "insert into events (id, host_id, title, location, starts_at) values ('e1','u1','x','y',now()), ('e2','u1','x','y',now()), ('e3','u1','x','y',now())"
psql "$URL" -v ON_ERROR_STOP=1 -f drizzle/0004_*.sql
psql "$URL" -Atc 'select count(distinct join_token), count(*), bool_and(not all_day and ends_at is null) from events'
psql "$ADMIN" -c 'drop database kabooom_mig_check'
```

Expected: the 0004 file applies without error, and the check prints `3|3|t`.

- [ ] **Step 11: Run the whole suite**

Run: `npx vitest run && npx astro check && npx playwright test --trace off`
Expected: all PASS.

- [ ] **Step 12: Commit**

```bash
git add -A src drizzle tests README.md
git commit -m "feat: share an invite link that anyone can join after signing in"
```
