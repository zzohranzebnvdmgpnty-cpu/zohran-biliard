import * as THREE from 'three';
import { BALL_COUNT, BALL_RADIUS } from '../core/constants';
import { POCKETS } from '../core/tableGeometry';
import { BallState, type PhysicsWorld } from '../physics/PhysicsWorld';
import { AimGuide } from './AimGuide';
import { createBallGeometry, createBallMaterials } from './ballMaterial';
import { CameraRig } from './CameraRig';
import { CueModel } from './CueModel';
import { createEnvironment } from './environment';
import { createRoom } from './RoomModel';
import { createTable } from './TableModel';
import { radialTexture } from './textures';

export type Quality = 'auto' | 'low' | 'high';
export const CLOTH_COLORS = { green: '#0f7a46', blue: '#1b62a6', burgundy: '#8d2032' } as const;
export type ClothColor = keyof typeof CLOTH_COLORS;

/** Owns the renderer and every object in the 3D scene. */
export class SceneManager {
  readonly rig = new CameraRig();
  readonly guide = new AimGuide();
  readonly cue: CueModel;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly balls: THREE.Mesh[] = [];
  private readonly ballGeometry = {
    high: createBallGeometry(BALL_RADIUS, 'high'),
    low: createBallGeometry(BALL_RADIUS, 'low'),
  };
  private readonly shadows: THREE.InstancedMesh;
  private readonly lamps: THREE.Group;
  private readonly signs: THREE.Group;
  private readonly key: THREE.SpotLight;
  private readonly setClothColor: (c: string) => void;
  private readonly pocketMarks: THREE.Mesh[] = [];
  private readonly handRing: THREE.Mesh;
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_RADIUS);
  private quality: Quality = 'auto';
  private pixelRatio = 1;
  private frameAverage = 16;
  private sampleTime = 0;
  private clock = 0;
  /** Highest resolution known to run smoothly; prevents oscillation. */
  private ceiling = 4;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows are only re-rendered while something moves.
    this.renderer.shadowMap.autoUpdate = false;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#060807');

    const roomEnv = createEnvironment(this.renderer, '#0a0806');
    const ballEnv = createEnvironment(this.renderer, '#0b4a2a');

    const table = createTable(roomEnv, CLOTH_COLORS.green);
    this.setClothColor = table.setCloth;
    const room = createRoom(roomEnv);
    this.lamps = room.lamps;
    this.signs = room.signs;
    this.scene.add(table.group, room.group);

    this.key = new THREE.SpotLight('#fff4e6', 15.5, 9, 0.72, 0.6, 1.7);
    this.key.position.set(0.25, 2.45, -0.75);
    this.key.target.position.set(0, 0, 0);
    this.key.castShadow = true;
    this.key.shadow.camera.near = 1.2;
    this.key.shadow.camera.far = 4;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.002;
    this.key.shadow.radius = 5;
    this.scene.add(this.key, this.key.target);
    for (const x of [-0.95, 0.95]) {
      const fill = new THREE.PointLight('#ffedd2', 0.5, 4.5, 1.8);
      fill.position.set(x, 1.15, 0.85);
      this.scene.add(fill);
    }
    this.scene.add(new THREE.HemisphereLight('#ffe9cc', '#2c4a38', 0.75));

    const geometry = this.ballGeometry.high;
    createBallMaterials(ballEnv).forEach((material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.balls.push(mesh);
      this.scene.add(mesh);
    });

    // Contact shadows ground the balls on the cloth where the shadow map is too coarse.
    this.shadows = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(BALL_RADIUS * 3.4, BALL_RADIUS * 3.4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: radialTexture([[0, 'rgba(0,0,0,.95)'], [0.22, 'rgba(0,0,0,.72)'], [0.5, 'rgba(0,0,0,.28)'], [1, 'rgba(0,0,0,0)']]),
        transparent: true,
        depthWrite: false,
      }),
      BALL_COUNT,
    );
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.scene.add(this.shadows);

    this.cue = new CueModel(roomEnv);
    this.scene.add(this.cue.group, this.guide.group);

    for (const p of POCKETS) {
      const mark = new THREE.Mesh(
        new THREE.RingGeometry(p.radius * 0.8, p.radius * 1.02, 56).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#39e58c', transparent: true, depthWrite: false, depthTest: false, toneMapped: false }),
      );
      mark.position.set(p.x, 0.002, p.z);
      mark.visible = false;
      mark.renderOrder = 3;
      this.pocketMarks.push(mark);
      this.scene.add(mark);
    }
    this.handRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 1.5, BALL_RADIUS * 1.85, 56).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#39e58c', transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.handRing.renderOrder = 3;
    this.handRing.visible = false;
    this.scene.add(this.handRing);
    this.setQuality('auto');
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const device = window.devicePixelRatio || 1;
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.pixelRatio = q === 'low' ? Math.min(1, device) : Math.min(device, q === 'high' ? 2.5 : 2);
    const size = q === 'low' ? 1024 : q === 'high' || !mobile ? 2048 : 1536;
    this.key.shadow.mapSize.set(size, size);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    this.ceiling = 4;
    for (const ball of this.balls) ball.geometry = this.ballGeometry[q === 'low' ? 'low' : 'high'];
    this.renderer.setPixelRatio(this.pixelRatio);
    this.invalidateShadows();
  }

  setCloth(c: ClothColor): void {
    this.setClothColor(CLOTH_COLORS[c]);
  }

  resize(inset: { top: number; right: number; bottom: number }): void {
    const w = this.host.clientWidth || innerWidth;
    const h = this.host.clientHeight || innerHeight;
    this.renderer.setSize(w, h);
    this.rig.resize(w, h, inset);
  }

  invalidateShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Copies positions and orientations from the physics world. `ahead` is the
   * part of the frame not simulated yet; it is extrapolated for smooth motion.
   */
  syncBalls(physics: PhysicsWorld, ahead = 0): void {
    const m = new THREE.Matrix4();
    for (const b of physics.balls) {
      const mesh = this.balls[b.id];
      mesh.visible = b.state !== BallState.Pocketed;
      const q = b.body.rotation();
      const x = b.x + b.vx * ahead;
      const z = b.z + b.vz * ahead;
      mesh.position.set(x, b.y, z);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
      const s = b.state === BallState.OnTable ? 1 : 0;
      this.shadows.setMatrixAt(b.id, m.makeScale(s, 1, s).setPosition(x, 0.0007, z));
    }
    this.shadows.instanceMatrix.needsUpdate = true;
    this.invalidateShadows();
  }

  /** Highlights the pockets that can be called for the 8-ball. */
  showPockets(visible: boolean, selected: number | null): void {
    this.pocketMarks.forEach((m, i) => {
      m.visible = visible && (selected === null || selected === i);
      (m.material as THREE.MeshBasicMaterial).color.set(selected === i ? '#ffd34d' : '#39e58c');
    });
  }

  showHandRing(p: { x: number; z: number } | null, ok = true): void {
    this.handRing.visible = !!p;
    if (!p) return;
    this.handRing.position.set(p.x, 0.0016, p.z);
    (this.handRing.material as THREE.MeshBasicMaterial).color.set(ok ? '#39e58c' : '#ff5648');
  }

  /** Converts a screen point to a point on the plane through the ball centres. */
  pick(clientX: number, clientY: number): { x: number; z: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const hit = this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3());
    return hit ? { x: hit.x, z: hit.z } : null;
  }

  /** Projects a table point to CSS pixels. */
  project(x: number, z: number, y = BALL_RADIUS): { x: number; y: number } {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3(x, y, z).project(this.rig.camera);
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  render(dt: number): void {
    this.clock += dt;
    this.rig.update(dt);
    const y = this.rig.camera.position.y;
    // The pendant lamps would hide the table from above.
    this.lamps.visible = this.rig.mode === 'menu' ? y < 1.15 : y < 0.95;
    // The menu already shows the logo.
    this.signs.visible = this.rig.mode !== 'menu';
    const pulse = 0.6 + 0.3 * Math.sin(this.clock * 5);
    for (const m of [...this.pocketMarks, this.handRing]) (m.material as THREE.MeshBasicMaterial).opacity = pulse;
    this.renderer.render(this.scene, this.rig.camera);
    this.adapt(dt);
  }

  /** Lowers the resolution when the device cannot keep up, raises it when it can. */
  private adapt(dt: number): void {
    if (this.quality !== 'auto' || dt > 0.25) return;
    this.frameAverage += (dt * 1000 - this.frameAverage) * 0.05;
    this.sampleTime += dt;
    if (this.sampleTime < 1.5) return;
    this.sampleTime = 0;
    const max = Math.min(window.devicePixelRatio || 1, 2, this.ceiling);
    let next = this.pixelRatio;
    if (this.frameAverage > 22) {
      next = Math.max(0.75, this.pixelRatio * 0.85);
      this.ceiling = Math.max(next, this.pixelRatio * 0.95);
    }
    else if (this.frameAverage < 17.2 && this.pixelRatio < max) next = Math.min(max, this.pixelRatio * 1.06);
    if (Math.abs(next - this.pixelRatio) > 0.02) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
    }
  }
}
