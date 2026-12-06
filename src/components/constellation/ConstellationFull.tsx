import { useCallback, useEffect, useRef, useState } from 'react';
import { buildGraph, buildAdjacency, type GraphNode, type Category, CATEGORY_COLORS, CATEGORY_LABEL, SKILL_LINKS, OFF_WHITE } from '@/data/graph';
import { computeLayout } from '@/lib/layout';
import { constellationBus } from '@/lib/constellationBus';
import { diveBus, DIVE_LAND_AT } from '@/lib/diveBus';
import { synth, type VoiceKind } from '@/lib/constellationSynth';
import SynthPanel from './SynthPanel';
import { ecg } from './buildTimeline';

// ── Runtime node (base "home" from layout + live physics) ──
interface RNode {
  id: string;
  label: string;
  kind: 'project' | 'skill';
  category: Category;
  color: string;
  weight: number;
  project?: GraphNode['project'];
  accent?: boolean;
  hx: number; // home x (layout)
  hy: number;
  x: number; // live x
  y: number;
  vx: number;
  vy: number;
  depth: number; // parallax depth factor (skills drift more than heavy stars)
  r: number; // core radius (css px)
  zBase: number; // initial Z-plane depth for the Deep Z-Dive entrance
  lockBias: number; // scroll stagger before this star starts diving forward
  drawX?: number; // where the last frame drew it (after Z-dive and lean), for hit tests
  drawY?: number;
}

interface Pulse {
  edge: number; // edge index
  t: number; // 0..1 along a→b
}

const { nodes: GNODES, edges: GEDGES } = buildGraph();
const ADJ = buildAdjacency(GEDGES);

// Edges belonging to a hero project (e.a is the project id, e.b the skill — see
// buildGraph). These render "lit" at rest so the two flagship chains read as lead
// stars without any hover. Static baseline opacity — not a timer, motion-law compliant.
const HERO_PROJECT_IDS = new Set(GNODES.filter((n) => n.kind === 'project' && n.accent).map((n) => n.id));
// Stable project order for the touch/scroll cycling below — same order the
// graph is built in, not dependent on runtime layout.
// Vertical space each project gets in the mobile top-down layout — tall
// enough that a project's own skill cluster has real room to breathe.
const MOBILE_BAND_HEIGHT = 640;

const HERO_EDGES = new Set<number>();
GEDGES.forEach((e, i) => {
  if (HERO_PROJECT_IDS.has(e.a) || HERO_PROJECT_IDS.has(e.b)) HERO_EDGES.add(i);
});

// Neutral warm grays for skill labels — kills the "rainbow dashboard" look.
// The category color returns only as a hover/active response (see label drawing).
// Hex (not rgba) so per-tier alpha can be applied via hexA at draw time.
// Skills read in grays so projects (off-white) stay the brightest layer:
// accent skills a light gray, the rest a darker one.
const SKILL_GRAY_ACCENT = '#a19d97';
const SKILL_GRAY = '#6d6a66';

// ── Pre-baked radial glow sprite, one per colour (additive bloom, no shader) ──
const glowCache = new Map<string, HTMLCanvasElement>();
function glowSprite(color: string): HTMLCanvasElement {
  const cached = glowCache.get(color);
  if (cached) return cached;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, color);
  grad.addColorStop(0.18, hexA(color, 0.55));
  grad.addColorStop(0.5, hexA(color, 0.12));
  grad.addColorStop(1, hexA(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  glowCache.set(color, c);
  return c;
}

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// Detect coarse (touch) pointers → scroll drives parallax; fine → pointer drives it.
const IS_COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

// Canvas labels are outside CSS, so the site-wide type scale (x1.25 — see
// the @theme block in index.css) has to be applied to them in JS. Two
// floors rather than one: project names are the structure and sit at the
// site's 20px floor, skills are the vocabulary hanging off them and hold at
// 16px. That gap is what makes the graph read as a hierarchy at a glance
// instead of as one flat wall of words.
// Dev-only layout recorder: every star dropped by drag is saved as a fraction
// of the canvas (fx, fy) to localStorage and mirrored on
// window.__constellationPins, so a hand-arranged composition can be copied
// back into layout.ts. No on-screen panel; the synth panel's reset clears it.
// Stripped from production builds.
const DEV_LAYOUT = import.meta.env.DEV;
const DEV_PINS_KEY = 'constellation-dev-pins';
type DevPins = Record<string, { fx: number; fy: number; kind: string }>;
function readDevPins(): DevPins {
  try {
    return JSON.parse(localStorage.getItem(DEV_PINS_KEY) || '{}');
  } catch {
    return {};
  }
}
function writeDevPins(pins: DevPins) {
  try {
    localStorage.setItem(DEV_PINS_KEY, JSON.stringify(pins));
  } catch {
    /* ignore */
  }
  (window as unknown as { __constellationPins: DevPins }).__constellationPins = pins;
}

// Constellation figures: within each category, the skill stars are joined by
// a minimum spanning tree over their home positions, so every category reads
// as one figure with the fewest, shortest strokes. Recomputed on layout.
function buildFigures(nodes: RNode[]): { a: RNode; b: RNode; cat: Category }[] {
  const byCat = new Map<Category, RNode[]>();
  nodes.forEach((n) => {
    if (n.kind !== 'skill') return;
    if (!byCat.has(n.category)) byCat.set(n.category, []);
    byCat.get(n.category)!.push(n);
  });
  const out: { a: RNode; b: RNode; cat: Category }[] = [];
  byCat.forEach((group, cat) => {
    const inTree = [group[0]];
    const rest = group.slice(1);
    while (rest.length) {
      let best = { d: Infinity, i: 0, from: inTree[0] };
      rest.forEach((r, i) =>
        inTree.forEach((t) => {
          const d = Math.hypot(r.hx - t.hx, r.hy - t.hy);
          if (d < best.d) best = { d, i, from: t };
        }),
      );
      const [next] = rest.splice(best.i, 1);
      out.push({ a: best.from, b: next, cat });
      inTree.push(next);
    }
  });
  SKILL_LINKS.forEach(([ia, ib]) => {
    const a = nodes.find((n) => n.id === ia);
    const b = nodes.find((n) => n.id === ib);
    if (a && b) out.push({ a, b, cat: a.category });
  });
  return out;
}
const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

// ── Deep Z-Dive entrance: helpers, tunnel stars, and Bayer label reveal ──
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeOutQuart = (t: number) => 1 - Math.pow(1 - clamp01(t), 4);
const DIVE_DEPTH = 1.45;
const DEPTH_PLANES = [0.9, 1.8, 2.8, 3.9];
// once the map is whole: it leans up to TILT toward the pointer (desktop); radians
const TILT = (4 * Math.PI) / 180;
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function diveParams(id: string, kind: 'project' | 'skill', accent?: boolean): { zBase: number; lockBias: number } {
  const r1 = ((hashStr(id) % 1000) / 1000);
  const r2 = ((hashStr(`${id}:b`) % 1000) / 1000);
  if (kind === 'project') {
    return accent
      ? { zBase: 1.5 + r1 * 0.5, lockBias: 0 }
      : { zBase: 2.2 + r1 * 1.4, lockBias: 0.06 + r2 * 0.1 };
  }
  return { zBase: 3.1 + r1 * 2.1, lockBias: 0.14 + r2 * 0.14 };
}
// 3D tunnel stars around the camera axis that fly past the lens during the Z-dive
const TUNNEL_STARS = (() => {
  const rand = makeRng(20261206);
  const count = IS_COARSE ? 55 : 110;
  return Array.from({ length: count }, () => {
    const ang = rand() * Math.PI * 2;
    const rad = 0.14 + Math.pow(rand(), 0.72) * 0.82;
    return {
      nx: Math.cos(ang) * rad,
      ny: Math.sin(ang) * rad * 0.82,
      z0: 0.25 + rand() * 5.2,
      size: 0.8 + rand() * 1.5,
      alpha: 0.22 + rand() * 0.55,
      red: rand() < 0.14,
    };
  });
})();
const bayer8 = (x: number, y: number) => {
  let v = 0;
  for (let bit = 0; bit < 3; bit++) {
    const xb = (x >> bit) & 1, yb = (y >> bit) & 1;
    v += ((xb ^ yb) * 2 + yb) << (2 * (2 - bit));
  }
  return (v + 0.5) / 64;
};
// one mask tile per threshold step: opaque cells where the Bayer value is under it
const maskTiles = new Map<string, HTMLCanvasElement>();
function maskTile(level: number, cell: number): HTMLCanvasElement {
  const key = `${level}:${cell}`;
  const hit = maskTiles.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = cell * 8;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (bayer8(x, y) < level / 32) g.fillRect(x * cell, y * cell, cell, cell);
  maskTiles.set(key, c);
  return c;
}
let revealCanvas: HTMLCanvasElement | null = null;
// paint() into a scratch canvas, keep only the cells under threshold t, stamp it back
function revealDraw(ctx: CanvasRenderingContext2D, dpr: number, box: { x1: number; y1: number; x2: number; y2: number }, t: number, paint: (c: CanvasRenderingContext2D) => void) {
  if (t >= 1) return paint(ctx);
  if (t <= 0) return;
  const bw = Math.ceil(box.x2 - box.x1) + 2, bh = Math.ceil(box.y2 - box.y1) + 2;
  if (!revealCanvas) revealCanvas = document.createElement('canvas');
  const rc = revealCanvas;
  if (rc.width < bw * dpr || rc.height < bh * dpr) {
    rc.width = Math.max(rc.width, Math.ceil(bw * dpr));
    rc.height = Math.max(rc.height, Math.ceil(bh * dpr));
  }
  const g = rc.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, bw * dpr, bh * dpr);
  g.setTransform(dpr, 0, 0, dpr, -(box.x1 - 1) * dpr, -(box.y1 - 1) * dpr);
  paint(g);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  const pat = g.createPattern(maskTile(Math.round(t * 32), Math.max(1, Math.round(3 * dpr))), 'repeat');
  if (pat) {
    g.fillStyle = pat;
    g.fillRect(0, 0, bw * dpr, bh * dpr);
  }
  g.globalCompositeOperation = 'source-over';
  ctx.drawImage(rc, 0, 0, bw * dpr, bh * dpr, box.x1 - 1, box.y1 - 1, bw, bh);
}

