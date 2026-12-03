import './style.css';
import { AudioManager } from './game/AudioManager';
import { Game } from './game/Game';
import { Input } from './game/Input';
import { Cloud } from './net/Cloud';
import { watchForUpdates } from './net/update';
import { Hud } from './ui/Hud';
import { Online } from './ui/Online';
import { Screens } from './ui/Screens';
import { TouchControls } from './ui/TouchControls';
import { $ } from './ui/dom';
import { VIEW_LABELS, loadSettings, saveSettings } from './game/settings';

function boot(): void {
  const canvas = $<HTMLCanvasElement>('game');
  const input = new Input();
  const audio = new AudioManager();

  let game: Game;
  try {
    game = new Game(canvas, input, audio);
  } catch (err) {
    console.error('Spiel konnte nicht gestartet werden:', err);
    $('screen-menu').classList.add('hidden');
    $('fatal').classList.remove('hidden');
    return;
  }

  const hud = new Hud();
  const screens = new Screens();
  const touch = new TouchControls(input);
  const cloud = new Cloud(game);
  const online = new Online(cloud, game, screens, (text) => hud.toast(text));

  // Gespeicherte Einstellungen (Ansicht, Meteoriten an/aus) anwenden, bevor die Listener hängen
  const settings = loadSettings();
  game.setMeteors(settings.meteors);
  game.setView(settings.view);
  screens.setMeteors(settings.meteors);

  screens.showMenu(game.savedInfo());
  screens.setTouchDevice(touch.isTouchDevice);
  screens.setMuted(audio.muted);
  hud.setMuted(audio.muted);

  // Konto-/Spielerfenster offen: Tasten gehören dem Fenster, nicht dem Spiel (Escape schließt es)
  let overlayOpen = false;
  screens.onOverlay = (open) => {
    overlayOpen = open;
    input.suppressed = open;
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlayOpen) {
      e.preventDefault();
      screens.closeOverlay();
    }
  });
  hud.onVisitBack = () => {
    game.leaveVisit();
    online.afterVisit();
  };
  hud.onVisitSave = () => void online.saveEdit();
  cloud.events.on('local', () => screens.setSave(game.savedInfo()));
  cloud.start();

  // Version anzeigen und melden, wenn es eine neuere gibt (der Spielstand wird vor dem Neuladen gespeichert)
  $('app-version').textContent = `Version ${__APP_VERSION__.split('.')[0]}`;
  watchForUpdates(() => {
    const banner = $('update-banner');
    banner.classList.remove('hidden');
    banner.addEventListener('click', () => {
      game.saveGame();
      location.reload();
    });
  });

  // Audio erst nach einer Nutzergeste entsperren (Autoplay-Regeln, iOS)
  const unlockAudio = (): void => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });
  window.addEventListener('touchend', unlockAudio, { capture: true });

  const toggleMute = (): void => {
    audio.unlock();
    const muted = audio.toggleMute();
    hud.setMuted(muted);
    screens.setMuted(muted);
  };
  const togglePause = (): void => {
    if (game.state === 'playing') game.pause();
    else if (game.state === 'paused') game.resume();
  };

  // --- UI -> Spiel
  screens.onPlay = () => {
    audio.unlock();
    game.start();
  };
  screens.onContinue = () => {
    audio.unlock();
    if (!game.continueGame()) screens.showMenu(game.savedInfo());
  };
  screens.onResume = () => game.resume();
  screens.onQuitToMenu = () => game.returnToMenu();
  screens.onToggleMute = toggleMute;
  screens.onToggleMeteors = () => game.setMeteors(!game.meteorsEnabled);
  screens.onUiClick = () => audio.ui();
  hud.onPause = togglePause;
  hud.onMute = toggleMute;
  const cycleView = (): void => {
    if (game.state === 'playing') game.cycleView();
  };
  hud.onView = cycleView;
  input.onCycleView = cycleView;
  hud.onBuild = (type) => game.buildPlate(type);
  input.onBuild = (type) => game.buildPlate(type);
  hud.onRemove = () => game.toggleRemove();
  hud.onUpgrade = (tool) => game.upgradeTool(tool);
  hud.onEnlarge = () => game.enlargePlanet();
  input.onEnlarge = () => game.enlargePlanet();
  input.onTools = () => {
    if (game.state === 'playing') hud.toggleTools();
  };
  hud.onBuyAnimal = (kind) => game.buyAnimal(kind);
  hud.onSellAnimal = (kind) => game.sellAnimal(kind);
  input.onAnimals = () => {
    if (game.state === 'playing') hud.toggleAnimals();
  };
  input.onRemove = () => game.toggleRemove();
  hud.onRemoveCycle = (step) => game.cycleRemoveTarget(step);
  input.onRemoveCycle = (step) => game.cycleRemoveTarget(step);

  // Tippen/Klicken in die Welt (Canvas oder Joystick-Fläche): im Abbau-Modus wählt es eine Platte
  const taps = new Map<number, { x: number; y: number; t: number }>();
  const isWorld = (t: EventTarget | null): boolean => t instanceof Element && (t.id === 'game' || t.closest('#stick-zone') !== null);
  window.addEventListener('pointerdown', (e) => { if (isWorld(e.target)) taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }); }, { capture: true });
  window.addEventListener('pointercancel', (e) => taps.delete(e.pointerId), { capture: true });
  window.addEventListener('pointerup', (e) => {
    const s = taps.get(e.pointerId);
    taps.delete(e.pointerId);
    if (!s || e.timeStamp - s.t > 350 || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 14) return;
    game.tapWorld(e.clientX, e.clientY);
  }, { capture: true });
  input.onPause = togglePause;
  input.onToggleMute = toggleMute;
  input.onConfirm = () => {
    if (game.state === 'menu' && !$('screen-menu').classList.contains('hidden')) {
      audio.unlock();
      if (!game.savedInfo() || !game.continueGame()) game.start();
    } else if (game.state === 'paused') {
      game.resume();
    }
  };

  // --- Spiel -> UI
  game.events.on('state', (state) => {
    hud.show(state === 'playing' || state === 'paused');
    touch.setVisible(state === 'playing');
    hud.showBuildBar(state === 'playing');
    if (state !== 'playing') {
      hud.setChop(-1, 0, 0);
      hud.toggleTools(false);
    }
    switch (state) {
      case 'menu':
        screens.showMenu(game.savedInfo());
        break;
      case 'playing':
        screens.hideAll();
        break;
      case 'paused':
        screens.showPause();
        break;
    }
  });
  game.events.on('view', (view) => {
    settings.view = view;
    saveSettings(settings);
    hud.toast(`Ansicht: ${VIEW_LABELS[view]}`);
  });
  game.events.on('meteors', (on) => {
    settings.meteors = on;
    saveSettings(settings);
    screens.setMeteors(on);
  });
  game.events.on('inventory', (wood, stone) => hud.setInventory(wood, stone));
  game.events.on('plates', (extra) => hud.setExtraPlates(extra));
  game.events.on('animals', (counts, used, capacity) => hud.setAnimals(counts, used, capacity));
  game.events.on('removeMode', (on) => hud.setRemoveMode(on));
  game.events.on('tools', (levels) => hud.setTools(levels));
  game.events.on('planet', (level, ready, percent, free) => hud.setPlanet(level, ready, percent, free));
  game.events.on('removeTag', (text, x, y) => hud.setRemoveTag(text, x, y));
  game.events.on('toast', (text) => hud.toast(text));
  game.events.on('popup', (text, x, y) => hud.popup(text, x, y));
  game.events.on('chop', (progress, x, y) => hud.setChop(progress, x, y));
  game.events.on('clock', (text, isDay) => hud.setClock(text, isDay));
  game.events.on('visit', (name, edit) => {
    hud.setVisit(name, edit);
    online.setVisit(name);
  });

  if (import.meta.env.DEV) {
    // Debug-Zugriff für manuelle Tests in der Konsole / Playwright (nur im Dev-Server)
    (window as unknown as { __game: Game; __cloud: Cloud }).__game = game;
    (window as unknown as { __cloud: Cloud }).__cloud = cloud;
  }

  game.run();
}

boot();
