import { describe, expect, it } from 'vitest';
import { noticeMessage, type Notice } from '../../src/lib/notify';
import { noticeEmail } from '../../src/lib/mail/templates';

/** What each notice says to the person who gets it (review #1). */

const BASE = 'https://kabooom.example';
const base = { eventId: 'e1', actorUserId: 'u-aina', actorName: 'Aina', eventTitle: 'Steamboat Night', to: ['u-fariq'] };

describe('noticeMessage', () => {
  it('says which date was picked, and links to the event', () => {
    const message = noticeMessage({ ...base, kind: 'date_picked', when: 'Sat, 13 Mar 2027' }, 'u-fariq', BASE);
    expect(message).toEqual({
      subject: 'Steamboat Night: the date is Sat, 13 Mar 2027',
      headline: 'Aina picked the date for Steamboat Night.',
      lines: ["It's Sat, 13 Mar 2027."],
      link: 'https://kabooom.example/events/e1',
      linkLabel: 'View event',
    });
  });

  it('puts what the organiser wrote under their name, a line to a paragraph, and links to the event', () => {
    const message = noticeMessage({ ...base, kind: 'update_posted', body: 'We meet at the lobby at 6:45.\n\nBring a jacket.' }, 'u-fariq', BASE);
    expect(message).toEqual({
      subject: 'Steamboat Night: an update from Aina',
      headline: 'Aina posted an update on Steamboat Night.',
      lines: ['We meet at the lobby at 6:45.', 'Bring a jacket.'],
      link: 'https://kabooom.example/events/e1',
      linkLabel: 'View event',
    });
  });

  it('lists the name, date and place that changed, and says when the plan changed too', () => {
    const message = noticeMessage({ ...base, kind: 'event_changed', changes: [
      { field: 'title', from: 'Steamboat', to: 'Steamboat Night' },
      { field: 'when', from: 'Sat, 30 Jan 2027 · 7:00 PM', to: 'Sat, 6 Feb 2027 · 7:00 PM' },
      { field: 'place', from: 'Haidilao SS15', to: 'Sunway Pyramid' },
      { field: 'plan' },
    ] }, 'u-fariq', BASE);
    expect(message.subject).toBe('Steamboat Night changed');
    expect(message.lines).toEqual([
      'Name: Steamboat → Steamboat Night',
      'Date: Sat, 30 Jan 2027 · 7:00 PM → Sat, 6 Feb 2027 · 7:00 PM',
      'Place: Haidilao SS15 → Sunway Pyramid',
      'The plan was updated too.',
    ]);
  });

  it('says an event was cancelled, and that its bills can still be settled', () => {
    const message = noticeMessage({ ...base, kind: 'event_cancelled' }, 'u-fariq', BASE);
    expect(message.subject).toBe('Steamboat Night was cancelled');
    expect(message.headline).toBe('Aina cancelled Steamboat Night.');
    expect(message.lines).toEqual(['If it has bills, you can still settle them in Kabooom.']);
  });

  it('tells a new organiser what that means', () => {
    const message = noticeMessage({ ...base, kind: 'organiser_changed' }, 'u-fariq', BASE);
    expect(message.subject).toBe("You're now organising Steamboat Night");
    expect(message.headline).toBe('Aina made you the organiser of Steamboat Night.');
  });

  it("tells each person what they owe, and how to pay when the payer has said", () => {
    const closed: Notice = {
      ...base, kind: 'bill_closed', billId: 'b1', billDescription: 'Haidilao SS15', payerName: 'Aina', payerUserId: 'u-aina',
      to: ['u-fariq', 'u-mei'], amounts: { 'u-fariq': 5989, 'u-mei': 4791 },
    };
    const fariq = noticeMessage(closed, 'u-fariq', BASE, 'DuitNow 012-345 6789');
    expect(fariq.subject).toBe('Haidilao SS15: you owe RM 59.89');
    expect(fariq.lines).toEqual(['You owe Aina RM 59.89.', 'How to pay Aina: DuitNow 012-345 6789']);
    expect(fariq.link).toBe('https://kabooom.example/events/e1/bills/b1');
    const mei = noticeMessage(closed, 'u-mei', BASE);
    expect(mei.subject).toBe('Haidilao SS15: you owe RM 47.91');
    expect(mei.lines).toEqual(['You owe Aina RM 47.91.']);
  });

  it('tells the payer someone says they have paid', () => {
    const message = noticeMessage({ ...base, kind: 'said_paid', actorName: 'Fariq', billId: 'b1', billDescription: 'Boba', amountSen: 1000, to: ['u-aina'] }, 'u-aina', BASE);
    expect(message.subject).toBe("Fariq says they've paid RM 10.00");
    expect(message.headline).toBe("Fariq says they've paid RM 10.00 for Boba.");
    expect(message.linkLabel).toBe('Confirm payment');
  });

  it('gives the note a meal was sent back with, and still works without one', () => {
    const sent = { ...base, kind: 'meal_sent_back' as const, billId: 'b1', billDescription: 'Boba' };
    expect(noticeMessage({ ...sent, note: 'you also had the drink' }, 'u-fariq', BASE).lines).toEqual(['“you also had the drink”', 'Change it and save it again.']);
    expect(noticeMessage({ ...sent, note: null }, 'u-fariq', BASE).lines).toEqual(['Change it and save it again.']);
    expect(noticeMessage({ ...sent, note: null }, 'u-fariq', BASE).subject).toBe('Aina sent your meal back');
  });
});

