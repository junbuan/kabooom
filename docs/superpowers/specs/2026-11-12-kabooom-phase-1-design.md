# Kabooom — Phase 1 design: accounts, events, invites and RSVP

- **Date:** 2026-11-12
- **Status:** Awaiting owner review
- **Covers:** Phase 1 of 4 (see [Roadmap](#3-roadmap))

## 1. Summary

Kabooom (first pitched as "Kaboona") is a free web app that helps friends organise outings: plan it, split it, settle it.

Phase 1 builds the base that every later phase hangs off: the Kabooom look and motion, sign-in, events, email invitations, RSVP and the member list.

**The loop Phase 1 must make work, on a phone, on free hosting tiers:**

1. An organiser creates an outing and invites friends by email.
2. A friend receives the email, taps it, and signs in with Google or an email code.
3. The friend sees the outing — category, time, place, shared Drive folder, who is coming — and answers Going, Maybe or Can't go.
4. The organiser sees the answers.

## 2. Brief

### 2.1 What the owner asked for

- A website people sign in to with their email or with Google.
- Organisers invite people, and the invitation goes out as an email.
- Every event has its own category. The category icons and the animations come from the code of the owner's personal site (`junbuan/personal_website`, live at jjunhhong.vercel.app).
- Each event you host or have joined shows its location and time, has a place for a Google Drive link, and shows all its members. The events section works like the one on the personal site.
- Bill splitting with receipt scanning and organiser approval (Phase 2, see Roadmap).
- From the pitch: date polling, RSVP and attendance tracking, receipt scanning and expense splitting, automatic payment reminders.
- It is a **real app for friends and classmates**: real logins, real invitation emails. Reliability and low running cost matter most.
- The product is named **Kabooom**.

### 2.2 Decisions made during design

| Decision | Choice | Why |
|---|---|---|
| Delivery | Four phases, each with its own spec, plan and build | Five connected subsystems are too much to review or build safely in one go |
| Order | Base → bill split → date polling → payment reminders | Everything depends on accounts and events; bill split is the feature described in most detail |
| Framework | Astro, server-rendered | Same framework as the personal site, so its animation scripts, icon component and event pages port over almost unchanged |
| Data | Own Postgres database (Neon) | Free, wakes itself when visited, and can be tested for real before deploying |
| Sign-in | Google, or email plus a 6-digit code; no passwords | Invitations are tied to email addresses, so every account's email must be proven. A code proves it at each sign-in and leaves no password to forget or reset |
| Email | One mailer over standard SMTP | A Gmail account works now; a custom domain can replace it later without code changes |
| Invitations | One table for "invited" and "member"; the link, not the email address, decides who joins | A friend invited at a university address can still join after signing in with a personal Gmail |
| Time zone | Stored in UTC, always shown in Malaysia time | The users are in Malaysia; one zone keeps every screen unambiguous |
| Covers | A category-coloured panel with a large icon, not a photo | No image uploads or storage needed in Phase 1 |
| Phone navigation | Nav pill at the bottom of the screen | Thumb reach; matches the poster's phone screens. The personal site puts it at the top |
| Theme | Light only | The poster defines a light look; dark mode is deferred |

### 2.3 Assumptions

- Mobile-first responsive web app, deployed on Vercel.
- Users are in Malaysia. Later phases use MYR.
- English only.
- Visual identity comes from the Kaboona poster (palette, typeface, three-circle logo) with the wordmark changed to "Kabooom", written without an exclamation mark.

## 3. Roadmap

| Phase | Delivers | Spec |
|---|---|---|
| **1** | Look and motion, sign-in, events, email invitations, RSVP, member list | This document |
| 2 | Bill split: receipt scan, per-person costs, organiser approval, balances | Written when Phase 1 ships |
| 3 | Date polling: propose dates, vote, pick the best | Written when Phase 2 ships |
| 4 | Automatic payment reminders | Written when Phase 3 ships |

Requirements already stated for later phases are recorded here so they are not lost. They are **not designed in this document**.

- **Phase 2, as the owner described it:** scan the receipt and read the total; list everyone who joined the event; each person enters what their own meal cost; that amount comes off the pool only after the organiser approves it.
- **Phase 2, questions to settle in its own design:** how the remainder is divided (tax, service charge, shared dishes); who paid the bill; how a payment is confirmed; which vision model reads receipts.
- **Phase 3:** until it ships, the host sets the date directly.
- **Phase 4:** reminders for outstanding payments; also the natural home for "event changed" and "event cancelled" emails.

Phase 1 leaves these hooks for them: every later record (a bill claim, a date vote, a reminder) attaches to a row in `participants`; the event page is built from stacked sections so new ones can be added; `email_log.kind` accepts new kinds.

## 4. Scope

### 4.1 In Phase 1

- Landing page, sign-in (Google and email code), first-time display name, account page, sign-out.
- Create, edit and cancel events with title, category, date, time, location, description and Drive link.
- "Your events" home: invitations awaiting an answer, upcoming events, past events.
- Event page with cover, details, RSVP switch, Drive button, members grouped by answer, and host tools.
- Email invitations: send to one or more addresses, resend, remove; invite landing page.
- Ten categories, each with its own animated icon and colours.
- Animations ported from the personal site.
- Tests at unit, integration and browser level; README with setup steps.

### 4.2 Not in Phase 1

- Bill split, date polling, payment reminders (Phases 2–4).
- Dark mode, photo covers and any image upload.
- Co-hosts, transferring an event to another host, deleting an account.
- Emails when an event changes or is cancelled.
- A shareable join link (for example for WhatsApp groups). Invitations are by email only; a link is a small later addition.
- Live updates without reloading, push notifications, calendar export, chat, other languages, an admin dashboard.
- The Sunway University and Sunway iLabs logos from the poster: no asset files and no permission to use them were supplied.

## 5. Architecture

### 5.1 Stack

Versions were checked against the npm registry on 2026-11-12.

| Concern | Choice | Version line |
|---|---|---|
| Runtime | Node.js | ≥ 22.23.4 (Astro's minimum) |
| Framework | Astro, `output: 'server'`, with `ClientRouter` page transitions | 7.4 |
| Hosting adapter | `@astrojs/vercel` when deployed; `@astrojs/node` standalone for local runs and browser tests | 11.x |
| Database | Postgres: Neon in production, local Postgres 16 for development and tests | — |
| Database access | `drizzle-orm` with the `pg` driver; `drizzle-kit` for migrations | 0.45 / 0.31 / pg 8 |
| Sign-in | `better-auth` with its Drizzle adapter, Google provider and email-OTP plugin | 1.7 |
| Email | `nodemailer` over SMTP | 10.x |
| Validation | `zod`, as a direct dependency at the version Astro itself uses, so the rules modules need no Astro import | 4.6 |
| Heading font | Bree Serif, self-hosted with `@fontsource/bree-serif` | 5.x |
| Tests | Vitest (happy-dom for scripts), Playwright, `@axe-core/playwright` | — |

There is no client-side UI framework. Pages are server-rendered HTML with small TypeScript scripts, as on the personal site.

### 5.2 Structure

```
astro.config.mjs
drizzle.config.ts
drizzle/                     SQL migrations (generated, committed)
src/
  middleware.ts              loads the session; guards routes
  actions/index.ts           Astro Actions: validate, call a rules module, map errors
  layouts/
    AppLayout.astro          rail + <main>; signed-in pages
    PlainLayout.astro        no rail; landing, sign-in, welcome, invite, errors
  pages/                     routes (section 10)
  components/                Icon, Logo, Rail, EventCard, CardGrid, CategoryCover,
                             CategoryPicker, RsvpSwitch, MemberList, InviteBox,
                             Avatar, BackButton, Field
  lib/
    auth/                    the Better Auth instance, code sending and its limits,
                             the request wrapper, sign-in messages
    session.ts               safeNext, route classification, redirect decisions
    db/client.ts             connection pool, one retry on connect
    db/schema.ts             every table, including the sign-in library's
    events.ts                rules: create, update, cancel, read, list
    invites.ts               rules: invite, resend, remove, open link, link by email
    rsvp.ts                  rules: set an answer
    errors.ts                typed rule errors
    categories.ts            the category registry
    datetime.ts              Malaysia-time parsing and formatting
    ids.ts                   random ids, invite tokens, hashing
    nav.ts                   which nav item a path belongs to
    mail/mailer.ts           the Mailer interface and transport selection
    mail/smtp.ts             SMTP transport
    mail/capture.ts          test transport that records instead of sending
    mail/templates.ts        sign-in code and invitation emails
  scripts/                   spring, lift, morph, swap, back, rail, icon-motion,
                             segmented, auth, main
  styles/                    tokens, global, tiles, pages, transitions
tests/
  unit/  integration/  e2e/
```

Boundaries:

- **Rules modules** (`events.ts`, `invites.ts`, `rsvp.ts`) contain every permission check, validation and state change. They import nothing from Astro. Each function takes a database handle and the acting user, so it can be tested without a browser or a server.
- **Actions and pages are thin.** An action parses the form, calls one rules function and turns its result or error into a response. A page calls a read function and renders.
- **The mailer is an interface** with two implementations. Rules that send email receive it as an argument.
- **Scripts know nothing about data.** They act on markup attributes (`data-lift`, `data-morph-key`, `data-icon`), exactly as on the personal site.

### 5.3 Request flow

1. `middleware.ts` asks the sign-in library for the session and puts the user on `locals`.
2. Public routes pass through: `/`, `/signin`, `/invite/*`, `/api/auth/*`, static files and the error pages. Any other route without a session redirects to `/signin?next=<path>`.
3. A signed-in user with an empty display name is redirected to `/welcome` first.
4. The page or action calls a rules function with `locals.user`.
5. Changes are form posts to Astro Actions followed by a redirect. `ClientRouter` handles the navigation, so only `<main>` is replaced and the page does not fully reload.

## 6. Data model

All ids are text. Timestamps are `timestamptz` in UTC.

### 6.1 Sign-in tables

`user`, `session`, `account`, `verification` and `rate_limit` have the columns the sign-in library requires. They are declared in `db/schema.ts` so that one migration system owns every table. Kabooom reads `user.id`, `user.name`, `user.email` and `user.image`.

### 6.2 `events`

| Column | Type | Notes |
|---|---|---|
| `id` | text, primary key | 12 random base-62 characters; appears in URLs |
| `host_id` | text, not null | → `user.id` |
| `title` | text, not null | 1–80 characters |
| `category` | text, not null | a key from the category registry |
| `description` | text, not null, default `''` | up to 2000 characters, plain text |
| `location` | text, not null | 1–120 characters |
| `starts_at` | timestamptz, not null | |
| `drive_url` | text, null | up to 500 characters |
| `cancelled_at` | timestamptz, null | null means active |
| `created_at`, `updated_at` | timestamptz, not null | |

Indexes: `host_id`; `starts_at`.

### 6.3 `participants`

One row per person per event. It represents an invitation until an account is attached, and a membership afterwards.

| Column | Type | Notes |
|---|---|---|
| `id` | text, primary key | random |
| `event_id` | text, not null | → `events.id`, cascade on delete |
| `email` | text, not null | the address invited, trimmed and lower-cased; for the host, their account email |
| `user_id` | text, null | → `user.id`; set once the invitation is attached to an account |
| `role` | text, not null | `host` or `guest` |
| `answer` | text, not null, default `invited` | `invited`, `going`, `maybe` or `declined` |
| `invite_token_hash` | text, null, unique | SHA-256 of the current invite token; null for the host |
| `send_status` | text, not null, default `pending` | `pending`, `sent` or `failed` |
| `last_sent_at` | timestamptz, null | |
| `invited_at` | timestamptz, not null | |
| `answered_at` | timestamptz, null | |

Constraints: unique `(event_id, email)`; unique `(event_id, user_id)` where `user_id` is not null. Indexes: `user_id`; `email`.

The screens say "Can't go" where the data says `declined`, and "Not answered" where it says `invited`.

### 6.4 `email_log`

| Column | Type | Notes |
|---|---|---|
| `id` | bigint identity, primary key | |
| `kind` | text, not null | `invite` or `signin_code` |
| `to_email` | text, not null | |
| `sent_by` | text, null | → `user.id`; the host for invitations, null for sign-in codes |
| `participant_id` | text, null | → `participants.id`, set null on delete |
| `status` | text, not null | `sent` or `failed` |
| `error` | text, null | |
| `created_at` | timestamptz, not null | |

Indexes: `(sent_by, created_at)`; `(to_email, created_at)`. The log enforces the sending limits and helps diagnose delivery problems.

## 7. Rules

"Actor" is the signed-in user making the request. A rule that fails raises one of the typed errors in 7.4.

### 7.1 Events (`lib/events.ts`)

| Function | Who | What it does |
|---|---|---|
| `createEvent` | any signed-in user | Validates the input; in one transaction inserts the event and the host's participant row (`role: host`, `answer: going`, attached to the actor) |
| `updateEvent` | host | Validates and saves. Refused if the event is cancelled |
| `cancelEvent` | host | Sets `cancelled_at`. Calling it again changes nothing |
| `getEventForUser` | attached participants | Returns the event, the actor's participant row and the member view. Raises `NotFound` for anyone else, so the event's existence is not revealed |
| `listEventsForUser` | any signed-in user | Returns the three home groups |

**Input validation**

| Field | Rule |
|---|---|
| Title | Trimmed, 1–80 characters |
| Category | One of the ten registry keys |
| Date and time | A real date and time, read as Malaysia time and stored as UTC. Past dates are allowed, so last night's dinner can be added and its bill split in Phase 2. At most five years ahead |
| Location | Trimmed, 1–120 characters |
| Description | Up to 2000 characters. Shown as plain text with line breaks kept; no HTML or Markdown |
| Drive link | Optional. Must be an `https` link, at most 500 characters, on `drive.google.com`, `docs.google.com`, `photos.google.com` or `photos.app.goo.gl` |

**Home groups.** "Today" starts at midnight Malaysia time.

| Group | Contains | Order |
|---|---|---|
| Invitations | Active events starting today or later that the actor has not answered | Soonest first |
| Upcoming | Active events starting today or later that the actor hosts or has answered, including "Can't go" | Soonest first |
| Past | Events that started before today, and cancelled events | Most recent first, limited to 30, with a note when older ones are hidden |

**Member view**

- A count line: going, maybe, can't go, not answered.
- People grouped in that order. Each shows an avatar, the display name, a "Host" tag and a "You" tag where they apply.
- An invitation with no account attached has no name. The host sees it by email address with its send status. Guests see only a count ("2 more invited").

### 7.2 Invites (`lib/invites.ts`)

| Function | Who | What it does |
|---|---|---|
| `inviteByEmail` | host, active event | Takes up to 20 addresses per submission and reports an outcome for each (below) |
| `resendInvite` | host, active event | For a participant still on `invited`. Issues a new token (the old link stops working) and sends again |
| `removeParticipant` | host | Deletes a guest's row; their link stops working. The host cannot be removed |
| `openInvite` | anyone holding the link | Resolves an invite link (below) |
| `linkInvitesForUser` | system | Runs after every sign-in (below) |

**`inviteByEmail` outcomes, per address**

| Outcome | When |
|---|---|
| `invited` | A row is created with a fresh token and the email is sent |
| `already_invited` | A row with that address already exists in the event |
| `already_member` | The address belongs to an account already attached to this event, including the host |
| `invalid` | Not a valid email address, or longer than 254 characters |
| `limit` | A sending limit was reached; nothing is created for this address |

A submission with more than 20 addresses is refused whole, as a `Validation` error on the invite box.

If the address already belongs to a Kabooom account, the new row is attached to that account immediately. The event then appears in that person's Invitations even if they never open the email.

Emails are sent during the request, three at a time. A failed send leaves the row in place with `send_status: failed`.

**Invite tokens.** 32 random bytes, base64url-encoded. Only the SHA-256 hash is stored, so a token cannot be recovered from the database.

**`openInvite(token, actor)`** — the first matching row of this table applies.

| Situation | Result |
|---|---|
| No row matches the token | `invalid` |
| The event is cancelled | `cancelled` |
| Visitor is signed out | `summary`: host's name, title, category, date and time, location |
| The actor is already in this event, through this row or another | `ok`, go to the event. If this row is a different one and still unattached, it is deleted |
| The row is attached to someone else | `used` |
| Otherwise | Attach the row to the actor; `ok` |

Attaching is a single conditional update (`… WHERE user_id IS NULL`), so two people opening the same link at once cannot both be attached.

**`linkInvitesForUser(user)`.** For every unattached row whose `email` equals the user's email: attach it to the user, or delete it if the user is already in that event. Every Kabooom account has a proven email (section 8), so this is safe.

**Limits**

| Limit | Value |
|---|---|
| Participants per event, host included | 50 |
| Addresses per invite submission | 20 |
| Invitation emails per host per rolling 24 hours, counting new invitations and resends | 100 |
| Resend cooldown per invitation | 10 minutes |

A send that failed, or one still `pending` after two minutes, can be retried at once; the retry still counts toward the daily limit.

### 7.3 RSVP (`lib/rsvp.ts`)

`setAnswer(actor, eventId, answer)` accepts `going`, `maybe` or `declined`.

- The actor must be an attached guest of the event.
- The event must not be cancelled.
- Answers can be changed at any time, including after the event has started.
- The host is always `going` and cannot change it.

### 7.4 Errors (`lib/errors.ts`)

| Error | Meaning | What the user sees |
|---|---|---|
| `Validation` | Input broke a rule; carries a message per field | The form again, with messages beside the fields and everything typed still there |
| `NotFound` | No such thing, or the actor may not see it | The 404 page |
| `Forbidden` | The actor may see it but not do this | The 404 page |
| `LimitExceeded` | A sending or size limit was hit | A message beside the control, naming the limit |
| `Conflict` | The state changed underneath, for example the event was cancelled | The page reloaded with a short notice |

## 8. Sign-in and accounts

- **Google.** A "Continue with Google" button that follows Google's sign-in branding rules. It is shown only when Google credentials are configured, so local development works without them.
- **Email code.** The visitor enters an email address and receives a 6-digit code that expires after 10 minutes and allows three attempts. Entering it signs them in. A first sign-in creates the account.
- **One account per email.** Signing in with Google and with an email code for the same address reaches the same account.
- **Proven emails only.** Google reports the address as verified; a code proves it directly. No account exists with an unproven email.
- **Sessions** last 30 days and renew while in use.
- **Display name.** Taken from Google when available. Someone who first signs in by email code has none and is sent to `/welcome` to choose one (1–50 characters) before anything else.
- **Avatar.** The Google picture when there is one; otherwise the first letter of the name on a palette colour.
- **Account page.** Change the display name, see the email address, sign out.

The sign-in page and the Sign out button use the sign-in library's browser client — send a code, verify a code, start Google sign-in, sign out — so they need JavaScript. Every other form in Kabooom is a plain form post.

Kabooom wraps the library's send-code endpoint. Left alone, the library reports success even when the email could not be sent, and it replaces the stored code before sending. The wrapper checks the per-address limits before the library runs, so a refused request never invalidates the code already in the inbox, and it turns a failed send into an error the visitor sees.

**Code-sending limits**

| Limit | Value |
|---|---|
| Per email address | One code per 60 seconds, five per hour |
| Per network address, through the library's rate limiter stored in the database | 30 requests per 10 minutes on the send-code endpoint |

The per-network limit is deliberately generous: a whole table of friends may sign up over the same restaurant Wi-Fi.

## 9. Email

One function sends every email: `Mailer.send({ to, subject, html, text })`.

| Transport | Used | Behaviour |
|---|---|---|
| SMTP | Production | Sends through the configured SMTP server with a small connection pool |
| Capture | Development and tests | Writes each message to a folder as a file, so a test can read the code or link |

The capture transport is chosen only when `MAIL_CAPTURE_DIR` is set; otherwise SMTP is used and its settings are required. With neither, the app fails with a clear error rather than silently dropping email. `MAIL_CAPTURE_DIR` is refused on Vercel, so production can never capture by mistake.

| Email | Subject | Body |
|---|---|---|
| Sign-in code | `<code> is your Kabooom sign-in code` | The code, that it expires in 10 minutes, and that it can be ignored if unrequested |
| Invitation | `<host> invited you to <title>` | Host's name, title, category, date and time in Malaysia time, location, a "View invitation" button linking to `/invite/<token>`, and a line saying it can be ignored if unexpected |

Emails have an HTML part and a plain-text part, use inline styles and load no remote images.

## 10. Screens

### 10.1 Routes

| Route | Who | Purpose |
|---|---|---|
| `/` | everyone | Landing when signed out; Your events when signed in |
| `/signin` | signed out | Sign in. Signed-in visitors are forwarded to `next` or `/` |
| `/welcome` | signed in, no name yet | Choose a display name |
| `/events/new` | signed in | Create an event |
| `/events/[id]` | attached participants | The event page |
| `/events/[id]/edit` | host | Edit the event |
| `/invite/[token]` | everyone | Invite landing |
| `/account` | signed in | Name, email, sign out |
| `/api/auth/*` | — | The sign-in library's endpoints |
| anything else | — | 404 page with a link home |

`next` is honoured only when it is a path on this site: it must start with a single `/`.

### 10.2 Navigation

Three items: **Events** (`/` and every event page), **New event** (`/events/new`), **Account** (`/account`). It appears only when signed in.

- **1150px and wider:** a rail on the left, as on the personal site.
- **Narrower:** a floating frosted pill centred at the bottom, clear of the phone's home indicator. `<main>` has bottom padding so the pill never covers content.

### 10.3 Landing

Logo; "Plan it · Split it · Settle it" in the poster's three tones; one sentence of pitch; a Sign in button; three tiles for what works today (invite by email, see who's coming, everything in one place); and one line naming what is coming (bill splitting, date voting, payment reminders). It does not present unbuilt features as available.

### 10.4 Sign in

Step one: the Google button and an email field with "Send code". Step two: a 6-digit field that accepts the phone's one-time-code autofill, "Sign in", and "Send a new code" once 60 seconds have passed.

### 10.5 Your events

Invitations, Upcoming and Past as card grids, with a friendly empty state and a "Create your first event" button when there is nothing.

Each card shows: the category cover; title; date, time and location on one line ("Sat, 31 Oct · 7:00 PM · Haidilao SS15"); how many are going; and one badge. The badge is Cancelled if the event is cancelled, otherwise Host if you host it, otherwise your answer: Going, Maybe, Can't go or Invited.

### 10.6 New event and Edit event

One form: title; category picker (a grid of the ten icons with labels; choosing one plays its animation); date; time; location; description; Drive link. Creating an event opens its page with the invite box ready.

### 10.7 Event page

Stacked sections, top to bottom:

1. Back button; the category cover; title; date and time; location, which opens a Google Maps search for that text in a new tab; a "Cancelled" badge when it applies.
2. **Your answer:** the Going / Maybe / Can't go switch. The host sees "You're hosting" instead.
3. **Drive:** an "Open shared folder" button when a link is set, opening in a new tab. The host sees "Add a Drive link" when it is not.
4. **Description**, when there is one.
5. **Members**, as in the member view (7.1).
6. **Host tools**, for the host only:
   - Invite box: a text area taking addresses separated by commas, spaces or new lines, and a summary of the outcomes ("3 invited · 1 already invited · 1 not a valid email").
   - Resend beside anyone not yet answered; Remove beside every guest, with a confirmation.
   - Edit event.
   - Cancel event, with a confirmation.

On a cancelled event the answer switch and the invite box are disabled.

### 10.8 Invite landing

- **Signed out, link valid:** who invited you, the event summary, and "Sign in to respond". Signing in returns here.
- **Signed in, link valid:** the invitation is attached and the visitor is redirected to the event page, so the token does not stay in the address bar.
- **Link invalid, used by someone else, or event cancelled:** a short page saying which, and suggesting they ask the host for a new invitation.

## 11. Look

### 11.1 Palette

Sampled from the poster. Values may be nudged to pass the automated contrast checks; the palette's character stays.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#FDF7EA` | Page background (cream) |
| `--tile` | `#F5EBDC` | Cards and tiles |
| `--tile-hover` | `#EFE2CF` | Hovered tiles |
| `--panel` | `#FCE4C6` | Highlighted panels (peach) |
| `--strong` | `#364224` | Strong surfaces: primary buttons, the landing page's closing panel (deep olive) |
| `--on-strong` | `#FDF7EA` | Text on strong surfaces |
| `--ink` | `#3C3C2A` | Headings and primary text |
| `--body-text` | `#4A4936` | Paragraphs |
| `--muted` | `#68665A` | Secondary text |
| `--brand` | `#90623C` | Wordmark and large brand text (brown) |
| `--link` | `#7E5230` | Links; darker than the brand brown so small text passes contrast on tiles |
| `--olive` | `#605C42` | Secondary accents |
| `--khaki` | `#8C8466` | Decorative only |
| `--tan` | `#AEA284` | Decorative only |
| `--tagline-1`, `--tagline-2`, `--tagline-3` | `#978B6B`, `#7C7558`, `#605C42` | The three tagline tones: the poster's tan, khaki and olive, darkened where needed to reach 3:1 on cream |
| `--accent` | `#F6A426` | Amber highlights; never used for text on cream |
| `--line` | `rgba(60, 60, 42, .12)` | Hairlines |
| `--focus` | `#1D6FE0` | Focus ring |
| `--danger` | `#A63A2B` | Destructive actions and error text |
| `--success` | `#47682F` | Confirmations |

### 11.2 Type

- **Headings and wordmark:** Bree Serif, the poster's typeface, self-hosted. Fallback: Georgia, serif.
- **Body and interface:** the system sans-serif stack used on the personal site.

### 11.3 Logo

An inline SVG of the poster's three overlapping circles — tan `#CCB496`, khaki `#7E785A`, and olive `#605C42` with a tan ring — beside the wordmark "Kabooom" in Bree Serif, coloured `--brand`. The favicon is the three circles alone.

### 11.4 Layout

Taken from the personal site: the rail, a centred content column, tiles with 28px corners, covers with 20px corners, and the auto-filling card grid. Designed for a phone first.

### 11.5 Covers

A cover is a rounded panel filled with the category's tint, with the category's icon large and centred in the category's ink colour. Cards use a 16:10 panel; the event page uses 16:9.

## 12. Motion

Ported from the personal site with the changes listed in section 18.

| Motion | Where | Source |
|---|---|---|
| Spring physics | Everything below | `spring.ts` |
| Lift on hover, press-in on tap | Event cards, tiles, large buttons (`data-lift`) | `lift.ts` |
| Cover grows into the event page; Back shrinks it again | Card → event page (`data-morph-key` / `data-morph-dest` = `event-<id>`) | `morph.ts`, `swap.ts`, `transitions.css` |
| History-aware Back | Event page | `back.ts`, `BackButton.astro` |
| Highlight springs between nav items | Rail and bottom pill | `rail.ts` |
| Highlight springs between answers | RSVP switch | new `segmented.ts`, modelled on the rail's indicator |
| Per-icon animation | Nav icons and category icons | `icon-motion.ts`, generalised from `rail-icons.ts` |

**When an icon animation plays**

- On a device with a hovering pointer: when the pointer enters the icon's link, card or picker option. It stops when the pointer leaves.
- On touch: once when a category is chosen in the picker, and once when an event page opens.

**Reduced motion.** When the device asks for reduced motion, no scripted animation plays, page transitions do not animate, and every control still works.

## 13. Icons and categories

### 13.1 Icon component

`Icon.astro` keeps the personal site's format: a 24×24 view box, 1.8 stroke, round caps and joins, `currentColor`. It holds:

- Interface icons: `calendar`, `plus`, `person`, `pin`, `folder`, `mail`.
- The ten category icons below.

The Drive button uses the neutral `folder` icon, not Google's logo. The Google mark on the sign-in button is a separate multi-colour SVG inside that button, used as Google's branding rules require; it is not part of `Icon.astro`.

### 13.2 Icon motion

`icon-motion.ts` holds one entry per animated icon, in the shape `rail-icons.ts` already uses: a duration and a list of parts, each with a selector inside the icon, an optional transform origin, keyframes and an optional delay. Every motion starts and ends at rest. `playIcon` and `stopIcon` keep their behaviour.

### 13.3 Categories

`categories.ts` is the single registry: key, label, icon, tint and ink. Adding a category means adding one entry, one icon and one motion.

| Key | Label | Icon and animation | Tint | Ink |
|---|---|---|---|---|
| `food` | Food & Dining | Bowl with chopsticks; steam rises | `#FCE4C6` | `#90623C` |
| `drinks` | Drinks & Café | Boba cup; pearls bounce | `#F1DCCB` | `#7A4A32` |
| `celebration` | Celebration | Cake; candle flame flickers | `#FBDDA6` | `#9A5B00` |
| `movies` | Movies & Shows | Clapperboard; clapper snaps | `#E4DCEB` | `#5B4A78` |
| `sports` | Sports | Shuttlecock; bounces | `#DCE8CF` | `#47682F` |
| `outdoors` | Outdoors | Mountain and sun; sun rises | `#D9E6DF` | `#2F6652` |
| `trips` | Trips | Paper plane; swoops | `#D6E6EE` | `#2E607A` |
| `games` | Games | Controller; tilts | `#F3D9D2` | `#9A4433` |
| `study` | Study | Open book; page flips | `#E9E2C6` | `#605C42` |
| `other` | Other | Sparkle; twinkles | `#ECE3D4` | `#68665A` |

Each ink must reach at least 3:1 contrast against its tint. A unit test checks every pair.

## 14. When things go wrong

| Situation | Behaviour |
|---|---|
| A form has a mistake | The form returns with a message beside each wrong field. Nothing typed is lost |
| An invitation email fails to send | The invitation is saved and marked "Not sent"; the host gets a Retry button |
| A sign-in code email fails to send | "We couldn't send the code. Try again in a moment." |
| A sending limit is reached | A message naming the limit and when to try again |
| An invite link is dead | The page described in 10.8 |
| The database is slow to wake | One retry after half a second, then an error page with a "Try again" button |
| An unknown address | The 404 page with a link home |
| An unexpected error | Logged on the server; the visitor sees a plain error page with no technical detail |

## 15. Security and privacy

- **Permissions are enforced in the rules modules** on the server. Hiding a button is never the protection.
- **Events are private.** Only attached participants can open one; everyone else gets a 404.
- **Emails are private.** Guests see names and avatars only. The host sees the addresses they typed.
- **Invite tokens** are long, random and stored only as hashes.
- **Forged form posts are refused.** Astro's origin check stays on, the sign-in library applies its own, and every change is a POST.
- **Redirects** after sign-in go only to paths on this site.
- **User text is never rendered as HTML.**
- **Limits** on invitations and sign-in codes stop Kabooom being used to send spam.
- **Secrets** live in environment variables. `.env` is git-ignored; `.env.example` lists the names.
- **Search engines** may index the landing page only.

## 16. Testing

Built test-first. Three layers:

| Layer | Tool | Covers |
|---|---|---|
| Unit | Vitest (happy-dom for scripts) | Date and time handling, ids and tokens, the `next` check, validation, category registry and its contrast rule, email templates; the ported scripts, with the personal site's existing tests for them carried over |
| Integration | Vitest against a real local Postgres, each test file on a freshly migrated database | Every rule in section 7, including permissions, limits, both ways an invitation gets attached and the race on a shared link; email sign-in through the sign-in library using the capture mailer |
| Browser | Playwright against a real server build, at phone (390×844) and desktop (1280×800) sizes | The whole loop: sign in by code → create an event → invite → a second person opens the link, signs in and answers → the host sees the answer. Also edit, cancel, remove, resend, the dead-link pages, reduced motion, and an accessibility scan of every screen |

Google sign-in needs a real Google account and cannot be automated. It is verified by hand after deployment, using a checklist in the README that also confirms the Google and email-code sign-ins for one address reach the same account.

## 17. Configuration and deployment

### 17.1 Environment variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (Neon's pooled one in production) |
| `BETTER_AUTH_SECRET` | Signs sessions |
| `BETTER_AUTH_URL` | The site's public address; also used to build links in emails |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in; optional outside production |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Email sending |
| `MAIL_FROM` | The From line, for example `Kabooom <kaboom.app.mail@gmail.com>` |
| `MAIL_CAPTURE_DIR` | Development and tests only: switches to the capture transport |

### 17.2 What the owner sets up once

The README gives step-by-step instructions. All of it is free.

1. A Vercel project connected to the `outing-website` repository.
2. A Neon database, added from Vercel's Storage tab.
3. Google sign-in credentials from Google Cloud Console, with the redirect address `<site>/api/auth/callback/google`.
4. An email sender: a Gmail account with an app password.
5. The values above entered as Vercel environment variables.

### 17.3 Deploying

- The Vercel build command runs the database migrations and then builds the site, so the tables always match the code.
- Limits worth knowing: a Gmail account can send roughly 500 emails a day; Neon's free database sleeps when idle and wakes on the next visit.
- Vercel's free plan is, as far as is known at the time of writing, for non-commercial use. That suits an app for friends; check Vercel's terms before Kabooom charges money.

## 18. Code carried over from the personal site

Files are copied from `junbuan/personal_website` and adapted; Kabooom does not depend on that repository.

| From | To | Change |
|---|---|---|
| `src/scripts/spring.ts` | same | None |
| `src/scripts/lift.ts` | same | None |
| `src/scripts/morph.ts` | same | None; the keys in the markup become `event-<id>` |
| `src/scripts/swap.ts` | same | None |
| `src/scripts/back.ts`, `BackButton.astro` | same | The fallback list is `/` |
| `src/scripts/rail.ts` | same | Kabooom's three nav items; no theme button |
| `src/scripts/rail-icons.ts` | `src/scripts/icon-motion.ts` | Keyed by icon name instead of nav section; adds the plus icon and ten category motions |
| `src/scripts/main.ts` | same | Wires only what Kabooom uses |
| `src/components/Icon.astro` | same | Keeps the format; new icon set |
| `src/components/Rail.astro` | same | Three items; bottom pill on narrow screens; theme toggle removed |
| `src/components/Card.astro`, `CardGrid.astro` | `EventCard.astro`, `CardGrid.astro` | Cover is a category panel; meta is date, time and location; badge is the role or answer |
| `src/components/DetailPage.astro` | `src/pages/events/[id].astro` and its components | Adds the answer switch, Drive button, members and host tools |
| `src/lib/nav.ts` | same | Kabooom's sections |
| `src/styles/*.css` | same names | Tokens replaced with the Kabooom palette; unused rules dropped |
| `tests/unit/` tests for spring, lift, morph, swap, back, rail | same | Adapted to the renamed sections |

Not carried over: the theme toggle, clock, weather, sky, media and copy scripts, the content collections and the GIF-stills integration.

## 19. Done means

- [ ] A new visitor can sign in with an email code, choose a display name, and reach Your events.
- [ ] A visitor can sign in with Google (verified by hand after deployment).
- [ ] A signed-in user can create an event with all seven fields and sees it under Upcoming with a Host badge.
- [ ] The host can invite several addresses at once, and each receives an email whose link opens the invitation.
- [ ] An invited friend can open the link, sign in — even with a different email address — and answer Going, Maybe or Can't go.
- [ ] A friend who already has an account sees the invitation on their home page without opening the email.
- [ ] The event page shows category, date and time in Malaysia time, location, the Drive button and all members grouped by answer; the host sees the answers change.
- [ ] Guests never see another person's email address.
- [ ] The host can edit, cancel, resend and remove; nobody else can, even by posting the forms directly.
- [ ] Someone outside an event gets a 404 for its address.
- [ ] Cards lift, covers morph into the event page and back, the nav and answer highlights spring, and every category icon animates — and none of it moves when the device asks for reduced motion.
- [ ] Every screen passes the accessibility scan at phone and desktop sizes.
- [ ] All unit, integration and browser tests pass, and the README explains setup from an empty Vercel account.
