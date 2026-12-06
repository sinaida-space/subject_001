// ── Single source of truth for service copy, consumed by ServicesTerminal
// (homepage) and Collaborate (/collaborate). Edit once, both surfaces update. ──
//
// Rule for this file: every `record` line states only
// what actually happened, in the same words the case study uses. "Prototyped"
// never becomes "installed".
//
// NBSP below is a non-breaking space, used after "and" and inside every project
// name so a title never breaks across two lines. It is a named constant rather
// than a literal character so it stays visible to whoever edits this next.

const NBSP = ' ';

export interface RecordPart {
  text: string;
  href?: string;
}

export interface Service {
  code: string;
  /** oversized display word shown on the homepage */
  word: string;
  title: string;
  description: string;
  /** one-line proof of work: a brief mention plus the linked project name */
  record: RecordPart[];
  brief: string;
  /** homepage line, much shorter than `description` (which /collaborate keeps) */
  short: string;
  /** homepage proof line: the project name links to /work/<project> */
  caption: { project: string; text: string };
}

export const SERVICES: Service[] = [
  {
    code: 'stage',
    word: 'STAGE',
    title: 'For musicians, dance & theater',
    description:
      'Audio-reactive stage visuals for a whole set, developed with the band or the creative team from the first concept to show day, with a fallback for every file.',
    record: [
      { text: 'A full set of audio-reactive projections, performed live with ' },
      { text: `Redkie${NBSP}Ptitsy`, href: '/work/redkie-ptitsy' },
      { text: ` at Sklad${NBSP}No.${NBSP}3, Moscow, March${NBSP}2026. Separately, ` },
      { text: `Ethereal${NBSP}Path`, href: '/work/ethereal-path' },
      { text: ` explores the${NBSP}body as the${NBSP}controller, an${NBSP}idea that grows out of${NBSP}dance.` },
    ],
    brief: 'Brief to show: send the setlist or the choreography notes, and the stage dimensions.',
    short: `Audio-reactive visuals built for${NBSP}the${NBSP}performers, with a${NBSP}fallback for${NBSP}every${NBSP}file.`,
    caption: { project: 'redkie-ptitsy', text: `audio-reactive visuals for${NBSP}an${NBSP}indie rock set, from concept to${NBSP}show` },
  },
  {
    code: 'web',
    word: 'SCREEN',
    title: 'For interactive web',
    description:
      'Sites and components that respond to the visitor. Real-time WebGL and shaders, camera and gesture control running on-device, generative sound. Delivered as a finished site, or as a single component handed to a team that already has developers.',
    record: [
      { text: 'Every interactive piece on this site was built this way, including ' },
      { text: `Wili’s${NBSP}Veil`, href: '/work/wilis-veil' },
      { text: ' and ' },
      { text: `Aether${NBSP}Currents`, href: '/work/aether-currents' },
      { text: '. All live, all open in the browser now.' },
    ],
    brief: 'Brief to launch: send the site you have, and what should happen when someone arrives.',
    short: `Digital experiences and${NBSP}living archives built with WebGL, generative sound and${NBSP}zero${NBSP}tracking.`,
    caption: { project: 'wilis-veil', text: `an${NBSP}1841 Paris opera house rebuilt as${NBSP}an${NBSP}interactive guide to${NBSP}Giselle` },
  },
  {
    code: 'venues',
    word: 'SPACE',
    title: 'For venues, brands & institutions',
    description:
      'Immersive installations and generative visual identities, adapted to the space they run in.',
    record: [
      { text: 'Prototyped as interactive projections for ' },
      { text: `The${NBSP}Eyes${NBSP}Chico`, href: '/work/the-eyes-chico' },
      { text: ' and ' },
      { text: `CONSPACE${NBSP}ROOMS`, href: '/work/conspace-rooms' },
      { text: `, Prague${NBSP}2026. Both web forms are finished and${NBSP}live.` },
    ],
    brief: 'Brief to show: send the space (photos/plans) and the occasion.',
    short: `Immersive installations that turn a${NBSP}collection, a${NBSP}venue or${NBSP}a${NBSP}brand into a${NBSP}world to${NBSP}walk${NBSP}through.`,
    caption: { project: 'conspace-rooms', text: `Alisa${NBSP}Feer’s artworks, turned into a${NBSP}world with its own lore, from concept to${NBSP}launch` },
  },
];
