/**
 * The markup inside each icon's <svg>. Every line icon shares one format (see Icon.astro):
 * a 24×24 view box drawn with a 1.8 stroke and round caps. To add an icon, add an entry here;
 * to animate it, add a matching entry to ICON_MOTION in src/scripts/icon-motion.ts.
 */
export const ICON_BODIES = {
  // A bell: its body, the loop it hangs from, and the clapper underneath (last, so it can swing on its own).
  bell: '<path d="M7 11a5 5 0 0 1 10 0v4.2l1.8 2.3H5.2L7 15.2z"/><path d="M12 3.8V6"/><path d="M10.2 20.5a2 2 0 0 0 3.6 0"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  // A house: the roof, the walls and the door.
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9v10.5A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 21v-6h4v6"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICON_BODIES;
