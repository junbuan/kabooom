# Kabooom: bills in other currencies, settled in ringgit

**Status:** agreed in conversation on 6 Dec 2026. The owner chose to convert everything to ringgit ("we settle in RM"), and chose to have Kabooom fill in the day's rate while the payer can change the ringgit amount to match their bank. Items marked *(my call)* are decisions the owner hasn't made; they are for them to overrule.

**Builds on:**
- `2026-11-13-kabooom-bill-split-design.md` ("Bill split §n"): bills, meals, the split, and receipt reading (§8.2).
- `2026-11-15-kabooom-activity-account-history-design.md` ("Activity §n"): the lines that show amounts.

## 1. Intent

Kabooom assumes every bill is in ringgit. On a trip abroad that breaks: a Swiss hotel receipt (CHF 54.50) was read correctly by the receipt reader and then refused, because Kabooom would only take ringgit. Friends on a trip pay in francs, baht or yen but **settle up with each other in ringgit**. So a bill can be in another currency, Kabooom turns it into ringgit once, and from then on everything works exactly as it does today.

## 2. What the owner asked for and decided

1. **Multiple currencies:** "have multiple currencies".
2. **Decided:** convert everything to ringgit; the group settles in RM. Nobody owes anyone francs.
3. **Decided:** Kabooom fills in the day's exchange rate, and the person who paid can change the ringgit amount to match what their bank charged, any time before the bill closes.
4. **Agreed in the playback** (the owner said "looks good"):
   - A currency choice next to the total, ringgit by default, remembering the last currency used in that event *(proposed by me, agreed)*.
   - A photo of a foreign receipt fills in the total and its currency.
   - If no rate can be found, the payer types the ringgit amount *(proposed by me, agreed)*.
   - On a bill split by meal, everyone enters their meal in the bill's currency, since that's what's on the receipt, and Kabooom converts at the bill's rate *(proposed by me, agreed)*.
   - After that, everything is ringgit: shares, what you owe, payments, reminders, History. A foreign bill also shows its original amount on its page and in its Activity lines.

## 3. Goals, non-goals and anti-goals

**Goal:** a bill in any of the supported currencies can be added, split, closed and settled by phone or desktop, working without JavaScript like the rest of Kabooom, and a ringgit bill behaves exactly as before.

**Non-goals**
- Currencies beyond the ones in §6.1.
- Settling in a foreign currency, or anyone owing a foreign amount.
- More than one currency on one bill.
- A rate for a past date: the rate is today's when the bill is added, and the payer can correct the ringgit amount.
- Changing a bill's currency after it exists (§6.4).
- Converting "How to pay me" or anything else that isn't a bill.

**Anti-goals** (failures even if it technically works)
- **A foreign amount added into a ringgit sum.** Everything Kabooom adds up (Home, event totals, History, shares) must stay ringgit.
- **An amount wrong by a factor of 1,000.** "50.000" on an Indonesian receipt is fifty thousand, not fifty.
- **A rate that moves under people's feet.** The rate suggests the ringgit amount once. After that the stored ringgit amount changes only when the payer or organiser edits it.
- **Passing the rate off as what the bank charged.** The form says where the rate comes from and when, and invites the payer to change it.
- **A rate service that stops people adding a bill.** If it's down, the payer types the ringgit amount.
- **Sending anything but currency codes to the rate service.**
- **A form that loses what was typed** when the rate can't be found.

## 4. Constraints

- Same stack and hosting as now (Astro, Drizzle with Postgres, Vercel). No API key and no new account.
- The change to the database is additive: existing bills become ringgit bills untouched, and `total_sen` keeps meaning "the ringgit total".
- The split arithmetic (Bill split §7) is unchanged and still exact to the sen.
- Every existing test for ringgit bills passes unchanged.
- Everything works without JavaScript; with it, the ringgit amount fills in live.
- Copy never assumes anyone's pronouns.

## 5. Approaches

1. **The ringgit total stays the stored total; the foreign amount is an annotation.** A bill keeps `total_sen` (ringgit) and gains a currency and its total in that currency. Meals on a foreign bill are stored in that currency. Because each share is total × meal ÷ the sum of meals, only proportions matter, so the existing split runs on the ringgit total with meals as weights and needs no change. Closing, shares, payments, reminders, Home totals and History keep working as they are. **Chosen (the owner left the how to me), because anything that adds money up stays correct by default.**
2. **Store amounts in the bill's currency and add a ringgit column.** More natural to read, but every place that sums or settles would have to choose the right column. A missed place would silently add francs to ringgit.
3. **Store a rate per bill and compute ringgit from it.** The owner chose to type the ringgit amount the bank charged, so a stored rate would be derived from it, and two stored values for one fact can drift apart.

