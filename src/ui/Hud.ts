import { settings, updateSettings } from '../core/settings';
import type { Game, MatchConfig, Phase, PlayerStats } from '../game/Game';
import { groupOf, type Player, type RuleState } from '../rules';
import { avatar } from './avatars';
import { h, icon } from './dom';
import { miniBall } from './miniBall';

export interface HudState {
  rules: RuleState;
  scores: [number, number];
  onTable: number[];
  phase: Phase;
  computerTurn: boolean;
  practice: boolean;
  stats: PlayerStats;
  canUndo: boolean;
  canPushOut: boolean;
  pushOut: boolean;
  freeBall: boolean;
}

type Tone = 'info' | 'foul' | 'turn' | 'warn';

/** Everything shown on top of the table during play. */
export class Hud {
  readonly root: HTMLElement;
  private game!: Game;
  private config!: MatchConfig;
  private readonly cards: HTMLElement[];
  private readonly score: HTMLElement;
  private readonly power: HTMLElement;
  private readonly slider: HTMLElement;
  private readonly shootButton: HTMLButtonElement;
  private readonly spinButton: HTMLButtonElement;
  private readonly spinPanel: HTMLElement;
  private readonly spinPad: HTMLElement;
  private readonly viewButton: HTMLButtonElement;
  private readonly soundButton: HTMLButtonElement;
  private readonly bannerEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly placeButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly rerackButton: HTMLButtonElement;
  private readonly freeButton: HTMLButtonElement;
  private readonly pushButton: HTMLButtonElement;
  private readonly dial: HTMLElement;
  private bannerTimer = 0;
  private trayKeys = ['', ''];
  private dialOffset = 0;

