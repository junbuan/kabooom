# Centred-column PC layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On PC (>= 1150px), signed-in pages show their content as one column centred in the viewport, like paulstamatiou.com/about, with the left icon nav unchanged.

**Architecture:** The nav is `position: fixed`, so the content no longer needs left padding to make room for it. Inside the existing `@media (min-width: 1150px)` range, `.page-body` and `.site-footer` get a shared width (`--col`) and `margin-inline: auto`; two small rules pick 640px or 760px. Home's two-column rule is deleted so it stacks.

**Tech Stack:** Astro 7 (static CSS in `src/styles/`), Playwright e2e (`desktop` project, 1280x800).

**Spec:** `docs/superpowers/specs/2026-12-17-centred-column-layout-design.md`

## Global Constraints

- Breakpoint stays `1150px`: `>= 1150px` is the PC layout, below it nothing changes (phone/tablet pill nav, padding and widths untouched).
- Column width `640px` for Home, Events, Event and other pages; `760px` for the bill page, the Bills dashboard and Help/doc pages.
- No change to the nav (`src/components/Rail.astro`), colours, fonts or copy.
- Pages without the nav (landing, sign-in, welcome, errors: `.plain`) are unchanged.
- Content must never sit under the fixed nav, and nothing may scroll sideways, at 1150, 1280, 1440 and 1920 wide.

## Review Focus

- Exactly 1150px wide: the column's left edge must still clear the nav's right edge (nav ends near 95px; the 760px column starts near 195px).
- 1920px and wider: the column stays centred in the viewport, not in the 1376px `.page` box's own left side.
- A form page (`.narrow`, e.g. New event): fields and the two-up date/time pairs fit the 640px column with no sideways scroll.
- The bill page's sticky "next step" bar (`max-width: 760px`) stays inside the 760px column and does not overflow it.
- A long unbroken title (a pasted URL) in the 640px column does not push the page wider than the screen (existing test in `tests/e2e/layout.spec.ts` covers the bill page; it must still pass).

---

### Task 1: Centre the column and its footer

**Files:**
- Create: `tests/e2e/centred-column.spec.ts`
- Modify: `src/styles/global.css` (the `.page` rules, after the existing `@media (max-width: 1149px)` block at "Signed-in pages")

**Interfaces:**
- Produces: CSS custom property `--col` on `.page` (`640px`, or `760px` when the page contains `.bill-page`, `.bills-dashboard` or `.doc`); `.page-body` and `.site-footer` are `min(100%, var(--col))` wide and auto-margined at >= 1150px. Task 2 relies on `.page-body` being the 640px column.

- [ ] **Step 1: Write the failing test** in `tests/e2e/centred-column.spec.ts`. Skip when `isMobile`. Sign in with `signIn(page, uniqueEmail('col'), 'Aina')` (from `./helpers`). A helper `columnAt(page, width, path)` sets `page.setViewportSize({ width, height: 800 })`, goes to `path`, awaits animations settled (copy the one-line `settled` helper from `tests/e2e/layout.spec.ts`), and returns the bounding boxes of `.page-body`, `.site-footer` and `.rail nav`, plus `document.documentElement.clientWidth`. Tests, each looping over widths `[1150, 1280, 1440, 1920]`:
  - `Home is a 640px column centred in the window`: for `/`, `Math.round(body.width) === 640`; `Math.abs(body.x + body.width / 2 - clientWidth / 2) <= 2`.
  - `the column clears the nav`: for `/` and `/help`, `body.x >= nav.x + nav.width + 24`.
  - `Help is a 760px column`: for `/help`, `Math.round(body.width) === 760`, centred as above.
  - `the footer sits under the column`: for `/`, `Math.abs(footer.x - body.x) <= 1` and `Math.abs(footer.width - body.width) <= 1`.
  - `nothing scrolls sideways`: for `/`, `/help`, `/events/new`, `document.documentElement.scrollWidth - clientWidth <= 0`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx playwright test tests/e2e/centred-column.spec.ts --project=desktop`
Expected: FAIL on the centring and 640/760 width assertions (the column is currently left-aligned beside the nav).

- [ ] **Step 3: Add the rules** to `src/styles/global.css`, in one `@media (min-width: 1150px)` block: `.page { --col: 640px; padding-left: 48px; }` (the nav is fixed, so no room is reserved); `.page:has(.bill-page, .bills-dashboard, .doc) { --col: 760px; }`; `.page-body, .site-footer { width: min(100%, var(--col)); margin-inline: auto; }`; `.page .narrow { max-width: none; }` (forms fill the column; the two-up field pairs keep their own grid). Update the comment above `.page` to say the PC layout is a centred column and the phone layout keeps its bottom pill room.

- [ ] **Step 4: Run it to see it pass**

Run: `npx playwright test tests/e2e/centred-column.spec.ts --project=desktop`
Expected: PASS (all widths).

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/centred-column.spec.ts src/styles/global.css
git commit -m "Centre signed-in pages in one column on PC"
```

