# Splitting a bill by item: Implementation Plan

**Goal:** a bill can be split by item as the design says: items are listed, people tick what they had, and each meal is worked out to the sen.

**Spec:** `docs/superpowers/specs/2026-12-08-split-by-item-design.md` (cited as "Spec §n")

**Stack:** unchanged (Astro 7 actions, Drizzle + Postgres, Zod 4, Vitest, Playwright, Gemini for receipts).

## Global constraints

- Every existing test passes unchanged except where a task names the edit. `npm run check` stays at 0 errors.
- The split arithmetic (`split.ts`) and `closeBill` are not edited. A bill without items behaves exactly as before.
- Each task starts from a failing test and ends with it passing.
- Rules take the bill's lock through `withBillLock`; nothing slow (the receipt reader) runs inside it.
- Everything works without JavaScript. Copy is plain and assumes nobody's pronouns.
- Postgres stops between sessions: `bash scripts/setup-test-db.sh >/dev/null 2>&1;` first. One Playwright run at a time, `--trace off`.
- Commit messages end with the attribution lines the session was given. Push only to `claude/awesome-ride-gzmbea`; no pull request unless asked.

## Tasks

- **I1. The arithmetic.** `src/lib/bills/item-split.ts`: `mealsFromItems` (Spec §3.2), `parseItemLines` (Spec §5, typed lines). Tests: `tests/unit/item-split.test.ts`: whole sens, spare sen to the first in bill order, sums exactly, unclaimed items, random bills; line parsing in ringgit, francs and yen, with and without a currency.
- **I2. Schema.** `bill_items`, `bill_item_claims` in `src/lib/db/schema.ts`; migration `0015` from `npm run db:generate`.
- **I3. The rules.** `src/lib/bills/items.ts`: `addItems`, `updateItem`, `removeItem`, `stopSplittingByItem`, `setClaims`, with `recomputeMeals` (Spec §3.5 in one place). Edits in `write.ts` (Spec §3.6 to §3.8) and `settle.ts` (none expected). Tests: `tests/integration/items.test.ts`: validation and limits; ticking for yourself and for others and who may; shares and the sen; every status rule including the cascade; the refusals; marking off and putting back; guests; the total and the equal switch; closing gives the same shares as typing the same meals; stop splitting keeps meals; the invariant after a run of mixed operations; two people ticking at once.
- **I4. Reading.** `BillView` gains `items`, each with who ticked it, `itemised`, and the totals of items and of what is unclaimed; each person gains which items they ticked. Copy for the lines in `src/lib/bills/copy.ts`. Tests: `tests/integration/items.test.ts`, `tests/unit/bill-copy.test.ts`.
- **I5. Actions and the page.** New `op`s on `bills.act` (`addItems`, `updateItem`, `removeItem`, `stopItems`, `setClaims`); the Items section, "What you had", the payer's controls and a checklist per person on `src/pages/events/[id]/bills/[billId]/index.astro`; styles in `pages.css`. Tests: `tests/e2e/items.spec.ts` (a table splits a pot and a shared dish from three phones, the payer approves, closes, and everyone sees the same shares as typed meals would give; without JavaScript; guests; the closed bill's breakdown), and the new page added to `tests/e2e/responsive.spec.ts`.
- **I6. Reading the receipt.** `readItems` on the reader (`reader.ts`, `gemini.ts`, `fake.ts`, `RECEIPT_FAKE_ITEMS`), `readItemsFromReceipt` in `items.ts` and an `op` for it. Tests: `tests/unit/gemini.test.ts`-style tests of the answer parser and the retry path, `tests/integration/items.test.ts`, `tests/e2e/items.spec.ts`.
- **I7. Finish.** README ("What works today", the hand-check list), the review design's §6 and findings table updated; the whole suite, light and dark, the width sweep; commit and push.
