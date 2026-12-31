import * as THREE from 'three';
import { canvas, floorTexture, makeNoise, radialTexture, toTexture, woodTexture } from './textures';
import { FLOOR_Y } from './TableModel';

const ROOM_X = 4.6;
const ROOM_Z = 3.7;
const ROOM_H = 3.1;

/** A dim billiards lounge around the table. */
export function createRoom(roomEnv: THREE.Texture): { group: THREE.Group; lamps: THREE.Group; signs: THREE.Group } {
  const group = new THREE.Group();

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_X * 2, ROOM_Z * 2).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.42, envMap: roomEnv, envMapIntensity: 0.35 }),
  );
  (floor.material as THREE.MeshStandardMaterial).map!.repeat.set(3, 2.4);
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  group.add(floor);

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 3.1).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }),
  );
  rug.position.y = FLOOR_Y + 0.004;
  rug.receiveShadow = true;
  group.add(rug);

  // Pool of shade under the table (the room itself casts no real-time shadows).
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(0,0,0,.9)'], [0.55, 'rgba(0,0,0,.7)'], [1, 'rgba(0,0,0,0)']]),
      transparent: true,
      depthWrite: false,
    }),
  );
  shade.position.y = FLOOR_Y + 0.008;
  group.add(shade);

  // Lighting on the walls is painted into the textures, so they cost one lookup.
  const signs = new THREE.Group();
  group.add(signs);
  const signMaterial = new THREE.MeshBasicMaterial({
    map: signTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const wall = (w: number, sign: boolean) => new THREE.MeshBasicMaterial({ map: wallTexture(w, sign) });
  const addWall = (w: number, x: number, z: number, ry: number, sign: boolean) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, ROOM_H), wall(w, sign));
    m.position.set(x, FLOOR_Y + ROOM_H / 2, z);
    m.rotation.y = ry;
    group.add(m);
    if (!sign) return;
    const neon = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.79), signMaterial);
    neon.position.set(x - Math.sign(x) * 0.02, 0.88, z);
    neon.rotation.y = ry;
    signs.add(neon);
  };
  addWall(ROOM_X * 2, 0, -ROOM_Z, 0, false);
  addWall(ROOM_X * 2, 0, ROOM_Z, Math.PI, false);
  addWall(ROOM_Z * 2, -ROOM_X, 0, Math.PI / 2, true);
  addWall(ROOM_Z * 2, ROOM_X, 0, -Math.PI / 2, true);
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_X * 2, ROOM_Z * 2).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#0b0a09' }),
  );
  ceiling.position.y = FLOOR_Y + ROOM_H;
  group.add(ceiling);

  group.add(cueRack(roomEnv, 0, -ROOM_Z + 0.06, 0), cueRack(roomEnv, 0, ROOM_Z - 0.06, Math.PI));

  const lamps = createLamps(roomEnv);
  group.add(lamps);
  return { group, lamps, signs };
}

/** Three pendant shades over the table. */
function createLamps(roomEnv: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const shade = new THREE.MeshPhysicalMaterial({
    color: '#0c4a2c',
    roughness: 0.25,
    clearcoat: 1,
    envMap: roomEnv,
    side: THREE.FrontSide,
  });
  const inner = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffdca3').multiplyScalar(1.25), side: THREE.BackSide });
  const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4dc').multiplyScalar(2.5) });
  const brass = new THREE.MeshStandardMaterial({ color: '#c79a4b', metalness: 1, roughness: 0.3, envMap: roomEnv });
  const profile = [[0.05, 0.17], [0.09, 0.155], [0.17, 0.09], [0.225, 0]].map(([r, y]) => new THREE.Vector2(r, y));
  const cone = new THREE.LatheGeometry(new THREE.SplineCurve([...profile].reverse()).getPoints(16), 40);
  for (const x of [-0.85, 0, 0.85]) {
    const lamp = new THREE.Group();
    lamp.add(
      new THREE.Mesh(cone, shade),
      new THREE.Mesh(cone, inner),
      new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 14).translate(0, 0.055, 0), bulb),
      new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 24).translate(0, 0.19, 0), brass),
      new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.9, 6).translate(0, 0.65, 0), brass),
    );
    lamp.position.set(x, 1.12, 0);
    g.add(lamp);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.2, 12).rotateZ(Math.PI / 2), brass);
  bar.position.y = 1.62;
  g.add(bar);
  return g;
}

