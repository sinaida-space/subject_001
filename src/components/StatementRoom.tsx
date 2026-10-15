import { useEffect, useRef, useState } from 'react';

// The statement as a room in the star field: each paragraph hangs at its own
// depth, the scroll flies the camera from one to the next, and every paragraph
// already passed stays tied to the next by a thin line, so the text builds a
// constellation as it is read. Desktop and full mode only; elsewhere the same
// paragraphs fall back to a plain column. A pure function of scroll.

const DEPTH = 520; // px of camera travel between two paragraphs
const PERSPECTIVE = 900;
// where each paragraph hangs on the screen (share of width / height)
const SPOTS: [number, number][] = [
  [0.02, 0.2],
  [0.5, 0.3],
  [0.08, 0.42],
  [0.48, 0.18],
  [0.04, 0.3],
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export default function StatementRoom({ blocks, bodyClass }: { blocks: string[]; bodyClass: string }) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lineRefs = useRef<(SVGLineElement | null)[]>([]);
  const dotRefs = useRef<(SVGCircleElement | null)[]>([]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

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
      const cam = progress * (blocks.length - 1) * DEPTH;
      const seen: number[] = [];
      nodeRefs.current.forEach((el, i) => {
        if (!el) return;
        // d: 0 in focus, negative still ahead in the dark, positive already passed
        const d = cam - i * DEPTH;
        const ahead = clamp(1 + d / (DEPTH * 1.35));
        const behind = clamp(1 - d / (DEPTH * 0.5));
        const o = d < 0 ? ahead : behind;
        // a passed paragraph drifts past slower, so it never swells over the screen
        el.style.transform = `translate3d(0, 0, ${(d > 0 ? d * 0.5 : d).toFixed(1)}px)`;
        el.style.opacity = o.toFixed(3);
        el.style.visibility = o < 0.02 ? 'hidden' : 'visible';
        seen[i] = o;
      });
      // the constellation: a line from each paragraph to the next, as bright
      // as the dimmer of the two ends
      // in the stage's own coordinates, so the lines hold before the stage pins
      const stage = stageRef.current?.getBoundingClientRect();
      const centre = (i: number) => {
        const b = nodeRefs.current[i]?.getBoundingClientRect();
        return b && stage ? [b.left - stage.left - 16, b.top - stage.top + 12] : [0, 0];
      };
      for (let i = 0; i < blocks.length; i++) {
        const dot = dotRefs.current[i];
        if (dot) {
          const [x, y] = centre(i);
          dot.setAttribute('cx', x.toFixed(1));
          dot.setAttribute('cy', y.toFixed(1));
          dot.style.opacity = (seen[i] ?? 0).toFixed(3);
        }
        const line = lineRefs.current[i];
        if (!line || i === blocks.length - 1) continue;
        const [x1, y1] = centre(i);
        const [x2, y2] = centre(i + 1);
        line.setAttribute('x1', x1.toFixed(1));
        line.setAttribute('y1', y1.toFixed(1));
        line.setAttribute('x2', x2.toFixed(1));
        line.setAttribute('y2', y2.toFixed(1));
        line.style.opacity = (Math.min(seen[i] ?? 0, seen[i + 1] ?? 0) * 0.7).toFixed(3);
      }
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
    <div ref={trackRef} className="relative" style={{ height: `${blocks.length * 55 + 45}vh` }}>
      <div ref={stageRef} className="sticky top-0 h-screen overflow-hidden" style={{ perspective: `${PERSPECTIVE}px` }}>
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          {blocks.slice(0, -1).map((b, i) => (
            <line key={`l${b.slice(0, 12)}`} ref={(el) => (lineRefs.current[i] = el)} stroke="hsl(var(--foreground))" strokeWidth={1} />
          ))}
          {blocks.map((b, i) => (
            <circle key={`d${b.slice(0, 12)}`} ref={(el) => (dotRefs.current[i] = el)} r={3} fill="hsl(var(--sinaida-red))" />
          ))}
        </svg>
        {blocks.map((b, i) => {
          const [x, y] = SPOTS[i % SPOTS.length];
          return (
            <div
              key={b.slice(0, 24)}
              ref={(el) => (nodeRefs.current[i] = el)}
              className="absolute max-w-[46ch] will-change-transform"
              style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: 'min(34vw, 46ch)' }}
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
