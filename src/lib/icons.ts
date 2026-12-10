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
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  // A house: the roof, the walls and the door.
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9v10.5A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 21v-6h4v6"/>',
  // A speech bubble with two lines in it, for what someone wrote to everyone.
  message: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-1A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8h7M8.5 11.5H13"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  // A receipt with a torn edge and two lines of print, for bills and meals.
  receipt: '<path d="M6 3.5h12V21l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8h5M9.5 12h5"/>',
  // Two people, for answers and who is coming.
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 5.3a3.5 3.5 0 0 1 0 6.4M18.5 14.4c1.8.8 3 2.7 3 5.6"/>',
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICON_BODIES;
