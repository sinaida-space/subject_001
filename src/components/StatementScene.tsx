import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roomBus, type Box, type FinalBox } from '@/lib/roomBus';

// The Statement, told by one set of points. Each beat has its scene, and the
// same points travel from one to the next as the reader scrolls:
//
//   title     the word STATEMENT, written in stars
//   lead      the word comes apart and settles into a world whose surface is
//             written in the word "light" in six scripts; as it forms it
//             glows a little and sends out a few rays, turning to the light
//   1         the world opens: each line of script unrolls and the sphere
//             bends flat into one sheet of light words over the whole screen,
//             and paragraph 1 grows out of it
//   2         the letters regroup as a network: a neuron branching on one
//             side, circuit traces on the other, growing towards each other
//   synapse   one join, close: the circuit's terminal, the gap, the neuron's
//             spine; while the reader scrolls, the signal crosses (one red)
//   3         the points gather into the lines of the closing paragraph,
//             which then appears as text
//   cases     the text comes apart once more and draws the cases
//
// The camera only dollies straight ahead, in step with the text, so the
// reader flies towards each paragraph. No clock: the scroll is the only input,
// the scene holds still when the reader does, and scrolling back plays it in
// reverse. Fades are ordered dither, the glow is a soft core per point.

const N = 9000;
const STEP_Z = 1; // the camera's dolly per beat, world units
const FOV = 50;
const CAM_Z = 6;
// beats of the story, as in StatementRoom
const SYNAPSE = 4;
const CLOSING = 5;
const CASES = 6;
// share of a beat that holds still, as in StatementRoom
const HOLD = 0.55;

// "light" in six scripts, the words the world is written in
const WORDS = ['light', 'свет', '光', 'ضوء', 'प्रकाश', 'φως'];
const ATLAS = 16; // atlas cells per side
const BLANK = ATLAS * ATLAS - 1; // an empty cell: the space between words
// a letter cell on the world, in CSS px, seen at the lead
const LETTER_PX = 20;

const BAYER_GLSL = /* glsl */ `
  float bayer(vec2 p) {
    vec2 q = mod(floor(p), 4.0);
    float i = q.x + q.y * 4.0;
    // 4x4 Bayer matrix, row by row
    float m = i < 1.0 ? 0.0 : i < 2.0 ? 8.0 : i < 3.0 ? 2.0 : i < 4.0 ? 10.0 :
              i < 5.0 ? 12.0 : i < 6.0 ? 4.0 : i < 7.0 ? 14.0 : i < 8.0 ? 6.0 :
              i < 9.0 ? 3.0 : i < 10.0 ? 11.0 : i < 11.0 ? 1.0 : i < 12.0 ? 9.0 :
              i < 13.0 ? 15.0 : i < 14.0 ? 7.0 : i < 15.0 ? 13.0 : 5.0;
    return (m + 0.5) / 16.0;
  }
`;

