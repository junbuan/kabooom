import { describe, it, expect } from 'vitest';
import { inviteMessage, whatsappLink } from '../../src/lib/share';

/** What to paste into a chat: the invite message, and the WhatsApp link that carries it. */

describe('inviteMessage', () => {
  it('says who invited, to what, when, where, and gives the link to answer at', () => {
    expect(inviteMessage({ hostName: 'Aina', title: 'Steamboat Night', when: 'Sun, 20 Dec · 7:00 PM', place: 'Haidilao SS15', link: 'https://kabooom.test/join/abc' }))
      .toBe('Aina invited you to Steamboat Night · Sun, 20 Dec · 7:00 PM · Haidilao SS15. Answer here: https://kabooom.test/join/abc');
  });
  it('still reads well when the date is not decided, or the organiser is unnamed', () => {
    expect(inviteMessage({ hostName: 'Aina', title: 'Penang weekend', when: 'Date to be decided', place: 'Georgetown', link: 'https://kabooom.test/join/abc' }))
      .toBe('Aina invited you to Penang weekend · Date to be decided · Georgetown. Answer here: https://kabooom.test/join/abc');
    expect(inviteMessage({ hostName: '  ', title: 'Supper', when: 'Sat, 5 Dec', place: 'SS15', link: 'https://kabooom.test/join/x' })).toBe('You are invited to Supper · Sat, 5 Dec · SS15. Answer here: https://kabooom.test/join/x');
  });
});

describe('whatsappLink', () => {
  it('opens WhatsApp with the words ready, whoever they are sent to', () => {
    const link = whatsappLink('Hi Fariq! Your share is RM 10.00 & thanks?');
    expect(link).toBe('https://wa.me/?text=Hi%20Fariq!%20Your%20share%20is%20RM%2010.00%20%26%20thanks%3F');
    expect(decodeURIComponent(new URL(link).searchParams.get('text')!)).toBe('Hi Fariq! Your share is RM 10.00 & thanks?');
  });
  it('carries line breaks', () => expect(new URL(whatsappLink('a\n\nb')).searchParams.get('text')).toBe('a\n\nb'));
});
