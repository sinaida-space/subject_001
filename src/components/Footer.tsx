import { forwardRef, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Logo from './Logo';
import HeartlineEasterEgg from './HeartlineEasterEgg';
import DataLeftBehind from './DataLeftBehind';
import { useRenderMode } from '@/hooks/useRenderMode';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { CITY, cityBus, span, type CityHover } from '@/lib/city';
import { ditherMask } from '@/lib/ditherMask';
import { hydration } from '@/lib/hydration';

type Item = { label: string; to?: string; href?: string; download?: boolean; toggle?: boolean };

// The three link columns, bottom-aligned so they step up like a skyline.
// Navigate follows the page's own order.
// hover: what the column does to the sky in full mode (cityBus)
const COLUMNS: { label: string; items: Item[]; hover?: CityHover }[] = [
  {
    label: 'Navigate',
    hover: 'drive',
    items: [
      { label: 'About', to: '#about' },
      { label: 'Works', to: '#work' },
      { label: 'Services', to: '#services' },
      { label: 'Contact', to: '#contact' },
    ],
  },
  {
    label: 'Connect',
    hover: 'connect',
    items: [
      { label: 'Instagram', href: 'https://www.instagram.com/theswansarenotwhattheyseem/' },
      { label: 'YouTube', href: 'https://www.youtube.com/@theSwansAreNotWhatTheySeem' },
      { label: 'LinkedIn', href: 'https://www.linkedin.com/in/sinaida' },
      { label: 'GitHub', href: 'https://github.com/sinaida-space' },
      { label: 'Patreon', href: 'https://www.patreon.com/cw/theswansarenotwhattheyseem' },
      { label: 'Behance', href: 'https://www.behance.net/sinaida' },
      { label: 'Spotify', href: 'https://open.spotify.com/user/1u4ol8qogt04u4476e4xba8g8?si=9ed0a53d14934618' },
    ],
  },
  {
    label: 'More',
    hover: 'more',
    items: [
      { label: 'Statement', to: '/statement/' },
      { label: 'Work with me', to: '/collaborate/' },
      { label: 'CV (PDF)', href: '/files/sinaida-krivchenko-cv.pdf', download: true },
      { label: 'Privacy', to: '/privacy/' },
      { label: 'Licensing', to: '/licensing/' },
      { label: 'For machines', to: '/machines/' },
      { label: 'View', toggle: true },
    ],
  },
];

const linkClass = 'block w-fit font-mono uppercase text-[14px] tracking-[0.15em] text-foreground/60 transition-colors hover:text-foreground focus-visible:text-foreground cursor-none';
// the held last screen wants width and height; phones keep the live layout
// and scroll on
const HELD = '(min-width: 768px) and (min-height: 560px)';

function FooterLink({ item }: { item: Item }) {
  const { mode, toggle } = useRenderMode();
  const { pathname } = useLocation();
  const label = item.label;
  if (item.toggle) {
    return (
      <button
        type="button"
        onClick={() => toggle()}
        data-ground-mask
        className={`${linkClass} text-left`}
        aria-label={`View: ${mode === 'full' ? 'Full' : 'Lite'}. Switch to ${mode === 'full' ? 'lite' : 'full'} mode`}
      >
        View: <span className="text-primary-legible">{mode === 'full' ? 'Full' : 'Lite'}</span>
      </button>
    );
  }
  if (item.to) {
    const to = item.to.startsWith('#') ? (pathname === '/' ? item.to : `/${item.to}`) : item.to;
    const active = !item.to.startsWith('#') && pathname.replace(/\/$/, '') === item.to.replace(/\/$/, '');
    return (
      <Link
        to={to}
        data-ground-mask
        aria-current={active ? 'page' : undefined}
        className={`${linkClass} ${active ? 'text-primary-legible' : ''}`}
      >
        {label}
      </Link>
    );
  }
  const external = item.href?.startsWith('http');
  return (
    <a
      href={item.href}
      {...(item.download ? { download: true } : {})}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      data-ground-mask
      className={linkClass}
    >
      {label}
      {external && <span className="sr-only"> (opens in a new tab)</span>}
    </a>
  );
}

const Plaque = () => (
  <p data-ground-mask className="w-fit max-w-xs font-mono uppercase text-[13px] tracking-[0.15em] leading-relaxed text-foreground/60">
    Sinaida Krivchenko<br />New media artist
  </p>
);

const BottomBar = () => (
  <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <span data-ground-mask className="footer-fine font-mono uppercase text-[12px] tracking-[0.15em] leading-relaxed text-foreground/60">
      Prague
      <br />
      © {new Date().getFullYear()} · Designed by Sinaida{'\u00a0'}Krivchenko
    </span>
    {/* The one line under the 16px floor (index.css): an
        inline size, since the floor clamps every text-[Npx] class below 16. */}
    <span data-ground-mask className="font-mono uppercase tracking-[0.15em] italic text-foreground/60" style={{ fontSize: 12 }}>
      <DataLeftBehind>Are we more than the data we leave behind?</DataLeftBehind>
    </span>
  </div>
);

// the footer's hovers: pointer or keyboard focus sets them, leaving
// clears them; in lite nothing listens
const hoverOn = (h: CityHover) =>
  h
    ? {
        onMouseEnter: () => cityBus.setHover(h),
        onMouseLeave: () => cityBus.setHover(null),
        onFocus: () => cityBus.setHover(h),
        onBlur: () => cityBus.setHover(null),
      }
    : {};

const toTop = (e: React.MouseEvent) => {
  if (window.location.pathname === '/') {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
};

// One footer on every page, in both modes. On the home page in full
// mode it is also the last screen of the flight: tall screens hold it still
// for CITY.runway screens while the camera dollies out of Contact and lowers
// its eyes, and it publishes that progress to the star field and Contact.
// Its pieces resolve out of dither as the scroll reaches them. Phones keep
// the live site's layout (two columns, More under them) and scroll on.
export default function Footer() {
  const [heartlineOpen, setHeartlineOpen] = useState(false);
  const { mode } = useRenderMode();
  const reduced = useReducedMotion();
  const { pathname } = useLocation();
  // full mode: the stars pour into the city under the footer on every page;
  // the home page also holds the last screen and dollies out of Contact
  const scene = mode === 'full' && !reduced;
  const flight = scene && pathname === '/';
  const rootRef = useRef<HTMLElement>(null);
  const brandRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // false while hydrating: the build-time render has no media queries
  const [roomy, setRoomy] = useState(() => !hydration.active && typeof window !== 'undefined' && window.matchMedia(HELD).matches);
  // every page closes with Contact, so every page, in both modes, holds the last
  // screen and dollies out of it like the home page; the galaxy flight and the
  // city under the footer stay full mode
  const held = !reduced && roomy;

  useEffect(() => {
    const mq = window.matchMedia(HELD);
    const on = () => setRoomy(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    cityBus.setHeld(held);
    return () => cityBus.setHeld(false);
  }, [held]);

  // logo, columns and the bottom line resolve out of dither: on the held
  // screen scrubbed by f; where the footer scrolls on (phones, other pages),
  // each piece as it comes up from the bottom of the screen, so no screen is
  // ever empty
  useEffect(() => {
    if (!scene) return;
    const groups = [[brandRef], [columnsRef], [barRef]];
    const levels = groups.map(() => -1);
    let raf = 0;
    const frame = () => {
      raf = 0;
      const f = cityBus.progress();
      const vh = window.innerHeight;
      groups.forEach((refs, i) => {
        const el = refs[0].current;
        // (and whole by the end of the page, wherever the last piece sits)
        const at = held || !el ? span(f, CITY.text[i]) : Math.max(span((vh - el.getBoundingClientRect().top) / vh, [0.02, 0.3]), span(f, [0.8, 1]));
        const k = Math.round(at * 16);
        if (k === levels[i]) return;
        levels[i] = k;
        refs.forEach((r) => r.current && ditherMask(r.current, k));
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
      groups.flat().forEach((r) => r.current && ditherMask(r.current, 16));
    };
  }, [scene, held]);

  useEffect(() => {
    const root = rootRef.current;
    if ((!scene && !held) || !root) return;
    // f: 0 as the footer comes in at the bottom of the screen, 1 at the end
    // of the page
    cityBus.setProgress(() => {
      const r = root.getBoundingClientRect();
      return Math.min(1, Math.max(0, (window.innerHeight - r.top) / Math.max(1, r.height)));
    });
    return () => cityBus.setProgress(null);
  }, [scene, held]);

  return (
    <footer
      ref={rootRef}
      data-city={flight ? '' : undefined}
      // held: the footer box is taller than the screen and sits above Contact,
      // so it lets clicks through too; only its frame and the game window take them
      className={held ? 'pointer-events-none relative z-10' : 'relative z-10'}
      style={held ? { height: `calc(100svh + ${CITY.runway * 100}svh)` } : undefined}
    >
      {heartlineOpen && <div className="pointer-events-auto"><HeartlineEasterEgg onClose={() => setHeartlineOpen(false)} /></div>}
      {/* held: the screen lets clicks through to Contact, receded above it.
          Not held, md+ keeps the top tight so the page's last screen shows
          LET'S TALK clear of the header. */}
      <div className={held ? 'pointer-events-none sticky top-0 flex h-svh flex-col justify-end overflow-hidden pb-8' : 'pb-8 pt-24 md:pt-8'}>
        <div className="site-frame pointer-events-auto">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-end lg:gap-8">
            <div ref={brandRef} className="lg:col-span-4">
              <div data-ground-mask className="w-fit" {...hoverOn('name')}><Logo onEcgClick={() => setHeartlineOpen(true)} onNameClick={toTop} /></div>
              <div className="mt-5"><Plaque /></div>
            </div>
            <Columns ref={columnsRef} className="grid grid-cols-2 items-start gap-8 md:grid-cols-3 md:items-end lg:col-span-7 lg:col-start-6" />
          </div>
          {/* phones: the live site's divider over the bottom line */}
          <div className="section-divider mb-8 mt-14 md:hidden" />
          <div ref={barRef} className="md:mt-10"><BottomBar /></div>
        </div>
      </div>
    </footer>
  );
}

const Columns = forwardRef<HTMLElement, { className: string }>(function Columns({ className }, ref) {
  return (
    <nav ref={ref} aria-label="Footer" className={className}>
      {COLUMNS.map((col) => (
        <div key={col.label} {...hoverOn(col.hover ?? null)}>
          <div data-ground-mask className="clinical-label mb-5 w-fit text-primary-legible">{col.label}</div>
          <div className="space-y-3.5">
            {col.items.map((item) => <FooterLink key={item.label} item={item} />)}
          </div>
        </div>
      ))}
    </nav>
  );
});

// Je suis le spectre d'une rose que tu portais hier au bal.
