# Kabooom RSVPs, Date Voting, Payment Reminders and Fixes: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Going / Maybe / Can't go answers, voting on an event's date and automatic payment reminders, plus the round of fixes the owner asked for. The work ships in four parts, each going live when it's green.

**Architecture:** Unchanged: pages rendered on the server, form posts to Astro Actions, rules in `src/lib` taking `(db, actor, …)`, and Postgres through Drizzle. What's new:
- Membership becomes "has answered" instead of "is going".
- Bills read people by answer for open bills and by share for closed bills.
- A `date-vote.ts` rules module.
- A `reminders.ts` module run by a daily Vercel cron at `/api/cron/reminders`, guarded by `CRON_SECRET`.

**Tech Stack:** Astro 7, Better Auth, Drizzle ORM + `pg`, Zod 4, Nodemailer, Vitest, Playwright + axe. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-15-kabooom-rsvp-dates-reminders-design.md` (approved), cited as "§n".

**Starting point:** branch `claude/nice-goldberg-0zlo2l` at `113018f`, the same code as `main`.

**Test database:** Postgres doesn't survive between shell commands here. Run `bash scripts/setup-test-db.sh` in the same command as any integration or browser test.

## Global Constraints

**Shipping**
- Each part (Tasks 1–3, 4–6, 7–8, 9–10) ships when its tests are green. Its last task ends with the ship step:
  1. Run the whole suite: `npx vitest run`, `npx astro check` and `npx playwright test --trace off`.
  2. Push `claude/nice-goldberg-0zlo2l`.
  3. Fast-forward `main` to the branch and push `main`.
  4. Check that the Vercel production deployment is READY and that kabooom.vercel.app answers.
- **Commits** end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011DCP5xBqMFYZqpvGcxRVEK
  ```

**Rules and safety**
- Every rule checks permission itself. Outsiders get `notFound()`, and `forbidden` reads as 404 in actions.
- User text is never HTML. Copy never assumes pronouns.
- Every new or changed page passes `expectAccessible` at phone and desktop sizes.

**Time and money**
- Malaysian time (UTC+8), money in whole sen.
- Reminders go out about 9 AM in Malaysia: cron `0 1 * * *`.

**Limits:** 50 participant rows per event; 6 date options per vote; reminders every 3 days, after the first 3 days, at most 5 automatic ones per share; one manual reminder per share per day.

**Answers:** stored as `invited` / `going` / `maybe` / `declined` and shown as "Not answered", "Going", "Maybe", "Can't go".

**Copy (§6.5, exact)**

| Where | Strings |
|---|---|
| RSVP | "Going" · "Maybe" · "Can't go" · "Your answer" · "You're organising" · "Not answered yet" · "N going" · "Happening now" · "You're not on this bill. If you were there, change your answer to Going." · "Sign in to answer" |
| Date vote | "Vote on the date" · "Add a date" · "I can make it" · "N can make it: …" · "Pick this date" · "Remove" · "Date to be decided" · "Date set to …" · "That date is already an option." · "A vote can have 6 dates at most." |
| Reminders | "Remind" · "Reminded today. You can remind again tomorrow." · "Email me automatic reminders about money I owe" |
| Bill page | "Payment details" · "{payer} hasn't added payment details yet." · "Add how people can pay you" · "I'm not on this bill" · "Put me back" · "You're on this bill" |
| Plan hint | "Itinerary, meeting point, what to bring… Paste links straight in. Everyone in the event can see it." |

## Review Focus

