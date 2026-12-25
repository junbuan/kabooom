import { globSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findForm, formKey, isShowing, takeState } from '../../src/scripts/carry-over';

/**
 * The server draws a page afresh after every button press, and can only fill in what it was sent. What it can't know (which panels were
 * open, and what was typed and not sent yet) is carried over by script.
 */

/** Swaps the page for `html`, as the page router does, carrying over what the page before it had. */
function answer(html: string, sent: string | null, went = true): void {
  const putBack = takeState(sent === null ? null : document.querySelector<HTMLFormElement>(sent), went);
  document.body.innerHTML = `<main>${html}</main>`;
  putBack();
}
const page = (html: string) => { document.body.innerHTML = `<main>${html}</main>`; };
const field = <T extends Element = HTMLInputElement>(selector: string) => document.querySelector<T>(selector)!;
const isOpen = (selector: string) => field<HTMLDetailsElement>(selector).open;

beforeEach(() => {
  document.body.innerHTML = '';
  // Nothing is laid out in these tests: everything is taken to have a box.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
});

describe('formKey', () => {
  const key = (html: string) => { page(html); return formKey(field<HTMLFormElement>('form')); };

  it('knows a form by where it goes and what it is about', () => {
    const approve = key('<form action="?_action=bills.act"><input type="hidden" name="op" value="approve"><input type="hidden" name="personKey" value="member:a"></form>');
    expect(key('<form action="?_action=bills.act"><input type="hidden" name="op" value="approve"><input type="hidden" name="personKey" value="member:b"></form>')).not.toBe(approve);
    expect(key('<form action="?_action=events.mute"><input type="hidden" name="op" value="approve"><input type="hidden" name="personKey" value="member:a"></form>')).not.toBe(approve);
  });
  it.each(['expected', 'approvals', 'canMake', 'muted', 'submitToken'])('looks past "%s", which only says what the page was showing', name => {
    const form = (value: string) => `<form action="?_action=x"><input type="hidden" name="billId" value="b"><input type="hidden" name="${name}" value="${value}"></form>`;
    expect(key(form('yes'))).toBe(key(form('no')));
  });
  it('looks past what is typed in it', () => {
    page('<form action="?_action=x"><input type="hidden" name="billId" value="b"><input name="note"></form>');
    const before = formKey(field<HTMLFormElement>('form'));
    field('[name="note"]').value = 'Too much';
    expect(formKey(field<HTMLFormElement>('form'))).toBe(before);
    expect(findForm(before)).toBe(field('form'));
    expect(findForm('somewhere else')).toBeNull();
  });
});

describe('isShowing', () => {
  it('says no to what is folded away, and yes to the words on the fold', () => {
    page('<details><summary><b id="words">More</b></summary><p id="inside">Inside</p><details open><summary id="nested">Nested</summary></details></details>');
    expect(isShowing(field('#words'))).toBe(true);
    expect(isShowing(field('details'))).toBe(true);
    expect(isShowing(field('#inside'))).toBe(false);
    // Open itself, but inside one that is closed.
    expect(isShowing(field('#nested'))).toBe(false);
    field<HTMLDetailsElement>('details').open = true;
    expect(isShowing(field('#inside'))).toBe(true);
    expect(isShowing(field('#nested'))).toBe(true);
  });
  it('says no to what has no box at all', () => {
    page('<p>Hidden</p>');
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
    expect(isShowing(field('p'))).toBe(false);
  });
});

