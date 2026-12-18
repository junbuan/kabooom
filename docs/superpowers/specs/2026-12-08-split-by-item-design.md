# Kabooom: splitting a bill by item

**Status:** the owner asked for "item-by-item receipt splitting" after the review's other items were done (it was the one item left unbuilt, review #21). They gave no design, so every decision below is *(my call)*.

**Builds on:** Bill split §6–§7 (meals, approval, the split arithmetic), Currencies, and `docs/superpowers/specs/2026-12-08-kabooom-review-fixes-design.md` §6, which said why this was left and what its smallest version would be.

## 1. Intent

Today everyone types one number, "my meal", and the payer approves it. That works when people know their total. It does not when a table shares starters, splits a pot three ways, or nobody can add up their own dishes. Splitting by item lets the bill list what was ordered, lets each person tick what they had (several can share one dish), and works out each person's meal to the sen. Nothing after that changes.

## 2. The idea in one line

**Items are a way of arriving at meals, not a new kind of split.** A person's meal is the sum of their share of each item they ticked. It is stored where meals always are (`bill_people.meal_sen`), goes through the same waiting, approved and sent-back steps, and the bill closes with the same `splitByMeal`. Service charge, tax and rounding are still the pool: the total less the items, shared in proportion to the meals. The arithmetic of §7 is not touched.

## 3. Decisions

1. **No new split mode.** `splitMode` stays `by_meal`. A bill is "split by item" while it has items. *(my call: a third mode would touch every place that branches on the mode, for nothing the meal already gives.)*
2. **A shared item is divided among those who ticked it,** to the sen: each gets the whole sen below an equal share, and the spare sen go one each to the first ticked in bill order (the organiser, then members by when they were invited, then people not on Kabooom). That is the rule an equal split already uses. A person's meal and the items add up exactly: the sum of every meal is the sum of the items someone ticked.
3. **An item nobody ticked stays in the pool.** It is shared like service charge and tax, in proportion to the meals. The page says so, with the amount, and does not block closing. *(my call: blocking would stop a table that agrees to share the leftovers.)*
4. **Who does what.** The payer and the organiser add, change and remove items, and may read them off the receipt photo. Anyone on the bill ticks what they had. The payer and the organiser may tick for anyone, people not on Kabooom included, since they can't tick for themselves.
5. **Statuses follow the rules meals already have.** Ticking for yourself waits for approval, unless you are the payer or the organiser, whose meals are approved at once. Ticking for a member is approved at once, as "Enter for them" is; ticking for someone not on Kabooom waits, as a guest does. When someone else's tick moves your share of a dish, your meal changes with it and an approved meal goes back to waiting, so the payer approves what they actually saw (an approval already carries the amount it was given for). A sent-back meal stays sent back, with its new amount. The payer's and organiser's own meals stay approved.
6. **Typed meals are put aside while items exist.** Entering or entering for someone is refused ("This bill is split by item. Tick what you had."), and Clear takes back your ticks. **Stop splitting by item** removes the items and keeps every meal as it stands, so the bill carries on as a typed one.
7. **The total can't be less than the items,** and a bill with items can't be switched to an equal split (remove the items first, so nothing is thrown away unseen). Items are in the bill's currency, like meals.
8. **People who aren't on the bill have no ticks.** Marking someone "not on this bill" removes their ticks, and the others' shares of what they shared are worked out again.
9. **Reading items off the receipt photo** is offered to the payer or organiser while there are no items yet. It saves what it read as the list, for them to correct; it never ticks anything. It is refused, with the reason, when the reading fails, is in another currency than the bill, or adds up to more than the bill.
10. **Closed bills show what was on them,** and, to each person, the items they had and their portion of each, so a share can be explained.

## 4. Goals, non-goals, anti-goals

**Goals:** a table can split a shared bill by dish from a phone in a few taps; the result is exactly what typing the same meals would have given.

**Non-goals**
- Allocating service charge or tax per item. They stay shared in proportion to meals (§7).
- Quantities (a "2 ×" on one line): type two lines, or one line with the whole price.
- Ticking after the bill is closed. Reopen it (while nobody has paid) as before.
- Percentages or unequal shares of one dish.

**Anti-goals** (failures even if it technically works)
- **A meal approved at an amount the payer never saw.** Any change that moves someone's meal returns an approved meal to waiting.
- **Meals that don't add up to the items ticked,** even by one sen.
- **A change to the split arithmetic or to any bill that has no items.** The existing tests pass unchanged.
- **A network call while the bill is locked.** Reading the photo happens first; only saving takes the lock.
- **A deadlock.** Every rule takes the bill's lock the way the others do.
- **A migration that breaks the running site.** Two new tables only.

## 5. Design notes the builder needs

- **Schema (migration `0015`, additive).** `bill_items(id, bill_id → bills on delete cascade, name, amount_minor, position, created_at)`; `bill_item_claims(item_id → bill_items on delete cascade, bill_person_id → bill_people on delete cascade, primary key (item_id, bill_person_id))`. Amounts are in the bill's currency, like `meal_sen`. A member has a `bill_people` row once they tick something, as they do once they type a meal.
- **The arithmetic** is one pure function, `mealsFromItems(items, claims)`, with the claimants of each item in bill order. A test builds many random bills and checks the sum, the order of spare sen and agreement with `splitByMeal` after closing.
- **Recomputing.** After any change to items or ticks, `recomputeMeals` works out every meal from the items and ticks as stored, then writes only those that differ, applying §3.5. It is the single place a derived meal is written, so the invariant "a person with ticks has the meal their ticks give" holds after every rule; an integration test checks it after a run of mixed operations.
- **Rules** are in `src/lib/bills/items.ts`: `addItems`, `updateItem`, `removeItem`, `stopSplittingByItem`, `setClaims`, `readItemsFromReceipt`. They take the bill lock through `withBillLock` and need the bill open and `by_meal`. `enterMeal`, `enterMealFor`, `addGuest` (without a meal), `clearMeal`, `markNotOnBill`, `putBack` and `updateBill` gain the checks of §3.6 to §3.8.
- **Lines of items** are typed or pasted one per line, "Tom yum 38.00": the price is the last thing on the line, and may have a currency before or after it. A line that can't be read is named, and nothing is saved.
- **Limits.** 60 items a bill; a name of up to 60 characters; a price of at least one smallest unit.
- **Reading the receipt.** The reader gains `readItems`, asked in the same way as the total (the same time limit and fallback). The fake reader returns a list from `RECEIPT_FAKE_ITEMS`. The model is told to leave out totals, service charge, tax and rounding.
- **The page.** An "Items" section on an open by-meal bill: the list with who has ticked each; "What you had" for the viewer (a checklist and Save); for the payer and organiser, add, change and remove, read from the photo, stop splitting by item, and a checklist for each other person among their buttons. The meal form is replaced by the checklist while items exist.
- **Activity.** Setting up or changing the items is a line to the organiser (`bill_edited`, field "items"). A person's own ticks are the `meal_entered` line a typed meal is. Others whose meal moves hear nothing: it is in their bill and, if it needs approval, in the payer's To do.

## 6. How it ships

A plan in `docs/superpowers/plans/2026-12-08-split-by-item.md`: the arithmetic and its tests first, then the schema and rules with their integration tests, then the page and its browser tests, then the receipt reading, then the README and the full suites in light and dark. One commit per step, pushed to `claude/awesome-ride-gzmbea`.

## 7. Left to the builder

Wording of the new messages (plain, no assumed pronouns); where each control sits on the page; how the per-person checklist folds on a phone.
