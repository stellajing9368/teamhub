// TeamHub - JWT 身分驗證與角色授權中介軟體 (src/middleware/auth.js)
const jwt = require('jsonwebtoken');

/**
 * 取得 JWT 密鑰（若未設定環境變數則明確回報錯誤，避免使用不安全的寫死密鑰）
 */
function getJwtSecret() {
  return process.env.JWT_SECRET || '';
}

/**
 * 驗證請求標頭中的 Bearer JWT Token
 */
function requireAuth(req, res, next) {
  const secret = getJwtSecret();
  if (!secret) {
    return res.status(500).json({
      error: '伺服器尚未設定 JWT_SECRET 環境變數，請先於 .env 或 Render 後台完成設定。'
    });
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: '尚未登入或缺少驗證憑證 (Token)，請重新登入。'
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      error: '驗證憑證 (Token) 為空，請重新登入。'
    });
  }

  try {
    const decoded = jwt.verify(token, secret);
    req.user = decoded;
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: '登入已逾時，請重新登入。'
      });
    }
    return res.status(401).json({
      error: '無效的驗證憑證 (Token)，請重新登入。'
    });
  }
}

/**
 * 檢查使用者角色權限
 * @param  {...string} allowedRoles 允許的角色，例如 'manager', 'captain', 'admin'
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: '您的帳號權限不足，無法執行此操作。'
      });
    }
    return next();
  };
}

/**
 * 簽發 JWT Token
 * @param {Object} user 資料庫使用者物件（不包含 password_hash）
 */
function signToken(user) {
  const secret = getJwtSecret();
  if (!secret) {
    throw new Error('JWT_SECRET_MISSING');
  }

  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name
    },
    secret,
    { expiresIn }
  );
}

module.exports = {
  getJwtSecret,
  requireAuth,
  requireRole,
  signToken
};
