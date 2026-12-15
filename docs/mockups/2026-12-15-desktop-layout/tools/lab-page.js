/*
 * PROTOTYPE, throwaway. The part of each click-through page that is not the app itself:
 *  - a page opened on its own gets a small bar to switch style and page (the left and right arrow keys cycle the style);
 *  - a page inside the preview shell tells the shell which page it is, so the shell's controls follow;
 *  - either way, nothing here saves or sends anything, and it says so when you try.
 */
(() => {
  const html = document.documentElement;
  const style = html.dataset.labStyle; // before | a | b | c
  const page = html.dataset.labPage; // home | events | event | event-friend | ...
  const STYLES = [['before', 'Before'], ['a', 'A'], ['b', 'B'], ['c', 'C']];
  const TITLES = { before: 'Before: today', a: 'A · Main + side', b: 'B · Pinned + list', c: 'C · Even lanes' };
  const PAGES = [
    ['home', 'Home'], ['events', 'Events'], ['event', 'Event · organiser'], ['event-friend', 'Event · friend'],
    ['event-new', 'Event · new, organiser alone'], ['event-busy', 'Event · busiest'], ['bill', 'Bill · payer'], ['bill-friend', 'Bill · friend'],
  ];
  const embedded = window.parent !== window;
  const href = (s, p) => `../${s}/${p}.html`;

  // A short note when something is tried that this preview does not do.
  let toast;
  let toastTimer;
  const say = text => {
    if (!toast) {
      toast = document.createElement('div');
      toast.setAttribute('role', 'status');
      toast.style.cssText = 'position:fixed;left:50%;top:18px;translate:-50% 0;z-index:200;max-width:min(90vw,34rem);padding:10px 16px;border-radius:12px;background:#364224;color:#FDF7EA;font:600 15px/1.35 system-ui,sans-serif;box-shadow:0 8px 24px -8px rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .2s';
      document.body.append(toast);
    }
    toast.textContent = text;
    toast.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 2600);
  };
  const LAYOUT_ONLY = 'This preview shows the layout only: nothing is saved or sent.';
  document.addEventListener('click', e => {
    if (e.target.closest('a[data-off]')) { e.preventDefault(); say("That page isn't part of this preview."); return; }
    const b = e.target.closest('button');
    if (b && b.type === 'button' && !b.closest('summary')) say(LAYOUT_ONLY);
  });
  document.addEventListener('submit', e => { e.preventDefault(); say(LAYOUT_ONLY); });

  const cycle = dir => {
    const i = STYLES.findIndex(s => s[0] === style);
    const next = STYLES[(i + dir + STYLES.length) % STYLES.length][0];
    if (embedded) parent.postMessage({ kaboomLab: 'style', style: next }, '*');
    else location.href = href(next, page);
  };
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'ArrowLeft') cycle(-1);
    else if (e.key === 'ArrowRight') cycle(1);
  });

  if (embedded) {
    parent.postMessage({ kaboomLab: 'page', style, page }, '*');
    return;
  }

  // Opened on its own: the style and page bar.
  const bar = document.createElement('div');
  bar.setAttribute('role', 'navigation');
  bar.setAttribute('aria-label', 'Preview controls');
  bar.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:150;display:flex;gap:4px;align-items:center;padding:6px;border-radius:999px;background:#2B2D21;color:#F3ECDA;font:600 14px/1 system-ui,sans-serif;box-shadow:0 10px 28px -10px rgba(0,0,0,.55)';
  for (const [s, label] of STYLES) {
    const a = document.createElement('a');
    a.href = href(s, page);
    a.textContent = label;
    a.title = TITLES[s];
    const on = s === style;
    if (on) a.setAttribute('aria-current', 'page');
    a.style.cssText = `padding:9px 13px;border-radius:999px;text-decoration:none;color:${on ? '#2B2D21' : 'inherit'};background:${on ? '#F3ECDA' : 'transparent'}`;
    bar.append(a);
  }
  const pick = document.createElement('select');
  pick.setAttribute('aria-label', 'Page');
  pick.style.cssText = 'margin-left:4px;padding:8px 10px;border-radius:999px;border:1px solid rgba(243,236,218,.35);background:#2B2D21;color:inherit;font:inherit';
  for (const [p, label] of PAGES) pick.add(new Option(label, p, false, p === page));
  pick.addEventListener('change', () => { location.href = href(style, pick.value); });
  bar.append(pick);
  document.body.append(bar);
})();
