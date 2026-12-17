# Centred-column PC layout (after paulstamatiou.com/about)

## Intent and why
The owner wants the PC layout of the signed-in pages to feel like https://paulstamatiou.com/about. Measured at 1440px wide: a small floating icon nav at the far left (white disc on the current page, theme toggle beneath), and everything else in one centred column about 576px wide, with a large title and a lighter subtitle top-left of the column.

The icon nav already exists. What differs is where the content sits: left-aligned beside the nav and up to 760px wide, with Home split into two columns at 1150px and up.

## Goals
- On PC (>= 1150px), signed-in page content is a single column centred in the viewport.
- Column width about 640px for Home, Events and Event; about 760px for the bill page and Help/doc pages (a bill table needs room).
- Home stacks to one column: upcoming events, then bills, then invitations.
- Footer is centred under the column.

## Non-goals
- No change to the left icon nav or the theme button (position, icons, motion).
- No change to the phone/tablet layout (< 1150px), colours, fonts or copy.
- No new reference-site features (photo hero, animated image filter).

## Anti-goals
- Content must never slide under the fixed nav, at 1150px or at any wider width.
- Nothing may overflow or get cramped in the narrower column (forms, bill table, sticky next-step bar).

## Approaches considered
1. **Centre the existing `.page` container and narrow per-page max-widths** (chosen): smallest change, keeps every page's own structure, one new rule decides the centring.
2. Rebuild pages on a shared CSS grid with a nav track and a content track: cleaner in theory, much bigger, touches every page.
3. Per-page margins: scattered and easy to get out of step.

## Decisions (from the conversation)
- Centred single column as above; widths 640 / 760 are the proposer's calls, approved with the design.
- Home becomes one column on PC.

## Left to the builder
- Exact way to centre against the fixed nav at 1150px: the column is centred in the viewport, and the viewport must be wide enough that the nav's right edge stays clear of the column's left edge (raise the breakpoint or keep a left-padding floor if not).
- Pages without the nav (landing, sign-in) are unchanged.
- Verify in a browser at 1150, 1280, 1440 and 1920 wide, light and dark, and run existing tests.
