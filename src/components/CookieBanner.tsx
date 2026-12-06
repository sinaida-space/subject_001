import { useState, useEffect, useRef } from 'react';
import { notifyCookieBannerAcknowledged, notifyCookieBannerAway } from '@/lib/cookieBannerVisibility';

// Bump this when the Privacy Policy's substance changes, so an acknowledgement
// recorded against an older disclosure can be told apart from one against the
// current text. Tracks the "last updated" date in PrivacyPolicy.tsx, with a
// suffix when the policy changes substantively more than once in a day.
//
// Matches the "last updated" date on the privacy page.
export const PRIVACY_POLICY_VERSION = '2026-11-29';

// Removes the stored acknowledgement and reloads so the notice shows again.
// Guarded in a try/catch: Safari private mode throws on localStorage access.
export function resetStorageNotice() {
  try {
    localStorage.removeItem('cookie-consent');
  } catch {
    // localStorage unavailable (e.g. Safari private mode) — nothing to clear.
  }
  window.location.reload();
}

const CookieBanner = () => {
  const [isVisible, setIsVisible] = useState(false);
  // The notice is informational (no choice is asked, nothing non-essential is
  // stored), so any sign of the visitor moving through the page is enough to
  // move it out of the way: a scroll, the mouse travelling over the page, a
  // touch or a key outside the notice.
  const [away, setAway] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isVisible || away) return;
    const goAway = () => {
      setAway(true);
      notifyCookieBannerAway();
    };
    const outside = (e: Event) => !bannerRef.current?.contains(e.target as Node);
    // Capture phase, on document: also catches a scroll inside a nested
    // scroller, and reads every place a mobile browser may report the offset.
    const onScroll = () => {
      const y = window.scrollY || document.scrollingElement?.scrollTop || document.body.scrollTop || 0;
      if (y > 24) goAway();
    };
    // Real travel only: a resting cursor, or a jitter of a few px, keeps it.
    let travel = 0;
    let last: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !outside(e)) return;
      if (last) travel += Math.hypot(e.clientX - last.x, e.clientY - last.y);
      last = { x: e.clientX, y: e.clientY };
      if (travel > 40) goAway();
    };
    const onPress = (e: Event) => {
      if (e instanceof KeyboardEvent && ['Tab', 'Shift', 'Escape', 'Alt', 'Control', 'Meta'].includes(e.key)) return;
      if (outside(e)) goAway();
    };
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('touchstart', onPress, { passive: true });
    document.addEventListener('keydown', onPress);
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('touchstart', onPress);
      document.removeEventListener('keydown', onPress);
    };
  }, [isVisible, away]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('cookie-consent');
      if (!stored) {
        setIsVisible(true);
        return;
      }
      // Show the notice again when it was acknowledged against an older
      // version of the policy. Anything unparseable (hand-edited, or a bare
      // string) counts as not acknowledged.
      const record = JSON.parse(stored) as { policyVersion?: unknown };
      if (record?.policyVersion !== PRIVACY_POLICY_VERSION) {
        setIsVisible(true);
      }
    } catch {
      // localStorage unavailable, or a malformed record: show the notice.
      setIsVisible(true);
    }
  }, []);

  const handleAcknowledge = () => {
    try {
      localStorage.setItem('cookie-consent', JSON.stringify({
        choice: 'acknowledged',
        timestamp: new Date().toISOString(),
        policyVersion: PRIVACY_POLICY_VERSION,
      }));
    } catch {
      // localStorage unavailable — the notice will simply reappear next visit.
    }
    setIsVisible(false);
    notifyCookieBannerAcknowledged();
  };

  if (!isVisible) return null;

  return (
    <div
      ref={bannerRef}
      role="region"
      aria-label="Cookie notice"
      className={`notice-surface fixed bottom-0 left-0 right-0 z-50 py-2.5 sm:py-4 ${away ? 'notice-surface--away' : ''}`}
    >
      {/* Same container and gutter as Footer.tsx, so the notice's text starts
          on the site's own left edge instead of a narrower one of its own. */}
      <div className="site-frame">
        {/* One row on phones so the notice stays compact at the bottom edge. */}
        <div className="flex flex-row items-center justify-between gap-4">
          <p className="font-clinical text-xs text-muted-foreground">
            No tracking cookies. Aggregate visit statistics only.{' '}
            <a
              href="/privacy/"
              className="underline transition-colors"
            >
              Privacy Policy
            </a>
          </p>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleAcknowledge}
              className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-md border border-border bg-background px-3 font-clinical text-xs font-medium uppercase tracking-widest text-foreground ring-offset-background transition-colors hover:bg-accent/10 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              GOT IT
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CookieBanner;
