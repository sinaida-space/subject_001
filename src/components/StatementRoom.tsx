import { useEffect, useRef, useState, type ReactNode } from 'react';
import StatementScene from '@/components/StatementScene';
import { roomBus, type Box } from '@/lib/roomBus';

// The statement as a flight: each paragraph waits a little way ahead, and the
// scroll carries the reader to it, through the scene that StatementScene draws
// behind the text. Desktop and full mode only; elsewhere the paragraphs fall
// back to a plain column. A pure function of scroll; scrolling back flies home.
//
// The story runs in beats, and each beat holds still for a while before the
// scene moves on, so a paragraph can be read in peace:
//
//   0  the title in stars          3  paragraph 2, neuron and circuit
//   1  the lead, the world         4  the synapse, no text
//   2  paragraph 1, full screen    5  the closing paragraph, written by the network
//                                  6  the cases, built from the same points
//
// Paragraph 1 comes out of the opening world as large type over the whole
// screen. The closing paragraph appears only once the scene has gathered its
// points into the same lines, and leaves the same way, into the cases.

const DEPTH = 420; // px of CSS travel between two paragraphs
const PERSPECTIVE = 900;
// the beat each paragraph stands on
const SLOTS = [1, 2, 3, 5];
// the paragraph that fills the screen
const ACCENT = 1;
const BEATS = 6;
const CASES = 6;
// vh of scroll per beat
const BEAT_VH = 210;
// share of each beat that holds still: the paragraph stands, the scene rests;
// the rest of the beat is the move to the next one
const HOLD = 0.55;
// the title only needs a moment: the first scroll already starts the move
const TITLE_HOLD = 0.08;
// where the world stands on screen; paragraph 1 grows out of it
const WORLD_ORIGIN = '74% 52%';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (x: number) => x * x * (3 - 2 * x);

/** scroll (in beats) to story time: each beat holds on its whole number, then
 * moves to the next one; the text and the scene both follow story time */
function story(raw: number) {
  const k = Math.floor(raw);
  if (k >= BEATS) return BEATS;
  const hold = k === 0 ? TITLE_HOLD : HOLD;
  return k + smooth(clamp((raw - k - hold) / (1 - hold)));
}

const boxOf = (el: Element, origin: DOMRect): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
};

