# Kabooom — review & suggestions

An independent review of the Kabooom website: the user cases I ran, the UI oddities I found, and what I'd add or change, with a prioritised quality-of-life list.

**Reviewed:** 7 Dec 2026 · repo `junbuan/outing-website`, branch `claude/cool-edison-9l36mx`, commit `1e20201` ("fix: the six minors left from the currencies review").
**The app's code was not changed.** This file is the only addition. Scripts, logs and screenshots are in `/tmp/claude-0/s/801719703901/scratchpad/` (a scratch folder).

**Freshness note (added at merge time).** This review is of commit `1e20201`; file and line references are to that commit. `main` has since gained pull requests #1 and #2 (12 commits): **Leave event**, an organiser **Remove** button, automatic removal of "Can't go" people on the morning of an event, a **Bills dashboard** (`/events/:id/bills`), and database-deadlock fixes. That makes **F10** and the "leave an event, remove a member" part of **§4 #19** out of date (handing over the organiser and deleting an account are still missing), and the event page's new controls may touch **F6** and **F8**. I did not re-test anything against the newer code. The diff does not touch the files behind most of the other findings (for example `global.css`, `morph.ts`, `bills/new.astro`, the bill page), but some line numbers have probably shifted.

**Contents**
0. How I tested, and how to read this
1. Summary: fix first, add first, the 12 cases at a glance
2. Review: the user cases I ran
3. Review: UI abnormalities and rough edges
4. Suggestions: quality-of-life list (prioritised)
5. Review: what already works well
6. Findings I checked and dropped
7. What I did not test
8. Where the evidence is

---

## 0. How I tested, and how to read this

**Setup.** I built the app from the repo and ran it the way the repo's own browser tests do (`tests/e2e/server.mjs`): a clean Postgres 16 database, sign-in codes and emails captured to files instead of sent, and the repo's built-in fakes for receipt reading and exchange rates. I drove it with Playwright/Chromium as invented people (Aina, Ben, Chloe, Dev, Eli, Faye, plus a guest "Uncle Tan"), each in their own browser session, on phone-sized and desktop-sized screens.

**Coverage.** 8 screen widths (320, 390, 768, 1024, 1148, 1150, 1280, 1920 px) and 72 page-and-width combinations checked for sideways overflow, clipped text and the nav overlapping content; keyboard order; double-submit; back-button after sign-out; offline; OS dark mode and reduced motion; the reminder cron endpoint; an automated axe accessibility audit (WCAG 2.2 AA + best-practice) on 13 pages.

**Evidence tags used on every finding**

| Tag | Meaning |
|---|---|
| **[Seen]** | I saw it happen in the running app. The viewport, steps and a file are given. |
| **[Code]** | Inferred from reading the source; I did not see it on screen. File and line given. |
| **[Spec]** | Your own README / design docs already say so (planned, deferred, or a deliberate choice). |

**Severity.** High = loses data or money, or blocks a core task. Medium = a dead end, or risky/confusing for many people. Low = polish or a rare edge case. **I found no High issues**: in every scenario I ran, nothing was lost and every split added up to the sen.

