import { authErrorMessage, codeToSend, normalizeCode, type AuthProblem } from '../lib/auth/messages';

/**
 * The sign-in page's behaviour, and the Sign out button's. Everything is found by `data-auth`
 * attributes, so the markup (src/pages/signin.astro) and this file meet only at those names.
 */

/** The sign-in library's browser client, built from the library's own code. */
async function loadClient() {
  const [{ createAuthClient }, { emailOTPClient }] = await Promise.all([import('better-auth/client'), import('better-auth/client/plugins')]);
  return createAuthClient({ plugins: [emailOTPClient()] });
}

let client: ReturnType<typeof loadClient> | undefined;

/**
 * The client, loaded the first time a page with sign-in controls needs it: it's most of this site's script, and only
 * the sign-in page and Sign out use it. A load that fails is tried again next time.
 */
function authClient(): ReturnType<typeof loadClient> {
  client ??= loadClient().catch(error => {
    client = undefined;
    throw error;
  });
  return client;
}

/** Starts loading the client as soon as a page shows controls that use it, so the first tap doesn't wait for it. */
function preloadClient(): void {
  authClient().catch(() => {});
}

/**
 * Makes a call to the sign-in library and says what went wrong, or null. The library answers with an error when the server refuses,
 * but throws when the server can't be reached, and so does loading the library: both come back as a problem to tell the person.
 */
async function problemWith(call: (client: Awaited<ReturnType<typeof loadClient>>) => Promise<{ error: AuthProblem | null }>): Promise<AuthProblem | null> {
  try {
    return (await call(await authClient())).error;
  } catch {
    return { unreachable: true };
  }
}

/** Matches the server's limit of one code per address per minute. */
const RESEND_SECONDS = 60;

const wired = new WeakSet<Element>();

/** Disables a button while its request runs, so a double tap can't send two. */
async function busy<T>(button: HTMLButtonElement | null, work: () => Promise<T>): Promise<T> {
  if (button) button.disabled = true;
  try {
    return await work();
  } finally {
    if (button) button.disabled = false;
  }
}

function wireSignOut(root: ParentNode): void {
  root.querySelectorAll<HTMLButtonElement>('[data-auth="signout"]').forEach(button => {
    if (wired.has(button)) return;
    wired.add(button);
    preloadClient();
    const errorLine = root.querySelector<HTMLElement>('[data-auth="signout-error"]');
    button.addEventListener('click', async () => {
      if (errorLine) errorLine.textContent = '';
      const problem = await busy(button, () => problemWith(client => client.signOut()));
      if (problem) {
        // Someone about to hand their phone on has to know they are still signed in.
        if (errorLine) errorLine.textContent = `You're still signed in. ${problem.unreachable ? 'Check your connection and try again.' : 'Try again.'}`;
        return;
      }
      // A full page load, so the next page is rendered for a signed-out visitor.
      location.assign('/');
    });
  });
}

