import { useEffect, useRef, useState } from 'react';
import StatementScene from '@/components/StatementScene';
import { roomBus } from '@/lib/roomBus';

// The statement as a room in the star field: each paragraph hangs at its own
// depth and the scroll flies the camera from one to the next, while the 3D
// thread (StatementThread) carries the eye from knot to knot. Desktop and full mode only; elsewhere the same
// paragraphs fall back to a plain column. A pure function of scroll.

const DEPTH = 520; // px of camera travel between two paragraphs
const PERSPECTIVE = 900;
// where each paragraph hangs on the screen (share of width / height): the
// left column, so the world (StatementScene) owns the right
const SPOTS: [number, number][] = [
  [0.04, 0.3],
  [0.06, 0.26],
  [0.03, 0.32],
  [0.05, 0.28],
  [0.04, 0.3],
];
// one empty beat before the first paragraph: the word becomes the world first
const LEAD = 1;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));


export default function StatementRoom({
  blocks,
  bodyClass,
  onStops,
}: {
  blocks: string[];
  bodyClass: string;
  /** page progress (0..1) at which each block is in focus, for the 3D thread */
  onStops?: (stops: number[]) => void;
}) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  const trackRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // where each block is in focus, as a share of the whole page's scroll
  useEffect(() => {
    if (!wide || !onStops) return;
    const measure = () => {
      const track = trackRef.current;
      if (!track) return;
      const top = track.getBoundingClientRect().top + window.scrollY;
      const span = Math.max(1, track.offsetHeight - window.innerHeight);
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      onStops(blocks.map((_, i) => clamp((top + (span * i) / Math.max(1, blocks.length - 1)) / max)));
    };
    measure();
    // images further down change the page height once they load
    const late = window.setTimeout(measure, 1500);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener('resize', measure);
    };
  }, [wide, onStops, blocks]);

  useEffect(() => {
    if (!wide) return;
    let raf = 0;
    const frame = () => {
      raf = 0;
      const track = trackRef.current;
      if (!track) return;
      const r = track.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const progress = clamp(-r.top / span);
      const visible = r.top < window.innerHeight && r.bottom > 0;
      if (progress !== roomBus.progress || visible !== roomBus.visible) {
        roomBus.progress = progress;
        roomBus.visible = visible;
        roomBus.listeners.forEach((l) => l());
      }
      const cam = (progress * (blocks.length - 1 + LEAD) - LEAD) * DEPTH;
      nodeRefs.current.forEach((el, i) => {
        if (!el) return;
        // d: 0 in focus, negative still ahead in the dark, positive already passed
        const d = cam - i * DEPTH;
        const ahead = clamp(1 + d / (DEPTH * 0.7));
        const behind = clamp(1 - d / (DEPTH * 0.3));
        const o = d < 0 ? ahead : behind;
        // a passed paragraph drifts past slower, so it never swells over the screen
        el.style.transform = `translate3d(0, 0, ${(d > 0 ? d * 0.5 : d).toFixed(1)}px)`;
        el.style.opacity = o.toFixed(3);
        el.style.visibility = o < 0.02 ? 'hidden' : 'visible';
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [wide, blocks.length]);

  if (!wide) {
    return (
      <div className="space-y-8 mb-12">
        {blocks.map((b) => (
          <p key={b.slice(0, 24)} className={bodyClass}>
            {b}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div ref={trackRef} className="relative" style={{ height: `${(blocks.length + LEAD) * 55 + 45}vh` }}>
      <StatementScene />
      <div className="sticky top-0 h-screen overflow-hidden" style={{ perspective: `${PERSPECTIVE}px` }}>
        {blocks.map((b, i) => {
          const [x, y] = SPOTS[i % SPOTS.length];
          return (
            <div
              key={b.slice(0, 24)}
              ref={(el) => (nodeRefs.current[i] = el)}
              className="absolute max-w-[46ch] will-change-transform"
              style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: 'min(40vw, 46ch)' }}
            >
              <p className={bodyClass}>{b}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
