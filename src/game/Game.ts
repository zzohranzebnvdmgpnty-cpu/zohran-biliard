import { ComputerPlayer, type Difficulty, type PlannedShot } from '../ai/ComputerPlayer';
import type { AudioEngine } from '../audio/AudioEngine';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  FOOT_SPOT_X,
  HALF_LENGTH,
  HEAD_STRING_X,
  MAX_TIP_OFFSET,
  PHYSICS,
  powerToSpeed,
  speedToPower,
} from '../core/constants';
import { settings, updateSettings, type Opponent, type PlayerProfile } from '../core/settings';
import { clampToTable, POCKETS, type Vec2 } from '../core/tableGeometry';
import { InputController, type InputTarget } from '../input/InputController';
import { solveAim, type AimResult } from '../physics/aimSolver';
import { PhysicsWorld, type BallSnapshot } from '../physics/PhysicsWorld';
import type { SceneManager } from '../render/SceneManager';
import {
  createRack,
  isOnEight,
  legalTargets,
  newRuleState,
  other,
  reportShot,
  resolveShot,
  type BallInHand,
  type Discipline,
  type Player,
  type RuleState,
} from '../rules';
import type { GameUI } from '../ui/GameUI';

export interface MatchConfig {
  opponent: Opponent;
  discipline: Discipline;
  difficulty: Difficulty;
  raceTo: number;
  players: [PlayerProfile, PlayerProfile];
}

export interface PlayerStats {
  shots: number;
  scoringShots: number;
  balls: number;
  fouls: number;
  run: number;
  bestRun: number;
}

export type Phase = 'menu' | 'aiming' | 'thinking' | 'striking' | 'rolling' | 'decision' | 'over';

interface Strike {
  dir: Vec2;
  speed: number;
  side: number;
  top: number;
  time: number;
  from: number;
  done: boolean;
}

const STRIKE_TIME = 0.085;
const newStats = (): PlayerStats => ({ shots: 0, scoringShots: 0, balls: 0, fouls: 0, run: 0, bestRun: 0 });

/** Match flow: turns, aiming, shot execution, rules and camera direction. */
export class Game {
  phase: Phase = 'menu';
  paused = false;
  config!: MatchConfig;
  rules!: RuleState;
  scores: [number, number] = [0, 0];
  stats: [PlayerStats, PlayerStats] = [newStats(), newStats()];
  readonly physics = new PhysicsWorld();

  private layout: BallSnapshot[] = [];
  private aimDir: Vec2 = { x: 1, z: 0 };
  private aim: AimResult | null = null;
  private power = 0;
  private side = 0;
  private top = 0;
  private inHand: BallInHand = 'none';
  private handValid = true;
  private calledPocket: number | null = null;
  private pocketChosen = false;
  private pushOut = false;
  private breaker: Player = 0;
  private strike: Strike | null = null;
  private cueFade = 0;
  private before: number[] = [];
  private eventCursor = 0;
  private accumulator = 0;
  private rollTime = 0;
  private cpu: ComputerPlayer | null = null;
  /** Invalidates pending async work (computer turn, delayed banners) after a restart. */
  private session = 0;
  private history: { layout: BallSnapshot[]; state: RuleState }[] = [];
  private readonly input: InputController;

  constructor(
    private readonly scene: SceneManager,
    private readonly audio: AudioEngine,
    private readonly ui: GameUI,
  ) {
    this.input = new InputController(scene.renderer.domElement, this.inputTarget());
    this.showcase();
  }

  // --------------------------------------------------------------- lifecycle

  /** A racked table behind the main menu. */
  showcase(): void {
    this.session++;
    this.phase = 'menu';
    this.paused = false;
    this.cpu?.dispose();
    this.cpu = null;
    this.strike = null;
    this.physics.restore(createRack('8ball'));
    this.orientBalls();
    this.physics.placeBall(0, -0.42, 0.16);
    this.scene.rig.setMode('menu');
    this.scene.guide.group.visible = false;
    this.scene.cue.group.visible = false;
    this.scene.showPockets(false, null);
    this.scene.showHandRing(null);
    this.scene.syncBalls(this.physics);
  }

  start(config: MatchConfig): void {
    this.config = config;
    this.scores = [0, 0];
    this.breaker = 0;
    this.cpu?.dispose();
    this.cpu = config.opponent === 'computer' ? new ComputerPlayer(config.difficulty) : null;
    this.newRack();
  }

