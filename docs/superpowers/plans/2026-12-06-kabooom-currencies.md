# Bills in Other Currencies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bill can be in any of 30 currencies; Kabooom converts it to ringgit once, with the day's rate that the payer can change, and everything after that stays ringgit.

**Architecture:** `bills.total_sen` stays the ringgit total, so everything that settles or sums money is correct by default. A bill gains `currency` and `foreign_total`; meals on a foreign bill are stored in the bill's currency, and the existing split (share = ringgit total × meal ÷ sum of meals) runs unchanged on the ringgit total. Rates come from the Frankfurter service through a cached server module and `/api/rates`; the browser fills the ringgit box live, and the server does the same lookup on save when it was left empty.

**Tech Stack:** Astro 7 (server output, actions), Drizzle 0.45 + Postgres, Zod 4, TypeScript, Vitest (unit, components, integration), Playwright (desktop and phone).

**Spec:** `docs/superpowers/specs/2026-12-06-kabooom-currencies-design.md` (cited as "Spec §n")

## Global Constraints

- Same stack and hosting as now (Astro, Drizzle with Postgres, Vercel). No API key and no new account.
- The change to the database is additive: existing bills become ringgit bills untouched, and `total_sen` keeps meaning "the ringgit total".
- The split arithmetic (Bill split §7) is unchanged and still exact to the sen.
- Every existing test for ringgit bills passes unchanged (a task may edit a test only where this plan says so).
- Everything works without JavaScript; with it, the ringgit amount fills in live.
- Copy never assumes anyone's pronouns.
- Nothing but currency codes is sent to the rate service.
- Postgres stops between shell commands: every test command that needs it starts with `bash scripts/setup-test-db.sh >/dev/null 2>&1;` in the same command. Run one Playwright run at a time, with `--trace off`.
- Commit messages end with the attribution lines the session was given.
- Another Claude session also pushes to this branch: never force-push, and see "How each part ships".

## How each part ships

Parts end after Task 2 (rates), Task 10 (foreign bills) and Task 11 (receipts). After a part's last task:

1. Run everything: `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run`, then `npx astro check`, then `npx playwright test --trace off`. All green.
2. `git fetch origin claude/nice-goldberg-0zlo2l main`. If the remote branch has commits you don't have, `git rebase origin/claude/nice-goldberg-0zlo2l`, re-run what they could affect, and never force.
3. Push the branch: `git push origin HEAD:refs/heads/claude/nice-goldberg-0zlo2l`, then move main to the same commit: `git push origin HEAD:refs/heads/main`. If main is rejected, stop and tell the owner.
4. With the Vercel connector, confirm the production deployment of that commit is READY and `kabooom.vercel.app` serves it (if the push started no build, create one from git).

## Review Focus

The failure modes a person is most likely to hit that no single task's happy path covers; each has its pinning test in the task named:

1. **A foreign amount added into a ringgit sum** (Home's "You owe" / "Owed to you", event totals, History's "spent"): Task 6, "keeps every sum in ringgit".
2. **An amount wrong by a factor of 1,000** ("50.000" rupiah, "12.5" yen): Task 1 parsing table, and Task 6, "reads a rupiah meal of 50.000 as fifty thousand".
3. **No rate stops a bill being added**, and the form keeps what was typed: Task 8, "without a rate, the form keeps what was typed".
4. **A stored ringgit amount moving without anyone editing it** (a rate refresh, a total edit): Task 5, "scales the ringgit amount with the total, and a typed one wins".
5. **Existing ringgit bills and old Activity lines** (no currency stored) behave exactly as before: Task 3 (default and constraint) and Task 7 ("a line with no currency reads as ringgit").

---

### Task 1: Currencies, amounts and conversion

**Files:**
- Create: `src/lib/currency.ts`
- Test: `tests/unit/currency.test.ts`

**Interfaces:**
- Consumes: `parseAmount`, `formatAmount`, `plainAmount` from `src/lib/money.ts` (unchanged).
- Produces (all pure, no server imports, so browser scripts can use them):
  - `interface Currency { code: string; name: string; decimals: 0 | 2 }`
  - `CURRENCIES: readonly Currency[]`: ringgit first, then the other 29 by code. Names exactly as the service lists them: AUD Australian Dollar, BRL Brazilian Real, CAD Canadian Dollar, CHF Swiss Franc, CNY Chinese Renminbi Yuan, CZK Czech Koruna, DKK Danish Krone, EUR Euro, GBP British Pound, HKD Hong Kong Dollar, HUF Hungarian Forint, IDR Indonesian Rupiah, ILS Israeli New Shekel, INR Indian Rupee, ISK Icelandic Króna, JPY Japanese Yen, KRW South Korean Won, MXN Mexican Peso, MYR Malaysian Ringgit, NOK Norwegian Krone, NZD New Zealand Dollar, PHP Philippine Peso, PLN Polish Złoty, RON Romanian Leu, SEK Swedish Krona, SGD Singapore Dollar, THB Thai Baht, TRY Turkish Lira, USD United States Dollar, ZAR South African Rand. `decimals` is 0 for HUF, IDR, ISK, JPY and KRW, otherwise 2 (Spec §6.1).
  - `RINGGIT = 'MYR'`, `MAX_FOREIGN_MINOR = 999_999_999`
  - `isSupportedCurrency(code: string): boolean`, `currencyOf(code: string): Currency | undefined`
  - `parseMinor(input: string, code: string): number | null`: whole smallest units, or null.
  - `formatMinor(minor: number, code: string): string`: "RM 275.50", "CHF 54.50", "JPY 100,000".
  - `plainMinor(minor: number, code: string): string`: as an amount box takes it, no code or thousands commas: "54.50", "100000".
  - `ownTotalOf(bill: { totalSen: number; foreignTotal: number | null }): number`: `foreignTotal ?? totalSen`.
  - `convertToSen(minor: number, code: string, rate: number): number`: ringgit sen at `rate` (ringgit per one unit), to the nearest sen.
  - `scaleSen(sen: number, fromMinor: number, toMinor: number): number`: `sen × toMinor ÷ fromMinor`, rounded half up, in integer arithmetic (BigInt; the product can pass 2^53).
  - `impliedRate(sen: number, minor: number, code: string): number`: ringgit per one unit, from the two amounts.
  - `rateText(code: string, rate: number): string`: "1 CHF = RM 4.9046"; per 100 or per 1,000 units when one unit is worth under RM 0.10 ("100 JPY = RM 2.6005", "1,000 IDR = RM 0.2275"); always four decimals.
  - `rateDateText(iso: string): string`: "4 Dec" from "2026-12-04".
  - `normalizeCurrency(raw: string): string | null`: trimmed and upper-cased; `RM`, `MYR`, `RINGGIT…` and `MYR (RM)` → `MYR`; any other three letters → themselves (supported or not); anything else null.

