import type { Doc } from './types';

/**
 * The privacy notice, in English. Malaysia's Personal Data Protection Act 2010 (section 7) asks for a written notice that says what
 * personal data is processed and why, where it came from, who it is shared with, the person's right to see and correct it and how to
 * ask, the choices they have, and whether giving it is a must, in both Bahasa Malaysia (privacy-ms.ts) and English. Each part of the
 * notice has the same id in both, and tests/unit/docs.test.ts checks that they stay together. A lawyer should read both before they go
 * live: this is written plainly and carefully, but it isn't legal advice.
 */
export const PRIVACY_EN: Doc = {
  lang: 'en',
  title: 'Privacy notice',
  updated: '23 December 2026',
  intro: [
    { p: 'Kabooom is a free app, made and run by Jun, that helps friends plan outings, split the bill and settle up. This page says what personal information Kabooom keeps, why, who can see it, who it is shared with, and how to see it, correct it or delete it. It follows Malaysia\'s Personal Data Protection Act 2010 (PDPA).' },
    { ul: [
      'Kabooom keeps what it needs to run your events and bills, and nothing else.',
      'It does not sell your information, show ads or use trackers.',
      'When you add a **receipt photo**, it is sent to Google Gemini to be read. On Google\'s free tier, Google may use it to improve its products, so **don\'t photograph anything private**. [More on receipt photos](#receipts).',
      'You can delete your account any time, on the Account page.',
    ] },
  ],
  sections: [
    {
      id: 'who',
      heading: 'Who is responsible',
      blocks: [
        { p: 'Kabooom is made and run by Jun, in Malaysia. Under the PDPA Jun is the "data user": the one who decides what is done with your information. To reach Jun about this notice or your information, see [Contact](/contact).' },
      ],
    },
    {
      id: 'what',
      heading: 'What Kabooom keeps',
      blocks: [
        { dl: [
          { term: 'Your account', text: 'Your email address and display name. If you sign in with Google, also the picture Google gives Kabooom and the sign-in details Google passes on. For each time you sign in: when, the kind of browser or phone, and the network (IP) address it came from. No password is kept: you sign in with Google or with a code Kabooom emails you.' },
          { term: 'Events', text: 'An event\'s name, place, dates, plan, who is in it and how each person answered (Going, Maybe or Can\'t go), and date votes. Email addresses of people the organiser invited.' },
          { term: 'Bills', text: 'What a bill was for, its amounts (including the service charge and tax read off the receipt), who paid, what each person ate or had, who has paid whom, and the receipt photo if one was added. The names of people not on Kabooom that someone adds to a bill.' },
          { term: 'Payment details you add', text: 'Your "How to pay me" note (which may include a bank account number) and a payment QR code, if you add them.' },
          { term: 'Transfer slips', text: 'If you attach a photo of a bank transfer to "I\'ve paid", Kabooom keeps it only until the person you paid has answered, then deletes it. A slip can show an account number.' },
          { term: 'Notifications and emails', text: 'The notifications in your bell ("Aina closed Boba run: your share is RM 10.00") and a record of the emails Kabooom sent you: when, what kind and whether they were delivered.' },
          { term: 'Your settings', text: 'Whether you want payment reminders and emails about changes.' },
          { term: 'In your browser', text: 'One cookie that keeps you signed in for up to 30 days, and another for a few minutes while you sign in with Google. For a moment, the answer you tapped on an invitation before signing in. Your choice of light or dark, and whether you put away the card about keeping Kabooom on your home screen. Until you close the tab, the pages you opened in it from a card, so that going back can play the same movement. The "You\'re offline" page, to show when there is no connection. No advertising or tracking cookies, and no analytics.' },
        ] },
        { p: 'Kabooom does not ask for your location, your contacts or your phone number.' },
      ],
    },
    {
      id: 'purposes',
      heading: 'Why Kabooom uses it',
      blocks: [
        { ul: [
          'To let you sign in and keep you signed in, and to keep sign-in safe (for example, by limiting how many codes can be asked for).',
          'To run what you ask it to: events, invitations and answers, date votes, bills, shares, payments and reminders.',
          'To email you: sign-in codes, invitations, changes to events, bills that close, payments marked as paid, reminders about money you owe, and a reminder the day before an event you are going to. You can turn some of these off on your Account page.',
          'To keep Kabooom working: to find and fix problems, and to stop misuse.',
          'To meet the law, if it asks.',
        ] },
        { p: 'Kabooom does not use your information for advertising or marketing, and does not sell it.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Where it comes from',
      blocks: [
        { ul: [
          '**You:** what you type, choose and upload.',
          '**Your friends:** an organiser types your email address to invite you, and the person who pays a bill may add your name to it if you are not on Kabooom.',
          '**Google:** your name, email address and picture, if you choose to sign in with Google.',
        ] },
        { p: 'If someone gave Kabooom your email address or name and you did not expect it, you can [contact Jun](/contact) to have it removed.' },
      ],
    },
    {
      id: 'who-sees',
      heading: 'Who can see it in Kabooom',
      blocks: [
        { ul: [
          '**People in the same event** see your display name and your answer. On a bill they also see your meal, your share and whether it is paid. The person who paid sees any transfer slip you attached to their payment, and so does the organiser.',
          '**The organiser** also sees the email addresses of the people they invited.',
          '**People who owe you money** see your "How to pay me" note and QR code on the bill, and the note is in the emails Kabooom sends them.',
          '**Anyone with an event\'s invite link** can see its name, date and place, and can join it. Share the link only with people you want in.',
          '**Friends not on Kabooom** get only what the payer copies into a message to them.',
          '**Everyone else** cannot see your events or bills. Kabooom has no public profiles and no search of people.',
        ] },
        { p: 'Jun, who runs Kabooom, can reach what is stored in order to keep it running and fix problems, and only looks when that is needed or the law requires it.' },
      ],
    },
    {
      id: 'sharing',
      heading: 'Who it is shared with',
      blocks: [
        { p: 'Kabooom uses other companies to run, and they handle your information for it. It shares with no one else.' },
        { ul: [
          '**Hosting and database:** Vercel (runs the website) and Neon (keeps the database).',
          '**Google:** to sign you in, if you choose Google; to send Kabooom\'s emails through Gmail, so your email address and what the emails say pass through Google; and to read receipt photos with Gemini (see below).',
          '**A currency service (Frankfurter)** looks up exchange rates for bills in other currencies. It is sent currency codes only, nothing about you.',
          '**The authorities,** if the law requires it.',
        ] },
      ],
    },
    {
      id: 'receipts',
      heading: 'Receipt photos and Google Gemini',
      blocks: [
        { p: 'When you add a receipt photo to a bill, Kabooom sends it to Google\'s Gemini service to read the total, the shop\'s name, the service charge and tax and, if someone asks, the items. Kabooom uses Google\'s free tier.' },
        { note: 'Under Google\'s terms for that free tier, Google may use what it receives to improve its products, and people at Google may read it. So do not photograph anything private: cards, IDs, other papers. A receipt can show a name, part of a card number or a membership number, so crop or cover those.' },
        { p: 'You never have to add a photo: you can type the total yourself. The photo you add is also kept with the bill in Kabooom\'s database, so the people on the bill can look at it, until the bill is deleted or the photo is removed from the bill\'s Edit page.' },
        { p: 'Google\'s own terms for Gemini are on [ai.google.dev](https://ai.google.dev/gemini-api/terms).' },
      ],
    },
    {
      id: 'abroad',
      heading: 'Information that goes outside Malaysia',
      blocks: [
        { p: 'The companies above run their servers in other countries too, so your information may be kept or handled outside Malaysia. Kabooom chooses providers that protect information, but their laws are not Malaysia\'s. By using Kabooom you agree to this.' },
      ],
    },
    {
      id: 'keeping',
      heading: 'How long it is kept, and deleting it',
      blocks: [
        { ul: [
          'Your account and what is in it stay until you delete the account.',
          '**Delete account** is on the Account page. It asks twice. It is refused while you organise an event other people are in, or a bill still ties you to money, so that no debt disappears; otherwise your events that nobody else is in are deleted, you leave the rest, and your details, sign-ins, payment details, QR code, notifications and email record are removed.',
          'What you took part in stays for the others, such as a settled bill, with "Former member" where your name was.',
          'A transfer slip is deleted as soon as the person you paid answers, or when the bill is deleted.',
          'A receipt photo is deleted with its bill, or when it is removed from the bill.',
          'The organiser can delete an event once nothing is owed on it.',
        ] },
        { p: 'Kabooom\'s database provider may keep backup copies for a short time after something is deleted.' },
      ],
    },
    {
      id: 'rights',
      heading: 'Seeing and correcting your information',
      blocks: [
        { p: 'You can ask to see the personal information Kabooom has about you, and to have it corrected. You can **download it all** from the Account page, in one file, whenever you like. Most of it you can also change yourself: your name, "How to pay me" and QR code on the Account page ([Edit profile](/account/edit)). For anything else, [contact Jun](/contact). Jun will answer within 21 days, the time the PDPA allows.' },
        { p: 'If you are unhappy with how your information is handled, tell Jun first. You can also complain to Malaysia\'s Personal Data Protection Commissioner (Jabatan Perlindungan Data Peribadi, [pdp.gov.my](https://www.pdp.gov.my)).' },
      ],
    },
    {
      id: 'choices',
      heading: 'Your choices',
      blocks: [
        { ul: [
          'Turn off payment reminders and emails about changes on the Account page.',
          'Add a bill without a receipt photo: type the total.',
          'Leave "How to pay me" and the QR code empty, or change them whenever you like.',
          'Leave an event, if nothing is owed.',
          'Delete your account, and everything above that is yours goes.',
        ] },
        { p: 'If you agreed to something and change your mind, deleting your account or telling Jun takes it back.' },
      ],
    },
    {
      id: 'voluntary',
      heading: 'What you have to give, and what you don\'t',
      blocks: [
        { p: 'Your email address and display name are needed to have a Kabooom account. Without them you cannot use Kabooom. Everything else is your choice: a photo, "How to pay me", a QR code, a transfer slip.' },
      ],
    },
    {
      id: 'security',
      heading: 'Keeping it safe',
      blocks: [
        { p: 'Kabooom is served over a secure connection (HTTPS). There are no passwords to leak: sign-in is by Google or by a one-time code. Sign-in sessions end after 30 days. What is stored is shown only to the people described above. No system is perfectly safe. If something goes wrong that affects your information, Jun will tell you, and the authorities, as the law requires.' },
      ],
    },
    {
      id: 'children',
      heading: 'Young people',
      blocks: [
        { p: 'Kabooom is not made for children. If you are under 18, please use it with the permission of a parent or guardian.' },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to this notice',
      blocks: [
        { p: 'If Kabooom changes what it keeps or who it shares it with, this page will change, and the date at the top with it. A change that matters to you will also be said in the app or by email.' },
      ],
    },
  ],
};
