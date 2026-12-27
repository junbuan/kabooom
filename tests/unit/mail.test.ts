// @vitest-environment node
import { afterEach, describe, it, expect, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectMailer } from '../../src/lib/mail/mailer';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { createSmtpMailer } from '../../src/lib/mail/smtp';
import { inviteEmail, signInCodeEmail, reminderEmail } from '../../src/lib/mail/templates';

const smtp = { SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASS: 'p', MAIL_FROM: 'Kabooom <k@example.com>' };
const message = { to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };

describe('selectMailer', () => {
  it('captures when MAIL_CAPTURE_DIR is set', () => expect(selectMailer({ MAIL_CAPTURE_DIR: '/tmp/x' }).kind).toBe('capture'));
  it('refuses to capture on Vercel', () =>
    expect(() => selectMailer({ MAIL_CAPTURE_DIR: '/tmp/x', VERCEL: '1' })).toThrow('MAIL_CAPTURE_DIR is not allowed on Vercel'));
  it('uses SMTP when every setting is present', () => expect(selectMailer(smtp).kind).toBe('smtp'));
  it('names each missing SMTP setting', () => {
    const { SMTP_PASS, MAIL_FROM, ...partial } = smtp;
    expect(() => selectMailer(partial)).toThrow(/SMTP_PASS.*MAIL_FROM/);
  });
  it('fails clearly when nothing is configured', () =>
    expect(() => selectMailer({})).toThrow(/SMTP_HOST.*SMTP_PORT.*SMTP_USER.*SMTP_PASS.*MAIL_FROM/));
  it('refuses a port that is not a number', () =>
    expect(() => selectMailer({ ...smtp, SMTP_PORT: 'ssl' })).toThrow('SMTP_PORT must be a number'));

  // A preview is a copy of the site for looking at. Left without the password, it can't email anyone's friends.
  describe('on a preview left without the password', () => {
    const { SMTP_PASS, ...partial } = smtp;
    const preview = { ...partial, VERCEL: '1', VERCEL_ENV: 'preview' };

    it('lets pages open, and says why nothing can be sent', async () => {
      const mailer = selectMailer(preview);
      expect(mailer.kind).toBe('none');
      await expect(mailer.send(message)).rejects.toThrow('This preview sends no email. Missing: SMTP_PASS');
    });
    it('is as strict as ever on the live site', () =>
      expect(() => selectMailer({ ...preview, VERCEL_ENV: 'production' })).toThrow('Email is not configured. Missing: SMTP_PASS'));
    it('sends when it is given every setting', () => expect(selectMailer({ ...preview, SMTP_PASS }).kind).toBe('smtp'));
  });

  // Every start of the server loads what its pages import, and most visits send nothing.
  describe('the email library', () => {
    // An address on this computer that nothing answers: were the real library used here, it would reach nobody.
    const nowhere = { ...smtp, SMTP_HOST: 'localhost', SMTP_PORT: '1' };
    const sent = vi.fn(async () => {});
    const createSmtpMailer = vi.fn(() => ({ kind: 'smtp', send: sent }));
    const loaded = vi.fn(() => ({ createSmtpMailer }));
    afterEach(() => {
      vi.doUnmock('../../src/lib/mail/smtp');
      vi.clearAllMocks();
    });

    it('is loaded by the first email, not by choosing the mailer, and is kept for the next', async () => {
      vi.doMock('../../src/lib/mail/smtp', loaded);
      const mailer = selectMailer(nowhere);
      expect(loaded).not.toHaveBeenCalled();
      await mailer.send(message);
      await mailer.send({ ...message, subject: 'Second' });
      expect(createSmtpMailer).toHaveBeenCalledOnce();
      expect(createSmtpMailer).toHaveBeenCalledWith({ host: 'localhost', port: 1, user: 'u', pass: 'p', from: 'Kabooom <k@example.com>' });
      expect(sent.mock.calls).toEqual([[message], [{ ...message, subject: 'Second' }]]);
    });
    it('is asked for again by the next email when it could not be loaded', async () => {
      vi.doMock('../../src/lib/mail/smtp', loaded);
      createSmtpMailer.mockImplementationOnce(() => { throw new Error('not this time'); });
      const mailer = selectMailer(nowhere);
      await expect(mailer.send(message)).rejects.toThrow('not this time');
      await mailer.send(message);
      expect(sent).toHaveBeenCalledOnce();
    });
  });
});

