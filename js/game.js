// js/game.js — Mobile Game Engine
// Responsive canvas, touch input, all game modes

import {
  CANVAS_W, CANVAS_H, GRID, COLS, ROWS,
  CELL_DRAW, CELL_OFFSET,
  DEFAULT_FPS, MAX_FPS, FRENZY_ACCEL,
  COMBO_TIMEOUT, BASE_SCORE, COMBO_BONUS,
  COLOR_BG, COLOR_PRIMARY, COLOR_ACCENT,
  MOUTH_TRIGGER_DIST,
  TUNNEL_INTERVAL, TUNNEL_WARN_TIME, TUNNEL_MIN_SIZE,
  FRENZY_ANT_COUNT,
  MODES, LS_BEST_PFX,
  POISON_MAX_HP, POISON_ANT_RATIO, POISON_ANT_COLOR, COLOR_POISON_GLOW,
  recalcGrid,
} from './constants.js';

import {
  setScore, setCombo, setLength, updateBest, resetStats, setPauseState,
  setComboBar, triggerComboJump, showNewBest, setRank,
  getSpeedFps, getPoisonEnabled, setHp, getSkin,
} from './dashboard.js';

import {
  playEat, playCombo, playDeath, playMilestone, playRankUp,
  startBgMusic, duckBgMusic,
} from './audio.js';

import { secureGet } from './security.js';

// ── Canvas init ──────────────────────────────────────────
const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

// ── Dynamic sizing ───────────────────────────────────────
function _resizeCanvas() {
  const wrapper = document.getElementById('canvas-wrapper');
  // Account for canvas border (2px each side) and padding (2px each side)
  const availW  = wrapper.clientWidth - 8;
  const availH  = wrapper.clientHeight - 8;

  recalcGrid(availW, availH);

  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  canvas.style.width  = CANVAS_W + 'px';
  canvas.style.height = CANVAS_H + 'px';

  ctx.imageSmoothingEnabled = false;
  _generateNoise();
}

// ── Static noise offscreen canvas ────────────────────────
let _noiseCanvas = document.createElement('canvas');

function _generateNoise() {
  _noiseCanvas.width  = CANVAS_W;
  _noiseCanvas.height = CANVAS_H;
  const nCtx = _noiseCanvas.getContext('2d');
  const imageData = nCtx.createImageData(CANVAS_W, CANVAS_H);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const v = (Math.random() - 0.5) * 12;
    data[i]     = 224 + v;
    data[i + 1] = 224 + v;
    data[i + 2] = 206 + v;
    data[i + 3] = 255;
  }
  nCtx.putImageData(imageData, 0, 0);
}

// ══════════════════════════════════════════════════════════
// Game State
// ══════════════════════════════════════════════════════════
let mode        = MODES.CLASSIC;
let snake       = [];
let direction   = { x: 1, y: 0 };
let inputBuffer = [];
let ants        = [];
let particles   = [];

let score       = 0;
let combo       = 0;
let currentFps  = DEFAULT_FPS;

let isPaused    = false;
let isGameOver  = false;
let eatAnimRemain = 0;

let floatingTexts  = [];
let screenShake    = 0;
let milestoneFlash = 0;
let bodyPulseLife  = 0;
let deathAnimLife  = 0;
let hp             = POISON_MAX_HP;
let currentSkin    = 'block';

const MILESTONES = [50, 100, 200, 500, 1000, 2000, 5000];

let ghostAlpha       = 0;
let ghostTrail       = [];
let ghostPings       = [];
let ghostPingTimerId = null;

let comboTimerStart    = null;
let comboTimerRemain   = COMBO_TIMEOUT;
let comboTimerId       = null;
let comboActive        = false;

let tunnelBounds = { left: 0, top: 0, right: COLS - 1, bottom: ROWS - 1 };
let tunnelTimerStart  = null;
let tunnelTimerRemain = TUNNEL_INTERVAL;
let tunnelTimerId     = null;
let tunnelWarning     = false;
let tunnelWarnFlash   = false;

let rafId  = null;
let tickId = null;

// ══════════════════════════════════════════════════════════
// Public API
// ══════════════════════════════════════════════════════════

export function startGame(newMode) {
  mode = newMode;
  _cleanup();
  _resizeCanvas();
  _initState();
  _bindKeys();
  resetStats(mode);
  setPauseState(false);
  startBgMusic(mode);
  _scheduleTickInterval();
  _scheduleTunnelTimer();
  _scheduleGhostPing();
  rafId = requestAnimationFrame(_renderLoop);
}

export function togglePause() { _togglePause(); }

/** Inject direction from touch/swipe (called by main.js) */
export function injectDirection(dir) {
  if (isPaused || isGameOver) return;
  const dirMap = {
    up    : { x:  0, y: -1 },
    down  : { x:  0, y:  1 },
    left  : { x: -1, y:  0 },
    right : { x:  1, y:  0 },
  };
  const next = dirMap[dir];
  if (!next) return;

  const last = inputBuffer.length ? inputBuffer[inputBuffer.length - 1] : direction;
  if (next.x === -last.x && next.y === -last.y) return;   // block 180° reversal
  if (next.x === last.x  && next.y === last.y)  return;   // skip same direction
  if (inputBuffer.length < 2) inputBuffer.push(next);
}

/** Check if game is over (for main.js restart on tap) */
export function isGameOverState() { return isGameOver; }

/** Check if game is paused (for main.js tap-to-resume and menu logic) */
export function isPausedState() { return isPaused; }

// ── Resize handling ──────────────────────────────────────
let _resizeDebounce = null;
function _handleResize() {
  clearTimeout(_resizeDebounce);
  _resizeDebounce = setTimeout(() => {
    if (!isGameOver) {
      _resizeCanvas();    // _resizeCanvas already calls _generateNoise()
    }
  }, 200);
}
window.addEventListener('resize', _handleResize);
window.addEventListener('orientationchange', _handleResize);

// ══════════════════════════════════════════════════════════
// Init & Cleanup
// ══════════════════════════════════════════════════════════

function _cleanup() {
  clearInterval(tickId);
  cancelAnimationFrame(rafId);
  clearTimeout(comboTimerId);
  clearTimeout(tunnelTimerId);
  clearInterval(ghostPingTimerId);
  document.removeEventListener('keydown', _handleKey);
}

function _initState() {
  const cx = Math.floor(COLS / 2);
  const cy = Math.floor(ROWS / 2);
  snake = [
    { x: cx,     y: cy },
    { x: cx - 1, y: cy },
    { x: cx - 2, y: cy },
  ];
  direction   = { x: 1, y: 0 };
  inputBuffer = [];
  particles   = [];
  score       = 0;
  combo       = 0;
  comboActive = false;
  currentFps  = getSpeedFps();
  isPaused    = false;
  isGameOver  = false;
  ghostAlpha  = 0;
  ghostTrail  = [];
  ghostPings  = [];
  eatAnimRemain  = 0;
  floatingTexts  = [];
  screenShake    = 0;
  milestoneFlash = 0;
  bodyPulseLife  = 0;
  deathAnimLife  = 0;
  hp             = POISON_MAX_HP;
  currentSkin    = getSkin();
  if (getPoisonEnabled()) setHp(POISON_MAX_HP, POISON_MAX_HP);
  tunnelBounds = { left: 0, top: 0, right: COLS - 1, bottom: ROWS - 1 };
  tunnelWarning = false;
  comboTimerRemain  = COMBO_TIMEOUT;
  tunnelTimerRemain = TUNNEL_INTERVAL;

  ants = [];
  const antCount = mode === MODES.FRENZY ? FRENZY_ANT_COUNT : 1;
  for (let i = 0; i < antCount; i++) _spawnAnt();
}

// ══════════════════════════════════════════════════════════
// Input (Keyboard — still works on desktop/tablet)
// ══════════════════════════════════════════════════════════

function _bindKeys() {
  document.addEventListener('keydown', _handleKey);
}

function _handleKey(e) {
  const key = e.key;

  if (isGameOver && (key === 'r' || key === 'R' || key === ' ')) {
    e.preventDefault();
    startGame(mode);
    return;
  }

  if (key === 'Escape' || key === 'p' || key === 'P') {
    _togglePause();
    return;
  }
  if (isPaused || isGameOver) return;

  const dirMap = {
    ArrowUp   : { x:  0, y: -1 },
    ArrowDown : { x:  0, y:  1 },
    ArrowLeft : { x: -1, y:  0 },
    ArrowRight: { x:  1, y:  0 },
  };
  if (!dirMap[key]) return;
  e.preventDefault();

  const last = inputBuffer.length ? inputBuffer[inputBuffer.length - 1] : direction;
  const next = dirMap[key];
  if (next.x === -last.x && next.y === -last.y) return;
  if (inputBuffer.length < 2) inputBuffer.push(next);
}

// ══════════════════════════════════════════════════════════
// Pause
// ══════════════════════════════════════════════════════════

