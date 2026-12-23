import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestAuth } from './helpers/auth';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { user, emailLog } from '../../src/lib/db/schema';

let t: Awaited<ReturnType<typeof createTestAuth>>;
beforeEach(async () => { t = await createTestAuth(); });
afterEach(async () => { await t.cleanup(); });

const send = (email: string, ip?: string) => t.request('/email-otp/send-verification-otp', { email, type: 'sign-in' }, { ip });
const signIn = (email: string, otp: string) => t.request('/sign-in/email-otp', { email, otp });
const cookieOf = (res: Response) => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');

describe('signing in with an emailed code', () => {
  it('emails a 6-digit code and signs in with it', async () => {
    expect((await send('aina@example.com')).status).toBe(200);
    const [mail] = await readCaptured(t.mailDir);
    expect(mail.to).toBe('aina@example.com');
    expect(mail.subject).toMatch(/^\d{6} is your Kabooom sign-in code$/);

    const res = await signIn('aina@example.com', await t.codeFor('aina@example.com'));
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toContain('better-auth.session_token=');

    const session = await t.auth.api.getSession({ headers: new Headers({ cookie: cookieOf(res) }) });
    expect(session?.user).toMatchObject({ email: 'aina@example.com', name: '', emailVerified: true });
    const days = (new Date(session!.session.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThanOrEqual(30);
  });

  it('treats capitals as the same address', async () => {
    await send('Aina@Example.com');
    await signIn('Aina@Example.com', await t.codeFor('aina@example.com'));
    expect((await send('aina@example.com')).status).toBe(429); // same limit
    await t.ageEmailLog('2 minutes');
    await send('aina@example.com');
    await signIn('aina@example.com', await t.codeFor('aina@example.com'));
    expect(await t.db.select().from(user)).toHaveLength(1);
  });

  it('rejects a malformed address without sending or logging', async () => {
    expect((await send('not-an-email')).status).toBe(400);
    expect(await readCaptured(t.mailDir)).toHaveLength(0);
    expect(await t.db.select().from(emailLog)).toHaveLength(0);
  });

  it('locks a code after three wrong tries', async () => {
    await send('b@example.com');
    const real = await t.codeFor('b@example.com');
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) {
      const res = await signIn('b@example.com', wrong);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('INVALID_OTP');
    }
    const fourth = await signIn('b@example.com', wrong);
    expect(fourth.status).toBe(403);
    expect((await fourth.json()).code).toBe('TOO_MANY_ATTEMPTS');
    expect((await signIn('b@example.com', real)).status).toBe(400);
  });
});

describe('sending limits', () => {
  it('refuses a second code within 60 seconds and keeps the first one valid', async () => {
    await send('c@example.com');
    const first = await t.codeFor('c@example.com');
    const second = await send('c@example.com');
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ code: 'CODE_THROTTLED', message: 'Please wait a minute before asking for another code.' });
    expect(await readCaptured(t.mailDir)).toHaveLength(1);
    expect((await signIn('c@example.com', first)).status).toBe(200);
  });

  it('a newer code replaces the older one', async () => {
    await send('d@example.com');
    const older = await t.codeFor('d@example.com');
    await t.ageEmailLog('61 seconds');
    expect((await send('d@example.com')).status).toBe(200);
    const newer = await t.codeFor('d@example.com');
    if (older !== newer) expect((await signIn('d@example.com', older)).status).toBe(400);
    expect((await signIn('d@example.com', newer)).status).toBe(200);
  });

  it('allows five codes an hour to one address', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await send('e@example.com')).status).toBe(200);
      await t.ageEmailLog('61 seconds');
    }
    const sixth = await send('e@example.com');
    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toEqual({ code: 'CODE_THROTTLED', message: 'Too many codes requested. Try again in an hour.' });
    await t.ageEmailLog('61 minutes');
    expect((await send('e@example.com')).status).toBe(200);
  });

  // The library's own default for sign-in paths is 3 requests per 10 seconds per network address,
  // which a table of friends on one restaurant Wi-Fi would hit at once.
  it('lets eight people on one network address sign in within the same few seconds', async () => {
    const people = Array.from({ length: 8 }, (_, i) => `table${i}@example.com`);
    for (const email of people) expect((await send(email, '198.51.100.20')).status).toBe(200);
    for (const email of people) {
      const res = await t.request('/sign-in/email-otp', { email, otp: await t.codeFor(email) }, { ip: '198.51.100.20' });
      expect(res.status).toBe(200);
    }
    expect(await t.db.select().from(user)).toHaveLength(8);
  });

  it('allows 30 requests per 10 minutes from one network address', async () => {
    for (let i = 0; i < 30; i++) expect((await send(`f${i}@example.com`, '198.51.100.9')).status).toBe(200);
    expect((await send('f30@example.com', '198.51.100.9')).status).toBe(429);
    expect((await send('f31@example.com', '198.51.100.10')).status).toBe(200);
  });
});

