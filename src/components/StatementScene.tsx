import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roomBus } from '@/lib/roomBus';

// The word becomes a world. At the top of the Statement the title STATEMENT
// is made of stars, the same soft stars as the field behind it. As the reader
// scrolls, the word comes apart and its stars settle into a small world, a
// sphere of points beside the text. From there the scroll turns the world and
// carries a line of dawn across it: light and movement, from the word itself.
//
// Every star is one point with a soft round core and additive light, sparse
// enough that nothing clumps into a glow. No clock: the scroll is the only
// input, so the scene holds still when the reader does, and scrolling back
// puts the word together again.

const WORD = 'STATEMENT';
const SAMPLE = 5; // px between sampled points of the rendered word
const WORLD_RADIUS = 1.45; // at most; narrower screens get a smaller world
const MORPH_END = 0.25; // the word is a world by the first paragraph (StatementRoom's LEAD beat)

const VERT = /* glsl */ `
  attribute vec3 aWorld;
  attribute float aSeed;
  uniform float uMorph;
  uniform float uTurn;
  uniform float uDawn;
  uniform float uPx;
  uniform vec3 uCentre;
  varying float vLight;
  float smoother(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
  void main() {
    // each star leaves the word at its own moment, so the word frays rather than pops
    float m = smoother((uMorph - aSeed * 0.35) / 0.65);
    // the world turns with the scroll
    float c = cos(uTurn), s = sin(uTurn);
    vec3 w = vec3(c * aWorld.x + s * aWorld.z, aWorld.y, -s * aWorld.x + c * aWorld.z);
    vec3 target = uCentre + w;
    // on the way, each star drifts out a little, like dust lifting off
    vec3 drift = normalize(vec3(fract(aSeed * 91.7) - 0.5, fract(aSeed * 47.3) - 0.5, fract(aSeed * 13.1) - 0.5)) * 0.9;
    vec3 p = mix(position, target, m) + drift * sin(3.14159 * m);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // dawn: a light that sweeps round the world; the night side keeps a faint glow
    vec3 n = normalize(w);
    vec3 sun = normalize(vec3(cos(uDawn), 0.25, sin(uDawn)));
    float day = smoothstep(-0.15, 0.35, dot(n, sun));
    vLight = mix(1.0, 0.18 + 0.82 * day, m);
    gl_PointSize = uPx * (0.75 + 0.5 * vLight);
  }
`;

const FRAG = /* glsl */ `
  varying float vLight;
  uniform vec3 uColor;
  void main() {
    // a soft round star: bright core, quick falloff
    vec2 d = gl_PointCoord - 0.5;
    float a = exp(-dot(d, d) * 18.0);
    if (a < 0.02) discard;
    gl_FragColor = vec4(uColor * vLight * a, a * vLight);
  }
`;

// deterministic noise, so the world keeps its shape between visits
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** the word, rendered once and sampled into points, in world units */
function sampleWord(widthUnits: number): Float32Array {
  const w = 1400, h = 260;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) return new Float32Array();
  ctx.fillStyle = '#fff';
  ctx.font = `200px 'Geist Pixel', monospace`;
  ctx.textBaseline = 'middle';
  const tw = Math.min(w, ctx.measureText(WORD).width);
  ctx.fillText(WORD, 0, h / 2);
  const data = ctx.getImageData(0, 0, w, h).data;
  const scale = widthUnits / tw;
  const pts: number[] = [];
  for (let y = 0; y < h; y += SAMPLE) {
    for (let x = 0; x < tw; x += SAMPLE) {
      if (data[(y * w + x) * 4 + 3] > 128) pts.push(x * scale, (h / 2 - y) * scale, 0);
    }
  }
  return new Float32Array(pts);
}

function World() {
  const { camera, invalidate, gl, size } = useThree();
  const [fontReady, setFontReady] = useState(false);
  useEffect(() => {
    document.fonts.load(`200px 'Geist Pixel'`).then(
      () => setFontReady(true),
      () => setFontReady(true),
    );
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uMorph: { value: 0 },
          uTurn: { value: 0 },
          uDawn: { value: -Math.PI / 2 },
          uPx: { value: 6 * gl.getPixelRatio() },
          uCentre: { value: new THREE.Vector3() },
          uColor: { value: new THREE.Color('#f2efe9') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [gl],
  );

  const geometry = useMemo(() => {
    if (!fontReady) return null;
    // the word spans most of the visible width at the top of the stage
    const cam = camera as THREE.PerspectiveCamera;
    const visH = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.position.z;
    const visW = visH * (size.width / size.height);
    const word = sampleWord(visW * 0.8);
    const n = word.length / 3;
    for (let i = 0; i < n; i++) {
      word[i * 3] += -visW / 2 + visW * 0.06;
      word[i * 3 + 1] += visH * 0.16;
    }
    // the world keeps to the right of the text column, whole on any width
    const radius = Math.min(WORLD_RADIUS, visW * 0.16, visH * 0.3);
    material.uniforms.uCentre.value.set(visW * 0.27, -0.15, 0);
    // the same number of points on the world, spread evenly (Fibonacci sphere)
    const rand = rng(7);
    const world = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - y * y);
      const th = golden * i;
      const k = radius * (0.97 + 0.06 * rand());
      world[i * 3] = Math.cos(th) * r * k;
      world[i * 3 + 1] = y * k;
      world[i * 3 + 2] = Math.sin(th) * r * k;
      seed[i] = rand();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(word, 3));
    g.setAttribute('aWorld', new THREE.BufferAttribute(world, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    return g;
  }, [fontReady, camera, size.width, size.height, material]);


  useEffect(() => {
    roomBus.listeners.add(invalidate);
    return () => void roomBus.listeners.delete(invalidate);
  }, [invalidate]);
  useEffect(() => invalidate(), [geometry, invalidate]);

  useFrame((_, delta) => {
    const p = roomBus.progress;
    const u = material.uniforms;
    const morph = THREE.MathUtils.damp(u.uMorph.value, Math.min(1, p / MORPH_END), 5, delta);
    const turn = THREE.MathUtils.damp(u.uTurn.value, p * Math.PI * 1.1, 5, delta);
    // dawn rises over the world while the statement is read
    const dawn = THREE.MathUtils.damp(u.uDawn.value, -Math.PI / 2 + Math.max(0, p - MORPH_END * 0.5) * Math.PI * 1.25, 5, delta);
    const moving = Math.abs(morph - u.uMorph.value) + Math.abs(turn - u.uTurn.value) + Math.abs(dawn - u.uDawn.value) > 1e-4;
    u.uMorph.value = morph;
    u.uTurn.value = turn;
    u.uDawn.value = dawn;
    if (moving) invalidate();
  });

  return geometry ? <points geometry={geometry} material={material} /> : null;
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
        camera={{ position: [0, 0, 6], fov: 50, near: 0.1, far: 40 }}
        gl={{ antialias: false, alpha: true, powerPreference: 'high-performance' }}
        dpr={[1, 1.5]}
        style={{ background: 'transparent' }}
      >
        <World />
      </Canvas>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