1. **Changing your answer back and forth** (Going → Can't go → Going) must keep a meal you entered on an open bill, and must never drop a share on a closed one. → Task 4.
2. **The cron delivered twice, or two runs at the same moment,** must not send any share's reminder twice. → Task 9, concurrent `sendDueReminders` test.
3. **Ticking an option the organiser has just picked or removed** must say the option is gone, never save a tick to nothing. → Task 7.
4. **Opening an emailed invitation as someone who already answered Can't go** must not change their answer. → Task 5.
5. **A person not on Kabooom left Waiting** must stop the bill closing until they're approved or marked off. → Task 3.

---

## Part 1 — the smaller changes (§6.1)

### Task 1: Home, Events, History card and totals

**Files:**
- Modify: `src/lib/datetime.ts`, `src/lib/bills/copy.ts`, `src/pages/index.astro`, `src/pages/events/index.astro`, `src/components/RecapCard.astro`, `src/components/EventTile.astro`, `src/pages/events/[id]/index.astro`, `src/styles/pages.css`
- Test: `tests/unit/datetime.test.ts`, `tests/unit/bill-copy.test.ts`, `tests/e2e/events.spec.ts`, `tests/e2e/home.spec.ts`

**Interfaces:**
- Produces:
  - `isHappeningNow(when: Pick<EventWhen, 'startsAt' | 'endsAt'>, now: Date): boolean`: started (`startsAt <= now`) and not `isPastEvent`.
  - `totalsLine(youOweSen: number, owedToYouSen: number): string | null`.
  - `EventTile.astro` shows a "Happening now" tag when `isHappeningNow(event, new Date())`.

- [ ] **Step 1: Write the failing unit tests**

```ts
// tests/unit/datetime.test.ts (uses the file's `now` = noon, Sat 14 Nov 2026 MYT, and `at`)
describe('happening now', () => {
  it.each([
    ['an all-day event today', { startsAt: at('2026-11-13T16:00:00Z'), endsAt: null }, true],
    ['an evening that started an hour ago', { startsAt: at('2026-11-14T03:00:00Z'), endsAt: null }, true],
    ['a trip in its second day', { startsAt: at('2026-11-12T16:00:00Z'), endsAt: at('2026-11-15T16:00:00Z') }, true],
    ['tonight', { startsAt: at('2026-11-14T11:00:00Z'), endsAt: null }, false],
    ['yesterday', { startsAt: at('2026-11-13T11:00:00Z'), endsAt: null }, false],
  ])('%s: %s', (_, when, now_) => expect(isHappeningNow(when, now)).toBe(now_));
});

// tests/unit/bill-copy.test.ts
it('totals only what is owed', () => {
  expect(totalsLine(0, 0)).toBeNull();
  expect(totalsLine(5989, 0)).toBe('You owe RM 59.89');
  expect(totalsLine(0, 1200)).toBe('Owed to you RM 12.00');
  expect(totalsLine(5989, 1200)).toBe('You owe RM 59.89 · Owed to you RM 12.00');
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project unit tests/unit/datetime.test.ts tests/unit/bill-copy.test.ts`
Expected: FAIL. `isHappeningNow` and `totalsLine` aren't exported yet.

- [ ] **Step 3: Implement both, then change the pages**
  - **Home:** Coming up lists all of `lists.upcoming` (no `.slice(0, 3)`). The "All events" link stays. The totals line uses `totalsLine` and renders nothing when it's null.
  - **Event page:** the totals line under its bill list follows the same rule.
  - **Events page (`/events`):**
    - The heading and the **New event** button.
    - The "Event deleted." notice.
    - History's content (Most recent, Earlier, the 30-event note, "No past events yet.") always.
    - No tabs; `?tab` is ignored.
  - **`RecapCard.astro`:** the whole card is `<a class="tile recap-card" href="/events/{id}" data-lift>`, with the title as plain text in its `h3` and no link inside the card.

- [ ] **Step 4: Run the unit tests.** Expected: PASS.

- [ ] **Step 5: Update the browser tests**
  - **`events.spec.ts` first test:** after creating the event, go to `/` and expect `region 'Coming up'` to hold the event's link.
  - **History test:**
    - Go straight to `/events`.
    - Expect `region 'Most recent'` and `region 'Earlier'` with no tab links.
    - Then click the card at 90% of its width and 60% of its height (`page.mouse.click` on its bounding box), and expect to land on `/events/<id>`.
  - **`home.spec.ts` bills test:** replace the totals assertion with `await expect(bills).not.toContainText('You owe')`. The bill is open, so nothing is owed yet.

- [ ] **Step 6: Run them**

Run: `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/events.spec.ts tests/e2e/home.spec.ts --trace off`
Expected: all PASS.

- [ ] **Step 7: Commit:** `feat: list every coming event at home, make History cards tappable, hide zero totals`

### Task 2: Links in the plan

**Files:**
- Modify: `src/lib/linkify.ts`, `src/components/EventForm.astro`
- Test: `tests/unit/linkify.test.ts`

**Interfaces:**
- Produces: `linkify` also links addresses that start with `www.`.
  - The link text stays as typed, and `href` is `https://` + the text.
  - A `www.` address becomes a link only when its host has a dot after `www.` (`www.example.com`).

- [ ] **Step 1: Write the failing test**

```ts
it('links www addresses typed without https', () => {
  expect(linkify('Menu: www.example.com/menu.')).toEqual([
    text('Menu: '), { kind: 'link', text: 'www.example.com/menu', href: 'https://www.example.com/menu' }, text('.'),
  ]);
  for (const plain of ['www.', 'www.example', 'swww.example.com']) expect(linkify(plain)).toEqual([text(plain)]);
});
```

- [ ] **Step 2:** Run `npx vitest run --project unit tests/unit/linkify.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement**
  - The candidate pattern becomes `/(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi`.
  - Trailing punctuation is trimmed as before.
  - A `www.` candidate needs `/^www\.[^./\s]+\.[^\s]+/i`.
  - The Plan hint in `EventForm.astro` becomes the copy above.

- [ ] **Step 4:** Run the same command. Expected: PASS.

- [ ] **Step 5: Commit:** `feat: turn www addresses in a plan into links`

### Task 3: The bill page: your own row, Payment details, people not on Kabooom start Waiting

**Files:**
- Modify: `src/lib/bills/write.ts`, `src/lib/bills/copy.ts`, `src/pages/events/[id]/bills/[billId]/index.astro`, `src/styles/pages.css`
- Test: `tests/integration/bills.test.ts`, plus any test that adds a guest and expects them approved (find them with `grep -rn "addGuest" tests`), `tests/unit/bill-copy.test.ts`, `tests/e2e/bills.spec.ts`, `tests/e2e/settle.spec.ts`

**Interfaces:**
- Produces:
  - `addGuest` saves the guest as `waiting`, and `putBack` puts a guest back as `waiting`.
  - `yourStatusLine(you: { status: PersonStatus; note: string | null }, splitMode: BillView['splitMode']): string`.
- `yourStatusLine` values:

  | Split | Status | Line |
  |---|---|---|
  | By meal | not_entered | "Not entered" |
  | By meal | waiting | "Waiting for approval" |
  | By meal | approved | "Approved" |
  | By meal | sent_back | "Sent back: {note}" or "Sent back" |
  | By meal | not_on_bill | "You're not on this bill." |
  | Equally | not_on_bill | "You're not on this bill." |
  | Equally | anything else | "You're on this bill" |

- [ ] **Step 1: Write the failing tests**

```ts
// tests/integration/bills.test.ts
it('someone not on Kabooom starts waiting, and must be approved before the bill closes', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  const billId = await billFor(t.db, aina, eventId, { total: '100' });
  await enterMeal(t.db, aina, billId, '60');
  await addGuest(t.db, aina, billId, 'Wei Jie', '40');
  const guest = (await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Wei Jie')!;
  expect(guest.status).toBe('waiting');
  expect(await refusal(closeBill(t.db, aina, billId))).toMatchObject({ kind: 'conflict', message: '1 person still needs approving or marking as not on this bill.' });
  await approveMeal(t.db, aina, billId, guest.key, 4000);
  await markNotOnBill(t.db, aina, billId, guest.key);
  await putBack(t.db, aina, billId, guest.key);
  expect((await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Wei Jie')!.status).toBe('waiting');
});
```

```ts
// tests/unit/bill-copy.test.ts
it.each([
  [{ status: 'not_entered', note: null }, 'by_meal', 'Not entered'],
  [{ status: 'waiting', note: null }, 'by_meal', 'Waiting for approval'],
  [{ status: 'sent_back', note: 'the drink' }, 'by_meal', 'Sent back: the drink'],
  [{ status: 'not_on_bill', note: null }, 'equal', "You're not on this bill."],
  [{ status: 'not_entered', note: null }, 'equal', "You're on this bill"],
])('your status %j on %s reads %s', (you, split, line) => expect(yourStatusLine(you as never, split as never)).toBe(line));
```

- [ ] **Step 2:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/bills.test.ts && npx vitest run --project unit tests/unit/bill-copy.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement the rule changes and `yourStatusLine`.** Update older tests that add a guest and then close: they approve the guest first (`approveMeal` with the guest's key and meal).

- [ ] **Step 4:** Run the Step 2 command. Expected: PASS.

- [ ] **Step 5: Change the bill page**
  - **People table:** skips `person.isYou`.
  - **Under the header,** for a member on an open bill:
    - **By meal:** the meal form, with `yourStatusLine` beside it.
    - **Equally:** the status line alone.
  - **Payer and organiser:** a `link-btn` form beside the status, posting `notOnBill` (or `putBack`) with `personKey = member:{you}`. Its label is "I'm not on this bill" (or "Put me back").
  - **A non-manager marked off:** "You're not on this bill." and no meal form.
  - **A waiting guest's row:** Approve and Not on this bill; no Send back.
  - **Payment details:** a `<details class="pay-details-box">` with `<summary>Payment details</summary>` on every bill page:
    - **Contents:**
      - The payer's note as "How to pay {payer}: {note}".
      - The QR image and Save QR code, when there is one.
      - "{payer} hasn't added payment details yet." when there's nothing.
      - For the payer themselves with nothing set: a link "Add how people can pay you" to `/account`.
    - **Starts open** on a closed bill where your share is owed or says_paid.
    - The old "How to pay" lines leave the Your share section.

- [ ] **Step 6: Update the browser tests**
  - **`bills.spec.ts`:**
    - **Adding a guest:** after adding "Wei Jie" the row reads Waiting and has Approve. Approve it.
    - **The people table:** never contains "You (".
    - **Status line:** the "Not entered" line sits beside the meal box.
  - **`settle.spec.ts`:** the QR test opens "Payment details" before looking for the QR.
  - **Add to `bills.spec.ts`:** a member who isn't the payer sees "Payment details". Opening it shows "Jun hasn't added payment details yet." (or the payer's name used in that test).

- [ ] **Step 7: Run and ship Part 1**

Run: `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run && npx astro check && npx playwright test --trace off`
Expected: all PASS.

Commit `feat: tidy the bill page: payment details, your own status, guests wait for approval`. Then do the ship step from Global Constraints.

---

## Part 2 — RSVPs (§6.2)

### Task 4: Membership by answer, and bills that never lose a debt

**Files:**
- Modify: `src/lib/events.ts`, `src/lib/bills/access.ts`, `src/lib/bills/read.ts`, `src/lib/bills/write.ts`
- Test: `tests/integration/rsvp-bills.test.ts` (new)

**Interfaces:**
- Produces from `events.ts`:
  - `type Answer = 'going' | 'maybe' | 'declined'` and `type AnswerState = Answer | 'invited'`.
  - `requireMember` accepts any answer except `invited`.
  - `listMembers` and `listMembersByEvent` keep meaning **Going** members in bill order. Bills and recaps use them.
  - `participantNames(db: Db, participantIds: string[]): Promise<Map<string, string>>`: the account name of each participant, whatever their answer.
- Produces from `access.ts`:
  - `joinedMemberName` is renamed `memberName(db, eventId, participantId)` and accepts any answered member.
  - New `goingMemberName(db, eventId, participantId)` requires `going`; it's used to choose a payer.
- Produces from `read.ts`, which `billSheet` and `getBillForUser` both use:
  - **Open bills list:** Going members in bill order, then other members who have a row (in row order), then guests.
  - **Closed bills list:** exactly the people with shares. Members are named through `participantNames`.
  - The payer's name always comes from `participantNames`.
  - `listPendingBills` takes memberships with `answer <> 'invited'`.
  - A member who answered but isn't on the bill gets `you: null`.

- [ ] **Step 1: Write the failing tests** (answers are set directly, since `setAnswer` comes in Task 5)

```ts
const answer = (eventId: string, who: SessionUser, value: string) =>
  t.db.update(participants).set({ answer: value }).where(and(eq(participants.eventId, eventId), eq(participants.userId, who.id)));

it('keeps a closed bill\'s share for someone who now can\'t go', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
  const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90' });
  await closeBill(t.db, aina, billId);
  await answer(eventId, fariq, 'declined');
  const view = await getBillForUser(t.db, aina, billId);
  expect(view.people.map(p => [p.name, p.share?.amountSen])).toEqual([['Aina', 3000], ['Fariq', 3000], ['Mei', 3000]]);
  expect((await listBillsForEvent(t.db, aina, eventId)).owedToYouSen).toBe(6000);
  expect((await listPendingBills(t.db, fariq)).bills.map(b => b.position)).toEqual([{ kind: 'owe', amountSen: 3000, payerName: 'Aina' }]);
});

it('lists Going members on an open bill, keeps anyone who entered a meal, and keeps naming the payer', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
  const billId = await billFor(t.db, fariq, eventId, { total: '100' });
  await enterMeal(t.db, mei, billId, '30');
  await answer(eventId, mei, 'maybe');
  await answer(eventId, fariq, 'maybe');
  const view = await getBillForUser(t.db, aina, billId);
  expect(view.people.map(p => p.name)).toEqual(['Aina', 'Mei']);
  expect(view.payer.name).toBe('Fariq');
  await answer(eventId, mei, 'going');
  expect((await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Mei')?.mealSen).toBe(3000);
});

it('shares an equal bill only among the people it lists', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
  await answer(eventId, mei, 'declined');
  const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90' });
  await closeBill(t.db, aina, billId);
  expect((await getBillForUser(t.db, aina, billId)).people.map(p => p.share?.amountSen)).toEqual([4500, 4500]);
});

it('lets someone who can\'t go still see and settle a closed bill, but not be chosen as payer', async () => {
  const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
  const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '20' });
  await closeBill(t.db, aina, billId);
  await answer(eventId, fariq, 'declined');
  await markIPaid(t.db, fariq, billId);
  expect((await getBillForUser(t.db, fariq, billId)).you?.share?.paymentStatus).toBe('says_paid');
  expect((await refusal(addBill(t.db, aina, eventId, { description: 'Grab', total: '10', splitMode: 'equal', payerParticipantId: pid(fariq) }))).kind).toBe('not_found');
});
```

(Use fresh users per test, as in `join-links.test.ts`.)

- [ ] **Step 2:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/rsvp-bills.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement as the Interfaces say.** `assemblePeople` takes the Going members, the bill's rows and a names map; the payer's name comes from the names map.

- [ ] **Step 4:** Run the new file plus `bills`, `settle`, `pending-bills`, `events` and `join-links` together. Expected: PASS.

- [ ] **Step 5: Commit:** `fix: keep every bill person and debt whatever their answer`

### Task 5: Answer rules

**Files:**
- Modify: `src/lib/events.ts`, `src/lib/invites.ts`, `src/lib/join-links.ts`, `src/actions/events.ts`
- Test: `tests/integration/rsvp.test.ts` (new), `tests/integration/events.test.ts`, `tests/integration/invites.test.ts`, `tests/integration/join-links.test.ts`

**Interfaces:**
- Produces from `events.ts`:
  - **`setAnswer(db: Db, actor: SessionUser, eventId: string, answer: Answer, now?: Date): Promise<void>`:**
    - Someone with no row in the event is `not_found`.
    - A cancelled event gives `conflict('This event was cancelled.')`.
    - The organiser gives `conflict("You're organising, so you're always going.")`.
    - Otherwise it sets `answer` and `answeredAt`. Answering the same again changes nothing.
  - **`joinEvent` is removed.** The `events.join` action becomes `events.answer`, with input `{ eventId, answer: z.enum(['going','maybe','declined']) }`.
  - **`EventTile`** gains `answer: AnswerState`.
  - **`memberCount`** counts Going rows.
  - **`listEventsForUser`:**
    - `invitations` are rows still `invited`, whatever the date.
    - `upcoming` are answered events that aren't past (including Can't go).
    - `past` are Going or Maybe events that are past.
  - **`EventView`:**
    - `you` gains `answer: AnswerState`, and `you.joined` becomes "has answered".
    - `members` lists every answered member (each `EventMember` gains `answer: Answer`): Going first (organiser first), then Maybe, then Can't go, each by invitation time.
    - `waitingCount` counts `invited` guests, and the organiser's `invites` are those rows.
- Produces from `invites.ts`: `openInvite`, signed in, attaches a free invitation to the account (`userId`) without answering.
  - An account already in the event keeps its row and answer.
  - A spare free row is tidied away, as now.
- Produces from `join-links.ts`:
  - `joinByLink(db, actor, token, answer: Answer, now?)`: a new or attached row gets `answer`.
  - `openJoinLink` returns `member` for any answered row.

- [ ] **Step 1: Write the failing tests** (`rsvp.test.ts`)

```ts
it('lets an invited person answer, change their mind, and keeps the organiser going', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, []);
  await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email, userId: mei.id, role: 'guest' });
  await expect(requireMember(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
  await setAnswer(t.db, mei, eventId, 'maybe');
  expect((await getEventForUser(t.db, mei, eventId)).you).toMatchObject({ answer: 'maybe', joined: true });
  await setAnswer(t.db, mei, eventId, 'declined');
  await setAnswer(t.db, mei, eventId, 'going');
  expect((await refusal(setAnswer(t.db, aina, eventId, 'maybe'))).message).toBe("You're organising, so you're always going.");
  expect((await refusal(setAnswer(t.db, sam, eventId, 'going'))).kind).toBe('not_found');
});