- [ ] **Step 1: Write the failing tests** in `tests/unit/currency.test.ts`. Pin these, with `it.each` tables:
  - `CURRENCIES`: 30 entries, `CURRENCIES[0]` is `{ code: 'MYR', name: 'Malaysian Ringgit', decimals: 2 }`, the rest sorted by code, and the whole-number ones are exactly HUF, IDR, ISK, JPY, KRW.
  - `parseMinor(input, code)`: `['54.50','CHF',5450]`, `['54,50','CHF',5450]`, `['1,234.50','USD',123450]`, `['12','EUR',1200]`, `['RM 12.50','MYR',1250]`, `['CHF 54.50','CHF',5450]`, `['1,000','JPY',1000]`, `['1000','JPY',1000]`, `['50.000','IDR',50000]`, `['1.250.000','IDR',1250000]`, and null for `['12.5','JPY']`, `['12,50','JPY']`, `['1000.50','KRW']`, `['','CHF']`, `['abc','CHF']`, `['-5','CHF']`.
  - `formatMinor`: `(5450,'CHF')` → "CHF 54.50"; `(100000,'JPY')` → "JPY 100,000"; `(27550,'MYR')` → "RM 275.50"; `(5,'USD')` → "USD 0.05". `plainMinor`: `(5450,'CHF')` → "54.50"; `(100000,'JPY')` → "100000"; `(27550,'MYR')` → "275.50".
  - `convertToSen(5450,'CHF',4.9046)` is 26730; `(100000,'JPY',0.026005)` is 260050; `(1_000_000,'IDR',0.00022753)` is 22753; `(1,'JPY',0.026005)` is 3.
  - `scaleSen(26730,5450,6000)` is 29428; `(26730,5450,5450)` is 26730; `(9_999_999, 999_999_999, 999_999_998)` is 9999999 (no precision lost).
  - `impliedRate(26730,5450,'CHF')` is close to 4.9046 (4 places).
  - `rateText`: the three examples above, and `('THB',0.13)` → "1 THB = RM 0.1300". `rateDateText('2026-12-04')` → "4 Dec"; `('2026-01-09')` → "9 Jan".
  - `normalizeCurrency`: `MYR`→`MYR`, `rm`→`MYR`, `Ringgit Malaysia`→`MYR`, `MYR (RM)`→`MYR`, ` chf `→`CHF`, `NOK`→`NOK`, and null for `S$`, ``, `Swiss Franc`.
  - `ownTotalOf({ totalSen: 26730, foreignTotal: 5450 })` is 5450; with `foreignTotal: null` it is `totalSen`.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/currency.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/lib/currency.ts`** with the interface above. `parseMinor` for two-decimal currencies delegates to `parseAmount` after removing a leading currency code; for whole-number currencies it accepts only digits with optional groups of three separated by "," or ".", and refuses any other fractional part (a "." or "," followed by exactly three digits is a thousands separator, so "50.000" is fifty thousand). `convertToSen` is `Math.round(minor / 10 ** decimals * rate * 100)`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the currency list, and reading, showing and converting amounts`.

### Task 2: The rate service and `/api/rates`

