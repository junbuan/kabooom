# Kabooom — Bill split design (with the slice of events it needs)

- **Date:** 2026-11-13
- **Status:** Approved by the owner, 2026-11-13
- **Builds on:** the foundation (look, motion, sign-in, account) and the approved Phase 1 spec, `docs/superpowers/specs/2026-11-12-kabooom-phase-1-design.md` (cited below as "Phase 1 §n").

## 1. Summary

The owner asked for the hardest function first. That is the bill split:

1. Someone photographs the receipt, and Gemini reads the total.
2. Everyone in the event enters what their own meal cost.
3. Whoever paid the bill approves each entry, and approved meals come off the pool.
4. When everyone is accounted for, the bill closes, and what is left (service charge, tax, rounding, a discount) is shared by what each person ate.
5. Everyone sees what they owe and to whom, and marks it paid.

A bill needs an event and people in it, so this also builds the smallest useful slice of events: create an event, invite friends by email, and they join by opening the link.

## 2. Brief

### 2.1 In the owner's words

- "for bill spliting, it would scan the receipt and analyze the total cost, and everyone that joined the event would have their names listed, and each person can enter how much their meal cost and it would minus from the total cost, after entering the cost of ur own meal, the organizer would have to approve first to minus it off from the pool"
- "do what u think is the hardest function in the website first"
- The poster shows several bills per outing, each "paid upfront by" someone, an "Equal Split" label, a "Proof" button, and "Gemini OCR". Its pitch: "Every cost split fairly, so nobody chases anyone for money."

### 2.2 Decided by the owner

| Question | Answer |
|---|---|
| How is what's left after the meals divided (service charge, tax, rounding)? | By what each person ate |
| Who approves the meals on a bill that someone other than the organiser paid? | The person who paid. The organiser can step in |
| How is the receipt read? | Gemini reads the photo |

### 2.3 Calls already put to the owner, not objected to

- Build a thin slice of events first: create, invite by email, join by link. RSVP, categories, the Drive link and the rest of Phase 1 come after.
- Anyone in an event can add a bill they paid. People owe their share to whoever paid.
- A bill can be switched to split equally, for shared dishes such as a steamboat.
- The payer or the organiser can enter a meal for someone, or mark someone as not on the bill.
- Amounts are exact to the sen, and the shares always add up to the receipt total.
- A discount (a bill that comes to less than the meals) is shared the same way as service charge.
- Receipt photos are shrunk on the phone and kept with the bill as proof, in the database.

### 2.4 Calls made while writing this (for the owner to check)

- **People not on Kabooom can be put on a bill by name**, with their meal, by the payer or the organiser. Otherwise their meal would land in "what's left" and be paid for by everyone else.
- **Settling up:** after a bill closes, each person taps "I've paid", and the payer taps "Got it". The payer can also mark someone paid directly, for cash.
- **"How to pay me":** a short note on the Account page (for example a DuitNow number), shown to the people who owe you.
- **Everyone in the event sees every bill**, every meal amount and the receipt photo. These are friends splitting a bill; openness is the point.
- **A bill closes when its payer (or the organiser) presses "Close bill"**, which becomes possible once everyone is accounted for. It does not close by itself.
- **No emails about bills in this step.** The event page shows what is waiting for you. Reminders are Phase 4.
- **The add-bill screen says "Receipt photos are read by Google Gemini."** On the free tier Google may use what is sent to improve its products.

### 2.5 Calls settled after a builder's read-through (for the owner to check)

- **"Joined" means the person said yes.** The owner's words are "everyone that joined the event". Opening an invitation link and signing in joins. Someone whose account was attached without opening a link sees the event under Invitations, with a **Join** button. Only people who have joined are listed on bills and can see them.
- **A failed invitation email can be retried** from the organiser's invite list, by a "Not sent · Retry" button. Without it, a failed invitation could never be fixed in this step.
- **The payer may be off the bill**, for example when they paid but didn't eat. They then have no share, and everyone on the bill owes their share to them.
- **The total cannot drop below any single meal.** An edit that would do so is refused with a message saying whose meal it is.
- **People can clear their own entry**, which returns it to Not entered, as well as change it.
- **Every change to a bill locks that bill** for the length of the change, so closing, reopening, paying and entering meals never interleave.
- **Event tiles are plain** in this step: the foundation's lift and its card-to-page morph, but no covers or category icons yet.

