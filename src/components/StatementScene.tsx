import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roomBus, type Box } from '@/lib/roomBus';

// The Statement, told by one set of points. Each beat has its scene, and the
// same points travel from one to the next as the reader scrolls:
//
//   title     the word STATEMENT, written in stars
//   lead      the word comes apart and settles into a world whose surface is
//             written in "light" in many scripts, dense enough to read as a
//             texture first; it turns slowly, and rays stand out of it in 3D,
//             breathing a little (the one motion here that runs on a clock)
//   1         the world opens: each line of script unrolls and the sphere
//             bends flat into one sheet; paragraph 1 grows out of it
//   2         the sheet's letters fall to the bottom of the screen and gather
//             into a neuron lying in space, rising slowly towards the reader
//   3         from the right a circuit grows towards it, in metallic greys;
//             the neuron's axon and the circuit's last trace stop just short
//             of each other, as the hands do in the Creation of Adam, and
//             while the reader scrolls, signals cross the gap (some red)
//   cases     space rushes past and the points settle into the three cases
//   end       everything scatters back into the sky, towards the contact
//
// The camera only dollies straight ahead. Apart from the world's slow turn and
// breath, the scroll is the only input: the scene holds still when the reader
// does, and scrolling back plays it in reverse. Fades are ordered dither, the
// glow is a soft core per point, moving points smear into short scan lines.

const N = 9000;
const STEP_Z = 1; // the camera's dolly per beat, world units
const FOV = 50;
const CAM_Z = 6;
// beats of the story, as in StatementRoom
const PICTURE = 3;
const SYNAPSE = 4;
const CASES = 5;
// share of a beat that holds still, as in StatementRoom
const HOLD = 0.55;

// "light" in many scripts, the words the world is written in
const WORDS = [
  'light', 'свет', '光', 'ضوء', 'प्रकाश', 'φως', 'אור', '빛', 'სინათლე', 'լույս', 'แสง', 'ஒளி',
  'ብርሃን', 'আলো', 'luz', 'Licht', 'světlo', 'lux', 'ışık', 'valo', 'ljós', 'nur', 'ánh sáng',
];
const ATLAS = 16; // atlas cells per side
// a letter cell on the world, in CSS px, seen at the lead
const LETTER_PX = 15;
const SPIN = 0.05; // the world's own turn, radians per second
const RAYS = 30;
const SIGNALS = 36;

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

const COMMON_GLSL = /* glsl */ `
  float smoother(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
  // turn about the vertical axis, the way the world spins
  vec3 rotY(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }
`;