const LABEL_SCALE = 1.25;
const PROJECT_LABEL_MIN = 20;
const SKILL_LABEL_MIN = 16;
function labelSize(base: number, min: number): number {
  return Math.max(min, Math.round(base * LABEL_SCALE));
}

interface Props {
  onActiveProject?: (p: GraphNode['project'] | null) => void;
  onPointerPosition?: (x: number, y: number) => void;
}

export default function ConstellationFull({ onActiveProject, onPointerPosition }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const mountedRef = useRef(false);

  const nodesRef = useRef<RNode[]>([]);
  const pulsesRef = useRef<Pulse[]>([]);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });

  const activeRef = useRef<string | null>(null); // hovered / selected node id
  // Rendered label bounding boxes from the last frame, so the hit test can
  // count "hovering the label text" as hovering the node it belongs to — not
  // just the tiny star dot. Rebuilt every frame from what's actually drawn.
  const labelBoxesRef = useRef<Map<string, { x1: number; y1: number; x2: number; y2: number }>>(new Map());
  const pointerRef = useRef({ x: -9999, y: -9999, inside: false });
  // Hero baseline opacity, eased rather than snapped: 1 = full "just opened"
  // highlight on Redkie Ptitsy/The Eyes Chico's edges, fading toward 0 the moment
  // the pointer engages the canvas at all (not just when hovering a specific
  // star) — "the first thing you see, then it recedes once you start looking
  // around." Springs back to 1 once the pointer leaves and settles again.
  const heroFadeRef = useRef(1);
  // Parallax target: where the input wants the field to drift toward this frame.
  // (0,0) = home. Recomputed only on pointermove (desktop) or scroll (touch).
  const parallaxRef = useRef({ tx: 0, ty: 0, cx: 0, cy: 0 });
  const dragRef = useRef<{
    node: RNode | null;
    moved: boolean;
    downX: number;
    downY: number;
    downTime: number;
    // Offset from the node's center to the exact point grabbed, so the star
    // keeps its position relative to the finger/cursor instead of snapping its
    // center to the pointer — mattered little for a precise mouse pointer, but
    // a fat fingertip grabbing off-center made touch drags feel broken.
    offX: number;
    offY: number;
  }>({
    node: null,
    moved: false,
    downX: 0,
    downY: 0,
    downTime: 0,
    offX: 0,
    offY: 0,
  });
  // Timestamp of the last real input (pointermove / scroll / hover / tap). The rAF
  // loop keeps scheduling only while there was input recently OR motion is still
  // settling; once everything is at rest it draws one final frame and stops — no
  // perpetual idle loop, nothing moves without a user action.
  const lastInputRef = useRef(0);
  // Stars dragged and dropped stay where you leave them (their "pinned"
  // position) instead of springing home — that arrangement is the composition
  // the synth reads. The spring physics still pull toward the pinned point, so
  // the drop keeps its rubbery wobble. Reset (panel ■) clears this.
  const pinnedRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const figuresRef = useRef<{ a: RNode; b: RNode; cat: Category }[]>([]);
  const onScreenRef = useRef(false); // set by the IntersectionObserver below
  // Deep Z-Dive scroll entrance state (0 = deep Z horizon, 1 = locked flat at z = 0)
  const diveRef = useRef({ u: 0, targetU: 0, prevU: 0, lastNow: 0, beatT: -1, beatFired: false });
  // One-second full-graph bloom on every drop: ramps to 1 on trigger, eases
  // back to 0. Purely user-action-driven (a drop), so motion-law compliant.
  const shineRef = useRef(0);
  // the formed map's lean toward the pointer, eased (radians: yaw, pitch)
  const leanRef = useRef({ x: 0, y: 0 });

  const [tooltip, setTooltip] = useState<{ x: number; y: number; node: RNode } | null>(null);
  // Only used on touch/coarse devices — the wrapper's height becomes content
  // driven (one band per project) instead of a fixed viewport-relative clamp,
  // so scrolling the page scrolls through the graph "top-down" a chapter at a
  // time. Desktop ignores this entirely (stays at the CSS clamp height).
  const [mobileHeight, setMobileHeight] = useState<number | null>(null);
  // The instrument reveals itself only after the first real drag: the control
  // panel mounts, and a one-time "you found it" window appears. `synth` is a
  // module-level singleton that outlives this component, so a remount (e.g.
  // navigating away and back) must seed from its already-unlocked state
  // instead of waiting on the one-shot onUnlock callback, which only ever
  // fires once per page session — otherwise the panel never returns after
  // the first unlock. The unlock card itself stays one-time: it should not
  // reappear just because the component remounted.
  const [synthReady, setSynthReady] = useState(() => synth.isUnlocked());
  const [showUnlockCard, setShowUnlockCard] = useState(false);
  // Gates the fixed audio control panel: true once a meaningful chunk of the
  // graph is in view (roughly "a couple of stars visible"), not just a sliver
  // at the edge. Drives `position: fixed` visibility directly instead of
  // relying on `position: sticky` inside an absolutely-positioned ancestor,
  // which was leaving the panel stuck off-screen at the bottom of the (very
  // tall, on mobile) graph wrapper instead of pinned to the viewport.
  const [panelVisible, setPanelVisible] = useState(false);

  // ── Layout / sizing ──
  const layout = useCallback(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const rect = wrap.getBoundingClientRect();
    const w = rect.width;
    // Band (top-down) layout is a function of narrowness, not input device:
    // a free scatter physically cannot breathe under ~768px no matter how the
    // page is being pointed at. Coarse pointers also always get bands.
    // Narrow viewports get a taller-than-wide canvas and the SAME force layout
    // as desktop (now aspect-aware) — one connected web you scroll through,
    // instead of isolated per-project bands that left big vertical voids and a
    // curtain of long cross-band edges. Scroll still cycles the active project.
    const narrow = IS_COARSE || w < 768;
    const h = narrow ? Math.max(MOBILE_BAND_HEIGHT, Math.round(GNODES.length * 58)) : rect.height;
    if (narrow && h !== mobileHeight) setMobileHeight(h);
    else if (!narrow && mobileHeight !== null) setMobileHeight(null);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    sizeRef.current = { w, h, dpr };
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    parallaxRef.current.cx = w / 2;
    parallaxRef.current.cy = h / 2;

    const { nodes } = computeLayout(GNODES, GEDGES, { width: w, height: h });
    const prev = new Map(nodesRef.current.map((n) => [n.id, n]));
    nodesRef.current = nodes.map((n) => {
      const old = prev.get(n.id);
      const r =
        n.kind === 'project'
          ? n.project?.background
            ? 2.2 + n.weight * 2.0
            : 2.6 + n.weight * 3.4
          : 2.1;
      return {
        id: n.id,
        label: n.label,
        kind: n.kind,
        category: n.category,
        color: n.color,
        weight: n.weight,
        project: n.project,
        accent: n.accent,
        hx: n.x,
        hy: n.y,
        x: old?.x ?? n.x,
        y: old?.y ?? n.y,
        vx: 0,
        vy: 0,
        // Skills (connective haze) drift more; heavy hero stars stay steadier.
        depth: n.kind === 'project' ? 0.5 + (1.4 - Math.min(n.weight, 1.4)) * 0.4 : 1,
        r,
        ...diveParams(n.id, n.kind, n.accent),
      };
    });
    figuresRef.current = buildFigures(nodesRef.current);
    if (DEV_LAYOUT) {
      const saved = readDevPins();
      writeDevPins(saved);
      for (const n of nodesRef.current) {
        const p = saved[n.id];
        if (!p) continue;
        pinnedRef.current.set(n.id, { x: p.fx * w, y: p.fy * h });
        n.x = p.fx * w;
        n.y = p.fy * h;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileHeight]);

  // ── Hit testing (css px, live positions) ──
  // Counts as a hit if the pointer is either near the star's core OR anywhere
  // over that node's currently-rendered label text — a visible label is part
  // of the target, not just decoration next to it. `coarse` widens the core
  // radius for touch: a fingertip's real contact area is far bigger than a
  // mouse pointer's, and the original mouse-tuned padding (12–16px) meant most
  // touch attempts to grab a star simply missed it.
  const hitTest = useCallback((px: number, py: number, coarse = false): RNode | null => {
    let best: RNode | null = null;
    let bestD = Infinity;
    for (const n of nodesRef.current) {
      const dx = (n.drawX ?? n.x) - px;
      const dy = (n.drawY ?? n.y) - py;
      const d = Math.sqrt(dx * dx + dy * dy);
      const pad = coarse ? Math.max(44, n.r + 22) : (n.kind === 'project' ? 16 : 12) + n.r;
      if (d < pad && d < bestD) {
        bestD = d;
        best = n;
      }
    }
    if (best) return best;
    // Touch: the whole label row is a target (a little taller and wider than the text).
    const padY = coarse ? 6 : 0;
    const padX = coarse ? 16 : 0;
    let labelBest: RNode | null = null;
    let labelD = Infinity;
    for (const n of nodesRef.current) {
      const box = labelBoxesRef.current.get(n.id);
      if (box && px >= box.x1 - padX && px <= box.x2 + padX && py >= box.y1 - padY && py <= box.y2 + padY) {
        const cd = Math.abs(py - (box.y1 + box.y2) / 2);
        if (cd < labelD) {
          labelD = cd;
          labelBest = n;
        }
      }
    }
    if (labelBest) return labelBest;
    return null;
  }, []);

  // Only project nodes get a floating tooltip — it carries tagline + an
  // action hint the canvas label doesn't show. Skill nodes have nothing
  // beyond their name, which the canvas already labels directly, so a
  // tooltip there would just duplicate it on screen.
  const showTooltip = useCallback((node: RNode) => {
    if (node.kind !== 'project') {
      setTooltip(null);
      return;
    }
    const { w } = sizeRef.current;
    setTooltip({ x: Math.min(w - 20, node.x), y: node.y, node });
  }, []);

  const setActive = useCallback(
    (id: string | null, opts?: { fromList?: boolean }) => {
      if (activeRef.current === id) return;
      activeRef.current = id;
      lastInputRef.current = performance.now();
      const node = id ? nodesRef.current.find((n) => n.id === id) : null;
      if (node) {
        // spawn ECG pulses along the active node's edges (only on hover/tap)
        GEDGES.forEach((e, i) => {
          if (e.a === id || e.b === id) pulsesRef.current.push({ edge: i, t: 0 });
        });
      }
      // Cross-highlight from the plain-list rows only needs to light up the
      // graph's node/edges — the list already renders its own DitherPreview
      // at the cursor, so firing onActiveProject here too would stack a
      // second, stale-positioned preview from Constellation on top of it.
      if (!opts?.fromList) {
        onActiveProject?.(node?.kind === 'project' ? node.project ?? null : null);
      }
      start();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onActiveProject],
  );

  // ── Touch/mobile: scroll progress within the section → parallax drift ──
  const updateScrollParallax = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    // No scroll drift: stars at different depths moved apart while scrolling,
    // which kept flipping label placements. A still map reads cleaner on a phone.
    parallaxRef.current.tx = 0;
    parallaxRef.current.ty = 0;

    // only while the map is on screen: on phones this ran on every scroll of
    // the whole page and redrew the full map each time, even off screen
    if (!onScreenRef.current) return;
    lastInputRef.current = performance.now();
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── The frame ──
  const frame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = sizeRef.current;
    const now = performance.now();
    const nodes = nodesRef.current;
    const active = activeRef.current;
    const neighbors = active ? ADJ.get(active) ?? new Set<string>() : null;
    const ptr = pointerRef.current;
    const par = parallaxRef.current;

    // Desktop parallax target: offset the whole field toward pointer position
    // relative to section center. Recomputed here from the latest pointer value,
    // but the pointer value itself only changes on pointermove — so with no input
    // the target is constant and the field settles to rest. (Touch sets par.tx/ty
    // from scroll instead; par stays at its last scrolled value with no motion.)
    if (!IS_COARSE) {
      if (ptr.inside) {
        const maxDrift = 18;
        par.tx = ((ptr.x - par.cx) / (w / 2 || 1)) * maxDrift;
        par.ty = ((ptr.y - par.cy) / (h / 2 || 1)) * maxDrift;
      } else {
        par.tx = 0;
        par.ty = 0;
      }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    let settling = false; // any node (or the hero fade) still meaningfully in motion?

    // Ease the hero baseline toward faded once the pointer is present/engaged
    // (desktop) or the section has been scrolled into active use (touch);
    // ease back toward full once it disengages. A spring, not a snap.
    const heroFadeTarget = ptr.inside || (IS_COARSE && active) ? 0.25 : 1;
    heroFadeRef.current += (heroFadeTarget - heroFadeRef.current) * 0.05;
    if (Math.abs(heroFadeTarget - heroFadeRef.current) > 0.01) settling = true;

    // ── physics: spring each node toward home + input-driven parallax offset ──
    const drag = dragRef.current;
    for (const n of nodes) {
      if (drag.node === n && drag.moved) {
        // Keep the star's position relative to the exact point grabbed
        // (offX/offY, captured on pointerdown) instead of snapping its center
        // to the pointer — a mouse pointer is precise enough that this barely
        // showed, but a fingertip grabbing off-center made touch drags look
        // like the star was teleporting rather than following the finger.
        n.x = ptr.x + drag.offX;
        n.y = ptr.y + drag.offY;
        n.vx = 0;
        n.vy = 0;
        settling = true;
        continue;
      }
      // Target = pinned drop position (if this star was dragged & left there)
      // or home + parallax drift (scaled by node depth). No time term either
      // way, so it settles to rest. The spring below gives the drop its wobble.
      const pin = pinnedRef.current.get(n.id);
      let tx = pin ? pin.x : n.hx + par.tx * n.depth;
      let ty = pin ? pin.y : n.hy + par.ty * n.depth;
      // pointer gravity (presence) — already correctly gated on ptr.inside
      if (ptr.inside && !IS_COARSE) {
        const dx = ptr.x - n.x;
        const dy = ptr.y - n.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const R = 170;
        if (d < R && d > 0.001) {
          const pull = (1 - d / R) * 14;
          tx += (dx / d) * pull;
          ty += (dy / d) * pull;
        }
      }
      n.vx += (tx - n.x) * 0.06;
      n.vy += (ty - n.y) * 0.06;
      n.vx *= 0.86;
      n.vy *= 0.86;
      n.x += n.vx;
      n.y += n.vy;
      if (Math.abs(n.vx) > 0.05 || Math.abs(n.vy) > 0.05 || Math.abs(tx - n.x) > 0.4 || Math.abs(ty - n.y) > 0.4) {
        settling = true;
      }
    }

    const nodeById = (id: string) => nodes.find((n) => n.id === id)!;

    // ── Deep Z-Dive entrance: scroll-driven forward camera flight into z = 0 ──
    const dive = diveRef.current;
    const dt = dive.lastNow ? Math.min(0.05, (now - dive.lastNow) / 1000) : 0.016;
    dive.lastNow = now;
    dive.prevU = dive.u;
    dive.u += (dive.targetU - dive.u) * Math.min(1, dt * 10);
    if (Math.abs(dive.targetU - dive.u) < 0.0008) {
      dive.u = dive.targetU;
    } else {
      settling = true;
    }
    const diveU = dive.u;
    const diving = diveU < 0.998;
    const diveVel = Math.min(1, Math.abs(diveU - dive.prevU) / Math.max(0.004, dt * 0.65));

    // One subtle ECG heartbeat when the constellation settles onto z = 0
    if (!dive.beatFired && diveU > 0.93) {
      dive.beatFired = true;
      dive.beatT = 0;
    }
    if (dive.beatT >= 0) {
      dive.beatT += dt * 1.45;
      if (dive.beatT > 1) dive.beatT = -1;
      else settling = true;
    }
    const beat = dive.beatT >= 0 ? ecg(dive.beatT) : 0;

    // ── once settled: the map leans subtly toward the pointer (desktop) ──
    const lean = leanRef.current;
    const leaning = !IS_COARSE && ptr.inside && !(drag.node && drag.moved);
    const lx = leaning ? Math.max(-1, Math.min(1, (ptr.x - w / 2) / (w / 2 || 1))) * TILT : 0;
    const ly = leaning ? -Math.max(-1, Math.min(1, (ptr.y - h / 2) / (h / 2 || 1))) * TILT : 0;
    lean.x += (lx - lean.x) * 0.08;
    lean.y += (ly - lean.y) * 0.08;
    if (Math.abs(lx - lean.x) > 2e-4 || Math.abs(ly - lean.y) > 2e-4) settling = true;
    else {
      lean.x = lx;
      lean.y = ly;
    }
    const yaw = lean.x, pitch = lean.y;
    const turned = Math.abs(yaw) + Math.abs(pitch) > 1e-5;
    const home = diving || turned ? nodes.map((n) => [n.x, n.y] as const) : null;

    // ── Deep Z-Dive atmospheric layers (vanishing glow, depth rings, passing tunnel stars) ──
    const cx = w / 2;
    const vh = window.innerHeight || h;
    const rectTop = diving ? (wrapRef.current?.getBoundingClientRect().top ?? 0) : 0;
    // On tall mobile canvases (h > vh), anchor the vanishing point to the visible
    // viewport slice so the dive stays centered on screen instead of below the fold.
    const cy = h > vh * 1.05
      ? Math.max(Math.min(h * 0.25, 220), Math.min(vh * 0.5 - rectTop, h - 180))
      : h / 2;
    const tunnelH = Math.min(h, vh);
    const pxOff = ptr.inside ? ((ptr.x - cx) / (w || 1)) * 16 : 0;
    const pyOff = ptr.inside ? ((ptr.y - cy) / (tunnelH || 1)) * 12 : 0;
    if (diving) {
      const travel = easeOutCubic(diveU) * 4.4 * DIVE_DEPTH;
      const diveEnergy = Math.sin(clamp01(diveU) * Math.PI);

      // Subtle vanishing-point glow in deep center during active dive
      if (diveEnergy > 0.02) {
        const vg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, tunnelH) * 0.48);
        vg.addColorStop(0, `rgba(205, 0, 0, ${(0.085 * diveEnergy).toFixed(3)})`);
        vg.addColorStop(0.45, `rgba(242, 239, 233, ${(0.022 * diveEnergy).toFixed(3)})`);
        vg.addColorStop(1, 'rgba(5, 5, 5, 0)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, w, h);
      }

      // Faint perspective depth rings receding past the lens
      for (const zPlane of DEPTH_PLANES) {
        const zRel = zPlane * DIVE_DEPTH - travel * 0.75;
        if (zRel <= 0.12 || zRel > 4.5) continue;
        const pRing = 1 / (0.38 + zRel * 0.65);
        const rx = w * 0.38 * pRing;
        const ry = tunnelH * 0.38 * pRing;
        const fadeNear = smoothstep((zRel - 0.12) / 0.55);
        const fadeFar = 1 - smoothstep((zRel - 2.6) / 1.9);
        const ra = 0.075 * fadeNear * fadeFar * (0.25 + 0.75 * diveEnergy);
        if (ra < 0.004) continue;
        ctx.strokeStyle = `rgba(242,239,233,${ra.toFixed(3)})`;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.ellipse(cx - pxOff * 0.2, cy - pyOff * 0.2, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Foreground & mid-space tunnel stars whipping past the camera
      const restFade = 1 - smoothstep((diveU - 0.84) / 0.16);
      if (restFade > 0.01) {
        for (const ts of TUNNEL_STARS) {
          const z = ts.z0 * DIVE_DEPTH - travel;
          if (z <= 0.08) continue;
          const persp = 1 / (0.25 + z * 0.85);
          const sx = cx + ts.nx * w * 0.55 * persp - pxOff * 0.35 * persp;
          const sy = cy + ts.ny * tunnelH * 0.55 * persp - pyOff * 0.35 * persp;
          if (sx < -60 || sx > w + 60 || sy < -60 || sy > h + 60) continue;

          const nearFade = smoothstep((z - 0.08) / 0.35);
          const farFade = 1 - smoothstep((z - 3.6) / 2.2);
          const a = ts.alpha * nearFade * farFade * restFade;
          if (a < 0.012) continue;

          const streakFactor = (0.04 + 0.22 * Math.max(diveVel, diveEnergy * 0.45)) * DIVE_DEPTH;
          const zPrev = z + streakFactor;
          const perspPrev = 1 / (0.25 + zPrev * 0.85);
          const tx = cx + ts.nx * w * 0.55 * perspPrev - pxOff * 0.35 * perspPrev;
          const ty = cy + ts.ny * tunnelH * 0.55 * perspPrev - pyOff * 0.35 * perspPrev;

          const col = ts.red ? '205,0,0' : '242,239,233';
          if (Math.hypot(sx - tx, sy - ty) > 1.5) {
            const sg = ctx.createLinearGradient(tx, ty, sx, sy);
            sg.addColorStop(0, `rgba(${col},0)`);
            sg.addColorStop(1, `rgba(${col},${(a * 0.85).toFixed(3)})`);
            ctx.strokeStyle = sg;
            ctx.lineWidth = Math.min(2.6, ts.size * (0.45 + 0.55 * persp));
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(sx, sy);
            ctx.stroke();
          }

          ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.min(3.2, ts.size * (0.35 + 0.55 * persp)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // ── Project nodes through Deep Z-Dive + pointer lean ──
    const diveFocusMap = new Map<string, number>();
    const divePerspMap = new Map<string, number>();
    const divePrevMap = new Map<string, [number, number]>();
    if (diving) {
      for (const n of nodes) {
        const hoverBoost = active && (n.id === active || neighbors?.has(n.id)) ? 1 : 0;
        const localU = clamp01((diveU - n.lockBias) / Math.max(0.15, 1 - n.lockBias));
        const f = Math.max(easeOutQuart(localU), hoverBoost);
        const z = n.zBase * DIVE_DEPTH * (1 - f);
        const persp = 1 / (1 + z * 0.95);
        const zPrev = z + (0.18 + 0.55 * diveVel) * (1 - f) * DIVE_DEPTH;
        const perspPrev = 1 / (1 + zPrev * 0.95);
        const dropY = (1 - persp) * 32;
        const prevDropY = (1 - perspPrev) * 32;
        const nx = n.x;
        const ny = n.y;
        n.x = cx + (nx - cx) * persp;
        n.y = cy + (ny - cy) * persp + dropY;
        diveFocusMap.set(n.id, f);
        divePerspMap.set(n.id, persp);
        divePrevMap.set(n.id, [cx + (nx - cx) * perspPrev, cy + (ny - cy) * perspPrev + prevDropY]);
      }
    }
    const focusOf = (n: RNode) => (diving ? diveFocusMap.get(n.id) ?? 1 : 1);
    const perspOf = (n: RNode) => (diving ? divePerspMap.get(n.id) ?? 1 : 1);

    // the lean: the flat map as a plane in perspective, skills a little nearer
    // than the heavy works (parallax); identity at rest
    if (turned) {
      const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const Fp = Math.max(w, h) * 2;
      for (const n of nodes) {
        if (drag.node === n && drag.moved) continue;
        const X = n.x - w / 2, Y = n.y - h / 2, Z = (n.depth - 0.8) * 300;
        const X1 = X * cyw + Z * syw, Z1 = -X * syw + Z * cyw;
        const Y1 = Y * cp - Z1 * sp, Z2 = Y * sp + Z1 * cp;
        const k = (Fp - Z) / (Fp - Z2);
        n.x = w / 2 + X1 * k;
        n.y = h / 2 + Y1 * k;
      }
    }
    for (const n of nodes) {
      n.drawX = n.x;
      n.drawY = n.y;
    }

    // ── edges ──
    for (let i = 0; i < GEDGES.length; i++) {
      const e = GEDGES[i];
      const a = nodeById(e.a);
      const b = nodeById(e.b);
      const pairFocus = Math.min(focusOf(a), focusOf(b));
      const drawP = diving ? smoothstep((pairFocus - 0.12) / 0.65) : 1;
      if (drawP <= 0.01) continue;
      const touchesActive = !!active && (e.a === active || e.b === active);
      let op = HERO_EDGES.has(i) ? 0.34 * heroFadeRef.current : 0.13;
      if (active) op = touchesActive ? 0.65 : 0.04;
      const depthAtten = 0.35 + 0.65 * Math.min(perspOf(a), perspOf(b));
      const beatBoost = HERO_EDGES.has(i) ? 0.32 * beat : 0.1 * beat;
      ctx.lineWidth = (touchesActive ? 1.5 : 1.3) * (0.55 + 0.45 * depthAtten);
      ctx.strokeStyle = hexA(e.color, Math.min(1, (op * depthAtten + beatBoost) * drawP));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + (b.x - a.x) * drawP, a.y + (b.y - a.y) * drawP);
      ctx.stroke();
    }

    // ── ECG pulses travelling along edges (spawned only from setActive) ──
    ctx.globalCompositeOperation = 'lighter';
    pulsesRef.current = pulsesRef.current.filter((p) => p.t <= 1);
    if (pulsesRef.current.length) settling = true;
    for (const p of pulsesRef.current) {
      p.t += 0.022;
      const e = GEDGES[p.edge];
      if (!e) continue;
      const a = nodeById(e.a);
      const b = nodeById(e.b);
      const px = a.x + (b.x - a.x) * p.t;
      const py = a.y + (b.y - a.y) * p.t;
      const fade = Math.sin(p.t * Math.PI); // bright in the middle
      const spr = glowSprite(e.color);
      const s = 26 * fade + 6;
      ctx.globalAlpha = 0.9 * fade;
      ctx.drawImage(spr, px - s / 2, py - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    const activeNode = active ? nodes.find((n) => n.id === active) : undefined;
    const activeCat = activeNode?.kind === 'skill' ? activeNode.category : null;
    // ── constellation figures: dashed strokes joining each category's skills ──
    ctx.setLineDash([2, 5]);
    ctx.lineWidth = 1;
    for (const f of figuresRef.current) {
      const pairFocus = Math.min(focusOf(f.a), focusOf(f.b));
      const drawP = diving ? smoothstep((pairFocus - 0.18) / 0.65) : 1;
      if (drawP <= 0.01) continue;
      const fo = (f.cat === activeCat || f.a.category === activeCat || f.b.category === activeCat ? 0.55 : 0.2) + 0.18 * beat;
      ctx.strokeStyle = hexA(CATEGORY_COLORS[f.cat], Math.min(1, fo * drawP));
      ctx.beginPath();
      ctx.moveTo(f.a.x, f.a.y);
      ctx.lineTo(f.a.x + (f.b.x - f.a.x) * drawP, f.a.y + (f.b.y - f.a.y) * drawP);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // ── node glows + radial Z-streaks during dive ──
    for (const n of nodes) {
      const isActive = n.id === active;
      const isNeighbor = neighbors?.has(n.id);
      const nf = focusOf(n);
      const np = perspOf(n);

      // Radial Z-streak while star is diving forward
      if (diving && nf < 0.96) {
        const prevPt = divePrevMap.get(n.id);
        if (prevPt && Math.hypot(n.x - prevPt[0], n.y - prevPt[1]) > 1.8) {
          const streakA = 0.42 * (1 - nf) * (0.35 + 0.65 * np);
          const sg = ctx.createLinearGradient(prevPt[0], prevPt[1], n.x, n.y);
          sg.addColorStop(0, 'rgba(242,239,233,0)');
          sg.addColorStop(1, hexA(n.kind === 'project' ? n.color : OFF_WHITE, streakA));
          ctx.strokeStyle = sg;
          ctx.lineWidth = Math.max(0.8, (n.kind === 'project' ? 1.8 : 1.0) * np);
          ctx.beginPath();
          ctx.moveTo(prevPt[0], prevPt[1]);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
        }
      }

      let intensity = 1;
      if (active && !isActive && !isNeighbor) intensity = n.accent ? 0.55 : 0.28;
      const hover = isActive ? 1.7 : isNeighbor ? 1.25 : n.accent ? 1.15 : 1;
      const spr = glowSprite(n.color);
      const base =
        n.kind === 'project'
          ? n.project?.background
            ? 8 + n.weight * 8
            : 12 + n.weight * 12
          : 9;
      const depthScaleR = 0.32 + 0.68 * np;
      const dofSoft = diving ? 1 + (1 - nf) * 1.1 : 1;
      const pulseBoost = n.accent ? 0.65 * beat : 0.2 * beat;
      const s = base * hover * depthScaleR * dofSoft * (1 + pulseBoost);
      ctx.globalAlpha = Math.min(1, (n.kind === 'project' ? 0.75 : 0.4) * intensity * (0.25 + 0.75 * nf) * (1 + 0.45 * pulseBoost));
      ctx.drawImage(spr, n.x - s / 2, n.y - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // ── node cores ──
    for (const n of nodes) {
      const isActive = n.id === active;
      const isNeighbor = neighbors?.has(n.id);
      const nf = focusOf(n);
      const np = perspOf(n);
      let intensity = 1;
      if (active && !isActive && !isNeighbor) intensity = n.accent ? 0.6 : 0.35;
      const rr = Math.max(0.9, n.r * (0.3 + 0.7 * np)) * (isActive ? 1.5 : n.accent ? 1.15 : 1);
      const coreA = 0.9 * intensity * (0.25 + 0.75 * nf);
      ctx.beginPath();
      ctx.arc(n.x, n.y, rr, 0, Math.PI * 2);
      ctx.fillStyle = n.kind === 'project' ? hexA(OFF_WHITE, coreA) : hexA(n.color, coreA);
      ctx.fill();
      if (n.kind === 'project') {
        ctx.beginPath();
        ctx.arc(n.x, n.y, rr + 1.5 * np, 0, Math.PI * 2);
        ctx.strokeStyle = hexA(n.color, 0.8 * intensity * (0.25 + 0.75 * nf));
        ctx.lineWidth = 1.2 * (0.5 + 0.5 * np);
        ctx.stroke();
      }
    }

    // ── labels ──
    // Every star is always named — no exceptions. Skills are the emphasized
    // layer now (brighter, uniform size — they're the site's real vocabulary
    // of craft); projects are quieter and a size smaller (specific instances
    // of that vocabulary, not the headline). Before drawing a label we try a
    // few candidate positions to dodge already-drawn ones; if every candidate
    // still collides we draw it anyway at the last candidate — a star is
    // never left silently blank.
    ctx.textBaseline = 'middle';
    const drawn: { x1: number; y1: number; x2: number; y2: number }[] = [];
    // Approximate line box height for collision tests, derived per label from
    // its own type size rather than fixed — projects and skills do not
    // share one size, and a box shorter than the glyphs lets neighbours
    // overlap. The extra 10px is breathing room: labels that merely miss each
    // other still read as crowded, so the box is deliberately taller than the
    // text it guards.
    const labelBoxH = (fs: number) => Math.round(fs * 1.15) + 10;
    // Star cores count as occupied space too — a label must dodge other
    // nodes' dots, not just other labels (own-node candidates already sit
    // clear of the own core by construction).
    for (const n of nodes) {
      drawn.push({ x1: n.x - n.r - 5, y1: n.y - n.r - 5, x2: n.x + n.r + 5, y2: n.y + n.r + 5 });
    }
    // Touch screens: every name stays on, but at a smaller fixed size that
    // never changes with the active highlight. Size-by-state would make labels
    // re-place themselves on every scroll step, so the names would jump around.
    const narrowView = IS_COARSE;
    labelBoxesRef.current.clear(); // rebuilt below from what's actually drawn this frame
    for (const n of nodes) {
      const isActive = n.id === active;
      const isNeighbor = neighbors?.has(n.id);
      let alpha: number;
      let useCategoryColor = false;
      let fs: number;
      const fontWeight = n.kind === 'skill' ? 500 : 400;

      if (n.kind === 'project') {
        // Projects are the product — flagships read first, background works
        // stay legible but clearly recede.
        const bg = !!n.project?.background;
        fs = narrowView
          ? n.accent ? 13 : bg ? 11 : 12
          : labelSize(isActive ? 17 : isNeighbor ? 15 : n.accent ? 16 : bg ? 12 : 14, PROJECT_LABEL_MIN);
        if (active) {
          alpha = isActive ? 1 : isNeighbor ? 0.95 : n.accent ? 0.55 : narrowView ? 0.45 : 0.32;
        } else {
          // Hero labels recede toward the regular baseline as heroFadeRef fades,
          // so the whole "first highlight" (edges + label brightness) recedes
          // together rather than just the connecting lines dimming alone.
          alpha = n.accent ? 0.85 + 0.15 * heroFadeRef.current : bg ? 0.45 : 0.92;
        }
      } else {
        // Skills tier below projects: accent skills (the signals a producer
        // scans for) hold a bright baseline; the rest are smaller and quieter
        // until hover pulls their cluster forward.
        fs = narrowView
          ? 11
          : isActive || isNeighbor || n.accent ? labelSize(isActive ? 16 : isNeighbor ? 15 : 14.5, SKILL_LABEL_MIN) : 13;
        if (active) {
          alpha = isActive ? 1 : isNeighbor ? 0.95 : n.accent ? 0.55 : narrowView ? 0.4 : 0.2;
          useCategoryColor = isActive || !!isNeighbor;
        } else {
          alpha = 1;
          useCategoryColor = false; // gray at rest, by importance
        }
      }
      if (alpha <= 0.02) continue;
      const reveal = diving ? smoothstep((focusOf(n) - 0.56) / 0.38) : 1;
      if (reveal <= 0.01) continue;
      ctx.font = `${fontWeight} ${fs}px 'Geist Pixel', monospace`;
      const label = n.kind === 'project' ? n.label.toUpperCase() : n.label;
      const tw = ctx.measureText(label).width;

      const lh = labelBoxH(fs);
      // Candidate placements, nearest first: right, left, below, above, the
      // four diagonals, then rows stacked progressively further out above and
      // below. Rows go out far enough that a clear slot effectively always
      // exists — a name covering another name is the one thing this graph
      // must never do, and it is worth pushing a label well away from its
      // star to avoid. The line that connects them stays drawn either way, so
      // a displaced label is still unambiguous.
      const rx = n.r + 10;
      const vy = n.r + 14;
      const candidates: { lx: number; ty: number; flip: boolean }[] = [
        { lx: n.x + rx, ty: n.y, flip: false },
        { lx: n.x - rx - tw, ty: n.y, flip: true },
        { lx: n.x - tw / 2, ty: n.y + vy, flip: false },
        { lx: n.x - tw / 2, ty: n.y - vy, flip: false },
        { lx: n.x + rx, ty: n.y + vy, flip: false },
        { lx: n.x - rx - tw, ty: n.y + vy, flip: true },
        { lx: n.x + rx, ty: n.y - vy, flip: false },
        { lx: n.x - rx - tw, ty: n.y - vy, flip: true },
      ];
      for (let row = 1; row <= 6; row++) {
        const dy = vy + lh * row;
        candidates.push(
          { lx: n.x - tw / 2, ty: n.y + dy, flip: false },
          { lx: n.x - tw / 2, ty: n.y - dy, flip: false },
          // Offset copies of each row: two labels forced onto the same row
          // from neighbouring stars would otherwise both centre and collide.
          { lx: n.x + rx, ty: n.y + dy, flip: false },
          { lx: n.x - rx - tw, ty: n.y - dy, flip: true },
        );
      }
      // Every candidate is nudged back inside the canvas before it is tested,
      // and the nudged position is the one that gets drawn. Testing the raw
      // position and shifting afterwards would let a candidate pass the
      // collision check and then be moved on top of a neighbour, and would
      // reject every sideways placement for labels wider than about half
      // the canvas. Clamping first means the row search sees
      // real geometry and keeps looking until it finds a clear row.
      const clampX = (x: number) => Math.max(6, Math.min(x, w - 6 - tw));
      let chosen = { ...candidates[0], lx: clampX(candidates[0].lx) };
      let bestOverlap = Infinity;
      for (const c of candidates) {
        const cx = clampX(c.lx);
        const box = { x1: cx - 2, y1: c.ty - lh / 2, x2: cx + tw + 2, y2: c.ty + lh / 2 };
        // Total overlapped area rather than a yes/no, so that when every
        // placement is blocked — two long labels on one crowded hub at phone
        // width — the least-bad one wins instead of whichever happened to be
        // last in the list. Zero means clear, and the first clear candidate
        // still wins outright, preserving the right/left/below/above order.
        let overlap = 0;
        for (const d of drawn) {
          const ox = Math.min(box.x2, d.x2) - Math.max(box.x1, d.x1);
          const oy = Math.min(box.y2, d.y2) - Math.max(box.y1, d.y1);
          if (ox > 0 && oy > 0) overlap += ox * oy;
        }
        if (overlap < bestOverlap) {
          bestOverlap = overlap;
          chosen = { ...c, lx: cx };
        }
        if (overlap === 0) break; // good candidate found, stop here
      }
      const { ty, flip, lx } = chosen;
      const box = { x1: lx - 2, y1: ty - lh / 2, x2: lx + tw + 2, y2: ty + lh / 2 };
      drawn.push(box);
      labelBoxesRef.current.set(n.id, box);
      const tx = flip ? lx + tw : lx;
      let color: string;
      if (n.kind === 'project') color = hexA(OFF_WHITE, alpha);
      else if (useCategoryColor) color = hexA(n.color, alpha);
      else color = hexA(n.accent ? SKILL_GRAY_ACCENT : SKILL_GRAY, alpha);
      const font = ctx.font;
      revealDraw(ctx, dpr, box, reveal, (c) => {
        c.font = font;
        c.textBaseline = 'middle';
        c.textAlign = flip ? 'right' : 'left';
        // Darkened backdrop under the name so background stars don't compete
        // with the text — a plain solid pad rather than a soft gradient, kept
        // cheap since it's redrawn every animating frame.
        c.fillStyle = hexA('#050505', Math.min(0.72, alpha + 0.15)); // Void — canvas needs a literal, not var()
        c.fillRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
        c.fillStyle = color;
        if (isActive) {
          c.shadowColor = n.color;
          c.shadowBlur = 8;
        }
        c.fillText(label, tx, ty);
        c.shadowBlur = 0;
        c.textAlign = 'left';
      });
    }
    ctx.textAlign = 'left';

    // Constellation names: spaced caps just outside each figure's arc. Placed
    // after the node labels and stepped further outward until clear of every
    // star and label, so a name never sits between its own stars and labels.
    ctx.font = `400 12px 'Geist Pixel', monospace`;
    ctx.textAlign = 'center';
    for (const cat of CATEGORIES) {
      const members = nodes.filter((n) => n.kind === 'skill' && n.category === cat);
      if (!members.length) continue;
      // Centroid of the arc, pushed outward from the canvas centre so the
      // name sits on the outer side of its own figure, away from projects.
      const gx = members.reduce((acc, n) => acc + n.x, 0) / members.length;
      const gy = members.reduce((acc, n) => acc + n.y, 0) / members.length;
      // Measured past the outermost star of the arc along that direction, so
      // the name never lands between its own stars on a tall phone canvas.
      const dl = Math.hypot(gx - w / 2, gy - h / 2) || 1;
      const ux = (gx - w / 2) / dl;
      const uy = (gy - h / 2) / dl;
      const reach = Math.max(...members.map((n) => (n.x - gx) * ux + (n.y - gy) * uy));
      const push = Math.max(0, reach) + 44;
      const mx = gx + ux * push;
      const my = Math.max(16, Math.min(gy + uy * push, h - 16));
      const name = CATEGORY_LABEL[cat].toUpperCase().split('').join(' ');
      const tw = ctx.measureText(name).width;
      let best = { x: mx, y: my, o: Infinity };
      for (const step of [0, 26, 52, 78, 104, 130]) {
        const x = Math.max(tw / 2 + 6, Math.min(mx + ux * step, w - tw / 2 - 6));
        const y = Math.max(12, Math.min(my + uy * step, h - 12));
        let o = 0;
        for (const d of drawn) {
          const ix = Math.min(x + tw / 2, d.x2) - Math.max(x - tw / 2, d.x1);
          const iy = Math.min(y + 9, d.y2) - Math.max(y - 9, d.y1);
          if (ix > 0 && iy > 0) o += ix * iy;
        }
        if (o < best.o) best = { x, y, o };
        if (o === 0) break;
      }
      const nameT = diving ? smoothstep((diveU - 0.68) / 0.28) : 1;
      const nameColor = hexA(CATEGORY_COLORS[cat], cat === activeCat ? 0.95 : 0.5);
      const nameFont = ctx.font;
      revealDraw(ctx, dpr, { x1: best.x - tw / 2 - 2, y1: best.y - 10, x2: best.x + tw / 2 + 2, y2: best.y + 10 }, nameT, (c) => {
        c.font = nameFont;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = nameColor;
        c.fillText(name, best.x, best.y);
      });
      drawn.push({ x1: best.x - tw / 2 - 4, y1: best.y - 12, x2: best.x + tw / 2 + 4, y2: best.y + 12 });
    }


    // ── Playhead: while the sequencer runs, a thin ECG-red line sweeps the map
    // left→right (x = time in the bar). Reading the synth clock, not a local
    // timer — it exists only because the user pressed play.
    const playhead = synth.getPlayhead();
    if (playhead >= 0) {
      const px = 6 + playhead * (w - 12);
      const grad = ctx.createLinearGradient(px - 10, 0, px + 2, 0);
      grad.addColorStop(0, 'rgba(205,0,0,0)');
      grad.addColorStop(1, 'rgba(205,0,0,0.5)');
      ctx.fillStyle = grad;
      ctx.fillRect(px - 10, 0, 10, h);
      ctx.strokeStyle = 'rgba(205,0,0,0.7)'; // sinaida-red — canvas needs a literal, not var()
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
      settling = true; // keep animating while it plays
    }

    // ── Shine: one-second full-graph bloom on each drop. Eases back to 0.
    if (shineRef.current > 0.004) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = hexA(OFF_WHITE, shineRef.current * 0.12);
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      shineRef.current *= 0.92;
      settling = true;
    } else {
      shineRef.current = 0;
    }

    if (home) nodes.forEach((n, i) => { n.x = home[i][0]; n.y = home[i][1]; });

    // ── Self-terminating loop: keep scheduling only while there was recent input
    // or motion is still settling. Once at rest, draw this final static frame and
    // stop — nothing animates without a user action, and the loop isn't perpetual.
    const recentInput = now - lastInputRef.current < 150;
    if (runningRef.current && (settling || recentInput)) {
      rafRef.current = requestAnimationFrame(frame);
    } else {
      runningRef.current = false;
      rafRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = useCallback(() => {
    if (runningRef.current || !mountedRef.current) return;
    runningRef.current = true;
    rafRef.current = requestAnimationFrame(frame);
  }, [frame]);

  const stop = useCallback(() => {
    runningRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  // ── synth: set up once for the component's lifetime. Kept in its own
  // effect (empty deps) so unrelated re-renders (e.g. layout's identity
  // changing after setMobileHeight) never tear down and dispose() the
  // AudioContext mid-interaction — that was silencing audio after a drag.
  useEffect(() => {
    // Feed the synth the live star layout every step: projects become voices
    // (x = which 16th they fire on, y = pitch), skills' mean height bends the
    // filter. Reads current positions, so dragging a star re-writes the music.
    synth.setVoiceSource(() => {
      const { w, h } = sizeRef.current;
      const voices = [];
      let skillSum = 0;
      let skillN = 0;
      for (const n of nodesRef.current) {
        const x01 = w ? n.x / w : 0.5;
        const y01 = h ? n.y / h : 0.5;
        if (n.kind === 'project') {
          voices.push({
            id: n.id,
            kind: (n.project?.kind ?? 'conceptual') as VoiceKind,
            x01: Math.min(0.999, Math.max(0, x01)),
            y01: Math.min(1, Math.max(0, y01)),
            weight: n.weight,
            hero: n.accent,
          });
        } else {
          skillSum += y01;
          skillN++;
        }
      }
      return { voices, skillTone: skillN ? skillSum / skillN : 0.5 };
    });
    const unsubUnlock = synth.onUnlock(() => {
      setSynthReady(true);
      setShowUnlockCard(true);
    });
    return () => {
      unsubUnlock();
      synth.dispose();
    };
  }, []);

  // ── mount ──
  useEffect(() => {
    mountedRef.current = true;
    layout();

    // Draw one static frame immediately so the graph is visible at rest without
    // any input (the frame itself schedules nothing further if there's no motion).
    lastInputRef.current = performance.now();
    start();

    let resizeTimer: ReturnType<typeof setTimeout>;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        layout();
        lastInputRef.current = performance.now();
        start();
      }, 150);
    };
    window.addEventListener('resize', onResize);
    // The wrap's width can change without any window resize (flex column →
    // row after styles settle, scrollbar appearing, parent layout shifts) —
    // this was leaving the canvas sized for a stale width, drawing the graph
    // far off its visible column. Observe the element itself, not the window.
    const ro = new ResizeObserver(onResize);
    if (wrapRef.current) ro.observe(wrapRef.current);

    // Touch/mobile: scroll within the section drives parallax (never a timer).
    const onScroll = () => {
      if (IS_COARSE) updateScrollParallax();
    };
    if (IS_COARSE) window.addEventListener('scroll', onScroll, { passive: true });

    // pause off-screen / when tab hidden. IntersectionObserver only *enables*
    // rendering; it does not itself cause motion — a static frame is drawn, then
    // the loop settles and stops until real input arrives.
    const io = new IntersectionObserver(
      ([entry]) => {
        onScreenRef.current = entry.isIntersecting;
        if (entry.isIntersecting && document.visibilityState === 'visible') {
          lastInputRef.current = performance.now();
          start();
        } else stop();
        setPanelVisible(entry.isIntersecting && entry.intersectionRatio > 0.15);
      },
      { threshold: [0, 0.05, 0.15, 0.3] },
    );
    if (wrapRef.current) io.observe(wrapRef.current);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (wrapRef.current) {
          const r = wrapRef.current.getBoundingClientRect();
          if (r.top < window.innerHeight && r.bottom > 0) {
            lastInputRef.current = performance.now();
            start();
          }
        }
      } else stop();
    };
    document.addEventListener('visibilitychange', onVis);

    // Deep Z-Dive scroll progress: natural viewport entrance with zero scroll-lock
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const updateDiveScroll = () => {
      if (reducedMotion) {
        diveRef.current.u = 1;
        diveRef.current.targetU = 1;
        return;
      }
      const wrap = wrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      const startY = vh * 0.98;
      const endY = vh * 0.22;
      const nextU = clamp01((startY - rect.top) / Math.max(200, startY - endY));
      if (nextU < 0.25) diveRef.current.beatFired = false;
      if (Math.abs(nextU - diveRef.current.targetU) > 0.001) {
        diveRef.current.targetU = nextU;
        if (onScreenRef.current) {
          lastInputRef.current = performance.now();
          start();
        }
      }
    };
    updateDiveScroll();
    // Seed initial u cleanly when landing directly on #work (e.g. from nav link)
    diveRef.current.u = diveRef.current.targetU;
    window.addEventListener('scroll', updateDiveScroll, { passive: true });
    window.addEventListener('resize', updateDiveScroll, { passive: true });

    // cross-highlight from lists
    const unsub = constellationBus.subscribe((id) => {
      setActive(id, { fromList: true });
      const node = id ? nodesRef.current.find((n) => n.id === id) : null;
      if (node) {
        showTooltip(node);
      } else if (!pointerRef.current.inside) {
        setTooltip(null);
      }
    });

    return () => {
      mountedRef.current = false;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', updateDiveScroll);
      window.removeEventListener('resize', updateDiveScroll);
      ro.disconnect();
      if (IS_COARSE) window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVis);
      io.disconnect();
      unsub();
      stop();
    };
  }, [layout, start, stop, setActive, updateScrollParallax, showTooltip]);

  // ── pointer handlers ──
  const toLocal = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    // Prime the shared AudioContext here, synchronously, on every pointerdown —
    // not just when a star is grabbed. iOS Safari only unlocks Web Audio
    // output when resume() is reached inside a touchstart/mousedown/click
    // handler; reaching it later via pointermove (the drag drone) does not
    // count and left the context stuck suspended on real phones.
    synth.primeFromGesture();
    const { x, y } = toLocal(e);
    pointerRef.current = { x, y, inside: true };
    lastInputRef.current = performance.now();
    const node = hitTest(x, y, e.pointerType !== 'mouse');
    dragRef.current = {
      node,
      moved: false,
      downX: x,
      downY: y,
      downTime: performance.now(),
      offX: node ? node.x - x : 0,
      offY: node ? node.y - y : 0,
    };
    if (node) {
      setActive(node.id);
      try {
        canvasRef.current?.setPointerCapture(e.pointerId);
      } catch {
        /* pointer may not be capturable (e.g. synthetic events) */
      }
    }
    start();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = toLocal(e);
    pointerRef.current = { x, y, inside: true };
    lastInputRef.current = performance.now();
    const drag = dragRef.current;
    if (drag.node) {
      // Touch needs a slightly larger move threshold than a mouse — a
      // stationary fingertip jitters more than a mouse pointer, which was
      // enough on its own to cross a 4px threshold and misfire as a drag.
      const moveThreshold = e.pointerType === 'mouse' ? 4 : 9;
      if (!drag.moved && Math.hypot(x - drag.downX, y - drag.downY) > moveThreshold) {
        drag.moved = true;
        // Easter egg teaser: dragging a star plays a soft drone. Started here
        // (inside an active pointer gesture) so autoplay policy is satisfied.
        synth.startDrone(e.clientX / (window.innerWidth || 1), e.clientY / (window.innerHeight || 1));
      }
      if (drag.moved) {
        const stretch = Math.min(1, Math.hypot(x - drag.node.hx, y - drag.node.hy) / 220);
        synth.updateDrone(e.clientX / (window.innerWidth || 1), e.clientY / (window.innerHeight || 1), stretch);
      }
    }
    // hover highlight + tooltip (desktop)
    if (e.pointerType === 'mouse' && !drag.moved) {
      const node = hitTest(x, y);
      setActive(node ? node.id : null);
      if (node) showTooltip(node);
      else setTooltip(null);
      onPointerPosition?.(e.clientX, e.clientY);
    }
    const overStar = !!hitTest(x, y);
    canvasRef.current!.style.cursor = overStar ? 'pointer' : 'grab';
    // the custom cursor's egg halo (index.css): a star is the synth's door
    canvasRef.current!.toggleAttribute('data-egg-hot', overStar);
    start(); // pointer moved → resume the loop (settles & stops when input ceases)
  };

  // A node's centre in client css px (the canvas lays nodes out in css px).
  const nodeClientPoint = (node: RNode) => {
    const r = canvasRef.current?.getBoundingClientRect();
    return r ? { x: r.left + (node.drawX ?? node.x), y: r.top + (node.drawY ?? node.y) } : undefined;
  };

  // Back out of a case flies into the node again: tell the dive where it is.
  useEffect(
    () =>
      diveBus.setNodeLocator((id) => {
        const n = nodesRef.current.find((m) => m.id === id);
        const r = canvasRef.current?.getBoundingClientRect();
        return n && r ? { x: r.left + (n.drawX ?? n.x), y: r.top + (n.drawY ?? n.y) } : null;
      }),
    [],
  );

  // Every work opens with a dive; its detail card rises out of the
  // dialect effect mid-flight, and the card's own links lead on to the case. No dive (lite, no host) opens
  // the card plainly.
  const navigate = (node: RNode) => {
    const p = node.project;
    if (!p) return;
    const dived = diveBus.dive({ land: () => constellationBus.focusWork(node.id, true), landAt: DIVE_LAND_AT, dialect: p.dialect, image: p.image, origin: nodeClientPoint(node), anchor: `node:${p.id}` });
    if (!dived) constellationBus.focusWork(node.id);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const wasTap = !drag.moved && performance.now() - drag.downTime < 500;
    const node = drag.node;
    try {
      canvasRef.current?.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    if (drag.moved && node) {
      // Release the dragged star: it STAYS where dropped (pinned) instead of
      // springing home — the spring still pulls toward the pin, keeping the
      // wobble. End the drone with its ECG beep, flash the whole graph, fire
      // pulses down the star's edges, and unlock the instrument the first time.
      synth.endDrone();
      pinnedRef.current.set(node.id, { x: node.x, y: node.y });
      if (DEV_LAYOUT) {
        const { w, h } = sizeRef.current;
        const next = {
          ...readDevPins(),
          [node.id]: { fx: +(node.x / w).toFixed(4), fy: +(node.y / h).toFixed(4), kind: node.kind },
        };
        writeDevPins(next);
      }
      shineRef.current = 1;
      GEDGES.forEach((ge, i) => {
        if (ge.a === node.id || ge.b === node.id) pulsesRef.current.push({ edge: i, t: 0 });
      });
      synth.markUnlocked();
    }
    if (wasTap) {
      if (node && e.pointerType === 'mouse') {
        navigate(node);
      } else if (node) {
        // touch: every name is already on the map, so one tap on a work
        // opens it; a skill tap just lights up its cluster.
        if (node.project) {
          navigate(node);
        } else {
          setActive(node.id);
          showTooltip(node);
        }
      } else {
        // tapped empty space → dismiss
        setActive(null);
        setTooltip(null);
      }
    }
    // release drag → spring back handled by physics (home)
    dragRef.current = { node: null, moved: false, downX: 0, downY: 0, downTime: 0, offX: 0, offY: 0 };
    lastInputRef.current = performance.now();
    start();
  };

  // Touch drags can be cancelled by the browser (e.g. an OS gesture steals the
  // pointer) — kill the drone and drop the drag without treating it as a tap.
  const onPointerCancel = () => {
    if (dragRef.current.moved && dragRef.current.node) synth.endDrone();
    dragRef.current = { node: null, moved: false, downX: 0, downY: 0, downTime: 0, offX: 0, offY: 0 };
    lastInputRef.current = performance.now();
    start();
  };

  // Panel ■ reset: unpin every star so the whole field springs back to its
  // home layout (keeps the wobble on the way). Sound keeps playing if it was.
  const resetStars = useCallback(() => {
    pinnedRef.current.clear();
    if (DEV_LAYOUT) {
      writeDevPins({});
    }
    shineRef.current = Math.max(shineRef.current, 0.6);
    lastInputRef.current = performance.now();
    start();
  }, [start]);

  const closeSynth = useCallback(() => {
    resetStars();
    synth.reset();
    setSynthReady(false);
    setShowUnlockCard(false);
  }, [resetStars]);

  const onPointerLeave = () => {
    pointerRef.current.inside = false;
    lastInputRef.current = performance.now();
    if (!dragRef.current.node) {
      setActive(null);
      setTooltip(null);
    }
    start(); // resume so the field springs back home, then settles & stops
  };

  // iOS Safari does not reliably honor preventDefault() called from a
  // synthetic PointerEvent handler to suppress native touch scrolling — it
  // only respects it on the raw TouchEvent. touch-action stays pan-y so the
  // canvas scrolls by default; this native, non-passive touchstart is the
  // only thing that actually claims the gesture when a star is grabbed,
  // which is what keeps a real drag (and its drone) from being cut short by
  // the page scrolling out from under it.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onTouchStart = (e: TouchEvent) => {
      const rect = canvas.getBoundingClientRect();
      const t = e.touches[0];
      const x = t.clientX - rect.left;
      const y = t.clientY - rect.top;
      if (hitTest(x, y, true)) e.preventDefault();
    };
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => canvas.removeEventListener('touchstart', onTouchStart);
  }, [hitTest]);

  return (
    <div ref={wrapRef} className="relative w-full" style={{ height: mobileHeight ? `${mobileHeight}px` : 'clamp(600px, calc(100vh - 88px), 1300px)' }}>
      <canvas
        ref={canvasRef}
        className="absolute inset-0"
        // pan-y (not none): lets touch keep scrolling the page vertically.
        // touch-action is resolved once at the start of each touch gesture,
        // so this can't be toggled per-drag — a star grab still works via
        // the pointer-capture + move-threshold logic below, it just no
        // longer eats page scroll for touches that land elsewhere.
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
      />
      {/* No floating tagline box sits beside the hovered star:
          GraphHoverCard (rendered by Constellation) carries the
          tagline along with the preview, the name and the wired-to skills,
          docked in the corner opposite the star. A box pinned next to the
          star could only ever land on top of the labels around it, which is
          the one thing this graph must not do. `tooltip` is still tracked —
          the hit test and touch preview flow both read it. */}

      {synthReady && (
        <SynthPanel
          onReset={resetStars}
          onClose={closeSynth}
          showUnlockCard={showUnlockCard}
          onDismissCard={() => setShowUnlockCard(false)}
          visible={panelVisible}
        />
      )}
    </div>
  );
}
