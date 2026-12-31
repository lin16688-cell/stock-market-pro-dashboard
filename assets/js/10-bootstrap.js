/* Module: 10-bootstrap.js — Smart bridge URL resolution, UI view state persistence, lifecycle listeners, and bootstrap */

async function fetchLatestRemoteEndpoints() {
  const nowTs = Date.now();
  const sources = [`./data/tunnel_url.json?t=${nowTs}`];
  if (window.location.hostname.endsWith('github.io')) {
    sources.push(`https://raw.githubusercontent.com/lin16688-cell/stock-market-pro-dashboard/main/data/tunnel_url.json?t=${nowTs}`);
  }
  const results = await Promise.all(sources.map(async (src) => {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 3000);
      const r = await fetch(src, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(tid);
      if (!r.ok) return null;
      const data = await r.json();
      if (data && typeof data === 'object') {
        const tUrl = (typeof data.url === 'string' && data.url.startsWith('https://')) ? data.url.replace(/\/+$/, '') : '';
        const cUrl = (typeof data.cloudUrl === 'string' && data.cloudUrl.startsWith('https://')) ? data.cloudUrl.replace(/\/+$/, '') : '';
        if (tUrl || cUrl) {
          return {
            tunnelUrl: tUrl,
            cloudUrl: cUrl,
            updatedAtMs: Date.parse(data.updatedAt || '') || 0,
          };
        }
      }
    } catch (_e) {}
    return null;
  }));
  const valid = results.filter(Boolean);
  if (!valid.length) return { tunnelUrl: '', cloudUrl: '' };
  valid.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return {
    tunnelUrl: valid[0].tunnelUrl || valid.find(x => x.tunnelUrl)?.tunnelUrl || '',
    cloudUrl: valid[0].cloudUrl || valid.find(x => x.cloudUrl)?.cloudUrl || '',
  };
}

async function fetchLatestRemoteTunnelUrl() {
  const ep = await fetchLatestRemoteEndpoints();
  return ep.tunnelUrl || ep.cloudUrl || '';
}