describe('noticeEmail', () => {
  const input = { subject: 'Steamboat Night changed', headline: 'Aina changed Steamboat Night.', lines: ['Place: A → B'], link: 'https://kabooom.example/events/e1', linkLabel: 'View event' };

  it('has the same words in plain text and HTML, and how to turn these emails off', () => {
    const email = noticeEmail({ ...input, accountLink: 'https://kabooom.example/account' });
    expect(email.subject).toBe('Steamboat Night changed');
    expect(email.text).toBe(
      'Aina changed Steamboat Night.\n\nPlace: A → B\n\nView event: https://kabooom.example/events/e1\n\nTurn these emails off on your Account page: https://kabooom.example/account\n',
    );
    expect(email.html).toContain('Aina changed Steamboat Night.');
    expect(email.html).toContain('href="https://kabooom.example/events/e1"');
    expect(email.html).toContain('href="https://kabooom.example/account"');
  });

  it('leaves out the opt-out line for something a friend sent on purpose', () => {
    expect(noticeEmail(input).text).not.toContain('Turn these emails off');
    expect(noticeEmail(input).html).not.toContain('Account page');
  });

  it('offers to mute just this event, before the line that turns every one off, when given where its Mute button is', () => {
    const email = noticeEmail({ ...input, accountLink: 'https://kabooom.example/account', muteLink: 'https://kabooom.example/events/e1#mute' });
    expect(email.text).toBe(
      'Aina changed Steamboat Night.\n\nPlace: A → B\n\nView event: https://kabooom.example/events/e1\n\n' +
      'Mute this event to stop its emails: https://kabooom.example/events/e1#mute\n\n' +
      'Turn these emails off on your Account page: https://kabooom.example/account\n',
    );
    expect(email.html).toContain('href="https://kabooom.example/events/e1#mute"');
    expect(email.html).toContain('>Mute this event</a> to stop its emails.');
    expect(email.html.indexOf('Mute this event')).toBeLessThan(email.html.indexOf('Account page'));
    // Without a link (money, a cancellation, a new organiser: muting never silences them), no such line.
    const plain = noticeEmail({ ...input, accountLink: 'https://kabooom.example/account' });
    expect(plain.text).not.toContain('Mute');
    expect(plain.html).not.toContain('Mute');
  });

  it('shows what people typed as text, never as markup', () => {
    const email = noticeEmail({ ...input, headline: '<b>Aina</b> changed it', lines: ['“<script>alert(1)</script>”'] });
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<b>Aina</b>');
    expect(email.html).toContain('&lt;b&gt;Aina&lt;/b&gt;');
  });
});
