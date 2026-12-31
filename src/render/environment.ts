import * as THREE from 'three';

/**
 * Image-based lighting generated at start-up from a miniature of the room:
 * three softboxes above the table (off-centre, so they never
 * cover the numbers when seen from straight above) and warm wall lights. `floor` is what a ball
 * sees below the horizon (green cloth) or what the wood sees (dark room).
 */
export function createEnvironment(renderer: THREE.WebGLRenderer, floor: string): THREE.Texture {
  const scene = new THREE.Scene();
  const glow = (color: THREE.ColorRepresentation, intensity: number) => {
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    m.color.set(color).multiplyScalar(intensity);
    return m;
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  // Room shell with a vertical gradient so reflections have depth.
  const shell = new THREE.SphereGeometry(20, 32, 24);
  const colors: number[] = [];
  const top = new THREE.Color('#1a1712');
  const mid = new THREE.Color('#3a2f24');
  const low = new THREE.Color(floor);
  const pos = shell.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 20;
    const c = y > 0 ? mid.clone().lerp(top, Math.min(1, y * 1.6)) : mid.clone().lerp(low, Math.min(1, -y * 7));
    colors.push(c.r, c.g, c.b);
  }
  shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

  const lamp = glow('#fff6e8', 30);
  for (const x of [-5.4, 0, 5.4]) box(2.9, 0.1, 1.5, x, 7.2, -5.2, lamp);
  const sconce = glow('#ffb066', 5);
  for (const z of [-15, 15]) for (const x of [-8, 0, 8]) box(0.9, 1.8, 0.3, x, 2.6, z, sconce);
  const strip = glow('#23c47a', 1.6);
  for (const x of [-16, 16]) box(0.3, 0.5, 9, x, 5, 0, strip);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.006, 0.1, 60);
  pmrem.dispose();
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  return target.texture;
}
