import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roomBus, type Box } from '@/lib/roomBus';

// The Statement, told by one set of points on a long flight. The camera only
// dollies straight ahead, but far: between two paragraphs it travels through a
// field of stars that streak past while it moves. The same points travel from
// one scene to the next:
//
//   title     the word STATEMENT, written in stars
//   lead      the word comes apart and settles into a world whose surface is
//             written in "light" in many scripts, dense enough to read as a
//             texture first; it turns very slowly and its rays stand out in 3D,
//             breathing, with light running along them (the one motion here
//             that runs on a clock, so the world lives while the page rests)
//   1         the world flares, its letters swell outwards into a shell of
//             light, the rays grow long, and the reader flies through the
//             middle of it; paragraph 1 assembles out of that light
//   2         the letters overtake the reader and gather far ahead into a
//             neuron of glowing beads, lying in space below the text
//   3         from the right a circuit draws itself in metallic greys, trace by
//             trace; the axon and the last trace stop just short of each
//             other, as the hands do in the Creation of Adam; while the reader
//             scrolls, pulses run down both and signals cross the gap
//   cases     space rushes past and the points settle into the three cases
//   end       everything scatters into the sky, towards the contact
//
// Apart from the world's turn and breath, the scroll is the only input: the
// scene holds still when the reader does, and scrolling back plays it in
// reverse. Fades are ordered dither, the glow is a soft core per point, moving
// points smear into short scan lines.

const N = 12000;
const FOV = 50;
const CAM_Z = 6;
// where the camera stands on each beat: long flights between the scenes, a
// short step from paragraph 2 to the closing one, so the picture stays in view
const CAM_AT = [6, -2, -14, -24, -24.8, -40, -54];
const BEATS = CAM_AT.length - 1;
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
const SPIN = 0.012; // the world's own turn, radians per second: barely there
const RAYS = 34;
const SIGNALS = 36;
const STARS = 4200;
const CRUISE = 1.6; // how fast the stars drift past while the reader rests, units per second