  /** Racks the balls and starts the next frame. */
  newRack(): void {
    this.session++;
    this.paused = false;
    this.history = [];
    this.stats = [newStats(), newStats()];
    this.rules = newRuleState(this.config.discipline, this.config.opponent === 'practice', this.breaker);
    this.physics.restore(createRack(this.config.discipline));
    this.orientBalls();
    this.strike = null;
    this.cueFade = 0;
    this.pushOut = false;
    this.ui.closeDialogs();
    this.ui.hud.show(this.config);
    this.aimDir = { x: 1, z: 0 };
    this.inHand = 'kitchen';
    const racked = this.config.discipline === '8ball' ? '8-Ball' : '9-Ball';
    this.beginTurn();
    this.ui.hud.banner(
      this.rules.practice ? `${racked} practice` : `${this.name(this.rules.turn)} breaks`,
      this.rules.practice ? 'Shoot any ball, as often as you like' : this.config.raceTo > 1 ? `${racked}, race to ${this.config.raceTo}` : racked,
      'info',
    );
  }

  /** Advances to the next rack of the match (alternate breaks) or starts a rematch. */
  nextRack(): void {
    if (Math.max(...this.scores) >= this.config.raceTo) this.scores = [0, 0];
    this.breaker = other(this.breaker);
    this.newRack();
  }

  quit(): void {
    this.ui.hud.hide();
    this.ui.closeDialogs();
    this.showcase();
  }

  setPaused(p: boolean): void {
    if (this.phase === 'menu') return;
    this.paused = p;
  }

  /** Turns every ball so its number faces a random, mostly upward direction. */
  private orientBalls(): void {
    for (const b of this.physics.balls) {
      if (!this.physics.isOnTable(b.id)) continue;
      // Rotate the +x badge up by ~40-75 degrees, then spin it towards the head of the table.
      const up = (0.7 + Math.random() * 0.6) / 2;
      const yaw = (Math.PI + (Math.random() - 0.5) * 1.6) / 2;
      const qz = { z: Math.sin(up), w: Math.cos(up) };
      const qy = { y: Math.sin(yaw), w: Math.cos(yaw) };
      b.body.setRotation({ x: qy.y * qz.z, y: qy.y * qz.w, z: qy.w * qz.z, w: qy.w * qz.w }, true);
    }
  }

  // ------------------------------------------------------------------- turns

  private name(p: Player): string {
    return this.config.players[p].name;
  }

  get isComputerTurn(): boolean {
    return !!this.cpu && this.rules.turn === 1;
  }

  objectBalls(): number[] {
    return this.physics.balls.filter((b) => b.id > 0 && this.physics.isOnTable(b.id)).map((b) => b.id);
  }

  private beginTurn(): void {
    this.power = 0;
    this.side = this.top = 0;
    this.pushOut = false;
    this.calledPocket = null;
    this.pocketChosen = false;
    if (this.inHand !== 'none' && (!this.physics.isOnTable(0) || this.rules.phase !== 'break')) this.placeDefault();
    this.layout = this.physics.snapshot();
    this.scene.syncBalls(this.physics);
    if (this.rules.phase !== 'break') this.aimAtSomething();
    this.scene.rig.setFocus(this.layout[0]);
    this.scene.rig.setAim(this.aimDir);
    if (this.isComputerTurn) {
      this.phase = 'thinking';
      this.scene.rig.setMode(settings.view);
      void this.computerTurn();
    } else {
      this.phase = 'aiming';
      // Ball in hand is easiest to place from above.
      const above = this.inHand === 'anywhere';
      this.scene.rig.setMode(above ? 'top' : settings.view);
    }
    this.refreshHud();
  }

  /** Default cue ball position for ball in hand: head spot or the nearest free place. */
  private placeDefault(): void {
    for (let r = 0; r < 60; r++) {
      const a = r * 2.4;
      const d = r * 0.018;
      const p = clampToTable({ x: HEAD_STRING_X + Math.cos(a) * d, z: Math.sin(a) * d }, this.maxCueX());
      if (this.physics.isFree(p.x, p.z, 0)) {
        this.physics.placeBall(0, p.x, p.z);
        return;
      }
    }
  }

  private maxCueX(): number {
    return this.inHand === 'kitchen' ? HEAD_STRING_X : HALF_LENGTH;
  }

