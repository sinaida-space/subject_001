import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roomBus, type FinalBox } from '@/lib/roomBus';

// The Statement, told by one set of points. Each paragraph has its scene, and
// the same points travel from one to the next as the reader scrolls:
//
//   title     the word STATEMENT, written in stars
//   lead      the word comes apart and settles into a world, its surface
//             written in tiny glyphs, turning towards the light
//   1         the world breaks into lines of script, many languages, each
//             with its border; then space bends and the lines run together
//   2         the glyphs regroup as a network: a neuron branching on one
//             side, circuit traces on the other, growing towards each other
//   3         they connect, synapses flash at the joins (one red), and the
//             whole network gathers into the lines of the last paragraph,
//             which then appears as text
//
// The camera only dollies straight ahead, in step with the text, so the
// reader flies towards each paragraph. No clock: the scroll is the only input,
// the scene holds still when the reader does, and scrolling back plays it in
// reverse. Fades are ordered dither, the glow is a soft core per point.

const N = 9000;
const STEP_Z = 1; // the camera's dolly per beat, world units
const FOV = 50;
const CAM_Z = 6;

// one glyph atlas, 8 x 8 cells: cell 0 is a soft star, then ten letters
// from each of six scripts
const SCRIPTS = ['AEKRSWamgy', 'ЖЯЩЛФДБЮжы', 'ΩΣΨΦΛΔΞΠθλ', '語光心夢水木人あの空', 'عشضقلمنهيب', 'कखगअमनसरहत'];

const VERT = /* glsl */ `
  attribute vec3 aSphere;
  attribute vec3 aCloud;
  attribute vec3 aNet;
  attribute vec3 aText;
  attribute float aSeed;
  attribute float aGlyph;
  attribute float aGrow;
  attribute float aSpark;
  attribute float aSparse;
  uniform float uBeat;
  uniform float uPx;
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
    vec3 dust = normalize(vec3(fract(aSeed * 91.7) - 0.5, fract(aSeed * 47.3) - 0.5, fract(aSeed * 13.1) - 0.5));

    // the world: a sphere that turns, lit by a dawn that sweeps round it
    float turn = smoother((uBeat - 0.4) / 1.4) * 2.2;
    float c = cos(turn), s = sin(turn);
    vec3 w = vec3(c * aSphere.x + s * aSphere.z, aSphere.y, -s * aSphere.x + c * aSphere.z);
    float dawn = -1.4 + smoother((uBeat - 0.5) / 1.2) * 2.6;
    float day = smoothstep(-0.2, 0.4, dot(normalize(w), normalize(vec3(cos(dawn), 0.3, sin(dawn)))));
    vec3 sphere = uSphereAt + w * uRadius;

    // the lines of script, and the bend of space that runs them together
    float warp = smoother((uBeat - 1.75) / 0.5);
    vec2 q = aCloud.xy - uSphereAt.xy;
    float r = length(q);
    float swirl = warp * 2.4 * exp(-r * r * 0.3);
    vec3 cloud = vec3(uSphereAt.x + cos(swirl) * q.x - sin(swirl) * q.y,
                      uSphereAt.y + sin(swirl) * q.x + cos(swirl) * q.y,
                      aCloud.z + warp * 0.8 * sin(r * 1.7 + aSeed * 3.0));

    float m1 = win(0.15, 0.95, aSeed);
    float m2 = win(1.2, 1.75, aSeed);
    // the network grows: points near the roots arrive first, the joins last
    float m3 = win(2.25, 3.0, aGrow);
    float m4 = win(3.5, 3.86, aSeed);

    vec3 p = position;
    p = mix(p, sphere, m1) + dust * 0.6 * sin(3.14159 * m1);
    p = mix(p, cloud, m2) + dust * 0.5 * sin(3.14159 * m2);
    p = mix(p, aNet, m3) + dust * 0.25 * sin(3.14159 * m3);
    p = mix(p, aText, m4) + dust * 0.15 * sin(3.14159 * m4);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // glyphs on the world and in the languages, stars everywhere else
    vGlyphness = smoothstep(0.35, 0.9, m1) * (1.0 - m3);
    vGlyph = aGlyph;
    // the lit side of the world is bright, its night faint
    vLight = mix(1.0, 0.22 + 0.78 * day, m1 * (1.0 - m2));
    // only some points write: half on the world, an eighth in the lines of
    // script, so letters stay letters; the rest wait dark for the network
    float shown = mix(1.0, step(aSparse, 0.5), m1 * (1.0 - m2));
    shown = mix(shown, step(aSparse, 0.13), m2 * (1.0 - m3));
    vLight *= shown;
    // synapses flash once the network has joined
    float spark = step(0.5, aSpark) * smoother((uBeat - 3.05) / 0.12) * (1.0 - smoother((uBeat - 3.45) / 0.15));
    vLight += spark * 2.5;
    vRed = step(1.5, aSpark) * spark;
    // the points give way to the real text at the end
    vVis = 1.0 - smoother((uBeat - 3.87) / 0.06);

    float size = mix(5.0, 8.0, m1);
    size = mix(size, 15.0, m2);
    size = mix(size, 3.6, m3);
    size = mix(size, 2.4, m4);
    gl_PointSize = uPx * size * (0.85 + 0.3 * min(vLight, 1.0)) * (1.0 + spark * 1.5);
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
  void main() {
    // fades are a pattern of whole pixels, never a blur
    if (vVis < bayer(gl_FragCoord.xy)) discard;
    vec2 d = gl_PointCoord - 0.5;
    float star = exp(-dot(d, d) * 16.0);
    vec2 cell = vec2(mod(vGlyph, 8.0), floor(vGlyph / 8.0));
    vec2 uv = vec2((cell.x + gl_PointCoord.x) / 8.0, 1.0 - (cell.y + gl_PointCoord.y) / 8.0);
    float glyph = texture2D(uAtlas, uv).a;
    float a = mix(star, glyph, vGlyphness) * vLight;
    if (a < 0.03) discard;
    vec3 col = mix(uColor, uRed, vRed);
    gl_FragColor = vec4(col * a, a);
  }
`;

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