/** the camera's depth at a moment of story time */
function camAt(beat: number) {
  const b = Math.min(BEATS, Math.max(0, beat));
  const k = Math.min(BEATS - 1, Math.floor(b));
  return CAM_AT[k] + (CAM_AT[k + 1] - CAM_AT[k]) * (b - k);
}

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
  attribute vec4 aRing;   // the point's place on the world: angle round, latitude, its word's middle angle, its place in the word (cells from the middle)
  attribute vec3 aPic;    // its place in the picture: across, along (in its plane), side
  attribute vec3 aSynEnd; // for a signal: where it lands, in the picture's plane
  attribute vec3 aRun;    // its place on the traces the camera dives along to the cases
  attribute vec3 aCases;
  attribute vec4 aMeta;   // seed, grow, glyph cell (0: not a letter), kind
  attribute float aDelay; // when a signal sets off, through the synapse's hold
  uniform float uBeat;
  uniform float uSynT;
  uniform float uSpin;
  uniform float uPx;
  uniform float uProj;
  uniform float uLetter;
  uniform float uCells;   // how many glyph cells the atlas holds
  uniform float uReach;   // how far the two ends have reached towards each other
  uniform float uRaw;     // the scroll itself, for small motions that follow it
  uniform float uPW;
  uniform float uRunNear; // where the traces begin, as a depth
  uniform vec3 uSphereAt;
  uniform float uRadius;
  uniform vec3 uPicAt;
  uniform float uTilt;
  uniform float uYaw;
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

    // ── the world: it forms and turns to the light, spins slowly, then flares
    float form = smoother(uBeat / 0.95);
    float open = smoother((uBeat - 1.08) / 0.72);
    float theta = aRing.x + uSpin, phi = aRing.y;
    vec3 n = rotY(vec3(cos(phi) * cos(theta), sin(phi), -cos(phi) * sin(theta)), (1.0 - form) * 2.2);
    // the flare: whole words leave the shell together, swelling outwards,
    // mostly sideways, so the reader flies through their middle and reads them
    float wordTheta = aRing.z + uSpin;
    vec3 wn = rotY(vec3(cos(phi) * cos(wordTheta), sin(phi), -cos(phi) * sin(wordTheta)), (1.0 - form) * 2.2);
    float wordSeed = fract(sin(aRing.z * 91.3 + phi * 47.1) * 4375.85);
    float reach = 2.5 + 4.5 * wordSeed;
    vec3 outward = normalize(vec3(wn.xy, wn.z * 0.25) + vec3(1e-4));
    vec3 flight = uSphereAt + outward * uRadius * reach + vec3(aRing.w * uLetter, 0.0, 0.0);
    vec3 world = mix(uSphereAt + n * uRadius, flight, open);
    // dawn sweeps round from behind and settles at the upper left
    float la = 4.64 - 2.4 * form;
    vec3 L = normalize(vec3(cos(la) * 0.85, 0.45, sin(la) * 0.85));
    float day = smoothstep(-0.25, 0.5, dot(n, L));
    // the far side is not drawn, so the letters never read mirrored
    float facing = smoothstep(-0.05, 0.25, n.z);
    // letters vary in strength, so the world reads as a texture before words
    float ink = 0.4 + 0.6 * fract(seed * 23.17);
    float worldLight = mix((0.15 + 0.85 * day) * facing, 1.0, open) * ink;
    // it flares as it opens, then its letters go out past the reader
    worldLight *= (1.0 + 2.2 * sin(3.14159 * open)) * (1.0 - smoother((uBeat - 1.72) / 0.3));

    // ── the picture: a plane lying in space below the text, rising slowly
    float c = cos(uTilt), sn = sin(uTilt);
    // the neuron has depth: its strands lie at different heights over the plane
    float depth = (fract(seed * 29.3) - 0.5) * 0.5 * (1.0 - chip);
    // and the whole picture turns a little towards the reader as it rises
    // the two ends reach towards each other while the reader scrolls, and sway
    // a little, the way the hands in the fresco almost meet
    float nearEnd = chip > 0.5 ? 1.0 - smoothstep(0.0, 0.17 * uPW, aPic.x) : smoothstep(-0.16 * uPW, 0.0, aPic.x);
    vec2 pic = aPic.xy + nearEnd * vec2((chip > 0.5 ? -1.0 : 1.0) * uReach * 0.018 * uPW, 0.006 * uPW * sin(uRaw * 5.0 + chip * 2.0));
    vec3 local = rotY(vec3(pic.x, pic.y * c - depth * sn, -pic.y * sn - depth * c), uYaw);
    vec3 picture = uPicAt + local;
    // a signal crosses from the axon's end to the circuit's pad
    float t = smoother((uSynT * 1.6 - aDelay) / 0.45);
    vec2 sig = mix(aPic.xy + vec2(uReach * 0.018 * uPW, 0.0), aSynEnd.xy - vec2(uReach * 0.018 * uPW, 0.0), t);
    sig.y += sin(t * 3.14159) * 0.03 * (fract(seed * 7.3) - 0.5);
    float signal = step(1.5, kind) * step(kind, 3.5);
    picture = mix(picture, uPicAt + rotY(vec3(sig.x, sig.y * c, -sig.y * sn), uYaw), signal);

    float m1 = win(0.0, 0.95, seed);
    // the neuron gathers after paragraph 1, the circuit draws itself afterwards
    float m3 = chip > 0.5 ? win(3.06, 3.94, grow) : win(2.06, 2.96, grow * 0.8 + seed * 0.2);
    // after the synapse: the points lie down as traces round the camera's path,
    // the near ones first, and the camera dives along them; at their end they
    // rise into the cases
    float m4 = win(4.05, 4.5, clamp((-aRun.z + uRunNear) / 20.0, 0.0, 1.0));
    float m5 = win(4.52, 4.9, seed);
    float m6 = win(5.08, 5.9, seed);

    vec3 p = position;
    p = mix(p, world, m1) + dust * 0.6 * sin(3.14159 * m1);
    // on the way to the picture, points swing wide, so they come in on curves
    p = mix(p, picture, m3) + (dust * 0.9 + vec3(0.0, -0.6, 0.0)) * sin(3.14159 * m3);
    // space rushes past: points swing towards the reader on their way to the cases
    p = mix(p, aRun, m4) + dust * 0.3 * sin(3.14159 * m4);
    p = mix(p, aCases, m5) + dust * 0.5 * sin(3.14159 * m5);
    p += (dust * 4.0 + vec3(0.0, 1.5, 3.0 * fract(seed * 5.3))) * m6;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // letters on the world and in its flare, stars everywhere else
    float worldness = m1 * (1.0 - m3);
    vGlyphness = smoothstep(0.35, 0.9, m1) * (1.0 - m3) * letter;
    // whole, the world is fragments of script; in flight its words read
    float fragment = 1.0 + floor(fract(seed * 53.1) * uCells);
    vGlyph = open > 0.12 ? glyph : fragment;
    // only the letters write the world; the rest wait dark for the picture
    float light = mix(1.0, worldLight * letter, worldness);
    // in the picture: beads of light on the neuron, metal on the circuit;
    // each point lights up as it arrives
    float glint = mix(0.5 + 0.5 * fract(seed * 61.3), 0.75 + 0.45 * fract(seed * 61.3), chip);
    light = mix(light, glint, m3) + 1.6 * exp(-pow((m3 - 0.93) * 11.0, 2.0)) * step(0.01, m3);
    // while the reader scrolls through the synapse: pulses run down the axon
    // and in along the traces, signals cross the gap and land
    float synapse = smoothstep(0.9, 1.0, m3) * (1.0 - m4);
    // on the traces, light runs inwards ahead of the camera
    light = mix(light, 0.7 + 0.6 * exp(-pow(fract(aRun.z * 0.15 + uRaw * 1.5) - 0.5, 2.0) * 40.0), m4 * (1.0 - m5));
    float pulse = exp(-pow((grow - fract(uSynT * 2.0)) * 12.0, 2.0)) + exp(-pow((grow - fract(uSynT * 2.0 + 0.5)) * 12.0, 2.0));
    light += synapse * (1.0 - signal) * 0.9 * pulse * step(0.001, uSynT) * (1.0 - step(0.999, uSynT));
    light += synapse * signal * (0.9 * sin(t * 3.14159) + 0.7 * smoother((t - 0.9) / 0.1) * (1.0 - smoother((uSynT - 0.97) / 0.03)));
    vLight = light;
    // red: some signals, and a few sparks inside the circuit
    vRed = synapse * step(2.5, kind) * step(kind, 3.5) + m3 * (1.0 - m5) * step(4.5, kind) * step(kind, 5.5);
    // brushed metal: a slow sheen along the circuit, so its greys shift as it rises
    float sheen = 0.5 + 0.5 * sin(aPic.x * 3.0 - aPic.y * 1.5 + uBeat * 2.4);
    vMetal = chip * m3 * (1.0 - m5) * (0.35 + 0.65 * sheen) * (1.0 - step(4.5, kind) * step(kind, 5.5));
    // moving points smear into short scan lines, the way a signal is drawn;
    // a few rest as scan lines by the neuron
    float scanKind = step(5.5, kind) * m3 * (1.0 - m5);
    vStreak = max(scanKind, step(0.55, fract(seed * 5.7)) * max(sin(3.14159 * m3) * (1.0 - chip * 0.5), sin(3.14159 * max(m5, m6))));

    // the cases take over from the points, then the points take over from
    // the cases and go out into the sky
    vVis = 1.0 - smoother((uBeat - 4.88) / 0.07) + smoother((uBeat - 5.04) / 0.08) - smoother((uBeat - 5.5) / 0.45);

    // a letter keeps its true size on the world, as if printed on it, but
    // never fills the screen as it flies past
    float letterSize = min(uLetter * uProj / max(-mv.z, 0.2), 44.0 * uPx);
    float size = mix(5.0 * uPx, letterSize, m1);
    // knots: a few points of the picture are larger beads of light
    float bead = 0.75 + 1.9 * pow(fract(seed * 13.7), 9.0) * (1.0 - chip * 0.6);
    size = mix(size, mix(3.0, 2.4, chip) * bead * uPx, m3);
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
    col = mix(col, uRed, clamp(vRed, 0.0, 1.0));
    gl_FragColor = vec4(col * a, a);
  }
