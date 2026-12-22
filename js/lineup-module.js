/**
 * TeamHub 球隊雲端整合管理平台 - 排球陣型拖曳與兩款小遊戲互動模組 (lineup-module.js)
 * 包含：
 * 1. 可拖曳移動 1~6 號位之排球場畫布 + 順時針輪轉 + 陣型儲存/載入/刪除
 * 2. 小遊戲 1：模擬球落下位置，點選應該接球的站位（即時連動目前陣型）
 * 3. 小遊戲 2：滑鼠／觸控操控板子接球回彈的排球碰碰遊戲（Canvas 物理碰撞）
 */

let lineupPositions = [];
let activeLineupSubTab = 'board';
let dragState = null;

// 小遊戲 1（接球判斷）狀態
const RECEIVE_TOTAL_ROUNDS = 10;
let receiveGame = {
  active: false,
  round: 0,
  score: 0,
  streak: 0,
  bestStreak: 0,
  answered: false,
  target: null,
  lastResult: null
};

const BOUNCE_INITIAL_RADIUS = 13;
const BOUNCE_MIN_RADIUS = 6;
const BOUNCE_WALL_SHRINK_STEP = 0.4;
const BOUNCE_WALL_SPEED_FACTOR = 1.04;
const BOUNCE_MAX_SPEED_LEVEL = 2.6;

// 小遊戲 2（碰碰遊戲）狀態
let bounceGame = {
  canvas: null,
  ctx: null,
  rafId: null,
  running: false,
  paused: false,
  gameOver: false,
  width: 640,
  height: 440,
  paddle: { x: 265, y: 404, width: 112, height: 14, flash: 0 },
  ball: { x: 320, y: 120, radius: BOUNCE_INITIAL_RADIUS, vx: 3.4, vy: 3.8, angle: 0 },
  score: 0,
  highScore: 0,
  lives: 3,
  speedLevel: 1,
  particles: [],
  keys: { left: false, right: false },
  relaunchTimer: 0
};

function initLineupModule() {
  lineupPositions = LineupService.getCurrentPositions();
  bounceGame.highScore = LineupService.getBounceHighScore();

  initLineupSubTabs();
  renderLineupBoard();
  renderSavedLineupsList();
  renderReceiveGameCourt();
  updateReceiveGameHUD();
  initBounceGameCanvas();
}

function handleLineupViewLeave() {
  if (bounceGame.running && !bounceGame.paused) {
    bounceGame.paused = true;
    stopBounceLoop();
    drawBounceFrame();
    updateBounceButtons();
  }
}

function handleLineupViewEnter() {
  lineupPositions = LineupService.getCurrentPositions();
  renderLineupBoard();
  renderSavedLineupsList();
  renderReceiveGameCourt();
  if (activeLineupSubTab === 'bounce') {
    drawBounceFrame();
  }
}

/* ==========================================================================
   一、子頁籤切換
   ========================================================================== */

function initLineupSubTabs() {
  const buttons = document.querySelectorAll('.lineup-subtab-btn');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-subtab');
      switchLineupSubTab(target);
    });
  });
}

function switchLineupSubTab(target) {
  activeLineupSubTab = target;

  document.querySelectorAll('.lineup-subtab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-subtab') === target);
  });

  document.querySelectorAll('.lineup-subpanel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `lineup-panel-${target}`);
  });

  if (target === 'receive') {
    renderReceiveGameCourt();
  }

  if (target !== 'bounce') {
    handleLineupViewLeave();
  } else {
    drawBounceFrame();
    updateBounceHUD();
    updateBounceButtons();
  }
}

/* ==========================================================================
   二、排球 1~6 號位拖曳配置與儲存
   ========================================================================== */

function getSortedPositions() {
  return [...lineupPositions].sort((a, b) => a.pos - b.pos);
}

