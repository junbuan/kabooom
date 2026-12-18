import type { Doc } from './types';

/** One page of help: how signing in, inviting, voting, bills and settling up work, in the order a group meets them. */
export const HELP: Doc = {
  lang: 'en',
  title: 'Help',
  updated: '10 December 2026',
  intro: [
    { p: 'Kabooom helps a group of friends **plan** an outing, **split** the bill and **settle** up. This page is how it all works, in the order you will meet it. Something not here? [Ask](/contact).' },
    { ul: [
      '[Signing in](#signing-in)',
      '[Events and invitations](#events)',
      '[Picking a date together](#voting)',
      '[Adding a bill](#bills)',
      '[How splitting works](#splitting)',
      '[Paying and settling up](#paying)',
      '[Notifications and emails](#notifications)',
      '[Leaving, deleting and your information](#leaving)',
      '[When something goes wrong](#problems)',
    ] },
  ],
  sections: [
    {
      id: 'signing-in',
      heading: 'Signing in',
      blocks: [
        { p: 'There is no password. Choose **Continue with Google**, or type your email address and Kabooom emails you a 6-digit code. Both reach the same account if the email address is the same. The first time, you pick a display name; your friends see it.' },
        { p: 'Someone sent you an invitation or an invite link? Open it, sign in, and you are taken straight to the event.' },
      ],
    },
    {
      id: 'events',
      heading: 'Events and invitations',
      blocks: [
        { ol: [
          'On **Events**, tap **New event**. Give it a name, a place and a start date. Times and an end date are optional, so it can be a dinner from 7 PM to 10 PM or a trip from Friday to Sunday.',
          'Add a **Plan** if you like: the itinerary, what to bring. Web links in it can be opened.',
          '**Invite your friends**: type their email addresses, or copy the event\'s **invite link** into WhatsApp, Telegram or any chat. Anyone with the link joins after signing in. Reset the link if it goes further than you meant.',
          'Everyone answers **Going**, **Maybe** or **Can\'t go**, and can change their mind any time. The event page groups people by answer.',
        ] },
        { p: 'As the organiser you can edit the event, **nudge** people who have not answered, **resend** or take back an invitation, **cancel** it (everyone is told), or hand it over to a member who is Going. Members who say **Can\'t go** are taken off the event on the morning of its day, once nothing is owed.' },
      ],
    },
    {
      id: 'voting',
      heading: 'Picking a date together',
      blocks: [
        { p: 'Not sure of the date? The organiser offers up to 6 dates. Everyone ticks **I can make it** on the ones that work. The page shows which date leads and how many have voted. The organiser picks one, and the event shows it. Until then it reads "Date to be decided".' },
      ],
    },
    {
      id: 'bills',
      heading: 'Adding a bill',
      blocks: [
        { ol: [
          'Open the event and tap **Add a bill**. Anyone who is in the event can.',
          'Take a **photo of the receipt**, if you like: Kabooom has Google Gemini read the total, the shop, the service charge and tax, and you check what it read. Or just type the total. (A receipt photo goes to Google: see the [Privacy notice](/privacy#receipts).)',
          'Say what it was for, who paid, and how to split it: **by what each person ate**, **equally**, or, from the bill\'s page, **by item**.',
          'A bill in another currency is fine: type the total in that currency and Kabooom fills in the ringgit amount from the day\'s rate. Everyone settles in ringgit.',
        ] },
      ],
    },
    {
      id: 'splitting',
      heading: 'How splitting works',
      blocks: [
        { p: '**By what each person ate.** Everyone enters their own meal **as printed on the receipt, without the service charge and tax**. Kabooom adds each person\'s share of those for you, so do not type them in. Had more than one thing? Type them as a sum, like **18.90 + 6.50**, and Kabooom adds them up (on a phone, the **+** key beside the box types the plus). The person who paid (or the organiser) checks each meal and taps **Approve**, or sends it back with a note. When every meal is in, they **close the bill**.' },
        { p: 'Each share is the whole total times your meal, divided by everyone\'s meals added up, to the sen. So the service charge, tax and rounding are shared in proportion to what each person ate. If the receipt lists the service charge and tax, the bill says how each share comes about, like "meal RM 40.00 + service charge RM 4.00 + tax RM 2.64".' },
        { p: '**Equally.** Everyone going pays the same, and the spare sen go to whoever is first on the list.' },
        { p: '**By item.** The payer lists what was ordered (typed, pasted, or read off the receipt photo for them to check), and everyone ticks what they had. A dish several people had is divided among them. Each person\'s meal is worked out from their ticks, and the rest is as above.' },
        { p: '**Someone not on Kabooom?** The payer can add them by name, with their meal, and copy a message to send them in a chat.' },
        { p: 'A closed bill can be **reopened** until someone has paid. After that it is locked: forgot someone or got an amount wrong? **Add a bill for the difference.**' },
      ],
    },
    {
      id: 'paying',
      heading: 'Paying and settling up',
      blocks: [
        { ol: [
          'On the **Account** page, add **How to pay me** (your bank, DuitNow, anything) and a payment QR code. People who owe you see them on the bill and in their emails.',
          'When a bill closes, everyone who owes sees their share and how to pay. Pay the payer yourself, by your bank or cash, then tap **I\'ve paid**. You can attach a photo of the transfer slip, which the payer sees until they answer and Kabooom then deletes.',
          'The payer taps **Got it** when the money has arrived, or **Not yet**. They can also mark a payment as paid by hand, such as cash, and undo one by mistake.',
          'Kabooom sends a reminder three days after a bill closes to anyone who still owes, then every three days, five times at most. The payer can also tap **Remind** any time.',
        ] },
        { p: 'Home and the event\'s **Bills** page show what you owe and are owed, and where two people owe each other on different bills, the difference. Every share is still paid on its own bill.' },
      ],
    },
    {
      id: 'notifications',
      heading: 'Notifications and emails',
      blocks: [
        { p: 'The bell in the menu is **Notifications**. At the top is your **To do**: invitations to answer, money to pay or confirm, meals to approve, dates to tick, each with its button. Under it is what your friends did, newest first. The bell counts what you have not seen yet.' },
        { p: 'Kabooom also emails you when a date is picked, an event changes or is cancelled, you become its organiser, a bill closes with something for you to pay, someone says they have paid you, or your meal is sent back. The morning before an event you are going to, you get a reminder with when, where, the plan, a map link and who is going. Turn the emails about changes, the payment reminders and the day-before reminder off on your **Account** page.' },
      ],
    },
    {
      id: 'leaving',
      heading: 'Leaving, deleting and your information',
      blocks: [
        { p: 'Anyone but the organiser can **Leave event** (it asks twice). The organiser can **Remove** a member, who then cannot rejoin with the link. Someone still on an open bill, or owing or owed on a closed one, cannot leave or be removed until it is settled, so no debt disappears.' },
        { p: '**Delete account** is on the Account page. What is kept and what goes is in the [Privacy notice](/privacy#keeping).' },
      ],
    },
    {
      id: 'problems',
      heading: 'When something goes wrong',
      blocks: [
        { ul: [
          '**"Something went wrong. It may just be waking up."** Kabooom\'s free database sleeps when nobody has used it for a while. Tap **Try again**: the first page after a quiet spell is a little slow.',
          '**"Couldn\'t read this receipt."** Type the total yourself. The reader can be busy, or the photo unclear.',
          '**A code did not arrive.** Check your spam folder, wait a minute and ask for a new one.',
          '**A share looks wrong.** Check the meals on the bill, and whether everyone typed theirs without the service charge and tax.',
        ] },
        { p: 'Still stuck? [Report a problem](/contact).' },
      ],
    },
  ],
};
