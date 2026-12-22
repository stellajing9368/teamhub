/**
 * TeamHub 登入與註冊前端控制程式 (public/js/auth.js)
 * 功能：
 * 1. 切換「雙登入入口（球經/隊長、一般球員）」與「新隊員註冊」
 * 2. 串接後端 /api/auth/login、/api/auth/register、/api/auth/demo-login、/api/auth/me
 * 3. 成功登入後將 JWT Token 與使用者資訊存至 localStorage 並導向 /dashboard
 * 4. 不在前端保存任何密碼
 */

const TOKEN_STORAGE_KEY = 'teamhub_token';
const USER_STORAGE_KEY = 'teamhub_user';

const ROLE_LABELS = {
  captain: '隊長',
  manager: '球經',
  member: '一般球員',
  admin: '管理員'
};

document.addEventListener('DOMContentLoaded', () => {
  initModeSwitcher();
  initLoginForms();
  initRegisterForm();
  initDemoButtons();
  initSessionBanner();
  loadAuthConfig();
});

function showAlert(message, type = 'info') {
  const alertEl = document.getElementById('auth-alert');
  if (!alertEl) return;
  alertEl.textContent = message;
  alertEl.className = `auth-alert show auth-alert-${type}`;
}

function clearAlert() {
  const alertEl = document.getElementById('auth-alert');
  if (!alertEl) return;
  alertEl.textContent = '';
  alertEl.className = 'auth-alert';
}

function setAllButtonsDisabled(disabled) {
  document.querySelectorAll('button[type="submit"], button[data-demo-role]').forEach((btn) => {
    btn.disabled = disabled;
  });
}

function saveSession(token, user) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
}

function getRoleLabel(role) {
  return ROLE_LABELS[role] || role || '隊員';
}

function initModeSwitcher() {
  const loginBtn = document.getElementById('mode-login-btn');
  const registerBtn = document.getElementById('mode-register-btn');
  const portalsSection = document.getElementById('login-portals-section');
  const registerSection = document.getElementById('register-section');

  function switchMode(mode) {
    clearAlert();
    if (mode === 'register') {
      registerBtn.classList.add('active');
      loginBtn.classList.remove('active');
      portalsSection.style.display = 'none';
      registerSection.style.display = 'block';
    } else {
      loginBtn.classList.add('active');
      registerBtn.classList.remove('active');
      portalsSection.style.display = 'grid';
      registerSection.style.display = 'none';
    }
  }

  if (loginBtn) loginBtn.addEventListener('click', () => switchMode('login'));
  if (registerBtn) registerBtn.addEventListener('click', () => switchMode('register'));
}

async function loadAuthConfig() {
  try {
    const res = await fetch('/api/auth/config');
    if (!res.ok) return;
    const config = await res.json();

    if (config.demoLoginEnabled === false) {
      const staffDemo = document.getElementById('staff-demo-section');
      const memberDemo = document.getElementById('member-demo-section');
      if (staffDemo) staffDemo.style.display = 'none';
      if (memberDemo) memberDemo.style.display = 'none';
    }

    if (config.demoFallbackAvailable) {
      showAlert(
        '展示模式已啟用：目前尚未連接資料庫，您可直接點擊「一鍵登入」進入儀表板；待設定 DATABASE_URL 與 JWT_SECRET 後即可啟用帳密登入與註冊。',
        'info'
      );
    } else if (config.dbConfigured === false || config.jwtConfigured === false) {
      const missing = [];
      if (config.dbConfigured === false) missing.push('DATABASE_URL');
      if (config.jwtConfigured === false) missing.push('JWT_SECRET');
      showAlert(
        `提醒：後端尚未設定 ${missing.join('、')} 環境變數，完成設定後即可正常登入。`,
        'info'
      );
    }
  } catch (err) {
    // 忽略設定預檢失敗，實際登入時會顯示完整錯誤訊息
  }
}

