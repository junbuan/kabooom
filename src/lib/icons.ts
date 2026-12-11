/**
 * The markup inside each icon's <svg>. Every line icon shares one format (see Icon.astro):
 * a 24×24 view box drawn with a 1.8 stroke and round caps. To add an icon, add an entry here;
 * to animate it, add a matching entry to ICON_MOTION in src/scripts/icon-motion.ts.
 */
export const ICON_BODIES = {
  // A bell: its body, the loop it hangs from, and the clapper underneath (last, so it can swing on its own).
  bell: '<path d="M7 11a5 5 0 0 1 10 0v4.2l1.8 2.3H5.2L7 15.2z"/><path d="M12 3.8V6"/><path d="M10.2 20.5a2 2 0 0 0 3.6 0"/>',
  // A banknote, for money.
  banknote: '<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 10h.01M17.5 14h.01"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  // A house: the roof, the walls and the door.
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9v10.5A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 21v-6h4v6"/>',
  // A speech bubble with two lines in it, for what someone wrote to everyone.
  message: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-1A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8h7M8.5 11.5H13"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',

  // States: an answer, a tag, a notice or a bill's standing (spec §4). A shape in a circle is a status; a bare one is an answer.
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.7"/><path d="M12 16.8h.01"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.2"/><path d="M12 7.9h.01"/>',
  'check-circle': '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.4l2.6 2.6 5-5.2"/>',
  alert: '<path d="M12 4.2L21 19.4H3z"/><path d="M12 10v4.2"/><path d="M12 16.8h.01"/>',
  'x-circle': '<circle cx="12" cy="12" r="8.5"/><path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6"/>',
  // Money: which way it goes. Up and out is what you owe; down and in is what you are owed.
  'arrow-up-right': '<path d="M7 17L17 7"/><path d="M8.5 7H17v8.5"/>',
  'arrow-down-left': '<path d="M17 7L7 17"/><path d="M15.5 17H7V8.5"/>',
  // Actions: what a button does.
  pencil: '<path d="M4.6 19.4l.9-4L16.3 4.6a2 2 0 0 1 2.8 0l.3.3a2 2 0 0 1 0 2.8L8.6 18.5z"/><path d="M14.4 6.5l3.1 3.1"/>',
  'calendar-plus': '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><path d="M12 12.5v5M9.5 15h5"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7l.9 11.9a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7"/><path d="M10.2 11v5.4M13.8 11v5.4"/>',
  'log-out': '<path d="M9.5 4.5H6.2A1.7 1.7 0 0 0 4.5 6.2v11.6a1.7 1.7 0 0 0 1.7 1.7h3.3"/><path d="M15 8l4 4-4 4"/><path d="M19 12H9.5"/>',
  swap: '<path d="M5 8.5h13.5"/><path d="M15.2 5l3.5 3.5-3.5 3.5"/><path d="M19 15.5H5.5"/><path d="M8.8 12l-3.5 3.5L8.8 19"/>',
  // Facts: who, what and where, beside a line of text.
  users: '<circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 20c0-3.5 2.8-5.9 6.2-5.9s6.2 2.4 6.2 5.9"/><path d="M15.6 5.4a3.3 3.3 0 0 1 0 6.2"/><path d="M18.2 14.5c1.9.8 3.1 2.7 3.1 5.5"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3.8 7.6L12 13.2l8.2-5.6"/>',
  receipt: '<path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 8.5h6M9 12h6"/>',
  // The end of a row that opens something.
  'chevron-right': '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICON_BODIES;
