import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CUSHION_DEPTH,
  CUSHION_NOSE_HEIGHT,
  HALF_LENGTH,
  HALF_WIDTH,
  RAIL_TOP,
  RAIL_WIDTH,
} from '../core/constants';
import { CUSHIONS, POCKETS, type Pocket } from '../core/tableGeometry';
import { clothTexture, woodTexture } from './textures';

const LINER = 0.012;
export const FLOOR_Y = -0.82;

/** Builds the complete table from the same geometry the physics uses. */
export function createTable(roomEnv: THREE.Texture, clothColor: string): { group: THREE.Group; setCloth(color: string): void } {
  const group = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({
    color: clothColor,
    map: clothTexture(),
    roughness: 0.96,
    metalness: 0,
    envMap: roomEnv,
    envMapIntensity: 0.25,
  });
  cloth.map!.repeat.set(4.5, 4.5);
  cloth.bumpMap = cloth.map;
  cloth.bumpScale = 0.35;

  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = false, receive = true) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };

  add(bedGeometry(), cloth);
  add(mergeGeometries(CUSHIONS.map((_, i) => cushionGeometry(i)))!, cloth, true);

  const wood = new THREE.MeshPhysicalMaterial({
    map: woodTexture([38, 13, 6], [112, 48, 22], 11),
    roughness: 0.5,
    clearcoat: 0.5,
    clearcoatRoughness: 0.28,
    envMap: roomEnv,
    envMapIntensity: 0.85,
  });
  mitreWood(wood);
  add(frameGeometry(), wood, true);
  add(bodyGeometry(), wood, true);

  const brass = new THREE.MeshStandardMaterial({
    color: '#c79a4b',
    metalness: 1,
    roughness: 0.24,
    envMap: roomEnv,
    envMapIntensity: 1.5,
  });
  add(mergeGeometries(POCKETS.map(trimGeometry))!, brass);
  add(feetGeometry(), brass, true);

  const rubber = new THREE.MeshStandardMaterial({
    color: '#0c0b0a',
    roughness: 0.62,
    envMap: roomEnv,
    envMapIntensity: 0.5,
    side: THREE.DoubleSide,
  });
  add(mergeGeometries(POCKETS.map(linerGeometry))!, rubber, true);
  const dark = new THREE.MeshStandardMaterial({ color: '#0a0908', roughness: 0.9, side: THREE.DoubleSide });
  add(mergeGeometries(POCKETS.map(wellGeometry))!, dark, false, true);

  const pearl = new THREE.MeshPhysicalMaterial({
    color: '#efe6d2',
    roughness: 0.2,
    clearcoat: 1,
    envMap: roomEnv,
    iridescence: 0.5,
  });
  add(sightsGeometry(), pearl);

  // Head string and foot spot, as on a real cloth.
  const mark = new THREE.MeshBasicMaterial({ color: '#dff5e6', transparent: true, opacity: 0.16, depthWrite: false });
  const line = new THREE.PlaneGeometry(0.0022, HALF_WIDTH * 2).rotateX(-Math.PI / 2).translate(-HALF_LENGTH / 2, 0.0004, 0);
  const spot = new THREE.CircleGeometry(0.0055, 24).rotateX(-Math.PI / 2).translate(HALF_LENGTH / 2, 0.0004, 0);
  add(mergeGeometries([line, spot])!, mark, false, false);

  return { group, setCloth: (color) => cloth.color.set(color) };
}

/** Lays a 2D shape (x, z) flat on y = 0. */
const flat = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2);

function faceUp(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // rotateX(+90deg) maps shape-y to +z but turns faces downwards: flip the winding.
  const index = g.index!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 2));
    index.setX(i + 2, a);
  }
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

