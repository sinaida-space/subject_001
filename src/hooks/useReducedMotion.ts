import { useEffect, useState } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function readReduced(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(QUERY).matches;
}

/** Reactive prefers-reduced-motion hook that tracks OS accessibility changes. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(readReduced);

  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}
