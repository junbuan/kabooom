# Activity, one-Save Account, Events with History, and a footer: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** add an Activity page (a live To do you can act on, plus a log of what you and your friends did), make Account read-only with a single-Save Edit profile page, give Events its current events and a separate History page, fix the QR picture that won't refresh, and add a footer.

**Architecture:**
- A new `activity` table holds one row per person who should see a line ("fan-out"). Each rule writes its rows inside its own transaction through `recordActivity`.
- The page reads rows with `listActivity` and words them from the viewer's side with the pure `activity-copy.ts`.
- To do is worked out live by `listTodo` from how things stand.
- Buttons on Activity post the existing actions to `/activity`, which redirects back to itself.

**Tech Stack:** Astro 7 (server output, Actions, ClientRouter), Postgres through Drizzle 0.45, Zod 4, Vitest (unit, components, integration), Playwright with axe.

**Spec:** `docs/superpowers/specs/2026-11-15-kabooom-activity-account-history-design.md`, cited as "§n".

## Global Constraints

- **Copy:**
  - Never assumes pronouns: lines use names and "you".
  - Exact strings are in §6.5–§6.7.
  - Money is written by `formatAmount` ("RM 59.89"), and times in Malaysian time (UTC+8).
- **No JavaScript needed:** every action is a form post to an Astro Action, and everything works without JavaScript.
- **Accessibility:** every new or changed page passes `expectAccessible` at desktop and phone sizes.
- **Migrations:** `drizzle/0007_*.sql` (`npm run db:generate` with `DATABASE_URL=postgres://kabooom:kabooom@localhost:5432/postgres`) only adds things. The live build runs migrations.
- **Test database:** Postgres stops between shell commands, so every command that touches the database starts with `bash scripts/setup-test-db.sh >/dev/null 2>&1;` in the same command.
- **Shipping:** ship each part when green: `npx vitest run`, `npx astro check` and `npx playwright test --trace off`. Push the commit to `claude/nice-goldberg-0zlo2l` and `main`, then confirm kabooom.vercel.app serves it (`get_deployment` on the domain).
- **Commits:** messages end with the Co-Authored-By and Claude-Session lines this session uses.

## Review Focus

1. **A line reaching the wrong person:** someone only invited, or an outsider, must never get a member's activity, only "X invited you". Covered in Task 5 by `it("keeps an invited person's log to the invitation")`.
2. **A refused or rolled-back action leaving a line:** e.g. a stale Approve, or a second "I've paid". Covered in Task 6 by `it('writes nothing for an action that is refused')`.
3. **Someone who is actor, subject and organiser at once getting one line, not three:** covered in Task 6 by `it('gives one line to someone who is actor, subject and organiser')`.
4. **Deleting an event or a bill:** an event's lines go with it; a bill's lines stay, with no bill link. Covered in Task 4 by `it('removes an event's lines with it, and keeps a deleted bill's')`.
5. **A button on a stale Activity page,** like "Got it" after someone else already confirmed: it must show the reason and keep you on Activity. Covered in Task 9 by the test "a stale button on Activity is explained".

---

## Part 1: Footer, QR picture, Events and History (§6.1, §6.2, §6.4)

### Task 1: Footer and a QR picture that refreshes

**Files:**
- Create: `src/components/Footer.astro`, `tests/fixtures/qr.png` (any small valid PNG, e.g. 8×8)
- Modify: `src/layouts/AppLayout.astro`, `src/layouts/PlainLayout.astro`, `src/styles/pages.css`, `src/lib/profiles.ts`, `src/lib/bills/read.ts`, `src/components/PaymentDetails.astro`, `src/pages/account.astro`
- Test: `tests/e2e/landing.spec.ts`, `tests/e2e/shell.spec.ts`, `tests/e2e/settle.spec.ts`, `tests/integration/pay-qr.test.ts`

**Interfaces:**
- Produces:
  - `getPayQrVersion(db, userId): Promise<number | null>`: the profile's `updatedAt` in ms when a QR is stored, otherwise null. It replaces `hasPayQr`.
  - `BillView.payer.qrVersion: number | null` replaces `hasPayQr`.
  - The picture's address is `${path}?v=${qrVersion}` on both pages.

