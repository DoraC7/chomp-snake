// js/main.js — Entry Point (Mobile)
// Touch controls, swipe, d-pad, menu panel

import { initDashboard } from './dashboard.js';
import { startGame, togglePause, injectDirection, isGameOverState, isPausedState } from './game.js';
import { secureGet, installDevtoolsGuard, installCSPReporter, installFrameBuster } from './security.js';

// ── Security init ─────────────────────────────────────────────────
installFrameBuster();
installCSPReporter();
installDevtoolsGuard();

// ── Dashboard init ───────────────────────────────────────
const savedMode = initDashboard(
  (newMode) => { closeMenu(true); startGame(newMode); },
  () => { togglePause(); },
);

startGame(savedMode);

// ── Menu Panel ───────────────────────────────────────────
const sideMenu    = document.getElementById('side-menu');
const menuOverlay = document.getElementById('menu-overlay');
const btnMenu     = document.getElementById('btn-menu');
const menuClose   = document.getElementById('menu-close');

let _wasRunningBeforeMenu = false;

function openMenu() {
  // Auto-pause game when menu opens
  if (!isGameOverState() && !isPausedState()) {
    _wasRunningBeforeMenu = true;
    togglePause();
  } else {
    _wasRunningBeforeMenu = false;
  }
  sideMenu.classList.remove('hidden');
  menuOverlay.classList.remove('hidden');
}

function closeMenu(skipResume) {
  sideMenu.classList.add('hidden');
  menuOverlay.classList.add('hidden');
  // Auto-resume if game was running before menu opened
  if (!skipResume && _wasRunningBeforeMenu && isPausedState() && !isGameOverState()) {
    togglePause();
  }
  _wasRunningBeforeMenu = false;
}

btnMenu.addEventListener('click', () => {
  if (sideMenu.classList.contains('hidden')) {
    openMenu();
  } else {
    closeMenu();
  }
});
menuClose.addEventListener('click', closeMenu);
menuOverlay.addEventListener('click', closeMenu);

// ── Swipe Detection on Canvas ────────────────────────────
const canvas = document.getElementById('gameCanvas');
let touchStartX = 0;
let touchStartY = 0;
let touchStartTime = 0;
let swipeFired = false;   // prevent duplicate direction on touchend if touchmove already fired

canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  _unlockAudio();
  const t = e.touches[0];
  touchStartX = t.clientX;
  touchStartY = t.clientY;
  touchStartTime = performance.now();
  swipeFired = false;
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  const t = e.touches[0];
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // Continuous swipe: fire direction as soon as swipe threshold reached
  if (dist > 25) {
    if (Math.abs(dx) > Math.abs(dy)) {
      injectDirection(dx > 0 ? 'right' : 'left');
    } else {
      injectDirection(dy > 0 ? 'down' : 'up');
    }
    swipeFired = true;
    // Reset start point for next chained swipe in same gesture
    touchStartX = t.clientX;
    touchStartY = t.clientY;
  }
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  e.preventDefault();
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const elapsed = performance.now() - touchStartTime;

  // Short tap detection
  if (dist < 15 && elapsed < 300) {
    // Tap to restart on game over
    if (isGameOverState()) {
      startGame(secureGet('gameMode'));
      return;
    }
    // Tap to resume when paused
    if (isPausedState()) {
      togglePause();
      return;
    }
    return;
  }

  // Swipe (only if touchmove didn't already fire it)
  if (!swipeFired && dist >= 20) {
    if (Math.abs(dx) > Math.abs(dy)) {
      injectDirection(dx > 0 ? 'right' : 'left');
    } else {
      injectDirection(dy > 0 ? 'down' : 'up');
    }
  }
}, { passive: false });

// ── D-Pad Buttons ────────────────────────────────────────
document.querySelectorAll('.dpad-btn').forEach(btn => {
  // Use touchstart for immediate response
  btn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    _unlockAudio();
    const dir = btn.dataset.dir;
    if (isGameOverState()) {
      startGame(secureGet('gameMode'));
      return;
    }
    // Resume from pause when pressing a d-pad direction
    if (isPausedState()) {
      togglePause();
    }
    injectDirection(dir);
  }, { passive: false });

  // Also handle mouse click for desktop testing
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const dir = btn.dataset.dir;
    if (isGameOverState()) {
      startGame(secureGet('gameMode'));
      return;
    }
    if (isPausedState()) {
      togglePause();
    }
    injectDirection(dir);
  });
});

// ── Audio Unlock (iOS / mobile requirement) ──────────────
let _audioUnlocked = false;
function _unlockAudio() {
  if (_audioUnlocked) return;
  _audioUnlocked = true;
  // Create a silent buffer to unlock AudioContext
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { /* ignore */ }
}

// Also unlock on first body touch
document.body.addEventListener('touchstart', _unlockAudio, { once: true });
