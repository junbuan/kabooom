/** WCAG relative luminance of a six-digit hex colour such as `#FDF7EA`. */
function luminance(hex: string): number {
  const value = parseInt(hex.replace('#', ''), 16);
  const channel = (byte: number) => {
    const s = byte / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255);
}

/** WCAG contrast ratio between two six-digit hex colours: 1 for identical colours, 21 for black on white. */
export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}
