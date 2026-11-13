# Kaboom

Kaboom is a free web app that helps friends organise outings: plan it, split it, settle it.

This repository holds the **foundation**: the Kaboom look and motion, sign-in with Google or an emailed code, a display name, an account page, and an empty "Your events" home. Events, invitations and RSVP come next; bill splitting, date voting and payment reminders after that. The design is in [`docs/superpowers/specs`](docs/superpowers/specs).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.23.4 or newer and a local [Postgres](https://www.postgresql.org/download/) (version 16 is what the tests use).

1. Create an empty database, for example `kaboom_dev`.
2. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL`: your local database, e.g. `postgres://USER:PASSWORD@localhost:5432/kaboom_dev`
   - `BETTER_AUTH_URL`: `http://localhost:4321`
   - `BETTER_AUTH_SECRET`: any long random string (`openssl rand -base64 32` makes one)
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

**Signing in locally.** With `MAIL_CAPTURE_DIR=.mail` set, Kaboom does not send email. Each email is written to the `.mail/` folder as a file instead. To sign in, ask for a code, open the newest file in `.mail/`, and read the six digits at the start of its `subject`.

The Google button only appears when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, so you can ignore Google on your own computer.

## Put it online

Five one-time steps. All of them are free.

### 1. Vercel

1. Sign in at [vercel.com](https://vercel.com) with your GitHub account.
2. **Add New… → Project**, and import the `outing-website` repository.
3. Leave the build settings alone: `vercel.json` already tells Vercel to build, and to update the database's tables when it builds the live site.
4. In **Settings → General → Node.js Version**, choose the newest version offered (22.x or later).
5. The first deploy will fail until the steps below are done. That is expected.

### 2. Database (Neon)

1. In the Vercel project, open the **Storage** tab.
2. **Create Database → Neon**, accept the free plan, and connect it to the project.
3. This adds `DATABASE_URL` to the project for you. Nothing to copy.

### 3. Google sign-in

1. Open [Google Cloud Console](https://console.cloud.google.com), create a project called Kaboom.
2. **APIs & Services → OAuth consent screen**: choose External, fill in the app name and your email, and publish it.
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type **Web application**.
4. Under **Authorised JavaScript origins**, add your site's address, e.g. `https://your-site.vercel.app`.
5. Under **Authorised redirect URIs**, add your site's address followed by `/api/auth/callback/google`, e.g. `https://your-site.vercel.app/api/auth/callback/google`.
6. Copy the **Client ID** and **Client secret**. They become `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` below.

### 4. Email (Gmail)

Kaboom sends sign-in codes (and later, invitations) through a Gmail account.

1. Create a Gmail account for Kaboom, or use one you already have.
2. In that Google Account, turn on **2-Step Verification** (Security → 2-Step Verification).
3. Go to [App passwords](https://myaccount.google.com/apppasswords), create one named Kaboom, and copy the 16 characters.

### 5. Environment variables

In the Vercel project: **Settings → Environment Variables**. Add each of these, then **redeploy**.

| Name | What it is | Where the value comes from |
|---|---|---|
| `DATABASE_URL` | The database connection | Added for you in step 2 |
| `BETTER_AUTH_URL` | Your site's public address | e.g. `https://your-site.vercel.app` (no slash at the end) |
| `BETTER_AUTH_SECRET` | A secret that signs sessions | Make one: `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID` | Google sign-in | Step 3 |
| `GOOGLE_CLIENT_SECRET` | Google sign-in | Step 3 |
| `SMTP_HOST` | Email server | `smtp.gmail.com` |
| `SMTP_PORT` | Email server port | `465` |
| `SMTP_USER` | The Gmail address | Step 4 |
| `SMTP_PASS` | The Gmail app password | Step 4 (the 16 characters, not the account password) |
| `MAIL_FROM` | Who emails appear to come from | `Kaboom <your.address@gmail.com>` |

Do **not** set `MAIL_CAPTURE_DIR` on Vercel. It is for your own computer and the tests only, and Kaboom refuses to start with it there, so real email can never be switched off by mistake.

If you later move to your own domain, change `BETTER_AUTH_URL` and the two addresses in step 3 to match.

## After the first deploy, check by hand

Google sign-in cannot be tested automatically, so try these once on the live site:

- [ ] Sign in with an email code. The email arrives, the code works, and you are asked for a display name.
- [ ] Sign out.
- [ ] Sign in with **Google**, using the same email address. You land on Your events, and the Account page still shows the display name you chose: it is one account, not two.
- [ ] Sign out, ask for a code, then ask for another straight away. You see "Please wait a minute before asking for another code."
- [ ] Open the site on your phone. The nav sits at the bottom of the screen.

If a page shows "Something went wrong", open the Vercel project's **Logs** tab. A missing setting is named there, for example `Email is not configured. Missing: SMTP_PASS`.

## Tests

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run check
```

- `npm test` runs the unit, component and integration tests. `npm run test:e2e` runs the browser tests at phone and desktop sizes. `npm run check` type-checks the project.
- The integration and browser tests need a local Postgres they may create databases in. They use `postgres://kaboom:kaboom@localhost:5432/postgres` unless `TEST_DATABASE_URL` says otherwise. In the Claude Code cloud sandbox, `bash scripts/setup-test-db.sh` starts Postgres and creates that login.
- On another computer, run `npx playwright install chromium` once before the browser tests.

## Good to know

- **Email limit.** A Gmail account sends roughly 500 emails a day. That is plenty for friends; a custom domain with an email provider lifts it later without code changes, because Kaboom only needs the five `SMTP_*` / `MAIL_FROM` settings.
- **The database sleeps.** Neon's free database goes to sleep when nobody is using Kaboom and wakes on the next visit. The first page after a quiet spell can take a second or two longer.
- **Preview deployments.** Vercel also builds a preview of every branch you push. Only the live site's build updates the database's tables; previews never do. Unless you turn on Neon's preview branches, a preview uses the live database, so try a branch that changes the database on your own computer first.
- **Vercel's free plan** is for non-commercial use. That suits an app for friends; check Vercel's terms before Kaboom charges money.
- **Sending limits.** One sign-in code per address per minute, five per hour, and three tries per code.

## How it is built

- [Astro](https://astro.build) pages, rendered on the server for whoever is signed in.
- Postgres through [Drizzle](https://orm.drizzle.team); table definitions in `src/lib/db/schema.ts`, migrations in `drizzle/`.
- [Better Auth](https://www.better-auth.com) for sign-in, wrapped in `src/lib/auth/`.
- Email through one `Mailer` in `src/lib/mail/`.
- The motion (spring, lift, page morph, nav highlight, icon animations) in `src/scripts/`, ported from the personal site.

After changing `src/lib/db/schema.ts`, run `npm run db:generate` to write a new migration, and commit it.