function _togglePause() {
  if (isGameOver) return;
  isPaused = !isPaused;
  setPauseState(isPaused);

  if (isPaused) {
    clearInterval(tickId);
    clearInterval(ghostPingTimerId);
    _freezeComboTimer();
    _freezeTunnelTimer();
    duckBgMusic(true);
  } else {
    _scheduleTickInterval();
    _scheduleGhostPing();
    _resumeComboTimer();
    _resumeTunnelTimer();
    duckBgMusic(false);
  }
}

// ══════════════════════════════════════════════════════════
// Tick
// ══════════════════════════════════════════════════════════

function _scheduleTickInterval() {
  clearInterval(tickId);
  tickId = setInterval(_tick, 1000 / currentFps);
}

function _tick() {
  if (isPaused || isGameOver) return;

  if (inputBuffer.length > 0) direction = inputBuffer.shift();

  const head = snake[0];
  const newHead = { x: head.x + direction.x, y: head.y + direction.y };

  if (_isWallHit(newHead) || _isSelfHit(newHead)) {
    _triggerGameOver();
    return;
  }

  snake.unshift(newHead);

  if (currentSkin === 'ghost') {
    ghostTrail.unshift({ x: newHead.x, y: newHead.y, life: 0.55 });
    if (ghostTrail.length > snake.length + 20) ghostTrail.length = snake.length + 20;
  }

  const eatenIdx = ants.findIndex(a => a.x === newHead.x && a.y === newHead.y);
  if (eatenIdx !== -1) {
    _eat(eatenIdx);
  } else {
    snake.pop();
  }

  setLength(snake.length);
}

// ── Eat ──────────────────────────────────────────────────
function _eat(antIdx) {
  const ant = ants[antIdx];

  if (ant.poison && getPoisonEnabled()) {
    hp = Math.max(0, hp - 1);
    setHp(hp, POISON_MAX_HP);
    _spawnParticles(ant.x * GRID + GRID / 2, ant.y * GRID + GRID / 2);
    ants.splice(antIdx, 1);
    _spawnAnt();
    eatAnimRemain = 200;
    playEat(0, ant.x);
    snake.pop();   // don't grow — poison ant is punitive
    if (hp <= 0) { _triggerGameOver(); return; }
    return;
  }

  _spawnParticles(ant.x * GRID + GRID / 2, ant.y * GRID + GRID / 2);
  ants.splice(antIdx, 1);
  _spawnAnt();

  if (comboActive) combo++;
  comboActive = true;

  const comboPoints = combo > 0 ? COMBO_BONUS * combo : 0;
  const multiplier  = mode === MODES.FRENZY ? 2 : 1;
  const gained      = BASE_SCORE + (comboPoints * multiplier);

  const prevBest = secureGet(LS_BEST_PFX + mode);

  score += gained;
  setScore(score);
  setCombo(combo);
  updateBest(score, mode);
  const _rankUpResult = setRank(score, mode);
  if (_rankUpResult) _handleRankUp(_rankUpResult.tier, _rankUpResult);

  if (score > prevBest) showNewBest();

  const ftText  = combo > 0 ? '+' + gained + '  x' + (combo + 1) : '+' + gained;
  const ftColor = combo > 0 ? COLOR_ACCENT : COLOR_PRIMARY;
  floatingTexts.push({
    x: ant.x * GRID + GRID / 2,
    y: ant.y * GRID,
    text: ftText,
    life: 1.0,
    vy: -0.55,
    color: ftColor,
  });

  playEat(combo, ant.x);

  if (combo >= 1) {
    playCombo(combo);
    triggerComboJump();
  }

  bodyPulseLife = 1.0;

  for (const ms of MILESTONES) {
    if (score >= ms && score - gained < ms) {
      milestoneFlash = 1.0;
      playMilestone();
      break;
    }
  }

  eatAnimRemain = 450;
  _restartComboTimer();

  if (currentSkin === 'ghost') _ghostReveal();

  if (mode === MODES.FRENZY) {
    const newFps = Math.min(currentFps * (1 + FRENZY_ACCEL), MAX_FPS);
    if (newFps !== currentFps) {
      currentFps = newFps;
      _scheduleTickInterval();
    }
  }
}

// ── Rank Up Effects ──────────────────────────────────────
function _handleRankUp(newTier, info) {
  playRankUp(newTier);

  if (newTier >= 3) {
    const fs    = newTier >= 6 ? 18 : newTier >= 5 ? 14 : 11;
    const decay = newTier >= 5 ? 0.006 : 0.009;
    floatingTexts.push({
      x: CANVAS_W / 2, y: CANVAS_H / 2 + fs * 1.5,
      text: info.emoji + '  ' + info.label,
      life: 1.0, decay, vy: -0.22, color: info.color, size: fs,
    });
  }

  if (newTier === 4) milestoneFlash = Math.max(milestoneFlash, 0.30);

  if (newTier === 5) {
    milestoneFlash = Math.max(milestoneFlash, 0.58);
    screenShake    = Math.max(screenShake, 10);
    floatingTexts.push({
      x: CANVAS_W / 2, y: CANVAS_H / 2 - 14,
      text: 'RANK  UP', life: 1.0, decay: 0.008, vy: -0.16, color: info.color, size: 22,
    });
  }

  if (newTier === 6) {
    milestoneFlash = 1.0;
    screenShake    = Math.max(screenShake, 28);
    floatingTexts.push({
      x: CANVAS_W / 2, y: CANVAS_H / 2 - 20,
      text: '\u2605  RANK  UP  \u2605', life: 1.0, decay: 0.005, vy: -0.14, color: '#F9A825', size: 28,
    });
    const pts = [
      [CANVAS_W / 2, CANVAS_H / 2],
      [80, 80], [CANVAS_W - 80, 80],
      [80, CANVAS_H - 80], [CANVAS_W - 80, CANVAS_H - 80],
    ];
    for (const [px, py] of pts) _spawnParticles(px, py);
  }
}

// ══════════════════════════════════════════════════════════
// Combo Timer
// ══════════════════════════════════════════════════════════

function _restartComboTimer() {
  clearTimeout(comboTimerId);
  comboTimerRemain = COMBO_TIMEOUT;
  comboTimerStart  = performance.now();
  comboTimerId = setTimeout(_comboExpire, COMBO_TIMEOUT);
}

function _freezeComboTimer() {
  if (!comboTimerStart || !comboActive) return;
  const elapsed = performance.now() - comboTimerStart;
  comboTimerRemain = Math.max(0, comboTimerRemain - elapsed);
  clearTimeout(comboTimerId);
  comboTimerStart = null;
}

function _resumeComboTimer() {
  if (!comboActive || comboTimerRemain <= 0) return;
  comboTimerStart = performance.now();
  comboTimerId = setTimeout(_comboExpire, comboTimerRemain);
}

function _comboExpire() {
  combo = 0;
  comboActive = false;
  comboTimerStart  = null;
  comboTimerRemain = COMBO_TIMEOUT;
  setCombo(0);
}

// ══════════════════════════════════════════════════════════
// Tunnel Timer
// ══════════════════════════════════════════════════════════

function _scheduleTunnelTimer() {
  if (mode !== MODES.TUNNEL) return;
  _startTunnelCountdown(tunnelTimerRemain);
}

function _startTunnelCountdown(remaining) {
  clearTimeout(tunnelTimerId);
  tunnelTimerStart  = performance.now();
  tunnelTimerRemain = remaining;

  const warnDelay = remaining - TUNNEL_WARN_TIME;
  if (warnDelay > 0) {
    tunnelTimerId = setTimeout(() => {
      tunnelWarning = true;
      tunnelTimerId = setTimeout(_shrinkTunnel, TUNNEL_WARN_TIME);
    }, warnDelay);
  } else {
    tunnelWarning = true;
    tunnelTimerId = setTimeout(_shrinkTunnel, remaining);
  }
}

function _freezeTunnelTimer() {
  if (mode !== MODES.TUNNEL || !tunnelTimerStart) return;
  const elapsed = performance.now() - tunnelTimerStart;
  tunnelTimerRemain = Math.max(0, tunnelTimerRemain - elapsed);
  clearTimeout(tunnelTimerId);
  tunnelTimerStart = null;
}

function _resumeTunnelTimer() {
  if (mode !== MODES.TUNNEL) return;
  _startTunnelCountdown(tunnelTimerRemain);
}

function _shrinkTunnel() {
  if (isGameOver || isPaused) return;

  const w = tunnelBounds.right  - tunnelBounds.left + 1;
  const h = tunnelBounds.bottom - tunnelBounds.top  + 1;
  if (w <= TUNNEL_MIN_SIZE || h <= TUNNEL_MIN_SIZE) {
    tunnelWarning = false;
    return;
  }

  tunnelBounds.left++;
  tunnelBounds.top++;
  tunnelBounds.right--;
  tunnelBounds.bottom--;
  tunnelWarning = false;

  for (const seg of snake) {
    if (_isOutOfBounds(seg)) { _triggerGameOver(); return; }
  }

  ants = ants.filter(a => !_isOutOfBounds(a));
  const needed = 1 - ants.length;
  for (let i = 0; i < needed; i++) _spawnAnt();

  tunnelTimerRemain = TUNNEL_INTERVAL;
  _startTunnelCountdown(TUNNEL_INTERVAL);
}