const VERT = /* glsl */ `
  attribute vec2 aRing;   // the point's place on the world: angle round, latitude
  attribute vec3 aNet;
  attribute vec3 aSyn;    // its place in the synapse (where a signal starts)
  attribute vec3 aSynEnd; // where a signal arrives (= aSyn for the rest)
  attribute vec3 aText;
  attribute vec3 aCases;
  attribute vec4 aMeta;   // seed, grow, glyph cell (0: not a letter), synapse kind
  attribute float aDelay; // when a signal sets off, through the synapse's hold
  uniform float uBeat;
  uniform float uSynT;
  uniform float uPx;
  uniform float uProj;
  uniform float uLetter;
  uniform vec3 uSphereAt;
  uniform float uRadius;
  varying float vGlyph;
  varying float vGlyphness;
  varying float vLight;
  varying float vVis;
  varying float vRed;

  float smoother(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
  // a transition between beats a and b; each point keeps its own moment inside it
  float win(float a, float b, float lag) { return smoother((uBeat - a - lag * (b - a) * 0.4) / ((b - a) * 0.6)); }

  void main() {
    float seed = aMeta.x, grow = aMeta.y, glyph = aMeta.z, kind = aMeta.w;
    float letter = step(0.5, glyph);
    vec3 dust = normalize(vec3(fract(seed * 91.7) - 0.5, fract(seed * 47.3) - 0.5, fract(seed * 13.1) - 0.5));

    // the world forms and turns to the light, then opens
    float form = smoother((uBeat - 0.05) / 0.9);
    float open = smoother((uBeat - 1.1) / 0.8);

    // each line of script is a ring of the sphere; opening unrolls it about its
    // front point, the curvature falling to nothing, and the latitudes spread
    // evenly, so the sphere bends into a flat sheet of lines
    float theta = aRing.x, phi = aRing.y;
    float r = uRadius * cos(phi);
    float s = r * (theta - 4.712389);
    float rho = r / max(1.0 - open, 0.002);
    float a = s / max(rho, 1e-4);
    float spread = mix(cos(phi), 1.0, open);
    vec3 v = vec3(rho * sin(a), mix(uRadius * sin(phi), uRadius * phi, open), rho * cos(a) - rho + mix(r, uRadius, open));
    vec3 n = vec3(sin(a) * spread, mix(sin(phi), 0.0, open), cos(a) * spread);
    float turn = (1.0 - form) * 2.2;
    float c = cos(turn), sn = sin(turn);
    v = vec3(c * v.x + sn * v.z, v.y, -sn * v.x + c * v.z);
    n = vec3(c * n.x + sn * n.z, n.y, -sn * n.x + c * n.z);
    vec3 world = mix(uSphereAt, vec3(0.0, 0.0, uSphereAt.z), open) + v;

    // dawn sweeps round from behind and settles at the upper left
    float la = 4.64 - 2.4 * form;
    vec3 L = normalize(vec3(cos(la) * 0.85, 0.45, sin(la) * 0.85));
    float day = smoothstep(-0.25, 0.5, dot(n, L));
    // the far side is not drawn, so the letters never read mirrored
    float facing = smoothstep(-0.05, 0.25, n.z);
    float worldLight = mix((0.18 + 0.82 * day) * facing, 1.0, open);
    // the sheet steps back behind paragraph 1
    worldLight *= 1.0 - 0.74 * smoother((uBeat - 1.5) / 0.35);

    // the synapse: a signal leaves the terminal, crosses the gap and lands
    float t = smoother((uSynT * 1.6 - aDelay) / 0.45);
    vec3 syn = mix(aSyn, aSynEnd, t);
    syn.y += sin(t * 3.14159) * 0.05 * (fract(seed * 7.3) - 0.5);

    float m1 = win(0.05, 0.95, seed);
    float m3 = win(2.1, 2.95, grow);
    float m4 = win(3.08, 3.92, seed);
    float m5 = win(4.1, 4.86, seed);
    float m6 = win(5.1, 5.85, seed);

    vec3 p = position;
    p = mix(p, world, m1) + dust * 0.6 * sin(3.14159 * m1);
    p = mix(p, aNet, m3) + dust * 0.25 * sin(3.14159 * m3);
    p = mix(p, syn, m4) + dust * 0.3 * sin(3.14159 * m4);
    p = mix(p, aText, m5) + dust * 0.15 * sin(3.14159 * m5);
    p = mix(p, aCases, m6) + dust * 0.2 * sin(3.14159 * m6);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // letters on the world and the sheet, stars everywhere else
    float worldness = m1 * (1.0 - m3);
    vGlyphness = smoothstep(0.35, 0.9, m1) * (1.0 - m3) * letter;
    vGlyph = glyph;
    // only the letters write the world; the rest wait dark for the network
    vLight = mix(1.0, worldLight * letter, worldness);

    // in the synapse: signals bright while they cross and as they land, the
    // spine's receiving edge lights as they arrive
    float synapse = m4 * (1.0 - m5);
    float signal = step(1.5, kind) * step(kind, 3.5);
    vLight += synapse * signal * (0.6 * sin(t * 3.14159) + 0.9 * smoother((t - 0.92) / 0.08) * (1.0 - smoother((uSynT - 0.97) / 0.03)));
    vLight += synapse * step(3.5, kind) * 0.9 * smoother((uSynT * 1.6 - 0.5) / 0.6);
    // one signal is red
    vRed = synapse * step(2.5, kind) * step(kind, 3.5);

    // the points give way to the closing text, take over again, and give way
    // to the cases
    vVis = 1.0 - smoother((uBeat - 4.87) / 0.06) + smoother((uBeat - 5.02) / 0.06) - smoother((uBeat - 5.86) / 0.08);

    // a letter keeps its true size on the world, as if printed on it
    float letterSize = uLetter * uProj / max(-mv.z, 0.2);
    float size = mix(5.0 * uPx, letterSize, m1);
    size = mix(size, 3.6 * uPx, m3);
    size = mix(size, mix(3.0, 9.0, signal) * uPx, m4);
    size = mix(size, 2.4 * uPx, m5);
    size = mix(size, 2.2 * uPx, m6);
    gl_PointSize = size * mix(0.85 + 0.3 * min(vLight, 1.0), 1.0, vGlyphness);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uColor;
  uniform vec3 uRed;
  varying float vGlyph;
  varying float vGlyphness;
  varying float vLight;
  varying float vVis;
  varying float vRed;
  ${BAYER_GLSL}
  void main() {
    // fades are a pattern of whole pixels, never a blur
    if (vVis < bayer(gl_FragCoord.xy)) discard;
    vec2 d = gl_PointCoord - 0.5;
    float star = exp(-dot(d, d) * 16.0);
    vec2 cell = vec2(mod(vGlyph, ${ATLAS}.0), floor(vGlyph / ${ATLAS}.0));
    vec2 uv = vec2((cell.x + gl_PointCoord.x) / ${ATLAS}.0, 1.0 - (cell.y + gl_PointCoord.y) / ${ATLAS}.0);
    float glyph = texture2D(uAtlas, uv).a;
    float a = mix(star, glyph, vGlyphness) * vLight;
    if (a < 0.03) discard;
    vec3 col = mix(uColor, uRed, vRed);
    gl_FragColor = vec4(col * a, a);
  }
`;

