import { useMemo } from 'react';
import * as THREE from 'three';
import { flightPose } from '@/lib/flight';

// The Statement's thread through the star field: one wire of dithered points
// runs along the camera's flight, and a grainy blob sits on it wherever a
// paragraph comes into focus, so reading the statement is flying from one
// knot of meaning to the next along a single line. Static geometry: the
// camera's flight (ParticleField) is the only motion, and it answers scroll.

const AHEAD = 4.6; // world units in front of the camera where a blob sits
// the blobs keep to the edges of the screen, left and right in turn, while the
// paragraphs hold the centre
const SIDE = 2.7;
const WIRE_POINTS = 2600;
const BLOB_POINTS = 900;

// deterministic noise, so the blobs keep their shape between visits
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(rand() || 1e-6)) * Math.cos(2 * Math.PI * rand());

/** a point AHEAD of the camera at page progress p, nudged sideways by `side` */
function ahead(p: number, side = 0): THREE.Vector3 {
  const f = flightPose(p);
  const fwd = new THREE.Vector3(-Math.sin(f.yaw), 0, -Math.cos(f.yaw));
  const right = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw));
  return new THREE.Vector3(f.x, f.y, f.z).addScaledVector(fwd, AHEAD).addScaledVector(right, side);
}

/** `stops`: page progress (0..1, as pageProgress) at which each paragraph is in focus */
export default function StatementThread({ stops }: { stops: number[] }) {
  const { wire, blobs } = useMemo(() => {
    const rand = rng(17);
    const from = Math.max(0, (stops[0] ?? 0) - 0.08);
    const to = Math.min(1, (stops[stops.length - 1] ?? 1) + 0.08);
    // the wire swings from blob to blob, across from the paragraph in focus
    const sideAt = (p: number) => {
      const k = stops.findIndex((s) => s > p);
      const sideOf = (i: number) => (i % 2 === 0 ? SIDE : -SIDE);
      if (k <= 0) return sideOf(k === 0 ? 0 : stops.length - 1);
      const f = (p - stops[k - 1]) / Math.max(1e-6, stops[k] - stops[k - 1]);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      return sideOf(k - 1) * (1 - e) + sideOf(k) * e;
    };
    // the wire: drawn as scattered grain
    const wirePos = new Float32Array(WIRE_POINTS * 3);
    for (let i = 0; i < WIRE_POINTS; i++) {
      const u = i / (WIRE_POINTS - 1);
      const p = from + (to - from) * u;
      const v = ahead(p, sideAt(p));
      wirePos[i * 3] = v.x + gauss(rand) * 0.012;
      wirePos[i * 3 + 1] = v.y + Math.sin(u * Math.PI * 4) * 0.35 + gauss(rand) * 0.012;
      wirePos[i * 3 + 2] = v.z + gauss(rand) * 0.012;
    }
    // the blobs: a few lumps of grain around each stop, never a clean sphere
    const blobPos = new Float32Array(stops.length * BLOB_POINTS * 3);
    stops.forEach((p, b) => {
      const u = (i0: number) => (i0 - from) / Math.max(1e-6, to - from);
      const c = ahead(p, sideAt(p));
      c.y += Math.sin(u(p) * Math.PI * 4) * 0.35;
      const lumps = Array.from({ length: 3 }, () => new THREE.Vector3(gauss(rand) * 0.12, gauss(rand) * 0.12, gauss(rand) * 0.12));
      for (let i = 0; i < BLOB_POINTS; i++) {
        const l = lumps[i % lumps.length];
        const k = (b * BLOB_POINTS + i) * 3;
        const r = 0.13 + 0.06 * rand();
        blobPos[k] = c.x + l.x + gauss(rand) * r;
        blobPos[k + 1] = c.y + l.y + gauss(rand) * r;
        blobPos[k + 2] = c.z + l.z + gauss(rand) * r;
      }
    });
    const geo = (arr: Float32Array) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      return g;
    };
    return { wire: geo(wirePos), blobs: geo(blobPos) };
  }, [stops]);

  if (!stops.length) return null;
  return (
    <group>
      {/* square points without a sprite read as dither grain, in the site's star white */}
      <points geometry={wire}>
        <pointsMaterial size={0.01} sizeAttenuation color="#e8e6e3" transparent opacity={0.4} depthWrite={false} />
      </points>
      <points geometry={blobs}>
        <pointsMaterial size={0.012} sizeAttenuation color="#e8e6e3" transparent opacity={0.6} depthWrite={false} />
      </points>
    </group>
  );
}

// Je suis le spectre d'une rose que tu portais hier au bal.