  /** Point the cue at the closest legal ball that can be reached directly. */
  private aimAtSomething(): void {
    const cue = this.layout[0];
    let best = Infinity;
    for (const id of legalTargets(this.rules, this.objectBalls())) {
      const b = this.layout[id];
      const d = { x: b.x - cue.x, z: b.z - cue.z };
      const l = Math.hypot(d.x, d.z);
      const dir = { x: d.x / l, z: d.z / l };
      const blocked = solveAim(this.layout, dir).target !== id;
      const score = l + (blocked ? 10 : 0);
      if (score < best) {
        best = score;
        this.aimDir = dir;
      }
    }
  }

  private async computerTurn(): Promise<void> {
    const session = this.session;
    const cpu = this.cpu!;
    const alive = () => session === this.session && !cpu.cancelledFlag;
    await this.wait(650);
    if (!alive()) return;
    if (this.inHand !== 'none') {
      const p = cpu.placeCueBall(this.layout, this.rules, this.inHand);
      await this.glideCueBall(p, session);
      if (!alive()) return;
      this.layout = this.physics.snapshot();
      this.inHand = 'none';
    }
    const plan = await cpu.plan(this.layout, this.rules);
    if (!alive()) return;
    this.calledPocket = plan.calledPocket;
    this.refreshHud();
    await this.animateAim(plan, session);
    if (!alive()) return;
    this.aimDir = plan.dir;
    this.shoot(plan);
  }