- [ ] **Step 1: Write the failing tests**
  - **landing.spec and shell.spec:** `await expect(page.getByText('Made with love by Jun', { exact: true })).toBeVisible()`, on the landing page and on Home.
  - **pay-qr.test:**
    - `expect((await getBillForUser(t.db, fariq, billId)).payer.qrVersion).toBeNull()` before a QR exists.
    - After `setPayQr` it is a number, and it changes after a second `setPayQr` (pass a later `now` or wait 5 ms).
  - **settle.spec**, test "a replaced payment QR code shows at once":
    1. Upload `tests/fixtures/receipt.jpg` in How to pay me, Save, and read the `src` of the image named "Your payment QR code".
    2. Upload `tests/fixtures/qr.png`, Save. The `src` must differ.
    3. `page.request.get(src)` answers `content-type` `image/png`.

- [ ] **Step 2: Run them.** Expected: FAIL. There's no footer, `qrVersion` is undefined, and the `src` is unchanged.

- [ ] **Step 3: Implement**
  - Add the footer to both layouts, after `<main>`. On phones, give it bottom room so the floating nav never covers it.
  - Add `getPayQrVersion` and remove `hasPayQr` (switch its callers).
  - Add `payer.qrVersion` to the bill view.
  - PaymentDetails shows the QR when `qrVersion !== null`, with `src`/`href` `${here}/pay-qr?v=${qrVersion}`.
  - Account uses `/account/pay-qr?v=${version}`.

- [ ] **Step 4: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/pay-qr.test.ts`. Then run `npx playwright test tests/e2e/landing.spec.ts tests/e2e/shell.spec.ts tests/e2e/settle.spec.ts --trace off`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: footer, and a payment QR picture that updates at once`

### Task 2: Events lists what's coming up; History gets its own page

**Files:**
- Create: `src/pages/events/history.astro`
- Modify: `src/pages/events/index.astro`, `src/styles/pages.css`
- Test: `tests/e2e/events.spec.ts`

**Interfaces:** consumes `listEventsForUser(db, actor).upcoming / past / olderPastHidden`, `getEventRecap`, `EventTile`, `RecapCard` (all unchanged).

- [ ] **Step 1: Write the failing tests** in events.spec. Replace "History shows the most recent past event in more detail" with:
  - **"Events shows what's coming up, and History is a page of its own":**
    1. Create a future event "Steamboat Night" and two past events, as the old test does.
    2. Open Events. Expect the region "Coming up" to have a link `/Steamboat Night/`.
    3. Expect no "Most recent" region on Events.
    4. Click the link "History". Expect the URL `/events/history` and an h1 "History".
    5. Expect the region "Most recent" to have `/Bubble tea run/` and the region "Earlier" to have `/Karaoke/`.
    6. Run `expectAccessible`.
    7. Click "‹ Events". Expect the URL `/events`.
  - Keep the "click anywhere on the card" check on the History page.

- [ ] **Step 2: Run** `npx playwright test tests/e2e/events.spec.ts --trace off`. Expected: FAIL (no Coming up, no History page).

- [ ] **Step 3: Build the pages (§6.4)**
  - **`/events`:**
    - Header: "Events", plus **New event** (`btn`) and **History** (`btn secondary`).
    - The deleted notice stays.
    - Section "Coming up" uses Home's list markup. When empty: "Nothing coming up."
  - **`/events/history`:**
    - "‹ Events" back link (`class="back-link"`), then the h1 "History".
    - Today's Most recent / Earlier / 30-event note moves here unchanged. When empty: "No past events yet."

- [ ] **Step 4: Run step 2's command.** Expected: PASS.

- [ ] **Step 5: Commit** `feat: Events shows what's coming up; History is its own page`, then do the ship step.

## Part 2: Account (§6.3)

### Task 3: Read-only Account and a single-Save Edit profile page

