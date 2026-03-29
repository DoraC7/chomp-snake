// js/constants.js — Mobile-aware constants
// Grid & canvas dimensions are now dynamic, computed at runtime

// ── Logical Grid ─────────────────────────────────────────
// We keep a fixed grid count and compute pixel size dynamically
export const COLS = 24;       // fewer columns for mobile
export const ROWS = 24;       // square-ish grid

// These will be set dynamically by game.js after measuring the canvas wrapper
export let GRID      = 20;
export let CANVAS_W  = COLS * GRID;
export let CANVAS_H  = ROWS * GRID;
export let CELL_DRAW   = GRID - 2;
export let CELL_OFFSET = 1;

/**
 * Recalculate grid and canvas dimensions based on available space.
 * Called once on init and on resize.
 * @param {number} availW  available width in CSS pixels
 * @param {number} availH  available height in CSS pixels
 */
export function recalcGrid(availW, availH) {
  // Use device pixel ratio for crisp rendering
  const maxGridW = Math.floor(availW / COLS);
  const maxGridH = Math.floor(availH / ROWS);
  GRID      = Math.max(10, Math.min(maxGridW, maxGridH));
  CANVAS_W  = COLS * GRID;
  CANVAS_H  = ROWS * GRID;
  CELL_DRAW   = GRID - 2;
  CELL_OFFSET = 1;
}

// ── Timing ───────────────────────────────────────────────
export const DEFAULT_FPS = 9;
export const MAX_FPS     = 30;
export const FRENZY_ACCEL = 0.02;

// ── Combo ────────────────────────────────────────────────
export const COMBO_TIMEOUT = 5000;
export const BASE_SCORE    = 10;
export const COMBO_BONUS   = 5;

// ── Color Palette ────────────────────────────────────────
export const COLOR_BG      = '#E0E0CE';
export const COLOR_PRIMARY = '#2C3E50';
export const COLOR_ACCENT  = '#3D0A13';

// ── Mouth Opening ────────────────────────────────────────
export const MOUTH_TRIGGER_DIST = 3;

// ── Shrinking Tunnel ─────────────────────────────────────
export const TUNNEL_INTERVAL  = 20000;
export const TUNNEL_WARN_TIME = 3000;
export const TUNNEL_MIN_SIZE  = 6;   // smaller for mobile grid

// ── Frenzy ───────────────────────────────────────────────
export const FRENZY_ANT_COUNT = 5;

// ── Game Modes ───────────────────────────────────────────
export const MODES = {
  CLASSIC : 'classic',
  TUNNEL  : 'tunnel',
  FRENZY  : 'frenzy',
};

// ── localStorage Keys ────────────────────────────────────
export const LS_MODE     = 'gameMode';
export const LS_BEST_PFX = 'best_';
export const LS_SPEED    = 'speedPreset';
export const LS_POISON   = 'poisonMode';

// ── Speed Presets ────────────────────────────────────────
export const SPEED_PRESETS = {
  easy   : { fps: 6,  label: 'EASY',   symbol: '\u2665' },
  medium : { fps: 9,  label: 'MED',    symbol: '\u2665\u2665' },
  hard   : { fps: 14, label: 'HARD',   symbol: '\u2665\u2665\u2665' },
};
export const DEFAULT_SPEED = 'medium';

// ── Poison Mode ──────────────────────────────────────────
export const POISON_MAX_HP      = 3;
export const POISON_ANT_RATIO   = 0.35;
export const POISON_ANT_COLOR   = '#C0392B';
export const COLOR_POISON_GLOW  = '#E74C3C';

// ── Snake Skin ───────────────────────────────────────────
export const LS_SKIN      = 'snakeSkin';
export const DEFAULT_SKIN = 'block';
