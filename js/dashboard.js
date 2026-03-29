// js/dashboard.js — Mobile Dashboard
// Top bar stats + side menu controls

import { MODES, LS_MODE, LS_BEST_PFX, SPEED_PRESETS, DEFAULT_SPEED, LS_SPEED, LS_POISON, POISON_MAX_HP, LS_SKIN, DEFAULT_SKIN } from './constants.js';
import { toggleMute, isMuted, playClick } from './audio.js';
import { getRankInfo } from './ranks.js';
import { secureGet, secureSet } from './security.js';

// ── DOM refs ──────────────────────────────────────────────
const elScore     = document.getElementById('stat-score');
const elBest      = document.getElementById('stat-best');
const elCombo     = document.getElementById('stat-combo');
const elLength    = document.getElementById('stat-length');
const modeButtons = document.querySelectorAll('.mode-btn');
const btnPause    = document.getElementById('btn-pause');
const pauseIcon   = document.getElementById('pause-icon');
const pauseLabel  = document.getElementById('pause-label');
const btnMute     = document.getElementById('btn-mute');
const muteIcon    = document.getElementById('mute-icon');
const muteLabel   = document.getElementById('mute-label');
const elComboBar  = document.getElementById('combo-bar');
const elNewBest   = document.getElementById('new-best-badge');
const elStatCombo = document.getElementById('stat-combo');
const elRankEmoji = document.getElementById('stat-rank-emoji');
const elRankLabel = document.getElementById('stat-rank-label');
const elRankFill  = document.getElementById('rank-tier-fill');
const speedButtons = document.querySelectorAll('.speed-btn');
const btnPoison    = document.getElementById('btn-poison');
const elHpRow      = document.getElementById('hp-row');
const elHpHearts   = document.getElementById('stat-hp-hearts');
const skinButtons  = document.querySelectorAll('.skin-btn');

let _prevRankTier  = 1;
let _speedPreset   = secureGet(LS_SPEED);
let _poisonEnabled = secureGet(LS_POISON);
let _currentSkin   = secureGet(LS_SKIN);

let _onModeChange  = null;
let _onPauseToggle = null;

export function initDashboard(onModeChange, onPauseToggle) {
  _onModeChange  = onModeChange;
  _onPauseToggle = onPauseToggle;

  const savedMode = secureGet(LS_MODE);
  _activateButton(savedMode);

  // Mode buttons
  modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      playClick();
      const mode = btn.dataset.mode;
      _activateButton(mode);
      secureSet(LS_MODE, mode);
      setPauseState(false);
      if (_onModeChange) _onModeChange(mode);
    });
  });

  // Pause button
  btnPause.addEventListener('click', () => {
    playClick();
    if (_onPauseToggle) _onPauseToggle();
  });

  // Mute button
  btnMute.addEventListener('click', () => {
    toggleMute();
    _syncMuteButton();
  });
  _syncMuteButton();

  // Speed buttons
  _syncSpeedButtons();
  speedButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      playClick();
      _speedPreset = btn.dataset.speed;
      secureSet(LS_SPEED, _speedPreset);
      _syncSpeedButtons();
      if (_onModeChange) _onModeChange(secureGet(LS_MODE));
    });
  });

  // Poison toggle
  _syncPoisonButton();
  btnPoison.addEventListener('click', () => {
    playClick();
    _poisonEnabled = !_poisonEnabled;
    secureSet(LS_POISON, _poisonEnabled);
    _syncPoisonButton();
    if (_onModeChange) _onModeChange(secureGet(LS_MODE));
  });

  // Skin buttons
  _syncSkinButtons();
  skinButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      playClick();
      _currentSkin = btn.dataset.skin;
      secureSet(LS_SKIN, _currentSkin);
      _syncSkinButtons();
      if (_onModeChange) _onModeChange(secureGet(LS_MODE));
    });
  });

  return savedMode;
}

export function setPauseState(paused) {
  if (paused) {
    btnPause.classList.add('is-paused');
    pauseIcon.textContent  = '\u25B6';
    pauseLabel.textContent = 'RESUME';
  } else {
    btnPause.classList.remove('is-paused');
    pauseIcon.textContent  = '\u23F8';
    pauseLabel.textContent = 'PAUSE';
  }
}

function _activateButton(mode) {
  modeButtons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
}