it('groups members by answer and counts only Going on the boxes', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
  await setAnswer(t.db, mei, eventId, 'declined');
  await setAnswer(t.db, sam, eventId, 'maybe');
  const view = await getEventForUser(t.db, fariq, eventId);
  expect(view.members.map(m => [m.name, m.answer])).toEqual([['Aina', 'going'], ['Fariq', 'going'], ['Sam', 'maybe'], ['Mei', 'declined']]);
  const lists = await listEventsForUser(t.db, mei);
  expect(lists.upcoming[0]).toMatchObject({ answer: 'declined', memberCount: 2 });
});

it('keeps an emailed invitation from changing an answer already given', async () => {
  // Mei, invited by email, answers Can't go, then opens the same invitation link again.
  …invite Mei by email with the capture mailer (as invites.test.ts does) and take the token from the email…
  await setAnswer(t.db, mei, eventId, 'declined');
  expect(await openInvite(t.db, token, mei)).toEqual({ kind: 'ok', eventId });
  expect((await getEventForUser(t.db, mei, eventId)).you.answer).toBe('declined');
});
```

Also update the older tests:
- `events.test.ts`: `joinEvent` calls become `setAnswer(…, 'going')`.
- `invites.test.ts`: "opening joins" becomes "opening attaches; answer stays invited".
- `join-links.test.ts`: `joinByLink(…)` calls pass `'going'`, and one test joins with `'maybe'` and expects `answer: 'maybe'`.

- [ ] **Step 2:** Run the four files. Expected: FAIL.

- [ ] **Step 3: Implement as the Interfaces say.**

- [ ] **Step 4:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat: answer Going, Maybe or Can't go`