## 3. Goals, non-goals, anti-goals

**Goals**
- A group goes from a receipt photo to "who owes whom" without a calculator or a spreadsheet.
- Nobody's share changes without the payer's say.
- The arithmetic is exactly right to the sen, every time.
- It works one-handed on a phone at the restaurant table.

**Not in this step** (later): splitting item by item from the receipt's lines; reducing debts across bills to the fewest payments; reminders; payment QR codes; uploading transfer slips; currencies other than MYR; email notifications about bills; and the rest of Phase 1 (RSVP answers, categories and covers, the Drive link, editing or cancelling events, resending or removing invitations).

**Anti-goals** (a failure even if everything else works)
- Shares that do not add up to the receipt total, or a sen that appears or vanishes.
- A closed bill's shares changing without the payer reopening it.
- A failed or slow scan blocking the bill. Typing the total must always work.
- Anyone seeing an event's bills without being in that event.

## 4. Approaches considered

| Decision | Options | Chosen | Why |
|---|---|---|---|
| Build order | (a) Thin slice of events, then the bill split. (b) All of Phase 1's events, then the bill split | (a) | The owner asked for the hardest function first; (b) delays it by a full plan |
| Reading the receipt | (a) Gemini reads the photo on the server. (b) The phone reads it with in-browser OCR | (a), owner's pick | Accurate on crumpled and thermal receipts, free tier fits a group of friends, and the poster names it. (b) is free and private but slow, a large first download, and misreads totals |
| Keeping the photo | (a) In Postgres. (b) A separate file store (Vercel Blob) | (a) | No extra service or setup step. Shrunk photos are about 300 KB, and Neon's free 1 GB holds a few thousand |
| Scan step | (a) Stateless: scanning returns a reading and stores nothing; the photo is uploaded again with the saved bill. (b) Store on scan, then link to the bill | (a) | No orphaned photos from abandoned scans, and no clean-up job. The cost is uploading about 300 KB twice |

## 5. Events (the thin slice)

This slice builds Phase 1's tables in full, so the rest of Phase 1 later adds screens, not tables.

| Part | Behaviour | Source |
|---|---|---|
| Tables | `events`, `participants`, and `email_log.participant_id`, exactly as Phase 1 §6.2–6.4 | Phase 1 |
| Create | Title (1–80 characters), date and time (Malaysia time), place (1–120). Category defaults to `other`; description, Drive link and cancelling are not shown yet. The creator is the organiser (`role: host`) | Phase 1 §7.1, reduced |
| Invite | Organiser only. Up to 20 addresses per submission, 50 people per event, 100 invitation emails per organiser per day. Each address gets the invitation email from Phase 1 §9. An address that already has an account is attached at once. An invitation whose email failed, or is still sending after two minutes, shows "Not sent" with a **Retry** button that follows Phase 1's resend rules (a new token, counted toward the daily limit) | Phase 1 §7.2 `inviteByEmail`, `resendInvite` (failed rows only) |
| Join | `/invite/[token]` and linking by email on every sign-in, as Phase 1 §7.2 (`openInvite`, `linkInvitesForUser`), including the "used", "invalid" and cancelled-link pages. **In addition:** whenever `openInvite` ends in `ok`, the person has joined, so their `answer` becomes `going` (with `answered_at`) if it was `invited`. The organiser is `going` from the start. A person attached without opening a link (an existing account, or linked by email) sees the event under Invitations with a **Join** button, which also sets `going` | Phase 1 §7.2, §10.8 |
| Members | A member is a participant who has joined (`answer` is `going`). Members see each other's names and the bills. Someone invited but not yet joined sees only the event's title, date and time, place, and the **Join** button. Only the organiser sees invited email addresses | Phase 1 §7.1 member view |
| Your events | The home page has three groups: Invitations (not yet joined, each with **Join**), Upcoming (soonest first) and Past (most recent first). Tiles are plain, with the foundation's lift and its card-to-page morph on the title; no covers or category icons yet | Phase 1 §7.1 home groups, §10.5 reduced |
| Event page | Title, date and time, place, members, the organiser's invite box, and the bills section (§9) | Phase 1 §10.7, reduced |
| Nav | Adds the **New event** item (a plus icon) between Events and Account | Phase 1 §10.2 |
| Privacy | Anyone not invited to the event gets the 404 page for it. Anyone who hasn't joined gets the 404 page for its bills and photos | Phase 1 §15 |