// ══════════════════════════════════════════════════════════
// Ghost Ping
// ══════════════════════════════════════════════════════════

function _scheduleGhostPing() {
  clearInterval(ghostPingTimerId);
  if (currentSkin !== 'ghost') return;
  _emitGhostPing();
  ghostPingTimerId = setInterval(_emitGhostPing, 2500);
}

function _emitGhostPing() {
  if (isPaused || isGameOver || snake.length === 0) return;
  const h = snake[0];
  ghostPings.push({
    x: h.x * GRID + GRID / 2,
    y: h.y * GRID + GRID / 2,
    r: 4, life: 1.0,
  });
}

// ══════════════════════════════════════════════════════════
// Collision
// ══════════════════════════════════════════════════════════

function _isWallHit({ x, y }) {
  return x < tunnelBounds.left  || x > tunnelBounds.right ||
         y < tunnelBounds.top   || y > tunnelBounds.bottom;
}

function _isSelfHit({ x, y }) {
  const checkLen = snake.length - 1;
  for (let i = 0; i < checkLen; i++) {
    if (snake[i].x === x && snake[i].y === y) return true;
  }
  return false;
}

function _isOutOfBounds({ x, y }) {
  return x < tunnelBounds.left  || x > tunnelBounds.right ||
         y < tunnelBounds.top   || y > tunnelBounds.bottom;
}

// ══════════════════════════════════════════════════════════
// Ant Spawning
// ══════════════════════════════════════════════════════════

function _spawnAnt() {
  const maxTry = 200;
  for (let i = 0; i < maxTry; i++) {
    const x = tunnelBounds.left + Math.floor(Math.random() * (tunnelBounds.right  - tunnelBounds.left + 1));
    const y = tunnelBounds.top  + Math.floor(Math.random() * (tunnelBounds.bottom - tunnelBounds.top  + 1));
    const onSnake = snake.some(s => s.x === x && s.y === y);
    const onAnt   = ants.some(a  => a.x === x && a.y === y);
    if (!onSnake && !onAnt) {
      const isPoison = getPoisonEnabled() && Math.random() < POISON_ANT_RATIO;
      // Random facing: 0=right, 1=down, 2=left, 3=up
      const facing = Math.floor(Math.random() * 4);
      // Random leg phase offset for varied animation
      const legPhase = Math.random() * Math.PI * 2;
      ants.push({ x, y, poison: isPoison, facing, legPhase });
      return;
    }
  }
}

function _ghostReveal() { ghostAlpha = 1; }

// ══════════════════════════════════════════════════════════
// Particles
// ══════════════════════════════════════════════════════════

function _spawnParticles(cx, cy) {
  for (let i = 0; i < 12; i++) {
    const angle = (Math.PI * 2 / 12) * i + (Math.random() - 0.5) * 0.5;
    const speed = 1.5 + Math.random() * 2;
    particles.push({
      x: cx, y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1.0, decay: 0.04 + Math.random() * 0.03,
      size: 2 + Math.random() * 2,
    });
  }
}

function _updateParticles() {
  for (const p of particles) {
    p.x    += p.vx;
    p.y    += p.vy;
    p.life -= p.decay;
  }
  particles = particles.filter(p => p.life > 0);
}

// ══════════════════════════════════════════════════════════
// Game Over
// ══════════════════════════════════════════════════════════

function _triggerGameOver() {
  isGameOver = true;
  clearInterval(tickId);
  clearTimeout(comboTimerId);
  clearTimeout(tunnelTimerId);
  screenShake = 14;
  playDeath();
  deathAnimLife = 1.0;
  if (currentSkin === 'ghost') ghostAlpha = 1;

  // Haptic feedback for mobile
  if (navigator.vibrate) {
    try { navigator.vibrate([50, 30, 80]); } catch (_) {}
  }
}

// ══════════════════════════════════════════════════════════
// Render Loop
// ══════════════════════════════════════════════════════════

let _lastGhostFadeTime = 0;
let _lastEatDelta      = 0;

function _renderLoop(timestamp) {
  rafId = requestAnimationFrame(_renderLoop);

  if (currentSkin === 'ghost' && !isGameOver && ghostAlpha > 0) {
    const delta = (timestamp - _lastGhostFadeTime) / 1000;
    ghostAlpha = Math.max(0, ghostAlpha - delta / 0.5);
  }
  _lastGhostFadeTime = timestamp;

  if (eatAnimRemain > 0) {
    eatAnimRemain = Math.max(0, eatAnimRemain - (timestamp - (_lastEatDelta || timestamp)));
  }
  _lastEatDelta = timestamp;

  if (currentSkin === 'ghost' && !isGameOver) {
    ghostTrail.forEach(t => { t.life = Math.max(0, t.life - 0.007); });
    ghostTrail = ghostTrail.filter(t => t.life > 0);
    ghostPings.forEach(p => { p.r += 0.7; p.life = Math.max(0, p.life - 0.022); });
    ghostPings = ghostPings.filter(p => p.life > 0);
  }

  _updateParticles();

  if (milestoneFlash > 0) milestoneFlash = Math.max(0, milestoneFlash - 0.028);
  if (bodyPulseLife  > 0) bodyPulseLife  = Math.max(0, bodyPulseLife  - 0.014);
  if (screenShake    > 0) screenShake--;
  if (isGameOver && deathAnimLife > 0) deathAnimLife = Math.max(0, deathAnimLife - 0.017);

  for (const ft of floatingTexts) {
    ft.y    += ft.vy;
    ft.life -= (ft.decay || 0.02);
  }
  floatingTexts = floatingTexts.filter(f => f.life > 0);

  if (comboActive && comboTimerStart !== null) {
    const elapsed   = performance.now() - comboTimerStart;
    const remaining = Math.max(0, comboTimerRemain - elapsed);
    setComboBar(remaining / COMBO_TIMEOUT);
  } else if (combo === 0) {
    setComboBar(0);
  }

  _draw(timestamp);
}

// ══════════════════════════════════════════════════════════
// Draw
// ══════════════════════════════════════════════════════════