### Task 6: RSVP screens

**Files:**
- Create: `src/components/AnswerButtons.astro`
- Modify:
  - `src/components/InvitationList.astro`, `src/components/EventTile.astro`
  - `src/pages/events/[id]/index.astro`, `src/pages/join/[token].astro`, `src/pages/index.astro`
  - `src/pages/events/[id]/bills/[billId]/index.astro`, `src/pages/events/[id]/bills/new.astro` and `edit.astro` (payer choices: Going members)
  - `src/styles/pages.css`
- Test: `tests/e2e/rsvp.spec.ts` (new), `tests/e2e/helpers.ts` (`joinedFriend` answers Going after landing), `tests/e2e/events.spec.ts`, `tests/e2e/join-link.spec.ts`

**Interfaces:**
- `AnswerButtons.astro` props: `{ action: string; current?: AnswerState; hidden: Record<string, string> }`.
  - It renders one form with the hidden fields and three submit buttons, `name="answer"`, valued `going`, `maybe` and `declined`.
  - Their labels are the copy above, each with `aria-pressed` set to `current === value`.
  - The group carries `aria-label="Your answer"`.

- [ ] **Step 1: Write the failing browser test** (`rsvp.spec.ts`)

```ts
test('a friend answers Maybe, then Going, and the organiser sees the groups', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await invitedFriend(browser, host, eventUrl, 'Fariq');   // the old joinedFriend without answering
  await expect(friend.getByRole('heading', { level: 2, name: /Members/ })).toHaveCount(0);
  await friend.getByRole('button', { name: 'Maybe' }).click();
  await expect(friend.getByRole('button', { name: 'Maybe' })).toHaveAttribute('aria-pressed', 'true');
  await expect(friend.getByRole('heading', { name: 'Maybe (1)' })).toBeVisible();
  await friend.getByRole('button', { name: 'Going' }).click();
  await host.goto(eventUrl);
  await expect(host.getByRole('heading', { name: 'Going (2)' })).toBeVisible();
  await expect(host.getByText("You're organising")).toBeVisible();
  await host.goto('/');
  await expect(host.getByRole('region', { name: 'Coming up' })).toContainText('2 going');
  await expectAccessible(friend);
});

test('a Maybe member who isn\'t on a bill is told how to get on it', async ({ browser }) => {
  …the organiser adds a bill; the friend answers Maybe and opens the bill…
  await expect(friend.getByText("You're not on this bill. If you were there, change your answer to Going.")).toBeVisible();
});
```