export default function StatementRoom({
  blocks,
  bodyClass,
  leadClass,
  accentClass,
  finale,
}: {
  blocks: string[];
  bodyClass: string;
  /** class for the first and the last paragraph, which read larger */
  leadClass?: string;
  /** class for the paragraph that fills the screen */
  accentClass?: string;
  /** what the closing paragraph turns into: the cases */
  finale?: ReactNode;
}) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const finaleRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const last = blocks.length - 1;

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // where the last paragraph and the cases stand, for the scene to draw them in points
  useEffect(() => {
    if (!wide) return;
    const measure = () => {
      const stage = stageRef.current;
      const p = nodeRefs.current[last]?.querySelector('p');
      const track = trackRef.current;
      if (!stage || !p || !track) return;
      // measured as if stuck: the stage is the screen
      const origin = stage.getBoundingClientRect();
      const cs = getComputedStyle(p);
      const b = boxOf(p, origin);
      roomBus.finalBox = {
        x: b.x,
        y: b.y,
        width: p.clientWidth,
        font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
        lineHeight: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3,
        letterSpacing: cs.letterSpacing,
        text: blocks[last],
      };
      roomBus.tiles = finaleRef.current ? [...finaleRef.current.querySelectorAll('[data-room-tile]')].map((el) => boxOf(el, origin)) : [];
      // the star title sits just under the Back link, where the page begins
      roomBus.titleY = track.getBoundingClientRect().top + window.scrollY + 20;
      roomBus.emit();
    };
    document.fonts.ready.then(measure);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [wide, blocks, last]);

  useEffect(() => {
    if (!wide) return;
    roomBus.beats = BEATS;
    let raf = 0;
    const frame = () => {
      raf = 0;
      const track = trackRef.current;
      if (!track) return;
      const r = track.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const raw = clamp(-r.top / span) * (BEATS + HOLD);
      const beat = story(raw);
      const visible = r.top < window.innerHeight && r.bottom > 0;
      if (raw !== roomBus.raw || visible !== roomBus.visible) {
        roomBus.beat = beat;
        roomBus.raw = raw;
        roomBus.visible = visible;
        roomBus.emit();
      }
      nodeRefs.current.forEach((el, i) => {
        if (!el) return;
        const slot = SLOTS[i] ?? i + 1;
        // d: 0 in focus, negative still ahead, positive already passed
        const d = (beat - slot) * DEPTH;
        let o: number;
        if (i === ACCENT) {
          // out of the opening world: it grows from the world's place to the
          // whole screen as the world unrolls, then flies past
          const grow = smooth(clamp((beat - (slot - 0.55)) / 0.5));
          const past = clamp((beat - slot) / 0.35);
          o = Math.min(grow, 1 - past);
          const s = 0.18 + 0.82 * grow + 0.25 * past;
          el.style.transform = `scale(${s.toFixed(4)})`;
        } else if (i === last) {
          // written by the network, and gone again into the cases
          o = clamp((beat - (slot - 0.08)) / 0.07) * (1 - clamp((beat - slot - 0.02) / 0.06));
          el.style.transform = 'none';
        } else {
          const ahead = clamp(1 + d / (DEPTH * 0.6));
          const behind = clamp(1 - d / (DEPTH * 0.25));
          o = d < 0 ? ahead : behind;
          // a passed paragraph drifts past slowly, so it never swells over the screen
          el.style.transform = `translate3d(0, 0, ${(d > 0 ? d * 0.4 : d).toFixed(1)}px)`;
        }
        el.style.opacity = o.toFixed(3);
        el.style.visibility = o < 0.02 ? 'hidden' : 'visible';
      });
      const fin = finaleRef.current;
      if (fin) {
        // the cases stand where the points have drawn them
        const o = clamp((beat - (CASES - 0.14)) / 0.1);
        fin.style.opacity = o.toFixed(3);
        fin.style.visibility = o < 0.02 ? 'hidden' : 'visible';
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
  }, [wide, last]);

  if (!wide) {
    return (
      <>
        <div className="space-y-8 mb-12">
          {blocks.map((b, i) => (
            <p key={b.slice(0, 24)} className={(i === 0 || i === last) && leadClass ? leadClass : bodyClass}>
              {b}
            </p>
          ))}
        </div>
        {finale}
      </>
    );
  }

  return (
    <div ref={trackRef} className="relative" style={{ height: `${(BEATS + HOLD) * BEAT_VH + 100}vh` }}>
      <StatementScene />
      {/* the stage is the whole screen wide, out of the page's column */}
      <div
        ref={stageRef}
        className="sticky top-0 h-screen overflow-hidden"
        style={{ perspective: `${PERSPECTIVE}px`, width: '100vw', marginLeft: 'calc(50% - 50vw)' }}
      >
        <div className="relative mx-auto h-full max-w-6xl px-6">
          {blocks.map((b, i) =>
            i === ACCENT ? null : (
              <div
                key={b.slice(0, 24)}
                ref={(el) => (nodeRefs.current[i] = el)}
                className="absolute will-change-transform"
                style={{ left: '1.5rem', top: '24%', width: 'min(48vw, 34rem)', opacity: 0 }}
              >
                <p className={(i === 0 || i === last) && leadClass ? leadClass : bodyClass}>{b}</p>
              </div>
            ),
          )}
          <div ref={finaleRef} className="absolute inset-x-6 top-[14vh] [&>section]:m-0" style={{ opacity: 0, visibility: 'hidden' }}>
            {finale}
          </div>
        </div>
        <div
          ref={(el) => (nodeRefs.current[ACCENT] = el)}
          className="absolute inset-0 flex items-center will-change-transform"
          style={{ opacity: 0, transformOrigin: WORLD_ORIGIN, padding: '0 6vw' }}
        >
          <p className={accentClass ?? bodyClass}>{blocks[ACCENT]}</p>
        </div>
      </div>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