function renderLineupBoard() {
  const court = document.getElementById('lineup-drag-court');
  const listEl = document.getElementById('lineup-coords-list');
  if (!court) return;

  // 移除舊的球員標記
  court.querySelectorAll('.court-player-token').forEach((el) => el.remove());

  getSortedPositions().forEach((p) => {
    const token = document.createElement('div');
    token.className = `court-player-token token-${p.theme || 'navy'}`;
    token.style.left = `${p.x}%`;
    token.style.top = `${p.y}%`;
    token.dataset.pos = String(p.pos);
    token.title = `拖曳移動 ${p.pos} 號位 (${p.label})`;

    const nameTag = p.playerName ? `<span class="token-player-name">${escapeHtml(p.playerName)}</span>` : '';
    token.innerHTML = `
      <span class="token-num">${p.pos}</span>
      <span class="token-role">${escapeHtml(p.label)}</span>
      ${nameTag}
    `;

    token.addEventListener('pointerdown', (e) => startDraggingPlayer(e, p.pos, token, court));
    court.appendChild(token);
  });

  if (listEl) {
    listEl.innerHTML = getSortedPositions()
      .map(
        (p) => `
        <div class="lineup-coord-item">
          <div class="lineup-coord-head">
            <span class="lineup-coord-badge token-${p.theme || 'navy'}">${p.pos} 號位 · ${escapeHtml(p.label)}</span>
            <span class="lineup-coord-xy" id="coord-xy-${p.pos}">X ${Math.round(p.x)}% / Y ${Math.round(p.y)}%</span>
          </div>
          <input
            type="text"
            class="form-input lineup-player-input"
            placeholder="輸入隊員姓名（選填）"
            value="${escapeHtmlAttr(p.playerName)}"
            maxlength="12"
            oninput="handleLineupPlayerNameInput(${p.pos}, this.value)"
          >
        </div>
      `
      )
      .join('');
  }
}

function startDraggingPlayer(event, posNumber, tokenEl, courtEl) {
  event.preventDefault();
  const rect = courtEl.getBoundingClientRect();
  dragState = { posNumber, tokenEl, courtEl, rect };

  tokenEl.classList.add('dragging');
  if (tokenEl.setPointerCapture) {
    try {
      tokenEl.setPointerCapture(event.pointerId);
    } catch (e) {
      // ignore if unsupported
    }
  }

  const onMove = (moveEvent) => {
    if (!dragState) return;
    moveEvent.preventDefault();
    const currentRect = dragState.courtEl.getBoundingClientRect();
    const pctX = ((moveEvent.clientX - currentRect.left) / currentRect.width) * 100;
    const pctY = ((moveEvent.clientY - currentRect.top) / currentRect.height) * 100;

    lineupPositions = LineupService.updatePositionCoords(lineupPositions, posNumber, pctX, pctY);
    const updated = lineupPositions.find((p) => p.pos === posNumber);
    if (updated) {
      tokenEl.style.left = `${updated.x}%`;
      tokenEl.style.top = `${updated.y}%`;
      const xyLabel = document.getElementById(`coord-xy-${posNumber}`);
      if (xyLabel) {
        xyLabel.textContent = `X ${Math.round(updated.x)}% / Y ${Math.round(updated.y)}%`;
      }
    }
  };

  const onEnd = () => {
    if (!dragState) return;
    dragState.tokenEl.classList.remove('dragging');
    lineupPositions = LineupService.saveCurrentPositions(lineupPositions);
    dragState = null;
    tokenEl.removeEventListener('pointermove', onMove);
    tokenEl.removeEventListener('pointerup', onEnd);
    tokenEl.removeEventListener('pointercancel', onEnd);
    renderReceiveGameCourt();
  };

  tokenEl.addEventListener('pointermove', onMove);
  tokenEl.addEventListener('pointerup', onEnd);
  tokenEl.addEventListener('pointercancel', onEnd);
}

function handleLineupPlayerNameInput(posNumber, value) {
  lineupPositions = LineupService.updatePositionPlayer(lineupPositions, posNumber, value);
  lineupPositions = LineupService.saveCurrentPositions(lineupPositions);

  const token = document.querySelector(`#lineup-drag-court .court-player-token[data-pos="${posNumber}"]`);
  if (token) {
    const existing = token.querySelector('.token-player-name');
    const clean = String(value || '').trim();
    if (clean) {
      if (existing) {
        existing.textContent = clean;
      } else {
        const span = document.createElement('span');
        span.className = 'token-player-name';
        span.textContent = clean;
        token.appendChild(span);
      }
    } else if (existing) {
      existing.remove();
    }
  }
  renderReceiveGameCourt();
}