describe('panels', () => {
  const panel = (name: string, inside = '', attrs = '') => `<details data-panel="${name}" ${attrs}><summary>${name}</summary>${inside}</details>`;
  const send = '<form action="?_action=x"><button>Send</button></form>';

  it('that were open are open again', () => {
    page(panel('directions', '', 'open') + panel('photos') + send);
    answer(panel('directions') + panel('photos') + send, 'form');
    expect(isOpen('[data-panel="directions"]')).toBe(true);
    expect(isOpen('[data-panel="photos"]')).toBe(false);
  });
  it('close when they asked one question and it went through', () => {
    page(panel('more-people', panel('remove', send, 'open'), 'open'));
    answer(panel('more-people', panel('remove', send)), 'form');
    expect(isOpen('[data-panel="remove"]')).toBe(false);
    // Only the one that asked: the list it was opened from stays as it was.
    expect(isOpen('[data-panel="more-people"]')).toBe(true);
  });
  it('stay open when the answer was no, so it can be tried again', () => {
    page(panel('remove', send, 'open'));
    answer(panel('remove', send), 'form', false);
    expect(isOpen('[data-panel="remove"]')).toBe(true);
  });
  it('stay open all the same when people work down them', () => {
    page(panel('edit-items', send, 'open data-panel-stays'));
    answer(panel('edit-items', send, 'data-panel-stays'), 'form');
    expect(isOpen('[data-panel="edit-items"]')).toBe(true);
  });
  it('are told apart by the row they are in', () => {
    const rows = (open: string) => `<ul><li data-row="members:a">${panel('remove', '', open)}</li><li data-row="members:b">${panel('remove')}</li></ul>${send}`;
    page(rows('open'));
    answer(`<ul><li data-row="members:b">${panel('remove')}</li><li data-row="members:a">${panel('remove')}</li></ul>${send}`, 'form');
    expect(isOpen('[data-row="members:a"] details')).toBe(true);
    expect(isOpen('[data-row="members:b"] details')).toBe(false);
  });
  it('that are not on the new page, or that have no name, are left out of it', () => {
    page(panel('gone', '', 'open') + '<details open id="nameless"><summary>?</summary></details>' + send);
    answer('<details id="nameless"><summary>?</summary></details>' + send, 'form');
    expect(isOpen('#nameless')).toBe(false);
  });
  it('that the server opens itself stay open', () => {
    page(panel('photos', send));
    answer(panel('photos', send, 'open'), 'form', false);
    expect(isOpen('[data-panel="photos"]')).toBe(true);
  });
});