  private async glideCueBall(to: Vec2, session: number): Promise<void> {
    const from = { ...this.layout[0] };
    await this.tween(0.55, session, (t) => {
      this.physics.placeBall(0, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
      this.layout = this.physics.snapshot();
      this.scene.rig.setFocus(this.layout[0]);
      this.scene.syncBalls(this.physics);
    });
  }

  private async animateAim(plan: PlannedShot, session: number): Promise<void> {
    const a0 = Math.atan2(this.aimDir.z, this.aimDir.x);
    const a1 = Math.atan2(plan.dir.z, plan.dir.x);
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    await this.tween(0.5 + Math.min(0.8, Math.abs(turn) * 0.5), session, (t) => this.setAim(a0 + turn * t));
    const target = speedToPower(plan.speed);
    await this.tween(0.55, session, (t) => {
      this.setPower(target * t);
      this.setSpin(plan.side * t, plan.top * t);
    });
    await this.wait(180);
  }

  // Timers run on game time so that pausing really pauses the computer too.
  private tasks: { left: number; total: number; step: (t: number) => void; done: () => void; session: number }[] = [];

  private tween(seconds: number, session: number, step: (t: number) => void): Promise<void> {
    return new Promise((done) => this.tasks.push({ left: seconds, total: seconds, step, done, session }));
  }

  private wait(ms: number): Promise<void> {
    return this.tween(ms / 1000, this.session, () => {});
  }

  private runTasks(dt: number): void {
    const running = this.tasks;
    this.tasks = [];
    for (const t of running) {
      if (t.session !== this.session) {
        t.done();
        continue;
      }
      t.left -= dt;
      const p = Math.min(1, 1 - t.left / t.total);
      t.step(p * p * (3 - 2 * p));
      if (t.left > 0) this.tasks.push(t);
      else t.done();
    }
  }

  // ------------------------------------------------------------------ aiming

  private get canControl(): boolean {
    return this.phase === 'aiming' && !this.paused;
  }

  private setAim(angle: number): void {
    this.aimDir = { x: Math.cos(angle), z: Math.sin(angle) };
    this.scene.rig.setAim(this.aimDir);
  }

  rotateAim(radians: number): void {
    if (!this.canControl) return;
    this.setAim(Math.atan2(this.aimDir.z, this.aimDir.x) + radians);
  }

  setPower(p: number): void {
    this.power = p;
    this.ui.hud.setPower(p);
  }

  get currentPower(): number {
    return this.power;
  }

  setSpin(side: number, top: number): void {
    const l = Math.hypot(side, top);
    const k = l > MAX_TIP_OFFSET ? MAX_TIP_OFFSET / l : 1;
    this.side = side * k;
    this.top = top * k;
    this.ui.hud.setSpin(this.side, this.top);
  }

  /** Fires the human player's shot with the current aim, power and spin. */
  humanShoot(): void {
    if (!this.canControl || this.power < 0.01) return;
    if (!this.handValid) {
      this.setPower(0);
      this.ui.hud.banner('Move the cue ball', 'It is touching another ball', 'warn');
      return;
    }
    if (this.needsCall() && this.calledPocket === null) {
      this.setPower(0);
      this.ui.hud.banner('Call a pocket', 'Tap the pocket for the 8-ball first', 'warn');
      return;
    }
    this.shoot({ dir: this.aimDir, speed: powerToSpeed(this.power), side: this.side, top: this.top });
  }

  private shoot(s: { dir: Vec2; speed: number; side: number; top: number }): void {
    if (this.rules.practice) this.history.push({ layout: this.physics.snapshot(), state: structuredClone(this.rules) });
    if (this.history.length > 40) this.history.shift();
    this.before = this.objectBalls();
    this.physics.events.length = 0;
    this.eventCursor = 0;
    this.strike = { ...s, time: 0, from: this.pullDistance(), done: false };
    this.phase = 'striking';
    this.inHand = 'none';
    this.scene.showHandRing(null);
    this.scene.showPockets(false, null);
    this.ui.hud.hint(null);
    this.refreshHud();
  }

  private pullDistance(): number {
    return 0.012 + this.power * 0.26;
  }

  toggleView(): void {
    if (this.phase === 'menu') return;
    const view = this.scene.rig.mode === 'top' ? 'aim' : 'top';
    updateSettings({ view });
    const live = this.phase === 'rolling' || this.phase === 'striking';
    this.scene.rig.setMode(view === 'aim' && live ? 'follow' : view);
    this.ui.hud.setView(view);
  }

  zoom(factor: number): void {
    this.scene.rig.zoom(factor);
  }

  callPocket(index: number): void {
    this.calledPocket = index;
    this.pocketChosen = true;
    this.refreshHud();
  }

  togglePushOut(): void {
    if (!this.canPushOut()) return;
    this.pushOut = !this.pushOut;
    this.refreshHud();
  }

  private canPushOut(): boolean {
    return this.canControl && !this.rules.practice && this.rules.discipline === '9ball' && this.rules.phase === 'afterBreak';
  }

  // ---------------------------------------------------------------- practice

  undo(): void {
    if (!this.rules.practice || (this.phase !== 'aiming' && this.phase !== 'rolling')) return;
    const last = this.history.pop();
    if (!last) return;
    this.session++;
    this.strike = null;
    this.rules = last.state;
    // Keep ball orientations: only positions are rewound.
    this.physics.restore(last.layout);
    this.inHand = this.rules.phase === 'break' ? 'kitchen' : 'none';
    this.beginTurn();
  }

  /** Practice only: pick the cue ball up at any time. */
  freeCueBall(): void {
    if (!this.rules.practice || !this.canControl) return;
    this.inHand = this.inHand === 'anywhere' ? 'none' : 'anywhere';
    this.scene.rig.setMode(this.inHand === 'anywhere' ? 'top' : settings.view);
    this.refreshHud();
  }

  rerack(): void {
    if (this.rules.practice) this.newRack();
  }

  finishPlacing(): void {
    if (!this.canControl || !this.handValid) return;
    this.scene.rig.setMode(settings.view === 'top' ? 'top' : 'aim');
    this.ui.hud.setPlacing(false);
  }

  // -------------------------------------------------------------- shot result

  private finishShot(): void {
    const report = reportShot(this.physics.events);
    const me = this.rules.turn;
    const wasBreak = this.rules.phase === 'break';
    const out = resolveShot(
      this.rules,
      report,
      { calledPocket: this.calledPocket, pushOut: this.pushOut },
      this.before,
    );
    this.rules = out.state;

    const s = this.stats[me];
    s.shots++;
    s.balls += report.potted.length;
    const scored = !out.foul && (this.rules.practice ? report.potted.length > 0 && !report.scratch : out.continues || out.winner === me);
    if (scored) {
      s.scoringShots++;
      s.run += report.potted.length;
      s.bestRun = Math.max(s.bestRun, s.run);
    } else s.run = 0;
    if (out.foul || (this.rules.practice && report.scratch)) s.fouls++;

    if (out.winner !== null) {
      this.endRack(out.winner, out.message, out.detail);
      return;
    }
    if (out.cleared) {
      this.phase = 'over';
      this.audio.win();
      this.refreshHud();
      this.ui.showCleared(this.stats[0]);
      return;
    }
    for (const id of out.respot) this.respot(id);
    this.inHand = out.ballInHand;

    if (out.message) this.ui.hud.banner(out.message, out.detail, out.foul ? 'foul' : 'info');
    if (out.foul) this.audio.foul();
    else if (!out.continues) this.audio.turn();
    if (!out.message && !out.continues && !this.rules.practice)
      this.ui.hud.banner(`${this.name(this.rules.turn)}’s turn`, '', 'turn');

    if (out.offerPass) {
      this.offerPass();
      return;
    }
    if (wasBreak && !out.continues) this.aimDir = { x: 1, z: 0 };
    this.beginTurn();
  }

  private offerPass(): void {
    const decide = (play: boolean) => {
      if (!play) {
        this.rules.turn = other(this.rules.turn);
        this.ui.hud.banner('Shot passed back', `${this.name(this.rules.turn)} has to shoot`, 'info');
      }
      this.beginTurn();
    };
    this.phase = 'decision';
    this.layout = this.physics.snapshot();
    this.refreshHud();
    if (this.isComputerTurn) decide(this.cpu!.acceptsPushOut(this.layout, this.rules));
    else this.ui.askPushOut(this.name(this.rules.turn), decide);
  }

  /** Returns a ball to the foot spot or the closest free point behind it. */
  private respot(id: number): void {
    for (let k = 0; k < 2; k++)
      for (let d = 0; d < 0.6; d += 0.002) {
        const x = FOOT_SPOT_X + (k ? -d : d);
        if (Math.abs(x) < HALF_LENGTH - BALL_RADIUS && this.physics.isFree(x, 0, id)) {
          this.physics.placeBall(id, x, 0);
          return;
        }
      }
  }

  private endRack(winner: Player, message: string, detail: string): void {
    this.phase = 'over';
    this.scores[winner]++;
    this.scene.rig.setMode('menu');
    this.scene.guide.group.visible = false;
    this.scene.cue.group.visible = false;
    if (this.cpu && winner === 1) this.audio.foul();
    else this.audio.win();
    this.refreshHud();
    const session = this.session;
    void this.wait(700).then(() => {
      if (session !== this.session) return;
      this.ui.showVictory({
        winner,
        config: this.config,
        scores: this.scores,
        stats: this.stats,
        matchOver: this.scores[winner] >= this.config.raceTo,
        message,
        detail,
      });
    });
  }

  // -------------------------------------------------------------------- frame

  update(dt: number): void {
    if (this.paused) return;
    this.runTasks(dt);
    if (this.phase === 'menu') return;
    this.input.update(dt, this.power);
    if (this.phase === 'aiming' || this.phase === 'thinking') this.updateAiming();
    else if (this.phase === 'striking') this.updateStrike(dt);
    else if (this.phase === 'rolling') this.updateRolling(dt);
  }

  private updateAiming(): void {
    const { scene } = this;
    this.aim = solveAim(this.layout, this.aimDir);
    const targets = legalTargets(this.rules, this.objectBalls());
    const legal = this.aim.target === null || targets.includes(this.aim.target) || this.pushOut;
    scene.guide.group.visible = this.phase === 'aiming';
    if (this.phase === 'aiming') scene.guide.update(this.layout, this.aimDir, this.aim, settings.guide, legal);
    scene.cue.group.visible = true;
    const cue = this.physics.balls[0];
    scene.cue.update(cue, this.aimDir, this.side, this.top, this.pullDistance(), this.layout);

    const calling = this.needsCall();
    if (calling && this.phase === 'aiming' && !this.pocketChosen) this.autoCall();
    scene.showPockets(calling, this.phase === 'aiming' && !this.pocketChosen && this.calledPocket === null ? null : this.calledPocket);
    scene.showHandRing(this.inHand !== 'none' && this.phase === 'aiming' ? this.layout[0] : null, this.handValid);
    scene.invalidateShadows();
  }

  private needsCall(): boolean {
    return !this.rules.practice && this.rules.discipline === '8ball' && isOnEight(this.rules, this.objectBalls());
  }

  /** Suggests the pocket the 8-ball is heading for; tapping a pocket overrides it. */
  private autoCall(): void {
    const { aim } = this;
    let best: number | null = null;
    if (aim?.target === 8 && aim.objectDir) {
      const b = this.layout[8];
      let max = 0.8;
      for (const p of POCKETS) {
        const l = Math.hypot(p.x - b.x, p.z - b.z);
        const c = ((p.x - b.x) * aim.objectDir.x + (p.z - b.z) * aim.objectDir.z) / l;
        if (c > max) {
          max = c;
          best = p.index;
        }
      }
    }
    if (best !== null && best !== this.calledPocket) {
      this.calledPocket = best;
      this.refreshHud();
    }
  }

  private updateStrike(dt: number): void {
    const s = this.strike!;
    s.time += dt;
    const t = Math.min(1, s.time / STRIKE_TIME);
    const cue = this.physics.balls[0];
    this.scene.guide.group.visible = false;
    this.scene.cue.update(cue, s.dir, s.side, s.top, s.from * (1 - t * t), this.layout);
    this.scene.invalidateShadows();
    if (t < 1) return;
    this.physics.strike(s.dir, s.speed, s.side, s.top);
    this.audio.strike(speedToPower(s.speed));
    if (settings.sfxOn && s.speed > 3) navigator.vibrate?.(12);
    this.phase = 'rolling';
    this.rollTime = 0;
    this.accumulator = 0;
    this.cueFade = 0.45;
    this.setPower(0);
    if (this.scene.rig.mode !== 'top') this.scene.rig.setMode('follow');
    this.refreshHud();
  }

  private updateRolling(dt: number): void {
    const { physics, scene } = this;
    this.rollTime += dt;
    // Fixed ticks keep the result independent of the frame rate.
    this.accumulator += Math.min(dt, 0.05);
    while (this.accumulator >= PHYSICS.maxStep) {
      this.accumulator -= PHYSICS.maxStep;
      physics.advance(PHYSICS.maxStep);
    }
    this.playEvents();
    scene.syncBalls(physics, this.accumulator);
    if (physics.isOnTable(0)) scene.rig.setFocus(physics.balls[0]);

    if (this.cueFade > 0) {
      this.cueFade -= dt;
      const s = this.strike!;
      // Follow through a little, then lift the cue away.
      const t = 1 - this.cueFade / 0.45;
      this.scene.cue.update(this.layout[0].onTable ? { ...this.layout[0], y: BALL_RADIUS + t * t * 0.12 } : physics.balls[0], s.dir, s.side, s.top, t * 0.16 - 0.02, this.layout);
      if (this.cueFade <= 0) scene.cue.group.visible = false;
    }
    if (!physics.moving && this.rollTime > 0.5) {
      this.accumulator = 0;
      scene.syncBalls(physics);
      scene.cue.group.visible = false;
      this.finishShot();
    }
  }

  private playEvents(): void {
    const { events } = this.physics;
    let potted = false;
    for (; this.eventCursor < events.length; this.eventCursor++) {
      const e = events[this.eventCursor];
      if (e.type === 'ball') this.audio.ball(e.speed, e.x * 0.5);
      else if (e.type === 'cushion') this.audio.cushion(e.speed, e.x * 0.5);
      else if (e.type === 'drop') this.audio.pocket(e.speed, POCKETS[e.pocket].x * 0.5);
      else potted = true;
    }
    if (potted) this.refreshHud();
  }

  private refreshHud(): void {
    const { hud } = this.ui;
    const human = this.phase === 'aiming';
    hud.update({
      rules: this.rules,
      scores: this.scores,
      onTable: this.objectBalls(),
      phase: this.phase,
      computerTurn: this.isComputerTurn,
      practice: this.rules.practice,
      stats: this.stats[0],
      canUndo: this.history.length > 0,
      canPushOut: this.canPushOut(),
      pushOut: this.pushOut,
      freeBall: this.inHand === 'anywhere',
    });
    hud.setPower(this.power);
    hud.setSpin(this.side, this.top);
    hud.setView(settings.view);
    hud.setPlacing(human && this.inHand === 'anywhere' && this.scene.rig.mode === 'top');
    if (!human) return;
    if (this.inHand === 'anywhere') hud.hint('Drag the cue ball to place it');
    else if (this.inHand === 'kitchen') hud.hint('Drag the cue ball to move it behind the line');
    else if (this.needsCall())
      hud.hint(this.pocketChosen ? 'Pocket called for the 8-ball' : 'Tap a pocket to call the 8-ball');
    else if (this.pushOut) hud.hint('Push out: roll the cue ball anywhere');
    else hud.hint(null);
  }

  // -------------------------------------------------------------------- input

  private inputTarget(): InputTarget {
    const rig = this.scene.rig;
    return {
      canAim: () => this.canControl,
      canPlace: () => this.canControl && this.inHand !== 'none',
      cueBallOnScreen: () => (this.phase === 'menu' ? { x: -999, y: -999 } : this.scene.project(this.layout[0].x, this.layout[0].z)),
      aimOnScreen: () => {
        const c = this.layout[0];
        const a = this.scene.project(c.x, c.z);
        const b = this.scene.project(c.x + this.aimDir.x * 0.1, c.z + this.aimDir.z * 0.1);
        const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
      },
      isTopView: () => rig.mode === 'top',
      pick: (x, y) => this.scene.pick(x, y),
      cueBall: () => this.layout[0],
      rotateAim: (r) => this.rotateAim(r),
      moveCueBall: (p) => this.moveCueBall(p),
      tap: (x, y) => this.tap(x, y),
      tilt: (r) => {
        if (this.phase !== 'menu' && !this.paused && rig.mode !== 'top') rig.tilt(r);
      },
      zoom: (f) => {
        if (this.phase !== 'menu' && !this.paused) rig.zoom(f);
      },
      setPower: (p) => {
        if (this.canControl) this.setPower(p);
      },
      shoot: () => this.humanShoot(),
      swipeEnabled: () => settings.swipe,
      sensitivity: () => settings.sensitivity,
      key: (code) => this.key(code),
    };
  }

  private moveCueBall(p: Vec2): void {
    const c = clampToTable(p, this.maxCueX());
    if (POCKETS.some((k) => Math.hypot(k.x - c.x, k.z - c.z) < k.radius + BALL_RADIUS * 0.6)) return;
    this.handValid = this.physics.isFree(c.x, c.z, 0);
    this.physics.placeBall(0, c.x, c.z);
    this.layout = this.physics.snapshot();
    // From above the camera stays put; in 3D it may only follow slowly while dragging.
    this.scene.rig.setFocus(c);
    this.scene.syncBalls(this.physics);
  }

  /** Tap: call a pocket for the 8-ball or aim straight at the tapped point. */
  private tap(x: number, y: number): void {
    if (!this.canControl) return;
    const p = this.scene.pick(x, y);
    if (!p) return;
    if (this.needsCall()) {
      const pocket = POCKETS.find((k) => {
        const s = this.scene.project(k.x, k.z, 0);
        return Math.hypot(s.x - x, s.y - y) < 40 || Math.hypot(k.x - p.x, k.z - p.z) < k.radius * 1.3;
      });
      if (pocket) {
        this.audio.button();
        this.callPocket(pocket.index);
        return;
      }
    }
    const c = this.layout[0];
    if (Math.hypot(p.x - c.x, p.z - c.z) < BALL_DIAMETER) return;
    this.setAim(Math.atan2(p.z - c.z, p.x - c.x));
  }

  private key(code: string): boolean {
    if (this.phase === 'menu') return false;
    if (code === 'Escape' || code === 'KeyP') {
      this.ui.togglePause();
      return true;
    }
    if (code === 'KeyM') {
      const on = !(settings.sfxOn || settings.musicOn);
      updateSettings({ sfxOn: on, musicOn: on });
      return true;
    }
    if (this.paused) return false;
    switch (code) {
      case 'KeyV':
      case 'Tab':
        this.toggleView();
        return true;
      case 'Space':
      case 'Enter':
        if (this.canControl && this.power < 0.01) this.ui.hud.banner('Set the power first', 'Hold the up arrow key', 'info');
        else this.humanShoot();
        return true;
      case 'KeyI':
      case 'KeyK':
      case 'KeyJ':
      case 'KeyL': {
        if (!this.canControl) return false;
        const step = 0.05;
        this.setSpin(
          this.side + (code === 'KeyL' ? step : code === 'KeyJ' ? -step : 0),
          this.top + (code === 'KeyI' ? step : code === 'KeyK' ? -step : 0),
        );
        return true;
      }
      case 'KeyC':
        if (this.canControl) this.setSpin(0, 0);
        return true;
      case 'KeyU':
        this.undo();
        return true;
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight':
        return true;
      default:
        return false;
    }
  }
}
