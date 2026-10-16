import { useEffect, useRef, useState } from 'react';
import StatementScene from '@/components/StatementScene';
import { roomBus } from '@/lib/roomBus';

// The statement as a flight: each paragraph waits a little way ahead, and the
// scroll carries the reader to it, through the scene that StatementScene draws
// behind the text. Desktop and full mode only; elsewhere the paragraphs fall
// back to a plain column. A pure function of scroll; scrolling back flies home.
//
// The last paragraph is not shown until the scene has gathered its points into
// the same lines: the network becomes the text.

const DEPTH = 420; // px of CSS travel between two paragraphs
const PERSPECTIVE = 900;
// one empty beat before the first paragraph: the word becomes the world first
const LEAD = 1;
// vh of scroll per beat: room for the scene to change between paragraphs
const BEAT_VH = 210;
// share of each beat that holds still: the paragraph stands, the scene rests;
// the rest of the beat is the move to the next one
const HOLD = 0.55;
// where the paragraphs sit: one left column, so the scene owns the right
const LEFT = 0.05;
const TOP = 0.24;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (x: number) => x * x * (3 - 2 * x);

/** scroll (in beats) to story time: each beat holds on its whole number, then
 * moves to the next one; the text and the scene both follow story time */
function story(raw: number, beats: number) {
  const k = Math.floor(raw);
  if (k >= beats) return beats;
  return k + smooth(clamp((raw - k - HOLD) / (1 - HOLD)));
}

export default function StatementRoom({
  blocks,
  bodyClass,
  leadClass,
}: {
  blocks: string[];
  bodyClass: string;
  /** class for the first and the last paragraph, which read larger */
  leadClass?: string;
}) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  const trackRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const last = blocks.length - 1;
  const beats = last + LEAD;

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // where the last paragraph will stand, for the scene to write it in points
  useEffect(() => {
    if (!wide) return;
    const measure = () => {
      const node = nodeRefs.current[last];
      const p = node?.querySelector('p');
      if (!node || !p) return;
      // the star title sits just under the Back link, where the page begins
      const track = trackRef.current;
      if (track) roomBus.titleY = track.getBoundingClientRect().top + window.scrollY + 20;
      const cs = getComputedStyle(p);
      roomBus.finalBox = {
        x: node.offsetLeft + p.offsetLeft,
        y: node.offsetTop + p.offsetTop,
        width: p.clientWidth,
        font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
        lineHeight: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3,
        letterSpacing: cs.letterSpacing,
        text: blocks[last],
      };
      roomBus.emit();
    };
    document.fonts.ready.then(measure);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [wide, blocks, last]);

  useEffect(() => {
    if (!wide) return;
    roomBus.beats = beats;
    let raf = 0;
    const frame = () => {
      raf = 0;
      const track = trackRef.current;
      if (!track) return;
      const r = track.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const beat = story(clamp(-r.top / span) * (beats + HOLD), beats);
      const visible = r.top < window.innerHeight && r.bottom > 0;
      if (beat !== roomBus.beat || visible !== roomBus.visible) {
        roomBus.beat = beat;
        roomBus.visible = visible;
        roomBus.emit();
      }
      nodeRefs.current.forEach((el, i) => {
        if (!el) return;
        // d: 0 in focus, negative still ahead, positive already passed
        const d = (beat - (i + LEAD)) * DEPTH;
        const ahead = clamp(1 + d / (DEPTH * 0.6));
        const behind = clamp(1 - d / (DEPTH * 0.25));
        let o = d < 0 ? ahead : behind;
        // the last paragraph appears only once the scene has written it
        if (i === last) o = clamp((beat - (beats - 0.08)) / 0.07);
        // a passed paragraph drifts past slowly, so it never swells over the screen
        el.style.transform = i === last ? 'none' : `translate3d(0, 0, ${(d > 0 ? d * 0.4 : d).toFixed(1)}px)`;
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
  }, [wide, beats, last]);

  if (!wide) {
    return (
      <div className="space-y-8 mb-12">
        {blocks.map((b, i) => (
          <p key={b.slice(0, 24)} className={(i === 0 || i === last) && leadClass ? leadClass : bodyClass}>
            {b}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div ref={trackRef} className="relative" style={{ height: `${(beats + HOLD) * BEAT_VH + 100}vh` }}>
      <StatementScene />
      <div className="sticky top-0 h-screen overflow-hidden" style={{ perspective: `${PERSPECTIVE}px` }}>
        {blocks.map((b, i) => (
          <div
            key={b.slice(0, 24)}
            ref={(el) => (nodeRefs.current[i] = el)}
            className="absolute will-change-transform"
            style={{ left: `${LEFT * 100}%`, top: `${TOP * 100}%`, width: 'min(48vw, 34rem)', opacity: 0 }}
          >
            <p className={(i === 0 || i === last) && leadClass ? leadClass : bodyClass}>{b}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