async function resolveSmartBridgeUrl() {
  // 1. 若直接透過 :8765 或非 github.io HTTPS 通道開啟，直接使用同源 Bridge
  if (window.location.port === '8765' || (window.location.protocol === 'https:' && !window.location.hostname.endsWith('github.io'))) {
    state.bridgeUrl = window.location.origin;
    state.bridgeReachable = true;
    return;
  }
  try {
    const qUrl = new URLSearchParams(window.location.search).get('bridge');
    if (qUrl) {
      state.bridgeUrl = qUrl.replace(/\/+$/, '');
      state.bridgeReachable = true;
      return;
    }
  } catch (_e) {}

  const probeStatus = async (baseUrl, timeoutMs = 1500, path = '/api/status') => {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), timeoutMs);
      const r = await fetch(`${baseUrl}${path}`, { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(tid);
      return r.ok;
    } catch (_e) {
      return false;
    }
  };

  // 遠端開啟 github.io 時，立即於背景預先送出輕量 /healthz 喚醒封包並並行讀取最新端點，避免循序等待浪費數秒
  const isGithubPages = window.location.hostname.endsWith('github.io');
  const cachedCloudUrl = (() => {
    try { return String(localStorage.getItem('cached_cloud_bridge_url_v1') || '').trim(); } catch (_e) { return ''; }
  })();
  let prewarmCloudPromise = null;
  let endpointsPromise = null;
  if (isGithubPages) {
    endpointsPromise = fetchLatestRemoteEndpoints().catch(() => ({ tunnelUrl: '', cloudUrl: '' }));
    if (cachedCloudUrl && cachedCloudUrl.startsWith('https://')) {
      prewarmCloudPromise = probeStatus(cachedCloudUrl, 15000, '/healthz');
    }
  }

  // 2. 優先自動偵測本機 Bridge (127.0.0.1:8765)，即使先前存過舊 trycloudflare 網址也一律先測本機，避免本機看盤誤連過期通道
  const localUrl = 'http://127.0.0.1:8765';
  const localTimeout = isGithubPages ? 600 : 1500;
  if (await probeStatus(localUrl, localTimeout, '/healthz')) {
    state.bridgeUrl = localUrl;
    state.bridgeReachable = true;
    const inp = document.getElementById('bridgeUrlInput');
    if (inp) inp.value = localUrl;
    return;
  }

  // 3. 若使用者自訂區域網路 Bridge，次優先探測
  if (state.bridgeUrl && state.bridgeUrl !== localUrl && !state.bridgeUrl.includes('trycloudflare.com') && !state.bridgeUrl.includes('onrender.com')) {
    if (await probeStatus(state.bridgeUrl, 1200, '/healthz')) {
      state.bridgeReachable = true;
      return;
    }
  }

  // 4. 遠端／平板／手機端：並行探測本機 Cloudflare 通道與 24H 雲端後端 (cloudUrl)，不再死等失效通道 3 秒後才喚醒雲端
  try {
    const { tunnelUrl, cloudUrl } = await (endpointsPromise || fetchLatestRemoteEndpoints());
    if (cloudUrl) {
      try { localStorage.setItem('cached_cloud_bridge_url_v1', cloudUrl); } catch (_e) {}
    }
    const cloudProbePromise = cloudUrl
      ? ((prewarmCloudPromise && cloudUrl === cachedCloudUrl) ? prewarmCloudPromise : probeStatus(cloudUrl, 15000, '/healthz'))
      : Promise.resolve(false);
    const tunnelProbePromise = tunnelUrl
      ? probeStatus(tunnelUrl, 1800, '/healthz')
      : Promise.resolve(false);

    if (tunnelUrl && await tunnelProbePromise) {
      state.bridgeUrl = tunnelUrl;
      state.bridgeReachable = true;
      const inp = document.getElementById('bridgeUrlInput');
      if (inp) inp.value = tunnelUrl;
      return;
    }
    if (cloudUrl) {
      state.bridgeUrl = cloudUrl;
      const inp = document.getElementById('bridgeUrlInput');
      if (inp) inp.value = cloudUrl;
      const cloudOk = await cloudProbePromise;
      state.bridgeReachable = cloudOk;
      return;
    }
    if (tunnelUrl) {
      state.bridgeUrl = tunnelUrl;
      const inp = document.getElementById('bridgeUrlInput');
      if (inp) inp.value = tunnelUrl;
    }
  } catch (_e) {}
  state.bridgeReachable = false;
}

function saveUiViewState() {
  try {
    const snapshot = {
      paramDrawerOpen: Boolean(state.paramDrawerOpen),
      flagshipDrawerOpen: Boolean(state.flagshipDrawerOpen),
      drawDrawerOpen: Boolean(state.drawDrawerOpen),
      drawTool: state.drawTool || 'pointer',
      drawColor: state.drawColor || '#facc15',
      drawLineWidth: Number(state.drawLineWidth) || 2,
      drawShapeSize: Number(state.drawShapeSize) || 18,
      crosshairEnabled: Boolean(state.crosshairEnabled),
      crosshairLocked: Boolean(state.crosshairLocked),
      crosshairAnchor: state.crosshairAnchor || null,
      selectedXqGroupIdx: Number(state.selectedXqGroupIdx) || 0,
      specialQuoteTab: state.specialQuoteTab || 'byVol',
      instVisible: state.instVisible || { foreign: true, trust: true, dealer: true },
      instMaEnabled: document.getElementById('instMaEnabled')?.checked ?? true,
      instMaPeriod: document.getElementById('instMaPeriod')?.value ?? '5',
    };
    const nextSnapStr = JSON.stringify(snapshot);
    if (nextSnapStr !== localStorage.getItem('dashboard_ui_view_state_v1')) {
      localStorage.setItem('dashboard_ui_view_state_v1', nextSnapStr);
    }
    if (state.klineData && state.klineData.length) {
      const nextOffsetStr = String(Math.max(0, state.klineData.length - state.viewEndIndex));
      if (nextOffsetStr !== localStorage.getItem('last_view_end_offset_v1')) {
        localStorage.setItem('last_view_end_offset_v1', nextOffsetStr);
      }
    }
  } catch (_e) {}
}

