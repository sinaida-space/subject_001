import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import SnakeEasterEgg from '@/components/SnakeEasterEgg';
import Header from '@/components/Header';
import ContactLinks from '@/components/ContactLinks';
import { useRenderMode } from '@/hooks/useRenderMode';
import { useNoIndex } from '@/hooks/usePageMeta';
import { PAGE_MAIN_CLASS } from '@/components/PageParts';

const ParticleField = lazy(() => import('@/components/ParticleField'));

// The first song a computer ever sang (IBM 7094, 1961), public domain since
// long before: "Daisy Bell" by Harry Dacre, 1892.
const DAISY = 'Daisy, Daisy, give me your answer, do.';
const PLAYLIST = 'https://open.spotify.com/playlist/2Hs1OUJppCUNZRxZh5bppa';
const INSTAGRAM = 'https://www.instagram.com/sin.ai.da/';
const REDUCED = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const LINK_CLASS = 'font-mono text-[15px] text-foreground/60 transition-colors hover:text-primary-legible';

// The line runs down like a machine's voice slowing on a record: left alone,
// the letters at its end drift apart and fade. Any movement of the visitor's
// hand brings them back, and then the line slowly runs down again.
function DaisyLine() {
  const [decay, setDecay] = useState(0);
  const target = useRef(1);
  const value = useRef(0);
  useEffect(() => {
    if (REDUCED) return;
    let raf = 0;
    let idle = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // running down takes its time; coming back is quick
      const rate = target.current > value.current ? 0.14 : 2.5;
      value.current += Math.sign(target.current - value.current) * Math.min(Math.abs(target.current - value.current), rate * dt);
      setDecay(value.current);
      raf = value.current === target.current ? 0 : requestAnimationFrame(tick);
    };
    const start = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    const wake = () => {
      target.current = 0;
      start();
      clearTimeout(idle);
      idle = window.setTimeout(() => {
        target.current = 1;
        start();
      }, 1400);
    };
    start();
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('keydown', wake);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  const chars = DAISY.split('');
  return (
    <p className="font-mono text-[clamp(18px,2.2vw,28px)] leading-[1.3] text-foreground" aria-label={DAISY}>
      {chars.map((ch, i) => {
        const t = i / (chars.length - 1);
        const k = decay * t * t;
        return (
          <span
            key={i}
            aria-hidden="true"
            style={{
              display: 'inline-block',
              whiteSpace: 'pre',
              marginRight: `${(k * 0.55).toFixed(3)}em`,
              opacity: 1 - k * 0.75,
              transform: `translateY(${(k * 0.18).toFixed(3)}em)`,
            }}
          >
            {ch}
          </span>
        );
      })}
    </p>
  );
}

export default function NotFound() {
  const { mode } = useRenderMode();
  const [snakeOpen, setSnakeOpen] = useState(false);
  useNoIndex();

  return (
    <div className="relative flex h-[100svh] flex-col overflow-hidden bg-background">
      {snakeOpen && <SnakeEasterEgg onClose={() => setSnakeOpen(false)} />}
      {mode === 'full' && (
        <Suspense fallback={null}>
          <ParticleField />
        </Suspense>
      )}
      <Header />
      <main id="main-content" tabIndex={-1} className={`${PAGE_MAIN_CLASS} flex flex-1 flex-col justify-center !pb-10 !pt-24`}>
        {/* broken on purpose: the one thing on the site that glitches by itself */}
        <h1>
          <button
            type="button"
            onClick={() => setSnakeOpen(true)}
            title="[ ??? ]"
            data-text="404"
            className="glitch-404 cursor-pointer border-0 bg-transparent p-0 font-display text-[clamp(120px,22vw,300px)] font-light leading-[0.85] text-foreground"
          >
            404
          </button>
        </h1>

        <div className="mt-6">
          <DaisyLine />
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-x-7 gap-y-4">
          <a
            href="/"
            className="border border-primary bg-primary/[0.06] px-6 py-3 font-mono text-[13px] uppercase tracking-[0.15em] text-primary-legible transition-colors hover:bg-primary-legible hover:text-black"
          >
            Back to home
          </a>
          <a href={PLAYLIST} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            Drift into space ↗
          </a>
        </div>

        <div className="mt-14">
          <p className="mb-5 font-mono text-[15px] text-foreground">Lost, but looking for something? Let’s talk.</p>
          <ContactLinks instagram={INSTAGRAM} />
        </div>
      </main>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
