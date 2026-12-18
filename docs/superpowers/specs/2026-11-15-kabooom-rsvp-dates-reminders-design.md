# Kabooom: RSVPs, date voting, payment reminders, and a round of fixes

**Status:** agreed in conversation on 15 Nov 2026. The owner replied "a, and yes to everything else" to the playback, then left the how to the builder. This document writes it down for approval.

**Builds on:**
- `2026-11-12-kabooom-phase-1-design.md`, cited as "Phase 1 §n". It first described RSVP, date polling and reminders.
- `2026-11-13-kabooom-bill-split-design.md` ("Bill split §n").
- `2026-11-14-kabooom-home-events-links-design.md` ("Home §n").

## 1. Intent

Kabooom already handles inviting friends, planning an event and splitting the bill. This round adds the three features the original pitch promised:
- **RSVPs**, so the organiser knows who's coming.
- **Date voting**, so a group chat doesn't have to settle the date.
- **Payment reminders**, so nobody has to chase friends for money.

It also smooths rough edges the owner found while using the live site.

## 2. What the owner asked for and decided

**New features**
1. **RSVPs:** Going, Maybe or Can't go on every event, replacing Join.
   - Members are grouped by answer.
   - New bills only list people who are Going.
2. **Date voting:** the organiser offers a few dates, friends tick the ones they can make, and the organiser picks one.
3. **Payment reminders:**
   - **Automatic:** Kabooom emails people who still owe on a closed bill, every few days.
   - **Manual:** the payer also gets a **Remind** button.

**Changes**

4. **Event box:** tapping anywhere on History's big "Most recent" card opens the event, not only its title. The Home and Events boxes already behave this way.
5. **Home totals:** hide "You owe RM 0.00 · Owed to you RM 0.00" until there's a real amount.
6. **Home** lists every event you're in that's happening now or coming up, not just the next three. **Events** keeps New event and History, and loses the Upcoming tab.
7. **Bill page:**
   - Your own row leaves the people list.
   - Your status shows beside your meal box at the top.
   - The payer and organiser get a small "I'm not on this bill" link there.
8. **Plan links:** a hint under the Plan box says links can be pasted in. Addresses typed as `www.…` become links too.
9. **Payment details:** a section on every bill that opens with a tap and shows the payer's "How to pay me" note and QR code from their profile.
10. **People not on Kabooom** start as **Waiting** when the payer adds them. The payer taps **Approve** after checking, like everyone else. This was answer "a".

## 3. Goals, non-goals and anti-goals

**Goal:** everything in §2, on phone and desktop, without losing any money already recorded.

**Non-goals**
- Emailing people when an event's date is picked or its details change.
- Reminders about meals not yet entered.
- Reminders by WhatsApp or SMS.
- Netting debts between people.
- A separate "poll" object that exists before its event.
- Item-by-item receipt splitting.

**Anti-goals**
- A debt vanishing from a closed bill because someone changed their answer. This is a known risk that must be fixed first; see §6.2.4.
- Someone who answered Maybe being put on a bill without doing anything.
- Reminder emails that never stop: they're capped, and each person can turn the automatic ones off.
- Reminders to people not on Kabooom, who have no email address in Kabooom.
- A form that loses what was typed.

## 4. Constraints (unchanged unless stated)

- **Same stack as before:** Astro pages rendered on the server, form posts to Astro Actions, rules in `src/lib`, and Postgres through Drizzle with committed migrations.
- **Time and money:** Malaysian time (UTC+8 all year), money in whole sen. User text is never HTML. Copy never assumes anyone's pronouns.
- **Accessibility:** every new or changed screen passes the accessibility scan at phone and desktop sizes.
- **Free tiers:**
  - Vercel Hobby cron jobs run at most once a day, give or take an hour.
  - Gmail sends about 500 emails a day.
- **Deploys:** the live site deploys from `main`. Each part in §7 ships on its own, once its tests pass.

## 5. Approaches (chosen by the builder)

| Question | Chosen | Set aside |
|---|---|---|
| Planning the work | One design, built and shipped in four parts (§7) | Three separate designs: three more approval rounds for the same result |
| RSVP | Phase 1's design: Going / Maybe / Can't go replaces Join | Keeping Join and adding RSVP on top: two controls that mean nearly the same thing |
| Date voting | A vote lives inside an event: the organiser adds dates and picks one | A poll created before its event: more to build and to explain |
| Reminders | Vercel's free daily job sends the automatic emails, plus a Remind button | A button alone: simpler, but the pitch says automatic |

## 6. Design

### 6.1 The smaller changes

**Event box (History card).** The whole "Most recent" card is one link to the event. The title stays a heading inside it, with nothing else tappable inside.

**Home totals.** Each part of the line under "Bills to sort out" shows only when it isn't zero:

| Owed amounts | Line shown |
|---|---|
| Both are RM 0.00 | No line at all |
| Only one isn't zero | Just that part, e.g. "You owe RM 59.89" |
| Neither is zero | "You owe RM x · Owed to you RM y" |

The event page's bill list follows the same rule.

