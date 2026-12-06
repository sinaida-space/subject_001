import { useEffect, useRef, useState } from 'react';

// Asked one at a time during a sustained hover/hold — see useHeroWhisper.
export const WHISPER_QUESTIONS = [
  "DIDN’T YOU COME HERE TO SEE WHO I AM?",
  'WHAT BROUGHT YOU HERE?',
  'WHAT DO YOU SEE IN THE NOISE?',
  'WHAT DO YOU FEEL NOW?',
  'WHAT WOULD MAKE TODAY FEEL WELL SPENT?',
  'WHEN DID YOU LAST LOSE TRACK OF TIME?',
  'WHAT ARE YOU QUIETLY PROUD OF?',
  "WHAT WOULD YOU DO IF YOU KNEW YOU COULDN’T FAIL?",
  'WHAT DO YOU WISH SOMEONE ASKED YOU MORE OFTEN?',
  'WHAT ARE YOU AFRAID TO WISH FOR?',
  'WHEN DID YOU LAST FEEL COMPLETELY YOURSELF?',
  'WHAT WOULD YOU DO IF NO ONE WAS WATCHING?',
  'WHAT DO YOU KEEP RETURNING TO?',
  "WHAT WOULD YOU CREATE IF TIME DIDN’T MATTER?",
];

// Surfaces a random question 2s into a sustained hover/hold, holds it for
// 3s, evaporates it, then (while still active) waits 2s and asks another —
// never repeating the immediately-previous question. Fully idle (not
// active) the moment hover/hold ends; no timers survive a mouseleave/touchend.
export function useHeroWhisper(active: boolean, pool: string[]) {
  const [text, setText] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const lastIndexRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active || pool.length === 0) {
      setVisible(false);
      return;
    }

    let cancelled = false;
    const timeouts: number[] = [];
    const wait = (ms: number, fn: () => void) => {
      timeouts.push(window.setTimeout(() => { if (!cancelled) fn(); }, ms));
    };
    const pickNext = () => {
      if (pool.length === 1) return pool[0];
      let idx = Math.floor(Math.random() * pool.length);
      while (idx === lastIndexRef.current) idx = Math.floor(Math.random() * pool.length);
      lastIndexRef.current = idx;
      return pool[idx];
    };
    const cycle = () => {
      wait(2000, () => {
        setText(pickNext());
        setVisible(true);
        wait(3000, () => {
          setVisible(false);
          cycle();
        });
      });
    };
    cycle();

    return () => {
      cancelled = true;
      timeouts.forEach(clearTimeout);
    };
  }, [active, pool]);

  return { text, visible };
}
