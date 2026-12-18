# Kabooom Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployable Kabooom shell — the Kabooom look and motion, a Postgres database, email, sign-in with Google or an emailed code, a display name, an account page and an empty "Your events" home.

**Architecture:** Server-rendered Astro 7 pages on Vercel. Better Auth keeps users and sessions in our own Postgres through Drizzle. Email goes through a `Mailer` interface with an SMTP transport and a capture transport for tests. The motion scripts are ported from the owner's personal site. Infrastructure is built from factories (`createDb`, `createAuth`, `createCaptureMailer`) so integration tests run it against a real local Postgres.

**Tech Stack:** Astro 7, `@astrojs/vercel` / `@astrojs/node`, Better Auth 1.7, Drizzle ORM + drizzle-kit, `pg`, Nodemailer, Zod 4, Bree Serif (Fontsource), Vitest, Playwright, axe.

**Spec:** `docs/superpowers/specs/2026-11-12-kabooom-phase-1-design.md`. This plan implements the foundation half of it: §5, §6.1, §6.4, §8, §9 (sign-in email), §10.1–10.4, §11, §12 (spring, lift, rail, icon motion, page transitions), §13.1–13.2 (the icons used here), §14, §15, §16, §17. The events plan, written once this one is built, covers §6.2–6.3, §7, §10.5–10.8, §13.3 and the rest of §12–13.

**Left for the events plan**, because nothing in the foundation uses them yet: the "New event" nav item, avatars, the Back button, the Going / Maybe / Can't go switch, the invitation email, category icons and covers, and the `plus`, `pin`, `folder` and `mail` icons.

**Reference repo:** `/home/user/personal_website` (GitHub `junbuan/personal_website`, commit `70a1c6f`), read-only. In this plan, "copy" means copy that file from the reference repo to the same path here, unchanged unless the step says otherwise.

## Global Constraints

- Node ≥ 22.23.4. `"type": "module"`. TypeScript strict (`astro/tsconfigs/strict`).
- Dependencies: `astro ^7.4.11`, `@astrojs/vercel ^11.0.21`, `@astrojs/node ^11.1.12`, `better-auth ^1.7.22`, `drizzle-orm ^0.45.4`, `pg ^8.23.1`, `nodemailer ^10.5.0`, `zod ^4.6.7`, `@fontsource/bree-serif ^5.3.0`.
- Dev dependencies: `drizzle-kit ^0.31.11`, `typescript ^6.0.3`, `@astrojs/check ^0.9.12`, `vitest ^5.1.0`, `happy-dom ^21.0.4`, `@axe-core/playwright ^4.14.0`, `@types/pg`, `@types/nodemailer`, and `@playwright/test` pinned to exactly `1.63.0` — it matches the Chromium already installed in the sandbox. Never run `playwright install` in the sandbox.
- The product name is "Kabooom", without an exclamation mark.
- No client-side UI framework and no CSS framework. Light theme only.
- User text is never rendered as HTML. `set:html` is used only for the icon markup in `src/lib/icons.ts`.
- Every scripted animation is off when the device asks for reduced motion.
- Browser tests use `http://localhost:4329`, never `127.0.0.1`: Astro's origin check refuses form posts whose host is not `localhost` (verified).
- Do not enable Better Auth's session cookie cache. A cached session would keep showing an empty display name after `/welcome` and loop the redirect.
- Do not set `advanced.backgroundTasks` in Better Auth. Without it the library awaits the code email before answering, which serverless hosting needs.
- Secrets live only in environment variables. `.env` is git-ignored.
- Local test database: `postgres://kabooom:kabooom@localhost:5432/postgres`, overridable with `TEST_DATABASE_URL`. In a fresh sandbox run `bash scripts/setup-test-db.sh` first (Task 5 creates it).
- One commit per task, message `type: summary`.

## Review Focus

Conditions the spec implies but does not spell out, most likely to bite a real person first. Each is pinned by a test in the task named.

1. **An email typed with capitals or stray spaces** reaches the same account and the same sending limit as its tidy form. → Task 7 (`treats capitals as the same address`), Task 9 (form trims and lower-cases).
2. **A code pasted with a space or newline, or an older code used after asking for a new one.** The first still signs in; the second gets a message that says to use the newest code. → Task 9 (`normalizeCode`, browser test), Task 7 (`a newer code replaces the older one`).
3. **Asking for another code too soon** must not invalidate the code already in the inbox. → Task 7 (`refuses a second code within 60 seconds and keeps the first one valid`).
4. **A `next` value that is not a plain path on this site** (`//host`, `/\host`, a full URL, `/signin`, `/welcome`, `/api/...`) sends the person home instead. → Task 8 (`safeNext` table).
5. **The session ends while a page is open** (signed out in another tab, expired). Submitting a form then leads to sign-in and back, not an error page. → Task 8 (`decide` for POST), Task 11 (browser test).

---

### Task 1: Project scaffold and test harness

**Files:**
- Create: `package.json`, `astro.config.mjs`, `tsconfig.json`, `.gitignore`, `vitest.config.ts`, `playwright.config.ts`, `src/env.d.ts`, `src/lib/env.ts`, `src/pages/index.astro`, `tests/e2e/server.mjs`
- Test: `tests/unit/env.test.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces: `env(name: string): string | undefined` and `requireEnv(name: string): string` in `src/lib/env.ts`.
- Produces npm scripts: `dev`, `build`, `start`, `check`, `test`, `test:unit`, `test:integration`, `test:e2e`, `db:generate`, `db:migrate`.
- Produces `tests/e2e/server.mjs`, the one place where the browser tests' environment is set.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/env.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import { env, requireEnv } from '../../src/lib/env';

afterEach(() => { delete process.env.KABOOOM_TEST_VALUE; });

describe('env', () => {
  it('reads a value from the process environment', () => {
    process.env.KABOOOM_TEST_VALUE = 'yes';
    expect(env('KABOOOM_TEST_VALUE')).toBe('yes');
  });
  it('treats an empty value as missing', () => {
    process.env.KABOOOM_TEST_VALUE = '';
    expect(env('KABOOOM_TEST_VALUE')).toBeUndefined();
  });
  it('requireEnv names the missing variable', () => {
    expect(() => requireEnv('KABOOOM_TEST_VALUE')).toThrow('Missing environment variable KABOOOM_TEST_VALUE');
  });
});
```

```ts
// tests/e2e/smoke.spec.ts
import { test, expect } from '@playwright/test';

test('the site answers', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Kabooom/);
});
```

- [ ] **Step 2: Create the project files**

`package.json`: name `kabooom`, `private`, `"type": "module"`, `"engines": { "node": ">=22.23.4" }`, the dependencies from Global Constraints, and these scripts:

```json
{
  "dev": "astro dev",
  "build": "astro build",
  "start": "node --env-file-if-exists=.env dist/server/entry.mjs",
  "check": "astro check",
  "test": "vitest run",
  "test:unit": "vitest run --project unit --project components",
  "test:integration": "vitest run --project integration",
  "test:e2e": "playwright test",
  "db:generate": "drizzle-kit generate",
  "db:migrate": "drizzle-kit migrate"
}
```

`astro.config.mjs`:

```js
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';

export default defineConfig({
  site: process.env.BETTER_AUTH_URL || undefined,
  output: 'server',
  adapter: process.env.VERCEL ? vercel() : node({ mode: 'standalone' }),
  security: { checkOrigin: true },
});
```

`tsconfig.json`: extends `astro/tsconfigs/strict`; include `.astro/types.d.ts` and `**/*`; exclude `dist`.

`.gitignore`: `node_modules/`, `dist/`, `.astro/`, `.vercel/`, `.env`, `test-results/`, `playwright-report/`, `.test-mail/`, `.mail/`, `tests/e2e/.auth/`.

`vitest.config.ts`: `getViteConfig` from `astro/config` with three projects, each `extends: true`:

| Project | Environment | Include | Extra |
|---|---|---|---|
| `unit` | `happy-dom` | `tests/unit/**/*.test.ts` | — |
| `components` | `node` | `tests/components/**/*.test.ts` | — |
| `integration` | `node` | `tests/integration/**/*.test.ts` | `testTimeout: 30_000`, `hookTimeout: 60_000` |

`playwright.config.ts`: `testDir: 'tests/e2e'`; `workers: 1`; `reporter: [['list']]`; `use: { baseURL: 'http://localhost:4329', trace: 'off' }`; `webServer: { command: 'npm run build && node tests/e2e/server.mjs', url: 'http://localhost:4329', reuseExistingServer: false, timeout: 180_000 }`; two projects on Chromium — `desktop` with viewport 1280×800, and `phone` with viewport 390×844, `hasTouch: true`, `isMobile: true`.

`tests/e2e/server.mjs`: set `process.env.HOST = 'localhost'` and `process.env.PORT = '4329'`, then `await import('../../dist/server/entry.mjs')`.

`src/env.d.ts`: `/// <reference path="../.astro/types.d.ts" />`.

`src/pages/index.astro`: a minimal HTML page with `<title>Kabooom</title>` and `<h1>Kabooom</h1>`.

- [ ] **Step 3: Implement `env` and `requireEnv` in `src/lib/env.ts`**

`env` returns `process.env[name]`, falling back to `import.meta.env[name]` (that is where `astro dev` puts `.env` values); an empty string counts as missing.

- [ ] **Step 4: Run the tests**

Run: `npm install && npx vitest run --project unit && npx playwright test tests/e2e/smoke.spec.ts`
Expected: 3 unit tests pass; the smoke test passes in both `desktop` and `phone`.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json astro.config.mjs tsconfig.json .gitignore vitest.config.ts playwright.config.ts src tests
git commit -m "chore: scaffold Astro project with unit and browser test harness"
```

---

### Task 2: The Kabooom look and the landing page

**Files:**
- Create: `src/styles/tokens.css`, `src/styles/global.css`, `src/styles/pages.css`, `src/lib/color.ts`, `src/components/BaseHead.astro`, `src/components/Logo.astro`, `src/layouts/PlainLayout.astro`, `public/favicon.svg`, `tests/components/helpers.ts`, `tests/e2e/helpers.ts`
- Modify: `src/pages/index.astro`
- Test: `tests/unit/color.test.ts`, `tests/unit/tokens.test.ts`, `tests/components/logo.test.ts`, `tests/e2e/landing.spec.ts`

**Interfaces:**
- Produces: `contrastRatio(a: string, b: string): number` in `src/lib/color.ts` (six-digit hex colours, WCAG formula).
- Produces: `render(component, props?, slots?): Promise<string>` in `tests/components/helpers.ts`, using `experimental_AstroContainer` from `astro/container` as the reference repo's helper does.
- Produces: `expectAccessible(page: Page): Promise<void>` in `tests/e2e/helpers.ts` — runs `AxeBuilder` with tags `wcag2a` and `wcag2aa` and expects no violations.
- Produces components: `BaseHead` (props `title?: string`, `description?: string`), `Logo` (props `href?: string`, default `/`), `PlainLayout` (props `title?`, `description?`; renders `<main class="plain">`).
- Produces CSS classes later tasks use: `.btn` (primary, on `--strong`), `.btn.secondary`, `.narrow` (centred column, max 480px), `.field`, `.field-error`, `.notice`, `.empty`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/color.test.ts
import { describe, it, expect } from 'vitest';
import { contrastRatio } from '../../src/lib/color';

describe('contrastRatio', () => {
  it('is 21 for black on white', () => expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1));
  it('is 1 for a colour on itself', () => expect(contrastRatio('#90623C', '#90623C')).toBeCloseTo(1, 5));
  it('does not depend on the order', () =>
    expect(contrastRatio('#FDF7EA', '#3C3C2A')).toBeCloseTo(contrastRatio('#3C3C2A', '#FDF7EA'), 5));
});
```

```ts
// tests/unit/tokens.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrastRatio } from '../../src/lib/color';

const css = readFileSync('src/styles/tokens.css', 'utf8');
const token = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const palette: Record<string, string> = {
  '--bg': '#FDF7EA', '--tile': '#F5EBDC', '--tile-hover': '#EFE2CF', '--panel': '#FCE4C6',
  '--strong': '#364224', '--on-strong': '#FDF7EA', '--ink': '#3C3C2A', '--body-text': '#4A4936',
  '--muted': '#68665A', '--brand': '#90623C', '--link': '#7E5230', '--olive': '#605C42',
  '--khaki': '#8C8466', '--tan': '#AEA284', '--accent': '#F6A426', '--focus': '#1D6FE0',
  '--danger': '#A63A2B', '--success': '#47682F',
  '--tagline-1': '#978B6B', '--tagline-2': '#7C7558', '--tagline-3': '#605C42',
};

describe('design tokens', () => {
  it.each(Object.entries(palette))('%s is %s', (name, value) => expect(token(name)?.toUpperCase()).toBe(value.toUpperCase()));

  it.each([
    ['--ink', '--bg', 4.5], ['--body-text', '--bg', 4.5], ['--muted', '--tile', 4.5], ['--link', '--tile', 4.5],
    ['--on-strong', '--strong', 4.5], ['--danger', '--bg', 4.5], ['--success', '--bg', 4.5],
    ['--tagline-1', '--bg', 3], ['--tagline-2', '--bg', 3], ['--tagline-3', '--bg', 3],
  ])('%s on %s reaches %d:1', (fg, bg, min) => expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(min));
});
```

