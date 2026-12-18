import { describe, it, expect } from 'vitest';
import type { ActivityDetails, ActivityKind, ActivityRow } from '../../src/lib/activity';
import { activityHref, activityIcon, activityText, dayLabel, foldAnswerChanges, timeLabel, todoIcon, todoText } from '../../src/lib/activity-copy';
import { ICON_BODIES } from '../../src/lib/icons';

/** How Notifications (once Activity) words each line, from the viewer's side (spec §6.5, §6.6). */

const AINA = 'u-aina';
const FARIQ = 'u-fariq';
const MEI = 'u-mei';
const base = { eventTitle: 'Steamboat Night', billDescription: 'Haidilao SS15', payerName: 'Aina' };
let id = 0;
const row = (kind: ActivityKind, actor: string | null, details: ActivityDetails, more: Partial<ActivityRow> = {}): ActivityRow => ({
  id: ++id, kind, eventId: 'e1', billId: 'b1', actorUserId: actor, createdAt: new Date('2026-11-15T07:05:00Z'), readAt: null,
  details: { ...base, actorName: actor === AINA ? 'Aina' : actor === FARIQ ? 'Fariq' : 'Mei', ...details }, ...more,
});
const fariqAsSubject = { subjectUserId: FARIQ, subjectName: 'Fariq' };

