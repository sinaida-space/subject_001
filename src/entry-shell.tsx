// ── Build-time static render of the first screen ──
// Built with `vite build --ssr` and run by scripts/prerender-shell.mjs, which
// injects the markup into dist/index.html's #root. Mirrors the top of
// pages/Index.tsx (wrapper, header, hero) so the swap to the live app is
// invisible. Never shipped to the browser.

import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { AppRoutes } from '@/App';
import Header from '@/components/Header';
import HeroLetters from '@/components/HeroLetters';
import { RenderModeProvider } from '@/hooks/useRenderMode';
import WorkCase from '@/pages/WorkCase';
import { PROJECTS } from '@/data/projects';

export { resolveRenderMode } from '@/lib/resolveRenderMode';

export function renderShell(): string {
  return renderToStaticMarkup(
    <RenderModeProvider initialMode="full">
      <StaticRouter location="/">
        <div className="relative min-h-screen bg-background">
          <Header />
          <main id="main-content" tabIndex={-1}>
            <div className="shell-hold" data-shell-hero="">
              <HeroLetters />
            </div>
            {/* The live page is many screens tall. Without this the shell
                has no scrollbar, and where scrollbars take layout width
                (Windows, Linux) the hero would jump sideways on handoff. */}
            <div style={{ height: '100vh' }} aria-hidden="true" />
          </main>
        </div>
      </StaticRouter>
    </RenderModeProvider>,
  );
}

// Case pages (studio#16): the whole case renders at build time, so the hero
// still is in the HTML and LCP no longer waits for the main bundle. Unlike
// the homepage, main.tsx hydrates this markup instead of replacing it, so it
// is the app's own tree (AppRoutes, as App renders it) through renderToString,
// with the hydration markers React needs.
export const caseIds = PROJECTS.filter((p) => p.caseStudy).map((p) => p.id);

export function renderCase(id: string): string {
  return renderToString(
    <RenderModeProvider initialMode="full">
      <StaticRouter location={`/work/${id}/`}>
        <AppRoutes workCase={WorkCase} />
      </StaticRouter>
    </RenderModeProvider>,
  );
}
