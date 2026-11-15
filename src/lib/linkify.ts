/**
 * A plan's text split into plain text and web links (spec §6.5). Only http and https addresses become
 * links, plus addresses typed as "www.example.com", which open over https. Everything else, including HTML
 * and javascript: addresses, stays text.
 */
export type PlanPiece = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

const CANDIDATE = /(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi;
/** A www address needs a dot after "www." (www.example.com), so "www." alone or "www.example" stays text. */
const WWW = /^www\.[^./\s]+\.[^\s]+/i;
/** Punctuation that ends a sentence rather than an address: "See https://example.com." */
const TRAILING = new Set(['.', ',', ';', ':', '!', '?', "'", '"']);

const occurrences = (text: string, ch: string) => text.split(ch).length - 1;

/** Peels trailing punctuation, and closing brackets with no opening partner, off the end of an address. */
function trimAddress(candidate: string): string {
  let end = candidate.length;
  for (;;) {
    const kept = candidate.slice(0, end);
    const last = kept[end - 1];
    if (TRAILING.has(last)) end--;
    else if (last === ')' && occurrences(kept, ')') > occurrences(kept, '(')) end--;
    else return kept;
  }
}

function isWebAddress(href: string): boolean {
  try {
    const url = new URL(href);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

/** Joining every piece's `text` gives back the input. Neighbouring text is one piece. */
export function linkify(text: string): PlanPiece[] {
  const pieces: PlanPiece[] = [];
  const addText = (more: string) => {
    if (!more) return;
    const last = pieces.at(-1);
    if (last?.kind === 'text') last.text += more;
    else pieces.push({ kind: 'text', text: more });
  };
  let done = 0;
  for (const match of text.matchAll(CANDIDATE)) {
    const address = trimAddress(match[0]);
    const www = /^www\./i.test(address);
    if (www && !WWW.test(address)) continue;
    const href = www ? `https://${address}` : address;
    if (!isWebAddress(href)) continue;
    addText(text.slice(done, match.index));
    pieces.push({ kind: 'link', text: address, href });
    done = match.index + address.length;
  }
  addText(text.slice(done));
  return pieces;
}
