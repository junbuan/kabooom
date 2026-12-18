# Acting on the review: Implementation Plan

**Goal:** every finding in `review&suggestion.md` is done, or explained, as the disposition table in the design says.

**Spec:** `docs/superpowers/specs/2026-12-08-kabooom-review-fixes-design.md` (cited as "Spec §n")

**Stack:** unchanged. Astro 7 (server output, actions), Drizzle 0.45 + Postgres, Zod 4, TypeScript, Vitest (unit, components, integration), Playwright (desktop and phone), Better Auth, nodemailer.

## Global constraints

- A task starts from a failing test where one can pin the behaviour (the review's own repro where it gave one), and ends with that test passing. Layout fixes are measured in a browser at 320, 390, 1149, 1150 and 1920 px, before and after.
- Every existing test passes unchanged unless a task names the edit. `npm run check` stays at 0 errors.
- The split arithmetic, stored shares and every sum of money are not touched.
- Migrations are additive (Tasks A2, C1 and G2: `0012`, `0013`, `0014`). No column is dropped, renamed or made stricter.
- Every new rule that changes more than one row locks the event first, then the person, then the bills, each "for no key update", as `membership.ts` and `events.ts` do; a test per rule uses `tests/integration/helpers/locks.ts`.
- Everything still works without JavaScript; scripts only add to it.
- Copy is plain and never assumes anyone's pronouns.
- Postgres stops between shell commands: commands that need it start with `bash scripts/setup-test-db.sh >/dev/null 2>&1;`. One Playwright run at a time, with `--trace off`.
- Commit messages end with the attribution lines the session was given. Push only to `claude/awesome-ride-gzmbea`; never force; no pull request unless the owner asks.

## How each part ships

After a part's last task: `npx astro check`; `npx vitest run`; the browser specs for the files it touched (the whole suite at the end of parts B, D, F and H); fix anything red; commit; `git push -u origin claude/awesome-ride-gzmbea`.

## Part A: fix first

- **A1 (U2).** `src/middleware.ts` sets `Cache-Control: no-store` on every response while `locals.user` is set, unless the response already carries its own. Test (`tests/e2e/session.spec.ts`): sign in, open Account, Sign out, press Back: the page doesn't show the name or email.
- **A2 (U1, #11).** `src/scripts/submit-once.ts` (disables a form's buttons a moment after the first send, ignores a second, undoes it when the page is restored); wired in `main.ts`. The New event form carries a token (`events.submit_token`, migration `0012`); `createEvent` takes a per-person advisory lock and gives back the event a token already made. Tests: `tests/unit/submit-once.test.ts`; `tests/integration/events.test.ts`; `tests/e2e/events.spec.ts` (a double-click leaves one event).
- **A3 (U5).** `.plan-text a` underlined and coloured. Test: computed style in `events.spec.ts`.
- **A4 (F1, #2).** The closed bill's page, for the payer and organiser, when it can't be reopened: a notice naming who has paid and saying the bill is locked, and **Add a bill for the difference** linking to `bills/new?extra=<bill id>`, which fills the description (`<description> (extra)`, within 80 characters) and the currency. Test: `tests/e2e/settle.spec.ts`.
- **A5 (F2, #10).** `BillForm` shows "Same currency as the last bill in this event (CHF). Change" when the currency was carried over. Test: `tests/e2e/currency.spec.ts`.

## Part B: layout and small fixes

- **B1.** U3 (back link wraps), U4 (field pairs align to the top), U8, U9, U10 ("Everyone", name left and amount right), U11, U14 (padding to 44 px). Test: a long-title event's bill page has no sideways scroll at 390 px.
- **B2 (U12).** The rail's `left` follows the 1376 px column on wide screens.
- **B3 (U13).** `src/scripts/morph.ts` handles the skipped transition's `ready` and `updateCallbackDone`. Tests: `tests/unit/morph.test.ts`; a browser test that nothing is logged as an uncaught error across a nav tap.
- **B4 (U6, #15 part).** Log rows that lead somewhere are tappable rows (`<a class="log-line">` with an arrow); `foldAnswerChanges` in `src/lib/activity-copy.ts` keeps only the latest of a person's consecutive answer changes in an event, saying how many. Tests: `tests/unit/activity-copy.test.ts`, `tests/e2e/activity.spec.ts`.
- **B5 (U7, #12).** Events shows an Invitations section above Coming up. Test: `tests/e2e/home.spec.ts`.
- **B6 (U15, #17).** A skip link and `id` on `<main>` in both layouts; text under the nav icons on phones; `.page`'s bottom padding follows. Tests: `tests/unit/rail.test.ts`, `tests/e2e/shell.spec.ts`.
- **B7 (F4, F12, #20).** A typed total is kept when a photo is read, and the status offers the receipt's total (`src/scripts/receipt.ts`); a "Times are Malaysian time (MYT)" line under the When fields and on the event page.

## Part C: telling people (#1)

- **C1.** Migration `0013`: `events.cancelled_at`, `events.members_can_invite`, `profiles.notices_off`. Generated with `npm run db:generate`.
- **C2.** An audience helper (`src/lib/events.ts`: `eventAudience`), and `updateEvent`, `pickDate`, `addDateOption`, `removeDateOption` write their lines to it. Tests: `tests/integration/activity-events.test.ts`, `date-vote.test.ts`.
- **C3.** `hasTodo` in `src/lib/todo.ts`; `AppLayout` puts `data-todo` on `<main>` and the dot on the nav's Activity link; `src/scripts/rail.ts` updates it after each swap. Tests: `tests/integration/todo.test.ts` (agrees with `listTodo` in every scenario the file builds), `tests/e2e/shell.spec.ts`.
- **C4.** `src/lib/notify.ts` (`deliverNotices`), `noticeEmail` in `src/lib/mail/templates.ts`, the opt-out ("Emails about changes") in `src/lib/account.ts`, `src/lib/profiles.ts` and the Account pages; `updateEvent`, `pickDate`, `closeBill`, `markIPaid`, `sendBack` (and, in Part D, cancel and hand over) return what to send and the actions deliver it. Tests: `tests/integration/notify.test.ts` (not the actor, not an opted-out person, a failing mailer changes nothing), `tests/unit/mail.test.ts`.

## Part D: organiser tools

- **D1 (#3, F6).** `retryInvite` becomes Resend for any pending invitation, at least 10 minutes after the last send (failed ones at once); `removeInvite`; `nudgeUnanswered`. Tests: `tests/integration/invites.test.ts`, `tests/e2e/events.spec.ts`.
- **D2 (#3, #4).** A **Message** for each guest to copy or share (`src/scripts/share-link.ts` gains a message mode), **Remind everyone unpaid** (`op: 'remindAll'`), and **Nudge** for someone who hasn't entered a meal (an email, once a day, kind `notice`). Tests: `tests/integration/reminders.test.ts`, `tests/e2e/settle.spec.ts`.
- **D3 (#5).** The event page, for an organiser who is the only member, puts the invite link and the email form first under "Invite your friends"; both move into an `InviteSections` component. Test: `tests/e2e/events.spec.ts`.
- **D4 (#6).** The place links to a Google Maps search; `src/lib/calendar.ts` builds the `.ics`; `src/pages/events/[id]/event.ics.ts` serves it to members. Tests: `tests/unit/calendar.test.ts`, `tests/e2e/events.spec.ts`.
- **D5 (#7, F7, F8).** `cancelEvent`, the Cancelled tag and notice, the refusals in `setAnswer`, `inviteByEmail`, `joinByLink`, `openInvite`, `addDateOption`, `pickDate`, `updateEvent`; History lists it; the Ended tag, no "Vote on the date" once over. Tests: `tests/integration/events.test.ts`, `tests/e2e/events.spec.ts`.

## Part E: do next

- **E1 (#8, F5).** `getDateVote` also gives each option's count, whether it leads, and how many have voted; the page shows them, and asks before Remove (when it has ticks) and Pick. Tests: `tests/integration/date-vote.test.ts`, `tests/e2e/date-vote.spec.ts`.
- **E2 (#9, F3).** `todoText` words a guest's approval as the payer's own; `approveAll` in `src/lib/bills/write.ts` with the expected amounts. Tests: `tests/integration/bills.test.ts`, `tests/unit/activity-copy.test.ts`.
- **E3 (#13).** "How to pay me" is a textarea (600 characters, line breaks kept) on Account, shown with line breaks on the bill and in the reminder email. Tests: `tests/unit/account.test.ts`, `tests/unit/mail.test.ts`.
- **E4 (#14).** The event form's "Members can share the invite link"; members see the link box (no Reset, no email form). Tests: `tests/integration/events.test.ts`, `tests/e2e/events.spec.ts`.
- **E5 (#15, F11).** Members collapse after 10 (`<details>`); History's **Show older**. Tests: `tests/integration/events.test.ts`, `tests/e2e/events.spec.ts`.

## Part F: nice to have

- **F1 (#16).** `public/manifest.webmanifest`, `public/icons/*`, `public/sw.js`, `public/offline.html`; `BaseHead` links them; `main.ts` registers the worker. Test: the manifest and worker are served, the worker's code never stores a non-offline request.
- **F2 (#18).** A dark palette in `tokens.css` under `prefers-color-scheme: dark`; `tokens.test.ts` pins it; shadows and `theme-color` follow; the accessibility scan runs in dark. Screenshots of every page in dark.
- **F3 (#19).** `handOverOrganiser` in `src/lib/membership.ts`, a **Hand over organising** control among the organiser's own (a choice of members who are Going), the Activity line `organiser_changed` and an email to the new organiser. Tests: `tests/integration/handover.test.ts`, `tests/e2e/membership.spec.ts`.
- **F4 (#19).** `deleteAccount` and `deletionBlockers` in `src/lib/account-deletion.ts`; Account lists what is in the way (each event linked) or offers a twice-confirmed button. Tests: `tests/integration/delete-account.test.ts`, `tests/unit/account-deletion.test.ts`, `tests/e2e/delete-account.spec.ts`.

## Part G: the three large items

Spec §6 says what was built and what was not.

- **G1 (#21, netting).** `src/lib/bills/net.ts` (`netBetweenPeople`, `listNetBalances`), `NetList` on Home and the event's Bills page. Tests: `tests/unit/net.test.ts`, `tests/integration/net.test.ts`, `tests/e2e/slips-and-net.spec.ts`.
- **G2 (#21, transfer slip).** Migration `0014` (`bill_slips`); `markIPaid` takes the photo, `confirmPaid` and `notYet` delete it; `getBillSlip`, the `slip` route, and the attach field and **View slip** on the bill page. Tests: `tests/integration/slips.test.ts`, `tests/e2e/slips-and-net.spec.ts`.
- **G3 (#21, item-by-item).** Left for its own design and built afterwards: `docs/superpowers/specs/2026-12-08-split-by-item-design.md` and its plan.

## Part H: finish

README ("What works today", "check by hand"); the landing page's features (its test names what it checks); the findings table in the final report; the whole suite, `astro check`, the accessibility scan in both schemes, and screenshots at 320, 390, 1149, 1150 and 1920 px of every page that changed.
