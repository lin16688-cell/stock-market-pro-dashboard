/* Module: 12-auth-rbac.js — Role-based access control (5 tiers), login gate, admin user management & auto-relayout */

const AUTH_TOKEN_LOCAL_KEY = 'dashboard_auth_token_v1';
const AUTH_TOKEN_SESSION_KEY = 'dashboard_auth_token_sess_v1';

const RBAC_ROLES = {
  super_admin: {
    level: 5,
    label: '最高管理權限',
    shortLabel: '最高管理',
    icon: '👑',
    badgeCls: 'bg-amber-500/20 text-amber-200 border-amber-400/60',
    desc: '本網頁建立者最高權限：全功能使用＋創建／編輯／刪除使用者與授權期限',
  },
  core_admin: {
    level: 4,
    label: '核心管理權限',
    shortLabel: '核心管理',
    icon: '🛡',
    badgeCls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/60',
    desc: '除不可創建新使用者帳號外，全功能皆可使用（含管理既有帳號權限與起訖日）',
  },
  diamond: {
    level: 3,
    label: '鑽石級',
    shortLabel: '鑽石級',
    icon: '💎',
    badgeCls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/60',
    desc: '除管理權限外，所有看盤、選股、即時智慧選股與投資報告功能皆可使用',
  },
  gold: {
    level: 2,
    label: '黃金級',
    shortLabel: '黃金級',
    icon: '🥇',
    badgeCls: 'bg-yellow-500/20 text-yellow-200 border-yellow-400/60',
    desc: '開放全指標主副圖、報價組合／特別報價／法人／信用／三率與 AI 買賣／條件勾選（不開放即時智慧選股／投資報告／管理）',
  },
  standard_plus: {
    level: 1,
    label: '一般高級',
    shortLabel: '一般高級',
    icon: '⭐',
    badgeCls: 'bg-sky-500/20 text-sky-200 border-sky-400/60',
    desc: '僅提供主圖（全指標）／副圖指標／AI（買進／賣出）／條件勾選，其餘區塊隱藏並自動重排版面',
  },
};

function _getAuthState() {
  if (!state.auth) {
    state.auth = {
      token: '',
      user: null,
      previewRole: null,
      authenticated: false,
      autoLocal: false,
      gistSynced: false,
      adminUsers: [],
      editingUsername: null,
    };
  }
  return state.auth;
}

function getStoredAuthToken() {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_SESSION_KEY) || localStorage.getItem(AUTH_TOKEN_LOCAL_KEY) || '';
  } catch (_e) {
    return '';
  }
}

function saveStoredAuthToken(token, remember = true) {
  try {
    sessionStorage.removeItem(AUTH_TOKEN_SESSION_KEY);
    localStorage.removeItem(AUTH_TOKEN_LOCAL_KEY);
    if (!token) return;
    if (remember) localStorage.setItem(AUTH_TOKEN_LOCAL_KEY, token);
    else sessionStorage.setItem(AUTH_TOKEN_SESSION_KEY, token);
  } catch (_e) {}
}

function getEffectiveRbacRole() {
  const a = _getAuthState();
  if (a.previewRole && RBAC_ROLES[a.previewRole] && a.user?.role === 'super_admin') {
    return a.previewRole;
  }
  return a.user?.role || 'standard_plus';
}

