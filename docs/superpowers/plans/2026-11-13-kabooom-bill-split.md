# Kabooom Bill Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Friends in an event split a bill. Gemini reads the receipt's total, each person enters their meal, whoever paid approves it, closing shares the rest by meal exactly to the sen, and everyone settles up. This includes the thin slice of events a bill needs: create an event, invite by email, and join.

**Architecture:** As in the foundation, pages are server-rendered Astro and every change is a plain form post to an Astro Action. Every permission and state check lives in rules modules under `src/lib`; each takes the database and the acting user, and stores data in Postgres through Drizzle. New here:
- Pure `money` and `split` modules.
- A `ReceiptReader` interface with Gemini and fake implementations.
- Bill changes made in transactions that lock the bill's row first.

**Tech Stack:** Astro 7, Better Auth, Drizzle ORM + `pg`, Zod 4, Nodemailer, `@google/genai` 3.x, Vitest, Playwright, axe.

**Spec:** `docs/superpowers/specs/2026-11-13-kabooom-bill-split-design.md` (approved). It builds on `docs/superpowers/specs/2026-11-12-kabooom-phase-1-design.md`, cited as "Phase 1 §n". Read both.

**Starting point:** branch `claude/nice-goldberg-0zlo2l` at `ec2ff8d` (the finished foundation, also on `main`). Run `bash scripts/setup-test-db.sh` before any integration or browser test.

## Global Constraints

**Foundation rules still apply**
- Node ≥ 22.23.4; TypeScript strict; no UI or CSS framework; light theme only.
- User text is never rendered as HTML (`set:html` only for `src/lib/icons.ts`).
- Every scripted animation is off with reduced motion.
- Browser tests run at `http://localhost:4329` through `tests/e2e/server.mjs`.
- Never enable Better Auth's cookie cache, and never set `advanced.backgroundTasks`.

**Dependencies:** one new dependency, `@google/genai` `^3.3.0`. Nothing else.

**Money and time**
- Money is whole **sen** (integers) in code and in the database.
- Show it as `RM 1,234.50`. MYR only.
- No floating point anywhere in a share.
- Times are stored in UTC and shown in Malaysia time (`Asia/Kuala_Lumpur`, UTC+8 all year).

**Copy never assumes anyone's pronouns.** Use the name, "they" or "this". The spec was corrected to match: "Jun Hao says they've paid", "Enter for them", "Fariq changed this meal. Check it again."

**Permissions and errors**
- Every rule checks permission on the server.
- Someone who may not see a thing gets 404. `forbidden` errors also become 404 in actions.
- Every change to a bill, its people or its shares is one transaction that first locks the bill's row (`SELECT … FOR UPDATE`), then re-checks state.

**Limits (spec, exact)**

| Limit | Value |
|---|---|
| People per event | 50 |
| Addresses per invite submission | 20 |
| Invitation emails per organiser per rolling 24 h | 100 |
| Bills per event | 50 |
| People not on Kabooom per bill | 10 |
| Bill total | 1 to 9,999,999 sen |
| Meal | 0 sen to the bill's total |
| Bill description | 1–80 characters |
| Guest name | 1–50 characters |
| Send-back note | 0–120 characters |
| "How to pay me" | 0–200 characters |
| Stored photo | at most 1.5 MiB (1,572,864 bytes) |
| Photo shrunk in the browser | longest side 1,600 px, JPEG quality 0.8, then under 1 MiB |

**Gemini**
- Default model `gemini-3.5-flash`. That is Google's current Flash model; no `gemini-3.6-flash` exists.
- 20-second limit, and no retry.

**Practice:** one commit per task, with the message form `type: summary`.

## Review Focus

These are the five cases most likely to bite real people that the tasks' tests wouldn't otherwise cover. Each is pinned by a test in the task named.

1. **A comma used as the decimal point ("12,50")** is refused, with a message asking for a dot. It is never read as RM 1,250. → Task 1, the `parseAmount` table.
2. **A meal entered at the moment the payer closes the bill** never ends up in a closed bill with a stale share. Either the bill closes without it, or it stays open with the meal waiting. → Task 8, `a meal entered while closing never slips into a closed bill`.
3. **A file that is not a photo (an HTML page renamed `.jpg`)** is refused, and stored photos are only ever served as images. → Task 7, `refuses a file that only pretends to be a photo`; Task 10, the photo endpoint's headers.
4. **Someone who joins after a bill has closed** changes nothing: they aren't listed and every share stays the same. → Task 8, `a late joiner changes nothing on a closed bill`.
5. **Gemini reads another currency, or writes the total as "RM 1,234.50".** Another currency counts as unreadable, so the total is typed. "RM 1,234.50" reads correctly. → Task 9, the `parseGeminiAnswer` table.

---

### Task 1: Money and the split arithmetic

**Files:**
- Create: `src/lib/money.ts`, `src/lib/bills/split.ts`
- Test: `tests/unit/money.test.ts`, `tests/unit/split.test.ts`

**Interfaces:**
- Produces from `money.ts`:
  - `parseAmount(input: string): number | null` — whole sen, or `null` when the input isn't a valid amount. No range check; rules check ranges.
  - `formatAmount(sen: number): string`
  - `MAX_TOTAL_SEN = 9_999_999`
- Produces from `split.ts`:
  - `splitByMeal(totalSen: number, people: { key: string; mealSen: number }[]): Map<string, number>`
  - `splitEqually(totalSen: number, keys: string[]): Map<string, number>`
- Both split functions take people in bill order, which decides ties. Both throw an `Error` on an empty list; `splitByMeal` also throws when the meals sum to 0.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/money.test.ts
import { describe, it, expect } from 'vitest';
import { parseAmount, formatAmount } from '../../src/lib/money';

describe('parseAmount', () => {
  it.each([
    ['12', 1200], ['12.5', 1250], ['12.50', 1250], ['RM 12.50', 1250], ['RM12.50', 1250], ['rm 12.50', 1250],
    ['  1,234.50 ', 123450], ['0', 0], ['0.05', 5], ['.5', 50], ['275.50', 27550], ['9,999,999.99', 999999999],
  ])('%j is %i sen', (input, sen) => expect(parseAmount(input)).toBe(sen));
  it.each(['', '  ', '-5', '12.505', '12,50', '1,23', '12a', 'RM', '1 234', '12..5', '1,2345.00', 'Infinity', '1e3', '0x10'])(
    'refuses %j', input => expect(parseAmount(input)).toBeNull());
});

describe('formatAmount', () => {
  it.each([[0, 'RM 0.00'], [5, 'RM 0.05'], [1250, 'RM 12.50'], [123450, 'RM 1,234.50'], [27550, 'RM 275.50'], [-1200, '-RM 12.00']])(
    '%i sen is %j', (sen, text) => expect(formatAmount(sen)).toBe(text));
});
```

```ts
// tests/unit/split.test.ts
import { describe, it, expect } from 'vitest';
import { splitByMeal, splitEqually } from '../../src/lib/bills/split';

const asObject = (shares: Map<string, number>) => Object.fromEntries(shares);
const sum = (shares: Map<string, number>) => [...shares.values()].reduce((a, b) => a + b, 0);

describe('splitByMeal', () => {
  it('reproduces the worked example in the design (§7)', () => {
    const shares = splitByMeal(27550, [
      { key: 'aina', mealSen: 6000 }, { key: 'fariq', mealSen: 5000 }, { key: 'junhao', mealSen: 5000 },
      { key: 'mei', mealSen: 4000 }, { key: 'lim', mealSen: 3000 },
    ]);
    expect(asObject(shares)).toEqual({ aina: 7187, fariq: 5989, junhao: 5989, mei: 4791, lim: 3594 });
  });
  it('shares a discount the same way', () =>
    expect(asObject(splitByMeal(9000, [{ key: 'a', mealSen: 5000 }, { key: 'b', mealSen: 5000 }]))).toEqual({ a: 4500, b: 4500 }));
  it('charges nothing to a meal of zero', () =>
    expect(asObject(splitByMeal(1000, [{ key: 'a', mealSen: 1000 }, { key: 'b', mealSen: 0 }]))).toEqual({ a: 1000, b: 0 }));
  it('gives a spare sen to the larger remainder, then the larger meal, then whoever is listed first', () => {
    expect(asObject(splitByMeal(100, [{ key: 'a', mealSen: 1 }, { key: 'b', mealSen: 2 }]))).toEqual({ a: 33, b: 67 });
    expect(asObject(splitByMeal(100, [{ key: 'a', mealSen: 1 }, { key: 'b', mealSen: 1 }, { key: 'c', mealSen: 1 }]))).toEqual({ a: 34, b: 33, c: 33 });
  });
  it('refuses a bill where every meal is zero, and an empty list', () => {
    expect(() => splitByMeal(1000, [{ key: 'a', mealSen: 0 }])).toThrow();
    expect(() => splitByMeal(1000, [])).toThrow();
  });
  it('always adds up to the total, never goes negative, and never charges a larger meal less', () => {
    let seed = 42;
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let run = 0; run < 2000; run++) {
      const people = Array.from({ length: 1 + random(12) }, (_, i) => ({ key: `p${i}`, mealSen: random(2_000_000) }));
      if (people.every(p => p.mealSen === 0)) people[0].mealSen = 1;
      const total = 1 + random(9_999_999);
      const shares = splitByMeal(total, people);
      expect(sum(shares)).toBe(total);
      for (const p of people) {
        expect(shares.get(p.key)).toBeGreaterThanOrEqual(0);
        for (const q of people) if (p.mealSen > q.mealSen) expect(shares.get(p.key)!).toBeGreaterThanOrEqual(shares.get(q.key)!);
      }
    }
  });
});

