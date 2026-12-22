// TeamHub - 身分驗證 API 路由 (src/routes/auth.js)
// 提供：註冊、登入（區分球經/隊長與一般球員入口）、一鍵示範登入、取得當前使用者資料
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { requireAuth, signToken } = require('../middleware/auth');

const router = express.Router();

const STAFF_ROLES = new Set(['manager', 'captain', 'admin']);

// 對應 src/db/seed.js 建立的預設測試帳號（不含任何密碼）
const DEMO_ACCOUNTS = {
  manager: {
    email: 'manager@teamhub.edu',
    label: '球經',
    portal: 'staff'
  },
  captain: {
    email: 'captain@teamhub.edu',
    label: '隊長',
    portal: 'staff'
  },
  member: {
    email: 'member1@teamhub.edu',
    label: '一般球員',
    portal: 'member'
  }
};

function isDemoLoginEnabled() {
  return process.env.ENABLE_DEMO_LOGIN !== 'false';
}

function sanitizeUser(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    name: row.name,
    phone: row.phone || null,
    jersey_number: row.jersey_number,
    position: row.position || '未定',
    is_active: row.is_active,
    created_at: row.created_at
  };
}

function ensureDatabaseConfigured(res) {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({
      error: '資料庫尚未設定（缺少 DATABASE_URL），請先在 .env 或 Render 後台完成設定。'
    });
    return false;
  }
  return true;
}

function handleAuthError(err, res, fallbackMessage) {
  if (err && err.message === 'JWT_SECRET_MISSING') {
    return res.status(500).json({
      error: '伺服器尚未設定 JWT_SECRET 環境變數，請先在 .env 或 Render 後台完成設定。'
    });
  }
  if (err && err.code === '42P01') {
    return res.status(503).json({
      error: '資料庫尚未建立 users 資料表，請先執行 npm run db:init。'
    });
  }
  if (
    err &&
    (err.code === 'ECONNREFUSED' ||
      err.code === 'ENOTFOUND' ||
      err.code === 'ETIMEDOUT' ||
      err.code === '28P01')
  ) {
    return res.status(503).json({
      error: '目前無法連線至 PostgreSQL 資料庫，請確認資料庫是否已啟動且環境變數正確。'
    });
  }
  console.error('❌ Auth API 錯誤：', err && err.code ? `${err.code} ${err.message}` : err.message);
  return res.status(500).json({ error: fallbackMessage });
}

/**
 * GET /api/auth/config
 * 回傳前端登入頁需要的公開設定（不含任何機密）
 */
router.get('/config', (req, res) => {
  res.json({
    demoLoginEnabled: isDemoLoginEnabled(),
    dbConfigured: Boolean(process.env.DATABASE_URL),
    jwtConfigured: Boolean(process.env.JWT_SECRET)
  });
});

/**
 * POST /api/auth/register
 * 新隊員註冊（基於安全考量，一律先建立為 member，若勾選球經/隊長則提示需後台審核）
 */
router.post('/register', async (req, res) => {
  if (!ensureDatabaseConfigured(res)) return;

  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const requestedRole = String(req.body.role || 'member').trim();

    if (!name || !email || !password) {
      return res.status(400).json({ error: '請完整填寫姓名、電子信箱與密碼。' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: '電子信箱格式不正確，請重新輸入。' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: '密碼長度至少需要 6 碼。' });
    }

    const existing = await db.query('SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: '此電子信箱已被註冊，請直接登入或更換其他信箱。' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.query(
      `INSERT INTO users (email, password_hash, role, name)
       VALUES ($1, $2, 'member', $3)
       RETURNING id, email, role, name, phone, jersey_number, position, is_active, created_at`,
      [email, passwordHash, name]
    );

    const user = sanitizeUser(result.rows[0]);
    const token = signToken(user);

    const notice =
      requestedRole === 'manager' || requestedRole === 'captain'
        ? '已建立帳號（暫以「一般隊員」身分啟用）；球經／隊長權限須由管理員審核後開通。'
        : null;

    return res.status(201).json({
      message: '註冊成功！已為您自動登入 TeamHub。',
      notice,
      token,
      user
    });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({ error: '此電子信箱已被註冊，請直接登入。' });
    }
    return handleAuthError(err, res, '註冊失敗，請稍後再試。');
  }
});