function isDirectLocalPage() {
  const h = String(window.location.hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost';
}

async function _authFetchJson(path, options = {}) {
  const base = (state.bridgeUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('尚未連線至後端認證伺服器');
  const isRemoteCloud = base.includes('onrender.com') || base.includes('trycloudflare.com');
  const tok = _getAuthState().token || getStoredAuthToken();
  const headers = { ...(options.headers || {}) };
  if (tok && !headers.Authorization) {
    headers.Authorization = `Bearer ${tok}`;
  }
  const maxAttempts = (isRemoteCloud && options.retryOnWake !== false) ? 4 : 1;
  const timeoutMs = options.timeoutMs || (isRemoteCloud ? 20000 : 12000);
  let lastErr = null;
  const errEl = document.getElementById('authLoginError');
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(`${base}${path}`, {
        method: options.method || 'GET',
        headers,
        body: options.body,
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt < maxAttempts) {
        clearTimeout(tid);
        if (errEl && path.includes('/api/auth/')) {
          errEl.textContent = `⚡ 雲端主機喚醒中，自動重連 (${attempt}/${maxAttempts - 1})…`;
          errEl.classList.remove('hidden');
        }
        await new Promise(r => setTimeout(r, 1800));
        continue;
      }
      const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
      return { status: resp.status, data };
    } catch (err) {
      lastErr = err;
      clearTimeout(tid);
      if (attempt < maxAttempts) {
        if (errEl && path.includes('/api/auth/')) {
          errEl.textContent = `⚡ 雲端主機喚醒中，自動重連 (${attempt}/${maxAttempts - 1})…`;
          errEl.classList.remove('hidden');
        }
        await new Promise(r => setTimeout(r, 1800));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(tid);
    }
  }
  throw lastErr || new Error('連線驗證失敗');
}

function showAuthLoginOverlay(errorMsg = '') {
  const overlay = document.getElementById('authLoginOverlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  document.body.classList.add('auth-gate-locked');
  const errEl = document.getElementById('authLoginError');
  if (errEl) {
    if (errorMsg) {
      errEl.textContent = errorMsg;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }
  const epEl = document.getElementById('authLoginEndpointHint');
  if (epEl) {
    epEl.textContent = state.bridgeUrl ? `驗證伺服器：${state.bridgeUrl}` : '驗證伺服器未連線';
  }
  setTimeout(() => {
    const uInp = document.getElementById('authLoginUsername');
    if (uInp && !uInp.value) uInp.focus();
  }, 60);
}

function hideAuthLoginOverlay() {
  const overlay = document.getElementById('authLoginOverlay');
  if (overlay) overlay.classList.add('hidden');
  document.body.classList.remove('auth-gate-locked');
}

function renderAuthUserHeaderBadge() {
  const host = document.getElementById('authUserBadgeHome');
  if (!host) return;
  const a = _getAuthState();
  if (!a.authenticated || !a.user) {
    host.innerHTML = '';
    host.classList.add('hidden');
    return;
  }
  host.classList.remove('hidden');
  const u = a.user;
  const effRole = getEffectiveRbacRole();
  const meta = RBAC_ROLES[effRole] || RBAC_ROLES.standard_plus;
  const isPreview = Boolean(a.previewRole && u.role === 'super_admin' && a.previewRole !== u.role);
  const canAdmin = u.role === 'super_admin' || u.role === 'core_admin';
  const expText = u.endDate ? `到期 ${u.endDate}` : '永久授權';

  host.innerHTML = `
    <div class="relative inline-flex items-center gap-1">
      <button type="button" onclick="toggleAuthUserMenu(event)" title="登入帳號：${u.username}（${u.roleLabel} · ${expText}）" class="inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap select-none ${meta.badgeCls}">
        <span>${meta.icon}</span>
        <span class="max-w-[82px] truncate">${u.displayName || u.username}</span>
        <span class="px-1 py-0.2 rounded bg-black/30 text-[9.5px] font-mono">${isPreview ? `預覽:${meta.shortLabel}` : meta.shortLabel}</span>
        <span class="text-[9px] opacity-80">▼</span>
      </button>
      ${canAdmin ? `<button type="button" onclick="openAuthAdminModal()" title="開啟使用者權限與授權期限管理" class="px-1.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 text-[11px] font-bold cursor-pointer whitespace-nowrap">👥 權限</button>` : ''}
      <div id="authUserDropdown" class="hidden absolute right-0 top-full mt-1.5 w-60 rounded-xl bg-[#0f1420] border border-slate-700 shadow-2xl z-[10070] p-2 space-y-1.5 text-[11px] font-sans">
        <div class="px-2 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 space-y-0.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-white truncate">${u.displayName || u.username}</span>
            <span class="text-[10px] font-mono text-slate-400">@${u.username}</span>
          </div>
          <div class="text-[10px] text-amber-300">${meta.icon} ${u.roleLabel}${a.autoLocal ? ' · 本機免登入' : ''}</div>
          <div class="text-[10px] font-mono text-slate-400">授權：${u.startDate || '立即'} ～ ${u.endDate || '永久'}</div>
        </div>
        ${canAdmin ? `
        <button type="button" onclick="closeAuthUserMenu(); openAuthAdminModal();" class="w-full text-left px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 font-semibold cursor-pointer">
          👥 使用者與權限管理
        </button>` : ''}
        ${u.role === 'super_admin' ? `
        <div class="px-2 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1">
          <div class="text-[10px] text-cyan-300 font-semibold">👁 最高管理者切換預覽畫面</div>
          <select onchange="setRbacPreviewRole(this.value)" class="w-full bg-terminal-bg border border-terminal-border rounded px-1.5 py-1 text-[11px] text-white cursor-pointer">
            <option value="" ${!a.previewRole ? 'selected' : ''}>恢復原權限（最高管理）</option>
            <option value="core_admin" ${a.previewRole === 'core_admin' ? 'selected' : ''}>預覽：核心管理權限</option>
            <option value="diamond" ${a.previewRole === 'diamond' ? 'selected' : ''}>預覽：鑽石級</option>
            <option value="gold" ${a.previewRole === 'gold' ? 'selected' : ''}>預覽：黃金級</option>
            <option value="standard_plus" ${a.previewRole === 'standard_plus' ? 'selected' : ''}>預覽：一般高級</option>
          </select>
        </div>` : ''}
        <button type="button" onclick="closeAuthUserMenu(); openAuthChangePwdModal();" class="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer">
          🔑 修改登入密碼
        </button>
        <button type="button" onclick="closeAuthUserMenu(); logoutDashboardUser();" class="w-full text-left px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 cursor-pointer">
          🚪 登出帳號
        </button>
      </div>
    </div>
  `;
  if (typeof applyHeaderFreeCoords === 'function') {
    requestAnimationFrame(() => applyHeaderFreeCoords());
  }
}

function toggleAuthUserMenu(e) {
  if (e) e.stopPropagation();
  const dd = document.getElementById('authUserDropdown');
  const host = document.getElementById('authUserBadgeHome');
  if (dd) {
    dd.classList.toggle('hidden');
    if (host) host.classList.toggle('header-item-elevated', !dd.classList.contains('hidden'));
  }
}

function closeAuthUserMenu() {
  const dd = document.getElementById('authUserDropdown');
  const host = document.getElementById('authUserBadgeHome');
  if (dd) dd.classList.add('hidden');
  if (host) host.classList.remove('header-item-elevated');
}

document.addEventListener('click', (e) => {
  const dd = document.getElementById('authUserDropdown');
  const host = document.getElementById('authUserBadgeHome');
  if (dd && !dd.classList.contains('hidden') && host && !host.contains(e.target)) {
    dd.classList.add('hidden');
    host.classList.remove('header-item-elevated');
  }
});

function setRbacPreviewRole(roleVal) {
  const a = _getAuthState();
  if (a.user?.role !== 'super_admin') return;
  a.previewRole = (roleVal && RBAC_ROLES[roleVal]) ? roleVal : null;
  renderAuthUserHeaderBadge();
  applyRbacPermissionsUI();
  if (typeof showActionToast === 'function') {
    const lbl = a.previewRole ? `已切換預覽「${RBAC_ROLES[a.previewRole].label}」畫面` : '已恢復最高管理權限完整畫面';
    showActionToast(lbl);
  }
}

function rbacCanUseScreenerMode(mode) {
  const role = getEffectiveRbacRole();
  if (role === 'super_admin' || role === 'core_admin' || role === 'diamond') return true;
  if (role === 'gold' || role === 'standard_plus') {
    return ['ai_buy', 'ai_sell', 'custom'].includes(mode);
  }
  return false;
}

function rbacCanUseInstCardMode(mode) {
  const role = getEffectiveRbacRole();
  if (role === 'standard_plus') {
    return mode === 'screener';
  }
  return true;
}

function applyRbacPermissionsUI() {
  const role = getEffectiveRbacRole();
  const isStdPlus = role === 'standard_plus';
  const isGoldOrBelow = role === 'gold' || role === 'standard_plus';

  document.body.dataset.rbacRole = role;
  document.body.classList.toggle('rbac-tier-standard-plus', isStdPlus);
  document.body.classList.toggle('rbac-tier-gold', role === 'gold');

  // 1. 黃金級與一般高級：隱藏「即時智慧選股」與「投資報告」及 A4 PDF 輸出
  const btnRt = document.getElementById('scModeRealtime');
  const btnRep = document.getElementById('scModeReport');
  const btnPdf = document.getElementById('openInvestReportPdfBtn');
  if (btnRt) btnRt.classList.toggle('hidden', isGoldOrBelow);
  if (btnRep) btnRep.classList.toggle('hidden', isGoldOrBelow);
  if (btnPdf) btnPdf.classList.toggle('hidden', isGoldOrBelow);

  // 2. 一般高級：僅提供 主圖(全指標) / 副圖指標 / AI(買進/賣出) / 條件勾選
  //    隱藏右側卡片 2 (信用/走勢)、右側卡片 3 (三率/成交明細)、頂部關注卡片、報價切換選單
  const rc1 = document.getElementById('rightCard1');
  const rc2 = document.getElementById('rightCard2');
  const wlWrap = document.getElementById('watchlistCardWrap');
  const instSel = document.getElementById('instCardModeSelect');
  const globalSel = document.getElementById('globalMarketSelect');
  const mfBtn = document.getElementById('moneyFlowBtn');
  if (rc1) rc1.classList.toggle('rbac-hidden', isStdPlus);
  if (rc2) rc2.classList.toggle('rbac-hidden', isStdPlus);
  if (wlWrap) wlWrap.classList.toggle('rbac-hidden', isStdPlus);
  if (instSel) instSel.classList.toggle('rbac-hidden', isStdPlus);
  if (globalSel) globalSel.classList.toggle('rbac-hidden', isStdPlus);
  if (mfBtn) mfBtn.classList.toggle('rbac-hidden', isStdPlus);

  // 在一般高級模式下，右側卡片標題顯示精簡標題
  let stdTitle = document.getElementById('rbacStdScreenerTitle');
  if (isStdPlus) {
    if (!stdTitle && instSel && instSel.parentElement) {
      stdTitle = document.createElement('span');
      stdTitle.id = 'rbacStdScreenerTitle';
      stdTitle.className = 'text-xs font-bold text-amber-300 tracking-wide whitespace-nowrap';
      stdTitle.textContent = '★ AI 選股與條件勾選';
      instSel.parentElement.insertBefore(stdTitle, instSel);
    }
    if (stdTitle) stdTitle.classList.remove('hidden');
  } else if (stdTitle) {
    stdTitle.classList.add('hidden');
  }

  // 3. 若當前所在頁籤已被新權限隱藏，自動切回合法頁籤
  if (isStdPlus && state.instCardMode !== 'screener') {
    state.instCardMode = 'screener';
    if (typeof switchInstCardMode === 'function') {
      try { switchInstCardMode('screener'); } catch (_e) {}
    }
  }
  if (isGoldOrBelow && state.smartScreener && !rbacCanUseScreenerMode(state.smartScreener.mode)) {
    state.smartScreener.mode = 'ai_buy';
    if (typeof setSmartScreenerMode === 'function') {
      try { setSmartScreenerMode('ai_buy'); } catch (_e) {}
    }
  }

  // 4. 重新編排版面與重繪 Canvas（避免隱藏區塊留白）
  requestAnimationFrame(() => {
    if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
    if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
    if (typeof renderAllCharts === 'function') renderAllCharts();
  });
}

async function initDashboardAuthGate() {
  if (window.__IS_SPLIT_CHILD_PANE) {
    // 分割子視窗直接繼承主視窗登入狀態
    const a = _getAuthState();
    const tok = getStoredAuthToken();
    if (tok && state.bridgeUrl) {
      try {
        const { data } = await _authFetchJson('/api/auth/me');
        if (data?.ok && data.user) {
          a.token = tok;
          a.user = data.user;
          a.authenticated = true;
          applyRbacPermissionsUI();
          return true;
        }
      } catch (_e) {}
    }
    return true;
  }

  const a = _getAuthState();
  // 1. 本機 127.0.0.1 / localhost 直接開啟 → 自動以最高管理者免登入
  if (isDirectLocalPage() && state.bridgeUrl) {
    try {
      const { data } = await _authFetchJson('/api/auth/auto_local', { method: 'POST', timeoutMs: 4000 });
      if (data?.ok && data.token && data.user) {
        a.token = data.token;
        a.user = data.user;
        a.authenticated = true;
        a.autoLocal = true;
        saveStoredAuthToken(data.token, true);
        hideAuthLoginOverlay();
        renderAuthUserHeaderBadge();
        applyRbacPermissionsUI();
        return true;
      }
    } catch (_e) {}
  }

  // 2. 外部網址／他台電腦：優先檢查已儲存之登入憑證
  const savedTok = getStoredAuthToken();
  if (savedTok && state.bridgeUrl) {
    try {
      const { data } = await _authFetchJson('/api/auth/me', { timeoutMs: 8000 });
      if (data?.ok && data.user) {
        a.token = savedTok;
        a.user = data.user;
        a.authenticated = true;
        a.autoLocal = false;
        hideAuthLoginOverlay();
        renderAuthUserHeaderBadge();
        applyRbacPermissionsUI();
        return true;
      }
      saveStoredAuthToken('');
      showAuthLoginOverlay(data?.error || '請重新登入');
    } catch (_e) {
      showAuthLoginOverlay('無法連線至認證伺服器，請稍後重試');
    }
  } else {
    showAuthLoginOverlay(state.bridgeUrl ? '' : '正在等待後端認證伺服器連線...');
  }

  // 3. 阻塞等待使用者完成登入
  return new Promise((resolve) => {
    window.__authLoginSuccessResolve = resolve;
  });
}

async function submitDashboardLogin(e) {
  if (e) e.preventDefault();
  const uInp = document.getElementById('authLoginUsername');
  const pInp = document.getElementById('authLoginPassword');
  const remChk = document.getElementById('authLoginRemember');
  const btn = document.getElementById('authLoginSubmitBtn');
  const errEl = document.getElementById('authLoginError');
  const username = String(uInp?.value || '').trim();
  const password = String(pInp?.value || '');
  const remember = remChk ? Boolean(remChk.checked) : true;

  if (!username || !password) {
    if (errEl) { errEl.textContent = '請輸入帳號與密碼'; errEl.classList.remove('hidden'); }
    return;
  }
  if (!state.bridgeUrl && typeof resolveSmartBridgeUrl === 'function') {
    await resolveSmartBridgeUrl();
  }
  if (btn) { btn.disabled = true; btn.textContent = '驗證中...'; }
  if (errEl) errEl.classList.add('hidden');
  try {
    const { data } = await _authFetchJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ username, password, remember }),
      timeoutMs: 15000,
    });
    if (!data?.ok || !data.token || !data.user) {
      if (errEl) { errEl.textContent = data?.error || '登入失敗'; errEl.classList.remove('hidden'); }
      return;
    }
    const a = _getAuthState();
    a.token = data.token;
    a.user = data.user;
    a.authenticated = true;
    a.autoLocal = false;
    a.previewRole = null;
    saveStoredAuthToken(data.token, remember);
    if (pInp) pInp.value = '';
    hideAuthLoginOverlay();
    renderAuthUserHeaderBadge();
    applyRbacPermissionsUI();
    if (typeof showActionToast === 'function') {
      showActionToast(`歡迎登入：${data.user.displayName || data.user.username}（${data.user.roleLabel}）`);
    }
    if (typeof window.__authLoginSuccessResolve === 'function') {
      const fn = window.__authLoginSuccessResolve;
      window.__authLoginSuccessResolve = null;
      fn(true);
    }
  } catch (err) {
    if (errEl) {
      errEl.textContent = `連線驗證失敗：${err?.message || '請確認後端服務已啟動'}`;
      errEl.classList.remove('hidden');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '登入看盤系統'; }
  }
}

