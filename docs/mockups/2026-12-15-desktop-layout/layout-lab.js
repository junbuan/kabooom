/*
 * PROTOTYPE, throwaway: three ways to spread Kaboom's desktop pages across the width.
 * Runs over the real, server-rendered pages (nothing in src/ changes). Set <html data-lab="A|B|C"> first.
 * It applies once the fonts have loaded (the cuts depend on real text heights), puts the page back as the server sent
 * it and applies again when the window crosses 1150 or 1440px, and adds nothing at all below 1150px.
 *
 *   A  Main + side   two columns, about 7 : 5, a hairline between them
 *   B  Pinned + list the page's object (ticket or slip) pinned on the left, the content scrolls on the right
 *   C  Even lanes    three equal columns from 1440px up (two columns below that)
 *
 * One rule for all three: every column is a contiguous run of the page's existing DOM order, so the phone
 * order, the reading order and the focus order never change. The wrappers are `display: contents` below 1150px.
 */
(() => {
  if (window.__kaboomLab) return;
  const html = document.documentElement;
  let V; // the style being applied: A, B or C
  const $ = (s, r = document) => r.querySelector(s);
  const wrap = (nodes, cls) => {
    nodes = nodes.filter(Boolean);
    if (!nodes.length) return null;
    const w = document.createElement('div');
    w.className = cls;
    nodes[0].before(w);
    nodes.forEach(n => w.append(n));
    return w;
  };
  const is = (el, sel) => !!el && el.matches(sel);
  const cols = (parts, cls = '') => {
    // parts: arrays of nodes, in DOM order, one array per column
    const made = parts.map((nodes, i) => wrap(nodes, `lab-col lab-l${i + 1}`));
    const host = made.find(Boolean);
    if (!host) return null;
    const row = document.createElement('div');
    row.className = `lab-cols ${cls}`.trim();
    row.dataset.lanes = String(made.filter(Boolean).length);
    host.before(row);
    made.filter(Boolean).forEach(m => row.append(m));
    return row;
  };

  /* ---------- the event page ---------- */
  const eventPage = () => {
    const root = $('.event-page');
    if (!root) return false;
    const kids = [...root.children];
    const back = kids.find(k => is(k, 'a.back-link'));
    const head = kids.find(k => is(k, 'header.event-head'));
    const after = kids.slice(kids.indexOf(head) + 1);
    const iAnswer = after.findIndex(k => is(k, '[aria-labelledby="answer-heading"]'));
    const notices = after.slice(0, iAnswer);
    const body = after.slice(iAnswer); // answer ... end
    const at = sel => body.findIndex(k => is(k, sel));
    const iMembers = at('[aria-labelledby="members-heading"]');
    const iBills = at('[aria-labelledby="bills-heading"]');
    const iLinkOrFirst = at('[aria-labelledby="link-heading"], [aria-labelledby="invite-first-heading"]');
    const iEmail = at('[aria-labelledby="invite-heading"]');
    wrap([$('.event-actions', head), $('.directions', head)], 'lab-toolbar');
    const organiser = !!$('.event-page .event-delete:not(.event-leave)');
    const alone = !!$('#invite-first-heading');
    const state = !organiser ? 'friend' : alone ? 'alone' : 'organiser';
    root.dataset.labState = state;

    if (V === 'B') {
      // Pinned: the ticket (back link, header) and the answer, plus the vote offer that hangs under it.
      let pinEnd = 1; // body[0] is the answer
      if (is(body[1], '.vote-start')) pinEnd = 2;
      const stub = document.createElement('div');
      stub.className = 'lab-stub';
      const when = $('.event-when', head)?.textContent ?? '';
      const m = when.match(/^(\w{3}),\s+(\d{1,2})\s+(\w{3})(?:\s+(\d{4}))?/);
      stub.innerHTML = m
        ? `<span class="ticket-weekday">${m[1]}</span><span class="lab-day">${m[2]}</span><span class="ticket-month">${m[3]}${m[4] ? ' ' + m[4] : ''}</span>`
        : `<span class="lab-day">?</span><span class="ticket-month">TBD</span>`;
      const ticket = document.createElement('div');
      ticket.className = 'lab-ticket';
      head.before(ticket);
      ticket.append(stub, head);
      const pinNodes = [back, ticket, ...notices, ...body.slice(0, pinEnd)];
      const pin = wrap(pinNodes, 'lab-pin');
      const scroll = wrap(body.slice(pinEnd), 'lab-scroll');
      const row = document.createElement('div');
      row.className = 'lab-cols lab-pinned';
      pin.before(row);
      row.append(pin, scroll);
      return true;
    }

    // A and C keep the back link and the header as a band above the columns.
    // Each column is a contiguous run of the DOM order, cut where the columns come out closest in height:
    // the answer and the vote offer under it stay together (a CSS rule ties them), the rest are cut anywhere.
    const GAP = 44;
    const atoms = [];
    body.forEach((node, i) => {
      if (i > 0 && is(node, '.vote-start') && is(body[i - 1], '[aria-labelledby="answer-heading"]')) atoms[atoms.length - 1].push(node);
      else atoms.push([node]);
    });
    const h = atoms.map(a => a.reduce((s, n) => s + n.getBoundingClientRect().height, 0) + GAP * (a.length - 1));
    const pre = [0];
    h.forEach((x, i) => pre.push(pre[i] + x));
    const colH = (a, b) => pre[b] - pre[a] + GAP * (b - a - 1);
    const bestCuts = k => {
      let best = { max: Infinity, cuts: null };
      const rec = (from, left, acc) => {
        if (left === 1) {
          const m = Math.max(colH(from, atoms.length), ...acc.map(([a, b]) => colH(a, b)));
          if (m < best.max) best = { max: m, cuts: [...acc, [from, atoms.length]] };
          return;
        }
        for (let e = from + 1; e <= atoms.length - (left - 1); e++) rec(e, left - 1, [...acc, [from, e]]);
      };
      rec(0, k, []);
      return best;
    };
    const wide = window.innerWidth >= 1440;
    // Three lanes only where the organiser has a person list and tools to spread, and only from 1440px.
    const lanes = V === 'C' && wide && state === 'organiser' ? 3 : 2;
    const { cuts } = bestCuts(Math.min(lanes, atoms.length));
    const parts = cuts.map(([a, b]) => atoms.slice(a, b).flat());
    root.dataset.labCuts = JSON.stringify(cuts.map(([a, b]) => Math.round(colH(a, b))));
    cols(parts, `lab-cols-${parts.length}`);
    return true;
  };

  /* ---------- the bill page ---------- */
  const billPage = () => {
    const root = $('.bill-page');
    if (!root) return false;
    const kids = [...root.children];
    const iItems = kids.findIndex(k => is(k, '.bill-items'));
    if (iItems < 0) return false; // closed bills are not part of this round
    const lead = kids.slice(0, iItems); // back link, header, summary, your line
    const rest = kids.slice(iItems); // items, everyone, payment, guest, close
    const iPeople = rest.findIndex(k => is(k, 'table.people'));
    root.dataset.labState = $('.guest-form', root) ? 'payer' : 'friend';

    if (V === 'B') {
      const pin = wrap(lead, 'lab-pin slip');
      const scroll = wrap(rest, 'lab-scroll');
      const row = document.createElement('div');
      row.className = 'lab-cols lab-pinned';
      pin.before(row);
      row.append(pin, scroll);
      return true;
    }
    const threeLanes = V === 'C' && root.dataset.labState === 'payer' && window.innerWidth >= 1440;
    const parts = threeLanes
      ? [[rest[0]], iPeople >= 0 ? [rest[iPeople]] : [], rest.slice(iPeople >= 0 ? iPeople + 1 : 1)]
      : [[rest[0]], rest.slice(1)];
    cols(parts.filter(p => p.length), 'lab-bill');
    return true;
  };

  /* ---------- Home ---------- */
  const homePage = () => { const g = $('.home-groups'); if (g) g.dataset.labState = 'home'; return !!g; };
  /* ---------- Events ---------- */
  const eventsPage = () => {
    const head = $('.page-body > .events-head');
    if (!head) return false;
    if (V === 'B') {
      const body = $('.page-body');
      const kids = [...body.children];
      const iComing = kids.findIndex(k => is(k, '[aria-labelledby="events-coming-up"]'));
      const pinned = kids.slice(0, iComing).filter(k => !is(k, '.install-card'));
      const pin = wrap(pinned, 'lab-pin');
      const scroll = wrap(kids.slice(iComing), 'lab-scroll');
      const row = document.createElement('div');
      row.className = 'lab-cols lab-pinned';
      pin.before(row);
      row.append(pin, scroll);
    }
    return true;
  };

  const apply = () => {
    const done = eventPage() || billPage() || homePage() || eventsPage();
    html.dataset.labDone = done ? '1' : '0';
  };

  /* ---------- running it live ---------- */
  const unwrap = el => {
    while (el.firstChild) el.before(el.firstChild);
    el.remove();
  };
  // Each wrapper holds a contiguous run, so unwrapping them all puts the page back exactly as the server sent it.
  const reset = () => {
    document.querySelectorAll('.lab-stub').forEach(n => n.remove());
    document.querySelectorAll('.lab-cols, .lab-col, .lab-pin, .lab-scroll, .lab-ticket, .lab-toolbar').forEach(unwrap);
    document.querySelectorAll('[data-lab-state], [data-lab-cuts]').forEach(n => { delete n.dataset.labState; delete n.dataset.labCuts; });
    html.dataset.labDone = '0';
  };
  let applied = '';
  const sync = force => {
    const w = window.innerWidth;
    const mode = w >= 1440 ? 'wide' : w >= 1150 ? 'desktop' : 'phone';
    const key = `${html.dataset.lab ?? ''}|${mode}`;
    if (!force && key === applied) return;
    reset();
    V = html.dataset.lab;
    if (V && mode !== 'phone') apply();
    applied = key;
    html.dataset.labReady = '1';
  };
  window.__kaboomLab = { sync, reset, apply };
  const start = () => sync(true);
  // Injected after load (the capture tooling) the fonts are already in, so it applies at once; on a fresh page it waits for them.
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(start); else start();
  let timer;
  window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => sync(false), 120); });
  document.addEventListener('astro:page-load', () => sync(true)); // when the app changes page without reloading
})();
