# Smoother and leaner: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep people where they are when they press a button, and stop the work the site does that nobody asked for.

**Architecture:** The server goes on drawing whole pages. Five small changes take work away (early fetches, reconnecting, the bell's repeated questions, the email library, a slow fade). The sixth adds four small scripts that act only when a form was posted and the answer is the same page: one carries panels and typing over, one shows the page's message where it can be seen, one lights up what changed, and one puts the page back in place and calls the others.

**Tech Stack:** Astro 7 with `<ClientRouter />`, TypeScript, plain CSS, Drizzle on Postgres, Vitest (happy-dom for scripts), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-smoother-and-leaner-design.md`

## Global constraints

- No new colours, typefaces or layouts: only tokens already in `src/styles/tokens.css`.
- Everything still works without scripts, and the server's HTML keeps its messages where they are.
- Reduced motion: the place is still kept; only the highlight goes (the global rule already clamps it).
- `src/scripts/main.ts` may bring in no new package (`tests/unit/client-bundle.test.ts`).
- Words are plain, friendly British English; a person is "they"; comments say why, in full sentences; no HTML comments in `.astro` files.
- `npm run check` and `npm test` pass before each commit, and so do the browser tests of the pages it changed.
- `@vercel/functions` at the version already in the lockfile (3.13.0), so no second copy arrives.
- No migration.

## Review focus

1. **The person scrolls on while the answer is on its way:** the page stays where they are now, not where they were when they pressed. (Task 6)
2. **Two buttons pressed quickly in different rows:** the page settles on the second, and the first leaves nothing behind. (Task 6)
3. **Back after a press:** Back goes to the page before, at its old place, with no message bar or highlight carried over. (Task 6)
4. **The event or bill was deleted by someone else:** the same address answers with the "not found" page, which starts at its top with no error in the console. (Task 6)
5. **A long message on a 320 px phone, or large text:** the bar wraps, stays inside the screen and doesn't cover the bar above it. (Task 6)

---

### Task 1: Nothing is fetched early

**Files:** Modify `astro.config.mjs`; the comments in `src/pages/notifications.astro:59`, `src/pages/api/notifications/read.ts:6`, `src/scripts/notifications.ts:4`, `src/lib/mail/templates.ts:101`, `src/pages/events/[id]/bills.csv.ts:9`; `tests/e2e/notifications.spec.ts` (test "a page fetched without being looked at…"). Test: `tests/e2e/shell.spec.ts`.

- [ ] Write the failing browser test in `shell.spec.ts` (skipped on the phone, which has no pointer): on `/account`, record every request whose path is not `/_astro/`, hover Events in the nav and "Download my data", wait 500 ms, and expect the record to be empty.
- [ ] Run `npx playwright test shell --project=desktop`: it fails, listing `/events` and `/account/export.json`.
- [ ] Add `prefetch: false` with a comment saying why (pages are never stored, so an early copy is thrown away and made again). Reword the five comments and the notifications test: a page is still read without being looked at by mail scanners and by browsers that open links ahead.
- [ ] Run `shell` and `notifications` at both sizes: they pass. Commit.

### Task 2: Connections last 30 seconds

**Files:** Modify `package.json`, `package-lock.json`, `src/lib/db/client.ts`, `docs/deploying.md` (the "The database sleeps" point). Test: `tests/unit/db-retry.test.ts` (`createDb`).

**Interfaces:** `createDb(url, opts)` is unchanged for its callers.

- [ ] Write two failing tests: `pool.options.idleTimeoutMillis` is `30_000`; and with `VERCEL_URL`, `VERCEL_REGION` and a stand-in request context (`globalThis[Symbol.for('@vercel/request-context')] = { get: () => ({ waitUntil }) }`), giving a connection back calls `waitUntil` once with a promise, and without the two variables it does not.
- [ ] `npm install @vercel/functions@^3.13.0`; check that `git diff package-lock.json` is the root's one new line.
- [ ] In `createDb`, set the timeout and call `attachDatabasePool(pool)` from `@vercel/functions/db-connections`.
- [ ] Run the file, then `npm run test:integration`. Build once with `VERCEL=1` and check that the function's files include `@vercel/functions/db-connections`. Commit.

### Task 3: The email library loads when an email is sent

**Files:** Modify `src/lib/mail/mailer.ts`. Test: `tests/unit/mail.test.ts`.

**Interfaces:** `selectMailer(vars): Mailer` still checks settings at once and still answers `kind: 'smtp'`.

- [ ] Write the failing test with `vi.doMock('../../src/lib/mail/smtp', factory)`: choosing the mailer doesn't run `factory`; two sends run it once, make one mailer with the settings, and pass both messages on.
- [ ] Import `createSmtpMailer` inside `send`, keeping the promise so that one transport is shared (`gemini.ts` does the same). A failed import must not be kept: the next send tries again.
- [ ] Run `mail`; commit.

### Task 4: A quicker fade between pages

**Files:** Modify `src/scripts/morph.ts` (`fadeIn`), `src/styles/transitions.css` (`vt-in`). Test: `tests/unit/morph.test.ts`.

**Interfaces:** Produces `export const PAGE_FADE_MS = 200` in `morph.ts` (the progress bar has a `FADE_MS` of its own).

- [ ] Write the failing test: `PAGE_FADE_MS` is 200, `fadeIn` animates for that long, and `transitions.css` gives `vt-in` the same time (the two hold together, and the comment says so).
- [ ] Change both. Run `morph`, then the `transitions` and `motion` browser tests; commit.

### Task 5: The bell is worked out once, alongside the page

**Files:** Create `src/lib/nav-status.ts`. Modify `src/lib/todo.ts`, `src/layouts/AppLayout.astro`, and the pages `index`, `events/index`, `events/history`, `events/[id]/index`, `events/[id]/bills/index`, `events/[id]/bills/[billId]/index`, `notifications`, `account`. Test: `tests/integration/todo.test.ts`, create `tests/integration/nav-status.test.ts`.

**Interfaces:**
- Produces `interface NavStatus { todo: boolean; unread: number }`
- Produces `interface AlreadyReading { todo?: Promise<…>; bills?: Promise<…> }`: what the page reads for itself anyway, its To do (Notifications) or its unfinished bills (Home).
- Produces `navStatus(db: Db, user: SessionUser, reading?: AlreadyReading): Promise<NavStatus>`: never rejects.
- `AppLayout` takes `nav?: Promise<NavStatus>`.
- In `todo.ts`, `billTodos(db, actor)` (not exported) gives `{ owe, enterMeal, close }`, and both `listTodo` and `hasTodo` use it.

- [ ] Write the failing tests. With a pool that counts: for a friend on an open bill with nothing to do, `hasTodo` asks nothing twice (the texts of its queries, less any `limit`, are all different). `navStatus` on a database that refuses gives `{ todo: false, unread: 0 }`; given the page's To do it reads no bills; a To do that rejects gives `todo: false`.
- [ ] Split `billTodos` out; `hasTodo` ends with it instead of `listTodo`. The tests that hold `hasTodo` to `listTodo` stay as they are and pass.
- [ ] Write `navStatus`; give `AppLayout` its `nav`; start it on the eight pages beside their own first question, after the redirects. Notifications passes its To do, except on `?before=` pages.
- [ ] Run `npm run check`, `npm test`, and the browser tests `notifications`, `home`, `shell`, `events`, `bill-page`, `account`. Count the queries again with the measuring server. Commit.

### Task 6: Keep your place

**Files:**
- Create `src/scripts/carry-over.ts`, `src/scripts/raise-notice.ts`, `src/scripts/keep-place.ts`
- Modify `src/scripts/main.ts`, `src/scripts/morph.ts`, `src/styles/pages.css`, `src/styles/print.css`, the pages and components in the spec's table, `docs/development.md`
- Test: create `tests/unit/carry-over.test.ts`, `tests/unit/raise-notice.test.ts`, `tests/unit/keep-place.test.ts`, `tests/e2e/keep-place.spec.ts`; update `tests/unit/morph.test.ts`, `tests/e2e/items.spec.ts`, `tests/e2e/membership.spec.ts` (comment only) and any test the new behaviour makes out of date

**Interfaces:**
- `carry-over.ts`: `formKey(form): string` (address, then hidden fields except `expected`, `approvals`, `canMake`, `muted`, `submitToken`); `findForm(key): HTMLFormElement | null`; `isShowing(el): boolean` (has a box and is not inside a closed fold); `takeState(sent: HTMLFormElement | null, went: boolean): () => void` (notes open panels and unsent typing, and returns what puts them back).
- `raise-notice.ts`: `screenBand(): { top: number; bottom: number }` (from `scroll-padding` and `[data-place="screen"]`); `showMessage(): HTMLElement | null` (brings a message that is off screen in a bar, or scrolls to a field that has to be put right and returns it); `putAwayMessage(): void`.
- `keep-place.ts`: `initKeepPlace(): void`, installed after `initContentSwap` and before `initMorph`; `placeKept(): boolean`; `settlePlace(): void`, called last at `astro:page-load`.
- `initMorph(env: { reduce: boolean; stays?: () => boolean })`: no fade when `stays()` is true.

- [ ] **Carry-over, test first.** Panels: open ones are open again; the one the form sat in is shut when `went`, open when not, and open either way with `data-panel-stays`; the same name in two rows is two panels; an unknown one is ignored. Typing: text, a tick, a choice and a textarea in other forms are carried; the sent form's are not; hidden, file and read-only fields are not; a form that has gone is skipped.
- [ ] **Raise-notice, test first** (rectangles stubbed). A notice off screen is wrapped in `div.message-bar` with a Close button beside it, and is still the only `role="status"`; Close removes it; one on screen is left alone; an invalid field off screen is scrolled to and no notice is floated; empty errors are ignored.
- [ ] **Keep-place, test first** (events dispatched as in `send-failed.test.ts`). A link, a GET form and a form that lands on another path do nothing; `placeKept()` is true when the pressed button, form, row, neighbour or section is left and false when none is; focus goes to the same button, else the row, and never to another button; someone typing in another box keeps it; a change called off is forgotten.
- [ ] Write the three scripts and wire them up; `initMorph` takes `stays: placeKept`.
- [ ] Name the rows, panels and places in the pages as the spec's tables say. Row ids only for people who can act.
- [ ] Style `.message-bar`: sticky, at the top of the page and then of the screen, under the nav and `[data-place="screen"]`, as wide as the page's column, hidden in print; `.send-failed` keeps its own place.
- [ ] **Browser tests** (both sizes), with a bill of eight members waiting for approval:
  - Approve on a low row leaves the row where it was (within 2 px) and the page doesn't fade.
  - Nudge on a low row: the scroll is unchanged, the message is wholly on screen and covers neither `.next-step` nor the nav; Close puts it away.
  - "Approve all waiting" from the bar leaves what is on screen where it was.
  - Saving one item with another changed but not saved: the panel is open, the other change is still in its box, and the focus is on the same Save.
  - Removing a member inside "Show N more" leaves the list open.
  - Close bill starts at the top.
  - A refusal (a meal changed since the page was opened) shows its reason on screen, and the page stays.
  - A refused New event form brings the field at fault on screen.
  - Reduced motion keeps the place too.
  - The five lines of the review focus.
- [ ] Update the older tests; `membership.spec.ts` keeps its assertion. Run `npm run check`, `npm test` and every browser test; look at screenshots at 320, 390 and 1280 px in light and dark. Commit.

### Task 7: Light up what changed

**Files:** Create `src/scripts/light-up.ts`. Modify `src/scripts/keep-place.ts`, `src/styles/pages.css`, `src/styles/paper.css`, `src/styles/tokens.css` (`--lit`). Test: create `tests/unit/light-up.test.ts`, `tests/unit/keep-place.test.ts`, `tests/e2e/keep-place.spec.ts`.

**Interfaces:** `takeWords(pressed: HTMLElement | null): () => void` notes what every row says and returns what lights up those that changed. Rows get the class `lit`. A row's words are its text without `details`, `form` and `button`.

- [ ] Write the failing unit tests: the pressed row is lit even when its words are the same; a row whose words changed is lit; one whose panel or form changed is not; a new row is lit only when its list had rows before; nothing is lit after a refusal or when the place has gone.
- [ ] Add `.lit` and `@keyframes lit`: from `--lit` (the accent over the page, 28% in light and 20% in dark) to the row's own background, once. Check the text's contrast on the strongest wash in both themes in `tests/unit/tokens.test.ts`.
- [ ] Browser test: after saving an item's price, the item and the people whose meals moved are lit and the others are not. Run `long-words`, `responsive`, `dark-responsive`, `keep-place`. Look at screenshots of the wash. Commit.

### Task 8: Prove it

- [ ] `npm run check`, `npm test`, `npm run test:e2e:parallel`, compared with the run taken on the untouched code.
- [ ] Take the first measurements again (queries per page, renders per hover and tap, scroll after a press) and write down before and after.
- [ ] Review the whole branch against the spec; fix what it finds.
- [ ] Tell the owner what changed, what differs from what they were shown, and what was not done. Nothing is pushed or put live.
