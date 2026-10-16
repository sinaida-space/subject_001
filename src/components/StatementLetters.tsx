import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, type CSSProperties } from 'react';

// A paragraph of the Statement room as single letters, so it can come and go
// the digital way, as a pure function of scroll:
//
//   in   each letter shows a random character first and resolves to its own,
//        left to right, the way a signal locks on
//   out  the letters fall apart: each drops and drifts a little, and goes out
//        at its own threshold, so the paragraph thins like a dither
//
// The real text stays in the DOM for readers and assistive tech (sr-only);
// the letters are aria-hidden. `mark` is a phrase to light with a glint.

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/<>*#%+=~';

export interface LettersHandle {
  /** enter 0..1 (1 = resolved), leave 0..1 (1 = gone) */
  set(enter: number, leave: number): void;
}

function hash(i: number, k: number) {
  const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const StatementLetters = forwardRef<LettersHandle, { text: string; className?: string; mark?: string; decode?: boolean }>(
  function StatementLetters({ text, className, mark, decode = true }, ref) {
    const spans = useRef<HTMLSpanElement[]>([]);
    const state = useRef({ enter: -1, leave: -1 });

    // words keep together, so lines break where the plain text would
    const words = useMemo(() => {
      const out: { chars: string[]; marked: boolean }[] = [];
      const markAt = mark ? text.indexOf(mark) : -1;
      let at = 0;
      for (const w of text.split(' ')) {
        out.push({ chars: [...w], marked: markAt >= 0 && at >= markAt && at < markAt + (mark?.length ?? 0) });
        at += w.length + 1;
      }
      return out;
    }, [text, mark]);

    useImperativeHandle(
      ref,
      () => ({
        set(enter, leave) {
          const st = state.current;
          if (Math.abs(st.enter - enter) < 1e-4 && Math.abs(st.leave - leave) < 1e-4) return;
          st.enter = enter;
          st.leave = leave;
          const n = spans.current.length;
          spans.current.forEach((el, i) => {
            if (!el) return;
            // lock each letter's width once, so scrambling never moves a line
            if (!el.style.width) el.style.width = `${el.offsetWidth}px`;
            const real = el.dataset.c ?? '';
            // in: resolved once the sweep has passed, a random character just before
            const front = enter * 1.25 - (i / n) * 1.0;
            const waiting = decode && front <= 0;
            const shown = !decode || front >= 0.25 || waiting ? real : GLYPHS[Math.floor(hash(i, Math.floor(enter * 40)) * GLYPHS.length)];
            if (el.textContent !== shown) el.textContent = shown;
            el.style.visibility = waiting ? 'hidden' : '';
            // out: each letter goes at its own threshold
            const gone = leave > 0 && leave > hash(i, 3) * 0.8;
            const fall = leave > 0 ? leave * (0.4 + hash(i, 5)) : 0;
            el.style.opacity = gone ? '0' : '';
            el.style.transform = fall > 0 ? `translate3d(${((hash(i, 7) - 0.5) * 40 * fall).toFixed(1)}px, ${(fall * 90).toFixed(1)}px, 0)` : '';
          });
        },
      }),
      [decode],
    );

    // a new width frees the letters to be measured again
    useEffect(() => {
      const free = () => spans.current.forEach((el) => el && (el.style.width = ''));
      window.addEventListener('resize', free);
      return () => window.removeEventListener('resize', free);
    }, []);

    let k = 0;
    let g = 0;
    return (
      <p className={className}>
        <span className="sr-only">{text}</span>
        <span aria-hidden="true">
          {words.map((w, wi) => (
            <span key={wi} className={w.marked ? 'room-glint' : undefined}>
              <span className="relative inline-block whitespace-nowrap">
                {w.marked && g === 0 && <span className="room-spark" style={{ left: '-0.3em', top: '-0.25em' }} />}
                {w.chars.map((c) => {
                  const i = k++;
                  const gi = w.marked ? g++ : 0;
                  return (
                    <span
                      key={i}
                      ref={(el) => el && (spans.current[i] = el)}
                      data-c={c}
                      className="inline-block text-center"
                      style={w.marked ? ({ '--i': gi } as CSSProperties) : undefined}
                    >
                      {c}
                    </span>
                  );
                })}
                {w.marked && wi + 1 < words.length && !words[wi + 1].marked && (
                  <span className="room-spark" style={{ right: '-0.35em', bottom: '0.1em', animationDelay: '1.7s' }} />
                )}
              </span>
              {wi < words.length - 1 ? ' ' : ''}
            </span>
          ))}
        </span>
      </p>
    );
  },
);

export default StatementLetters;

// Je suis le spectre d'une rose que tu portais hier au bal.
