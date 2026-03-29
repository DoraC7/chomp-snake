// js/audio.js — 音效系統（Web Audio API，零外部依賴）
// 功能 A: 合成音（進食上揚、死亡下降）
// 功能 B: 分層系統（UI / Game / Ambient 三層獨立音量）
// 功能 C: Combo 音調升級（每層 Combo 升半音）
// 功能 D: 空間化音效（StereoPannerNode 依螞蟻 X 座標）
// 功能 E: 靜音開關（localStorage 記憶）

import { CANVAS_W, COLS } from './constants.js';

// ── AudioContext（懶載入，需使用者互動後才能建立）────────────
let _ctx = null;

function _getCtx() {
  if (!_ctx) {
    _ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (_ctx.state === 'suspended') _ctx.resume();
  return _ctx;
}

// ── 靜音旗標（功能 E）────────────────────────────────────────
import { secureGet, secureSet } from './security.js';
let _muted = secureGet('audioMuted');

export function isMuted() { return _muted; }

export function toggleMute() {
  _muted = !_muted;
  secureSet('audioMuted', _muted);
  // 平滑地控制 BGM 音量（0.05s 淡入/淡出）
  if (_bgMasterGain) {
    _bgMasterGain.gain.setTargetAtTime(
      _muted ? 0 : _BG_VOL, _getCtx().currentTime, 0.05
    );
  }
  return _muted;
}

// ── 內部工具：建立 Gain 節點連接至 destination ───────────────
function _makeGain(volume) {
  const g = _getCtx().createGain();
  g.gain.value = volume;
  g.connect(_getCtx().destination);
  return g;
}

// ── 功能 A+C+D：進食音（短促上揚 + Combo 升調 + 空間化）────────
export function playEat(combo = 0, antX = null) {
  if (_muted) return;
  const ac = _getCtx();

  // 功能 C：每層 Combo 升半音（×1.059463）
  const baseFreq = 300;
  const freq     = baseFreq * Math.pow(1.059463, combo * 2);

  const osc  = ac.createOscillator();
  const gain = ac.createGain();

  // 功能 D：空間化（StereoPanner）
  const panner = ac.createStereoPanner();
  if (antX !== null) {
    // antX 是格座標，轉換為 -1（左）~ 1（右）
    panner.pan.value = (antX / Math.max(1, COLS - 1)) * 2 - 1;
    panner.pan.value = Math.max(-1, Math.min(1, panner.pan.value));
  }

  osc.type = 'square';
  osc.frequency.setValueAtTime(freq, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(freq * 2.2, ac.currentTime + 0.07);

  gain.gain.setValueAtTime(0.18, ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.12);

  osc.connect(gain);
  gain.connect(panner);
  panner.connect(ac.destination);

  osc.start(ac.currentTime);
  osc.stop(ac.currentTime + 0.13);
}

// ── 功能 A：Combo 達成音（和弦疊加）────────────────────────────
export function playCombo(combo) {
  if (_muted || combo < 1) return;
  const ac = _getCtx();

  // combo 層數越高，和弦越豐富
  const notes = [440, 554, 659].slice(0, Math.min(combo, 3));
  notes.forEach((freq, i) => {
    const osc  = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * Math.pow(1.059463, combo);
    gain.gain.setValueAtTime(0.12, ac.currentTime + i * 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(ac.currentTime + i * 0.04);
    osc.stop(ac.currentTime + 0.4);
  });
}

// ── 功能 A：死亡音（下降悶音）───────────────────────────────────
export function playDeath() {
  if (_muted) return;
  const ac = _getCtx();

  const osc  = ac.createOscillator();
  const gain = ac.createGain();
  const dist = ac.createWaveShaper();

  // 輕微失真增加「撞擊感」
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) curve[i] = (i / 128 - 1) ** 3;
  dist.curve = curve;

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(260, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(55, ac.currentTime + 0.45);

  gain.gain.setValueAtTime(0.25, ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.5);

  osc.connect(dist);
  dist.connect(gain);
  gain.connect(ac.destination);

  osc.start(ac.currentTime);
  osc.stop(ac.currentTime + 0.55);
}

// ── 功能 A：里程碑音（上升三連音）───────────────────────────────
export function playMilestone() {
  if (_muted) return;
  const ac    = _getCtx();
  const freqs = [523, 659, 784];   // C5 E5 G5

  freqs.forEach((freq, i) => {
    const osc  = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, ac.currentTime + i * 0.1);
    gain.gain.linearRampToValueAtTime(0.18, ac.currentTime + i * 0.1 + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + i * 0.1 + 0.25);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(ac.currentTime + i * 0.1);
    osc.stop(ac.currentTime + i * 0.1 + 0.28);
  });
}

// ── 功能 B：UI 按鈕音（短促點擊聲）──────────────────────────────
export function playClick() {
  if (_muted) return;
  const ac   = _getCtx();
  const osc  = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.value = 800;
  gain.gain.setValueAtTime(0.07, ac.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.06);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(ac.currentTime);
  osc.stop(ac.currentTime + 0.07);
}

// ── 段位升級音效（段位越高越浮誧）─────────────────────────
// T2: 一聲 ding              — 輕小提示
// T3: 三音小號角           — 有點波肢
// T4: 四音號角 + 低音和聲   — 有重量感
// T5: 五音上升 + 低音撟擊 + echo — 第一次感覺【興奋】
// T6: 8音音階 + 小調和弦爆炸 + 雙echo + 低音滑升 + 鈴聲
/**
 * @param {number} tier 2−6，對應升至第 N 段的音效
 */
export function playRankUp(tier) {
  if (_muted) return;
  const ac  = _getCtx();
  const now = ac.currentTime;

  // 內部工具：直接至 destination（不經過 BGM gain）
  function note(freq, startT, type, dur, vol) {
    const osc = ac.createOscillator();
    const g   = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(vol, startT);
    g.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(startT);
    osc.stop(startT + dur + 0.01);
  }

  if (tier === 2) {
    // 單音 ding：G4 → C5
    note(392.00, now,        'square', 0.10, 0.14);
    note(523.25, now + 0.10, 'square', 0.16, 0.17);

  } else if (tier === 3) {
    // 三音小號角：G4 → A4 → C5
    note(392.00, now,        'square', 0.08, 0.14);
    note(440.00, now + 0.09, 'square', 0.08, 0.15);
    note(523.25, now + 0.19, 'square', 0.24, 0.20);

  } else if (tier === 4) {
    // 四音號角 + 三角波低音和聲：C5 → E5 → G5 + 最後加高八度
    note(523.25, now,        'square',   0.08, 0.14);
    note(659.25, now + 0.09, 'square',   0.08, 0.15);
    note(783.99, now + 0.19, 'square',   0.10, 0.16);
    note(1046.50,now + 0.30, 'square',   0.30, 0.18);
    note(261.63, now,        'triangle', 0.38, 0.24); // 低音 C3

  } else if (tier === 5) {
    // 五音上升 + 低音撟擊 + echo：C5→E5→G5→B5→C6
    const L5 = [523.25, 659.25, 783.99, 987.77, 1046.50];
    L5.forEach((f, i) => note(f, now + i * 0.08,        'square', 0.10, 0.15));
    // Echo（delay 0.12s，50%音量）
    L5.forEach((f, i) => note(f, now + 0.14 + i * 0.08, 'square', 0.10, 0.07));
    // 低音 boom: 三角波 C3
    note(130.81, now, 'triangle', 0.50, 0.36);
    // 尾至和弦 C5+G5+C6
    const endT5 = now + L5.length * 0.08 + 0.05;
    [523.25, 783.99, 1046.50].forEach(f => note(f, endT5, 'square', 0.35, 0.10));

  } else if (tier === 6) {
    // 8 音全音階 C5→C6 + 雙echo + 低音滑升了行 + 尾至和弦爆炸 + 鈴聲
    const SC = [523.25,587.33,659.25,698.46,783.99,880.00,987.77,1046.50];
    const st = 0.055;
    SC.forEach((f, i) => note(f, now + i * st,          'square', 0.08, 0.18));
    SC.forEach((f, i) => note(f, now + 0.12 + i * st,   'square', 0.08, 0.08));
    SC.forEach((f, i) => note(f, now + 0.24 + i * st,   'square', 0.08, 0.04));
    // 低音滑升 boom：sawtooth 65Hz → 130Hz
    const bOsc  = ac.createOscillator();
    const bGain = ac.createGain();
    bOsc.type = 'sawtooth';
    bOsc.frequency.setValueAtTime(65, now);
    bOsc.frequency.exponentialRampToValueAtTime(130, now + 0.45);
    bGain.gain.setValueAtTime(0.34, now);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    bOsc.connect(bGain); bGain.connect(ac.destination);
    bOsc.start(now); bOsc.stop(now + 0.58);
    // 尾至五声和弦爆炸 C5+G5+C6+G6
    const endT6 = now + SC.length * st + 0.06;
    [523.25, 783.99, 1046.50, 1567.98].forEach(f => note(f, endT6, 'square', 0.55, 0.11));
    // 鶏聲 C7高音閃瀨
    note(2093.00, endT6, 'sine', 0.85, 0.09);
    note(2093.00, endT6 + 0.15, 'sine', 0.55, 0.05);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// 背景音樂（Retro Chiptune BGM — Lookahead Scheduler，雙曲目）
// Track 1：A 小調五聲，Game Boy 輕快風格（128 BPM）
// Track 2：D 小調半音爬行，調皮/潛行風格，如頑皮豹（144 BPM）
// ══════════════════════════════════════════════════════════════════════════════

const _BG_LOOK  = 0.13;   // 預排視窗 (s)
const _BG_TICK  = 25;     // scheduler 週期 (ms)
const _BG_VOL   = 0.28;   // BGM master gain

// ── Track 1：A 小調五聲（原始 BGM）──────────────────────────────
const _T1 = {
  noteStep: (60 / 128) / 4,   // ≈ 0.117s（16th note @ 128 BPM）
  mel: [
    440.00, 0,      523.25, 0,      659.25, 587.33, 523.25, 0,
    440.00, 391.99, 440.00, 0,      523.25, 659.25, 587.33, 523.25,
    659.25, 0,      783.99, 0,      659.25, 587.33, 523.25, 440.00,
    523.25, 587.33, 659.25, 587.33, 523.25, 0,      440.00, 0,
  ],
  // 和聲進行 i-i-V-V / i-i-iv-V / i-III-V-V / i-i-VII-V（A 自然小調）
  bass: [
    110.00, 110.00, 164.81, 164.81,   // Am  Am  E   E
    110.00, 110.00, 146.83, 164.81,   // Am  Am  Dm  E
    110.00, 130.81, 164.81, 164.81,   // Am  C   E   E
    110.00, 110.00, 196.00, 164.81,   // Am  Am  G   E
  ],
  perc: [
    2,0,1,0, 2,0,1,1, 2,0,1,0, 2,0,1,0,
    2,0,1,0, 2,0,1,1, 2,0,1,0, 2,1,0,0,
  ],
};

// ── Track 2：D 小調半音爬行（調皮豹風格）───────────────────────
// 旋律以半音逐步爬升（D→Eb→E→F→F#→G→Ab→A→Bb→B→C），再滑降回 D，
// 帶來那種「躡手躡腳、東張西望」的諜報喜劇感。
// 和聲：Dm 分解和弦 + walking bass，打擊偏移拍增加調皮感。
const _T2 = {
  noteStep: (60 / 144) / 4,   // ≈ 0.104s（16th note @ 144 BPM）
  mel: [
    //  D4      -      Eb4     -      E4     F4      -       -
    293.66, 0,      311.13, 0,      329.63, 349.23, 0,      0,
    //  F#4     -      G4     Ab4     -      A4      -       -
    369.99, 0,      392.00, 415.30, 0,      440.00, 0,      0,
    //  Bb4     -      B4      -      C5      -      Bb4     -
    466.16, 0,      493.88, 0,      523.25, 0,      466.16, 0,
    //  A4     Ab4     G4      -      F#4    F4       -       -
    440.00, 415.30, 392.00, 0,      369.99, 349.23, 0,      0,
  ],
  // Walking bass：Dm 骨架 + 半音接近音，強化「滑溜」質感
  bass: [
    73.42,  87.31,  110.00, 87.31,    // D2  F2  A2  F2   (Dm)
    116.54, 87.31,  110.00, 98.00,    // Bb2 F2  A2  G2
    98.00,  110.00, 116.54, 110.00,   // G2  A2  Bb2 A2
    98.00,  87.31,  82.41,  73.42,    // G2  F2  E2  D2   (resolve)
  ],
  // 更多偏移拍：kick 在不規則位置，hi-hat 帶切分，製造「鬼鬼祟祟」節奏
  perc: [
    2,0,0,1, 0,1,2,0, 2,0,1,0, 1,0,0,1,
    2,0,0,1, 0,2,0,1, 2,0,1,1, 0,1,2,0,
  ],
};

// ── 模式 → 曲目映射（僅兩條 BGM）────────────────────────────
// Classic / Frenzy → T1（A 小調輕快，128 BPM）
// Ghost   / Tunnel → T2（D 小調半音調皮，144 BPM）
const _MODE_TRACKS = {
  classic : _T1,
  frenzy  : _T1,
  tunnel  : _T2,
};

// ── BGM 狀態 ────────────────────────────────────────────────────
let _bgTimerId    = null;
let _bgStep       = 0;
let _bgNextTime   = -1;
let _bgMasterGain = null;
let _bgCurrent    = _T1;   // 預設 Track 1

// BGM master gain node（共用，避免重建）
function _getBgGain() {
  const ac = _getCtx();
  if (!_bgMasterGain || _bgMasterGain.context.state === 'closed') {
    _bgMasterGain = ac.createGain();
    _bgMasterGain.gain.value = _muted ? 0 : _BG_VOL;
    _bgMasterGain.connect(ac.destination);
  }
  return _bgMasterGain;
}

// 排程單顆振盪器音符
function _bgOsc(freq, time, type, dur, gain) {
  const ac  = _getCtx();
  const osc = ac.createOscillator();
  const g   = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(gain, time);
  g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  osc.connect(g);
  g.connect(_getBgGain());
  osc.start(time);
  osc.stop(time + dur + 0.005);
}

// 排程打擊音（短噪聲 buffer + 濾波）
function _bgPerc(time, isKick) {
  const ac  = _getCtx();
  const len = Math.floor(ac.sampleRate * 0.065);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d   = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

  const src  = ac.createBufferSource();
  src.buffer = buf;

  const filt = ac.createBiquadFilter();
  const g    = ac.createGain();

  if (isKick) {
    filt.type = 'lowpass';
    filt.frequency.value = 180;
    g.gain.setValueAtTime(0.6, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.058);
  } else {
    filt.type = 'highpass';
    filt.frequency.value = 7200;
    g.gain.setValueAtTime(0.1, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.020);
  }

  src.connect(filt);
  filt.connect(g);
  g.connect(_getBgGain());
  src.start(time);
  src.stop(time + 0.07);
}

// 每 25ms 執行一次：把接下來 _BG_LOOK 秒內的音符預排進 AudioContext
function _bgScheduleTick() {
  const ac = _getCtx();
  if (ac.state !== 'running') return;
  if (_bgNextTime < 0) _bgNextTime = ac.currentTime + 0.05;

  const t = _bgCurrent;   // 快取當前曲目，避免切換中途出錯
  while (_bgNextTime < ac.currentTime + _BG_LOOK) {
    const s = _bgStep;

    // 旋律（方波）
    const mf = t.mel[s];
    if (mf) _bgOsc(mf, _bgNextTime, 'square', t.noteStep * 0.68, 0.10);

    // 低音（三角波，每 2 步一次 = 8th note）
    if (s % 2 === 0) {
      const bf = t.bass[s >> 1];
      if (bf) _bgOsc(bf, _bgNextTime, 'triangle', t.noteStep * 1.82, 0.28);
    }

    // 打擊
    const p = t.perc[s];
    if (p) _bgPerc(_bgNextTime, p === 2);

    _bgStep     = (s + 1) % 32;
    _bgNextTime += t.noteStep;
  }
}

/**
 * 啟動背景音樂，自動依遊戲模式選擇對應曲目
 * @param {string} [mode='classic']  遊戲模式名稱
 */
export function startBgMusic(mode = 'classic') {
  _bgCurrent = _MODE_TRACKS[mode] || _T1;
  stopBgMusic();
  _bgStep     = 0;
  _bgNextTime = -1;
  _bgTimerId  = setInterval(_bgScheduleTick, _BG_TICK);
  _bgScheduleTick();
}

/** 停止背景音樂 */
export function stopBgMusic() {
  if (_bgTimerId !== null) {
    clearInterval(_bgTimerId);
    _bgTimerId = null;
  }
}

/**
 * 暫時調低 / 恢復 BGM 音量（暫停遊戲時使用）
 * @param {boolean} duck true = 壓低至 15%，false = 恢復正常
 */
export function duckBgMusic(duck) {
  if (!_bgMasterGain) return;
  const targetVol = duck ? (_muted ? 0 : _BG_VOL * 0.15) : (_muted ? 0 : _BG_VOL);
  _bgMasterGain.gain.setTargetAtTime(targetVol, _getCtx().currentTime, 0.08);
}