/**
 * POST /api/auth/login
 * 帳號密碼登入（支援 portal: 'staff' 球經/隊長入口 | 'member' 一般球員入口）
 */
router.post('/login', async (req, res) => {
  if (!ensureDatabaseConfigured(res)) return;

  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const portal = String(req.body.portal || '').trim();

    if (!email || !password) {
      return res.status(400).json({ error: '請輸入電子信箱與密碼。' });
    }

    const result = await db.query(
      `SELECT id, email, password_hash, role, name, phone, jersey_number, position, is_active, created_at
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: '電子信箱或密碼錯誤。' });
    }

    const row = result.rows[0];
    if (!row.is_active) {
      return res.status(403).json({ error: '此帳號目前已被停用，請聯繫球經或隊長協助處理。' });
    }

    const isPasswordMatch = await bcrypt.compare(password, row.password_hash);
    if (!isPasswordMatch) {
      return res.status(401).json({ error: '電子信箱或密碼錯誤。' });
    }

    // 依入口檢查身分，避免一般球員與球經/隊長走錯登入入口
    if (portal === 'staff' && !STAFF_ROLES.has(row.role)) {
      return res.status(403).json({
        error: '此帳號為「一般球員」，請切換至「一般球員入口」登入。'
      });
    }
    if (portal === 'member' && STAFF_ROLES.has(row.role)) {
      return res.status(403).json({
        error: '此帳號為「球經／隊長」，請切換至「球經／隊長入口」登入。'
      });
    }

    const user = sanitizeUser(row);
    const token = signToken(user);

    return res.json({
      message: `歡迎回來，${user.name}！`,
      token,
      user
    });
  } catch (err) {
    return handleAuthError(err, res, '登入失敗，請稍後再試。');
  }
});

/**
 * POST /api/auth/demo-login
 * 一鍵登入（示範帳號專用，可直接透過 ENABLE_DEMO_LOGIN=false 關閉）
 * 由後端查詢 seed.js 建立的測試帳號並簽發正式 JWT，前端不保存任何密碼
 */
router.post('/demo-login', async (req, res) => {
  if (!isDemoLoginEnabled()) {
    return res.status(403).json({
      error: '目前環境已關閉「一鍵登入（示範帳號）」功能，請使用帳號密碼登入。'
    });
  }

  if (!ensureDatabaseConfigured(res)) return;

  try {
    const requestedRole = String(req.body.role || '').trim();
    const demoConfig = DEMO_ACCOUNTS[requestedRole];

    if (!demoConfig) {
      return res.status(400).json({
        error: '不支援的示範身分，請選擇「球經」、「隊長」或「一般球員」。'
      });
    }

    const result = await db.query(
      `SELECT id, email, role, name, phone, jersey_number, position, is_active, created_at
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [demoConfig.email.toLowerCase()]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: `找不到「${demoConfig.label}」示範帳號，請先確認已執行 npm run db:seed 建立測試資料。`
      });
    }

    const row = result.rows[0];
    if (!row.is_active) {
      return res.status(403).json({ error: '此示範帳號已被停用。' });
    }

    const user = sanitizeUser(row);
    const token = signToken(user);

    return res.json({
      message: `已透過一鍵登入切換為 ${user.name}！`,
      isDemo: true,
      portal: demoConfig.portal,
      token,
      user
    });
  } catch (err) {
    return handleAuthError(err, res, '一鍵登入失敗，請稍後再試。');
  }
});

/**
 * GET /api/auth/me
 * 取得目前登入使用者的最新資料（需附帶 Bearer JWT Token）
 */
router.get('/me', requireAuth, async (req, res) => {
  if (!ensureDatabaseConfigured(res)) return;

  try {
    const result = await db.query(
      `SELECT id, email, role, name, phone, jersey_number, position, is_active, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [req.user.sub]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '找不到此使用者帳號，請重新登入。' });
    }

    const row = result.rows[0];
    if (!row.is_active) {
      return res.status(403).json({ error: '此帳號已被停用，請重新登入。' });
    }

    return res.json({ user: sanitizeUser(row) });
  } catch (err) {
    return handleAuthError(err, res, '無法取得使用者資訊，請稍後再試。');
  }
});

module.exports = router;