**Files:**
- Create: `src/pages/account/edit.astro`
- Modify: `src/pages/account.astro` (now read-only), `src/actions/account.ts` (adds `saveProfile`; removes `setPayDetails` and `setReminders`; keeps `updateName` for the welcome page), `src/lib/profiles.ts`, `src/styles/pages.css`
- Test: `tests/integration/profiles.test.ts` (new), `tests/e2e/account.spec.ts`, `tests/e2e/settle.spec.ts`, `tests/e2e/reminders.spec.ts`

**Interfaces:**
- Produces in `profiles.ts`:
  - `getProfile(db, userId): Promise<{ payDetails: string; qrVersion: number | null; autoReminders: boolean }>`
  - `saveProfile(db, actor, changes: { payDetails: string; qr: Uint8Array | 'keep' | 'remove'; autoReminders: boolean }, now = new Date()): Promise<void>`. It makes one upsert that bumps `updatedAt`. It refuses a note over 200 characters and a picture that isn't a real image of 1.5 MiB or less, with the same messages as today.
- Action `account.saveProfile` takes `{ name, payDetails?, payQr?: File, removePayQr?: boolean, autoReminders?: boolean }`.
  - Its input check runs `displayNameSchema` on the name, the 200-character note limit, and today's QR sniffing.
  - It saves the name through `getAuth().api.updateUser`, then calls `saveProfile`.

- [ ] **Step 1: Write the failing tests**
  - **profiles.test:**
    - `saveProfile(...{ payDetails: '  DuitNow 012  ', qr: <jpeg bytes>, autoReminders: false })` gives `getProfile` `{ payDetails: 'DuitNow 012', qrVersion: <number>, autoReminders: false }`.
    - Then `qr: 'keep'` keeps the version's picture, and `qr: 'remove'` gives `qrVersion: null`.
    - A 201-character note is refused with `fields.payDetails` 'Keep it to 200 characters or fewer.', and nothing changes.
  - **account.spec:**
    - `/account` shows "Display name", "Aina", "How to pay me", "Not added yet", "Automatic reminders" and "On", with no textbox (`getByRole('textbox')` count 0).
    - **Edit profile** opens `/account/edit` with all the fields and exactly one Save button.
    - Saving a new name returns to `/account`, with status "Saved." and the new name shown.
    - An empty name stays on the edit page with "Enter a name." and the typed value kept.
    - **Cancel** returns to `/account` with nothing changed.
    - After the session has ended, a post goes to `/signin?next=%2Faccount%2Fedit`.
    - `expectAccessible` on both pages.
  - **settle.spec and reminders.spec:** go through `/account/edit` and its single Save.
    - The reminders test expects "Off" on `/account` after unticking and saving, then "On" again.
    - The QR removal test ticks "Remove QR code" on the edit page.