async function initSessionBanner() {
  const banner = document.getElementById('session-banner');
  const textEl = document.getElementById('session-user-text');
  const logoutBtn = document.getElementById('logout-current-btn');

  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      clearSession();
      if (banner) banner.classList.remove('show');
      showAlert('已登出目前帳號，您可以選擇其他入口重新登入。', 'info');
    });
  }

  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (!token || !banner || !textEl) return;

  try {
    const res = await fetch('/api/auth/me', {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!res.ok) {
      clearSession();
      return;
    }

    const data = await res.json();
    if (data && data.user) {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(data.user));
      textEl.textContent = `${data.user.name}（${getRoleLabel(data.user.role)}｜${data.user.email}）`;
      banner.classList.add('show');
    }
  } catch (err) {
    // 網路暫時異常時不清除既有 token
  }
}

function initLoginForms() {
  const staffForm = document.getElementById('staff-login-form');
  const memberForm = document.getElementById('member-login-form');

  if (staffForm) {
    staffForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = document.getElementById('staff-email').value.trim();
      const password = document.getElementById('staff-password').value;
      handleLogin({ email, password, portal: 'staff' });
    });
  }

  if (memberForm) {
    memberForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = document.getElementById('member-email').value.trim();
      const password = document.getElementById('member-password').value;
      handleLogin({ email, password, portal: 'member' });
    });
  }
}

async function handleLogin({ email, password, portal }) {
  clearAlert();
  setAllButtonsDisabled(true);
  showAlert('正在驗證帳號與密碼，請稍候...', 'info');

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, portal })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showAlert(data.error || '登入失敗，請確認帳號密碼是否正確。', 'error');
      setAllButtonsDisabled(false);
      return;
    }

    saveSession(data.token, data.user);
    showAlert(`✅ ${data.message || '登入成功！'} 正在前往儀表板...`, 'success');
    setTimeout(() => {
      window.location.href = '/dashboard';
    }, 500);
  } catch (err) {
    showAlert('無法連線至伺服器，請確認後端服務是否正常運作。', 'error');
    setAllButtonsDisabled(false);
  }
}

function initRegisterForm() {
  const registerForm = document.getElementById('register-form');
  if (!registerForm) return;

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();

    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const role = document.getElementById('reg-role').value;

    setAllButtonsDisabled(true);
    showAlert('正在建立帳號，請稍候...', 'info');

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, role })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error || '註冊失敗，請檢查輸入資料。', 'error');
        setAllButtonsDisabled(false);
        return;
      }

      saveSession(data.token, data.user);
      const noticeText = data.notice ? `（${data.notice}）` : '';
      showAlert(`✅ ${data.message}${noticeText} 正在前往儀表板...`, 'success');
      setTimeout(() => {
        window.location.href = '/dashboard';
      }, 900);
    } catch (err) {
      showAlert('無法連線至伺服器，請確認後端服務是否正常運作。', 'error');
      setAllButtonsDisabled(false);
    }
  });
}

function initDemoButtons() {
  document.querySelectorAll('button[data-demo-role]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const role = btn.getAttribute('data-demo-role');
      clearAlert();
      setAllButtonsDisabled(true);
      showAlert('正在執行一鍵登入並簽發 JWT 憑證...', 'info');

      try {
        const res = await fetch('/api/auth/demo-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showAlert(data.error || '一鍵登入失敗，請確認資料庫與測試帳號已初始化。', 'error');
          setAllButtonsDisabled(false);
          return;
        }

        saveSession(data.token, data.user);
        showAlert(`✅ ${data.message} 正在前往儀表板...`, 'success');
        setTimeout(() => {
          window.location.href = '/dashboard';
        }, 500);
      } catch (err) {
        showAlert('無法連線至伺服器，請確認後端服務是否正常運作。', 'error');
        setAllButtonsDisabled(false);
      }
    });
  });
}