describe('a failed send', () => {
  it('is reported, logged, and does not count toward the limits', async () => {
    await t.cleanup();
    const capture = createCaptureMailer(`${process.env.TMPDIR ?? '/tmp'}/kabooom-flaky-${Date.now()}`);
    const flaky = { kind: 'capture' as const, send: vi.fn().mockRejectedValueOnce(new Error('smtp down')).mockImplementation(m => capture.send(m)) };
    t = await createTestAuth({ mailer: flaky });

    const failed = await send('g@example.com');
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ code: 'CODE_SEND_FAILED', message: "We couldn't send the code. Try again in a moment." });
    expect(await t.db.select().from(emailLog)).toMatchObject([{ kind: 'signin_code', toEmail: 'g@example.com', status: 'failed', error: 'smtp down' }]);

    expect((await send('g@example.com')).status).toBe(200);
  });
});

// The library's endpoint takes a name and a picture for a new account from whoever posts the code, and keeps them as they are.
describe('a name and picture sent along with the code', () => {
  const signUp = async (email: string, extra: Record<string, string>) => {
    await send(email);
    expect((await t.request('/sign-in/email-otp', { email, otp: await t.codeFor(email), ...extra })).status).toBe(200);
    return (await t.db.select().from(user).where(eq(user.email, email)))[0];
  };

  it('are not kept when the name breaks the rule for names: /welcome asks for one', async () => {
    expect(await signUp('long@example.com', { name: 'a'.repeat(5000), image: 'https://tracker.example/pixel.png' })).toMatchObject({ name: '', image: null });
  });
  it('are tidied the way a name typed on Kabooom is', async () => {
    expect(await signUp('lines@example.com', { name: ' Aina\r\nBcc: a@example.com ' })).toMatchObject({ name: 'Aina Bcc: a@example.com', image: null });
  });
});

describe('Google sign-in', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Signs in with Google as someone with these details. Only Google's own reply is made up; the library does the rest. */
  async function comeBackFromGoogle(profile: Record<string, unknown>): Promise<Response> {
    await t.cleanup();
    t = await createTestAuth({ google: { clientId: 'id', clientSecret: 'secret' } });
    const started = await t.request('/sign-in/social', { provider: 'google', callbackURL: '/' });
    const state = new URL((await started.json()).url).searchParams.get('state')!;
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const idToken = [part({ alg: 'RS256' }), part({ sub: 'google-1', email: 'aina@example.com', email_verified: true, ...profile }), 'signature'].join('.');
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      expect(String(input instanceof Request ? input.url : input)).toBe('https://oauth2.googleapis.com/token');
      return Response.json({ access_token: 'token', id_token: idToken, token_type: 'Bearer', expires_in: 3600 });
    });
    return t.open(`/callback/google?state=${encodeURIComponent(state)}&code=from-google`, { cookie: cookieOf(started) });
  }

  it("keeps the name and picture Google gives a new account", async () => {
    const back = await comeBackFromGoogle({ name: 'Aina Binti Ali', picture: 'https://lh3.googleusercontent.com/a/aina' });
    expect(back.headers.get('location')).toBe('/');
    expect(await t.db.select().from(user)).toMatchObject([{ email: 'aina@example.com', name: 'Aina Binti Ali', image: 'https://lh3.googleusercontent.com/a/aina', emailVerified: true }]);
  });
  it("leaves the name empty, for /welcome to ask, when Google's is longer than a name may be", async () => {
    await comeBackFromGoogle({ name: 'a'.repeat(51) });
    expect(await t.db.select().from(user)).toMatchObject([{ name: '' }]);
  });

  // It took more than ten minutes, or was finished in another browser: the library no longer knows which sign-in it was.
  it("sends someone whose sign-in can't be finished to the sign-in page, not the library's own error page", async () => {
    const back = await t.open('/callback/google?state=too-old&code=from-google');
    expect(back.status).toBe(302);
    const to = new URL(back.headers.get('location')!);
    expect(to.origin + to.pathname).toBe('http://localhost:4329/signin');
    expect(to.searchParams.get('error')).toBe('google');
  });

  // Someone who said no at Google, or whose account it refused: they are asked again, and their invitation is still where they go next.
  it('comes back to the sign-in page with where they were going, when Google says no', async () => {
    await t.cleanup();
    t = await createTestAuth({ google: { clientId: 'id', clientSecret: 'secret' } });
    const started = await t.request('/sign-in/social', {
      provider: 'google', callbackURL: '/join/abc?from=chat', errorCallbackURL: '/signin?error=google&next=%2Fjoin%2Fabc%3Ffrom%3Dchat',
    });
    expect(started.status).toBe(200);
    const state = new URL((await started.clone().json()).url).searchParams.get('state')!;
    const back = await t.open(`/callback/google?state=${encodeURIComponent(state)}&error=access_denied`, { cookie: cookieOf(started) });
    expect(back.status).toBe(302);
    const to = new URL(back.headers.get('location')!, 'http://localhost:4329');
    expect(to.origin + to.pathname).toBe('http://localhost:4329/signin');
    // The library puts its own word for it after ours; the page reads the first.
    expect(to.searchParams.get('error')).toBe('google');
    expect(to.searchParams.get('next')).toBe('/join/abc?from=chat');
  });

  it('starts when Google is configured', async () => {
    await t.cleanup();
    t = await createTestAuth({ google: { clientId: 'id', clientSecret: 'secret' } });
    const res = await t.request('/sign-in/social', { provider: 'google', callbackURL: '/' });
    expect(res.status).toBe(200);
    const url = new URL((await res.json()).url);
    expect(url.host).toBe('accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:4329/api/auth/callback/google');
  });
  it('is unavailable otherwise', async () => {
    const res = await t.request('/sign-in/social', { provider: 'google', callbackURL: '/' });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});