- [ ] **Step 2:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/rsvp.spec.ts --trace off`. Expected: FAIL.

- [ ] **Step 3: Build the screens**
  - **Event page:**
    - Invited people see the basics and `AnswerButtons`.
    - Members see a **Your answer** section with `AnswerButtons`; the organiser sees "You're organising" there.
    - Members are grouped as `h3`s "Going (n)", "Maybe (n)" and "Can't go (n)", showing only groups with people.
    - Others see "N more invited". The organiser's list is headed "Not answered yet".
  - **Home invitations:** `AnswerButtons` post `events.answer` to the event page, as Join did.
  - **Join page:** `AnswerButtons` post `events.joinByLink` with the token. Signed out: "Sign in to answer".
  - **Event tiles:** "N going", plus a tag with your answer ("Organiser" for the organiser).
  - **Bill page:** someone not on the bill sees the line above.
  - **Payer choices:** the bill forms offer Going members.

- [ ] **Step 4: Update the older browser tests**
  - `joinedFriend` clicks **Going** after landing.
  - Join flows click **Going**.
  - "Join" assertions become answer assertions.
  - Then run the Step 2 command on the whole suite: `npx playwright test --trace off`. Expected: all PASS.

- [ ] **Step 5: Ship Part 2.** Run the whole suite, commit `feat: RSVP screens: answer from the event, home and invite link`, and do the ship step.

---

## Part 3 — Date voting (§6.3)

### Task 7: Date vote rules

**Files:**
- Modify: `src/lib/db/schema.ts`, `src/lib/datetime.ts`, `src/lib/events.ts`, `src/lib/invites.ts`, `src/lib/join-links.ts`, `src/lib/mail/templates.ts`, `src/actions/events.ts`
- Create: `drizzle/0005_*.sql` (generated), `src/lib/date-vote.ts`
- Test: `tests/integration/date-vote.test.ts` (new), `tests/unit/datetime.test.ts`

**Interfaces:**
- **Tables (§6.3):**
  - `eventDateOptions`: `id`, `eventId` (cascade), `startsAt`, `endsAt`, `allDay`, `createdAt`.
  - `eventDateVotes`: `optionId` (cascade), `participantId` (cascade), `createdAt`, with primary key `(optionId, participantId)`.
- **`date-vote.ts`:**
  - `MAX_DATE_OPTIONS = 6`.
  - **`addDateOption(db, actor, eventId, fields: WhenFields, now?): Promise<{ id: string }>`:**
    - Organiser only.
    - Checks the fields with `parseEventWhen`, mapping errors to fields.
    - An identical when gives `validation({ startDate: 'That date is already an option.' })`.
    - A 7th option gives `limitExceeded('A vote can have 6 dates at most.')`.
    - Locks the event row while counting.
  - **`removeDateOption(db, actor, eventId, optionId)`:** organiser only.
  - **`setCanMake(db, actor, eventId, optionId, canMake: boolean)`:** any member. An option that's gone gives `conflict("That date isn't an option any more.")`.
  - **`pickDate(db, actor, eventId, optionId): Promise<EventWhen>`:** organiser only.
    - Sets the event's `startsAt`, `endsAt` and `allDay` from the option.
    - Deletes all the event's options in the same transaction.
  - **`getDateVote(db, actor, eventId): Promise<{ options: { id: string; when: EventWhen; names: string[]; youCanMake: boolean }[] } | null>`:**
    - Members only.
    - `null` when there are no options.
    - Options sorted by `startsAt`; names in bill order.
- **`datetime.ts`:** `eventWhenText(when: EventWhen & { dateVoteOpen?: boolean }, now?: Date): string` returns "Date to be decided" while a vote is open, otherwise `formatEventWhen`.
- **Who carries `dateVoteOpen`** (true when the event has options):
  - `EventTile` and `EventView`;
  - the `openInvite` summary and the `JoinLinkPage` summary;
  - the `inviteEmail` input. Every "when" line uses `eventWhenText`.
- **Actions:**
  - `events.addDateOption`: `{ eventId, startDate, startTime, endDate, endTime }`.
  - `events.removeDateOption` and `events.pickDate`: `{ eventId, optionId }`.
  - `events.canMake`: `{ eventId, optionId, canMake: z.enum(['yes','no']) }`.

- [ ] **Step 1: Write the failing tests**

```ts
it('lets the organiser offer dates, members tick them, and picking one sets the event', async () => {
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
  const a = await addDateOption(t.db, aina, eventId, { startDate: '2027-02-05', startTime: '', endDate: '2027-02-07', endTime: '' }, now);
  const b = await addDateOption(t.db, aina, eventId, { startDate: '2027-02-12', startTime: '', endDate: '2027-02-14', endTime: '' }, now);
  await setCanMake(t.db, fariq, eventId, b.id, true);
  await setCanMake(t.db, mei, eventId, b.id, true);
  await setCanMake(t.db, mei, eventId, a.id, true);
  await setCanMake(t.db, mei, eventId, a.id, false);
  const vote = (await getDateVote(t.db, mei, eventId))!;
  expect(vote.options.map(o => [o.names, o.youCanMake])).toEqual([[[], false], [['Fariq', 'Mei'], true]]);
  expect((await listEventsForUser(t.db, fariq, now)).upcoming[0].dateVoteOpen).toBe(true);
  const when = await pickDate(t.db, aina, eventId, b.id);
  expect(when).toEqual({ startsAt: new Date('2027-02-11T16:00:00Z'), endsAt: new Date('2027-02-13T16:00:00Z'), allDay: true });
  expect(await getDateVote(t.db, mei, eventId)).toBeNull();
  expect((await refusal(setCanMake(t.db, mei, eventId, b.id, true))).message).toBe("That date isn't an option any more.");
});