function handleRotateLineup() {
  lineupPositions = LineupService.rotateClockwise(lineupPositions);
  lineupPositions = LineupService.saveCurrentPositions(lineupPositions);
  renderLineupBoard();
  renderReceiveGameCourt();
  if (typeof showToast === 'function') {
    showToast('↻ 已順時針輪轉 1～6 號位並自動暫存！');
  }
}

function handleResetLineup() {
  lineupPositions = LineupService.getDefaultPositions();
  lineupPositions = LineupService.saveCurrentPositions(lineupPositions);
  renderLineupBoard();
  renderReceiveGameCourt();
  if (typeof showToast === 'function') {
    showToast('↺ 已恢復預設 1～6 號位站位！');
  }
}

function handleSaveLineupSubmit(event) {
  event.preventDefault();
  const nameInput = document.getElementById('lineup-save-name');
  const noteInput = document.getElementById('lineup-save-note');
  const name = nameInput ? nameInput.value.trim() : '';
  const note = noteInput ? noteInput.value.trim() : '';

  if (!name) {
    if (typeof showToast === 'function') {
      showToast('⚠️ 請先輸入戰術陣型名稱！');
    }
    return;
  }

  try {
    const saved = LineupService.saveLineup({ name, note, positions: lineupPositions });
    if (nameInput) nameInput.value = '';
    if (noteInput) noteInput.value = '';
    renderSavedLineupsList();
    if (typeof showToast === 'function') {
      showToast(`💾 陣型「${saved.name}」已成功儲存！`);
    }
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast(`❌ ${err.message}`);
    }
  }
}

function renderSavedLineupsList() {
  const container = document.getElementById('saved-lineups-container');
  if (!container) return;

  const list = LineupService.getSavedLineups();
  if (list.length === 0) {
    container.innerHTML = `<div style="text-align:center; color:var(--text-muted); padding:1.25rem;">尚未儲存任何自訂陣型</div>`;
    return;
  }

  container.innerHTML = list
    .map(
      (item) => `
      <div class="saved-lineup-item">
        <div>
          <div class="saved-lineup-name">${escapeHtml(item.name)}</div>
          <div class="saved-lineup-meta">
            ${item.note ? `${escapeHtml(item.note)} ｜ ` : ''}儲存時間：${escapeHtml(item.savedAt || '')}
          </div>
        </div>
        <div class="saved-lineup-actions">
          <button type="button" class="btn btn-primary btn-sm" onclick="handleLoadLineup('${escapeHtmlAttr(item.id)}')">載入</button>
          <button type="button" class="btn btn-danger-outline btn-sm" onclick="handleDeleteLineup('${escapeHtmlAttr(item.id)}')">刪除</button>
        </div>
      </div>
    `
    )
    .join('');
}

function handleLoadLineup(id) {
  const target = LineupService.getLineupById(id);
  if (!target) return;
  lineupPositions = LineupService.saveCurrentPositions(target.positions);
  renderLineupBoard();
  renderReceiveGameCourt();
  if (typeof showToast === 'function') {
    showToast(`📋 已載入陣型「${target.name}」並同步至接球小遊戲！`);
  }
}

function handleDeleteLineup(id) {
  const target = LineupService.getLineupById(id);
  if (!target) return;
  if (confirm(`確定要刪除已儲存陣型「${target.name}」嗎？`)) {
    LineupService.deleteLineup(id);
    renderSavedLineupsList();
    if (typeof showToast === 'function') {
      showToast(`🗑️ 已刪除陣型「${target.name}」。`);
    }
  }
}

/* ==========================================================================
   三、小遊戲 1：模擬球落下位置，點選誰要接球
   ========================================================================== */

function startReceiveGame() {
  receiveGame = {
    active: true,
    round: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    answered: false,
    target: null,
    lastResult: null
  };
  nextReceiveBall();
}

