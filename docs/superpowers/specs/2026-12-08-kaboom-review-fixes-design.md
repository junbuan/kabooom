# Kaboom: acting on the independent review

**Status:** the owner's whole instruction was "read through the review & suggestions and apply all the suggestions into the website". They did not choose between approaches or answer questions, so every decision below is *(my call)* and open to being overruled. Where a suggestion collides with a rule an earlier design set on purpose, this document says so and follows the suggestion's intent. The disposition of every finding is in §4.

**Builds on:** `review&suggestion.md` (the review, of commit `1e20201`), and every earlier spec in this folder, cited as "RSVP §n", "Activity §n", "Bill split §n", "Currencies §n", "Phase 1 §n".

**Out of date in the review.** `main` gained leave, remove, auto-removal of "Can't go" and the Bills dashboard after the reviewed commit. F10, and the leave/remove half of suggestion 19, are therefore already built.

## 1. Intent

The review found no data or money loss, and a long list of ways the site leaves people uninformed, stuck or squinting: it never says that something changed or is waiting; a payer can reach a dead end; organisers have few tools; and a dozen layouts are slightly off. This work closes that list, so a friend always knows what is waiting on them, an organiser can chase and fix, and nothing looks broken on any screen.

## 2. Decisions

1. **Everything in the review is in scope**, in the review's own order: fix-first, layout glitches, do-first, do-next, nice-to-have, then the three large items of #21. Whatever is not done is named, with why, in §4.
2. **Earlier "non-goals" are reversed where the review asks.** Emails about changes (RSVP §3), dots on the nav (Activity §3), cancelling (Phase 1 §4.2) and calendar export (Phase 1 §4.2) were each left out of an earlier slice, not forbidden for good. The review asks for them and the owner said "all".
3. **Where the review's literal fix would break a rule, follow the intent** (all *(my call)*):
   - **F7, "hide RSVP once past".** Answers stay open after an event on purpose: bills are split afterwards and only people Going are on them (`setAnswer`; "whatever their date", `events.ts` `listEventsForUser`). A past event gets an **Ended** marker and no "Vote on the date" button, nothing else.
   - **F1 and #2, "allow late adds".** Closing stores the shares so nothing can change them later, and reopening stops once someone pays (Bill split §6.7). Shares stay untouched. The page says why the bill is locked and offers one tap to **add a bill for the difference**, with the description and currency filled in.
   - **F3 and #9.** Someone not on Kaboom still starts as Waiting (RSVP, decision 10). The To-do line and an **Approve all** button change; Approve all carries each row's expected amount and stops if any changed, like Approve.
   - **U9.** The "Copied" line stays in the page, because a live region that appears with its text is often not read out. It only stops reserving height while empty.
   - **U6 against U5.** Plain log lines are not underlined; a line that leads somewhere is a tappable row with an arrow.
4. **Emails about changes are on by default, with an opt-out** on the Account page (as for reminders), and are limited to what changes someone's plans or money: the date picked, the event's name, date or place changed, the event cancelled, a new organiser, a bill closed (your share), a payment marked as paid (to the payer), a meal sent back. Not answers, each meal, or plan edits. Nobody is emailed about their own action. They are sent after the change is saved and never make it fail; one recipient gets at most one "changed" email per event per 30 minutes.
5. **Cancelling does not touch money.** A cancelled event takes no answers, invitations, joins, date votes or edits; bills on it can still be added and settled, since a cancelled trip may still leave a bill to split. It leaves Coming up and Invitations, stays in History marked Cancelled, can be deleted under the usual rule, and cannot be un-cancelled.
6. **The dot on the Activity icon** means "To do is not empty". It is worked out by a cheap check, not by building the whole list, and it must stay right after client-side navigation, where the nav is kept across pages.
7. **Dark mode follows the phone's or computer's setting** and has no switch. Emails stay light.
8. **Hand over and delete account** keep the rule that no debt vanishes. Handing over needs a member who is Going. Deleting an account blanks the person's name, email and sign-in rather than removing the rows, so closed bills keep their shape, and is refused while the person organises an event with other members or has money unsettled anywhere. Events they organise alone are deleted with them.
9. **#21.** Decided after the rest ships: see §6.

## 3. Goals, non-goals, anti-goals

