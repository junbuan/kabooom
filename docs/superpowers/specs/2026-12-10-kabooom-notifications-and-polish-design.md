# Kabooom: notifications, service charge and tax, legal pages, reminders, and a round of polish

2026-12-10. What was asked for (a numbered list of five musts, then "should" and "later" lists), what was built, the choices that were made on the way, and what was left out and why. The code is on the branch `claude/notifications-and-review-fixes`; nothing was merged to `main`.

## The five that were asked for

### 1. "Change the text log to notifications"

Activity became **Notifications** (`/notifications`; `/activity` goes on to it). It keeps what Activity had (the To do on top, then what friends did, newest first) and adds what a notification needs:

- **Unread.** `activity.read_at` (migration 0016, which marks every existing line read, so nobody opens the app to 300 "new" items). What a person did themselves is written already read. The bell in the nav counts the unread (up to "9+"), and a page counts as seen once it has been looked at: the script marks the lines read after the page has really been on screen; **Mark all as read** is a plain form for people without scripts.
- **Cards**, each with a picture for what it is about (event, people, bill, money, reminder), a tint and a dot while new, and a tap through.
- **"Show what I did too"** brings back the person's own lines, which are otherwise left out.

### 2. "After Gemini scans the bill, split the tax and service charge into everyone's share, and show how"

Gemini now reads the receipt's **service charge** and **tax** as well as the total (`bills.service_minor`, `bills.tax_minor`, migration 0017; both can be typed or corrected on the bill form). Nothing about *who owes what* changed: `split.ts` already shared the leftover over the total in proportion to meals, to the sen. What was added is **saying how**: `bills/breakdown.ts` (pure) turns a share into "meal RM 40.00 + service charge RM 4.00 + tax RM 2.64" using the same largest-remainder rounding, so the parts always add to the share exactly, and it never changes a share. It shows on the bill (top line, the hint under the meal box with an estimate, each closed share), in the email to whoever owes, and in the message to copy for someone not on Kabooom. A bill in another currency, or one whose numbers don't allow saying it honestly, says nothing rather than something wrong.

### 3. Privacy notice, terms, help, a way to reach the owner

`/privacy` (English) and `/privacy/ms` (Bahasa Malaysia: the PDPA 2010 s.7 asks for a notice in both), `/terms`, `/help` and `/contact`, linked from every footer, the sign-in page and the receipt photo box. They can be read signed out. The words live in `src/lib/docs/` as data; tests check that the two privacy notices say the same things and every link goes somewhere.

**These are written carefully and are not legal advice. A lawyer should read the privacy notice and terms, and a native Bahasa Malaysia speaker the translation, before they are relied on.** Two facts the notice states are worth the owner's own check: on Gemini's *free* tier, Google may use what it is sent to improve its products and a person may read it (turning on Cloud Billing for the key moves it to the "paid" terms, which do not), and the contact address comes from `CONTACT_EMAIL` (or the address in `MAIL_FROM`), which the owner must set to something they are happy to publish.

### 4. A reminder before the event

The daily job (the one that sends payment reminders, at 01:00 UTC) now also emails everyone going or maybe going to an event that starts **tomorrow**: when, where, the plan, a map link, who is going. It is written down before it is sent (`email_log`, a partial unique index), so a job delivered twice never sends one twice. A switch on the Account page turns it off (`profiles.event_reminders_off`, migration 0018), a muted event is skipped, and an event that was cancelled or whose date is still being voted on is skipped.

### 5. A shorter, warmer invite-link path

Opening a shared invite link now shows the three answers first, with the going-count and one line on what happens next. A tap on an answer is kept **in the browser** (not in the link) for an hour, through sign-in, and is sent once the person is in: so nothing joins anyone from just opening an address, and without scripts the answers are links to sign-in and the person taps again after.

## The "should" list

