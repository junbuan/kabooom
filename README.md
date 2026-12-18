# Kaboom

**Plan it. Split it. Settle it.** Kaboom is a free web app that helps friends organise outings: pick a date, invite people, split the bill and chase who still owes whom. Money is in ringgit (RM), times are Malaysian time, and the app is in English, with Bahasa Malaysia in the privacy notice (as Malaysia's PDPA asks) and beneath each emailed invitation.

There is no password: people sign in with Google or a 6-digit code emailed to them.

## Contents

- [What it does](#what-it-does)
- [Run it on your computer](#run-it-on-your-computer)
- [Put it online](#put-it-online)
- [After the first deploy, check by hand](#after-the-first-deploy-check-by-hand)
- [Tests](#tests)
- [Good to know](#good-to-know)
- [How it is built](#how-it-is-built)
- [Where to read more](#where-to-read-more)

## What it does

This is the short version. The **Help** page (and the designs in [`docs/superpowers/specs`](docs/superpowers/specs)) explain each feature in full.

### Events and people

- **Events.** A name, a place and a start date, with optional end date and times (a dinner from 7 PM to 10 PM, or a trip from Friday to Sunday). The organiser can edit, **cancel** (everyone is told; its bills can still be settled), or **hand over** the event to a member who is Going. Past events wear an **Ended** tag and live under **History**.
- **Plan and place.** A **Plan** holds the itinerary (links are clickable; a multi-day trip can **Add a heading for each day**). The place opens a map search and **Directions** (Google Maps, Waze, Apple Maps, or copy the address). Members can **Add to calendar** (.ics or Google Calendar).
- **Answers.** Everyone invited answers **Going**, **Maybe** or **Can't go**, and can change their mind. The event page shows counts without names, and groups people by answer. The organiser can set an **Answer by** date; the daily job emails anyone with an account who hasn't answered, once.
- **Date voting.** Not sure of the date? Offer up to 6. People tick **I can make it**, the page shows which date leads and who hasn't voted (with a **Nudge** once a day at most), and the organiser picks one.
- **Inviting.** By email (English with Bahasa Malaysia beneath), or by an **invite link** to paste into WhatsApp, Telegram or anywhere else; **Send on WhatsApp** opens a ready-made message. Opening a link shows who invited you and the three answers; tap one, sign in, and you're in with that answer. The organiser can resend, withdraw or reset invitations, nudge everyone, and let members share the link too.
- **Plan again.** Starts a new event from an old one (name, place, plan, times), with **Same day next week/month**, and can email an invitation to the people who came.
- **Leaving and removing.** Anyone but the organiser can **Leave event** (asks twice); the organiser can **Remove** a member. Nobody can leave or be removed while still tied to an unsettled bill, so no debt disappears. People who answered **Can't go** are taken off the event on its morning, once they owe nothing.
- **Updates and photos.** The organiser can **Post an update** (1,000 characters, five a day, emailed to everyone). After the event the organiser can link a Google Photos or iCloud album; Kaboom keeps no photos itself.

### Bills

- **Splitting.** Anyone in the event adds a bill, optionally from a receipt photo that Google Gemini reads (total, service charge, tax and, for split-by-item, the line items). Everyone enters what they ate; the payer (or organiser) approves each meal. Service charge, tax and rounding are shared in proportion to meals, exactly to the sen.
- **Split by item.** List what was ordered (typed, pasted or read off the photo for checking), everyone ticks what they had, and shared dishes are divided to the sen.
- **Other currencies.** A bill can be in any of 30 currencies; everyone settles in ringgit, using the European Central Bank's daily rate (through Frankfurter) as a suggestion the payer can change.
- **Paying.** A closed bill shows each share, the payer's **How to pay me** note and QR code, and an **I've paid** button that can carry a photo of the transfer slip. The payer confirms with **Got it**, or records cash with **Mark as paid**.
- **Settling up.** The **Bills dashboard** shows what was spent and who still owes whom. **Settle with…** pays every bill between two people in one tap. Where two people owe each other, the difference is shown ("netted off"), though each share is still paid on its own bill.
- **Reminders.** Three days after a bill closes, anyone who still owes gets an email, then every three days, five times at most. The payer can also **Remind** by hand.
- **Sharing and printing.** A plain-text summary, a spreadsheet (CSV) and **Print or save as PDF**; pages print without the nav.

### Around the app

- **Home** shows what's coming up, bills waiting on you, and invitations to answer. **Search** finds events and bills you can already open.
- **Notifications.** The bell opens your **To do** list and what your friends did. Emails go out for changes that matter (a date picked, an event changed or cancelled, a bill closed, a payment said) and can be turned off on the Account page or by **muting an event**. The day before an event, everyone Going or Maybe gets one reminder email.
- **Your data.** **Download my data** saves everything Kaboom keeps about you as JSON. **Delete account** asks twice and is refused while you still organise an event others are in or are tied to money; otherwise it anonymises you ("Former member") and removes your sign-ins.
- **Help, Privacy, Terms and Contact** are in every footer and readable without signing in. Privacy is in English and Bahasa Malaysia.
- **On your phone.** Installable to the home screen with its own icon and an "You're offline" page (the service worker never stores signed-in pages). Light and dark follow the phone, with a sun-and-moon button to override.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.23.4 or newer and a local [Postgres](https://www.postgresql.org/download/) (the tests use version 16).

1. Create an empty database, for example `kaboom_dev`.
2. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL`: e.g. `postgres://USER:PASSWORD@localhost:5432/kaboom_dev`
   - `BETTER_AUTH_URL`: `http://localhost:4321`
   - `BETTER_AUTH_SECRET`: any long random string (`openssl rand -base64 32`)
   - `MAIL_CAPTURE_DIR`: leave it as `.mail`
3. Install, create the tables, and start:

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:4321.

**Signing in locally.** With `MAIL_CAPTURE_DIR=.mail` set, Kaboom sends no email: each one is written to the `.mail/` folder. Ask for a code, open the newest file there, and read the six digits at the start of its `subject`. The Google button only appears when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, so ignore it locally.

**Receipt photos locally.** Without a Gemini key, the Add a bill form just asks for the total. To try receipt reading without Google, set these in `.env` (never on Vercel):

| Setting | Effect |
|---|---|
| `RECEIPT_FAKE_TOTAL=275.50` | Every photo reads as RM 275.50 at "Test Restaurant" |
| `RECEIPT_FAKE_CURRENCY=CHF` | …in francs instead (pair with `RATES_FAKE` for the ringgit amount) |
| `RECEIPT_FAKE_SERVICE=23.85`, `RECEIPT_FAKE_TAX=13.15` | …with a service charge and tax listed |
| `RECEIPT_FAKE_ITEMS` | Fake line items for split-by-item |
| `RATES_FAKE=CHF=4.9046,THB=0.13` | Fixed exchange rates (ringgit per unit); other currencies have no rate |

## Put it online

Six one-time steps, all free: Vercel hosts it, Neon holds the data, and a Gmail account sends the email.

### 1. Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub.
2. **Add New… → Project** and import this repository.
3. Leave the build settings alone: `vercel.json` runs `scripts/vercel-build.mjs`, which type-checks, builds, and (only for the live site) migrates the database.
4. In **Settings → General → Node.js Version**, choose 22.x or later.
5. The first deploy fails until the steps below are done. That is expected.

### 2. Database (Neon)

In the Vercel project's **Storage** tab: **Create Database → Neon**, accept the free plan, and connect it. This adds `DATABASE_URL` for you.

### 3. Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com), create a project called Kaboom.
2. **APIs & Services → OAuth consent screen**: External, fill in the app name and your email, publish it.
3. **Credentials → Create Credentials → OAuth client ID**, type **Web application**.
4. **Authorised JavaScript origins**: your site's address, e.g. `https://your-site.vercel.app`.
5. **Authorised redirect URIs**: that address plus `/api/auth/callback/google`.
6. Copy the **Client ID** and **Client secret** for step 6.

### 4. Email (Gmail)

1. Use a Gmail account for Kaboom and turn on **2-Step Verification**.
2. Create an [app password](https://myaccount.google.com/apppasswords) named Kaboom and copy the 16 characters.

### 5. Receipt reading (Gemini, optional)

Without it, people type each bill's total. In [Google AI Studio](https://aistudio.google.com), **Get API key → Create API key**, and use it as `GEMINI_API_KEY`.

### 6. Environment variables

In the Vercel project: **Settings → Environment Variables**. Add these, then **redeploy**.

| Name | What it is | Where the value comes from |
|---|---|---|
| `DATABASE_URL` | The database connection | Added for you in step 2 |
| `BETTER_AUTH_URL` | Your site's public address | e.g. `https://your-site.vercel.app` (no trailing slash) |
| `BETTER_AUTH_SECRET` | Signs sessions | `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in | Step 3 |
| `SMTP_HOST` | Email server | `smtp.gmail.com` |
| `SMTP_PORT` | Email server port | `465` |
| `SMTP_USER` | The Gmail address | Step 4 |
| `SMTP_PASS` | The Gmail app password | Step 4 (the 16 characters, not the account password) |
| `MAIL_FROM` | Who emails come from | `Kaboom <your.address@gmail.com>` |
| `GEMINI_API_KEY` | Reads receipts (optional) | Step 5 |
| `GEMINI_MODEL` | Which Gemini model (optional) | Unset means `gemini-3.5-flash` |
| `CONTACT_EMAIL` | Where the Contact page's mail goes (optional) | Any inbox you read; unset uses `MAIL_FROM` |
| `CRON_SECRET` | Lets only Vercel's daily job run | `openssl rand -hex 32`, marked **Sensitive** |

Do **not** set `MAIL_CAPTURE_DIR`, `RECEIPT_FAKE_*` or `RATES_FAKE` on Vercel. They are for your own computer and the tests, and Kaboom refuses to send email, read a receipt or look up a rate there while they are set, so real email, receipts and rates can't be switched off by mistake.

If you later move to your own domain, update `BETTER_AUTH_URL` and the two addresses in step 3.

## After the first deploy, check by hand

Google sign-in and the phone behaviours can't be tested automatically. Try these once on the live site:

**Sign-in and pages**
- [ ] Sign in with an email code: the email arrives, the code works, you're asked for a display name. Sign out.
- [ ] Sign in with **Google** using the same address: you land on Home and your display name is unchanged (one account, not two).
- [ ] Ask for a code twice in a row: the second says "Please wait a minute before asking for another code."
- [ ] Signed out, open **Contact** (it shows an address you read), **Privacy** and **Terms**.

**Events and email**
- [ ] Create an event and invite another address of yours; the invitation arrives and its link brings you in.
- [ ] On your phone, tap **Share…** under Invite link and send it to yourself in WhatsApp; opening it shows the event and the three answer buttons.
- [ ] Change an event's place: friends get an email and a notification, you don't. **Cancel** a spare event: friends are told and it moves to History.
- [ ] As a friend, **Leave event** (asks twice). As the organiser, **Remove** a member.
- [ ] **Settings → Cron Jobs** in Vercel lists `/api/cron/reminders` daily, and opening it in a browser answers `{"error":"unauthorized"}`.

**Bills**
- [ ] Add a bill with a photo of a real receipt: the total fills in within seconds (if "Couldn't read this receipt", see Good to know).
- [ ] On a bill with a receipt photo, **Split by item → Read the items from the receipt photo**. Items come out close to the receipt, as a list to check. Fix a price, tick items from another phone, approve the meal, close the bill.
- [ ] On a closed bill, as the one who owes, **Add a transfer slip** and tap **I've paid**. As the payer, **View slip** opens it and **Got it** makes it disappear.
- [ ] **Receipt photo** opens over the bill: scroll, pinch to zoom, tap the **X** to return where you were.
- [ ] On **Add a bill**, **Take a photo** opens the camera and **Choose from gallery** opens your library; the photo's name shows and the total fills in.

**Phone**
- [ ] The nav sits at the bottom on a phone and at the top, centred, on a computer.
- [ ] **Add to Home Screen** (Chrome says **Install app**): it opens full-screen with the Kaboom icon. In airplane mode you see "You're offline" with **Try again**.
- [ ] Set the phone to dark: Kaboom, its nav and the browser bar turn dark and stay readable. With the phone on light, press the sun-and-moon button: every page turns dark and stays dark after reload. Clear the site's data and Kaboom follows the phone again.
- [ ] In the installed app, open an event from **Events** and tap **‹ Events**: you're back on the Events page.

**Account**
- [ ] With a throwaway account, **Delete account** (asks twice): you land signed out, and signing in again starts empty.

If a page shows "Something went wrong", open the Vercel project's **Logs** tab. A missing setting is named there, e.g. `Email is not configured. Missing: SMTP_PASS`.

## Tests

| Command | What it runs |
|---|---|
| `npm test` | Unit, component and integration tests |
| `npm run test:e2e` | Browser tests at phone and desktop sizes |
| `npm run test:e2e:dark` | The browser tests with the phone in dark appearance, accessibility checks included |
| `npm run check` | Type-check |

- The integration and browser tests need a local Postgres they may create databases in. They use `postgres://kaboom:kaboom@localhost:5432/postgres` unless `TEST_DATABASE_URL` says otherwise. In the Claude Code cloud sandbox, `bash scripts/setup-test-db.sh` starts Postgres and creates that login.
- On another computer, run `npx playwright install chromium` once before the browser tests.
- GitHub runs the check, `npm test` and the browser tests on every push (`.github/workflows/tests.yml`). Vercel's builds only type-check, since the tests need Postgres and a browser.

## Good to know

**Limits**
- **Email.** A Gmail account sends roughly 500 emails a day, plenty for friends. A custom domain with an email provider lifts it with no code change, since Kaboom only needs the `SMTP_*` and `MAIL_FROM` settings. Reminders, day-before emails and change emails all count toward it (a table of 40 is 40 day-before emails).
- **Sending limits.** One sign-in code per address per minute, five per hour, three tries per code; 100 invitations a day per organiser; five updates a day per event.
- **Vercel's free plan** is for non-commercial use. Check its terms before Kaboom charges money.

**The daily job** (`/api/cron/reminders`, 01:00 UTC, about 9 AM in Malaysia; on the free plan it may start any time within that hour) does all of these:
- payment reminders: one email per person who owes, however many bills; a failed one waits for the next round;
- day-before emails, written to `email_log` before sending so a double run never sends twice;
- answer-by nudges;
- removing "Can't go" people on the morning of the event (tried again the next day if they still owe or are owed); events whose date is still being voted on are skipped.

**Data and privacy**
- **Receipt photos go to Google.** Each is sent to Gemini to read, and is kept with the bill in your own database. On Gemini's free tier, Google may use what it receives to improve its products, so don't photograph anything private.
- **Transfer slips** are kept only until the payer answers, shown only to the sender, the payer and the organiser, and never kept by the browser. A bank slip can show an account number.
- **Deleting an account** anonymises the row rather than removing it, so other people's settled bills keep making sense. Signing up again with the same address starts a new account.

**Hosting**
- **The database sleeps.** Neon's free database sleeps when idle, so the first page after a quiet spell can take a second or two longer. A thin bar runs along the top while a page loads, and if the database is still waking, the error page says so and offers to retry.
- **Preview deployments.** Vercel builds a preview of every branch, but only the live site's build migrates the database. Unless you turn on Neon's preview branches, a preview uses the live database, so try a schema change on your own computer first.
- **If every receipt says "Couldn't read this receipt".** Your key's free tier may not include `gemini-3.5-flash`: set `GEMINI_MODEL` to `gemini-3.5-flash-lite` and redeploy. The same message appears when the free tier's daily limit is used up; people can still type the total.
- **The installed app and offline page** come from `public/manifest.webmanifest`, `public/sw.js` and `public/offline.html`. After changing `public/favicon.svg`, run `node scripts/make-icons.mjs` to redraw the icons.

## How it is built

- [Astro](https://astro.build) pages rendered on the server for whoever is signed in; no page is pre-rendered. Plain Node server locally, Vercel adapter when deployed.
- Postgres through [Drizzle](https://orm.drizzle.team): tables in `src/lib/db/schema.ts`, migrations in `drizzle/`. After changing the schema, run `npm run db:generate` and commit the new migration.
- [Better Auth](https://www.better-auth.com) for sign-in (`src/lib/auth/`); one `Mailer` for email (`src/lib/mail/`).
- Server actions in `src/actions/`; the rules they enforce live in `src/lib/`, each module with its own tests:
  - events, invitations and invite links: `events.ts`, `invites.ts`, `join-links.ts`, `membership.ts`;
  - date voting, nudges and reminders: `date-vote.ts`, `vote-nudge.ts`, `answer-by.ts`, `event-reminders.ts`, `reminders.ts`;
  - around an event: `updates.ts`, `plan-again.ts`, `plan-days.ts`, `album.ts`, `search.ts`, `my-data.ts`, `account-deletion.ts`;
  - bills in `bills/`: `split.ts` (the arithmetic, in whole sen), `breakdown.ts` (explains a share, never changes it), `item-split.ts` and `item-store.ts` (split by item), `settle-with.ts`, `summary.ts`;
  - receipt reading in `receipts/`: Gemini, or a fake for tests;
  - dates and times in `datetime.ts`, always Malaysian time.
- Who is told what: `notify.ts` says who should hear as plain data and sends emails after the change is saved. `QUIET_WHEN_MUTED` (`activity.ts`) and `QUIET_NOTICES` (`notify.ts`) list what muting silences; a kind not listed is always heard, so a new one is never silenced by accident.
- Colours in `src/styles/tokens.css` (light and dark, contrast pinned in `tests/unit/tokens.test.ts`); motion in `src/scripts/`.
- Help, Privacy and Terms text is data in `src/lib/docs/`; `tests/unit/docs.test.ts` checks that both languages of the privacy notice say the same things and every link goes somewhere.

## Where to read more

- [`docs/superpowers/specs`](docs/superpowers/specs): the design behind each feature.
- [`docs/superpowers/plans`](docs/superpowers/plans): the step-by-step plans they were built from.
- [`review&suggestion.md`](review%26suggestion.md): an independent review of the app from December 2026.
