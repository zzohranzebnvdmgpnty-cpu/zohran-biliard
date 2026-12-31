import * as THREE from 'three';

/** Small deterministic value-noise generator used for all procedural textures. */
export function makeNoise(seed: number) {
  const table = new Float32Array(65536);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < table.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    table[i] = s / 4294967296;
  }
  /** Tileable noise: px/py are the lattice periods. */
  return (x: number, y: number, px: number, py: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const at = (i: number, j: number) => {
      const a = ((i % px) + px) % px;
      const b = ((j % py) + py) % py;
      return table[(a * 251 + b * 7919) & 65535];
    };
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
    const bot = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
    return top + (bot - top) * v;
  };
}

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function pixels(w: number, h: number, fn: (x: number, y: number) => [number, number, number]): HTMLCanvasElement {
  const [c, g] = canvas(w, h);
  const img = g.createImageData(w, h);
  let i = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, gr, b] = fn(x, y);
      img.data[i++] = r;
      img.data[i++] = gr;
      img.data[i++] = b;
      img.data[i++] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

export function toTexture(c: HTMLCanvasElement, repeat = true, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Woven worsted cloth, neutral grey so the material colour tints it. */
export function clothTexture(): THREE.CanvasTexture {
  const n = makeNoise(7);
  const S = 512;
  return toTexture(
    pixels(S, S, (x, y) => {
      const fibre = n(x / 1.6, y / 5, 320, 102) * 0.5 + n(x / 5, y / 1.6, 102, 320) * 0.5;
      const soft = n(x / 64, y / 64, 8, 8);
      const v = 205 + fibre * 42 + soft * 8;
      return [v, v, v];
    }),
  );
}

/** Polished hardwood with grain running along u. */
export function woodTexture(dark: [number, number, number], light: [number, number, number], seed: number): THREE.CanvasTexture {
  const n = makeNoise(seed);
  return toTexture(
    pixels(1024, 512, (x, y) => {
      const u = x / 1024;
      const v = y / 512;
      const warp = n(u * 4, v * 6, 4, 6) * 2.2 + n(u * 9, v * 14, 9, 14) * 0.7;
      const rings = 0.5 + 0.5 * Math.sin((v * 9 + warp) * Math.PI * 2);
      const pores = n(u * 60, v * 256, 60, 256);
      const fine = n(u * 14, v * 128, 14, 128);
      let t = rings * 0.42 + fine * 0.38 + 0.1;
      if (pores > 0.82) t -= (pores - 0.82) * 1.5;
      t = Math.min(1, Math.max(0, t));
      return [0, 1, 2].map((i) => dark[i] + (light[i] - dark[i]) * t) as [number, number, number];
    }),
  );
}

export function floorTexture(): THREE.CanvasTexture {
  const n = makeNoise(23);
  return toTexture(
    pixels(1024, 1024, (x, y) => {
      const plank = Math.floor(y / 128);
      const shift = ((plank * 389) % 1024) + x;
      const board = Math.floor(shift / 512) % 2;
      const edge = y % 128 < 2 || shift % 512 < 2 ? 0.45 : 1;
      const tone = 0.75 + 0.35 * n(plank * 3.7 + board * 1.3, plank * 1.9, 64, 64);
      const grain = 0.7 + 0.5 * n(x / 30, y / 2.5 + plank * 31, 34, 409);
      const k = edge * tone * grain;
      return [52 * k, 34 * k, 25 * k];
    }),
  );
}

export function radialTexture(stops: [number, string][], size = 128): THREE.CanvasTexture {
  const [c, g] = canvas(size, size);
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return toTexture(c, false);
}
