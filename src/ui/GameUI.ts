import type { Difficulty } from '../ai/ComputerPlayer';
import type { AudioEngine } from '../audio/AudioEngine';
import { settings, updateSettings, type Opponent, type PlayerProfile, type Settings } from '../core/settings';
import type { Game, MatchConfig, PlayerStats } from '../game/Game';
import type { Discipline, Player } from '../rules';
import { AVATAR_COUNT, avatar } from './avatars';
import { h, icon, type IconName } from './dom';
import { Hud } from './Hud';
import { miniBall } from './miniBall';

export interface VictoryData {
  winner: Player;
  config: MatchConfig;
  scores: [number, number];
  stats: [PlayerStats, PlayerStats];
  matchOver: boolean;
  message: string;
  detail: string;
}

type Screen = 'main' | 'setup' | 'none';

/** Menus, dialogs and the in-game HUD. */
export class GameUI {
  readonly hud: Hud;
  private game!: Game;
  private readonly menuLayer = h('div', { class: 'layer menu-layer' });
  private readonly dialogLayer = h('div', { class: 'layer dialog-layer', hidden: true });
  private dialogStack: HTMLElement[] = [];
  private escape: (() => void) | null = null;

  constructor(root: HTMLElement, private readonly audio: AudioEngine) {
    this.hud = new Hud(root, () => audio.button(), () => this.togglePause());
    root.append(this.menuLayer, this.dialogLayer);
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.dialogStack.length && this.escape) {
        e.stopImmediatePropagation();
        this.escape();
      }
    }, { capture: true });
  }

  bind(game: Game): void {
    this.game = game;
    this.hud.bind(game);
    this.showMain();
  }

  // ------------------------------------------------------------------ helpers

  private button(label: string, cls: string, fn: () => void, ic?: IconName): HTMLButtonElement {
    return h('button', {
      type: 'button',
      class: cls,
      html: (ic ? icon(ic) : '') + `<span>${label}</span>`,
      on: { click: () => (this.audio.button(), fn()) },
    });
  }

  private iconButton(label: string, ic: IconName, fn: () => void): HTMLButtonElement {
    return h('button', { type: 'button', class: 'round', 'aria-label': label, html: icon(ic), on: { click: () => (this.audio.button(), fn()) } });
  }

  private setScreen(s: Screen, ...nodes: HTMLElement[]): void {
    this.menuLayer.dataset.screen = s;
    this.menuLayer.hidden = s === 'none';
    this.menuLayer.replaceChildren(...nodes);
  }

  private open(panel: HTMLElement, onEscape: (() => void) | null): void {
    this.dialogStack.push(panel);
    this.dialogLayer.hidden = false;
    this.dialogLayer.replaceChildren(panel);
    this.escape = onEscape;
    panel.querySelector<HTMLElement>('button.primary, button')?.focus({ preventScroll: true });
  }

  /** Closes the top dialog and returns to the one below it, if any. */
  private back(onEscape: (() => void) | null = null): void {
    this.dialogStack.pop();
    const below = this.dialogStack[this.dialogStack.length - 1];
    this.dialogLayer.hidden = !below;
    this.dialogLayer.replaceChildren(...(below ? [below] : []));
    this.escape = below ? onEscape : null;
  }

  closeDialogs(): void {
    this.dialogStack = [];
    this.escape = null;
    this.dialogLayer.hidden = true;
    this.dialogLayer.replaceChildren();
  }

  /** Radio-style segmented control. */
  private segmented<T extends string | number>(label: string, options: [T, string][], value: T, onPick: (v: T) => void): HTMLElement {
    const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
    for (const [v, text] of options) {
      const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value) }, text);
      b.addEventListener('click', () => {
        this.audio.button();
        group.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        onPick(v);
      });
      group.append(b);
    }
    return group;
  }

  // -------------------------------------------------------------- main menu

  private logo(): HTMLElement {
    return h('h1', {
      class: 'logo',
      'aria-label': 'Zohran Billiard Game',
      html: `<span class="logo-top">Z<span class="logo-o">${miniBall(8)}</span>HRAN</span><span class="logo-sub"><i></i>BILLIARD GAME<i></i></span>`,
    });
  }

  showMain(): void {
    this.closeDialogs();
    this.setScreen(
      'main',
      h(
        'main',
        { class: 'main-menu' },
        this.logo(),
        h(
          'nav',
          { class: 'menu-actions' },
          this.button('Play', 'big primary', () => this.showSetup(), 'play'),
          this.button('Settings', 'big', () => this.showSettings(), 'settings'),
          this.button('How to play', 'big', () => this.showHelp(), 'help'),
        ),
      ),
      h('footer', { class: 'signature' }, 'Created by Zohran'),
    );
  }

  // ------------------------------------------------------------ mode selection

  private showSetup(): void {
    const setup = {
      opponent: settings.opponent,
      discipline: settings.discipline,
      difficulty: settings.difficulty,
      raceTo: settings.raceTo,
      players: structuredClone(settings.players) as [PlayerProfile, PlayerProfile],
    };
    const cards = <T extends string>(name: string, value: T, options: { value: T; title: string; text: string; art: string }[], pick: (v: T) => void) => {
      const wrap = h('div', { class: `mode-cards n${options.length}`, role: 'radiogroup', 'aria-label': name });
      for (const o of options) {
        const b = h('button', {
          type: 'button',
          class: 'mode-card',
          role: 'radio',
          'aria-checked': String(o.value === value),
          html: `<span class="art">${o.art}</span><span class="txt"><strong>${o.title}</strong><small>${o.text}</small></span>`,
        });
        b.addEventListener('click', () => {
          this.audio.button();
          wrap.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
          pick(o.value);
        });
        wrap.append(b);
      }
      return wrap;
    };

    const details = h('div', { class: 'setup-details' });
    const player = (i: 0 | 1, label: string) => {
      const p = setup.players[i];
      const face = h('button', { type: 'button', class: 'avatar pick', 'aria-label': `Change avatar of ${label}`, html: avatar(p.avatar) });
      face.addEventListener('click', () => {
        this.audio.button();
        p.avatar = (p.avatar + 1) % AVATAR_COUNT;
        face.innerHTML = avatar(p.avatar);
      });
      const input = h('input', { type: 'text', id: `name-${i}`, maxlength: '14', value: p.name, autocomplete: 'off', spellcheck: 'false' });
      input.addEventListener('input', () => (p.name = input.value));
      return h('div', { class: 'player-field' }, face, h('div', {}, h('label', { for: `name-${i}` }, label), input));
    };
    const renderDetails = () => {
      details.replaceChildren(
        h('div', { class: 'player-fields' }, player(0, setup.opponent === 'two' ? 'Player 1' : 'Your name'), setup.opponent === 'two' ? player(1, 'Player 2') : ''),
      );
      const row = (label: string, el: HTMLElement) => details.append(h('div', { class: 'setting' }, h('span', {}, label), el));
      if (setup.opponent === 'computer')
        row('Difficulty', this.segmented<Difficulty>('Difficulty', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], setup.difficulty, (v) => (setup.difficulty = v)));
      if (setup.opponent !== 'practice')
        row('Match length', this.segmented<number>('Match length', [[1, '1 rack'], [3, 'First to 3'], [5, 'First to 5']], setup.raceTo, (v) => (setup.raceTo = v)));
    };
    renderDetails();

    const start = () => {
      setup.players.forEach((p, i) => (p.name = p.name.trim() || `Player ${i + 1}`));
      updateSettings({ ...setup, players: structuredClone(setup.players) as [PlayerProfile, PlayerProfile] });
      const cpuNames = { easy: 'Rookie Rex', medium: 'Side-Pocket Sam', hard: 'Iron Cue' };
      const players: [PlayerProfile, PlayerProfile] =
        setup.opponent === 'computer'
          ? [setup.players[0], { name: cpuNames[setup.difficulty], avatar: { easy: 6, medium: 1, hard: 5 }[setup.difficulty] }]
          : [setup.players[0], setup.players[1]];
      this.setScreen('none');
      this.game.start({ ...setup, players });
    };

    this.setScreen(
      'setup',
      h(
        'main',
        { class: 'panel setup' },
        h('header', {}, this.iconButton('Back', 'back', () => this.showMain()), h('h2', {}, 'Choose your game')),
        h(
          'div',
          { class: 'panel-body' },
          cards<Opponent>('Opponent', setup.opponent, [
            { value: 'practice', title: 'Practice', text: 'Shoot alone, undo and re-rack freely', art: icon('target') },
            { value: 'computer', title: 'Play vs Computer', text: 'Three levels of opponent', art: icon('cpu') },
            { value: 'two', title: 'Two Player', text: 'Take turns on this device', art: icon('two') },
          ], (v) => {
            setup.opponent = v;
            renderDetails();
          }),
          cards<Discipline>('Rules', setup.discipline, [
            { value: '8ball', title: '8-Ball', text: 'Solids or stripes, then the 8', art: miniBall(8) },
            { value: '9ball', title: '9-Ball', text: 'Lowest ball first, the 9 wins', art: miniBall(9) },
          ], (v) => (setup.discipline = v)),
          details,
        ),
        h('footer', {}, this.button('Start game', 'big primary', start, 'play')),
      ),
    );
  }

  // ----------------------------------------------------------------- settings

  private showSettings(onClose: (() => void) | null = null): void {
    const close = () => this.back(onClose);
    const save = (patch: Partial<Settings>) => updateSettings(patch);
    const row = (label: string, el: HTMLElement, note?: string) =>
      h('div', { class: 'setting' }, h('span', {}, label, note ? h('small', {}, note) : null), el);
    const toggle = (label: string, value: boolean, fn: (v: boolean) => void) => {
      const b = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(value), 'aria-label': label }, h('i', {}));
      b.addEventListener('click', () => {
        const v = b.getAttribute('aria-checked') !== 'true';
        b.setAttribute('aria-checked', String(v));
        fn(v);
        this.audio.button();
      });
      return b;
    };
    const range = (label: string, value: number, min: number, max: number, fn: (v: number) => void) => {
      const r = h('input', { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(value), 'aria-label': label });
      const paint = () => r.style.setProperty('--v', `${((+r.value - min) / (max - min)) * 100}%`);
      paint();
      r.addEventListener('input', () => (paint(), fn(+r.value)));
      return r;
    };
    this.open(
      h(
        'section',
        { class: 'panel', role: 'dialog', 'aria-label': 'Settings' },
        h('header', {}, h('h2', {}, 'Settings'), this.iconButton('Close', 'close', close)),
        h(
          'div',
          { class: 'panel-body' },
          h('h3', {}, 'Sound'),
          row('Sound effects', h('div', { class: 'pair' }, range('Sound effects volume', settings.sfxVolume, 0, 1, (v) => save({ sfxVolume: v })), toggle('Sound effects', settings.sfxOn, (v) => save({ sfxOn: v })))),
          row('Music', h('div', { class: 'pair' }, range('Music volume', settings.musicVolume, 0, 1, (v) => save({ musicVolume: v })), toggle('Music', settings.musicOn, (v) => save({ musicOn: v })))),
          h('h3', {}, 'Controls'),
          row('Power slider', this.segmented<Settings['shotControl']>('Power slider', [['release', 'Release shoots'], ['button', 'Shoot button']], settings.shotControl, (v) => save({ shotControl: v }))),
          row('Swipe to shoot', toggle('Swipe to shoot', settings.swipe, (v) => save({ swipe: v })), 'Flick forward from the cue ball'),
          row('Aim sensitivity', range('Aim sensitivity', settings.sensitivity, 0.4, 2, (v) => save({ sensitivity: v }))),
          row('Aiming guide', this.segmented<Settings['guide']>('Aiming guide', [['full', 'Long'], ['short', 'Short'], ['off', 'Off']], settings.guide, (v) => save({ guide: v }))),
          h('h3', {}, 'Table and graphics'),
          row('Cloth', this.segmented<Settings['cloth']>('Cloth', [['green', 'Green'], ['blue', 'Blue'], ['burgundy', 'Burgundy']], settings.cloth, (v) => save({ cloth: v }))),
          row('Quality', this.segmented<Settings['quality']>('Quality', [['auto', 'Auto'], ['low', 'Fast'], ['high', 'High']], settings.quality, (v) => save({ quality: v }))),
        ),
        h('footer', {}, this.button('Done', 'big primary', close)),
      ),
      close,
    );
  }

  private showHelp(onClose: (() => void) | null = null): void {
    const close = () => this.back(onClose);
    const list = (items: [string, string][]) => h('dl', {}, ...items.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
    this.open(
      h(
        'section',
        { class: 'panel', role: 'dialog', 'aria-label': 'How to play' },
        h('header', {}, h('h2', {}, 'How to play'), this.iconButton('Close', 'close', close)),
        h(
          'div',
          { class: 'panel-body help' },
          h('h3', {}, 'Touch and mouse'),
          list([
            ['Aim', 'Drag anywhere on the table, or tap the spot to aim at. Use the strip at the bottom for tiny corrections.'],
            ['Shoot', 'Pull the power slider down and let go. Slide back up to cancel. You can also drag back from the cue ball and release.'],
            ['Spin', 'Tap the cue ball button and move the red dot: up to follow, down to draw back, sideways for English.'],
            ['Camera', 'Pinch or scroll to zoom, drag up or down to tilt, and switch between the 3D and top view.'],
          ]),
          h('h3', {}, 'Keyboard'),
          list([
            ['← →', 'Aim (hold Shift for fine steps)'],
            ['↑ ↓', 'Shot power'],
            ['Space', 'Shoot'],
            ['I J K L', 'Spin, C to centre'],
            ['V, + −, W S', 'View, zoom, tilt'],
            ['P, M, U', 'Pause, sound, undo in practice'],
          ]),
          h('h3', {}, '8-Ball'),
          h('p', {}, 'The table is open after the break. The first ball you pocket decides whether you play solids (1–7) or stripes (9–15). Clear your group, then pocket the 8 in the pocket you call. Pocketing the 8 early, in another pocket or with a foul loses the rack.'),
          h('h3', {}, '9-Ball'),
          h('p', {}, 'Always hit the lowest numbered ball first. Any ball may go in, and a legally pocketed 9 wins at any time. Right after the break you may push out. Three fouls in a row lose the rack.'),
          h('h3', {}, 'Fouls'),
          h('p', {}, 'Pocketing the cue ball, hitting the wrong ball first, or no ball reaching a cushion after contact gives your opponent ball in hand.'),
        ),
        h('footer', {}, this.button('Got it', 'big primary', close)),
      ),
      close,
    );
  }

  // -------------------------------------------------------------- game dialogs

  togglePause(): void {
    if (this.game.phase === 'menu' || this.game.phase === 'over') return;
    if (this.game.paused) {
      this.closeDialogs();
      this.game.setPaused(false);
      // A pending decision has to come back after the pause menu.
      if (this.pending) this.askPushOut(this.pending.name, this.pending.decide);
      return;
    }
    this.closeDialogs();
    this.game.setPaused(true);
    const resume = () => this.togglePause();
    const leave = (fn: () => void) => () => {
      this.pending = null;
      this.closeDialogs();
      this.game.setPaused(false);
      fn();
    };
    this.open(
      h(
        'section',
        { class: 'panel narrow', role: 'dialog', 'aria-label': 'Paused' },
        h('header', {}, h('h2', {}, 'Paused')),
        h(
          'div',
          { class: 'panel-body stack' },
          this.button('Resume', 'big primary', resume, 'play'),
          this.button('Restart rack', 'big', leave(() => this.game.newRack()), 'restart'),
          this.button('Settings', 'big', () => this.showSettings(resume), 'settings'),
          this.button('How to play', 'big', () => this.showHelp(resume), 'help'),
          this.button('Quit to menu', 'big', leave(() => this.toMenu()), 'home'),
        ),
      ),
      resume,
    );
  }

  private toMenu(): void {
    this.game.quit();
    this.showMain();
  }

  private pending: { name: string; decide: (play: boolean) => void } | null = null;

  /** 9-ball: the incoming player chooses after a push-out. */
  askPushOut(name: string, decide: (play: boolean) => void): void {
    this.pending = { name, decide };
    const choose = (play: boolean) => () => {
      this.pending = null;
      this.closeDialogs();
      decide(play);
    };
    this.open(
      h(
        'section',
        { class: 'panel narrow low', role: 'dialog', 'aria-label': 'Push out' },
        h('header', {}, h('h2', {}, `${name}: your choice`)),
        h('div', { class: 'panel-body stack' }, h('p', {}, 'Your opponent pushed out. Play from here or make them shoot again.'), this.button('Play this shot', 'big primary', choose(true)), this.button('Pass it back', 'big', choose(false))),
      ),
      null,
    );
  }

  showVictory(v: VictoryData): void {
    const winner = v.config.players[v.winner];
    const lostToCpu = v.config.opponent === 'computer' && v.winner === 1;
    const pct = (s: PlayerStats) => (s.shots ? `${Math.round((100 * s.scoringShots) / s.shots)}%` : '–');
    const rows: [string, (s: PlayerStats) => string][] = [
      ['Balls pocketed', (s) => String(s.balls)],
      ['Scoring shots', pct],
      ['Best run', (s) => String(s.bestRun)],
      ['Fouls', (s) => String(s.fouls)],
    ];
    const name = (p: PlayerProfile) => h('th', { scope: 'col' }, p.name);
    this.open(
      h(
        'section',
        { class: `panel victory ${lostToCpu ? 'lost' : 'won'}`, role: 'dialog', 'aria-label': 'Result' },
        h('div', { class: 'winner' }, h('div', { class: 'avatar xl', html: avatar(winner.avatar) }), h('h2', {}, `${winner.name} wins${v.matchOver && v.config.raceTo > 1 ? ' the match' : ''}`), h('p', {}, v.detail || v.message)),
        h(
          'div',
          { class: 'panel-body' },
          h('div', { class: 'final-score' }, h('b', {}, String(v.scores[0])), h('span', {}, 'racks'), h('b', {}, String(v.scores[1]))),
          h(
            'table',
            {},
            h('thead', {}, h('tr', {}, name(v.config.players[0]), h('td', {}), name(v.config.players[1]))),
            h('tbody', {}, ...rows.map(([label, f]) => h('tr', {}, h('td', {}, f(v.stats[0])), h('th', { scope: 'row' }, label), h('td', {}, f(v.stats[1]))))),
          ),
        ),
        h(
          'footer',
          {},
          this.button('Menu', 'big', () => this.toMenu(), 'home'),
          this.button(v.matchOver ? 'Rematch' : 'Next rack', 'big primary', () => this.game.nextRack(), 'play'),
        ),
      ),
      null,
    );
  }

  showCleared(s: PlayerStats): void {
    this.open(
      h(
        'section',
        { class: 'panel narrow victory won', role: 'dialog', 'aria-label': 'Table cleared' },
        h('div', { class: 'winner' }, h('div', { class: 'avatar xl', html: avatar(settings.players[0].avatar) }), h('h2', {}, 'Table cleared'), h('p', {}, `${s.balls} ${s.balls === 1 ? 'ball' : 'balls'} in ${s.shots} ${s.shots === 1 ? 'shot' : 'shots'}, best run ${s.bestRun}`)),
        h('footer', {}, this.button('Menu', 'big', () => this.toMenu(), 'home'), this.button('Rack again', 'big primary', () => this.game.newRack(), 'rack')),
      ),
      null,
    );
  }
}
