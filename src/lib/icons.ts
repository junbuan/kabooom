/**
 * The markup inside each icon's <svg>. Every line icon shares one format (see Icon.astro):
 * a 24×24 view box drawn with a 1.8 stroke and round caps. To add an icon, add an entry here;
 * to animate it, add a matching entry to ICON_MOTION in src/scripts/icon-motion.ts.
 */
export const ICON_BODIES = {
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICON_BODIES;