function applySavedUiViewStatePreLoad() {
  try {
    const saved = JSON.parse(localStorage.getItem('dashboard_ui_view_state_v1') || 'null');
    if (!saved || typeof saved !== 'object') return;
    state.paramDrawerOpen = Boolean(saved.paramDrawerOpen);
    document.getElementById('indicatorParamDrawer')?.classList.toggle('hidden', !state.paramDrawerOpen);
    const pArr = document.getElementById('paramDrawerArrow');
    if (pArr) pArr.textContent = state.paramDrawerOpen ? '▲' : '▼';

    state.flagshipDrawerOpen = Boolean(saved.flagshipDrawerOpen);
    document.getElementById('flagshipDrawer')?.classList.toggle('hidden', !state.flagshipDrawerOpen);
    const fArr = document.getElementById('flagshipDrawerArrow');
    if (fArr) fArr.textContent = state.flagshipDrawerOpen ? '▲' : '▼';

    state.drawDrawerOpen = Boolean(saved.drawDrawerOpen);
    document.getElementById('drawToolbarDrawer')?.classList.toggle('hidden', !state.drawDrawerOpen);
    const dArr = document.getElementById('drawToolbarArrow');
    if (dArr) dArr.textContent = state.drawDrawerOpen ? '▲' : '▼';

    if (saved.drawColor) state.drawColor = saved.drawColor;
    if (saved.drawLineWidth) state.drawLineWidth = Number(saved.drawLineWidth) || 2;
    if (saved.drawShapeSize) state.drawShapeSize = Number(saved.drawShapeSize) || 18;
    const cInp = document.getElementById('drawColorInput');
    const wInp = document.getElementById('drawWidthInput');
    const sInp = document.getElementById('drawSizeInput');
    if (cInp) cInp.value = state.drawColor;
    if (wInp) wInp.value = state.drawLineWidth;
    if (sInp) sInp.value = state.drawShapeSize;
    if (saved.drawTool) setDrawTool(saved.drawTool);

    if (saved.crosshairEnabled !== undefined) state.crosshairEnabled = Boolean(saved.crosshairEnabled);
    state.crosshairLocked = Boolean(saved.crosshairLocked);
    state.crosshairAnchor = saved.crosshairAnchor || null;
    const chBadge = document.getElementById('crosshairStatusBadge');
    if (chBadge) {
      chBadge.textContent = state.crosshairEnabled ? '十字:開' : '十字:關';
      chBadge.className = state.crosshairEnabled
        ? 'cursor-pointer px-1.5 py-0.5 rounded text-[11px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 select-none whitespace-nowrap'
        : 'cursor-pointer px-1.5 py-0.5 rounded text-[11px] bg-slate-800 text-slate-400 border border-terminal-border select-none whitespace-nowrap';
    }

    if (typeof saved.selectedXqGroupIdx === 'number') state.selectedXqGroupIdx = saved.selectedXqGroupIdx;
    if (saved.specialQuoteTab) state.specialQuoteTab = saved.specialQuoteTab;
    if (saved.instVisible && typeof saved.instVisible === 'object') {
      state.instVisible = { ...state.instVisible, ...saved.instVisible };
      ['foreign', 'trust', 'dealer'].forEach(k => {
        const btn = document.getElementById(`leg-inst-${k}`);
        if (btn) btn.classList.toggle('opacity-40', !state.instVisible[k]);
      });
    }
    const instMaChk = document.getElementById('instMaEnabled');
    const instMaPer = document.getElementById('instMaPeriod');
    if (instMaChk && saved.instMaEnabled !== undefined) instMaChk.checked = Boolean(saved.instMaEnabled);
    if (instMaPer && saved.instMaPeriod) instMaPer.value = String(saved.instMaPeriod);
  } catch (_e) {}
}