describe('activityText', () => {
  it('words event lines for the organiser', () => {
    expect(activityText(row('event_created', AINA, {}), AINA)).toBe('You created Steamboat Night.');
    expect(activityText(row('event_edited', AINA, { changes: [
      { field: 'when', from: 'Sat, 5 Dec · 7:00 PM', to: 'Sat, 12 Dec · 7:00 PM' },
      { field: 'place', from: 'Haidilao SS15', to: 'Sunway Pyramid' },
      { field: 'plan' },
    ] }), AINA)).toBe('You changed Steamboat Night: date Sat, 5 Dec · 7:00 PM → Sat, 12 Dec · 7:00 PM; place Haidilao SS15 → Sunway Pyramid; plan updated.');
    expect(activityText(row('event_edited', AINA, { changes: [{ field: 'title', from: 'Steamboat', to: 'Steamboat Night' }] }), AINA))
      .toBe('You changed Steamboat Night: name Steamboat → Steamboat Night.');
    expect(activityText(row('link_reset', AINA, {}), AINA)).toBe('You made a new invite link for Steamboat Night.');
    expect(activityText(row('date_option_added', AINA, { when: 'Sat, 12 Dec' }), AINA)).toBe('You added Sat, 12 Dec to the date vote for Steamboat Night.');
    expect(activityText(row('date_option_removed', AINA, { when: 'Sat, 12 Dec' }), AINA)).toBe('You removed Sat, 12 Dec from the date vote for Steamboat Night.');
    expect(activityText(row('date_picked', AINA, { when: 'Sat, 12 Dec' }), AINA)).toBe('You set the date of Steamboat Night to Sat, 12 Dec.');
  });

  it('words answers for the person and the organiser', () => {
    const first = row('answered', FARIQ, { answer: 'going', previous: 'invited' });
    expect(activityText(first, FARIQ)).toBe('You joined Steamboat Night: Going.');
    expect(activityText(first, AINA)).toBe('Fariq joined Steamboat Night: Going.');
    const byLink = row('answered', MEI, { answer: 'maybe', previous: 'invited', via: 'link' });
    expect(activityText(byLink, AINA)).toBe('Mei joined Steamboat Night through the invite link: Maybe.');
    expect(activityText(byLink, MEI)).toBe('You joined Steamboat Night through the invite link: Maybe.');
    const changed = row('answered', FARIQ, { answer: 'declined', previous: 'going' });
    expect(activityText(changed, FARIQ)).toBe("You changed your answer for Steamboat Night to Can't go.");
    expect(activityText(changed, AINA)).toBe("Fariq changed from Going to Can't go for Steamboat Night.");
    // A first answer of Can't go isn't a join.
    const declined = row('answered', FARIQ, { answer: 'declined', previous: 'invited' });
    expect(activityText(declined, FARIQ)).toBe("You answered Can't go for Steamboat Night.");
    expect(activityText(declined, AINA)).toBe("Fariq answered Can't go for Steamboat Night.");
    const declinedByLink = row('answered', MEI, { answer: 'declined', previous: 'invited', via: 'link' });
    expect(activityText(declinedByLink, AINA)).toBe("Mei answered Can't go for Steamboat Night through the invite link.");
  });

  it('keeps the name of someone whose account is gone', () => {
    const gone = row('meal_approved', null, { amountSen: 5000, ...fariqAsSubject, actorName: 'Aina' });
    expect(activityText(gone, FARIQ)).toBe('Aina approved your meal on Haidilao SS15: RM 50.00.');
    // Only Kabooom's own lines have no name: those are Kabooom's.
    const kaboooms = row('meal_approved', null, { amountSen: 5000, ...fariqAsSubject, actorName: '' });
    expect(activityText(kaboooms, FARIQ)).toBe('Kabooom approved your meal on Haidilao SS15: RM 50.00.');
  });

  it('words invitations for the organiser and the person invited', () => {
    expect(activityText(row('invited', AINA, { count: 3 }), AINA)).toBe('You invited 3 people to Steamboat Night.');
    expect(activityText(row('invited', AINA, { count: 1 }), AINA)).toBe('You invited 1 person to Steamboat Night.');
    expect(activityText(row('invited', AINA, { count: 3 }), FARIQ)).toBe('Aina invited you to Steamboat Night.');
  });

  it('words bill lines', () => {
    expect(activityText(row('bill_added', FARIQ, { amountSen: 27550 }), AINA)).toBe('Fariq added Haidilao SS15 (RM 275.50) to Steamboat Night.');
    expect(activityText(row('bill_edited', AINA, { changes: [
      { field: 'total', from: 'RM 275.50', to: 'RM 257.50' }, { field: 'payer', from: 'Aina', to: 'Fariq' },
    ] }), AINA)).toBe('You changed Haidilao SS15: total RM 275.50 → RM 257.50; paid by Aina → Fariq.');
    expect(activityText(row('bill_edited', FARIQ, { changes: [
      { field: 'description', from: 'Haidilao', to: 'Haidilao SS15' }, { field: 'split', from: 'by what each person ate', to: 'equally' },
      { field: 'photo', to: 'added' },
    ] }), AINA)).toBe('Fariq changed Haidilao SS15: name Haidilao → Haidilao SS15; split by what each person ate → equally; receipt photo added.');
    expect(activityText(row('bill_deleted', AINA, {}), AINA)).toBe('You deleted Haidilao SS15 from Steamboat Night.');
  });

  it('words meals from both sides', () => {
    expect(activityText(row('meal_entered', FARIQ, { amountSen: 5000 }), FARIQ)).toBe('You entered RM 50.00 for your meal on Haidilao SS15.');
    const enteredFor = row('meal_entered_for', AINA, { amountSen: 4000, ...fariqAsSubject });
    expect(activityText(enteredFor, AINA)).toBe("You entered Fariq's meal on Haidilao SS15: RM 40.00.");
    expect(activityText(enteredFor, FARIQ)).toBe('Aina entered your meal on Haidilao SS15: RM 40.00.');
    const approved = row('meal_approved', AINA, { amountSen: 5000, ...fariqAsSubject });
    expect(activityText(approved, AINA)).toBe("You approved Fariq's meal on Haidilao SS15: RM 50.00.");
    expect(activityText(approved, FARIQ)).toBe('Aina approved your meal on Haidilao SS15: RM 50.00.');
    const sentBack = row('meal_sent_back', AINA, { amountSen: 5000, note: 'You had two drinks.', ...fariqAsSubject });
    expect(activityText(sentBack, FARIQ)).toBe('Aina sent your meal on Haidilao SS15 back: "You had two drinks."');
    expect(activityText(sentBack, AINA)).toBe('You sent Fariq\'s meal on Haidilao SS15 back: "You had two drinks."');
    expect(activityText(row('meal_sent_back', AINA, { amountSen: 5000, note: null, ...fariqAsSubject }), FARIQ))
      .toBe('Aina sent your meal on Haidilao SS15 back.');
    expect(activityText(row('guest_added', AINA, { amountSen: 3000, subjectName: 'Uncle Lim', subjectUserId: null }), AINA))
      .toBe('You added Uncle Lim to Haidilao SS15 with RM 30.00.');
  });

  it('words removing and putting back, including yourself', () => {
    const removed = row('removed_from_bill', AINA, { subjectUserId: MEI, subjectName: 'Mei' });
    expect(activityText(removed, AINA)).toBe('You marked Mei as not on Haidilao SS15.');
    expect(activityText(removed, MEI)).toBe('Aina marked you as not on Haidilao SS15.');
    expect(activityText(row('removed_from_bill', AINA, { subjectUserId: AINA, subjectName: 'Aina' }), AINA))
      .toBe('You marked yourself as not on Haidilao SS15.');
    expect(activityText(row('put_back', AINA, { subjectUserId: MEI, subjectName: 'Mei' }), MEI)).toBe('Aina put you back on Haidilao SS15.');
    expect(activityText(row('put_back', AINA, { subjectUserId: MEI, subjectName: 'Mei' }), AINA)).toBe('You put Mei back on Haidilao SS15.');
  });

  it('words closing and reopening', () => {
    const closed = row('bill_closed', AINA, { owingCount: 4, owingSen: 21561 });
    expect(activityText({ ...closed, details: { ...closed.details, yourShareSen: 5989 } }, FARIQ)).toBe('Aina closed Haidilao SS15: your share is RM 59.89.');
    expect(activityText(closed, AINA)).toBe('You closed Haidilao SS15: 4 people owe RM 215.61.');
    expect(activityText(row('bill_closed', AINA, { owingCount: 1, owingSen: 3000 }), AINA)).toBe('You closed Haidilao SS15: 1 person owes RM 30.00.');
    expect(activityText(row('bill_closed', AINA, { owingCount: 0, owingSen: 0 }), AINA)).toBe('You closed Haidilao SS15: nobody owes anything.');
    expect(activityText(row('bill_reopened', AINA, {}), FARIQ)).toBe('Aina reopened Haidilao SS15. The shares will be worked out again when it closes.');
  });

  it('words payments from each side', () => {
    const said = row('said_paid', FARIQ, { amountSen: 5989, subjectUserId: FARIQ, subjectName: 'Fariq' });
    expect(activityText(said, FARIQ)).toBe('You told Aina you paid RM 59.89 for Haidilao SS15.');
    expect(activityText(said, AINA)).toBe('Fariq marked RM 59.89 for Haidilao SS15 as paid to you.');
    const confirmed = row('payment_confirmed', AINA, { amountSen: 5989, ...fariqAsSubject });
    expect(activityText(confirmed, AINA)).toBe("You confirmed Fariq's RM 59.89 for Haidilao SS15.");
    expect(activityText(confirmed, FARIQ)).toBe('Aina confirmed your RM 59.89 for Haidilao SS15.');
    const marked = row('marked_paid', AINA, { amountSen: 5989, ...fariqAsSubject, payerName: 'Mei' });
    expect(activityText(marked, FARIQ)).toBe('Aina marked your RM 59.89 for Haidilao SS15 as paid.');
    expect(activityText(marked, AINA)).toBe("You marked Fariq's RM 59.89 for Haidilao SS15 as paid.");
    expect(activityText(marked, MEI)).toBe("Aina marked Fariq's RM 59.89 for Haidilao SS15 as paid.");
    const notYet = row('not_yet', AINA, { amountSen: 5989, ...fariqAsSubject });
    expect(activityText(notYet, FARIQ)).toBe("Aina hasn't received your RM 59.89 for Haidilao SS15 yet.");
    expect(activityText(notYet, AINA)).toBe("You haven't received Fariq's RM 59.89 for Haidilao SS15 yet.");
    // Pressed by the organiser for money owed to Mei: it doesn't say Aina was the one waiting for it.
    const notYetForMei = row('not_yet', AINA, { amountSen: 5989, ...fariqAsSubject, payerName: 'Mei', payerUserId: MEI });
    expect(activityText(notYetForMei, FARIQ)).toBe('Aina marked your RM 59.89 for Haidilao SS15 as not received yet.');
    expect(activityText(notYetForMei, AINA)).toBe("You marked Fariq's RM 59.89 for Haidilao SS15 as not received yet.");
    expect(activityText(notYetForMei, MEI)).toBe("Aina marked Fariq's RM 59.89 for Haidilao SS15 as not received yet.");
    const notYetByPayer = row('not_yet', AINA, { amountSen: 5989, ...fariqAsSubject, payerUserId: AINA });
    expect(activityText(notYetByPayer, FARIQ)).toBe("Aina hasn't received your RM 59.89 for Haidilao SS15 yet.");
    const undone = row('payment_undone', AINA, { amountSen: 5989, ...fariqAsSubject });
    expect(activityText(undone, FARIQ)).toBe("Aina undid your payment of RM 59.89 for Haidilao SS15. It's owed again.");
    expect(activityText(undone, AINA)).toBe("You undid Fariq's payment of RM 59.89 for Haidilao SS15. It's owed again.");
  });

  it('words reminders', () => {
    const reminded = row('reminded', AINA, { amountSen: 3000, ...fariqAsSubject });
    expect(activityText(reminded, AINA)).toBe('You reminded Fariq about RM 30.00 for Haidilao SS15.');
    expect(activityText(reminded, FARIQ)).toBe('Aina reminded you about RM 30.00 for Haidilao SS15.');
    expect(activityText(reminded, MEI)).toBe('Aina reminded Fariq about RM 30.00 for Haidilao SS15.');
    expect(activityText(row('auto_reminder', null, { amountSen: 10489 }, { eventId: null, billId: null }), FARIQ))
      .toBe('Kabooom emailed you a reminder: you owe RM 104.89.');
  });
});