"Maybe" and "Can't go" arrive with RSVP. Until then, joining is the only answer. When RSVP ships, only people answering "Going" stay listed on new bills.

## 6. Bills: how they behave

### 6.1 Adding a bill (any member)

1. "Add a bill". Optionally take or choose a photo. The phone shrinks it (§8.1), then Gemini reads the total and the shop name, which takes about 2–5 seconds. The form fills in, and the person checks and corrects it.
2. The fields:
   - **What it was:** 1–80 characters, prefilled with the shop name.
   - **Total:** RM 0.01 to RM 99,999.99.
   - **Paid by:** the person adding it. The organiser can pick another member.
   - **Split:** "by what each person ate" (the default) or "equally".
3. Save, and the bill page opens.

If Gemini cannot read it, the form says "Couldn't read this receipt — type the total." That covers: no key set, Google's daily limit reached, an unclear photo, or no answer within 20 seconds. The photo stays attached.

### 6.2 Who is on a bill

- Every member of the event (everyone who has joined, §5), while the bill is open. Someone who joins later appears on open bills as "Not entered".
- Plus anyone the payer or the organiser adds by name as **not on Kabooom** (1–50 characters, up to 10 per bill).
- The payer or the organiser can mark anyone **Not on this bill**, and put them back.
- Closing the bill freezes the list.

### 6.3 Entries and statuses (split by what each person ate)

| Status | Meaning | Next |
|---|---|---|
| Not entered | No amount yet | The person enters an amount, which becomes Waiting. The payer or organiser can enter it for them, which becomes Approved |
| Waiting | The person entered an amount | The payer or organiser approves it or sends it back |
| Approved | Counted: it comes off the pool | A change by the person sends it back to Waiting |
| Sent back | Returned, with an optional note of up to 120 characters ("you also had the drink") | The person enters a new amount |
| Not on this bill | Pays nothing on this bill | The payer or organiser can put them back |

- An amount entered by someone who may approve on that bill (the payer, or the organiser) is approved at once. This includes their own.
- While the bill is open, a person can change their own entry or clear it. A Waiting entry stays Waiting; an Approved entry goes back to Waiting; a cleared entry returns to Not entered.
- A meal is RM 0.00 to the bill's total. A meal larger than the whole bill is refused as a typo.
- People not on Kabooom have no account, so their entries are always made by the payer or the organiser, and are approved.

### 6.4 The pool

- **Left in the pool** = total − approved meals. It is shown on the bill page; a negative pool reads as "RM x over the bill".
- **Waiting for approval** = the sum of waiting meals.
- When approved meals add up to more than the total, the bill page warns the payer before closing, but does not block it: the shares are then scaled down proportionally, the same as a discount.

### 6.5 Split equally

- Nobody needs to enter anything. Everyone on the bill who is not marked "Not on this bill" shares the total equally.
- Switching a bill between the two modes keeps entries and "Not on this bill" marks; equal mode ignores the meal amounts.

### 6.6 Closing, reopening, deleting

| Action | Who | Allowed when |
|---|---|---|
| Close | Payer or organiser | Open. **By meal:** everyone on the bill is Approved or Not on this bill, and approved meals add up to more than zero. **Equally:** at least one person is on the bill |
| Reopen | Payer or organiser | Closed, and nobody other than the payer has tapped "I've paid" or been marked paid. Reopening discards the shares |
| Delete | Payer or organiser | Open only. Deletes the bill, its entries and its photo, after a confirmation |

