import { describe, it, expect } from 'vitest';
import { codeToSend, normalizeCode, authErrorMessage } from '../../src/lib/auth/messages';

// Quick wins: the code box sends itself as soon as the code is in. Each code allows three tries, so it never sends one by itself
// that isn't exactly six digits, or one that was already refused.
describe('codeToSend', () => {
  const none = new Set<string>();
  it.each([['482913', '482913'], ['482 913', '482913'], ['482-913', '482913'], [' 482913\n', '482913'], ['Your code: 482913', '482913']])(
    '%j is sent as %j', (input, code) => expect(codeToSend(input, none)).toBe(code));
  it.each([[''], ['48291'], ['482 91'], ['4829135'], ['482 913 5'], ['abc']])(
    '%j is not sent: not exactly six digits (seven are never cut to six)', input => expect(codeToSend(input, none)).toBeNull());
  it('does not send again a code that was refused, typed however', () => {
    const refused = new Set(['482913']);
    expect(codeToSend('482913', refused)).toBeNull();
    expect(codeToSend('482 913', refused)).toBeNull();
    expect(codeToSend('482914', refused)).toBe('482914');
  });
});

describe('normalizeCode', () => {
  it.each([['482913', '482913'], ['482 913', '482913'], [' 482913\n', '482913'], ['482-913', '482913'], ['4829135', '482913'], ['abc', '']])(
    '%j becomes %j', (input, code) => expect(normalizeCode(input)).toBe(code));
});

describe('authErrorMessage', () => {
  it.each([
    [{ code: 'CODE_THROTTLED', message: 'Too many codes requested. Try again in an hour.' }, 'send', 'Too many codes requested. Try again in an hour.'],
    [{ code: 'CODE_SEND_FAILED' }, 'send', "We couldn't send the code. Try again in a moment."],
    [{ code: 'INVALID_EMAIL' }, 'send', 'Enter a valid email address.'],
    [{ code: 'INVALID_OTP' }, 'verify', "That code isn't right. Use the newest code we sent and try again."],
    [{ code: 'OTP_EXPIRED' }, 'verify', 'That code has expired. Ask for a new one.'],
    [{ code: 'TOO_MANY_ATTEMPTS' }, 'verify', 'Too many tries. Ask for a new code.'],
    [{ status: 429 }, 'send', 'Too many requests. Try again in a few minutes.'],
    [{ status: 500 }, 'send', "We couldn't send the code. Try again in a moment."],
    [{ status: 500 }, 'verify', 'Something went wrong. Try again.'],
    [null, 'verify', 'Something went wrong. Try again.'],
    [{ unreachable: true }, 'send', "Couldn't reach Kabooom. Check your connection and try again."],
    [{ unreachable: true }, 'verify', "Couldn't reach Kabooom. Check your connection and try again."],
  ] as const)('%j while %s → %s', (error, context, message) => expect(authErrorMessage(error, context)).toBe(message));
});