window.addEventListener('beforeunload', () => {
  saveUiViewState();
  scheduleSyncSettingsToBridge(true);
});
window.addEventListener('pagehide', () => {
  saveUiViewState();
  scheduleSyncSettingsToBridge(true);
});
let _lastTunnelRefreshCheckTs = 0;
async function refreshRemoteTunnelUrlIfChanged(force = false) {
  if (!window.location.hostname.endsWith('github.io')) return false;
  const nowTs = Date.now();
  if (!force && nowTs - _lastTunnelRefreshCheckTs < 25000) return false;
  _lastTunnelRefreshCheckTs = nowTs;
  try {
    const nextUrl = await fetchLatestRemoteTunnelUrl();
    if (!nextUrl || nextUrl === state.bridgeUrl) return false;
    state.bridgeUrl = nextUrl;
    state.bridgeReachable = true;
    const inp = document.getElementById('bridgeUrlInput');
    if (inp) inp.value = nextUrl;
    state.stockPayloadCache = {};
    state.intradayKlineCache = {};
    if (typeof connectLiveBridge === 'function') connectLiveBridge();
    if (typeof loadStockData === 'function' && state.currentStockId) {
      await loadStockData(state.currentStockId);
      if (typeof updateHeaderAndSidePanels === 'function') updateHeaderAndSidePanels();
      if (typeof renderAllCharts === 'function') renderAllCharts();
    }
    return true;
  } catch (_e) {
    return false;
  }
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') {
    saveUiViewState();
    scheduleSyncSettingsToBridge(true);
  } else if (document.visibilityState === 'visible') {
    const ok = await pollBridgeQuotesOnce(3500);
    if (!ok) {
      await refreshRemoteTunnelUrlIfChanged(false);
    }
    if (typeof rehydrateSettingsIfNewer === 'function') rehydrateSettingsIfNewer();
  }
});