function nextReceiveBall() {
  if (receiveGame.round >= RECEIVE_TOTAL_ROUNDS) {
    finishReceiveGame();
    return;
  }

  receiveGame.round += 1;
  receiveGame.answered = false;
  receiveGame.lastResult = null;
  receiveGame.target = {
    x: Number((14 + Math.random() * 72).toFixed(1)),
    y: Number((15 + Math.random() * 70).toFixed(1))
  };

  setReceiveFeedback(`第 ${receiveGame.round} / ${RECEIVE_TOTAL_ROUNDS} 球：球要落在紅圈位置了！請點選應該接球的站位（1～6 號位）。`, 'info');
  updateReceiveGameHUD();
  renderReceiveGameCourt();

  const nextBtn = document.getElementById('receive-next-btn');
  if (nextBtn) nextBtn.style.display = 'none';
}

function handleReceiveGuess(posNumber) {
  if (!receiveGame.active || !receiveGame.target || receiveGame.answered) return;

  receiveGame.answered = true;
  const evalResult = LineupService.findClosestReceiver(
    lineupPositions,
    receiveGame.target.x,
    receiveGame.target.y
  );

  const isCorrect = evalResult.acceptablePos.includes(Number(posNumber));
  const closest = evalResult.closest;
  const guessed = evalResult.distances.find((d) => d.pos === Number(posNumber));

  receiveGame.lastResult = {
    isCorrect,
    guessedPos: Number(posNumber),
    closestPos: closest.pos,
    acceptablePos: evalResult.acceptablePos
  };

  if (isCorrect) {
    receiveGame.score += 1;
    receiveGame.streak += 1;
    if (receiveGame.streak > receiveGame.bestStreak) {
      receiveGame.bestStreak = receiveGame.streak;
    }
    const bonusNote =
      guessed && guessed.pos !== closest.pos
        ? `（該球落在接縫附近，${posNumber} 號位與 ${closest.pos} 號位都適合補位！）`
        : '';
    setReceiveFeedback(
      `✅ 判斷正確！由 ${posNumber} 號位（${guessed ? guessed.label : ''}）接球最合適 ${bonusNote}`,
      'success'
    );
  } else {
    receiveGame.streak = 0;
    setReceiveFeedback(
      `❌ 這球離 ${closest.pos} 號位（${closest.label}）最近，距離比你選的 ${posNumber} 號位更近喔！`,
      'error'
    );
  }

  updateReceiveGameHUD();
  renderReceiveGameCourt();

  const nextBtn = document.getElementById('receive-next-btn');
  if (nextBtn) {
    nextBtn.style.display = 'inline-flex';
    nextBtn.textContent = receiveGame.round >= RECEIVE_TOTAL_ROUNDS ? '查看總結成績 🏆' : '下一球 →';
  }
}

function finishReceiveGame() {
  receiveGame.active = false;
  receiveGame.target = null;
  const accuracy = Math.round((receiveGame.score / RECEIVE_TOTAL_ROUNDS) * 100);
  let comment = '再多練習幾次輪轉站位，判斷會更快！';
  if (accuracy >= 90) comment = '超強球感！堪稱球隊自由球員等級！';
  else if (accuracy >= 70) comment = '很不錯的防守補位意識，繼續保持！';
  else if (accuracy >= 50) comment = '已掌握基本概念，試著觀察球與各站位距離。';

  setReceiveFeedback(`🏁 挑戰完成！共答對 ${receiveGame.score} / ${RECEIVE_TOTAL_ROUNDS} 球（正確率 ${accuracy}%，最高連勝 ${receiveGame.bestStreak}）。${comment}`, 'success');

  const nextBtn = document.getElementById('receive-next-btn');
  if (nextBtn) nextBtn.style.display = 'none';

  const startBtn = document.getElementById('receive-start-btn');
  if (startBtn) startBtn.textContent = '🔄 再玩一次';

  updateReceiveGameHUD();
  renderReceiveGameCourt();
}