**Files:**
- Create: `src/lib/rates.ts`, `src/pages/api/rates.ts`, `tests/unit/rates.test.ts`, `tests/e2e/currency.spec.ts`
- Modify: `tests/e2e/server.mjs` (add `RATES_FAKE: 'CHF=4.9046,THB=0.13'` beside `RECEIPT_FAKE_TOTAL`), `.env.example` (a `RATES_FAKE=` line, commented as tests and this computer only), `README.md` (a "Good to know" bullet: other currencies use the European Central Bank's daily rates from the free Frankfurter service, no key, and if it is down the payer types the ringgit amount; and add `RATES_FAKE` to the line that says never to set `MAIL_CAPTURE_DIR` or `RECEIPT_FAKE_TOTAL` on Vercel)

**Interfaces:**
- Consumes: Task 1's `isSupportedCurrency`, `convertToSen`, `parseMinor`, `plainMinor`, `rateText`, `rateDateText`; `env(name)` from `src/lib/env.ts`.
- Produces:
  - `interface Rate { rate: number; date: string }` (ringgit per one unit; the date as published, `YYYY-MM-DD`)
  - `interface RateService { getRate(code: string): Promise<Rate | null> }`
  - `createRateService(opts?: { fetch?: typeof fetch; now?: () => number; ttlMs?: number; timeoutMs?: number }): RateService`: asks `https://api.frankfurter.dev/v1/latest?base=<CODE>&symbols=MYR`; the only things sent are that URL and an `accept: application/json` header. Defaults: one hour, 4 seconds. A good answer is cached per currency for `ttlMs`; a failure (timeout, not 200, bad JSON, rate not a positive finite number, date not `YYYY-MM-DD`) returns null and is not cached. Simultaneous calls for one currency share one request. Ringgit or an unsupported code returns null without a request.
  - `selectRates(vars: Record<string, string | undefined>): RateService`: with `RATES_FAKE` ("CHF=4.9046,THB=0.13") a fake that knows those codes at date `2026-12-04` and returns null for any other; with `RATES_FAKE` and `VERCEL` both set it throws, as the receipt fake does; otherwise the real service.
  - `getRates(): RateService`: the app's, chosen on first use from `RATES_FAKE` and `VERCEL`.
  - `ringgitFor(rates: RateService, total: string, code: string): Promise<string | null>`: the ringgit amount for a total typed in `code`, as an amount box takes it ("267.30"), or null when the total can't be read or there is no rate.
  - Route `GET /api/rates?from=CHF`: signed-out → 401 `{ error: 'signin' }` (a second lock, as `scan.ts`); a code that is ringgit or unsupported → 400 `{ error: 'currency' }`; no rate → 503 `{ unavailable: true }`; otherwise 200 `{ rate, date, text: rateText(…), dateText: rateDateText(…) }`. All with `Cache-Control: no-store`.

- [ ] **Step 1: Write the failing tests.**
  - `tests/unit/rates.test.ts`, with a stub `fetch` and an injected `now`: returns `{ rate: 4.9046, date: '2026-12-04' }` for `{"amount":1,"base":"CHF","date":"2026-12-04","rates":{"MYR":4.9046}}` and was called once with exactly `https://api.frankfurter.dev/v1/latest?base=CHF&symbols=MYR` (assert the URL and that `init` has no body and no credentials); a second call within the hour makes no request and one after it does; failures (status 500, invalid JSON, `MYR: 0`, `MYR: "x"`, bad date, a stub that never answers with `timeoutMs: 20`) give null and are retried next time; `getRate('MYR')` and `getRate('XYZ')` give null with no request; two simultaneous calls make one request; `ringgitFor(stub, '54.50', 'CHF')` is "267.30", and null for `'abc'` and for a service that returns null; `selectRates({ RATES_FAKE: 'CHF=4.9046,THB=0.13' })` knows CHF and THB, gives null for USD, and throws when `VERCEL` is also set.
  - `tests/e2e/currency.spec.ts`, `test.describe('rates')` signed in as Aina (`storageState: AINA`): `page.request.get('/api/rates?from=CHF')` is 200 with `{ rate: 4.9046, date: '2026-12-04', text: '1 CHF = RM 4.9046', dateText: '4 Dec' }`; `?from=NOK` is 503; `?from=MYR` and `?from=XYZ` are 400.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/rates.test.ts` (FAIL: module not found).
- [ ] **Step 3: Implement** `src/lib/rates.ts` and the route, and make the edits listed under Files.
- [ ] **Step 4: Run** the unit test (PASS), then `npx astro check` (0 errors), then `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/currency.spec.ts --trace off` (PASS on desktop and phone).
- [ ] **Step 5: Commit** `feat: today's exchange rate, from the European Central Bank`, then **ship Part 1** (see "How each part ships").

### Task 3: A bill's currency in the database and the read model

**Files:**
- Modify: `src/lib/db/schema.ts`, `src/lib/bills/access.ts`, `src/lib/bills/read.ts`
- Create: the generated migration in `drizzle/`, `tests/integration/currency-bills.test.ts`

**Interfaces:**
- Consumes: `ownTotalOf` (Task 1).
- Produces:
  - `bills.currency: text not null default 'MYR'`; `bills.foreignTotal: integer` (null for a ringgit bill); a check constraint that `(currency = 'MYR') = (foreign_total is null)`. Comment that `total_sen` is always ringgit and `bill_people.meal_sen` is in the bill's currency.
  - `BillContext` gains `currency: string; foreignTotal: number | null; ownTotal: number` (`ownTotal = ownTotalOf(bill)`), filled by `withBillLock`.
  - `BillView` and `BillSummary` gain `currency: string; foreignTotal: number | null`.
  - `BillView.poolLeftSen` is the bill's total **in its own currency** less approved meals (and `approvedSen`, `waitingSen` are in that currency too; say so in their comments).
  - `lastBillCurrency(db: Db, eventId: string): Promise<string>` in `read.ts`: the currency of the event's most recent bill, `'MYR'` when it has none.

- [ ] **Step 1: Write the failing tests** (`tests/integration/currency-bills.test.ts`, `createTestDb`, `addUser`, `eventWithMembers`, `billFor`):
  - a bill from `billFor` has `currency` `'MYR'` and `foreignTotal` null;
  - inserting a `CHF` row with `foreignTotal` null, and a `MYR` row with `foreignTotal` 100, each fails with code `23514` (the constraint);
  - a bill row inserted directly with `currency: 'CHF', foreignTotal: 5450, totalSen: 26730` and one approved meal of 2000: `getBillForUser` returns `currency: 'CHF'`, `foreignTotal: 5450`, `totalSen: 26730`, `poolLeftSen: 3450`; `listBillsForEvent(...).bills[0]` has `currency` and `foreignTotal`;
  - `lastBillCurrency`: `'MYR'` for an event without bills; `'CHF'` after a CHF row is inserted later; `'MYR'` again after a newer ringgit bill.
- [ ] **Step 2: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/currency-bills.test.ts`. Expected: FAIL (columns missing).
- [ ] **Step 3: Implement** the schema change. Another Claude session also adds migrations to `drizzle/` (the latest at planning time is `0009_drop_unused_event_columns.sql`), so run `git fetch origin claude/nice-goldberg-0zlo2l` and rebase onto it first, so yours is numbered after theirs and the journal has no clash. Generate the migration with `DATABASE_URL=postgres://unused@localhost/unused npx drizzle-kit generate` and check it only adds the two columns and the constraint (default `'MYR'`, `foreign_total` nullable); then the read-model changes.
- [ ] **Step 4: Run** the integration file (PASS), then `npx vitest run --project integration` (every existing test still passes) and `npx astro check`.
- [ ] **Step 5: Commit** `feat: a bill has a currency, and a foreign total when it isn't ringgit`.

### Task 4: Adding a bill in another currency

**Files:**
- Modify: `src/lib/bills/write.ts`, `src/lib/bills/log.ts`, `src/lib/activity.ts`, `src/lib/messages.ts`
- Test: `tests/integration/currency-bills.test.ts`, `tests/unit/bill-fields.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's `parseMinor`, `formatMinor`, `isSupportedCurrency`, `MAX_FOREIGN_MINOR`; Task 3's columns.
- Produces:
  - `BillInput` gains `currency?: string` (default `'MYR'`) and `ringgit?: string` (as typed; a foreign bill needs it, and the action fills it from the rate when it was left empty, Task 8).
  - `checkBillFields(input: { description: string; total: string; splitMode: string; photo: Uint8Array | null; currency?: string; ringgit?: string }, opts?: { ringgitRequired?: boolean }): Record<string, string>` (default `ringgitRequired: true`).
  - Messages in `src/lib/messages.ts`: `RATE_UNAVAILABLE = "Couldn't look up today's rate. Type the amount in ringgit."`, `RINGGIT_REQUIRED = 'Enter the amount in ringgit.'`.
  - Field messages (exact): `currency`: "Choose a currency." · `total` for ringgit as today; for another two-decimal currency "Enter the total, like 54.50."; for a whole-number one "Enter the total as a whole number, like 1,000."; over the limit `That's more than ${formatMinor(MAX_FOREIGN_MINOR, code)}.` · `ringgit`: blank → `RINGGIT_REQUIRED`; unreadable or zero → "Enter the amount in ringgit, like 267.30."; over the limit → "That's more than RM 99,999.99.".
  - `addBill` stores `totalSen` = the ringgit amount, `currency`, and `foreignTotal` = the total in the currency (null for ringgit; a ringgit bill ignores `ringgit`). Its `bill_added` Activity details are `{ amountSen: totalSen, foreignAmount?: number }`.
  - `ActivityDetails` gains `currency?: string; foreignAmount?: number`. `BillFacts` gains `currency`; `recordBillActivity` adds `currency` to every line's details **only when it isn't `'MYR'`** (so ringgit lines are byte-for-byte what they were).
  - Internal: `checkTotal(text: string, currency: string, fields: Fields): number` (returns the amount in the currency's smallest unit) and `checkRinggit(text: string, fields: Fields): number`.

- [ ] **Step 1: Write the failing tests.**
  - `tests/integration/currency-bills.test.ts`, `describe('adding a bill in another currency')`: `billFor(db, aina, eventId, { currency: 'CHF', total: '54.50', ringgit: '267.30' })` stores `totalSen` 26730, `foreignTotal` 5450, `currency` `'CHF'`; `{ currency: 'JPY', total: '1,000', ringgit: '26.01' }` stores `foreignTotal` 1000; a ringgit bill given `ringgit: '5.00'` ignores it; with `refusal()` from `tests/integration/helpers/rules`: currency `'XYZ'` → `fields.currency`; CHF with no ringgit → `fields.ringgit` is `RINGGIT_REQUIRED`; ringgit `'0'` and `'100000.00'` refused with the messages above; JPY total `'12.5'` → `fields.total`; CHF total `'10000000.00'` → `fields.total` (over `MAX_FOREIGN_MINOR`); the organiser's `bill_added` line (`listActivity`) has details containing `{ amountSen: 26730, currency: 'CHF', foreignAmount: 5450 }`, and a ringgit bill's line has no `currency` key (`not.toHaveProperty('currency')`).
  - `tests/unit/bill-fields.test.ts`: `checkBillFields` with `currency: 'CHF', total: '54.50', ringgit: ''` has a `ringgit` error by default and none with `{ ringgitRequired: false }`; JPY `'12.5'` → `total`; an unsupported currency → `currency`; everything valid → `{}`.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement** in `write.ts` (replacing `checkTotal`), `log.ts`, `activity.ts`, `messages.ts`.
- [ ] **Step 4: Run** both files (PASS), `npx vitest run --project integration --project unit` (all pass), `npx astro check`.
- [ ] **Step 5: Commit** `feat: add a bill in another currency, with its ringgit amount`.

### Task 5: Editing a bill in another currency

**Files:**
- Modify: `src/lib/bills/write.ts`
- Test: `tests/integration/currency-bills.test.ts`

**Interfaces:**
- Consumes: Task 4's `checkTotal`, `checkRinggit`, `BillInput.ringgit`; Task 1's `scaleSen`; Task 3's `BillContext.currency/foreignTotal/ownTotal`.
- Produces: `updateBill(db, actor, billId, changes: Partial<BillInput> & { removePhoto?: boolean })` with these rules for a **foreign** bill (a ringgit bill ignores `ringgit` and `currency`):
  - `changes.currency`, when given and different from the bill's → `conflict("A bill's currency can't be changed. Delete it and add it again.")`.
  - `changes.total` is read in the bill's currency; `ownChanged` is true when it differs from `bill.ownTotal`.
  - `changes.ringgit` given and blank → `fields.ringgit` is `RINGGIT_REQUIRED`; given, it is `typed` (sen).
  - The new ringgit amount: `typed` when it is given and not (equal to `bill.totalSen` while `ownChanged`); otherwise `scaleSen(bill.totalSen, bill.foreignTotal!, newOwn)` when `ownChanged`; otherwise unchanged. It must be 1 to `MAX_TOTAL_SEN` (the total field says "That's more than RM 99,999.99." when a scaled amount is too large).
  - The meals-still-fit check compares meals with the new total in the bill's currency, and its message formats the meal with `formatMinor(meal, bill.currency)`.
  - The bill row stores `totalSen` (ringgit) and `foreignTotal`. `bill_edited` changes: `total` with `from`/`to` formatted by `formatMinor` in the bill's currency, and when the ringgit amount changed a `ringgit` change with `from`/`to` from `formatAmount`.

- [ ] **Step 1: Write the failing tests** (`describe('editing a bill in another currency')`, on a CHF bill of 5450 / 26730):
  - "scales the ringgit amount with the total, and a typed one wins": `{ total: '60.00' }` → `totalSen` 29428, `foreignTotal` 6000; `{ total: '60.00', ringgit: '267.30' }` (unchanged text) → 29428; `{ total: '60.00', ringgit: '300.00' }` → 30000; `{ ringgit: '270.00' }` alone → `totalSen` 27000 and `foreignTotal` still 5450.
  - `{ ringgit: '' }` → `fields.ringgit`; `{ currency: 'USD' }` → conflict; `{ currency: 'CHF' }` is accepted; a ringgit bill with `{ currency: 'MYR', ringgit: '1.00', total: '300.00' }` stores only the total.
  - A waiting meal of 4000 (CHF 40.00) and `{ total: '30.00' }` → `fields.total` mentioning "CHF 40.00".
  - The edit's `bill_edited` line has `changes` `[{ field: 'total', from: 'CHF 54.50', to: 'CHF 60.00' }, { field: 'ringgit', from: 'RM 267.30', to: 'RM 294.28' }]`; an edit that changes nothing records no line.
- [ ] **Step 2: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx vitest run --project integration tests/integration/currency-bills.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the rules in `updateBill`.
- [ ] **Step 4: Run** the file (PASS), then `npx vitest run --project integration` and `npx astro check`.
- [ ] **Step 5: Commit** `feat: edit a bill in another currency, keeping its ringgit amount in step`.

### Task 6: Meals in the bill's currency, and the split in ringgit

**Files:**
- Modify: `src/lib/bills/write.ts` (`checkMeal` and its three callers)
- Test: `tests/integration/currency-bills.test.ts`

**Interfaces:**
- Consumes: `BillContext.ownTotal/currency` (Task 3), `parseMinor`/`formatMinor` (Task 1).
- Produces: `checkMeal(text: string, ownTotal: number, currency: string, fields: Fields): number`, called by `enterMeal`, `enterMealFor` and `addGuest` with `bill.ownTotal` and `bill.currency`. Messages: unreadable → "Enter an amount, like 12.50." (whole-number currency: "Enter an amount, like 1,000."); more than the total → "That's more than the whole bill." as now. `settle.ts` is **not** changed: `closeBill` already splits `bill.totalSen` (ringgit) by meal proportions.

- [ ] **Step 1: Write the failing tests** (`describe('meals and settling on a bill in another currency')`):
  - on a CHF bill (5450 / 26730): `enterMeal(db, fariq, billId, '20.00')` stores `mealSen` 2000; `'60.00'` → `fields.meal` "That's more than the whole bill." (a meal is checked against CHF 54.50, not RM 267.30); the `meal_entered` line's details are `{ amountSen: 2000, currency: 'CHF' }`.
  - "reads a rupiah meal of 50.000 as fifty thousand": an IDR bill of `total: '1.000.000'`, `ringgit: '227.53'`; `enterMeal(..., '50.000')` stores 50000; `'12,5'` is refused.
  - "closing shares the ringgit total by meals": the CHF bill split by meal with Aina 20.00, Fariq 30.00, Mei 4.50 (all approved) closes into shares of 9809, 14714 and 2207 sen, adding to exactly 26730; a CHF bill split equally between three shares 8910 each; reopen then close again keeps `totalSen` 26730.
  - "keeps every sum in ringgit": with that closed bill paid by Aina and nobody having paid, `listPendingBills(db, aina)` has `owedToYouSen` 16921 and `listPendingBills(db, fariq)` has `youOweSen` 14714; `getEventRecap(db, aina, eventId)` (call it as `tests/integration/pending-bills.test.ts` does) has `spentSen` 26730, alongside a ringgit bill of RM 40.00 on the same event adding to `spentSen` 30730.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** `checkMeal` and update its callers.
- [ ] **Step 4: Run** the file (PASS), `npx vitest run --project integration` (existing meal and settle tests still pass), `npx astro check`.
- [ ] **Step 5: Commit** `feat: meals on a foreign bill are in its currency; shares stay ringgit`.

### Task 7: Wording: lists, the bill page, Activity and To do

**Files:**
- Modify: `src/lib/bills/copy.ts`, `src/lib/activity-copy.ts`, `src/lib/todo.ts`
- Test: `tests/unit/bill-copy.test.ts`, `tests/unit/activity-copy.test.ts`, `tests/integration/todo.test.ts`

**Interfaces:**
- Consumes: Task 1's `formatMinor`, `impliedRate`, `rateText`; `ActivityDetails.currency/foreignAmount` (Task 4); `BillSummary.currency/foreignTotal` (Task 3).
- Produces:
  - `billTotalText(bill: { totalSen: number; currency: string; foreignTotal: number | null }): string`: "RM 275.50" or "CHF 54.50 (RM 267.30)".
  - `billLine` (its `Pick` gains `currency` and `foreignTotal`) uses it.
  - `billHeadline(bill): string`: "RM 275.50" or "CHF 54.50 · RM 267.30".
  - `billRateLine(bill): string | null`: "1 CHF = RM 4.9046" from `impliedRate`, null for a ringgit bill.
  - `shareDetail(mealMinor: number, shareSen: number, currency = 'MYR'): string`: unchanged for ringgit; for another currency "from your meal of CHF 20.00".
  - `TodoItem`'s `approve` variant gains `currency: string`, read from the bill; `todoText` for it uses `formatMinor(mealSen, currency)`.
  - Activity: meal kinds (`meal_entered`, `meal_entered_for`, `meal_approved`, `meal_sent_back`, `guest_added`) show `amountSen` with `formatMinor(amountSen, d.currency ?? 'MYR')`; `bill_added` with `d.currency` and `d.foreignAmount` reads "Aina added Berghotel (CHF 54.50 · RM 267.30) to Swiss trip."; `FIELD.ringgit = 'in ringgit'`; every payment and reminder kind stays ringgit whatever `currency` says.

- [ ] **Step 1: Write the failing tests.**
  - `bill-copy.test.ts`: `billLine({ description: 'Berghotel', totalSen: 26730, currency: 'CHF', foreignTotal: 5450, payerName: 'Aina', splitMode: 'equal' })` is `Berghotel · CHF 54.50 (RM 267.30) · paid by Aina · equally`; the ringgit line is unchanged (`currency: 'MYR', foreignTotal: null`); `billHeadline` and `billRateLine` for both kinds (`'CHF 54.50 · RM 267.30'`, `'1 CHF = RM 4.9046'`, `null`); `shareDetail(2000, 9809, 'CHF')` is "from your meal of CHF 20.00" and `shareDetail(4000, 4320)` is still `(meal RM 40.00 + RM 3.20 of the rest)`.
  - `activity-copy.test.ts`: the foreign `bill_added` sentence above; "a line with no currency reads as ringgit": `bill_added` and `meal_entered` rows with no `currency` read as before; `bill_edited` with the two changes reads "Aina changed Berghotel: total CHF 54.50 → CHF 60.00; in ringgit RM 267.30 → RM 294.28."; "You entered CHF 20.00 for your meal on Berghotel."; "Aina approved your meal on Berghotel: CHF 20.00."; a `said_paid` row with `currency: 'CHF', amountSen: 9809` still reads RM 98.09.
  - `todo.test.ts`: a waiting meal on a CHF bill gives an `approve` item with `currency: 'CHF'` and `todoText` "Fariq entered CHF 20.00 on Berghotel"; a ringgit bill's item has `currency: 'MYR'`.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/bill-copy.test.ts tests/unit/activity-copy.test.ts` and the todo integration test. Expected: FAIL.
- [ ] **Step 3: Implement** the copy and the todo item.
- [ ] **Step 4: Run** the same (PASS), the whole `npx vitest run`, `npx astro check`.
- [ ] **Step 5: Commit** `feat: show a foreign bill's own amount beside its ringgit amount`.

### Task 8: The add and edit forms (no JavaScript needed)

**Files:**
- Modify: `src/lib/bills/form.ts`, `src/components/BillForm.astro`, `src/pages/events/[id]/bills/new.astro`, `src/pages/events/[id]/bills/[billId]/edit.astro`, `src/actions/bills.ts`, `src/styles/pages.css`
- Test: `tests/unit/bill-form.test.ts` (new), `tests/e2e/currency.spec.ts`

**Interfaces:**
- Consumes: Task 2's `getRates`, `ringgitFor`; Task 4's `checkBillFields`, `RATE_UNAVAILABLE`; Task 3's `lastBillCurrency`, `BillView.currency/foreignTotal`; Task 1's `CURRENCIES`, `plainMinor`, `plainAmount`, `ownTotalOf`, `impliedRate`, `rateText`.
- Produces:
  - `BillFormValues` gains `currency: string; ringgit: string`; `sentValues` reads both; `FieldName` and `placeErrors` gain `'currency' | 'ringgit'`.
  - `BillForm` props gain `currencies: readonly Currency[]`, `fixedCurrency?: boolean` and `rateHint?: string | null`. Markup the live script (Task 9) relies on: `form[data-currency-form]`; `select[name="currency"]` labelled "Currency" (options "MYR · Malaysian Ringgit" first, then "CHF · Swiss Franc", …); `input[name="total"]`; a wrapper `[data-ringgit-field]` holding `input[name="ringgit"]` labelled "In ringgit" and a hint `[data-rate-hint]`. Without scripts the wrapper is always visible, with the hint "Only for a bill in another currency. Left empty, Kabooom uses today's rate."
  - On edit (`fixedCurrency`): the currency is plain text plus a hidden `currency` input; the ringgit box is prefilled with the stored amount and its hint is `rateHint` ("This bill's rate: 1 CHF = RM 4.9046. Left as it is, the amount follows the total."); a ringgit bill has no box.
  - Actions: `billFields` gain `currency: text(10)` and `ringgit: text(100)`; `fieldIssues` takes `{ ringgitRequired: boolean; lookUpRate: boolean }`. For `add` (`false`, `true`): a foreign currency with a readable total and an empty ringgit box runs `ringgitFor(getRates(), …)` and, if that is null, adds `RATE_UNAVAILABLE` on `ringgit`. For `edit` (`true`, `false`). The `add` handler passes `ringgit` as typed, or `await ringgitFor(…)` when empty; `edit` passes `ringgit: input.ringgit ?? ''` and `currency: input.currency`.
  - The add page starts on `await lastBillCurrency(getDb(), event.id)`; the edit page passes `total: plainMinor(ownTotalOf(bill), bill.currency)` and `ringgit: plainAmount(bill.totalSen)`.

- [ ] **Step 1: Write the failing tests.**
  - `bill-form.test.ts`: `sentValues` returns `currency` and `ringgit` from a `FormData`; `placeErrors` puts an `AstroActionInputError` for `ringgit` beside that field.
  - `tests/e2e/currency.spec.ts`, `describe('adding a bill in another currency')` (the fake rates are CHF 4.9046 and THB 0.13): (1) "without JavaScript, saving takes today's rate": a `javaScriptEnabled: false` context, Currency CHF, Total `54.50`, "In ringgit" left empty, saved → the bill page shows `CHF 54.50` and `RM 267.30`. (2) "without a rate, the form keeps what was typed": JavaScript off, NOK, What it was "Fjord lunch", Total `100`, saved → "Couldn't look up today's rate. Type the amount in ringgit." beside "In ringgit", with "Fjord lunch" and `100` still in place; typing `45.00` and saving makes the bill, showing `NOK 100.00` and `RM 45.00`. (3) "the next bill starts on the currency of the last one": after (1), Add a bill again has Currency set to CHF.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/bill-form.test.ts` and `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/currency.spec.ts --trace off`. Expected: FAIL.
- [ ] **Step 3: Implement** the pieces above; the layout of the currency choice beside the Total is yours within the Kabooom look.
- [ ] **Step 4: Run** the same (PASS), `npx astro check`, and `npx playwright test tests/e2e/bills.spec.ts tests/e2e/settle.spec.ts --trace off` (the existing ringgit forms still work).
- [ ] **Step 5: Commit** `feat: the add and edit bill forms take a currency and a ringgit amount`.

### Task 9: The ringgit amount fills in live

**Files:**
- Create: `src/scripts/currency-form.ts`
- Modify: `src/scripts/main.ts` (call `initCurrencyForm()` beside `initReceiptForm()`), `src/styles/pages.css` (the hidden state)
- Test: `tests/unit/currency-form.test.ts` (new, happy-dom), `tests/e2e/currency.spec.ts`

**Interfaces:**
- Consumes: Task 8's markup contract; Task 2's `/api/rates`; Task 1's `parseMinor`, `convertToSen`, `plainMinor`; Task 4's `RATE_UNAVAILABLE`.
- Produces: `initCurrencyForm(root?: ParentNode): void`. On a `form[data-currency-form]` that has a currency select: for ringgit it hides the ringgit field and empties it; otherwise it shows it and, when the currency or the total changes, fetches `/api/rates?from=<code>` (once per currency per page) and sets the box to `plainMinor(convertToSen(parseMinor(total, code), code, rate), 'MYR')` unless the person has typed in it; choosing another currency starts it afresh. The hint reads `Today's rate: ${text} (European Central Bank, ${dateText}). Change it to what your bank charged.` A failed lookup leaves the box alone and the hint reads `RATE_UNAVAILABLE`. Only the newest lookup counts. It does nothing on the edit form (fixed currency).

- [ ] **Step 1: Write the failing tests.**
  - `currency-form.test.ts` (happy-dom, a stub `fetch` answering `{ rate: 4.9046, date: '2026-12-04', text: '1 CHF = RM 4.9046', dateText: '4 Dec' }`): choosing CHF and typing `54.50` fills the box with `267.30` and shows the hint above; after typing `270.00` in the box, changing the total leaves it; choosing THB (stub rate 0.13) refills it; choosing MYR hides and empties the field; a rejected fetch leaves the box empty and shows `RATE_UNAVAILABLE`; a slower earlier answer never overwrites a newer one; a fixed-currency (edit) form is left alone.
  - `tests/e2e/currency.spec.ts`: "the ringgit amount fills in from today's rate": on Add a bill, picking "CHF · Swiss Franc" and typing Total `54.50` shows `267.30` in "In ringgit" and the hint "Today's rate: 1 CHF = RM 4.9046 (European Central Bank, 4 Dec). Change it to what your bank charged."; typing `270.00` there and then changing the Total keeps `270.00`; picking Thai Baht refills it; picking Malaysian Ringgit hides the box.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/currency-form.test.ts` and the e2e file. Expected: FAIL.
- [ ] **Step 3: Implement** `src/scripts/currency-form.ts` and wire it.
- [ ] **Step 4: Run** the same (PASS on desktop and phone), `npx astro check`.
- [ ] **Step 5: Commit** `feat: fill in the ringgit amount from today's rate as you type`.

### Task 10: The bill page, and a bill from adding to paid

**Files:**
- Modify: `src/pages/events/[id]/bills/[billId]/index.astro`, `src/pages/events/[id]/bills/[billId]/edit.astro`
- Test: `tests/e2e/currency.spec.ts`

**Interfaces:**
- Consumes: Task 7's `billHeadline`, `billRateLine`, `shareDetail`; Task 1's `formatMinor`, `plainMinor`; the forms from Tasks 8 and 9.
- Produces, on the bill page: the total line is `billHeadline(bill)` with `billRateLine(bill)` under it in a small `rate-line` paragraph (foreign bills only); "Left to assign" and "Waiting for approval" amounts, the people table's meals and "Your meal" use the bill's currency (`formatMinor`, `plainMinor`), with the label "Your meal (CHF)" on a foreign bill; the share line uses `shareDetail(…, bill.currency)`; the Edit page (Task 8) is exercised end to end.

- [ ] **Step 1: Write the failing tests** (`describe('a bill in francs')`, Aina the organiser, Fariq a joined friend):
  - "from adding to paid": Aina adds "Berghotel", CHF `54.50`, by meal (the live rate fills `267.30`); the bill page shows `CHF 54.50 · RM 267.30` and `1 CHF = RM 4.9046`; the event page's bill list reads `Berghotel · CHF 54.50 (RM 267.30) · paid by Aina`; Fariq enters `20.00` in "Your meal (CHF)" and sees "Waiting for approval" with `CHF 20.00`; Aina's Activity To do says "Fariq entered CHF 20.00 on Berghotel" and she approves it there; Aina enters her own `34.50`; she closes the bill; Fariq's bill page shows `Your share RM 98.09` and "from your meal of CHF 20.00"; Fariq's Activity To do says "You owe Aina RM 98.09 for Berghotel (Steamboat Night)", Home shows "You owe RM 98.09", and I've paid → Got it works as for any bill; Activity's log has "Aina added Berghotel (CHF 54.50 · RM 267.30) to Steamboat Night." and "You entered CHF 20.00 for your meal on Berghotel." for Fariq. Run `expectAccessible` on the bill page.
  - "editing the total scales the ringgit amount": on an open CHF bill, Edit shows the currency as text "CHF" (no select) and "In ringgit" `267.30`; changing Total to `60.00` and saving leaves `CHF 60.00 · RM 294.28`.
  - "a ringgit bill looks as before": a ringgit bill's page has no rate line and no currency code beside the total.
- [ ] **Step 2: Run** `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/currency.spec.ts --trace off`. Expected: FAIL.
- [ ] **Step 3: Implement** the page and edit-page changes.
- [ ] **Step 4: Run** the file (PASS on desktop and phone), then `npx astro check`.
- [ ] **Step 5: Commit** `feat: the bill page shows a foreign bill in its own currency and in ringgit`, then **ship Part 2**.

### Task 11: Receipts in other currencies

**Files:**
- Modify: `src/lib/receipts/reader.ts`, `src/lib/receipts/gemini.ts`, `src/lib/receipts/fake.ts`, `src/pages/api/receipts/scan.ts`, `src/scripts/receipt.ts`, `.env.example`, `README.md`
- Create: `src/lib/receipts/answer.ts`, `tests/unit/scan-answer.test.ts`
- Test: `tests/unit/receipts.test.ts`, `tests/integration/gemini-live.test.ts` (it reads `.totalSen`; make it `toMatchObject({ total: 27550, currency: 'MYR' })`; it only runs with a real key), `tests/e2e/currency.spec.ts`

**Interfaces:**
- Consumes: Task 1's `parseMinor`, `plainMinor`, `formatMinor`, `isSupportedCurrency`, `normalizeCurrency`, `MAX_FOREIGN_MINOR`; `MAX_TOTAL_SEN`.
- Produces:
  - `ReceiptReading` becomes `{ total: number; currency: string; merchant: string | null }` (`total` in the smallest unit of `currency`, which is supported; the old `totalSen` is renamed). `UnsupportedReading = { unsupportedCurrency: string }`. `ReceiptReader.read` returns `Promise<ReceiptReading | UnsupportedReading | null>`.
  - `parseGeminiAnswer(text)`: a missing currency means `MYR`; `normalizeCurrency` turns what the model wrote into a code; a code not in `CURRENCIES` gives `{ unsupportedCurrency: code }` (without reading the total); one that isn't a code at all gives null; otherwise the total is read with `parseMinor` after removing a leading or trailing `RM`, `MYR` or the code, and must be at least 1 and at most `MAX_TOTAL_SEN` (ringgit) or `MAX_FOREIGN_MINOR`. A number for `total` is accepted as today.
  - The instruction and schema ask for the ISO code: the `INSTRUCTION` text says the currency is "its ISO 4217 code, like MYR for Malaysian ringgit, which receipts print as RM, or CHF", and the schema's `currency` description is "The ISO 4217 currency code, like MYR or CHF". (`tests/unit/receipts.test.ts` pins both strings; update them with the code.)
  - `createFakeReader(total: string, currency = 'MYR')` reads `total` with `parseMinor(total, currency)` and answers `{ total, currency, merchant: 'Test Restaurant' }`; `selectReceiptReader` passes `vars.RECEIPT_FAKE_CURRENCY`; `getReceiptReader` also reads that name. Document it in `.env.example` and README beside `RECEIPT_FAKE_TOTAL` (never on Vercel).
  - `ScanAnswer = { total: string; currency: string; merchant: string | null } | { unsupportedCurrency: string } | { unreadable: true }` and `scanAnswer(reading: ReceiptReading | UnsupportedReading | null): ScanAnswer` in `answer.ts` (`total` via `plainMinor`); `scan.ts` returns it.
  - `receipt.ts`: for a reading, set Total, set the currency select to `currency` and dispatch `change` on it so `initCurrencyForm` fills the ringgit amount, and say `Read ${formatMinor(…)} at ${merchant}. Check it before saving.` (without " at …" when there is no shop); for `unsupportedCurrency` fill nothing and say `This receipt is in ${code}, which Kabooom can't convert yet. Type the total in ringgit.`; for `unreadable` say what it says today. On the edit form (currency fixed) a reading in another currency fills nothing and says `This receipt is in ${code}, but this bill is in ${billCurrency}. Type the total in ${billCurrency}.`

- [ ] **Step 1: Write the failing tests.**
  - `tests/unit/receipts.test.ts`: change the existing expectations to the new shape (`{ total: 27550, currency: 'MYR', merchant: 'Haidilao SS15' }`) and the two pinned strings; add `parseGeminiAnswer` rows: `{"total":"54.50","currency":"CHF","merchant":"Berghotel"}` → `{ total: 5450, currency: 'CHF', merchant: 'Berghotel' }`; `{"total":"1,000","currency":"JPY"}` → `{ total: 1000, currency: 'JPY', merchant: null }`; `{"total":"50.000","currency":"IDR"}` → 50000; `{"total":"CHF 54.50","currency":"CHF"}` → 5450; `{"total":"45.60"}` (no currency) → ringgit 4560; `{"total":"100.00","currency":"NOK"}` → `{ unsupportedCurrency: 'NOK' }`; `{"total":"5","currency":"S$"}` → null; JPY `"12.5"` → null; the existing ringgit rows (including the 100,000.00 limit) unchanged in meaning.
  - `tests/unit/scan-answer.test.ts`: a CHF reading → `{ total: '54.50', currency: 'CHF', merchant: 'Berghotel' }`; a JPY reading → total `'1000'`; unsupported → `{ unsupportedCurrency: 'NOK' }`; null → `{ unreadable: true }`.
  - `tests/e2e/currency.spec.ts`, `describe('receipts in other currencies')`, with `page.route('**/api/receipts/scan', …)` fulfilling JSON: for `{ total: '54.50', currency: 'CHF', merchant: 'Berghotel' }`, choosing `tests/fixtures/receipt.jpg` on Add a bill sets Currency to CHF, Total to `54.50`, "In ringgit" to `267.30` and says "Read CHF 54.50 at Berghotel. Check it before saving."; for `{ unsupportedCurrency: 'NOK' }` it says "This receipt is in NOK, which Kabooom can't convert yet. Type the total in ringgit." and leaves Total empty. The existing "adds a bill from a receipt photo, read by the (fake) reader" test still passes unchanged.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/receipts.test.ts tests/unit/scan-answer.test.ts` and `bash scripts/setup-test-db.sh >/dev/null 2>&1; npx playwright test tests/e2e/currency.spec.ts --trace off`. Expected: FAIL.
- [ ] **Step 3: Implement** the pieces above.
- [ ] **Step 4: Run** the same (PASS), `npx astro check`, and `npx playwright test tests/e2e/bills.spec.ts --trace off`.
- [ ] **Step 5: Commit** `feat: read receipts in other currencies, and say when one can't be converted`, then **ship Part 3**.
