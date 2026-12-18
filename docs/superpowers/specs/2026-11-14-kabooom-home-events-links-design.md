# Kabooom — Home, Events tabs, date ranges, invite links and plans

Status: approved in conversation on 14 Nov 2026 ("yes to everything u said"); this document writes it down.
Builds on: `2026-11-12-kabooom-phase-1-design.md` ("Phase 1 §n") and `2026-11-13-kabooom-bill-split-design.md` ("Bill split §n").

## 1. Intent

Kabooom is stretching from single dinners to trips and outings planned in group chats. Friends need to:

- see at a glance what's coming up, which bills need them, and which invitations are waiting;
- plan multi-day or all-day outings, not only "Saturday at 7 PM";
- write the plan or itinerary where everyone can read it;
- invite people by pasting one link into WhatsApp, Telegram or any other app.

## 2. What the owner asked for, and decided

1. **Invite links** that can be copied and sent through any app. **Decided:** anyone with the link can join after signing in, like a WhatsApp group link, with no approval step, and the organiser can reset the link if it spreads too far.
2. **Dates and times:** a from–to date range without times, and a from–to time range.
3. **Navigation:** Events takes New event's place in the nav, and New event moves inside the Events page.
4. **A Home page** showing your upcoming events, your pending bills and your pending invitations.
5. **The Events page gets a History tab.** The most recent past event shows more details.
6. **A plan box** for a description, plan or itinerary.
7. **An Edit event page** for the organiser, so the dates, place and plan can change after creation. This was proposed and accepted; today events can't be edited at all.

## 3. Goals, non-goals, anti-goals

Goals: everything in §2, on phone and desktop, without breaking existing events, invitations or bills.

Non-goals:

- RSVP ("Maybe", "Can't go");
- date voting and reminders;
- a structured day-by-day itinerary (the plan is free text);
- event covers and categories;
- telling people when a plan changes.

Anti-goals:

- an invite link that can't be turned off;
- the link showing bills, members or the plan to someone before they've joined;
- losing what was typed in a form;
- changing anything about closed bills.

## 4. Constraints (unchanged)

- Astro pages rendered on the server, Astro Actions, and Postgres through Drizzle, with migrations committed.
- Malaysia time, UTC+8 all year. Money is in whole sen.
- Every rule checks permission on the server. Anyone outside an event gets the 404 page.
- User text is never rendered as HTML.
- Copy never assumes anyone's pronouns.
- Every new or changed screen passes the accessibility scan at phone and desktop sizes. Browser tests run in both sizes.

## 5. Approaches (chosen by the builder; the owner left the how to us)

| Question | Chosen | Set aside |
|---|---|---|
| Storing the dates and times | Keep `starts_at`; add `ends_at` (nullable) and `all_day` (boolean). Sorting and "is it past?" keep working from real moments | Text columns for each date and time piece: every sort and check would rebuild moments |
| The shareable link | A random token stored on the event (`join_token`, unique). Resetting stores a new one | Derived from a server secret: rotating that secret would break every link. Reusing per-person invitations: those are one-time by design |
| The Events tabs | Two server-rendered tabs as links (`/events`, `/events?tab=history`). They work without scripts, and Back and bookmarks behave | Tabs switched by script: they need JavaScript and lose the address |

## 6. Design

### 6.1 Navigation

The rail and the bottom pill have three items, in order:

- **Home** at `/`, with a new `home` icon (a house) that has its own small hover motion.
- **Events** at `/events`, with the calendar icon.
- **Account** at `/account`, as today.

`/events`, `/events/new` and every `/events/<id>…` page belong to Events. The signed-out landing page at `/` is unchanged.

### 6.2 Home (`/`, signed in)

```
Hi, Aina
Coming up                                   All events ›
[ Penang trip · Fri, 5 Dec – Sun, 7 Dec · George Town · 6 people ]
[ Steamboat Night · Sat, 30 Jan · 7:00 PM – 10:00 PM · Haidilao SS15 · 4 people ]
Bills to sort out
  Haidilao SS15 · RM 275.50 · paid by Aina — Steamboat Night
  Closed · You owe Aina RM 59.89
You owe RM 59.89 · Owed to you RM 0.00
Invitations
[ Bubble tea run · … ]  [Join]
```

