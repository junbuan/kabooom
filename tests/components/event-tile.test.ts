import { describe, it, expect } from 'vitest';
import { render, dom } from './helpers';
import EventTileView from '../../src/components/EventTile.astro';
import type { AnswerState, EventTile } from '../../src/lib/events';

const DAY = 86_400_000;
const upcoming: EventTile = {
  id: 'e1', title: 'Hotpot night', place: 'Pavilion KL',
  startsAt: new Date(Date.now() + 7 * DAY), endsAt: null, allDay: false,
  memberCount: 4, isOrganiser: false, answer: 'going', dateVoteOpen: false, cancelled: false,
};
const tile = async (changes: Partial<EventTile>, compact = false) =>
  dom(await render(EventTileView, { event: { ...upcoming, ...changes }, compact }));
const tags = (doc: Document) => [...doc.querySelectorAll('.tag')];
const iconOf = (el: Element | null | undefined) => el?.querySelector('svg')?.getAttribute('data-icon');

describe('EventTile tags', () => {
  it.each([
    ['going', 'Going', 'check'],
    ['maybe', 'Maybe', 'help'],
    ['declined', "Can't go", 'x'],
  ] as const)('says %s with its own class and icon, so it is never colour alone', async (answer, words, icon) => {
    const [tag, ...others] = tags(await tile({ answer }));
    expect(others).toHaveLength(0);
    expect(tag.textContent?.trim()).toBe(words);
    expect(tag.classList.contains(`tag-${answer}`)).toBe(true);
    expect(iconOf(tag)).toBe(icon);
  });

  it('keeps the organiser tag plain: no answer colour, no icon', async () => {
    const [tag, ...others] = tags(await tile({ isOrganiser: true, answer: 'going' }));
    expect(others).toHaveLength(0);
    expect(tag.textContent?.trim()).toBe('Organiser');
    expect(tag.className).toBe('tag');
    expect(tag.querySelector('svg')).toBeNull();
  });

  it('shows no tag on an invitation that has not been answered', async () => {
    const doc = await tile({ answer: 'invited' as AnswerState });
    expect(tags(doc)).toHaveLength(0);
    expect(doc.querySelector('.tile-tags')).toBeNull();
  });

  it('marks a cancelled event with a cross in a circle, on the tile and on the compact row', async () => {
    for (const compact of [false, true]) {
      const tag = (await tile({ cancelled: true }, compact)).querySelector('.tag-cancelled');
      expect(tag?.textContent?.trim()).toBe('Cancelled');
      expect(iconOf(tag)).toBe('x-circle');
    }
  });

  it('marks an event that is on now with a clock', async () => {
    const doc = await tile({ startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 3_600_000) });
    const tag = doc.querySelector('.tag-now');
    expect(tag?.textContent?.trim()).toBe('Happening now');
    expect(iconOf(tag)).toBe('clock');
  });

  it('says how soon an event is, with a calendar, after the answer', async () => {
    const doc = await tile({ startsAt: new Date(Date.now() + DAY) });
    const soon = doc.querySelector('.tag-soon');
    expect(soon?.textContent?.trim()).toBe('Tomorrow');
    expect(iconOf(soon)).toBe('calendar');
    expect(tags(doc).map(tag => tag.textContent?.trim())).toEqual(['Going', 'Tomorrow']);
    expect((await tile({ startsAt: new Date(Date.now() + 3 * DAY) })).querySelector('.tag-soon')?.textContent?.trim()).toBe('In 3 days');
    // An invitation not yet answered still says how soon: it may need an answer soon.
    expect((await tile({ startsAt: new Date(Date.now() + DAY), answer: 'invited' as AnswerState })).querySelector('.tag-soon')?.textContent?.trim()).toBe('Tomorrow');
  });

  it('says nothing about how soon on a compact row, while the date is being voted on, or once cancelled', async () => {
    const soon = { startsAt: new Date(Date.now() + DAY) };
    expect((await tile(soon, true)).querySelector('.tag-soon')).toBeNull();
    expect((await tile({ ...soon, dateVoteOpen: true })).querySelector('.tag-soon')).toBeNull();
    expect((await tile({ ...soon, cancelled: true })).querySelector('.tag-soon')).toBeNull();
  });

  it('puts a people icon before who is going', async () => {
    const line = (await tile({ memberCount: 4 })).querySelector('.event-people');
    expect(line?.textContent?.trim()).toBe('4 going');
    expect(iconOf(line)).toBe('users');
    expect(line?.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });
});