function updateReceiveGameHUD() {
  const roundEl = document.getElementById('receive-stat-round');
  const scoreEl = document.getElementById('receive-stat-score');
  const streakEl = document.getElementById('receive-stat-streak');
  const accEl = document.getElementById('receive-stat-acc');

  if (roundEl) roundEl.textContent = `${receiveGame.round} / ${RECEIVE_TOTAL_ROUNDS}`;
  if (scoreEl) scoreEl.textContent = `${receiveGame.score} 分`;
  if (streakEl) streakEl.textContent = `${receiveGame.streak} 連勝`;

  const answeredCount = receiveGame.round > 0 ? (receiveGame.answered || !receiveGame.active ? receiveGame.round : receiveGame.round - 1) : 0;
  const acc = answeredCount > 0 ? Math.round((receiveGame.score / answeredCount) * 100) : 0;
  if (accEl) accEl.textContent = `${acc}%`;
}

function setReceiveFeedback(message, type) {
  const el = document.getElementById('receive-game-feedback');
  if (!el) return;
  el.textContent = message;
  el.className = `receive-feedback receive-feedback-${type}`;
}

function renderReceiveGameCourt() {
  const court = document.getElementById('receive-game-court');
  if (!court) return;

  // 清空舊標記與連線
  court.querySelectorAll('.court-player-token, .ball-target-wrapper').forEach((el) => el.remove());
  const svg = document.getElementById('receive-game-svg');
  if (svg) svg.innerHTML = '';

  // 若已作答，畫出落點到最佳接球者的連線
  if (receiveGame.target && receiveGame.lastResult && svg) {
    const closest = lineupPositions.find((p) => p.pos === receiveGame.lastResult.closestPos);
    if (closest) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(receiveGame.target.x));
      line.setAttribute('y1', String(receiveGame.target.y));
      line.setAttribute('x2', String(closest.x));
      line.setAttribute('y2', String(closest.y));
      line.setAttribute('stroke', '#10b981');
      line.setAttribute('stroke-width', '1.4');
      line.setAttribute('stroke-dasharray', '3 2');
      svg.appendChild(line);
    }

    if (!receiveGame.lastResult.isCorrect) {
      const guessed = lineupPositions.find((p) => p.pos === receiveGame.lastResult.guessedPos);
      if (guessed) {
        const wrongLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        wrongLine.setAttribute('x1', String(receiveGame.target.x));
        wrongLine.setAttribute('y1', String(receiveGame.target.y));
        wrongLine.setAttribute('x2', String(guessed.x));
        wrongLine.setAttribute('y2', String(guessed.y));
        wrongLine.setAttribute('stroke', '#ef4444');
        wrongLine.setAttribute('stroke-width', '1.1');
        wrongLine.setAttribute('stroke-dasharray', '2 2');
        svg.appendChild(wrongLine);
      }
    }
  }

  // 渲染 6 個可點擊的接球站位
  getSortedPositions().forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `court-player-token court-player-clickable token-${p.theme || 'navy'}`;
    btn.style.left = `${p.x}%`;
    btn.style.top = `${p.y}%`;

    if (receiveGame.lastResult) {
      if (receiveGame.lastResult.closestPos === p.pos || receiveGame.lastResult.acceptablePos.includes(p.pos)) {
        btn.classList.add('token-correct');
      } else if (receiveGame.lastResult.guessedPos === p.pos && !receiveGame.lastResult.isCorrect) {
        btn.classList.add('token-wrong');
      }
    }

    const nameTag = p.playerName ? `<span class="token-player-name">${escapeHtml(p.playerName)}</span>` : '';
    btn.innerHTML = `
      <span class="token-num">${p.pos}</span>
      <span class="token-role">${escapeHtml(p.label)}</span>
      ${nameTag}
    `;
    btn.addEventListener('click', () => handleReceiveGuess(p.pos));
    court.appendChild(btn);
  });

  // 渲染球落點目標
  if (receiveGame.target) {
    const wrapper = document.createElement('div');
    wrapper.className = 'ball-target-wrapper';
    wrapper.style.left = `${receiveGame.target.x}%`;
    wrapper.style.top = `${receiveGame.target.y}%`;
    wrapper.innerHTML = `
      <div class="ball-target-ripple"></div>
      <div class="ball-target-ring"></div>
      <div class="ball-falling-icon">🏐</div>
    `;
    court.appendChild(wrapper);
  }
}

/* ==========================================================================
   四、小遊戲 2：排球碰碰遊戲（滑鼠／觸控操控板子回彈）
   ========================================================================== */