const VERT = /* glsl */ `
  attribute vec2 aRing;   // the point's place on the world: angle round, latitude
  attribute vec3 aPic;    // its place in the picture: across, along (in its plane), side
  attribute vec3 aSynEnd; // for a signal: where it lands, in the picture's plane
  attribute vec3 aCases;
  attribute vec4 aMeta;   // seed, grow, glyph cell (0: not a letter), kind
  attribute float aDelay; // when a signal sets off, through the synapse's hold
  uniform float uBeat;
  uniform float uSynT;
  uniform float uSpin;
  uniform float uPx;
  uniform float uProj;
  uniform float uLetter;
  uniform vec3 uSphereAt;
  uniform float uRadius;
  uniform vec3 uPicAt;
  uniform float uTilt;
  varying float vGlyph;
  varying float vGlyphness;
  varying float vLight;
  varying float vVis;
  varying float vRed;
  varying float vMetal;
  varying float vStreak;
  ${COMMON_GLSL}
  // a transition between beats a and b; each point keeps its own moment inside it
  float win(float a, float b, float lag) { return smoother((uBeat - a - lag * (b - a) * 0.4) / ((b - a) * 0.6)); }

  void main() {
    float seed = aMeta.x, grow = aMeta.y, glyph = aMeta.z, kind = aMeta.w;
    float letter = step(0.5, glyph);
    float chip = step(0.5, aPic.z);
    vec3 dust = normalize(vec3(fract(seed * 91.7) - 0.5, fract(seed * 47.3) - 0.5, fract(seed * 13.1) - 0.5));

    // ── the world: it forms and turns to the light, spins slowly, then opens
    float form = smoother(uBeat / 0.95);
    float open = smoother((uBeat - 1.1) / 0.8);
    // each line of script is a ring of the sphere; opening unrolls it about its
    // front point, the curvature falling to nothing, and the latitudes spread
    // evenly, so the sphere bends into a flat sheet of lines
    float theta = mod(aRing.x + uSpin - 1.570796, 6.283185) + 1.570796;
    float phi = aRing.y;
    float r = uRadius * cos(phi);
    float s = r * (theta - 4.712389);
    float rho = r / max(1.0 - open, 0.002);
    float a = s / max(rho, 1e-4);
    float spread = mix(cos(phi), 1.0, open);
    vec3 v = vec3(rho * sin(a), mix(uRadius * sin(phi), uRadius * phi, open), rho * cos(a) - rho + mix(r, uRadius, open));
    vec3 n = vec3(sin(a) * spread, mix(sin(phi), 0.0, open), cos(a) * spread);
    float turn = (1.0 - form) * 2.2;
    v = rotY(v, turn);
    n = rotY(n, turn);
    vec3 world = mix(uSphereAt, vec3(0.0, 0.0, uSphereAt.z), open) + v;
    // dawn sweeps round from behind and settles at the upper left
    float la = 4.64 - 2.4 * form;
    vec3 L = normalize(vec3(cos(la) * 0.85, 0.45, sin(la) * 0.85));
    float day = smoothstep(-0.25, 0.5, dot(n, L));
    // the far side is not drawn, so the letters never read mirrored
    float facing = smoothstep(-0.05, 0.25, n.z);
    // letters vary in strength, so the world reads as a texture before words
    float ink = 0.4 + 0.6 * fract(seed * 23.17);
    float worldLight = mix((0.15 + 0.85 * day) * facing, 1.0, open) * ink;
    // the sheet steps back behind paragraph 1, then goes out with it
    worldLight *= 1.0 - 0.74 * smoother((uBeat - 1.5) / 0.35);

    // ── the picture: a plane lying in space below the text, rising slowly
    float c = cos(uTilt), sn = sin(uTilt);
    vec3 picture = uPicAt + vec3(aPic.x, aPic.y * c, -aPic.y * sn);
    // a signal crosses from the axon's end to the circuit's pad
    float t = smoother((uSynT * 1.6 - aDelay) / 0.45);
    vec2 sig = mix(aPic.xy, aSynEnd.xy, t);
    sig.y += sin(t * 3.14159) * 0.03 * (fract(seed * 7.3) - 0.5);
    float signal = step(1.5, kind) * step(kind, 3.5);
    picture = mix(picture, uPicAt + vec3(sig.x, sig.y * c, -sig.y * sn), signal);

    float m1 = win(0.0, 0.95, seed);
    // the neuron gathers after paragraph 1, the circuit grows to it afterwards
    float m3 = chip > 0.5 ? win(3.08, 3.92, grow) : win(2.08, 2.95, grow);
    float m5 = win(4.08, 4.88, seed);
    float m6 = win(5.08, 5.9, seed);

    vec3 p = position;
    p = mix(p, world, m1) + dust * 0.6 * sin(3.14159 * m1);
    p = mix(p, picture, m3) + dust * 0.2 * sin(3.14159 * m3);
    // space rushes past: points swing towards the reader on their way to the cases
    p = mix(p, aCases, m5) + (dust * 0.8 + vec3(0.0, 0.0, 2.2 * fract(seed * 3.1))) * sin(3.14159 * m5);
    p += (dust * 2.6 + vec3(0.0, 1.0, 0.0)) * m6;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // letters on the world and the sheet, stars everywhere else
    float worldness = m1 * (1.0 - m3);
    vGlyphness = smoothstep(0.35, 0.9, m1) * (1.0 - m3) * letter;
    vGlyph = glyph;
    // only the letters write the world; the rest wait dark for the picture,
    // and the sheet's letters go out as paragraph 1 falls apart
    float sheetOut = 1.0 - smoother((uBeat - 2.0) / 0.35);
    float light = mix(1.0, worldLight * letter * mix(1.0, sheetOut, open), worldness);
    // in the picture: the neuron as stars, the circuit in metal
    float glint = mix(0.55 + 0.45 * fract(seed * 61.3), 0.8 + 0.4 * fract(seed * 61.3), chip);
    light = mix(light, glint, m3);
    // while the reader scrolls through the synapse: signals bright as they
    // cross and as they land
    float synapse = smoothstep(0.9, 1.0, m3) * (1.0 - m5);
    light += synapse * signal * (0.9 * sin(t * 3.14159) + 0.7 * smoother((t - 0.9) / 0.1) * (1.0 - smoother((uSynT - 0.97) / 0.03)));
    vLight = light;
    // a few signals are red
    vRed = synapse * step(2.5, kind) * step(kind, 3.5);
    // brushed metal: a slow sheen along the circuit, so its greys shift as it rises
    float sheen = 0.5 + 0.5 * sin(aPic.x * 3.0 - aPic.y * 1.5 + uBeat * 2.4);
    vMetal = chip * m3 * (1.0 - m5) * (0.35 + 0.65 * sheen);
    // moving points smear into short scan lines, the way a signal is drawn
    vStreak = step(0.55, fract(seed * 5.7)) * max(sin(3.14159 * m3) * (1.0 - chip * 0.5), sin(3.14159 * m5));

    // the cases take over from the points, then the points take over from
    // the cases and go out into the sky
    vVis = 1.0 - smoother((uBeat - 4.88) / 0.07) + smoother((uBeat - 5.04) / 0.08) - smoother((uBeat - 5.55) / 0.4);

    // a letter keeps its true size on the world, as if printed on it
    float letterSize = uLetter * uProj / max(-mv.z, 0.2);
    float size = mix(5.0 * uPx, letterSize, m1);
    size = mix(size, mix(3.2, 2.6, chip) * uPx, m3);
    size = mix(size, 8.0 * uPx, synapse * signal);
    size = mix(size, 2.2 * uPx, m5);
    size *= 1.0 + 2.5 * vStreak;
    gl_PointSize = size * mix(0.85 + 0.3 * min(vLight, 1.0), 1.0, vGlyphness);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uColor;
  uniform vec3 uRed;
  uniform vec3 uMetal;
  varying float vGlyph;
  varying float vGlyphness;
  varying float vLight;
  varying float vVis;
  varying float vRed;
  varying float vMetal;
  varying float vStreak;
  ${BAYER_GLSL}
  void main() {
    // fades are a pattern of whole pixels, never a blur
    if (vVis < bayer(gl_FragCoord.xy)) discard;
    vec2 d = gl_PointCoord - 0.5;
    float star = exp(-dot(d, d) * 16.0);
    // a scan line: thin, flat, fading at its ends
    float scan = exp(-d.y * d.y * 400.0) * (1.0 - smoothstep(0.15, 0.5, abs(d.x)));
    star = mix(star, scan, vStreak);
    vec2 cell = vec2(mod(vGlyph, ${ATLAS}.0), floor(vGlyph / ${ATLAS}.0));
    vec2 uv = vec2((cell.x + gl_PointCoord.x) / ${ATLAS}.0, 1.0 - (cell.y + gl_PointCoord.y) / ${ATLAS}.0);
    float glyph = texture2D(uAtlas, uv).a;
    float a = mix(star, glyph, vGlyphness) * vLight;
    if (a < 0.03) discard;
    vec3 col = mix(uColor, uMetal * (0.6 + 0.7 * vMetal), step(0.001, vMetal));
    col = mix(col, uRed, vRed);
    gl_FragColor = vec4(col * a, a);
  }
`;