// the light the world gives as it forms: a little glow at its edge and a few
// rays on the lit side, each appearing at its own moment; dithered in steps
const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GLOW_FRAG = /* glsl */ `
  uniform float uGlow;
  uniform float uRays;
  uniform vec3 uColor;
  varying vec2 vUv;
  ${BAYER_GLSL}
  float hash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
  void main() {
    vec2 q = (vUv - 0.5) * 6.0; // in radii of the world
    float d = length(q);
    float ang = atan(q.y, q.x);
    float halo = exp(-pow(max(d - 1.0, 0.0) * 2.4, 2.0)) * smoothstep(0.7, 1.0, d);
    float rays = 0.0;
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      // aimed round the upper left, where the light comes from
      float aim = 2.3 + (hash(fi + 1.0) - 0.5) * 2.8;
      float on = clamp((uRays - 0.15 - fi * 0.08) / 0.25, 0.0, 1.0);
      float len = 0.9 + hash(fi + 7.0) * 1.1;
      float da = abs(mod(ang - aim + 3.14159, 6.28318) - 3.14159);
      // a beam of even width, fading along its length
      float beam = exp(-pow(da * d / (0.035 + 0.02 * hash(fi + 3.0)), 2.0));
      rays += on * beam * smoothstep(0.98, 1.08, d) * (1.0 - smoothstep(1.0, 1.0 + len, d));
    }
    float a = (halo * 0.32 + rays * 0.3) * uGlow;
    a = floor(a * 6.0 + bayer(gl_FragCoord.xy)) / 6.0;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

const smootherJs = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * c * (c * (c * 6 - 15) + 10);
};

/** the glyph atlas: each word is drawn whole (so scripts keep their joins)
 * across as many cells as it needs, then cut into cells; the cells of a word
 * stand side by side on the world and read as the word again */
function makeAtlas() {
  const cell = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = ATLAS * cell;
  const ctx = cv.getContext('2d');
  const sequence: number[] = [];
  if (ctx) {
    const font = `500 44px system-ui, 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Arabic', sans-serif`;
    let k = 1;
    for (const word of WORDS) {
      ctx.font = font;
      const n = Math.max(1, Math.ceil((ctx.measureText(word).width + 10) / cell));
      const strip = document.createElement('canvas');
      strip.width = n * cell;
      strip.height = cell;
      const sc = strip.getContext('2d');
      if (!sc) continue;
      sc.font = font;
      sc.fillStyle = '#fff';
      sc.textAlign = 'center';
      sc.textBaseline = 'middle';
      sc.fillText(word, strip.width / 2, cell / 2 + 2);
      for (let j = 0; j < n; j++, k++) {
        ctx.drawImage(strip, j * cell, 0, cell, cell, (k % ATLAS) * cell, Math.floor(k / ATLAS) * cell, cell, cell);
        sequence.push(k);
      }
      sequence.push(BLANK);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { tex, sequence };
}