function initBounceGameCanvas() {
  const canvas = document.getElementById('bounce-game-canvas');
  if (!canvas) return;

  bounceGame.canvas = canvas;
  bounceGame.ctx = canvas.getContext('2d');
  bounceGame.highScore = LineupService.getBounceHighScore();

  const updatePaddleFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const scaleX = bounceGame.width / rect.width;
    const mouseX = (clientX - rect.left) * scaleX;
    bounceGame.paddle.x = Math.max(
      0,
      Math.min(bounceGame.width - bounceGame.paddle.width, mouseX - bounceGame.paddle.width / 2)
    );
  };

  canvas.addEventListener('pointermove', (e) => {
    updatePaddleFromClientX(e.clientX);
  });

  canvas.addEventListener('pointerdown', (e) => {
    updatePaddleFromClientX(e.clientX);
  });

  window.addEventListener('keydown', (e) => {
    if (activeLineupSubTab !== 'bounce') return;
    const lineupView = document.getElementById('view-lineup');
    if (!lineupView || !lineupView.classList.contains('active')) return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') bounceGame.keys.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') bounceGame.keys.right = true;
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') bounceGame.keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') bounceGame.keys.right = false;
  });

  resetBounceBall();
  drawBounceFrame();
  updateBounceHUD();
  updateBounceButtons();
}

function resetBounceBall() {
  bounceGame.ball.x = bounceGame.width * (0.25 + Math.random() * 0.5);
  bounceGame.ball.y = 85;
  bounceGame.ball.radius = BOUNCE_INITIAL_RADIUS;
  bounceGame.speedLevel = 1;
  const dir = Math.random() < 0.5 ? -1 : 1;
  bounceGame.ball.vx = dir * (3.2 + Math.random() * 1.1);
  bounceGame.ball.vy = 3.7;
  bounceGame.ball.angle = 0;
}

function startBounceGame() {
  bounceGame.score = 0;
  bounceGame.lives = 3;
  bounceGame.speedLevel = 1;
  bounceGame.particles = [];
  bounceGame.running = true;
  bounceGame.paused = false;
  bounceGame.gameOver = false;
  bounceGame.relaunchTimer = 0;
  bounceGame.paddle.x = (bounceGame.width - bounceGame.paddle.width) / 2;
  resetBounceBall();
  updateBounceHUD();
  updateBounceButtons();
  startBounceLoop();
}

function togglePauseBounceGame() {
  if (!bounceGame.running || bounceGame.gameOver) return;
  bounceGame.paused = !bounceGame.paused;
  if (bounceGame.paused) {
    stopBounceLoop();
    drawBounceFrame();
  } else {
    startBounceLoop();
  }
  updateBounceButtons();
}

function startBounceLoop() {
  stopBounceLoop();
  const tick = () => {
    if (!bounceGame.running || bounceGame.paused) return;
    updateBouncePhysics();
    drawBounceFrame();
    bounceGame.rafId = requestAnimationFrame(tick);
  };
  bounceGame.rafId = requestAnimationFrame(tick);
}

function stopBounceLoop() {
  if (bounceGame.rafId) {
    cancelAnimationFrame(bounceGame.rafId);
    bounceGame.rafId = null;
  }
}

function spawnBounceParticles(x, y, color) {
  for (let i = 0; i < 8; i++) {
    bounceGame.particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 5,
      vy: -Math.random() * 3.5 - 0.5,
      alpha: 1,
      size: 2.5 + Math.random() * 3,
      color
    });
  }
}

function applyBounceWallHit() {
  const { ball } = bounceGame;
  // 每次撞牆縮小一點點（有最小半徑下限避免無法遊玩）
  ball.radius = Math.max(BOUNCE_MIN_RADIUS, Number((ball.radius - BOUNCE_WALL_SHRINK_STEP).toFixed(2)));

  // 每次撞牆加速一點點（有最大倍率上限避免穿模）
  const nextSpeedLevel = Math.min(BOUNCE_MAX_SPEED_LEVEL, bounceGame.speedLevel * BOUNCE_WALL_SPEED_FACTOR);
  const actualFactor = bounceGame.speedLevel > 0 ? nextSpeedLevel / bounceGame.speedLevel : BOUNCE_WALL_SPEED_FACTOR;
  bounceGame.speedLevel = Number(nextSpeedLevel.toFixed(2));
  ball.vx *= actualFactor;
  ball.vy *= actualFactor;

  updateBounceHUD();
}