describe('capture mailer', () => {
  it('records messages oldest first, creating the folder', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'kabooom-mail-')), 'nested');
    const mailer = createCaptureMailer(dir);
    await mailer.send(message);
    await mailer.send({ ...message, subject: 'Second' });
    const captured = await readCaptured(dir);
    expect(captured.map(m => m.subject)).toEqual(['Hi', 'Second']);
    expect(captured[0]).toMatchObject(message);
    expect(new Date(captured[0].sentAt).toISOString()).toBe(captured[0].sentAt);
  });
  it('reads a missing folder as empty', async () => expect(await readCaptured('/tmp/kabooom-no-such-folder')).toEqual([]));
});

describe('SMTP mailer', () => {
  const sendMail = vi.fn(async () => ({}));
  const createTransport = vi.fn(() => ({ sendMail })) as never;
  const config = { host: 'smtp.gmail.com', port: 465, user: 'u', pass: 'p', from: 'Kabooom <k@example.com>' };

  it('opens a small pooled, secure connection on port 465', () => {
    createSmtpMailer(config, createTransport);
    expect(createTransport).toHaveBeenLastCalledWith({
      host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: 'u', pass: 'p' }, pool: true, maxConnections: 3,
      // A slow or silent mail server gives up in seconds, not nodemailer's default of minutes.
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    });
  });
  it('is not implicitly secure on other ports', () => {
    createSmtpMailer({ ...config, port: 587 }, createTransport);
    expect(createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ port: 587, secure: false }));
  });
  it('sends with the configured From line', async () => {
    await createSmtpMailer(config, createTransport).send(message);
    expect(sendMail).toHaveBeenCalledWith({ from: 'Kabooom <k@example.com>', ...message });
  });
  it('passes a delivery failure on', async () => {
    sendMail.mockRejectedValueOnce(new Error('smtp down'));
    await expect(createSmtpMailer(config, createTransport).send(message)).rejects.toThrow('smtp down');
  });
});

describe('signInCodeEmail', () => {
  const email = signInCodeEmail({ code: '482913' });
  it('leads the subject with the code', () => expect(email.subject).toBe('482913 is your Kabooom sign-in code'));
  it('says when it expires and that it can be ignored', () => {
    for (const body of [email.text, email.html]) {
      expect(body).toContain('482913');
      expect(body).toContain('expires in 10 minutes');
      expect(body).toContain("If you didn't ask for this, you can ignore this email.");
    }
  });
  it('carries no remote content', () => {
    expect(email.html).not.toMatch(/<img|src=|<link|<script/i);
    expect(email.html).toContain('style="');
  });
  it('never treats what it is given as markup', () =>
    expect(signInCodeEmail({ code: '<b>1</b>' }).html).not.toContain('<b>'));
});

describe('inviteEmail', () => {
  const email = inviteEmail({ hostName: 'Aina', title: 'Steamboat <Night>', when: { startsAt: new Date('2026-10-31T11:00:00Z'), endsAt: null, allDay: false }, place: 'Haidilao SS15', link: 'http://localhost:4329/invite/abc' });
  it('names who invited them to what', () => expect(email.subject).toBe('Aina invited you to Steamboat <Night>'));
  it('says when, where, and how to open it', () => {
    // The year shows once 2026 is over.
    expect(email.text).toMatch(/Sat, 31 Oct( 2026)? · 7:00 PM · Haidilao SS15/);
    expect(email.text).toContain('View invitation: http://localhost:4329/invite/abc');
    expect(email.text).toContain("If you weren't expecting this, you can ignore this email.");
    // The same invitation again in Bahasa Malaysia, below the English: the link works from either.
    expect(email.text).toContain('menjemput anda ke');
    expect(email.text).toContain('Lihat jemputan: http://localhost:4329/invite/abc');
    expect(email.text).toContain('Jika anda tidak menjangkakan e-mel ini, anda boleh mengabaikannya.');
    expect(email.text.indexOf('View invitation')).toBeLessThan(email.text.indexOf('Lihat jemputan'));
    expect(email.html).toContain('lang="ms"');
    expect(email.html).toContain('Lihat jemputan</a>');
    expect(email.html).toMatch(/href="http:\/\/localhost:4329\/invite\/abc"/);
  });
  it('never treats a title as markup', () => {
    expect(email.html).toContain('Steamboat &lt;Night&gt;');
    expect(email.html).not.toContain('<Night>');
  });
  it('says the date is still to be decided while it is being voted on', () => {
    const voting = inviteEmail({ hostName: 'Aina', title: 'Steamboat Night', when: { startsAt: new Date('2026-10-31T11:00:00Z'), endsAt: null, allDay: false }, place: 'Haidilao SS15', link: 'http://localhost:4329/invite/abc', dateVoteOpen: true });
    expect(voting.text).toContain('Date to be decided · Haidilao SS15');
    expect(voting.html).toContain('Date to be decided · Haidilao SS15');
  });
});

