/**
 * TeamHub 球隊雲端整合管理平台 - 排球陣型與小遊戲服務層 (lineup-service.js)
 * 職責：
 * 1. 管理 1~6 號位目前座標與已儲存戰術陣型的 localStorage 持久化
 * 2. 提供座標邊界限制、順時針輪轉、重置預設站位等純邏輯函式
 * 3. 提供「接球判斷小遊戲」的最短距離判定演算法
 * 4. 儲存「碰碰遊戲」歷史最高分紀錄
 */

const STORAGE_KEY_CURRENT_LINEUP = 'teamhub_lineup_current_v1';
const STORAGE_KEY_SAVED_LINEUPS = 'teamhub_lineups_v1';
const STORAGE_KEY_BOUNCE_HIGH = 'teamhub_bounce_highscore_v1';

const DEFAULT_LINEUP_POSITIONS = [
  { pos: 4, label: '主攻', playerName: '', x: 20, y: 28, theme: 'navy' },
  { pos: 3, label: '快攻', playerName: '', x: 50, y: 22, theme: 'navy' },
  { pos: 2, label: '舉球', playerName: '', x: 80, y: 28, theme: 'navy' },
  { pos: 5, label: '防守', playerName: '', x: 20, y: 72, theme: 'slate' },
  { pos: 6, label: '自由', playerName: '', x: 50, y: 78, theme: 'green' },
  { pos: 1, label: '發球', playerName: '', x: 80, y: 72, theme: 'slate' }
];

function clonePositions(positions) {
  return (positions || []).map((p) => ({
    pos: Number(p.pos),
    label: String(p.label || ''),
    playerName: String(p.playerName || ''),
    x: Number(p.x),
    y: Number(p.y),
    theme: p.theme || 'navy'
  }));
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, Number(val)));
}

