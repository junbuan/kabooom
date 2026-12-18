# Kabooom: acting on the independent review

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
   - **F3 and #9.** Someone not on Kabooom still starts as Waiting (RSVP, decision 10). The To-do line and an **Approve all** button change; Approve all carries each row's expected amount and stops if any changed, like Approve.
   - **U9.** The "Copied" line stays in the page, because a live region that appears with its text is often not read out. It only stops reserving height while empty.
   - **U6 against U5.** Plain log lines are not underlined; a line that leads somewhere is a tappable row with an arrow.
4. **Emails about changes are on by default, with an opt-out** on the Account page (as for reminders), and are limited to what changes someone's plans or money: the date picked, the event's name, date or place changed, the event cancelled, a new organiser, a bill closed (your share), a payment marked as paid (to the payer), a meal sent back. Not answers, each meal, or plan edits. Nobody is emailed about their own action. They are sent after the change is saved and never make it fail. Each saved change that matters is one email per person; an edit of the plan alone sends none, and switching who may share the invite link is silent. There is no throttle: an organiser who edits the date five times sends five emails, which is their own doing and the people in the event need to know the latest date.
5. **Cancelling does not touch money.** A cancelled event takes no answers, invitations, joins, date votes or edits; bills on it can still be added and settled, since a cancelled trip may still leave a bill to split. It leaves Coming up and Invitations, stays in History marked Cancelled, can be deleted under the usual rule, and cannot be un-cancelled.
6. **The dot on the Activity icon** means "To do is not empty". It is worked out by a cheap check, not by building the whole list, and it must stay right after client-side navigation, where the nav is kept across pages.
7. **Dark mode follows the phone's or computer's setting** and has no switch. Emails stay light. *(Later changed at the owner's request: the personal site's light and dark button was added, and the setting is now what decides only until someone presses it. See `2026-12-08-theme-switch-design.md`. Emails still stay light.)*
8. **Hand over and delete account** keep the rule that no debt vanishes. Handing over needs a member who is Going; the old organiser stays in as a member and may leave once nothing ties them to money. Deleting an account **anonymises** the person rather than removing the rows, so closed bills and Activity keep their shape: the name becomes "Former member", the email an address mail can never reach (`deleted-<id>@deleted.invalid`), and sign-ins, Google link, pay details, QR code, their own Activity log and the email log to them are removed, and invitations sent to their address that nobody took are taken back. It is refused, with each event linked, while the person organises an event with other members or money is unsettled anywhere (for an event they organise alone, any unsettled share counts, as for deleting an event). Events they organise alone are deleted with them; every other event they leave, and its organiser sees "Former member left". Signing up again with the same address starts from nothing.
9. **#21.** The transfer slip and a netted view are built here; item-by-item receipt splitting was left for its own design, which has since been built (`2026-12-08-split-by-item-design.md`), and §6 says why it was kept apart. The owner was not asked: they had said "all", and the session's standing instruction was to carry on without further questions, so the recommendation in §6 was taken.

## 3. Goals, non-goals, anti-goals

**Goal:** every row of §4 is done, or explained, with a test where a test can pin it; works at 320 to 1920 px, with and without JavaScript, in light and dark.

**Non-goals**
- Changing how a bill is split, how shares are stored, or any sum of money.
- Editing a closed bill's shares.
- A push or WhatsApp channel; email and the in-app log only.
- Un-cancelling an event, or a dark-mode switch. *(The switch was added afterwards: `2026-12-08-theme-switch-design.md`.)*

**Anti-goals** (failures even if it technically works)
- **A change emailed to the wrong person**, to someone who opted out, or to the person who made it.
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
| 8 to 15 | Vote helpers, approval helpers, currency guard, double-submit, Events invitations, several ways to pay, members can invite, tame long lists | **Done.** Several ways to pay: "How to pay me" takes several lines, up to 600 characters. Members can invite: an organiser's switch on the edit form that shows members the invite link (not the email form). Long lists: a group of more than 12 people shows its first 10 and folds the rest behind "Show N more" (one or two hidden names would save no room), answer changes fold, History has Show older, 30 more at a time up to 300 |
| 16 | Installable app | **Done.** Manifest, icons, and a worker that only shows an offline page when a page can't be reached; it never stores anything signed in |
| 17 | Nav labels, skip link | **Done** (U15) |
| 18 | Dark mode | **Done** (§2.7) |
| 19 | Leave, remove, hand over, delete account | **Leave and remove already built; hand over and delete account done** (§2.8). Deleting an account anonymises, never removes, and is refused while it would hide a debt |
| 20 | Timezone label | **Done** (F12) |
| 21 | Netting, item-by-item, transfer slip | **Netted view and transfer slip done** (§6); **item-by-item splitting built afterwards, as its own design** (`2026-12-08-split-by-item-design.md`) |

## 5. Design notes the builder needs

