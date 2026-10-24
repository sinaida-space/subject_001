/**
 * ObfuscatedMailto
 * Renders a mailto link that assembles the email address only at click time,
 * preventing the plain address from appearing in initial HTML or accessibility trees.
 */

// Sinaida's address, XOR-sealed and base64-encoded, so no part of it (name,
// provider, '@') is readable or greppable in the shipped bundle. Opened only
// on click. Seal a new address with the same key: btoa(xor(address, KEY)).
const SEALED = 'ABkLAh0WBF0DERYQGwozFwgCHR5LEB8I';
const KEY = 'spectre';

function unseal(sealed: string): string {
  return [...atob(sealed)]
    .map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ KEY.charCodeAt(i % KEY.length)))
    .join('');
}

interface ObfuscatedMailtoProps {
  label: string;
  className?: string;
  style?: React.CSSProperties;
  /**
   * Overrides the default (Sinaida's) address, as fragments joined at click time.
   * Fragments rather than a whole string on purpose: a complete address passed as
   * a prop stays out of the DOM but is still readable in plain text in the compiled
   * JS bundle, which is where scrapers look. Split it so no contiguous address exists
   * in the shipped output, e.g. ['name', '@', 'provider', '.com'].
   */
  addressParts?: string[];
  /** prefilled subject line */
  subject?: string;
  /** called with the assembled address as the mail app is asked to open */
  onOpen?: (address: string) => void;
  children?: React.ReactNode;
  onMouseEnter?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  onMouseLeave?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}

export default function ObfuscatedMailto({
  label,
  className,
  style,
  addressParts,
  subject,
  onOpen,
  children,
  onMouseEnter,
  onMouseLeave,
}: ObfuscatedMailtoProps) {
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    // Assemble address only on click, not on render
    const resolved = addressParts ? addressParts.join('') : unseal(SEALED);
    onOpen?.(resolved);
    window.location.href = `mailto:${resolved}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  };

  return (
    <a
      // Without JavaScript the link leads to the address written out in the
      // privacy policy's contact section.
      href="/privacy/#contact-me"
      onClick={handleClick}
      className={className}
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {children ?? label}
    </a>
  );
}
