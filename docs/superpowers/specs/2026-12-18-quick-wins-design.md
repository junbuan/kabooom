# Kabooom: six quick wins

2026-12-18. The owner asked for a list of quality-of-life improvements still missing after the review round, then said "build quick wins except the live character count". Six small changes follow. Each decision marked *(my call)* was not discussed and can be overruled.

## Intent

Small things that save a tap, a scroll or a surprise on almost every visit. None of them changes money, a rule about who may do what, or the database.

## The six

1. **The meal box adds up.** "18.90 + 6.50 + 3" saves RM 28.40, in any currency (in yen, "1,200 + 800" is 2,000). Each part is read exactly as one amount is today; "RM" before a part and spaces are fine.
   - Only the meal boxes take sums: your meal, a meal entered for someone, and a guest's meal (`checkMeal`). The total, service charge, tax and item prices stay single amounts *(my call: a sum there is rare, and the receipt reader fills them)*.
   - A "+" left at either end, or doubled, is ignored: "18.90 +" is 18.90, because tapping + and then Save is easy to do *(my call)*. Anything else that isn't an amount is refused with the message as today. There is no minus.
   - **The + key.** A phone's number keypad has no "+" (the iPhone's has only digits and a point), so "Your meal" and "Their meal" get a small + button beside them that types " + " and keeps the keypad open. It needs a script, so it is hidden without one; without scripts, a full keyboard can still type "+". A live line under the box says what the sum comes to ("= RM 28.40") while it holds one *(my call, beyond the list: without the key the feature can't be used on an iPhone)*. The payer's narrow "Enter for them" rows take sums but get no key, to keep the row on one line *(my call)*.
2. **"Today", "Tomorrow", "In 3 days" on event tiles.** Counted in Malaysian calendar days, not 24-hour gaps: at 11:59 PM an event at 12:30 AM is "Tomorrow". Shown from today up to six days ahead; from a week out, the date on the ticket is enough *(my call)*. Not on History's one-line tiles, nor while the date is being voted on, nor for a cancelled, past or already-started event ("Happening now" stays as it is). It reuses the plain tag's look, so no new colours.
3. **Sign in as soon as the code is in.** When the code box holds exactly six digits (typed, pasted with a space or hyphen, or filled in from Mail), the form sends itself. Each code allows three tries, so:
   - seven digits pasted don't send (the tidying that trims to six is not used to decide);
   - a code that was refused is not sent again by itself, though Sign in still sends it if tapped; sending a new code or changing the address forgets it;
   - nothing is sent while a send is under way, or after one has worked.
4. **Jump links under the event's title.** A row of links to the sections further down: Updates, Photos, Plan, Bills, Members and Invite, whichever the page has. Shown to members only, when there are at least two to jump to. Each link is at least 44px tall, wraps at 320px and is left out of print. It is a labelled list, not another nav. Vote on the date and Your answer are already at the top and get no link *(my call)*. Each section's show condition is worked out once and used by both the section and its link, so the two can't disagree.
5. **"Mute this event" in the emails that muting would silence:** a date picked, the event changed, an update posted, the nudge to tick dates, and the day-before reminder. Only people who can mute get the line, so not someone who is invited and hasn't answered. The link opens the event page at its Mute button (`#mute`); it mutes nothing itself, since the site prefetches links and mail scanners open them. Money, a cancellation and a new organiser are never silenced, so their emails get no such line.
6. **Cancel on New event**, like Edit event's: back to the old event when planning it again, otherwise to Events.

## Non-goals

- The live character count (the owner left it out).
- Sums anywhere but the meal boxes; subtraction; multiplication.
- Any new email, setting, table or column.

## Anti-goals

- A code sent by itself that uses up a try the person didn't mean to use.
- A link in an email that changes something when it is opened.
- A tap target under 44px, a page wider than 320px, or new colours outside `tokens.css`.

## How it ships

One commit per change on `claude/loving-galileo-cz7dj6`, each with its tests (unit, component, integration or browser, whichever pins it), then `npm test`, `npm run check`, the browser suite in light and dark, and the README.