// rays standing out of the world in 3D: thin strips from its surface outwards,
// turning with it; each brightens as it turns to the light and breathes a little
const RAY_VERT = /* glsl */ `
  attribute vec3 aDir;
  attribute vec2 aCorner; // along (0 at the surface, 1 at the tip), side (-1, 1)
  attribute vec3 aRay;    // length, width, phase
  uniform vec3 uCenter;
  uniform float uRadius;
  uniform float uTurn;
  uniform float uTime;
  uniform float uGlow;
  uniform vec3 uLight;
  varying float vA;
  varying vec2 vCorner;
  ${COMMON_GLSL}
  void main() {
    vec3 d = rotY(aDir, uTurn);
    float breath = 1.0 + 0.12 * sin(uTime * 0.8 + aRay.z * 6.283);
    vec3 base = uCenter + d * uRadius * 1.02;
    vec3 tip = uCenter + d * uRadius * (1.02 + aRay.x * breath);
    vec4 b = modelViewMatrix * vec4(base, 1.0);
    vec4 e = modelViewMatrix * vec4(tip, 1.0);
    vec2 dir = e.xy - b.xy;
    dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
    vec4 mv = mix(b, e, aCorner.x);
    mv.xy += vec2(-dir.y, dir.x) * aCorner.y * aRay.y * uRadius * (1.0 - 0.6 * aCorner.x);
    gl_Position = projectionMatrix * mv;
    float lit = smoothstep(-0.2, 0.7, dot(d, uLight));
    vA = uGlow * lit * (0.8 + 0.2 * sin(uTime * 1.1 + aRay.z * 9.0));
    vCorner = aCorner;
  }
`;
const RAY_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vA;
  varying vec2 vCorner;
  ${BAYER_GLSL}
  void main() {
    float a = vA * pow(1.0 - vCorner.x, 1.6) * (1.0 - vCorner.y * vCorner.y) * 0.9;
    a = floor(a * 8.0 + bayer(gl_FragCoord.xy)) / 8.0;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

// a soft halo at the world's edge, breathing with the rays
const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GLOW_FRAG = /* glsl */ `
  uniform float uGlow;
  uniform vec3 uColor;
  varying vec2 vUv;
  ${BAYER_GLSL}
  void main() {
    float d = length((vUv - 0.5) * 6.0); // in radii of the world
    float halo = exp(-pow(max(d - 1.0, 0.0) * 2.4, 2.0)) * smoothstep(0.7, 1.0, d);
    float a = halo * 0.3 * uGlow;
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
    const font = `500 44px system-ui, 'Noto Sans', sans-serif`;
    let k = 1;
    for (const word of WORDS) {
      ctx.font = font;
      const n = Math.max(1, Math.ceil((ctx.measureText(word).width + 6) / cell));
      if (k + n >= ATLAS * ATLAS) break;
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


type PicPoint = [number, number, number, number]; // across, along, side (0 neuron, 1 circuit), grow

/** the picture, in its own plane (world units): a neuron on the left whose
 * axon reaches right, a circuit on the right whose last trace reaches left,
 * and the gap between them. Growth runs from the soma out and from the
 * circuit's right edge in, so both ends arrive last. */
function buildPicture(rand: () => number, PW: number, PH: number) {
  const pts: PicPoint[] = [];
  const gap = PW * 0.06;
  const tip: [number, number] = [-gap / 2, -0.04 * PH];
  const pad: [number, number] = [gap / 2, -0.04 * PH];
  const step = PW * 0.0035;

  // ── the neuron
  const soma: [number, number] = [-0.27 * PW, 0.03 * PH];
  const bead = (x: number, y: number, g: number, rad: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * rad;
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0, g]);
    }
  };
  bead(soma[0], soma[1], 0, PW * 0.022, 420);
  const branch = (x: number, y: number, ang: number, len: number, depth: number, g0: number) => {
    const steps = Math.max(6, Math.round(len / step));
    let px = x, py = y, a = ang;
    for (let i = 0; i < steps; i++) {
      a += (rand() - 0.5) * 0.22;
      px += (Math.cos(a) * len) / steps;
      py += (Math.sin(a) * len) / steps;
      const g = g0 + (i / steps) * 0.25;
      pts.push([px + (rand() - 0.5) * step, py + (rand() - 0.5) * step, 0, g]);
      // the glowing beads along a dendrite
      if (rand() < 0.06) bead(px, py, g, PW * 0.004, 7);
    }
    if (depth > 0) {
      branch(px, py, a + 0.45 + rand() * 0.3, len * 0.7, depth - 1, g0 + 0.25);
      branch(px, py, a - 0.45 - rand() * 0.3, len * 0.7, depth - 1, g0 + 0.25);
    }
  };
  for (const ang of [1.9, 2.5, 3.1, 3.7, 4.3]) branch(soma[0], soma[1], ang + (rand() - 0.5) * 0.2, PW * 0.1, 2, 0);
  // the axon, sagging a little like an arm held out, beaded along its length
  const ctrl: [number, number] = [-0.16 * PW, -0.16 * PH];
  const axonSteps = Math.round((PW * 0.3) / step);
  for (let i = 0; i <= axonSteps; i++) {
    const t = i / axonSteps, u = 1 - t;
    const x = u * u * soma[0] + 2 * u * t * ctrl[0] + t * t * tip[0];
    const y = u * u * soma[1] + 2 * u * t * ctrl[1] + t * t * tip[1];
    const g = 0.35 + 0.6 * t;
    pts.push([x, y, 0, g], [x + (rand() - 0.5) * step, y + (rand() - 0.5) * step, 0, g]);
    if (i % 14 === 7) bead(x, y, g, PW * 0.004, 9);
  }
  // its end, a small bright knot
  bead(tip[0], tip[1], 1, PW * 0.006, 160);

  // ── the circuit: growth runs in from the right edge to the pad
  const right = 0.62 * PW;
  const cgrow = (x: number) => Math.min(1, Math.max(0, 1 - (x - pad[0]) / (right - pad[0])));
  // a trace is a copper strip: two close edges, so it reads as metal, not a dotted line
  const line = (x0: number, y0: number, x1: number, y1: number, s = step * 0.6) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / s));
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (-(y1 - y0) / len) * PW * 0.0012, ny = ((x1 - x0) / len) * PW * 0.0012;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      pts.push([x + nx, y + ny, 1, cgrow(x)], [x - nx, y - ny, 1, cgrow(x)]);
    }
  };
  const ring = (x: number, y: number, rad: number) => {
    const n = Math.max(8, Math.round((Math.PI * 2 * rad) / (step * 0.7)));
    for (let i = 0; i < n; i++) pts.push([x + Math.cos((i / n) * Math.PI * 2) * rad, y + Math.sin((i / n) * Math.PI * 2) * rad, 1, cgrow(x)]);
  };
  // the pad, a ring with a filled core
  ring(pad[0] + PW * 0.006, pad[1], PW * 0.006);
  for (let i = 0; i < 60; i++) pts.push([pad[0] + PW * 0.006 + (rand() - 0.5) * PW * 0.006, pad[1] + (rand() - 0.5) * PW * 0.006, 1, 1]);
  // a bus of traces from the right, bending at 45 degrees into one
  const traces = 17;
  const busX = 0.13 * PW;
  for (let k = 0; k < traces; k++) {
    const y0 = (-0.36 + (k / (traces - 1)) * 0.72) * PH;
    const yb = pad[1] + (k - (traces - 1) / 2) * PW * 0.0055;
    const xa = 0.42 * PW - Math.abs(k - (traces - 1) / 2) * PW * 0.009;
    const dy = yb - y0;
    line(right, y0, xa, y0);
    line(xa, y0, xa - Math.abs(dy), yb);
    line(xa - Math.abs(dy), yb, busX, yb);
    if (k !== Math.floor(traces / 2)) {
      // the outer traces end in a via near the bus
      ring(busX - PW * 0.004, yb, PW * 0.0028);
    }
  }
  // the one that goes on to the pad
  line(busX, pad[1], pad[0] + PW * 0.012, pad[1]);
  // a chip on the bus, pins on two sides
  const icX = 0.27 * PW, icY = 0.2 * PH, icW = 0.07 * PW, icH = 0.09 * PW;
  line(icX - icW, icY - icH, icX + icW, icY - icH);
  line(icX - icW, icY + icH, icX + icW, icY + icH);
  line(icX - icW, icY - icH, icX - icW, icY + icH);
  line(icX + icW, icY - icH, icX + icW, icY + icH);
  for (let k = 0; k < 7; k++) {
    const y = icY - icH + ((k + 0.5) / 7) * icH * 2;
    line(icX - icW - PW * 0.012, y, icX - icW, y);
    line(icX + icW, y, icX + icW + PW * 0.012, y);
  }
  // vertical rails at the far right, with vias where they cross the bus
  for (let k = 0; k < 4; k++) {
    const x = (0.47 + k * 0.022) * PW;
    line(x, -0.42 * PH, x, 0.42 * PH, step * 1.3);
    for (let j = 0; j < 6; j++) ring(x, (-0.35 + j * 0.14) * PH, PW * 0.0026);
  }

  // signals: from the axon's knot across the gap to the pad
  const signals: [number, number, number, number, number, number][] = [];
  for (let k = 0; k < SIGNALS; k++) {
    const sy = tip[1] + (rand() - 0.5) * PW * 0.008;
    const ey = pad[1] + (rand() - 0.5) * PW * 0.008;
    const red = k % 9 === 4;
    signals.push([tip[0], sy, pad[0] + PW * 0.002, ey, rand() * 1.1, red ? 3 : 2]);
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

/** where the world's light comes from, as it forms (as in the shader) */
function lightDir(form: number) {
  const la = 4.64 - 2.4 * form;
  return new THREE.Vector3(Math.cos(la) * 0.85, 0.45, Math.sin(la) * 0.85).normalize();
}

/** the picture's tilt: lying almost flat as the neuron gathers, rising as the
 * circuit reaches it, never quite upright */
function tiltAt(beat: number) {
  return 1.25 - 0.4 * smootherJs((beat - 2.1) / 0.9) - 0.4 * smootherJs((beat - 3.05) / 0.95);
}

function Story() {
  const { camera, invalidate, gl, size } = useThree();
  const [ready, setReady] = useState(false);
  const [tiles, setTiles] = useState<Box[]>(roomBus.tiles);
  const clock = useRef({ time: 0, spin: 0 });
  useEffect(() => {
    document.fonts.ready.then(() => setReady(true));
    const sync = () => setTiles(roomBus.tiles);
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
          uSpin: { value: 0 },
          uPx: { value: gl.getPixelRatio() },
          uProj: { value: 1 },
          uLetter: { value: 0.1 },
          uSphereAt: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uPicAt: { value: new THREE.Vector3() },
          uTilt: { value: 1.25 },
          uAtlas: { value: atlas.tex },
          uColor: { value: new THREE.Color('#f2efe9') },
          uRed: { value: new THREE.Color('#ff2a1f') },
          uMetal: { value: new THREE.Color('#c4c8cf') },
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
        uniforms: { uGlow: { value: 0 }, uColor: { value: new THREE.Color('#f2efe9') } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  const rayMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RAY_VERT,
        fragmentShader: RAY_FRAG,
        uniforms: {
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uTurn: { value: 0 },
          uTime: { value: 0 },
          uGlow: { value: 0 },
          uLight: { value: new THREE.Vector3(0, 0, 1) },
          uColor: { value: new THREE.Color('#f2efe9') },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  // the world keeps to the right of the text column, whole on any width
  const sphere = useMemo(() => {
    const { visW, visH } = screenPlane(size.width, size.height);
    return { at: new THREE.Vector3(visW * 0.24, -0.1, -STEP_Z), radius: Math.min(1.5, visW * 0.16, visH * 0.3) };
  }, [size.width, size.height]);

  const rays = useMemo(() => {
    const rand = rng(29);
    const dir = new Float32Array(RAYS * 4 * 3);
    const corner = new Float32Array(RAYS * 4 * 2);
    const ray = new Float32Array(RAYS * 4 * 3);
    const index: number[] = [];
    for (let r = 0; r < RAYS; r++) {
      // an even spread over the sphere, each ray its own length and breath
      const y = 1 - 2 * rand(), rr = Math.sqrt(1 - y * y), th = rand() * Math.PI * 2;
      const d = [Math.cos(th) * rr, y, Math.sin(th) * rr];
      const meta = [0.25 + rand() * 0.75, 0.012 + rand() * 0.02, rand()];
      [[0, -1], [0, 1], [1, -1], [1, 1]].forEach((c, k) => {
        dir.set(d, (r * 4 + k) * 3);
        corner.set(c, (r * 4 + k) * 2);
        ray.set(meta, (r * 4 + k) * 3);
      });
      const b = r * 4;
      index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAYS * 4 * 3), 3));
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    g.setAttribute('aRay', new THREE.BufferAttribute(ray, 3));
    g.setIndex(index);
    return g;
  }, []);

  const geometry = useMemo(() => {
    if (!ready) return null;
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
    const cases = toN(tiles.length ? sampleTiles(tiles) : [[W / 2, H / 2]], rand);

    const { at: sphereAt, radius } = sphere;
    material.uniforms.uSphereAt.value.copy(sphereAt);
    material.uniforms.uRadius.value = radius;
    rayMat.uniforms.uCenter.value.copy(sphereAt);
    rayMat.uniforms.uRadius.value = radius;
    // a letter cell, sized to LETTER_PX on the world's front at the lead
    const front = CAM_Z - STEP_Z - (sphereAt.z + radius);
    const letter = (LETTER_PX / H) * 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * front;
    material.uniforms.uLetter.value = letter;

    // the lines of script round the world, each ring as many cells as fit
    const ring: [number, number, number][] = []; // theta, phi, glyph
    const seq = atlas.sequence;
    const rows = Math.max(6, Math.floor((Math.PI * radius * 0.86) / (letter * 1.6)));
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

    // the picture lies below the text, a little beyond the paragraphs
    const PW = visW * 0.9, PH = visH * 0.75;
    material.uniforms.uPicAt.value.set(0, -1.3, -PICTURE * STEP_Z - 0.6);
    const pic = buildPicture(rand, PW, PH);

    const pos = new Float32Array(N * 3);
    const ringA = new Float32Array(N * 2);
    const picA = new Float32Array(N * 3);
    const synEnd = new Float32Array(N * 3);
    const cas = new Float32Array(N * 3);
    const meta = new Float32Array(N * 4);
    const delay = new Float32Array(N);
    const golden = Math.PI * (3 - Math.sqrt(5));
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
      // the picture: the first points carry the signals, the rest draw it
      let kind = 0, grow = 0;
      if (i < SIGNALS) {
        const [sx, sy, ex, ey, dl, k] = pic.signals[i];
        picA.set([sx, sy, 0], i * 3);
        synEnd.set([ex, ey, 0], i * 3);
        delay[i] = dl;
        kind = k;
        grow = 1;
      } else {
        const pp = pic.pts[Math.floor(((i - SIGNALS) * pic.pts.length) / (N - SIGNALS))];
        picA.set([pp[0] + (rand() - 0.5) * PW * 0.001, pp[1] + (rand() - 0.5) * PW * 0.001, pp[2]], i * 3);
        grow = pp[3];
      }
      const [cx, cy] = plane.at(cases[i][0], cases[i][1]);
      cas.set([cx, cy, -CASES * STEP_Z], i * 3);
      meta.set([rand(), grow, glyph, kind], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRing', new THREE.BufferAttribute(ringA, 2));
    g.setAttribute('aPic', new THREE.BufferAttribute(picA, 3));
    g.setAttribute('aSynEnd', new THREE.BufferAttribute(synEnd, 3));
    g.setAttribute('aCases', new THREE.BufferAttribute(cas, 3));
    g.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
    g.setAttribute('aDelay', new THREE.BufferAttribute(delay, 1));
    return g;
  }, [ready, tiles, size.width, size.height, material, rayMat, atlas, sphere]);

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

    const form = smootherJs(u.value / 0.95);
    const open = smootherJs((u.value - 1.1) / 0.8);
    // the world alone runs on a clock: a slow turn and the rays' breath, only
    // while it is whole and on screen
    const alive = roomBus.visible && u.value > 0.15 && open < 0.999;
    if (alive) {
      const dt = Math.min(delta, 0.05);
      clock.current.time += dt;
      clock.current.spin += dt * SPIN * (1 - open);
    }
    material.uniforms.uSpin.value = clock.current.spin;
    material.uniforms.uTilt.value = tiltAt(u.value);
    const glowAmt = (0.5 * Math.sin(Math.PI * form) + 0.5 * form) * (1 - open);
    glow.uniforms.uGlow.value = glowAmt * (0.9 + 0.1 * Math.sin(clock.current.time * 0.8));
    rayMat.uniforms.uGlow.value = glowAmt;
    rayMat.uniforms.uTime.value = clock.current.time;
    rayMat.uniforms.uTurn.value = (1 - form) * 2.2 + clock.current.spin;
    rayMat.uniforms.uLight.value.copy(lightDir(form));
    // fly towards the paragraph in focus, straight ahead
    camera.position.set(0, 0, CAM_Z - u.value * STEP_Z);
    if (moving || synMoving || alive) invalidate();
  });

  if (!geometry) return null;
  return (
    <>
      <mesh position={[sphere.at.x, sphere.at.y, sphere.at.z - 0.05]} material={glow} frustumCulled={false}>
        <planeGeometry args={[sphere.radius * 6, sphere.radius * 6]} />
      </mesh>
      <mesh geometry={rays} material={rayMat} frustumCulled={false} />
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
