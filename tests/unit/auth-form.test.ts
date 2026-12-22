import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initAuthForms } from '../../src/scripts/auth';

/**
 * The sign-in page's own script, and Sign out. The library that talks to the server is stood in for: it answers `{ error }` when
 * the server refuses, and throws when the server can't be reached, as the real one does.
 */

const server = vi.hoisted(() => ({ send: vi.fn(), verify: vi.fn(), google: vi.fn(), signOut: vi.fn() }));
vi.mock('better-auth/client', () => ({
  createAuthClient: () => ({
    emailOtp: { sendVerificationOtp: server.send },
    signIn: { emailOtp: server.verify, social: server.google },
    signOut: server.signOut,
  }),
}));
vi.mock('better-auth/client/plugins', () => ({ emailOTPClient: () => ({}) }));

const NO_CONNECTION = "Couldn't reach Kabooom. Check your connection and try again.";
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const q = <T extends HTMLElement = HTMLElement>(name: string) => document.querySelector<T>(`[data-auth="${name}"]`)!;
const button = (within: string) => q(within).querySelector<HTMLButtonElement>('button[type="submit"]')!;
const send = (form: string) => q<HTMLFormElement>(form).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
let went: ReturnType<typeof vi.spyOn>;

const signInPage = (next = '/') => {
  document.body.innerHTML = `<div data-next="${next}">
    <p role="alert" data-auth="error"></p>
    <button type="button" data-auth="google">Continue with Google</button>
    <form data-auth="email-form"><input name="email" /><button type="submit">Send code</button></form>
    <form data-auth="code-form" hidden>
      <p data-auth="sent-to"></p><input name="code" /><button type="submit">Sign in</button>
      <button type="button" data-auth="resend" disabled>Send a new code</button>
      <button type="button" data-auth="change-email">Use a different email</button>
    </form>
  </div>`;
  initAuthForms();
};
const box = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
/** Asks for a code that is sent, so the code box shows. */
async function askedForCode(): Promise<void> {
  server.send.mockResolvedValueOnce({ data: {}, error: null });
  box('email').value = 'Aina@Example.com';
  send('email-form');
  await vi.waitFor(() => expect(q('code-form').hidden).toBe(false));
}

beforeEach(() => {
  for (const call of Object.values(server)) call.mockReset();
  went = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('asking for a code', () => {
  it('says so when Kabooom cannot be reached, and can be tried again', async () => {
    signInPage();
    server.send.mockImplementationOnce(offline);
    box('email').value = 'aina@example.com';
    send('email-form');
    await vi.waitFor(() => expect(q('error').textContent).toBe(NO_CONNECTION));
    expect(button('email-form').disabled).toBe(false);
    expect(q('code-form').hidden).toBe(true);
    // The connection is back: the same tap works, and the message goes.
    await askedForCode();
    expect(q('error').textContent).toBe('');
    expect(server.send).toHaveBeenLastCalledWith({ email: 'aina@example.com', type: 'sign-in' });
  });

  it('for a new one, says so too, and gives the button back', async () => {
    signInPage();
    await askedForCode();
    const resend = q<HTMLButtonElement>('resend');
    resend.disabled = false;
    server.send.mockImplementationOnce(offline);
    resend.click();
    await vi.waitFor(() => expect(q('error').textContent).toBe(NO_CONNECTION));
    expect(resend.disabled).toBe(false);
  });
});

describe('sending the code', () => {
  it('says so when Kabooom cannot be reached, and the same code can be sent again', async () => {
    signInPage('/join/abc');
    await askedForCode();
    server.verify.mockImplementationOnce(offline).mockResolvedValueOnce({ data: {}, error: null });
    box('code').value = '482913';
    box('code').dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(q('error').textContent).toBe(NO_CONNECTION));
    expect(button('code-form').disabled).toBe(false);
    // It was never refused, only never heard: typed again, it sends itself again.
    box('code').dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(went).toHaveBeenCalledWith('/join/abc'));
    expect(server.verify).toHaveBeenCalledTimes(2);
  });

  it('a code the server refused is not sent again by itself', async () => {
    signInPage();
    await askedForCode();
    server.verify.mockResolvedValue({ data: null, error: { status: 400, code: 'INVALID_OTP' } });
    box('code').value = '482913';
    box('code').dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(q('error').textContent).toMatch(/That code isn't right/));
    box('code').dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(server.verify).toHaveBeenCalledTimes(1);
  });
});

describe('Continue with Google', () => {
  it('comes back to the page it was started from, invitation and all, when it does not finish', async () => {
    signInPage('/join/abc?from=chat');
    server.google.mockResolvedValue({ data: {}, error: null });
    q('google').click();
    await vi.waitFor(() => expect(server.google).toHaveBeenCalled());
    expect(server.google).toHaveBeenCalledWith({
      provider: 'google', callbackURL: '/join/abc?from=chat', errorCallbackURL: '/signin?error=google&next=%2Fjoin%2Fabc%3Ffrom%3Dchat',
    });
  });

  it('says so when Kabooom cannot be reached, and can be tried again', async () => {
    signInPage();
    server.google.mockImplementationOnce(offline);
    q('google').click();
    await vi.waitFor(() => expect(q('error').textContent).toBe(NO_CONNECTION));
    expect(q<HTMLButtonElement>('google').disabled).toBe(false);
  });
});

describe('Sign out', () => {
  const accountPage = () => {
    document.body.innerHTML = '<button type="button" data-auth="signout">Sign out</button><p role="alert" data-auth="signout-error"></p>';
    initAuthForms();
  };

  it('goes to the front page once signed out', async () => {
    accountPage();
    server.signOut.mockResolvedValue({ data: { success: true }, error: null });
    q('signout').click();
    await vi.waitFor(() => expect(went).toHaveBeenCalledWith('/'));
    expect(q('signout-error').textContent).toBe('');
  });

  // Someone handing a shared phone on must not be told they are out when they aren't.
  it.each([
    ['the server refuses', async () => ({ data: null, error: { status: 500 } }), "You're still signed in. Try again."],
    ['Kabooom cannot be reached', offline, "You're still signed in. Check your connection and try again."],
  ])('stays, says so and can be tried again when %s', async (_, answer, message) => {
    accountPage();
    server.signOut.mockImplementationOnce(answer);
    q('signout').click();
    await vi.waitFor(() => expect(q('signout-error').textContent).toBe(message));
    expect(went).not.toHaveBeenCalled();
    expect(q<HTMLButtonElement>('signout').disabled).toBe(false);
  });
});