  constructor(parent: HTMLElement, private readonly click: () => void, onPause: () => void) {
    const btn = (cls: string, label: string, html: string, fn: () => void) =>
      h('button', { class: cls, type: 'button', 'aria-label': label, title: label, html, on: { click: () => (this.click(), fn()) } });

    this.cards = [0, 1].map(() => h('div', { class: 'player-card' }));
    this.score = h('div', { class: 'score' });
    const pause = btn('round', 'Pause', icon('pause'), onPause);
    this.soundButton = btn('round', 'Sound', icon('sound'), () => {
      const on = !(settings.sfxOn || settings.musicOn);
      updateSettings({ sfxOn: on, musicOn: on });
    });
    const topBar = h('header', { class: 'hud-top' }, pause, h('div', { class: 'versus' }, this.cards[0], this.score, this.cards[1]), this.soundButton);

    // Power slider: drag down to draw the cue back.
    this.power = h('div', { class: 'power-fill' });
    this.slider = h(
      'div',
      { class: 'power', role: 'slider', tabindex: '0', 'aria-label': 'Shot power', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' },
      h('div', { class: 'power-track' }, this.power, h('div', { class: 'power-ticks' })),
      h('div', { class: 'power-knob', html: '<i></i>' }),
      h('div', { class: 'power-label' }, 'Power'),
    );
    this.bindSlider();
    this.shootButton = btn('shoot', 'Shoot', 'Shoot', () => this.game.humanShoot());

    this.spinButton = btn('round spin-button', 'Spin', '<span class="cue-ball"><i></i></span>', () => this.toggleSpin());
    this.viewButton = btn('round', 'Change view', icon('top'), () => this.game.toggleView());
    this.undoButton = btn('round', 'Undo shot', icon('undo'), () => this.game.undo());
    this.rerackButton = btn('round', 'Rack again', icon('rack'), () => this.game.rerack());
    this.freeButton = btn('round', 'Move cue ball', icon('hand'), () => this.game.freeCueBall());
    this.pushButton = btn('pill-button', 'Push out', 'Push out', () => this.game.togglePushOut());
    this.placeButton = btn('pill-button primary', 'Done placing', 'Done', () => this.game.finishPlacing());
    const zoomIn = btn('round small', 'Zoom in', '+', () => this.game.zoom(0.85));
    const zoomOut = btn('round small', 'Zoom out', '&minus;', () => this.game.zoom(1.18));

    this.spinPad = h('div', { class: 'spin-pad' }, h('div', { class: 'spin-grid' }), h('i', { class: 'spin-dot' }));
    this.spinPanel = h(
      'div',
      { class: 'spin-panel', hidden: true },
      h('span', {}, 'Follow'),
      this.spinPad,
      h('span', {}, 'Draw'),
      btn('text-button', 'Centre', 'Centre', () => this.game.setSpin(0, 0)),
    );
    this.bindSpinPad();

    this.dial = h('div', { class: 'dial', role: 'slider', tabindex: '0', 'aria-label': 'Fine aim', title: 'Fine aim', 'aria-valuenow': '0' }, h('i', {}));
    this.bindDial();

    this.bannerEl = h('div', { class: 'banner', role: 'status', 'aria-live': 'polite' });
    this.hintEl = h('div', { class: 'hint' });

    const bottom = h('div', { class: 'hud-middle' }, this.hintEl, h('div', { class: 'action-row' }, this.pushButton, this.placeButton), this.dial);
    const left = h('div', { class: 'hud-left' }, this.freeButton, this.rerackButton, this.undoButton, zoomIn, zoomOut, this.viewButton, this.spinButton);
    this.root = h('div', { class: 'hud', hidden: true }, topBar, left, bottom, h('div', { class: 'hud-right' }, this.slider, this.shootButton), this.spinPanel, this.bannerEl);
    parent.append(this.root);
    this.applySettings();
    addEventListener('pointerdown', (e) => {
      const t = e.target as Node;
      if (!this.spinPanel.hidden && !this.spinPanel.contains(t) && !this.spinButton.contains(t)) this.spinPanel.hidden = true;
    });
  }

  bind(game: Game): void {
    this.game = game;
  }

  applySettings(): void {
    this.soundButton.innerHTML = icon(settings.sfxOn || settings.musicOn ? 'sound' : 'mute');
    this.root.classList.toggle('manual-shoot', settings.shotControl === 'button');
  }

  show(config: MatchConfig): void {
    this.config = config;
    this.root.hidden = false;
    this.trayKeys = ['', ''];
    this.root.classList.toggle('practice', config.opponent === 'practice');
    config.players.forEach((p, i) => {
      this.cards[i].replaceChildren(
        h('div', { class: 'avatar', html: avatar(p.avatar) }),
        h('div', { class: 'who' }, h('strong', {}, p.name), h('div', { class: 'tray' })),
      );
    });
  }

  hide(): void {
    this.root.hidden = true;
    this.spinPanel.hidden = true;
  }

  update(s: HudState): void {
    const { rules } = s;
    const human = s.phase === 'aiming';
    this.root.classList.toggle('locked', !human);
    this.root.classList.toggle('thinking', s.phase === 'thinking');
    if (!human) this.spinPanel.hidden = true;
    for (const p of [0, 1] as Player[]) {
      this.cards[p].classList.toggle('active', rules.turn === p && s.phase !== 'over');
      this.updateTray(p, s);
    }
    this.score.replaceChildren(
      ...(s.practice
        ? [
            h('b', {}, String(s.stats.balls)),
            h('small', {}, s.stats.shots ? `${s.stats.shots} ${s.stats.shots === 1 ? 'shot' : 'shots'}` : 'Practice'),
          ]
        : [
            h('b', {}, `${s.scores[0]} – ${s.scores[1]}`),
            h('small', {}, this.config.raceTo > 1 ? `Race to ${this.config.raceTo}` : '1 rack'),
          ]),
    );
    this.undoButton.hidden = this.rerackButton.hidden = this.freeButton.hidden = !s.practice;
    this.undoButton.disabled = !s.canUndo;
    this.freeButton.disabled = !human;
    this.freeButton.classList.toggle('on', s.freeBall);
    this.pushButton.hidden = !s.canPushOut;
    this.pushButton.classList.toggle('on', s.pushOut);
    this.pushButton.textContent = s.pushOut ? 'Push out: on' : 'Push out';
  }

  private updateTray(p: Player, s: HudState): void {
    const tray = this.cards[p].querySelector('.tray');
    if (!tray) return;
    let balls: number[];
    let text = '';
    if (s.rules.discipline === '9ball' || s.practice) {
      const total = s.rules.discipline === '9ball' ? 9 : 15;
      const all = Array.from({ length: total }, (_, i) => i + 1);
      balls = s.practice ? (p === 0 ? all : []) : p === s.rules.turn ? s.onTable.slice(0, 1) : [];
      if (!s.practice) {
        const fouls = s.rules.fouls[p];
        text = p === s.rules.turn ? (balls[0] === 9 ? 'On the 9' : 'Next ball') : '';
        if (fouls) text = `${fouls} ${fouls === 1 ? 'foul' : 'fouls'}`;
      }
    } else {
      const group = s.rules.groups[p];
      if (!group) {
        balls = [];
        text = 'Open table';
      } else {
        balls = Array.from({ length: 15 }, (_, i) => i + 1).filter((b) => groupOf(b) === group);
        if (!balls.some((b) => s.onTable.includes(b))) balls = [8];
      }
    }
    const key = `${balls.join()}|${text}|${balls.map((b) => +s.onTable.includes(b)).join('')}`;
    if (key === this.trayKeys[p]) return;
    this.trayKeys[p] = key;
    tray.innerHTML =
      balls.map((b) => miniBall(b, s.onTable.includes(b) ? '' : 'down')).join('') + (text ? `<em>${text}</em>` : '');
    tray.classList.toggle('dense', balls.length > 9);
  }

  setPower(p: number): void {
    this.slider.style.setProperty('--p', p.toFixed(4));
    this.slider.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    this.slider.querySelector('.power-label')!.textContent = p > 0.005 ? `${Math.round(p * 100)}%` : 'Power';
    this.shootButton.disabled = p < 0.01;
  }

  setSpin(side: number, top: number): void {
    const x = `${50 + side * 100 * 0.94}%`;
    const y = `${50 - top * 100 * 0.94}%`;
    for (const dot of [this.spinPad.querySelector<HTMLElement>('.spin-dot')!, this.spinButton.querySelector<HTMLElement>('i')!]) {
      dot.style.left = x;
      dot.style.top = y;
    }
  }

  setView(view: 'aim' | 'top'): void {
    this.viewButton.innerHTML = icon(view === 'top' ? 'camera' : 'top');
    this.viewButton.title = view === 'top' ? '3D view' : 'Top view';
  }

  setPlacing(on: boolean): void {
    this.placeButton.hidden = !on;
  }

  hint(text: string | null): void {
    this.hintEl.textContent = text ?? '';
    this.hintEl.hidden = !text;
  }

  banner(title: string, detail: string, tone: Tone): void {
    clearTimeout(this.bannerTimer);
    this.bannerEl.className = `banner ${tone}`;
    this.bannerEl.replaceChildren(h('strong', {}, title));
    if (detail) this.bannerEl.append(h('span', {}, detail));
    // Restart the entrance animation.
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
    this.bannerTimer = window.setTimeout(() => this.bannerEl.classList.remove('show'), detail ? 2600 : 1500);
  }

  private toggleSpin(): void {
    if (this.root.classList.contains('locked')) return;
    this.spinPanel.hidden = !this.spinPanel.hidden;
  }

  // ------------------------------------------------------------ control strips

  private drag(el: HTMLElement, start: (e: PointerEvent) => void, move: (e: PointerEvent) => void, end: (cancelled: boolean) => void): void {
    let id = -1;
    el.addEventListener('pointerdown', (e) => {
      if (id !== -1 || this.root.classList.contains('locked')) return;
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture(id);
      start(e);
    });
    el.addEventListener('pointermove', (e) => e.pointerId === id && move(e));
    const stop = (cancelled: boolean) => (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      end(cancelled);
    };
    el.addEventListener('pointerup', stop(false));
    el.addEventListener('pointercancel', stop(true));
  }

  private bindSlider(): void {
    let from = 0;
    let base = 0;
    let length = 1;
    this.drag(
      this.slider,
      (e) => {
        const track = this.slider.querySelector('.power-track')!.getBoundingClientRect();
        length = track.height - 8;
        from = e.clientY;
        base = settings.shotControl === 'button' ? this.game.currentPower : 0;
        this.slider.classList.add('grabbed');
      },
      (e) => this.game.setPower(Math.min(1, Math.max(0, base + (e.clientY - from) / length))),
      (cancelled) => {
        this.slider.classList.remove('grabbed');
        if (settings.shotControl === 'button') return;
        if (!cancelled && this.game.currentPower > 0.03) this.game.humanShoot();
        else this.game.setPower(0);
      },
    );
  }

  private bindSpinPad(): void {
    const set = (e: PointerEvent) => {
      const r = this.spinPad.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = 0.5 - (e.clientY - r.top) / r.height;
      this.game.setSpin(Math.max(-1, Math.min(1, x / 0.94)), Math.max(-1, Math.min(1, y / 0.94)));
    };
    this.drag(this.spinPad, set, set, () => {});
  }

  private bindDial(): void {
    let last = 0;
    this.drag(
      this.dial,
      (e) => (last = e.clientX),
      (e) => {
        const dx = e.clientX - last;
        last = e.clientX;
        this.dialOffset += dx;
        this.dial.style.setProperty('--o', `${this.dialOffset % 10}px`);
        this.game.rotateAim(dx * 0.00045 * settings.sensitivity);
      },
      () => {},
    );
  }
}

