import { useEffect, useState } from 'react';
import { contactAddress } from '@/lib/contactAddress';
import DitherText from './DitherText';

const linkFocus = 'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-[#ff1a1a] focus-visible:outline-offset-2';

// Writes to the clipboard. navigator.clipboard needs a secure origin, so the
// old textarea copy stands in where it is missing (plain-http previews).
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // falls through to the textarea
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  return ok;
}

// The two ways in under LET'S TALK: write, or book a call. COPY EMAIL puts the
// address on the clipboard and never on the page, so neither scrapers nor
// visitors see it; the line beside the buttons says what to do next. Opening a
// mail app was dropped: on desktops most people write from webmail, and a mail
// app opening unasked is what they hate. Only if the copy fails does the
// address show, so nobody is left without it. Without JavaScript the link leads
// to the address written out in the privacy policy.
export default function ContactLinks() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(false), 2500);
    return () => window.clearTimeout(t);
  }, [flash]);
  const onCopy = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const ok = await copyText(contactAddress());
    setState(ok ? 'copied' : 'failed');
    setFlash(ok);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-4">
      <a
        href="/privacy/#contact-me"
        role="button"
        onClick={onCopy}
        className={`font-mono text-[12px] uppercase tracking-[0.15em] px-6 py-3 transition-all duration-300 cursor-pointer select-none ${linkFocus}`}
        style={{
          border: '1px solid hsl(var(--sinaida-red))',
          color: 'hsl(var(--primary-legible))',
          background: 'hsl(var(--sinaida-red) / 0.06)',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.background = 'hsl(var(--primary-legible))';
          e.currentTarget.style.color = '#000';
        }}
        onMouseLeave={e => {
          e.currentTarget.style.background = 'hsl(var(--sinaida-red) / 0.06)';
          e.currentTarget.style.color = 'hsl(var(--primary-legible))';
        }}
      >
        {flash ? 'Copied ✓' : 'Copy email'}
      </a>
      <a
        href="https://calendly.com/sinaida"
        target="_blank"
        rel="noopener"
        className={`font-mono text-[13px] text-foreground/60 transition-colors hover:text-primary-legible ${linkFocus}`}
      >
        Book a call ↗
      </a>
      <span role="status" className="font-mono text-[13px]">
        {state === 'copied' && <DitherText text="Copied. Open your mail, paste it in, and say hello." className="text-foreground" />}
        {state === 'failed' && <DitherText text={contactAddress()} className="select-all text-foreground" />}
      </span>
    </div>
  );
}
