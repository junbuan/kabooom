# Kaboom

Kaboom is a free web app that helps friends organise outings: plan it, split it, settle it.

What works today:

- **Sign-in** with Google or an emailed code, a display name, and an account page. The code signs you in as soon as its six digits are in (typed, pasted or filled in from Mail), with no tap on Sign in; seven digits, or a code already refused, are never sent by themselves, as each code allows three tries. **Download my data**, on the Account page, saves everything Kaboom keeps about you in one JSON file (your account and settings, your events, your share of each bill, your notifications and the emails sent to you; nothing that is anybody else's). **Delete account** is there too: it asks twice, and is refused (with each event linked) while you organise an event other people are in, or a bill still ties you to money; otherwise your events that nobody else is in are deleted, you leave the rest, and your details, sign-ins and notifications are removed. What you took part in stays for the others, with "Former member" where your name was.
- **Home.** What's coming up, the bills waiting on you (with what you owe and are owed) and invitations to answer, on one page. An event within a week says **Today**, **Tomorrow** or **In 3 days** on its tile (counted in Malaysian calendar days).
- **Events.** Create an event with a place and a start date, plus an optional end date and times: a dinner from 7 PM to 10 PM, or a trip from Friday to Sunday. Add a **Plan** for the itinerary; its web links can be opened, and a trip over several days offers **Add a heading for each day** ("Day 1 · Fri, 4 Dec"). The place opens a map search, **Directions** opens it in Google Maps, Waze or Apple Maps or copies the address, and a member can **Add to calendar** (an .ics file) or open it in **Google Calendar** once the date is set. Once it is over the organiser can add a link to the **Photos** (a Google Photos or iCloud album): everyone in the event is told and gets an **Open the photos** button; Kaboom keeps no photos itself. The organiser can edit the event, **cancel** it (everyone is told, it takes no more answers or invitations, and its bills can still be settled), or **hand it over** to a member who is Going. Past events wear an **Ended** tag. Links under an event's title jump to its **Updates**, **Photos**, **Plan**, **Bills**, **Members** and **Invite** sections, whichever it has. New event has a **Cancel** link, like Edit event. Home shows what's coming up, including anything happening now; the Events page keeps the **History**, where the most recent past event shows who was there, what was spent and where you stand, and **Show older** adds 30 more at a time. Invitations you haven't answered are on Events too, as on Home.
- **Search.** The search box on the Events page (and `/search`) finds the events you are in or invited to by name, place or plan (the plan only once you have answered, as it is only shown then), and the bills of the events you have answered by what they were for. Two letters at least; case is ignored; it shows only what you could already open.
- **Answer by.** An event can have an **Answer by** date, set on its form: the event page says "Answers wanted by Fri, 5 Dec" ("Please answer by" to someone who hasn't answered), and the day before, the daily job emails each invited person with an account who still hasn't answered, once. People invited by email who have no account yet are not emailed by it (their invitation is in their inbox; **Nudge everyone** sends a new one), and neither is anyone who turned notice emails off.
- **Plan again.** **Plan again**, on any event you're in, opens New event filled in with that event's name, place, plan and times. **Same day next week** and **Same day next month** each fill in the date in one tap (a trip keeps its length), or pick your own. The old event's organiser can also tick **Email an invitation to the N people from it** (those who were Going or Maybe, up to 20 at a time); nothing is sent unless it is ticked, and the box shows names, never addresses.
- **Answers.** Everyone invited answers **Going**, **Maybe** or **Can't go**, and can change their mind at any time. A line under the event's title says who is coming ("6 going · 2 maybe · 5 waiting"), without names; the organiser, who is always going, has no answer to give, so that section says "You're organising". The event page groups people by answer (a group of more than 12 shows its first 10 and folds the rest behind **Show N more**); bills list the people going.
- **Date voting.** Not sure of the date? The organiser offers up to 6 dates, everyone ticks **I can make it** on the ones that work, and the organiser picks one. The page shows which date leads, how many have voted and who hasn't yet (the organiser can **Nudge the ones who haven't voted**: one email each, once a day at most; anyone who muted the event or turned notice emails off is left alone), and asks before it ends the vote or drops a date that has ticks. Until then the event reads "Date to be decided".
- **Inviting.** Invite friends by email (the invitation is in English, with the same message in Bahasa Malaysia beneath it), or copy the event's **invite link** into WhatsApp, Telegram or any other app: anyone with it joins after signing in. Opening the link shows who invited you, when and where, how many are going (a number, never names) and the three answers: tap one, sign in (Google or a 6-digit code, no password) and you are in with that answer, with no second tap. The answer waits in your browser for an hour, for that one invitation, never in the link, so opening an address joins nobody; without scripts the answers are links to sign-in and you tap again after. **Send on WhatsApp** opens WhatsApp with a ready-made message (who invited you, what, when, where, and the link) for the organiser to send to whoever they choose; Kaboom sends nothing itself. **Copy link**, **Share…** (where the phone has it) and the message itself, under **What the message says** with **Copy message**, are there too. A brand-new event puts **Invite your friends** first. The organiser can **resend** an invitation (10 minutes apart, with a new link), take one back, or **nudge everyone** who hasn't answered, and can reset the link if it spreads too far. A switch on Edit event, **Members can share the invite link**, shows every member the link too (never the email form), for a big group.
- **Bill split.** Anyone in the event adds a bill, optionally from a receipt photo that Google Gemini reads. Everyone enters what they ate, as one amount or a sum (**18.90 + 6.50 + 3** saves RM 28.40; on a phone, the **+** key beside the box types the plus, and a line under it says what the sum comes to); the person who paid (or the organiser) approves each meal. The service charge, tax and rounding are shared in proportion to what each person ate, exactly to the sen. Once the bill is closed, everyone sees their share, the payer's "How to pay me" note (several lines, up to 600 characters) and payment QR code, and an **I've paid** button, which can carry a photo of the **transfer slip** for the payer to match against their bank (the payer sees it until they answer, then it is deleted). The payer can **Approve all waiting** meals in one tap, send a nudge to someone who hasn't entered a meal, **remind everyone unpaid**, and copy a message for a guest who isn't on Kaboom. **Or split it by item:** the payer or organiser lists what was ordered (typing or pasting the receipt's lines, or having Gemini read them off the photo, for them to check), everyone ticks what they had, a dish several people had is divided among them to the sen, and each meal is worked out for them and approved as usual. Whatever nobody ticks is shared like the service charge and tax. The payer can tick for anyone, people not on Kaboom included, and stop splitting by item at any time, which keeps every meal as it stands. A closed bill shows what was on it and each person's part of every dish. **Service charge and tax:** when the receipt lists them on lines of their own, Gemini reads them off the photo too (they can be typed or corrected under **Service charge and tax** on the bill form). They stay part of the total and are shared as before, in proportion to each meal, and Kaboom says how: the top of the bill says what the total includes, the meal box says to leave them out and shows about what the meal comes to with them, and on a closed bill each share reads "meal RM 40.00 + service charge RM 4.00 + tax RM 2.64", to the sen, in the bill, in the email to whoever owes and in the message to copy for someone not on Kaboom. A closed bill that someone has paid says why it can't be changed, and offers to add a bill for the difference. A payment marked by mistake can be undone, and the organiser can delete an event once nothing is owed on it.

- **Reading a bill.** The bill page says what to do next in a bar that stays on screen (**Approve all waiting**, **Review it** or **Go to Close bill**, whichever is the payer's next move), words like "Not yet claimed" stand where "left in the pool" did, a short hint under the meal box links to **How splitting works** in Help, and Edit and Delete sit under **⋯** (Delete still asks). A new bill starts split the way the event's last bill was. **Payment details** has a **Copy** button for each account or phone number in the payer's note (digits only, ready for a banking app) and the bill has **Copy amount** (just "157.43"). The message for someone who owes, to send on WhatsApp or copy, is offered for every member or guest who owes, not only guests.
- **Front doors.** The landing page has one clear button, **Get started, it's free**, with "No password: sign in with a 6-digit code emailed to you" under it, and again at the end of the page; Home has **+ New event** beside what's coming up.
- **Leaving and removing.** Anyone but the organiser can **Leave event**: it asks twice before it does anything. The organiser can **Remove** a member, who then can't rejoin with the invite link (the organiser can invite them again by email). Someone still on an open bill, or owing or owed on a closed one, can't leave or be removed until it's settled, so no debt disappears. Whoever answers **Can't go** is taken off the event automatically on the morning of its day, once they have nothing unsettled.
- **Bills dashboard.** An event's **Bills dashboard** shows what was spent, what you owe and are owed, what's waiting on you, and who still owes whom, with every bill beneath. **Share or keep a copy**, at the bottom, offers a plain-text summary of what was spent and who still owes whom (names for everyone, never "you") to copy, send on WhatsApp or share; a spreadsheet (CSV) with a row for each person on each bill, safe to open in Excel or Sheets whatever a bill is called; and **Print or save as PDF**. Every page prints without the nav and the buttons, black on white, so a bill, an event or the Bills page can be handed round or kept. On **Who still owes**, **Settle with Aina: RM 83.20 across 3 bills** lets the one who owes say they've paid every bill in one tap (the payer gets one email for all of them), and the payer's **Got it** confirms everything that was said paid, or **Mark as paid** records what was paid in cash, in one tap each, across two bills or more. Each bill still moves through its own rules, so nothing can be done in bulk that couldn't be done bill by bill.
- **Payment reminders.** Three days after a bill closes, anyone who still owes gets one email listing what they owe and how to pay, then again every three days, five times at most. The payer or organiser can also tap **Remind** to send one now, once a day. People can turn the automatic emails off on their Account page.
- **Notifications.** The bell in the nav opens your **To do** (invitations to answer, money to pay or confirm, meals to approve, dates to tick, each with its button) and, under it, what your friends did, newest first, each a card with a picture for what it is about and a tap through to the event or bill. The ones you haven't seen are tinted and dotted, the bell counts them (and wears a dot while something is waiting on you), and they count as seen once the page has been looked at; **Mark all as read** does the same without a script. What you did yourself isn't news and is left out, but **Show what I did too** brings it back. A friend changing their answer back and forth is one card. The old `/activity` address goes on to `/notifications`.
- **The day before.** At about 9 AM on the day before an event, everyone who answered Going or Maybe gets one email (and a notification): "Tomorrow: Steamboat Night, 7:00 PM", with when, where, the plan, a map link and who is going. It is the same daily job as the reminders; an event with its date still being voted on, or cancelled, is skipped; and each person is reminded once per event. A switch on the Account page turns it off.
- **Updates.** The organiser can **Post an update** (up to 1,000 characters, five an event a day): it stays on the event page, newest first, shows in everyone's Notifications and is emailed to everyone in the event except the organiser.
- **Muting an event.** **Mute this event** (on the event page) stops that event's emails and new-notification dots for you alone: a date picked, a change, an update and the day-before reminder are no longer emailed, and its notifications are listed but arrive already read. Money you owe, someone saying they've paid you, a meal sent back, a cancellation and a new organiser still reach you, and nobody else's view changes. The emails that muting stops end with **Mute this event**, a link to the event page's Mute button (opening it mutes nothing).
- **Emails about changes.** When a date is picked, an event is changed or cancelled, an update is posted, you're made its organiser, a bill closes with something for you to pay, someone says they've paid you, or a meal is sent back, you get one email as well as a notification (what you do yourself is never emailed). Turn these emails off on your Account page, or mute the event for the ones that are only news.
- **Netted off.** Where two people owe each other on different bills or events, Home and the event's Bills page show the difference ("Fariq owes you RM 20.00: RM 50.00 owed to you, less RM 30.00 you owe"). It only shows it: every share is still paid on its own bill.
- **Help, privacy, terms and contact.** The footer of every page links **Help** (how invitations, voting, splitting and paying work, on one page), **Privacy** (what Kaboom keeps, why, who can see it, how receipt photos go to Google Gemini, how to see, correct and delete it: in English and in Bahasa Malaysia, as Malaysia's PDPA asks), **Terms** and **Contact** (an address to write to, and what to put in a report of a problem). They can be read without signing in, and are linked from the sign-in page and beside the receipt photo box. Their words are data in `src/lib/docs/`, and `tests/unit/docs.test.ts` checks that both languages of the privacy notice say the same things and that every link in them goes somewhere.
- **On your phone.** Home and the Account page offer **Add to home screen** where the browser can install Kaboom (Chrome and most Android browsers), and tell an iPhone how to do it by hand (Share, then Add to Home Screen); the card never shows to someone who already has it, and Home's has **Not now**. Kaboom can be added to the home screen and opens like an app, with its own icon, and a friendly "You're offline" page when there's no signal (it never keeps a page for later, so nothing signed-in is stored). It follows the phone's light or dark appearance until you press the sun-and-moon button (in the nav, or in the corner on the sign-in pages), which switches every page and remembers your choice.

The designs are in [`docs/superpowers/specs`](docs/superpowers/specs).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.23.4 or newer and a local [Postgres](https://www.postgresql.org/download/) (version 16 is what the tests use).

1. Create an empty database, for example `kaboom_dev`.
2. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL`: your local database, e.g. `postgres://USER:PASSWORD@localhost:5432/kaboom_dev`
   - `BETTER_AUTH_URL`: `http://localhost:4321`
   - `BETTER_AUTH_SECRET`: any long random string (`openssl rand -base64 32` makes one)
   - `MAIL_CAPTURE_DIR`: leave it as `.mail`
3. Install, create the tables, and start:

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:4321.

**Signing in locally.** With `MAIL_CAPTURE_DIR=.mail` set, Kaboom does not send email. Each email is written to the `.mail/` folder as a file instead. To sign in, ask for a code, open the newest file in `.mail/`, and read the six digits at the start of its `subject`.

The Google button only appears when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, so you can ignore Google on your own computer.

**Receipt photos locally.** Without a Gemini key, the Add a bill form just asks for the total. To try the receipt reading without Google, add `RECEIPT_FAKE_TOTAL=275.50` to `.env`: every photo then reads as RM 275.50 at "Test Restaurant". Add `RECEIPT_FAKE_CURRENCY=CHF` as well to have those photos read as francs instead (with `RATES_FAKE` below it fills the ringgit amount too), and `RECEIPT_FAKE_SERVICE=23.85` and `RECEIPT_FAKE_TAX=13.15` to have them list a service charge and tax. Never set them on Vercel: Kaboom refuses to read receipts there while `RECEIPT_FAKE_TOTAL` is set, and the currency, service charge and tax do nothing without it.

## Put it online

Six one-time steps. All of them are free.

### 1. Vercel

1. Sign in at [vercel.com](https://vercel.com) with your GitHub account.
2. **Add New… → Project**, and import the `outing-website` repository.
3. Leave the build settings alone: `vercel.json` already tells Vercel to type-check and build, and, once the live site has built, to update the database's tables.
4. In **Settings → General → Node.js Version**, choose the newest version offered (22.x or later).
5. The first deploy will fail until the steps below are done. That is expected.

### 2. Database (Neon)

1. In the Vercel project, open the **Storage** tab.
2. **Create Database → Neon**, accept the free plan, and connect it to the project.
3. This adds `DATABASE_URL` to the project for you. Nothing to copy.

### 3. Google sign-in

1. Open [Google Cloud Console](https://console.cloud.google.com), create a project called Kaboom.
2. **APIs & Services → OAuth consent screen**: choose External, fill in the app name and your email, and publish it.
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type **Web application**.
4. Under **Authorised JavaScript origins**, add your site's address, e.g. `https://your-site.vercel.app`.
5. Under **Authorised redirect URIs**, add your site's address followed by `/api/auth/callback/google`, e.g. `https://your-site.vercel.app/api/auth/callback/google`.
6. Copy the **Client ID** and **Client secret**. They become `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` below.

### 4. Email (Gmail)

Kaboom sends sign-in codes and invitations through a Gmail account.

1. Create a Gmail account for Kaboom, or use one you already have.
2. In that Google Account, turn on **2-Step Verification** (Security → 2-Step Verification).
3. Go to [App passwords](https://myaccount.google.com/apppasswords), create one named Kaboom, and copy the 16 characters.

### 5. Receipt reading (Gemini)

Optional. Without it, people type the total of each bill themselves.

1. Open [Google AI Studio](https://aistudio.google.com) and sign in with a Google account.
2. Click **Get API key**, then **Create API key**, and copy it.
3. It becomes `GEMINI_API_KEY` below.

### 6. Environment variables

In the Vercel project: **Settings → Environment Variables**. Add each of these, then **redeploy**.

| Name | What it is | Where the value comes from |
|---|---|---|
| `DATABASE_URL` | The database connection | Added for you in step 2 |
| `BETTER_AUTH_URL` | Your site's public address | e.g. `https://your-site.vercel.app` (no slash at the end) |
| `BETTER_AUTH_SECRET` | A secret that signs sessions | Make one: `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID` | Google sign-in | Step 3 |
| `GOOGLE_CLIENT_SECRET` | Google sign-in | Step 3 |
| `SMTP_HOST` | Email server | `smtp.gmail.com` |
| `SMTP_PORT` | Email server port | `465` |
| `SMTP_USER` | The Gmail address | Step 4 |
| `SMTP_PASS` | The Gmail app password | Step 4 (the 16 characters, not the account password) |
| `MAIL_FROM` | Who emails appear to come from | `Kaboom <your.address@gmail.com>` |
| `GEMINI_API_KEY` | Reads totals off receipt photos (optional) | Step 5 |
| `GEMINI_MODEL` | Which Gemini model reads them (optional) | Leave it unset for `gemini-3.5-flash`; see Good to know |
| `CONTACT_EMAIL` | Where people reach you from the Contact page (optional) | Any inbox you read. Left unset, the address in `MAIL_FROM` is used |
| `CRON_SECRET` | Lets only Vercel's daily job send payment reminders | Make one: `openssl rand -hex 32`. Mark it **Sensitive**. Vercel sends it with each daily run |

Do **not** set `MAIL_CAPTURE_DIR`, `RECEIPT_FAKE_TOTAL` or `RATES_FAKE` on Vercel (or `RECEIPT_FAKE_CURRENCY`, which only works with the first). They are for your own computer and the tests only, and Kaboom refuses to run with any of them there: the first email it sends, receipt it reads or exchange rate it looks up fails with an error instead of using the fake, so real email, real receipt reading and real exchange rates can never be switched off by mistake.

If you later move to your own domain, change `BETTER_AUTH_URL` and the two addresses in step 3 to match.

## After the first deploy, check by hand

Google sign-in cannot be tested automatically, so try these once on the live site:

- [ ] Sign in with an email code. The email arrives, the code works, and you are asked for a display name.
- [ ] Sign out.
- [ ] Sign in with **Google**, using the same email address. You land on Home, and the Account page still shows the display name you chose: it is one account, not two.
- [ ] Sign out, ask for a code, then ask for another straight away. You see "Please wait a minute before asking for another code."
- [ ] Open **Contact** without signing in: it shows an address you read. Open **Privacy** and **Terms**, and the sign-in page's links to them.
- [ ] Open the site on your phone. The nav sits at the bottom of the screen.
- [ ] Create an event and invite another address of yours. The invitation arrives, and its link brings you into the event.
- [ ] On your phone, open an event you organise and tap **Share…** under Invite link. Send the link to yourself in WhatsApp; opening it shows the event and the **Going**, **Maybe** and **Can't go** buttons.
- [ ] In the Vercel project, **Settings → Cron Jobs** lists `/api/cron/reminders`, once a day. Opening `https://your-site/api/cron/reminders` in a browser answers `{"error":"unauthorized"}`: only Vercel, with `CRON_SECRET`, can run it.
- [ ] As a friend, tap **Leave event** on an event: it asks twice, then the event disappears from your Events page. As the organiser, **Remove** a member from the Members list.
- [ ] On your phone, **Add to Home Screen** (Chrome's menu says **Install app**). It opens full-screen with the Kaboom icon. Turn on airplane mode and open it: you see "You're offline" and **Try again**, not the browser's error page.
- [ ] Set the phone to its dark appearance. Kaboom, its nav and the browser bar turn dark, and everything stays readable. Set it back to light.
- [ ] With the phone on light, press the sun-and-moon button beside the nav (in the corner on the sign-in page). Every page turns dark, the sun becomes a moon, and the browser bar follows. Reload, and open Events and Account: they stay dark. Press it again and they all go light. Then set the phone to dark with no choice made on this site (clear the site's data first): Kaboom follows the phone again.
- [ ] As the organiser, change an event's place. The friends in it get an email "… changed" and a notification; you don't get an email. Then **Cancel** a spare event: the friends are told, and it moves to History marked cancelled.
- [ ] On a closed bill, as the person who owes, tap **Add a transfer slip**, pick a photo of a transfer and tap **I've paid**. As the payer, **View slip** opens it, and **Got it** makes it disappear.
- [ ] With a throwaway account, **Delete account** on the Account page: it asks twice, you land on the home page signed out, and signing in with the same address starts from nothing.
- [ ] On a bill with a receipt photo, tap **Split by item**, then **Read the items from the receipt photo**. The items come out close to the receipt: they are only a list to check. Fix a price under **Edit items**, tick items from another phone, approve the meal, and close the bill.
- [ ] Add a bill with a photo of a real receipt. After a few seconds the total fills in (if it says "Couldn't read this receipt", see Good to know).
- [ ] On your phone, in the installed app, open an event from **Events** and tap **‹ Events** at the top: you are back on the Events page.
- [ ] On a bill with a receipt photo, tap **Receipt photo**. The photo opens over the bill: scroll it, pinch to zoom, then tap the **X**. You are back on the bill where you were.
- [ ] Add a bill, tap **Take a photo** and take one (the camera opens), then tap **Choose from gallery** (your photo library opens). The photo's name shows under the buttons and the total fills in.
- [ ] On your iPhone, sign out and sign in with an email code. When the keyboard offers the code from Mail, tap it: you are signed in without tapping **Sign in**.
- [ ] On your phone, on an open bill, type a meal, then tap **+** beside **Your meal**: the number keypad stays open, " + " is typed, and the line under the box says what the sum comes to. Save, and the meal is the sum.

If a page shows "Something went wrong", open the Vercel project's **Logs** tab. A missing setting is named there, for example `Email is not configured. Missing: SMTP_PASS`.

## Tests

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run check
```

```bash
npm run test:e2e:dark
```

- `npm test` runs the unit, component and integration tests. `npm run test:e2e` runs the browser tests at phone and desktop sizes. `npm run check` type-checks the project. `npm run test:e2e:dark` runs every browser test with the phone set to a dark appearance, accessibility checks included (the ordinary run covers a few dark pages too).
- The integration and browser tests need a local Postgres they may create databases in. They use `postgres://kaboom:kaboom@localhost:5432/postgres` unless `TEST_DATABASE_URL` says otherwise. In the Claude Code cloud sandbox, `bash scripts/setup-test-db.sh` starts Postgres and creates that login.
- On another computer, run `npx playwright install chromium` once before the browser tests.
- GitHub runs all three on every push (`.github/workflows/tests.yml`), and shows the result beside each commit. Vercel's builds only type-check: the tests need Postgres and a browser.

## Good to know

- **Email limit.** A Gmail account sends roughly 500 emails a day. That is plenty for friends; a custom domain with an email provider lifts it later without code changes, because Kaboom only needs the five `SMTP_*` / `MAIL_FROM` settings.
- **Bills in other currencies.** A bill can be in any of 30 currencies; everyone still settles in ringgit. Kaboom suggests the ringgit amount from the European Central Bank's daily rates, through the free Frankfurter service, which needs no key. The payer can change the amount to match what their bank charged. If the service is down, the payer just types the ringgit amount.
- **The database sleeps.** Neon's free database goes to sleep when nobody is using Kaboom and wakes on the next visit. The first page after a quiet spell can take a second or two longer: a thin bar runs along the top of the screen while a page loads (it appears only if the wait is longer than a fifth of a second), and if the database is still waking up the error page says so and offers to try again.
- **Preview deployments.** Vercel also builds a preview of every branch you push. Only the live site's build updates the database's tables; previews never do. Unless you turn on Neon's preview branches, a preview uses the live database, so try a branch that changes the database on your own computer first.
- **Vercel's free plan** is for non-commercial use. That suits an app for friends; check Vercel's terms before Kaboom charges money.
- **Sending limits.** One sign-in code per address per minute, five per hour, and three tries per code. An organiser can send 100 invitations a day.
- **Taking people off events they can't go to** is done by the same daily job: on the morning an event's day comes (Malaysian time), everyone who answered Can't go is taken off it, unless they still owe or are owed on a bill, in which case they're tried again the next day. Events whose date is still being voted on are skipped.
- **The day-before emails** come from the same daily job and count toward the Gmail limit too: one per person going or maybe going to an event tomorrow, so a table of 40 is 40. Each is written down before it is sent (`email_log`, kind `event_reminder`, one per person per event), so a job that runs twice never sends one twice.
- **Payment reminders** go out once a day at about 9 AM Malaysian time (Vercel's cron runs at 01:00 UTC; on the free plan it may start any time within that hour). They count toward the Gmail limit above: one email per person who owes, however many bills. A reminder that fails to send waits for the next one, three days later.
- **Splitting by item** changes how a meal is arrived at, nothing else: a meal is still approved by the payer, and closing still splits the total in proportion to the meals, exactly to the sen. A dish several people had is divided among them with the spare sen going to whoever is first on the bill, as in an equal split. When someone else's tick changes your share of a dish, your meal changes with it and an approved one goes back to waiting, so the payer never approves an amount they haven't seen. Reading items sends the receipt photo to Google Gemini again (like reading its total), and what it reads is only ever a list for the payer to check: it ticks nothing.
- **Transfer slips** are photos a person attaches to "I've paid". They are kept in your own database only until the payer answers (**Got it** or **Not yet**), are shown only to the person who sent one, the payer and the organiser, and are never kept by the browser. A bank slip can show an account number, so this is as short as it can be.
- **Emails about changes** count toward the Gmail limit above: one per person per change, to those who haven't turned them off. A date picked, an event changed or cancelled, an update posted, a new organiser, a bill closed, a payment said and a meal sent back are the only ones. Posting an update emails everyone in the event, so an event takes five a day.
- **Deleting an account** anonymises it rather than removing the row, so other people's settled bills and notifications keep making sense: the name becomes "Former member", the email becomes an address mail can never reach, and sign-ins, pay details, the QR code and the email log are removed. Signing up again with the same address starts a new, empty account.
- **The installed app and offline page** come from `public/manifest.webmanifest`, `public/sw.js` and `public/offline.html`. The service worker only answers a page that couldn't be fetched, with the offline page; it never keeps anything else. After changing the site's mark (`public/favicon.svg`), `node scripts/make-icons.mjs` redraws the icons.
- **Receipt photos go to Google.** When a reader is set up, each receipt photo is sent to Google Gemini to read the total. On the free tier, Google may use what it is sent to improve its products, so don't photograph anything private. The photo itself is kept with the bill in your own database.
- **If every receipt says "Couldn't read this receipt".** Your key's free tier may not include `gemini-3.5-flash`. Set `GEMINI_MODEL` to `gemini-3.5-flash-lite` in Vercel and redeploy. The same message also appears once the free tier's daily limit is used up; people can still type the total.

## How it is built

- [Astro](https://astro.build) pages, rendered on the server for whoever is signed in.
- Postgres through [Drizzle](https://orm.drizzle.team); table definitions in `src/lib/db/schema.ts`, migrations in `drizzle/`.
- [Better Auth](https://www.better-auth.com) for sign-in, wrapped in `src/lib/auth/`.
- Email through one `Mailer` in `src/lib/mail/`.
- The rules for events, invitations, invite links and bills in `src/lib/` (`events.ts`, `invites.ts`, `join-links.ts`, `bills/`), each checked on the server; dates and times in `src/lib/datetime.ts`, always in Malaysian time; the split arithmetic in `src/lib/bills/split.ts`, in whole sen.
- Receipt reading in `src/lib/receipts/`: Gemini (the total, and the items for a bill split by item), or a fake for tests (`RECEIPT_FAKE_TOTAL`, `RECEIPT_FAKE_ITEMS`).
- How a share comes about from the receipt's service charge and tax, `src/lib/bills/breakdown.ts` (pure): it only explains the shares `split.ts` works out, and never changes one.
- Splitting by item: the arithmetic in `src/lib/bills/item-split.ts` (pure), the rules in `src/lib/bills/items.ts`, and `recomputeMeals` in `src/lib/bills/item-store.ts`, the one place a meal that comes from ticks is written.
- Telling people when things change in `src/lib/notify.ts`: a rule says who should hear as plain data, and the action sends the emails after the change has been saved.
- What each notification and email covers, and what muting an event silences: `QUIET_WHEN_MUTED` in `src/lib/activity.ts` and `QUIET_NOTICES` in `src/lib/notify.ts`. A kind of either that is not listed there is heard, so a new one is never silenced by accident.
- Around an event, each in its own module with its own tests: updates (`updates.ts`), Plan again (`plan-again.ts`, `plan-days.ts`), the nudge for date votes (`vote-nudge.ts`), the day-before email (`event-reminders.ts`), the answer-by nudge (`answer-by.ts`), the photos link (`album.ts`), search (`search.ts`), and Download my data (`my-data.ts`). Around bills: the summary and spreadsheet (`bills/summary.ts`) and Settle with (`bills/settle-with.ts`).
- The colours in `src/styles/tokens.css`, light and dark, with their contrast pinned in `tests/unit/tokens.test.ts`.
- The motion (spring, lift, page morph, nav highlight, icon animations) in `src/scripts/`, ported from the personal site.

After changing `src/lib/db/schema.ts`, run `npm run db:generate` to write a new migration, and commit it.