- [ ] **Step 2: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/profiles.test.ts`. Then run `npx playwright test tests/e2e/account.spec.ts tests/e2e/settle.spec.ts tests/e2e/reminders.spec.ts --trace off`. Expected: FAIL.

- [ ] **Step 3: Implement as the Interfaces say, with the pages in §6.3**
  - The edit form is `multipart/form-data`.
  - Error handling follows today's account page: `CONTENT_TOO_LARGE` means the picture, and input errors go beside their fields.

- [ ] **Step 4: Run step 2's commands.** Expected: PASS.

- [ ] **Step 5: Commit** `feat: read-only Account with one Save on Edit profile`, then do the ship step.

## Part 3: Recording activity (§6.6)

### Task 4: The activity table, recordActivity and listActivity

**Files:**
- Create: `src/lib/activity.ts`, `drizzle/0007_*.sql` (generated)
- Modify: `src/lib/db/schema.ts`
- Test: `tests/integration/activity.test.ts` (new)

**Interfaces:**
- **Table `activity` (§6.6):**
  - `id` bigserial primary key.
  - `userId` → user, cascade. `eventId` → events, nullable, cascade. `billId` → bills, nullable, set null. `actorUserId` → user, nullable, set null.
  - `kind` text, `details` jsonb default `{}`, `createdAt`.
  - Index `(userId, id)`.
- **`ActivityKind`:** the union of the 27 kinds in §6.6, spelled exactly as there.
- **`ActivityDetails`:** one flat interface with optional fields, which Tasks 5–7 use as named here:
  - `actorName`, `eventTitle`, `billDescription`, `subjectUserId`, `subjectName`, `payerName`
  - `amountSen`, `answer`, `previous`, `via?: 'link'`, `count`, `when`, `note`
  - `changes?: { field: string; from?: string; to?: string }[]`
  - per recipient: `yourShareSen`, `owingCount`, `owingSen`
- **`recordActivity(db: Db, entry: { kind; eventId: string | null; billId?: string | null; actorUserId: string | null; details: ActivityDetails; to: (string | null | undefined)[]; perRecipient?: Record<string, Partial<ActivityDetails>> }, now = new Date()): Promise<void>`**
  - Inserts one row per distinct non-null id in `to`, merging `perRecipient[userId]` into that row's details. With no recipients, it inserts nothing.
- **`ActivityRow`:** `{ id: number; kind: ActivityKind; eventId: string | null; billId: string | null; actorUserId: string | null; details: ActivityDetails; createdAt: Date }`.
- **`listActivity(db, actor, opts: { before?: number; limit?: number } = {}): Promise<{ rows: ActivityRow[]; hasOlder: boolean }>`**
  - The actor's rows, newest first (`id` descending). `limit` defaults to 50; `before` returns only ids lower than it.
- **`hostOf(db, eventId): Promise<string>`** (the organiser's user id) and **`userOfParticipant(db, participantId): Promise<string | null>`**, for Tasks 5–6.

- [ ] **Step 1: Write the failing tests**
  - `it('gives each recipient one row, and nobody else')`:
    - `to: [aina.id, fariq.id, aina.id, null]` gives exactly Aina and Fariq one row each. Sam has none.
    - `perRecipient[fariq.id] = { yourShareSen: 3000 }` shows only in Fariq's row.
  - `it('pages newest first, 50 at a time')`:
    - 55 rows give 50 with `hasOlder: true`.
    - `before: rows[49].id` gives the last 5 with `hasOlder: false`.
  - `it('removes an event's lines with it, and keeps a deleted bill's')`:
    - `deleteEvent` removes the event's rows.
    - `deleteBill` on an open bill leaves its line with `billId: null`.

- [ ] **Step 2:** Run `npm run db:generate` (expected: `0007_*.sql` creates `activity`), then the test file. Expected: FAIL (no module).

- [ ] **Step 3: Implement as the Interfaces say.**

- [ ] **Step 4: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/activity.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: an activity record with one row per person who should see it`

### Task 5: Event activity

**Files:**
- Modify: `src/lib/events.ts` (`createEvent`, `updateEvent`, `setAnswer`), `src/lib/join-links.ts` (`joinByLink`, `resetJoinLink`), `src/lib/invites.ts` (`inviteByEmail`), `src/lib/date-vote.ts` (`addDateOption`, `removeDateOption`, `pickDate`)
- Test: `tests/integration/activity-events.test.ts` (new)

**Interfaces:**
- Consumes `recordActivity`, `hostOf` and `listActivity` from Task 4.
- Each rule writes inside its existing transaction. `setAnswer` and `resetJoinLink` gain one.
- **Who gets each line** (§6.6):
  - `event_created`, `event_edited`, `link_reset`, `date_option_*` and `date_picked` go to the actor.
  - `answered` goes to the actor and the organiser.
  - `invited` goes to the actor, plus each invited person who already has an account.
- **What each line carries:**
  - `event_edited` is written only when something changed. `changes` uses fields `title`, `when` (written with `formatEventWhen`), `place` and `plan` (no from/to).
  - `answered` carries `answer`, `previous` (the old answer, `'invited'` for a first answer) and `via: 'link'` from `joinByLink`.
  - `invited` carries `count` (the number of addresses invited).