describe('lines about a bill in another currency', () => {
  const swiss = { billDescription: 'Berghotel', eventTitle: 'Swiss trip', currency: 'CHF' };

  it('shows the bill added in both amounts, and the edit in both', () => {
    expect(activityText(row('bill_added', AINA, { ...swiss, amountSen: 26730, foreignAmount: 5450 }), MEI)).toBe('Aina added Berghotel (CHF 54.50 · RM 267.30) to Swiss trip.');
    expect(activityText(row('bill_edited', AINA, { ...swiss, changes: [
      { field: 'total', from: 'CHF 54.50', to: 'CHF 60.00' },
      { field: 'ringgit', from: 'RM 267.30', to: 'RM 294.28' },
    ] }), MEI)).toBe('Aina changed Berghotel: total CHF 54.50 → CHF 60.00; in ringgit RM 267.30 → RM 294.28.');
  });

  it("shows meals in the bill's currency", () => {
    expect(activityText(row('meal_entered', FARIQ, { ...swiss, amountSen: 2000 }), FARIQ)).toBe('You entered CHF 20.00 for your meal on Berghotel.');
    expect(activityText(row('meal_entered', FARIQ, { ...swiss, amountSen: 2000 }), AINA)).toBe('Fariq entered a meal of CHF 20.00 on Berghotel.');
    expect(activityText(row('meal_approved', AINA, { ...swiss, ...fariqAsSubject, amountSen: 2000 }), FARIQ)).toBe('Aina approved your meal on Berghotel: CHF 20.00.');
    expect(activityText(row('guest_added', AINA, { ...swiss, subjectName: 'Dan', subjectUserId: null, amountSen: 2000 }), AINA)).toBe('You added Dan to Berghotel with CHF 20.00.');
  });

  it('keeps money that moves in ringgit', () => {
    expect(activityText(row('said_paid', FARIQ, { ...swiss, amountSen: 9809 }), FARIQ)).toBe('You told Aina you paid RM 98.09 for Berghotel.');
    expect(activityText(row('payment_confirmed', AINA, { ...swiss, ...fariqAsSubject, amountSen: 9809 }), AINA)).toBe("You confirmed Fariq's RM 98.09 for Berghotel.");
    expect(activityText(row('bill_closed', AINA, { ...swiss, owingCount: 2, owingSen: 16921 }), AINA)).toBe('You closed Berghotel: 2 people owe RM 169.21.');
  });

  it('reads a line with no currency as ringgit', () => {
    expect(activityText(row('bill_added', AINA, { amountSen: 27550 }), MEI)).toBe('Aina added Haidilao SS15 (RM 275.50) to Steamboat Night.');
    expect(activityText(row('meal_entered', FARIQ, { amountSen: 2000 }), FARIQ)).toBe('You entered RM 20.00 for your meal on Haidilao SS15.');
  });

  it('does not fail on a currency Kabooom no longer lists', () => {
    expect(activityText(row('meal_entered', FARIQ, { currency: 'XYZ', amountSen: 2000 }), FARIQ)).toBe('You entered RM 20.00 for your meal on Haidilao SS15.');
  });
});