function initQuickStockJumpKeyboard() {
  if (window.__quickStockJumpInited) return;
  window.__quickStockJumpInited = true;

  let boxEl = null;
  let inpEl = null;
  let listEl = null;
  let matches = [];
  let activeIdx = 0;

  const _ensureBox = () => {
    if (boxEl) return;
    boxEl = document.createElement('div');
    boxEl.id = 'quickStockJumpBox';
    boxEl.className = 'hidden fixed bottom-6 right-6 z-[10050] w-[300px] max-w-[calc(100vw-24px)] rounded-xl bg-[#0d121d]/95 backdrop-blur-md border border-sky-400/70 shadow-2xl overflow-hidden font-sans';
    boxEl.innerHTML = `
      <div class="px-3 py-1.5 bg-[#151c2c] border-b border-terminal-border/80 flex items-center justify-between text-[11px]">
        <span class="font-bold text-sky-300 tracking-wide">⌨ 快速鍵入股號換股</span>
        <span class="text-[10px] text-slate-400 font-mono">Enter 換股 · Esc 關閉</span>
      </div>
      <div class="p-2">
        <input id="quickStockJumpInput" type="text" autocomplete="off" spellcheck="false" placeholder="輸入股號或名稱（如 2330、00981A、NVDA）" class="w-full px-2.5 py-1.5 rounded-lg bg-[#080b12] border border-sky-500/60 focus:border-sky-400 focus:outline-none text-white font-mono text-sm font-bold tracking-wider uppercase" />
      </div>
      <div id="quickStockJumpList" class="max-h-[260px] overflow-y-auto px-1.5 pb-1.5 space-y-0.5 text-xs"></div>
    `;
    document.body.appendChild(boxEl);
    inpEl = boxEl.querySelector('#quickStockJumpInput');
    listEl = boxEl.querySelector('#quickStockJumpList');

    inpEl.addEventListener('input', () => {
      activeIdx = 0;
      _renderMatches(inpEl.value);
    });
    inpEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        _closeBox();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (matches.length) {
          activeIdx = (activeIdx + 1) % matches.length;
          _paintList();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (matches.length) {
          activeIdx = (activeIdx - 1 + matches.length) % matches.length;
          _paintList();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        _commitSelection();
      }
    });
    document.addEventListener('mousedown', (e) => {
      if (boxEl && !boxEl.classList.contains('hidden') && !boxEl.contains(e.target)) {
        _closeBox();
      }
    });
  };

  const _closeBox = () => {
    if (!boxEl) return;
    boxEl.classList.add('hidden');
    if (inpEl) {
      inpEl.value = '';
      inpEl.blur();
    }
    matches = [];
    activeIdx = 0;
  };

  const _buildUniverse = () => {
    const out = [];
    const seen = new Set();
    const pushItem = (code, name, market, isGlobal = false) => {
      const c = String(code || '').trim();
      if (!c || seen.has(c.toUpperCase())) return;
      seen.add(c.toUpperCase());
      out.push({ code: c, name: String(name || c), market: market || 'tse', isGlobal });
    };
    (state.marketDirectory || []).forEach(s => pushItem(s.code, s.name, s.market, s.market === 'global'));
    (state.stocksIndexList || []).forEach(s => pushItem(s.code, s.name, s.market, s.market === 'global'));
    Object.entries(state.globalQuotesMap || {}).forEach(([c, q]) => {
      if (q && typeof q === 'object') pushItem(c, q.name || c, 'global', true);
    });
    return out;
  };

  const _renderMatches = (rawQ) => {
    const q = String(rawQ || '').trim();
    const qUp = q.toUpperCase();
    if (!qUp) {
      matches = [];
      if (listEl) listEl.innerHTML = '<div class="px-2 py-2 text-[11px] text-slate-400 text-center">請輸入股號或代號後按 Enter</div>';
      return;
    }
    const univ = _buildUniverse();
    const scored = [];
    for (const item of univ) {
      const cUp = item.code.toUpperCase();
      const nUp = item.name.toUpperCase();
      let rank = 99;
      if (cUp === qUp) rank = 0;
      else if (cUp.startsWith(qUp)) rank = 1;
      else if (nUp.startsWith(qUp)) rank = 2;
      else if (cUp.includes(qUp)) rank = 3;
      else if (nUp.includes(qUp)) rank = 4;
      if (rank < 99) scored.push({ ...item, _rank: rank });
    }
    scored.sort((a, b) => (a._rank - b._rank) || (a.code.length - b.code.length) || a.code.localeCompare(b.code));
    matches = scored.slice(0, 8);
    if (activeIdx >= matches.length) activeIdx = 0;
    _paintList();
  };

  const _mktBadge = (m, isGlobal) => {
    if (isGlobal || m === 'global') return '<span class="px-1 rounded bg-violet-500/20 text-violet-300 text-[9px]">國際</span>';
    if (m === 'fut') return '<span class="px-1 rounded bg-amber-500/20 text-amber-300 text-[9px]">期</span>';
    if (m === 'idx') return '<span class="px-1 rounded bg-cyan-500/20 text-cyan-300 text-[9px]">指</span>';
    if (m === 'otc') return '<span class="px-1 rounded bg-emerald-500/20 text-emerald-300 text-[9px]">櫃</span>';
    return '<span class="px-1 rounded bg-sky-500/20 text-sky-300 text-[9px]">市</span>';
  };

  const _paintList = () => {
    if (!listEl) return;
    const rawQ = String(inpEl?.value || '').trim().toUpperCase();
    if (!matches.length) {
      listEl.innerHTML = `<div class="px-2.5 py-2 text-[11px] text-amber-300/90 text-center">按 <b class="font-mono">Enter</b> 直接查詢 <span class="font-mono font-bold text-white">${rawQ.replace(/</g, '&lt;')}</span></div>`;
      return;
    }
    listEl.innerHTML = matches.map((m, idx) => {
      const isAct = idx === activeIdx;
      return `
        <div data-qj-idx="${idx}" class="flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${isAct ? 'bg-sky-500/30 border border-sky-400/70 text-white' : 'hover:bg-slate-800/80 border border-transparent text-slate-200'}">
          <div class="flex items-center gap-2 min-w-0">
            <span class="font-mono font-bold ${isAct ? 'text-amber-300' : 'text-white'} shrink-0">${m.code}</span>
            <span class="truncate text-[11.5px]">${m.name}</span>
          </div>
          ${_mktBadge(m.market, m.isGlobal)}
        </div>`;
    }).join('');
    listEl.querySelectorAll('[data-qj-idx]').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        activeIdx = Number(el.dataset.qjIdx) || 0;
        _commitSelection();
      });
    });
  };

  const _commitSelection = () => {
    const raw = String(inpEl?.value || '').trim().toUpperCase();
    const target = matches[activeIdx] || (raw ? { code: raw, name: raw, market: /^[A-Z^]/.test(raw) ? 'global' : 'tse', isGlobal: /^[A-Z^]/.test(raw) && !['TAIEX', 'TPEX', 'FITXN*1'].includes(raw) } : null);
    _closeBox();
    if (!target || !target.code) return;
    if (target.isGlobal && typeof onQuoteRowSelect === 'function') {
      onQuoteRowSelect(target.code, 'global', target.name, true);
    } else if (typeof selectMarketStock === 'function') {
      selectMarketStock(target.code, target.market || 'tse', target.name || target.code);
    }
    if (typeof showActionToast === 'function') {
      showActionToast(`⌨ 已切換至 ${target.code} ${target.name !== target.code ? target.name : ''}`);
    }
  };

  const _hasOpenBackdropModal = () => {
    const modals = document.querySelectorAll('.fixed.inset-0:not(.hidden)');
    return modals.length > 0;
  };

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const t = e.target;
    const tag = t && t.tagName ? t.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (_hasOpenBackdropModal()) return;
    if (!/^[0-9a-zA-Z]$/.test(e.key)) return;

    e.preventDefault();
    _ensureBox();
    boxEl.classList.remove('hidden');
    inpEl.value = e.key.toUpperCase();
    activeIdx = 0;
    _renderMatches(inpEl.value);
    inpEl.focus();
    inpEl.setSelectionRange(inpEl.value.length, inpEl.value.length);
  });
}

