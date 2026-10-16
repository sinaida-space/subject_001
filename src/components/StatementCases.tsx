import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import DitherReveal from '@/components/DitherReveal';
import { DitherHeading, H2_CLASS } from '@/components/PageParts';
import type { Project } from '@/data/projects';

// The Statement's cases, with her portrait among them. The portrait is not
// drawn at first: its square stays dark until a mouse rests on it, and then a
// lens opens and grows, and inside it her face appears in characters. Mouse
// only; on touch the square is left out.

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
const LENS_MIN = 0.12; // lens radius at first touch, share of the square
const LENS_MAX = 0.95; // and once it has grown
const GROW_TAU = 0.55; // seconds

function bayer(x: number, y: number) {
  const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  return (m[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

function AsciiPortrait() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current, canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let cols = 0, rows = 0, size = 0;
    let lum: Float32Array | null = null;
    let raf = 0, last = 0;
    let lens = 0, target = 0;
    const ptr = { x: 0.5, y: 0.5 };

    const img = new Image();
    img.src = PHOTO;

    const sample = () => {
      size = wrap.clientWidth;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.floor(size / CELL);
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
      ctx.clearRect(0, 0, size, size);
      if (!lum || lens < 0.005) return;
      const r = lens * size;
      ctx.font = `${CELL + 2}px 'Geist Pixel', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f2efe9';
      const px = ptr.x * size, py = ptr.y * size;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const cx = (x + 0.5) * CELL, cy = (y + 0.5) * CELL;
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
      ptr.x = (e.clientX - r.left) / r.width;
      ptr.y = (e.clientY - r.top) / r.height;
      if (target === 0) lens = LENS_MIN;
      target = LENS_MAX;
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
  }, []);

  return (
    <div ref={wrapRef} className="relative aspect-square cursor-crosshair" data-room-tile>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      <span className="sr-only">Portrait of Sinaida Krivchenko in characters, revealed under the mouse</span>
    </div>
  );
}

export default function StatementCases({ projects, portrait }: { projects: Project[]; portrait: boolean }) {
  // the portrait stands between the first case and the others
  const cells: (Project | 'portrait')[] = portrait ? [projects[0], 'portrait', ...projects.slice(1)] : projects;
  return (
    <section className="mt-28 mb-16" data-room-cases>
      <DitherHeading className={`${H2_CLASS} mb-10`}>Selected cases</DitherHeading>
      <ul className={`grid grid-cols-1 gap-x-6 gap-y-10 ${portrait ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {cells.map((cell) =>
          cell === 'portrait' ? (
            <li key="portrait">
              <AsciiPortrait />
            </li>
          ) : (
            <li key={cell.id}>
              <Link to={`/work/${cell.id}`} className="group block">
                <div data-room-tile>
                  {cell.image && <DitherReveal src={cell.image} alt={`${cell.title}, project still`} aspect={1} touch={false} />}
                </div>
                <h3 className="mt-4 font-display text-[clamp(20px,1.6vw,28px)] uppercase text-foreground transition-colors group-hover:text-accent">
                  {cell.title}
                </h3>
                <p className="mt-1 font-mono text-[16px] text-foreground/60">
                  {KIND_LABEL[cell.kind]} · {cell.short ?? cell.tagline}
                </p>
              </Link>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