describe('leaving and removal lines', () => {
  const left = row('left_event', MEI, { subjectUserId: MEI, subjectName: 'Mei' }, { billId: null });
  const removed = row('removed_from_event', AINA, { subjectUserId: MEI, subjectName: 'Mei' }, { billId: null });
  const auto = row('auto_removed', null, { subjectUserId: MEI, subjectName: 'Mei' }, { billId: null });

  it('words each from the viewer\'s side', () => {
    expect(activityText(left, MEI)).toBe('You left Steamboat Night.');
    expect(activityText(left, AINA)).toBe('Mei left Steamboat Night.');
    expect(activityText(removed, AINA)).toBe('You removed Mei from Steamboat Night.');
    expect(activityText(removed, MEI)).toBe('Aina removed you from Steamboat Night.');
    expect(activityText(auto, MEI)).toBe("You were taken off Steamboat Night: you said Can't go, and its day has come.");
    expect(activityText(auto, AINA)).toBe("Mei was taken off Steamboat Night: they said Can't go, and its day has come.");
  });

  it("doesn't link to an event the viewer has left, but does for everyone else", () => {
    expect(activityHref(removed, new Set(['e1']))).toBeNull();
    expect(activityHref(removed, new Set(['e2']))).toBe('/events/e1');
    expect(activityHref(removed)).toBe('/events/e1');
  });
});

