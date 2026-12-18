# Receipt Photo Viewer, Event Back Link and Photo Buttons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a phone, give the receipt photo an X, give the event page a way back to Events, and give Add a bill's photo field "Take a photo" and "Choose from gallery" buttons.

**Architecture:** Three independent changes to the Astro app. A server-rendered back link on the event page. A reusable `PhotoViewer` dialog (an Astro component plus an `initPhotoViewer` script that `main.ts` runs on every `astro:page-load`) that the bill page's "Receipt photo" link opens, with the link itself as the no-script fallback. Two buttons in `BillForm` that set or remove `capture` on the one real `<input name="photo">` and open it, wired in `initReceiptForm`, so the existing shrink-and-read flow is untouched.

**Tech Stack:** Astro 7 (`ClientRouter`, Astro container for component tests), TypeScript, plain CSS in `src/styles/pages.css`, Vitest 5 (`unit` project under happy-dom, `components` project), Playwright 1.63 (`desktop` and `phone` projects) with axe, Postgres 16 for the browser tests.

**Spec:** `docs/superpowers/specs/2026-12-12-receipt-photo-and-back-link-design.md`

## Global Constraints

- The existing tests find the photo field with `getByLabel('Receipt photo')` (a substring match that must hit exactly one element) and read the form's status with `getByRole('status')` (exactly one). So the real input keeps `id="field-photo"`, `name="photo"` and its label, and **nothing else on the form may have a label or `aria-label` containing "Receipt photo", or `role="status"`** (the attached line uses `aria-live="polite"` with no role).
- Pages change through Astro's client router and `src/scripts/main.ts` runs its `init…` functions on every `astro:page-load`: the new set-ups must be safe to run twice on the same element.
- `.event-page` is a grid with a 44 px gap: the back link needs its own spacing so it does not leave a hole above the title.
- Everything stays usable without scripts: the viewer's link and the native picker are the fallbacks.
- Tap targets of at least 44 px, a visible focus ring, AA contrast in light and dark, and nothing that depends on motion. The accessibility scans in the browser tests must pass, including with the viewer open.
- No new dependencies, no migration, no change to the photo routes or how photos are stored.
- Words, exactly: link `‹ Events`; X `aria-label` `Close receipt photo`; viewer states `Loading the photo…` and `Couldn't load the photo. Close this and try again.`; buttons `Take a photo`, `Choose from gallery` (touch) and `Choose a photo` (no touch); line `Photo attached: <file name>`.
- "Touch" means `(any-pointer: coarse)`. The viewer closes with the X and Esc only (no tap-outside, no swipe). No icons on the two photo buttons. The back link carries no `data-lift`.

## Review Focus

Failure modes the spec implies that a person on a phone is most likely to hit, most likely first. Each is pinned by a test in the task that owns the code.

1. **The picker is cancelled, or the photo is refused.** "Photo attached" must not stay on screen when the form holds no photo. (Task 4: two unit tests, one browser test.)
2. **A camera's file name is one long unbroken word** (`PXL_20261212_134455123…MP.jpg`). It must wrap on a 390 px phone, not widen the page. (Task 4: browser test.)
3. **A very tall receipt.** The X stays reachable while the photo is scrolled, and the bill behind does not scroll. (Task 3: browser test.)
4. **The photo fails to load** (deleted meanwhile, no signal). The viewer says so, the X still closes it, and opening it again tries again. (Task 2: unit test; Task 3: browser test.)
5. **Open-in-new-tab gestures and repeated page loads.** A ctrl/cmd/shift/alt or middle click on "Receipt photo" goes to the browser (the bare photo in a new tab), and running the set-up twice never opens the dialog twice (a second `showModal()` on an open dialog throws in real browsers). (Task 2: unit tests.)

## How to work here

