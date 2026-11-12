import { describe, it, expect } from 'vitest';
import { normalizeCode, authErrorMessage } from '../../src/lib/auth/messages';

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
  ] as const)('%j while %s → %s', (error, context, message) => expect(authErrorMessage(error, context)).toBe(message));
});