function bedGeometry(): THREE.BufferGeometry {
  const x = HALF_LENGTH + 0.115;
  const z = HALF_WIDTH + 0.138;
  const shape = new THREE.Shape([
    new THREE.Vector2(-x, -z),
    new THREE.Vector2(x, -z),
    new THREE.Vector2(x, z),
    new THREE.Vector2(-x, z),
  ]);
  for (const p of POCKETS) {
    const hole = new THREE.Path();
    hole.absarc(p.x, p.z, p.radius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return faceUp(flat(new THREE.ShapeGeometry(shape, 56)));
}

/** Cushion cross-section as (depth behind the nose, height above the cloth). */
const PROFILE: [number, number][] = [
  [0.0075, 0],
  [0.0028, CUSHION_NOSE_HEIGHT - 0.0085],
  [0.0007, CUSHION_NOSE_HEIGHT - 0.0028],
  [0, CUSHION_NOSE_HEIGHT],
  [0.0009, CUSHION_NOSE_HEIGHT + 0.0026],
  [0.0045, CUSHION_NOSE_HEIGHT + 0.0046],
  [0.02, CUSHION_NOSE_HEIGHT + 0.0068],
  [CUSHION_DEPTH + 0.004, RAIL_TOP - 0.0015],
];

function cushionGeometry(i: number): THREE.BufferGeometry {
  const c = CUSHIONS[i];
  const [a, b, bb, ba] = c.outline;
  const at = (nose: { x: number; z: number }, back: { x: number; z: number }, d: number) => {
    const t = d / CUSHION_DEPTH;
    return { x: nose.x + (back.x - nose.x) * t, z: nose.z + (back.z - nose.z) * t };
  };
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const push = (p: { x: number; z: number }, h: number) => {
    position.push(p.x, h, p.z);
    uv.push(p.x, p.z + h);
    return position.length / 3 - 1;
  };
  const rows = PROFILE.map(([d, h]) => [push(at(a, ba, d), h), push(at(b, bb, d), h)]);
  // Orient the faces outwards whatever the direction of the nose edge.
  const cross = (b.x - a.x) * c.normal.z - (b.z - a.z) * c.normal.x;
  const quad = (p: number, q: number, r: number, s: number) =>
    cross > 0 ? index.push(p, q, r, q, s, r) : index.push(p, r, q, q, r, s);
  for (let k = 0; k + 1 < rows.length; k++) quad(rows[k][0], rows[k][1], rows[k + 1][0], rows[k + 1][1]);
  // Facings (the ends that form the pocket jaws).
  for (const end of [0, 1]) {
    const nose = end ? b : a;
    const back = end ? bb : ba;
    const ring = PROFILE.map(([d, h]) => push(at(nose, back, d), h));
    ring.push(push(at(nose, back, CUSHION_DEPTH + 0.004), 0));
    const flip = cross > 0 === (end === 1);
    for (let k = 1; k + 1 < ring.length; k++)
      flip ? index.push(ring[0], ring[k + 1], ring[k]) : index.push(ring[0], ring[k], ring[k + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Inner contour of the wooden rails: a rectangle with a bay around each pocket. */
function innerContour(): THREE.Path {
  const X = HALF_LENGTH + CUSHION_DEPTH;
  const Z = HALF_WIDTH + CUSHION_DEPTH;
  const pts: THREE.Vector2[] = [];
  const arc = (p: Pocket, from: number, to: number) => {
    const r = p.radius + LINER;
    let sweep = to - from;
    while (sweep <= 0) sweep += Math.PI * 2;
    const n = 36;
    for (let i = 0; i <= n; i++) {
      const t = from + (sweep * i) / n;
      pts.push(new THREE.Vector2(p.x + Math.cos(t) * r, p.z + Math.sin(t) * r));
    }
  };
  // Pocket order counter-clockwise starting at the bottom left corner.
  const order = [0, 1, 2, 5, 4, 3];
  for (const k of order) {
    const p = POCKETS[k];
    const r = p.radius + LINER;
    const sx = Math.sign(p.x);
    const sz = Math.sign(p.z);
    const dz = sz * Z - p.z;
    const onLong = (side: number) => ({ x: p.x + side * Math.sqrt(r * r - dz * dz), z: sz * Z });
    let start: { x: number; z: number };
    let end: { x: number; z: number };
    if (p.kind === 'side') {
      start = onLong(sz < 0 ? -1 : 1);
      end = onLong(sz < 0 ? 1 : -1);
    } else {
      const dx = sx * X - p.x;
      const long = onLong(-sx);
      const short = { x: sx * X, z: p.z - sz * Math.sqrt(r * r - dx * dx) };
      [start, end] = sx * sz > 0 ? [short, long] : [long, short];
    }
    arc(p, Math.atan2(start.z - p.z, start.x - p.x), Math.atan2(end.z - p.z, end.x - p.x));
  }
  return new THREE.Path(pts);
}

function roundedRect(x: number, z: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-x + r, -z);
  s.lineTo(x - r, -z);
  s.absarc(x - r, -z + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, z - r);
  s.absarc(x - r, z - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, z);
  s.absarc(-x + r, z - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -z + r);
  s.absarc(-x + r, -z + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function frameGeometry(): THREE.BufferGeometry {
  const bevel = 0.006;
  const depth = 0.11;
  const shape = roundedRect(HALF_LENGTH + RAIL_WIDTH - bevel, HALF_WIDTH + RAIL_WIDTH - bevel, 0.07);
  shape.holes.push(innerContour());
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 4,
    bevelOffset: 0,
    curveSegments: 16,
  });
  // Shape plane (x, y) -> table plane (x, -z); the table is symmetric in z.
  g.rotateX(-Math.PI / 2).translate(0, RAIL_TOP - depth + bevel, 0);
  g.deleteAttribute('uv');
  return g;
}

function bodyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const X = HALF_LENGTH + RAIL_WIDTH;
  const Z = HALF_WIDTH + RAIL_WIDTH;
  const apron = (inset: number, top: number, height: number, r: number) => {
    const outer = roundedRect(X - inset, Z - inset, r);
    const hollow = roundedRect(X - inset - 0.02, Z - inset - 0.02, r * 0.6);
    outer.holes.push(new THREE.Path(hollow.getPoints(10)));
    parts.push(
      new THREE.ExtrudeGeometry(outer, { depth: height, bevelEnabled: false, curveSegments: 10 })
        .rotateX(-Math.PI / 2)
        .translate(0, top - height, 0),
    );
  };
  apron(0.004, -0.06, 0.03, 0.065);
  apron(0.013, -0.088, 0.17, 0.055);
  apron(0.005, -0.255, 0.022, 0.06);
  // Turned legs.
  const profile = [
    [0.075, -0.24], [0.085, -0.28], [0.07, -0.31], [0.09, -0.35], [0.095, -0.42],
    [0.07, -0.52], [0.05, -0.64], [0.045, -0.69], [0.062, -0.72], [0.062, -0.75], [0.05, FLOOR_Y + 0.03],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const smooth = new THREE.SplineCurve(profile.reverse()).getPoints(40);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      parts.push(
        new THREE.LatheGeometry(smooth, 28).translate(sx * (HALF_LENGTH - 0.08), 0, sz * (HALF_WIDTH - 0.06)),
      );
  return merge(parts);
}

function feetGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      parts.push(
        new THREE.CylinderGeometry(0.052, 0.06, 0.032, 28).translate(
          sx * (HALF_LENGTH - 0.08), FLOOR_Y + 0.016, sz * (HALF_WIDTH - 0.06)),
      );
  return merge(parts);
}

/** Merges geometries that differ in index/uv layout. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(
    parts.map((p) => {
      const g = p.index ? p.toNonIndexed() : p;
      g.deleteAttribute('uv');
      return g;
    }),
  )!;
}

const liningHalfAngle = (p: Pocket) => ((p.kind === 'corner' ? 100 : 104) * Math.PI) / 180;

/** Rubber liner standing behind the hole, up to the top of the rail. */
function linerGeometry(p: Pocket): THREE.BufferGeometry {
  const mid = Math.atan2(p.dir.z, p.dir.x);
  const h = liningHalfAngle(p);
  const s = new THREE.Shape();
  s.absarc(p.x, p.z, p.radius + LINER + 0.001, mid - h, mid + h, false);
  s.absarc(p.x, p.z, p.radius, mid + h, mid - h, true);
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false, curveSegments: 40 })
    .rotateX(Math.PI / 2)
    .translate(0, RAIL_TOP - 0.001, 0);
}

/** Brass inlay around the pocket on top of the rail. */
function trimGeometry(p: Pocket): THREE.BufferGeometry {
  const mid = Math.atan2(p.dir.z, p.dir.x);
  const h = ((p.kind === 'corner' ? 100 : 75) * Math.PI) / 180;
  const r = p.radius + LINER;
  return faceUp(
    flat(new THREE.RingGeometry(r - 0.001, r + 0.0052, 64, 1, mid - h, h * 2)).translate(p.x, RAIL_TOP + 0.0006, p.z),
  );
}

/** The dark shaft below the hole. */
function wellGeometry(p: Pocket): THREE.BufferGeometry {
  const wall = new THREE.CylinderGeometry(p.radius, p.radius * 0.96, 0.17, 48, 1, true).translate(p.x, -0.085, p.z);
  const base = new THREE.CircleGeometry(p.radius, 32).rotateX(-Math.PI / 2).translate(p.x, -0.165, p.z);
  return mergeGeometries([wall, base])!;
}

/** Mother-of-pearl diamonds: eight segments along the table, four across. */
function sightsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const off = CUSHION_DEPTH + (RAIL_WIDTH - CUSHION_DEPTH) / 2;
  const diamond = (x: number, z: number, along: 'x' | 'z') => {
    const g = new THREE.CircleGeometry(0.0092, 4).scale(along === 'x' ? 0.62 : 1, along === 'x' ? 1 : 0.62, 1);
    parts.push(g.rotateX(-Math.PI / 2).translate(x, RAIL_TOP + 0.0006, z));
  };
  for (const s of [-1, 1]) {
    for (const k of [1, 2, 3, 5, 6, 7]) diamond(-HALF_LENGTH + (k * HALF_LENGTH) / 4, s * (HALF_WIDTH + off), 'x');
    for (const k of [1, 2, 3]) diamond(s * (HALF_LENGTH + off), -HALF_WIDTH + (k * HALF_WIDTH) / 2, 'z');
  }
  return mergeGeometries(parts)!;
}

/** Projects the wood grain along each rail with mitred corners. */
function mitreWood(material: THREE.MeshPhysicalMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWood;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWood;')
      .replace(
        '#include <map_fragment>',
        `{
          bool shortRail = abs(vWood.x) - ${HALF_LENGTH.toFixed(4)} > abs(vWood.z) - ${HALF_WIDTH.toFixed(4)};
          vec2 along = vec2(vWood.x, vWood.z);
          if (shortRail) along = vec2(vWood.z + 0.37, vWood.x);
          float across = along.y + vWood.y;
          vec2 st = vec2(along.x * 0.8, across * 2.6);
          vec2 dx = dFdx(vWood.xz), dy = dFdy(vWood.xz);
          float hx = dFdx(vWood.y), hy = dFdy(vWood.y);
          if (shortRail) { dx = dx.yx; dy = dy.yx; }
          vec2 gx = vec2(dx.x * 0.8, (dx.y + hx) * 2.6), gy = vec2(dy.x * 0.8, (dy.y + hy) * 2.6);
          diffuseColor *= textureGrad(map, st, gx, gy);
        }`,
      );
  };
}
