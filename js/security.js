// js/security.js — Security Module (Highest-grade Web Game Security)
// Secure localStorage wrapper, input validation, anti-tamper, integrity checks

// ══════════════════════════════════════════════════════════
// 1. SECURE STORAGE — Whitelisted keys, typed validation, HMAC integrity
// ══════════════════════════════════════════════════════════

const _STORAGE_PREFIX = 'cs_';  // namespace prefix to avoid collisions

// Whitelist of allowed keys with type + validator
const _SCHEMA = Object.freeze({
  gameMode:     { type: 'string',  valid: v => ['classic','tunnel','frenzy'].includes(v), fallback: 'classic' },
  best_classic: { type: 'number',  valid: v => Number.isFinite(v) && v >= 0 && v <= 999999, fallback: 0 },
  best_tunnel:  { type: 'number',  valid: v => Number.isFinite(v) && v >= 0 && v <= 999999, fallback: 0 },
  best_frenzy:  { type: 'number',  valid: v => Number.isFinite(v) && v >= 0 && v <= 999999, fallback: 0 },
  speedPreset:  { type: 'string',  valid: v => ['easy','medium','hard'].includes(v), fallback: 'medium' },
  poisonMode:   { type: 'boolean', valid: () => true, fallback: false },
  audioMuted:   { type: 'boolean', valid: () => true, fallback: false },
  snakeSkin:    { type: 'string',  valid: v => ['block','neon','retro','stripe','lava','ice','ghost'].includes(v), fallback: 'block' },
});

// Simple hash for integrity verification (not cryptographic — deters casual tampering)
function _hash(key, value) {
  const str = _STORAGE_PREFIX + key + ':' + String(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Safely read a value from localStorage.
 * Returns the typed, validated value or the schema fallback.
 */
export function secureGet(key) {
  const schema = _SCHEMA[key];
  if (!schema) {
    console.warn('[Security] Blocked read of non-whitelisted key:', key);
    return undefined;
  }

  try {
    const raw  = localStorage.getItem(_STORAGE_PREFIX + key);
    const hmac = localStorage.getItem(_STORAGE_PREFIX + key + '_h');
    if (raw === null) return schema.fallback;

    // Integrity check
    if (hmac !== _hash(key, raw)) {
      console.warn('[Security] Integrity check failed for key:', key);
      _purgeKey(key);
      return schema.fallback;
    }

    // Type coercion + validation
    let value;
    switch (schema.type) {
      case 'number':
        value = Number(raw);
        if (!Number.isFinite(value)) return schema.fallback;
        break;
      case 'boolean':
        value = (raw === 'true');
        break;
      default:
        value = String(raw);
    }

    return schema.valid(value) ? value : schema.fallback;
  } catch (e) {
    console.warn('[Security] Storage read error:', e);
    return schema.fallback;
  }
}

/**
 * Safely write a value to localStorage.
 * Only whitelisted keys with validated values are persisted.
 */
export function secureSet(key, value) {
  const schema = _SCHEMA[key];
  if (!schema) {
    console.warn('[Security] Blocked write of non-whitelisted key:', key);
    return false;
  }

  // Type coerce
  let typed;
  switch (schema.type) {
    case 'number':
      typed = Number(value);
      if (!Number.isFinite(typed)) return false;
      break;
    case 'boolean':
      typed = Boolean(value);
      break;
    default:
      typed = String(value);
  }

  if (!schema.valid(typed)) {
    console.warn('[Security] Validation failed for key:', key, 'value:', typed);
    return false;
  }

  try {
    const str = String(typed);
    localStorage.setItem(_STORAGE_PREFIX + key, str);
    localStorage.setItem(_STORAGE_PREFIX + key + '_h', _hash(key, str));
    return true;
  } catch (e) {
    // Quota exceeded or storage disabled
    console.warn('[Security] Storage write error:', e);
    return false;
  }
}

function _purgeKey(key) {
  try {
    localStorage.removeItem(_STORAGE_PREFIX + key);
    localStorage.removeItem(_STORAGE_PREFIX + key + '_h');
  } catch (_) { /* ignore */ }
}

// ══════════════════════════════════════════════════════════
// 2. ANTI-TAMPER — Protect runtime game state from console manipulation
// ══════════════════════════════════════════════════════════

/**
 * Deep-freeze an object and all nested objects.
 */
export function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj)) {
    if (typeof val === 'object' && val !== null && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

/**
 * Disable common devtools shortcuts (optional — call from main.js).
 * This is a deterrent, not a guarantee.
 */
export function installDevtoolsGuard() {
  document.addEventListener('keydown', (e) => {
    // Block F12, Ctrl+Shift+I/J/C, Ctrl+U
    if (e.key === 'F12') { e.preventDefault(); return; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I','J','C'].includes(e.key.toUpperCase())) {
      e.preventDefault(); return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toUpperCase() === 'U') {
      e.preventDefault(); return;
    }
  });

  // Disable right-click context menu
  document.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ══════════════════════════════════════════════════════════
// 3. INPUT SANITIZATION HELPERS
// ══════════════════════════════════════════════════════════

/**
 * Sanitize a string for safe display — strips HTML tags and control chars.
 */
export function sanitizeStr(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/[<>&"'`]/g, '').replace(/[\x00-\x1f]/g, '').slice(0, 100);
}

/**
 * Clamp a numeric value within bounds.
 */
export function clampNum(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

// ══════════════════════════════════════════════════════════
// 4. CSP VIOLATION REPORTER
// ══════════════════════════════════════════════════════════

export function installCSPReporter() {
  document.addEventListener('securitypolicyviolation', (e) => {
    console.error('[CSP Violation]', {
      directive: e.violatedDirective,
      blocked:   e.blockedURI,
      source:    e.sourceFile + ':' + e.lineNumber,
    });
  });
}

// ══════════════════════════════════════════════════════════
// 5. FRAME-BUSTING (defense in depth beyond X-Frame-Options)
// ══════════════════════════════════════════════════════════

export function installFrameBuster() {
  if (window.self !== window.top) {
    try { window.top.location = window.self.location; } catch (_) {
      // If cross-origin, blank out the page
      document.body.innerHTML = '';
      document.body.style.display = 'none';
    }
  }
}
