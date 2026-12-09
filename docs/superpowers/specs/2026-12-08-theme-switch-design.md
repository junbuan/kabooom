# Light and dark switch

A short design, written after the work, for a small change. The owner asked for it directly: take the light and dark button from their personal site (jjunhhong.vercel.app) and put it on Kaboom, so it switches the site between dark and light. The choices below that the owner did not make are marked **my call**.

## Intent

Kaboom's dark palette (review #18) followed the device only, and the earlier spec said it "has no switch" (`2026-12-08-kaboom-review-fixes-design.md` §2.7). The owner wants the same sun-and-moon button their personal site has, so that someone can choose, whatever their device is set to.

## What it does

- The button is the personal site's: a sun that grows into a moon while its rays spin away, `aria-pressed` for the state, its name ("Light mode" / "Dark mode") sliding out beside it on a wide screen.
- Until someone presses it the device decides, as before. Pressing it switches every page, remembers the choice in the browser (`localStorage`, key `theme`), and from then on the choice beats the device. Following the device while there is no choice also applies to a device that changes setting (sunset).
- The page is in its theme before it is first painted, so nobody sees the wrong colours first: an inline script in `BaseHead.astro` sets `data-theme` on `<html>`, and `src/scripts/theme.ts` takes over after load.
- The browser's own bar takes the chosen theme's colour, not the device's. Scrollbars and form controls are drawn in the chosen theme too (`color-scheme` per theme).
- The choice goes with the person across client-side page changes (Astro's `ClientRouter` would otherwise reset `<html>` to the server's, which knows no theme) and into the "You're offline" page.

## Goals, non-goals, anti-goals

- **Goal:** the button works the same on every page, at 320 to 1920 px, with the keyboard, in both themes, and passes the accessibility scan.
- **Non-goal:** a third "follow the device" setting in the button. The device decides only until the first press, as on the personal site. Clearing the site's data goes back to it.
- **Non-goal:** emails (they stay light), and the payment QR (it keeps its white box).
- **Anti-goal:** importing the personal site's colours. Its dark theme is neutral grey; Kaboom's is the warm olive palette pinned and contrast-tested in `tokens.test.ts`. Only the button and the way it switches came over.

## Approaches

1. **Where the button goes on a phone.** (a) A fifth item inside the nav pill: the pill would be 5 × 64 + 10 = 330 px, wider than a 320 px screen, so every item would have to shrink and the nav would crowd. (b) A separate floating button somewhere else: it can cover page content. (c) **Chosen, my call:** a second frosted pill beside the nav pill, level with it and centred as a pair. Two pills fit at 320 px only if the items give a little, so they go from 72 px wide to 66 px under 380 px and 56 px under 350 px (still wider than 44 px, and the names still fit in the widest system font). The names are sized in `rem`, so someone who has turned their text up would push them out of items this narrow: at 130% text on a 320 px screen "Activity" leaves its item and meets "Account". **My call:** a name stops growing at a fifth of its item's width (`font-size: min(0.6875rem, calc(var(--item-w) * 0.2))` in `Rail.astro`), which is 11.2 px in the 56 px item, 13.2 px in the 66 px one and 14.4 px in the 72 px one. At the normal text size nothing changes (11 px), a phone with room still follows the text setting up to that size, and at 130% the names stay inside their items and at least 4 px apart in the widest system font. The cost is on the narrowest screens, where the names hardly grow at all: the pair of pills has no room left. The cap only sees text that is enlarged through `rem` (the root font size); a browser that multiplies every font size, or zooms the page, is not held by it. On a wide screen it sits under the nav, as on the personal site.
2. **Pages without the nav** (landing, sign-in, welcome, errors). **My call:** the same button floats in the top-right corner, in a small frosted pill. The saved choice applies on these pages whether or not the button is shown, because the pre-paint script is in `BaseHead`, which every layout uses.
3. **How the CSS knows the theme.** The dark tokens move from `@media (prefers-color-scheme: dark)` to `:root[data-theme="dark"]`. **My call:** they are also kept in a media query, `:root:not([data-theme])`, for a visitor whose browser runs no script, who would otherwise lose the dark they had before. A test holds the two blocks word for word the same. The cost is the palette written twice.

## Constraints and the places it could break silently

- No Content-Security-Policy is set, so an inline script needs no hash. It must be `is:inline`; a bundled script is deferred and would flash.
- `swapRootAttributes` and `swapHeadElements` run on every client-side page change. The theme is written into the incoming document first (`astro:before-swap`), its browser-bar tags included, which also makes them equal to the ones in place so Astro keeps them.
- A page that brings its own button (the signed-out ones) is brought in line after the swap (`astro:after-swap`).
- The service worker keeps `offline.html` under a fixed name, so the name is bumped to `kaboom-offline-2` or existing installs would keep the old page.
- Nothing is saved on the server and nothing is read from it: the choice is per browser.

## Tests

`tests/unit/theme.test.ts` (the choice, the device, the swap), `tests/components/theme-toggle.test.ts` (the button, and the pre-paint script run against the same inputs as `resolveTheme`), `tests/unit/tokens.test.ts` and `pwa.test.ts` (the two token blocks, `color-scheme`, the offline page), and `tests/e2e/theme.spec.ts` (persistence across reloads and page changes, the device against the choice, the keyboard, the layout at seven widths with the widest font, and the names at 130% text on either side of each step in the item width).
