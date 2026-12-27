# Kabooom: smoother and leaner

2026-12-24. The owner asked for the website's inefficiencies to be found and fixed, and for it to feel more fluid. The live site and a local copy were measured first; the owner was shown what was found and six changes, and said "yes it sounds about right". Each decision marked *(my call)* was not discussed, or goes further than what was shown, and can be overruled.

## Intent

"Fluid" is read as how the site moves and answers a tap, so its colours, typefaces and layout stay. What the measurements found:

- **Every button on a page threw the person back to the top of it.** On a phone, Send back on a row near the bottom of a bill went from 1,535px down to 0, with the whole page fading in again. A payer working through eight meals scrolls down eight times.
- **Pointing at a link fetched the page, and tapping it fetched the page again**, because the pages are (rightly) never stored. Pointing at "Download my data" made the whole file.
- **The database connection closes after ten quiet seconds**, so the first page after a pause opens a new one. On the live site, 20 seconds apart, that page took about 138 ms against 90 ms for the next (medians of eight).
- **The dot on the bell was worked out after the page, and partly twice.** For a friend on one unfinished bill, with nothing to do, Notifications asked the database 32 questions and Events 20, of which 17 were for the bell.
- **The email library loaded with every start of the server** (74 ms on the test machine), though most visits send nothing.

## Approaches

For keeping your place, the largest of the six:

- **Send people to an address with the row in it** (`#person-…`). Works without scripts, but puts the row at the top of the screen instead of where it was, shuts every open panel, and each of about thirty actions has to know its row.
- **Send the form in the background and redraw only the row.** The smoothest, but each action then needs a second way to draw its answer, next to the server's. Two ways to draw a bill is how they come to disagree.
- **Picked: let the server draw the whole page as it does now, and have one script put the page back where it was.** The pages gain only names for their rows and panels. Without scripts, everything works as before.

For links fetched early, the other way was to keep the early copy in memory and use it for the tap. It was offered and not picked: the page can be out of date by the time it is tapped, and it still builds pages nobody opens.

## The six

### 1. Keep your place after a button press

`src/scripts/keep-place.ts`, with three helpers: `carry-over.ts` (what was open and typed), `raise-notice.ts` (messages) and `light-up.ts` (what changed). It acts when a form was sent with POST and the answer is the same page (the same path, once any redirect has been followed). Every other change of page is as before. It works with reduced motion too: only the highlight is motion.

**Where the page goes.** It stays where it was on the screen, measured from the first of these that is still on the page and can be seen:

1. the button that was pressed, or its form (a form is known by its address and its hidden fields, leaving out the ones that only say what the page was showing: `expected`, `approvals`, `canMake`, `muted` and `submitToken`);
2. then outwards from the button: its row, its panel, its section;
3. for a row that has gone, the row above it in the same list, or else the row below, which takes its place.

A button in the bar that follows the screen ("Approve all waiting") has no place of its own, so whatever is at the top of the screen stays there. When none of these is left, the page has become a different one (Close bill, Reopen, picking a date, cancelling): it starts at the top and fades in, as now *(my call)*. Someone who was at the very top of the page stays at its top, as long as what they pressed is still in sight there: a message above it pushes the page down a little, as it did before.

**What keeps its state.**

- Panels that were open are open again. The one the sent form sits in closes once it has gone through, since it asked one question and has its answer. **Edit items** stays open, because people work down it. After a refusal everything stays open. Panels the server opens itself are left alone.
- **What was typed and not sent stays**, in every form except the one that was sent *(my call: with Edit items staying open, saving one price would otherwise quietly undo the change waiting in the next one)*. The sent form is the server's to fill in, as now. Text that was refused and given back counts as not sent yet, so it is still there after something else is pressed.
- The keyboard's focus goes back to the button that was pressed, if it is still there; otherwise to its row, panel or section, never to a different button, where a second Enter would do something else *(my call)*. Someone who has gone on to type in another box stays in it.

**What shows that it worked.** The pressed row, any row whose words changed, and any row added to a list that was already there get a short wash of the accent colour that fades away (`--lit`, 28% of the accent over the page in light and 20% in dark, so that every word on it can still be read). When one price is corrected, the dish and the people who had it light up, and nobody else. A list that wasn't there at all lights nothing: it is a new part of the page. The whole page no longer fades in. A refused press lights nothing, and neither does sending new invitations, which is answered in place like a refusal and says how many went. Someone who asked for less motion sees no wash.

**Messages.** The page never scrolls away from the row just to show one *(my call, and different from what was shown: "scrolling only if a message would be off screen" would still have thrown Nudge, Remind, Remove member, Settle and every refusal back to the top, since their messages are up there)*:

- A message with a role that would be off screen comes to the person in a bar instead, with a Close button. The bar has its place at the top of the page and stays at the top of the screen as the page scrolls, under the nav and under a bill's next step, so it covers neither. It stays until it is closed or something else is sent or opened, as the "Couldn't reach Kabooom" bar does. It is the same element, not a copy, so it is read out and found once.
- A field that has to be put right is the exception: the page scrolls to it if it is off screen and the keyboard goes to it, because that is where the person goes next.

**Names in the pages.** A script can only keep what it can recognise:

| Attribute | On | Meaning |
| --- | --- | --- |
| `data-row="list:id"` | one thing in a list, or your own part of a bill | keeps its place, and lights up when it changes |
| `data-panel="name"` | a `<details>` | stays open if it was; the name only has to be unique in its row, or on the page outside one |
| `data-panel-stays` | a `<details>` with a `data-panel` | stays open even when its own form went through |
| `data-place="name"` | a part of a page with no heading of its own | keeps its place; `screen` means the bar that follows it |

A `<section aria-labelledby>` needs none: it is known by its heading. Rows are named only for people who can act on them: on the Bills page, that is a debt of yours or to you. The ids in the names open nothing by themselves, since every rule checks who is asking, but there is no reason to hand them round. A test checks that every `<details>` has a name.

| Page | Rows | Panels |
| --- | --- | --- |
| Bill, open | `people:`, `items:`, `claims:`, `you` | more, delete, add-items, edit-items (stays), stop-items, their-items, pay-details |
| Bill, closed | `shares:`, `you` | slip, bill-items, message, pay-details |
| Event | `dates:`, `members:`, `invites:`, `updates:` | directions, pick, remove, start-vote, post-update, photos, more-people (one for each answer), leave, leave-again, cancel, hand-over, delete, invite-message, reset-link |
| Bills page | `debts:` | settle, by side and by what it does |
| New bill, Edit bill | none | extras |
| Notifications | `todo:` | none |
| Account | none | delete, delete-again |

### 2. Nothing is fetched before it is asked for

`prefetch: false` in `astro.config.mjs`. A page is made once, when it is opened. The comments that explained how pages cope with being fetched early now say why reading them must still change nothing: mail scanners and browsers open links on their own.

### 3. Database connections last 30 seconds

`createDb` keeps an idle connection for 30 seconds instead of pg's 10, and hands the pool to `attachDatabasePool` from `@vercel/functions`. Vercel pauses a server between visits, and a paused server can't close its connections; the helper keeps it awake until they have closed. So a server stays awake up to 30 seconds longer after the last visit, well within the free plan. Off Vercel the helper does nothing. The library is already installed, as part of Astro's Vercel adapter; it becomes a dependency of our own at that same version.

### 4. The bell is worked out once, alongside the page

- `hasTodo` and `listTodo` share the part that reads bills, so the dot no longer asks its first questions twice.
- `navStatus(db, user, reading)` answers the dot and the count together and never fails: a bell that can't be worked out is a quiet bell. A page that asks the database something starts it next to its own questions and hands it to `AppLayout`, which works it out itself when it is given nothing. That goes for Home, Events, History, an event, its Bills page, a bill, Notifications and Account; the forms don't need it *(my call)*.
- `reading` is what the page is reading for itself anyway: Notifications hands over its whole To do, and Home its bills. The older pages of Notifications (`?before=`) don't read the To do, so there the bell is worked out as anywhere else.

The dot must never say anything the list wouldn't. The tests that hold the two together stay.

### 5. The email library loads when an email is sent

`selectMailer` still checks the settings at once and fails as loudly as now, but `smtp.ts` and nodemailer are imported on the first send, as the receipt reader's library already is.

### 6. A quicker fade between pages

A new page's fade goes from 0.38 to 0.2 seconds, in the script and in the stylesheet. *(My judgement, not a measurement, and shown as such.)* The tile that grows into a page keeps its 0.6 seconds: it shows where the page came from.

## Non-goals

- New colours, typefaces, layouts or words, beyond moving a message and its Close button.
- Storing pages, or making them ahead of time: they show who owes what, and must be fresh.
- Keeping the server or the database awake with regular visits, or a paid plan.
- Any change to the database.
- Redrawing part of a page without the server.

## Anti-goals

- A message nobody sees, because the page stayed and the message was at the top.
- Typing that disappears without a sign.
- A second Enter that presses a different button from the first.
- A highlight on something that didn't change, or a page that lights up all over.
- Anything that stops working without scripts.

## How it ships

One commit per change on `smoother-and-leaner`, each with its tests, the smaller five first and keeping your place last. Then `npm run check`, `npm test`, all the browser tests, and the first measurements taken again. Nothing is merged or put live until the owner says so.