**Goal:** every row of §4 is done, or explained, with a test where a test can pin it; works at 320 to 1920 px, with and without JavaScript, in light and dark.

**Non-goals**
- Changing how a bill is split, how shares are stored, or any sum of money.
- Editing a closed bill's shares.
- A push or WhatsApp channel; email and the in-app log only.
- Un-cancelling an event, or a dark-mode switch.

**Anti-goals** (failures even if it technically works)
- **A change emailed to the wrong person**, to someone who opted out, to the person who made it, or in a flood (an organiser editing five times).
- **An action failing because an email did.**
- **Signed-in HTML cached for the next person on the device**, by the browser or by the offline page's worker.
- **A debt that vanishes**: leaving, removing, handing over, cancelling or deleting an account while money is unsettled.
- **A deadlock.** The recent fixes (PRs 1 and 2) cost three commits; every new rule takes locks in the order event, then person, then bills, at the weaker level ("for no key update").
- **A migration that breaks the running site.** New columns are added with defaults or as nullable; nothing is dropped or renamed.
- **A page wider than the screen**, a tap target under 44 px, or lower contrast than before.

## 4. Every finding, and what happens to it

| ID | What | Disposition |
|---|---|---|
| U1 | Double-tap makes two events | **Done.** The page disables a form's buttons after the first send, and each New event form carries its own token: `createEvent` gives back the event a token already made, under a per-person lock, so a second request that gets through is harmless too |
| U2 | Back after sign-out shows Account | **Done.** `Cache-Control: no-store` on every response for someone signed in, proved by a real Back press in a browser |
| U3 | Bill page wider than a phone | **Done.** `overflow-wrap: anywhere` on the back link; 574 px becomes 390 px |
| U4 | End time jumps | **Done.** Field pairs align to the top |
| U5 | Plan links look like text | **Done.** Links inside the plan are underlined and coloured |
| U6 | Activity is a wall of underlines | **Done.** Tappable rows, and a person's consecutive answer changes in an event fold into the latest |
| U7 | Events says "Nothing coming up" | **Done** (also #12): an Invitations section on Events |
| U8, U9, U10, U11, U12 | Padding, gap, "Everyone:", unaligned rows, wide-screen rail | **Done.** The rail follows the content column |
| U13 | `AbortError` on every nav tap | **Done.** The skipped transition's other promises are handled; the console is checked in a browser test |
| U14 | Tap targets under 44 px | **Done** |
| U15 | No skip link, no phone labels | **Done** (also #17): a skip link, and text under the nav icons on phones, with the page's bottom padding following the taller nav |
| U16 | Answer buttons float below the card | **No change.** The review calls it fine as is |
| F1 | Closed-bill dead end | **Done, deviating** (§2.3): explanation plus a prefilled new bill |
| F2 | Next bill starts in the last currency | **Done.** The form says so beside the currency, with Change |
| F3 | Payer approves the guest she typed | **Done, rule kept** (§2.3) |
| F4 | Photo replaces a typed total | **Done.** A typed total stays; the page offers the receipt's total |
| F5 | Date vote: no confirms, no leader | **Done** (also #8) |
| F6 | Pending invitations can't be resent or removed | **Done** (also #3) |
| F7 | A past event looks upcoming | **Done, deviating** (§2.3): Ended marker only |
| F8 | No Cancel event | **Done** (also #7) |
| F9 | Forwarded invitation | **No change.** Information only |
| F10 | Full event, no remove tool | **Already built** (leave and remove); handing over is #19 |
| F11 | History stops at 30 | **Done** (also #15): Show older |
| F12 | Times have no label | **Done** (also #20): "Malaysian time (MYT)" under the When fields and on the event page |
| 1 | Tell people when things change | **Done** (§2.4, §2.6): lines for every member, the dot, and the emails |
| 2 | A way out of a closed bill | **Done, deviating** (§2.3) |
| 3 | Resend, remove, nudge; meal reminders | **Done.** Resend (10 minutes apart, counted in the daily 100), Remove, and Nudge everyone. A payer can email someone who hasn't entered a meal, once a day |
| 4 | Chase guests; remind everyone | **Done.** A message to copy or share for each guest, and Remind everyone unpaid |
| 5 | Invite prompt after creating | **Done.** While you are the only member, the invite sections come first, headed "Invite your friends" |
| 6 | Map link; add to calendar | **Done.** A Google Maps search link; an `.ics` file for members, not while the date is being voted on or after cancelling |
| 7 | Cancel event; Ended marker | **Done** (§2.5) |
| 8 to 15 | Vote helpers, approval helpers, currency guard, double-submit, Events invitations, several ways to pay, members can invite, tame long lists | **Done.** Several ways to pay: "How to pay me" takes several lines, up to 600 characters. Members can invite: an organiser's switch on the edit form that shows members the invite link (not the email form). Long lists: members collapse after 10, answer changes fold, History has Show older |
| 16 | Installable app | **Done.** Manifest, icons, and a worker that only shows an offline page when a page can't be reached; it never stores anything signed in |
| 17 | Nav labels, skip link | **Done** (U15) |
| 18 | Dark mode | **Done** (§2.7) |
| 19 | Leave, remove, hand over, delete account | **Leave and remove already built; hand over and delete account done** (§2.8) |
| 20 | Timezone label | **Done** (F12) |
| 21 | Netting, item-by-item, transfer slip | **Decided after the rest** (§6) |

## 5. Design notes the builder needs

- **Schema (additive migrations only).** `events.submit_token` (U1; null for an event made without one), `events.cancelled_at` (null: active), `events.members_can_invite` (default false), `profiles.notices_off` (default false). No other table changes for items 1 to 20. Email kinds are text, so `notice` needs no migration.
- **Who hears about an event's changes:** its members (answered, not left) and people invited who have an account; never the organiser's own action, never someone whose invitation has no account (they have only the first email's link).
- **Activity kinds added:** `event_cancelled`, `organiser_changed`, `invite_removed` (organiser only). Existing kinds `event_edited`, `date_picked`, `date_option_added` reach the whole audience; `date_option_removed` reaches the organiser and whoever had ticked that date.
- **The dot.** `hasTodo` runs the cheap checks for invitations, payments to confirm, meals to approve and dates to tick together; only when none holds, and the person is on an open bill or owes, does it fall back to `listTodo`. It can therefore never disagree with `listTodo(...).length > 0`; a test pins that. The layout carries the answer on `<main data-todo>`; the nav script reads it after each page swap.
- **Emails.** `deliverNotices` takes plain descriptions of who and what, looks up addresses and opt-outs itself, logs each send (kind `notice`, with the recipient's place in the event so the 30-minute limit can be checked), batches three at a time and swallows failures.
- **Cancelling** also reaches: the invite and join pages ("This event was cancelled"), `listEventsForUser`, the calendar file (none), tiles and the event page (a Cancelled tag).
- **Calendar file.** All-day: `DTEND` is the day after the last day (the stored end is the start of the last day). Timed with no end: one hour. Times in UTC; text escaped; lines folded at 75 octets; CRLF.
- **Worker.** Scope `/`; installs one offline page; on a failed *navigation* only, answers with it; touches no other request.
- **Dark palette.** New values for every token, each pinned in `tokens.test.ts` with its contrast, light unchanged; shadows that use the ink colour get dark versions; `theme-color` has a light and a dark value; the QR background and Google's button stay white. The accessibility scan runs in both schemes.

## 6. The three large items of #21

The review lists them "for completeness", as earlier non-goals and as a week or more each: **uploading a transfer slip**, **fewest-payments netting across bills**, **item-by-item receipt splitting**. The first two touch how debts are recorded; the third needs the receipt reader to return lines, and the only reader that can run here is the fake one, so its accuracy can't be checked. They are done last, and the owner is asked once which to build, with a recommendation, after everything above has shipped on the branch.

## 7. How it ships

Tiers, each ending with the unit, component and integration tests, the type check and the browser tests for what it touched, then a commit and a push to `claude/awesome-ride-gzmbea` (only): fix-first; layout glitches; notifications; organiser tools and cancel; do-next; nice-to-have; #21; then the README, the landing page and the findings table. No pull request unless the owner asks.

## 8. Left to the builder

Wording of the new messages (in the house style: plain, no assumed pronouns); where each new control sits within its page; the exact dark values, provided the contrasts in `tokens.test.ts` hold.
