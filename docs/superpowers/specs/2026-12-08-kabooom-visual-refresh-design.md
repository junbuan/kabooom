# Kabooom: a visual refresh

**Status:** built. The owner asked for a design pass with no brief. Asked what they wanted, they chose **a whole-app refresh** that **evolves** the current look: keep the poster palette, dark mode and logo; change the type pairing and the layout; add one memorable moment. They answered nothing else, so every decision below is *(my call)*.

**Builds on:** every earlier spec in this folder, for behaviour. None of it changes: no route, form, server action or sum of money, and no word a test reads. This is skin and layout, plus the landing page's demo.

## 1. Intent

Kabooom is for a few friends in Malaysia who plan an outing, split the bill to the sen and settle up. The look before this was the poster's palette on a tidy template: system sans, one rounded tile with one soft shadow repeated for everything. It was calm and correct and could have been any app.

## 2. The idea: slips of paper on a cream table

The page is the table. Only two things are *objects*, because they are the two things the app is about:

- **A ticket is an event.** A date stub on the left, a perforation with a notch cut out of its top and bottom, the title and place on the right. A cancelled event keeps its ticket and says so in a tag.
- **A slip is money.** What you owe, a recap of a past outing, and the landing page's bill are raised paper with a torn lower edge.

Everything else is writing on the table: lists are ruled rows (a hairline, then the whole row as the tap target, a chevron at its end), the four numbers of a bill are one ledger outline, forms are crisp khaki-edged fields on the lighter `--surface`. **People are discs** in the logo's three tones, in turn.

## 3. Decisions