Closing computes the shares (§7) and stores them, so later changes to the event never alter a closed bill.

### 6.7 Settling up (closed bills)

| Share status | Shown to the person who owes | Shown to the payer | Next |
|---|---|---|---|
| Owed | "You owe Aina RM 59.89", the payer's "How to pay me" note, and an **I've paid** button | "Unpaid" | **I've paid** → Says paid. The payer's **Mark paid** → Paid |
| Says paid | "Waiting for Aina to confirm" | "Jun Hao says they've paid", with **Got it** and **Not yet** buttons | **Got it** → Paid. **Not yet** → Owed |
| Paid | "Paid" | "Paid" | — |

- The payer's own share is Paid from the start: they paid the bill.
- The payer may be marked Not on this bill, for example when they paid but didn't eat. They then have no share, and everyone on the bill owes their share to them.
- A person not on Kabooom can only be marked paid by the payer or the organiser.
- The organiser can do anything the payer can on any bill.

### 6.8 Edits while open

The payer or the organiser can change the description, total, photo, payer and split mode while the bill is open. Entries and approvals stay, and the pool updates.

- The total cannot drop below any single meal on the bill. Such an edit is refused with "Fariq's meal (RM 50.00) is more than that. Send it back first."
- Changing the payer keeps every approval. The new payer approves from then on, and becomes the person owed when the bill closes.

### 6.9 The event page's bill list

Each bill shows its description, total, payer and status, plus your position:

| Situation | Your position line |
|---|---|
| By-meal bill, you haven't entered | "Enter your meal" |
| Your meal is waiting | "Waiting for approval" |
| Your meal was sent back | "Sent back: …" with the note |
| You paid the bill | "N meals waiting for you" or "Ready to close" |
| Closed, you owe | "You owe Aina RM 59.89" |
| Closed, settled | "Paid" |

Under the list: **You owe RM x · Owed to you RM y**, summed over closed bills. It is not netted across bills: that is the later "fewest payments" work.

### 6.10 Account: how to pay me

A text field of up to 200 characters, for example "DuitNow 012-345 6789 · Maybank 1140 1234 5678". It is shown on closed bills to the people who owe you. It is stored in a `profiles` table (§10), not in the sign-in library's `user` table.

## 7. The arithmetic

All amounts are whole numbers of sen. The total is at most 9,999,999 sen, so every product below (at most 10^14) is exact in JavaScript numbers. No floating point is used anywhere in a share.

**Reading amounts typed by people.** Accept `12`, `12.5`, `12.50`, `RM 12.50`, `RM12.50` and `1,234.50`, with any case and surrounding spaces. Refuse negatives, more than two decimal places, other characters and empty values. Display amounts as `RM 1,234.50`.

**By what each person ate.**
- Let T be the total and m_i each approved meal on the bill (people marked not on the bill are excluded). Let M = Σ m_i, which is greater than 0.
- Each exact share is T × m_i / M. This shares T − M (service charge, tax, rounding, or a discount when negative) in proportion to the meals. Someone whose meal is 0 pays 0.
- Rounding:
  1. Each share starts at floor(T × m_i / M).
  2. The sen still missing, T − Σ floors, go one each to the largest remainders, (T × m_i) mod M.
  3. Ties go to the larger meal, then to whoever is listed first on the bill.
- The bill's list order is: the organiser first, then members in the order they were invited, then people not on Kabooom in the order they were added.
- Worked example, used throughout this document:

| Person | Meal | Exact share | Rounded share |
|---|---|---|---|
| Aina (paid) | RM 60.00 | 71.8696 | **RM 71.87** |
| Fariq | RM 50.00 | 59.8913 | **RM 59.89** |
| Jun Hao | RM 50.00 | 59.8913 | **RM 59.89** |
| Mei | RM 40.00 | 47.9130 | **RM 47.91** |
| Uncle Lim (not on Kabooom) | RM 30.00 | 35.9348 | **RM 35.94** |
| **Total** | RM 230.00 | | **RM 275.50** |

  The bill total is RM 275.50, so RM 45.50 is shared by meal. The floors add up to 27,548 sen; the two missing sen go to the largest remainders, Aina's and Uncle Lim's.

