import type { Doc } from './types';

/**
 * Terms of use, in plain words. Kabooom is a free tool for friends; these say what it is and isn't, and where its responsibility ends.
 * A lawyer should read them before they go live: this is written carefully, but it isn't legal advice.
 */
export const TERMS: Doc = {
  lang: 'en',
  title: 'Terms of use',
  updated: '10 December 2026',
  intro: [
    { p: 'Kabooom is a free app, made and run by Jun, that helps friends plan outings, split the bill and settle up. By signing in or using it, you agree to these terms. They are meant to be read: if something here is unclear, ask on the [Contact](/contact) page.' },
    { p: 'How Kabooom treats your personal information is in the [Privacy notice](/privacy).' },
  ],
  sections: [
    {
      id: 'what',
      heading: 'What Kabooom is',
      blocks: [
        { p: 'Kabooom is a tool for keeping track: who is coming, what a bill was, who ate what, and who owes whom. It is made for groups of friends, not as a business service.' },
        { note: 'Kabooom never touches money. It does not take, hold, send or receive payments. People pay each other themselves, by whatever means they agree, and "I\'ve paid" and "Got it" are only notes that they did.' },
      ],
    },
    {
      id: 'using',
      heading: 'Using Kabooom',
      blocks: [
        { ul: [
          'You must be 18 or over, or have a parent or guardian\'s permission.',
          'Give a true email address, and keep your account to yourself. You are responsible for what is done through it.',
          'Be decent: no harassing people, no unlawful or harmful content, no trying to break, overload or get around Kabooom, no using it for something it was not made for, such as sending unwanted messages.',
          'You can stop at any time by deleting your account on the Account page.',
        ] },
      ],
    },
    {
      id: 'money',
      heading: 'Amounts and who owes what',
      blocks: [
        { p: 'Kabooom works out shares from what people enter and what the receipt says, to the sen. It is only as right as what goes in: a meal typed wrongly, a receipt read wrongly or an exchange rate that differs from your bank\'s will show up in the shares. Check amounts before you pay or ask someone to pay, and fix what is wrong. A bill that has been closed and paid cannot be changed, so settle small differences with another bill.' },
        { p: 'What Kabooom shows is not an invoice, a receipt, a statement or financial advice. If there is a disagreement between friends, it is between the friends.' },
      ],
    },
    {
      id: 'content',
      heading: 'What you add',
      blocks: [
        { ul: [
          'What you add (events, plans, bills, photos, names) is yours. You let Kabooom keep it and show it to the people it is meant for, as the [Privacy notice](/privacy) describes, so that Kabooom can work.',
          'Add only what you are entitled to share. Do not add other people\'s private information, such as their bank details, without their say-so.',
          'Before you add a friend\'s email address or name, make sure they would expect it.',
          'Do not photograph anything private for receipt reading: a receipt photo goes to Google, which may use it (see [Receipt photos](/privacy#receipts)).',
        ] },
      ],
    },
    {
      id: 'reading',
      heading: 'Reading receipts by machine',
      blocks: [
        { p: 'Receipt photos are read by Google\'s Gemini, a computer program that makes mistakes. Always check the total, the service charge, the tax and any items it reads against the receipt before you save. You can always type them instead.' },
      ],
    },
    {
      id: 'email',
      heading: 'Emails and notifications',
      blocks: [
        { p: 'Kabooom emails you what you need to run an event and settle a bill: sign-in codes, invitations, changes, bills that close, payments said to be made, reminders about money you owe, and a reminder the day before an event you are going to. Turn some of these off on your Account page. You may still get a sign-in code or an invitation, because those are what you or a friend asked for.' },
      ],
    },
    {
      id: 'ending',
      heading: 'Ending and removing',
      blocks: [
        { ul: [
          'You can delete your account at any time. While you still organise an event with other people in it, or a bill ties you to money, Kabooom will not delete it, so that no debt disappears: sort that out first.',
          'Jun may remove content or close an account that breaks these terms, harms others or puts Kabooom at risk, and will say why when it is possible to.',
          'Jun may change or stop Kabooom. If Kabooom is going to stop, Jun will try to tell you beforehand, so you can settle your bills.',
        ] },
      ],
    },
    {
      id: 'guarantees',
      heading: 'No guarantees',
      blocks: [
        { p: 'Kabooom is free and is offered as it is. It may be slow, wrong, down or lose something, and it does not promise otherwise. Keep your own record of anything that matters, such as a payment you have made.' },
      ],
    },
    {
      id: 'liability',
      heading: 'Limits to responsibility',
      blocks: [
        { p: 'As far as Malaysian law allows, Jun is not responsible for loss that comes from using Kabooom or not being able to, including a wrong amount, a missed payment, a missed email or a disagreement between friends. Nothing here limits responsibility that the law does not allow to be limited.' },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to these terms',
      blocks: [
        { p: 'If these terms change, this page changes with the date at the top. A change that matters to you will also be said in the app or by email. Using Kabooom after a change means you accept it.' },
      ],
    },
    {
      id: 'law',
      heading: 'The law',
      blocks: [
        { p: 'These terms are under the laws of Malaysia, and Malaysian courts decide any dispute about them.' },
      ],
    },
    {
      id: 'contact',
      heading: 'Contact',
      blocks: [
        { p: 'Questions, problems or something to report: [Contact](/contact).' },
      ],
    },
  ],
};