// deterministic noise, so every visit shows the same scene
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** the screen (CSS px) as a plane CAM_Z units in front of the camera */
function screenPlane(width: number, height: number) {
  const visH = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * CAM_Z;
  const visW = visH * (width / height);
  return {
    visW,
    visH,
    at: (px: number, py: number) => [(px / width - 0.5) * visW, (0.5 - py / height) * visH] as const,
  };
}

/** text drawn on a screen-sized canvas, sampled into points (screen px) */
function sampleText(draw: (ctx: CanvasRenderingContext2D) => void, width: number, height: number, step: number) {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const ctx = cv.getContext('2d');
  if (!ctx) return [] as [number, number][];
  ctx.fillStyle = '#fff';
  draw(ctx);
  const data = ctx.getImageData(0, 0, width, height).data;
  const pts: [number, number][] = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (data[(y * width + x) * 4 + 3] > 110) pts.push([x, y]);
    }
  }
  return pts;
}

/** exactly N of them: a spread subset, or repeats with a little jitter */
function toN(pts: [number, number][], rand: () => number) {
  const out: [number, number][] = [];
  if (!pts.length) return Array.from({ length: N }, () => [0, 0] as [number, number]);
  for (let i = 0; i < N; i++) {
    const many = pts.length >= N;
    const [x, y] = pts[many ? Math.floor((i * pts.length) / N) : Math.floor(rand() * pts.length)];
    out.push(many ? [x, y] : [x + (rand() - 0.5) * 0.6, y + (rand() - 0.5) * 0.6]);
  }
  return out;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

type NetPoint = [number, number, number, number, number]; // x, y, z, grow, spark

/** the network: a neuron branching on the left, circuit traces on the right,
 * and the bridges where they meet. Each point knows how late it grows and
 * whether it is a synapse (2 marks the one red join). */
function buildNetwork(rand: () => number, cx: number, cy: number, z: number, span: number) {
  const pts: NetPoint[] = [];
  const soma = [cx - span * 0.55, cy + span * 0.05];
  const tips: [number, number][] = [];
  // dendrites: curving branches that split, finer as they go
  const branch = (x: number, y: number, ang: number, len: number, depth: number, g0: number) => {
    const steps = Math.max(6, Math.round(len * 60));
    let px = x, py = y, a = ang;
    for (let i = 0; i < steps; i++) {
      a += (rand() - 0.5) * 0.25;
      px += (Math.cos(a) * len) / steps;
      py += (Math.sin(a) * len) / steps;
      pts.push([px, py, z + (rand() - 0.5) * 0.3, g0 + (i / steps) * 0.3, 0]);
    }
    if (depth > 0) {
      branch(px, py, a + 0.5 + rand() * 0.3, len * 0.68, depth - 1, g0 + 0.3);
      branch(px, py, a - 0.5 - rand() * 0.3, len * 0.68, depth - 1, g0 + 0.3);
    } else tips.push([px, py]);
  };
  // the soma itself, a small dense knot
  for (let i = 0; i < 260; i++) {
    const th = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * span * 0.06;
    pts.push([soma[0] + Math.cos(th) * rr, soma[1] + Math.sin(th) * rr, z, 0, 0]);
  }
  const primaries = 5;
  for (let b = 0; b < primaries; b++) {
    const ang = -1.1 + (2.2 * b) / (primaries - 1) + (rand() - 0.5) * 0.2;
    branch(soma[0], soma[1], ang, span * 0.28, 2, 0);
  }
  // a chip on the right, its outline in points
  const chip = [cx + span * 0.62, cy];
  const chipH = span * 0.5, chipW = span * 0.16;
  for (let i = 0; i < 420; i++) {
    const u = rand();
    const vertical = rand() < 0.5;
    const x = chip[0] + (vertical ? (u < 0.5 ? -chipW : chipW) : (u - 0.5) * 2 * chipW);
    const y = chip[1] + (vertical ? (rand() - 0.5) * 2 * chipH : rand() < 0.5 ? -chipH : chipH);
    pts.push([x, y, z, 0, 0]);
  }
  const seg = (x0: number, y0: number, x1: number, y1: number, g0: number, g1: number) => {
    const n = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0) * 70));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z, g0 + (g1 - g0) * t, 0]);
    }
  };
  // traces from the chip to the outermost dendrite tips: straight runs, 45 degree bends
  const reach = tips.slice().sort((a, b) => b[0] - a[0]).slice(0, 9);
  reach.forEach((tip, k) => {
    const sy = chip[1] - chipH + ((k + 0.5) / reach.length) * chipH * 2;
    const sx = chip[0] - chipW;
    const bendX = sx - span * (0.12 + 0.05 * (k % 3));
    const midX = bendX - Math.abs(tip[1] - sy);
    const endX = Math.max(tip[0] + span * 0.06, midX - span * 0.05);
    seg(sx, sy, bendX, sy, 0, 0.3);
    seg(bendX, sy, midX, tip[1], 0.3, 0.6);
    seg(midX, tip[1], endX, tip[1], 0.6, 0.9);
    // the bridge to the tip grows last, and a synapse lights at the join
    seg(endX, tip[1], tip[0], tip[1], 1.0, 1.15);
    for (let i = 0; i < 24; i++) pts.push([tip[0] + (rand() - 0.5) * 0.04, tip[1] + (rand() - 0.5) * 0.04, z, 1.15, k === 0 ? 2 : 1]);
  });
  return pts;
}