// ── Stats update API ─────────────────────────────────────
export function setScore(score) {
  elScore.textContent = score;
}

export function updateBest(score, mode) {
  const key = LS_BEST_PFX + mode;
  const prev = secureGet(key);
  if (score > prev) secureSet(key, score);
  elBest.textContent = Math.max(score, prev);
}

export function loadBest(mode) {
  elBest.textContent = secureGet(LS_BEST_PFX + mode);
}

export function setCombo(combo) {
  elCombo.textContent = 'x' + combo;
  elCombo.classList.toggle('is-active', combo > 0);
}

export function setLength(length) {
  elLength.textContent = length;
}

export function resetStats(mode) {
  setScore(0);
  setCombo(0);
  setLength(3);
  loadBest(mode);
  setComboBar(0);
  elNewBest.classList.remove('visible');
  _prevRankTier = 1;
  setRank(0, mode);
}

function _syncMuteButton() {
  const muted = isMuted();
  btnMute.classList.toggle('is-muted', muted);
  muteIcon.textContent  = muted ? '\uD83D\uDD07' : '\uD83D\uDD0A';
  muteLabel.textContent = muted ? 'MUTED' : 'SOUND';
}

function _syncSpeedButtons() {
  speedButtons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.speed === _speedPreset);
  });
}

function _syncPoisonButton() {
  btnPoison.classList.toggle('is-on', _poisonEnabled);
  btnPoison.setAttribute('aria-pressed', _poisonEnabled);
  btnPoison.textContent = _poisonEnabled ? 'ON' : 'OFF';
  elHpRow.style.display = _poisonEnabled ? '' : 'none';
}

function _syncSkinButtons() {
  skinButtons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.skin === _currentSkin);
  });
}

export function setComboBar(ratio) {
  elComboBar.style.width = Math.max(0, Math.min(1, ratio)) * 100 + '%';
  elComboBar.classList.toggle('danger', ratio > 0 && ratio < 0.2);
}

export function triggerComboJump() {
  elStatCombo.classList.remove('jump');
  void elStatCombo.offsetWidth;
  elStatCombo.classList.add('jump');
  setTimeout(() => elStatCombo.classList.remove('jump'), 200);
}

export function showNewBest() {
  elNewBest.classList.remove('visible');
  void elNewBest.offsetWidth;
  elNewBest.classList.add('visible');
  setTimeout(() => elNewBest.classList.remove('visible'), 2200);
}

export function getSpeedFps() {
  return (SPEED_PRESETS[_speedPreset] || SPEED_PRESETS[DEFAULT_SPEED]).fps;
}

export function getPoisonEnabled() { return _poisonEnabled; }
export function getSkin() { return _currentSkin; }

export function setHp(hp, maxHp) {
  const hearts = [];
  for (let i = 0; i < maxHp; i++) hearts.push(i < hp ? '\u2665' : '\u2661');
  elHpHearts.textContent = hearts.join(' ');
  elHpHearts.style.color = hp <= 1 ? '#C0392B' : '#2C3E50';
}

export function setRank(score, mode) {
  const info    = getRankInfo(score, mode);
  const rankUp  = info.tier > _prevRankTier;

  if (rankUp) {
    const t = info.tier;
    for (let i = 2; i <= 6; i++) elRankEmoji.classList.remove('rank-up-t' + i);
    void elRankEmoji.offsetWidth;
    elRankEmoji.classList.add('rank-up-t' + t);
    const dur = [0, 0, 320, 480, 660, 900, 1350][t] || 600;
    setTimeout(() => elRankEmoji.classList.remove('rank-up-t' + t), dur);

    if (t >= 5) {
      elRankLabel.classList.remove('rank-label-glow');
      void elRankLabel.offsetWidth;
      elRankLabel.classList.add('rank-label-glow');
      setTimeout(() => elRankLabel.classList.remove('rank-label-glow'), 1800);
    }
  }

  _prevRankTier              = info.tier;
  elRankEmoji.textContent    = info.emoji;
  elRankLabel.textContent    = info.label;
  elRankLabel.style.color    = info.color;
  elRankFill.style.width     = info.progress * 100 + '%';
  elRankFill.style.backgroundColor = info.color;

  return rankUp ? { tier: info.tier, emoji: info.emoji, label: info.label, color: info.color } : null;
}