function logoutDashboardUser() {
  const a = _getAuthState();
  a.token = '';
  a.user = null;
  a.authenticated = false;
  a.autoLocal = false;
  a.previewRole = null;
  saveStoredAuthToken('');
  renderAuthUserHeaderBadge();
  showAuthLoginOverlay('已安全登出，請重新登入');
}

// ============================================================================
// 修改自己的密碼視窗
// ============================================================================
function openAuthChangePwdModal() {
  const m = document.getElementById('authChangePwdModal');
  if (!m) return;
  const errEl = document.getElementById('authChangePwdErr');
  if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
  ['authOldPwdInput', 'authNewPwdInput', 'authNewPwdConfirmInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  m.classList.remove('hidden');
}

function closeAuthChangePwdModal() {
  document.getElementById('authChangePwdModal')?.classList.add('hidden');
}

async function submitAuthChangePwd(e) {
  if (e) e.preventDefault();
  const oldP = document.getElementById('authOldPwdInput')?.value || '';
  const newP = document.getElementById('authNewPwdInput')?.value || '';
  const cfmP = document.getElementById('authNewPwdConfirmInput')?.value || '';
  const errEl = document.getElementById('authChangePwdErr');
  const setErr = (msg) => {
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
  };
  if (newP.length < 4) return setErr('新密碼至少需 4 碼');
  if (newP !== cfmP) return setErr('兩次輸入的新密碼不一致');
  try {
    const { data } = await _authFetchJson('/api/auth/change_password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ oldPassword: oldP, newPassword: newP }),
    });
    if (!data?.ok) return setErr(data?.error || '修改密碼失敗');
    closeAuthChangePwdModal();
    if (typeof showActionToast === 'function') showActionToast('密碼已更新並同步至雲端');
  } catch (err) {
    setErr(err?.message || '連線失敗');
  }
}