function updateBouncePhysics() {
  const { width, height, paddle, ball } = bounceGame;

  // 鍵盤輔助控制板子
  const keySpeed = 8.5;
  if (bounceGame.keys.left) {
    paddle.x = Math.max(0, paddle.x - keySpeed);
  }
  if (bounceGame.keys.right) {
    paddle.x = Math.min(width - paddle.width, paddle.x + keySpeed);
  }

  if (paddle.flash > 0) paddle.flash -= 1;

  // 更新粒子特效
  bounceGame.particles = bounceGame.particles.filter((pt) => {
    pt.x += pt.vx;
    pt.y += pt.vy;
    pt.alpha -= 0.04;
    return pt.alpha > 0;
  });

  // 失球後短暫停頓再發球
  if (bounceGame.relaunchTimer > 0) {
    bounceGame.relaunchTimer -= 1;
    if (bounceGame.relaunchTimer === 0) {
      resetBounceBall();
    }
    return;
  }

  ball.x += ball.vx;
  ball.y += ball.vy;
  ball.angle += ball.vx * 0.045;

  let hitWall = false;

  // 左右牆反彈
  if (ball.x - ball.radius <= 0) {
    ball.x = ball.radius;
    ball.vx = Math.abs(ball.vx);
    spawnBounceParticles(ball.x - ball.radius, ball.y, '#38bdf8');
    hitWall = true;
  } else if (ball.x + ball.radius >= width) {
    ball.x = width - ball.radius;
    ball.vx = -Math.abs(ball.vx);
    spawnBounceParticles(ball.x + ball.radius, ball.y, '#38bdf8');
    hitWall = true;
  }

  // 上方球網牆反彈
  if (ball.y - ball.radius <= 14) {
    ball.y = 14 + ball.radius;
    ball.vy = Math.abs(ball.vy);
    spawnBounceParticles(ball.x, 14, '#f8fafc');
    hitWall = true;
  }

  if (hitWall) {
    applyBounceWallHit();
  }

  // 板子碰撞偵測與回彈角度計算
  const hittingPaddleY =
    ball.vy > 0 &&
    ball.y + ball.radius >= paddle.y &&
    ball.y - ball.radius <= paddle.y + paddle.height;
  const hittingPaddleX =
    ball.x + ball.radius * 0.65 >= paddle.x &&
    ball.x - ball.radius * 0.65 <= paddle.x + paddle.width;

  if (hittingPaddleY && hittingPaddleX) {
    ball.y = paddle.y - ball.radius;
    const hitOffset = (ball.x - (paddle.x + paddle.width / 2)) / (paddle.width / 2); // -1..1
    const clampedOffset = Math.max(-1, Math.min(1, hitOffset));

    bounceGame.score += 1;
    if (bounceGame.score > bounceGame.highScore) {
      bounceGame.highScore = LineupService.updateBounceHighScore(bounceGame.score);
    }

    const boost = Math.min(BOUNCE_MAX_SPEED_LEVEL, Math.max(bounceGame.speedLevel, 1 + Math.floor(bounceGame.score / 5) * 0.12));
    bounceGame.speedLevel = Number(boost.toFixed(2));
    const speed = 5.1 * boost;
    const bounceAngle = clampedOffset * (Math.PI / 3); // 最大 60 度偏轉

    ball.vx = speed * Math.sin(bounceAngle);
    ball.vy = -Math.max(3.6, speed * Math.cos(bounceAngle));
    paddle.flash = 8;

    spawnBounceParticles(ball.x, paddle.y, '#10b981');
    updateBounceHUD();
  }

  // 超過底部（漏接）
  if (ball.y - ball.radius > height) {
    bounceGame.lives -= 1;
    updateBounceHUD();

    if (bounceGame.lives <= 0) {
      bounceGame.running = false;
      bounceGame.gameOver = true;
      stopBounceLoop();
      updateBounceButtons();
    } else {
      bounceGame.relaunchTimer = 45;
    }
  }
}