1. **Type.** Bree Serif stays for headings and for the figures that matter (a date, a total, a share). The body is **Atkinson Hyperlegible Next**, self-hosted as a variable font and preloaded with Bree Serif: an app made of amounts and codes should never let 0 and O, or 1, l and I, look alike. Its zero is slashed by design and has no alternate (checked in a browser), so every amount reads with one. Tabular figures exist and are used wherever amounts line up.
2. **One highlight.** Amber (`--accent`) marks the leading date, "happening now" and a spare sen. It is never a text colour; writing on it is `--on-accent`, dark in both appearances.
3. **Shape follows what a thing is.** Paper is squarer (10px) than a control (14px), which is squarer than a pill (tags, the nav's current item). One radius on everything was the old tell.
4. **The memorable moment is the landing page.** The hero is a small bill you can split yourself: tap Aina, Fariq or Mei, tick the dishes they had, and each share, the odd sen and the bar all move. It runs the app's own arithmetic (`mealsFromItems` and `splitByMeal`, `src/lib/landing-split.ts`), so it cannot drift from a real bill, and it is drawn on the server in a settled state, so it is a true bill with scripts off. The tagline steps down the page in the poster's tan, khaki and olive.
5. **Restraint elsewhere.** No entrance animation on sections, no hover motion on every card. The ticket and the buttons keep the existing lift, and the existing morph from a ticket into its event page still works.
6. **No tracked all-caps eyebrows, no numbered 01/02/03, no `→` on links.** Meta lines keep the middle-dot strings the tests read.

## 4. Tokens

Unchanged and still pinned by `tests/unit/tokens.test.ts`: the poster palette (cream `--bg`, `--tile`, `--panel`, ink, the button green `--strong`, brand brown, amber).

New, each with a dark twin and a contrast test (4.5:1 for writing, 3:1 for a disc against the page and a slip in dark):

| Token | Light | Used for |
|---|---|---|
| `--line-strong` | ink at 30% | a ticket's perforation, a slip's edge |
| `--on-accent` | `#3C3C2A` (dark: `#1B1D15`) | writing on amber |
| `--friend-1` and `--on-friend-1` | `#CCB496` and `#3C3C2A` | the tan disc |
| `--friend-2` and `--on-friend-2` | `#90623C` and `#FDF7EA` | the brown disc |
| `--friend-3` and `--on-friend-3` | `#364224` and `#FDF7EA` | the green disc |

The logo's khaki was not used for a disc: cream writing on it is 4.17:1, and its neighbour olive sat 1.28:1 from it. `scale.css` holds type steps (fluid for headings between 320 px and a wide desktop), the three radii and four gaps, so a page asks for a measure rather than inventing one.

## 5. Layout

Landing, 1280 px (the Sign in button lands on the first screen at 1280 by 800; one column on a phone, slip under the words):

```
 (logo) Kabooom
 Plan it                      ┌ Mamak supper ───────────┐
   Split it                   │ [Aina] [Fariq] [Mei]    │
     Settle it                │ ☑ Roti canai      RM 8.00│
 Kabooom is a free app …       │ ☐ Nasi lemak     RM 12.50│
 [Sign in]                    │ Total          RM 79.87 │
                              │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬  │
                              │ Aina RM 25.07  +1 sen   │
                              └^^^^^^^^^^^^^^^^^^^^^^^^^┘
 ── feature ──  ── feature ──  ── feature ──   (three columns, then one)
```

Ticket (`EventTile`): the stub holds the weekday, the day in Bree Serif and the month, or `?` and TBD while the date is being voted; `stubDate` in `src/lib/datetime.ts` makes it from the same parts as `formatEventWhen`, which is untouched.

Home at 1150 px and up: Coming up on the left, Bills to sort out in a second column beside it; below that, one column. The pages that are mostly a form or a list stay one column of at most 640 to 760 px, as before.

## 6. What the tests pin, and so what this had to leave alone

The one `h1` on the landing page is `Plan it · Split it · Settle it` in Bree Serif, and there is exactly one link named "Sign in", which is the first `[data-lift]`. Feature titles and copy are verbatim. A bill row's link name (`Haidilao SS15 · RM 275.50 · paid by Aina`), the event header's `.event-when`, `.bill-stats` and the tiles' titles are read by tests, so their text is unchanged. The responsive sweep swaps the body face for DejaVu Sans at 320 px, so the body face is always the `--font` token.

The tickets' notches are layered radial gradients, not a mask or a clip-path: a mask would cut off the lift shadow and the view-transition morph, which clips to its own rounded group.

## 7. Verification

- **Unit and component tests:** 890 passed in 52 files (849 before; the new ones pin the demo's arithmetic against `splitByMeal`, the ticket's date stub and the new tokens). `npx astro check`: 0 errors, 0 warnings, 0 hints.
- **Browser suite, light, desktop and phone (333 tests), at the last code commit:** 327 passed, 6 skipped, 0 failed. The six skips are the suite's own: "phones only", "wide screens only", "no hover on touch", and the responsive sweep, which sets its own sizes on a phone.
- **Browser suite, dark (the same 333), one commit earlier than that:** 326 passed, 6 skipped, 1 failed. The failure was `dark.spec.ts` "an event with members and a bill" on the phone, and it is not from this refresh: its accessibility check could start before the click's page change had finished, and axe then flagged every line of text. It fails 3 runs in 8 on the commit before this refresh as well. A one-line wait for the new page's heading fixed it: 12 runs in 12 on the phone, and the whole dark spec 4 times over on both projects. It is the only existing browser test changed; the other new tests are unit tests.
- **What the first light run caught:** the demo's live region was `role="status"`, and the landing page an account lands on after deleting it already holds a status notice, so the test's `getByRole('status')` found two. The demo's region is now a plain `aria-live` one.
- **By eye**, light and dark at 390 and 1280 px, on a seeded busy corner of the app: landing, home, events, an event, its bills, an itemised bill, a closed bill, someone else's bill with the share slip, history, activity, account, sign-in, edit, date vote and a cancelled event. Keyboard focus is the same 2 px ring on every control, in order, through the demo.
- **The demo is also driven by a script** (21 checks: the settled bill, each tick, the odd sen, the announcement a screen reader gets, no sideways scroll at 320 px in the widest common font and in dark).

## 8. Non-goals

Changing a sum, a route or a word the tests read; a theme switch (dark still follows the device); illustration or photography; new motion beyond the demo's own; a different logo.