function cueRack(roomEnv: THREE.Texture, x: number, z: number, ry: number): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({
    map: woodTexture([30, 12, 6], [84, 40, 20], 5),
    roughness: 0.5,
    envMap: roomEnv,
    envMapIntensity: 0.7,
  });
  const maple = new THREE.MeshStandardMaterial({ color: '#c99b5f', roughness: 0.4, envMap: roomEnv });
  const board = (y: number, h: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.15, h, d), wood);
    m.position.set(0, y, d / 2);
    g.add(m);
  };
  board(-0.18, 0.08, 0.12);
  board(0.98, 0.07, 0.09);
  const cue = new THREE.CylinderGeometry(0.006, 0.014, 1.45, 10);
  const mesh = new THREE.InstancedMesh(cue, maple, 6);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 6; i++) mesh.setMatrixAt(i, m.makeTranslation(-0.45 + i * 0.18, 0.58, 0.075));
  g.add(mesh);
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  return g;
}

/** Wood panelling, green wallpaper, and sconce light. `sign` leaves room for the neon sign. */
function wallTexture(width: number, sign: boolean): THREE.CanvasTexture {
  const W = 1024;
  const H = Math.round((1024 * ROOM_H) / width);
  const [c, g] = canvas(W, H);
  const n = makeNoise(41);
  const base = g.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#070d0a');
  base.addColorStop(0.5, '#0d1f17');
  base.addColorStop(1, '#0a1510');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  // Damask-like stripes.
  for (let x = 0; x < W; x += 32) {
    g.fillStyle = 'rgba(80,160,115,.045)';
    g.fillRect(x, 0, 16, H);
  }
  // Wainscot.
  const top = H * 0.6;
  for (let y = Math.floor(top); y < H; y++) {
    const k = 0.75 + 0.5 * n(1, y / 2, 8, 512);
    g.fillStyle = `rgb(${30 * k},${14 * k},${8 * k})`;
    g.fillRect(0, y, W, 1);
  }
  g.fillStyle = '#4a2814';
  g.fillRect(0, top, W, 5);
  const panels = Math.round(width / 0.75);
  const pw = W / panels;
  for (let i = 0; i < panels; i++) {
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.lineWidth = 3;
    g.strokeRect(i * pw + 10, top + 18, pw - 20, H - top - 46);
    g.strokeStyle = 'rgba(190,120,70,.18)';
    g.lineWidth = 1;
    g.strokeRect(i * pw + 13, top + 21, pw - 26, H - top - 52);
  }
  // Sconces.
  g.globalCompositeOperation = 'lighter';
  for (const u of sign ? [0.13, 0.87] : [0.12, 0.33, 0.67, 0.88]) {
    const x = u * W;
    const y = H * 0.36;
    const r = H * 0.42;
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, 'rgba(255,176,96,.55)');
    glow.addColorStop(0.25, 'rgba(200,110,50,.22)');
    glow.addColorStop(1, 'rgba(120,60,20,0)');
    g.fillStyle = glow;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.fillStyle = '#ffe2b0';
    g.beginPath();
    g.roundRect(x - 7, y - 24, 14, 48, 7);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  return toTexture(c, false);
}

/** The house sign, drawn on black for additive blending. */
function signTexture(): THREE.CanvasTexture {
  const W = 1024;
  const [c, g] = canvas(W, 384);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, 384);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const neon = (text: string, size: number, y: number, color: string, core: string) => {
    g.font = `700 ${size}px "Barlow Condensed", sans-serif`;
    g.letterSpacing = `${size * 0.12}px`;
    g.shadowColor = color;
    for (const b of [60, 28, 12]) {
      g.shadowBlur = b;
      g.fillStyle = color;
      g.globalAlpha = 0.55;
      g.fillText(text, W / 2 + size * 0.06, y);
    }
    g.globalAlpha = 1;
    g.shadowBlur = 0;
    g.fillStyle = core;
    g.fillText(text, W / 2 + size * 0.06, y);
  };
  neon('ZOHRAN', 190, 150, '#0fae5e', '#c9ffe0');
  neon('BILLIARD GAME', 70, 294, '#c98a2e', '#ffe9bf');
  return toTexture(c, false);
}

function rugTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 690);
  g.fillStyle = '#10241b';
  g.fillRect(0, 0, 1024, 690);
  g.strokeStyle = '#7a5a2a';
  g.lineWidth = 6;
  g.strokeRect(28, 28, 968, 634);
  g.lineWidth = 2;
  g.strokeRect(44, 44, 936, 602);
  g.strokeStyle = 'rgba(122,90,42,.35)';
  for (let x = 60; x < 970; x += 44)
    for (let y = 60; y < 640; y += 44) {
      g.beginPath();
      g.moveTo(x + 22, y);
      g.lineTo(x + 44, y + 22);
      g.lineTo(x + 22, y + 44);
      g.lineTo(x, y + 22);
      g.closePath();
      g.stroke();
    }
  return toTexture(c, false);
}
