/**
 * What a page would lose when it comes back after a button press (keep-place.ts): the panels that were open, and what was typed and not
 * sent. The server draws the whole page afresh, and it can only fill in what it was sent.
 *
 * Markup contract:
 *   data-row="list:id"   one thing in a list, or your own part of a bill
 *   data-panel="name"    a <details> that stays open if it was; the name is its own within its row, or on the page outside one
 *   data-panel-stays     on one that stays open even when its own form has gone through, because people work down it
 */

/** Hidden fields that only say what the page was showing: a meal's price, a date ticked or not, which copy of a form it is. The same form comes back with others. */
const AS_SHOWN = new Set(['expected', 'approvals', 'canMake', 'muted', 'submitToken']);

/** What makes a form the same one on the page that comes back: where it goes, and what it is about. */
export function formKey(form: HTMLFormElement): string {
  const about = [...form.querySelectorAll<HTMLInputElement>('input[type="hidden"]')].filter(field => !AS_SHOWN.has(field.name));
  return [form.getAttribute('action') ?? '', ...about.map(field => `${field.name}=${field.value}`)].join('\n');
}

export function findForm(key: string): HTMLFormElement | null {
  return [...document.querySelectorAll<HTMLFormElement>('main form')].find(form => formKey(form) === key) ?? null;
}

/** Whether a person can see `el` by scrolling to it. What is inside a closed <details> still has a box in some browsers, so folds are asked too. */
export function isShowing(el: Element): boolean {
  if (el.getClientRects().length === 0) return false;
  for (let fold = el.closest('details:not([open])'); fold; fold = fold.parentElement?.closest('details:not([open])') ?? null) {
    if (fold !== el && !fold.querySelector('summary')?.contains(el)) return false;
  }
  return true;
}

export const allRows = () => [...document.querySelectorAll<HTMLElement>('main [data-row]')];

/** The list a row is in: "people" for "people:member:a". */
export const listOf = (row: HTMLElement) => row.dataset.row?.split(':')[0];

/** The name a panel goes by on the whole page: its own, within the row it is in. */
export function panelKey(panel: HTMLElement): string {
  return `${panel.closest<HTMLElement>('[data-row]')?.dataset.row ?? ''}\n${panel.dataset.panel}`;
}

export function findPanel(key: string): HTMLDetailsElement | null {
  return [...document.querySelectorAll<HTMLDetailsElement>('main details[data-panel]')].find(panel => panelKey(panel) === key) ?? null;
}

type Box = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const NOT_TYPED = new Set(['hidden', 'file', 'submit', 'button', 'reset', 'image']);

/** A box that a person fills in and a script can fill in again. The browser lets no script put a file back. */
function isBox(el: Element | null): el is Box {
  if (el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  return el instanceof HTMLInputElement && !el.readOnly && !NOT_TYPED.has(el.type);
}

const isTick = (box: Box): box is HTMLInputElement => box instanceof HTMLInputElement && (box.type === 'checkbox' || box.type === 'radio');

/** Whether what is in a box is the person's own: they have changed it since the server filled it in, or the server refused it and gave it back. */
function isChanged(box: Box): boolean {
  if (box.dataset.refused !== undefined) return true;
  if (isTick(box)) return box.checked !== box.defaultChecked;
  if (!(box instanceof HTMLSelectElement)) return box.value !== box.defaultValue;
  const given = [...box.options].find(option => option.defaultSelected) ?? box.options[0];
  return box.value !== (given?.value ?? '');
}

/** The boxes of one form that go by the same name are ticks, told apart by their value. */
const boxKey = (box: Box) => (isTick(box) ? `${box.name}=${box.value}` : box.name);

const boxesOf = (form: HTMLFormElement) => ([...form.elements] as Element[]).filter(isBox);

function findBox(form: string, box: string): Box | null {
  const found = findForm(form);
  return found ? boxesOf(found).find(candidate => boxKey(candidate) === box) ?? null : null;
}

const typedIn = (form: HTMLFormElement) =>
  boxesOf(form).filter(isChanged).map(box => ({ form: formKey(form), box: boxKey(box), value: box.value, ticked: isTick(box) && box.checked }));

/**
 * Notes what the page has open and typed in it, just before it is replaced, and returns what puts it all back on the page that comes.
 * `sent` is the form that was sent: its boxes are the server's to fill in, and when it `went` through, the panel it sits in has had its
 * answer and closes.
 */
export function takeState(sent: HTMLFormElement | null, went: boolean): () => void {
  const asked = went ? sent?.closest<HTMLElement>('details[data-panel]') : null;
  const open = [...document.querySelectorAll<HTMLDetailsElement>('main details[data-panel][open]')]
    .filter(panel => panel !== asked || panel.dataset.panelStays !== undefined)
    .map(panelKey);

  const typed = [...document.querySelectorAll<HTMLFormElement>('main form')].filter(form => form !== sent).flatMap(typedIn);
  const refused = sent && !went ? typedIn(sent) : [];

  const active = document.activeElement;
  const typing = isBox(active) && active.form
    ? { form: formKey(active.form), box: boxKey(active), caret: active instanceof HTMLSelectElement ? null : [active.selectionStart, active.selectionEnd] as const }
    : null;

  return () => {
    for (const key of open) {
      const panel = findPanel(key);
      if (panel) panel.open = true;
    }
    for (const { form, box: name, value, ticked } of typed) {
      const box = findBox(form, name);
      if (!box) continue;
      if (isTick(box)) box.checked = ticked;
      else box.value = value;
    }
    for (const { form, box: name, value, ticked } of refused) {
      const box = findBox(form, name);
      // Drawn by the server, it no longer looks typed. Without a mark, the next button pressed elsewhere on the page would lose it.
      if (box && (isTick(box) ? box.checked === ticked : box.value === value)) box.dataset.refused = '';
    }
    const box = typing && findBox(typing.form, typing.box);
    if (!box || !isShowing(box)) return;
    box.focus({ preventScroll: true });
    // Boxes for dates, numbers and ticks have no caret, and refuse to be given one.
    if (!(box instanceof HTMLSelectElement) && typing.caret?.[0] != null) box.setSelectionRange(typing.caret[0], typing.caret[1]);
  };
}
