# Desktop layout prototype (throwaway)

**Status:** a prototype that answers one question, *"how should Kaboom's desktop pages spread across the screen?"* It changes nothing in `src/`. When a direction is chosen, the real change is written properly (a design, then a plan), and this folder is removed from the branch that ships.

**What it is.** `layout-lab.css` and `layout-lab.js` are laid over the real, server-rendered pages at run time. The script groups each page's existing sections into columns; the CSS lays the columns out. Set `<html data-lab="A|B|C">` before injecting.

| | Direction | Desktop (1150px and up) |
|---|---|---|
| A | Main + side | Two columns, about 7 : 5, a hairline between them. Each page is cut into two runs of sections where the columns come out closest in height. |
| B | Pinned + list | The page's object (the event's ticket, the bill's slip) is pinned on the left; the rest scrolls on the right (5 : 7). |
| C | Even lanes | From 1440px, three equal columns (organiser pages and the payer's bill); two columns below that, and for friends. |

**One rule for all three.** Every column is a contiguous run of the page's existing DOM order, so the phone order, the reading order and the focus order never change. Below 1150px the wrappers are `display: contents`; with them on, phone screenshots (390px) of the event, bill, home and events pages are pixel-identical to the unmodified pages.

**Home** is the same in all three: its two columns stay, and Invitations moves under the bills (the second grid row takes the spare height, `grid-template-rows: auto 1fr`).

## Click through it, with no app and no database

`site/` is a clickable copy of eight real pages (Home, Events, the event as organiser, as a friend, brand new and at its busiest, and the bill as the person who paid and as a friend), each in four versions: today (`before`) and the three directions (`a`, `b`, `c`). The pages are the HTML the server sent, with the demo data from the seeding scripts. The layout script runs live in them, so each page is laid out for the window it is really in, and resizing across 1150 or 1440px re-lays it out.

From a checkout of this branch, with Node and nothing else:

```bash
node docs/mockups/2026-12-15-desktop-layout/tools/serve-site.mjs
```

| Address | Opens on |
|---|---|
| http://localhost:4330 | today (before) |
| http://localhost:4331 | A, main + side |
| http://localhost:4332 | B, pinned + list |
| http://localhost:4333 | C, even lanes |

Every port serves the whole site; the port only chooses where `/` starts. A small bar at the bottom right switches style and page, and the left and right arrow keys cycle the style. `/index.html` on any port is a preview shell with the same controls plus a window width (390, 1150, 1280, 1440, 1920) that it scales to fit its panel, so a narrow side panel still shows the desktop layout; its address takes a plain `#a-event` or `#c-bill-friend`.

What works: the layout at the window width you have, moving between the eight pages, and opening folds (Post an update, Vote on the date, Remove). What does not: anything that saves or sends (it says so), copy and share buttons, and the light and dark button. Every other link says it is not part of the preview.

`site/` is generated: do not edit it by hand. Rebuild it from a fresh seed with `tools/snapshot.mjs` (needs the app running on :4329 against the seeded database, started with `node dist/server/entry.mjs` and the same settings as `tests/e2e/server.mjs`, not through that script, which would wipe the seed) and then `tools/build-site.mjs`; both read and write under `LAB_OUT` and `site/`.

## What the checks found (1440px wide, the app's real pages and data)

| Page | Before | A | B | C |
|---|---|---|---|---|
| Event, organiser | 2,984 px | 1,875 | 2,345 (pinned left) | 1,508 |
| Bill, the person who paid | 2,634 px | 1,806 | 2,231 (pinned left) | 1,573 |
| Events list | 1,643 px | 1,185 | 1,297 | 1,133 |
| Home | 1,713 px | 1,376 | 1,376 | 1,376 |

How even the columns come out, measured after layout (px: each column's first child's top to its last child's bottom; the percentage is shortest ÷ tallest):

| Page state | A | C |
|---|---|---|
| Event, organiser (3 bills, 9 people) | 1,287 / 1,144 (89%) | 742 / 920 / 756 (81%) |
| Event, a friend | 558 / 674 (83%) | same, two lanes |
| Event, new, organiser alone | 894 / 617 (69%) | same, two lanes |
| Event, busiest (date vote, updates, plan) | 1,674 / 1,906 (88%) | 1,212 / 1,445 / 1,052 (73%) |
| Bill, the person who paid | 807 / 1,088 (74%) | 854 / 614 / 473 (55%) |
| Bill, a friend | 518 / 334 (64%) | 751 / 334 (44%) |

B is not meant to be even in height: its left column is pinned and stays on screen while the right one scrolls.

No sideways overflow where I looked: 1440 on every page and state above, 1150, 1280 and 1920 on the event, bill and friend pages, and 390 on six pages.

**The lesson:** a fixed cut cannot balance every state (the date-vote section alone is 965px tall; a friend's page has no tools at all). The columns are cut by an estimate of each section's height, computed from the page's own data (people, bills, updates, date options), choosing the cut that makes the tallest column shortest. In the prototype the heights are measured in today's single column (printed as `cuts`); narrower columns wrap more, so the rendered heights differ a little from those estimates, as the table shows. The real thing would estimate on the server, as a small pure function with a unit test.

## Things the real implementation has to handle

Found while building this, so they are not a surprise later:

- Wrapper elements break selectors that name a direct child: `.event-page > .back-link` (its negative margin) and `.event-section[aria-labelledby="answer-heading"] + .vote-start` (a sibling rule: the answer and the vote offer under it must land in the same column). The lab repeats the first one for `.lab-pin`.
- A `display: contents` element still draws its `::before` and `::after`. The slip's torn edge (`.slip::after`) would show on phones; apply the paper look only from 1150px.
- `.next-step` (the sticky bar on a bill) and `.bill-page`, `.event-page`, `.event-list`, `.events-head` all carry width caps (640, 760, 44rem) that have to come off at desktop widths. The page cap of 1376px stays: `tests/e2e/layout.spec.ts` pins how far the nav is from the title.
- Print styles and the header's morph target (`data-morph-dest`) need a look once the header moves.
- Prose is capped at 68 characters a line (the guidelines say 40 to 80), however wide its column is.
- Pointer targets stay 44px. The research found no source that wants smaller controls on desktop; the advice is to show more through more panes, not smaller targets.

## Run it again

You need Postgres 16 and a built app, as in the README's "Tests" section.

```bash
bash scripts/setup-test-db.sh && npm run build
```

```bash
node tests/e2e/server.mjs
```

That server drops and recreates its database each time it starts, so seed after starting it. In another terminal:

```bash
export LAB_OUT=./lab-out
node docs/mockups/2026-12-15-desktop-layout/tools/seed.mjs
node docs/mockups/2026-12-15-desktop-layout/tools/seed-states.mjs
node docs/mockups/2026-12-15-desktop-layout/tools/shoot-lab.mjs --v A,B,C --pages event,bill,events,home --w 1440 --scale 2 --before
```

Screenshots land in `lab-out/shots`. `--viewport --scroll 1000` captures what a pinned layout looks like part-way down; `--w 1150,1280,1920` sweeps widths; `--pages friend,alone,busiest,friendbill` are the thin and busy states. `tools/sheet.py` lays A, B and C side by side per page.

The research behind the choices is in `docs/research/2026-12-15-desktop-layout-guidelines.md`.
