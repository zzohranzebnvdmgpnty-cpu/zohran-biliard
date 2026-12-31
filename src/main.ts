import '@fontsource/archivo/latin-500.css';
import '@fontsource/archivo/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles.css';
import { AudioEngine } from './audio/AudioEngine';
import { onSettingsChange, settings } from './core/settings';
import { Game } from './game/Game';
import { initPhysics } from './physics/PhysicsWorld';
import { SceneManager } from './render/SceneManager';
import { GameUI } from './ui/GameUI';

async function boot(): Promise<void> {
  // The ball numbers and wall sign are drawn with these fonts, so wait for them.
  await Promise.all([
    initPhysics(),
    // A blocked font must not stop the game; the system font takes over.
    document.fonts.load('700 64px Archivo', '0123456789').catch(() => []),
    document.fonts.load('700 64px "Barlow Condensed"', 'ZOHRAN').catch(() => []),
  ]);

  const scene = new SceneManager(document.getElementById('view')!);
  const audio = new AudioEngine();
  const ui = new GameUI(document.getElementById('ui')!, audio);
  const game = new Game(scene, audio, ui);
  ui.bind(game);

  let quality = '';
  const apply = () => {
    audio.applySettings();
    ui.hud.applySettings();
    scene.setCloth(settings.cloth);
    if (quality !== settings.quality) scene.setQuality((quality = settings.quality) as typeof settings.quality);
  };
  onSettingsChange(apply);
  apply();

  const resize = () => {
    const css = getComputedStyle(document.documentElement);
    const px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
    scene.resize({ top: px('--hud-top'), right: px('--hud-right'), bottom: px('--hud-bottom') });
  };
  addEventListener('resize', resize);
  // iOS reports the final size only after the rotation animation.
  addEventListener('orientationchange', () => setTimeout(resize, 350));
  resize();
  scene.rig.snap();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !game.paused && (game.phase === 'aiming' || game.phase === 'rolling')) ui.togglePause();
  });

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    game.update(dt);
    scene.render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  document.getElementById('boot')!.classList.add('done');
  setTimeout(() => document.getElementById('boot')?.remove(), 700);

  // Handle for automated browser tests and debugging.
  Object.assign(window, { __zbg: { game, scene, settings } });
}

boot().catch((error: unknown) => {
  console.error(error);
  const el = document.getElementById('boot')!;
  el.innerHTML = '';
  el.append(
    /webgl/i.test(String(error))
      ? 'This game needs WebGL. Turn on hardware acceleration or try another browser.'
      : 'The game could not start. Reload the page to try again.',
  );
});