`;

// rays standing out of the world in 3D: thin strips from its surface outwards,
// turning with it; each brightens as it turns to the light, breathes, and
// carries light out along its length; they grow long as the world flares
const RAY_VERT = /* glsl */ `
  attribute vec3 aDir;
  attribute vec2 aCorner; // along (0 at the surface, 1 at the tip), side (-1, 1)
  attribute vec3 aRay;    // length, width, phase
  uniform vec3 uCenter;
  uniform float uRadius;
  uniform float uTurn;
  uniform float uTime;
  uniform float uGlow;
  uniform float uOpen;
  uniform vec3 uLight;
  varying float vA;
  varying vec2 vCorner;
  varying float vPhase;
  ${COMMON_GLSL}
  void main() {
    vec3 d = rotY(aDir, uTurn);
    float breath = 1.0 + 0.14 * sin(uTime * 0.7 + aRay.z * 6.283);
    float len = aRay.x * breath * (1.0 + 3.5 * uOpen);
    vec3 base = uCenter + d * uRadius * 1.02;
    vec3 tip = uCenter + d * uRadius * (1.02 + len);
    vec4 b = modelViewMatrix * vec4(base, 1.0);
    vec4 e = modelViewMatrix * vec4(tip, 1.0);
    vec2 dir = e.xy - b.xy;
    dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
    vec4 mv = mix(b, e, aCorner.x);
    mv.xy += vec2(-dir.y, dir.x) * aCorner.y * aRay.y * uRadius * (1.0 - 0.6 * aCorner.x) * (1.0 + uOpen);
    gl_Position = projectionMatrix * mv;
    float lit = mix(0.3 + 0.7 * smoothstep(-0.2, 0.7, dot(d, uLight)), 1.0, uOpen);
    vA = uGlow * lit * (0.8 + 0.2 * sin(uTime * 1.1 + aRay.z * 9.0));
    vCorner = aCorner;
    vPhase = aRay.z;
  }