```ts
// tests/components/logo.test.ts
import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Logo from '../../src/components/Logo.astro';

describe('Logo', () => {
  it('draws three circles beside the wordmark and links home', async () => {
    const html = await render(Logo);
    expect(html.match(/<circle/g)).toHaveLength(3);
    expect(html).toContain('Kabooom');
    expect(html).not.toContain('Kabooom!');
    expect(html).toMatch(/<a[^>]+href="\/"[^>]+aria-label="Kabooom home"/);
    expect(html).toMatch(/<svg[^>]+aria-hidden="true"/);
  });
});
```

```ts
// tests/e2e/landing.spec.ts
import { test, expect } from '@playwright/test';
import { expectAccessible } from './helpers';

test.describe('landing page', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  test('shows the tagline, the pitch and a way in', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan it · Split it · Settle it');
    await expect(page.getByText('Kabooom is a free app that helps friends plan outings, see who\'s coming and keep every detail in one place.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin');
  });

  test('describes only what works today', async ({ page }) => {
    for (const title of ['Invite by email', "See who's coming", 'Everything in one place'])
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(page.getByText('Coming soon: bill splitting, date voting and payment reminders.')).toBeVisible();
  });

  test('uses Bree Serif for the heading', async ({ page }) => {
    await page.evaluate(() => document.fonts.ready);
    const family = await page.getByRole('heading', { level: 1 }).evaluate(el => getComputedStyle(el).fontFamily);
    expect(family).toContain('Bree Serif');
    expect(await page.evaluate(() => document.fonts.check('1em "Bree Serif"'))).toBe(true);
  });

  test('fits the screen without sideways scrolling', async ({ page }) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit --project components; npx playwright test tests/e2e/landing.spec.ts`
Expected: FAIL — `color` module, `tokens.css` and `Logo.astro` do not exist; the landing heading is "Kabooom".

- [ ] **Step 3: Implement `contrastRatio` in `src/lib/color.ts`**

- [ ] **Step 4: Write `src/styles/tokens.css`**

One `:root` block holding every token in the test's `palette` with those exact values, plus:

```css
  --line: rgba(60, 60, 42, .12);
  --ease-out: cubic-bezier(.22, 1, .36, 1);
  --display: "Bree Serif", Georgia, serif;
  --font: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, "Segoe UI", Roboto, sans-serif;
```

`--tagline-1` to `--tagline-3` are the poster's tan, khaki and olive, darkened where needed to reach 3:1 on cream (spec §11.1 allows the nudge).

- [ ] **Step 5: Write `src/styles/global.css` and `src/styles/pages.css`**

`global.css`: copy the reference file, then delete the `html.theme-switching` rule and the `.page` rules (Task 10 adds `.page`). Add `h1, h2, h3 { font-family: var(--display); font-weight: 400; }` and `.plain { max-width: 960px; margin: 0 auto; padding: 48px 24px 96px; }`.

`pages.css`: the classes listed under Produces, and the landing layout. `.btn` is at least 44px tall with 14px corners, `--strong` background and `--on-strong` text; `.btn.secondary` uses `--tile` and `--ink`. `.field` stacks a label over an input at least 44px tall with a 1px `--line` border; `.field-error` is `--danger`. Landing tiles reuse the reference's `.tile` shape: 28px padding, 28px corners, `--tile` background.

- [ ] **Step 6: Write `BaseHead.astro`, `Logo.astro`, `PlainLayout.astro` and `public/favicon.svg`**

`BaseHead`: charset; viewport `width=device-width, initial-scale=1, viewport-fit=cover`; `theme-color` `#FDF7EA`; title `<title> · Kabooom` or, without a title, `Kabooom — Less planning, more hanging out`; description defaulting to the pitch sentence in the landing test; favicon link; imports `@fontsource/bree-serif/400.css`, `tokens.css`, `global.css`, `pages.css`.

`Logo`: an `<a class="logo" href={href} aria-label="Kabooom home">` holding this SVG and `<span class="wordmark">Kabooom</span>` in `--display`, coloured `--brand`:

```html
<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <circle cx="22" cy="22" r="18" fill="#CCB496" opacity=".95" />
  <circle cx="42" cy="22" r="18" fill="#7E785A" opacity=".9" />
  <circle cx="32" cy="40" r="17" fill="#605C42" stroke="#CCB496" stroke-width="2" />
</svg>
```

`public/favicon.svg`: the same three circles.

- [ ] **Step 7: Write the landing page in `src/pages/index.astro`**

Inside `PlainLayout`, top to bottom: `Logo`; `<h1>` reading exactly `Plan it · Split it · Settle it`, each phrase in its own span coloured `--tagline-1`, `--tagline-2`, `--tagline-3`, the dots in `--muted`; the pitch sentence; `<a class="btn" href="/signin">Sign in</a>`; three tiles, each an `<h2>` and a line of text —

| Heading | Text |
|---|---|
| Invite by email | Send invitations straight to your friends' inboxes. |
| See who's coming | Going, maybe or can't go, in one list. |
| Everything in one place | Time, place and the shared Drive folder on one page. |

— and a closing panel on `--strong` reading `Coming soon: bill splitting, date voting and payment reminders.`

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run --project unit --project components && npx playwright test tests/e2e/landing.spec.ts tests/e2e/smoke.spec.ts`
Expected: PASS in both viewports.

- [ ] **Step 9: Commit**

```bash
git add src public tests package.json package-lock.json
git commit -m "feat: add Kabooom palette, typeface, logo and landing page"
```

---

### Task 3: Motion core — spring, lift and transition styles

**Files:**
- Copy: `src/scripts/spring.ts`, `src/scripts/lift.ts`, `src/styles/transitions.css`, `tests/unit/spring.test.ts`, `tests/unit/lift.test.ts`, `tests/unit/frames.ts`
- Create: `src/scripts/main.ts`, `src/styles/tiles.css`
- Modify: `src/components/BaseHead.astro`, `src/layouts/PlainLayout.astro`, `src/pages/index.astro`
- Test: the two copied unit tests, `tests/e2e/motion.spec.ts`

**Interfaces:**
- Produces: `createSpring(value, opts?)`, `springEasing(response, duration, samples)` from `spring.ts`; `initLift(root?)`, `attachLift(el, env)`, `liftTargets(state)` from `lift.ts` — all exactly as in the reference.
- Produces: the `data-lift` attribute contract (any element carrying it lifts on hover and presses in on tap) and the `--lift` custom property, 0 at rest to 1 lifted.
- Produces: `src/scripts/main.ts`, the single script entry both layouts load.

- [ ] **Step 1: Copy the two unit tests and `frames.ts`, and write the failing browser test**

```ts
// tests/e2e/motion.spec.ts
import { test, expect } from '@playwright/test';

const scaleOf = (el: Element) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a;