it('refuses a repeated date, a seventh date, and anyone but the organiser', async () => {
  …two identical options → validation 'That date is already an option.'; six options then a seventh → limit; fariq adding → forbidden; sam ticking → not_found…
});
```

Also add a `datetime.test.ts` case: `eventWhenText({ …when, dateVoteOpen: true })` returns "Date to be decided".

- [ ] **Step 2:** Run `npm run db:generate` after adding the tables.
  - Expected: `drizzle/0005_*.sql` creates both tables with their foreign keys.
  - Then run the two test files. Expected: FAIL until the module exists.

- [ ] **Step 3: Implement as the Interfaces say.**

- [ ] **Step 4:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat: vote on an event's date`

### Task 8: Date vote screens

**Files:**
- Create: `src/components/WhenFields.astro` (the When fieldset, moved out of `EventForm.astro`, which now uses it)
- Modify: `src/pages/events/[id]/index.astro`, `src/components/EventTile.astro`, `src/pages/invite/[token].astro`, `src/pages/join/[token].astro`, `src/components/EventForm.astro` (the "Not sure of the date yet?" hint), `src/styles/pages.css`
- Test: `tests/e2e/date-vote.spec.ts` (new)

- [ ] **Step 1: Write the failing browser test**

```ts
test('the organiser offers two dates, a friend ticks one, and the organiser picks it', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByText('Vote on the date', { exact: true }).click();
  for (const day of [daysAhead(70), daysAhead(77)]) {
    await host.getByLabel('Start date').fill(day);
    await host.getByRole('button', { name: 'Add a date' }).click();
  }
  await expect(host.getByText(/^Date to be decided · 2 options/)).toBeVisible();
  await expectAccessible(host);
  await friend.goto(eventUrl);
  await friend.getByRole('button', { name: 'I can make it' }).last().click();
  await host.goto(eventUrl);
  await expect(host.getByText('1 can make it: Fariq')).toBeVisible();
  await host.getByRole('button', { name: 'Pick this date' }).last().click();
  await expect(host.getByText(`Date set to ${writtenWhen({ startDate: daysAhead(77) })}`)).toBeVisible();
  await expect(host.getByRole('button', { name: 'I can make it' })).toHaveCount(0);
});
```