| # | What | Where it is |
|---|------|-------------|
| 4 | WhatsApp-ready sharing | `lib/share.ts`: a pre-written message and a `wa.me` link for an invite, and for a bill message to someone who owes (any member, not only guests). Kabooom sends nothing itself. |
| 5 | Settle with one person | `lib/bills/settle-with.ts`: on "Who still owes", one tap says "I've paid" for every bill owed to one person, and the payer's "Got it" / "Mark as paid" settles theirs. Each bill still goes through its own rule, so nothing can be done in bulk that couldn't be done bill by bill. |
| 6 | Copy buttons on payment details | `lib/bills/pay-copy.ts`, `scripts/copy-text.ts`: one per account/phone number in the payer's note, and "Copy amount" (just `157.43`). |
| 7 | Explain the bill page | A bar saying what to do next, "Not yet claimed", Edit/Delete under "⋯", a new bill starts split the way the last one was, a "How splitting works" link. |
| 8 | Repeat groups | `lib/plan-again.ts`: "Plan again" copies an event's name, place, plan and times; "Same day next week/month" fills the date; the old organiser can tick a box to invite the same people (off by default). *Not* done: events that repeat by themselves. |
| 9 | Chase answers | A headcount line under the title; who hasn't voted, with a nudge (once a day each, `lib/vote-nudge.ts`); an **answer-by date** with one automatic nudge the day before (`lib/answer-by.ts`, migration 0022). *Not* done: an "if need be" answer. |
| 10 | Organiser announcements | "Post an update" (`lib/updates.ts`, table `event_updates`, migration 0020): kept on the event page, in everyone's Notifications, and emailed. Five an event a day, since each is an email to everyone. |
| 11 | Mute one event | `participants.muted_at` (migration 0019): no emails for news, no unread dots, still listed. Money, cancellations and a new organiser always get through. |
| 12 | Install prompt | A card on Home and Account (`scripts/install.ts`). *Not* done: **push notifications** (see below). |
| 13 | Export | A summary to copy or send, a CSV, print layouts (`lib/bills/summary.ts`, `styles/print.css`). |
| 14 | Wake-up state | A thin loading bar for slow loads and a friendlier error page while the database wakes. |
| 15 | Two front doors | One "Get started, it's free" button with "No password" under it, repeated at the end of the landing page; "+ New event" on Home. |

## The "later" list

Done: 16 search (`lib/search.ts`), 17 Waze/Apple Maps/copy address and Add to Google Calendar, 20 a link to the photos and a "heading for each day" helper for trips, 22 a Bahasa Malaysia line under the English in the invitation email, 24 "Download my data" (`lib/my-data.ts`), 25 the organiser's section now says "You're organising" and the headcount is under the title, 26 the nav labels are 12px on phones (10px on the very smallest).

Not done, and why:

- **Push notifications (12).** They need keys the owner must create (VAPID), a table of subscriptions, a sending library and a change to the service worker, and on iPhone they only work once the app is installed, which is what the install card is for. It is a decision to take with the owner, not a thing to slip in.
- **Events that repeat by themselves (8)**, **co-organisers, +1s and a cap (18)**, **polls (19)**, **a Bahasa Malaysia interface (22)**, **time zones (23)**, **change of email and a second sign-in (24)**, **faces and emoji (21)**, **a calendar feed (17)**: each is a feature of its own that wants a design with the owner first.

## Things worth knowing

- **Migrations 0016 to 0022 are all additive.** 0016 fills `read_at` for existing lines. The build runs migrations before the site is served, as before.
- **Prefetching.** The site prefetches links, so every `GET` here (the CSV, the data download, the ICS, search) only reads.
- **Floating bars.** `html` has a `scroll-padding` for the sticky bar at the top of a bill and the nav pill at the bottom of a phone, so a link or a focused field is never left under either.
- **Gmail's daily limit** (about 500 emails) is the real ceiling for everything that emails: reminders, updates, nudges, invitations. Updates are capped at five an event a day for that reason.
- **Testing.** Unit, component and integration tests (`npm test`), the type check (`npm run check`), and the browser suite (`npm run test:e2e`, desktop and phone, with the pages' accessibility scans).