**Screenshots.** S1–S6 are the six I picked as most telling (re-shot at 2× in `/tmp/claude-0/s/801719703901/scratchpad/send/`). The two long ones (S3, S5) were captured with the floating nav pill hidden, because a full-page capture would otherwise paint the fixed pill in the middle of the page — that overlap is a capture artefact, not a bug. S4 is a normal screen-sized frame, so the pill is where a real user sees it. **Test-data note:** S3, S5 and S6 show "Steamboat Night", which I moved to Mon 7 Dec (a past date on the app's clock) for the History test, and the event-page and Home screens in S3/S6 therefore show a past event. That is why S3 has no upcoming date; it is used for U5, U9, F7 and §4 #5. In S6, the other invitation, Penang weekend (8 Jan 2027), is a genuine future event.

**Limits.** See §7. The big ones: emulated phones in desktop Chromium (not real iOS/Android), fake receipt reader and fake exchange rates, no real email delivery, invented data.

---

## 1. Summary

**Verdict.** For a first version this is unusually careful. The money maths is exact, the guard rails are thoughtful (a stale-approval check, plain-language refusals, a "Reopen" rule), pages hold up from 320 px to 1920 px, and the automated accessibility audit came back clean. The weak spots are not about correctness. They are about **awareness** (the app almost never tells a friend that something changed or is waiting for them), **organiser tooling** (few ways to chase people, and one dead end after a bill closes), and a **dozen small layout glitches**.

**Fix first (bugs and traps)**
1. Double-tapping *Create event* creates two events (U1).
2. After *Sign out*, the browser Back button shows the Account page again, with name and email (U2).
3. After a bill is closed and one friend has paid, the payer has no way to fix a mistake and is not told why (F1).
4. A new bill quietly starts in the previous bill's currency, so a local receipt can become "CHF 60 = RM 294" (F2).
5. Links in an event's Plan look exactly like plain text, so nobody will tap them (U5).

**Most visible layout oddities:** the End-time box jumping when End date errors (U4, S1); the bill page wider than a phone when the event title is one long unbroken word (U3, S2); the Events tab saying "Nothing coming up." while Home shows invitations (U7, S6); the Activity log reading as a wall of underlined links (U6, S4); a closed bill's "Everyone:" heading with its stray colon and uneven rows (U10, S5); the nav sitting about 360 px away from the content at 1920 px (U12).

**Add first (quality of life)**
1. Tell people when things change or wait on them, and put a dot on the Activity icon (§4 #1).
2. Give the payer a way out after a bill is closed and someone has paid (§4 #2).
3. Give the organiser nudge / resend / remove tools for pending invites (§4 #3).
4. Let the payer chase guests who aren't on Kabooom with a copy-and-send message (§4 #4).
5. Prompt "Invite your friends" straight after creating an event (§4 #5).
6. Map link for the place, add-to-calendar, and a real "Cancel event" (§4 #6–7).
7. Smaller ones: highlight the leading date in a vote and confirm removals, "Approve all", invitations on the Events tab, several ways to pay, collapsible member lists, an installable app, dark mode (§4 #8–18).

**The 12 cases at a glance** (details in §2)
1. **Stranger signs in on a phone** (wrong code, pasted codes with spaces or hyphens, bad URLs): smooth.
2. **First-time organiser** creates and edits an event, invites by email: works, with a few oddities.
3. **Friend invited by email** changes their answer back and forth: smooth, but every flip becomes its own Activity line.
4. **Friend joins from a WhatsApp invite link:** worked first time.
5. **Someone who said "Can't go" opens the bill:** gets a clear "you're not on this bill" message.
6. **Invited friend who never answers:** sees the right things, but the Events tab says "Nothing coming up" while Home shows invitations.
7. **Full dinner bill** (scan, meals, approve, close, pay, remind): correct to the sen (RM 93.57 + 88.37 + 67.57 + 25.99 = RM 275.50), with good guard rails.
8. **Date vote with 6 options:** works, but no confirmation on Remove or Pick, no highlight of the leading date, and nobody is told when the date is picked.
9. **Trip abroad** (CHF and JPY, equal split, a member-paid bill): handled well, with one default-currency trap.
10. **Big messy group** (27 people, 80-character title, 4,000-character plan): everything wraps except one spot.
11. **Organiser housekeeping** (reminders, editing, deleting with money owed): sensible refusals, but editing an event tells nobody.
12. **Devices and habits** (320 to 1920 px, keyboard, double-tap, Back after sign-out, offline, dark mode): 0 of 72 layouts overflowed; the automated accessibility audit was clean.

---

## 2. Review: the user cases I ran

| # | Person and goal | What they did | Result |
|---|---|---|---|
| C1 | **Faye**, a stranger on a phone | Landing → sign in with emailed code → pick a display name → empty Home. Also: wrong code, pasted codes written `123 456`, `123-456` and with a non-breaking space, made-up URLs, and the sign-in page loaded with JavaScript off (screenshot only; I did not complete a no-JavaScript sign-in) | Smooth. Wrong code gives a clear message; all three paste styles are accepted; bad URLs give tidy 404 pages. Files: `/tmp/claude-0/s/801719703901/scratchpad/shots/02-signin-wrong-code-phone.png`, `/tmp/claude-0/s/801719703901/scratchpad/shots/05-bad--nope-phone.png`, `/tmp/claude-0/s/801719703901/scratchpad/shots/06-signin-nojs-phone.png` |
| C2 | **Aina**, first-time organiser | Creates "Steamboat Night" with place, plan (with links), times; trips the validation (end before start); edits it; invites by email (valid, invalid, duplicate, herself, a failed send → Retry); copies the invite link | Works. Oddities: End-time box shifts when End date errors (U4); Plan links look like text (U5); the invite boxes sit far below the fold (§4 #5); a double-tap makes two events (U1) |
| C3 | **Ben**, invited by email | Opens the invitation → signs in → answers Going, then Maybe, Can't go, Going again | Smooth. Home shows the invitation with answer buttons. Each answer flip becomes its own Activity line (U6) |
| C4 | **Chloe**, arrives from a WhatsApp group | Opens the invite link → signs in → lands in the event as Going | Works first time ("Chloe joined Steamboat Night through the invite link: Going."). Files: `/tmp/claude-0/s/801719703901/scratchpad/shots/26-join-landing-chloe-phone.png`, `/tmp/claude-0/s/801719703901/scratchpad/shots/27-join-after-signin-chloe-phone.png` |
| C5 | **Dev**, said Can't go, then opens the bill | Opens the bill page | Told "You're not on this bill. If you were there, change your answer to Going." A good plain-language guard. File: `/tmp/claude-0/s/801719703901/scratchpad/shots/40-bill-notgoing-dev-phone.png` |
| C6 | **Eli**, invited, hasn't answered | Opens the event, Home, Events tab | Sees only title/date/place and the answer buttons (correct). Home lists 2 invitations, the Events tab says "Nothing coming up." (U7) |
| C7 | **The whole bill** (Aina pays; Ben, Chloe, guest Uncle Tan) | Receipt photo → split by meal → everyone enters a meal → Aina approves; a stale approval is refused; one meal sent back with a note; guest added; bill closed; Ben "I've paid" → Aina "Got it"; Remind (2nd same-day tap refused); guest Mark paid / Undo | Correct and well guarded. Shares RM 93.57 + 88.37 + 67.57 + 25.99 = RM 275.50 exactly. Oddities: the payer must approve the guest she just typed (F3, a deliberate rule); closed-bill rows wrap unevenly (U10). Files: `/tmp/claude-0/s/801719703901/scratchpad/shots/44-bill-stale-approval-error-phone.png`, `/tmp/claude-0/s/801719703901/scratchpad/shots/45-bill-chloe-sentback-phone.png` |
| C8 | **Date vote** ("Penang weekend") | Six options (the maximum), Ben and Chloe tick, Aina removes an option Chloe ticked, then picks a date | Works. No confirmation on Remove or Pick, leader not highlighted (F5). Members are not told the date was picked (0 emails, nothing in Ben's Activity). File: `/tmp/claude-0/s/801719703901/scratchpad/shots/61-vote-6-options-aina-phone.png` |
| C9 | **A trip abroad** (foreign money, equal split) | CHF bill with today's rate and an override; a JPY bill with the rate service down; equal split across three people; Ben (a member) adds a bill he paid | Handled well: rate shown with source and date; override survives edits; no-rate fallback says "Couldn't look up today's rate. Type the amount in ringgit."; equal split RM 163.49 / 163.49 / 163.48. Trap: the next bill silently starts in the previous bill's currency (F2). Files: `/tmp/claude-0/s/801719703901/scratchpad/shots/97-bill-new-chf-phone.png`, `/tmp/claude-0/s/801719703901/scratchpad/shots/99-bill-new-jpy-norate-phone.png` |
| C10 | **A big messy group** | 80-character unbroken title, 120-character place, 4,000-character plan, 26 extra members with 50-character names (27 people with the organiser), one very long email, 60 old log lines, 33 past events | Everything wraps except the bill page's back link (U3). Activity paginates; History stops at 30 with a note; the event page is about 7,300 px tall on a phone (§4 #15). Files: `/tmp/claude-0/s/801719703901/scratchpad/shots/80-stress-event-phone.png`, `/tmp/claude-0/s/801719703901/scratchpad/shots/81-invite-list-long-email-phone.png` |
| C11 | **Organiser housekeeping** | Reminder cron; edit an event; delete an event with money owed; delete a clean one | Cron: 401 without the secret; after I aged a share by four days it sent one reminder email (I did not separately prove that a second run right after a real send stays quiet). Editing tells nobody. Delete refused with "Money is still owed on a bill here. Settle up first, then delete the event."; a clean delete asks for confirmation. File: `/tmp/claude-0/s/801719703901/scratchpad/shots/96-delete-refused-phone.png` |
| C12 | **Devices and habits** | Widths 320 → 1920; keyboard order; double-submit; Back after sign-out; offline; OS dark mode; reduced motion; axe | 0 of 72 page-and-width combinations flagged for overflow, clipping or nav overlap (the one overflow I found anywhere, U3, only appears with the long-title stress data). Axe: no violations. Findings U1, U2, U12, U15, §4 #16, #18 |

---

## 3. Review: UI abnormalities and rough edges

### 3.1 Bugs and visual glitches

| ID | Sev. | What is wrong | Where / how to see it | Evidence | Suggested fix |
|---|---|---|---|---|---|
| U1 | Medium | Double-tapping **Create event** makes two events. (Bills and invitations did **not** duplicate: 1 bill, 1 invite email.) | Phone 390. New event form → fill → double-click *Create event* | **[Seen]** two events with the same title in the DB | Disable the button after the first press, or ignore a repeat submit |
| U2 | Medium | After **Sign out**, the browser Back button shows the Account page again, with display name and email | Chromium, phone 390. Account → Sign out → Back | **[Seen]**; `GET /account` returns no `Cache-Control` header | Send `Cache-Control: no-store` on signed-in pages |
| U3 | Low–Med | The **bill page becomes wider than the phone** when the event's title is one long unbroken word (a pasted URL, say). The back link does not wrap, the page grows to 574 px on a 390 px screen, and the heading and member table run off the edge. The event page with the same title is fine | Phone 390. Event with an 80-character title → open any bill | **[Seen]** S2 (`/tmp/claude-0/s/801719703901/scratchpad/send/2-bill-page-wider-than-phone-long-title.png`). Cause isolated: shortening only the back link fixes it (width 574 → 390); shortening only the heading does not | `overflow-wrap: anywhere` on `.back-link` (global.css already does it for h1–h3) |
| U4 | Low | The **End time** box drops about 14 px and grows taller when **End date** shows its error | Phone 390 and desktop 1280. New event → End date before Start date → Create | **[Seen]** S1 (`/tmp/claude-0/s/801719703901/scratchpad/send/1-end-time-misaligned-phone.png`), desktop `/tmp/claude-0/s/801719703901/scratchpad/shots/11-eventnew-error-desktop.png` | Align the two columns to the top; keep the error under the pair |
| U5 | Low–Med | **Links in the Plan look like plain text.** Same colour (rgb 60,60,42), no underline, same weight as the words around them | Event page with a Plan containing URLs | **[Seen]** S3 (`/tmp/claude-0/s/801719703901/scratchpad/send/3-event-page-plan-links-invite-position-phone.png`); **[Code]** `src/styles/global.css:11` (`a { color: inherit; text-decoration: none }`). The README promises "its web links can be opened" | Underline / colour links inside `.plan-text` |
| U6 | Low | **Activity log reads as a wall of underlined links**, and every answer flip is its own line (Ben's three changes = three lines) | Phone 390, Activity | **[Seen]** S4 (`/tmp/claude-0/s/801719703901/scratchpad/send/4-activity-log-underlines-phone.png`), `/tmp/claude-0/s/801719703901/scratchpad/shots/29-activity-log-aina-phone.png` | Drop the underline on log rows; fold consecutive answer changes by one person into the latest |
| U7 | Low | **Events tab says "Nothing coming up."** for someone who has two pending invitations that Home does show | Phone 390, signed in as Eli → Home vs Events | **[Seen]** S6 (`/tmp/claude-0/s/801719703901/scratchpad/send/6-events-tab-vs-home-invited-friend.png`). One of the two invitations (Steamboat Night, Mon 7 Dec) is a past event that I moved into the past for the History test; Home lists invitations "whatever their date" on purpose, so people can still join and get onto a bill (`src/lib/events.ts:308`). The other, Penang weekend (8 Jan 2027), is in the future and is missing from Events as well. **[Code]** `src/pages/events/index.astro` reads only `lists.upcoming`, so by design Events holds what you host or have answered | Show invitations on Events too, or say "You have 2 invitations — see Home" |
| U8 | Low | Empty-state text ("Nothing coming up.") sits 4 px further right than its heading | Events tab, empty | **[Seen]** S6, right panel; **[Code]** `src/styles/pages.css:63` (`.empty { padding: 32px 4px }`) | Use 32px 0 |
| U9 | Low | A **~40 px gap** under *Copy link* before the helper sentence | Organiser's event page | **[Seen]** S3; **[Code]** `src/styles/pages.css:340` (`.link-status { min-height: 1.2em; flex-basis: 100% }`), a reserved line for the "Copied" message | Let it collapse and fade "Copied" in place |
| U10 | Low | Closed bill, payer's view: heading reads **"Everyone:"** with a colon (no other heading has one); rows wrap inconsistently (Aina one line, Chloe two, Uncle Tan one); amount is glued to the name ("Ben RM 88.37") | Phone 390, closed bill as payer | **[Seen]** S5 (`/tmp/claude-0/s/801719703901/scratchpad/send/5-closed-bill-rows-phone.png`) | "Everyone"; name left, amount right; actions always on one line or always below |
| U11 | Low | Open bill: "You're on this bill" and its link "I'm not on this bill" are 16 px out of line; each member row is ~100 px tall on a phone (status and action stacked) | Phone 390, open equal-split bill | **[Seen]** `/tmp/claude-0/s/801719703901/scratchpad/shots/130-bill-open-normal-phone.png` | Align on baseline; put the action beside the status |
| U12 | Low | On a 1920 px screen the nav rail sits ~360 px away from the content column | Desktop 1920, Home | **[Seen]** `/tmp/claude-0/s/801719703901/scratchpad/shots/70-matrix-home-wide.png` (rail at x≈88, content starts x≈450) | Centre rail + content as one unit, or cap the page width |
| U13 | Low | An uncaught `AbortError: Transition was skipped` appears in the console on **every** nav tap (6 of 6). Invisible to users, noisy for error monitoring | Any page → tap a nav icon | **[Seen]** console; **[Code]** `src/scripts/morph.ts:113` calls `skipTransition()` without handling the rejected promise | Attach a `.catch` to the transition's promises |
| U14 | Low | Tap targets under 44 px on phones: "All events" link on Home (71×23), "Payment details" summary on a bill (306×24), the Kabooom logo link on landing and sign-in (342×40) | Phone 390 | **[Seen]** layout probe | Add padding |
| U15 | Low | No skip-to-content link (four nav stops before the content on every page); nav icons show no text label on phones | Keyboard / phone | **[Seen]** tab order test; **[Code]** `src/components/Rail.astro`. Automated axe audit still found **no violations** | Add a skip link; optional labels under icons |
| U16 | Info | Invitation answer buttons on Home float below the card as separate pills rather than inside it | Phone 390, Home with an invitation | **[Seen]** S6 left panel; subjective | Fine as is; mention only for consistency |

### 3.2 Flow oddities (they work as built, but surprise people)

| ID | Sev. | What | Evidence | Suggestion |
|---|---|---|---|---|
| F1 | Medium | **Closed-bill dead end.** The payer forgot someone and a friend has already paid: no Reopen, no Edit, no Delete, no "add someone", and no sentence saying what to do | **[Seen]** S5 (`/tmp/claude-0/s/801719703901/scratchpad/send/5-closed-bill-rows-phone.png`): Ben has paid, and under the list there is no Reopen, Edit, Delete or add-person control and no explanation. A direct check agreed (Reopen 0, add-someone form 0, Edit 0, Delete 0, no explanatory text). **[Spec]** reopen is allowed only until someone pays | Say so on the page ("Ben has paid, so this bill is locked. Add a new bill for the difference."), ideally allow late adds |
| F2 | Medium | **The next bill silently starts in the previous bill's currency.** Ben's petrol receipt became "CHF 60.00 · RM 294.28" because the event's earlier bill was in CHF | **[Seen]** Home list in the trip scenario; **[Code]** `src/pages/events/[id]/bills/new.astro:30` ("a trip is usually spent in one") | Keep the default but show it loudly ("Currency: CHF — same as the last bill. Change") |
| F3 | Low | **The payer has to approve the guest she just typed.** After adding "Uncle Tan, RM 25" the row says *Waiting*, *Close bill* stays disabled ("1 person still needs approving or marking as not on this bill."), and the To-do reads "Uncle Tan entered RM 25.00 … Approve" although Aina typed it | **[Seen]** bill scenario; **[Code]** `src/lib/bills/write.ts:386-389`. **[Spec]** a deliberate, documented later decision: RSVP/dates/reminders design, decision 10, "People not on Kabooom start as Waiting … The payer taps Approve after checking, like everyone else." The *older* bill-split design (§6.3 and its table) still says guests are "approved at once", so that document is out of date | Keep the rule if you like it. Two cheap tweaks: fix the To-do wording (the payer typed it, not Uncle Tan), and offer "Approve all waiting" |
| F4 | Low | **Choosing a receipt photo replaces the Total you typed** (typed 150 → 275.50) but keeps "What it was". The status line does say "Read RM 275.50 … Check it before saving." | **[Seen]** | Only fill Total when it is empty, or ask |
| F5 | Low | **Date vote:** *Remove* has no confirmation and silently discards other people's ticks (removed an option Chloe had ticked: 6 → 5); *Pick this date* is immediate and ends the vote; the date with the most ticks is not highlighted | **[Seen]** `/tmp/claude-0/s/801719703901/scratchpad/shots/61-vote-6-options-aina-phone.png` and the vote scenario | Highlight the leader; confirm Remove when it has ticks |
| F6 | Low | **Pending invitations can't be resent or removed.** The list shows "Sent"; *Retry* appears only after a failed send | **[Seen]** `/tmp/claude-0/s/801719703901/scratchpad/shots/13-invite-mixed-phone.png`, S3; **[Spec]** Phase-1 design planned Resend and Remove, not built (no such action in `src/actions/events.ts`) | Build what the Phase-1 design describes |
| F7 | Low | **A past event looks like an upcoming one**: no "ended" marker, and the answer buttons, vote and invite sections remain | **[Seen]** S3 is the organiser page of a past event (Mon 7 Dec; the app's "today" was Tue 8 Dec): no "Ended" marker, and "Vote on the date" and both invite boxes are still there. For a member of a past event I also saw the answer buttons still present (earlier check, no screenshot kept). Home does label events in progress "Happening now" (`/tmp/claude-0/s/801719703901/scratchpad/shots/85-home-happening-now-phone.png`) | Add an "Ended" badge; hide RSVP / invite once past |
| F8 | Low | **Only "Delete event" exists**, and it is refused while money is owed. No "Cancel event", although the design docs describe a cancelled state | **[Seen]** `/tmp/claude-0/s/801719703901/scratchpad/shots/96-delete-refused-phone.png`; **[Code]** no cancel action in `src/actions/events.ts`; **[Spec]** Phase-1 design ("host can edit, cancel, resend and remove") | Build Cancel |
| F9 | Info | **A forwarded email invitation** can be claimed by whoever opens it first; the organiser still sees the original address as "Sent" | **[Seen]** forwarded-invite check | Fine for friends; just know it |
| F10 | Info | Event capacity is **50 people**; the join page for a full event says to ask the organiser to make room, but the organiser has no remove-member tool | **[Code]** `src/lib/invites.ts:17`, `src/lib/join-links.ts` | See §4 #19 |
| F11 | Info | History stops at **30 past events** and says so ("Only your 30 most recent past events are shown.") | **[Seen]** `/tmp/claude-0/s/801719703901/scratchpad/shots/84-history-phone.png`; **[Spec]** Phase-1 design | Optional "Show older" |
| F12 | Info | **All times are Malaysian time, with no label** | **[Code]** / **[Spec]** Phase-1 design | Add "MYT" only if you expect trips abroad |

---

## 4. Suggestions: quality-of-life list (prioritised)

Effort is my rough guess: S = hours, M = a day or two, L = a week or more. "In your docs?" says whether the idea is already planned, deferred, or deliberately ruled out. **Ruled-out items are listed because the evidence suggests revisiting them, not because they were missed.**

### Do first

| # | Idea | Why (evidence) | Who benefits | Effort | In your docs? |
|---|---|---|---|---|---|
| 1 | **Tell people when something changes or waits on them**: date picked or event edited; meal approved or sent back; bill closed ("you owe RM x"); "X says they've paid"; "a meal is waiting for you to approve". Plus a **dot on the Activity icon** when *To do* is not empty | **[Seen]** Ben was never told the date was picked or the place changed (0 emails, nothing in his Activity). Only three kinds of email exist (sign-in code 11, invitation 7, reminder 2 in my run). No badge on the nav | Ben, Dev, Eli, Chloe; Aina as payer | M (the dot: S) | **[Spec]** ruled out three times (RSVP/dates spec, Home/Events spec, Activity spec); bill-split spec lists "email notifications about bills" as later. Worth revisiting |
| 2 | **A way out after a bill is closed and someone has paid**: explain the lock, ideally allow adding a late person or correcting one share | F1 | Aina | M | New |
| 3 | **Chase tools for pending invites**: Resend, Remove, "nudge everyone who hasn't answered" with a cooldown; reminders for people who haven't entered a meal | F6; the invite list only says "Sent" | Aina, Eli | M | **[Spec]** Resend/Remove planned in Phase-1 design (not built); meal reminders are a stated non-goal |
| 4 | **Chase guests who aren't on Kabooom**: a *Copy message* / *Share…* button beside the payer's Remind (a guest has no email, so only *Mark paid* shows), and *Remind everyone unpaid* | **[Seen]** "Uncle Tan row buttons: [Mark paid]" | Aina, guests | S–M | New (WhatsApp/SMS sending is a non-goal; a message you copy is not) |
| 5 | **"Invite your friends" right after creating an event.** The invite boxes are below Plan, Bills and Members | **[Seen]** S3 and `/tmp/claude-0/s/801719703901/scratchpad/shots/12-event-organiser-phone.png`: the invite link starts roughly 950 px down on a brand-new event and 1,250 px down once bills and members exist (phone 390) | First-time organisers | S | New |
| 6 | **Make the place tappable (map search) and add "Add to calendar" (.ics)** | **[Seen]** S3: place is plain text, no calendar export | Everyone attending | S each | **[Spec]** map link planned in Phase-1 design (not built); calendar export explicitly out of scope for Phase 1 |
| 7 | **Cancel event**, and an **"Ended" marker** on past events | F7, F8 | Aina, Dev | M | **[Spec]** cancelled state is described in several specs but not built |

### Do next

| # | Idea | Why (evidence) | Who benefits | Effort | In your docs? |
|---|---|---|---|---|---|
| 8 | **Date-vote helpers**: highlight the leading date, show "3 of 5 have voted", confirm before removing an option that has ticks, confirm Pick | F5 | Aina, voters | S | New |
| 9 | **Approval helpers**: "Approve all waiting", and a clearer To-do line for guests the payer typed | F3; one tap per person today | Aina | S | "Approve all" is new. Guests starting as Waiting is a deliberate **[Spec]** choice (RSVP/dates/reminders design, decision 10), so only revisit it if the extra tap annoys people |
| 10 | **Currency guard**: show the chosen currency prominently; do not carry the last bill's currency in silently | F2 | Trip groups | S | New |
| 11 | **Double-submit guard** on Create event | U1 | Everyone on slow signal | S | New |
| 12 | **Events tab shows invitations** (or a count) | U7 | Invited friends | S | New |
| 13 | **More than one way to pay**: several methods or lines (today one line, max 200 characters) | **[Seen]** the "How to pay me" field is a single-line input with `maxlength=200` | Aina | M | New |
| 14 | **Let members pass on the invite link** (organiser toggle "Members can invite") | **[Seen]** members' event page has no invite box (tab order test) | Large groups | S–M | **[Spec]** design choice: invite is organiser-only |
| 15 | **Tame long lists**: collapse members after ~10, group answer flips in Activity, "Show older" in History | **[Seen]** stress event (27 people = a 7,300 px page on a phone); U6; F11 | Big groups, long-time users | S–M | The 30-event cap is **[Spec]** |

### Nice to have

| # | Idea | Why (evidence) | Effort | In your docs? |
|---|---|---|---|---|
| 16 | **Installable app**: web manifest + apple-touch-icon; a friendly offline page | **[Seen]** offline, tapping a link shows the browser's error page; **[Code]** only a favicon, og image and `theme-color` exist | S–M | New |
| 17 | **Text labels under the nav icons on phones; a skip link** | U15 | S | New |
| 18 | **Dark mode** | **[Seen]** with the OS in dark mode the site stays cream (`/tmp/claude-0/s/801719703901/scratchpad/shots/90-dark-mode-eventnew-phone.png`) | M | **[Spec]** deferred in the Phase-1 design |
| 19 | **Leave an event, remove a member, hand over organiser, delete my account** | **[Code]** no such actions; capacity is 50 | M–L | **[Spec]** transfer and account deletion are out of scope in Phase 1 |
| 20 | **A timezone label** ("MYT") if trips abroad matter | F12 | S | **[Spec]** deliberate choice |
| 21 | **Fewest-payments netting across bills, item-by-item receipt splitting, upload a transfer slip** | Home shows "You owe / Owed to you" un-netted | L | **[Spec]** deferred or non-goals — included for completeness |

**Already built, but I could not see it:** the **Share…** button beside *Copy link*. It is in the code (`src/scripts/share-link.ts`) and shows only where the browser supports the native share sheet. My desktop Chromium does not, so check it on a real phone.

---

## 5. Review: what already works well (don't regress these)

- **Forgiving input.** Totals such as `1,000.50` are accepted; sign-in codes can be pasted with spaces, hyphens or a non-breaking space; a bad photo gives "That photo can't be used. Try another." and the bill still saves.
- **Exact money.** By-meal shares add to the receipt to the sen (RM 93.57 + 88.37 + 67.57 + 25.99 = RM 275.50); equal split gives 163.49 / 163.49 / 163.48 on RM 490.46; Home's "Owed to you RM 93.56" matched the two unpaid shares.
- **Specific, friendly refusals.** "Ben changed this meal. Check it again."; "Reminded today. You can remind again tomorrow."; "Money is still owed on a bill here. Settle up first…"; "Couldn't look up today's rate. Type the amount in ringgit."
- **Safety rails.** Stale approvals are refused; reopen only until someone pays; the payer's own share starts as Paid; rate and capacity limits explain themselves.
- **Reminder cron.** 401 without the secret; once a share was old enough it sent exactly one reminder email, and the manual *Remind* button is limited to once a day.
- **Layout.** None of the 72 page-and-width combinations overflowed, clipped or had the nav overlap content (checked either side of the 1149/1150 px switch-over); with stress data, long emails, titles and plans wrap everywhere except U3.
- **Accessibility basics.** One `<h1>`, one `<main>`, one `<nav>`, `lang="en"`, labelled form fields; axe found no violations on 13 pages at phone and desktop sizes.
- **Activity** paginates ("Show older" / "Newest"); **Home** labels events in progress "Happening now".

---

## 6. Findings I checked and dropped (so you don't chase them)

- A floating nav pill painted over the middle of full-page screenshots: a capture artefact.
- Eli "landing on /" after clicking *Sign in to respond*: my script clicked before the redirect finished.
- *Close bill* disabled until the guest's meal is approved: intended (F3 is only about the wording and the extra step).
- "Unlabelled link" on the bill page: my probe read text hidden inside a collapsed `<details>`.
- Mid-transition frames showing the nav highlight off-centre: the highlight sliding, not a bug.

---

## 7. What I did not test

- **Real phones.** Everything was desktop Chromium with phone-sized screens. Not covered: iOS Safari / Android Chrome quirks, the camera-capture button, native date/time pickers, the Share… button, home-screen install.
- **Real services.** Receipt reading used a fixed fake total (so real Gemini accuracy is untested); exchange rates were faked; emails were captured, not delivered (so spam-folder and deliverability are untested); Google sign-in was not exercised.
- **Real people and real networks.** One offline check only; no slow-3G run; volumes capped at 26 extra members, 60 log lines, 33 past events.
- **Assistive technology.** Automated axe plus keyboard order only — no screen-reader session.
- **Production.** I ran the cron endpoint by hand; I did not look at the Vercel deployment or schedule.
- **Security.** This was a usability review, not a penetration test.

---

## 8. Where the evidence is

- **This file** is `review&suggestion.md` at the repository root. The `&` in the name needs quotes in a terminal.
- **The six screenshots (S1–S6)**, phone 390 px wide at 2×:

| | File | Shows |
|---|---|---|
| S1 | `/tmp/claude-0/s/801719703901/scratchpad/send/1-end-time-misaligned-phone.png` | End-time box jumps when End date errors (U4) |
| S2 | `/tmp/claude-0/s/801719703901/scratchpad/send/2-bill-page-wider-than-phone-long-title.png` | Bill page wider than the phone with a long event title (U3) |
| S3 | `/tmp/claude-0/s/801719703901/scratchpad/send/3-event-page-plan-links-invite-position-phone.png` | Plan links look like text, invite boxes far down, a past event with no "Ended" marker (U5, U9, F7, §4 #5) |
| S4 | `/tmp/claude-0/s/801719703901/scratchpad/send/4-activity-log-underlines-phone.png` | Activity log as a wall of underlined lines (U6) |
| S5 | `/tmp/claude-0/s/801719703901/scratchpad/send/5-closed-bill-rows-phone.png` | Closed-bill rows, "Everyone:", no way out after a payment (U10, F1) |
| S6 | `/tmp/claude-0/s/801719703901/scratchpad/send/6-events-tab-vs-home-invited-friend.png` | Events tab versus Home for an invited friend (U7) |

- **About 100 more screenshots** (1×) from every scenario: `/tmp/claude-0/s/801719703901/scratchpad/shots/`.
- **Scenario scripts and their printed results:** `lib.js`, `s01_visitor.js` … `s14_axe.js`, and `s04.log` … `s13.log`, all in `/tmp/claude-0/s/801719703901/scratchpad/`.
- **To re-run:** build the app and start it the way the repo's browser tests do (`tests/e2e/server.mjs`, port 4329, a throw-away `kabooom_e2e` database), then run the scripts in the scratch folder in numeric order, since later ones build on the events and bills earlier ones create. The app's real data is never touched.
- The scratch folder can be cleared when the session ends, so copy out anything you want to keep.
