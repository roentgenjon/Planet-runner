import { Vector3 } from 'three';

/**
 * Hilfsfunktionen für Bewegung auf der Kugeloberfläche.
 * Alle Richtungen ("dir") sind Einheitsvektoren vom Planetenmittelpunkt (0,0,0) nach außen.
 */

/** Bodenhöhe relativ zum sichtbaren Mesh-Radius (Facetten-Kompromiss, siehe Planet.ts). */
export const GROUND_FACTOR = 0.9975;

export function groundRadius(planetRadius: number): number {
  return planetRadius * GROUND_FACTOR;
}

export function randomUnitVector(target: Vector3, rnd: () => number = Math.random): Vector3 {
  const z = rnd() * 2 - 1;
  const a = rnd() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return target.set(r * Math.cos(a), z, r * Math.sin(a));
}

/** Winkel (Bogenmaß) zwischen zwei Einheitsvektoren. */
export function angleBetween(a: Vector3, b: Vector3): number {
  return Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
}

/** Entfernt die Komponente in Richtung `up` und normalisiert -> Tangentenvektor. */
export function toTangent(v: Vector3, up: Vector3): Vector3 {
  v.addScaledVector(up, -v.dot(up));
  if (v.lengthSq() < 1e-10) {
    // Entartet: beliebige Tangente wählen
    v.set(1, 0, 0);
    v.addScaledVector(up, -v.dot(up));
    if (v.lengthSq() < 1e-10) v.set(0, 0, 1).addScaledVector(up, -up.z);
  }
  return v.normalize();
}

/** Vorzeichenbehafteter Winkel von `from` nach `to` um die Achse `up` (beides Tangenten). */
const _cross = new Vector3();
export function signedAngle(from: Vector3, to: Vector3, up: Vector3): number {
  _cross.crossVectors(from, to);
  return Math.atan2(_cross.dot(up), from.dot(to));
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Frame-unabhängiger Glättungsfaktor für lerp: 1 - exp(-rate * dt). */
export function damp(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** Deterministischer PRNG (mulberry32) für reproduzierbare Planeten-Deko. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Einfaches 3D-Value-Noise (0..1) – ausreichend für Planetenfarben. */
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function noise3(x: number, y: number, z: number, seed = 1): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  return lerp(
    lerp(lerp(c000, c100, sx), lerp(c010, c110, sx), sy),
    lerp(lerp(c001, c101, sx), lerp(c011, c111, sx), sy),
    sz,
  );
}