- Branch `claude/photo-viewer-and-back-link` exists and holds the spec commit. Never commit to `main`; do not push; do not open a pull request.
- Commit with explicit paths (`git add -- <paths>`, quoting any path with `[id]`). A message is one plain sentence, then a second paragraph of exactly the two trailer lines shown in each commit step.
- The checkout is prepared. If the container was reset: `npm ci`, then `bash scripts/setup-test-db.sh` (starts Postgres 16 and the `kabooom` login; safe to rerun). Chromium is pre-installed and matches the repo's Playwright 1.63 through `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`: never run `playwright install`.
- Commands, all verified here: `npx vitest run <file>`; `npm run test:unit` (unit and component tests; baseline 78 files, 1372 tests pass); `npm run check` (baseline 0 errors, 0 warnings, 0 hints); `npx playwright test <specs> [-g "<part of a title>"] --project=desktop --project=phone --trace off` (builds the site, starts it on port 4329 on a fresh database and runs the specs; the smoke spec took about 5 s here, build included). The `desktop` project has a mouse; `phone` is `hasTouch` and `isMobile`, so `(any-pointer: coarse)` is false on one and true on the other.
- happy-dom (the unit tests' DOM), checked here: it fires `error` on an `<img>` by itself a moment after its `src` is set (it fetches nothing), so the viewer's unit tests assert synchronously and fire `load` and `error` themselves; and it has a global `createImageBitmap`, so a test that needs a photo refused stubs it.
- If a step's expected result does not happen, find out why before changing the test.

---

### Task 1: A way back from the event page

**Files:**
- Modify: `src/pages/events/[id]/index.astro` (first child of `<div class="event-page">`)
- Modify: `src/styles/pages.css` (one rule, right after the `.event-head` rule)
- Test: `tests/e2e/events.spec.ts`

**Interfaces:**
- Consumes: `newEventAsOrganiser(page): Promise<string>`, `invitedFriend(browser, organiser, eventUrl, name): Promise<Page>`, `expectAccessible(page)` from `tests/e2e/helpers.ts`.
- Produces: nothing later tasks rely on.

- [ ] **Step 1: Write the failing test.** Add `invitedFriend` and `newEventAsOrganiser` to the import from `./helpers` in `tests/e2e/events.spec.ts`, and add this after the test titled "Events shows what's coming up, and History is a page of its own":

```ts
// The event page was the one page of its group with no "‹" link back up.
test('an event opened from Events has a link back to Events, for a member and for someone only invited', async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' }).click();
  await page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ }).click();
  await expect(page).toHaveURL(eventUrl);
  const back = page.getByRole('link', { name: '‹ Events' });
  await expect(back).toHaveAttribute('href', '/events');
  await expectAccessible(page);
  // The page is a grid with a 44px gap: the link must sit close above the title, not leave a hole under it.
  const linkBox = (await back.boundingBox())!;
  const titleBox = (await page.getByRole('heading', { level: 1, name: 'Steamboat Night' }).boundingBox())!;
  const gap = titleBox.y - (linkBox.y + linkBox.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(32);
  await back.click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();

  const friend = await invitedFriend(browser, page, eventUrl, 'Fariq');
  await expect(friend.getByRole('link', { name: '‹ Events' })).toHaveAttribute('href', '/events');
});
```

- [ ] **Step 2: Run it to see it fail.**

Run: `npx playwright test tests/e2e/events.spec.ts -g "has a link back to Events" --project=desktop --project=phone --trace off`
Expected: `setup` passes; the new test FAILS on both projects at the `‹ Events` link's `href` check (element not found).

- [ ] **Step 3: Implement.** In `src/pages/events/[id]/index.astro` make `<a class="back-link" href="/events">‹ Events</a>` the first child of `<div class="event-page">`, above the `<header>`. In `src/styles/pages.css`, right after the `.event-head` rule, add `.event-page > .back-link { justify-self: start; margin-bottom: -28px; }` with a one-line comment: the grid's 44 px gap would leave a hole under the link, so most of it is cancelled (16 px stay), and `justify-self: start` keeps the whole row from being one tap target.

- [ ] **Step 4: Run the test to see it pass.**

Run: the command from Step 2. Expected: PASS on `desktop` and `phone`.

- [ ] **Step 5: Run the specs that measure layout or scan the event page.**

Run: `npx playwright test tests/e2e/events.spec.ts tests/e2e/layout.spec.ts tests/e2e/responsive.spec.ts tests/e2e/shell.spec.ts tests/e2e/membership.spec.ts tests/e2e/transitions.spec.ts tests/e2e/accessibility-check.spec.ts --project=desktop --project=phone --trace off`
Expected: all pass.

- [ ] **Step 6: Commit.**

```bash
git add -- 'src/pages/events/[id]/index.astro' src/styles/pages.css tests/e2e/events.spec.ts
git commit -q -m "Give the event page a way back to Events" -m "Co-Authored-By: Claude <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011DCP5vZCRpZ443M3KhD89b"
```

---

### Task 2: The photo viewer's pieces: a dialog component and the script that opens it

**Files:**
- Create: `src/components/PhotoViewer.astro`, `src/scripts/photo-viewer.ts`
- Modify: `src/scripts/main.ts` (import `initPhotoViewer`; call it in the `astro:page-load` handler, next to `initPhotoShrink()`)
- Test: `tests/components/photo-viewer.test.ts`, `tests/unit/photo-viewer.test.ts`

**Interfaces:**
- Produces, for Task 3:
  - `PhotoViewer.astro` props `{ id: string; src: string; label: string; alt: string }`. It renders, in this order, `<dialog class="photo-viewer" id={id} aria-label={label}>` holding (1) ``<button class="photo-viewer-close" type="button" data-photo-viewer-close aria-label={`Close ${label.toLowerCase()}`}><Icon name="x" /></button>`` and (2) `<div class="photo-viewer-scroll" tabindex="0">` holding `<p class="photo-viewer-note" data-photo-viewer-note aria-live="polite"></p>` and `<img class="photo-viewer-img" data-src={src} alt={alt} decoding="async" />`. The `<img>` has no `src`. The `tabindex` makes the scrollable area keyboard-reachable (axe requires it once the photo overflows); the button comes first so `showModal()` puts focus on the X.
  - `src/scripts/photo-viewer.ts` exports `LOADING = 'Loading the photo…'`, `FAILED = "Couldn't load the photo. Close this and try again."` and `initPhotoViewer(root: ParentNode = document): void`.
  - The trigger contract: `a[data-photo-viewer="<dialog id>"]`.

- [ ] **Step 1: Write the failing component test**, `tests/components/photo-viewer.test.ts` (uses `render` and `dom` from `./helpers`):

```ts
const props = { id: 'receipt-viewer', src: '/events/e1/bills/b1/photo', label: 'Receipt photo', alt: 'Receipt photo for Haidilao SS15' };

it('is a closed dialog named for what it shows, with the X first, and the photo waiting in data-src', async () => {
  const dialog = dom(await render(PhotoViewer, props)).querySelector('dialog#receipt-viewer')!;
  expect(dialog.getAttribute('aria-label')).toBe('Receipt photo');
  expect(dialog.hasAttribute('open')).toBe(false);
  expect(dialog.firstElementChild!.matches('button[type="button"][data-photo-viewer-close][aria-label="Close receipt photo"]')).toBe(true);
  expect(dialog.querySelector('svg[data-icon="x"]')).not.toBeNull();
  expect(dialog.querySelector('.photo-viewer-scroll')!.getAttribute('tabindex')).toBe('0');
  const img = dialog.querySelector('.photo-viewer-scroll img')!;
  expect(img.getAttribute('src')).toBeNull(); // not asked for until it is opened
  expect(img.getAttribute('data-src')).toBe('/events/e1/bills/b1/photo');
  expect(img.getAttribute('alt')).toBe('Receipt photo for Haidilao SS15');
});

it("adds no status or alert role (the browser tests read a page's own by role)", async () => {
  expect(dom(await render(PhotoViewer, props)).querySelector('[role="status"], [role="alert"]')).toBeNull();
});
```

- [ ] **Step 2: Run it to see it fail.**

Run: `npx vitest run tests/components/photo-viewer.test.ts`
Expected: FAIL, the import of `PhotoViewer.astro` cannot be resolved.

- [ ] **Step 3: Implement `src/components/PhotoViewer.astro`** with the props and markup in Interfaces.

- [ ] **Step 4: Run the test to see it pass.**

Run: the command from Step 2. Expected: PASS, 2 tests.

- [ ] **Step 5: Write the failing unit test**, `tests/unit/photo-viewer.test.ts`. Fixture, rebuilt before each test: the trigger `<a id="open" href={PHOTO} data-photo-viewer="viewer">` followed by Task 2's dialog markup as `dialog#viewer`, with `data-src={PHOTO}` on the image (`PHOTO = '/events/e1/bills/b1/photo'`). `open`, `dialog`, `img`, `note` and `closeButton` are looked up in the current test's fixture. `click(target, init?)` dispatches a bubbling, cancelable `MouseEvent('click', { button: 0, ...init })` and returns it. Every assertion is synchronous (see "How to work here"):

```ts
it('opens over the page on a plain click, without following the link', () => {
  initPhotoViewer();
  expect(click(open).defaultPrevented).toBe(true);
  expect(dialog.open).toBe(true);
});

// Review Focus 5
it.each([['ctrl', { ctrlKey: true }], ['cmd', { metaKey: true }], ['shift', { shiftKey: true }], ['alt', { altKey: true }], ['middle-button', { button: 1 }]])(
  'leaves a %s click to the browser, which opens the bare photo in a new tab', (_name, init) => {
    initPhotoViewer();
    expect(click(open, init).defaultPrevented).toBe(false);
    expect(dialog.open).toBe(false);
  });

// Review Focus 5
it('is set up once however often it runs: the page-load hook runs on every page change', () => {
  const show = vi.spyOn(dialog, 'showModal');
  initPhotoViewer(); initPhotoViewer();
  click(open);
  expect(show).toHaveBeenCalledTimes(1);
});

it('leaves the link alone when the dialog it names is not on the page', () => {
  dialog.remove();
  initPhotoViewer();
  expect(click(open).defaultPrevented).toBe(false);
});

it('asks for the photo on first open only, saying it is loading until it arrives', () => {
  initPhotoViewer();
  expect(img.getAttribute('src')).toBeNull();
  click(open);
  expect([img.getAttribute('src'), note.textContent]).toEqual([PHOTO, LOADING]);
  img.dispatchEvent(new Event('load'));
  expect(note.textContent).toBe('');
  dialog.close(); click(open);
  expect(note.textContent).toBe('');
});

// Review Focus 4
it('says when the photo cannot be loaded, and tries again the next time it is opened', () => {
  initPhotoViewer();
  click(open);
  img.dispatchEvent(new Event('error'));
  expect(note.textContent).toBe(FAILED);
  dialog.close(); click(open);
  expect([img.getAttribute('src'), note.textContent]).toEqual([PHOTO, LOADING]);
});

it('closes with the X', () => {
  initPhotoViewer(); click(open); click(closeButton);
  expect(dialog.open).toBe(false);
});
```

- [ ] **Step 6: Run it to see it fail.**

Run: `npx vitest run tests/unit/photo-viewer.test.ts`
Expected: FAIL, `../../src/scripts/photo-viewer` cannot be resolved.

- [ ] **Step 7: Implement `src/scripts/photo-viewer.ts`**, in the shape of `src/scripts/copy-text.ts` (an exported init function, a `dataset` flag so a second run skips elements already set up). For each `a[data-photo-viewer]` under `root`, find `document.getElementById(link.dataset.photoViewer)`; with no such `<dialog>`, leave the link alone. On click, do nothing (no `preventDefault`) unless it is a plain left click (`button === 0`, no meta, ctrl, shift or alt); otherwise `preventDefault()` and open. Opening: if the dialog is not already `open`, request the photo when the image has no `src` yet or its last attempt failed (set `src` from `data-src`, note `LOADING`), then `showModal()`. The image's `load` empties the note; its `error` sets `FAILED` and hides the broken picture (a retry shows it again). Attach the image's listeners and the close button's `click` → `dialog.close()` once per dialog. Add the import and the `initPhotoViewer()` call to `src/scripts/main.ts`.

- [ ] **Step 8: Run both new test files, then the type check.**

Run: `npx vitest run tests/unit/photo-viewer.test.ts tests/components/photo-viewer.test.ts && npm run check`
Expected: 13 tests pass (11 unit, 2 component); check reports 0 errors, 0 warnings, 0 hints.

- [ ] **Step 9: Commit.**

```bash
git add -- src/components/PhotoViewer.astro src/scripts/photo-viewer.ts src/scripts/main.ts tests/components/photo-viewer.test.ts tests/unit/photo-viewer.test.ts
git commit -q -m "Add the photo viewer: a full-screen dialog with an X, and the script that opens it" -m "Co-Authored-By: Claude <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011DCP5vZCRpZ443M3KhD89b"
```

---

### Task 3: Open the bill's receipt photo in the viewer, and prove it in a browser

**Files:**
- Modify: `src/pages/events/[id]/bills/[billId]/index.astro` (the "Receipt photo" link inside `.bill-tools`)
- Modify: `src/styles/pages.css` (a viewer block right after the `.bill-tools` rule)
- Create: `tests/e2e/receipt-photo.spec.ts`

**Interfaces:**
- Consumes: Task 2's `PhotoViewer` props, the `a[data-photo-viewer]` trigger contract, and the names `.photo-viewer`, `.photo-viewer-scroll`, `.photo-viewer-close`.
- Produces, in the new spec file: `RECEIPT`, `billWithPhoto(page): Promise<string>`, and the locators `viewerOf`, `closeOf`, `opener`. Task 4 adds tests to the same file and reuses them.

- [ ] **Step 1: Write the failing tests.** Create `tests/e2e/receipt-photo.spec.ts`:

```ts
import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, newEventAsOrganiser } from './helpers';

const RECEIPT = 'tests/fixtures/receipt.jpg';

/** Adds a bill from the receipt fixture (the fake reader reads it as "Test Restaurant", RM 275.50), leaves the page on it, returns its address. */
async function billWithPhoto(page: Page): Promise<string> {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('Receipt photo').setInputFiles(RECEIPT);
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Test Restaurant' })).toBeVisible();
  return page.url();
}

const viewerOf = (page: Page) => page.getByRole('dialog', { name: 'Receipt photo' });
const closeOf = (page: Page) => page.getByRole('button', { name: 'Close receipt photo' });
const opener = (page: Page) => page.getByRole('link', { name: 'Receipt photo' });
const photoWidth = (page: Page) => viewerOf(page).getByRole('img').evaluate(img => (img as HTMLImageElement).naturalWidth);

test('the receipt photo opens over the bill, and the X or Esc puts you back on it', async ({ page }) => {
  const bill = await billWithPhoto(page);
  await expect(viewerOf(page)).toBeHidden();
  await opener(page).click();
  await expect(viewerOf(page)).toBeVisible();
  await expect(page).toHaveURL(bill);
  await expect.poll(() => photoWidth(page)).toBeGreaterThan(0);
  await expect(closeOf(page)).toBeFocused();
  await expectAccessible(page);
  const box = (await closeOf(page).boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);

  await closeOf(page).click();
  await expect(viewerOf(page)).toBeHidden();
  await expect(page).toHaveURL(bill);
  await expect(opener(page)).toBeFocused();

  await opener(page).click();
  await page.keyboard.press('Escape');
  await expect(viewerOf(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

// Review Focus 3: a long receipt scrolls underneath the X, which stays where a thumb can reach it.
test('a tall receipt scrolls under an X that stays in view, and the bill behind does not scroll', async ({ page }) => {
  await billWithPhoto(page);
  const tall = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="6000" viewBox="0 0 600 6000"><rect width="600" height="6000" fill="#fff"/></svg>';
  await page.route('**/bills/*/photo', route => route.fulfill({ contentType: 'image/svg+xml', body: tall }));
  await opener(page).click();
  const scroller = viewerOf(page).locator('.photo-viewer-scroll');
  await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight + 500)).toBe(true);
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(500);
  await expect(closeOf(page)).toBeInViewport();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
});

// Review Focus 4: the photo can't be had (deleted meanwhile, no signal).
test('a photo that cannot be loaded says so, the X still closes the viewer, and opening it again tries again', async ({ page }) => {
  await billWithPhoto(page);
  await page.route('**/bills/*/photo', route => route.abort());
  await opener(page).click();
  await expect(viewerOf(page).getByText("Couldn't load the photo. Close this and try again.")).toBeVisible();
  await closeOf(page).click();
  await expect(viewerOf(page)).toBeHidden();
  await page.unroute('**/bills/*/photo');
  await opener(page).click();
  await expect.poll(() => photoWidth(page)).toBeGreaterThan(0);
  await expect(viewerOf(page).getByText("Couldn't load the photo.")).toBeHidden();
});

test('without scripts "Receipt photo" is still a link to the photo itself', async ({ browser, page }) => {
  const bill = await billWithPhoto(page);
  const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await plain.goto(bill);
  await expect(opener(plain)).toHaveAttribute('href', `${new URL(bill).pathname}/photo`);
  await expect(viewerOf(plain)).toBeHidden();
});
```

- [ ] **Step 2: Run them to see them fail.**

Run: `npx playwright test tests/e2e/receipt-photo.spec.ts --project=desktop --project=phone --trace off`
Expected: the first three tests FAIL on both projects (there is no dialog on the bill page: the link still goes to the bare image). The no-scripts test PASSES already: it pins what must not change.

- [ ] **Step 3: Wire it into the bill page.** In `src/pages/events/[id]/bills/[billId]/index.astro`, import `PhotoViewer`. Where `bill.hasPhoto` renders the "Receipt photo" link, keep its `class`, `href` and `data-astro-reload`, and add `data-photo-viewer="receipt-viewer"` and `aria-haspopup="dialog"`. Under the same condition, right after the link, render ``<PhotoViewer id="receipt-viewer" src={`${here}/photo`} label="Receipt photo" alt={`Receipt photo for ${bill.description}`} />``.

- [ ] **Step 4: Style it** in `src/styles/pages.css`, right after the `.bill-tools` rule. What the stylesheet must do:
  - `.photo-viewer`: fills the screen on a dark scrim in both themes (`width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0`, `background: rgb(0 0 0 / .92)`, `color: #fff`, `overscroll-behavior: contain`). **Do not set `display` on it**: that would override the closed dialog's `display: none`; lay out the inner scroll area instead.
  - `.photo-viewer-scroll`: `height: 100%; overflow-y: auto`, a grid that centres the photo, padding `calc(64px + env(safe-area-inset-top))` above, `12px` at the sides and `calc(24px + env(safe-area-inset-bottom))` below, so the X never covers the top of the receipt; a visible focus ring (it is focusable).
  - `.photo-viewer-img`: `width: min(100%, 760px); height: auto`, white background, small radius. Nothing that stops the browser's pinch-zoom (no `touch-action`).
  - `.photo-viewer-note`: centred; `:empty { display: none }`.
  - `.photo-viewer-close`: `position: absolute` (the dialog is its containing block, and it is a sibling of the scroll area, so it does not scroll with it), `z-index: 1`, `top: max(12px, env(safe-area-inset-top))`, `right: max(12px, env(safe-area-inset-right))`, 48 px square and round, a light translucent background with a white icon (at least 3:1 against the scrim), a white `:focus-visible` ring.
  - `html:has(.photo-viewer[open]) { overflow: hidden; }` so the bill behind does not scroll.

- [ ] **Step 5: Run the new tests to see them pass.**

Run: the command from Step 2. Expected: 4 tests PASS on each project.

- [ ] **Step 6: Run the neighbours: the bill page, and what scans it or uses a receipt photo.**

Run: `npx playwright test tests/e2e/bills.spec.ts tests/e2e/bill-page.spec.ts tests/e2e/items.spec.ts tests/e2e/settle.spec.ts tests/e2e/legal.spec.ts tests/e2e/accessibility-check.spec.ts --project=desktop --project=phone --trace off`
Expected: all pass.

- [ ] **Step 7: Commit.**

```bash
git add -- 'src/pages/events/[id]/bills/[billId]/index.astro' src/styles/pages.css tests/e2e/receipt-photo.spec.ts
git commit -q -m "Open the bill's receipt photo over the bill, with an X, instead of as a bare image" -m "Co-Authored-By: Claude <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011DCP5vZCRpZ443M3KhD89b"
```

---

### Task 4: Take a photo and Choose from gallery

**Files:**
- Modify: `src/components/BillForm.astro` (the photo `.field`), `src/scripts/receipt.ts`, `src/styles/pages.css` (a block right after the `.receipt-status` rule)
- Test: `tests/e2e/receipt-photo.spec.ts` (add tests), `tests/components/bill-form.test.ts` (new), `tests/unit/receipt-pick.test.ts` (new)

**Interfaces:**
- Consumes: `RECEIPT` and the imports of Task 3's spec file.
- Produces, in `src/scripts/receipt.ts`:
  - `export type PickMode = 'camera' | 'gallery'`
  - `export function pickPhoto(input: HTMLInputElement, mode: PickMode): void`: `camera` sets `capture="environment"`, `gallery` removes `capture`; both then call `input.click()`.
  - `export function attachedLine(file: { name: string } | null): string`: `Photo attached: <name>`, or `''` for `null`.
- Markup contract, inside the photo `.field`, in this order: the existing `<label for="field-photo">`; `<div class="photo-pick" data-photo-pick hidden>` holding the two buttons below; the existing `<input id="field-photo" …>`; `<p class="photo-attached" data-photo-attached aria-live="polite"></p>` (no `role`); then the existing hint, error and Remove photo.

```astro
<button class="btn secondary small pick-camera" type="button" data-pick="camera" aria-describedby={photoHelp}>Take a photo</button>
<button class="btn secondary small" type="button" data-pick="gallery" aria-describedby={photoHelp}><span class="when-touch">Choose from gallery</span><span class="when-mouse">Choose a photo</span></button>
```

- [ ] **Step 1: Write the failing browser tests.** In `tests/e2e/receipt-photo.spec.ts` add `import { readFileSync } from 'node:fs';` and append:

```ts
const NOT_A_PHOTO = "That photo can't be used. Try another.";
const attached = (page: Page) => page.locator('[data-photo-attached]');

/** Opens Add a bill on a fresh event. */
async function addBillPage(page: Page): Promise<void> {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
}

test('on a phone, Take a photo opens the camera and Choose from gallery the library, and the photo is saved with the bill', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'These two buttons are for touch screens');
  await addBillPage(page);
  await expect(page.getByLabel('Receipt photo')).toBeHidden();
  const [camera] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Take a photo' }).click()]);
  expect(await camera.element().getAttribute('capture')).toBe('environment');
  await camera.setFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await expectAccessible(page);
  const [library] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose from gallery' }).click()]);
  expect(await library.element().getAttribute('capture')).toBeNull();
  await library.setFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('link', { name: 'Receipt photo' })).toBeVisible();
});

test('on a laptop there is one Choose a photo button and no camera button', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A laptop has no touch screen');
  await addBillPage(page);
  await expect(page.getByRole('button', { name: 'Take a photo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose from gallery' })).toHaveCount(0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose a photo' }).click()]);
  expect(await chooser.element().getAttribute('capture')).toBeNull();
  await chooser.setFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
});

test('without scripts the plain picker shows and the buttons do not', async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await plain.goto(`${eventUrl}/bills/new`);
  await expect(plain.getByLabel('Receipt photo')).toBeVisible();
  await expect(plain.getByRole('button', { name: /Take a photo|Choose/ })).toHaveCount(0);
});

// Review Focus 2: a camera's file name is one long word.
test('a long file name wraps instead of widening the page', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The phone is where a page can be too wide');
  await addBillPage(page);
  const name = `PXL_${'20261212_134455123_'.repeat(8)}MP.jpg`;
  const [library] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose from gallery' }).click()]);
  await library.setFiles({ name, mimeType: 'image/jpeg', buffer: readFileSync(RECEIPT) });
  await expect(attached(page)).toContainText('Photo attached: PXL_');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

// Review Focus 1: nothing is shown as attached when the form holds no photo.
test('a file that is not a photo is refused, and nothing is shown as attached', async ({ page }) => {
  await addBillPage(page);
  await page.getByLabel('Receipt photo').setInputFiles({ name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<!doctype html><title>Not a receipt</title>') });
  await expect(page.getByRole('status')).toHaveText(NOT_A_PHOTO);
  await expect(attached(page)).toHaveText('');
  await expect(page.getByLabel('Receipt photo')).toHaveValue('');
});
```

- [ ] **Step 2: Run them to see them fail.**

Run: `npx playwright test tests/e2e/receipt-photo.spec.ts -g "Take a photo|laptop|long file name|not a photo" --project=desktop --project=phone --trace off`
Expected: FAIL on each project a test applies to: there are no buttons and no `[data-photo-attached]` yet. (The no-scripts test is left out of this run: it passes today and must keep passing.)

- [ ] **Step 3: Write the failing component test**, `tests/components/bill-form.test.ts`. `form(extra?)` renders `BillForm` with `{ action: '?_action=bills.add', eventId: 'evt1', scanUrl: '/api/receipts/scan', values, currencies: CURRENCIES, errors: {}, payers: null, submitLabel: 'Save bill', ...extra }`, where `values` is `{ description: '', total: '', splitMode: 'by_meal', payerParticipantId: '', currency: 'MYR', ringgit: '', service: '', tax: '' }`, and returns `dom(html)`:

```ts
it('keeps the plain picker as the form field, with its label, and adds two buttons hidden until a script shows them', async () => {
  const doc = await form();
  const input = doc.querySelector('input#field-photo')!;
  expect([input.getAttribute('type'), input.getAttribute('name'), input.getAttribute('accept')]).toEqual(['file', 'photo', 'image/*']);
  expect(doc.querySelector('label[for="field-photo"]')?.textContent).toBe('Receipt photo');
  const pick = doc.querySelector('[data-photo-pick]')!;
  expect(pick.hasAttribute('hidden')).toBe(true);
  const [camera, gallery] = [...pick.querySelectorAll('button[type="button"]')];
  expect([camera.getAttribute('data-pick'), camera.textContent?.trim()]).toEqual(['camera', 'Take a photo']);
  expect(gallery.getAttribute('data-pick')).toBe('gallery');
  // Both wordings are in the library button; the stylesheet shows one, by whether the screen has touch.
  expect(gallery.textContent).toContain('Choose from gallery');
  expect(gallery.textContent).toContain('Choose a photo');
  // The picker is hidden once they show, so they carry its hint.
  for (const button of [camera, gallery]) expect(button.getAttribute('aria-describedby')).toBe('photo-hint');
});

it('shows them on Edit bill too, beside Remove photo', async () => {
  const doc = await form({ billId: 'b1', hasPhoto: true, fixedCurrency: true });
  expect(doc.querySelectorAll('[data-photo-pick] button')).toHaveLength(2);
  expect(doc.querySelector('input[name="removePhoto"]')).not.toBeNull();
});

// Global Constraint: the browser tests find the picker by label and the form's status by role.
it('adds no second "Receipt photo" label and no second status, and the attached line is a live region with no role', async () => {
  const doc = await form();
  const named = [...doc.querySelectorAll('label, [aria-label]')].filter(el => /receipt photo/i.test(el.getAttribute('aria-label') ?? el.textContent ?? ''));
  expect(named).toHaveLength(1);
  expect(doc.querySelectorAll('[role="status"]')).toHaveLength(1);
  const line = doc.querySelector('[data-photo-attached]')!;
  expect(line.getAttribute('aria-live')).toBe('polite');
  expect(line.hasAttribute('role')).toBe(false);
});
```

- [ ] **Step 4: Run it to see it fail.**

Run: `npx vitest run tests/components/bill-form.test.ts`
Expected: all three FAIL (there is no `[data-photo-pick]` or `[data-photo-attached]` yet).

- [ ] **Step 5: Implement the markup** in `src/components/BillForm.astro` as in the Interfaces block (`photoHelp` is already computed in the frontmatter for the input's `aria-describedby`).

- [ ] **Step 6: Run the component test to see it pass.**

Run: the command from Step 4. Expected: PASS, 3 tests.

- [ ] **Step 7: Write the failing unit test**, `tests/unit/receipt-pick.test.ts`. Fixture, rebuilt before each test: `<form data-receipt data-event-id="e1">` holding `div[data-photo-pick][hidden]` with `button[data-pick=camera]` and `button[data-pick=gallery]`, then `input#field-photo[name=photo][type=file]`, `p[data-photo-attached]` and `p[data-receipt-status][role=status]`. `choose(files)` fakes the picker's selection with `Object.defineProperty(input, 'files', { value: files, configurable: true })`; `vi.unstubAllGlobals()` runs after each test. In the code below `input`, `pickBox`, `camera`, `gallery`, `attachedEl` and `status` are the fixture's elements:

```ts
it('pickPhoto asks for the rear camera, or takes that request away, then opens the picker', () => {
  const open = vi.spyOn(input, 'click');
  pickPhoto(input, 'camera');
  expect(input.getAttribute('capture')).toBe('environment');
  pickPhoto(input, 'gallery');
  expect(input.hasAttribute('capture')).toBe(false);
  expect(open).toHaveBeenCalledTimes(2);
});

it('attachedLine names the photo, or says nothing', () => {
  expect(attachedLine({ name: 'IMG_2041.jpg' })).toBe('Photo attached: IMG_2041.jpg');
  expect(attachedLine(null)).toBe('');
});

it('initReceiptForm shows the buttons in place of the plain picker, and each opens the picker its own way, once however often it runs', () => {
  initReceiptForm(); initReceiptForm();
  expect([pickBox.hidden, input.hidden]).toEqual([false, true]);
  const open = vi.spyOn(input, 'click');
  camera.click();
  expect(input.getAttribute('capture')).toBe('environment');
  gallery.click();
  expect(input.hasAttribute('capture')).toBe(false);
  expect(open).toHaveBeenCalledTimes(2);
});

// Review Focus 1: the picker was cancelled, so the form holds no photo any more.
it('stops saying a photo is attached once the picker comes back empty', () => {
  initReceiptForm();
  attachedEl.textContent = 'Photo attached: old.jpg';
  choose([]);
  input.dispatchEvent(new Event('change'));
  expect(attachedEl.textContent).toBe('');
});

// Review Focus 1: a file the phone can't open is cleared from the form, and nothing says it is attached.
it('says nothing is attached when the photo is refused', async () => {
  vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('not an image')));
  initReceiptForm();
  attachedEl.textContent = 'Photo attached: old.jpg';
  choose([{ name: 'notes.txt' }]);
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(status.textContent).toBe(PHOTO_REFUSED)); // PHOTO_REFUSED from src/lib/messages
  expect(attachedEl.textContent).toBe('');
});
```

- [ ] **Step 8: Run it to see it fail.**

Run: `npx vitest run tests/unit/receipt-pick.test.ts`
Expected: all 5 FAIL (`pickPhoto` and `attachedLine` are not exported, the buttons are not wired, and the attached line is never cleared).

- [ ] **Step 9: Implement in `src/scripts/receipt.ts`.** Export `PickMode`, `pickPhoto` and `attachedLine` as in Interfaces. In `initReceiptForm`, after the guard that returns when the input or status is missing: find `[data-photo-pick]` and `[data-photo-attached]` in the form; when the pick container exists, show it (`hidden = false`), hide the plain input (`input.hidden = true`), and make each `button[data-pick]` call `pickPhoto(input, button.dataset.pick === 'camera' ? 'camera' : 'gallery')`. In the input's `change` handler, clear the attached line at the start (beside `status.textContent = ''`, so a cancelled pick leaves it empty) and, once `replaceFile(input, photo)` has run for the latest pick, set it to `attachedLine(photo)`. The refusal path returns before that, so it stays empty.

- [ ] **Step 10: Run the unit test to see it pass.**

Run: the command from Step 8. Expected: PASS, 5 tests.

- [ ] **Step 11: Style the buttons** in `src/styles/pages.css`, right after the `.receipt-status` rule:
  - `.photo-pick { display: flex; flex-wrap: wrap; gap: 10px; }` **and** `.photo-pick[hidden] { display: none; }`: an author `display` beats the `hidden` attribute, so without the second rule the buttons show without scripts (`.copy-row[hidden]` further down the file exists for the same reason).
  - Without touch: `.pick-camera` and `.when-touch` are `display: none` and `.when-mouse` shows. Under `@media (any-pointer: coarse)`: `.pick-camera` is `display: inline-flex` (what `.btn` has), `.when-touch` shows and `.when-mouse` is `display: none`.
  - `.photo-attached`: `font-size: 0.9375rem`, `color: var(--body-text)`, `overflow-wrap: anywhere` (Review Focus 2), and `:empty { display: none }` so an empty line adds no gap to the `.field` grid.

- [ ] **Step 12: Run the browser tests to see them pass.**

Run: `npx playwright test tests/e2e/receipt-photo.spec.ts --project=desktop --project=phone --trace off`
Expected: all pass (the phone-only and laptop-only tests are skipped on the other project).

- [ ] **Step 13: Run the neighbours: every spec that uses the photo field or measures the form's page.**

Run: `npx playwright test tests/e2e/bills.spec.ts tests/e2e/currency.spec.ts tests/e2e/items.spec.ts tests/e2e/service-tax.spec.ts tests/e2e/legal.spec.ts tests/e2e/accessibility-check.spec.ts tests/e2e/responsive.spec.ts tests/e2e/layout.spec.ts --project=desktop --project=phone --trace off`
Expected: all pass. (They set files with `getByLabel('Receipt photo').setInputFiles(…)`, which works on the now-hidden input; `bills.spec.ts` also runs the form with scripts off.)

- [ ] **Step 14: Commit.**

```bash
git add -- src/components/BillForm.astro src/scripts/receipt.ts src/styles/pages.css tests/e2e/receipt-photo.spec.ts tests/components/bill-form.test.ts tests/unit/receipt-pick.test.ts
git commit -q -m "Offer Take a photo and Choose from gallery where a receipt photo is added" -m "Co-Authored-By: Claude <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011DCP5vZCRpZ443M3KhD89b"
```

---

### Task 5: The phone checklist, and the full pass

**Files:**
- Modify: `README.md` (the "After the first deploy, check by hand" list)

**Interfaces:** none.

- [ ] **Step 1: Add three checks to that list**, after its last item ("Add a bill with a photo of a real receipt…"). They are what only a real phone can prove (a real camera, the installed app, pinch-zoom):

```markdown
- [ ] On your phone, in the installed app, open an event from **Events** and tap **‹ Events** at the top: you are back on the Events page.
- [ ] On a bill with a receipt photo, tap **Receipt photo**. The photo opens over the bill: scroll it, pinch to zoom, then tap the **X**. You are back on the bill where you were.
- [ ] Add a bill, tap **Take a photo** and take one (the camera opens), then tap **Choose from gallery** (your photo library opens). The photo's name shows under the buttons and the total fills in.
```

- [ ] **Step 2: Commit.**

```bash
git add -- README.md
git commit -q -m "Add the new phone checks to the README's list" -m "Co-Authored-By: Claude <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011DCP5vZCRpZ443M3KhD89b"
```

- [ ] **Step 3: Type check and every Vitest project.**

Run: `npm run check && npm test`
Expected: 0 errors, 0 warnings, 0 hints; every unit, component and integration test passes (the unit and component projects are now 82 files). The integration project needs Postgres: `bash scripts/setup-test-db.sh` first if it is down.

- [ ] **Step 4: The whole browser suite, both projects.** It takes 15 to 25 minutes: run it in the background and read the summary.

Run: `npx playwright test --trace off`
Expected: every test passes. If something outside `receipt-photo.spec.ts` and `events.spec.ts` fails, find out whether it failed before this branch: everything is committed, so `git switch main`, run only that spec, then `git switch claude/photo-viewer-and-back-link`. Report what you find; do not skip it.

- [ ] **Step 5: The new and changed specs in dark mode** (every page they open is also checked in dark, including the viewer and its X).

Run: `npm run test:e2e:dark -- tests/e2e/receipt-photo.spec.ts tests/e2e/events.spec.ts --project=desktop --project=phone --trace off`
Expected: all pass.

- [ ] **Step 6: Leave the checkout clean.**

Run: `git status --short && git log --oneline main..HEAD`
Expected: no output from `git status`; the log lists the spec, this plan (once committed) and one commit per task.