- **Coming up:** the next three upcoming events you've joined, with an **All events** link.
- **Bills to sort out:** every bill in your events that isn't finished for you, with the same status line its bill page shows.
  - Shown: Enter your meal, Sent back, Waiting for approval, Waiting for the payer to close, You owe, Waiting for the payer to confirm. As the payer: any open bill, and closed bills with people still to pay.
  - Not shown: Paid, Not on this bill, and closed bills you paid where everyone has paid.
  - Ordering: the ones needing you come first, then the rest; within each part, newest first. Needing you means: enter your meal, sent back, you owe, and as the payer, meals waiting for your approval, a bill ready to close, or payments people say they've made, waiting for you to confirm.
  - Each row links to its bill and names its event.
  - Under the list: "You owe RM x · Owed to you RM y", summed across all your events. Only closed bills count, since open ones can still change.
    - **You owe:** your shares you haven't marked as paid.
    - **Owed to you:** other people's shares on bills you paid that you haven't confirmed yet, including ones they say they've paid.
- **Invitations:** events you were invited to but haven't joined, with **Join**.
- Each section shows only when it has something in it.
- When all three are empty: "Nothing planned yet." and a **Create an event** button.

### 6.3 Events (`/events`)

- Heading **Events**, with a **New event** button (plus icon). The form stays at `/events/new`.
- **Tabs:** **Upcoming** (default) and **History**, as two links styled as tabs. The current one is marked with `aria-current="page"`.
- **Upcoming:** your invitations (each with **Join**), then upcoming events, soonest first. An event that started earlier but hasn't ended yet (a trip in progress) still counts as upcoming. Empty: "No upcoming events." with **New event**.
- **History:** past events, most recent first.
  - The first one is a larger card showing:
    - when and where;
    - who came, by name (up to eight, then "+ N more");
    - the first lines of the plan;
    - "N bills · RM X spent";
    - where you stand on that event, counted as on Home: "You owe RM x" and "You're owed RM y" when they aren't zero, "1 bill still open" when some are, "All settled" when nothing is left, or "No bills".
  - The rest are compact rows: the title, when · place, and the number of people.
  - The existing 30-event cap and its note stay. Empty: "No past events yet."
- After an event is deleted, the organiser lands on `/events` with the "Event deleted." notice. Today they land on `/`.

### 6.4 Dates and times

The New event and Edit event forms have a **When** group:

| Field | Required | Notes |
|---|---|---|
| Start date | yes | |
| Start time | no | Left empty, the event is all day |
| End date | no | Defaults to the start date |
| End time | no | Only with a start time |

Hint: "Leave the times empty for an all-day plan."

Stored:

- `all_day` is true when there's no start time.
- `starts_at` is the start date at the start time, or at midnight Malaysia time for an all-day event.
- `ends_at` depends on the kind of event:
  - **All day:** the last day at midnight when the event runs over several days; empty for a single day, including when the end date equals the start date.
  - **With times:** the end date (defaulting to the start date) at the end time; empty when there's no end time.
- When the end time is earlier than the start time and no end date is given, the end is the next day ("10:00 PM – 2:00 AM" is a late night).
- Edit event fills the four fields back from these, leaving the end date empty when it's the start date.

Checks:

| Situation | Field | Message |
|---|---|---|
| No start date | Start date | "Pick a start date." |
| End time without a start time | End time | "Add a start time, or leave the end time empty." |
| A start time and an end date, but no end time | End time | "Add an end time, or leave the end date empty." |
| The end is before the start, or the same moment | End date | "The end must be after the start." |
| The start or the end is more than five years away | that field | "That's more than five years away." (the existing rule, now also for the end) |

As today, dates in the past are allowed: bills are often split after the event.

How "when" is written, everywhere an event appears (tiles, event page, invitation email, invite pages, Home):

| Event | Shown as |
|---|---|
| All day, one day | Sat, 30 Jan |
| All day, several days | Fri, 5 Dec – Sun, 7 Dec |
| Start time only | Sat, 30 Jan · 7:00 PM |
| Times, same day | Sat, 30 Jan · 7:00 PM – 10:00 PM |
| Times, different days | Fri, 5 Dec, 7:00 PM – Sun, 7 Dec, 11:00 AM |

