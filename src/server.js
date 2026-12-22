// TeamHub - 伺服器主入口程式
// 負責設定 Express、載入中介軟體、提供前端靜態檔案與 API 路由

const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const db = require('./config/db');
const authRoutes = require('./routes/auth');

const app = express();
const PORT = process.env.PORT || 3000;

// 中介軟體設定
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 1. 安全託管前端靜態資源目錄 (僅開放 css 與 js 資料夾，絕不公開整個根目錄，確保安全)
app.use('/css', express.static(path.join(__dirname, '../css')));
app.use('/js', express.static(path.join(__dirname, '../js')));

// 2. 託管 public 資料夾 (供登入頁面與其靜態檔案使用)
app.use('/public', express.static(path.join(__dirname, '../public')));

// 3. 頁面路由：首頁先進入登入頁面（保留球經/隊長與一般球員雙入口），/dashboard 提供完整 Dashboard
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, '../index.html'));
});

// 4. 頁面路由：登入頁面（支援球經/隊長入口、一般球員入口與註冊）
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// 5. 身分驗證 API（註冊 / 登入 / 一鍵示範登入 / 取得目前使用者）
app.use('/api/auth', authRoutes);

// 6. 健康檢查與系統狀態 API
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    system: 'TeamHub API Server',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString()
  });
});

// 7. 資料庫連線檢查 API（不回傳任何連線字串或機密資訊）
app.get('/api/health/db', async (req, res) => {
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({
      status: 'error',
      database: 'not_configured',
      message: '尚未設定 DATABASE_URL 環境變數'
    });
  }

  try {
    await db.query('SELECT 1');
    return res.json({
      status: 'ok',
      database: 'connected',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      message: '無法連線至 PostgreSQL 資料庫'
    });
  }
});

// 啟動伺服器
app.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`🏐 TeamHub 伺服器已啟動！`);
  console.log(`📡 本機網址: http://localhost:${PORT}`);
  console.log(`📊 儀表板頁面: http://localhost:${PORT}/dashboard`);
  console.log(`🔐 登入頁面: http://localhost:${PORT}/login`);
  console.log(`⚙️  運作環境: ${process.env.NODE_ENV || 'development'}`);
  console.log(`========================================`);
});