- [ ] **Step 1: Write the failing tests.** `kinds(user)` returns `[kind, details]` from `listActivity`.
  - `it('records creating and editing an event for the organiser only')`:
    - Aina creates and edits the date and place: two lines.
    - `changes` equals `[{ field: 'when', from: 'Sat, 30 Jan 2027 · 7:00 PM', to: 'Sat, 6 Feb 2027 · 7:00 PM' }, { field: 'place', from: 'Haidilao SS15', to: 'Sunway Pyramid' }]`. Pass a `now` in 2026 so the year shows.
    - Saving with no change adds nothing.
    - Fariq, a member, has no `event_edited`.
  - `it('records answers for the person and the organiser')`:
    - Fariq answers Going and then Maybe. Fariq's two lines have `previous` `invited` and `going`, and Aina gets both.
    - Mei joins by link with Maybe: `via: 'link'`.
  - `it("keeps an invited person's log to the invitation")`:
    - Aina invites Sam (who has an account) and an address with no account. Aina gets `invited` with `count: 2`, and Sam gets `invited`.
    - Fariq then answers. Sam, still only invited, gets nothing more.
  - `it('records the date vote and a new invite link for the organiser')`:
    - An option added and removed, a date picked and the link reset give four lines for Aina, with `when` set on the date lines. A member gets none.

- [ ] **Step 2: Run the file.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration`. Expected: PASS, the whole integration project included.

- [ ] **Step 5: Commit** `feat: record event activity`

### Task 6: Bill and payment activity

**Files:**
- Modify: `src/lib/bills/write.ts`, `src/lib/bills/settle.ts`, `src/lib/reminders.ts`
- Test: `tests/integration/activity-bills.test.ts` (new)

**Interfaces:**
- Consumes Task 4. Rules write inside their `withBillLock` transaction.
- **Recipients and details** (§6.6):
  - `bill_added`, `bill_edited` (changes: `description`, `total` as `formatAmount`, `split`, `payer` as names, `photo` as `added`, `replaced` or `removed`) and `bill_deleted` go to the actor and the organiser.
  - `meal_entered` goes to the actor.
  - `meal_entered_for`, `meal_approved`, `meal_sent_back`, `removed_from_bill` and `put_back` go to the actor and the subject. `subjectName` is the member's or guest's name; `subjectUserId` is set only for members. `amountSen` is the meal; `note` is set on send back.
  - `guest_added` goes to the actor.
  - `bill_closed` goes to the actor, the organiser and every sharer.
    - Each sharer who owes gets `perRecipient.yourShareSen`.
    - Everyone gets `owingCount` and `owingSen`: shares still owed, not counting the payer's.
  - `bill_reopened` goes to the actor, the organiser and everyone who had a share.
  - `said_paid` goes to the actor and the payer.
  - `payment_confirmed`, `not_yet` and `payment_undone` go to the actor and the subject.
  - `marked_paid` goes to the actor, the subject and the payer.
  - All of these carry `amountSen` and `payerName`.
  - `reminded` goes to the actor and the subject, written by `remindNow` only after the email went.
  - `auto_reminder` goes to the person reminded (`actorUserId: null`, `eventId: null`, `amountSen` = the email's total), written by `sendDueReminders` only when sent.

- [ ] **Step 1: Write the failing tests**
  - `it('records the life of a bill, from adding to paid')`:
    1. Fariq adds a bill. Mei enters RM 40, Aina approves it; Fariq enters for Jun Hao; Aina sends back and then approves.
    2. Aina marks a guest not on the bill and puts the guest back.
    3. Aina closes the bill. Mei: I've paid, then Got it.
    4. Check each person's kinds and the key details: Mei's `meal_approved` has `amountSen: 4000`, and her `bill_closed` has `yourShareSen`.
  - `it('records payments by hand, not yet, undo and Remind')`: Mark paid, Undo, I've paid, Not yet, and Remind with a capture mailer, each with the right recipients.
  - `it('records an automatic reminder only once it is sent')`:
    - A failing mailer leaves no `auto_reminder`.
    - A working one writes one line with the email's total.
  - `it('writes nothing for an action that is refused')`:
    - A stale Approve (wrong expected amount) and a second I've paid both throw, and leave no extra line.
  - `it('gives one line to someone who is actor, subject and organiser')`:
    - Aina, who organises and pays, marks herself not on the bill: one `removed_from_bill`.
    - Closing gives Aina one `bill_closed`.

- [ ] **Step 2: Run the file.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: record bill and payment activity`, then do the ship step.

