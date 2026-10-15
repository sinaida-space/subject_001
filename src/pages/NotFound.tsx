import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import SnakeEasterEgg from '@/components/SnakeEasterEgg';
import Header from '@/components/Header';
import ContactChannel from '@/components/ContactChannel';
import Footer from '@/components/Footer';
import { useRenderMode } from '@/hooks/useRenderMode';
import { useNoIndex } from '@/hooks/usePageMeta';
import { H1_CLASS, KICKER_CLASS, PAGE_MAIN_CLASS } from '@/components/PageParts';

const ParticleField = lazy(() => import('@/components/ParticleField'));

const GLITCH_CHARS = '█▓▒░⣿⠿╗╔║═╬▄▀';

// A few frames of broken glyphs, then the text again. Runs only while the
// visitor points at it (motion law: nothing animates on its own).
function useGlitch(text: string, active: boolean) {
  const [display, setDisplay] = useState(text);

  useEffect(() => {
    if (!active) return;
    let count = 0;
    const interval = setInterval(() => {
      if (count >= 4) {
        setDisplay(text);
        clearInterval(interval);
        return;
      }
      const chars = text.split('');
      const idx = Math.floor(Math.random() * chars.length);
      chars[idx] = GLITCH_CHARS[Math.floor(Math.random() * GLITCH_CHARS.length)];
      setDisplay(chars.join(''));
      count++;
    }, 80);
    return () => clearInterval(interval);
  }, [active, text]);

  return display;
}

// Both triggers look like the text they are; either one opens the snake game.
const EGG_CLASS =
  'cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] tracking-[inherit] text-inherit uppercase transition-colors hover:text-primary-legible focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4';

const LINK_CLASS = 'font-mono text-[16px] text-foreground/60 transition-colors hover:text-primary-legible';

export default function NotFound() {
  const location = useLocation();
  const { mode } = useRenderMode();
  const [glitchActive, setGlitchActive] = useState(false);
  const [snakeOpen, setSnakeOpen] = useState(false);
  const glitched404 = useGlitch('404', glitchActive);
  useNoIndex();

  useEffect(() => setGlitchActive(false), [location.pathname]);

  const hover = {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && setGlitchActive(true),
    onPointerLeave: () => setGlitchActive(false),
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-background">
      {snakeOpen && <SnakeEasterEgg onClose={() => setSnakeOpen(false)} />}
      {mode === 'full' && (
        <Suspense fallback={null}>
          <ParticleField />
        </Suspense>
      )}
      <Header />
      <main id="main-content" tabIndex={-1} className={`${PAGE_MAIN_CLASS} flex-1`}>
        <button type="button" onClick={() => setSnakeOpen(true)} title="[ ??? ]" className={`${KICKER_CLASS} ${EGG_CLASS} !text-primary-legible`} {...hover}>
          {glitched404}
        </button>
        <h1 className={H1_CLASS}>
          <button type="button" onClick={() => setSnakeOpen(true)} title="[ ??? ]" className={EGG_CLASS}>
            Off the map.
          </button>
        </h1>

        <div className="mt-12 flex flex-wrap items-center gap-x-7 gap-y-4">
          <a
            href="/"
            className="border border-primary bg-primary/[0.06] px-6 py-3 font-mono text-[13px] uppercase tracking-[0.15em] text-primary-legible transition-colors hover:bg-primary-legible hover:text-black"
          >
            Back to home
          </a>
          <a href="https://open.spotify.com/playlist/2Hs1OUJppCUNZRxZh5bppa" target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            Drift into space ↗
          </a>
          <a href="/#contact" className={LINK_CLASS}>
            Contact ↗
          </a>
        </div>
      </main>
      <ContactChannel question="Lost, but looking for something?" />
      <Footer />
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
