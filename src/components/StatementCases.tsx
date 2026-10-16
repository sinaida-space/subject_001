import { useEffect, useRef, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import DitherReveal from '@/components/DitherReveal';
import { DitherHeading, H2_CLASS } from '@/components/PageParts';
import type { Project } from '@/data/projects';

// The Statement's cases, with her portrait hidden among them. Nothing shows it
// at first: when the mouse rests anywhere in the block outside a case, a lens
// opens and grows, and inside it her face appears in characters, over the
// cases if it grows that far. On a case the lens closes and the case's own
// colour takes over. Mouse only; on touch there is no portrait. On the
// heading's line, the two ways on: work together, or the CV.

const KIND_LABEL: Record<string, string> = {
  stage: 'Stage',
  installation: 'Installation',
  conceptual: 'Conceptual',
  game: 'Interactive web',
  tool: 'Tools',
  tutorial: 'Tutorials',
};

// the face, cropped from the square stage photo (source px)
const PHOTO = '/sinaida-photo-600.jpg';
const CROP = { x: 110, y: 18, size: 320 };
const RAMP = ' .,:;-=+*%#@';
const CELL = 8; // css px per character
const LENS_MIN = 0.06; // lens radius at first touch, share of the block's height
const LENS_MAX = 0.55; // and once it has grown
const GROW_TAU = 0.55; // seconds

function bayer(x: number, y: number) {
  const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  return (m[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

function AsciiPortrait({ host }: { host: RefObject<HTMLElement> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = host.current, canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let cols = 0, rows = 0, w = 0, h = 0, side = 0, ox = 0, oy = 0;
    let lum: Float32Array | null = null;
    let raf = 0, last = 0;
    let lens = 0, target = 0;
    const ptr = { x: 0.5, y: 0.5 };

    const img = new Image();
    img.src = PHOTO;

    const sample = () => {
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // the face, a square as tall as the block, in its middle
      side = h;
      ox = (w - side) / 2;
      oy = 0;
      cols = Math.floor(side / CELL);
      rows = cols;
      if (!img.complete || !img.naturalWidth) return;
      const tmp = document.createElement('canvas');
      tmp.width = cols;
      tmp.height = rows;
      const t = tmp.getContext('2d');
      if (!t) return;
      t.drawImage(img, CROP.x, CROP.y, CROP.size, CROP.size, 0, 0, cols, rows);
      const d = t.getImageData(0, 0, cols, rows).data;
      lum = new Float32Array(cols * rows);
      for (let i = 0; i < cols * rows; i++) {
        const l = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
        // lift the face out of the dark stage: black stays empty, skin and light spread wide
        lum[i] = Math.pow(Math.min(1, Math.max(0, (l - 0.06) / 0.62)), 0.75);
      }
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      if (!lum || lens < 0.005) return;
      const r = lens * h;
      const px = ptr.x, py = ptr.y;
      // the lens is dark inside, so the face reads over a case too
      ctx.fillStyle = 'rgba(10, 10, 10, 0.92)';
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `${CELL + 2}px 'Geist Pixel', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f2efe9';
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const cx = ox + (x + 0.5) * CELL, cy = oy + (y + 0.5) * CELL;
          const dist = Math.hypot(cx - px, cy - py) / r;
          if (dist > 1) continue;
          // the lens edge is a band of whole characters thinning out, never a blur
          if (dist > 0.75 && (1 - dist) / 0.25 < bayer(x, y)) continue;
          const l = lum[y * cols + x];
          const k = Math.min(RAMP.length - 1, Math.floor(l * RAMP.length));
          if (k === 0) continue;
          ctx.globalAlpha = 0.35 + 0.65 * l;
          ctx.fillText(RAMP[k], cx, cy);
        }
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      lens += (target - lens) * (1 - Math.exp(-dt / GROW_TAU));
      draw();
      // the loop runs only while the lens is still changing
      if (Math.abs(target - lens) > 0.002) raf = requestAnimationFrame(tick);
      else {
        lens = target;
        draw();
        raf = 0;
        last = 0;
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = wrap.getBoundingClientRect();
      ptr.x = e.clientX - r.left;
      ptr.y = e.clientY - r.top;
      // on a case the lens closes and the case shows its own colour
      const onCase = (e.target as Element | null)?.closest?.('[data-room-tile]');
      if (onCase) target = 0;
      else {
        if (target === 0 && lens < 0.01) lens = LENS_MIN;
        target = LENS_MAX;
      }
      if (!raf) draw();
      kick();
    };
    const leave = () => {
      target = 0;
      kick();
    };

    img.onload = () => {
      sample();
      draw();
    };
    sample();
    const ro = new ResizeObserver(() => {
      sample();
      draw();
    });
    ro.observe(wrap);
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      wrap.removeEventListener('pointermove', move);
      wrap.removeEventListener('pointerleave', leave);
    };
  }, [host]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-10 h-full w-full" aria-hidden="true" />;
}

export default function StatementCases({ projects, portrait }: { projects: Project[]; portrait: boolean }) {
  const hostRef = useRef<HTMLElement>(null);
  return (
    // as wide as three squares that fit the screen's height, so the heading,
    // the buttons and the cases share one edge on the left and one on the right
    <section ref={hostRef} className="relative mt-28 mb-16" style={{ maxWidth: 'calc((100vh - 380px) * 3 + 80px)' }} data-room-cases>
      {portrait && <AsciiPortrait host={hostRef} />}
      <div className="relative z-20 mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-6">
        <DitherHeading className={H2_CLASS}>Selected cases</DitherHeading>
        {/* the two ways on, on the heading's line */}
        <div className="flex flex-wrap gap-3">
          <Link
            to="/collaborate"
            className="border border-primary px-5 py-3 font-display text-[clamp(16px,1.3vw,22px)] uppercase text-primary-legible transition-colors hover:bg-primary hover:text-background"
          >
            Work with me →
          </Link>
          <a
            href="/files/sinaida-krivchenko-cv.pdf"
            download
            className="border border-foreground/40 px-5 py-3 font-display text-[clamp(16px,1.3vw,22px)] uppercase text-foreground transition-colors hover:border-foreground hover:bg-foreground hover:text-background"
          >
            Artist CV (PDF) ↓
          </a>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-3">
        {projects.map((p) => (
          <li key={p.id}>
            <Link to={`/work/${p.id}`} className="group block">
              <div data-room-tile>
                {p.image && <DitherReveal src={p.image} alt={`${p.title}, project still`} aspect={1} touch={false} />}
              </div>
              <h3 className="mt-4 font-display text-[clamp(20px,1.6vw,28px)] uppercase text-foreground transition-colors group-hover:text-accent">
                {p.title}
              </h3>
              <p className="mt-1 font-mono text-[16px] text-foreground/60">
                {KIND_LABEL[p.kind]} · {p.short ?? p.tagline}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