## Part 4: The Activity page (§6.5)

### Task 7: Wording lines and to-dos

**Files:**
- Create: `src/lib/activity-copy.ts`
- Test: `tests/unit/activity-copy.test.ts` (new)

**Interfaces:**
- `activityText(row: ActivityRow, viewerId: string): string`. It says "You" when the viewer is the actor, "you" or "your" when the viewer is the subject, and names otherwise. "Kabooom" is the actor when `actorUserId` is null.
- `activityHref(row: ActivityRow): string | null` gives `/events/{eventId}/bills/{billId}` when the bill exists, otherwise `/events/{eventId}`, otherwise null.
- `dayLabel(at: Date, now: Date): string` gives "Today", "Yesterday" or `formatEventWhen`-style "Sat, 14 Nov", by Malaysian day.
- `timeLabel(at: Date): string` gives "3:05 PM".
- `todoText(item: TodoItem): string`. `TodoItem` comes from Task 8, so declare the type in `src/lib/todo.ts` now, as an empty-bodied module that exports only the type.

- [ ] **Step 1: Write the failing tests** with the exact §6.5/§6.6 sentences, at least one per kind, from both sides where both exist. For example:
  - `meal_approved` gives Aina "You approved Fariq's meal on Haidilao SS15: RM 50.00." and Fariq "Aina approved your meal on Haidilao SS15: RM 50.00."
  - `answered` (first, via link) gives the organiser "Mei joined Steamboat Night through the invite link: Maybe."
  - `event_edited` gives "You changed Steamboat Night: date Sat, 5 Dec · 7:00 PM → Sat, 12 Dec · 7:00 PM; place Haidilao SS15 → Sunway Pyramid; plan updated."
  - `bill_closed` gives Fariq "Aina closed Haidilao SS15: your share is RM 59.89." and Aina "You closed Haidilao SS15: 4 people owe RM 215.61."
  - `auto_reminder` gives "Kabooom emailed you a reminder: you owe RM 104.89."
  - `dayLabel` works across midnight in Malaysia (`2026-11-14T16:30Z` with `now` `2026-11-15T02:00Z` is "Today").
  - `todoText` for `owe` gives "You owe Aina RM 59.89 for Haidilao SS15 (Steamboat Night)".

- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/activity-copy.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run step 2's command.** Expected: PASS.

- [ ] **Step 5: Commit** `feat: word activity lines and to-dos`

### Task 8: To do

**Files:**
- Modify: `src/lib/todo.ts`
- Test: `tests/integration/todo.test.ts` (new)

**Interfaces:**
- `TodoItem`, discriminated by `kind`:
  - `{ kind: 'invitation'; event: EventTile }`
  - `{ kind: 'owe'; billId; eventId; billDescription; eventTitle; payerName; amountSen }`
  - `{ kind: 'confirm'; billId; eventId; billDescription; eventTitle; personKey; name; amountSen }`
  - `{ kind: 'approve'; billId; eventId; billDescription; eventTitle; personKey; name; mealSen }`
  - `{ kind: 'enter_meal'; billId; eventId; billDescription; eventTitle }`
  - `{ kind: 'close'; billId; eventId; billDescription; eventTitle }`
  - `{ kind: 'vote'; eventId; eventTitle }`
- `listTodo(db, actor, now = new Date()): Promise<TodoItem[]>`, in that order of kinds. Who gets each:
  - `confirm`: the payer only.
  - `approve`: the payer and the organiser, on open by-meal bills.
  - `enter_meal`: people listed on an open by-meal bill with no entry or a sent-back one.
  - `close`: the payer when the bill is ready.
  - `vote`: members of an event with an open vote and no tick of theirs.
- It reuses `listEventsForUser`, `listPendingBills` and their positions where they already answer, and adds queries for `confirm`, `approve` and `vote`.

