import * as THREE from 'three';
import { canvas } from './textures';

/** Traditional billiard ball colours; stripes 9-15 repeat 1-7. */
export const BALL_COLORS = [
  '#f7f3e8', // cue ball
  '#ffc800', // 1 yellow
  '#0a3f9c', // 2 blue
  '#cf1720', // 3 red
  '#4c2080', // 4 purple
  '#f25c05', // 5 orange
  '#0a6b3b', // 6 green
  '#7b1524', // 7 maroon
  '#0b0b0d', // 8 black
] as const;

export const ballColor = (n: number) => BALL_COLORS[n > 8 ? n - 8 : n];
export const isStripe = (n: number) => n > 8;

const IVORY = '#f7f3e8';
/** Angular radius of the number badge and half-height of the stripe (unit sphere). */
const BADGE_ANGLE = 0.41;
const STRIPE_HALF_HEIGHT = 0.56;
const CELL = 256;

/** 4 x 4 atlas with the printed digits; red channel = ink coverage. */
function createNumberAtlas(): THREE.CanvasTexture {
  const [c, g] = canvas(CELL * 4, CELL * 4);
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  for (let n = 1; n <= 15; n++) {
    const cx = (n % 4) * CELL + CELL / 2;
    const cy = Math.floor(n / 4) * CELL + CELL / 2;
    const text = String(n);
    const size = text.length > 1 ? 142 : 172;
    g.font = `700 ${size}px Archivo, Helvetica, Arial, sans-serif`;
    // Centre on the real glyph box, not on the font metrics.
    const m = g.measureText(text);
    const underline = n === 6 || n === 9;
    const x = cx + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
    const y = cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 - (underline ? 11 : 0);
    g.fillText(text, x, y);
    if (underline) g.fillRect(cx - 40, y + 13, 80, 12);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Phenolic resin balls. Stripe, badge and number are evaluated per pixel in the
 * fragment shader from the direction on the sphere (a spherical decal), so the
 * badge is a mathematically perfect circle that follows the curvature, has no
 * UV seams or pole pinching, and stays sharp at any zoom for one shared texture.
 */
export function createBallMaterials(envMap: THREE.Texture): THREE.MeshPhysicalMaterial[] {
  const atlas = createNumberAtlas();
  return Array.from({ length: 16 }, (_, n) => {
    const material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.16,
      metalness: 0,
      ior: 1.6,
      clearcoat: 1,
      clearcoatRoughness: 0.035,
      envMap,
      envMapIntensity: 0.9,
    });
    const uniforms = {
      uAtlas: { value: atlas },
      uColor: { value: new THREE.Color(ballColor(n)) },
      uIvory: { value: new THREE.Color(IVORY) },
      uInk: { value: new THREE.Color('#0b0b0d') },
      uCell: { value: new THREE.Vector2(n % 4, 3 - Math.floor(n / 4)) },
      uKind: { value: n === 0 ? 0 : isStripe(n) ? 2 : 1 },
    };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSphere;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSphere = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vSphere;
          uniform sampler2D uAtlas;
          uniform vec3 uColor, uIvory, uInk;
          uniform vec2 uCell;
          uniform int uKind;`,
        )
        .replace(
          '#include <map_fragment>',
          `{
            vec3 n = normalize(vSphere);
            vec3 paint = uColor;
            if (uKind == 2) {
              float edge = max(fwidth(n.y), 1e-4);
              paint = mix(uColor, uIvory, smoothstep(-edge, edge, abs(n.y) - ${STRIPE_HALF_HEIGHT}));
            }
            if (uKind > 0) {
              // Two opposite badges, on the +x and -x poles.
              float side = n.x < 0.0 ? -1.0 : 1.0;
              vec2 t = vec2(-n.z * side, n.y);
              float l = max(length(t), 1e-5);
              float angle = atan(l, abs(n.x));
              vec2 p = t / l * angle / ${BADGE_ANGLE};
              float r = angle / ${BADGE_ANGLE};
              float edge = max(fwidth(angle) / ${BADGE_ANGLE}, 1e-4);
              float badge = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r);
              vec2 q = clamp(p * 0.5 + 0.5, 0.0, 1.0);
              float ink = texture2D(uAtlas, (uCell + q) * 0.25).r * step(r, 0.98);
              paint = mix(paint, mix(uIvory, uInk, smoothstep(0.25, 0.75, ink)), badge);
            }
            diffuseColor.rgb *= paint;
          }`,
        );
    };
    material.customProgramCacheKey = () => 'billiard-ball';
    return material;
  });
}

/** High-resolution unit-direction sphere shared by all balls. */
export function createBallGeometry(radius: number, quality: 'low' | 'high'): THREE.BufferGeometry {
  return quality === 'high'
    ? new THREE.SphereGeometry(radius, 72, 48)
    : new THREE.SphereGeometry(radius, 48, 32);
}
