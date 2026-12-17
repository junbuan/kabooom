# Nav at the top on PC, and a tidier Events header

## Intent and why
The owner wants the PC nav placed like a reference site's: a pill centred at the top of the page, not a rail on the left. On the Events page they marked up a screenshot: the Search button crossed out (the box is the search), New event moved to where that button was, and History moved to the end of the Coming up heading's row.

## Decisions
- **Nav:** the phone's frosted pill (icon over name, the light and dark button in its own pill beside it) is now the nav at every width. On PC (1150px and wider) it is anchored 20px from the top instead of the bottom. Phones keep it at the bottom, within thumb reach (review U15). The old rail's disc, column layout and hover-only names are gone, and so is the light and dark button's sliding name.
- **Frost:** found while checking the top nav over a scrolled bill. The pills (and the signed-out pages' corner button) never blurred in Chrome, Edge or Firefox, so the page showed through sharp behind the names. The build's CSS minifier keeps only the last of `backdrop-filter` and `-webkit-backdrop-filter`, and the -webkit- one came last. Also, the nav's `view-transition-name` sat on `.rail`, a backdrop root that left the pills nothing to blur. Now the standard name is written alone, and the -webkit- one goes in an `@supports not (backdrop-filter: none)` block for Safari before 18. The transition names sit on the two pills.
- **What floats at the top on PC:** `--nav-clear` (88px, only on pages with the nav) moves the sticky next-step bar on a bill under the nav and adds to `scroll-padding-top`.
- **Events:** the title stands alone. The search box spans the column with New event at its end, and Enter searches. The placeholder is "Search" so that it shows whole beside a labelled New event down to 320px; the hidden label still says "Search your events and bills". History is a small secondary button at the end of the Coming up row. Both rows end where the tickets do.

## Approaches considered
1. **Reuse the phone pill at the top on PC** (chosen): one layout to keep, motion code unchanged.
2. A new text-only top bar, closer to the reference: a third nav layout, and the icons' hover motion dropped on PC.
3. On narrow phones, New event as a bare "+": rejected, because the repo's rule is that unlabelled icons leave people guessing, and Home labels the same action.

## Non-goals
No change to the phone nav's place or layout (only its blur, which now works), colours, fonts, the /search page or its button.