describe('an event reminder', () => {
  it('says the event is tomorrow, when it is, and leads to the event', () => {
    const reminder = row('event_reminder', null, { when: 'Sat, 30 Jan · 7:00 PM' }, { billId: null });
    expect(activityText(reminder, FARIQ)).toBe('Steamboat Night is tomorrow: Sat, 30 Jan · 7:00 PM.');
    expect(activityHref(reminder)).toBe('/events/e1');
  });
});

describe('a link to the photos', () => {
  it('says who added it and for which event, and leads to the event', () => {
    const photos = row('photos_linked', AINA, {}, { billId: null });
    expect(activityText(photos, FARIQ)).toBe('Aina added a link to the photos of Steamboat Night.');
    expect(activityText(photos, AINA)).toBe('You added a link to the photos of Steamboat Night.');
    expect(activityHref(photos)).toBe('/events/e1');
  });
});

describe('an update the organiser posted', () => {
  it('names who posted it and quotes the start of it, and leads to the event', () => {
    const update = row('update_posted', AINA, { note: 'We meet at the lobby at 6:45.' }, { billId: null });
    expect(activityText(update, FARIQ)).toBe('Aina posted an update on Steamboat Night: “We meet at the lobby at 6:45.”');
    expect(activityText(update, AINA)).toBe('You posted an update on Steamboat Night: “We meet at the lobby at 6:45.”');
    expect(activityHref(update)).toBe('/events/e1');
  });

  it('ends the line with a full stop when the quote does not, and still reads without a quote', () => {
    expect(activityText(row('update_posted', AINA, { note: 'See the plan' }, { billId: null }), FARIQ)).toBe('Aina posted an update on Steamboat Night: “See the plan”.');
    expect(activityText(row('update_posted', AINA, { note: 'Bring a jacket and an um…' }, { billId: null }), FARIQ)).toBe('Aina posted an update on Steamboat Night: “Bring a jacket and an um…”');
    expect(activityText(row('update_posted', AINA, {}, { billId: null }), FARIQ)).toBe('Aina posted an update on Steamboat Night.');
  });
});