Rates come from the **Frankfurter** service (free, no key; it republishes the European Central Bank's daily reference rates). The alternative is a provider with 160+ currencies, which needs an account and a key; it can replace the service later without changing anything else.

## 6. Design

### 6.0 What is stored

- `bills.currency`: the currency code, default `MYR`.
- `bills.foreign_total`: the bill's total in its own currency, in that currency's smallest unit (§6.1); null for a ringgit bill.
- `bills.total_sen`: **unchanged, and always ringgit.**
- `bill_people.meal_sen`: a meal **in the bill's currency** (the same number as today for a ringgit bill).
- Nothing new is stored for the rate: it is `total_sen ÷ foreign_total` (scaled for decimals), worked out when shown.
- Migration: two added columns. Every existing bill is `MYR` with no foreign total.

### 6.1 Currencies

- **The list:** ringgit and the 29 others the European Central Bank publishes: AUD, BRL, CAD, CHF, CNY, CZK, DKK, EUR, GBP, HKD, HUF, IDR, ILS, INR, ISK, JPY, KRW, MXN, NOK, NZD, PHP, PLN, RON, SEK, SGD, THB, TRY, USD, ZAR. It is a fixed list in the code, not fetched, so the choice never changes under someone. A currency the service stops listing fails at the rate step and falls back to the payer typing ringgit.
- **Decimals** *(my call)*: JPY, KRW, ISK, IDR and HUF are entered and shown as whole numbers (the international standard gives IDR and HUF two decimals, but nobody prints them). Every other currency has two.
- **Entering an amount:**
  - Two-decimal currencies work as today ("12.50", "12,50").
  - Whole-number currencies take both "." and "," as thousands separators ("1,000" and "50.000" are one thousand and fifty thousand) and refuse a fractional part.
- **Showing an amount:** the code, then the amount: "CHF 54.50", "JPY 1,000". Ringgit stays "RM 54.50".

### 6.2 The rate

- **Source:** the Frankfurter service's latest rates, published each working day (on a weekend, the last working day's). A rate is ringgit per one unit of the currency; at about five significant digits it stays accurate to the sen even for rupiah.
- **Asked of Kabooom, not the service:** the browser asks `/api/rates` (signed-in people only), so the service never sees who is asking and Kabooom can keep the answer for an hour for everyone. The answer is the rate and its date, or "unavailable".
- **Time limit** of a few seconds and no retry; the fallback is §6.3's.
- **Rounding:** the ringgit amount is the foreign amount × the rate, rounded to the nearest sen.

### 6.3 Adding a bill

- **Form:** the Total has a currency choice beside it. Ringgit is first; the others read "CHF · Swiss Franc". *(Proposed and agreed:)* it starts on the currency of the event's most recent bill.
- **"In ringgit"** appears only when the currency isn't ringgit, under the Total:

```
Total        [CHF ▾] [54.50]
In ringgit   RM [267.30]
             Today's rate: 1 CHF = RM 4.9046 (European Central Bank, 4 Dec).
             Change it to what your bank charged.
```

- **With JavaScript:** the box fills in when the currency or total changes, until the person types in it themselves; after that it is left alone, except that choosing a different currency starts it afresh.
- **Without JavaScript, or if it was left empty:** on save, Kabooom looks up the rate itself.
- **If no rate can be found:** the form comes back holding everything typed, with this beside "In ringgit": "Couldn't look up today's rate. Type the amount in ringgit."
- **Checks:** the ringgit amount is at least RM 0.01 and within the existing limit (RM 99,999.99); the foreign total is above zero.
- **Who:** whoever can add a bill today.

### 6.4 Editing a bill

- **Who and when:** the payer or the organiser, while the bill is open (including after a reopen), as today.
- **The currency is fixed** *(my call)*: the edit page shows it but doesn't offer a choice. To change it, delete the bill and add it again; otherwise meals already entered would change meaning.
- **"In ringgit"** is editable and filled in with the stored amount. It is never left blank on an edit: if it is cleared, the form says "Enter the amount in ringgit." and keeps what was typed.
- **When the total changes** *(my call)*:
  - if the ringgit amount is left as it was, it is scaled at the bill's own rate;
  - if the person changed both, what they typed wins.