- **Schema (additive migrations only).** `0012`: `events.submit_token` (U1; null for an event made without one). `0013`: `events.cancelled_at` (null: active), `events.members_can_invite` (default false), `profiles.notices_off` (default false), `email_log.bill_id` (for nudges). `0014`: `bill_slips` (the transfer slip, #21). No other table changes. Email kinds are text, so `notice` and `nudge` need no migration.
- **Who hears about an event's changes:** its members (answered, not left) and people invited who have an account; never the organiser's own action, never someone whose invitation has no account (they have only the first email's link).
- **Activity kinds added:** `event_cancelled`, `organiser_changed`. Existing kinds `event_edited`, `date_picked`, `date_option_added` reach the whole audience; `date_option_removed` reaches the organiser and whoever had ticked that date.
- **The dot.** `hasTodo` runs the cheap checks for invitations, payments to confirm, meals to approve and dates to tick together; only when none holds, and the person is on an open bill or owes, does it fall back to `listTodo`. It can therefore never disagree with `listTodo(...).length > 0`; a test pins that. The layout carries the answer on `<main data-todo>`; the nav script reads it after each page swap.
- **Emails.** `deliverNotices` takes plain descriptions of who and what, looks up addresses and opt-outs itself, logs each send (kind `notice`), batches three at a time and swallows failures.
- **Locks in `deleteAccount`.** The order every rule uses (each event, then the people in them, then their bills, all "for no key update"), and then the account's own row last, "for update": its address is about to change, which only the whole row's lock allows, and taking that first would make it wait for a rule that holds an event and is about to write a line for this person.
- **Cancelling** also reaches: the invite and join pages ("This event was cancelled"), `listEventsForUser`, the calendar file (none), tiles and the event page (a Cancelled tag).
- **Calendar file.** All-day: `DTEND` is the day after the last day (the stored end is the start of the last day). Timed with no end: one hour. Times in UTC; text escaped; lines folded at 75 octets; CRLF.
- **Worker.** Scope `/`; installs one offline page; on a failed *navigation by GET* only, answers with it; touches no other request, and leaves a form that was sent to the browser, which can bring the person back to what they typed. The browser tests block it everywhere except `tests/e2e/offline.spec.ts`.
- **Dark palette.** New values for every token, each pinned in `tokens.test.ts` with its contrast, light unchanged; shadows are drawn in `--shadow-rgb`, olive in light and black in dark; `theme-color` has a light and a dark value, and `color-scheme: light dark` lets native controls follow; the payment QR keeps its white box; Google's sign-in button takes Google's own dark variant. `npm run test:e2e:dark` runs every browser test, accessibility scans included, in dark; `tests/e2e/dark.spec.ts` always does for a few pages.

## 6. The three large items of #21

The review lists them "for completeness", as earlier non-goals and as a week or more each. The plan was to ask the owner once which to build. The session's standing instruction was to carry on without further questions, so the recommendation was taken: build the two that are about *seeing* and *proving* money without changing how it is recorded, and leave the one that changes how a bill is split.

- **Fewest-payments netting: a netted view, built.** Two people who owe each other on different bills or events see the difference ("Fariq owes you RM 20.00: RM 50.00 owed to you, less RM 30.00 you owe") on Home and on an event's Bills page, with the hint to pay it once and then mark each bill paid. It is display only: every share is still paid on its own bill, so no record changes. It is *not* the group-wide "fewest transfers" algorithm, which would send money to people who aren't owed it by the one paying, and the bills have no place to record that. People who aren't on Kabooom can't be told apart across bills, so they are left out of the Home view. (`src/lib/bills/net.ts`)
- **Upload a transfer slip, built.** "I've paid" takes an optional photo, shrunk on the phone like a receipt and checked on the server by its bytes and size. The payer, the organiser and the sender may see it, at an address that is never kept by a browser. It is deleted when the payer answers (**Got it** or **Not yet**), so a bank slip, which can show an account number, is held no longer than it is wanted. (`bill_slips`, migration `0014`; `src/lib/bills/settle.ts`, `read.ts`; `slip.ts` route)
- **Item-by-item receipt splitting: not built in this round, built afterwards.** It is its own design, `2026-12-08-split-by-item-design.md`. The reasons below are why it was left out of this round and why it needed its own design.
  
  (Left out of this round:) It changes the model, not a screen: a bill gains lines, each line is shared among some of the people, the service charge and tax follow the lines, and every rule that reads a "meal" (approving, sending back, closing, the split arithmetic) would need a third way to get one. It also needs the receipt reader to return lines rather than a total, and the only reader that can run here is the fake one, so its accuracy can't be checked. Done as a calculator that fills in each person's meal it would be the smallest version, but it would still need its own design for sharing a line three ways to the sen, for editing a line after meals are approved, and for what a person sees when their meal is computed for them. It deserves its own spec rather than a corner of this one.

## 7. How it ships

Tiers, each ending with the unit, component and integration tests, the type check and the browser tests for what it touched, then a commit and a push to `claude/awesome-ride-gzmbea` (only): fix-first; layout glitches; notifications; organiser tools and cancel; do-next; nice-to-have; #21; then the README, the landing page and the findings table. No pull request unless the owner asks.

## 8. Left to the builder

Wording of the new messages (in the house style: plain, no assumed pronouns); where each new control sits within its page; the exact dark values, provided the contrasts in `tokens.test.ts` hold.