describe('activityHref', () => {
  it('links to the bill, or to the event once the bill is gone, or nowhere', () => {
    expect(activityHref(row('bill_added', AINA, {}))).toBe('/events/e1/bills/b1');
    expect(activityHref(row('bill_deleted', AINA, {}, { billId: null }))).toBe('/events/e1');
    expect(activityHref(row('auto_reminder', null, {}, { eventId: null, billId: null }))).toBeNull();
  });
});

describe('dayLabel and timeLabel', () => {
  const now = new Date('2026-11-15T02:00:00Z');
  it('says Today and Yesterday by the Malaysian day, then the date', () => {
    expect(dayLabel(new Date('2026-11-14T16:30:00Z'), now)).toBe('Today');
    expect(dayLabel(new Date('2026-11-14T15:30:00Z'), now)).toBe('Yesterday');
    expect(dayLabel(new Date('2026-11-13T15:30:00Z'), now)).toBe('Fri, 13 Nov');
    expect(dayLabel(new Date('2025-11-13T04:00:00Z'), now)).toBe('Thu, 13 Nov 2025');
  });
  it('writes the time of day', () => expect(timeLabel(new Date('2026-11-15T07:05:00Z'))).toBe('3:05 PM'));
});

describe('todoText', () => {
  const bill = { billId: 'b1', eventId: 'e1', billDescription: 'Haidilao SS15', eventTitle: 'Steamboat Night' };
  it('words each kind of to-do', () => {
    expect(todoText({ kind: 'owe', ...bill, payerName: 'Aina', amountSen: 5989 })).toBe('You owe Aina RM 59.89 for Haidilao SS15 (Steamboat Night)');
    expect(todoText({ kind: 'confirm', ...bill, personKey: 'member:p1', name: 'Fariq', amountSen: 5989 })).toBe('Fariq marked RM 59.89 for Haidilao SS15 as paid to you');
    expect(todoText({ kind: 'approve', ...bill, personKey: 'member:p1', name: 'Fariq', mealSen: 5000, currency: 'MYR' })).toBe('Fariq entered RM 50.00 on Haidilao SS15');
    expect(todoText({ kind: 'approve', ...bill, personKey: 'member:p1', name: 'Fariq', mealSen: 2000, currency: 'CHF' })).toBe('Fariq entered CHF 20.00 on Haidilao SS15');
    // Someone not on Kabooom enters nothing: the payer typed their meal in, so it doesn't say they entered it (review F3).
    expect(todoText({ kind: 'approve', ...bill, personKey: 'guest:g1', name: 'Uncle Tan', mealSen: 2500, currency: 'MYR' }))
      .toBe('Uncle Tan (not on Kabooom) was added to Haidilao SS15 with RM 25.00, ready for you to approve');
    expect(todoText({ kind: 'enter_meal', ...bill })).toBe('Enter your meal on Haidilao SS15');
    expect(todoText({ kind: 'close', ...bill })).toBe('Haidilao SS15 is ready to close');
    expect(todoText({ kind: 'vote', eventId: 'e1', eventTitle: 'Steamboat Night' })).toBe('Tick the dates you can make for Steamboat Night');
  });
});

// Review U6: Ben's three changes of answer were three lines in Aina's log.
describe('todoIcon', () => {
  it.each([
    ['owe', 'arrow-up-right'],
    ['confirm', 'check-circle'],
    ['approve', 'check-circle'],
    ['enter_meal', 'pencil'],
    ['close', 'check'],
    ['vote', 'calendar'],
  ] as const)('%s wears %s', (kind, icon) => expect(todoIcon(kind)).toBe(icon));
});

