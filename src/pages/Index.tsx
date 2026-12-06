import { lazy, Suspense, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import Header from '@/components/Header';
import HeroLetters from '@/components/HeroLetters';
import AboutSection from '@/components/AboutSection';
import Constellation from '@/components/constellation/Constellation';
import ServicesTerminal from '@/components/ServicesTerminal';
import ContactChannel from '@/components/ContactChannel';
import Footer from '@/components/Footer';
import MoleculeBreak, { SectionBand } from '@/components/MoleculeBreak';
import QuoteStage from '@/components/QuoteStage';
import { useRenderMode } from '@/hooks/useRenderMode';
import { usePageMeta } from '@/hooks/usePageMeta';
import { landOn } from '@/lib/navLand';
import StarStill from '@/components/StarStill';

const QuoteGate = lazy(() => import('@/components/QuoteGate'));

const Index = () => {
  const { mode } = useRenderMode();
  const full = mode === 'full';
  const { hash } = useLocation();

  // Same strings as the home route in scripts/lib/site-data.mjs. Needed for
  // visitors who land on another page first: arriving here client-side would
  // otherwise keep that page's title.
  usePageMeta({
    title: 'Sinaida Krivchenko | New media artist · Interactive projections & stage visuals · Prague',
    description:
      'Sinaida creates visual worlds for stages and screens, turning your ideas into living systems. Let’s talk <3',
    canonical: 'https://sinaida.eu/',
  });

  // Arriving from another page via a Header/Footer nav link (/#work etc.) —
  // scroll to the section once it's mounted.
  // The first landing jumps; a later hash change (a footer link on this page) flies.
  const landedRef = useRef(false);
  useEffect(() => {
    if (!hash) return;
    const fly = landedRef.current;
    landedRef.current = true;
    const t = setTimeout(() => landOn(hash, fly), fly ? 0 : 100);
    return () => clearTimeout(t);
  }, [hash]);

  return (
    <div className="relative min-h-screen">
      {/* Still starfield shown until App's persistent ParticleField paints its first frame. */}
      {full && <StarStill />}

      <Header />

      <main id="main-content" tabIndex={-1}>
        {/* WHY — who she is, human first */}
        <HeroLetters />
        {/* The red horizon: where the cover ends and the content begins. In
            full mode scrolling turns it into the gate that opens onto About. */}
        {full ? (
          // The belief blows in as the hero blows away; "seen" becomes the
          // portrait and "connected" the threads into About.
          <Suspense fallback={<><QuoteStage pinned /><AboutSection /></>}>
            <QuoteGate>
              <QuoteStage pinned />
              <AboutSection />
            </QuoteGate>
          </Suspense>
        ) : (
          <>
            <SectionBand>
              <div className="site-frame">
                <div className="section-divider" />
              </div>
            </SectionBand>
            <QuoteStage pinned={false} />
            <AboutSection />
          </>
        )}
        <MoleculeBreak id="dopamine" />
        {/* HOW + WHAT — skills and every project, one living Signal Map */}
        <Constellation />
        <MoleculeBreak id="serotonin" />
        <ServicesTerminal />
        <MoleculeBreak id="oxytocin" raised={full} />
        <ContactChannel />
      </main>

      <Footer />
    </div>
  );
};

export default Index;
