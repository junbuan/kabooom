/**
 * The pages that are words: the privacy notice (in English and in Bahasa Malaysia), the terms and the help page. They are data, not
 * markup, so the same words render the same way in each, a test can check that both languages say the same things in the same
 * order, and a test can check that every link in them goes somewhere that exists.
 *
 * Inside a line of text, `[words](/address)` is a link (an address on this site, a part of the same page like `#receipts`, or one
 * that starts with https://), and `**words**` is bold. Nothing else is read as markup: the rest is shown as text.
 */

export type Block =
  | { p: string }
  | { ul: string[] }
  | { ol: string[] }
  /** Terms and what they mean, one after another. */
  | { dl: { term: string; text: string }[] }
  /** A line set apart: something to know before going on. */
  | { note: string };

export interface Section {
  /** The part of the address after the `#`, so a page can link straight to it. Lower-case letters and hyphens. */
  id: string;
  heading: string;
  blocks: Block[];
}

export interface Doc {
  lang: 'en' | 'ms';
  title: string;
  /** When its words last changed, written out ("10 December 2026"). */
  updated: string;
  intro: Block[];
  sections: Section[];
}

/** A piece of one line of text: plain, bold or a link. */
export type Inline = { text: string } | { strong: string } | { link: string; href: string };

const INLINE = /\[([^\]]+)\]\(((?:\/|#|https:\/\/)[^)\s]*)\)|\*\*([^*]+)\*\*/g;

/** Splits a line of text into plain pieces, bold ones and links. */
export function inline(text: string): Inline[] {
  const parts: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    if (match[1] !== undefined) parts.push({ link: match[1], href: match[2] });
    else parts.push({ strong: match[3] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** Every line of text in a block. */
export function linesOf(block: Block): string[] {
  if ('p' in block) return [block.p];
  if ('note' in block) return [block.note];
  if ('ul' in block) return block.ul;
  if ('ol' in block) return block.ol;
  return block.dl.flatMap(item => [item.term, item.text]);
}

/** Every address a document links to on this site (those that start with a slash), with any `#part` or `?query` kept. */
export function linksOf(doc: Doc): string[] {
  const all = [...doc.intro, ...doc.sections.flatMap(section => section.blocks)];
  return all.flatMap(block => linesOf(block)).flatMap(line => inline(line).flatMap(piece => ('href' in piece ? [piece.href] : [])));
}
