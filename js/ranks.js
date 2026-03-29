// js/ranks.js — 四種模式段位系統
// 每種模式 6 個段位，依目前分數自動晉升
// 呼叫 getRankInfo(score, mode) 取得完整段位資訊

export const RANKS = {

  // ── Classic：由菜到神的直線晉升 ─────────────────────────────
  classic: [
    { min: 0,    label: '幼蟲',   emoji: '🥚', color: '#8BA7B3' },
    { min: 50,   label: '嫩蛇',   emoji: '🐛', color: '#4CAF50' },
    { min: 150,  label: '殺手',   emoji: '🐍', color: '#1E88E5' },
    { min: 350,  label: '掠食者', emoji: '⚔️', color: '#8E24AA' },
    { min: 700,  label: '蛇王',   emoji: '👑', color: '#E53935' },
    { min: 1200, label: '傳說',   emoji: '🐉', color: '#F9A825' },
  ],

  // ── Tunnel：壓迫感隨空間收縮遞增 ────────────────────────────
  tunnel: [
    { min: 0,    label: '困獸',   emoji: '🐭', color: '#8BA7B3' },
    { min: 40,   label: '掘地者', emoji: '🔧', color: '#795548' },
    { min: 120,  label: '縮骨功', emoji: '💪', color: '#FB8C00' },
    { min: 280,  label: '壓力王', emoji: '🗜️', color: '#E53935' },
    { min: 550,  label: '隧道霸', emoji: '🏆', color: '#8E24AA' },
    { min: 1000, label: '鑽地神', emoji: '💎', color: '#F9A825' },
  ],

  // ── Frenzy：爆炸式加速，門檻因 2x 分數乘數更高 ──────────────
  frenzy: [
    { min: 0,    label: '失控',   emoji: '🌀', color: '#8BA7B3' },
    { min: 100,  label: '電馳',   emoji: '⚡', color: '#FDD835' },
    { min: 300,  label: '火焰蛇', emoji: '🔥', color: '#FF8F00' },
    { min: 600,  label: '爆裂狂', emoji: '💥', color: '#F44336' },
    { min: 1200, label: '超新星', emoji: '🌟', color: '#E040FB' },
    { min: 2000, label: '光速神', emoji: '🚀', color: '#F9A825' },
  ],
};

/**
 * 根據分數和模式取得當前段位完整資訊
 * @param {number} score
 * @param {string} mode  - 'classic' | 'ghost' | 'tunnel' | 'frenzy'
 * @returns {{
 *   tier: number,       // 1-6
 *   label: string,      // 中文段位名稱
 *   emoji: string,      // 段位圖示
 *   color: string,      // 段位主色（CSS hex）
 *   progress: number,   // 0.0-1.0 當前段位內進度
 *   nextMin: number|null // 下段門檻分數（最高段返回 null）
 * }}
 */
export function getRankInfo(score, mode) {
  const tiers = RANKS[mode] || RANKS.classic;

  let idx = 0;
  for (let i = tiers.length - 1; i >= 0; i--) {
    if (score >= tiers[i].min) { idx = i; break; }
  }

  const current = tiers[idx];
  const next    = tiers[idx + 1] || null;
  const progress = next
    ? Math.min(1, (score - current.min) / (next.min - current.min))
    : 1;

  return {
    tier    : idx + 1,
    label   : current.label,
    emoji   : current.emoji,
    color   : current.color,
    progress,
    nextMin : next ? next.min : null,
  };
}
