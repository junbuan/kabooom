import { describe, it, expect } from 'vitest';
import { addressIn, contactAddress, mailLink, reportLink } from '../../src/lib/contact';

/** How people reach Jun: CONTACT_EMAIL, or the address Kaboom sends its email from. */

describe('addressIn', () => {
  it.each([
    ['Kaboom <hello@example.com>', 'hello@example.com'],
    ['  hello@example.com ', 'hello@example.com'],
    ['"Kaboom" <hello.there+kaboom@mail.example.co.my>', 'hello.there+kaboom@mail.example.co.my'],
  ])('finds %j', (text, address) => expect(addressIn(text)).toBe(address));

  it.each([undefined, '', 'Kaboom', 'Kaboom <nope>', 'a b@example.com', '@example.com', 'me@', 'me@example'])('finds nothing in %j', text =>
    expect(addressIn(text)).toBeNull());
});

describe('contactAddress', () => {
  it('prefers CONTACT_EMAIL', () => expect(contactAddress({ CONTACT_EMAIL: 'jun@example.com', MAIL_FROM: 'Kaboom <kaboom@example.com>' })).toBe('jun@example.com'));
  it("falls back to the address Kaboom sends its email from", () => expect(contactAddress({ MAIL_FROM: 'Kaboom <kaboom@example.com>' })).toBe('kaboom@example.com'));
  it('falls back when CONTACT_EMAIL is not an address', () => expect(contactAddress({ CONTACT_EMAIL: 'soon', MAIL_FROM: 'kaboom@example.com' })).toBe('kaboom@example.com'));
  it('is null when neither is set', () => expect(contactAddress({})).toBeNull());
});

describe('mail links', () => {
  it('opens an email about a problem, with the questions that help to fix it', () => {
    const link = reportLink('jun@example.com');
    expect(link.startsWith('mailto:jun@example.com?subject=Kaboom%3A%20a%20problem&body=')).toBe(true);
    const body = decodeURIComponent(link.split('&body=')[1]);
    expect(body).toContain('What I was trying to do:');
    expect(body).toContain('What happened instead:');
    expect(body).toContain('do not put a password or a sign-in code');
  });
  it('opens an email with a subject', () => expect(mailLink('jun@example.com', 'Kaboom: a question')).toBe('mailto:jun@example.com?subject=Kaboom%3A%20a%20question'));
});
