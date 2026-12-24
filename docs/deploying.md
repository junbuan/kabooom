# Deploying Kabooom

How to put Kabooom online for free (Vercel, Neon and a Gmail account), what to check afterwards, and the limits to know about. To run it on your own computer, see [development.md](development.md).

## Put it online

Six one-time steps, all free: Vercel hosts it, Neon holds the data, and a Gmail account sends the email.

### 1. Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub.
2. **Add New… → Project** and import this repository.
3. Leave the build settings alone: `vercel.json` runs `scripts/vercel-build.mjs`, which type-checks, builds, and (only for the live site) migrates the database.
4. In **Settings → General → Node.js Version**, choose 22.x or later.
5. The first deploy fails until the steps below are done. That is expected.

### 2. Database (Neon)

In the Vercel project's **Storage** tab: **Create Database → Neon**, accept the free plan, and connect it. This adds `DATABASE_URL` for you.

### 3. Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com), create a project called Kabooom.
2. **APIs & Services → OAuth consent screen**: External, fill in the app name and your email, publish it.
3. **Credentials → Create Credentials → OAuth client ID**, type **Web application**.
4. **Authorised JavaScript origins**: your site's address, e.g. `https://your-site.vercel.app`.
5. **Authorised redirect URIs**: that address plus `/api/auth/callback/google`.
6. Copy the **Client ID** and **Client secret** for step 6.

### 4. Email (Gmail)

