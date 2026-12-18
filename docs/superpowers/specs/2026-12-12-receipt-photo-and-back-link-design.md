# Kabooom: a way out of the receipt photo, a way back from an event, and two ways to add a photo

2026-12-12. Approved by the owner in conversation ("Run it") after this design was put to them. Size: a small change (three screens, one new script, no database change). The code goes on the branch `claude/photo-viewer-and-back-link`; nothing is merged to `main`.

## Intent

The owner asked for three things:

1. An **X** on the receipt photo, after tapping into it.
2. A **button back to the Events tab** from an event opened out of it.
3. On **Add a bill**, a photo area that offers **take a photo** or **pick a picture from the gallery**.

Why (my reading, put to the owner and not corrected): Kabooom is installed on the home screen (`public/manifest.webmanifest` says `"display": "standalone"`), where there is no browser back button. A bare receipt image and the event page are dead ends there, and the plain file picker does not make it obvious that the camera is an option: what a phone offers for `accept="image/*"` is up to the phone and browser.

## Goals, non-goals, anti-goals

**Goals**

- On a bill, the receipt photo opens over the page and an X closes it, back on the bill where the person was.
- The event page has a link back to Events.
- Add a bill and Edit bill offer **Take a photo** and **Choose from gallery** on phones. Everything after the pick is unchanged: the shrink, the read by Gemini, the fill-in.

**Non-goals** (not touched; each has the same shape if wanted later)

- The transfer-slip and payment-QR pickers, and the slip viewer (`View slip`, `Your transfer slip`).
- A back link on New event.
- A thumbnail of the chosen photo, zoom buttons, swipe to dismiss, tap outside to close, an in-app camera.
- Who can see a photo, how photos are stored, shrunk or read.

**Anti-goals** (a failure even if it technically works)

- A viewer that cannot be closed from the keyboard, or that loses the person's place on the bill.
- A "Take a photo" that does nothing useful on a laptop.
- Anything that breaks Add a bill with scripts off.
- Breaking the existing tests that find the photo field by its label.

## What exists today

- **Bill page** (`src/pages/events/[id]/bills/[billId]/index.astro`): "Receipt photo" is `<a href=".../photo" data-astro-reload>`. The route (`photo.ts`, members only) answers with the image bytes, so the photo opens as a bare image with no Kabooom page around it. There is nothing to put an X on.
- **Event page** (`src/pages/events/[id]/index.astro`): no back link. The bill pages and History each have a `.back-link` ("‹ Parent"); the event page has only the Events item in the nav.
- **Photo field** (`src/components/BillForm.astro`, `src/scripts/receipt.ts`): one `<input type="file" name="photo" accept="image/*">`. `initReceiptForm` shrinks the pick to under 1 MiB, puts it back in the input, and asks the scan route to read it.

## Approaches

**The receipt viewer**

| | What | Trade-off |
|---|---|---|
| A (picked) | A full-screen `<dialog>` on the bill page, opened by the "Receipt photo" button; X, Esc and the Android back gesture close it. The link stays as the no-script path. | One small script. The person never leaves the bill. The native dialog gives focus handling and Esc for free. |
| B | A separate viewer page with an X link. | Works without scripts and has its own address, but is a new page with the access check written again, and its X goes *forward* to the bill (one more history entry) instead of closing. |
| C | Make the photo address answer a navigation with a page and an image request with the image. | Couples an image route to request headers; fragile and hard to test. |

**The photo field**

| | What | Trade-off |
|---|---|---|
| A (picked) | Keep the one real input. The two buttons set or remove its `capture` attribute and open it. | The field, its `name`, its label, the shrink and the read are all untouched, so the existing tests and the no-script form keep working. |
| B | Three inputs (camera, gallery, real), copying the pick into the real one. | Copying files between inputs, and the shrink would hook in twice. No benefit over A. |
| C | An in-app camera with `getUserMedia`. | Permission prompts, our own camera screen, iPhone home-screen quirks; the phone's camera app is better and the form stays as it is. |

**The way back from an event**

A plain link to `/events` (picked): it matches every other back link, and works when the event was opened from an email or a notification. `history.back()` was rejected: with no history (a link from an email) it does nothing, and from Home or Search it would not go to Events. The cost: the tile-to-page "morph" only reverses on the browser's own Back; this link fades instead.

## The design (what the owner approved)

### 1. Event page: a way back

