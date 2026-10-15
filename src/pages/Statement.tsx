import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ScrambleText from '@/components/ScrambleText';
import Header from '@/components/Header';
import ContactChannel from '@/components/ContactChannel';
import Footer from '@/components/Footer';
import { FEATURED_WORKS } from '@/data/projects';
import { useRenderMode } from '@/hooks/useRenderMode';
import { usePageMeta } from '@/hooks/usePageMeta';
import { BackLink, BODY_CLASS, DitherHeading, H1_CLASS, H2_CLASS, KICKER_CLASS, LEAD_CLASS, PAGE_MAIN_CLASS, StillsRow } from '@/components/PageParts';

const ParticleField = lazy(() => import('@/components/ParticleField'));

const LEDE =
  'I create responsive visual systems where light, sound, movement and human presence become a shared experience.';

// Split into blocks so the scramble can cascade down the page instead of
// flipping everything at once. Order here is the order it sweeps.
const PARAGRAPHS = [
  'Every language I learned well enough to be fluent in still had a territorial border around it. A body moving in a room has never needed that permission, and neither has light or sound. And no room makes sense if there is nobody in it. What I want out of a piece is a shared memory, something a group of strangers can carry out of a space together, having arrived at it without a common vocabulary.',
  'My background in engineering gave me a fascination with systems; ballet taught me to listen to bodies, spaces and other people. I build the structure, and the audience completes the work.',
];

const CLOSING = [
  'Technology is my material, and people are my subject. I look for a balance between trusting the machines and keeping my own voice. This is what I see in my work and what I aim for: new meanings that neither people nor machines would reach alone.',
];

const Statement = () => {
  usePageMeta({
    title: 'Statement | Sinaida Krivchenko',
    description:
      'Why she makes responsive visual systems: a language that needs no translation, engineering structure and ballet listening, and the audience that completes the work.',
    canonical: 'https://sinaida.eu/statement/',
  });

  const { mode } = useRenderMode();
  const works = FEATURED_WORKS.slice(0, 3);

  // 0 means "no run has happened". Every trigger bumps it, and the blocks
  // below each start a fresh sweep off the new value.
  const [runId, setRunId] = useState(0);
  const runningUntil = useRef(0);

  const trigger = useCallback(() => {
    // Lite mode covers prefers-reduced-motion, low memory, no WebGL. There the
    // heading is just a heading.
    if (mode !== 'full') return;
    const now = performance.now();
    if (now < runningUntil.current) return;
    runningUntil.current = now + 1800;
    setRunId((n) => n + 1);
  }, [mode]);

  const interactive = mode === 'full';

  return (
    <div className="relative min-h-screen bg-background text-foreground">
      {mode === 'full' && (
        <Suspense fallback={null}>
          <ParticleField />
        </Suspense>
      )}
      <Header />
      <main
        id="main-content"
        tabIndex={-1}
        className={PAGE_MAIN_CLASS}
      >
        <BackLink />
        <div className={KICKER_CLASS}>Statement</div>

        {/* The heading is the only control on the page. Hover fires it on
            desktop, tap and keyboard fire it everywhere, and a <button> gets
            the keyboard and screen-reader semantics for free. */}
        <button
          type="button"
          onMouseEnter={interactive ? trigger : undefined}
          onClick={trigger}
          onFocus={interactive ? trigger : undefined}
          aria-label="Sinaida Krivchenko: replay the statement reveal"
          className="block w-full text-left bg-transparent border-0 p-0 cursor-none"
        >
          <h1 className={H1_CLASS}>
            Sinaida <span className="block">Krivchenko</span>
          </h1>
        </button>

        <div className="relative isolate">
        <p className={`${LEAD_CLASS} mb-16`}>
          <ScrambleText text={LEDE} runId={runId} delayMs={0} />
        </p>

        </div>

        <div className="space-y-8 mb-12 md:ml-[calc(100%*5/12)]">
          {PARAGRAPHS.map((paragraph, i) => (
            <p key={paragraph.slice(0, 24)} className={BODY_CLASS}>
              <ScrambleText text={paragraph} runId={runId} delayMs={120 + i * 110} />
            </p>
          ))}

          {/* Kept out of the array: this one carries the two case-study links,
              so it is composed from segments that share the same sweep. */}
          <p className={BODY_CLASS}>
            <ScrambleText
              text="My work is structured by code and amplified by the people who interact with it. I build motion-reactive and audio-responsive experiences. For the band "
              runId={runId}
              delayMs={340}
            />
            <Link
              to="/work/redkie-ptitsy"
              className="project-name text-primary-legible underline decoration-1 underline-offset-4 hover:text-accent transition-colors"
            >
              Redkie Ptitsy
            </Link>
            <ScrambleText
              text="  I created a full set of live visuals in TouchDesigner, with a fallback for every file.  "
              runId={runId}
              delayMs={400}
            />
            <Link
              to="/work/conspace-rooms"
              className="text-primary-legible underline decoration-1 underline-offset-4 hover:text-accent transition-colors"
            >
              CONSPACE ROOMS
            </Link>
            <ScrambleText
              text={" started as a question to a fellow artist: what if her artworks hung inside a\u00A0labyrinth? Now they do, and candles lead the\u00A0way."}
              runId={runId}
              delayMs={460}
            />
          </p>

          {CLOSING.map((paragraph, i) => (
            <p key={paragraph.slice(0, 24)} className={BODY_CLASS}>
              <ScrambleText text={paragraph} runId={runId} delayMs={560 + i * 110} />
            </p>
          ))}
        </div>

        {/* Selected cases */}
        <section className="mt-28 mb-16">
          <DitherHeading className={`${H2_CLASS} mb-10`}>Selected cases</DitherHeading>
          <StillsRow projects={works} />
        </section>

        {/* Both endings of the page sit in one row: where to go next, and the
            record to take away. Same clinical-label treatment, so neither reads
            as the primary action over the other. */}
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <Link
            to="/collaborate"
            className="clinical-label text-primary-legible hover:text-accent transition-colors inline-block"
          >
            Work with me →
          </Link>
          <a
            href="/files/sinaida-krivchenko-cv.pdf"
            download
            className="clinical-label text-primary-legible hover:text-accent transition-colors inline-block"
          >
            Artist CV (PDF) ↓
          </a>
        </div>
      </main>
      <ContactChannel question="Thoughts, ideas, or a shared memory to keep or to make?" />
      <Footer />
    </div>
  );
};

export default Statement;