describe('what was typed and not sent', () => {
  const item = (id: string, price: string) =>
    `<form action="?_action=x" id="${id}"><input type="hidden" name="itemId" value="${id}"><input name="price" value="${price}"><button>Save</button></form>`;

  it('stays in every form but the one that was sent, which is the server’s to fill in', () => {
    page(item('tea', '4.00') + item('rice', '18.50') + item('soup', '9.00'));
    field('#tea [name="price"]').value = '4.50';
    field('#rice [name="price"]').value = '19';
    answer(item('tea', '4.50') + item('rice', '18.50') + item('soup', '9.20'), '#tea');
    expect(field('#tea [name="price"]').value).toBe('4.50');
    expect(field('#rice [name="price"]').value).toBe('19');
    // Nobody had touched this one, so it shows what the server says now.
    expect(field('#soup [name="price"]').value).toBe('9.20');
    // Still counted as changed and not sent, should another button be pressed next.
    expect(field('#rice [name="price"]').defaultValue).toBe('18.50');
  });
  it('stays when it was refused, though the server drew it, until it is sent again', () => {
    page(item('tea', '4.00') + item('rice', '18.50'));
    field('#rice [name="price"]').value = 'nineteen';
    answer(item('tea', '4.00') + item('rice', 'nineteen'), '#rice', false);
    answer(item('tea', '4.00') + item('rice', '18.50'), '#tea');
    expect(field('#rice [name="price"]').value).toBe('nineteen');
    // Put right and sent, it is the server's again.
    field('#rice [name="price"]').value = '19';
    answer(item('tea', '4.00') + item('rice', '19.00'), '#rice');
    answer(item('tea', '4.00') + item('rice', '19.50'), '#tea');
    expect(field('#rice [name="price"]').value).toBe('19.50');
  });
  it('is not mistaken for what the server says now, when it refuses and shows that instead', () => {
    page(item('tea', '4.00') + item('rice', '18.50'));
    field('#rice [name="price"]').value = '19';
    answer(item('tea', '4.00') + item('rice', '20.00'), '#rice', false);
    answer(item('tea', '4.00') + item('rice', '21.00'), '#tea');
    expect(field('#rice [name="price"]').value).toBe('21.00');
  });
  it('covers ticks, choices and longer boxes', () => {
    const more = `<form action="?_action=y" id="more"><textarea name="lines">Tea 4.00</textarea>
      <label><input type="checkbox" name="itemIds" value="1" checked></label><label><input type="checkbox" name="itemIds" value="2"></label>
      <select name="who"><option value="a">A</option><option value="b">B</option></select></form>`;
    page(item('tea', '4.00') + more);
    field<HTMLTextAreaElement>('textarea').value = 'Tea 4.00\nRice 18.50';
    field('[value="1"]').checked = false;
    field('[value="2"]').checked = true;
    field<HTMLSelectElement>('select').value = 'b';
    answer(item('tea', '4.00') + more, '#tea');
    expect(field<HTMLTextAreaElement>('textarea').value).toBe('Tea 4.00\nRice 18.50');
    expect(field('[value="1"]').checked).toBe(false);
    expect(field('[value="2"]').checked).toBe(true);
    expect(field<HTMLSelectElement>('select').value).toBe('b');
  });
  it('leaves alone what nobody types: hidden, read-only and file boxes', () => {
    const others = (value: string) => `<form action="?_action=y"><input type="hidden" name="expected" value="${value}"><input name="link" value="${value}" readonly><input type="file" name="slip"></form>`;
    page(item('tea', '4.00') + others('1'));
    field('[name="expected"]').value = '5';
    field('[name="link"]').value = '5';
    answer(item('tea', '4.00') + others('2'), '#tea');
    expect(field('[name="expected"]').value).toBe('2');
    expect(field('[name="link"]').value).toBe('2');
  });
  it('goes with a form that has gone', () => {
    page(item('tea', '4.00') + item('rice', '18.50'));
    field('#rice [name="price"]').value = '19';
    expect(() => answer(item('tea', '4.00'), '#tea')).not.toThrow();
  });
});

describe('someone typing', () => {
  const boxes = '<form action="?_action=x" id="a"><input name="name"><button>Add</button></form><form action="?_action=y" id="b"><input name="note"></form>';

  it('stays in the box they are in, with the caret where it was', () => {
    page(boxes);
    const note = field('[name="note"]');
    note.value = 'Too much';
    note.focus();
    note.setSelectionRange(3, 5);
    answer(boxes, '#a');
    expect(document.activeElement).toBe(field('[name="note"]'));
    expect([field('[name="note"]').selectionStart, field('[name="note"]').selectionEnd]).toEqual([3, 5]);
  });
  it('stays in the box they sent with Enter, ready for the next one', () => {
    page(boxes);
    field('[name="name"]').value = 'Kai';
    field('[name="name"]').focus();
    answer(boxes, '#a');
    expect(document.activeElement).toBe(field('[name="name"]'));
    expect(field('[name="name"]').value).toBe('');
  });
  it('is not put in a box that is folded away or gone', () => {
    page(boxes);
    field('[name="note"]').focus();
    answer(`<form action="?_action=x" id="a"></form><details><summary>More</summary><form action="?_action=y" id="b"><input name="note"></form></details>`, '#a');
    expect(document.activeElement).toBe(document.body);
  });
});

/** A fold with no name can't be told from another, so it would close itself whenever a button on its page is pressed. */
it('every fold on the site has a name to be kept open by', () => {
  const folds = globSync('src/**/*.astro').flatMap(file => [...readFileSync(file, 'utf8').matchAll(/<details\b[\s\S]*?<summary\b/g)].map(([tag]) => ({ file, tag })));
  expect(folds.length).toBeGreaterThan(20);
  expect(folds.filter(({ tag }) => !tag.includes('data-panel='))).toEqual([]);
});
