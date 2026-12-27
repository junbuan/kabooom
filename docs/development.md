# Developing Kabooom

How to run Kabooom on your own computer, test it and find your way around the code. For putting it online, see [deploying.md](deploying.md).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.23.4 or newer and a local [Postgres](https://www.postgresql.org/download/) (the tests use version 16).

1. Create an empty database, for example `kabooom_dev`.
2. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL`: e.g. `postgres://USER:PASSWORD@localhost:5432/kabooom_dev`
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

**Signing in locally.** With `MAIL_CAPTURE_DIR=.mail` set, Kabooom sends no email: each one is written to the `.mail/` folder. Ask for a code, open the newest file there, and read the six digits at the start of its `subject`. The Google button only appears when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, so ignore it locally.

**Receipt photos locally.** Without a Gemini key, the Add a bill form just asks for the total. To try receipt reading without Google, set these in `.env` (never on Vercel):

| Setting | Effect |
|---|---|
| `RECEIPT_FAKE_TOTAL=275.50` | Every photo reads as RM 275.50 at "Test Restaurant" |
| `RECEIPT_FAKE_CURRENCY=CHF` | …in francs instead (pair with `RATES_FAKE` for the ringgit amount) |
| `RECEIPT_FAKE_SERVICE=23.85`, `RECEIPT_FAKE_TAX=13.15` | …with a service charge and tax listed |
| `RECEIPT_FAKE_ITEMS` | Fake line items for split-by-item |
| `RATES_FAKE=CHF=4.9046,THB=0.13` | Fixed exchange rates (ringgit per unit); other currencies have no rate |

## Tests

| Command | What it runs |
|---|---|
| `npm test` | Unit, component and integration tests |
| `npm run test:e2e` | Browser tests at phone and desktop sizes |
| `npm run test:e2e:parallel` | The same browser tests in parts, side by side: quicker on a computer with four cores or more |
| `npm run test:e2e:dark` | The browser tests with the phone in dark appearance, accessibility checks included |
| `npm run check` | Type-check |

- The integration and browser tests need a local Postgres they may create databases in. They use `postgres://kabooom:kabooom@localhost:5432/postgres` unless `TEST_DATABASE_URL` says otherwise. In the Claude Code cloud sandbox, `bash scripts/setup-test-db.sh` starts Postgres and creates that login.
- On another computer, run `npx playwright install chromium` once before the browser tests.
- Side by side, each part has its own server, port and database (`tests/e2e/e2e-env.mjs`). `-- --parts=2` says how many parts, and anything else after the `--` goes to Playwright: `npm run test:e2e:parallel -- --parts=2 --project=phone`.
- GitHub runs all of this except the dark run on every push (`.github/workflows/tests.yml`): the check and `npm test` on the oldest Node.js version Kabooom supports and on the one the live site uses, and the browser tests in six parts, each on its own machine. A new push to a branch stops the run before it. Vercel's builds only type-check, since the tests need Postgres and a browser.
- A browser test takes `test` and `expect` from `tests/e2e/test.ts`, not from Playwright. It closes the extra windows a test opens for a second person.
- When a browser test fails, `test-results/` has a picture of each page it had open, and the text of one. For a run on GitHub, download them from **Artifacts** at the bottom of the run's page.

## How it is built

- [Astro](https://astro.build) pages rendered on the server for whoever is signed in; no page is pre-rendered. Plain Node server locally, Vercel adapter when deployed.
- A build packs the libraries into the server, so that one that has been asleep answers sooner (`packLibraries` in `astro.config.mjs`). A new library with a native part, or that the tests replace with a fake, stays outside: add it to the list there.
- Postgres through [Drizzle](https://orm.drizzle.team): tables in `src/lib/db/schema.ts`, migrations in `drizzle/`. After changing the schema, run `npm run db:generate` and commit the new migration.
- [Better Auth](https://www.better-auth.com) for sign-in (`src/lib/auth/`); one `Mailer` for email (`src/lib/mail/`).
- What every change keeps to (the order of locks, emails after the commit, migrations that only add) is in [CLAUDE.md](../CLAUDE.md), which Claude Code reads by itself.
- Server actions in `src/actions/`; the rules they enforce live in `src/lib/`, each module with its own tests:
  - events, invitations and invite links: `events.ts`, `invites.ts`, `join-links.ts`, `membership.ts`;
  - date voting, nudges and reminders: `date-vote.ts`, `vote-nudge.ts`, `answer-by.ts`, `event-reminders.ts`, `reminders.ts`;
  - around an event: `updates.ts`, `plan-again.ts`, `plan-days.ts`, `album.ts`, `search.ts`, `my-data.ts`, `account-deletion.ts`;
  - bills in `bills/`: `split.ts` (the arithmetic, in whole sen), `breakdown.ts` (explains a share, never changes it), `item-split.ts` and `item-store.ts` (split by item), `settle-with.ts`, `summary.ts`;
  - receipt reading in `receipts/`: Gemini, or a fake for tests;
  - dates and times in `datetime.ts`, always Malaysian time.
- Who is told what: `notify.ts` says who should hear as plain data and sends emails after the change is saved. `QUIET_WHEN_MUTED` (`activity.ts`) and `QUIET_NOTICES` (`notify.ts`) list what muting silences; a kind not listed is always heard, so a new one is never silenced by accident.
- Colours in `src/styles/tokens.css` (light and dark, contrast pinned in `tests/unit/tokens.test.ts`); motion in `src/scripts/`.
- A page that comes back after a button press is put back where it was by `src/scripts/keep-place.ts`. It can only keep what it can recognise, so give a new row of a list a `data-row` and a new `<details>` a `data-panel`; `carry-over.ts` says how.
- Help, Privacy and Terms text is data in `src/lib/docs/`; `tests/unit/docs.test.ts` checks that both languages of the privacy notice say the same things and every link goes somewhere.