1. Use a Gmail account for Kabooom and turn on **2-Step Verification**.
2. Create an [app password](https://myaccount.google.com/apppasswords) named Kabooom and copy the 16 characters.

### 5. Receipt reading (Gemini, optional)

Without it, people type each bill's total. In [Google AI Studio](https://aistudio.google.com), **Get API key → Create API key**, and use it as `GEMINI_API_KEY`.

### 6. Environment variables

In the Vercel project: **Settings → Environment Variables**. Add these, then **redeploy**.

| Name | What it is | Where the value comes from |
|---|---|---|
| `DATABASE_URL` | The database connection | Added for you in step 2 |
| `BETTER_AUTH_URL` | Your site's public address | e.g. `https://your-site.vercel.app` (no trailing slash) |
| `BETTER_AUTH_SECRET` | Signs sessions | `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in | Step 3 |
| `SMTP_HOST` | Email server | `smtp.gmail.com` |
| `SMTP_PORT` | Email server port | `465` |
| `SMTP_USER` | The Gmail address | Step 4 |
| `SMTP_PASS` | The Gmail app password | Step 4 (the 16 characters, not the account password) |
| `MAIL_FROM` | Who emails come from | `Kabooom <your.address@gmail.com>` |
| `GEMINI_API_KEY` | Reads receipts (optional) | Step 5 |
| `GEMINI_MODEL` | Which Gemini model (optional) | Unset means `gemini-3.5-flash` |
| `CONTACT_EMAIL` | Where the Contact page's mail goes (optional) | Any inbox you read; unset uses `MAIL_FROM` |
| `CRON_SECRET` | Lets only Vercel's daily job run | `openssl rand -hex 32`, marked **Sensitive** |

Do **not** set `MAIL_CAPTURE_DIR`, `RECEIPT_FAKE_TOTAL` (or the other `RECEIPT_FAKE_*` settings) or `RATES_FAKE` on Vercel. They are for your own computer and the tests, and Kabooom refuses to send email, read a receipt or look up a rate there while they are set, so real email, receipts and rates can't be switched off by mistake.

If you later move to your own domain, update `BETTER_AUTH_URL` and the two addresses in step 3.

## After the first deploy, check by hand

Google sign-in and the phone behaviours can't be tested automatically. Try these once on the live site:

**Sign-in and pages**
- [ ] Sign in with an email code: the email arrives, the code works, you're asked for a display name. Sign out.
- [ ] Sign in with **Google** using the same address: you land on Home and your display name is unchanged (one account, not two).
- [ ] Ask for a code twice in a row: the second says "Please wait a minute before asking for another code."
- [ ] On an iPhone, sign in with an email code and tap the code the keyboard offers from Mail: you're signed in without tapping **Sign in**.
- [ ] Signed out, open **Contact** (it shows an address you read), **Privacy** and **Terms**.

**Events and email**
- [ ] Create an event and invite another address of yours; the invitation arrives and its link brings you in.
- [ ] On your phone, tap **Share…** under Invite link and send it to yourself in WhatsApp; opening it shows the event and the three answer buttons.
- [ ] Change an event's place: friends get an email and a notification, you don't. **Cancel** a spare event: friends are told and it moves to History.
- [ ] As a friend, **Leave event** (asks twice). As the organiser, **Remove** a member.
- [ ] **Settings → Cron Jobs** in Vercel lists `/api/cron/reminders` daily, and opening it in a browser answers `{"error":"unauthorized"}`.

**Bills**
- [ ] Add a bill with a photo of a real receipt: the total fills in within seconds (if "Couldn't read this receipt", see Good to know).
- [ ] On a bill with a receipt photo, **Split by item → Read the items from the receipt photo**. Items come out close to the receipt, as a list to check. Fix a price, tick items from another phone, approve the meal, close the bill.
- [ ] On a closed bill, as the one who owes, **Add a transfer slip** and tap **I've paid**. As the payer, **View slip** opens it and **Got it** makes it disappear.
- [ ] **Receipt photo** opens over the bill: scroll, pinch to zoom, tap the **X** to return where you were.
- [ ] On **Add a bill**, **Take a photo** opens the camera and **Choose from gallery** opens your library; the photo's name shows and the total fills in.
- [ ] On a phone, on an open bill, type a meal and tap **+** beside **Your meal**: the number keypad stays open, " + " is typed, and the line under the box says what the sum comes to. Save, and the meal is the sum.

**Phone**
- [ ] The nav sits at the bottom on a phone and at the top, centred, on a computer.
- [ ] **Add to Home Screen** (Chrome says **Install app**): it opens full-screen with the Kabooom icon. In airplane mode you see "You're offline" with **Try again**.
- [ ] Set the phone to dark: Kabooom, its nav and the browser bar turn dark and stay readable. With the phone on light, press the sun-and-moon button: every page turns dark and stays dark after reload. Clear the site's data and Kabooom follows the phone again.
- [ ] In the installed app, open an event from **Events** and tap **‹ Events**: you're back on the Events page.

**Account**
- [ ] With a throwaway account, **Delete account** (asks twice): you land signed out, and signing in again starts empty.

If a page shows "Something went wrong", open the Vercel project's **Logs** tab. A missing setting is named there, e.g. `Email is not configured. Missing: SMTP_PASS`.

## Putting a change live

Merging a pull request does **not** change the live site. Vercel builds `main` as a preview, like any other branch, and going live is a step of its own:

1. Merge the pull request, and wait for the **Tests** run on `main` to pass on GitHub's **Actions** tab. Vercel doesn't wait for it.
2. In the Vercel project's **Deployments**, find the newest one from `main`, open the menu beside it and choose **Promote to Production**. Vercel builds it again with the live site's settings, which takes about a minute, and migrates the database if the change needs it. Or ask Claude Code to put `main` live, if it is connected to Vercel.
3. Open the live site and try what changed. If something shows an error, look in the **Logs** tab.

**If it goes wrong**, choose **Instant Rollback** on the project's overview page. On the free plan it goes back one version. Two things to know:
- The database stays as it is. That is safe, because changes to its tables only ever add to them.
- Vercel stops putting new versions live by itself until the rollback is undone: **Manage** on the overview page, then pick the version to put live.

**To go live on every merge instead**, make `main` the production branch: **Settings → Environments → Production → Branch Tracking**. A merge is then live within minutes, whether or not the tests pass, so also have GitHub require them before a merge (in the repository's **Settings → Rules**).

## Good to know

**Limits**
- **Email.** A Gmail account sends roughly 500 emails a day, plenty for friends. A custom domain with an email provider lifts it with no code change, since Kabooom only needs the `SMTP_*` and `MAIL_FROM` settings. Reminders, day-before emails and change emails all count toward it (a table of 40 is 40 day-before emails).
- **Sending limits.** One sign-in code per address per minute, five per hour, three tries per code; 100 invitations a day per organiser; five updates a day per event.
- **Receipt reading.** Twenty receipts per person in ten minutes, so nobody can use up the Gemini allowance that everyone shares. Past that, the form says so and they type the total.
- **Vercel's free plan** is for non-commercial use. Check its terms before Kabooom charges money.

**The daily job** (`/api/cron/reminders`, 01:00 UTC, about 9 AM in Malaysia; on the free plan it may start any time within that hour) does all of these:
- payment reminders: one email per person who owes, however many bills; a failed one waits for the next round;
- day-before emails, written to `email_log` before sending so a double run never sends twice;
- answer-by nudges;
- removing "Can't go" people on the morning of the event (tried again the next day if they still owe or are owed); events whose date is still being voted on are skipped.

**Data and privacy**
- **Receipt photos go to Google.** Each is sent to Gemini to read, and is kept with the bill in your own database. On Gemini's free tier, Google may use what it receives to improve its products, so don't photograph anything private.
- **Transfer slips** are kept only until the payer answers, shown only to the sender, the payer and the organiser, and never kept by the browser. A bank slip can show an account number.
- **Deleting an account** anonymises the row rather than removing it, so other people's settled bills keep making sense. Signing up again with the same address starts a new account.

**Hosting**
- **Security headers** are in `vercel.json` and go out with every reply: other sites can't put Kabooom in a frame, pages can't be told to load or send things from elsewhere through a base address or a form, and links that leave Kabooom never carry the address of the page (an invitation's address is its key). Vercel adds HTTPS-only (`Strict-Transport-Security`) itself.
- **The database's certificate is always checked**, even though the address Neon gives says `sslmode=require` (`src/lib/db/url.ts`). There is nothing to set.
- **The database sleeps.** Neon's free database sleeps when idle, so the first page after a quiet spell can take a second or two longer. A thin bar runs along the top while a page loads, and if the database is still waking, the error page says so and offers to retry.
- **Connections last half a minute.** After a visit the server keeps its connection to the database for 30 seconds, so the next page doesn't have to open one, and Vercel keeps the server awake until it has closed (`src/lib/db/client.ts`). Waiting like this uses next to no processor time.
- **Preview deployments.** Vercel builds a preview of every branch, but only the live site's build migrates the database. Unless you turn on Neon's preview branches, a preview uses the live database, so try a schema change on your own computer first. With `SMTP_PASS` set for **Production** only, a preview's pages open but it can't send email, so nobody can sign in there. To sign in on previews, set `SMTP_PASS` for **Preview** too, and remember that a preview then emails real people.
- **If every receipt says "Couldn't read this receipt".** Your key's free tier may not include `gemini-3.5-flash`: set `GEMINI_MODEL` to `gemini-3.5-flash-lite` and redeploy. The same message appears when the free tier's daily limit is used up; people can still type the total.
- **The installed app and offline page** come from `public/manifest.webmanifest`, `public/sw.js` and `public/offline.html`. After changing `public/favicon.svg`, run `node scripts/make-icons.mjs` to redraw the icons.
