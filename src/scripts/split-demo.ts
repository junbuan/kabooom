import { DEMO_DISHES, DEMO_FRIENDS, DEMO_START_CLAIMS, DEMO_TOTAL_SEN, demoSplit, type DemoClaims } from '../lib/landing-split';
import { formatAmount } from '../lib/money';

/**
 * The landing page's live split (src/components/SplitDemo.astro): pick a friend, tick the dishes they had, and each friend's
 * share is worked out again with Kabooom's own sums (src/lib/landing-split.ts). The page already shows the settled bill, so this
 * only changes what is there: nothing is drawn from scratch.
 */
const attached = new WeakSet<Element>();

/** Makes every demo on the page tickable. Safe to call on every page load: one that is already set up is left alone. */
export function initSplitDemo(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-split-demo]').forEach(demo => {
    if (attached.has(demo)) return;
    attached.add(demo);
    attachSplitDemo(demo);
  });
}

const keys = DEMO_FRIENDS.map(friend => friend.key as string);
const nameOf = (key: string) => DEMO_FRIENDS.find(friend => friend.key === key)?.name ?? key;

function attachSplitDemo(demo: HTMLElement): void {
  const claims: DemoClaims = Object.fromEntries(Object.entries(DEMO_START_CLAIMS).map(([dish, who]) => [dish, [...who]]));
  let selected: string = DEMO_FRIENDS[0].key;
  let shown = demoSplit(claims);

  const all = <T extends HTMLElement>(selector: string) => [...demo.querySelectorAll<T>(selector)];
  const one = <T extends HTMLElement>(selector: string) => demo.querySelector<T>(selector);

  /** Puts the page in line with the ticks. `announce` is true after a tick, so a screen reader hears the new shares once. */
  function render(announce: boolean): void {
    const result = demoSplit(claims);

    all<HTMLButtonElement>('[data-friend-pick]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.friendPick === selected)));
    const legend = one('[data-demo-legend]');
    if (legend) legend.textContent = `What ${nameOf(selected)} had`;
    for (const dish of DEMO_DISHES) {
      const box = one<HTMLInputElement>(`input[data-dish="${dish.id}"]`);
      if (box) box.checked = (claims[dish.id] ?? []).includes(selected);
      const who = one(`[data-dish-who="${dish.id}"]`);
      if (who) {
        who.replaceChildren(...keys.filter(key => (claims[dish.id] ?? []).includes(key)).map(key => {
          const disc = document.createElement('span');
          disc.className = 'mini-disc';
          disc.dataset.friend = key;
          return disc;
        }));
      }
    }

    for (const person of result.people) {
      const amount = one(`[data-share-amount="${person.key}"]`);
      const before = shown.people.find(candidate => candidate.key === person.key)?.shareSen;
      if (amount) {
        amount.textContent = formatAmount(person.shareSen);
        // Restart the highlight on a figure that moved: remove the class, force a reflow, add it back.
        if (before !== person.shareSen) {
          amount.classList.remove('flash');
          void amount.offsetWidth;
          amount.classList.add('flash');
        }
      }
      const extra = one(`[data-share-extra="${person.key}"]`);
      if (extra) {
        extra.hidden = person.extraSen === 0;
        extra.textContent = `+${person.extraSen} sen`;
      }
      const stretch = one(`[data-seg="${person.key}"]`);
      if (stretch) stretch.style.flexGrow = String(person.shareSen);
    }

    const unclaimed = one('[data-demo-unclaimed]');
    if (unclaimed) unclaimed.hidden = !result.anyTicked || result.unclaimedSen === 0;
    const proof = one('[data-demo-proof]');
    const together = formatAmount(DEMO_TOTAL_SEN);
    if (proof) proof.textContent = result.anyTicked ? `Adds up to ${together}, with the odd sen shared out.` : 'Tick a dish to see the split.';

    if (announce) {
      const status = one('[data-demo-status]');
      if (status) {
        status.textContent = result.anyTicked
          ? `${result.people.map(person => `${person.name} pays ${formatAmount(person.shareSen)}`).join(', ')}. Together ${together}.`
          : 'Nobody has ticked a dish yet.';
      }
    }
    shown = result;
  }

  demo.addEventListener('click', event => {
    const pick = (event.target as Element).closest<HTMLElement>('[data-friend-pick]');
    if (!pick?.dataset.friendPick) return;
    selected = pick.dataset.friendPick;
    render(false);
  });

  demo.addEventListener('change', event => {
    const box = (event.target as Element).closest<HTMLInputElement>('input[data-dish]');
    if (!box?.dataset.dish) return;
    const people = new Set(claims[box.dataset.dish] ?? []);
    if (box.checked) people.add(selected);
    else people.delete(selected);
    // Kept in bill order, which settles whose dish takes a spare sen.
    claims[box.dataset.dish] = keys.filter(key => people.has(key));
    render(true);
  });

  // The ticks answer from here on, so say so.
  const hint = one('[data-demo-hint]');
  if (hint) hint.hidden = false;
}
