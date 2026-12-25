# What Kabooom does

The feature tour. The **Help** page in the app explains each feature to users, and the designs in [`superpowers/specs`](superpowers/specs) say why each was built the way it was.

### Events and people

- **Events.** A name, a place and a start date, with optional end date and times (a dinner from 7 PM to 10 PM, or a trip from Friday to Sunday). The organiser can edit, **cancel** (everyone is told; its bills can still be settled), or **hand over** the event to a member who is Going. Past events wear an **Ended** tag and live under **History**. Links under an event's title jump to its **Updates**, **Photos**, **Plan**, **Bills**, **Members** and **Invite** sections, whichever it has.
- **Plan and place.** A **Plan** holds the itinerary (links are clickable; a multi-day trip can **Add a heading for each day**). The place opens a map search and **Directions** (Google Maps, Waze, Apple Maps, or copy the address). Members can **Add to calendar** (.ics or Google Calendar).
- **Answers.** Everyone invited answers **Going**, **Maybe** or **Can't go**, and can change their mind. The event page shows counts without names, and groups people by answer. The organiser can set an **Answer by** date; the daily job emails anyone with an account who hasn't answered, once.
- **Date voting.** Not sure of the date? Offer up to 6. People tick **I can make it**, the page shows which date leads and who hasn't voted (with a **Nudge** once a day at most), and the organiser picks one.
- **Inviting.** By email (English with Bahasa Malaysia beneath), or by an **invite link** to paste into WhatsApp, Telegram or anywhere else; **Send on WhatsApp** opens a ready-made message. Opening a link shows who invited you and the three answers; tap one, sign in, and you're in with that answer. The organiser can resend, withdraw or reset invitations, nudge everyone, and let members share the link too.
- **Plan again.** Starts a new event from an old one (name, place, plan, times), with **Same day next week/month**, and can email an invitation to the people who came.
- **Leaving and removing.** Anyone but the organiser can **Leave event** (asks twice); the organiser can **Remove** a member. Nobody can leave or be removed while still tied to an unsettled bill, so no debt disappears. People who answered **Can't go** are taken off the event on its morning, once they owe nothing.
- **Updates and photos.** The organiser can **Post an update** (1,000 characters, five a day, emailed to everyone). After the event the organiser can link a Google Photos or iCloud album; Kabooom keeps no photos itself.

### Bills

- **Splitting.** Anyone in the event adds a bill, optionally from a receipt photo that Google Gemini reads (total, service charge, tax and, for split-by-item, the line items). Everyone enters what they ate, as one amount or a sum (**18.90 + 6.50 + 3**; on a phone, a **+** key beside the box types the plus, since the number keypad has none); the payer (or organiser) approves each meal. Service charge, tax and rounding are shared in proportion to meals, exactly to the sen.
- **Split by item.** List what was ordered (typed, pasted or read off the photo for checking), everyone ticks what they had, and shared dishes are divided to the sen.
- **Other currencies.** A bill can be in any of 30 currencies; everyone settles in ringgit, using the European Central Bank's daily rate (through Frankfurter) as a suggestion the payer can change.
- **Paying.** A closed bill shows each share, the payer's **How to pay me** note and QR code, and an **I've paid** button that can carry a photo of the transfer slip. The payer confirms with **Got it**, or records cash with **Mark as paid**.
- **Settling up.** The **Bills dashboard** shows what was spent and who still owes whom. **Settle with…** pays every bill between two people in one tap. Where two people owe each other, the difference is shown ("netted off"), though each share is still paid on its own bill.
- **Reminders.** Three days after a bill closes, anyone who still owes gets an email, then every three days, five times at most. The payer can also **Remind** by hand.
- **Sharing and printing.** A plain-text summary, a spreadsheet (CSV) and **Print or save as PDF**; pages print without the nav.

### Around the app

- **Signing in.** Google, or a 6-digit code emailed to you; no password. The code signs you in as soon as its six digits are in, typed, pasted or filled in from Mail.
- **Home** shows what's coming up (an event within a week says **Today**, **Tomorrow** or **In 3 days**), bills waiting on you, and invitations to answer. **Search** finds events and bills you can already open.
- **Notifications.** The bell opens your **To do** list and what your friends did. Emails go out for changes that matter (a date picked, an event changed or cancelled, a bill closed, a payment said) and can be turned off on the Account page or by **muting an event** (each email that muting stops links to the event's **Mute** button). The day before an event, everyone Going or Maybe gets one reminder email.
- **Your data.** **Download my data** saves everything Kabooom keeps about you as JSON. **Delete account** asks twice and is refused while you still organise an event others are in or are tied to money; otherwise it anonymises you ("Former member") and removes your sign-ins.
- **Help, Privacy, Terms and Contact** are in every footer and readable without signing in. Privacy is in English and Bahasa Malaysia.
- **Staying where you are.** After a button press the page comes back where it was, with its sections open and anything typed but not sent still there, and the rows that changed light up for a moment. A message that would be out of sight comes to you, in a bar you can close.
- **On your phone.** Installable to the home screen with its own icon and an "You're offline" page (the service worker never stores signed-in pages). Light and dark follow the phone, with a sun-and-moon button to override.
