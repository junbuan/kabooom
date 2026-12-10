import { describe, expect, it } from 'vitest';
import { headcountLine } from '../../src/lib/events';

/** Who is coming, in a line. */

describe('headcountLine', () => {
  it('says going, maybe and waiting, in that order, with a dot between', () => {
    expect(headcountLine({ going: 6, maybe: 2, declined: 0, waiting: 5 })).toBe('6 going · 2 maybe · 5 waiting');
  });

  it("always says going, even when nobody is, and leaves out what is empty", () => {
    expect(headcountLine({ going: 0, maybe: 0, declined: 0, waiting: 0 })).toBe('0 going');
    expect(headcountLine({ going: 1, maybe: 0, declined: 0, waiting: 3 })).toBe('1 going · 3 waiting');
    expect(headcountLine({ going: 3, maybe: 1, declined: 0, waiting: 0 })).toBe('3 going · 1 maybe');
  });

  it("names those who can't go", () => {
    expect(headcountLine({ going: 4, maybe: 1, declined: 2, waiting: 1 })).toBe("4 going · 1 maybe · 2 can't go · 1 waiting");
  });
});
