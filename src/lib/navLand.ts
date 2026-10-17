// Header and footer links on the home page fly to a section very fast (see
// flyTo); arriving from another page jumps. A section with a better landing than its top (the tesseract's first
// pane facing you) registers where that is.

type Land = () => number | null;
const lands = new Map<string, Land>();

/** a section's own landing, as a page scrollY; null falls back to its top */
export function registerLand(id: string, land: Land): () => void {
  lands.set(id, land);
  return () => {
    if (lands.get(id) === land) lands.delete(id);
  };
}

/** go to a section by its hash ('#work'); false when there is no such section.
 * fly: a very fast flight there (a click on the home page), else a jump
 * (arriving from another page). Reduced motion always jumps. */
export function landOn(hash: string, fly = false): boolean {
  const id = hash.replace(/^#/, '');
  const el = document.getElementById(id);
  if (!el) return false;
  const y = Math.max(0, Math.round(lands.get(id)?.() ?? el.getBoundingClientRect().top + window.scrollY));
  const jump = () => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (landPreview() === 'fade') fadeThrough(jump);
  else if (fly && !still && landPreview() === 'dither') ditherThrough(jump);
  else if (fly && !still) flyTo(y);
  else jump();
  return true;
}

// The flight (2026-10-18, revisits #175): short enough that the seams on the
// way read as one rush, eased at both ends so the landing is calm. Its length
// grows with the distance but never past FLY_MAX. Any wheel, touch or key
// from the reader takes over at once.
const FLY_MIN = 380;
const FLY_MAX = 900;
let flight = 0;
function flyTo(y: number) {
  const from = window.scrollY;
  const dist = y - from;
  if (Math.abs(dist) < 2) return;
  const screens = Math.abs(dist) / window.innerHeight;
  const dur = Math.min(FLY_MAX, FLY_MIN + screens * 90);
  const id = ++flight;
  const t0 = performance.now();
  const stop = () => { flight++; off(); };
  const off = () => ['wheel', 'touchstart', 'keydown'].forEach((t) => window.removeEventListener(t, stop));
  ['wheel', 'touchstart', 'keydown'].forEach((t) => window.addEventListener(t, stop, { passive: true, once: true }));
  const step = (now: number) => {
    if (id !== flight) return;
    const t = Math.min(1, (now - t0) / dur);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in-out cubic
    window.scrollTo({ top: Math.round(from + dist * e), behavior: 'instant' as ScrollBehavior });
    if (t < 1) requestAnimationFrame(step);
    else off();
  };
  requestAnimationFrame(step);
}

// Preview flag for the landing (#198 follow-up): ?land=calm lands where the
// section's star word is whole, ?land=fade does the same through a short dip
// to black. No flag keeps the old jump to the section top.
export function landPreview(): 'calm' | 'fade' | 'dither' | null {
  const v = new URLSearchParams(window.location.search).get('land');
  return v === 'calm' || v === 'fade' || v === 'dither' ? v : null;
}

// The page dips into the void, moves while nothing is visible, and comes back.
function fadeThrough(jump: () => void) {
  const veil = document.createElement('div');
  veil.setAttribute('aria-hidden', 'true');
  veil.style.cssText =
    'position:fixed;inset:0;z-index:90;background:hsl(var(--background));opacity:0;pointer-events:none;transition:opacity 260ms ease-in';
  document.body.appendChild(veil);
  requestAnimationFrame(() => (veil.style.opacity = '1'));
  setTimeout(() => {
    jump();
    veil.style.transition = 'opacity 520ms ease-out';
    requestAnimationFrame(() => requestAnimationFrame(() => (veil.style.opacity = '0')));
    setTimeout(() => veil.remove(), 600);
  }, 280);
}

// The page dissolves into an ordered dither of the ground colour, moves while
// covered, and resolves back (?land=dither, 2026-10-18). A canvas at a quarter
// of the screen, scaled up without smoothing, so each Bayer cell is a 4px dot:
// the site's own fade, cheap enough for any phone.
const DOT = 4;
const DITHER_IN = 240;
const DITHER_OUT = 320;
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function ditherThrough(jump: () => void) {
  const w = Math.ceil(window.innerWidth / DOT), h = Math.ceil(window.innerHeight / DOT);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:90;pointer-events:none;image-rendering:pixelated';
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  if (!ctx) { c.remove(); jump(); return; }
  // the ground colour, read once from the live theme
  const probe = document.createElement('div');
  probe.style.color = 'hsl(var(--background))';
  document.body.appendChild(probe);
  const [r, g, b] = (getComputedStyle(probe).color.match(/\d+/g) ?? ['5', '5', '5']).map(Number);
  probe.remove();
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const paint = (cover: number) => {
    const t = cover * 16;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
      d[i + 3] = BAYER4[(y & 3) * 4 + (x & 3)] < t ? 255 : 0;
    }
    ctx.putImageData(img, 0, 0);
  };
  const run = (dur: number, from: number, to: number, done: () => void) => {
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      paint(from + (to - from) * t);
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  };
  run(DITHER_IN, 0, 1, () => {
    jump();
    // two frames for the new place to paint under the cover
    requestAnimationFrame(() => requestAnimationFrame(() => run(DITHER_OUT, 1, 0, () => c.remove())));
  });
}

// Je suis le spectre d'une rose que tu portais hier au bal.