const LineupService = {
  init() {
    if (typeof localStorage === 'undefined') return;

    if (!localStorage.getItem(STORAGE_KEY_CURRENT_LINEUP)) {
      this.saveCurrentPositions(this.getDefaultPositions());
    }

    if (!localStorage.getItem(STORAGE_KEY_SAVED_LINEUPS)) {
      const presets = [
        {
          id: 'LINEUP-PRESET-1',
          name: '標準 6 人基本站位',
          note: '前排 4-3-2、後排 5-6-1 標準防守配置',
          positions: this.getDefaultPositions(),
          savedAt: '預設戰術'
        },
        {
          id: 'LINEUP-PRESET-2',
          name: '接發球 W 型陣型',
          note: '強化中後排接發球覆蓋範圍，舉球手 2 號位靠網待命',
          positions: [
            { pos: 4, label: '主攻', playerName: '', x: 18, y: 50, theme: 'navy' },
            { pos: 3, label: '快攻', playerName: '', x: 50, y: 36, theme: 'navy' },
            { pos: 2, label: '舉球', playerName: '', x: 76, y: 18, theme: 'navy' },
            { pos: 5, label: '防守', playerName: '', x: 24, y: 76, theme: 'slate' },
            { pos: 6, label: '自由', playerName: '', x: 54, y: 78, theme: 'green' },
            { pos: 1, label: '發球', playerName: '', x: 82, y: 58, theme: 'slate' }
          ],
          savedAt: '預設戰術'
        }
      ];
      localStorage.setItem(STORAGE_KEY_SAVED_LINEUPS, JSON.stringify(presets));
    }
  },

  getDefaultPositions() {
    return clonePositions(DEFAULT_LINEUP_POSITIONS);
  },

  getCurrentPositions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CURRENT_LINEUP);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length === 6) {
        return clonePositions(parsed);
      }
    } catch (e) {
      // fallback to default
    }
    return this.getDefaultPositions();
  },

  saveCurrentPositions(positions) {
    const safe = clonePositions(positions).map((p) => ({
      ...p,
      x: Number(clamp(p.x, 8, 92).toFixed(1)),
      y: Number(clamp(p.y, 10, 90).toFixed(1))
    }));
    localStorage.setItem(STORAGE_KEY_CURRENT_LINEUP, JSON.stringify(safe));
    return safe;
  },

  updatePositionCoords(positions, posNumber, x, y) {
    const next = clonePositions(positions);
    const target = next.find((p) => p.pos === Number(posNumber));
    if (target) {
      target.x = Number(clamp(x, 8, 92).toFixed(1));
      target.y = Number(clamp(y, 10, 90).toFixed(1));
    }
    return next;
  },

  updatePositionPlayer(positions, posNumber, playerName) {
    const next = clonePositions(positions);
    const target = next.find((p) => p.pos === Number(posNumber));
    if (target) {
      target.playerName = String(playerName || '').trim();
    }
    return next;
  },

  /**
   * 順時針輪轉（排球規則：1→6→5→4→3→2→1 移至下一個站位座標）
   */
  rotateClockwise(positions) {
    const current = clonePositions(positions);
    const slotOrder = [1, 6, 5, 4, 3, 2];
    const coordsByPos = {};
    current.forEach((p) => {
      coordsByPos[p.pos] = { x: p.x, y: p.y };
    });

    for (let i = 0; i < slotOrder.length; i++) {
      const fromPos = slotOrder[i];
      const toPos = slotOrder[(i + 1) % slotOrder.length];
      const player = current.find((p) => p.pos === fromPos);
      if (player && coordsByPos[toPos]) {
        player.x = coordsByPos[toPos].x;
        player.y = coordsByPos[toPos].y;
      }
    }
    return current;
  },

  getSavedLineups() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED_LINEUPS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  },

  saveLineup({ name, note, positions }) {
    const trimmedName = String(name || '').trim();
    if (!trimmedName) {
      throw new Error('請輸入戰術陣型名稱');
    }
    const list = this.getSavedLineups();
    const newItem = {
      id: `LINEUP-${Date.now()}`,
      name: trimmedName,
      note: String(note || '').trim(),
      positions: this.saveCurrentPositions(positions),
      savedAt: new Date().toLocaleString('zh-TW', { hour12: false })
    };
    list.unshift(newItem);
    localStorage.setItem(STORAGE_KEY_SAVED_LINEUPS, JSON.stringify(list));
    return newItem;
  },

  getLineupById(id) {
    return this.getSavedLineups().find((item) => item.id === id) || null;
  },

  deleteLineup(id) {
    const list = this.getSavedLineups();
    const filtered = list.filter((item) => item.id !== id);
    if (filtered.length !== list.length) {
      localStorage.setItem(STORAGE_KEY_SAVED_LINEUPS, JSON.stringify(filtered));
      return true;
    }
    return false;
  },

  /**
   * 接球判斷小遊戲：計算落點 (targetX, targetY) 與 1~6 號位之歐氏距離，找出最近接球者
   * 容許 4% 距離誤差作為並列最佳判斷（兩位球員站在接縫處時皆算合理接球）
   */
  findClosestReceiver(positions, targetX, targetY, tieTolerance = 4) {
    const distances = clonePositions(positions)
      .map((p) => {
        const dx = p.x - targetX;
        const dy = p.y - targetY;
        return {
          ...p,
          distance: Math.sqrt(dx * dx + dy * dy)
        };
      })
      .sort((a, b) => a.distance - b.distance);

    const closest = distances[0];
    const acceptablePos = distances
      .filter((d) => d.distance - closest.distance <= tieTolerance)
      .map((d) => d.pos);

    return {
      closest,
      acceptablePos,
      distances
    };
  },

  getBounceHighScore() {
    try {
      const val = parseInt(localStorage.getItem(STORAGE_KEY_BOUNCE_HIGH), 10);
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch (e) {
      return 0;
    }
  },

  updateBounceHighScore(score) {
    const currentBest = this.getBounceHighScore();
    if (score > currentBest) {
      localStorage.setItem(STORAGE_KEY_BOUNCE_HIGH, String(score));
      return score;
    }
    return currentBest;
  }
};

LineupService.init();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = LineupService;
}