**Equally.** Each exact share is T / n for the n people on the bill. Use the same rounding; ties go to whoever is listed first. For example, RM 100.00 among three people is RM 33.34, RM 33.33 and RM 33.33.

## 8. Reading the receipt

### 8.1 On the phone

- The add-bill page shrinks the chosen photo in the browser:
  - Longest side at most 1,600 px, re-encoded as JPEG at quality 0.8.
  - If the result is still over 1 MB, lower the quality in steps.
  - Re-encoding also turns iPhone HEIC photos into JPEG wherever the browser can display them.
- Without JavaScript, the form still works: the photo is uploaded as it is (at most 1.5 MB) and the total is typed. Scanning needs JavaScript.

### 8.2 On the server

| Step | Behaviour |
|---|---|
| Accept | A member's photo, at most 1.5 MB. Check by its first bytes that it is JPEG, PNG or WebP; never trust the declared type |
| Ask Gemini | Send the image with an instruction to return JSON: the final amount payable (after service charge, SST and rounding adjustment), the currency, and the shop name. Use the API's JSON-schema output mode |
| Check the answer | The currency must be MYR or missing, and the total must parse to a valid amount (§7). Anything else counts as unreadable |
| Time limit | Give up after 20 seconds |
| Failure | No key, Google refuses (quota, 429), a timeout, or an unreadable answer: the reading is empty and the form says to type the total. The one retry (added 2026-11-18, the owner's call): when the model is overloaded (Google says it's busy, 503, or the first try gives no answer in 8 seconds), `gemini-3.5-flash-lite` is asked at once, then the main model again after a pause, all within the same time limit |
| Store | Nothing. The scan is stateless (§4) |

### 8.3 Configuration

| Setting | Meaning |
|---|---|
| `GEMINI_API_KEY` | Required to scan. A free key from Google AI Studio. Without it, the scan button is hidden and people type the total |
| `GEMINI_MODEL` | Optional. The default is the current stable Flash model on Gemini's free tier. Google's pages currently show both `gemini-3.5-flash` and `gemini-3.6-flash`, so confirm the exact ID and its free-tier eligibility when planning. If the model isn't available on the key, Google's error counts as a failed reading like any other, and the live test (§13) shows it |
| `RECEIPT_FAKE_TOTAL` | Development and tests only. A fake reader returns this total and the shop name "Test Restaurant". Refused on Vercel, like `MAIL_CAPTURE_DIR` |

The SDK is `@google/genai` (3.x). Like the mailer, the reader sits behind a small interface with a Gemini implementation and a fake.

### 8.4 Serving photos

`/events/[id]/bills/[billId]/photo` serves a bill's photo to the event's members only, with its stored content type, `Cache-Control: private, max-age=3600` and `X-Content-Type-Options: nosniff`.

## 9. Screens

**Event page.** The bills section sits above the members.

```
‹ Back
Steamboat Night with the Gang
Sat 31 Oct · 7:00 PM · Haidilao SS15

Bills                                    + Add a bill
┌──────────────────────────────────────────────────┐
│ Haidilao SS15 · RM 275.50 · paid by Aina         │
│ Closed · You owe Aina RM 59.89                   │
├──────────────────────────────────────────────────┤
│ Boba run · RM 96.00 · paid by Fariq · equally    │
│ Open · Waiting for Fariq to close                │
└──────────────────────────────────────────────────┘
You owe RM 59.89 · Owed to you RM 0.00

Members (4)                        Invite by email
Aina (organiser) · Fariq · Mei · You
```

**Bill page, open, as the payer.**

```
‹ Steamboat Night
Haidilao SS15                            RM 275.50
Paid by you · Split by what each person ate · Open
[ Receipt photo ]                  [ Edit ] [ Delete ]

Left in the pool       RM 45.50
Waiting for approval   RM 50.00

You (Aina)   RM 60.00   Approved
Fariq        RM 50.00   Waiting       [Approve] [Send back]
Jun Hao      RM 50.00   Approved
Mei          —          Not entered   [Enter for them] [Not on this bill]
Uncle Lim    RM 30.00   Approved · not on Kabooom
+ Add someone not on Kabooom

[ Close bill ]  available once everyone is approved or not on this bill
```

