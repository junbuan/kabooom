# Kabooom: Activity, a one-Save Account page, Events with History, and a footer

**Status:** agreed in conversation on 15 Nov 2026. The owner chose to show what others did that involves you (not only your own actions), chose to record each thing as it happens, and said the log may start fresh. This document writes it down for approval.

**Builds on:**
- `2026-11-12-kabooom-phase-1-design.md`, cited as "Phase 1 §n".
- `2026-11-13-kabooom-bill-split-design.md` ("Bill split §n").
- `2026-11-14-kabooom-home-events-links-design.md` ("Home §n").
- `2026-11-15-kabooom-rsvp-dates-reminders-design.md` ("RSVP §n").

## 1. Intent

Kabooom now has invitations, answers, date votes, bills, payments and reminders, but no single place that says what happened and what's waiting on you. **Activity** is that place: a short to-do list you can act on directly, and a log of what you and your friends did in your events.

This round also fixes four rough edges the owner hit:
- the payment QR picture that won't update;
- the Account page's three separate Save buttons;
- an Events page that only shows the past;
- the missing footer.

## 2. What the owner asked for and decided

1. **Footer:** "Made with love by Jun" at the bottom of the website.
2. **Activity**, a new section in the nav. It is "basically a summarized log that you can perform actions on".
   - **To do:** your pending invitations, which you can accept right there.
   - **Log:** bills you approved, people you removed, who you paid and how much, events you joined, and changes to events you host (host only). "And etc, make your call."
   - **Decided:** the log also shows what others did that involves you, such as "Aina approved your meal" or "Fariq paid you RM 30.00".
   - **Decided:** record each thing as it happens, in a new record. The log starts fresh from the day it ships.
3. **QR picture:** after changing or removing it, the Account page keeps showing the old picture until you leave and come back. Changing it must show the new one at once.
4. **Account:**
   - One Save button for everything, instead of one per part.
   - An **Edit profile** button. Nothing can be edited until it's pressed.
5. **Events:**
   - Shows the events you're in now and coming up, not only past ones.
   - A **History** button opens the past events on a separate page, with a back button to Events.

## 3. Goals, non-goals and anti-goals

**Goal:** everything in §2, on phone and desktop, working without JavaScript like the rest of Kabooom.

**Non-goals**
- Unread counts, badges or dots on the nav.
- Emailing or pushing activity anywhere: Activity is a page you open.
- Editing, hiding or deleting log lines.
- Searching or filtering the log.
- Rebuilding activity from before this ships.
- Logging account changes (name, how to pay me, QR, reminders) or sign-ins.

**Anti-goals**
- **A line shown to the wrong person.** A line goes to:
  - the person who did it;
  - the person it's about;
  - for event changes, the organiser;
  - for payments, the payer;
  - when a bill closes or reopens, everyone with a share.

  Never to people outside the event, or to someone only invited and not yet answered, except the invitation itself.
- **A line that says something happened when it didn't.** Each line is written in the same database transaction as the action, so an action refused or rolled back leaves no line. The two that send email, Remind and the daily reminders, write their lines only once the email has gone.
- **A noisy log.** Someone's ticks on a date vote are left out. So are a meal someone clears, and every meal anyone enters for themselves. Your own entries are kept.
- **An action on Activity that sends you somewhere else** when it could finish in place. Answering, "I've paid", "Got it" and "Approve" return you to Activity.
- **A form that loses what was typed.**

## 4. Constraints (unchanged unless stated)

- **Same stack:** Astro pages rendered on the server, form posts to Astro Actions, rules in `src/lib`, and Postgres through Drizzle with committed migrations. The live build runs migrations (`scripts/vercel-build.mjs`), so the new table must be additive.
- **Time, money, user text:** Malaysian time (UTC+8), money in whole sen, user text never HTML.
- **Copy:** never assumes pronouns. Log lines use names and "you".
- **Accessibility:** every new or changed screen passes the accessibility scan at phone and desktop sizes.
- **Shipping:** each part in §7 ships live when its tests pass. The live site now takes new builds automatically.

## 5. Approaches

