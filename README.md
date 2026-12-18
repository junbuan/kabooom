<div align="center">

<img src="public/og.png" alt="Kabooom: Plan it, split it, settle it" width="640">

# Kabooom

**Plan it. Split it. Settle it.**
A free web app that helps friends plan outings, split the bill to the sen and settle up.

[**Try it: kabooom.vercel.app**](https://kabooom.vercel.app)

</div>

## For users

Planning a dinner or a weekend away usually means a group chat that never agrees on a date and one friend who ends up chasing everyone for money. Kabooom puts the whole outing in one place.

1. **Plan it.** Create an event with a place and a date, or let everyone vote on up to six dates. Invite friends by email or by a link you paste into WhatsApp. They tap Going, Maybe or Can't go, and they're in.
2. **Split it.** Snap the receipt and Google Gemini reads it. Everyone enters what they ate, or ticks the dishes they had, and the payer approves. Service charge, tax and rounding are shared in proportion, exactly to the sen.
3. **Settle it.** Everyone sees their share, how to pay, and a QR code. **I've paid** can carry a photo of the transfer slip. **Settle with Aina** clears every bill between two people in one tap, and gentle reminders do the chasing for you.

Good to know:

- **Free, and no password.** Sign in with Google or a 6-digit code sent to your email.
- **Made for the phone.** Add it to your home screen and it opens like an app, in light or dark. It's also readable on a computer.
- **Your data is yours.** Download everything Kabooom keeps about you, or delete your account, from the Account page. The privacy notice is in English and Bahasa Malaysia, as Malaysia's PDPA asks.
- **Amounts are in ringgit.** A bill can be in any of 30 currencies; everyone settles in RM.

The full tour is in [docs/features.md](docs/features.md).

## For employers and reviewers

Kabooom is a complete, deployed product: sign-in, email, a database, receipt reading by an AI model, a daily background job, an installable PWA, and a test suite that runs in CI. It is built to be correct about money and careful with people's data, and the repository is organised so that a stranger can follow how.

| | |
|---|---|
| **Scale** | About 18,000 lines of TypeScript, Astro and CSS in `src/`; 23 database migrations; more than 1,400 automated tests |
| **Stack** | [Astro](https://astro.build) (server-rendered), TypeScript, Postgres with [Drizzle](https://orm.drizzle.team), [Better Auth](https://www.better-auth.com), Nodemailer, Google Gemini, Vitest, Playwright, Vercel and Neon |

### What it shows

- **Correct money.** Every amount is a whole number of sen, never a float. The split arithmetic (`src/lib/bills/split.ts`, `item-split.ts`) shares service charge, tax and rounding in proportion to each meal and always adds back to the total. A separate pure module (`breakdown.ts`) explains a share to the user and is not allowed to change it.
- **Rules live on the server.** Pages render for whoever is signed in, and every rule is enforced in `src/lib/` and the server actions, not in the UI. For example, nobody can leave an event or be removed while an unsettled bill ties them to money, so no debt can disappear.
- **Tested at every level.** Unit and component tests; integration tests against a real Postgres (each test file creates its own database); and Playwright browser tests at phone and desktop sizes, in light and dark, with automated accessibility checks (axe). GitHub Actions runs all of it on every push. Colour contrast is pinned by a test.
- **Safe deploys.** Vercel's build type-checks, builds, and migrates the database only for the live site, and only after the build has worked, so a preview branch can never change the live tables. The test fakes for email, receipts and exchange rates refuse to run on Vercel, so they can't be left on by mistake.
- **Privacy by design.** Data export and account deletion are built in (deleted accounts are anonymised so other people's bills still make sense). Transfer slips are deleted once the payer answers. The English and Bahasa Malaysia privacy notices are checked by a test to say the same things.
- **Idempotent background work.** A daily job sends reminders, and records each email before sending it so a double run never emails anyone twice. One rule file says what muting an event silences, and anything not listed is heard by default, so a new kind of notification is never silenced by accident.
- **Care for the details.** Installable PWA with an offline page that never stores signed-in pages, a print stylesheet, a spring-motion layer, and a typeface chosen for readability (Atkinson Hyperlegible).
- **Written down.** Each feature has a design spec and an implementation plan in [`docs/superpowers`](docs/superpowers), so the reasoning behind the code is in the repository.

### Where to look in the code

| If you want to see… | Start at |
|---|---|
| The money maths | `src/lib/bills/split.ts`, `item-split.ts`, `tests/unit/` |
| Business rules for events and membership | `src/lib/events.ts`, `membership.ts`, `invites.ts` |
| How notifications and emails are decided | `src/lib/notify.ts`, `activity.ts` |
| Receipt reading and its test fake | `src/lib/receipts/` |
| The database | `src/lib/db/schema.ts`, `drizzle/` |
| The tests | `tests/integration/`, `tests/e2e/` |
| The CI pipeline | `.github/workflows/tests.yml`, `scripts/vercel-build.mjs` |

## Run it yourself

You need Node.js 22.23.4 or newer and a local Postgres. Copy `.env.example` to `.env`, set `DATABASE_URL`, `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET`, then:

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:4321. Locally, emails are written to a `.mail/` folder instead of being sent, so you can sign in by reading the code from the newest file there.

## Documentation

- [Features](docs/features.md): the full tour of what Kabooom does.
- [Developing](docs/development.md): running it, the fake receipt settings, tests, and how the code is laid out.
- [Deploying](docs/deploying.md): putting it online for free, every environment variable, a by-hand checklist, and operating limits.
- [Design specs](docs/superpowers/specs) and [plans](docs/superpowers/plans): why each feature is built the way it is.
- [Review and suggestions](review%26suggestion.md): an independent review of the app from December 2026.