- [ ] **Step 2:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/date-vote.spec.ts --trace off`. Expected: FAIL.

- [ ] **Step 3: Build the screens**
  - **Organiser with no vote:** a `<details>` with summary "Vote on the date", holding the Add a date form: `WhenFields` plus an **Add a date** button.
  - **With options:**
    - Each option shows its `eventWhenText`, "N can make it: names", an **I can make it** toggle (`aria-pressed`), and for the organiser **Pick this date** and **Remove**.
    - The add form stays below while there are fewer than 6 options.
  - **Header:** "Date to be decided · N options".
  - **After picking:** redirect to `?picked=1` and show `role="status"` "Date set to {eventWhenText}".
  - **Elsewhere:** tiles and the invitation and join pages use `eventWhenText`.

- [ ] **Step 4:** Run the whole browser suite. Expected: PASS.

- [ ] **Step 5: Ship Part 3.** Commit `feat: date vote screens`, then do the ship step.

---

## Part 4 — Payment reminders (§6.4)

### Task 9: Reminder rules and email

**Files:**
- Modify: `src/lib/db/schema.ts`, `src/lib/profiles.ts`, `src/lib/mail/log.ts` (`EmailKind` gains `'reminder'`), `src/lib/mail/templates.ts`
- Create: `drizzle/0006_*.sql` (generated), `src/lib/reminders.ts`
- Test: `tests/integration/reminders.test.ts` (new), `tests/unit/mail.test.ts`

**Interfaces:**
- **Columns:**
  - `billShares.remindedAt` (`reminded_at`, nullable) and `billShares.autoReminders` (`auto_reminders`, int, not null, default 0).
  - `profiles.autoRemindersOff` (`auto_reminders_off`, boolean, not null, default false).
- **`profiles.ts`:**
  - `getAutoReminders(db, userId): Promise<boolean>`: true unless turned off.
  - `setAutoReminders(db, actor, on: boolean): Promise<void>`: upserts the profile.
- **`templates.ts`:** `reminderEmail(input: { lines: { amountSen: number; payerName: string; billDescription: string; eventTitle: string; link: string; payDetails: string }[]; accountLink: string }): EmailContent`.
  - **Subject:** `Reminder: you owe ${formatAmount(sum)} on Kabooom`.
  - **Text:** one line per share, "RM 59.89 to Aina for Haidilao SS15 (Steamboat Night)", then its link and, when set, "How to pay Aina: …".
  - **Ending:** "Turn these reminders off on your Account page: {accountLink}".
  - **HTML:** the same, escaped.
- **`reminders.ts`:**
  - `REMIND_EVERY_DAYS = 3`, `MAX_AUTO_REMINDERS = 5`.
  - `interface ReminderDeps { db: Db; mailer: Mailer; baseUrl: string }`.
  - **`sendDueReminders(deps, now = new Date()): Promise<{ emails: number; shares: number }>`:**
    - **Claims** every due share (§6.4's conditions) in one `UPDATE bill_shares … FROM … RETURNING` that sets `reminded_at = now` and `auto_reminders + 1`.
    - **Sends** one `reminderEmail` per person.
    - **Logs** each email: `recordEmail`, kind `reminder`.
  - **`remindNow(deps, actor, billId, personKey, now = new Date()): Promise<void>`:**
    - Runs inside `withBillLock` and needs the payer or organiser.
    - The bill must be closed and the share `owed`.
    - Someone not on Kabooom gives `conflict('Only people on Kabooom can be reminded.')`.
    - `reminded_at` within 24 h gives `limitExceeded('Reminded today. You can remind again tomorrow.')`.
    - Otherwise it sends a one-line reminder and sets `reminded_at` (not `auto_reminders`).

- [ ] **Step 1: Write the failing tests** (`reminders.test.ts`, using a capture mailer and a fixed `now`)

Helper: close a bill and set its `closed_at` to `now − days`.

```ts
it('reminds people who still owe, three days after closing, then every three days, five times at most', async () => {
  …Fariq owes Aina RM 30.00 on a bill closed 4 days ago…
  expect(await sendDueReminders(deps, now)).toEqual({ emails: 1, shares: 1 });
  expect(await sendDueReminders(deps, now)).toEqual({ emails: 0, shares: 0 });
  expect(await sendDueReminders(deps, plusDays(now, 2))).toEqual({ emails: 0, shares: 0 });
  for (let i = 1; i <= 4; i++) expect((await sendDueReminders(deps, plusDays(now, 3 * i))).shares).toBe(1);
  expect((await sendDueReminders(deps, plusDays(now, 15))).shares).toBe(0);
  const mail = (await readCaptured(dir)).at(-1)!;
  expect(mail.subject).toBe('Reminder: you owe RM 30.00 on Kabooom');
  expect(mail.text).toContain('RM 30.00 to Aina for Haidilao SS15 (Steamboat Night)');
});