- [ ] **Step 1: Write the failing tests**
  - `it('lists what is waiting on each person, in order')`:
    - Set up one event with an unanswered invitation for Sam. Fariq owes on a closed bill and has said paid, so Aina is to confirm. Mei's meal waits on an open bill, and Jun Hao has nothing entered. A second bill is ready to close, and a date vote is open.
    - Each person's `listTodo` gives exactly the expected kinds in order. Aina's `confirm` has `amountSen`, and her `approve` has `mealSen: 4000` and Mei's `personKey`.
  - `it('shows Got it to the payer only')`: the organiser, who isn't the payer, gets no `confirm`.
  - `it('drops a vote once ticked, and an invitation once answered')`.

- [ ] **Step 2: Run the file.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/todo.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: work out what's waiting on each person`

### Task 9: The Activity page and nav item

**Files:**
- Create: `src/pages/activity.astro`
- Modify: `src/lib/nav.ts` (`Section` gains `'activity'`; items Home, Events, Activity, Account; `/activity` → `'activity'`), `src/lib/icons.ts` (a `bell`), `src/scripts/icon-motion.ts` (a small swing for `bell`), `src/components/Rail.astro` and `src/styles/*` (four items), `src/styles/pages.css`
- Test: `tests/unit/nav.test.ts`, `tests/unit/icon-motion.test.ts`, `tests/components/rail.test.ts` and `tests/components/icon.test.ts` (as they count or list items), `tests/e2e/activity.spec.ts` (new)

**Interfaces:**
- Consumes `listTodo`, `listActivity`, `activityText`, `activityHref`, `dayLabel`, `timeLabel` and `todoText`.
- The page handles `Astro.getActionResult(actions.events.answer)` and `(actions.bills.act)`:
  - **On success:** `Astro.redirect('/activity')`.
  - **On error:** an alert at the top. For `events.answer` it shows the CONFLICT message, otherwise "Something went wrong. Try again."; for `bills.act` it uses `actionErrorMessage`.
- Forms post to `/activity${actions.events.answer.queryString}` and `/activity${actions.bills.act.queryString}`, with today's inputs: `op: iPaid | gotIt | notYet | approve`, `billId`, `personKey`, `expected`.
- `?before=<id>` pages the log.

- [ ] **Step 1: Write the failing tests**
  - **nav.test:** four items with `{ key: 'activity', href: '/activity', label: 'Activity', icon: 'bell' }` third, and `sectionForPath('/activity')` is `'activity'`.
  - **activity.spec:**
    1. **"an invitation can be answered from Activity, and both sides see it in the log":**
       - Aina invites Fariq, who has an account (sign Fariq in first). Fariq opens Activity, and "To do" shows Steamboat Night. Fariq clicks **Going**.
       - The URL stays `/activity`, there's no To do, and the log has "You joined Steamboat Night: Going."
       - Aina's Activity has "Fariq joined Steamboat Night: Going."
       - Run `expectAccessible`.
    2. **"money is settled from Activity":**
       - An equal RM 20 bill is closed. Fariq's To do shows "You owe Aina RM 10.00 for Boba run (Steamboat Night)", and Fariq clicks **I've paid**.
       - Aina's To do shows "Fariq marked RM 10.00 for Boba run as paid to you", and Aina clicks **Got it**.
       - Both logs show the lines.
    3. **"a stale button on Activity is explained":**
       - Aina opens Activity in two pages and clicks **Got it** in the first.
       - Clicking **Got it** in the second shows the alert "This payment changed. Check it again.", and the URL is still `/activity`.
    4. **"the log pages and links to the bill":** one line's link goes to the bill page. Paging is covered by Task 4.

- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/nav.test.ts` and `npx playwright test tests/e2e/activity.spec.ts --trace off`. Expected: FAIL.

- [ ] **Step 3: Build the page as §6.5 lays out**
  - Day headings, times and the "Show older" link.
  - Empty states use the exact copy in §6.5.
  - The nav item and bell. The rail and phone bar hold four 44 px items.

- [ ] **Step 4: Run the whole suite:** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run`, `npx astro check`, then `npx playwright test --trace off`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: the Activity page`, then do the ship step and the final review.