**Home.**
- **Coming up** lists every event you've answered whose end (or start) is today or later, soonest first. There's no cap of three.
- An event that has started and hasn't ended carries a **Happening now** tag.
- Each box shows your answer: "Going", "Maybe", "Can't go", or "Organiser".
- The "All events" link stays and goes to History.

**Events page.**
- It shows the **Events** heading, the **New event** button, then History: the "Most recent" card, the earlier events, and the 30-event note.
- There are no tabs. `/events?tab=history` opens the same page.
- "No past events yet." when it's empty.
- History holds past events you answered Going or Maybe; the organiser counts as Going.

**Plan links.**
- `linkify` also turns `www.example.com/…` into a link to `https://www.example.com/…`.
- The Plan box's hint becomes: "Itinerary, meeting point, what to bring… Paste links straight in. Everyone in the event can see it."

**Payment details.** Every bill page, open or closed, gets a **Payment details** section that's closed until tapped:

| Who's looking | What's inside |
|---|---|
| Anyone, when the payer has set details | The payer's note ("How to pay Aina: …"), the QR code and Save QR code |
| Anyone else, when the payer has none | "Aina hasn't added payment details yet." |
| The payer, when they have none | "Add how people can pay you" (to Account) |

- On a closed bill where you still owe, the section starts open.
- The "How to pay" lines inside Your share move into this section, so they show in one place only.

**Bill page: your own row.**
- The people list never shows you, for any viewer.
- What you see at the top depends on the split:
  - **By meal:** the meal box with your status beside it ("Not entered", "Waiting for approval", "Approved", or "Sent back: …").
  - **Equally:** "You're on this bill" or "You're not on this bill".
- The payer and organiser also see a small "I'm not on this bill" link, or "Put me back", next to their status.
- A member who isn't the payer or organiser and is marked off sees "You're not on this bill." and no meal box.

**People not on Kabooom start as Waiting.**
- `addGuest` saves them as `waiting`, with the meal typed in. A guest who is put back returns as `waiting`.
- In the list, a waiting guest shows **Approve** and **Not on this bill**. There's no Send back: they can't change their own meal.
- To correct an amount, mark them off and add them again.

### 6.2 RSVPs

#### 6.2.1 Answers and membership

`participants.answer` takes these values; there's no schema change.

| Stored | Shown as |
|---|---|
| `invited` | "Not answered" |
| `going` | "Going" |
| `maybe` | "Maybe" |
| `declined` | "Can't go" |

- **Members:** anyone attached to the event who has answered: Going, Maybe or Can't go. Members see the plan, the members list and the bills, and can settle up. `requireMember` and the bill access checks accept every answer except `invited`.
- **Invited** people see only the basics: title, when, place and organiser. Their answer buttons replace Join.
- **The organiser** is always Going and sees "You're organising" instead of the buttons.
- Answers can change at any time, including after the event. Answering is the new `setAnswer(actor, eventId, answer)` rule, which replaces `joinEvent`.
- A cancelled event takes no answers.

#### 6.2.2 Where people answer