it('skips shares said to be paid, the payer\'s own share, people not on Kabooom, bills closed under 3 days ago, and anyone who turned reminders off', async () => { … });

it('sends one email per person for everything they owe', async () => { …two bills → emails 1, shares 2… });

it('never reminds twice when the job runs twice at once', async () => {
  …one due share…
  const [a, b] = await Promise.all([sendDueReminders(deps, now), sendDueReminders(deps, now)]);
  expect(a.shares + b.shares).toBe(1);
});

it('lets the payer remind someone now, once a day', async () => {
  await remindNow(deps, aina, billId, memberKey(pid(fariq)), now);
  expect((await refusal(remindNow(deps, aina, billId, memberKey(pid(fariq)), plusHours(now, 5)))).message).toBe('Reminded today. You can remind again tomorrow.');
  expect((await refusal(remindNow(deps, fariq, billId, memberKey(pid(mei)), now))).kind).toBe('forbidden');
});
```

`tests/unit/mail.test.ts` gets a `reminderEmail` case covering the subject, the lines and HTML escaping.

- [ ] **Step 2:** Run `npm run db:generate` (expected: `0006_*.sql` adds the three columns), then the tests. Expected: FAIL.

- [ ] **Step 3: Implement as the Interfaces say.**

- [ ] **Step 4:** Run `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat: payment reminder rules and email`

### Task 10: The daily job, the Remind button and the Account switch

**Files:**
- Create: `src/pages/api/cron/reminders.ts`
- Modify:
  - `src/lib/session.ts` (`classifyPath('/api/cron/…')` → new access `'cron'`, which `decide` lets through)
  - `vercel.json` (`"crons": [{ "path": "/api/cron/reminders", "schedule": "0 1 * * *" }]`)
  - `src/actions/bills.ts` (op `remind`), `src/actions/account.ts` (`setReminders`)
  - `src/pages/events/[id]/bills/[billId]/index.astro`, `src/pages/account.astro`
  - `tests/e2e/server.mjs` (adds `CRON_SECRET: 'test-cron-secret'`)
  - `README.md` (reminders and `CRON_SECRET`)
- Test: `tests/unit/session.test.ts`, `tests/e2e/reminders.spec.ts` (new)

**Interfaces:**
- **`GET /api/cron/reminders`:**
  - Needs `Authorization: Bearer ${CRON_SECRET}`, compared in constant time. Anything else returns 401.
  - On success: `sendDueReminders` with `baseUrl = BETTER_AUTH_URL`, returning `200 {"emails":n,"shares":m}`.
- **`bills.act` op `remind`:** input `personKey`. Success redirects to the bill with `?reminded=1`, which shows the `role="status"` "Reminder sent."
- **Account:** a checkbox "Email me automatic reminders about money I owe", checked from `getAutoReminders`, with its own Save. It posts `account.setReminders` with input `{ autoReminders?: boolean }`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/session.test.ts
['/api/cron/reminders', 'cron'],   // classifyPath table
it('lets the cron job through without a session', () => expect(at('cron', null, '/api/cron/reminders')).toEqual(stay));
```

```ts
// tests/e2e/reminders.spec.ts
test('the daily job needs its secret', async ({ request }) => {
  expect((await request.get('/api/cron/reminders')).status()).toBe(401);
  const ok = await request.get('/api/cron/reminders', { headers: { Authorization: 'Bearer test-cron-secret' } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toHaveProperty('emails');
});

test('the payer reminds someone who hasn\'t paid', async ({ browser }) => {
  …organiser with a joined friend; an equal bill of RM 20 closed…
  await host.getByRole('button', { name: 'Remind Fariq' }).click();
  await expect(host.getByRole('status')).toHaveText('Reminder sent.');
  await host.getByRole('button', { name: 'Remind Fariq' }).click();
  await expect(host.getByText('Reminded today. You can remind again tomorrow.')).toBeVisible();
});

test('reminders can be turned off on the Account page', async ({ page }) => {
  …sign in, open /account, untick the box, Save, reload: unticked…
});
```

- [ ] **Step 2:** Run the unit and browser tests. Expected: FAIL.

- [ ] **Step 3: Implement, then set the live secret**
  - Implement as the Interfaces say.
  - Add `CRON_SECRET` to Vercel production through the Vercel connector: type `sensitive`, a fresh 32-byte random value. Never print it.

- [ ] **Step 4:** Run the whole suite. Expected: PASS.

- [ ] **Step 5: Ship Part 4.**
  - Commit `feat: daily payment reminders, a Remind button and a switch to turn them off`, then do the ship step.
  - Check that Vercel lists the cron job: `get_project` or the deployment's crons. That `/api/cron/reminders` without a secret answers 401 is checked live.