**Bill page, closed, as Jun Hao.**

```
Haidilao SS15 · RM 275.50 · paid by Aina · Closed
Your share   RM 59.89   (meal RM 50.00 + RM 9.89 of the rest)
How to pay Aina: DuitNow 012-345 6789
[ I've paid ]

Everyone:  Aina RM 71.87 · Fariq RM 59.89 · Jun Hao RM 59.89
           Mei RM 47.91 · Uncle Lim RM 35.94
```

The layout follows the foundation's look: tiles, Bree Serif headings, the RM amounts set in tabular figures, and a bottom nav on phones. Every action needs at most two taps, and the meal field opens the phone's number pad (`inputmode="decimal"`).

## 10. Data

New tables, in addition to Phase 1's `events` and `participants`. Ids are text unless noted; times are `timestamptz`.

| Table | Columns | Notes |
|---|---|---|
| `bills` | `id`; `event_id` → events, cascade; `payer_participant_id` → participants; `created_by_participant_id` → participants; `description` (1–80); `total_sen` integer (1–9,999,999); `split_mode` `by_meal` or `equal`; `status` `open` or `closed`; `closed_at`; `created_at`; `updated_at` | Index on `event_id`. At most 50 bills per event |
| `bill_photos` | `bill_id` primary key → bills, cascade; `content_type`; `data` bytea; `size_bytes` integer; `created_at` | Kept apart so that reading bills never loads photos |
| `bill_people` | `id`; `bill_id` → bills, cascade; `participant_id` → participants, nullable; `guest_name` (1–50), nullable; `meal_sen` integer, nullable; `status` `not_entered`, `waiting`, `approved`, `sent_back` or `not_on_bill`; `note` (0–120), nullable; `entered_by_participant_id`, nullable; `decided_by_participant_id`, nullable; `created_at`; `updated_at` | Exactly one of `participant_id` and `guest_name` is set. Unique `(bill_id, participant_id)` where it is set. Rows for members are created on their first entry or mark; a member with no row is "Not entered". At most 10 guests per bill |
| `bill_shares` | `bill_person_id` primary key → bill_people, cascade; `bill_id` → bills, cascade; `amount_sen` integer; `payment_status` `owed`, `says_paid` or `paid`; `says_paid_at`; `paid_at`; `paid_by_participant_id` | Written when the bill closes and deleted when it reopens. Closing first creates `bill_people` rows for members who have none (equal mode) |
| `profiles` | `user_id` primary key → user, cascade; `pay_details` (0–200); `updated_at` | "How to pay me" |

## 11. Rules

All rules live in rules modules (Phase 1 §5.2): each function takes the database and the acting user, and checks permission and state on the server. Anyone who hasn't joined the event gets `NotFound` for its bills.

Every rule that changes a bill, its people or its shares runs in one transaction that first locks the bill's row (`SELECT … FOR UPDATE`) and then re-checks the state. So closing, reopening, paying and entering meals never interleave. A group's bills see little contention, so the cost is negligible.

| Function | Who | Checks |
|---|---|---|
| `addBill` | Any member | Fields (§6.1). Payer is the actor unless the organiser picks another member. Photo checks (§8.2). 50 bills per event |
| `updateBill` | Payer, organiser | Open. The total is not below any single meal (§6.8) |
| `deleteBill` | Payer, organiser | Open |
| `enterMeal`, `clearMeal` (own) | A member on the bill | Open; by-meal mode; amount (§6.3). Approved at once when the actor may approve |
| `enterMealFor`, `addGuest` | Payer, organiser | Open. Approved at once. 10 guests per bill |
| `approveMeal`, `sendBack` | Payer, organiser | Open; the entry is Waiting **and its amount is still the one the approver saw**. Otherwise `Conflict`: "Fariq changed this meal. Check it again" |
| `markNotOnBill`, `putBack` | Payer, organiser | Open |
| `closeBill` | Payer, organiser | §6.6. Re-check, compute (§7), write the shares, set closed |
| `reopenBill` | Payer, organiser | §6.6 |
| `joinEvent` | An invited person | Their participant row is attached to them and its answer is `invited`. It becomes `going` |
| `retryInvite` | Organiser | The invitation's email status is `failed`, or `pending` for over two minutes. Follows Phase 1's resend rules |
| `markIPaid` | The person who owes | Closed; their share is Owed |
| `confirmPaid`, `markPaid`, `notYet` | Payer, organiser | Closed; the share's status allows it (§6.7) |
| `setPayDetails` | Anyone signed in | 0–200 characters |

