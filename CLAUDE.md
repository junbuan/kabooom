# Kabooom

A web app for planning outings and splitting bills, live at kabooom.vercel.app. Read `docs/development.md` before running, testing or finding your way around it: it has every command and a map of the code. This file holds what neither it nor the code will tell you in time.

## Running the tests

- In a cloud session, start with `npm ci` and `bash scripts/setup-test-db.sh`. The script starts Postgres and creates the login the integration and browser tests use.
- `npm run check` is the type check. Plain `tsc` can't read `.astro` files, so it reports errors that aren't there.
- Run one browser test command at a time: each builds into `dist/`. `npm run test:e2e:parallel` runs them all in about 12 minutes on 4 cores, and builds once for all its parts.
- Before you commit, `npm run check` and `npm test` pass, and so do the browser tests of the pages you changed. After a change to how pages look, also `long-words`, `responsive` and `dark-responsive` in `tests/e2e/`: between them they open the pages at phone and computer widths, in light and dark, and measure what sticks out.

## Rules the code keeps

- **Rules live in `src/lib/`.** They decide what is allowed and refuse with the helpers in `errors.ts`. An action reads the input and calls a rule through `runRule`, and the page it was posted to redirects to a fresh copy when it worked. A page or download that only reads catches the `RuleError` itself and answers 404.
- **Locks go in one order**: the event, then the people in it (`participants`), then their bills, then the account (`user`). Take a new lock `for no key update`. `for update`, which some older code still uses, also holds up every row that only points at the one you locked, and that has caused deadlocks before. For one bill, use `withBillLock`.
- **Emails go after the commit.** A rule adds them to its `outbox` and the action sends them. `recordActivity` goes in the same transaction as the change it tells of.
- **Money is a whole number** of sen, or of the smallest unit of the bill's currency. `bills.totalSen` is always ringgit. `mealSen`, item amounts, service charge and tax are in the bill's own currency.
- **Times go through `src/lib/datetime.ts`.** The server's clock is UTC; everything shown or typed is Malaysian time.
- **Words are plain, friendly British English**, and a person is "they". Comments say why, in full sentences.

## Changing the database

Edit `src/lib/db/schema.ts`, run `npm run db:generate`, and commit what it adds to `drizzle/`. Migrations only add: a new table, or a column that is nullable or has a default. The live site migrates while the previous version is still answering requests, and a preview reads the live database before any migration has run, so old code has to work on new tables and new code on old ones.

## When a test fails in a file you never touched

Some tests hold two places together: a colour and its contrast, the privacy notice in English and Malay, the deploy settings and their guide, what `src/scripts/main.ts` brings along to every visitor's browser. The comment at the top of the test says which two and why. Make the same change in the other place.

## Before changing how something behaves

Search `docs/superpowers/specs/` for it. The design says why it was built that way, and several oddities are deliberate: a guest's meal starts as Waiting, answers stay open after an event, a cancelled event still takes bills. The specs are dated, so where one disagrees with the code and its tests, the code is right.
