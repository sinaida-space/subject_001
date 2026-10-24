// ── About: the portrait on its own trajectory (studio#22) ──
// On desktop the portrait and the text take different paths through the
// screen: the portrait comes up ahead of the text (lifted while its column
// enters, easing onto its place on the flight's own quintic) and, sticky in
// its column, stays after the text has gone (the column runs on below the
// table, AboutSection). Phones keep one path: there is no room for two.
//
// A pure function of where the photo's column is on the screen, so the
// portrait and QuoteGate's dither that lands in its frame agree.

import { smoother } from '@/lib/city';

/** the md breakpoint of this site (--breakpoint-md) */
export const ABOUT_MD = '(min-width: 1024px)';
/** how far ahead the portrait comes in, as a share of the screen's height */
const LEAD = 0.16;
/** the lead is gone once the column's top has come up to this share of the screen */
const SETTLED = 0.5;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** css px the portrait is lifted above its place, given its column's top on
 * the screen (css px) and the screen's height and width */
export function portraitLead(colTop: number, vh: number, vw: number): number {
  if (vw < 1024) return 0;
  const t = clamp01((vh - colTop) / ((1 - SETTLED) * vh));
  return LEAD * vh * (1 - smoother(t));
}

// Je suis le spectre d'une rose que tu portais hier au bal. — Théophile Gautier