The year is added to a date that isn't in the current year ("Sat, 30 Jan 2027"), since History reaches back past New Year.

**Upcoming or past:** an event is past when its end (or, without one, its start) is before today began in Malaysia. Invitations stay under Invitations whatever the date, as now.

### 6.5 The plan

- Uses the existing `events.description` column, up to 4,000 characters.
- Form: a **Plan** textarea with the hint "Itinerary, meeting point, what to bring… Everyone in the event can see it."
- Event page: a **Plan** section under the header, for members only. Someone invited but not yet joined still sees only the basics (Bill split §5).
- Line breaks are kept. Web addresses (`http://`, `https://`) become links that open in a new tab, with `rel="noopener noreferrer nofollow"`. This covers the Google Drive link from the original brief. Everything else is plain text, never HTML.

### 6.6 Edit event (`/events/[id]/edit`)

- Organiser only; anyone else gets 404.
- The New event form, filled in, with **Save changes**. It edits the title, when, place and plan.
- An **Edit event** link sits on the event page for the organiser.
- Nobody is emailed about edits.

### 6.7 The shareable invite link

**Stored:** `events.join_token`, unique and not null.

- New events get a random 24-byte base64url token at creation.
- The migration backfills existing events with a random value built from `gen_random_uuid()`.
- **Reset** replaces it with a new random token.

**On the event page (organiser only)**, an **Invite link** box above **Invite by email**:

```
Invite link
[ https://kabooom-beta.vercel.app/join/Xk3…   ]  [Copy link]  [Share…]
Anyone with this link can join after signing in.          Reset link
```

- **Copy link** uses the Clipboard API and says "Copied" in a status line. Without scripts, the link sits in a read-only box people can select.
- **Share…** opens the phone's share sheet (`navigator.share`) and appears only where that exists.
- **Reset link** asks first: "Make a new link? The old one stops working. People already in stay."

**The `/join/<token>` route** is a public address, like `/invite/<token>`. It shows "{organiser} invited you to {title}" and when · place, and nothing else about the event. Joining takes one tap on a **Join** button, never just opening the page. Otherwise another website could open the link in the background and quietly add a signed-in visitor to an event, showing their name to its members. WhatsApp's group links work the same way.

| Visitor | What happens |
|---|---|
| Signed out | The summary and **Sign in to join**, which goes to `/signin?next=/join/<token>` and comes back here |
| Signed in and already a member | Redirected to the event |
| Signed in otherwise | The summary and **Join** |

Pressing **Join**:

- If you already have an invitation row in this event, attached to your account or sent to your address, it is marked joined.
- Otherwise, a new participant row is created (role guest, joined).
- Either way, you land on the event page.

Limits and refusals:

- **Full:** the existing 50-people limit counts every participant row, checked while the event is locked so two people can't both take the last place. A full event gets the page "This event is full", with "Ask the organiser to make room."
- **Unknown or reset token:** "This invite link doesn't work", with "Ask the organiser for a new link."
- **Cancelled event:** "This event was cancelled", as on the invitation page.
- **Two taps at once** never create two rows: the unique indexes decide, and the loser re-reads.

Other notes:

- Joining by link sends no email and doesn't count toward the organiser's 100 invitations a day.
- Only the organiser sees, copies and resets the link. Members can't, so a link can't spread wider without the organiser.

## 7. What changes in existing behaviour

- `/` (signed in) becomes Home. "Your events" moves to `/events`.
- `formatEventTime` gives way to a when-formatter that takes the start, the end and the all-day flag. The invitation email uses it too.
- The New event form's Date and Time fields become Start date, Start time, End date and End time. The tests change with them.
- Deleting an event lands on `/events?deleted=1`.
- The landing page's first feature becomes "Invite by email or link".

## 8. Left to the builder

- Layout and CSS within the Kabooom look.
- The `home` icon's drawing and motion.
- Which test files hold which cases.
- Small copy within the patterns above.
- How many members the History card lists before "+ N more" (eight).