test.describe('lift', () => {
  test('a tile grows under a hovering pointer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hover on touch');
    await page.goto('/');
    const tile = page.locator('[data-lift]').first();
    await tile.hover();
    await expect.poll(() => tile.evaluate(scaleOf)).toBeGreaterThan(1.01);
  });

  test('nothing scales when reduced motion is requested', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hover on touch');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const tile = page.locator('[data-lift]').first();
    await tile.hover();
    await page.waitForTimeout(400);
    expect(await tile.evaluate(scaleOf)).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/spring.test.ts tests/unit/lift.test.ts; npx playwright test tests/e2e/motion.spec.ts`
Expected: FAIL — `spring` and `lift` modules are missing; no `[data-lift]` element exists.

- [ ] **Step 3: Copy `spring.ts`, `lift.ts` and `transitions.css`**

`spring.test.ts` checks that the `--spring` curve in `transitions.css` matches `springEasing(0.4, 0.6, 30)`, so the stylesheet arrives with the spring.

- [ ] **Step 4: Write `src/styles/tiles.css`**

```css
/* Lift depth. lift.ts sets --lift from 0 (resting) to 1 (lifted). */
[data-lift] {
  will-change: transform;
  -webkit-tap-highlight-color: transparent;
  box-shadow: 0 calc(2px + var(--lift, 0) * 22px) calc(6px + var(--lift, 0) * 44px) calc(-4px - var(--lift, 0) * 10px)
    rgb(60 60 42 / calc(0.05 + var(--lift, 0) * 0.14));
}
```

- [ ] **Step 5: Wire it up**

`src/scripts/main.ts`: on `astro:page-load`, call `initLift()`. `BaseHead`: add `<ClientRouter />` from `astro:transitions` and import `tiles.css` and `transitions.css`. `PlainLayout`: end `<body>` with `<script>import '../scripts/main';</script>`. `index.astro`: add `data-lift` to the three landing tiles and the Sign in button.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project unit && npx playwright test tests/e2e/motion.spec.ts tests/e2e/landing.spec.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src tests
git commit -m "feat: port spring physics and lift from the personal site"
```

---

### Task 4: Icons and icon motion

**Files:**
- Create: `src/lib/icons.ts`, `src/components/Icon.astro`, `src/scripts/icon-motion.ts`
- Test: `tests/components/icon.test.ts`, `tests/unit/icon-motion.test.ts`

**Interfaces:**
- Produces: `ICON_BODIES: Record<IconName, string>` and `type IconName = 'calendar' | 'person'` in `src/lib/icons.ts`. Later plans add names here.
- Produces: `Icon.astro` with props `name: IconName` and `class?: string`.
- Produces from `icon-motion.ts`: `ICON_MOTION: Partial<Record<IconName, { duration: number; parts: Part[] }>>`, `playIcon(host: HTMLElement): void`, `stopIcon(host: HTMLElement): void`. `host` is any element that contains an `svg[data-icon]`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/components/icon.test.ts
import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Icon from '../../src/components/Icon.astro';

describe('Icon', () => {
  it('draws a line icon in the shared format', async () => {
    const html = await render(Icon, { name: 'calendar', class: 'big' });
    for (const attr of ['viewBox="0 0 24 24"', 'fill="none"', 'stroke="currentColor"', 'stroke-width="1.8"',
      'stroke-linecap="round"', 'stroke-linejoin="round"', 'aria-hidden="true"', 'data-icon="calendar"', 'class="big"'])
      expect(html).toContain(attr);
    expect(html).toContain('<rect');
  });
});
```

```ts
// tests/unit/icon-motion.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ICON_BODIES, type IconName } from '../../src/lib/icons';
import { ICON_MOTION, playIcon, stopIcon } from '../../src/scripts/icon-motion';

const hostWith = (name: string) => {
  const host = document.createElement('a');
  host.innerHTML = `<svg viewBox="0 0 24 24" data-icon="${name}">${ICON_BODIES[name as IconName] ?? ''}</svg>`;
  return host;
};

describe('ICON_MOTION', () => {
  it('covers the calendar and the person', () => expect(Object.keys(ICON_MOTION).sort()).toEqual(['calendar', 'person']));

  it.each(Object.entries(ICON_MOTION))('%s: every animated part exists in its icon', (name, motion) => {
    const svg = hostWith(name).querySelector('svg')!;
    for (const part of motion!.parts) expect(svg.querySelectorAll(part.select).length, part.select).toBeGreaterThan(0);
  });

  it.each(Object.entries(ICON_MOTION))('%s: starts and ends at rest', (_, motion) => {
    for (const part of motion!.parts) {
      expect(part.keyframes[0].transform).toBe('none');
      expect(part.keyframes.at(-1)!.transform).toBe('none');
    }
  });
});

describe('playIcon and stopIcon', () => {
  let animate: ReturnType<typeof vi.fn>;
  let cancel: ReturnType<typeof vi.fn>;
  let finishers: (() => void)[];

  beforeEach(() => {
    finishers = [];
    cancel = vi.fn();
    animate = vi.fn(() => ({ finished: new Promise<void>(resolve => finishers.push(resolve)), cancel }));
    Element.prototype.animate = animate as unknown as Element['animate'];
  });
  afterEach(() => { delete (Element.prototype as Partial<Element>).animate; });

  it('animates each part with the motion\'s duration', () => {
    playIcon(hostWith('person'));
    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: ICON_MOTION.person!.duration });
  });

  it('does not restart while it is playing, and plays again once finished', async () => {
    const host = hostWith('calendar');
    playIcon(host);
    const first = animate.mock.calls.length;
    playIcon(host);
    expect(animate.mock.calls.length).toBe(first);
    finishers.splice(0).forEach(f => f());
    await new Promise(resolve => setTimeout(resolve, 0));
    playIcon(host);
    expect(animate.mock.calls.length).toBeGreaterThan(first);
  });

  it('stopIcon cancels what is playing', () => {
    const host = hostWith('calendar');
    playIcon(host);
    stopIcon(host);
    expect(cancel).toHaveBeenCalled();
  });

  it('ignores a host whose icon has no motion', () => {
    expect(() => playIcon(hostWith('unknown'))).not.toThrow();
    expect(() => playIcon(document.createElement('a'))).not.toThrow();
    expect(animate).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/icon-motion.test.ts; npx vitest run --project components tests/components/icon.test.ts`
Expected: FAIL — the three modules do not exist.

- [ ] **Step 3: Write `src/lib/icons.ts`**

`ICON_BODIES.calendar` and `ICON_BODIES.person` are the `calendar` and `person` strings from the reference's `src/components/Icon.astro`.

- [ ] **Step 4: Write `src/components/Icon.astro`**

One `<svg>` with the attributes the test lists, its body set from `ICON_BODIES[name]` with `set:html`.

- [ ] **Step 5: Write `src/scripts/icon-motion.ts`**

Copy the reference's `src/scripts/rail-icons.ts` and change three things: key `ICON_MOTION` by icon name (`calendar` takes the reference's `events` entry, `person` takes `about`; drop the others and the `spread` helper); in `playIcon` and `stopIcon`, find the icon with `host.querySelector<SVGElement>('svg[data-icon]')` and look the motion up by `svg.dataset.icon`; rename the parameter `link` to `host`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project unit --project components`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src tests
git commit -m "feat: add icon component and per-icon motion registry"
```

---

### Task 5: Database foundation

**Files:**
- Create: `src/lib/db/schema.ts`, `src/lib/db/client.ts`, `drizzle.config.ts`, `drizzle/` (generated), `scripts/setup-test-db.sh`, `.env.example`, `tests/integration/helpers/db.ts`
- Test: `tests/unit/db-retry.test.ts`, `tests/integration/db.test.ts`

**Interfaces:**
- Produces tables as Drizzle exports named exactly `user`, `session`, `account`, `verification`, `rateLimit`, `emailLog`. Better Auth finds its tables by these export names and by camelCase property names.
- Produces from `client.ts`:
  - `type Db = NodePgDatabase<typeof schema>`
  - `createDb(url: string, opts?: { max?: number }): { db: Db; pool: pg.Pool }` — pool `max` 5 by default, `connectionTimeoutMillis: 5000`
  - `getDb(): Db` — a lazy singleton built from `requireEnv('DATABASE_URL')`
  - `isConnectionError(error: unknown): boolean`
  - `withRetry<T>(fn: () => Promise<T>, opts?: { retries?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> }): Promise<T>` — defaults: one retry, 500 ms
- Produces from `tests/integration/helpers/db.ts`: `createTestDb(): Promise<{ url: string; db: Db; pool: pg.Pool; drop(): Promise<void> }>` — creates a database named `kabooom_test_<8 hex>`, applies the migrations in `drizzle/`, and `drop()` closes the pool and drops it.

- [ ] **Step 1: Write `scripts/setup-test-db.sh` and run it**

```bash
#!/usr/bin/env bash
# Starts the sandbox's Postgres and creates the role the tests use. Safe to run again.
set -euo pipefail
pg_ctlcluster 16 main start 2>/dev/null || true
su postgres -c "psql -v ON_ERROR_STOP=1 -Atc \"DO \\\$\\\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='kabooom') THEN CREATE ROLE kabooom LOGIN PASSWORD 'kabooom' CREATEDB; END IF; END \\\$\\\$;\""
```

Run: `bash scripts/setup-test-db.sh && PGPASSWORD=kabooom psql -h localhost -U kabooom -d postgres -Atc "select current_user"`
Expected: `kabooom`

- [ ] **Step 2: Write the failing tests**

```ts
// tests/unit/db-retry.test.ts
import { describe, it, expect, vi } from 'vitest';
import { withRetry, isConnectionError } from '../../src/lib/db/client';

const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
const sleep = vi.fn(async () => {});

describe('isConnectionError', () => {
  it.each(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P03', '08006', '08001'])('recognises %s', code =>
    expect(isConnectionError(Object.assign(new Error('x'), { code }))).toBe(true));
  it('recognises a dropped or timed-out connection by its message', () => {
    expect(isConnectionError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isConnectionError(new Error('timeout exceeded when trying to connect'))).toBe(true);
  });
  it('looks inside the wrapper Drizzle puts around database errors', () => {
    expect(isConnectionError(new Error('Failed query: select 1', { cause: refused }))).toBe(true);
    expect(isConnectionError(new Error('outer', { cause: new Error('Failed query', { cause: refused }) }))).toBe(true);
  });
  it('does not mistake a query error for one', () => {
    const duplicate = Object.assign(new Error('duplicate key'), { code: '23505' });
    expect(isConnectionError(duplicate)).toBe(false);
    expect(isConnectionError(new Error('Failed query', { cause: duplicate }))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
  });
});

describe('withRetry', () => {
  it('returns at once when the first try works', async () => {
    const fn = vi.fn(async () => 'ok');
    expect(await withRetry(fn, { sleep })).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('waits half a second and tries once more after a connection error', async () => {
    const fn = vi.fn().mockRejectedValueOnce(refused).mockResolvedValue('ok');
    expect(await withRetry(fn, { sleep })).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenLastCalledWith(500);
  });
  it('gives up after the second failure', async () => {
    const fn = vi.fn().mockRejectedValue(refused);
    await expect(withRetry(fn, { sleep })).rejects.toBe(refused);
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('does not retry other errors', async () => {
    const boom = new Error('boom');
    const fn = vi.fn().mockRejectedValue(boom);
    await expect(withRetry(fn, { sleep })).rejects.toBe(boom);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
```

```ts
// tests/integration/db.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { user, session, rateLimit, emailLog } from '../../src/lib/db/schema';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const aina = { id: 'u1', name: 'Aina', email: 'aina@example.com', updatedAt: new Date() };

describe('migrations', () => {
  it('create every table', async () => {
    const { rows } = await t.pool.query("select table_name from information_schema.tables where table_schema = 'public' order by 1");
    expect(rows.map(r => r.table_name)).toEqual(expect.arrayContaining(['account', 'email_log', 'rate_limit', 'session', 'user', 'verification']));
  });
  it('keep each email address to one account', async () => {
    await t.db.insert(user).values(aina);
    await expect(t.db.insert(user).values({ ...aina, id: 'u2' })).rejects.toMatchObject({ cause: { code: '23505' } });
  });
  it('remove a user\'s sessions with the user', async () => {
    await t.db.insert(user).values({ ...aina, id: 'u3', email: 'sam@example.com' });
    await t.db.insert(session).values({ id: 's1', token: 't1', userId: 'u3', expiresAt: new Date(), updatedAt: new Date() });
    await t.db.delete(user).where(eq(user.id, 'u3'));
    expect(await t.db.select().from(session)).toHaveLength(0);
  });
  it('store a millisecond timestamp in rate_limit', async () => {
    await t.db.insert(rateLimit).values({ id: 'r1', key: 'k', count: 1, lastRequest: 1794500753631 });
    expect((await t.db.select().from(rateLimit))[0].lastRequest).toBe(1794500753631);
  });
  it('number and date each email_log row', async () => {
    const [row] = await t.db.insert(emailLog).values({ kind: 'signin_code', toEmail: 'a@example.com', status: 'sent' }).returning();
    expect(row.id).toBeGreaterThan(0);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.sentBy).toBeNull();
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/db-retry.test.ts; npx vitest run --project integration tests/integration/db.test.ts`
Expected: FAIL — `client`, `schema` and the test helper do not exist.

- [ ] **Step 4: Write `src/lib/db/schema.ts`**

Every `id` is `text` and the primary key unless noted. Every timestamp is `timestamp(..., { withTimezone: true })`. Column names are snake_case; property names are as listed.

| Export | Table | Columns |
|---|---|---|
| `user` | `user` | `id`; `name` not null; `email` not null, unique; `emailVerified` boolean not null default false; `image`; `createdAt` not null default now; `updatedAt` not null default now |
| `session` | `session` | `id`; `expiresAt` not null; `token` not null, unique; `createdAt` not null default now; `updatedAt` not null; `ipAddress`; `userAgent`; `userId` not null → `user.id` cascade, indexed |
| `account` | `account` | `id`; `accountId` not null; `providerId` not null; `userId` not null → `user.id` cascade, indexed; `accessToken`; `refreshToken`; `idToken`; `accessTokenExpiresAt`; `refreshTokenExpiresAt`; `scope`; `password`; `createdAt` not null default now; `updatedAt` not null |
| `verification` | `verification` | `id`; `identifier` not null, indexed; `value` not null; `expiresAt` not null; `createdAt` not null default now; `updatedAt` not null default now |
| `rateLimit` | `rate_limit` | `id`; `key` not null, unique; `count` integer not null; `lastRequest` `bigint({ mode: 'number' })` not null |
| `emailLog` | `email_log` | `id` `bigserial({ mode: 'number' })` primary key; `kind` not null; `toEmail` not null; `sentBy` → `user.id` set null; `status` not null; `error`; `createdAt` not null default now. Indexes on `(toEmail, createdAt)` and `(sentBy, createdAt)` |

`email_log.participant_id` (spec §6.4) arrives with the `participants` table in the events plan.

- [ ] **Step 5: Write `drizzle.config.ts`, generate the migration, and write `.env.example`**

`drizzle.config.ts`: call `process.loadEnvFile()` inside a `try` (no `.env` is fine), then `defineConfig({ dialect: 'postgresql', schema: './src/lib/db/schema.ts', out: './drizzle', dbCredentials: { url: process.env.DATABASE_URL! } })`.

Run: `DATABASE_URL=postgres://kabooom:kabooom@localhost:5432/postgres npm run db:generate`
Expected: one new SQL file under `drizzle/` creating six tables.

`.env.example`: a commented line per variable; for now `DATABASE_URL=postgres://kabooom:kabooom@localhost:5432/kabooom_dev`.

- [ ] **Step 6: Write `src/lib/db/client.ts`**

`isConnectionError` is true for an error whose `code` is one of `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `EPIPE`, `57P03`, `08006`, `08001`, `08004`, or whose message matches `/Connection terminated|timeout exceeded when trying to connect/i`. It applies the same check to the error's `cause`, up to five levels deep: Drizzle wraps every database error in a `DrizzleQueryError` and keeps the original as `cause` (verified). `withRetry` retries only those.

- [ ] **Step 7: Write `tests/integration/helpers/db.ts`**

Connect to `process.env.TEST_DATABASE_URL ?? 'postgres://kabooom:kabooom@localhost:5432/postgres'` to create the database, then `createDb` on it and run `migrate(db, { migrationsFolder: 'drizzle' })` from `drizzle-orm/node-postgres/migrator`. `drop()` ends the pool and runs `DROP DATABASE ... WITH (FORCE)`.

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/db-retry.test.ts && npx vitest run --project integration tests/integration/db.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/lib/db drizzle drizzle.config.ts scripts .env.example tests
git commit -m "feat: add Postgres schema, migrations and a retrying client"
```

---

### Task 6: Mailer

**Files:**
- Create: `src/lib/mail/mailer.ts`, `src/lib/mail/capture.ts`, `src/lib/mail/smtp.ts`, `src/lib/mail/templates.ts`, `src/lib/mail/log.ts`
- Modify: `.env.example`
- Test: `tests/unit/mail.test.ts`, `tests/integration/mail-log.test.ts`

**Interfaces:**
- Consumes: `Db`, `emailLog` (Task 5); `env` (Task 1).
- Produces from `mailer.ts`:
  - `interface MailMessage { to: string; subject: string; html: string; text: string }`
  - `interface Mailer { readonly kind: 'smtp' | 'capture'; send(message: MailMessage): Promise<void> }`
  - `selectMailer(vars: Record<string, string | undefined>): Mailer`
  - `getMailer(): Mailer` — a lazy singleton from the process environment
- Produces from `capture.ts`: `createCaptureMailer(dir: string): Mailer` and `readCaptured(dir: string): Promise<(MailMessage & { sentAt: string })[]>`, oldest first. An empty or missing folder reads as `[]`.
- Produces from `smtp.ts`: `interface SmtpConfig { host: string; port: number; user: string; pass: string; from: string }` and `createSmtpMailer(config: SmtpConfig, createTransport?: typeof nodemailer.createTransport): Mailer`.
- Produces from `templates.ts`: `signInCodeEmail(input: { code: string }): { subject: string; html: string; text: string }`.
- Produces from `log.ts`: `type EmailKind = 'signin_code' | 'invite'`; `recordEmail(db: Db, entry: { kind: EmailKind; toEmail: string; sentBy?: string | null; status: 'sent' | 'failed'; error?: string | null }): Promise<void>`; `countSentEmails(db: Db, query: { kind: EmailKind; toEmail: string; since: Date }): Promise<number>` — counts rows with status `sent` only.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/mail.test.ts
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectMailer } from '../../src/lib/mail/mailer';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { createSmtpMailer } from '../../src/lib/mail/smtp';
import { signInCodeEmail } from '../../src/lib/mail/templates';

const smtp = { SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASS: 'p', MAIL_FROM: 'Kabooom <k@example.com>' };
const message = { to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };

describe('selectMailer', () => {
  it('captures when MAIL_CAPTURE_DIR is set', () => expect(selectMailer({ MAIL_CAPTURE_DIR: '/tmp/x' }).kind).toBe('capture'));
  it('refuses to capture on Vercel', () =>
    expect(() => selectMailer({ MAIL_CAPTURE_DIR: '/tmp/x', VERCEL: '1' })).toThrow('MAIL_CAPTURE_DIR is not allowed on Vercel'));
  it('uses SMTP when every setting is present', () => expect(selectMailer(smtp).kind).toBe('smtp'));
  it('names each missing SMTP setting', () => {
    const { SMTP_PASS, MAIL_FROM, ...partial } = smtp;
    expect(() => selectMailer(partial)).toThrow(/SMTP_PASS.*MAIL_FROM/);
  });
  it('fails clearly when nothing is configured', () =>
    expect(() => selectMailer({})).toThrow(/SMTP_HOST.*SMTP_PORT.*SMTP_USER.*SMTP_PASS.*MAIL_FROM/));
});

describe('capture mailer', () => {
  it('records messages oldest first, creating the folder', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'kabooom-mail-')), 'nested');
    const mailer = createCaptureMailer(dir);
    await mailer.send(message);
    await mailer.send({ ...message, subject: 'Second' });
    const captured = await readCaptured(dir);
    expect(captured.map(m => m.subject)).toEqual(['Hi', 'Second']);
    expect(captured[0]).toMatchObject(message);
    expect(new Date(captured[0].sentAt).toISOString()).toBe(captured[0].sentAt);
  });
  it('reads a missing folder as empty', async () => expect(await readCaptured('/tmp/kabooom-no-such-folder')).toEqual([]));
});

describe('SMTP mailer', () => {
  const sendMail = vi.fn(async () => ({}));
  const createTransport = vi.fn(() => ({ sendMail })) as never;
  const config = { host: 'smtp.gmail.com', port: 465, user: 'u', pass: 'p', from: 'Kabooom <k@example.com>' };

  it('opens a small pooled, secure connection on port 465', () => {
    createSmtpMailer(config, createTransport);
    expect(createTransport).toHaveBeenLastCalledWith({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: 'u', pass: 'p' }, pool: true, maxConnections: 3 });
  });
  it('is not implicitly secure on other ports', () => {
    createSmtpMailer({ ...config, port: 587 }, createTransport);
    expect(createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ port: 587, secure: false }));
  });
  it('sends with the configured From line', async () => {
    await createSmtpMailer(config, createTransport).send(message);
    expect(sendMail).toHaveBeenCalledWith({ from: 'Kabooom <k@example.com>', ...message });
  });
  it('passes a delivery failure on', async () => {
    sendMail.mockRejectedValueOnce(new Error('smtp down'));
    await expect(createSmtpMailer(config, createTransport).send(message)).rejects.toThrow('smtp down');
  });
});

describe('signInCodeEmail', () => {
  const email = signInCodeEmail({ code: '482913' });
  it('leads the subject with the code', () => expect(email.subject).toBe('482913 is your Kabooom sign-in code'));
  it('says when it expires and that it can be ignored', () => {
    for (const body of [email.text, email.html]) {
      expect(body).toContain('482913');
      expect(body).toContain('expires in 10 minutes');
      expect(body).toContain("If you didn't ask for this, you can ignore this email.");
    }
  });
  it('carries no remote content', () => {
    expect(email.html).not.toMatch(/<img|src=|<link|<script/i);
    expect(email.html).toContain('style="');
  });
});
```

```ts
// tests/integration/mail-log.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb } from './helpers/db';
import { recordEmail, countSentEmails } from '../../src/lib/mail/log';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

describe('email log', () => {
  it('counts only sent emails of that kind to that address since the given time', async () => {
    const to = 'a@example.com';
    await recordEmail(t.db, { kind: 'signin_code', toEmail: to, status: 'sent' });
    await recordEmail(t.db, { kind: 'signin_code', toEmail: to, status: 'failed', error: 'smtp down' });
    await recordEmail(t.db, { kind: 'invite', toEmail: to, status: 'sent' });
    await recordEmail(t.db, { kind: 'signin_code', toEmail: 'b@example.com', status: 'sent' });
    await t.pool.query("insert into email_log (kind, to_email, status, created_at) values ('signin_code', $1, 'sent', now() - interval '2 hours')", [to]);

    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    expect(await countSentEmails(t.db, { kind: 'signin_code', toEmail: to, since: hourAgo })).toBe(1);
    expect(await countSentEmails(t.db, { kind: 'signin_code', toEmail: to, since: new Date(0) })).toBe(2);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/mail.test.ts; npx vitest run --project integration tests/integration/mail-log.test.ts`
Expected: FAIL — the five modules do not exist.

- [ ] **Step 3: Write `capture.ts`**

Each message becomes one JSON file named `<epoch ms>-<zero-padded counter>.json`, so file-name order is send order.

- [ ] **Step 4: Write `smtp.ts`**

`secure` is `port === 465`.

- [ ] **Step 5: Write `mailer.ts`**

`selectMailer` applies spec §9 in this order: `MAIL_CAPTURE_DIR` with `VERCEL` set → throw; `MAIL_CAPTURE_DIR` set → capture; all five of `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` set → SMTP; otherwise throw `Email is not configured. Missing: <names in that order, comma-separated>`.

- [ ] **Step 6: Write `templates.ts`**

Exact copy for the text part:

```
Your Kabooom sign-in code is 482913

It expires in 10 minutes.

If you didn't ask for this, you can ignore this email.
```

The HTML part says the same with the code in a large, letter-spaced block, using inline styles only.

- [ ] **Step 7: Write `log.ts`, and add the mail variables to `.env.example`**

Add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and, for local use, `MAIL_CAPTURE_DIR=.mail`.

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/mail.test.ts && npx vitest run --project integration tests/integration/mail-log.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/lib/mail .env.example tests
git commit -m "feat: add mailer with SMTP and capture transports and an email log"
```

---

### Task 7: Sign-in core

**Files:**
- Create: `src/lib/auth/index.ts`, `src/lib/auth/send-code.ts`, `src/lib/auth/handle.ts`, `src/pages/api/auth/[...all].ts`, `tests/integration/helpers/auth.ts`
- Modify: `.env.example`
- Test: `tests/integration/auth.test.ts`

**Interfaces:**
- Consumes: `Db`, `getDb`, schema exports (Task 5); `Mailer`, `getMailer`, `createCaptureMailer`, `readCaptured`, `signInCodeEmail`, `recordEmail`, `countSentEmails` (Task 6); `env`, `requireEnv` (Task 1).
- Produces from `index.ts`:
  - `interface AuthConfig { baseURL: string; secret: string; google?: { clientId: string; clientSecret: string } }`
  - `createAuth(deps: { db: Db; mailer: Mailer; config: AuthConfig }): Auth`, where `type Auth = ReturnType<typeof betterAuth>`
  - `getAuth(): Auth` — a lazy singleton from `getDb()`, `getMailer()`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`
  - `googleEnabled(): boolean` — true when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set
- Produces from `send-code.ts`:
  - `CODE_COOLDOWN_SECONDS = 60`, `CODES_PER_HOUR = 5`
  - `checkCodeLimit(db: Db, email: string): Promise<{ ok: true } | { ok: false; reason: 'cooldown' | 'hourly' }>`
  - `sendSignInCode(deps: { db: Db; mailer: Mailer }, input: { email: string; code: string }): Promise<void>`
  - `sendOutcome: AsyncLocalStorage<{ failed?: boolean }>`
- Produces from `handle.ts`: `handleAuthRequest(deps: { auth: Auth; db: Db }, request: Request): Promise<Response>`.
- Produces from `tests/integration/helpers/auth.ts`: `createTestAuth(opts?: { mailer?: Mailer; google?: AuthConfig['google'] }): Promise<TestAuth>` where `TestAuth` has `auth`, `db`, `pool`, `mailDir`, `request(path: string, body?: unknown, init?: { cookie?: string; ip?: string }): Promise<Response>` (a POST with JSON through `handleAuthRequest`, origin `http://localhost:4329`, `x-forwarded-for` defaulting to `203.0.113.7`), `codeFor(email: string): Promise<string>` (the newest captured code for that address), `ageEmailLog(interval: string): Promise<void>` (moves every `email_log.created_at` back by a Postgres interval) and `cleanup(): Promise<void>`.

**Why the wrapper exists.** Better Auth awaits the `sendVerificationOTP` callback but swallows anything it throws and answers `{ "success": true }` (verified). It also replaces the stored code before calling it. So Kabooom checks the per-address limits before the library runs, and reads a failed send out of an `AsyncLocalStorage` after it.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/integration/auth.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestAuth } from './helpers/auth';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { user, emailLog } from '../../src/lib/db/schema';

let t: Awaited<ReturnType<typeof createTestAuth>>;
beforeEach(async () => { t = await createTestAuth(); });
afterEach(async () => { await t.cleanup(); });

const send = (email: string, ip?: string) => t.request('/email-otp/send-verification-otp', { email, type: 'sign-in' }, { ip });
const signIn = (email: string, otp: string) => t.request('/sign-in/email-otp', { email, otp });
const cookieOf = (res: Response) => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');

describe('signing in with an emailed code', () => {
  it('emails a 6-digit code and signs in with it', async () => {
    expect((await send('aina@example.com')).status).toBe(200);
    const [mail] = await readCaptured(t.mailDir);
    expect(mail.to).toBe('aina@example.com');
    expect(mail.subject).toMatch(/^\d{6} is your Kabooom sign-in code$/);

    const res = await signIn('aina@example.com', await t.codeFor('aina@example.com'));
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toContain('better-auth.session_token=');

    const session = await t.auth.api.getSession({ headers: new Headers({ cookie: cookieOf(res) }) });
    expect(session?.user).toMatchObject({ email: 'aina@example.com', name: '', emailVerified: true });
    const days = (new Date(session!.session.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThanOrEqual(30);
  });

  it('treats capitals as the same address', async () => {
    await send('Aina@Example.com');
    await signIn('Aina@Example.com', await t.codeFor('aina@example.com'));
    expect((await send('aina@example.com')).status).toBe(429); // same limit
    await t.ageEmailLog('2 minutes');
    await send('aina@example.com');
    await signIn('aina@example.com', await t.codeFor('aina@example.com'));
    expect(await t.db.select().from(user)).toHaveLength(1);
  });

  it('rejects a malformed address without sending or logging', async () => {
    expect((await send('not-an-email')).status).toBe(400);
    expect(await readCaptured(t.mailDir)).toHaveLength(0);
    expect(await t.db.select().from(emailLog)).toHaveLength(0);
  });

  it('locks a code after three wrong tries', async () => {
    await send('b@example.com');
    const real = await t.codeFor('b@example.com');
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) {
      const res = await signIn('b@example.com', wrong);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('INVALID_OTP');
    }
    const fourth = await signIn('b@example.com', wrong);
    expect(fourth.status).toBe(403);
    expect((await fourth.json()).code).toBe('TOO_MANY_ATTEMPTS');
    expect((await signIn('b@example.com', real)).status).toBe(400);
  });
});

describe('sending limits', () => {
  it('refuses a second code within 60 seconds and keeps the first one valid', async () => {
    await send('c@example.com');
    const first = await t.codeFor('c@example.com');
    const second = await send('c@example.com');
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ code: 'CODE_THROTTLED', message: 'Please wait a minute before asking for another code.' });
    expect(await readCaptured(t.mailDir)).toHaveLength(1);
    expect((await signIn('c@example.com', first)).status).toBe(200);
  });

  it('a newer code replaces the older one', async () => {
    await send('d@example.com');
    const older = await t.codeFor('d@example.com');
    await t.ageEmailLog('61 seconds');
    expect((await send('d@example.com')).status).toBe(200);
    const newer = await t.codeFor('d@example.com');
    if (older !== newer) expect((await signIn('d@example.com', older)).status).toBe(400);
    expect((await signIn('d@example.com', newer)).status).toBe(200);
  });

  it('allows five codes an hour to one address', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await send('e@example.com')).status).toBe(200);
      await t.ageEmailLog('61 seconds');
    }
    const sixth = await send('e@example.com');
    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toEqual({ code: 'CODE_THROTTLED', message: 'Too many codes requested. Try again in an hour.' });
    await t.ageEmailLog('61 minutes');
    expect((await send('e@example.com')).status).toBe(200);
  });

  it('allows 30 requests per 10 minutes from one network address', async () => {
    for (let i = 0; i < 30; i++) expect((await send(`f${i}@example.com`, '198.51.100.9')).status).toBe(200);
    expect((await send('f30@example.com', '198.51.100.9')).status).toBe(429);
    expect((await send('f31@example.com', '198.51.100.10')).status).toBe(200);
  });
});

describe('a failed send', () => {
  it('is reported, logged, and does not count toward the limits', async () => {
    await t.cleanup();
    const capture = createCaptureMailer(`${process.env.TMPDIR ?? '/tmp'}/kabooom-flaky-${Date.now()}`);
    const flaky = { kind: 'capture' as const, send: vi.fn().mockRejectedValueOnce(new Error('smtp down')).mockImplementation(m => capture.send(m)) };
    t = await createTestAuth({ mailer: flaky });

    const failed = await send('g@example.com');
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ code: 'CODE_SEND_FAILED', message: "We couldn't send the code. Try again in a moment." });
    expect(await t.db.select().from(emailLog)).toMatchObject([{ kind: 'signin_code', toEmail: 'g@example.com', status: 'failed', error: 'smtp down' }]);

    expect((await send('g@example.com')).status).toBe(200);
  });
});

describe('Google sign-in', () => {
  it('starts when Google is configured', async () => {
    await t.cleanup();
    t = await createTestAuth({ google: { clientId: 'id', clientSecret: 'secret' } });
    const res = await t.request('/sign-in/social', { provider: 'google', callbackURL: '/' });
    expect(res.status).toBe(200);
    const url = new URL((await res.json()).url);
    expect(url.host).toBe('accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:4329/api/auth/callback/google');
  });
  it('is unavailable otherwise', async () => {
    const res = await t.request('/sign-in/social', { provider: 'google', callbackURL: '/' });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project integration tests/integration/auth.test.ts`
Expected: FAIL — `helpers/auth` and the `auth` modules do not exist.

- [ ] **Step 3: Write `src/lib/auth/send-code.ts`**

- `checkCodeLimit`: with `countSentEmails` for kind `signin_code` — at least one in the last 60 seconds → `cooldown`; otherwise five or more in the last hour → `hourly`; otherwise `ok`. The email is lower-cased first.
- `sendSignInCode`: send `signInCodeEmail({ code })` to the address, then `recordEmail` with `sent`. If sending throws, `recordEmail` with `failed` and the error's message, then rethrow.

- [ ] **Step 4: Write `createAuth` in `src/lib/auth/index.ts`**

```ts
betterAuth({
  baseURL: config.baseURL,
  secret: config.secret,
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  account: { accountLinking: { enabled: true, trustedProviders: ['google'] } },
  rateLimit: {
    enabled: true,
    storage: 'database',
    customRules: { '/email-otp/send-verification-otp': { window: 600, max: 30 } },
  },
  advanced: { ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for', 'x-forwarded-for'] } },
  socialProviders: config.google ? { google: config.google } : {},
  plugins: [emailOTP({ otpLength: 6, expiresIn: 600, allowedAttempts: 3, sendVerificationOTP })],
});
```

`sendVerificationOTP({ email, otp, type })` ignores every `type` but `sign-in`, calls `sendSignInCode`, and on failure sets `failed = true` on `sendOutcome.getStore()` before rethrowing. Imports: `betterAuth` from `better-auth`, `drizzleAdapter` from `better-auth/adapters/drizzle`, `emailOTP` from `better-auth/plugins/email-otp`.

- [ ] **Step 5: Write `handleAuthRequest` in `src/lib/auth/handle.ts`**

1. If the request is a `POST` whose path ends with `/email-otp/send-verification-otp`: read the JSON body from `request.clone()`, take `email` as a trimmed, lower-cased string, and run `checkCodeLimit`. If it is not `ok`, answer status 429 with `{ code: 'CODE_THROTTLED', message }`, where the message is `Please wait a minute before asking for another code.` for `cooldown` and `Too many codes requested. Try again in an hour.` for `hourly`. A body that is not JSON skips this check and goes on to the library.
2. Run `auth.handler(request)` inside `sendOutcome.run({}, ...)`.
3. If the store's `failed` is set, answer status 503 with `{ code: 'CODE_SEND_FAILED', message: "We couldn't send the code. Try again in a moment." }`.
4. Otherwise return the library's response.

- [ ] **Step 6: Write `getAuth`, `googleEnabled`, the API route and the test helper**

`src/pages/api/auth/[...all].ts`: `export const ALL: APIRoute = ({ request }) => handleAuthRequest({ auth: getAuth(), db: getDb() }, request);`

`createTestAuth` builds on `createTestDb()` with a capture mailer in a fresh temp folder, `baseURL: 'http://localhost:4329'` and a fixed 32-character secret.

Add `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to `.env.example`.

- [ ] **Step 7: Run the tests to verify they pass**

Run: `npx vitest run --project integration tests/integration/auth.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 8: Commit**

```bash
git add src/lib/auth src/pages/api .env.example tests
git commit -m "feat: add sign-in by emailed code and Google with sending limits"
```

---

### Task 8: Sessions and route guards

**Files:**
- Create: `src/lib/session.ts`, `src/middleware.ts`
- Modify: `src/env.d.ts`, `tests/e2e/server.mjs`
- Test: `tests/unit/session.test.ts`, `tests/e2e/guards.spec.ts`

**Interfaces:**
- Consumes: `getAuth` (Task 7); `withRetry` (Task 5).
- Produces from `session.ts`:
  - `interface SessionUser { id: string; name: string; email: string; image: string | null }`
  - `safeNext(next: string | null | undefined): string`
  - `type Access = 'asset' | 'auth-api' | 'public' | 'signin' | 'welcome' | 'private'`
  - `classifyPath(pathname: string): Access`
  - `decide(input: { access: Access; user: SessionUser | null; method: string; pathname: string; search: string }): { kind: 'continue' } | { kind: 'redirect'; to: string }`
- Produces: `Astro.locals.user: SessionUser | null` on every page and action.
- Produces: the browser-test server now runs on a clean `kabooom_e2e` database with the capture mailer writing to `.test-mail/`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/session.test.ts
import { describe, it, expect } from 'vitest';
import { safeNext, classifyPath, decide, type SessionUser } from '../../src/lib/session';

const named: SessionUser = { id: 'u1', name: 'Aina', email: 'aina@example.com', image: null };
const nameless: SessionUser = { ...named, name: '' };
const go = (to: string) => ({ kind: 'redirect', to });
const stay = { kind: 'continue' };

describe('safeNext', () => {
  it.each(['/account', '/events/abc?x=1', '/'])('keeps %s', path => expect(safeNext(path)).toBe(path));
  it.each([
    [null], [undefined], [''], ['account'], ['//evil.example'], ['/\\evil.example'], ['https://evil.example/'],
    ['javascript:alert(1)'], ['/signin'], ['/signin?next=/account'], ['/welcome'], ['/api/auth/sign-out'],
    ['/a\nb'], ['/' + 'a'.repeat(600)],
  ])('sends %j home', value => expect(safeNext(value as string)).toBe('/'));
});

describe('classifyPath', () => {
  it.each([
    ['/_astro/main.abc.css', 'asset'], ['/favicon.svg', 'asset'], ['/robots.txt', 'asset'],
    ['/api/auth/get-session', 'auth-api'], ['/', 'public'], ['/404', 'public'], ['/500', 'public'],
    ['/signin', 'signin'], ['/welcome', 'welcome'], ['/account', 'private'], ['/events/abc', 'private'], ['/nope', 'private'],
  ])('%s is %s', (path, access) => expect(classifyPath(path)).toBe(access));
});

describe('decide', () => {
  const at = (access: string, user: SessionUser | null, pathname: string, search = '', method = 'GET') =>
    decide({ access: access as never, user, method, pathname, search });

  it('lets anyone see the landing page', () => expect(at('public', null, '/')).toEqual(stay));
  it('sends a signed-out visitor to sign in and remembers where they were going', () =>
    expect(at('private', null, '/account', '?tab=1')).toEqual(go('/signin?next=%2Faccount%3Ftab%3D1')));
  it('drops the query when the interrupted request was a form post', () =>
    expect(at('private', null, '/account', '?_action=account.updateName', 'POST')).toEqual(go('/signin?next=%2Faccount')));
  it('lets a signed-in visitor through', () => expect(at('private', named, '/account')).toEqual(stay));
  it('forwards a signed-in visitor away from sign-in', () => {
    expect(at('signin', named, '/signin', '?next=%2Faccount')).toEqual(go('/account'));
    expect(at('signin', named, '/signin', '?next=%2F%2Fevil.example')).toEqual(go('/'));
  });
  it('shows sign-in to a signed-out visitor', () => expect(at('signin', null, '/signin')).toEqual(stay));
  it('asks a nameless user for a name before anything else', () => {
    expect(at('private', nameless, '/account')).toEqual(go('/welcome?next=%2Faccount'));
    expect(at('public', nameless, '/')).toEqual(go('/welcome?next=%2F'));
    expect(at('signin', nameless, '/signin', '?next=%2Faccount')).toEqual(go('/welcome?next=%2Faccount'));
  });
  it('shows welcome only to a nameless user', () => {
    expect(at('welcome', nameless, '/welcome')).toEqual(stay);
    expect(at('welcome', named, '/welcome', '?next=%2Faccount')).toEqual(go('/account'));
    expect(at('welcome', null, '/welcome')).toEqual(go('/signin'));
  });
});
```

```ts
// tests/e2e/guards.spec.ts
import { test, expect } from '@playwright/test';

const noFollow = { maxRedirects: 0 };

test('a signed-out visitor is redirected from a private page', async ({ request }) => {
  const res = await request.get('/account', noFollow);
  expect(res.status()).toBe(302);
  expect(res.headers().location).toBe('/signin?next=%2Faccount');
});

test('a form post without a session is redirected with 303', async ({ request }) => {
  const res = await request.post('/account?_action=account.updateName', { ...noFollow, form: { name: 'x' }, headers: { origin: 'http://localhost:4329' } });
  expect(res.status()).toBe(303);
  expect(res.headers().location).toBe('/signin?next=%2Faccount');
});

test('a form post from another site is refused', async ({ request }) => {
  const res = await request.post('/account?_action=account.updateName', { ...noFollow, form: { name: 'x' }, headers: { origin: 'https://evil.example' } });
  expect(res.status()).toBe(403);
});

test('only the landing page may be indexed', async ({ request }) => {
  expect((await request.get('/')).headers()['x-robots-tag']).toBeUndefined();
  expect((await request.get('/account', noFollow)).headers()['x-robots-tag']).toBe('noindex');
});

test('the sign-in endpoints answer through the database', async ({ request }) => {
  const res = await request.get('/api/auth/get-session');
  expect(res.status()).toBe(200);
  expect(await res.json()).toBeNull();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/session.test.ts; npx playwright test tests/e2e/guards.spec.ts --project desktop`
Expected: FAIL — `session` module missing; `/account` answers 404 instead of redirecting. (Astro runs middleware for addresses that match no page, so these tests work before `/account` exists — verified.)

- [ ] **Step 3: Write `src/lib/session.ts`**

`safeNext` returns `/` unless the value is a string of at most 512 characters that starts with `/`, whose second character is neither `/` nor `\`, that contains no backslash or control character, and whose path is not `/signin`, `/welcome` or under `/api/`.

`classifyPath`: `asset` for paths under `/_astro/` and for any path whose last segment has a file extension; `auth-api` under `/api/auth/`; `public` for `/`, `/404`, `/500`; `signin` and `welcome` for those two pages; `private` for everything else.

`decide`, first match wins:

1. `asset` or `auth-api` → continue.
2. A user whose trimmed name is empty, anywhere but `welcome` → redirect to `/welcome?next=` plus the encoded destination. The destination is `safeNext` of the `next` parameter on `signin`, and the current path and query everywhere else.
3. `signin`: a user → redirect to `safeNext` of the `next` parameter; no user → continue.
4. `welcome`: no user → `/signin`; a named user → `safeNext` of the `next` parameter; otherwise continue.
5. `public` → continue.
6. `private`: no user → `/signin?next=` plus the encoded path, with the query kept only when `method` is `GET`; a user → continue.

- [ ] **Step 4: Write `src/middleware.ts` and extend `src/env.d.ts`**

For `asset` and `auth-api`, call `next()` straight away. Otherwise load the session with `withRetry(() => getAuth().api.getSession({ headers: request.headers }))`, set `locals.user` (or `null`), and apply `decide`. A redirect uses status 302 for `GET` and 303 for anything else. After `next()`, set `X-Robots-Tag: noindex` on every response whose path is not `/`; redirects get the header too.

If loading the session throws, set `locals.user = null` and `locals.sessionFailed = true`, then rethrow. Astro then renders `500.astro` and runs this middleware a second time for the same request with the same `locals` (verified), so the middleware begins with: if `locals.sessionFailed`, return `next()` at once. Without that, a sleeping database would be waited on twice before the error page appears.

`src/env.d.ts`: add `declare namespace App { interface Locals { user: import('./lib/session').SessionUser | null; sessionFailed?: boolean } }`.

- [ ] **Step 5: Extend `tests/e2e/server.mjs`**

Before importing the server: drop and recreate the database `kabooom_e2e` (admin URL as in `createTestDb`), apply the migrations in `drizzle/`, empty the `.test-mail/` folder, and set `DATABASE_URL`, `BETTER_AUTH_URL=http://localhost:4329`, `BETTER_AUTH_SECRET` (any fixed 32-character string) and `MAIL_CAPTURE_DIR=.test-mail`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project unit tests/unit/session.test.ts && npx playwright test tests/e2e/guards.spec.ts tests/e2e/landing.spec.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src tests
git commit -m "feat: guard routes by session and ask nameless users for a name"
```

---

### Task 9: Sign-in and welcome pages

**Files:**
- Create: `src/pages/signin.astro`, `src/pages/welcome.astro`, `src/scripts/auth.ts`, `src/lib/auth/messages.ts`, `src/lib/account.ts`, `src/actions/index.ts`, `src/components/Field.astro`, `tests/e2e/auth.setup.ts`
- Modify: `src/pages/index.astro`, `src/scripts/main.ts`, `src/styles/pages.css`, `playwright.config.ts`, `tests/e2e/helpers.ts`
- Test: `tests/unit/auth-messages.test.ts`, `tests/unit/account.test.ts`, `tests/e2e/signin.spec.ts`

**Interfaces:**
- Consumes: `getAuth`, `googleEnabled` (Task 7); `safeNext`, `Astro.locals.user` (Task 8); `PlainLayout`, `Logo`, `.btn`, `.field`, `.narrow` (Task 2); `readCaptured` (Task 6).
- Produces from `messages.ts`: `normalizeCode(input: string): string` and `authErrorMessage(error: { code?: string; status?: number; message?: string } | null | undefined, context: 'send' | 'verify'): string`.
- Produces from `account.ts`: `displayNameSchema` — a Zod string, trimmed, 1–50 characters.
- Produces from `src/actions/index.ts`: `server.account.updateName`, a form action taking `name`.
- Produces from `auth.ts`: `initAuthForms(root?: ParentNode): void`, wired to these attributes: `form[data-auth="email-form"]`, `form[data-auth="code-form"]`, `[data-auth="google"]`, `[data-auth="resend"]`, `[data-auth="change-email"]`, `[data-auth="signout"]`, `[data-auth="error"]`, and `data-next` on the page's root form container.
- Produces `Field.astro` with props `label: string`, `name: string`, `type?: string`, `value?: string`, `error?: string`, and any other attribute passed through to the `<input>`.
- Produces in `tests/e2e/helpers.ts`: `uniqueEmail(tag: string): string`; `codeFor(email: string): Promise<string>`; `ageEmailLog(interval: string): Promise<void>`; `resetRateLimits(): Promise<void>` (empties `rate_limit`); `signIn(page: Page, email: string, name?: string): Promise<void>`; `AINA = 'tests/e2e/.auth/aina.json'`.
- `signIn` does the whole sign-in through the page. It calls `resetRateLimits()` first, so the suite never trips the per-network limit. It opens `/signin` only when the page is not already on a `/signin` address, so a `next` in the address bar is kept. It finishes `/welcome` when a name is given.
- Produces a Playwright `setup` project: `tests/e2e/auth.setup.ts` signs in once as `aina@example.com` named `Aina` and saves the session to `AINA`. `desktop` and `phone` depend on it. Later tasks reuse that file with `test.use({ storageState: AINA })` instead of signing in again.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/auth-messages.test.ts
import { describe, it, expect } from 'vitest';
import { normalizeCode, authErrorMessage } from '../../src/lib/auth/messages';

describe('normalizeCode', () => {
  it.each([['482913', '482913'], ['482 913', '482913'], [' 482913\n', '482913'], ['482-913', '482913'], ['4829135', '482913'], ['abc', '']])(
    '%j becomes %j', (input, code) => expect(normalizeCode(input)).toBe(code));
});

describe('authErrorMessage', () => {
  it.each([
    [{ code: 'CODE_THROTTLED', message: 'Too many codes requested. Try again in an hour.' }, 'send', 'Too many codes requested. Try again in an hour.'],
    [{ code: 'CODE_SEND_FAILED' }, 'send', "We couldn't send the code. Try again in a moment."],
    [{ code: 'INVALID_EMAIL' }, 'send', 'Enter a valid email address.'],
    [{ code: 'INVALID_OTP' }, 'verify', "That code isn't right. Use the newest code we sent and try again."],
    [{ code: 'OTP_EXPIRED' }, 'verify', 'That code has expired. Ask for a new one.'],
    [{ code: 'TOO_MANY_ATTEMPTS' }, 'verify', 'Too many tries. Ask for a new code.'],
    [{ status: 429 }, 'send', 'Too many requests. Try again in a few minutes.'],
    [{ status: 500 }, 'send', "We couldn't send the code. Try again in a moment."],
    [{ status: 500 }, 'verify', 'Something went wrong. Try again.'],
    [null, 'verify', 'Something went wrong. Try again.'],
  ] as const)('%j while %s → %s', (error, context, message) => expect(authErrorMessage(error, context)).toBe(message));
});
```

```ts
// tests/unit/account.test.ts
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { z as astroZ } from 'astro/zod';
import { displayNameSchema } from '../../src/lib/account';

const message = (value: string) => displayNameSchema.safeParse(value).error?.issues[0].message;

describe('displayNameSchema', () => {
  it('trims', () => expect(displayNameSchema.parse('  Aina  ')).toBe('Aina'));
  it('accepts 50 characters and emoji', () => {
    expect(displayNameSchema.parse('a'.repeat(50))).toHaveLength(50);
    expect(displayNameSchema.parse('Aina 🎉')).toBe('Aina 🎉');
  });
  it('refuses an empty or all-space name', () => {
    expect(message('')).toBe('Enter a name.');
    expect(message('   ')).toBe('Enter a name.');
  });
  it('refuses 51 characters', () => expect(message('a'.repeat(51))).toBe('Keep it to 50 characters or fewer.'));
});

it('zod and astro/zod are the same library instance', () => expect(astroZ.ZodObject).toBe(z.ZodObject));
```

```ts
// tests/e2e/signin.spec.ts
import { test, expect } from '@playwright/test';
import { codeFor, uniqueEmail, ageEmailLog, resetRateLimits, signIn, expectAccessible } from './helpers';

test.beforeEach(async () => { await resetRateLimits(); });

test('a signed-out visitor is sent to sign in', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL('/signin?next=%2Faccount');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Kabooom' })).toBeVisible();
});

test('signs in with an emailed code, even typed untidily, and picks a name', async ({ page }) => {
  const email = uniqueEmail('new');
  await page.goto('/signin');
  await page.getByLabel('Email').fill(`  ${email.toUpperCase()} `);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`We sent a code to ${email}`)).toBeVisible();

  const code = await codeFor(email);
  await page.getByLabel('6-digit code').fill(`${code.slice(0, 3)} ${code.slice(3)}`);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL('/welcome?next=%2F');
  await expect(page.getByRole('heading', { level: 1, name: 'What should we call you?' })).toBeVisible();
  await page.getByLabel('Display name').fill('Nadia');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Your events' })).toBeVisible();
  await expect(page.getByText('No events yet.')).toBeVisible();
});

test('a returning user skips the name step and lands where they were going', async ({ page, context }) => {
  const email = uniqueEmail('back');
  await signIn(page, email, 'Farid');
  await context.clearCookies();
  await ageEmailLog('2 minutes');
  await page.goto('/account');
  await signIn(page, email);
  await expect(page).toHaveURL('/account');
});

test('a wrong code is explained and the right one still works', async ({ page }) => {
  const email = uniqueEmail('wrong');
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const code = await codeFor(email);
  await page.getByLabel('6-digit code').fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText("That code isn't right. Use the newest code we sent and try again.");
  await page.getByLabel('6-digit code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/welcome/);
});

test('the code step offers a new code after a minute and a way back', async ({ page }) => {
  const email = uniqueEmail('step');
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const resend = page.locator('[data-auth="resend"]');
  await expect(resend).toBeDisabled();
  await expect(resend).toContainText('Send a new code in');
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
});

test('an invalid email is explained', async ({ page }) => {
  await page.goto('/signin');
  await page.getByLabel('Email').evaluate((el: HTMLInputElement) => { el.type = 'text'; });
  await page.getByLabel('Email').fill('not-an-email');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.');
});

test('Google sign-in is hidden until it is configured, and a failed attempt is explained', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.locator('[data-auth="google"]')).toHaveCount(0);
  await page.goto('/signin?error=google');
  await expect(page.getByRole('alert')).toHaveText("Google sign-in didn't finish. Try again.");
});

test('a name of only spaces is refused', async ({ page }) => {
  await signIn(page, uniqueEmail('blank'));
  await page.getByLabel('Display name').fill('   ');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page).toHaveURL(/\/welcome/);
});

test('sign-in and welcome pass the accessibility scan', async ({ page }) => {
  await page.goto('/signin');
  await expectAccessible(page);
  const email = uniqueEmail('a11y');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await expectAccessible(page);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/auth-messages.test.ts tests/unit/account.test.ts; npx playwright test tests/e2e/signin.spec.ts --project desktop`
Expected: FAIL — the modules and pages do not exist.

- [ ] **Step 3: Write `messages.ts` and `account.ts`**

`normalizeCode` keeps digits only and returns the first six. `authErrorMessage` returns the strings in the test table: a known `code` wins (for `CODE_THROTTLED`, the server's `message` when present, otherwise `Please wait a minute before asking for another code.`), then status 429, then the context's fallback.

`displayNameSchema`: `z.string().trim().min(1, 'Enter a name.').max(50, 'Keep it to 50 characters or fewer.')`, with `z` from `zod`.

- [ ] **Step 4: Write `src/actions/index.ts`**

`server.account.updateName`: `defineAction({ accept: 'form', input: z.object({ name: displayNameSchema }), handler })`. The handler throws `new ActionError({ code: 'UNAUTHORIZED' })` without `context.locals.user`; otherwise it calls `getAuth().api.updateUser({ body: { name }, headers: context.request.headers })` and returns `{ name }`.

- [ ] **Step 5: Write `Field.astro` and `src/pages/signin.astro`**

`signin.astro`, in `PlainLayout` with title `Sign in`, inside `<div class="narrow" data-next={safeNext(next)}>`:

- `Logo`, then `<h1>Sign in to Kabooom</h1>`.
- `<p role="alert" data-auth="error">` — empty, or `Google sign-in didn't finish. Try again.` when the query has `error=google`.
- When `googleEnabled()`: `<button type="button" data-auth="google">` reading `Continue with Google`, styled to Google's sign-in rules — white background, 1px `#747775` border, `#1F1F1F` text, 40px tall, this mark at 18px on the left:

```html
<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
</svg>
```

- `<form data-auth="email-form">`: a `Field` labelled `Email` (`type="email"`, `autocomplete="email"`, `required`) and a `Send code` button.
- `<form data-auth="code-form" hidden>`: the line `We sent a code to <email>`; a `Field` labelled `6-digit code` (`inputmode="numeric"`, `autocomplete="one-time-code"`, no `maxlength`, so a code pasted with a space is not cut short); a `Sign in` button; `<button type="button" data-auth="resend" disabled>`; `<button type="button" data-auth="change-email">Use a different email</button>`.
- `<noscript>Signing in needs JavaScript. Please turn it on and reload.</noscript>`

- [ ] **Step 6: Write `src/scripts/auth.ts` and call it from `main.ts`**

One client: `createAuthClient({ plugins: [emailOTPClient()] })` from `better-auth/client` and `better-auth/client/plugins`.

| Trigger | Does |
|---|---|
| Email form submits | Trims and lower-cases the address; `authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' })`. On success, shows the code form with the address and starts a 60-second countdown on the resend button (`Send a new code in 42s`, then enabled as `Send a new code`). On error, `authErrorMessage(error, 'send')` |
| Code form submits | `authClient.signIn.emailOtp({ email, otp: normalizeCode(value) })`. On success, `location.assign(next)`. On error, `authErrorMessage(error, 'verify')` |
| Resend | Sends again for the same address and restarts the countdown |
| Change email | Shows the email form again with the address still filled in |
| Google | `authClient.signIn.social({ provider: 'google', callbackURL: next, errorCallbackURL: '/signin?error=google' })` |
| Sign out | `authClient.signOut()`, then `location.assign('/')` |

The button that started a request is disabled until it finishes. Each new request clears the error line. `main.ts` calls `initAuthForms()` on `astro:page-load`.

- [ ] **Step 7: Write `src/pages/welcome.astro` and the signed-in home**

`welcome.astro`, in `PlainLayout` with title `Welcome`: read `Astro.getActionResult(actions.account.updateName)`. On success, `return Astro.redirect(safeNext(Astro.url.searchParams.get('next')))`. Otherwise render `<h1>What should we call you?</h1>` and a `POST` form holding a `Field` labelled `Display name` (`maxlength="50"`, `autocomplete="name"`, the first field error from `isInputError(result?.error) ? result.error.fields.name` shown) and a `Continue` button.

The form's `action` is `` `${actions.account.updateName.queryString}&next=${encodeURIComponent(next)}` ``. An action's address is only a query string (`?_action=account.updateName`), and a query-only address replaces the page's whole query when the form posts — so without this the `next` value would be lost on submit.

`index.astro`: when `Astro.locals.user` is set, render `<h1>Your events</h1>` and `<p class="empty">No events yet.</p>` in `PlainLayout` instead of the landing page. Task 10 moves this into the app shell.

- [ ] **Step 8: Write the browser-test helpers and the `setup` project**

Extend `tests/e2e/helpers.ts` with the functions listed under Produces. `codeFor` reads `.test-mail/` with `readCaptured` and takes the six digits from the newest subject for that address, polling for up to five seconds. `ageEmailLog` and `resetRateLimits` run SQL on `kabooom_e2e` with `pg`.

`playwright.config.ts`: add a `setup` project matching `auth.setup.ts`, and `dependencies: ['setup']` on `desktop` and `phone`.

- [ ] **Step 9: Run the tests to verify they pass**

Run: `npx vitest run --project unit && npx playwright test tests/e2e/signin.spec.ts tests/e2e/guards.spec.ts`
Expected: PASS in both viewports.

- [ ] **Step 10: Commit**

```bash
git add src tests playwright.config.ts
git commit -m "feat: add sign-in and welcome pages"
```

---

### Task 10: Navigation rail and the signed-in shell

**Files:**
- Create: `src/lib/nav.ts`, `src/components/Rail.astro`, `src/scripts/rail.ts`, `src/layouts/AppLayout.astro`
- Modify: `src/pages/index.astro`, `src/scripts/main.ts`, `src/styles/global.css`
- Test: `tests/unit/nav.test.ts`, `tests/unit/rail.test.ts`, `tests/components/rail.test.ts`, `tests/e2e/shell.spec.ts`

**Interfaces:**
- Consumes: `Icon`, `IconName` (Task 4); `playIcon`, `stopIcon` (Task 4); `createSpring` (Task 3); `BaseHead` (Task 2); `AINA` (Task 9).
- Produces from `nav.ts`: `type Section = 'events' | 'account'`; `NAV_ITEMS: readonly { key: Section; href: string; label: string; icon: IconName }[]`; `sectionForPath(pathname: string): Section | null`.
- Produces from `rail.ts`: `initRail(nav: HTMLElement, env: { canHover: boolean; reduce: boolean }): { setCurrent(section: Section | null): void }`.
- Produces `AppLayout.astro` (props `title?`, `description?`): `<body>` holds `<Rail>` and `<main class="page">`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/nav.test.ts
import { describe, it, expect } from 'vitest';
import { NAV_ITEMS, sectionForPath } from '../../src/lib/nav';

describe('navigation', () => {
  it('has Events and Account, in that order', () =>
    expect(NAV_ITEMS).toEqual([
      { key: 'events', href: '/', label: 'Events', icon: 'calendar' },
      { key: 'account', href: '/account', label: 'Account', icon: 'person' },
    ]));
  it.each([['/', 'events'], ['/account', 'account'], ['/account/', 'account'], ['/signin', null], ['/nope', null]])(
    '%s belongs to %s', (path, section) => expect(sectionForPath(path)).toBe(section));
});
```

`tests/unit/rail.test.ts`: copy the reference's `tests/unit/rail.test.ts` and adapt it to two sections 52px apart:

| In the reference | Here |
|---|---|
| `sections = ['home', 'about', 'projects', 'events', 'contact']` | `sections = ['events', 'account']`, with `events` as the page marked current and its `href` `/` |
| `setCurrent('projects')` expecting `translate(0px, 104px)` | `setCurrent('account')` expecting `translate(0px, 52px)` |
| `setCurrent('events')` expecting `translate(0px, 156px)` (reduced motion) | `setCurrent('account')` expecting `translate(0px, 52px)` |
| `rail.setCurrent('about')` after hiding | `rail.setCurrent('account')` |
| Hovering `events` while `projects` is current | Hovering `events` while `account` is current; the indicator stays at `translate(0px, 52px)` |
| `history.pushState({}, '', '/events/42kl-hackathon')` → `['events']` | `history.pushState({}, '', '/account')` → `['account']` |
| `astro:before-preparation` to `/projects/minishell` → `['projects']`, `104px` | to `/account` → `['account']`, `52px` |
| Pointer leaves mid-navigation to `/events` → `156px` | Hover `events`, navigate to `/account`, pointer leaves → `52px` |
| Icon tests use `linkFor('about')` with a circle and a path | `linkFor('account')` with `<svg viewBox="0 0 24 24" data-icon="person">` holding a circle and a path |

Keep every test name and every other assertion as they are.

```ts
// tests/components/rail.test.ts
import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Rail from '../../src/components/Rail.astro';

describe('Rail', () => {
  it('lists Events and Account with the current one marked', async () => {
    const html = await render(Rail, { current: 'events' });
    expect(html).toMatch(/<nav[^>]+aria-label="Main"/);
    expect(html).toMatch(/<a[^>]+href="\/"[^>]+data-nav="events"[^>]+aria-label="Events"[^>]+aria-current="page"/);
    expect(html).toMatch(/<a[^>]+href="\/account"[^>]+data-nav="account"[^>]+aria-label="Account"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html.match(/data-icon="/g)).toHaveLength(2);
    expect(html).toContain('--i: 0');
  });
  it('hides the indicator on a page outside the nav', async () => {
    expect(await render(Rail, { current: null })).toMatch(/class="indicator"[^>]+data-hidden/);
  });
  it('has no theme button', async () => expect(await render(Rail, { current: 'events' })).not.toContain('theme-btn'));
});
```

```ts
// tests/e2e/shell.spec.ts
import { test, expect } from '@playwright/test';
import { AINA, expectAccessible } from './helpers';

test.describe('signed out', () => {
  test('there is no nav', async ({ page }) => {
    for (const path of ['/', '/signin']) {
      await page.goto(path);
      await expect(page.locator('.rail')).toHaveCount(0);
    }
  });
});

test.describe('signed in', () => {
  test.use({ storageState: AINA });
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  test('Your events is shown with Events marked current', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Your events' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page');
  });

  test('the nav is a rail on the left on wide screens and a pill at the bottom on phones', async ({ page, isMobile }) => {
    const box = (await page.locator('.rail nav').boundingBox())!;
    const { width, height } = page.viewportSize()!;
    if (isMobile) {
      expect(height - (box.y + box.height)).toBeLessThan(60);
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(40);
      expect(box.width).toBeGreaterThan(box.height);
    } else {
      expect(box.x).toBeLessThan(120);
      expect(box.height).toBeGreaterThan(box.width);
    }
  });

  test('the bottom pill never covers the end of the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phones only');
    const padding = await page.locator('main.page').evaluate(el => parseFloat(getComputedStyle(el).paddingBottom));
    const pill = (await page.locator('.rail nav').boundingBox())!;
    expect(padding).toBeGreaterThanOrEqual(pill.height + 28);
  });

  test('every nav item is at least 44px to tap', async ({ page }) => {
    for (const link of await page.locator('.rail nav a').all()) {
      const box = (await link.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/nav.test.ts tests/unit/rail.test.ts; npx vitest run --project components tests/components/rail.test.ts; npx playwright test tests/e2e/shell.spec.ts`
Expected: FAIL — `nav`, `rail` and `Rail.astro` do not exist; the home page has no `.rail`.

- [ ] **Step 3: Write `src/lib/nav.ts`**

`sectionForPath`: `/` → `events`; `/account` and anything beneath it → `account`; otherwise `null`.

- [ ] **Step 4: Write `src/scripts/rail.ts`**

Copy the reference's `rail.ts`. Import `playIcon` and `stopIcon` from `./icon-motion` instead of `./rail-icons`. Nothing else changes.

- [ ] **Step 5: Write `src/components/Rail.astro`**

Copy the reference's `Rail.astro`, then:

- Build the items from `NAV_ITEMS`.
- Remove the `.theme-wrap` block from the markup and every `.theme-*`, `.sun-rays`, `.main-circle` and `.moon-cradle` rule from the styles.
- Remove the `a[data-nav="contact"]` rule.
- In the `max-width: 1149px` block, pin the pill to the bottom instead of the top: `.rail { left: 50%; top: auto; bottom: max(14px, env(safe-area-inset-bottom)); translate: -50% 0; flex-direction: row; }`, and place labels above the pill (`top: -2.1rem; bottom: auto;`).

- [ ] **Step 6: Write `AppLayout.astro`, move the signed-in home into it, and start the rail**

`AppLayout`: `BaseHead`, then `<Rail current={sectionForPath(Astro.url.pathname)} />`, `<main class="page"><slot /></main>` and the `main.ts` script.

`global.css`: add the `.page` rules.

```css
.page { max-width: 1376px; margin: 0 auto; padding: 120px 48px 120px calc(3vw + 120px); }
@media (max-width: 1149px) {
  .page { padding: 32px 24px calc(60px + 28px + 14px + env(safe-area-inset-bottom)); }
}
```

`index.astro`: the signed-in branch renders in `AppLayout` with title `Your events`. The signed-out branch stays in `PlainLayout`.

`main.ts`: once, at load, find `.rail nav` and call `initRail(nav, env)` with `canHover` from `(hover: hover)` and `reduce` from `(prefers-reduced-motion: reduce)`. Because the rail is absent on signed-out pages, also try on each `astro:page-load` until it has been set up once.

- [ ] **Step 7: Run the tests to verify they pass**

Run: `npx vitest run --project unit --project components && npx playwright test tests/e2e/shell.spec.ts tests/e2e/signin.spec.ts`
Expected: PASS in both viewports.

- [ ] **Step 8: Commit**

```bash
git add src tests
git commit -m "feat: add nav rail with a bottom pill on phones and the signed-in shell"
```

---

### Task 11: Account page

**Files:**
- Create: `src/pages/account.astro`
- Test: `tests/e2e/account.spec.ts`

**Interfaces:**
- Consumes: `AppLayout` (Task 10); `server.account.updateName`, `Field`, `initAuthForms`' `[data-auth="signout"]` (Task 9); `AINA`, `signIn`, `uniqueEmail`, `expectAccessible` (Tasks 2 and 9).
- Produces: the `/account` page.

- [ ] **Step 1: Write the failing test**

```ts
// tests/e2e/account.spec.ts
import { test, expect } from '@playwright/test';
import { AINA, signIn, uniqueEmail, expectAccessible } from './helpers';

test.describe('account page', () => {
  test.use({ storageState: AINA });
  test.beforeEach(async ({ page }) => { await page.goto('/account'); });

  test('shows who is signed in', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    await expect(page.getByText('aina@example.com')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  });

  test('saves a new display name', async ({ page }) => {
    await page.getByLabel('Display name').fill('Aina R');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await page.reload();
    await expect(page.getByLabel('Display name')).toHaveValue('Aina R');
    await page.getByLabel('Display name').fill('Aina');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
  });

  test('refuses an empty name and keeps the old one', async ({ page }) => {
    await page.getByLabel('Display name').fill('   ');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter a name.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Display name')).toHaveValue('Aina');
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });
});

test('a name with markup is shown as plain text', async ({ page }) => {
  await signIn(page, uniqueEmail('markup'), '<b>Zed</b>');
  await page.goto('/account');
  await expect(page.getByText('Signed in as <b>Zed</b>')).toBeVisible();
  await expect(page.locator('main b')).toHaveCount(0);
});

test('a form sent after the session ended leads to sign-in and back', async ({ page, context }) => {
  await signIn(page, uniqueEmail('expired'), 'Sam');
  await page.goto('/account');
  await context.clearCookies();
  await page.getByLabel('Display name').fill('Sam B');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL('/signin?next=%2Faccount');
});

test('signing out returns to the landing page and locks the account page', async ({ page }) => {
  await signIn(page, uniqueEmail('out'), 'Sam');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.goto('/account');
  await expect(page).toHaveURL('/signin?next=%2Faccount');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx playwright test tests/e2e/account.spec.ts --project desktop`
Expected: FAIL — `/account` answers 404.

- [ ] **Step 3: Write `src/pages/account.astro`**

In `AppLayout` with title `Account`. Read `Astro.getActionResult(actions.account.updateName)`; on success `return Astro.redirect('/account?saved=1')`. Render, in a `.narrow` column:

- `<h1>Account</h1>`
- `<p>Signed in as {user.name} · {user.email}</p>`
- `<p role="status">Saved.</p>` when the query has `saved=1`
- A `POST` form with `action={actions.account.updateName}`: a `Field` labelled `Display name` (`maxlength="50"`, `autocomplete="name"`), holding the submitted value after an error and the saved name otherwise, with the field error shown; and a `Save` button
- `<button type="button" class="btn secondary" data-auth="signout">Sign out</button>`

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx playwright test tests/e2e/account.spec.ts tests/e2e/shell.spec.ts`
Expected: PASS in both viewports.

- [ ] **Step 5: Commit**

```bash
git add src/pages/account.astro tests/e2e/account.spec.ts
git commit -m "feat: add account page with display name and sign out"
```

---

### Task 12: Page transitions

**Files:**
- Copy: `src/scripts/swap.ts`, `src/scripts/morph.ts`, `tests/unit/swap.test.ts`, `tests/unit/morph.test.ts`
- Modify: `src/scripts/main.ts`
- Test: the two copied unit tests, `tests/e2e/transitions.spec.ts`

**Interfaces:**
- Consumes: `initRail` (Task 10), `initLift` (Task 3), `initAuthForms` (Task 9), `transitions.css` (Task 3).
- Produces: `initContentSwap(fns)`, `makeContentSwap(newDocument, fns)` from `swap.ts` and `initMorph(env)`, `fadeIn(el)` and the morph helpers from `morph.ts`, exactly as in the reference.
- Produces the markup contract the events plan uses: `data-morph-key="K"` on a link that grows into a page, `data-morph-dest="K"` on what it grows into, `data-morph-title` on the title that travels with it.

- [ ] **Step 1: Copy the two unit tests and write the failing browser test**

```ts
// tests/e2e/transitions.spec.ts
import { test, expect, type Page } from '@playwright/test';
import { AINA, signIn, uniqueEmail } from './helpers';

type Tagged = { kabooomTag?: number };
const tag = (selector: string) => { (document.querySelector(selector) as unknown as Tagged).kabooomTag = 1; };
const tagged = (selector: string) => (document.querySelector(selector) as unknown as Tagged).kabooomTag === 1;
const account = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Account' });

test.describe('between signed-in pages', () => {
  test.use({ storageState: AINA });

  test('only the content is replaced; the page body and the nav stay put', async ({ page }) => {
    await page.goto('/');
    for (const selector of ['body', '.rail', 'main']) await page.evaluate(tag, selector);
    await account(page).click();
    await expect(page).toHaveURL('/account');
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    expect(await page.evaluate(tagged, 'body')).toBe(true);
    expect(await page.evaluate(tagged, '.rail')).toBe(true);
    expect(await page.evaluate(tagged, 'main')).toBe(false);
    await expect(account(page)).toHaveAttribute('aria-current', 'page');
  });

  test('the nav highlight travels to the new item', async ({ page }) => {
    await page.goto('/');
    const indicator = page.locator('.rail .indicator');
    const before = await indicator.evaluate(el => el.getBoundingClientRect().toJSON());
    await account(page).click();
    await expect.poll(async () => {
      const now = await indicator.evaluate(el => el.getBoundingClientRect().toJSON());
      return Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
    }).toBeGreaterThan(40);
  });

  test('with reduced motion nothing animates and navigation still works', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await account(page).click();
    await expect(page).toHaveURL('/account');
    expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0);
  });
});

// Signs out, so it uses its own account rather than the shared session.
test('leaving the signed-in pages drops the nav', async ({ page }) => {
  await signIn(page, uniqueEmail('swap'), 'Sam');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.rail')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/swap.test.ts tests/unit/morph.test.ts; npx playwright test tests/e2e/transitions.spec.ts --project desktop`
Expected: FAIL — `swap` and `morph` modules are missing, and the first browser test fails on `body`: Astro's own swap replaces the whole `<body>`, where Kabooom's replaces only `<main>`. The other browser tests may already pass; they guard the behaviour once `main.ts` takes over the swap.

- [ ] **Step 3: Copy `swap.ts` and `morph.ts`**

- [ ] **Step 4: Finish `src/scripts/main.ts`**

In this order, once at load: read `env`; set up the rail when present; `initContentSwap(swapFunctions)` with `swapFunctions` from `astro:transitions/client`; then `initMorph(env)` — the morph wraps whatever swap is installed, so the order matters. On every `astro:page-load`: `initLift()`, `initAuthForms()`, and the rail set-up if it has not happened yet.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project unit && npx playwright test tests/e2e/transitions.spec.ts tests/e2e/motion.spec.ts`
Expected: PASS in both viewports.

- [ ] **Step 6: Commit**

```bash
git add src/scripts tests
git commit -m "feat: port content swap and page morph from the personal site"
```

---

### Task 13: Error pages, deployment and README

**Files:**
- Create: `src/components/ErrorPanel.astro`, `src/pages/404.astro`, `src/pages/500.astro`, `vercel.json`, `README.md`
- Modify: `.env.example`
- Test: `tests/components/error-panel.test.ts`, `tests/unit/deploy.test.ts`, `tests/e2e/errors.spec.ts`

**Interfaces:**
- Consumes: `PlainLayout`, `Logo`, `.btn`, `.narrow` (Task 2); `render` (Task 2); `AINA` (Task 9).
- Produces: `ErrorPanel.astro` with props `heading: string`, `text: string`, `href: string`, `label: string`, `reload?: boolean`.
- Produces: the 404 and 500 pages, the Vercel build command, and the owner's setup guide.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/components/error-panel.test.ts
import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import ErrorPanel from '../../src/components/ErrorPanel.astro';

describe('ErrorPanel', () => {
  it('shows a heading, an explanation and one way forward', async () => {
    const html = await render(ErrorPanel, { heading: 'Page not found', text: 'Nothing here.', href: '/', label: 'Back to Kabooom' });
    expect(html).toMatch(/<h1[^>]*>Page not found<\/h1>/);
    expect(html).toContain('Nothing here.');
    expect(html).toMatch(/<a[^>]+href="\/"[^>]*>Back to Kabooom<\/a>/);
    expect(html).not.toContain('data-astro-reload');
  });
  it('can ask for a full reload of the same address', async () => {
    const html = await render(ErrorPanel, { heading: 'Something went wrong', text: 'x', href: '/account?saved=1', label: 'Try again', reload: true });
    expect(html).toMatch(/<a[^>]+href="\/account\?saved=1"[^>]+data-astro-reload[^>]*>Try again<\/a>/);
  });
});
```

```ts
// tests/unit/deploy.test.ts
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const example = readFileSync('.env.example', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const names = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'MAIL_CAPTURE_DIR'];

describe('deployment', () => {
  it('migrates the database before every Vercel build', () =>
    expect(json('vercel.json').buildCommand).toBe('npm run db:migrate && npm run build'));
  it('declares the Node version', () => expect(json('package.json').engines.node).toBe('>=22.23.4'));
  it.each(names)('%s is in .env.example and explained in the README', name => {
    expect(example).toContain(name);
    expect(readme).toContain(name);
  });
  it('the README gives the Google redirect address', () => expect(readme).toContain('/api/auth/callback/google'));
});
```

```ts
// tests/e2e/errors.spec.ts
import { test, expect } from '@playwright/test';
import { AINA, expectAccessible } from './helpers';

test.use({ storageState: AINA });

test('an unknown address shows the 404 page', async ({ page }) => {
  const response = await page.goto('/nope');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Kabooom' }).click();
  await expect(page).toHaveURL('/');
  await expectAccessible(page);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project unit tests/unit/deploy.test.ts; npx vitest run --project components tests/components/error-panel.test.ts; npx playwright test tests/e2e/errors.spec.ts --project desktop`
Expected: FAIL — the component, the pages, `vercel.json` and `README.md` do not exist.

- [ ] **Step 3: Write `ErrorPanel.astro`, `404.astro` and `500.astro`**

`ErrorPanel`: a `.narrow` column with the `Logo`, the heading as `<h1>`, the text, and `<a class="btn" href={href}>` carrying `data-astro-reload` when `reload` is set.

Both pages render one `ErrorPanel` inside `PlainLayout`:

| Page | Heading | Text | Link |
|---|---|---|---|
| `404.astro` | `Page not found` | `That page doesn't exist, or you don't have access to it.` | `/`, labelled `Back to Kabooom` |
| `500.astro` | `Something went wrong` | `Kabooom couldn't load this page. It may just be waking up.` | `Astro.url.pathname + Astro.url.search`, labelled `Try again`, with `reload` |

`500.astro` never prints the `error` prop Astro passes it. Astro keeps the original address in `Astro.url` when it renders this page (verified), so `Try again` repeats the request that failed.

- [ ] **Step 4: Write `vercel.json` and finish `.env.example`**

`vercel.json`: `{ "buildCommand": "npm run db:migrate && npm run build" }`. Every name in the test's `names` list appears in `.env.example` with a one-line comment.

- [ ] **Step 5: Write `README.md`**

Written for the owner, in plain language, with these sections:

1. **What this is** — two sentences, and what Phase 1's foundation does and does not include yet.
2. **Run it on your computer** — Node 22.23.4 or newer; a local Postgres; copy `.env.example` to `.env`; `npm install`; `npm run db:migrate`; `npm run dev`. With `MAIL_CAPTURE_DIR=.mail` set, emails land in the `.mail/` folder instead of being sent, and the sign-in code is the first six digits of the newest file's subject.
3. **Put it online** — the five one-time steps from spec §17.2, each as numbered clicks:
   - Vercel: import the `outing-website` repository.
   - Database: Storage tab → Neon → connect to the project, which adds `DATABASE_URL`.
   - Google: Google Cloud Console → OAuth consent screen → Credentials → OAuth client ID (Web application); authorised JavaScript origin `<site>`; authorised redirect URI `<site>/api/auth/callback/google`; copy the client ID and secret.
   - Email: a Gmail account with 2-Step Verification on → App passwords → create one; `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` the address, `SMTP_PASS` the app password, `MAIL_FROM=Kabooom <the address>`.
   - Environment variables: a table of every name, what it is and where its value comes from. `BETTER_AUTH_SECRET` is generated with `openssl rand -base64 32`. `MAIL_CAPTURE_DIR` must not be set on Vercel.
4. **After the first deploy, check by hand** — a checklist: sign in with an email code; sign out; sign in with Google using the same address and confirm the display name is still there (one account); ask for a second code within a minute and see the wait message.
5. **Tests** — `npm test`, `npm run test:e2e`; that integration and browser tests need the local Postgres (`bash scripts/setup-test-db.sh` in the sandbox; elsewhere any Postgres 16 and `TEST_DATABASE_URL`); that other machines run `npx playwright install chromium` once.
6. **Good to know** — a Gmail account sends roughly 500 emails a day; the Neon free database sleeps when idle and wakes on the next visit; Vercel's free plan is for non-commercial use, so check its terms before Kabooom charges money.

- [ ] **Step 6: Run the whole suite**

Run: `npm run check && npm test && npm run test:e2e`
Expected: `astro check` reports 0 errors; every unit, component and integration test passes; every browser test passes in `desktop` and `phone`.

- [ ] **Step 7: Commit**

```bash
git add src vercel.json README.md .env.example tests
git commit -m "feat: add error pages, Vercel build command and setup guide"
```