- **Meals** already entered must still fit under the new total, in the bill's currency, as today.
- **A closed bill** can't be edited until it is reopened, as today.

### 6.5 Meals, the split and settling

- **Entering a meal:** in the bill's currency, with the currency in the box's label ("Your meal (CHF)"). It may be at most the bill's total in that currency ("That's more than the whole bill."). "Left to assign" is shown in that currency.
- **Closing:** shares are worked out in ringgit with the existing method: each person's share = the ringgit total × their meal ÷ the sum of meals, to the sen. What is left after the meals (service charge, tax, rounding) is shared in proportion to what each person ate, as now, and the shares always add up to the ringgit total exactly. A bill split equally is unaffected.
- **From then on it is ringgit:** shares, "I've paid", "Got it", Remind, the daily reminders, Home's "You owe" and "Owed to you", the event totals and History.
- **A share on a closed foreign bill** reads "Your share RM 98.09 · from your meal of CHF 20.00". The ringgit bill's "(meal RM 40.00 + RM 3.20 of the rest)" can't be used, because it subtracts one currency from another.

### 6.6 What people see

- **Lists** (event page, Home, History): "Berghotel · CHF 54.50 (RM 267.30) · paid by Aina".
- **The bill page:** "CHF 54.50 · RM 267.30", with "1 CHF = RM 4.9046" under it, worked out from the two amounts (for a currency worth under RM 0.01 a unit, per 100 or per 1,000 units, so the figure is readable).
- **Activity** (no new kinds; their details gain the currency):
  - bill added: "Aina added Berghotel (CHF 54.50 · RM 267.30) to Swiss trip."
  - bill edited: "total CHF 54.50 → CHF 60.00; in ringgit RM 267.30 → RM 294.28"
  - meals: "You entered CHF 20.00 for your meal on Berghotel."
  - payments and reminders: in ringgit, as now.
  - Lines written before this ships have no currency and read as ringgit, which is what they were.
- **Meals wherever they're shown** (the bill page, "Waiting for approval", the Approve and Send back lines) are in the bill's currency. That includes Activity's To do: "Fariq entered CHF 20.00 on Berghotel".
- **Emails:** reminders list ringgit shares, as now.

### 6.7 Receipt reading

- The reader is asked for the currency as an ISO code and returns the total in that currency's units with its code.
- **A supported currency:** fills the Total and the currency choice (and so the ringgit amount), and the shop's name: "Read CHF 54.50 at Berghotel Grosse Scheidegg. Check it before saving."
- **A currency not on the list:** nothing is filled in and the form says "This receipt is in NOK, which Kabooom can't convert yet. Type the total in ringgit." (This replaces today's misleading "Couldn't read this receipt" for that case.)
- **Not a receipt, or no usable total:** "Couldn't read this receipt — type the total." as today.

### 6.8 Copy (new strings)

| Where | Copy |
|---|---|
| Add and edit bill | "In ringgit" · "Today's rate: 1 CHF = RM 4.9046 (European Central Bank, 4 Dec). Change it to what your bank charged." · "Couldn't look up today's rate. Type the amount in ringgit." |
| Meals | "Your meal (CHF)" |
| Bill page | "CHF 54.50 · RM 267.30" · "1 CHF = RM 4.9046" · "Your share RM 98.09 · from your meal of CHF 20.00" |
| Receipt | "This receipt is in NOK, which Kabooom can't convert yet. Type the total in ringgit." |
| Activity | the lines in §6.6 |

## 7. Order of work (each part ships live when its tests pass)

1. **Currencies and rates:** the currency list, amount reading and showing, and the rate lookup with `/api/rates`. Nothing shows yet.
2. **Foreign bills:** the two new columns, adding and editing with the ringgit amount, meals in the bill's currency, the bill page, lists and Activity wording.
3. **Receipts:** other currencies read from a photo, and the new messages.

## 8. Left to the builder

- Layout and CSS of the new field and the currency choice; how the form script fills the ringgit box.
- How the rate is held and rounded in code (exactly, to the nearest sen), and the cache.
- The limit on a foreign total (positive, below a billion of its smallest unit); the ringgit limits are the real guard.
- Wording of lines within the patterns in §6.6; how `details` carries the currency.
- Test file layout.