describe('simultaneous requests for one address', () => {
  // Without a lock, every request saw "nothing sent yet" and all of them got through.
  it('let exactly one through, send one email, and keep that code valid', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => send('h@example.com')));
    expect(results.map(r => r.status).sort()).toEqual([200, 429, 429, 429, 429, 429, 429, 429, 429, 429]);
    expect(await readCaptured(t.mailDir)).toHaveLength(1);
    expect((await signIn('h@example.com', await t.codeFor('h@example.com'))).status).toBe(200);
  });
});

// The library refuses a request a browser sends from another site. A preview has two addresses of its own, and people open either.
describe('asking for a code from another address', () => {
  const branch = 'https://kabooom-git-new-menu.vercel.app';
  const sendFrom = (origin: string) =>
    t.request('/email-otp/send-verification-otp', { email: 'n@example.com', type: 'sign-in' }, { origin, cookie: 'theme=dark' });

  it("is refused when it isn't one of the site's own", async () => {
    expect((await sendFrom(branch)).status).toBe(403);
    expect(await readCaptured(t.mailDir)).toEqual([]);
  });
  it('works from one named as its own, and still from no other', async () => {
    await t.cleanup();
    t = await createTestAuth({ otherAddresses: [branch] });
    expect((await sendFrom('https://kabooom-git-other.vercel.app')).status).toBe(403);
    expect((await sendFrom(branch)).status).toBe(200);
    expect(await readCaptured(t.mailDir)).toHaveLength(1);
  });
});

describe("the sign-in library's own profile endpoint", () => {
  const signedIn = async (email: string) => {
    await send(email);
    return cookieOf(await signIn(email, await t.codeFor(email)));
  };

  it('is switched off, so a name can only change through the 1–50 character rule', async () => {
    const cookie = await signedIn('k@example.com');
    const res = await t.request('/update-user', { name: 'x'.repeat(5000), image: 'https://tracker.example/pixel.gif' }, { cookie });
    expect(res.status).toBe(404);
    const [row] = await t.db.select().from(user);
    expect(row.name).toBe('');
    expect(row.image).toBeNull();
  });

  it("still lets Kabooom's own server code change a name", async () => {
    const cookie = await signedIn('m@example.com');
    await t.auth.api.updateUser({ body: { name: 'Mei' }, headers: new Headers({ cookie }) });
    const [row] = await t.db.select().from(user);
    expect(row.name).toBe('Mei');
  });
});
