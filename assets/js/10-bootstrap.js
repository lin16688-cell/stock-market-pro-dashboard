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

  const probeStatus = async (baseUrl, timeoutMs = 1500) => {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), timeoutMs);
      const r = await fetch(`${baseUrl}/api/status`, { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(tid);
      return r.ok;
    } catch (_e) {
      return false;
    }
  };

  // 2. 優先自動偵測本機 Bridge (127.0.0.1:8765)，即使先前存過舊 trycloudflare 網址也一律先測本機，避免本機看盤誤連過期通道
  const localUrl = 'http://127.0.0.1:8765';
  const localTimeout = window.location.hostname.endsWith('github.io') ? 700 : 1500;
  if (await probeStatus(localUrl, localTimeout)) {
    state.bridgeUrl = localUrl;
    state.bridgeReachable = true;
    const inp = document.getElementById('bridgeUrlInput');
    if (inp) inp.value = localUrl;
    return;
  }

  // 3. 若使用者自訂區域網路 Bridge，次優先探測
  if (state.bridgeUrl && state.bridgeUrl !== localUrl && !state.bridgeUrl.includes('trycloudflare.com')) {
    if (await probeStatus(state.bridgeUrl, 1500)) {
      state.bridgeReachable = true;
      return;
    }
  }

  // 4. 遠端／平板／手機端：先試本機 Cloudflare 通道（若家裡電腦有開機可享 XQ 即時），不通則自動無縫切換至 24H 雲端後端 (cloudUrl)
  try {
    const { tunnelUrl, cloudUrl } = await fetchLatestRemoteEndpoints();
    if (tunnelUrl && await probeStatus(tunnelUrl, 3000)) {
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
      // 免費雲端伺服器若剛從休眠喚醒，首次回應可能需數秒；先以 /healthz 溫和探測 12 秒
      const cloudOk = await probeStatus(cloudUrl, 12000);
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

async function bootstrapDashboardApp() {
  if (window.__dashboardBootstrapped) return;
  window.__dashboardBootstrapped = true;
  if (typeof initSplitChildPaneRuntime === 'function') initSplitChildPaneRuntime();
  await resolveSmartBridgeUrl();
  const initialTasks = state.bridgeReachable !== false
    ? [hydrateSettingsFromBridge(), pollBridgeQuotesOnce(4000, true)]
    : [Promise.resolve(false), Promise.resolve(false)];
  const [, initialQuoteOk] = await Promise.all(initialTasks);
  if (!initialQuoteOk && typeof pollDirectCnyesQuoteFallback === 'function') {
    await pollDirectCnyesQuoteFallback(state.currentStockId);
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
  await loadStocksIndex();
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
  switchInstCardMode(state.instCardMode);
  connectLiveBridge();
  if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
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