### Task 2: Stack Home into one column

**Files:**
- Modify: `src/styles/pages.css` (delete the `/* Home, wide ... */` `@media (min-width: 1150px)` block holding the `.home-groups` rules, about lines 182 to 189)
- Test: `tests/e2e/centred-column.spec.ts`

**Interfaces:**
- Consumes: `.page-body` as the 640px column (Task 1).
- Produces: `.home-groups` is a single grid column at every width; its sections keep DOM order (coming up, bills, invitations).

- [ ] **Step 1: Add the failing test** `Home's groups are stacked in one column` to `tests/e2e/centred-column.spec.ts`: create an event with `newEventAsOrganiser(page, 'Aina')`, go to `/` at 1280 wide, and assert `getComputedStyle(document.querySelector('.home-groups')).gridTemplateColumns.trim().split(/\s+/).length === 1`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx playwright test tests/e2e/centred-column.spec.ts -g "stacked" --project=desktop`
Expected: FAIL (two tracks at 1280).

- [ ] **Step 3: Delete the Home wide `@media` block** (the grid-template, the `grid-column` placements and the 44px heading-height rule that only existed to line the two titles up). Check nothing else references those rules.

- [ ] **Step 4: Run it to see it pass**

Run: `npx playwright test tests/e2e/centred-column.spec.ts --project=desktop`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/styles/pages.css tests/e2e/centred-column.spec.ts
git commit -m "Stack Home's groups in one column on PC"
```

### Task 3: Regression run and a look in the browser

**Files:**
- None created (scratch screenshots go in the scratchpad, not the repo).

**Interfaces:**
- Consumes: Tasks 1 and 2.

- [ ] **Step 1: Run the existing desktop suites that touch layout**

Run: `npx playwright test layout shell home theme dark bill-page events account --project=desktop`
Expected: all PASS. (The e2e server needs the local Postgres that `tests/e2e/e2e-env.mjs` points at; start it as the README's test section says.) Fix any failure the change caused (a test that assumed the old left-aligned column or the two-column Home), never by skipping it.

- [ ] **Step 2: Run the phone project on the same specs** to prove nothing below 1150px moved.

Run: `npx playwright test layout shell home --project=phone`
Expected: PASS.

- [ ] **Step 3: Look at it.** With the app running, screenshot Home, an event page, a bill page and Help signed in, at 1150, 1440 and 1920 wide in light and dark (`deviceScaleFactor: 1`), and read each one: column centred, title at the column's top-left, nav clear on the left, footer under the column, nothing clipped. Report any page that looks cramped.

- [ ] **Step 4: Commit** any fixes from steps 1 to 3 with a message naming what they fixed.

---

## Self-review

- Spec coverage: centred column and widths (Task 1), Home stacked (Task 2), footer centred (Task 1), nav/phone/colours untouched (Global Constraints, Task 3 step 2), nav-clearance and widths verified (Task 1 tests, Task 3).
- Calls the spec left open, made here: notifications and Events pages use 640px (not in the spec's 760 list); `.narrow` forms fill the column instead of staying 480px; the Bills dashboard counts as a "bill page" at 760px.
- Not covered: no subtitle is added under page titles (the spec's non-goals keep copy as is); the title is already at the column's top-left.