function makeAtlas(): THREE.CanvasTexture {
  const size = 512, cell = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `44px system-ui, 'Noto Sans', sans-serif`;
    let k = 1;
    for (const script of SCRIPTS) {
      for (const ch of script) {
        ctx.fillText(ch, (k % 8) * cell + cell / 2, Math.floor(k / 8) * cell + cell / 2 + 2);
        k++;
      }
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  return tex;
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

function Story() {
  const { camera, invalidate, gl, size } = useThree();
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState<FinalBox | null>(roomBus.finalBox);
  useEffect(() => {
    document.fonts.ready.then(() => setReady(true));
    const sync = () => setBox(roomBus.finalBox);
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
          uPx: { value: gl.getPixelRatio() },
          uSphereAt: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uAtlas: { value: atlas },
          uColor: { value: new THREE.Color('#f2efe9') },
          uRed: { value: new THREE.Color('#ff2a1f') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [gl, atlas],
  );

  const geometry = useMemo(() => {
    if (!ready || !box) return null;
    const rand = rng(11);
    const W = Math.round(size.width), H = Math.round(size.height);
    const plane = screenPlane(W, H);
    const { visW, visH } = plane;

    // title: STATEMENT across the top, in the display face
    const titlePx = Math.min(W * 0.11, 180);
    const word = toN(
      sampleText((ctx) => {
        ctx.font = `${titlePx}px 'Geist Pixel', monospace`;
        ctx.textBaseline = 'top';
        ctx.fillText('STATEMENT', W * 0.05, Math.max(H * 0.2, roomBus.titleY));
      }, W, H, 3),
      rand,
    );
    // last paragraph: the same lines the page will show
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

    // the world keeps to the right of the text column, whole on any width
    const sphereAt = new THREE.Vector3(visW * 0.24, -0.1, -STEP_Z);
    material.uniforms.uSphereAt.value.copy(sphereAt);
    material.uniforms.uRadius.value = Math.min(1.5, visW * 0.16, visH * 0.3);

    const net = buildNetwork(rand, visW * 0.22, -0.1, -3 * STEP_Z, Math.min(visW * 0.42, 4.2));

    const pos = new Float32Array(N * 3);
    const sph = new Float32Array(N * 3);
    const cloud = new Float32Array(N * 3);
    const netA = new Float32Array(N * 3);
    const txt = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    const glyph = new Float32Array(N);
    const grow = new Float32Array(N);
    const spark = new Float32Array(N);
    const sparse = new Float32Array(N);
    const golden = Math.PI * (3 - Math.sqrt(5));
    const rows = 22;
    for (let i = 0; i < N; i++) {
      const [wx, wy] = plane.at(word[i][0], word[i][1]);
      pos.set([wx, wy, 0], i * 3);
      // the world: an even spread of points on a sphere (Fibonacci)
      const y = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - y * y), th = golden * i;
      sph.set([Math.cos(th) * rr, y, Math.sin(th) * rr], i * 3);
      // the languages: rows of glyphs in depth, one script per row
      const row = i % rows;
      const along = Math.floor(i / rows) / (N / rows);
      cloud.set([visW * (0.03 + along * 0.45), (row / (rows - 1) - 0.5) * visH * 0.82, -2 * STEP_Z + (((row * 7) % 5) - 2) * 0.45], i * 3);
      glyph[i] = 1 + (row % SCRIPTS.length) * 10 + Math.floor(rand() * 10);
      // the network, spread over every point (repeats where it has fewer)
      const n = net[Math.floor((i * net.length) / N)];
      netA.set([n[0] + (rand() - 0.5) * 0.01, n[1] + (rand() - 0.5) * 0.01, n[2]], i * 3);
      grow[i] = n[3] / 1.15;
      spark[i] = n[4];
      const [tx, ty] = plane.at(text[i][0], text[i][1]);
      txt.set([tx, ty, -4 * STEP_Z], i * 3);
      seed[i] = rand();
      sparse[i] = rand();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSphere', new THREE.BufferAttribute(sph, 3));
    g.setAttribute('aCloud', new THREE.BufferAttribute(cloud, 3));
    g.setAttribute('aNet', new THREE.BufferAttribute(netA, 3));
    g.setAttribute('aText', new THREE.BufferAttribute(txt, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aGlyph', new THREE.BufferAttribute(glyph, 1));
    g.setAttribute('aGrow', new THREE.BufferAttribute(grow, 1));
    g.setAttribute('aSpark', new THREE.BufferAttribute(spark, 1));
    g.setAttribute('aSparse', new THREE.BufferAttribute(sparse, 1));
    return g;
  }, [ready, box, size.width, size.height, material]);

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
    // fly towards the paragraph in focus, straight ahead
    camera.position.set(0, 0, CAM_Z - u.value * STEP_Z);
    if (moving) invalidate();
  });

  return geometry ? <points geometry={geometry} material={material} frustumCulled={false} /> : null;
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
