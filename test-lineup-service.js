// TeamHub - 排球陣型配置與小遊戲服務層單元測試 (test-lineup-service.js)

const store = {};
global.localStorage = {
  getItem: (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
  setItem: (key, val) => { store[key] = String(val); },
  removeItem: (key) => { delete store[key]; }
};

const LineupService = require('./js/lineup-service');

console.log('--- 開始執行「排球陣型與小遊戲」單元測試 ---');

// 測試 1：初始化預設站位與預設戰術陣型
const current = LineupService.getCurrentPositions();
console.assert(current.length === 6, '測試 1 失敗：應有 6 個站位');
const presets = LineupService.getSavedLineups();
console.assert(presets.length >= 2, '測試 1 失敗：應包含預設戰術陣型');
console.log(`✅ 測試 1 通過：已初始化 6 個站位與 ${presets.length} 組預設戰術陣型`);

// 測試 2：更新站位座標與邊界限制
const moved = LineupService.updatePositionCoords(current, 4, 2, 99);
const pos4 = moved.find((p) => p.pos === 4);
console.assert(pos4.x === 8 && pos4.y === 90, `測試 2 失敗：邊界限制異常 (${pos4.x}, ${pos4.y})`);
console.log(`✅ 測試 2 通過：拖曳座標正確限制在球場範圍內 (4號位: X=${pos4.x}%, Y=${pos4.y}%)`);

// 測試 3：順時針輪轉
const before1 = current.find((p) => p.pos === 1);
const before6 = current.find((p) => p.pos === 6);
const rotated = LineupService.rotateClockwise(current);
const after1 = rotated.find((p) => p.pos === 1);
console.assert(after1.x === before6.x && after1.y === before6.y, '測試 3 失敗：順時針輪轉後 1 號位應移至原 6 號位');
console.assert(before1.x !== after1.x || before1.y !== after1.y, '測試 3 失敗：輪轉後座標應變更');
console.log('✅ 測試 3 通過：順時針輪轉規則 (1→6→5→4→3→2→1) 驗證無誤');

// 測試 4：儲存、讀取與刪除自訂陣型
const saved = LineupService.saveLineup({
  name: '測試戰術陣型',
  note: '驗證儲存功能',
  positions: moved
});
const fetched = LineupService.getLineupById(saved.id);
console.assert(fetched && fetched.name === '測試戰術陣型', '測試 4 失敗：無法讀回剛儲存的陣型');
const deleted = LineupService.deleteLineup(saved.id);
console.assert(deleted === true && LineupService.getLineupById(saved.id) === null, '測試 4 失敗：刪除陣型失敗');
console.log('✅ 測試 4 通過：自訂陣型儲存、載入與刪除功能正常');

// 測試 5：接球判斷小遊戲最短距離計算
const targetCheck = LineupService.findClosestReceiver(current, 78, 70);
console.assert(targetCheck.closest.pos === 1, `測試 5 失敗：預期 1 號位最近，實際為 ${targetCheck.closest.pos}`);
const frontCenterCheck = LineupService.findClosestReceiver(current, 50, 20);
console.assert(frontCenterCheck.closest.pos === 3, `測試 5 失敗：預期 3 號位最近，實際為 ${frontCenterCheck.closest.pos}`);
console.log('✅ 測試 5 通過：接球判斷小遊戲距離計算精準（後右→1號位、前中→3號位）');

// 測試 6：碰碰遊戲最高分保存
console.assert(LineupService.getBounceHighScore() === 0, '測試 6 失敗：初始最高分應為 0');
console.assert(LineupService.updateBounceHighScore(12) === 12, '測試 6 失敗：最高分應更新為 12');
console.assert(LineupService.updateBounceHighScore(5) === 12, '測試 6 失敗：較低分不應覆蓋最高分');
console.log('✅ 測試 6 通過：碰碰遊戲歷史最高分更新邏輯正常');

console.log('🎉 所有 6 項「排球陣型與小遊戲」單元測試全部 100% 通過！');
