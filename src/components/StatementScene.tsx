import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { roomBus } from '@/lib/roomBus';

// The Statement's own scene, over the star field and under the text. A few
// threads of dithered points run beside the camera; at every paragraph they
// braid into one knot (people and machines, held together), between
// paragraphs they loosen, and at the last paragraph they open into a flower.
//
// Drawn crisp on purpose: no bloom, no blur. Each point is one screen pixel
// block, and its fade with distance is an ordered (Bayer) dither, not alpha,
// so the scene reads as the site's dither, not as glow.
//
// The camera only dollies straight ahead, eased, no roll and no turns: the
// motion is the reading, and it must never make anyone seasick. A pure
// function of the room's scroll progress; scrolling back flies home.

const STEP = 6; // world units between two paragraphs
const AHEAD = 4.2; // a knot sits this far ahead of the camera when its paragraph is in focus
const SIDE = 2.6; // knots keep to the sides, left and right in turn; the text holds the centre
const STRANDS = 6;
const STRAND_POINTS = 1100;
const FLOWER_POINTS = 7000;
const PETALS = 6;

const VERT = /* glsl */ `
  uniform float uPx;
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float depth = -mv.z;
    // whole from 3.4 to 7 units away, dithered away nearer and farther
    vFade = smoothstep(1.6, 3.4, depth) * (1.0 - smoothstep(7.0, 10.5, depth));
    gl_PointSize = uPx;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vFade;
  // 4x4 Bayer threshold: the fade is a pattern of whole pixels, never a blur
  float bayer(vec2 p) {
    vec2 q = mod(floor(p), 4.0);
    int i = int(q.x + q.y * 4.0);
    float m[16];
    m[0]=0.0;m[1]=8.0;m[2]=2.0;m[3]=10.0;m[4]=12.0;m[5]=4.0;m[6]=14.0;m[7]=6.0;
    m[8]=3.0;m[9]=11.0;m[10]=1.0;m[11]=9.0;m[12]=15.0;m[13]=7.0;m[14]=13.0;m[15]=5.0;
    for (int k = 0; k < 16; k++) if (k == i) return (m[k] + 0.5) / 16.0;
    return 0.5;
  }
  void main() {
    if (vFade < bayer(gl_FragCoord.xy)) discard;
    gl_FragColor = vec4(uColor, 1.0);
  }
`;

// deterministic noise, so the scene keeps its shape between visits
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

function buildGeometry(count: number) {
  const rand = rng(29);
  const last = count - 1;
  const knotZ = (i: number) => -(i * STEP + AHEAD);
  const sideOf = (i: number) => (i % 2 === 0 ? SIDE : -SIDE);
  // the threads' centre line: from knot to knot, eased so it lingers at each
  const centre = (z: number) => {
    const u = (-z - AHEAD) / STEP; // 0 at the first knot, 1 at the second...
    const i = Math.max(0, Math.min(last - 1, Math.floor(u)));
    const f = ease(u - i);
    return {
      x: sideOf(i) * (1 - f) + sideOf(i + 1) * f,
      // crossing from one side to the other, the threads dip under the text
      y: -0.55 - 1.6 * Math.sin(Math.PI * Math.min(1, Math.max(0, u - Math.floor(u)))),
      // 0 at a knot, 1 halfway between two: how loose the braid is
      loose: Math.sin(Math.PI * Math.min(1, Math.max(0, u - Math.floor(u)))),
    };
  };

  const strands: number[] = [];
  const from = AHEAD - 2; // threads start just ahead of the first view
  const to = last * STEP + AHEAD; // and reach the flower
  for (let s = 0; s < STRANDS; s++) {
    const phase = (s / STRANDS) * Math.PI * 2;
    for (let i = 0; i < STRAND_POINTS; i++) {
      const t = from + ((to - from) * i) / (STRAND_POINTS - 1);
      const z = -t;
      const c = centre(z);
      const r = 0.04 + 0.32 * c.loose;
      const a = phase + t * 0.45;
      strands.push(c.x + Math.cos(a) * r + (rand() - 0.5) * 0.03, c.y + Math.sin(a) * r * 0.7 + (rand() - 0.5) * 0.03, z + (rand() - 0.5) * 0.04);
    }
  }

  // the flower at the last knot: petals in the plane facing the camera
  const fx = sideOf(last), fz = knotZ(last), fy = -0.55;
  const flower: number[] = [];
  for (let i = 0; i < FLOWER_POINTS; i++) {
    const th = rand() * Math.PI * 2;
    const petal = Math.abs(Math.cos((PETALS / 2) * th));
    const r = 0.95 * petal * Math.sqrt(rand());
    flower.push(fx + Math.cos(th) * r, fy + Math.sin(th) * r, fz + (rand() - 0.5) * 0.25 * (1 - petal));
  }

  const geo = (arr: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return g;
  };
  return { strands: geo(strands), flower: geo(flower) };
}

function Scene({ count }: { count: number }) {
  const { camera, invalidate, gl } = useThree();
  const { strands, flower } = useMemo(() => buildGeometry(count), [count]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { uPx: { value: 2 * gl.getPixelRatio() }, uColor: { value: new THREE.Color('#e8e6e3') } },
        depthWrite: false,
      }),
    [gl],
  );

  // redraw only when the reading moves
  useEffect(() => {
    roomBus.listeners.add(invalidate);
    return () => void roomBus.listeners.delete(invalidate);
  }, [invalidate]);

  useFrame((_, delta) => {
    const target = -roomBus.progress * (count - 1) * STEP;
    const z = THREE.MathUtils.damp(camera.position.z, target, 4, delta);
    camera.position.set(0, 0, z);
    if (Math.abs(z - target) > 0.001) invalidate();
  });

  return (
    <group>
      <points geometry={strands} material={material} />
      <points geometry={flower} material={material} />
    </group>
  );
}

export default function StatementScene({ count }: { count: number }) {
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
        camera={{ position: [0, 0, 0], fov: 55, near: 0.1, far: 40 }}
        gl={{ antialias: false, alpha: true, powerPreference: 'high-performance' }}
        dpr={[1, 1.5]}
        style={{ background: 'transparent' }}
      >
        <Scene count={count} />
      </Canvas>
    </div>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