type SynPoint = [number, number, number]; // x, y (screen px), kind
const SIGNALS = 36;

/** one synapse, close, in screen px: on the left the neuron's dendrite and the
 * spine at its end, whose right edge receives; on the right a circuit trace
 * running into a round terminal pad full of vesicles; between them the gap.
 * Kinds: 0 structure, 4 the receiving edge. Signals are made separately. */
function buildSynapse(rand: () => number, W: number, H: number) {
  const pts: SynPoint[] = [];
  const cx = W * 0.5, cy = H * 0.52, u = Math.min(H * 0.36, W * 0.2);
  const line = (x0: number, y0: number, x1: number, y1: number, kind = 0, step = 2.2) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, kind]);
  };
  const arc = (x: number, y: number, rad: number, a0: number, a1: number, kind = 0, step = 2.2) => {
    const n = Math.max(6, Math.round((Math.abs(a1 - a0) * rad) / step));
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad, kind]);
    }
  };
  // the dendrite, a soft tube coming in from the left, with two side branches
  const shaft = (x: number) => cy + 0.18 * u + Math.sin((x - cx) / (0.5 * u)) * 0.05 * u;
  for (let x = cx - 1.9 * u; x <= cx - 0.5 * u; x += 2.2) {
    pts.push([x, shaft(x) - 0.08 * u, 0], [x, shaft(x) + 0.08 * u, 0]);
  }
  line(cx - 1.4 * u, shaft(cx - 1.4 * u) - 0.08 * u, cx - 1.7 * u, cy - 0.45 * u);
  line(cx - 1.1 * u, shaft(cx - 1.1 * u) + 0.08 * u, cx - 1.35 * u, cy + 0.7 * u);
  // the spine: a thin neck rising from the shaft into a round head
  const head = [cx - 0.24 * u, cy] as const;
  const hr = 0.16 * u;
  line(cx - 0.62 * u, shaft(cx - 0.62 * u) - 0.08 * u, head[0] - hr * 0.8, head[1] + hr * 0.45);
  line(cx - 0.5 * u, shaft(cx - 0.5 * u) - 0.08 * u, head[0] - hr * 0.55, head[1] + hr * 0.8);
  arc(head[0], head[1], hr, 0.75, Math.PI * 2 - 0.75);
  // its receiving edge, dense, facing the gap
  for (let k = 0; k < 4; k++) arc(head[0], head[1], hr - k * 1.6, -0.75, 0.75, 4, 1.4);
  // the terminal: a round pad with a ring inside, fed by a trace from the right
  const pad = [cx + 0.34 * u, cy] as const;
  const pr = 0.22 * u;
  arc(pad[0], pad[1], pr, 0, Math.PI * 2);
  arc(pad[0], pad[1], pr * 0.55, 0, Math.PI * 2, 0, 3);
  const ty = cy - 0.42 * u;
  for (const off of [-0.04 * u, 0.04 * u]) {
    line(cx + 1.9 * u, ty + off, cx + 0.95 * u, ty + off);
    line(cx + 0.95 * u, ty + off, pad[0] + pr * 0.7 + off, pad[1] - pr * 0.7 + off);
  }
  // a second trace leaving downwards, so it reads as a circuit
  line(pad[0] + pr * 0.2, pad[1] + pr, pad[0] + pr * 0.2, cy + 0.6 * u);
  line(pad[0] + pr * 0.2, cy + 0.6 * u, cx + 1.6 * u, cy + 0.6 * u);
  // vesicles waiting near the gap side of the pad
  for (let k = 0; k < 9; k++) {
    const a = Math.PI * (0.65 + rand() * 0.7), rr = pr * (0.25 + rand() * 0.55);
    arc(pad[0] + Math.cos(a) * rr, pad[1] + Math.sin(a) * rr, 0.035 * u, 0, Math.PI * 2, 0, 1.8);
  }
  // signals: from the pad's gap side to the receiving edge
  const signals: [number, number, number, number, number, number][] = []; // sx, sy, ex, ey, delay, kind
  for (let k = 0; k < SIGNALS; k++) {
    const ay = (rand() - 0.5) * 1.2;
    const sx = pad[0] - pr * (0.55 + rand() * 0.3), sy = pad[1] + ay * pr * 0.6;
    const ea = (rand() - 0.5) * 1.3;
    const ex = head[0] + Math.cos(ea) * (hr + 2), ey = head[1] + Math.sin(ea) * (hr + 2);
    const red = k === Math.floor(SIGNALS / 2);
    signals.push([sx, sy, ex, ey, red ? 0.55 : rand() * 1.1, red ? 3 : 2]);
  }
  return { pts, signals };
}