function drawBounceFrame() {
  const { ctx, width, height, paddle, ball } = bounceGame;
  if (!ctx) return;

  // 背景（深藍球場夜色感）
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // 球場輔助格線
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 26, width - 40, height - 46);
  ctx.beginPath();
  ctx.moveTo(20, height * 0.45);
  ctx.lineTo(width - 20, height * 0.45);
  ctx.stroke();

  // 頂端球網條紋
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, width, 14);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < width; x += 20) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 14);
    ctx.stroke();
  }

  // 碰撞粒子
  bounceGame.particles.forEach((pt) => {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.alpha);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  // 操控板子
  ctx.save();
  ctx.fillStyle = paddle.flash > 0 ? '#34d399' : '#10b981';
  ctx.shadowColor = 'rgba(16, 185, 129, 0.55)';
  ctx.shadowBlur = paddle.flash > 0 ? 18 : 10;
  roundRect(ctx, paddle.x, paddle.y, paddle.width, paddle.height, 7);
  ctx.fill();
  ctx.restore();

  // 繪製旋轉排球
  if (bounceGame.relaunchTimer === 0 && !bounceGame.gameOver) {
    ctx.save();
    ctx.translate(ball.x, ball.y);
    ctx.rotate(ball.angle);

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
    ctx.fill();

    // 排球藍黃弧線裝飾
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, ball.radius * 0.72, -0.5, 2.2);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, ball.radius * 0.72, 2.6, 5.2);
    ctx.stroke();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  // 狀態覆蓋提示
  if (!bounceGame.running && !bounceGame.gameOver) {
    drawBounceOverlay('排球碰碰遊戲', '移動滑鼠操控板子，不讓排球掉落！點擊「開始遊戲」');
  } else if (bounceGame.paused) {
    drawBounceOverlay('已暫停', '點擊「繼續遊戲」回到場上');
  } else if (bounceGame.gameOver) {
    drawBounceOverlay(`遊戲結束！得分 ${bounceGame.score}`, `最高紀錄：${bounceGame.highScore} 分 ｜ 點擊「開始遊戲」再戰一局`);
  } else if (bounceGame.relaunchTimer > 0) {
    drawBounceOverlay('漏接了！', `剩餘 ${bounceGame.lives} 次機會，準備重新發球...`);
  }
}

function drawBounceOverlay(title, subtitle) {
  const { ctx, width, height } = bounceGame;
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, 0, width, height);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px "Microsoft JhengHei", sans-serif';
  ctx.fillText(title, width / 2, height / 2 - 12);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '15px "Microsoft JhengHei", sans-serif';
  ctx.fillText(subtitle, width / 2, height / 2 + 22);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function updateBounceHUD() {
  const scoreEl = document.getElementById('bounce-stat-score');
  const highEl = document.getElementById('bounce-stat-high');
  const livesEl = document.getElementById('bounce-stat-lives');
  const speedEl = document.getElementById('bounce-stat-speed');

  if (scoreEl) scoreEl.textContent = `${bounceGame.score}`;
  if (highEl) highEl.textContent = `${bounceGame.highScore}`;
  if (livesEl) livesEl.textContent = '❤️'.repeat(Math.max(0, bounceGame.lives)) || '0';
  if (speedEl) speedEl.textContent = `${bounceGame.speedLevel.toFixed(2)}x`;
}

function updateBounceButtons() {
  const startBtn = document.getElementById('bounce-start-btn');
  const pauseBtn = document.getElementById('bounce-pause-btn');

  if (startBtn) {
    startBtn.textContent = bounceGame.running ? '🔄 重新開始' : '▶️ 開始遊戲';
  }
  if (pauseBtn) {
    pauseBtn.disabled = !bounceGame.running || bounceGame.gameOver;
    pauseBtn.textContent = bounceGame.paused ? '▶️ 繼續' : '⏸️ 暫停';
  }
}

/* ==========================================================================
   五、安全跳脫工具
   ========================================================================== */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