| Place | What it shows |
|---|---|
| Event page | **Your answer**: three buttons, Going, Maybe and Can't go, with the current one marked (`aria-pressed`) |
| Home: Invitations | Each invitation's box has the three buttons under it, instead of Join |
| Email invitation link (`/invite/<token>`), signed in | Attaches the invitation to the account and opens the event page to answer there. Opening it no longer joins by itself. Signed out: unchanged |
| Invite link (`/join/<token>`) | The summary with the three buttons. Pressing one adds the person, or uses their invitation, with that answer (Home §6.7's rules). Signed out: "Sign in to answer" |
| Sign-in | Unchanged: invitations sent to your address are attached to your account |

#### 6.2.3 What members see

- **Event page:**
  - Groups in this order: **Going (n)**, **Maybe (n)**, **Can't go (n)**.
  - Others see "N more invited". The organiser sees the list "Not answered yet", with each address, its send status and Retry.
- **Event boxes:** "4 going".
- **History card:** names the people who were Going.
- **Members limit:** unchanged at 50 participant rows, whatever the answer.

#### 6.2.4 Bills and RSVP

This is the change that must land before anyone can answer Can't go.

| Bill state | Who it lists |
|---|---|
| Open | Going members, plus any member who already has an entry on it (a meal, Not on this bill, and so on), whatever their answer now; then people not on Kabooom |
| Closed | Exactly the people with shares, named from their account whatever their answer now |

- Totals, Home's "Bills to sort out" and reminders count shares by person, never through the current answer.
- **Payer:**
  - When the organiser picks a payer, the choices are Going members.
  - An existing payer stays the payer whatever they answer, and their name always shows.
- **Maybe and Can't go members who aren't on a bill** see "You're not on this bill. If you were there, change your answer to Going." There's no meal box.
- **Entering for someone:** the payer and organiser can still use "Enter for them" for anyone listed.
- **Equal splits** share among the people listed and not marked off.

### 6.3 Date voting

- **Starting a vote:** the organiser opens it from the event page with **Vote on the date**.
- **Adding a date:**
  - Each option is added with the same When fields as the event (Start date, Start time, End date, End time) and the same checks.
  - There can be up to 6 options at a time. An identical option is refused: "That date is already an option."
  - The organiser can remove an option, and its ticks go with it.
- **Ticking dates:**
  - Every member (any answer) can tick **I can make it** on each option that works for them, and untick it.
  - Each option shows how many ticked it and their names: "3 can make it: Aina, Fariq, Mei".
- **Picking the winner:** the organiser taps **Pick this date** on one option.
  - The event takes that option's time.
  - The vote ends: every option and tick is cleared.
  - The page says "Date set to Sat, 5 Dec".
  - No email goes out.
- **While a vote is open:**
  - The event's time reads "Date to be decided" on its boxes, header, invitation emails and the invite page. The event page adds "· 3 options".
  - The event keeps its stored date only to sort it among the others.
- **Who sees the vote:** invited people who haven't answered see "Date to be decided" but can't tick.
- **New event hint:** the form gains "Not sure of the date yet? Make your best guess, then let people vote from the event page."

**Stored**

| Table | Columns | Notes |
|---|---|---|
| `event_date_options` | `id`, `event_id` (cascade), `starts_at`, `ends_at`, `all_day`, `created_at` | |
| `event_date_votes` | `option_id` (cascade), `participant_id` (cascade), `created_at` | Primary key `(option_id, participant_id)` |

A vote is open exactly when the event has options.

### 6.4 Payment reminders

**Automatic reminders**
- **When:** a daily job runs at about 9 AM Malaysian time: Vercel cron `0 1 * * *`, calling `GET /api/cron/reminders`.
- **Who:** a share is due a reminder when all of these are true:
  - its bill is closed;
  - it's `owed` and more than RM 0.00;
  - its person has a Kabooom account and isn't the payer;
  - the bill closed at least 3 days ago;
  - the last reminder for it, automatic or manual, was at least 3 days ago;
  - fewer than 5 automatic reminders went out for it;
  - its person hasn't turned automatic reminders off.
- **What arrives:** each person gets **one email** listing all their due shares.
  - **Subject:** "Reminder: you owe RM 104.89 on Kabooom".
  - **Body:** one line per share: "RM 59.89 to Aina for Haidilao SS15 (Steamboat Night)", with a link to the bill and the payer's "How to pay me" note when there is one.
  - **Ending:** a line pointing to Account, where reminders can be turned off.
- **Claiming:** each person's due shares are claimed just before their email, in one statement (`UPDATE … RETURNING`) that sets `reminded_at` and counts the reminder, so a job delivered twice sends nothing twice. People are claimed one at a time, so a run cut short leaves everyone it hadn't reached still due.
- **Logging:** each email is logged with kind `reminder`. A failed send waits for the next due date.
- **Security:**
  - The endpoint refuses any request without `Authorization: Bearer <CRON_SECRET>`.
  - `/api/cron/` paths skip the sign-in guard: the secret is the guard.
  - The builder creates `CRON_SECRET` in Vercel as a sensitive variable through the Vercel connector.

**Remind button**
- **Where:** on a closed bill, the payer and organiser see **Remind** beside each person who has a Kabooom account and is still Unpaid.
- **What it does:** it sends that person a reminder for this share now. This counts as the last reminder for the share, but not toward the cap of 5.
- **Limit:** one manual reminder per share per day ("Reminded today. You can remind again tomorrow.").
- **Opt-out:** turning off automatic reminders doesn't block a friend's Remind.

**Account**
- A checkbox under "How to pay me": **Email me automatic reminders about money I owe**. It's on by default.

**Stored**

| Table | New columns |
|---|---|
| `bill_shares` | `reminded_at` (timestamptz, null); `auto_reminders` (int, default 0) |
| `profiles` | `auto_reminders_off` (boolean, default false) |

### 6.5 Copy (new strings)

| Where | Copy |
|---|---|
| RSVP | "Going" · "Maybe" · "Can't go" · "Your answer" · "You're organising" · "Not answered yet" · "N going" · "Happening now" · "You're not on this bill. If you were there, change your answer to Going." · "Sign in to answer" |
| Date vote | "Vote on the date" · "Add a date" · "I can make it" · "N can make it: …" · "Pick this date" · "Remove" · "Date to be decided" · "Date set to …" · "That date is already an option." · "A vote can have 6 dates at most." |
| Reminders | "Remind" · "Reminded today. You can remind again tomorrow." · "Email me automatic reminders about money I owe" |
| Bill page | "Payment details" · "Aina hasn't added payment details yet." · "Add how people can pay you" · "I'm not on this bill" · "Put me back" · "You're on this bill" |

## 7. Order of work (each part ships live when its tests pass)

1. **The smaller changes:** §6.1.
2. **RSVPs:** §6.2. The bill rules in §6.2.4 come first within this part.
3. **Date voting:** §6.3.
4. **Payment reminders:** §6.4.

## 8. Left to the builder

- Layout and CSS within the Kabooom look, including how the three answer buttons look.
- Small copy within the patterns above.
- Test file layout.
- The reminder email's HTML, using the existing email wrapper.