describe('reminderEmail', () => {
  const steamboat = { amountSen: 5989, payerName: 'Aina', billDescription: 'Haidilao <SS15>', eventTitle: 'Steamboat Night', link: 'http://localhost:4329/events/e1/bills/b1', payDetails: 'Maybank 1234' };
  const karaoke = { amountSen: 4500, payerName: 'Mei', billDescription: 'Bubble tea', eventTitle: 'Karaoke', link: 'http://localhost:4329/events/e2/bills/b2', payDetails: '' };
  const email = reminderEmail({ lines: [steamboat, karaoke], accountLink: 'http://localhost:4329/account' });
  it('adds up what is owed in the subject', () => expect(email.subject).toBe('Reminder: you owe RM 104.89 on Kabooom'));
  it('lists each share with its link and, when set, how to pay', () => {
    expect(email.text).toContain('RM 59.89 to Aina for Haidilao <SS15> (Steamboat Night)\nhttp://localhost:4329/events/e1/bills/b1\nHow to pay Aina: Maybank 1234');
    expect(email.text).toContain('RM 45.00 to Mei for Bubble tea (Karaoke)\nhttp://localhost:4329/events/e2/bills/b2');
    expect(email.text).not.toContain('How to pay Mei');
    expect(email.text).toContain('Turn these reminders off on your Account page: http://localhost:4329/account');
    expect(email.html).toMatch(/href="http:\/\/localhost:4329\/events\/e1\/bills\/b1"/);
    expect(email.html).toContain('How to pay Aina: Maybank 1234');
  });
  it('never treats what it is given as markup', () => {
    expect(email.html).toContain('Haidilao &lt;SS15&gt;');
    expect(email.html).not.toContain('<SS15>');
  });
  it('says who sent a reminder by hand, with no way to turn it off', () => {
    const byHand = reminderEmail({ lines: [steamboat], remindedBy: 'Aina' });
    expect(byHand.subject).toBe('Reminder: you owe RM 59.89 on Kabooom');
    expect(byHand.text).toContain('Aina sent you a reminder.');
    expect(byHand.text).not.toContain('Turn these reminders off');
  });
});

// Review suggestion 13: "How to pay me" takes several lines, and a reminder must show each on its own line.
describe('reminders with several ways to pay', () => {
  const line = { amountSen: 2000, payerName: 'Aina', billDescription: 'Boba', eventTitle: 'Steamboat Night', link: 'https://kabooom.example/events/e/bills/b', payDetails: 'DuitNow 012-345 6789\nMaybank 1140 1234 5678' };

  it('keeps each way to pay on its own line in the text, and a break in the HTML', () => {
    const email = reminderEmail({ lines: [line] });
    expect(email.text).toContain('How to pay Aina: DuitNow 012-345 6789\nMaybank 1140 1234 5678');
    expect(email.html).toContain('How to pay Aina: DuitNow 012-345 6789<br>Maybank 1140 1234 5678');
  });

  it('still shows what was typed as text, never as markup', () => {
    const email = reminderEmail({ lines: [{ ...line, payDetails: '<b>DuitNow</b>\n012' }] });
    expect(email.html).not.toContain('<b>DuitNow</b>');
    expect(email.html).toContain('&lt;b&gt;DuitNow&lt;/b&gt;<br>012');
  });
});