describe('splitEqually', () => {
  it('gives the spare sen to whoever is listed first', () =>
    expect(asObject(splitEqually(10000, ['a', 'b', 'c']))).toEqual({ a: 3334, b: 3333, c: 3333 }));
  it('always adds up to the total', () => {
    for (let n = 1; n <= 13; n++) for (const total of [1, 7, 100, 27550, 9_999_999])
      expect(sum(splitEqually(total, Array.from({ length: n }, (_, i) => `p${i}`)))).toBe(total);
  });
  it('refuses an empty list', () => expect(() => splitEqually(100, [])).toThrow());
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/money.test.ts tests/unit/split.test.ts`
Expected: FAIL. The modules do not exist.

- [ ] **Step 3: Implement `parseAmount` and `formatAmount` in `src/lib/money.ts`**

`parseAmount`:
1. Trim the input, and drop a leading `RM` (any case) with an optional space after it.
2. The rest must match `^(\d{1,3}(,\d{3})+|\d+)?(\.\d{1,2})?$` and contain at least one digit.
3. Compute the sen from the digit strings with integer arithmetic.

`formatAmount` groups thousands with commas, always shows two decimals, and puts a minus sign before `RM`.

- [ ] **Step 4: Implement `splitByMeal` and `splitEqually` in `src/lib/bills/split.ts`**

This is the largest-remainder method from spec §7, in integers only. T × m stays at most 10^14, which is exact in a double:

```ts
const M = people.reduce((a, p) => a + p.mealSen, 0);
const parts = people.map((p, index) => {
  const product = totalSen * p.mealSen;
  const remainder = product % M;
  return { key: p.key, meal: p.mealSen, index, share: (product - remainder) / M, remainder };
});
let spare = totalSen - parts.reduce((a, p) => a + p.share, 0);
[...parts]
  .sort((a, b) => b.remainder - a.remainder || b.meal - a.meal || a.index - b.index)
  .forEach(p => { if (spare > 0) { p.share += 1; spare -= 1; } });
```

`splitEqually` is `splitByMeal` with every meal equal to 1.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/money.test.ts tests/unit/split.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money.ts src/lib/bills/split.ts tests/unit/money.test.ts tests/unit/split.test.ts
git commit -m "feat: add money parsing and the exact-to-the-sen bill split"
```

---

### Task 2: Rule errors, ids and Malaysia time

**Files:**
- Create: `src/lib/errors.ts`, `src/lib/ids.ts`, `src/lib/datetime.ts`
- Test: `tests/unit/rule-basics.test.ts`, `tests/unit/datetime.test.ts`

**Interfaces:**
- Produces from `errors.ts`:
  - `type RuleErrorKind = 'validation' | 'not_found' | 'forbidden' | 'limit' | 'conflict'`
  - `class RuleError extends Error { readonly kind: RuleErrorKind; readonly fields: Record<string, string> }`
  - Factories: `validation(fields: Record<string, string>)`, `notFound()`, `forbidden()`, `limitExceeded(message: string)` and `conflict(message: string)`. Each returns a `RuleError`, which the rule throws.
  - A validation error's `message` is its first field message. `notFound()` and `forbidden()` carry the message `Not found`.
- Produces from `ids.ts`:
  - `newId(): string` — 12 base-62 characters.
  - `newInviteToken(): { token: string; hash: string }` — 32 random bytes as base64url, plus its hash.
  - `hashToken(token: string): string` — SHA-256, as hex.
- Produces from `datetime.ts`:
  - `parseMalaysiaDateTime(date: string, time: string): Date | null` — reads `YYYY-MM-DD` and `HH:MM`.
  - `startOfMalaysiaDay(now: Date): Date`
  - `formatEventTime(at: Date): string`
  - `isWithinFiveYears(at: Date, now: Date): boolean`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/datetime.test.ts
import { describe, it, expect } from 'vitest';
import { parseMalaysiaDateTime, startOfMalaysiaDay, formatEventTime, isWithinFiveYears } from '../../src/lib/datetime';

describe('Malaysia time', () => {
  it('reads a date and time in Malaysia as UTC', () =>
    expect(parseMalaysiaDateTime('2026-10-31', '19:00')?.toISOString()).toBe('2026-10-31T11:00:00.000Z'));
  it.each([['2026-02-30', '19:00'], ['2026-10-31', '24:00'], ['31/10/2026', '19:00'], ['', '19:00'], ['2026-10-31', '']])(
    'refuses %j %j', (date, time) => expect(parseMalaysiaDateTime(date, time)).toBeNull());
  it('formats in Malaysia time', () => {
    expect(formatEventTime(new Date('2026-10-31T11:00:00Z'))).toBe('Sat, 31 Oct · 7:00 PM');
    expect(formatEventTime(new Date('2027-01-29T16:00:00Z'))).toBe('Sat, 30 Jan · 12:00 AM');
    expect(formatEventTime(new Date('2027-01-30T04:05:00Z'))).toBe('Sat, 30 Jan · 12:05 PM');
  });
  it('starts the day at midnight in Malaysia', () =>
    expect(startOfMalaysiaDay(new Date('2026-11-13T17:30:00Z')).toISOString()).toBe('2026-11-13T16:00:00.000Z'));
  it('allows five years ahead and no more', () => {
    const now = new Date('2026-11-13T00:00:00Z');
    expect(isWithinFiveYears(new Date('2031-11-12T00:00:00Z'), now)).toBe(true);
    expect(isWithinFiveYears(new Date('2031-11-14T00:00:00Z'), now)).toBe(false);
  });
});
```

```ts
// tests/unit/rule-basics.test.ts
import { describe, it, expect } from 'vitest';
import { RuleError, validation, notFound, conflict, limitExceeded } from '../../src/lib/errors';
import { newId, newInviteToken, hashToken } from '../../src/lib/ids';

describe('rule errors', () => {
  it('carry a kind, and a validation error leads with its first message', () => {
    const e = validation({ total: 'Enter the total, like 275.50.' });
    expect(e).toBeInstanceOf(RuleError);
    expect([e.kind, e.message, e.fields.total]).toEqual(['validation', 'Enter the total, like 275.50.', 'Enter the total, like 275.50.']);
    expect([notFound().kind, conflict('x').kind, limitExceeded('y').message]).toEqual(['not_found', 'conflict', 'y']);
  });
});

describe('ids', () => {
  it('are 12 base-62 characters and do not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, newId));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^[0-9A-Za-z]{12}$/);
  });
  it('invite tokens come with a hash that can be recomputed', () => {
    const { token, hash } = newInviteToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hash);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/rule-basics.test.ts tests/unit/datetime.test.ts`
Expected: FAIL. The modules do not exist.

- [ ] **Step 3: Implement the three modules**

- `newId` uses `crypto.getRandomValues` with rejection sampling, so every one of the 62 characters is equally likely.
- `datetime.ts` uses a fixed +8 h offset for parsing and the day start.
- `formatEventTime` uses `Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kuala_Lumpur', … })` parts to build `Sat, 31 Oct · 7:00 PM`.
- `isWithinFiveYears` adds 5 calendar years to `now`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/rule-basics.test.ts tests/unit/datetime.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/errors.ts src/lib/ids.ts src/lib/datetime.ts tests/unit/rule-basics.test.ts tests/unit/datetime.test.ts
git commit -m "feat: add rule errors, ids and Malaysia time helpers"
```

---

### Task 3: Tables for events and bills

**Files:**
- Modify: `src/lib/db/schema.ts`
- Create: `drizzle/0001_*.sql` (generated), `tests/integration/helpers/people.ts`
- Test: `tests/integration/schema-bills.test.ts`

**Interfaces:**
- Consumes: `newId` (Task 2); `Db`, `user`, `emailLog` (foundation).
- Produces the Drizzle exports below, named exactly so. Column property names are camelCase and database names are snake_case. Every time column is `timestamp(…, { withTimezone: true })`, and every id is `text`.

| Export | Table | Columns |
|---|---|---|
| `events` | `events` | `id` pk; `hostId` not null → `user.id`; `title` not null; `category` not null default `'other'`; `description` not null default `''`; `location` not null; `startsAt` not null; `driveUrl`; `cancelledAt`; `createdAt`/`updatedAt` not null default now. Indexes `host_id`, `starts_at` |
| `participants` | `participants` | `id` pk; `eventId` not null → events cascade; `email` not null; `userId` → `user.id` set null; `role` not null (`host`/`guest`); `answer` not null default `'invited'`; `inviteTokenHash` unique; `sendStatus` not null default `'pending'`; `lastSentAt`; `invitedAt` not null default now; `answeredAt`. Unique `(event_id, email)`; unique `(event_id, user_id) WHERE user_id IS NOT NULL`; indexes `user_id`, `email` |
| `emailLog` | (existing) | add `participantId` → participants, set null |
| `bills` | `bills` | `id` pk; `eventId` not null → events cascade; `payerParticipantId` not null → participants; `createdByParticipantId` not null → participants; `description` not null; `totalSen` integer not null; `splitMode` not null default `'by_meal'`; `status` not null default `'open'`; `closedAt`; `createdAt`/`updatedAt`. Index `event_id` |
| `billPhotos` | `bill_photos` | `billId` pk → bills cascade; `contentType` not null; `data` bytea not null; `sizeBytes` integer not null; `createdAt` |
| `billPeople` | `bill_people` | `id` pk; `billId` not null → bills cascade; `participantId` → participants; `guestName`; `mealSen` integer; `status` not null default `'not_entered'`; `note`; `enteredByParticipantId`; `decidedByParticipantId`; `createdAt`/`updatedAt`. Check `(participant_id IS NULL) <> (guest_name IS NULL)`; unique `(bill_id, participant_id) WHERE participant_id IS NOT NULL`; index `bill_id` |
| `billShares` | `bill_shares` | `billPersonId` pk → bill_people cascade; `billId` not null → bills cascade; `amountSen` integer not null; `paymentStatus` not null; `saysPaidAt`; `paidAt`; `paidByParticipantId`. Index `bill_id` |
| `profiles` | `profiles` | `userId` pk → user cascade; `payDetails` not null default `''`; `updatedAt` |

- The bytea column is a Drizzle `customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })`.
- Produces from `tests/integration/helpers/people.ts`: `addUser(db: Db, name: string): Promise<SessionUser>`. It inserts a verified user with a unique `@example.com` address.

- [ ] **Step 1: Write the failing test**

`tests/integration/schema-bills.test.ts` runs on `createTestDb()` (foundation) and contains:

| Test | Assertion |
|---|---|
| `creates the new tables` | `information_schema.tables` contains `events`, `participants`, `bills`, `bill_photos`, `bill_people`, `bill_shares`, `profiles` |
| `keeps one invitation per address per event` | a second participant with the same `(event_id, email)` rejects with `cause.code` `23505` |
| `lets an account be in an event only once` | two rows with the same `user_id` in one event reject with `23505`; two unattached rows with different emails insert fine |
| `a person on a bill is a member or someone not on Kabooom, never both or neither` | both `participant_id` and `guest_name` null rejects with `23514`; both set rejects with `23514` |
| `lists a member once per bill` | two `bill_people` rows with the same `(bill_id, participant_id)` reject with `23505` |
| `stores photo bytes exactly` | a `Buffer` of bytes 0–255 reads back equal |
| `removes everything under a bill or an event with it` | deleting the event removes its bills, bill_people, bill_shares and bill_photos |

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run --project integration tests/integration/schema-bills.test.ts`
Expected: FAIL. The tables do not exist.

- [ ] **Step 3: Add the tables to `src/lib/db/schema.ts`, and generate the migration**

Run: `DATABASE_URL=postgres://kabooom:kabooom@localhost:5432/postgres npm run db:generate`
Expected: one new file `drizzle/0001_*.sql` creating seven tables and adding `email_log.participant_id`.

- [ ] **Step 4: Write `addUser` in `tests/integration/helpers/people.ts`, and run the test**

Run: `npx vitest run --project integration tests/integration/schema-bills.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/schema.ts drizzle tests/integration
git commit -m "feat: add tables for events, invitations, bills and profiles"
```

---

### Task 4: Event rules

**Files:**
- Create: `src/lib/events.ts`
- Modify: `tests/integration/helpers/people.ts`
- Test: `tests/integration/events.test.ts`

**Interfaces:**
- Consumes: Task 2 (errors, `newId`, the datetime helpers); Task 3 (tables, `addUser`).
- Produces from `events.ts`:

```ts
export const eventInputSchema; // zod object { title, date, time, place }, with the messages below
export interface EventInput { title: string; date: string; time: string; place: string }
export interface EventTile { id: string; title: string; startsAt: Date; place: string; memberCount: number; isOrganiser: boolean }
export interface EventLists { invitations: EventTile[]; upcoming: EventTile[]; past: EventTile[]; olderPastHidden: boolean }
export interface EventMember { participantId: string; userId: string; name: string; isOrganiser: boolean }
export interface PendingInvite { participantId: string; email: string; sendStatus: 'pending' | 'sent' | 'failed'; canRetry: boolean }
export interface EventView {
  id: string; title: string; startsAt: Date; place: string; organiserName: string;
  you: { participantId: string; isOrganiser: boolean; joined: boolean };
  members: EventMember[];   // [] unless you have joined; bill order
  waitingCount: number;     // invited, not joined; 0 unless you have joined
  invites: PendingInvite[]; // organiser only: guests not yet joined; otherwise []
}
export interface MemberContext { eventId: string; participantId: string; isOrganiser: boolean }
export function createEvent(db: Db, actor: SessionUser, input: EventInput, now?: Date): Promise<{ id: string }>;
export function getEventForUser(db: Db, actor: SessionUser, eventId: string, now?: Date): Promise<EventView>;
export function listEventsForUser(db: Db, actor: SessionUser, now?: Date): Promise<EventLists>;
export function joinEvent(db: Db, actor: SessionUser, eventId: string): Promise<void>;
export function requireMember(db: Db, actor: SessionUser, eventId: string): Promise<MemberContext>; // not_found unless joined
export function listMembers(db: Db, eventId: string): Promise<EventMember[]>;                       // joined, bill order
```

- **Bill order** (spec §7): the organiser first, then the others by `invited_at`, then by `id`.
- **Joined** means `answer = 'going'`, with an account attached.
- **`canRetry`** is true when `sendStatus` is `failed`, or `pending` with `lastSentAt` (or `invitedAt`) more than 2 minutes before `now`.

**Validation messages**

| Field | Message |
|---|---|
| Title empty | `Give the event a name.` |
| Title over 80 characters | `Keep it to 80 characters or fewer.` |
| Place empty | `Say where it is.` |
| Place over 120 characters | `Keep it to 120 characters or fewer.` |
| Date or time invalid | `Pick a date and time.` |
| More than 5 years ahead | `That's more than five years away.` |

- Produces in `people.ts`: `eventWithMembers(db: Db, organiser: SessionUser, members: SessionUser[]): Promise<{ eventId: string; pid: (u: SessionUser) => string }>`.
  - It creates the event with `createEvent`, then inserts each member as a joined guest.
  - Members get an explicit `invitedAt` one second apart, in the order given, so the bill order in tests is fixed.
  - `pid` returns a user's participant id.

- [ ] **Step 1: Write the failing tests**

Write `tests/integration/events.test.ts` with these tests. Use `now = new Date('2026-11-13T04:00:00Z')`, which is noon in Malaysia.

| Test | Assertions |
|---|---|
| `creating an event makes its organiser a joined member` | the event's `startsAt` is `2026-12-05T11:00:00.000Z` for `2026-12-05` and `19:00`; the organiser's row has `role 'host'`, `answer 'going'` and `userId` set |
| `refuses bad details with the spec's messages` | `it.each` over the six messages above, each rejecting with `{ kind: 'validation', message }` |
| `allows a date in the past` | `2026-01-10 19:00` creates fine |
| `an outsider gets not_found, and an invited person sees only the basics` | outsider → `{ kind: 'not_found' }`; an attached, unanswered guest → `you.joined false`, `members []`, `invites []`, `waitingCount 0` |
| `members see each other in bill order; only the organiser sees invitations` | members are listed organiser first, then by invitation time; for a member `invites` is `[]`; for the organiser it lists an unjoined guest's email and `sendStatus` |
| `lists invitations, upcoming and past events around Malaysian midnight` | an unanswered invite later today → `invitations`; a joined event earlier today → `upcoming`; a joined event yesterday 23:30 Malaysia time → `past`; past is newest first; 31 past events → 30 shown and `olderPastHidden` true |
| `joining marks the person as going` | after `joinEvent`, `answer 'going'` and `answeredAt` set; a second join changes nothing; an outsider gets `not_found` |
| `requireMember lets in only people who have joined` | joined → `{ eventId, participantId, isOrganiser }`; invited but not joined → `not_found` |

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project integration tests/integration/events.test.ts`
Expected: FAIL. `events.ts` does not exist.

- [ ] **Step 3: Implement `src/lib/events.ts` and `eventWithMembers`**

`createEvent` inserts the event and the organiser's participant row in one transaction. The time comes from `parseMalaysiaDateTime`, and the "Today" boundary from `startOfMalaysiaDay(now)`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project integration tests/integration/events.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/events.ts tests/integration
git commit -m "feat: add event rules for creating, listing and joining"
```

---

### Task 5: Invitations

**Files:**
- Create: `src/lib/invites.ts`
- Modify: `src/lib/mail/templates.ts`, `src/lib/auth/index.ts`
- Test: `tests/integration/invites.test.ts`, `tests/unit/mail.test.ts`

**Interfaces:**
- Consumes: Task 2; Task 3; Task 4 (`MemberContext`); `Mailer`, `recordEmail`, `escapeHtml`, `createAuth` (foundation).
- Produces from `invites.ts`:

```ts
export const MAX_PEOPLE = 50, MAX_ADDRESSES = 20, INVITES_PER_DAY = 100, RETRY_AFTER_MS = 120_000;
export type InviteResult = 'invited' | 'already_invited' | 'already_member' | 'invalid' | 'limit';
export interface InviteDeps { db: Db; mailer: Mailer; baseUrl: string }
export function splitAddresses(text: string): string[]; // split on commas, spaces and new lines; trimmed, lower-cased, de-duplicated, order kept
export function inviteByEmail(deps: InviteDeps, actor: SessionUser, eventId: string, text: string, now?: Date): Promise<{ email: string; result: InviteResult }[]>;
export function retryInvite(deps: InviteDeps, actor: SessionUser, eventId: string, participantId: string, now?: Date): Promise<void>;
export type OpenInviteResult =
  | { kind: 'invalid' } | { kind: 'cancelled' } | { kind: 'used' } | { kind: 'ok'; eventId: string }
  | { kind: 'summary'; title: string; startsAt: Date; place: string; hostName: string };
export function openInvite(db: Db, token: string, actor: SessionUser | null): Promise<OpenInviteResult>;
export function linkInvitesForUser(db: Db, userId: string): Promise<void>;
```

- Produces from `templates.ts`: `inviteEmail(input: { hostName: string; title: string; startsAt: Date; place: string; link: string }): EmailContent`. The subject is `${hostName} invited you to ${title}`. The text reads exactly:

```
{hostName} invited you to {title} on Kabooom.

{formatEventTime(startsAt)} · {place}

View invitation: {link}

If you weren't expecting this, you can ignore this email.
```

  The HTML part says the same with a "View invitation" button. Everything inserted into it goes through `escapeHtml`. The category is left out, because the slice doesn't show categories.

- Rules follow Phase 1 §7.2, with these specifics:

| Rule | Behaviour |
|---|---|
| Who may invite or retry | The organiser only. A joined member gets `forbidden`; anyone else gets `not_found` |
| Too many addresses | More than 20 addresses is `validation({ addresses: 'Invite up to 20 people at a time.' })` |
| Sending | Emails go three at a time. Each attempt writes `email_log` (`kind 'invite'`, `sentBy` the organiser, `participantId`) and sets `sendStatus` and `lastSentAt` |
| Daily limit | Counts every `invite` row by the organiser in the last 24 hours |
| `openInvite` ends in `ok` | The actor's row gets `answer 'going'` and `answeredAt` if it was `invited`. This is the spec's join-by-link rule |
| Attaching | A conditional update `WHERE user_id IS NULL` |
| `retryInvite` | Only when `canRetry` holds (Task 4); otherwise `conflict('That invitation was sent. Ask them to check their spam folder.')`. It issues a new token, so the old link stops working |

- `createAuth` gains `databaseHooks.session.create.after`. It calls `linkInvitesForUser(db, session.userId)` inside a `try`, and logs and swallows any error, so linking never blocks a sign-in.

- [ ] **Step 1: Write the failing tests**

`tests/unit/mail.test.ts`, a new `describe('inviteEmail')`:

```ts
const email = inviteEmail({ hostName: 'Aina', title: 'Steamboat <Night>', startsAt: new Date('2026-10-31T11:00:00Z'), place: 'Haidilao SS15', link: 'http://localhost:4329/invite/abc' });
expect(email.subject).toBe('Aina invited you to Steamboat <Night>');
expect(email.text).toContain('Sat, 31 Oct · 7:00 PM · Haidilao SS15');
expect(email.text).toContain('View invitation: http://localhost:4329/invite/abc');
expect(email.html).toContain('Steamboat &lt;Night&gt;');
expect(email.html).not.toContain('<Night>');
expect(email.html).toMatch(/href="http:\/\/localhost:4329\/invite\/abc"/);
```

`tests/integration/invites.test.ts` uses `createTestAuth()` (foundation) for its database, capture mailer and sign-in. `baseUrl` is `http://localhost:4329`.

| Test | Assertions |
|---|---|
| `splits a pasted list of addresses` | `'A@x.com, b@x.com\n c@x.com  a@x.com'` → `['a@x.com', 'b@x.com', 'c@x.com']` |
| `reports an outcome for each address` | one submission of a new address, the same address again, the organiser's own address and `not-an-email` → `invited`, `already_invited`, `already_member`, `invalid`; one email captured, whose `/invite/<token>` hashes to the stored hash |
| `refuses more than 20 addresses at once` | 21 addresses → `{ kind: 'validation', message: 'Invite up to 20 people at a time.' }` |
| `stops at 50 people and at 100 emails a day` | with 49 people, inviting two gives `invited` then `limit`; with 100 `invite` log rows in 24 h, the next gives `limit` |
| `attaches an existing account at once and still emails it` | the row has the account's `userId` and `answer 'invited'`, and one email is captured |
| `only the organiser invites` | a member → `forbidden`; an outsider → `not_found` |
| `a failed email can be retried with a new link` | with a mailer failing once: `sendStatus 'failed'` and an `email_log` row `failed`; `retryInvite` → `sent` and a different token hash; retrying a just-sent invite → `conflict` |
| `opening a link` | `it.each` over the Phase 1 §7.2 table: unknown token → `invalid`; signed out → `summary` with `hostName` and `title`; signed in → `ok`, attached and `going`; someone else's used link → `used`; already in through another row → that row is deleted and `ok`; cancelled event → `cancelled` |
| `two people opening one link at once` | `Promise.all` of two `openInvite` calls by different users → one `ok` and one `used` |
| `signing in links invitations sent to that address` | invite `new@example.com`, then sign in by code as `new@example.com` → the row has the new user's id, `answer 'invited'` |

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/mail.test.ts; npx vitest run --project integration tests/integration/invites.test.ts`
Expected: FAIL. `inviteEmail` and `invites.ts` do not exist.

- [ ] **Step 3: Implement `inviteEmail`, `src/lib/invites.ts`, and the session hook**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/mail.test.ts && npx vitest run --project integration`
Expected: PASS, including the foundation's sign-in tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/invites.ts src/lib/mail/templates.ts src/lib/auth/index.ts tests
git commit -m "feat: invite friends by email and link invitations on sign-in"
```

---

### Task 6: Event screens

**Files:**
- Create:
  - `src/actions/errors.ts`, `src/actions/account.ts`, `src/actions/events.ts`
  - `src/components/EventTile.astro`
  - `src/pages/events/new.astro`, `src/pages/events/[id]/index.astro`, `src/pages/invite/[token].astro`
  - `tests/e2e/events.spec.ts`
- Modify:
  - `src/actions/index.ts`: `account.updateName` moves to `account.ts` unchanged.
  - `src/lib/icons.ts`, `src/scripts/icon-motion.ts`, `src/lib/nav.ts`, `src/lib/session.ts`
  - `src/pages/index.astro`, `src/styles/pages.css`
  - `tests/e2e/helpers.ts`, and the tests listed in Step 1.

**Interfaces:**
- Consumes: Tasks 4–5; foundation layouts, `Field`, `Icon` and `data-lift`; the morph markup (`data-morph-key`, `data-morph-dest`, `data-morph-title`).
- Produces from `src/actions/errors.ts`:
  - `actorOf(context: ActionAPIContext): SessionUser` — throws `ActionError UNAUTHORIZED` when signed out.
  - `runRule<T>(work: () => Promise<T>): Promise<T>` — maps a `RuleError` to an `ActionError`:

| `RuleError` kind | `ActionError` code |
|---|---|
| `validation` | `BAD_REQUEST`, with the same message |
| `not_found`, `forbidden` | `NOT_FOUND` |
| `limit` | `TOO_MANY_REQUESTS` |
| `conflict` | `CONFLICT` |

  Any other error is rethrown.
- Produces the actions:

| Action | Input | Result |
|---|---|---|
| `events.create` | `eventInputSchema` | `{ id }` |
| `events.invite` | `{ eventId, addresses }` | the outcome list |
| `events.retryInvite` | `{ eventId, participantId }` | — |
| `events.join` | `{ eventId }` | — |

  All are `accept: 'form'`. `baseUrl` is `requireEnv('BETTER_AUTH_URL')`.
- Produces in `tests/e2e/helpers.ts`:
  - `inviteLinkFor(email: string): Promise<string>` — the path `/invite/<token>` from the newest captured invitation to that address, polling up to 5 seconds.
  - `seedMember(eventId: string, name: string): Promise<{ userId: string; email: string }>` — SQL on `kabooom_e2e`: a verified user, plus a joined guest row.
- Nav: `NAV_ITEMS` becomes Events (`/`, `calendar`), **New event** (`/events/new`, `plus`, key `new`) and Account. `type Section` gains `'new'`.
- `sectionForPath`:

| Path | Section |
|---|---|
| `/`, and `/events/<anything except new>…` | `events` |
| `/events/new` | `new` |
| `/account…` | `account` |
| anything else | `null` |

- `classifyPath('/invite/<token>')` is `public`.
- Icon `plus` is `<path d="M12 5v14M5 12h14"/>`. Its motion: duration 500, `select: 'path'`, origin `12px 12px`, keyframes `none` → `rotate(90deg) scale(1.1)` at 0.5 → `none`.

**Screens** (copy exact where quoted)

| Screen | What it shows |
|---|---|
| Your events (`/`, signed in) | Three groups, each heading shown only when it has events: **Invitations**, **Upcoming**, **Past**. A sentence under Past when `olderPastHidden` is set. Under Invitations, each event has a **Join** form posting `events.join`. Each tile is `EventTile`: a link with `data-lift` and `data-morph-key="event-<id>"`, holding the title (`data-morph-title`), `formatEventTime · place`, and `N people`. When all three groups are empty: `No events yet.` and a **Create your first event** button |
| New event (`/events/new`) | `Field`s labelled Title, Date (`type="date"`), Time (`type="time"`) and Place, and a **Create event** button. On success it redirects to the event page; errors show beside each field and keep what was typed |
| Event page (`/events/[id]`) | A header with `data-morph-dest="event-<id>"`, the title (`data-morph-title`), and `formatEventTime · place`. Not joined: only that and a **Join** button. Joined: **Members (N)** with names, and "and N more invited" when `waitingCount > 0`. Organiser: an **Invite by email** textarea (label `Email addresses`) and **Send invitations**. The response shows `3 invited · 1 already invited · 1 not a valid email` (only the non-zero parts, in the order invited, already invited, already in this event, not a valid email, over the limit). Below that, the pending invitations, each email with `Sent`, `Sending` or `Not sent`, and a **Retry** button when `canRetry`. Outsiders get the 404 page. Task 10 adds the bills section |
| Invite page (`/invite/[token]`) | `summary`: `{hostName} invited you to {title}`, then `formatEventTime · place` and a **Sign in to respond** link to `/signin?next=/invite/<token>`. `ok`: redirect to the event page. `invalid`, `used`, `cancelled`: an `ErrorPanel` (foundation) with headings `This invitation link doesn't work`, `This invitation was already used` and `This event was cancelled`; the text `Ask the organiser to send you a new invitation.`; and a **Back to Kabooom** link |

- [ ] **Step 1: Update the existing tests and write the failing ones**

Update these existing tests:
- `tests/unit/nav.test.ts`: three items, and the `sectionForPath` table above.
- `tests/unit/icon-motion.test.ts`: the covered icons are `['calendar', 'person', 'plus']`.
- `tests/unit/session.test.ts`: add `['/invite/abc', 'public']`.
- `tests/components/rail.test.ts`: `data-icon` appears 3 times.
- `tests/e2e/shell.spec.ts`: `toHaveLength(3)`.

Then write `tests/e2e/events.spec.ts`:

```ts
import { test, expect, type Browser } from '@playwright/test';
import { signIn, uniqueEmail, inviteLinkFor, expectAccessible } from './helpers';

async function organiserWithEvent(browser: Browser, title = 'Steamboat Night') {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'New event' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Date').fill('2027-01-30');
  await page.getByLabel('Time').fill('19:00');
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  return { context, page, url: page.url() };
}

test('an organiser creates an event and finds it under Upcoming', async ({ browser }) => {
  const { page } = await organiserWithEvent(browser);
  await expect(page.getByText('Sat, 30 Jan · 7:00 PM · Haidilao SS15')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Upcoming' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
});

test('a friend joins through the emailed link', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const friend = uniqueEmail('friend');
  await host.getByLabel('Email addresses').fill(`${friend}, not-an-email`);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByText('1 invited · 1 not a valid email')).toBeVisible();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(await inviteLinkFor(friend));
  await expect(guest.getByText('Aina invited you to Steamboat Night')).toBeVisible();
  await expectAccessible(guest);
  await guest.getByRole('link', { name: 'Sign in to respond' }).click();
  await signIn(guest, friend, 'Fariq');
  await expect(guest).toHaveURL(url);
  await expect(guest.getByText('Fariq')).toBeVisible();
  await expect(guest.getByLabel('Email addresses')).toHaveCount(0);
});

test('someone with an account sees the invitation at home and joins with Join', async ({ browser }) => {
  const friend = uniqueEmail('member');
  const other = await (await browser.newContext()).newPage();
  await signIn(other, friend, 'Mei');
  const { page: host } = await organiserWithEvent(browser);
  await host.getByLabel('Email addresses').fill(friend);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await other.goto('/');
  await expect(other.getByRole('heading', { level: 2, name: 'Invitations' })).toBeVisible();
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(other.getByRole('heading', { level: 2, name: /Members/ })).toBeVisible();
});

test('a broken link and an outsider both get a clear page', async ({ browser, page }) => {
  const { url } = await organiserWithEvent(browser);
  await page.goto('/invite/not-a-real-token');
  await expect(page.getByRole('heading', { level: 1, name: "This invitation link doesn't work" })).toBeVisible();
  await signIn(page, uniqueEmail('outsider'), 'Sam');
  expect((await page.goto(url))?.status()).toBe(404);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit --project components; npx playwright test tests/e2e/events.spec.ts tests/e2e/shell.spec.ts --project desktop`
Expected: FAIL. The nav has two items, and the event pages do not exist.

- [ ] **Step 3: Implement the nav changes, actions, components and pages**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit --project components && npx playwright test`
Expected: PASS in both viewports, including every foundation browser test.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat: add event pages, invitations and joining"
```

---

### Task 7: Bill rules for open bills

**Files:**
- Create: `src/lib/receipts/photo.ts`, `src/lib/bills/access.ts`, `src/lib/bills/write.ts`, `src/lib/bills/read.ts`
- Modify: `tests/integration/helpers/people.ts`
- Test: `tests/integration/bills.test.ts`, `tests/unit/photo.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4 (`parseAmount`, `formatAmount`, `MAX_TOTAL_SEN`, the errors, `newId`, the tables, `requireMember`, `listMembers`).
- Produces from `photo.ts`:
  - `MAX_PHOTO_BYTES = 1_572_864`
  - `sniffImageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null`, by magic bytes: JPEG `FF D8 FF`; PNG `89 50 4E 47 0D 0A 1A 0A`; WebP `RIFF` + 4 bytes + `WEBP`.
- Produces from `access.ts`: `withBillLock<T>(db: Db, actor: SessionUser, billId: string, work: (tx: Db, bill: BillContext) => Promise<T>): Promise<T>`.
  - It opens a transaction, runs `SELECT … FROM bills WHERE id = $1 FOR UPDATE`, and then checks that the actor has joined the bill's event (else `not_found`).
  - `BillContext` is `{ billId; eventId; status; splitMode; totalSen; payerParticipantId; actorParticipantId; actorIsOrganiser; canManage }`, where `canManage` = payer or organiser.
- Produces from `write.ts`:

```ts
export const MAX_BILLS = 50, MAX_GUESTS = 10;
export interface BillInput { description: string; total: string; splitMode: 'by_meal' | 'equal'; payerParticipantId?: string; photo?: Uint8Array | null }
export function addBill(db: Db, actor: SessionUser, eventId: string, input: BillInput): Promise<{ id: string }>;
export function updateBill(db: Db, actor: SessionUser, billId: string, changes: Partial<BillInput> & { removePhoto?: boolean }): Promise<void>;
export function deleteBill(db: Db, actor: SessionUser, billId: string): Promise<{ eventId: string }>;
export function enterMeal(db: Db, actor: SessionUser, billId: string, meal: string): Promise<void>;
export function clearMeal(db: Db, actor: SessionUser, billId: string): Promise<void>;
export function enterMealFor(db: Db, actor: SessionUser, billId: string, participantId: string, meal: string): Promise<void>;
export function addGuest(db: Db, actor: SessionUser, billId: string, name: string, meal: string): Promise<void>;
export function approveMeal(db: Db, actor: SessionUser, billId: string, personKey: string, expectedMealSen: number): Promise<void>;
export function sendBack(db: Db, actor: SessionUser, billId: string, personKey: string, expectedMealSen: number, note: string): Promise<void>;
export function markNotOnBill(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void>;
export function putBack(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void>;
```

- **Person keys** are `member:<participantId>` and `guest:<billPeopleId>`.
- **`putBack`** turns `not_on_bill` back into `not_entered` for members and into `approved` for guests.
- **`clearMeal`** deletes the actor's row.
- **`addBill`** sets the payer to the actor. Only the organiser may name another joined member as payer; anyone else doing so gets `forbidden`.
- **Photos:** wrong type or over the size limit is `validation({ photo: "That photo can't be used. Try another." })`. The stored `contentType` is the sniffed one.

**Messages**

| Case | Message |
|---|---|
| Description empty | `Say what the bill was for.` |
| Description over 80 characters | `Keep it to 80 characters or fewer.` |
| Total invalid | `Enter the total, like 275.50.` |
| Total too large | `That's more than RM 99,999.99.` |
| Meal invalid | `Enter an amount, like 12.50.` |
| Meal over the total | `That's more than the whole bill.` |
| Guest name empty | `Enter their name.` |
| Guest name over 50 characters | `Keep it to 50 characters or fewer.` |
| Note over 120 characters | `Keep the note to 120 characters or fewer.` |
| Total edited below a meal | `{name}'s meal ({formatAmount}) is more than that. Send it back first.` |
| Approving a changed meal | `conflict('{name} changed this meal. Check it again.')` |
| Bill closed | `conflict('This bill is closed.')` |
| Entering a meal on an equal split | `conflict('This bill is split equally.')` |
| 50 bills | `limitExceeded('An event can have 50 bills at most.')` |
| 10 guests | `limitExceeded('A bill can have 10 people not on Kabooom at most.')` |

- Produces from `read.ts`:

```ts
export type PersonStatus = 'not_entered' | 'waiting' | 'approved' | 'sent_back' | 'not_on_bill';
export interface BillPersonView {
  key: string; name: string; isGuest: boolean; isYou: boolean; isPayer: boolean;
  status: PersonStatus; mealSen: number | null; note: string | null;
  share: { amountSen: number; paymentStatus: 'owed' | 'says_paid' | 'paid' } | null; // Task 8 fills; null while open
}
export interface BillView {
  id: string; eventId: string; eventTitle: string; description: string; totalSen: number;
  splitMode: 'by_meal' | 'equal'; status: 'open' | 'closed'; hasPhoto: boolean;
  payer: { participantId: string; name: string; isYou: boolean; payDetails: string }; // payDetails '' until Task 8
  people: BillPersonView[]; you: BillPersonView | null;
  approvedSen: number; waitingSen: number; poolLeftSen: number; // poolLeft = total − approved
  canManage: boolean; canReopen: boolean;                       // canReopen false until Task 8
  closeBlocker: null | 'people_left' | 'nothing_entered' | 'nobody_on_bill'; peopleLeft: number;
  members: { participantId: string; name: string }[];          // for the payer picker
}
export function getBillForUser(db: Db, actor: SessionUser, billId: string): Promise<BillView>;
export function getBillPhoto(db: Db, actor: SessionUser, billId: string): Promise<{ contentType: string; data: Buffer } | null>;
```

- **People** on an open bill are every joined member plus the guests, in bill order: the organiser, then the rest by `invited_at`, then guests by `created_at`. A member without a row is `not_entered`.
- **`closeBlocker`**:
  - **By meal:** `people_left` while anyone is neither `approved` nor `not_on_bill`; otherwise `nothing_entered` when approved meals sum to 0.
  - **Equally:** `nobody_on_bill` when everyone is `not_on_bill`.
- Produces in `people.ts`: `billFor(db: Db, payer: SessionUser, eventId: string, overrides?: Partial<BillInput>): Promise<string>`. Its defaults are description `Haidilao SS15`, total `275.50`, `by_meal`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/photo.test.ts`: `sniffImageType` recognises JPEG, PNG and WebP headers, and returns `null` for `<!doctype html>`, an empty array and a GIF header.

`tests/integration/bills.test.ts` uses one test database. Create users with `addUser` (Aina the organiser, Fariq, Jun Hao and Mei as members, and Sam as an outsider), and the event with `eventWithMembers`.

| Test | Assertions |
|---|---|
| `a member adds a bill they paid` | Fariq's bill: payer Fariq, `open`, `by_meal`, total 27550 |
| `the organiser can name the payer; others cannot` | Aina names Fariq → payer Fariq; Fariq naming Mei → `forbidden` |
| `outsiders and invited-but-not-joined people get not_found` | for `addBill`, `getBillForUser` and `enterMeal` |
| `checks the bill's details` | the messages table, rows 1–4 |
| `keeps a real photo and refuses a file that only pretends to be one` | a JPEG header plus bytes is stored as `image/jpeg`; `<!doctype html>…` bytes → the photo message; 1,572,865 bytes → the photo message |
| `stops at 50 bills` | `limit` |
| `a member's meal waits; the payer's and the organiser's are approved at once` | statuses `waiting`, `approved`, `approved` |
| `changing an approved meal sends it back to waiting, and clearing it empties it` | `waiting`, then `not_entered` with `mealSen null` |
| `refuses a meal larger than the bill, and meals on an equal split` | the messages |
| `approving a meal that changed meanwhile is refused` | `approveMeal(…, expected 5000)` after the meal became 5500 → `conflict('Fariq changed this meal. Check it again.')` |
| `only the payer or the organiser approves, sends back, enters for others and adds guests` | Mei → `forbidden` for each |
| `sending back keeps a note` | `sent_back` and the note; a 121-character note → the message |
| `people not on Kabooom are approved, and there are at most 10` | the guest's status is `approved`; the 11th → `limit` |
| `anyone can be marked not on the bill and put back, the payer included` | the statuses round-trip |
| `the total can't drop below a meal` | lowering it to RM 49.99 below Fariq's RM 50.00 → `Fariq's meal (RM 50.00) is more than that. Send it back first.` |
| `changing the payer or the split keeps every entry` | the statuses are unchanged |
| `deleting an open bill removes it and its photo` | the rows are gone; deleting a closed bill → `conflict` (close it through SQL for this test) |
| `the view lists people in bill order with the pool from the design` | entering the worked example's meals (Aina 60, Fariq 50, Jun Hao 50, Mei 40, guest Uncle Lim 30): order Aina, Fariq, Jun Hao, Mei, Uncle Lim; `approvedSen 23000`; `poolLeftSen 4550`; `closeBlocker null` |
| `the view says what blocks closing` | `people_left` with `peopleLeft 2`; `nothing_entered` when every meal is 0; `nobody_on_bill` on an equal split with everyone marked off |

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/photo.test.ts; npx vitest run --project integration tests/integration/bills.test.ts`
Expected: FAIL. The modules do not exist.

- [ ] **Step 3: Implement `photo.ts`, `access.ts`, `write.ts`, `read.ts` and `billFor`**

Every function in `write.ts` goes through `withBillLock`, except `addBill`, which takes `requireMember` and counts the event's bills inside its own transaction.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/photo.test.ts && npx vitest run --project integration`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib tests
git commit -m "feat: add bills with meals, approvals and people not on Kabooom"
```

---

### Task 8: Closing, settling up and "How to pay me"

**Files:**
- Create: `src/lib/bills/settle.ts`, `src/lib/profiles.ts`
- Modify: `src/lib/bills/read.ts`
- Test: `tests/integration/settle.test.ts`

**Interfaces:**
- Consumes: Task 1 (`splitByMeal`, `splitEqually`); Task 7 (`withBillLock`, the person keys, `BillView`).
- Produces from `settle.ts`:

```ts
export function closeBill(db: Db, actor: SessionUser, billId: string): Promise<void>;
export function reopenBill(db: Db, actor: SessionUser, billId: string): Promise<void>;
export function markIPaid(db: Db, actor: SessionUser, billId: string): Promise<void>;
export function confirmPaid(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void>; // says_paid → paid
export function markPaid(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void>;    // owed → paid
export function notYet(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void>;      // says_paid → owed
```

- **Closing:** after re-checking `closeBlocker`, create rows for members with none (equal split, status `approved`). Then compute the shares in bill order, insert `bill_shares` (the payer's own share is `paid`, every other share `owed`), and set `closed` and `closedAt`.

**Closing is refused when**

| Situation | Refusal |
|---|---|
| People left | `conflict('{n} people still need approving or marking as not on this bill.')`, or `'1 person still needs …'` |
| Every meal is 0 | `conflict('Nobody has entered a meal yet. Switch to split equally?')` |
| Nobody on an equal split | `conflict('Nobody is on this bill.')` |

- **Reopening:** allowed only when no share other than the payer's is `says_paid` or `paid`; otherwise `conflict('Someone has already paid, so this bill can't be reopened.')`. It deletes the shares.
- **Settle transitions** (spec §6.7):
  - `markIPaid` is for the person who owes, on their own `owed` share.
  - The other three are for the payer or the organiser.
  - A guest's share can only be marked paid by them.
  - A wrong state → `conflict`; the wrong person → `forbidden`.
- Produces from `profiles.ts`:
  - `PAY_DETAILS_MAX = 200`
  - `getPayDetails(db: Db, userId: string): Promise<string>` — `''` when unset.
  - `setPayDetails(db: Db, actor: SessionUser, text: string): Promise<void>` — trims; over 200 → `validation({ payDetails: 'Keep it to 200 characters or fewer.' })`.
- `read.ts` now fills `share`, `payer.payDetails` and `canReopen`.
- Closed bills list exactly the people who have shares. Those are frozen: later joiners don't appear.
- `read.ts` adds:

```ts
export type BillPosition =
  | { kind: 'enter_meal' } | { kind: 'waiting' } | { kind: 'sent_back'; note: string | null }
  | { kind: 'payer_open'; waiting: number; ready: boolean } | { kind: 'waiting_for_close'; payerName: string }
  | { kind: 'not_on_bill' } | { kind: 'owe'; amountSen: number; payerName: string }
  | { kind: 'says_paid'; payerName: string } | { kind: 'paid' } | { kind: 'payer_closed'; unpaid: number };
export interface BillSummary { id: string; description: string; totalSen: number; payerName: string; splitMode: 'by_meal' | 'equal'; status: 'open' | 'closed'; position: BillPosition }
export function listBillsForEvent(db: Db, actor: SessionUser, eventId: string): Promise<{ bills: BillSummary[]; youOweSen: number; owedToYouSen: number }>;
```

- Bills are listed newest first.
- `youOweSen` sums your `owed` and `says_paid` shares on closed bills that someone else paid. `owedToYouSen` sums the others' `owed` and `says_paid` shares on bills you paid.

- [ ] **Step 1: Write the failing tests**

`tests/integration/settle.test.ts`, with the Task 7 setup:

| Test | Assertions |
|---|---|
| `closing the design's example gives its shares exactly` | Aina 7187 (`paid`), Fariq 5989, Jun Hao 5989, Mei 4791, Uncle Lim 3594 (all `owed`); `status 'closed'` |
| `closing is refused until everyone is accounted for` | the three refusals, word for word |
| `an equal split gives the spare sen to whoever is listed first` | RM 100.00 among Aina, Fariq and Jun Hao (Mei marked off) → 3334, 3333, 3333 |
| `a payer who didn't eat has no share and is owed by everyone` | Aina marked off: no share for Aina; the shares sum to the total |
| `a bill reopens only before anyone has paid` | reopen → `open` and no shares; after `markIPaid`, reopening → the refusal |
| `settling up moves through owed, says paid and paid` | Fariq `markIPaid` → `says_paid`; Aina `notYet` → `owed`; again, and `confirmPaid` → `paid`; Aina `markPaid` on Mei → `paid`; Mei `markIPaid` on a paid share → `conflict`; Mei `confirmPaid` → `forbidden` |
| `the organiser can step in on someone else's bill` | on Fariq's bill, Aina closes it and confirms a payment |
| `a meal entered while closing never slips into a closed bill` | `Promise.all([closeBill(…), enterMeal(member, …)])` on a bill otherwise ready to close. Afterwards the bill is either closed with no share for the late meal (and the entry was refused) or open with the meal `waiting`. Never closed with that meal un-shared |
| `a late joiner changes nothing on a closed bill` | after close, a new member joins; the view's people and every share are unchanged |
| `the event list says where you stand on each bill, and totals what you owe` | for Fariq across four bills (open and waiting, open and sent back, closed and owed, closed and paid): positions `waiting`, `sent_back`, `owe 5989`, `paid`; `youOweSen 5989`. For Aina: `payer_open`, `owedToYouSen` the sum of the unpaid shares |
| `how to pay me is saved, limited and shown to people who owe` | the set and get round-trip; 201 characters → the message; `getBillForUser(…).payer.payDetails` is the text |

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project integration tests/integration/settle.test.ts`
Expected: FAIL. `settle.ts` and `profiles.ts` do not exist.

- [ ] **Step 3: Implement `settle.ts`, `profiles.ts` and the `read.ts` additions**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project integration`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib tests
git commit -m "feat: close bills, share the rest by meal and settle up"
```

---

### Task 9: Reading receipts

**Files:**
- Create:
  - `src/lib/receipts/reader.ts`, `src/lib/receipts/gemini.ts`, `src/lib/receipts/fake.ts`
  - `src/pages/api/receipts/scan.ts`
  - `tests/fixtures/receipt.jpg`
- Modify: `package.json` (add `@google/genai@^3.3.0`), `.env.example`
- Test: `tests/unit/receipts.test.ts`, `tests/integration/gemini-live.test.ts`

**Interfaces:**
- Consumes: Task 1 (`parseAmount`, `formatAmount`); Task 7 (`sniffImageType`, `MAX_PHOTO_BYTES`); Task 4 (`requireMember`); `env` (foundation).
- Produces from `reader.ts`:

```ts
export interface ReceiptReading { totalSen: number; merchant: string | null }
export interface ReceiptReader { read(photo: { bytes: Uint8Array; contentType: string }): Promise<ReceiptReading | null> }
export function selectReceiptReader(vars: Record<string, string | undefined>): ReceiptReader | null;
export function getReceiptReader(): ReceiptReader | null; // lazy singleton from the environment
```

- **`selectReceiptReader`**, in order:
  1. `GEMINI_API_KEY` set → the Gemini reader, with `GEMINI_MODEL` or the default.
  2. `RECEIPT_FAKE_TOTAL` set together with `VERCEL` → throw `RECEIPT_FAKE_TOTAL is not allowed on Vercel`.
  3. `RECEIPT_FAKE_TOTAL` set → the fake reader.
  4. Otherwise `null`.
- Produces from `gemini.ts`:

```ts
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
export const READ_TIMEOUT_MS = 20_000;
export type GenerateFn = (request: { model: string; contents: unknown; config: { responseMimeType: string; responseJsonSchema: unknown; abortSignal: AbortSignal } }) => Promise<{ text: string | undefined }>;
export function createGeminiReader(opts: { apiKey: string; model?: string; timeoutMs?: number; generate?: GenerateFn }): ReceiptReader;
export function parseGeminiAnswer(text: string | undefined): ReceiptReading | null;
```

- **The default `generate`** calls `new GoogleGenAI({ apiKey }).models.generateContent(request)`.
- **The request's `contents`** is one user turn: an `inlineData` part (`mimeType`, base64 `data`), then the instruction text:
  > Read this receipt. Return the final amount payable (after service charge, SST and any rounding adjustment) as "total", exactly as printed, the currency as "currency" (MYR or RM for Malaysian ringgit), and the shop's name as "merchant".
- **The schema** is an object with string `total`, `currency` and `merchant`; `required: ['total']`.
- **`abortSignal`** is `AbortSignal.timeout(timeoutMs)`.
- **Any thrown error** (including the SDK's `ApiError` 429) or an unparseable answer → `null`. Never retry.
- **`parseGeminiAnswer`:**
  - JSON `total` through `parseAmount`; it must be 1 to 9,999,999 sen.
  - `currency` is absent, empty, `MYR` or `RM` (any case); anything else → `null`.
  - `merchant` is trimmed and cut to 80 characters; empty → `null`.
- Produces from `fake.ts`: `createFakeReader(total: string): ReceiptReader`, which always reads `{ totalSen: parseAmount(total), merchant: 'Test Restaurant' }`.
- **`POST /api/receipts/scan`** takes multipart `eventId` and `photo`. The caller must be signed in (middleware) and joined (`requireMember`; else 404).

| Case | Response |
|---|---|
| No reader configured | 503 `{ "unavailable": true }` |
| Photo missing, over `MAX_PHOTO_BYTES`, or not sniffed as an image | 400 `{ "error": "photo" }` |
| Reading `null` | 200 `{ "unreadable": true }` |
| Reading succeeds | 200 `{ "total": "275.50", "merchant": "Test Restaurant" }`, with `total` = `formatAmount` without `RM ` and commas |

- `tests/fixtures/receipt.jpg`: a white 600 × 900 JPEG under 200 KB in a monospace font, with these lines:
  - `HAIDILAO SS15`
  - `Subang Jaya`
  - `Subtotal 230.00`
  - `Service Charge 23.00`
  - `SST 22.50`
  - `TOTAL RM 275.50`

  Generate it once with Pillow and commit the image (not the script).

- [ ] **Step 1: Write the failing tests**

`tests/unit/receipts.test.ts`:

```ts
it.each([
  ['{"total":"275.50","currency":"MYR","merchant":"Haidilao SS15"}', { totalSen: 27550, merchant: 'Haidilao SS15' }],
  ['{"total":"RM 1,234.50","currency":"RM"}', { totalSen: 123450, merchant: null }],
  ['{"total":"275.50","merchant":"   "}', { totalSen: 27550, merchant: null }],
  ['{"total":"48.00","currency":"SGD"}', null],
  ['{"total":"0"}', null], ['{"total":"12,50"}', null], ['{}', null], ['not json', null], [undefined, null],
])('parseGeminiAnswer(%j)', (text, reading) => expect(parseGeminiAnswer(text as string | undefined)).toEqual(reading));
```

| Test | Assertions |
|---|---|
| `cuts a long shop name to 80 characters` | — |
| `sends the photo and asks for JSON` | a `generate` spy sees `model 'gemini-3.5-flash'`, an `inlineData` part with the base64 of the bytes and `mimeType 'image/jpeg'`, `responseMimeType 'application/json'`, a `responseJsonSchema` requiring `total`, and an `AbortSignal` |
| `uses GEMINI_MODEL when set` | — |
| `a refusal from Google, or no answer in time, reads as nothing` | `generate` rejecting with `Object.assign(new Error('quota'), { status: 429 })` → `null`; `generate` never resolving with `timeoutMs: 50` → `null` |
| `chooses the reader from settings` | the four cases in `selectReceiptReader`'s order |

`tests/integration/gemini-live.test.ts`: `describe.skipIf(!process.env.GEMINI_API_KEY)`. The test reads `tests/fixtures/receipt.jpg` with `createGeminiReader({ apiKey })` and expects `totalSen` 27550.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/receipts.test.ts`
Expected: FAIL. The modules do not exist.

- [ ] **Step 3: Install the SDK and implement the readers and the scan endpoint**

Run `npm install @google/genai@^3.3.0`. Add `GEMINI_API_KEY`, `GEMINI_MODEL` and `RECEIPT_FAKE_TOTAL` to `.env.example`, each with a one-line comment; `RECEIPT_FAKE_TOTAL` is for this computer only and is never set on Vercel.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/receipts.test.ts && npx vitest run --project integration tests/integration/gemini-live.test.ts`
Expected: the unit tests PASS; the live test is skipped without a key.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .env.example src tests
git commit -m "feat: read receipt totals with Gemini, with a fake for tests"
```

---

### Task 10: Bill screens: adding a bill and the open bill

**Files:**
- Create:
  - `src/actions/bills.ts`
  - `src/scripts/receipt.ts`
  - `src/pages/events/[id]/bills/new.astro`, `src/pages/events/[id]/bills/[billId]/index.astro`, `src/pages/events/[id]/bills/[billId]/edit.astro`, `src/pages/events/[id]/bills/[billId]/photo.ts`
  - `tests/e2e/bills.spec.ts`
- Modify:
  - `src/actions/index.ts`, `src/scripts/main.ts` (call `initReceiptForm()` on every page load)
  - `src/pages/events/[id]/index.astro` (the bills section), `src/styles/pages.css`
  - `astro.config.mjs` (add `security.actionBodySizeLimit: 2 * 1024 * 1024`, because Astro's default is 1 MB)
  - `tests/e2e/server.mjs` (set `RECEIPT_FAKE_TOTAL: '275.50'`), `tests/e2e/helpers.ts`

**Interfaces:**
- Consumes:
  - Task 6: `runRule`, `actorOf`, and the event page.
  - Task 7: `BillView`, `getBillForUser`, `getBillPhoto`, and the write rules.
  - Task 8: `listBillsForEvent` (positions and totals), and the settle rules used by `bills.act`.
  - Task 9: `getReceiptReader`, to decide whether to render `data-scan-url`, and `/api/receipts/scan`.
- Produces the actions, all `accept: 'form'`:
  - **`bills.add`** takes `{ eventId, description, total, splitMode, payerParticipantId?, photo? }`, where `photo` is `z.instanceof(File)` and optional; an empty file counts as none. It returns `{ eventId, billId }`.
  - **`bills.edit`** is the same with `{ billId, removePhoto? }`.
  - **`bills.act`** is a `z.discriminatedUnion('op', …)` over the variants below. Each also carries `billId`, and returns `{ eventId, billId, deleted?: true }`.

| `op` | Extra fields |
|---|---|
| `delete`, `clearMeal`, `close`, `reopen`, `iPaid` | — |
| `enterMeal` | `meal` |
| `enterMealFor` | `participantId`, `meal` |
| `addGuest` | `name`, `meal` |
| `approve` | `personKey`, `expected` (sen) |
| `sendBack` | `personKey`, `expected` (sen), `note` |
| `notOnBill`, `putBack`, `gotIt`, `markPaid`, `notYet` | `personKey` |

  An action result of `PAYLOAD_TOO_LARGE` shows the photo message.
- Produces from `src/scripts/receipt.ts`: `initReceiptForm(root?: ParentNode): void`, wired to `form[data-receipt]` with `data-scan-url` and `data-event-id`.
  1. When a photo is chosen, it shrinks the photo: `createImageBitmap`, a canvas, longest side 1,600 px, JPEG 0.8, stepping quality down by 0.1 to stay under 1 MiB.
  2. It puts the result back into the file input through `DataTransfer`.
  3. When `data-scan-url` is present, it posts `eventId` and `photo` to it, and fills **Total** and **What it was** from the answer.

| Moment | Status line (`role="status"`) |
|---|---|
| While reading | `Reading the receipt…` |
| Read | `Read RM 275.50 at Test Restaurant. Check it before saving.` |
| Unreadable, or any failure | `Couldn't read this receipt — type the total.` |
| Decoding the photo fails | `That photo can't be used. Try another.` (and the input is cleared) |

**Screens** (copy exact where quoted; layout as in the spec §9 sketches)

| Screen | What it shows |
|---|---|
| Add a bill (`/events/[id]/bills/new`) | `form[data-receipt]` with `enctype="multipart/form-data"`. A **Receipt photo** file input (`accept="image/*"`), with the line `Receipt photos are read by Google Gemini.` when a reader is configured (`data-scan-url="/api/receipts/scan"`). `Field`s **What it was** and **Total** (`inputmode="decimal"`). **Paid by** (a select of members, organiser only). **Split** radios `By what each person ate` (checked) and `Equally`. **Save bill** |
| Bill page, open (`/events/[id]/bills/[billId]`) | The header `description`, `formatAmount(total)`, `Paid by {name|you} · Split by what each person ate|Split equally · Open`, a **Receipt photo** link when `hasPhoto`, and **Edit**/**Delete** for managers. **By meal:** one paragraph each, reading `Left in the pool RM 45.50` (or `RM 4.50 over the bill`) and `Waiting for approval RM 50.00`. People are a `<table>` with one row per person: name, meal or `—`, a status label (`Not entered`, `Waiting`, `Approved`, `Sent back`, `Not on this bill`, plus `· not on Kabooom` for guests) |
| Your own row | A meal form above the table (`Your meal`, **Save**, and **Clear** when entered) |
| Manager controls | Inside the person's row: **Approve** and **Send back** (with an optional `Note`) on waiting rows; on rows not entered, an input labelled `Meal` and **Enter for them**; **Not on this bill** / **Put back**. Below the table, an always-visible **Add someone not on Kabooom** form: `Name`, `Their meal` and **Add** |
| Closing | **Close bill**, disabled while `closeBlocker` is set, with the matching hint: `{n} people still need approving or marking as not on this bill.`, `Nobody has entered a meal yet. Switch to split equally?` or `Nobody is on this bill.` |
| Errors | Any action error appears in one `role="alert"` notice at the top. Delete asks `Delete this bill?` through a confirm step: a second button revealed by the first |
| Edit (`…/edit`) | The same form as adding, filled in, plus **Remove photo** |
| Photo (`…/photo.ts`) | `GET` → `getBillPhoto`, with headers `Content-Type` (stored), `Cache-Control: private, max-age=3600` and `X-Content-Type-Options: nosniff`; 404 when missing or not allowed |
| Event page, bills section | Shown only to members, above Members. **Bills** with **+ Add a bill**; each bill a link row: `{description} · {total} · paid by {name}`, plus `· equally` for equal splits, and a status line from `position` (spec §6.9: `Enter your meal`, `Waiting for approval`, `Sent back: {note}`, `{n} meals waiting for you` / `Ready to close`, `Waiting for {payer} to close`, `Not on this bill`, `You owe {payer} {amount}`, `Waiting for {payer} to confirm`, `Paid`, `{n} still to pay`). Under it, `You owe {amount} · Owed to you {amount}` |

- [ ] **Step 1: Write the failing tests**

`tests/e2e/helpers.ts` gains two helpers:
- `newEventAsOrganiser(page: Page, organiserName = 'Aina'): Promise<string>` signs in a unique address as `organiserName` and creates `Steamboat Night` on `2027-01-30` at `19:00` at `Haidilao SS15` through the New event page. It returns the event's URL.
- `joinedFriend(browser: Browser, organiser: Page, eventUrl: string, name: string): Promise<Page>` invites a unique address from the organiser's event page, then opens that invitation's link (`inviteLinkFor`) in a new context. It signs in there as `name` and returns the friend's page, now on the event.

`tests/e2e/bills.spec.ts`:

```ts
test('adds a bill from a receipt photo, read by the (fake) reader', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await expect(page.getByText('Receipt photos are read by Google Gemini.')).toBeVisible();
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await expect(page.getByLabel('Total')).toHaveValue('275.50');
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await expect(page.getByText('Paid by you · Split by what each person ate · Open')).toBeVisible();
  const photo = await page.request.get(page.url() + '/photo');
  expect(photo.headers()['content-type']).toBe('image/jpeg');
  expect(photo.headers()['x-content-type-options']).toBe('nosniff');
  await expectAccessible(page);
  await page.goto(eventUrl);
  await expect(page.getByText('Haidilao SS15 · RM 275.50 · paid by Aina')).toBeVisible();
});
```

| Test | Assertions |
|---|---|
| `a file that isn't a photo is refused` | an HTML file saved as `.jpg` → `That photo can't be used. Try another.` |
| `meals wait for approval, and changes or a send-back are clear to both sides` | the organiser and a friend from `joinedFriend`. Friend enters `50.00` → `Waiting`; organiser approves → `Approved`, pool `Left in the pool RM 225.50`; friend changes to `55.00` → `Waiting` again; organiser sends back with `you also had the drink` → the friend's event page shows `Sent back: you also had the drink` |
| `the payer adds someone not on Kabooom and marks a member off` | organiser adds `Uncle Lim` `30.00` (`Approved · not on Kabooom`); `seedMember` adds Mei, and **Not on this bill** shows her row as `Not on this bill` |
| `close is held back until everyone is accounted for` | the button is disabled with `1 person still needs approving or marking as not on this bill.` |
| `outsiders get 404 for a bill and its photo` | — |

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx playwright test tests/e2e/bills.spec.ts --project desktop`
Expected: FAIL. There is no **Add a bill** link.

- [ ] **Step 3: Implement the actions, the script, the pages and the config changes**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project unit --project components && npx playwright test`
Expected: PASS in both viewports.

- [ ] **Step 5: Commit**

```bash
git add astro.config.mjs src tests
git commit -m "feat: add bills from a receipt photo and manage meals"
```

---

### Task 11: Closed bills, settling up and "How to pay me" screens

**Files:**
- Modify:
  - `src/pages/events/[id]/bills/[billId]/index.astro` (the closed state)
  - `src/pages/account.astro`, `src/actions/account.ts` (`account.setPayDetails`)
  - `src/styles/pages.css`
- Test: `tests/e2e/settle.spec.ts`

**Interfaces:**
- Consumes: Tasks 8 and 10 (`settle` rules, `BillView.share`, `payer.payDetails`, `canReopen`, the `bills.act` ops `close`, `reopen`, `iPaid`, `gotIt`, `markPaid` and `notYet`).
- Produces: `account.setPayDetails` (`{ payDetails }`). On the Account page, a **How to pay me** `Field` with the hint `Shown to people who owe you, for example a DuitNow number.`, and **Save**. `Saved.` appears in the existing status line.

**Closed bill page** (copy exact)

| Viewer | What they see |
|---|---|
| A person who owes | `Your share {amount}`. By meal only: `(meal {meal} + {share − meal} of the rest)`. Then `How to pay {payer}: {payDetails}` when set, and **I've paid** while `owed`; `Waiting for {payer} to confirm` when `says_paid`; `Paid` when `paid` |
| The payer or the organiser | Each share with its status: `Unpaid` (**Mark paid**), `{name} says they've paid` (**Got it** / **Not yet**) or `Paid`. Also **Reopen bill** when `canReopen` |
| Everyone | `Everyone:` and a list with one item per person, reading `{name} {amount}` (for example `Aina RM 71.87`), in bill order |

- [ ] **Step 1: Write the failing test**

`tests/e2e/settle.spec.ts`:

```ts
test('the design example, from receipt to paid', async ({ browser }) => {
  // Aina organises and pays; Fariq joins by link; Jun Hao and Mei are seeded members; Uncle Lim isn't on Kabooom.
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await aina.goto('/account');
  await aina.getByLabel('How to pay me').fill('DuitNow 012-345 6789');
  await aina.getByRole('button', { name: 'Save' }).last().click();
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');   // invite by email + open link + sign in (Task 6 helpers)
  const eventId = new URL(eventUrl).pathname.split('/')[2];
  await seedMember(eventId, 'Jun Hao');
  await seedMember(eventId, 'Mei');

  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill('Haidilao SS15');
  await aina.getByLabel('Total').fill('275.50');
  await aina.getByRole('button', { name: 'Save bill' }).click();
  const billUrl = aina.url();
  await aina.getByLabel('Your meal').fill('60.00');
  await aina.getByRole('button', { name: 'Save' }).first().click();
  await fariq.goto(billUrl);
  await fariq.getByLabel('Your meal').fill('50.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  await aina.reload();
  await aina.getByRole('row', { name: /Fariq/ }).getByRole('button', { name: 'Approve' }).click();
  for (const [name, meal] of [['Jun Hao', '50.00'], ['Mei', '40.00']]) {
    const row = aina.getByRole('row', { name: new RegExp(name) });
    await row.getByLabel('Meal').fill(meal);
    await row.getByRole('button', { name: 'Enter for them' }).click();
  }
  await aina.getByLabel('Name').fill('Uncle Lim');
  await aina.getByLabel('Their meal').fill('30.00');
  await aina.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(aina.getByText('Left in the pool RM 45.50')).toBeVisible();
  await aina.getByRole('button', { name: 'Close bill' }).click();

  for (const share of ['Aina RM 71.87', 'Fariq RM 59.89', 'Jun Hao RM 59.89', 'Mei RM 47.91', 'Uncle Lim RM 35.94'])
    await expect(aina.getByText(share)).toBeVisible();

  await fariq.goto(billUrl);
  await expect(fariq.getByText('Your share RM 59.89')).toBeVisible();
  await expect(fariq.getByText('(meal RM 50.00 + RM 9.89 of the rest)')).toBeVisible();
  await expect(fariq.getByText('How to pay Aina: DuitNow 012-345 6789')).toBeVisible();
  await fariq.getByRole('button', { name: "I've paid" }).click();
  await expect(fariq.getByText('Waiting for Aina to confirm')).toBeVisible();
  await aina.reload();
  await expect(aina.getByText("Fariq says they've paid")).toBeVisible();
  await aina.getByRole('button', { name: 'Got it' }).click();
  await fariq.reload();
  await expect(fariq.getByText('Paid', { exact: true })).toBeVisible();
  await expectAccessible(fariq);
});
```

| Test | Assertions |
|---|---|
| `split equally gives the spare sen to whoever is listed first` | RM 100.00 between the organiser and two seeded members → `RM 33.34`, `RM 33.33`, `RM 33.33` |
| `a closed bill can be reopened until someone pays` | **Reopen bill** shows before payment and is gone after a **Mark paid** |
| `the event page shows what you owe` | `You owe Aina RM 59.89` on the bill row, and `You owe RM 59.89 · Owed to you RM 0.00` |

`newEventAsOrganiser` and `joinedFriend` come from Task 10's helpers.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx playwright test tests/e2e/settle.spec.ts --project desktop`
Expected: FAIL. There is no **How to pay me** field, and no closed view.

- [ ] **Step 3: Implement the closed view and the Account field**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx playwright test`
Expected: PASS in both viewports.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat: show shares, settle up and how to pay"
```

---

### Task 12: Setup guide and the whole suite

**Files:**
- Modify: `README.md`, `tests/unit/deploy.test.ts`
- Test: the whole suite

**Interfaces:**
- Consumes: everything above.
- Produces the README changes:
  - Under "Put it online", a new step **Receipt reading (Gemini)**: in Google AI Studio, **Get API key** → create a key → add it to Vercel as `GEMINI_API_KEY`.
  - In the variables table, rows for `GEMINI_API_KEY` and `GEMINI_MODEL`.
  - Under "Good to know": receipts go to Google, and the free tier may use them to improve Google's products. If every scan says "Couldn't read this receipt", the key's free tier may not include `gemini-3.5-flash`; set `GEMINI_MODEL` to `gemini-3.5-flash-lite`.
  - Under the local run section: `RECEIPT_FAKE_TOTAL=275.50` makes every scan read RM 275.50 without Google.
  - The "What this is" section now names events, invitations and the bill split.

- [ ] **Step 1: Extend `tests/unit/deploy.test.ts`**

Add `GEMINI_API_KEY`, `GEMINI_MODEL` and `RECEIPT_FAKE_TOTAL` to `names`, and add `it('the README tells the owner how to get a Gemini key', () => expect(readme).toContain('Google AI Studio'))`.

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run --project unit tests/unit/deploy.test.ts`
Expected: FAIL. The README doesn't mention Gemini yet.

- [ ] **Step 3: Update `README.md`**

- [ ] **Step 4: Run the whole suite**

Run: `bash scripts/setup-test-db.sh && npm run check && npm test && npm run test:e2e`
Expected:
- `astro check` reports 0 errors.
- Every unit, component and integration test passes; the live Gemini test is skipped without a key.
- Every browser test passes in `desktop` and `phone`.

- [ ] **Step 5: Commit**

```bash
git add README.md tests/unit/deploy.test.ts
git commit -m "docs: explain receipt reading setup"
```
