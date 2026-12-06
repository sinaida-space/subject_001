import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { SERVICES, type Service } from '@/data/services';
import { projectById } from '@/data/projects';
import { useRenderMode } from '@/hooks/useRenderMode';
import DitherReveal from './DitherReveal';
import StarTitle, { LiteTitle } from './StarTitle';

const ServicesTesseract = lazy(() => import('./ServicesTesseract'));

const NBSP = ' ';

const linkClass =
  'underline underline-offset-4 decoration-foreground/30 transition-colors hover:text-foreground hover:decoration-[hsl(var(--sinaida-red))] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-[#ff1a1a]';

// One service: word, title, short line, the project still and its caption.
// `fit` sizes it to rest inside one 100svh screen (full mode, tesseract).
function ServiceScreen({ service, flip, fit }: { service: Service; flip: boolean; fit: boolean }) {
  const project = projectById(service.caption.project);
  const name = (project?.title ?? service.caption.project).replace(/ /g, NBSP);
  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-x-6 gap-y-4 md:gap-y-7 items-center">
      <div className={flip ? 'md:col-span-6 md:col-start-7 md:row-start-1' : 'md:col-span-6'}>
        <h3
          className="font-mono uppercase font-normal text-foreground text-[18vw] md:text-[clamp(56px,7.5vw,132px)]"
          style={{ lineHeight: 0.82, letterSpacing: '-0.02em' }}
        >
          {service.word}
        </h3>
        <p className="font-mono mt-4 md:mt-6 text-[16px] md:text-[clamp(16px,1.25vw,19px)] leading-[1.55] text-foreground">
          {service.title.replace(/ (\S+)$/, `${NBSP}$1`)}
        </p>
        <p
          className="font-mono mt-1 text-[16px] md:text-[clamp(16px,1.25vw,19px)] leading-[1.55] max-w-[44ch]"
          style={{ color: 'hsl(var(--foreground) / 0.7)' }}
        >
          {service.short}
        </p>
      </div>
      <div className={flip ? 'md:col-span-5 md:col-start-1 md:row-start-1' : 'md:col-span-5 md:col-start-8'}>
        {/* The still opens the case too. The caption's link stays the one
            named link for keyboards and screen readers. */}
        {project?.image && (
          <Link to={`/work/${service.caption.project}`} tabIndex={-1} aria-hidden="true" className="block">
            <DitherReveal
              src={project.image}
              alt=""
              className={
                fit
                  ? `w-full max-h-[34svh] max-w-[calc(34svh*4/3)] md:max-h-[58svh] md:max-w-[calc(58svh*4/3)] ${flip ? '' : 'md:ml-auto'}`
                  : ''
              }
            />
          </Link>
        )}
        <p
          className={`font-mono mt-2.5 text-sm leading-[1.55] text-balance ${fit && !flip ? 'md:text-right' : ''}`}
          style={{ color: 'hsl(var(--foreground) / 0.6)' }}
        >
          <Link to={`/work/${service.caption.project}`} className={`project-name ${linkClass}`}>
            {name}
          </Link>
          {`${NBSP}· ${service.caption.text}`}
        </p>
      </div>
    </div>
  );
}

export default function ServicesTerminal() {
  const full = useRenderMode().mode === 'full';
  const caption = (
    <p className="font-mono uppercase mt-2" style={{ color: 'hsl(var(--foreground) / 0.65)', fontSize: 20 }}>
      {`Digital tools for human${NBSP}connection.`}
    </p>
  );
  return (
    <section id="services" className={`relative z-10 pb-16 md:pb-20 ${full ? 'pt-4 md:pt-6' : 'pt-16 md:pt-20'}`}>
      <div className="site-frame">
        {/* h2/p (not div) — matches About's, Contact's, and Body of Work's
            own eyebrow+caption markup, so all four sections' labels pick up
            the same sitewide hover glitch/bloom (index.css). */}
        {/* full: the header takes no height and the tesseract's track rides
            up under it, so the pin and its entry begin while the word is still
            on screen (header top at 25vh): no empty stretch at the seam */}
        {full ? (
          <div className="h-0">
            <StarTitle text="Services" caption={caption} until={0.55} />
          </div>
        ) : (
          <LiteTitle text="Services" caption={caption} />
        )}

        {!full &&
          SERVICES.map((service, i) => (
            <div key={service.code} className="mt-[10vh] md:mt-[16vh] first:mt-[7vh]">
              <ServiceScreen service={service} flip={i % 2 === 1} fit={false} />
            </div>
          ))}
      </div>

      {full && (
        // the track's top overlaps the strip above: it must not take its hover;
        // the service screens switch their own pointer events back on
        <div className="pointer-events-none" style={{ marginTop: 'calc(-7vh - 25svh)' }}>
          <Suspense fallback={null}>
            <ServicesTesseract>
              {SERVICES.map((service, i) => (
                <ServiceScreen key={service.code} service={service} flip={i % 2 === 1} fit />
              ))}
            </ServicesTesseract>
          </Suspense>
        </div>
      )}
    </section>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