A "‹ Events" link at the top of the event page, above the header, in the style of the other back links, always going to `/events`. It shows to anyone who can see the event page (members, people still invited, cancelled events). It is hidden in print like the other back links (`print.css` already does this).

### 2. Receipt photo: a viewer with an X

- Tapping "Receipt photo" opens the photo full-screen over the bill, on a dark background. The page behind does not scroll.
- An **X** sits in the top-right corner: at least 44 × 44 px, clear of a phone's notch (safe-area insets), and it stays put while a long receipt scrolls underneath.
- **X or Esc** closes it, and focus goes back to the "Receipt photo" button, so the person is on the bill exactly where they were.
- The photo fits the screen's width and scrolls vertically; the browser's own pinch-zoom works on it.
- Access is unchanged: the viewer uses the same members-only address as today.
- Without scripts, "Receipt photo" is still the link to the bare image.

### 3. Add a bill and Edit bill: two ways to add a photo

- On a phone or tablet (a touch screen): two buttons, **Take a photo** (opens the camera) and **Choose from gallery** (opens the photo library).
- On a laptop, where "take a photo" would only open a file dialog: one **Choose a photo** button.
- A line under the buttons says which photo is attached: "Photo attached: IMG_2041.jpg". Edit bill gets the same, with its "Remove photo" box as before.
- Without scripts, the plain picker shows as it does today.

## Constraints the builder must respect

- The existing tests find the photo field with `getByLabel('Receipt photo')` (a substring match that must hit exactly one element) and read the form's status with `getByRole('status')` (exactly one). So the real input keeps `id="field-photo"`, `name="photo"` and its label; **nothing else on the form may have a label or `aria-label` containing "Receipt photo", or `role="status"`** (the attached line uses `aria-live="polite"` with no role).
- Pages change through Astro's client router and `src/scripts/main.ts` runs its `init…` functions on every `astro:page-load`: the new set-ups must be safe to run twice on the same element.
- `.event-page` is a grid with a 44 px gap: the back link needs its own spacing so it does not leave a hole above the title.
- Everything stays usable without scripts, as the rest of the app does: the viewer's link and the native picker are the fallbacks.
- Tap targets of at least 44 px, a visible focus ring, AA contrast in light and dark, and nothing that depends on motion. The accessibility scans in the browser tests must pass, including with the viewer open.
- No new dependencies, no migration, no change to the photo routes or how photos are stored.

## Left to the builder

Calls I made that the owner has not seen (marked, so they can be checked):

- **Touch detection:** "Take a photo" and the "Choose from gallery" wording show under `(any-pointer: coarse)`. I chose `any-pointer` over `pointer` so an iPad with a trackpad still gets the camera.
- **Attached line:** "Photo attached: <file name>", shown after the shrink succeeds and cleared if the photo is refused. It stands in for the "No file chosen" text the plain picker showed.
- **Viewer states:** "Loading the photo…" until the image arrives, and "Couldn't load the photo. Close this and try again." if it fails. The image address is set on first open, so a bill page does not download the photo until it is asked for.
- **Dismissal:** X and Esc only, no tap-outside, no swipe.
- **No icons on the two photo buttons:** the icon set has no camera or picture, and I would rather not grow it for this. The viewer's X uses the existing `x` icon.
- **Reusable viewer:** a `PhotoViewer` component and a `data-photo-viewer` trigger rather than receipt-only code, so the slips can use it later. Only the receipt uses it now.
- **The back link** carries no `data-lift`, like the other back links.
- Exact class names, spacing and colours are the builder's, within the constraints above.

## Testing

Test first where there is behaviour. Browser tests (Playwright, the `desktop` and `phone` projects):

- Opening an event from Events and tapping "‹ Events" lands on `/events`.
- On a bill: "Receipt photo" opens the viewer over the bill (the address does not change, the image loads), X closes it with focus back on the button, Esc closes it, and the accessibility scan passes with it open. With scripts off the link still opens the image.
- On Add a bill: on the phone project both buttons show and the plain input does not; each button opens a file chooser, the first with the input's `capture` set to `environment` and the second without it; a chosen file shows "Photo attached" and the total is still read. On the desktop project there is one "Choose a photo" button. With scripts off the plain input shows.

Everything that passes today stays passing: `npm test`, `npm run check`, and the browser suites for bills, events, accessibility, layout and responsive.