`;
const RAY_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying float vA;
  varying vec2 vCorner;
  varying float vPhase;
  ${BAYER_GLSL}
  void main() {
    // light running outwards along the ray
    float run = 0.55 + 0.45 * sin(vCorner.x * 9.0 - uTime * 1.3 + vPhase * 6.283);
    float a = vA * pow(1.0 - vCorner.x, 1.4) * (1.0 - vCorner.y * vCorner.y) * 0.9 * run;
    a = floor(a * 8.0 + bayer(gl_FragCoord.xy)) / 8.0;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

// a soft halo at the world's edge, breathing with the rays; as the world
// flares, a core of light fills it and spreads
const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GLOW_FRAG = /* glsl */ `
  uniform float uGlow;
  uniform float uCore;
  uniform vec3 uColor;
  varying vec2 vUv;
  ${BAYER_GLSL}
  void main() {
    float d = length((vUv - 0.5) * 6.0); // in radii of the world
    float halo = exp(-pow(max(d - 1.0, 0.0) * 2.4, 2.0)) * smoothstep(0.7, 1.0, d);
    float core = exp(-d * d * 0.9);
    float a = halo * 0.3 * uGlow + core * uCore;
    a = floor(a * 6.0 + bayer(gl_FragCoord.xy)) / 6.0;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

// the stars the camera flies through, always: they drift past even while a
// paragraph holds, so the flight inwards never stops, and they draw out into
// lines as the scroll speeds the camera up. They live in a box that travels
// with the camera and wraps, so there is no end to them.
const STAR_VERT = /* glsl */ `
  attribute float aSeed;
  attribute float aTail; // 0 the star, 1 the end of its trail
  uniform float uPx;
  uniform float uTrail;
  uniform float uCamZ;
  uniform float uDrift;
  varying float vA;
  void main() {
    // 80 units of stars, from 72 ahead of the camera to 8 behind it
    float rel = mod(position.z - uCamZ + uDrift + 72.0, 80.0) - 72.0;
    vec3 p = vec3(position.xy, uCamZ + rel) - vec3(0.0, 0.0, aTail * uTrail * (0.6 + 0.8 * fract(aSeed * 3.7)));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = -mv.z;
    // out near the lens and far away
    vA = (0.25 + 0.6 * fract(aSeed * 5.1)) * smoothstep(0.6, 3.0, dist) * (1.0 - smoothstep(35.0, 60.0, dist)) * (1.0 - aTail);
    gl_PointSize = uPx * (1.0 + 2.2 * pow(fract(aSeed * 7.9), 4.0)) * clamp(10.0 / dist, 0.6, 2.2);
  }
`;
const STAR_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLine; // 0 for the stars, the trails' strength for their lines
  varying float vA;
  void main() {
    float a;
    if (uLine > 0.0) a = vA * uLine;
    else {
      vec2 d = gl_PointCoord - 0.5;
      a = vA * exp(-dot(d, d) * 16.0);
    }
    if (a < 0.02) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

// volumetric light: the frame is drawn once more into a small texture, and
// this pass lets that light scatter in a slow, uneven haze (wide soft blur from
// the texture's mip levels), pour out of one point in shafts (god rays: from
// the synapse's gap, or more faintly from inside the world) and flash red where
// a signal crosses. Laid over the frame additively, in dithered steps.
const LIGHT_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const LIGHT_FRAG = /* glsl */ `
  uniform sampler2D tLight;
  uniform vec2 uFrom;   // where the shafts start, in uv
  uniform float uAmt;   // how much the light scatters
  uniform float uShafts;
  uniform float uFlash; // red at the source while a signal crosses
  uniform float uBeat;
  uniform float uRaw;
  uniform float uAspect;
  varying vec2 vUv;
  ${BAYER_GLSL}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 uv = vUv;
    // the haze: thicker in some places than others, drifting with the scroll
    float haze = 0.45 + 0.55 * noise(uv * vec2(3.0 * uAspect, 3.0) + vec2(uBeat * 0.35, -uBeat * 0.2));
    // scattering: the light spreads in three widths
    vec3 glow = texture2D(tLight, uv, 1.0).rgb * 0.45 + texture2D(tLight, uv, 3.0).rgb * 0.7 + texture2D(tLight, uv, 5.0).rgb * 0.8;
    // shafts: march towards the source, gathering light that leaks along the way
    vec2 stepv = (uFrom - uv) / 28.0;
    vec2 q = uv;
    float decay = 1.0;
    vec3 shafts = vec3(0.0);
    for (int i = 0; i < 28; i++) {
      q += stepv;
      shafts += texture2D(tLight, q, 2.5).rgb * decay;
      decay *= 0.93;
    }
    // the shafts are not even: brighter bands sweep round the source with the scroll
    vec2 rel = (uv - uFrom) * vec2(uAspect, 1.0);
    float ang = atan(rel.y, rel.x);
    float sweep = 0.55 + 0.45 * sin(ang * 7.0 + uRaw * 3.2) * sin(ang * 3.0 - uRaw * 1.7);
    vec3 col = (glow * 0.55 + shafts * 0.07 * uShafts * sweep) * haze;
    // the crossing: a small red core at the source
    vec2 d = (uv - uFrom) * vec2(uAspect, 1.0);
    col *= uAmt;
    col += vec3(1.0, 0.16, 0.12) * uFlash * exp(-dot(d, d) * 900.0) * 0.6;
    // whole steps of light, never a smooth gradient
    col = floor(col * 7.0 + bayer(gl_FragCoord.xy)) / 7.0;
    gl_FragColor = vec4(col, 1.0);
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
  // for each cell of the sequence: its place in its word, and the word's length
  const place: [number, number][] = [];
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
        place.push([j, n]);
      }
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { tex, sequence, place, cells: sequence.length };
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

// x, y (in the picture's plane), side (0 neuron, 1 circuit), grow, kind
// kinds: 0 drawing, 5 a red spark in the circuit, 6 a resting scan line
type PicPoint = [number, number, number, number, number];

/** the picture, in its own plane (world units): a neuron on the left made of
 * glowing beads, whose axon reaches right; a circuit on the right, packed
 * metal traces bending at 45 degrees into one; the gap between them. Growth
 * runs from the soma out and from the circuit's right edge in, so both ends
 * arrive last. */
function buildPicture(rand: () => number, PW: number, PH: number) {
  const pts: PicPoint[] = [];
  const gap = PW * 0.06;
  const tip: [number, number] = [-gap / 2, -0.04 * PH];
  const pad: [number, number] = [gap / 2, -0.04 * PH];
  const step = PW * 0.003;
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;

  // ── the neuron: strands of light, thick near the soma, beaded all along
  const soma: [number, number] = [-0.27 * PW, 0.03 * PH];
  const bead = (x: number, y: number, g: number, rad: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, rr = Math.pow(rand(), 0.7) * rad;
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0, g, 0]);
    }
  };
  // the soma: a bright knot with a looser haze round it
  bead(soma[0], soma[1], 0, PW * 0.02, 700);
  bead(soma[0], soma[1], 0.05, PW * 0.04, 260);
  const strand = (x: number, y: number, ang: number, len: number, width: number, depth: number, g0: number) => {
    const steps = Math.max(6, Math.round(len / step));
    let px = x, py = y, a = ang;
    for (let i = 0; i < steps; i++) {
      a += (rand() - 0.5) * 0.2;
      px += (Math.cos(a) * len) / steps;
      py += (Math.sin(a) * len) / steps;
      const g = g0 + (i / steps) * 0.22;
      const w = width * (1 - (0.5 * i) / steps);
      // a strand is a few points across, spread round its middle
      for (let k = 0; k < 3; k++) pts.push([px - Math.sin(a) * w * gauss(), py + Math.cos(a) * w * gauss(), 0, g, 0]);
      if (rand() < 0.09) bead(px, py, g, w * 2.2, 10);
    }
    if (depth > 0) {
      strand(px, py, a + 0.4 + rand() * 0.35, len * 0.72, width * 0.7, depth - 1, g0 + 0.22);
      strand(px, py, a - 0.4 - rand() * 0.35, len * 0.72, width * 0.7, depth - 1, g0 + 0.22);
    }
  };
  for (const ang of [1.75, 2.35, 2.95, 3.55, 4.2]) strand(soma[0], soma[1], ang + (rand() - 0.5) * 0.2, PW * 0.1, PW * 0.004, 2, 0);
  // the axon, sagging a little like an arm held out, beaded along its length
  const ctrl: [number, number] = [-0.15 * PW, -0.15 * PH];
  const axonSteps = Math.round((PW * 0.3) / step);
  for (let i = 0; i <= axonSteps; i++) {
    const t = i / axonSteps, u = 1 - t;
    const x = u * u * soma[0] + 2 * u * t * ctrl[0] + t * t * tip[0];
    const y = u * u * soma[1] + 2 * u * t * ctrl[1] + t * t * tip[1];
    const g = 0.3 + 0.62 * t;
    const w = PW * (0.0035 - 0.002 * t);
    for (let k = 0; k < 2; k++) pts.push([x + w * gauss(), y + w * gauss(), 0, g, 0]);
    if (i % 11 === 5) bead(x, y, g, PW * 0.005, 14);
  }
  // its end, a small bright hand of light
  bead(tip[0], tip[1], 1, PW * 0.009, 300);
  // scan lines resting by the neuron, as if the picture were being read
  for (const [y, x0, x1] of [[-0.16, -0.44, -0.3], [-0.18, -0.42, -0.34], [-0.22, -0.3, -0.16], [-0.24, -0.24, -0.1]]) {
    for (let x = x0 * PW; x < x1 * PW; x += PW * 0.012) pts.push([x, y * PH, 0, 0.6, 6]);
  }

  // ── the circuit: growth runs in from the right edge to the pad
  const right = 0.5 * PW;
  const cgrow = (x: number) => Math.min(1, Math.max(0, 1 - (x - pad[0]) / (right - pad[0])));
  // a trace is a metal strip: two close edges, so it reads as metal, not a dotted line
  const line = (x0: number, y0: number, x1: number, y1: number, s = step * 0.7, half = PW * 0.0012) => {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const n = Math.max(2, Math.round(len / s));
    const nx = (-(y1 - y0) / len) * half, ny = ((x1 - x0) / len) * half;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      pts.push([x + nx, y + ny, 1, cgrow(x), 0], [x - nx, y - ny, 1, cgrow(x), 0]);
    }
  };
  const ring = (x: number, y: number, rad: number, kind = 0) => {
    const n = Math.max(8, Math.round((Math.PI * 2 * rad) / (step * 0.6)));
    for (let i = 0; i < n; i++) pts.push([x + Math.cos((i / n) * Math.PI * 2) * rad, y + Math.sin((i / n) * Math.PI * 2) * rad, 1, cgrow(x), kind]);
  };
  // the pad, a ring with a filled core
  ring(pad[0] + PW * 0.007, pad[1], PW * 0.007);
  for (let i = 0; i < 90; i++) pts.push([pad[0] + PW * 0.007 + gauss() * PW * 0.003, pad[1] + gauss() * PW * 0.003, 1, 1, 0]);
  // the schematic of a nerve cell's membrane, the way circuit theory draws it
  // (Hodgkin and Huxley): between the inside and the outside, in parallel, a
  // capacitor for the membrane and, for each kind of ion channel, a
  // resistance in series with its battery. The machine's way of seeing the
  // cell it reaches for.
  const top = 0.2 * PH, bottom = -0.24 * PH;
  const x0 = 0.15 * PW, x1 = 0.47 * PW;
  line(x0, top, x1, top);
  line(x0, bottom, x1, bottom);
  const w = PW * 0.015; // half the width of a symbol
  const zigzag = (x: number, y0: number, y1: number) => {
    const n = 6, a = w * 0.6;
    let px = x, py = y0;
    for (let i = 1; i <= n; i++) {
      const y = y0 + ((y1 - y0) * i) / n;
      const nx = i === n ? x : x + (i % 2 ? a : -a);
      line(px, py, nx, y);
      px = nx;
      py = y;
    }
  };
  const plates = (x: number, y: number, wide: number, narrow: number, gap: number) => {
    line(x - wide, y + gap / 2, x + wide, y + gap / 2);
    line(x - narrow, y - gap / 2, x + narrow, y - gap / 2);
  };
  const branch = (x: number, kind: 'c' | 'g' | 'gv') => {
    const midY = (top + bottom) / 2;
    if (kind === 'c') {
      // the membrane: a capacitor
      line(x, top, x, midY + w * 0.25);
      plates(x, midY, w, w, w * 0.5);
      line(x, midY - w * 0.25, x, bottom);
      return;
    }
    // a channel: its resistance (variable for sodium and potassium), then its battery
    const rTop = top - 0.06 * PH, rBot = midY + 0.04 * PH;
    line(x, top, x, rTop);
    zigzag(x, rTop, rBot);
    if (kind === 'gv') {
      // the arrow across: this resistance changes with the voltage
      line(x - w * 1.1, rBot - 0.01 * PH, x + w * 1.1, rTop + 0.01 * PH);
      line(x + w * 1.1, rTop + 0.01 * PH, x + w * 0.55, rTop + 0.01 * PH);
      line(x + w * 1.1, rTop + 0.01 * PH, x + w * 1.0, rTop + 0.045 * PH);
    }
    const bY = midY - 0.07 * PH;
    line(x, rBot, x, bY + w * 0.3);
    plates(x, bY, w * 1.1, w * 0.55, w * 0.6);
    line(x, bY - w * 0.3, x, bottom);
  };
  branch(0.2 * PW, 'c');
  branch(0.29 * PW, 'gv');
  branch(0.38 * PW, 'gv');
  branch(0.46 * PW, 'g');
  // where the wires join the rails, a dot
  for (const x of [0.2, 0.29, 0.38, 0.46]) for (const y of [top, bottom]) for (let i = 0; i < 26; i++) pts.push([x * PW + gauss() * PW * 0.002, y + gauss() * PW * 0.002, 1, cgrow(x * PW), 0]);
  // the outside goes to ground
  line(x1, bottom, x1, bottom - 0.05 * PH);
  for (let k = 0; k < 3; k++) line(x1 - w * (1 - k * 0.3), bottom - 0.05 * PH - k * w * 0.35, x1 + w * (1 - k * 0.3), bottom - 0.05 * PH - k * w * 0.35);
  // the inside reaches out: one wire from the inner rail to the pad by the gap
  line(x0, top, x0, pad[1]);
  line(x0, pad[1], pad[0] + PW * 0.014, pad[1]);
  // red sparks along the wire that reaches out, thickest by the gap
  for (let k = 0; k < 60; k++) {
    const x = pad[0] + Math.pow(rand(), 1.8) * (x0 - pad[0]), y = pad[1] + gauss() * 0.01 * PH;
    pts.push([x, y, 1, cgrow(x), 5]);
  }
  // and a faint red haze in the gap itself, the place where they almost touch
  for (let k = 0; k < 80; k++) pts.push([tip[0] + rand() * gap, pad[1] + gauss() * PW * 0.006, 1, 1, 5]);

  // signals: from the axon's end across the gap to the pad
  const signals: [number, number, number, number, number, number][] = [];
  for (let k = 0; k < SIGNALS; k++) {
    const sy = tip[1] + gauss() * PW * 0.004;
    const ey = pad[1] + gauss() * PW * 0.004;
    signals.push([tip[0], sy, pad[0] + PW * 0.002, ey, rand() * 1.1, k % 9 === 4 ? 3 : 2]);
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

/** the traces the camera dives along after the synapse: lines on a floor, a
 * ceiling and two walls round its path, each jogging at 45 degrees now and
 * then the way a circuit's traces do, from just past the synapse to the cases */
function buildRun(rand: () => number, near: number, far: number) {
  const lines: [number, number, number][][] = [];
  const surfaces: [number, number, boolean][] = []; // fixed coordinate, spread, vertical (a wall)
  for (let k = 0; k < 6; k++) surfaces.push([-1.6, -3.0 + k * 1.2, false]);
  for (let k = 0; k < 3; k++) surfaces.push([1.9, -2.0 + k * 2.0, false]);
  for (let k = 0; k < 2; k++) surfaces.push([k === 0 ? -3.6 : 3.6, -0.4, true]);
  for (const [fixed, start, wall] of surfaces) {
    const line: [number, number, number][] = [];
    let a = start, z = near;
    while (z > far) {
      const run = 1.5 + rand() * 4;
      line.push([a, fixed, z], [a, fixed, z - run]);
      z -= run;
      // a jog: across as far as it goes deeper
      const jog = (rand() - 0.5) * 0.9;
      line.push([a, fixed, z], [a + jog, fixed, z - Math.abs(jog)]);
      a += jog;
      z -= Math.abs(jog);
    }
    lines.push(line.map(([u, f, zz]) => (wall ? [f, u, zz] : [u, f, zz])));
  }
  // as one list of segments, sampled evenly
  const segs: [number[], number[]][] = [];
  for (const l of lines) for (let i = 0; i + 1 < l.length; i += 2) segs.push([l[i], l[i + 1]]);
  const lens = segs.map(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
  const total = lens.reduce((x, y) => x + y, 0);
  return (t: number) => {
    let d = t * total;
    for (let i = 0; i < segs.length; i++) {
      if (d <= lens[i]) {
        const [p, q] = segs[i], f = d / (lens[i] || 1);
        return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
      }
      d -= lens[i];
    }
    return segs[segs.length - 1][1];
  };
}

/** where the world's light comes from, as it forms (as in the shader) */
function lightDir(form: number) {
  const la = 4.64 - 2.4 * form;
  return new THREE.Vector3(Math.cos(la) * 0.85, 0.45, Math.sin(la) * 0.85).normalize();
}

/** the picture's tilt: lying almost flat as the neuron gathers, rising as the
 * circuit reaches it, never quite upright */
function tiltAt(beat: number) {
  return 1.25 - 0.42 * smootherJs((beat - 2.1) / 0.9) - 0.4 * smootherJs((beat - 3.05) / 0.95);
}

/** the stars on the camera's path: a long tube round it, none on the axis */
function makeStars() {
  const rand = rng(41);
  const far = -80, near = 0;
  const pos = new Float32Array(STARS * 3), seed = new Float32Array(STARS);
  const linePos = new Float32Array(STARS * 6), lineSeed = new Float32Array(STARS * 2), tail = new Float32Array(STARS * 2);
  for (let i = 0; i < STARS; i++) {
    const a = rand() * Math.PI * 2, r = 1.2 + Math.pow(rand(), 1.6) * 22;
    const p = [Math.cos(a) * r, Math.sin(a) * r * 0.7, near + (far - near) * rand()];
    const s = rand();
    pos.set(p, i * 3);
    seed[i] = s;
    linePos.set([...p, ...p], i * 6);
    lineSeed.set([s, s], i * 2);
    tail.set([0, 1], i * 2);
  }
  const points = new THREE.BufferGeometry();
  points.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  points.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  points.setAttribute('aTail', new THREE.BufferAttribute(new Float32Array(STARS), 1));
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  lines.setAttribute('aSeed', new THREE.BufferAttribute(lineSeed, 1));
  lines.setAttribute('aTail', new THREE.BufferAttribute(tail, 1));
  return { points, lines };
}

// every layer adds light, none hides another
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

function Story() {
  const { camera, invalidate, gl, size } = useThree();
  const [ready, setReady] = useState(false);
  const [tiles, setTiles] = useState<Box[]>(roomBus.tiles);
  const clock = useRef({ time: 0, spin: 0, z: CAM_AT[0], speed: 0, drift: 0, raw: 0 });
  const glowMesh = useRef<THREE.Mesh>(null);
  const picSize = useRef({ PW: 1, PH: 1 });
  const { scene } = useThree();
  // the light pass: a half-size, mipmapped copy of the frame, and one quad
  const light = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    const mat = new THREE.ShaderMaterial({
      vertexShader: LIGHT_VERT,
      fragmentShader: LIGHT_FRAG,
      uniforms: {
        tLight: { value: target.texture },
        uFrom: { value: new THREE.Vector2(0.5, 0.5) },
        uAmt: { value: 0 },
        uShafts: { value: 1 },
        uFlash: { value: 0 },
        uBeat: { value: 0 },
        uRaw: { value: 0 },
        uAspect: { value: 1 },
      },
      ...additive,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    const overlay = new THREE.Scene();
    overlay.add(quad);
    return { target, mat, overlay, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }, []);
  useEffect(() => {
    const dpr = gl.getPixelRatio();
    light.target.setSize(Math.max(2, Math.round((size.width * dpr) / 2)), Math.max(2, Math.round((size.height * dpr) / 2)));
    light.mat.uniforms.uAspect.value = size.width / Math.max(1, size.height);
  }, [size.width, size.height, gl, light]);
  useEffect(() => () => light.target.dispose(), [light]);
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
          uCells: { value: atlas.cells },
          uReach: { value: 0 },
          uRaw: { value: 0 },
          uPW: { value: 1 },
          uRunNear: { value: -(CAM_AT[SYNAPSE] - 1.5) },
          uSphereAt: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uPicAt: { value: new THREE.Vector3() },
          uTilt: { value: 1.25 },
          uYaw: { value: 0 },
          uAtlas: { value: atlas.tex },
          uColor: { value: new THREE.Color('#f2efe9') },
          uRed: { value: new THREE.Color('#ff2a1f') },
          uMetal: { value: new THREE.Color('#c4c8cf') },
        },
        ...additive,
      }),
    [gl, atlas],
  );
  const glow = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: { uGlow: { value: 0 }, uCore: { value: 0 }, uColor: { value: new THREE.Color('#f2efe9') } },
        ...additive,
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
          uOpen: { value: 0 },
          uLight: { value: new THREE.Vector3(0, 0, 1) },
          uColor: { value: new THREE.Color('#f2efe9') },
        },
        side: THREE.DoubleSide,
        ...additive,
      }),
    [],
  );
  const starMats = useMemo(() => {
    const make = (line: number) =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: {
          uPx: { value: gl.getPixelRatio() },
          uTrail: { value: 0 },
          uLine: { value: line },
          uCamZ: { value: CAM_AT[0] },
          uDrift: { value: 0 },
          uColor: { value: new THREE.Color('#f2efe9') },
        },
        ...additive,
      });
    return { points: make(0), lines: make(0.0001) };
  }, [gl]);
  const stars = useMemo(() => makeStars(), []);

  // the world keeps to the right of the text column, whole on any width
  const sphere = useMemo(() => {
    const { visW, visH } = screenPlane(size.width, size.height);
    return { at: new THREE.Vector3(visW * 0.24, -0.1, CAM_AT[1] - CAM_Z), radius: Math.min(1.5, visW * 0.16, visH * 0.3) };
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
      const meta = [0.45 + Math.pow(rand(), 1.5) * 1.1, 0.016 + rand() * 0.03, rand()];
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
    const front = CAM_AT[1] - (sphereAt.z + radius);
    const letter = (LETTER_PX / H) * 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * front;
    material.uniforms.uLetter.value = letter;

    // the lines of script round the world, each ring as many cells as fit
    const ring: [number, number, number, number, number][] = []; // theta, phi, glyph, word's middle theta, place from the middle
    const seq = atlas.sequence;
    const rows = Math.max(6, Math.floor((Math.PI * radius * 0.86) / (letter * 1.6)));
    for (let j = 0; j < rows; j++) {
      const phi = Math.PI * 0.43 * (2 * (j / (rows - 1)) - 1);
      const count = Math.floor((2 * Math.PI * radius * Math.cos(phi)) / letter);
      const offset = Math.floor(rand() * seq.length);
      // increasing theta runs left to right across the front (theta = 3pi/2)
      const dt = (2 * Math.PI) / count;
      for (let k = 0; k < count; k++) {
        const q = (k + offset) % seq.length;
        const [at, len] = atlas.place[q];
        const th = Math.PI / 2 + (k + 0.5) * dt;
        const mid = (len - 1) / 2;
        ring.push([th, phi, seq[q], th + (mid - at) * dt, at - mid]);
      }
    }
    // which points write the world: an even pick from all over the title
    const order = Array.from({ length: N }, (_, i) => i);
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const role = new Int32Array(N).fill(-1);
    ring.slice(0, N).forEach((_, k) => (role[order[k]] = k));

    // the picture lies below the text, a little beyond paragraph 2
    const PW = visW * 0.88, PH = visH * 0.75;
    picSize.current = { PW, PH };
    material.uniforms.uPW.value = PW;
    material.uniforms.uPicAt.value.set(0, -1.3, CAM_AT[PICTURE] - CAM_Z - 0.6);
    const pic = buildPicture(rand, PW, PH);

    const pos = new Float32Array(N * 3);
    const ringA = new Float32Array(N * 4);
    const picA = new Float32Array(N * 3);
    const synEnd = new Float32Array(N * 3);
    const cas = new Float32Array(N * 3);
    const run = new Float32Array(N * 3);
    const runAt = buildRun(rand, CAM_AT[SYNAPSE] - 1.5, CAM_AT[CASES] - CAM_Z - 1);
    const meta = new Float32Array(N * 4);
    const delay = new Float32Array(N);
    const golden = Math.PI * (3 - Math.sqrt(5));
    const casesZ = CAM_AT[CASES] - CAM_Z;
    for (let i = 0; i < N; i++) {
      const [wx, wy] = plane.at(word[i][0], word[i][1]);
      pos.set([wx, wy, 0], i * 3);
      let glyph = 0;
      if (role[i] >= 0) {
        const [th, ph, g, mid, at] = ring[role[i]];
        ringA.set([th, ph, mid, at], i * 4);
        glyph = g;
      } else {
        // the rest sit evenly on the sphere, unseen (Fibonacci)
        const y = 1 - (2 * (i + 0.5)) / N;
        const th = Math.PI / 2 + ((golden * i) % (Math.PI * 2));
        ringA.set([th, Math.asin(y) * 0.95, th, 0], i * 4);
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
        picA.set([pp[0], pp[1], pp[2]], i * 3);
        grow = pp[3];
        kind = pp[4];
      }
      const [cx, cy] = plane.at(cases[i][0], cases[i][1]);
      cas.set([cx, cy, casesZ], i * 3);
      run.set(runAt(rand()), i * 3);
      meta.set([rand(), grow, glyph, kind], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRing', new THREE.BufferAttribute(ringA, 4));
    g.setAttribute('aPic', new THREE.BufferAttribute(picA, 3));
    g.setAttribute('aSynEnd', new THREE.BufferAttribute(synEnd, 3));
    g.setAttribute('aRun', new THREE.BufferAttribute(run, 3));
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
    const dt = Math.min(delta, 0.05);
    const u = material.uniforms.uBeat;
    const target = roomBus.beat;
    const beat = THREE.MathUtils.damp(u.value, target, 5, delta);
    const moving = Math.abs(beat - target) > 1e-4;
    u.value = moving ? beat : target;
    // the synapse's signals run on the scroll itself, through its hold
    const s = material.uniforms.uSynT;
    const synTarget = Math.min(1, Math.max(0, (roomBus.raw - SYNAPSE) / HOLD));
    const syn = THREE.MathUtils.damp(s.value, synTarget, 6, delta);
    const synMoving = Math.abs(syn - synTarget) > 1e-4;
    s.value = synMoving ? syn : synTarget;

    const form = smootherJs(u.value / 0.95);
    const open = smootherJs((u.value - 1.08) / 0.72);
    // the world alone runs on a clock: a very slow turn, the rays' breath and
    // the light along them, only while it is on screen
    const alive = roomBus.visible && u.value > 0.15 && u.value < 1.9;
    if (alive) {
      clock.current.time += dt;
      clock.current.spin += dt * SPIN * (1 - open);
    }
    material.uniforms.uTilt.value = tiltAt(u.value);
    material.uniforms.uYaw.value = 0.32 * (1 - smootherJs((u.value - 2.2) / 1.8));
    const flare = Math.sin(Math.PI * open);
    const settle = (0.5 * Math.sin(Math.PI * form) + 0.5 * form) * (1 - smootherJs((u.value - 1.7) / 0.25));
    glow.uniforms.uGlow.value = settle * (0.9 + 0.1 * Math.sin(clock.current.time * 0.7));
    glow.uniforms.uCore.value = 0.4 * flare;
    glowMesh.current?.scale.setScalar(1 + 2.5 * open);
    rayMat.uniforms.uGlow.value = settle * 2.4 * (1 + 0.8 * flare);
    rayMat.uniforms.uOpen.value = open;
    rayMat.uniforms.uTime.value = clock.current.time;
    clock.current.raw = THREE.MathUtils.damp(clock.current.raw, roomBus.raw, 6, delta);
    const raw = clock.current.raw;
    // the rays turn with the scroll as well as on their own
    rayMat.uniforms.uTurn.value = (1 - form) * 2.2 + clock.current.spin + raw * 0.45;
    material.uniforms.uSpin.value = clock.current.spin + raw * 0.45;
    material.uniforms.uRaw.value = raw;
    // the axon and the last wire reach for each other through the synapse's hold
    material.uniforms.uReach.value = smootherJs((raw - SYNAPSE + 0.6) / 1.1);
    rayMat.uniforms.uLight.value.copy(lightDir(form));

    // fly towards the paragraph in focus, straight ahead; the stars draw out
    // into trails as fast as the camera moves
    const z = camAt(u.value);
    const speed = Math.abs(z - clock.current.z) / Math.max(dt, 1e-3);
    clock.current.z = z;
    clock.current.speed = THREE.MathUtils.damp(clock.current.speed, speed, 8, delta);
    // a steady cruise inwards, faster while the camera itself travels
    clock.current.drift += dt * CRUISE;
    const trail = Math.min(4, (clock.current.speed + CRUISE) * 0.05);
    for (const m of [starMats.points, starMats.lines]) {
      m.uniforms.uCamZ.value = z;
      m.uniforms.uDrift.value = clock.current.drift;
    }
    starMats.lines.uniforms.uTrail.value = trail;
    starMats.lines.uniforms.uLine.value = Math.min(0.7, trail * 0.35) + 0.0001;
    camera.position.set(0, 0, z);

    // where the light pours from: the world's middle while it shines, the
    // synapse's gap while the picture stands
    const b = u.value;
    const worldAmt = 0.35 * form * (1 - smootherJs((b - 1.55) / 0.3));
    const picAmt = 0.5 * smootherJs((b - 2.35) / 0.5) * (1 - smootherJs((b - 4.1) / 0.45));
    const lm = light.mat.uniforms;
    // a burst of light as the traces rise into the cases
    const casesAmt = 0.5 * Math.exp(-Math.pow((b - 4.84) / 0.12, 2));
    lm.uAmt.value = worldAmt + picAmt + casesAmt;
    lm.uBeat.value = b;
    lm.uRaw.value = raw;
    const from = new THREE.Vector3();
    if (casesAmt > Math.max(picAmt, worldAmt)) {
      from.set(0, 0, CAM_AT[CASES] - CAM_Z);
      lm.uShafts.value = 0.7;
      lm.uFlash.value = 0;
    } else if (picAmt > worldAmt) {
      const { PH } = picSize.current;
      const tilt = tiltAt(b), yaw = material.uniforms.uYaw.value as number;
      const ly = -0.04 * PH;
      const local = new THREE.Vector3(0, ly * Math.cos(tilt), -ly * Math.sin(tilt)).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      from.copy(material.uniforms.uPicAt.value).add(local);
      lm.uShafts.value = 1.0;
      // a red core while signals cross
      const t = material.uniforms.uSynT.value as number;
      lm.uFlash.value = smootherJs((t - 0.15) / 0.2) * (1 - smootherJs((t - 0.85) / 0.15));
    } else {
      from.copy(sphere.at);
      lm.uShafts.value = 0.8;
      lm.uFlash.value = 0;
    }
    camera.updateMatrixWorld();
    from.project(camera);
    lm.uFrom.value.set(from.x * 0.5 + 0.5, from.y * 0.5 + 0.5);

    // the frame, then (while there is light to scatter) its light over it
    gl.setRenderTarget(null);
    gl.render(scene, camera);
    if (lm.uAmt.value > 0.002) {
      gl.setRenderTarget(light.target);
      gl.clear();
      gl.render(scene, camera);
      gl.setRenderTarget(null);
      const auto = gl.autoClear;
      gl.autoClear = false;
      gl.render(light.overlay, light.cam);
      gl.autoClear = auto;
    }
    // the flight never stops while the room is on screen
    if (roomBus.visible) invalidate();
  }, 1);

  if (!geometry) return null;
  return (
    <>
      <points geometry={stars.points} material={starMats.points} frustumCulled={false} />
      <lineSegments geometry={stars.lines} material={starMats.lines} frustumCulled={false} />
      <mesh ref={glowMesh} position={[sphere.at.x, sphere.at.y, sphere.at.z - 0.05]} material={glow} frustumCulled={false}>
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
        camera={{ position: [0, 0, CAM_AT[0]], fov: FOV, near: 0.1, far: 120 }}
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
