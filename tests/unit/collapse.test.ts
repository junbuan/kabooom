import { describe, it, expect } from 'vitest';
import { collapseList, LIST_SHOWN } from '../../src/lib/collapse';

const people = (count: number) => Array.from({ length: count }, (_, i) => `Person ${i + 1}`);

describe('collapseList', () => {
  it('shows a short list in full', () => {
    expect(collapseList(people(0))).toEqual({ visible: [], more: [] });
    expect(collapseList(people(LIST_SHOWN))).toEqual({ visible: people(LIST_SHOWN), more: [] });
  });

  it('shows a list only a little over the limit in full too, since folding one or two names saves nothing', () => {
    expect(collapseList(people(LIST_SHOWN + 1)).more).toEqual([]);
    expect(collapseList(people(LIST_SHOWN + 2)).more).toEqual([]);
  });

  it('folds away the rest of a longer list, keeping everyone in order', () => {
    const { visible, more } = collapseList(people(27));
    expect(visible).toEqual(people(10));
    expect(more).toEqual(people(27).slice(10));
    expect(more).toHaveLength(17);
  });

  it('folds at least three names when it folds at all', () => {
    expect(collapseList(people(LIST_SHOWN + 3)).more).toHaveLength(3);
  });

  it('takes its own limits', () => {
    expect(collapseList(people(8), 5, 1)).toEqual({ visible: people(5), more: people(8).slice(5) });
    expect(collapseList(people(6), 5, 1).more).toEqual([]);
  });

  it('does not change the list it was given', () => {
    const list = people(20);
    collapseList(list);
    expect(list).toEqual(people(20));
  });
});