| Question | Chosen | Set aside |
|---|---|---|
| Where the log comes from | A new `activity` record, written by each action as it happens (owner's choice) | Working lines out from what's stored today: no history of edits or undone things, and "changes to the event you host" can't say what changed |
| Who sees a line | One row per person who should see it, written at the time ("fan-out") | One row per action, with who-can-see worked out on every read: complex queries, and visibility shifts when people join or leave |
| To do | Worked out live from how things stand, each time the page loads | Recording to-dos in the log: they'd go stale when someone acts elsewhere |
| Edit profile | A read-only Account page plus a separate Edit profile page with one form | Greyed-out inputs that a button unlocks: needs JavaScript, and disabled fields are hard to read |
| History | Its own page, `/events/history` | A panel that expands on Events: the owner asked for a separate place with a back button |

## 6. Design

### 6.1 Footer

- "Made with love by Jun", centred, small and quiet, at the bottom of every page.
- That includes the signed-in pages, the landing, sign-in and welcome pages, and the error pages.
- On phones it sits above the floating nav, never hidden behind it.

### 6.2 QR picture

- **Why it sticks today:** pages swap in without a full reload, so the browser reuses the picture it already has at `/account/pay-qr`.
- **The fix:** the picture's address carries when the profile last changed: `/account/pay-qr?v=<profile updated time>`. A new or removed picture means a new address, so it shows at once.
- **Bill pages:** they do the same for the payer's picture, `…/pay-qr?v=…`, so friends see a replaced code too.

### 6.3 Account

**`/account`, read-only**
- Heading "Account", and "Signed in as {name} · {email}".
- What's set:
  - **Display name**
  - **How to pay me:** the note, or "Not added yet"
  - **Payment QR code:** the picture, or "Not added yet"
  - **Automatic reminders:** "On" or "Off"
- **Edit profile** button, then **Sign out**.
- After saving, a status line: "Saved."

**`/account/edit`, the Edit profile page**
- A "‹ Account" link back, and the heading "Edit profile".
- One form holding every field:
  - Display name
  - How to pay me
  - Payment QR code: the current picture, a file box and "Remove QR code"
  - "Email me automatic reminders about money I owe"
- **Save** and **Cancel**. Cancel goes back to `/account` and changes nothing.

**Saving** (new action `account.saveProfile`)
- Every field is checked first. If any is wrong, nothing is saved: the form comes back holding what was typed, with each message beside its field. Browsers can't refill a chosen file.
- When all are fine:
  1. The name is saved through the sign-in library, as today.
  2. Then the profile: note, QR (new, removed or unchanged) and reminders.
  3. The page goes to `/account?saved=1`.

**Welcome page:** it keeps its own name form and the existing `account.updateName` action. The separate `setPayDetails` and `setReminders` actions go.

### 6.4 Events and History

**`/events`**
- Heading "Events", with **New event** and **History** buttons.
- "Event deleted." notice as today.
- **Coming up:** the same list as Home's Coming up, with "Happening now" tags. That's every event you've answered that hasn't ended, including those with a date vote still open.
- Empty: "Nothing coming up."

**`/events/history`**
- A "‹ Events" link back, and the heading "History".
- Below it, today's History: the Most recent card, Earlier, and the 30-event note.
- Empty: "No past events yet."
- In the nav it counts as Events.

### 6.5 Activity: the page

- **Address and nav:** `/activity`. A new nav item **Activity** sits between Events and Account, with a bell icon. The rail and the phone bar both take four items.
- **Heading:** "Activity".

**To do** (shown only when there's something; heading "To do")

Worked out live from how things stand, in this order:

| Item | Who | What's on it |
|---|---|---|
| An invitation not yet answered | The person invited | The event's box, then **Going / Maybe / Can't go** |
| Money you owe on a closed bill | The person who owes | "You owe Aina RM 59.89 for Haidilao SS15 (Steamboat Night)", then **I've paid** and a "Payment details" link to the bill |
| A payment marked as paid to you | The payer | "Fariq marked RM 59.89 for Haidilao SS15 as paid to you", then **Got it** and **Not yet** |
| A meal waiting for approval | The payer and the organiser, on open bills split by meal | "Fariq entered RM 50.00 on Haidilao SS15", then **Approve** and a "Review" link to the bill (Send back stays on the bill page, since it takes a note) |
| Your meal to enter | You, on an open by-meal bill that lists you, with nothing entered or your meal sent back | "Enter your meal on Haidilao SS15", linking to the bill |
| A bill ready to close | The payer | "Haidilao SS15 is ready to close", linking to the bill |
| A date vote you haven't ticked | Members of an event with an open vote and no tick from you | "Tick the dates you can make for Steamboat Night", linking to the event |

**Where the buttons go**
- Buttons on Activity post back to Activity, using the same actions as elsewhere: `events.answer` and `bills.act` with `iPaid`, `gotIt`, `notYet`, `approve`.
- **On success** the page reloads fresh: the item is gone, and the new log line is at the top.
- **On a refusal** the message shows at the top in an alert, using the same wording the event and bill pages use, for example "This payment changed. Check it again."

**Log** (heading "Log")
- Newest first, grouped under day headings in Malaysian time: "Today", "Yesterday", then dates like "Sat, 14 Nov".
- Each line shows its time ("3:05 PM") and links to its bill, or to its event if the bill is gone.
- The newest 50 show first. **Show older** loads the next 50 (`/activity?before=<id>`).
- **Empty:** "Nothing here yet. What you and your friends do in your events will show up here."

### 6.6 Activity: what's recorded

**The record:** a new table, `activity`. Each row is one line in one person's log.

| Column | Meaning |
|---|---|
| `id` | Serial number, ever increasing; also the paging cursor |
| `user_id` | Whose log this line is in (cascade when the user goes) |
| `event_id` | The event (nullable; cascade, so deleting an event removes its lines for everyone) |
| `bill_id` | The bill, if any (nullable; set to null when the bill is deleted, so "deleted the bill" lines stay) |
| `actor_user_id` | Who did it. Null means Kabooom itself (automatic reminders), or someone whose account is gone |
| `kind` | One of the kinds below |
| `details` | jsonb: the names, titles and amounts the line shows, as they were at the time |
| `created_at` | When |

Index on `(user_id, id)` for the page.

**How rows are written**
- Every action writes its rows in the same transaction as its change, one row per distinct person who should see it.
- When the actor is also the subject or the organiser, they get one row, not two.
- Names, event titles and bill descriptions are stored as they were. A line keeps saying "Haidilao SS15" even if the bill is renamed later; its link still goes to the current page.

**Who sees what**
- "Organiser" is the event's host.
- "Subject" is the member the action is about. People not on Kabooom have no account, so they only appear by name.
- Lines below are written from the viewer's side: "You …" for your own actions or when it's about you, the person's name otherwise.

| Kind | Written when | Goes to | Examples |
|---|---|---|---|
| `event_created` | An event is created | Actor | "You created Steamboat Night." |
| `event_edited` | The organiser saves Edit event (only if something changed) | Actor (the organiser) | "You changed Steamboat Night: date Sat, 5 Dec · 7:00 PM → Sat, 12 Dec · 7:00 PM; place Haidilao SS15 → Sunway Pyramid; plan updated." |
| `answered` | Someone answers or changes an answer (any way: event page, Home, Activity, invite link) | Actor, organiser | Actor: "You joined Steamboat Night: Going." / "You changed your answer for Steamboat Night to Maybe." Organiser: "Fariq joined Steamboat Night: Going." / "Mei joined Steamboat Night through the invite link: Maybe." / "Fariq changed from Going to Can't go for Steamboat Night." |
| `invited` | The organiser sends invitations | Actor, plus each invited person who already has an account | Actor: "You invited 3 people to Steamboat Night." Invitee: "Aina invited you to Steamboat Night." |
| `link_reset` | The organiser makes a new invite link | Actor | "You made a new invite link for Steamboat Night." |
| `date_option_added` / `date_option_removed` | The organiser adds or removes a date | Actor | "You added Sat, 12 Dec to the date vote for Steamboat Night." |
| `date_picked` | The organiser picks a date | Actor | "You set the date of Steamboat Night to Sat, 12 Dec." |
| `bill_added` | Anyone adds a bill | Actor, organiser | "Fariq added Haidilao SS15 (RM 275.50) to Steamboat Night." |
| `bill_edited` | Bill details change | Actor, organiser | "You changed Haidilao SS15: total RM 275.50 → RM 257.50; paid by Aina → Fariq." |
| `bill_deleted` | A bill is deleted | Actor, organiser | "You deleted Haidilao SS15 from Steamboat Night." |
| `meal_entered` | Someone enters their own meal | Actor | "You entered RM 50.00 for your meal on Haidilao SS15." |
| `meal_entered_for` | The payer or organiser enters a member's meal | Actor, subject | "Aina entered your meal on Haidilao SS15: RM 40.00." |
| `meal_approved` | A meal is approved | Actor, subject | "You approved Fariq's meal on Haidilao SS15: RM 50.00." / "Aina approved your meal on Haidilao SS15: RM 50.00." |
| `meal_sent_back` | A meal is sent back | Actor, subject | "Aina sent your meal on Haidilao SS15 back: "You had two drinks."" |
| `guest_added` | Someone not on Kabooom is added | Actor | "You added Uncle Lim to Haidilao SS15 with RM 30.00." |
| `removed_from_bill` | Someone is marked as not on a bill | Actor, subject | "You marked Mei as not on Haidilao SS15." / "Aina marked you as not on Haidilao SS15." / "You marked yourself as not on Haidilao SS15." |
| `put_back` | Someone is put back on a bill | Actor, subject | "Aina put you back on Haidilao SS15." |
| `bill_closed` | A bill closes | Actor, organiser, everyone with a share | Someone with a share to pay: "Aina closed Haidilao SS15: your share is RM 59.89." Others: "You closed Haidilao SS15: 4 people owe RM 215.61." |
| `bill_reopened` | A closed bill reopens | Actor, organiser, everyone who had a share | "Aina reopened Haidilao SS15. The shares will be worked out again when it closes." |
| `said_paid` | "I've paid" | Actor, payer | "You told Aina you paid RM 59.89 for Haidilao SS15." / "Fariq marked RM 59.89 for Haidilao SS15 as paid to you." |
| `payment_confirmed` | "Got it" | Actor, subject | "You confirmed Fariq's RM 59.89 for Haidilao SS15." / "Aina confirmed your RM 59.89 for Haidilao SS15." |
| `marked_paid` | "Mark paid" | Actor, subject, payer | "Aina marked your RM 59.89 for Haidilao SS15 as paid." |
| `not_yet` | "Not yet" | Actor, subject | "Aina hasn't received your RM 59.89 for Haidilao SS15 yet." |
| `payment_undone` | "Undo" on a payment | Actor, subject | "Aina undid your payment of RM 59.89 for Haidilao SS15. It's owed again." |
| `reminded` | Remind, once the email has gone | Actor, subject | "You reminded Fariq about RM 30.00 for Haidilao SS15." / "Aina reminded you about RM 30.00 for Haidilao SS15." |
| `auto_reminder` | The daily job emails someone | Subject (actor is Kabooom; no event) | "Kabooom emailed you a reminder: you owe RM 104.89." Written only when the email was sent |

**Not recorded**
- Ticks on a date vote, and clearing a meal.
- Retrying an invitation.
- Account changes and sign-ins.
- Deleting an event: its lines go with it.

### 6.7 Copy (new strings)

| Where | Copy |
|---|---|
| Footer | "Made with love by Jun" |
| Nav | "Activity" |
| Activity | "Activity" · "To do" · "Log" · "Today" · "Yesterday" · "Show older" · "Payment details" · "Review" · "Nothing here yet. What you and your friends do in your events will show up here." · the item and line texts in §6.5 and §6.6 |
| Account | "Edit profile" · "Not added yet" · "On" · "Off" · "Automatic reminders" · "Payment QR code" · "Cancel" · "Saved." |
| Events | "History" · "Coming up" · "Nothing coming up." · "‹ Events" |

## 7. Order of work (each part ships live when its tests pass)

1. **Small fixes:** footer (§6.1), QR picture (§6.2), Events and History (§6.4).
2. **Account:** read-only page and Edit profile with one Save (§6.3).
3. **Recording:** the `activity` table and every action in §6.6 writing its rows. Nothing shows yet, but the log starts filling.
4. **Activity page:** To do, Log and the nav item (§6.5).

## 8. Left to the builder

- Layout and CSS within the Kabooom look.
- The bell icon and its small animation.
- Exact wording of lines, within the patterns in §6.6.
- How `details` is shaped for each kind.
- Test file layout.
