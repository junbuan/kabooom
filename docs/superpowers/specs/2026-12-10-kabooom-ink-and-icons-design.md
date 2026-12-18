# Kabooom: ink and icons

**Status:** proposed, waiting for the owner's approval. The owner asked to improve the UI and UX, make it more polished and add more colour. Shown two directions, they chose the one that keeps the cream and adds colour that carries meaning, then narrowed it: *"i just want more colors in the appropriate places, such as delete button or leave event be red etc"*, with *"more polished and more aesthetically pleasing, icons/symbols and remove the line above leave event button, also a redesign for the app icon"*. Shown two app icons, they chose **the ticket**. Those are *(theirs)*; everything else below is *(my call)* unless it says otherwise.

**Builds on:** every earlier spec in this folder for behaviour, and `2026-12-08-kabooom-visual-refresh-design.md` for the look. No route, form, action, sum of money or word that a test reads changes, and no new words are added. This is skin: colour, icons, one line removed, one new mark.

## 1. Intent

The refresh made Kabooom calm, and a little too calm. Cancel event, Delete event and Leave event look like Edit event. A bill you owe money on looks like one that is settled. Every answer is the same pale tag. There are five line icons, so the page is mostly words. Colour and icons should do some of the reading for you, and only where there is something to read.

## 2. The idea: ink on paper

The cream table, the tickets and the slips stay. What is new is ink: four colours used the way you would use a stamp, a pencil tick, a highlighter and a ballpoint on paper, each with one job.

| Ink | Token | Says | Goes on |
|---|---|---|---|
| Stamp red | `--danger` | this ends something, you owe, no | Cancel, Leave, Delete, Remove; "You owe"; Can't go; Cancelled; errors |
| Tick green | `--success` | done, yes, you are owed | Going; I can make it; paid; "Owed to you"; confirmations |
| Highlighter amber | `--accent` (writing: `--warn`) | needs you, maybe, now | Maybe; a bill waiting on you; the receipt check; Happening now |
| Pen blue | `--info` | for your information | the carried-currency notice; the note about Malaysian time; "N more invited" |

Rules that stop it becoming a rainbow:

1. Colour is never the only signal. Every coloured thing also has words or an icon, so "You owe RM 25.07" reads the same to someone who cannot tell red from green.
2. Red is rare. It is for what ends something, money you owe, a "no" (Can't go), a cancelled event and an error, and nothing else.
3. Neutral stays neutral: Organiser, Ended, Edit event, Add to calendar and Hand over organising stay cream and ink.
4. Tints are washes behind coloured writing. Apart from the green primary button and the amber highlights (Happening now, Leading), the only solid fills are a pressed answer and the confirm button inside a red question.
5. No gradients, no decoration. An icon that decorates is not drawn.

**The plan against the brief.** The trap with red, green, amber and blue is a dashboard that looks like traffic lights. Three things avoid it. The inks are earthy and sit on cream (brick red, olive green, a ballpoint blue, not primaries). The coloured parts are small, an icon or a tag or a wash, so the page is still cream. And the new mark uses the same inks, a green tile and an amber dot, so the colour looks like part of Kabooom and not bolted on. What this does not do: recolour the brand, change the fonts, or move the navigation.

## 3. Tokens

Every new token goes in all three blocks of `src/styles/tokens.css` (light, `data-theme="dark"`, and the no-script dark media query, which must stay word for word the same as the dark block), and `tests/unit/tokens.test.ts` pins each value and its contrast. Contrast is the project's own WCAG formula; every figure below was computed with it.

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--warn` | `#7F4E00` | `#F2C66D` | amber writing and icons |
| `--info` | `#1F5C8A` | `#9CC7EE` | blue writing and icons |
| `--danger-tint` | `#F8DDD6` | `#43292A` | red wash: quiet red buttons, Cancelled, errors |
| `--success-tint` | `#DFEBD3` | `#2E3B27` | green wash: Going, confirmations |
| `--warn-tint` | `#FBE9BF` | `#413720` | amber wash: Maybe, the receipt check |
| `--info-tint` | `#DBEAF5` | `#25374C` | blue wash: information |

`--danger` and `--success` already exist and do not change.

| Pair | Light | Dark |
|---|---|---|
| each ink on `--bg`, `--tile`, `--panel`, `--surface` | 5.18 to 6.99 | 5.63 to 10.60 |
| each ink on its own tint | danger 5.00, success 5.16, warn 5.85, info 5.78 | 6.10 to 7.30 |
| `--ink` (notice writing) on each tint | 8.71 to 9.35 | 9.94 to 11.21 |
| `--on-strong` on `--success` (a pressed Going) | 5.98 | 9.43 |
| `--on-strong` on `--danger` (a pressed Can't go) | 6.03 | 7.86 |
| `--on-accent` on `--accent` (a pressed Maybe) | 5.48 | 8.32 |
| `--danger` on the 5% deeper wash used for hover and open | 4.67 | 5.52 |

The tints replace two one-off mixes in `pages.css` (`.tag-cancelled` and `.notice-error` use `color-mix` of danger into the page), so there is one red wash. The focus ring stays `--focus`: a brighter blue than `--info`, and 3.88 (light) and 5.65 (dark) against the blue wash. `--info` is never put on a control.

## 4. Icons

The rule: **an icon says an action, a state or a fact. It is never decoration.** They are drawn by hand in the format the navigation already uses: a 24 by 24 box, a 1.8 stroke, round caps and joins, `aria-hidden`, and the words stay the accessible name. No icon library: that would be a dependency for eighteen shapes that should match the nav's line. They are entries in `ICON_BODIES` in `src/lib/icons.ts`, rendered by the existing `Icon` component. Only the bell has a motion, so none of these need one.

| Kind | New icons | Where |
|---|---|---|
| State | check, x, help (a question mark in a circle), clock, x-circle, check-circle, info, alert | answers, tags, notices, bill status |
| Money | arrow-up-right (you owe), arrow-down-left (owed to you) | the totals line, bill rows, the To do |
| Action | pencil, calendar-plus, trash, log-out, swap | Edit event, Add to calendar, Delete, Leave, Hand over |
| Fact | users, mail, receipt | "6 going", "N more invited", the landing page |

Sizes: 18 px in buttons (the existing `.btn svg`), 14 px in tags, 16 to 17 px beside a line of text, 20 px in a notice. An icon is vertically centred on the text and sits before it with a 5 to 8 px gap. **Icons go on short labels.** Long ones (Hand over organising at the narrowest phone width, Remind everyone unpaid, Read the items from the receipt photo) are the risk at 320 px in the wide fallback font; the 320 px sweep decides, and where an icon makes a button overflow, the icon goes and the button keeps its words.

## 5. Where it goes

**Answering.** Going, Maybe and Can't go each get their icon (check, help, x) in the answer's ink while resting. Pressed, each fills with its own ink instead of the old ink-brown: Going `--success` with `--on-strong`, Maybe `--accent` with `--on-accent`, Can't go `--danger` with `--on-strong`. In dark the same rule gives bright fills with dark writing (7.86 to 9.43). On the date vote, I can make it pressed is green, and the text `✓` glyph in it becomes the check icon. The pressed hover rule must keep each fill (today it forces `--ink`).

**Tags.** Going (check, green wash), Maybe (help, amber wash), Can't go (x, red wash), Cancelled (x-circle, red wash), Happening now (clock, solid amber as today). Organiser, Ended and Leading keep their look. An unanswered invitation still shows no tag: its answer buttons are the prompt, and the member list must not gain a tag (a test counts them).

**Notices.** Four kinds, each an icon plus a wash with the writing in `--ink`: **done** (check-circle, green) for the plain confirmations that are most of them (Saved, Nudge sent, Member removed, Date set and so on), **info** (info, blue) for the carried-currency notice, **warn** (alert, amber) for "Read N items from the receipt", **error** (x-circle, red) for the existing error notices and the cancelled-event banner. A plain notice means done, so only the three exceptions need a new class. The cancelled-event notice is one element in two states: the organiser's own "Event cancelled. Everyone in it has been told." is a confirmation after their action, so it is done (green), and only the standing "This event was cancelled" banner is red. The writing stays one run of text beside the icon: a notice that holds a link or bold word must not have its pieces split into separate flex items.

**Money.** In the totals line, "You owe RM x" is red with arrow-up-right and "Owed to you RM y" is green with arrow-down-left. The line still shows only the halves that are not zero, and reads the same, `You owe RM x · Owed to you RM y`, with each half wrapped; the `" · "` stays a string in the markup because Astro drops whitespace between elements. A bill row's status line takes a tone from the bill's position, by one pure function next to `positionLine` in `src/lib/bills/copy.ts`:

| Tone | Looks like | Positions |
|---|---|---|
| action | amber icon, text as now | enter your meal, you are paying and it is open, sent back |
| wait | muted clock | waiting, waiting for the payer to close, you say you paid |
| bad | red icon and red semi-bold text | you owe |
| good | green check | paid, closed with everyone paid |
| quiet | no icon | not on the bill |

The row's link name does not change. The people table on a bill already colours Waiting, Approved and Sent back; it gains the matching icon in front of the word. In it, only Approve and Save stay green: **Enter for them** becomes a quiet secondary button, so a payer does not see three green buttons in a row.

**The ticket and the header.** The tile's "6 going" gets the users icon. The event header's when-line stays plain text: tests read it, and a line of date and place reads well as a line. "N more invited" gets the mail icon in blue, and the note "Times are Malaysian time (MYT)" gets the info icon in blue. Edit event gets pencil and Add to calendar gets calendar-plus, both neutral.

**The member list.** The Going, Maybe and Can't go group headings take the same icons as the answers, in their inks. The heading text, count included, is unchanged.

**To do (Activity).** Each line gets a small icon in its tone: you owe (red arrow-up-right), a payment to confirm or a meal to approve (amber check-circle), a meal to enter (amber pencil), a bill to close (amber check), a date to vote on (amber calendar). The log is a record and stays text.

## 6. Buttons, and the end of an event page

Four tiers, so each colour means one thing.

| Tier | Looks like | Used for |
|---|---|---|
| Primary | green fill (as now) | the one main action on a page |
| Secondary | tile, ink writing, optional icon (as now) | everything else |
| Quiet red | `--danger-tint` fill, `--danger` writing, an icon | a button that opens a question about ending something |
| Solid red | `.btn.danger` (as now) | the confirm button inside that question |

The rule is mechanical: **a toggle whose confirm button is `btn danger` is red**, except a second step inside a red question (below) and Hand over organising. That one destroys nothing, so its toggle stays neutral (swap icon), and its confirm keeps the solid red it has now, because you cannot take a hand-over back yourself. There are eleven `btn danger` confirm buttons today, and the plan walks each one. The result:

- **Quiet red, with an icon:** Leave event (log-out), Cancel event (x-circle), Delete event, Delete on a bill and Delete account (trash). Stop splitting by item is quiet red with no icon, because its label is long.
- **Red writing, no wash**, because the toggle is a text link: Remove beside a member, an invitation or a date, and Reset link.
- **Stays secondary:** a second step inside a red question (Yes, leave and Yes, delete it), so it stands out from the panel around it. Its confirm button is solid red as now.

The question a quiet red toggle opens gets a `--danger-tint` panel.

Hook: a `confirm-danger` class on the `<details>`. Its toggle has three states, rest, hover and open, and the last two are the wash mixed 5% towards the ink (4.67 and 5.52 above), so an open red toggle reads as open. **These must out-rank three existing rules**: `.btn.secondary`, its `:hover` and `.confirm[open] summary`. The mock sheet hit exactly this: with a plain class the writing stayed ink and an opened toggle went tan. The rules are written against `summary.btn.secondary` as direct children of the `<details>` (so a second step inside is untouched), with the `[open]` and `:not([disabled]):hover` variants, and rest, hover and open are checked by screenshot in both themes.

**The line.** `.event-delete` in `pages.css` loses its `padding-top` and `border-top`. It is one shared rule, so the line goes from above Leave event (a member's view) and from above the organiser's group of Cancel, Hand over and Delete. What separates it is the page's ordinary 44 px gap. Delete account's rule on the Account page stays: it divides a section that has its own heading, not a button.

```
 Members
   Going (3)  ...                  (44 px of ordinary page gap, no rule)

 [ Leave event ]                   quiet red, log-out icon

 organiser:
 [ Cancel event ]   red
 [ Hand over organising ]   neutral
 [ Delete event ]   red   >  tinted panel  >  [ Delete for everyone ]  solid red
```

## 7. The mark everywhere

The ticket replaces the three discs everywhere, as the owner was told when they chose it: a deep green tile (`#364224`) holding a cream ticket (`#FDF7EA`) tilted 8° to the left, a notch cut from each side, a dotted tear line (`#CCB496`), an amber dot (`#F6A426`) on the stub and a chunky rounded K in the tile's green. Cream on green is 10.03, the amber on green 5.23. The geometry is the 512 by 512 drawing already approved. **The mark keeps the same colours in light and dark**, as the three discs did and as the app icon does. In dark it reads as a cream ticket on a deep green tile.

| Where | Change |
|---|---|
| `public/favicon.svg` | the new mark on a rounded tile |
| `src/components/Logo.astro` | inline 512 box mark, fixed colours, still `aria-hidden`, beside the Bree Serif wordmark |
| `scripts/make-icons.mjs` | paints the whole square `#364224` and draws only the ticket (never a tile inside a tile): 192, 512 and apple-touch with the ticket at its drawn size, the maskable one at 85% so its corners (about 201 px from the middle of 512) stay inside the 40% safe circle |
| `public/icons/*`, `apple-touch-icon.png` | regenerated by that script and committed, as today |
| `public/og.png` | the share card has no script today. It moves into `make-icons.mjs` (Bree Serif and Atkinson from `@fontsource`): the same cream card, wordmark, the three-tone "Plan it · Split it · Settle it" and the description, with the new mark |
| `public/offline.html` | the inline mark replaces the discs; it still stands alone (no image, no `url(`, no outside file) |
| `public/sw.js` | the cache name goes from `kabooom-offline-2` to `kabooom-offline-3`, or phones keep the old page |
| `manifest.webmanifest` | unchanged: `background_color` and `theme_color` stay `--bg` (a test pins them) |

**Heads-up:** a phone that already has Kabooom on its home screen keeps the old icon until the app is added again. The browser tab, the share card and the offline page change at once.

## 8. Extras

Independent of the above. Say which you want out.

- **In unless you strike them:** the landing page's six feature blocks each get an icon above the title (mail, users, calendar, receipt, check-circle and the bell), with the titles and copy verbatim; the `›` at the end of a bill row, a to-do line and a log line becomes a chevron icon, because a text glyph differs by font.
- **Held out unless you ask:** the navigation's current item in a green wash. It is the one place colour would sit on every page, which is why I did not assume it.

## 9. What the tests say

**Changes on purpose:** `tests/components/logo.test.ts` expected three circles; it now expects the ticket (one amber circle and the ticket path), "Kabooom", `href="/"`, `aria-label="Kabooom home"` and `aria-hidden`. `tokens.test.ts` gains the six tokens and the pairs above. `pwa.test.ts` expects the new cache name.

**New:** a test that every bill position has a tone; tests that the totals sentence is unchanged and its halves are marked; one browser test that the end of an event page has no top border.

**Must not change:** every string and role the suites read: the landing `h1` and the one "Sign in" link, `.event-when`, `.bill-stats`, a bill row's link name, group headings with their counts, the one `.tag` ("Organiser") on a member row and none on another. Icons are `aria-hidden`. The `" · "` separators stay strings. The body face stays the `--font` token for the 320 px sweep.

## 10. Verification

- `npm test` (unit, component, integration) and `npx astro check` clean.
- The browser suite in light and dark, desktop and phone, including the axe check and the 320 px sweep. The test server (port 4329) is stopped first and the app rebuilt.
- Screenshots of the eleven pages at 390 and 1280 px in light and dark against the "before" set, with a look at rest, hover and open states of the red toggles, a pressed answer in each colour, every notice kind and a bill in each tone.
- The regenerated icons, favicon, `og.png` and the offline page opened and looked at, the maskable icon inside a circle.

## 11. Choices to overrule, and the rest

Things the owner may want to overrule: the line also leaving the organiser's group; Hand over organising staying neutral; Enter for them going quiet; the two extras that are in; the nav colour being out.

Approaches left out, with reasons: deriving each tint with `color-mix` at its use (a test cannot pin a mix, and dark drifts), an icon library, and CSS-mask icons for buttons and tags (a second copy of the shapes). How notices get their icon, a small `Notice` component or CSS, is the plan's call, as is the exact set of positions behind each tone.

**Not in this:** new features or words, a theme switch, a change to any sum or route, animation, the type pairing, a different mark.
