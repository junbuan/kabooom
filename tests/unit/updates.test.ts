import { describe, expect, it } from 'vitest';
import { normaliseUpdate, quoteUpdate, UPDATE_QUOTED } from '../../src/lib/updates';

/** The words of an update, before they are kept and quoted. */

describe('normaliseUpdate', () => {
  it('makes every device\'s line endings one, trims the ends and the spaces before a line break', () => {
    expect(normaliseUpdate('  Meet at 6:45  \r\nBring a jacket\r\n')).toBe('Meet at 6:45\nBring a jacket');
    expect(normaliseUpdate('one\rtwo')).toBe('one\ntwo');
  });

  it('keeps one blank line between paragraphs, and no more', () => {
    expect(normaliseUpdate('Meet at 6:45.\n\n\n\n\nBring a jacket.')).toBe('Meet at 6:45.\n\nBring a jacket.');
  });

  it('leaves nothing of a message that is only spaces', () => {
    expect(normaliseUpdate(' \n\t \r\n ')).toBe('');
  });
});

describe('quoteUpdate', () => {
  it('quotes a short update whole, on one line', () => {
    expect(quoteUpdate('Meet at 6:45.\nBring a jacket.')).toBe('Meet at 6:45. Bring a jacket.');
  });

  it('cuts a long one at a word and says so with an ellipsis', () => {
    const long = `${'Bring snacks to share, '.repeat(20)}and an umbrella.`;
    const quoted = quoteUpdate(long);
    expect(quoted.endsWith('…')).toBe(true);
    expect([...quoted].length).toBeLessThanOrEqual(UPDATE_QUOTED + 1);
    expect(quoted).toMatch(/Bring snacks to share[^ ]*…$/);
    expect(quoted).not.toMatch(/[,;:] ?…$/);
  });

  it('cuts one long word where it is, and counts a letter outside the usual alphabet as one', () => {
    const quoted = quoteUpdate('ä'.repeat(300), 10);
    expect(quoted).toBe(`${'ä'.repeat(10)}…`);
  });

  it('does not cut an update that is exactly as long as the room', () => {
    const exact = 'x'.repeat(UPDATE_QUOTED);
    expect(quoteUpdate(exact)).toBe(exact);
  });
});
