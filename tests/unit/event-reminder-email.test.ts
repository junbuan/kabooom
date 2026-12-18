import { describe, it, expect } from 'vitest';
import { cutPlan, eventReminderEmail, REMINDER_PLAN_MAX, type EventReminderInput } from '../../src/lib/mail/templates';

/** The email the day before an event: when, where, the plan, a map link and who is going. */

const input: EventReminderInput = {
  title: 'Steamboat Night', when: 'Sat, 12 Dec · 7:00 PM', place: 'Haidilao SS15', mapLink: 'https://www.google.com/maps/search/?api=1&query=Haidilao%20SS15',
  plan: 'Meet at the lobby.\nBring a jacket.', going: ['Aina', 'Fariq', 'Mei'], goingMore: 5, answer: 'going',
  link: 'https://kabooom.test/events/abc', accountLink: 'https://kabooom.test/account',
};

describe('eventReminderEmail', () => {
  it('says it is tomorrow, and gives when, where, the map, the plan and who is going, in both parts', () => {
    const mail = eventReminderEmail(input);
    expect(mail.subject).toBe('Tomorrow: Steamboat Night');
    expect(mail.text).toBe([
      'Tomorrow: Steamboat Night',
      'When: Sat, 12 Dec · 7:00 PM\nWhere: Haidilao SS15\nMap: https://www.google.com/maps/search/?api=1&query=Haidilao%20SS15',
      'Plan:\nMeet at the lobby.\nBring a jacket.',
      'Going (8): Aina, Fariq, Mei and 5 more',
      'View event: https://kabooom.test/events/abc',
      'Turn these emails off on your Account page: https://kabooom.test/account',
    ].join('\n\n') + '\n');
    expect(mail.html).toContain('It&#39;s tomorrow'.replace('&#39;', "'"));
    expect(mail.html).toContain('Meet at the lobby.<br>Bring a jacket.');
    expect(mail.html).toContain('Going (8)');
    expect(mail.html).toContain('href="https://kabooom.test/events/abc"');
    expect(mail.html).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=Haidilao%20SS15"');
  });

  it('leaves out a plan or a guest list that is not there, and the way to turn it off when no link is given', () => {
    const mail = eventReminderEmail({ ...input, plan: '', going: [], goingMore: 0, accountLink: undefined });
    expect(mail.text).not.toContain('Plan:');
    expect(mail.text).not.toContain('Going (');
    expect(mail.text).not.toContain('Turn these emails off');
    expect(mail.html).not.toContain('Account page');
  });

  it('offers to mute just this event, before the line that turns these emails off, when given where its Mute button is', () => {
    const mail = eventReminderEmail({ ...input, muteLink: 'https://kabooom.test/events/abc#mute' });
    expect(mail.text).toContain(
      'View event: https://kabooom.test/events/abc\n\nMute this event to stop its emails: https://kabooom.test/events/abc#mute\n\nTurn these emails off on your Account page',
    );
    expect(mail.html).toContain('href="https://kabooom.test/events/abc#mute"');
    expect(mail.html).toContain('>Mute this event</a> to stop its emails.');
    expect(eventReminderEmail(input).text).not.toContain('Mute');
    expect(eventReminderEmail(input).html).not.toContain('Mute');
  });

  it('asks someone who said Maybe whether that has changed', () => {
    const mail = eventReminderEmail({ ...input, answer: 'maybe' });
    expect(mail.text).toContain('You answered Maybe. If your plans have changed, tell your friends: https://kabooom.test/events/abc');
    expect(mail.html).toContain('You answered Maybe.');
    expect(eventReminderEmail(input).text).not.toContain('Maybe');
  });

  it('never lets what an organiser typed become markup', () => {
    const mail = eventReminderEmail({ ...input, title: '<b>Hot</b> & "spicy"', place: '<script>x</script>', plan: '<img src=x onerror=1>', going: ['<i>Aina</i>'], goingMore: 0 });
    expect(mail.html).not.toContain('<b>Hot');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).not.toContain('<i>Aina');
    expect(mail.html).toContain('&lt;b&gt;Hot&lt;/b&gt; &amp; &quot;spicy&quot;');
  });
});

describe('cutPlan', () => {
  it('keeps a short plan as it is, with its lines', () => expect(cutPlan('Meet at 6.\r\nBring cash.\n')).toEqual({ text: 'Meet at 6.\nBring cash.', cut: false }));
  it('cuts a long one at a whole word, with an ellipsis', () => {
    const cut = cutPlan('word '.repeat(300));
    expect(cut.cut).toBe(true);
    expect(cut.text.length).toBeLessThanOrEqual(REMINDER_PLAN_MAX + 1);
    expect(cut.text.endsWith('word…')).toBe(true);
  });
  it('cuts a plan with no spaces where it must', () => expect(cutPlan('x'.repeat(900)).text).toBe(`${'x'.repeat(REMINDER_PLAN_MAX)}…`));
});
