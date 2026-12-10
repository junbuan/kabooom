import { afterEach, describe, expect, it } from 'vitest';
import { dayHeadings, hasDayHeadings, MAX_PLAN_DAYS, planWithDays } from '../../src/lib/plan-days';
import { initPlanDays } from '../../src/scripts/plan-days';

/** A heading for each day of a trip, in the plan box. */

describe('dayHeadings', () => {
  it('names each day of a trip with its weekday and date', () => {
    expect(dayHeadings('2026-12-04', '2026-12-06')).toEqual(['Day 1 · Fri, 4 Dec', 'Day 2 · Sat, 5 Dec', 'Day 3 · Sun, 6 Dec']);
  });

  it('runs across the end of a month and of a year', () => {
    expect(dayHeadings('2026-12-31', '2027-01-02')).toEqual(['Day 1 · Thu, 31 Dec', 'Day 2 · Fri, 1 Jan', 'Day 3 · Sat, 2 Jan']);
    expect(dayHeadings('2028-02-28', '2028-03-01')).toEqual(['Day 1 · Mon, 28 Feb', 'Day 2 · Tue, 29 Feb', 'Day 3 · Wed, 1 Mar']);
  });

  it('is only for a trip of two days to a fortnight', () => {
    expect(dayHeadings('2026-12-04', '2026-12-04')).toBeNull();
    expect(dayHeadings('2026-12-04', '2026-12-03')).toBeNull();
    expect(dayHeadings('2026-12-04', '')).toBeNull();
    expect(dayHeadings('', '2026-12-06')).toBeNull();
    expect(dayHeadings('2026-12-04', '2026-12-05')).toHaveLength(2);
    expect(dayHeadings('2026-12-01', '2026-12-14')).toHaveLength(MAX_PLAN_DAYS);
    expect(dayHeadings('2026-12-01', '2026-12-15')).toBeNull();
    expect(dayHeadings('soon', 'later')).toBeNull();
  });
});

describe('planWithDays', () => {
  const headings = ['Day 1 · Fri, 4 Dec', 'Day 2 · Sat, 5 Dec'];

  it('is just the headings for an empty plan', () => {
    expect(planWithDays('', headings)).toBe('Day 1 · Fri, 4 Dec\n\nDay 2 · Sat, 5 Dec\n');
    expect(planWithDays('  \n ', headings)).toBe('Day 1 · Fri, 4 Dec\n\nDay 2 · Sat, 5 Dec\n');
  });

  it('goes after what is already written, with a blank line between', () => {
    expect(planWithDays('Meet at the lobby.\nBring a jacket.\n\n', headings)).toBe('Meet at the lobby.\nBring a jacket.\n\nDay 1 · Fri, 4 Dec\n\nDay 2 · Sat, 5 Dec\n');
  });
});

describe('hasDayHeadings', () => {
  it('knows a plan that has them, so the offer is made once', () => {
    expect(hasDayHeadings('Day 1 · Fri, 4 Dec\n\nDay 2')).toBe(true);
    expect(hasDayHeadings('Meet.\nDay 1\nHike')).toBe(true);
    expect(hasDayHeadings('Meet at the lobby on day 1')).toBe(false);
    expect(hasDayHeadings('')).toBe(false);
  });
});

describe('the button on the form', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  const FORM = `<form><input name="startDate" value=""><input name="endDate" value=""><textarea name="plan"></textarea><button type="button" data-plan-days hidden>Add</button></form>`;
  const q = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const type = (selector: string, value: string) => { const field = q<HTMLInputElement | HTMLTextAreaElement>(selector); field.value = value; field.dispatchEvent(new Event('input', { bubbles: true })); };

  it('appears once the dates make a trip, and types a heading for each day into the plan', () => {
    document.body.innerHTML = FORM;
    initPlanDays();
    expect(q('[data-plan-days]').hidden).toBe(true);
    type('[name=startDate]', '2026-12-04');
    expect(q('[data-plan-days]').hidden).toBe(true);
    type('[name=endDate]', '2026-12-06');
    expect(q('[data-plan-days]').hidden).toBe(false);
    q('[data-plan-days]').click();
    expect(q<HTMLTextAreaElement>('[name=plan]').value).toBe('Day 1 · Fri, 4 Dec\n\nDay 2 · Sat, 5 Dec\n\nDay 3 · Sun, 6 Dec\n');
    // Once they are there, the offer goes.
    expect(q('[data-plan-days]').hidden).toBe(true);
  });

  it('keeps what was written, and goes again when the trip stops being one', () => {
    document.body.innerHTML = FORM;
    initPlanDays();
    type('[name=plan]', 'Meet at the lobby.');
    type('[name=startDate]', '2026-12-04');
    type('[name=endDate]', '2026-12-05');
    q('[data-plan-days]').click();
    expect(q<HTMLTextAreaElement>('[name=plan]').value.startsWith('Meet at the lobby.\n\nDay 1 · Fri, 4 Dec')).toBe(true);
    type('[name=plan]', 'Meet at the lobby.');
    expect(q('[data-plan-days]').hidden).toBe(false);
    type('[name=endDate]', '2026-12-04');
    expect(q('[data-plan-days]').hidden).toBe(true);
  });

  it('is set up once however many times a page asks', () => {
    document.body.innerHTML = FORM;
    initPlanDays();
    initPlanDays();
    type('[name=startDate]', '2026-12-04');
    type('[name=endDate]', '2026-12-05');
    q('[data-plan-days]').click();
    expect(q<HTMLTextAreaElement>('[name=plan]').value.match(/Day 1/g)).toHaveLength(1);
  });
});