function wireSignIn(root: ParentNode): void {
  const emailForm = root.querySelector<HTMLFormElement>('form[data-auth="email-form"]');
  const codeForm = root.querySelector<HTMLFormElement>('form[data-auth="code-form"]');
  if (!emailForm || !codeForm || wired.has(emailForm)) return;
  wired.add(emailForm);
  preloadClient();

  const next = emailForm.closest<HTMLElement>('[data-next]')?.dataset.next ?? '/';
  const errorLine = root.querySelector<HTMLElement>('[data-auth="error"]');
  const sentTo = codeForm.querySelector<HTMLElement>('[data-auth="sent-to"]');
  const emailInput = emailForm.querySelector<HTMLInputElement>('input[name="email"]')!;
  const codeInput = codeForm.querySelector<HTMLInputElement>('input[name="code"]')!;
  const sendButton = emailForm.querySelector<HTMLButtonElement>('button[type="submit"]');
  const verifyButton = codeForm.querySelector<HTMLButtonElement>('button[type="submit"]');
  const resend = codeForm.querySelector<HTMLButtonElement>('[data-auth="resend"]');
  const changeEmail = codeForm.querySelector<HTMLButtonElement>('[data-auth="change-email"]');
  const google = root.querySelector<HTMLButtonElement>('[data-auth="google"]');

  let email = '';
  let countdown: ReturnType<typeof setInterval> | undefined;
  // The code box sends itself once the code is in (quick wins). Each code allows three tries, so a code that was refused isn't
  // sent again by itself (Sign in still sends it), and nothing is sent while a try is under way or after one has worked.
  const refused = new Set<string>();
  let trying = false;
  let signedIn = false;

  const showError = (message: string) => {
    if (errorLine) errorLine.textContent = message;
  };

  /** Counts the resend button down from a minute, then enables it. */
  const startCountdown = () => {
    if (!resend) return;
    clearInterval(countdown);
    let left = RESEND_SECONDS;
    const tick = () => {
      // The page was swapped away: stop.
      if (!resend.isConnected) return clearInterval(countdown);
      resend.disabled = left > 0;
      resend.textContent = left > 0 ? `Send a new code in ${left}s` : 'Send a new code';
      if (left-- <= 0) clearInterval(countdown);
    };
    tick();
    countdown = setInterval(tick, 1000);
  };

  /** Asks the server to email a code. Returns whether it did. */
  const sendCode = async (): Promise<boolean> => {
    showError('');
    const problem = await problemWith(client => client.emailOtp.sendVerificationOtp({ email, type: 'sign-in' }));
    if (problem) showError(authErrorMessage(problem, 'send'));
    return !problem;
  };

  emailForm.addEventListener('submit', async event => {
    event.preventDefault();
    // People type addresses with capitals and stray spaces; they are all the same address.
    email = emailInput.value.trim().toLowerCase();
    if (!(await busy(sendButton, sendCode))) return;
    if (sentTo) sentTo.textContent = `We sent a code to ${email}`;
    emailForm.hidden = true;
    codeForm.hidden = false;
    codeInput.value = '';
    codeInput.focus();
    startCountdown();
  });

  codeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (trying || signedIn) return;
    trying = true;
    showError('');
    const otp = normalizeCode(codeInput.value);
    try {
      const problem = await busy(verifyButton, () => problemWith(client => client.signIn.emailOtp({ email, otp })));
      if (problem) {
        // One that never arrived wasn't refused: it can still send itself.
        if (!problem.unreachable) refused.add(otp);
        showError(authErrorMessage(problem, 'verify'));
        codeInput.select();
        return;
      }
      signedIn = true;
      // A full page load: the server decides where a signed-in person lands (the name step comes first).
      location.assign(next);
    } finally {
      trying = false;
    }
  });

  // Six digits in, typed, pasted ("482 913") or filled in from Mail: send them, with no tap on Sign in.
  codeInput.addEventListener('input', () => {
    if (!trying && !signedIn && codeToSend(codeInput.value, refused)) codeForm.requestSubmit();
  });

  resend?.addEventListener('click', async () => {
    // startCountdown owns the button's disabled state from here on.
    resend.disabled = true;
    if (await sendCode()) {
      refused.clear();
      startCountdown();
    } else resend.disabled = false;
  });

  changeEmail?.addEventListener('click', () => {
    clearInterval(countdown);
    refused.clear();
    showError('');
    codeForm.hidden = true;
    emailForm.hidden = false;
    emailInput.value = email;
    emailInput.focus();
  });

  google?.addEventListener('click', async () => {
    showError('');
    // On success the browser leaves for Google; only a failure comes back here. One that fails at Google comes back to this page, which
    // still knows where they were going, such as their invitation.
    const errorCallbackURL = `/signin?error=google&next=${encodeURIComponent(next)}`;
    const problem = await busy(google, () => problemWith(client => client.signIn.social({ provider: 'google', callbackURL: next, errorCallbackURL })));
    if (problem) showError(authErrorMessage(problem, 'verify'));
  });
}

/** Wires whatever sign-in controls are on the page. Safe to call after every navigation. */
export function initAuthForms(root: ParentNode = document): void {
  wireSignOut(root);
  wireSignIn(root);
}