Errors reuse Phase 1 §7.4: `Validation`, `NotFound`, `Forbidden` (shown as 404), `LimitExceeded`, `Conflict`.

## 12. When things go wrong

| Situation | What people see |
|---|---|
| An amount is not a valid amount | A message beside the field, and nothing typed is lost |
| The bill was closed or changed meanwhile | The bill page reloads with a short notice |
| A meal changed while someone was approving it | "Fariq changed this meal. Check it again", and nothing is approved |
| The receipt can't be read | "Couldn't read this receipt — type the total"; the photo stays |
| The photo is too large, or not an image | "That photo can't be used. Try another" |
| Someone opens an event or bill they're not in | The 404 page |

## 13. Testing

| Layer | Covers |
|---|---|
| Unit | Reading and showing amounts. The split: the worked example in §7, equal split, ties, a discount, a zero meal; and property tests over thousands of random bills checking that the shares always sum to the total, never go negative, and that a larger meal never pays less. Parsing Gemini's answer |
| Integration (real Postgres) | Every rule in §11, including permissions for the payer, the organiser, other members and outsiders. Close, reopen and delete; the approve-a-changed-meal conflict; two closes at once; invitations and joining (Phase 1 §7.2) |
| Browser, phone and desktop | The whole loop with the fake reader: create an event → invite → a second person joins → add a bill from a photo → members enter meals → the payer approves → close → the shares match the worked example → "I've paid" → "Got it". Also: split equally, someone not on Kabooom, sent back, reopen, a non-member gets 404, and the accessibility scan on every new screen |
| Gemini, live | One test, skipped unless `GEMINI_API_KEY` is set, that reads a committed sample receipt image and checks the total |

## 14. Setup for the owner

One new step in the README: create a free API key in Google AI Studio, and add it to Vercel as `GEMINI_API_KEY`. `.env.example` lists `GEMINI_API_KEY`, `GEMINI_MODEL` and `RECEIPT_FAKE_TOTAL`.

## 15. Left to the builder

- The component breakdown and the exact layout within the Kabooom look.
- The wording of Gemini's instruction and the exact JSON schema.
- How the photo is shrunk (canvas or `createImageBitmap`).
- Whether actions or API routes carry each operation. Pages stay plain form posts wherever JavaScript isn't needed.

## 16. Done means

- [ ] An organiser creates an event, invites two friends by email, and both join through their links.
- [ ] Someone invited with an existing account sees the event under Invitations, can't see its bills until they tap **Join**, and is listed on bills after joining.
- [ ] A failed invitation email can be retried.
- [ ] A member photographs a receipt and the total and shop name appear (fake reader in tests; real Gemini with a key).
- [ ] Without a key, or when reading fails, the total can be typed and the photo is still kept.
- [ ] Members enter their meals; the payer approves or sends back; the pool updates.
- [ ] The payer adds someone not on Kabooom, and marks a member as not on the bill.
- [ ] Closing produces the worked example's shares exactly, and the shares always sum to the total.
- [ ] Split equally works, with the extra sen going to whoever is listed first.
- [ ] A person who owes sees the payer's "How to pay me" note, taps "I've paid", and the payer confirms.
- [ ] A closed bill reopens only before anyone has paid.
- [ ] People outside the event get 404 for it, its bills and its photos.
- [ ] Every new screen passes the accessibility scan at phone and desktop sizes, and all tests pass.