function _draw(timestamp) {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  if (screenShake > 0) {
    ctx.save();
    ctx.translate((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
  }

  _drawBackground();
  _drawGhostTrail();
  _drawTunnelWalls(timestamp);

  if (currentSkin !== 'ghost') {
    _drawAnts(timestamp);
    _drawSnake();
  } else {
    _drawSnake();
    _drawAnts(timestamp);
  }

  _drawGhostPings();
  _drawParticles();
  _drawComboRing(timestamp);
  _drawDangerBorder(timestamp);
  _drawMilestoneFlash();
  _drawFloatingTexts();

  if (screenShake > 0) ctx.restore();

  if (isPaused)                          _drawOverlay('PAUSED');
  if (isGameOver && deathAnimLife === 0)  _drawOverlay('GAME OVER');
}

function _drawBackground() {
  ctx.drawImage(_noiseCanvas, 0, 0);

  ctx.fillStyle   = COLOR_PRIMARY;
  ctx.globalAlpha = 0.07;
  for (let x = GRID; x < CANVAS_W; x += GRID) {
    for (let y = GRID; y < CANVAS_H; y += GRID) {
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  // Border is now provided by CSS on #gameCanvas
  // Only draw a subtle inner shadow for depth
  if (mode !== MODES.TUNNEL) {
    ctx.globalAlpha = 0.08;
    ctx.strokeStyle = COLOR_PRIMARY;
    ctx.lineWidth   = 1;
    ctx.strokeRect(0.5, 0.5, CANVAS_W - 1, CANVAS_H - 1);
    ctx.lineWidth   = 1;
  }

  ctx.globalAlpha = 1;
}

function _drawTunnelWalls(timestamp) {
  if (mode !== MODES.TUNNEL) return;

  if (tunnelWarning) {
    tunnelWarnFlash = (Math.floor(timestamp / 300) % 2 === 0);
    ctx.fillStyle = tunnelWarnFlash ? COLOR_ACCENT : COLOR_PRIMARY;
  } else {
    ctx.fillStyle = COLOR_PRIMARY;
  }

  const l = tunnelBounds.left;
  const t = tunnelBounds.top;
  const r = tunnelBounds.right;
  const b = tunnelBounds.bottom;

  ctx.fillRect(0, 0, CANVAS_W, t * GRID);
  ctx.fillRect(0, (b + 1) * GRID, CANVAS_W, (ROWS - b - 1) * GRID);
  ctx.fillRect(0, t * GRID, l * GRID, (b - t + 1) * GRID);
  ctx.fillRect((r + 1) * GRID, t * GRID, (COLS - r - 1) * GRID, (b - t + 1) * GRID);
}

function _drawAnts(timestamp) {
  ctx.globalAlpha = 1;
  const pulse = (Math.sin(timestamp / 500) + 1) / 2;
  // Leg wiggle cycle (three pairs alternate)
  const legCycle = timestamp / 180;

  for (const ant of ants) {
    const cx = ant.x * GRID + GRID / 2;
    const cy = ant.y * GRID + GRID / 2;
    const isPoison = ant.poison && getPoisonEnabled();
    const facing   = ant.facing || 0;   // 0=right,1=down,2=left,3=up
    const lp       = ant.legPhase || 0; // per-ant leg offset

    // ── Scale factors (all relative to GRID) ──
    const S = GRID;  // shorthand

    const antColor  = isPoison ? POISON_ANT_COLOR : COLOR_ACCENT;

    // ── Rotate canvas to ant's facing direction ──
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(facing * Math.PI / 2);  // 0°, 90°, 180°, 270°

    ctx.globalAlpha = 1;

    // All coordinates now relative to center (0,0), ant faces RIGHT

    // ── Body segments (3 ellipses: abdomen, thorax, head) ──

    // Abdomen (rear, largest)
    const abdX = -S * 0.16;
    const abdRX = S * 0.18;
    const abdRY = S * 0.14;
    ctx.fillStyle = antColor;
    ctx.beginPath();
    ctx.ellipse(abdX, 0, abdRX, abdRY, 0, 0, Math.PI * 2);
    ctx.fill();

    // Abdomen highlight
    ctx.fillStyle = isPoison ? 'rgba(255,120,120,0.25)' : 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(abdX - S * 0.04, -S * 0.04, abdRX * 0.45, abdRY * 0.35, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Abdomen stripes (subtle segmentation)
    ctx.strokeStyle = isPoison ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.15)';
    ctx.lineWidth   = Math.max(0.5, S * 0.02);
    for (let si = -1; si <= 1; si += 2) {
      const sx = abdX + si * S * 0.06;
      ctx.beginPath();
      ctx.moveTo(sx, -abdRY * 0.65);
      ctx.lineTo(sx, abdRY * 0.65);
      ctx.stroke();
    }

    // Thorax (middle, smaller)
    const thxX = S * 0.06;
    const thxRX = S * 0.10;
    const thxRY = S * 0.09;
    ctx.fillStyle = antColor;
    ctx.beginPath();
    ctx.ellipse(thxX, 0, thxRX, thxRY, 0, 0, Math.PI * 2);
    ctx.fill();

    // Thorax highlight
    ctx.fillStyle = isPoison ? 'rgba(255,120,120,0.2)' : 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    ctx.ellipse(thxX - S * 0.02, -S * 0.025, thxRX * 0.4, thxRY * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head
    const hdX  = S * 0.22;
    const hdRX = S * 0.10;
    const hdRY = S * 0.085;
    ctx.fillStyle = antColor;
    ctx.beginPath();
    ctx.ellipse(hdX, 0, hdRX, hdRY, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head highlight
    ctx.fillStyle = isPoison ? 'rgba(255,150,150,0.22)' : 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.ellipse(hdX - S * 0.015, -S * 0.02, hdRX * 0.4, hdRY * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    // ── Petiole (thin waist connections) ──
    ctx.strokeStyle = antColor;
    ctx.lineWidth   = Math.max(1, S * 0.045);
    ctx.lineCap     = 'round';
    // abdomen→thorax
    ctx.beginPath();
    ctx.moveTo(abdX + abdRX * 0.75, 0);
    ctx.lineTo(thxX - thxRX * 0.75, 0);
    ctx.stroke();
    // thorax→head
    ctx.beginPath();
    ctx.moveTo(thxX + thxRX * 0.75, 0);
    ctx.lineTo(hdX - hdRX * 0.75, 0);
    ctx.stroke();

    // ── Legs (3 pairs, attached to thorax) ──
    ctx.strokeStyle = antColor;
    ctx.lineWidth   = Math.max(0.7, S * 0.03);
    ctx.lineCap     = 'round';
    const legBase   = thxX;
    const legSpread = S * 0.07;  // spacing between leg pairs along body

    for (let pair = 0; pair < 3; pair++) {
      // Alternate pairs wiggle in opposite phases
      const phase  = (pair % 2 === 0) ? 1 : -1;
      const wiggle = Math.sin(legCycle + lp + pair * 1.2) * phase;
      const swing  = S * 0.04 * wiggle;
      const baseX  = legBase + (pair - 1) * legSpread;

      for (const side of [-1, 1]) {
        const shoulderY = side * thxRY * 0.55;
        // Joint (knee)
        const kneeX = baseX + (pair - 1) * S * 0.04 + swing * 0.5;
        const kneeY = side * (thxRY + S * 0.10);
        // Foot (tip)
        const footX = kneeX + (pair - 1) * S * 0.06 + swing;
        const footY = side * (thxRY + S * 0.22);

        ctx.beginPath();
        ctx.moveTo(baseX, shoulderY);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();

        // Tiny foot dot
        ctx.fillStyle = antColor;
        ctx.beginPath();
        ctx.arc(footX, footY, Math.max(0.5, S * 0.018), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ── Antennae (2, attached to head) ──
    const antennaSwing = Math.sin(legCycle * 0.6 + lp) * S * 0.04;
    ctx.strokeStyle = antColor;
    ctx.lineWidth   = Math.max(0.5, S * 0.025);
    ctx.lineCap     = 'round';

    for (const side of [-1, 1]) {
      const aBaseX = hdX + hdRX * 0.55;
      const aBaseY = side * hdRY * 0.35;
      const aMidX  = aBaseX + S * 0.10;
      const aMidY  = side * S * 0.12 + antennaSwing * side;
      const aTipX  = aMidX + S * 0.06;
      const aTipY  = side * S * 0.18 + antennaSwing * side * 1.3;

      ctx.beginPath();
      ctx.moveTo(aBaseX, aBaseY);
      ctx.quadraticCurveTo(aMidX, aMidY, aTipX, aTipY);
      ctx.stroke();

      // Antenna tip bulb
      ctx.fillStyle = antColor;
      ctx.beginPath();
      ctx.arc(aTipX, aTipY, Math.max(0.6, S * 0.022), 0, Math.PI * 2);
      ctx.fill();
    }

    // ── Mandibles ──
    ctx.strokeStyle = isPoison ? '#ff6666' : antColor;
    ctx.lineWidth   = Math.max(0.6, S * 0.028);
    for (const side of [-1, 1]) {
      const mBaseX = hdX + hdRX * 0.8;
      const mBaseY = side * hdRY * 0.4;
      const mTipX  = mBaseX + S * 0.08;
      const mTipY  = side * S * 0.02;

      ctx.beginPath();
      ctx.moveTo(mBaseX, mBaseY);
      ctx.quadraticCurveTo(mBaseX + S * 0.06, mBaseY + side * S * 0.02, mTipX, mTipY);
      ctx.stroke();
    }

    // ── Eyes ──
    const eyeR = Math.max(0.8, S * 0.035);
    for (const side of [-1, 1]) {
      const ex = hdX + hdRX * 0.25;
      const ey = side * hdRY * 0.50;

      // Eye white
      ctx.fillStyle = isPoison ? '#ff9999' : '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();

      // Pupil
      ctx.fillStyle = isPoison ? '#660000' : '#000000';
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(ex + eyeR * 0.25, ey, eyeR * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // ── Poison: skull marking on abdomen ──
    if (isPoison) {
      ctx.globalAlpha = 0.55 + pulse * 0.35;
      ctx.fillStyle = '#ffffff';
      // Skull circle
      ctx.beginPath();
      ctx.arc(abdX, -S * 0.01, S * 0.06, 0, Math.PI * 2);
      ctx.fill();
      // Skull "eye" holes
      ctx.fillStyle = POISON_ANT_COLOR;
      const skEyeR = Math.max(0.5, S * 0.018);
      ctx.beginPath();
      ctx.arc(abdX - S * 0.025, -S * 0.025, skEyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(abdX + S * 0.025, -S * 0.025, skEyeR, 0, Math.PI * 2);
      ctx.fill();
      // Crossbones
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth   = Math.max(0.5, S * 0.02);
      ctx.beginPath();
      ctx.moveTo(abdX - S * 0.06, S * 0.04);
      ctx.lineTo(abdX + S * 0.06, S * 0.09);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(abdX + S * 0.06, S * 0.04);
      ctx.lineTo(abdX - S * 0.06, S * 0.09);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // ── Ghost mode: spectral outline ──
    if (currentSkin === 'ghost') {
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth   = Math.max(0.8, S * 0.035);
      // Outline all 3 body segments
      ctx.beginPath(); ctx.ellipse(abdX, 0, abdRX + 1, abdRY + 1, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(thxX, 0, thxRX + 1, thxRY + 1, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(hdX,  0, hdRX + 1,  hdRY + 1,  0, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.lineWidth   = 1;
    ctx.lineCap     = 'butt';
  }
  ctx.globalAlpha = 1;
}

function _drawSnake() {
  const len = snake.length;

  // ── Ghost skin: special translucent body ──
  if (currentSkin === 'ghost') {
    const bodyAlpha = isGameOver ? 1 : ghostAlpha;
    if (bodyAlpha > 0) {
      for (let i = 1; i < len; i++) {
        const seg  = snake[i];
        const prev = snake[i - 1];
        const next = i < len - 1 ? snake[i + 1] : null;
        const scx  = seg.x * GRID + GRID / 2;
        const scy  = seg.y * GRID + GRID / 2;
        const t    = (i - 1) / Math.max(len - 2, 1);

        // Fade towards tail
        const segAlpha = bodyAlpha * (1 - t * 0.55);

        // Connected rounded body
        const r = CELL_DRAW / 2 - 0.5;
        ctx.globalAlpha = segAlpha * 0.25;
        ctx.fillStyle   = COLOR_PRIMARY;
        ctx.beginPath();
        ctx.arc(scx, scy, r + 1.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = segAlpha * 0.7;
        ctx.fillStyle   = COLOR_PRIMARY;
        ctx.beginPath();
        ctx.arc(scx, scy, r, 0, Math.PI * 2);
        ctx.fill();

        // Inner ethereal glow
        ctx.globalAlpha = segAlpha * 0.15;
        ctx.fillStyle   = '#ffffff';
        ctx.beginPath();
        ctx.arc(scx - r * 0.2, scy - r * 0.2, r * 0.5, 0, Math.PI * 2);
        ctx.fill();

        // Connection bridge to prev segment
        if (i > 0) {
          const pcx = prev.x * GRID + GRID / 2;
          const pcy = prev.y * GRID + GRID / 2;
          ctx.globalAlpha = segAlpha * 0.5;
          ctx.strokeStyle = COLOR_PRIMARY;
          ctx.lineWidth   = CELL_DRAW * 0.7;
          ctx.lineCap     = 'round';
          ctx.beginPath();
          ctx.moveTo(pcx, pcy);
          ctx.lineTo(scx, scy);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth   = 1;
    ctx.lineCap     = 'butt';
    _drawDeathHead();
    ctx.globalAlpha = 1;
    return;
  }

  // ── All other skins: connected body with details ──

  // Pass 1: Draw connection bridges between segments (underneath)
  if (len > 1) {
    for (let i = 1; i < len; i++) {
      const seg  = snake[i];
      const prev = snake[i - 1];
      const scx = seg.x * GRID + GRID / 2;
      const scy = seg.y * GRID + GRID / 2;
      const pcx = prev.x * GRID + GRID / 2;
      const pcy = prev.y * GRID + GRID / 2;
      const t   = (i - 1) / Math.max(len - 2, 1);

      ctx.lineCap   = 'round';
      ctx.lineWidth = CELL_DRAW * 0.78;

      switch (currentSkin) {
        case 'neon':
          ctx.strokeStyle = '#1A2744';
          break;
        case 'lava': {
          const r = Math.round(255 - t * 175);
          const g = Math.round(70  - t * 60);
          ctx.strokeStyle = 'rgb(' + r + ',' + g + ',0)';
          break;
        }
        case 'ice':
          ctx.strokeStyle = '#93C5E8';
          ctx.globalAlpha = 0.9;
          break;
        case 'stripe':
          ctx.strokeStyle = (i % 2 === 0) ? COLOR_PRIMARY : '#5C7A99';
          break;
        case 'retro':
          ctx.strokeStyle = COLOR_PRIMARY;
          break;
        default: // block
          ctx.strokeStyle = COLOR_PRIMARY;
          break;
      }
      ctx.beginPath();
      ctx.moveTo(pcx, pcy);
      ctx.lineTo(scx, scy);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // Pass 2: Draw each body segment with full detail
  for (let i = 1; i < len; i++) {
    _drawSnakeSeg(snake[i], i, len, i > 0 ? snake[i - 1] : null, i < len - 1 ? snake[i + 1] : null);
  }
  ctx.globalAlpha = 1;

  // Pass 3: Body pulse effect (eating feedback)
  if (bodyPulseLife > 0) {
    for (let i = 1; i < len; i++) {
      const seg  = snake[i];
      const wave = Math.max(0, bodyPulseLife - (i / len) * 0.7);
      if (wave <= 0) continue;
      const scx = seg.x * GRID + GRID / 2;
      const scy = seg.y * GRID + GRID / 2;
      const r   = CELL_DRAW / 2;
      ctx.globalAlpha = wave * 0.45;
      ctx.fillStyle   = '#ffffff';
      ctx.beginPath();
      ctx.arc(scx, scy, r + 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 1;
  _drawDeathHead();
  ctx.globalAlpha = 1;
}

function _drawSnakeSeg(seg, idx, totalLen, prevSeg, nextSeg) {
  const scx = seg.x * GRID + GRID / 2;
  const scy = seg.y * GRID + GRID / 2;
  const ax  = seg.x * GRID + CELL_OFFSET;
  const ay  = seg.y * GRID + CELL_OFFSET;
  const S   = GRID;
  const r   = CELL_DRAW / 2;
  const t   = (idx - 1) / Math.max(totalLen - 2, 1);  // 0=near head, 1=tail tip
  const isTail = (idx === totalLen - 1);

  // Taper: segments get slightly smaller towards the tail
  const taper    = 1 - t * 0.18;
  const segR     = r * taper;
  const segDrawW = CELL_DRAW * taper;

  switch (currentSkin) {

    // ═══════════════════════════════════════════════
    // BLOCK (Default) — Rounded rect with scale pattern
    // ═══════════════════════════════════════════════
    default: {
      // Base rounded rect
      const bx = scx - segDrawW / 2;
      const by = scy - segDrawW / 2;
      const cr = Math.max(2, S * 0.12);
      ctx.globalAlpha = 1;
      ctx.fillStyle   = COLOR_PRIMARY;
      _roundRect(bx, by, segDrawW, segDrawW, cr);
      ctx.fill();

      // Scale pattern: subtle checker
      ctx.globalAlpha = 0.08;
      ctx.fillStyle   = '#000000';
      const half = segDrawW / 2;
      if (idx % 2 === 0) {
        ctx.fillRect(bx, by, half, half);
        ctx.fillRect(bx + half, by + half, half, half);
      } else {
        ctx.fillRect(bx + half, by, half, half);
        ctx.fillRect(bx, by + half, half, half);
      }

      // Top-left highlight
      ctx.globalAlpha = 0.18;
      ctx.fillStyle   = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(scx - segR * 0.3, scy - segR * 0.3, segR * 0.4, segR * 0.3, -0.4, 0, Math.PI * 2);
      ctx.fill();

      // Bottom-right shadow
      ctx.globalAlpha = 0.08;
      ctx.fillStyle   = '#000000';
      ctx.beginPath();
      ctx.ellipse(scx + segR * 0.3, scy + segR * 0.3, segR * 0.35, segR * 0.25, -0.4, 0, Math.PI * 2);
      ctx.fill();

      // Belly line (on every 3rd segment)
      if (idx % 3 === 0) {
        ctx.globalAlpha = 0.06;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth   = Math.max(0.5, S * 0.03);
        ctx.beginPath();
        ctx.moveTo(scx - segR * 0.45, scy);
        ctx.lineTo(scx + segR * 0.45, scy);
        ctx.stroke();
      }

      // Tail tip: pointed
      if (isTail) {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle   = COLOR_PRIMARY;
        const dir = prevSeg ? { x: seg.x - prevSeg.x, y: seg.y - prevSeg.y } : direction;
        const tipX = scx + dir.x * segR * 0.7;
        const tipY = scy + dir.y * segR * 0.7;
        ctx.beginPath();
        ctx.arc(tipX, tipY, segR * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    // ═══════════════════════════════════════════════
    // NEON — Dark body with glowing cyan outline + pulse
    // ═══════════════════════════════════════════════
    case 'neon': {
      const bx = scx - segDrawW / 2;
      const by = scy - segDrawW / 2;
      const cr = Math.max(2, S * 0.15);

      // Outer glow
      ctx.globalAlpha = 0.15 + bodyPulseLife * 0.15;
      ctx.fillStyle   = '#00EEFF';
      _roundRect(bx - 2, by - 2, segDrawW + 4, segDrawW + 4, cr + 1);
      ctx.fill();

      // Dark base
      ctx.globalAlpha = 1;
      ctx.fillStyle   = '#0D1B2A';
      _roundRect(bx, by, segDrawW, segDrawW, cr);
      ctx.fill();

      // Inner gradient: darker center → slightly brighter edge
      ctx.globalAlpha = 0.12;
      ctx.fillStyle   = '#00EEFF';
      ctx.beginPath();
      ctx.arc(scx, scy, segR * 0.6, 0, Math.PI * 2);
      ctx.fill();

      // Bright cyan border
      ctx.globalAlpha = 0.8 + bodyPulseLife * 0.2;
      ctx.strokeStyle = '#00EEFF';
      ctx.lineWidth   = Math.max(1, S * 0.06);
      _roundRect(bx + 0.5, by + 0.5, segDrawW - 1, segDrawW - 1, cr);
      ctx.stroke();

      // Circuit line pattern (horizontal or vertical alternating)
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = '#00EEFF';
      ctx.lineWidth   = Math.max(0.3, S * 0.02);
      if (idx % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(bx + segDrawW * 0.2, scy);
        ctx.lineTo(bx + segDrawW * 0.8, scy);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(scx, by + segDrawW * 0.2);
        ctx.lineTo(scx, by + segDrawW * 0.8);
        ctx.stroke();
      }

      // Corner dots (like circuit board nodes)
      ctx.fillStyle = '#00EEFF';
      ctx.globalAlpha = 0.5;
      const dotR = Math.max(0.5, S * 0.03);
      const dotOff = segDrawW * 0.22;
      ctx.beginPath(); ctx.arc(scx - dotOff, scy - dotOff, dotR, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(scx + dotOff, scy + dotOff, dotR, 0, Math.PI * 2); ctx.fill();
      break;
    }

    // ═══════════════════════════════════════════════
    // RETRO — Round segments with Pac-Man style shading
    // ═══════════════════════════════════════════════
    case 'retro': {
      // Base circle
      ctx.globalAlpha = 1;
      ctx.fillStyle   = COLOR_PRIMARY;
      ctx.beginPath();
      ctx.arc(scx, scy, segR, 0, Math.PI * 2);
      ctx.fill();

      // Retro 3D highlight (top-left)
      ctx.globalAlpha = 0.25;
      ctx.fillStyle   = '#ffffff';
      ctx.beginPath();
      ctx.arc(scx - segR * 0.25, scy - segR * 0.25, segR * 0.55, 0, Math.PI * 2);
      ctx.fill();

      // Bottom-right dark
      ctx.globalAlpha = 0.12;
      ctx.fillStyle   = '#000000';
      ctx.beginPath();
      ctx.arc(scx + segR * 0.2, scy + segR * 0.2, segR * 0.5, 0, Math.PI * 2);
      ctx.fill();

      // Outline
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = COLOR_PRIMARY;
      ctx.lineWidth   = Math.max(0.5, S * 0.04);
      ctx.beginPath();
      ctx.arc(scx, scy, segR + 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // Pixel-style cross on every 4th segment
      if (idx % 4 === 0) {
        ctx.globalAlpha = 0.1;
        ctx.fillStyle   = '#ffffff';
        const pxS = Math.max(1, Math.floor(S * 0.08));
        ctx.fillRect(scx - pxS / 2, scy - segR * 0.4, pxS, segR * 0.8);
        ctx.fillRect(scx - segR * 0.4, scy - pxS / 2, segR * 0.8, pxS);
      }
      break;
    }

    // ═══════════════════════════════════════════════
    // STRIPE — Alternating bands with metallic sheen
    // ═══════════════════════════════════════════════
    case 'stripe': {
      const isLight = (idx % 2 === 0);
      const baseColor = isLight ? COLOR_PRIMARY : '#5C7A99';
      const bx = scx - segDrawW / 2;
      const by = scy - segDrawW / 2;
      const cr = Math.max(1.5, S * 0.08);

      // Base
      ctx.globalAlpha = 1;
      ctx.fillStyle   = baseColor;
      _roundRect(bx, by, segDrawW, segDrawW, cr);
      ctx.fill();

      // Metallic highlight band (diagonal)
      ctx.globalAlpha = isLight ? 0.15 : 0.10;
      ctx.fillStyle   = '#ffffff';
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, segDrawW, segDrawW);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(bx - segDrawW * 0.2, by + segDrawW * 0.3);
      ctx.lineTo(bx + segDrawW * 0.3, by - segDrawW * 0.2);
      ctx.lineTo(bx + segDrawW * 0.6, by + segDrawW * 0.3);
      ctx.lineTo(bx + segDrawW * 0.1, by + segDrawW * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Edge highlight top
      ctx.globalAlpha = 0.12;
      ctx.fillStyle   = '#ffffff';
      ctx.fillRect(bx + segDrawW * 0.15, by + 1, segDrawW * 0.7, Math.max(1, S * 0.04));

      // Edge shadow bottom
      ctx.globalAlpha = 0.08;
      ctx.fillStyle   = '#000000';
      ctx.fillRect(bx + segDrawW * 0.15, by + segDrawW - 2, segDrawW * 0.7, Math.max(1, S * 0.04));

      // Border transition mark between stripes
      if (!isLight) {
        ctx.globalAlpha = 0.15;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth   = Math.max(0.3, S * 0.015);
        ctx.strokeRect(bx + 1, by + 1, segDrawW - 2, segDrawW - 2);
      }
      break;
    }

    // ═══════════════════════════════════════════════
    // LAVA — Hot gradient with ember particles & cracks
    // ═══════════════════════════════════════════════
    case 'lava': {
      const rr = Math.round(255 - t * 175);
      const gg = Math.round(70  - t * 60);
      const baseColor = 'rgb(' + rr + ',' + gg + ',0)';
      const bx = scx - segDrawW / 2;
      const by = scy - segDrawW / 2;
      const cr = Math.max(2, S * 0.10);

      // Outer heat glow (stronger near head)
      const glowA = (1 - t) * 0.18;
      if (glowA > 0.02) {
        ctx.globalAlpha = glowA;
        ctx.fillStyle   = 'rgb(' + Math.min(255, rr + 40) + ',' + Math.min(120, gg + 50) + ',20)';
        _roundRect(bx - 2, by - 2, segDrawW + 4, segDrawW + 4, cr + 1);
        ctx.fill();
      }

      // Base lava body
      ctx.globalAlpha = 1;
      ctx.fillStyle   = baseColor;
      _roundRect(bx, by, segDrawW, segDrawW, cr);
      ctx.fill();

      // Hot core (brighter center near head segments)
      if (t < 0.5) {
        ctx.globalAlpha = (0.5 - t) * 0.35;
        ctx.fillStyle   = '#FFDD44';
        ctx.beginPath();
        ctx.arc(scx, scy, segR * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }

      // Cracks pattern
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = '#FFAA00';
      ctx.lineWidth   = Math.max(0.3, S * 0.02);
      const crackSeed = idx * 137;
      const cx1 = bx + segDrawW * (0.2 + ((crackSeed % 7) / 10) * 0.3);
      const cy1 = by + segDrawW * 0.15;
      const cx2 = bx + segDrawW * (0.4 + ((crackSeed % 5) / 8) * 0.3);
      const cy2 = by + segDrawW * 0.85;
      ctx.beginPath();
      ctx.moveTo(cx1, cy1);
      ctx.lineTo(cx1 + segDrawW * 0.15, scy);
      ctx.lineTo(cx2, cy2);
      ctx.stroke();

      // Dark edge
      ctx.globalAlpha = 0.12;
      ctx.strokeStyle = '#330000';
      ctx.lineWidth   = Math.max(0.5, S * 0.03);
      _roundRect(bx + 0.5, by + 0.5, segDrawW - 1, segDrawW - 1, cr);
      ctx.stroke();

      // Ember sparkle (pseudo-random per segment)
      if ((idx * 31) % 5 === 0) {
        ctx.globalAlpha = 0.6;
        ctx.fillStyle   = '#FFFF88';
        const spkR = Math.max(0.5, S * 0.025);
        const spkX = scx + ((crackSeed % 11) - 5) * S * 0.04;
        const spkY = scy + ((crackSeed % 9) - 4) * S * 0.04;
        ctx.beginPath();
        ctx.arc(spkX, spkY, spkR, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    // ═══════════════════════════════════════════════
    // ICE — Frosted crystal with facets & sparkle
    // ═══════════════════════════════════════════════
    case 'ice': {
      const bx = scx - segDrawW / 2;
      const by = scy - segDrawW / 2;
      const cr = Math.max(2, S * 0.10);

      // Outer frost haze
      ctx.globalAlpha = 0.08;
      ctx.fillStyle   = '#B8E0F7';
      _roundRect(bx - 1.5, by - 1.5, segDrawW + 3, segDrawW + 3, cr + 1);
      ctx.fill();

      // Base ice body
      ctx.globalAlpha = 0.92;
      ctx.fillStyle   = '#93C5E8';
      _roundRect(bx, by, segDrawW, segDrawW, cr);
      ctx.fill();

      // Crystal facet: lighter triangle top-left
      ctx.globalAlpha = 0.22;
      ctx.fillStyle   = '#D4EFFF';
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, segDrawW, segDrawW);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + segDrawW, by);
      ctx.lineTo(bx, by + segDrawW);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Highlight streak top-left
      ctx.globalAlpha = 0.45;
      ctx.fillStyle   = '#ffffff';
      const hl = Math.max(2, S * 0.22);
      const hw = Math.max(1, S * 0.07);
      ctx.fillRect(bx + hw * 1.5, by + hw * 1.5, hl, hw);
      ctx.fillRect(bx + hw * 1.5, by + hw * 1.5, hw, hl);

      // Subtle frost cracks
      ctx.globalAlpha = 0.12;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth   = Math.max(0.3, S * 0.015);
      ctx.beginPath();
      ctx.moveTo(scx - segR * 0.3, scy + segR * 0.1);
      ctx.lineTo(scx + segR * 0.4, scy - segR * 0.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(scx + segR * 0.1, scy + segR * 0.3);
      ctx.lineTo(scx + segR * 0.35, scy - segR * 0.1);
      ctx.stroke();

      // Border
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = '#5A9EC0';
      ctx.lineWidth   = Math.max(0.5, S * 0.03);
      _roundRect(bx + 0.5, by + 0.5, segDrawW - 1, segDrawW - 1, cr);
      ctx.stroke();

      // Sparkle on some segments
      if ((idx * 23) % 4 === 0) {
        ctx.globalAlpha = 0.7;
        ctx.fillStyle   = '#ffffff';
        const spR = Math.max(0.6, S * 0.03);
        ctx.beginPath();
        ctx.arc(scx + segR * 0.15, scy - segR * 0.2, spR, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth   = 1;
}

// ── Helper: draw rounded rect path ──
function _roundRect(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function _drawDeathHead() {
  if (!isGameOver || deathAnimLife <= 0) {
    _drawHead();
    return;
  }

  const head = snake[0];
  if (!head) return;
  const cx = head.x * GRID + GRID / 2;
  const cy = head.y * GRID + GRID / 2;

  const t = 1 - deathAnimLife;
  let scale;
  if (t < 0.40) {
    scale = 1 + (t / 0.40) * 1.6;
  } else {
    scale = Math.max(0, 2.6 * (1 - (t - 0.40) / 0.60));
  }

  const wobble = deathAnimLife * 15;
  const ox = (Math.random() - 0.5) * wobble;
  const oy = (Math.random() - 0.5) * wobble;

  const redT    = Math.min(1, t / 0.35);
  const fadeOut = t > 0.60 ? Math.max(0, 1 - (t - 0.60) / 0.40) : 1;
  const rC = Math.round(44  + redT * (161 - 44));
  const gC = Math.round(62  - redT * 62);
  const bC = Math.round(80  - redT * 80);

  ctx.save();
  ctx.globalAlpha = fadeOut;
  ctx.translate(cx + ox, cy + oy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);

  const origFill = ctx.fillStyle;
  const deathColor = 'rgb(' + rC + ',' + gC + ',' + bC + ')';
  _drawHead(deathColor);
  ctx.fillStyle = origFill;

  ctx.restore();
  ctx.globalAlpha = 1;
}

function _drawGhostTrail() {
  if (currentSkin !== 'ghost' || isGameOver) return;
  ctx.fillStyle = COLOR_PRIMARY;
  for (const tr of ghostTrail) {
    const tcx = tr.x * GRID + GRID / 2;
    const tcy = tr.y * GRID + GRID / 2;
    const shrink = Math.max(2, Math.round(GRID * 0.15));
    const ts = Math.max(2, CELL_DRAW - shrink * 2) / 2;

    // Outer fading ring
    ctx.globalAlpha = tr.life * 0.12;
    ctx.beginPath();
    ctx.arc(tcx, tcy, ts + 2, 0, Math.PI * 2);
    ctx.fill();

    // Inner solid dot
    ctx.globalAlpha = tr.life * 0.3;
    ctx.beginPath();
    ctx.arc(tcx, tcy, ts * (0.4 + tr.life * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function _drawGhostPings() {
  if (currentSkin !== 'ghost' || isGameOver) return;
  ctx.strokeStyle = COLOR_PRIMARY;
  for (const p of ghostPings) {
    ctx.globalAlpha = p.life * 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
}

function _drawHead(headColor) {
  const head = snake[0];
  const hx   = head.x * GRID + CELL_OFFSET;
  const hy   = head.y * GRID + CELL_OFFSET;
  const cx   = head.x * GRID + GRID / 2;
  const cy   = head.y * GRID + GRID / 2;
  const dx   = direction.x;
  const dy   = direction.y;
  const S    = GRID;
  const half = CELL_DRAW / 2;
  const perpX = -dy;
  const perpY =  dx;

  const isEating = eatAnimRemain > 0;

  // ── Determine head base color based on skin ──
  let baseColor = headColor || COLOR_PRIMARY;
  let headAccent = '#ffffff';
  let eyeWhite = COLOR_BG;
  let pupilColor = COLOR_PRIMARY;
  let tongueColor = isEating ? '#ff2244' : COLOR_ACCENT;
  let outlineColor = null;

  if (!headColor) {
    switch (currentSkin) {
      case 'neon':
        baseColor = '#0D1B2A';
        headAccent = '#00EEFF';
        eyeWhite = '#001122';
        pupilColor = '#00EEFF';
        tongueColor = isEating ? '#FF44FF' : '#00EEFF';
        outlineColor = '#00EEFF';
        break;
      case 'lava':
        baseColor = '#E83A00';
        headAccent = '#FFDD44';
        eyeWhite = '#1a0000';
        pupilColor = '#FFAA00';
        tongueColor = isEating ? '#FFFF44' : '#FF6600';
        break;
      case 'ice':
        baseColor = '#7AB8D9';
        headAccent = '#D4EFFF';
        eyeWhite = '#E8F4FF';
        pupilColor = '#2A6090';
        tongueColor = isEating ? '#FF5577' : '#5A9EC0';
        break;
      case 'stripe':
        baseColor = COLOR_PRIMARY;
        break;
      case 'retro':
        baseColor = COLOR_PRIMARY;
        break;
      case 'ghost':
        baseColor = COLOR_PRIMARY;
        headAccent = 'rgba(255,255,255,0.3)';
        break;
    }
  }

  // ── Head base shape: rounded rect ──
  const cr = Math.max(2, S * 0.15);
  ctx.globalAlpha = 1;
  ctx.fillStyle   = baseColor;
  _roundRect(hx, hy, CELL_DRAW, CELL_DRAW, cr);
  ctx.fill();

  // ── Snout bulge (slightly larger in facing direction) ──
  const snoutX = cx + dx * half * 0.35;
  const snoutY = cy + dy * half * 0.35;
  ctx.globalAlpha = 0.35;
  ctx.fillStyle   = baseColor;
  ctx.beginPath();
  ctx.ellipse(snoutX, snoutY,
    half * (Math.abs(dx) > 0 ? 0.55 : 0.45),
    half * (Math.abs(dy) > 0 ? 0.55 : 0.45),
    0, 0, Math.PI * 2);
  ctx.fill();

  // ── Highlight (top-facing light source) ──
  ctx.globalAlpha = 0.22;
  ctx.fillStyle   = headAccent;
  ctx.beginPath();
  ctx.ellipse(cx - perpX * half * 0.15 - dx * half * 0.1,
              cy - perpY * half * 0.15 - dy * half * 0.1,
              half * 0.45, half * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // ── Neon: glowing outline ──
  if (outlineColor) {
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth   = Math.max(1, S * 0.06);
    _roundRect(hx + 0.5, hy + 0.5, CELL_DRAW - 1, CELL_DRAW - 1, cr);
    ctx.stroke();
  }

  // ── Lava: hot core glow ──
  if (!headColor && currentSkin === 'lava') {
    ctx.globalAlpha = 0.25;
    ctx.fillStyle   = '#FFDD44';
    ctx.beginPath();
    ctx.arc(cx, cy, half * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── Ice: crystal facet ──
  if (!headColor && currentSkin === 'ice') {
    ctx.globalAlpha = 0.25;
    ctx.fillStyle   = '#D4EFFF';
    ctx.save();
    ctx.beginPath();
    ctx.rect(hx, hy, CELL_DRAW, CELL_DRAW);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + CELL_DRAW, hy);
    ctx.lineTo(hx, hy + CELL_DRAW);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ── Scale marks on block/default skin ──
  if (!headColor && (currentSkin === 'block' || !currentSkin)) {
    ctx.globalAlpha = 0.06;
    ctx.fillStyle   = '#000000';
    const hh = CELL_DRAW / 2;
    ctx.fillRect(hx, hy, hh, hh);
    ctx.fillRect(hx + hh, hy + hh, hh, hh);
  }

  // ══════════════════════════════════════════════════
  // Tongue (forked)
  // ══════════════════════════════════════════════════
  const tongueLen  = isEating ? Math.min(14, S * 0.65) : Math.min(4, S * 0.22);
  const forkSpread = isEating ? Math.min(4, S * 0.22) : Math.max(1, S * 0.06);
  const tongueW    = isEating ? Math.max(1.5, S * 0.06) : Math.max(0.8, S * 0.035);

  const tBaseX = cx + dx * (half + 1);
  const tBaseY = cy + dy * (half + 1);
  const tMidX  = tBaseX + dx * tongueLen * 0.5;
  const tMidY  = tBaseY + dy * tongueLen * 0.5;

  ctx.globalAlpha = 1;
  ctx.strokeStyle = tongueColor;
  ctx.lineWidth   = tongueW;
  ctx.lineCap     = 'round';

  // Tongue stem
  ctx.beginPath();
  ctx.moveTo(tBaseX, tBaseY);
  ctx.lineTo(tMidX, tMidY);
  ctx.stroke();

  // Fork prongs
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(tMidX, tMidY);
    ctx.lineTo(tMidX + dx * tongueLen * 0.5 + perpX * forkSpread * side,
               tMidY + dy * tongueLen * 0.5 + perpY * forkSpread * side);
    ctx.stroke();
  }

  ctx.lineCap   = 'butt';
  ctx.lineWidth = 1;

  // ══════════════════════════════════════════════════
  // Eyes (detailed: white, iris, pupil, highlight)
  // ══════════════════════════════════════════════════
  const eyeFwd   = Math.max(2, S * 0.14);
  const eyeSide  = Math.max(3, S * 0.24);
  const eyeR     = Math.max(2, S * 0.135);
  const actualEyeR = isEating ? eyeR * 1.2 : eyeR;

  for (const side of [-1, 1]) {
    const ex = cx + dx * eyeFwd + perpX * eyeSide * side;
    const ey = cy + dy * eyeFwd + perpY * eyeSide * side;

    // Eye white / base
    ctx.globalAlpha = 1;
    ctx.fillStyle   = eyeWhite;
    ctx.beginPath();
    ctx.arc(ex, ey, actualEyeR, 0, Math.PI * 2);
    ctx.fill();

    // Eye outline
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = baseColor === '#0D1B2A' ? '#00EEFF' : COLOR_PRIMARY;
    ctx.lineWidth   = Math.max(0.4, S * 0.025);
    ctx.beginPath();
    ctx.arc(ex, ey, actualEyeR, 0, Math.PI * 2);
    ctx.stroke();

    // Iris (slightly larger than pupil, colored ring)
    const irisR = isEating ? Math.max(1.5, S * 0.095) : Math.max(1.2, S * 0.08);
    const irisX = ex + dx * actualEyeR * 0.15;
    const irisY = ey + dy * actualEyeR * 0.15;
    ctx.globalAlpha = 0.35;
    ctx.fillStyle   = pupilColor;
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR, 0, Math.PI * 2);
    ctx.fill();

    // Pupil (solid dark center)
    const pupR = isEating ? Math.max(1.2, S * 0.075) : Math.max(1, S * 0.06);
    ctx.globalAlpha = 1;
    ctx.fillStyle   = currentSkin === 'neon' ? '#00EEFF' : (headColor ? '#440000' : '#111111');
    ctx.beginPath();
    ctx.arc(irisX, irisY, pupR, 0, Math.PI * 2);
    ctx.fill();

    // Eye highlight (catch light — top-left of eye)
    ctx.globalAlpha = 0.85;
    ctx.fillStyle   = '#ffffff';
    const hlR = Math.max(0.5, actualEyeR * 0.3);
    ctx.beginPath();
    ctx.arc(ex - actualEyeR * 0.22, ey - actualEyeR * 0.22, hlR, 0, Math.PI * 2);
    ctx.fill();

    // Secondary smaller highlight
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(ex + actualEyeR * 0.2, ey + actualEyeR * 0.15, hlR * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── Eating animation: jaw stretch lines ──
  if (isEating) {
    ctx.globalAlpha = 0.15;
    ctx.strokeStyle = baseColor;
    ctx.lineWidth   = Math.max(0.5, S * 0.03);
    const jawLen = half * 0.5;
    for (const side of [-1, 1]) {
      const jx = cx + dx * half * 0.6 + perpX * half * 0.7 * side;
      const jy = cy + dy * half * 0.6 + perpY * half * 0.7 * side;
      ctx.beginPath();
      ctx.moveTo(jx, jy);
      ctx.lineTo(jx + dx * jawLen, jy + dy * jawLen);
      ctx.stroke();
    }
  }

  // ── Nostrils (tiny dots in front of eyes) ──
  ctx.globalAlpha = 0.25;
  ctx.fillStyle   = headColor || (currentSkin === 'neon' ? '#00EEFF' : '#000000');
  const nostR = Math.max(0.4, S * 0.025);
  for (const side of [-1, 1]) {
    const nx = cx + dx * (eyeFwd + actualEyeR * 1.8) + perpX * eyeSide * 0.35 * side;
    const ny = cy + dy * (eyeFwd + actualEyeR * 1.8) + perpY * eyeSide * 0.35 * side;
    ctx.beginPath();
    ctx.arc(nx, ny, nostR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  ctx.lineWidth   = 1;
  ctx.fillStyle   = COLOR_PRIMARY;
}

function _drawComboRing(timestamp) {
  if (combo === 0 || !comboActive) return;

  const r  = Math.min(20, CANVAS_W * 0.04);
  const cx = CANVAS_W - r - 12;
  const cy = CANVAS_H - r - 12;

  let elapsed = 0;
  if (comboTimerStart !== null) elapsed = performance.now() - comboTimerStart;
  const remaining = Math.max(0, comboTimerRemain - elapsed);
  const ratio     = remaining / COMBO_TIMEOUT;
  const danger    = ratio < 0.2;

  ctx.strokeStyle = COLOR_PRIMARY;
  ctx.globalAlpha = 0.12;
  ctx.lineWidth   = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  const flicker = danger ? (0.55 + 0.45 * Math.sin(timestamp / 70)) : 0.75;
  ctx.globalAlpha = flicker;
  ctx.strokeStyle = danger ? COLOR_ACCENT : COLOR_PRIMARY;
  ctx.lineWidth   = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle    = danger ? COLOR_ACCENT : COLOR_PRIMARY;
  ctx.globalAlpha  = 0.85;
  ctx.font         = 'bold ' + Math.max(9, r * 0.5) + 'px "Courier New", monospace';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('x' + combo, cx, cy);

  ctx.globalAlpha = 1;
  ctx.lineWidth   = 1;
}

function _drawDangerBorder(timestamp) {
  if (combo === 0 || !comboActive) return;

  let elapsed = 0;
  if (comboTimerStart !== null) elapsed = performance.now() - comboTimerStart;
  const remaining = Math.max(0, comboTimerRemain - elapsed);
  if (remaining > 1200) return;

  const flashOn = Math.floor(timestamp / 110) % 2 === 0;
  if (!flashOn) return;

  const progress  = 1 - remaining / 1200;
  ctx.strokeStyle = COLOR_ACCENT;
  ctx.lineWidth   = 4;
  ctx.globalAlpha = 0.25 + progress * 0.45;
  ctx.strokeRect(2, 2, CANVAS_W - 4, CANVAS_H - 4);
  ctx.globalAlpha = 1;
  ctx.lineWidth   = 1;
}

function _drawMilestoneFlash() {
  if (milestoneFlash <= 0) return;
  ctx.globalAlpha = milestoneFlash * 0.42;
  ctx.fillStyle   = '#ffffff';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.globalAlpha = 1;
}

function _drawFloatingTexts() {
  if (floatingTexts.length === 0) return;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  for (const ft of floatingTexts) {
    ctx.globalAlpha = Math.min(1, ft.life * 2);
    ctx.font        = 'bold ' + (ft.size || Math.max(10, GRID * 0.5)) + 'px "Courier New", monospace';
    ctx.fillStyle   = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.globalAlpha  = 1;
  ctx.textBaseline = 'bottom';
}

function _drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = p.life;
    ctx.fillStyle   = COLOR_ACCENT;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function _drawOverlay(text) {
  ctx.fillStyle = 'rgba(224, 224, 206, 0.88)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const titleSize = Math.max(24, Math.min(48, CANVAS_W * 0.1));
  ctx.fillStyle    = COLOR_PRIMARY;
  ctx.font         = 'bold ' + titleSize + 'px "Courier New", monospace';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, CANVAS_W / 2, CANVAS_H / 2);

  const subSize = Math.max(10, titleSize * 0.3);
  ctx.font = subSize + 'px "Courier New", monospace';
  ctx.globalAlpha = 0.5;

  if (text === 'PAUSED') {
    ctx.fillText('TAP OR PRESS P TO RESUME', CANVAS_W / 2, CANVAS_H / 2 + titleSize * 0.9);
  }

  if (text === 'GAME OVER') {
    ctx.globalAlpha = 1;
    ctx.font = Math.max(14, titleSize * 0.4) + 'px "Courier New", monospace';
    ctx.fillText('SCORE: ' + score, CANVAS_W / 2, CANVAS_H / 2 + titleSize * 0.9);
    ctx.font = subSize + 'px "Courier New", monospace';
    ctx.globalAlpha = 0.5;
    ctx.fillText('TAP OR SWIPE TO RESTART', CANVAS_W / 2, CANVAS_H / 2 + titleSize * 1.6);
  }

  ctx.globalAlpha = 1;
}