function initCloudIdleSleepController() {
  if (window.__IS_SPLIT_CHILD_PANE || window.__cloudIdleSleepBound) return;
  window.__cloudIdleSleepBound = true;
  const IDLE_SLEEP_MS = 60 * 60 * 1000; // 60 分鐘無互動進入雲端閒置休眠，節省免費額度與記憶體
  let lastActiveTs = Date.now();

  const isCloudBridge = () => String(state.bridgeUrl || '').includes('onrender.com');

  const wakeFromIdleSleep = () => {
    lastActiveTs = Date.now();
    if (!state._cloudIdleSleeping) return;
    state._cloudIdleSleeping = false;
    const base = String(state.bridgeUrl || '').replace(/\/+$/, '');
    if (base && isCloudBridge()) {
      // 立即送出輕量 /healthz 快速喚醒雲端並恢復報價輪詢
      fetch(`${base}/healthz`, { cache: 'no-store' }).catch(() => {});
      if (typeof pollBridgeQuotesOnce === 'function') {
        pollBridgeQuotesOnce(15000, true).then(() => {
          if (typeof scheduleRemoteBridgePoll === 'function') scheduleRemoteBridgePoll();
        }).catch(() => {
          if (typeof scheduleRemoteBridgePoll === 'function') scheduleRemoteBridgePoll();
        });
      }
      if (typeof updateDataSourceBadge === 'function') updateDataSourceBadge();
    }
  };

  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(evtName => {
    window.addEventListener(evtName, wakeFromIdleSleep, { passive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wakeFromIdleSleep();
  });

  setInterval(() => {
    if (!isCloudBridge()) return;
    if (!state._cloudIdleSleeping && (Date.now() - lastActiveTs) >= IDLE_SLEEP_MS) {
      state._cloudIdleSleeping = true;
      if (typeof _bridgePollTimer !== 'undefined' && _bridgePollTimer) {
        clearTimeout(_bridgePollTimer);
        _bridgePollTimer = null;
      }
      const txt = document.getElementById('dataSourceText');
      if (txt) txt.textContent = '雲端閒置休眠(操作即喚醒)';
    }
  }, 60000);
}

async function bootstrapDashboardApp() {
  if (window.__dashboardBootstrapped) return;
  window.__dashboardBootstrapped = true;
  const isChildPane = Boolean(window.__IS_SPLIT_CHILD_PANE);
  if (typeof initSplitChildPaneRuntime === 'function') initSplitChildPaneRuntime();

  if (isChildPane) {
    // 分割子視窗極速啟動：直接沿用父視窗已解析的 Bridge URL、權限狀態、市場目錄與即時報價，免除重複探測與背景輪詢搶佔 6 連線上限
    let pState = null;
    try { pState = window.parent?.state || null; } catch (_e) {}
    const qBridge = new URLSearchParams(window.location.search).get('bridge');
    if (qBridge) {
      state.bridgeUrl = qBridge.replace(/\/+$/, '');
      state.bridgeReachable = true;
    } else if (pState?.bridgeUrl) {
      state.bridgeUrl = pState.bridgeUrl;
      state.bridgeReachable = pState.bridgeReachable !== false;
    } else {
      await resolveSmartBridgeUrl();
    }
    if (pState) {
      if (pState.bridgeStatus) state.bridgeStatus = { ...pState.bridgeStatus };
      if (pState.liveQuotesMap) state.liveQuotesMap = { ...pState.liveQuotesMap };
      if (pState.globalQuotesMap) state.globalQuotesMap = { ...pState.globalQuotesMap };
      if (Array.isArray(pState.stocksIndexList) && pState.stocksIndexList.length) {
        state.stocksIndexList = pState.stocksIndexList;
        state.stocksIndexSet = new Set(pState.stocksIndexList.map(s => s.code));
      }
      if (Array.isArray(pState.marketDirectory) && pState.marketDirectory.length) {
        state.marketDirectory = pState.marketDirectory;
        state.marketByCode = pState.marketByCode || {};
      }
    }
  } else {
    await resolveSmartBridgeUrl();
    if (typeof initDashboardAuthGate === 'function') {
      await initDashboardAuthGate();
    }
    const initialTasks = state.bridgeReachable !== false
      ? [hydrateSettingsFromBridge(), pollBridgeQuotesOnce(4000, true)]
      : [hydrateSettingsFromBridge(), Promise.resolve(false)];
    const [, initialQuoteOk] = await Promise.all(initialTasks);
    if (!initialQuoteOk && typeof pollDirectCnyesQuoteFallback === 'function') {
      await pollDirectCnyesQuoteFallback(state.currentStockId);
    }
  }
  applyLimitLampTheme();
  applyAllWidgetLayoutOrders();
  updateLayoutLockUI();
  initWidgetLayoutDragSystem();
  initFreeCardWorkspace();
  applyFreeCardRects();
  applyHeaderFreeCoords();
  renderMAControlsUI();
  renderSubSlotsUI();
  renderTimeframeConfigUI();
  if (typeof renderCrosshairStyleConfigUI === 'function') renderCrosshairStyleConfigUI();
  applySavedUiViewStatePreLoad();
  if (state.flagshipDrawerOpen) renderFlagshipDrawerUI();
  applyAllCardFontScales();
  renderElementStyleSheet();
  initElementStyleContextMenu();
  updateResetPresetMenuUI();
  Object.keys(state.tfConfigs).forEach(tf => {
    const btn = document.querySelector(`#klineTimeframeControls .tf-btn[data-tf="${tf}"]`);
    if (btn && tf.endsWith('m')) btn.textContent = `${state.tfConfigs[tf].minutes}`;
    if (btn) {
      btn.className = tf === state.klineTimeframe
        ? 'tf-btn px-1.5 py-0.5 text-[11px] font-mono bg-slate-700 text-white font-bold transition-colors'
        : 'tf-btn px-1.5 py-0.5 text-[11px] font-mono text-sky-300 hover:bg-slate-800 hover:text-white transition-colors';
    }
  });
  document.querySelectorAll('#priceAdjustControls .adj-btn').forEach(btn => {
    const active = btn.dataset.adj === state.priceAdjustMode;
    btn.className = active
      ? 'adj-btn px-1.5 py-0.5 rounded text-[11px] bg-amber-500/20 text-amber-300 font-medium'
      : 'adj-btn px-1.5 py-0.5 rounded text-[11px] text-terminal-muted hover:text-white';
  });
  renderQueryHistorySelector();
  renderWatchlistCard();
  const instSel = document.getElementById('instCardModeSelect');
  if (instSel) instSel.value = state.instCardMode;
  const globalSel = document.getElementById('globalMarketSelect');
  if (globalSel) globalSel.value = state.instCardMode === 'global' ? (state.globalQuoteCategory || 'global_stocks') : '';
  syncScreenerControlsUI();
  bindEvents();
  initQuickStockJumpKeyboard();
  if (!isChildPane || !state.marketDirectory?.length) {
    await loadStocksIndex();
  }
  await loadStockData(state.currentStockId);
  const minEnd = state.visibleCount;
  const maxEnd = state.klineData.length;
  const sliderEl = document.getElementById('timeSlider');
  if (sliderEl && maxEnd > minEnd) {
    sliderEl.value = Math.round(((state.viewEndIndex - minEnd) / (maxEnd - minEnd)) * 100);
  }
  updateHeaderAndSidePanels();
  switchChartMode(state.chartMode);
  renderAllCharts();
  if (!isChildPane) {
    switchInstCardMode(state.instCardMode);
    if (typeof applyRbacPermissionsUI === 'function') applyRbacPermissionsUI();
    connectLiveBridge();
    initCloudIdleSleepController();
    if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
  } else {
    try {
      const origin = (typeof SPLIT_MSG_ORIGIN !== 'undefined') ? SPLIT_MSG_ORIGIN : window.location.origin;
      window.parent?.postMessage({ type: 'SPLIT_CHILD_READY', paneId: window.__SPLIT_PANE_ID || 'child' }, origin);
    } catch (_e) {}
  }
  // 真實價量與字體縮放載入完成後再執行一次防重疊校正（避免開頁空白期誤判零碰撞）
  requestAnimationFrame(() => {
    if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
    if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
    if (typeof renderAllCharts === 'function') renderAllCharts();
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
    }).catch(() => {});
  }
  if (typeof renderSplitPanesWorkspace === 'function') renderSplitPanesWorkspace();
  if (typeof ensureTaiexRegimeLoaded === 'function') ensureTaiexRegimeLoaded();
  if (typeof DashboardCore !== 'undefined') {
    DashboardCore.emit('dashboard:ready', { stockId: state.currentStockId });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapDashboardApp, { once: true });
} else {
  bootstrapDashboardApp();
}