// ============================================================================
// 管理員「使用者與權限管理」視窗（最高管理權限可建帳／核心管理不可建帳）
// ============================================================================
async function openAuthAdminModal() {
  const a = _getAuthState();
  if (!a.user || !['super_admin', 'core_admin'].includes(a.user.role)) {
    if (typeof showActionToast === 'function') showActionToast('權限不足：僅最高管理／核心管理權限可開啟');
    return;
  }
  const modal = document.getElementById('authAdminModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  a.editingUsername = null;
  await refreshAuthAdminUsers();
}

function closeAuthAdminModal() {
  document.getElementById('authAdminModal')?.classList.add('hidden');
}

async function refreshAuthAdminUsers() {
  const body = document.getElementById('authAdminModalBody');
  if (body) body.innerHTML = '<div class="py-8 text-center text-slate-400">載入雲端使用者權限清單中...</div>';
  try {
    const { data } = await _authFetchJson('/api/auth/users', { timeoutMs: 12000 });
    if (!data?.ok) {
      if (body) body.innerHTML = `<div class="py-6 text-center text-rose-400">${data?.error || '讀取失敗'}</div>`;
      return;
    }
    const a = _getAuthState();
    a.adminUsers = Array.isArray(data.users) ? data.users : [];
    a.gistSynced = Boolean(data.gistSynced);
    renderAuthAdminModalBody();
  } catch (err) {
    if (body) body.innerHTML = `<div class="py-6 text-center text-rose-400">連線錯誤：${err?.message || ''}</div>`;
  }
}

function renderAuthAdminModalBody() {
  const body = document.getElementById('authAdminModalBody');
  if (!body) return;
  const a = _getAuthState();
  const caller = a.user || {};
  const canCreate = caller.role === 'super_admin';
  const users = a.adminUsers || [];
  const todayStr = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

  const roleOptionsHtml = (selectedRole, allowSuperAdmin) => {
    const order = ['super_admin', 'core_admin', 'diamond', 'gold', 'standard_plus'];
    return order
      .filter(r => allowSuperAdmin || r !== 'super_admin')
      .map(r => `<option value="${r}" ${selectedRole === r ? 'selected' : ''}>${RBAC_ROLES[r].icon} ${RBAC_ROLES[r].label}</option>`)
      .join('');
  };

  const statusBadge = (st) => {
    if (st === 'active') return '<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px]">有效</span>';
    if (st === 'scheduled') return '<span class="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40 text-[10px]">未啟用</span>';
    if (st === 'expired') return '<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px]">已到期</span>';
    return '<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px]">已停用</span>';
  };

  body.innerHTML = `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px]">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-semibold text-amber-300">${RBAC_ROLES[caller.role]?.icon || ''} 目前身分：${esc(caller.displayName || caller.username)}（${esc(caller.roleLabel || '')}）</span>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-mono ${a.gistSynced ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40' : 'bg-amber-500/15 text-amber-300 border border-amber-500/40'}">
            ${a.gistSynced ? '☁ GitHub Private Gist 已同步' : '⚠ 本機模式（未設 Gist）'}
          </span>
        </div>
        <button type="button" onclick="refreshAuthAdminUsers()" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40 text-[10.5px] cursor-pointer">↻ 重新整理</button>
      </div>

      ${canCreate ? `
      <form id="authCreateUserForm" onsubmit="submitCreateAuthUser(event)" class="bg-slate-900/80 border border-amber-500/40 rounded-lg p-2.5 space-y-2">
        <div class="flex items-center justify-between">
          <span class="font-bold text-amber-300 text-xs">➕ 創建新使用者帳號（僅最高管理權限可用）</span>
          <span id="authCreateUserErr" class="hidden text-[10.5px] text-rose-400 font-semibold"></span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
          <label class="flex flex-col gap-0.5 text-slate-300"><span>登入帳號 *</span>
            <input id="newAuthUsername" type="text" required placeholder="例: user01" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300"><span>顯示名稱</span>
            <input id="newAuthDisplayName" type="text" placeholder="例: 王小明" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300"><span>初始密碼 * (至少4碼)</span>
            <input id="newAuthPassword" type="text" required minlength="4" placeholder="請輸入密碼" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300"><span>使用權限等級</span>
            <select id="newAuthRole" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white cursor-pointer">
              ${roleOptionsHtml('diamond', true)}
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300"><span>授權啟用日</span>
            <input id="newAuthStartDate" type="date" value="${todayStr}" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300"><span>授權結束日（空白=永久）</span>
            <input id="newAuthEndDate" type="date" value="" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-2 pt-0.5">
          <input id="newAuthNote" type="text" placeholder="備註（選填，如：VIP會員／試用30天）" class="flex-1 min-w-[160px] bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-[11px] text-white">
          <button type="submit" id="authCreateUserBtn" class="px-3 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer whitespace-nowrap">建立使用者</button>
        </div>
      </form>
      ` : `
      <div class="px-3 py-2 rounded-lg bg-fuchsia-950/35 border border-fuchsia-500/35 text-[11px] text-fuchsia-200">
        🛡 您目前為「核心管理權限」：可管理與修改既有使用者之權限等級、授權起訖日、重設密碼與刪除帳號，但不可創建新的使用者帳號。
      </div>
      `}

      <div class="bg-slate-900/75 border border-terminal-border rounded-lg overflow-hidden">
        <div class="px-2.5 py-1.5 bg-[#151b28] border-b border-terminal-border flex items-center justify-between text-[11px]">
          <span class="font-bold text-slate-200">已建立帳號清單（共 ${users.length} 人）</span>
          <span id="authAdminActionMsg" class="text-[10.5px] text-emerald-300"></span>
        </div>
        <div class="divide-y divide-terminal-border/60 max-h-[42vh] overflow-y-auto">
          ${users.map(u => {
            const rm = RBAC_ROLES[u.role] || RBAC_ROLES.standard_plus;
            const isEditing = a.editingUsername === u.username;
            const canEditThis = !(u.isCreator && caller.role !== 'super_admin');
            const canDeleteThis = !u.isCreator && u.username.toLowerCase() !== String(caller.username || '').toLowerCase() && !(caller.role !== 'super_admin' && u.role === 'super_admin');
            if (isEditing) {
              return `
              <div class="p-2.5 bg-sky-950/30 space-y-2 text-[11px]">
                <div class="flex items-center justify-between">
                  <span class="font-bold text-sky-300 font-mono">編輯帳號：${esc(u.username)}</span>
                  <button type="button" onclick="cancelEditAuthUser()" class="text-slate-400 hover:text-white cursor-pointer">取消</button>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <label class="flex flex-col gap-0.5 text-slate-300"><span>顯示名稱</span>
                    <input id="editAuthDisplayName" type="text" value="${esc(u.displayName)}" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white">
                  </label>
                  <label class="flex flex-col gap-0.5 text-slate-300"><span>權限等級</span>
                    <select id="editAuthRole" ${u.isCreator ? 'disabled' : ''} class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white">
                      ${roleOptionsHtml(u.role, caller.role === 'super_admin')}
                    </select>
                  </label>
                  <label class="flex flex-col gap-0.5 text-slate-300"><span>重設密碼（空白不改）</span>
                    <input id="editAuthNewPwd" type="text" placeholder="留空維持原密碼" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
                  </label>
                  <label class="flex flex-col gap-0.5 text-slate-300"><span>授權啟用日</span>
                    <input id="editAuthStartDate" type="date" value="${esc(u.startDate)}" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
                  </label>
                  <label class="flex flex-col gap-0.5 text-slate-300"><span>授權結束日（空白=永久）</span>
                    <input id="editAuthEndDate" type="date" value="${esc(u.endDate)}" class="bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white font-mono">
                  </label>
                  <label class="flex items-center gap-1.5 pt-4 text-slate-200 cursor-pointer">
                    <input id="editAuthEnabled" type="checkbox" ${u.enabled ? 'checked' : ''} ${u.isCreator ? 'disabled' : ''} class="accent-emerald-400">
                    <span>啟用此帳號</span>
                  </label>
                </div>
                <div class="flex items-center gap-2">
                  <input id="editAuthNote" type="text" value="${esc(u.note)}" placeholder="備註" class="flex-1 bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-white">
                  <button type="button" onclick="saveEditAuthUser('${esc(u.username)}')" class="px-3 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold cursor-pointer">儲存變更</button>
                </div>
              </div>`;
            }
            return `
            <div class="px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] hover:bg-slate-800/40">
              <div class="min-w-0 space-y-0.5">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-bold text-white">${esc(u.displayName || u.username)}</span>
                  <span class="font-mono text-slate-400 text-[10px]">@${esc(u.username)}</span>
                  <span class="px-1.5 py-0.2 rounded border text-[10px] font-semibold ${rm.badgeCls}">${rm.icon} ${rm.label}</span>
                  ${u.isCreator ? '<span class="px-1 rounded bg-amber-500/25 text-amber-200 text-[9.5px]">建立者</span>' : ''}
                  ${statusBadge(u.status)}
                </div>
                <div class="text-[10px] font-mono text-slate-400 flex flex-wrap gap-x-3">
                  <span>授權：${u.startDate || '立即'} ～ ${u.endDate || '永久'}</span>
                  ${u.lastLoginAt ? `<span>最後登入：${esc(u.lastLoginAt.replace('T', ' ').slice(0, 16))}</span>` : ''}
                  ${u.note ? `<span class="text-slate-300 font-sans">備註：${esc(u.note)}</span>` : ''}
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                ${canEditThis ? `<button type="button" onclick="startEditAuthUser('${esc(u.username)}')" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40 text-[10.5px] cursor-pointer">編輯</button>` : ''}
                ${canDeleteThis ? `<button type="button" onclick="deleteAuthUser('${esc(u.username)}')" class="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-[10.5px] cursor-pointer">刪除</button>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>

      <div class="bg-slate-900/60 border border-slate-800 rounded-lg p-2 text-[10px] text-slate-400 space-y-0.5">
        <div class="font-semibold text-slate-300 mb-0.5">五級權限說明：</div>
        ${Object.values(RBAC_ROLES).map(r => `<div><span class="text-slate-200 font-semibold">${r.icon} ${r.label}</span>：${r.desc}</div>`).join('')}
      </div>
    </div>
  `;
}

function startEditAuthUser(username) {
  _getAuthState().editingUsername = username;
  renderAuthAdminModalBody();
}

function cancelEditAuthUser() {
  _getAuthState().editingUsername = null;
  renderAuthAdminModalBody();
}

async function submitCreateAuthUser(e) {
  if (e) e.preventDefault();
  const errEl = document.getElementById('authCreateUserErr');
  const btn = document.getElementById('authCreateUserBtn');
  const payload = {
    action: 'create',
    username: document.getElementById('newAuthUsername')?.value || '',
    displayName: document.getElementById('newAuthDisplayName')?.value || '',
    password: document.getElementById('newAuthPassword')?.value || '',
    role: document.getElementById('newAuthRole')?.value || 'standard_plus',
    startDate: document.getElementById('newAuthStartDate')?.value || '',
    endDate: document.getElementById('newAuthEndDate')?.value || '',
    note: document.getElementById('newAuthNote')?.value || '',
    enabled: true,
  };
  if (btn) { btn.disabled = true; btn.textContent = '建立中...'; }
  if (errEl) errEl.classList.add('hidden');
  try {
    const { data } = await _authFetchJson('/api/auth/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    });
    if (!data?.ok) {
      if (errEl) { errEl.textContent = data?.error || '建立失敗'; errEl.classList.remove('hidden'); }
      return;
    }
    await refreshAuthAdminUsers();
    const msgEl = document.getElementById('authAdminActionMsg');
    if (msgEl) msgEl.textContent = `✓ 已建立帳號 ${payload.username}`;
  } catch (err) {
    if (errEl) { errEl.textContent = err?.message || '連線錯誤'; errEl.classList.remove('hidden'); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '建立使用者'; }
  }
}

async function saveEditAuthUser(username) {
  const payload = {
    action: 'update',
    username,
    displayName: document.getElementById('editAuthDisplayName')?.value || '',
    role: document.getElementById('editAuthRole')?.value || '',
    newPassword: document.getElementById('editAuthNewPwd')?.value || '',
    startDate: document.getElementById('editAuthStartDate')?.value || '',
    endDate: document.getElementById('editAuthEndDate')?.value || '',
    enabled: Boolean(document.getElementById('editAuthEnabled')?.checked),
    note: document.getElementById('editAuthNote')?.value || '',
  };
  try {
    const { data } = await _authFetchJson('/api/auth/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    });
    if (!data?.ok) {
      alert(data?.error || '更新失敗');
      return;
    }
    _getAuthState().editingUsername = null;
    await refreshAuthAdminUsers();
    const msgEl = document.getElementById('authAdminActionMsg');
    if (msgEl) msgEl.textContent = `✓ 已更新帳號 ${username}`;
  } catch (err) {
    alert(err?.message || '連線錯誤');
  }
}

async function deleteAuthUser(username) {
  if (!confirm(`確定要永久刪除帳號「${username}」嗎？刪除後該帳號將立即無法登入。`)) return;
  try {
    const { data } = await _authFetchJson('/api/auth/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ action: 'delete', username }),
    });
    if (!data?.ok) {
      alert(data?.error || '刪除失敗');
      return;
    }
    await refreshAuthAdminUsers();
    const msgEl = document.getElementById('authAdminActionMsg');
    if (msgEl) msgEl.textContent = `✓ 已刪除帳號 ${username}`;
  } catch (err) {
    alert(err?.message || '連線錯誤');
  }
}

// 攔截未授權頁籤與功能切換（防快取或直接呼叫繞過隱藏按鈕）
(function installRbacFunctionGuards() {
  if (typeof window.switchInstCardMode === 'function' && !window.switchInstCardMode.__rbacWrapped) {
    const origSwitch = window.switchInstCardMode;
    window.switchInstCardMode = function (mode, ...rest) {
      const safeMode = rbacCanUseInstCardMode(mode) ? mode : 'screener';
      return origSwitch.call(this, safeMode, ...rest);
    };
    window.switchInstCardMode.__rbacWrapped = true;
  }
  if (typeof window.setSmartScreenerMode === 'function' && !window.setSmartScreenerMode.__rbacWrapped) {
    const origSc = window.setSmartScreenerMode;
    window.setSmartScreenerMode = function (mode, ...rest) {
      if (!rbacCanUseScreenerMode(mode)) {
        if (typeof showActionToast === 'function') showActionToast('目前使用權限未開放此功能');
        return origSc.call(this, 'ai_buy', ...rest);
      }
      return origSc.call(this, mode, ...rest);
    };
    window.setSmartScreenerMode.__rbacWrapped = true;
  }
  if (typeof window.openInvestReportPdfModal === 'function' && !window.openInvestReportPdfModal.__rbacWrapped) {
    const origPdf = window.openInvestReportPdfModal;
    window.openInvestReportPdfModal = function (...rest) {
      if (!rbacCanUseScreenerMode('invest_report')) {
        if (typeof showActionToast === 'function') showActionToast('目前使用權限未開放投資報告輸出');
        return;
      }
      return origPdf.apply(this, rest);
    };
    window.openInvestReportPdfModal.__rbacWrapped = true;
  }
})();