describe('foldAnswerChanges', () => {
  const change = (actor: string, answer: 'going' | 'maybe' | 'declined', previous: 'going' | 'maybe' | 'declined' | 'invited', more: Partial<ActivityRow> = {}) =>
    row('answered', actor, { answer, previous }, more);

  it('keeps only the newest of one person\'s consecutive changes to one event, and says how many it covers', () => {
    const newest = change(FARIQ, 'going', 'declined');
    const middle = change(FARIQ, 'declined', 'maybe');
    const oldest = change(FARIQ, 'maybe', 'going');
    expect(foldAnswerChanges([newest, middle, oldest])).toEqual([{ row: newest, earlier: 2 }]);
  });

  it('leaves the first answer alone: joining is not a change', () => {
    const changed = change(FARIQ, 'maybe', 'going');
    const joined = change(FARIQ, 'going', 'invited');
    expect(foldAnswerChanges([changed, joined])).toEqual([{ row: changed, earlier: 0 }, { row: joined, earlier: 0 }]);
  });

  it('does not fold different people, different events, other kinds of line, or changes with something between them', () => {
    const a = change(FARIQ, 'going', 'maybe');
    const otherPerson = change(MEI, 'going', 'maybe');
    const otherEvent = change(FARIQ, 'maybe', 'going', { eventId: 'e2' });
    const between = row('bill_added', AINA, { amountSen: 1000 });
    const before = change(FARIQ, 'maybe', 'going');
    expect(foldAnswerChanges([a, otherPerson, otherEvent, between, before]).map(item => item.earlier)).toEqual([0, 0, 0, 0, 0]);
  });

  it('keeps every line that is not folded, in order', () => {
    const lines = [row('bill_added', AINA, {}), change(FARIQ, 'going', 'maybe'), change(FARIQ, 'maybe', 'going'), row('event_created', AINA, {})];
    const folded = foldAnswerChanges(lines);
    expect(folded.map(item => item.row)).toEqual([lines[0], lines[1], lines[3]]);
    expect(folded.map(item => item.earlier)).toEqual([0, 1, 0]);
  });

  it('is fine with nothing', () => expect(foldAnswerChanges([])).toEqual([]));
});

describe('split by item', () => {
  it('words the line that sets up, changes and stops the items', () => {
    const edited = (to: string) => row('bill_edited', AINA, { changes: [{ field: 'items', to }] });
    expect(activityText(edited('split by item (7 items listed)'), AINA)).toBe('You changed Haidilao SS15: split by item (7 items listed).');
    expect(activityText(edited('items changed'), FARIQ)).toBe('Aina changed Haidilao SS15: items changed.');
    expect(activityText(edited('stopped splitting by item'), AINA)).toBe('You changed Haidilao SS15: stopped splitting by item.');
    expect(activityText(edited('split by item (7 items read from the receipt)'), AINA)).toBe('You changed Haidilao SS15: split by item (7 items read from the receipt).');
  });

  it('says someone not on Kabooom was added to a bill without a meal, when there is none yet', () => {
    expect(activityText(row('guest_added', AINA, { subjectName: 'Uncle Lim', subjectUserId: null }), AINA)).toBe('You added Uncle Lim to Haidilao SS15.');
    expect(activityText(row('guest_added', AINA, { subjectName: 'Uncle Lim', subjectUserId: null, amountSen: 2500 }), AINA)).toBe('You added Uncle Lim to Haidilao SS15 with RM 25.00.');
  });
});

describe('activityIcon', () => {
  const KINDS: ActivityKind[] = [
    'event_created', 'event_edited', 'event_cancelled', 'organiser_changed', 'answered', 'invited', 'link_reset', 'left_event', 'removed_from_event',
    'auto_removed', 'date_option_added', 'date_option_removed', 'date_picked', 'bill_added', 'bill_edited', 'bill_deleted', 'meal_entered',
    'meal_entered_for', 'meal_approved', 'meal_sent_back', 'guest_added', 'removed_from_bill', 'put_back', 'bill_closed', 'bill_reopened',
    'said_paid', 'payment_confirmed', 'marked_paid', 'not_yet', 'payment_undone', 'reminded', 'auto_reminder', 'event_reminder', 'update_posted', 'photos_linked',
  ];

  it.each(KINDS)('gives %s a picture that exists', kind => expect(Object.keys(ICON_BODIES)).toContain(activityIcon(kind)));

  it('draws what it is about: the event, its people, a bill, money, a reminder', () => {
    expect(activityIcon('date_picked')).toBe('calendar');
    expect(activityIcon('answered')).toBe('users');
    expect(activityIcon('bill_closed')).toBe('receipt');
    expect(activityIcon('payment_confirmed')).toBe('banknote');
    expect(activityIcon('auto_reminder')).toBe('clock');
    expect(activityIcon('event_reminder')).toBe('clock');
    expect(activityIcon('update_posted')).toBe('message');
  });
});