/** the cases in points: each square's outline, and a sparse dither inside */
function sampleTiles(tiles: Box[]) {
  const pts: [number, number][] = [];
  const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (const t of tiles) {
    for (let x = 0; x <= t.w; x += 2) pts.push([t.x + x, t.y], [t.x + x, t.y + t.h]);
    for (let y = 0; y <= t.h; y += 2) pts.push([t.x, t.y + y], [t.x + t.w, t.y + y]);
    for (let y = 3; y < t.h; y += 5) {
      for (let x = 3; x < t.w; x += 5) {
        if (m[((y / 5) & 3) * 4 + ((x / 5) & 3)] < 4) pts.push([t.x + x, t.y + y]);
      }
    }
  }
  return pts;
}

function Story() {
  const { camera, invalidate, gl, size } = useThree();
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState<FinalBox | null>(roomBus.finalBox);
  const [tiles, setTiles] = useState<Box[]>(roomBus.tiles);
  useEffect(() => {
    document.fonts.ready.then(() => setReady(true));
    const sync = () => {
      setBox(roomBus.finalBox);
      setTiles(roomBus.tiles);
    };
    roomBus.listeners.add(sync);
    return () => void roomBus.listeners.delete(sync);
  }, []);

  const atlas = useMemo(() => makeAtlas(), []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uBeat: { value: 0 },
          uSynT: { value: 0 },
          uPx: { value: gl.getPixelRatio() },
          uProj: { value: 1 },
          uLetter: { value: 0.1 },
          uSphereAt: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uAtlas: { value: atlas.tex },
          uColor: { value: new THREE.Color('#f2efe9') },
          uRed: { value: new THREE.Color('#ff2a1f') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [gl, atlas],
  );
  const glow = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: { uGlow: { value: 0 }, uRays: { value: 0 }, uColor: { value: new THREE.Color('#f2efe9') } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  // the world keeps to the right of the text column, whole on any width
  const sphere = useMemo(() => {
    const { visW, visH } = screenPlane(size.width, size.height);
    return { at: new THREE.Vector3(visW * 0.24, -0.1, -STEP_Z), radius: Math.min(1.5, visW * 0.16, visH * 0.3) };
  }, [size.width, size.height]);

  const geometry = useMemo(() => {
    if (!ready || !box) return null;
    const rand = rng(11);
    const W = Math.round(size.width), H = Math.round(size.height);
    const plane = screenPlane(W, H);
    const { visW, visH } = plane;

    // title: STATEMENT across the top, in the display face, under the Back link
    const titlePx = Math.min(W * 0.11, 180);
    const word = toN(
      sampleText((ctx) => {
        ctx.font = `${titlePx}px 'Geist Pixel', monospace`;
        ctx.textBaseline = 'top';
        ctx.fillText('STATEMENT', W * 0.05, Math.max(H * 0.2, roomBus.titleY));
      }, W, H, 3),
      rand,
    );
    // closing paragraph: the same lines the page will show
    const fontPx = parseFloat(box.font.split(' ')[1]) || 24;
    const text = toN(
      sampleText((ctx) => {
        ctx.font = box.font;
        if (box.letterSpacing !== 'normal') (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = box.letterSpacing;
        ctx.textBaseline = 'top';
        wrapLines(ctx, box.text, box.width).forEach((line, i) =>
          ctx.fillText(line, box.x, box.y + i * box.lineHeight + (box.lineHeight - fontPx) / 2),
        );
      }, W, H, 2),
      rand,
    );
    const cases = toN(tiles.length ? sampleTiles(tiles) : [[W / 2, H / 2]], rand);

    const { at: sphereAt, radius } = sphere;
    material.uniforms.uSphereAt.value.copy(sphereAt);
    material.uniforms.uRadius.value = radius;
    // a letter cell, sized to LETTER_PX on the world's front at the lead
    const front = CAM_Z - STEP_Z - (sphereAt.z + radius);
    const letter = (LETTER_PX / H) * 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * front;
    material.uniforms.uLetter.value = letter;

    // the lines of script round the world, each ring as many cells as fit
    const ring: [number, number, number][] = []; // theta, phi, glyph
    const seq = atlas.sequence;
    const rows = Math.max(6, Math.floor((Math.PI * radius * 0.86) / (letter * 1.75)));
    for (let j = 0; j < rows; j++) {
      const phi = Math.PI * 0.43 * (2 * (j / (rows - 1)) - 1);
      const count = Math.floor((2 * Math.PI * radius * Math.cos(phi)) / letter);
      const offset = Math.floor(rand() * seq.length);
      // increasing theta runs left to right across the front (theta = 3pi/2)
      for (let k = 0; k < count; k++) ring.push([Math.PI / 2 + ((k + 0.5) * 2 * Math.PI) / count, phi, seq[(k + offset) % seq.length]]);
    }
    // which points write the world: an even pick from all over the title
    const order = Array.from({ length: N }, (_, i) => i);
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const role = new Int32Array(N).fill(-1);
    ring.slice(0, N).forEach((_, k) => (role[order[k]] = k));

    const net = buildNetwork(rand, visW * 0.22, -0.1, -3 * STEP_Z, Math.min(visW * 0.42, 4.2));
    const syn = buildSynapse(rand, W, H);

    const pos = new Float32Array(N * 3);
    const ringA = new Float32Array(N * 2);
    const netA = new Float32Array(N * 3);
    const synA = new Float32Array(N * 3);
    const synEnd = new Float32Array(N * 3);
    const txt = new Float32Array(N * 3);
    const cas = new Float32Array(N * 3);
    const meta = new Float32Array(N * 4);
    const delay = new Float32Array(N);
    const golden = Math.PI * (3 - Math.sqrt(5));
    const zSyn = -SYNAPSE * STEP_Z;
    for (let i = 0; i < N; i++) {
      const [wx, wy] = plane.at(word[i][0], word[i][1]);
      pos.set([wx, wy, 0], i * 3);
      let glyph = 0;
      if (role[i] >= 0) {
        const [th, ph, g] = ring[role[i]];
        ringA.set([th, ph], i * 2);
        glyph = g;
      } else {
        // the rest sit evenly on the sphere, unseen (Fibonacci)
        const y = 1 - (2 * (i + 0.5)) / N;
        ringA.set([Math.PI / 2 + ((golden * i) % (Math.PI * 2)), Math.asin(y) * 0.95], i * 2);
      }
      // the network, spread over every point (repeats where it has fewer)
      const n = net[Math.floor((i * net.length) / N)];
      netA.set([n[0] + (rand() - 0.5) * 0.01, n[1] + (rand() - 0.5) * 0.01, n[2]], i * 3);
      // the synapse: the first points carry the signals, the rest draw it
      let kind = 0;
      if (i < SIGNALS) {
        const [sx, sy, ex, ey, dl, k] = syn.signals[i];
        const [ax, ay] = plane.at(sx, sy), [bx, by] = plane.at(ex, ey);
        synA.set([ax, ay, zSyn], i * 3);
        synEnd.set([bx, by, zSyn], i * 3);
        delay[i] = dl;
        kind = k;
      } else {
        const sp = syn.pts[Math.floor(((i - SIGNALS) * syn.pts.length) / (N - SIGNALS))];
        const [ax, ay] = plane.at(sp[0] + (rand() - 0.5) * 0.8, sp[1] + (rand() - 0.5) * 0.8);
        synA.set([ax, ay, zSyn], i * 3);
        synEnd.set([ax, ay, zSyn], i * 3);
        kind = sp[2];
      }
      const [tx, ty] = plane.at(text[i][0], text[i][1]);
      txt.set([tx, ty, -CLOSING * STEP_Z], i * 3);
      const [cx, cy] = plane.at(cases[i][0], cases[i][1]);
      cas.set([cx, cy, -CASES * STEP_Z], i * 3);
      meta.set([rand(), n[3] / 1.15, glyph, kind], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRing', new THREE.BufferAttribute(ringA, 2));
    g.setAttribute('aNet', new THREE.BufferAttribute(netA, 3));
    g.setAttribute('aSyn', new THREE.BufferAttribute(synA, 3));
    g.setAttribute('aSynEnd', new THREE.BufferAttribute(synEnd, 3));
    g.setAttribute('aText', new THREE.BufferAttribute(txt, 3));
    g.setAttribute('aCases', new THREE.BufferAttribute(cas, 3));
    g.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
    g.setAttribute('aDelay', new THREE.BufferAttribute(delay, 1));
    return g;
  }, [ready, box, tiles, size.width, size.height, material, atlas, sphere]);

  useEffect(() => {
    material.uniforms.uProj.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    invalidate();
  }, [size.height, gl, material, invalidate]);

  useEffect(() => {
    roomBus.listeners.add(invalidate);
    return () => void roomBus.listeners.delete(invalidate);
  }, [invalidate]);
  useEffect(() => invalidate(), [geometry, invalidate]);

  useFrame((_, delta) => {
    const u = material.uniforms.uBeat;
    const target = roomBus.beat;
    const beat = THREE.MathUtils.damp(u.value, target, 6, delta);
    const moving = Math.abs(beat - target) > 1e-4;
    u.value = moving ? beat : target;
    // the synapse's signals run on the scroll itself, through its hold
    const s = material.uniforms.uSynT;
    const synTarget = Math.min(1, Math.max(0, (roomBus.raw - SYNAPSE) / HOLD));
    const syn = THREE.MathUtils.damp(s.value, synTarget, 6, delta);
    const synMoving = Math.abs(syn - synTarget) > 1e-4;
    s.value = synMoving ? syn : synTarget;
    // the world's light: a glow while it forms, a little left once it has
    const form = smootherJs((u.value - 0.05) / 0.9);
    const open = smootherJs((u.value - 1.1) / 0.8);
    glow.uniforms.uGlow.value = (0.55 * Math.sin(Math.PI * form) + 0.45 * form) * (1 - open);
    glow.uniforms.uRays.value = form;
    // fly towards the paragraph in focus, straight ahead
    camera.position.set(0, 0, CAM_Z - u.value * STEP_Z);
    if (moving || synMoving) invalidate();
  });

  if (!geometry) return null;
  return (
    <>
      <mesh position={[sphere.at.x, sphere.at.y, sphere.at.z - 0.05]} material={glow} frustumCulled={false}>
        <planeGeometry args={[sphere.radius * 6, sphere.radius * 6]} />
      </mesh>
      <points geometry={geometry} material={material} frustumCulled={false} />
    </>
  );
}

export default function StatementScene() {
  // shown only while the room is on screen
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(roomBus.visible);
    roomBus.listeners.add(sync);
    sync();
    return () => void roomBus.listeners.delete(sync);
  }, []);
  return (
    <div
      className="pointer-events-none fixed inset-0 transition-opacity duration-500"
      style={{ opacity: on ? 1 : 0 }}
      aria-hidden="true"
    >
      <Canvas
        frameloop="demand"
        camera={{ position: [0, 0, CAM_Z], fov: FOV, near: 0.1, far: 60 }}
        gl={{ antialias: false, alpha: true, powerPreference: 'high-performance' }}
        dpr={[1, 1.5]}
        style={{ background: 'transparent' }}
      >
        <Story />
      </Canvas>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
