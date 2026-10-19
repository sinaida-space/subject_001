// ── Case pages hydrate their build-time render (studio#16) ──
// main.tsx sets `active` right before hydrateRoot. React adopts the app
// shell first and the content inside App's <Suspense> in a later pass, so
// the signal that everything is adopted comes from inside that boundary
// (HydrationDone in App.tsx), not from the root.
//
// While `active`, anything that reads the browser during render starts from
// the value the build-time render used and corrects itself in an effect, and
// anything that writes to the DOM or to shared state waits for afterHydration.

let resolveDone: () => void = () => {};
const done = new Promise<void>((resolve) => {
  resolveDone = resolve;
});

export const hydration = {
  active: false,
  finish() {
    if (!hydration.active) return;
    hydration.active = false;
    resolveDone();
  },
};

/** Runs fn now, or once a hydrating page has adopted all of its markup. */
export function afterHydration(fn: () => void): void {
  if (hydration.active) void done.then(fn);
  else fn();
}
