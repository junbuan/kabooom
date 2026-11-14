/**
 * A plan's text split into plain text and web links (spec §6.5). Only http and https addresses become
 * links; everything else, including HTML and javascript: addresses, stays text.
 */
export type PlanPiece = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

const CANDIDATE = /https?:\/\/[^\s<>"]+/gi;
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
    const href = trimAddress(match[0]);
    if (!isWebAddress(href)) continue;
    addText(text.slice(done, match.index));
    pieces.push({ kind: 'link', text: href, href });
    done = match.index + href.length;
  }
  addText(text.slice(done));
  return pieces;
}
