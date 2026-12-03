/* Module: 02-settings-sync.js — Persisted settings keys, safe cross-device bridge sync, and card font scales */

const PERSISTED_SETTING_KEYS = new Set([
  'last_view_stock_v1',
  'last_chart_mode_v1',
  'kline_tf_v1',
  'kline_price_adjust_v1',
  'kline_tf_configs_v3',
  'kline_tf_min_expanded_v1',
  'last_crosshair_enabled_v1',
  'last_visible_bars_by_tf_v1',
  'last_view_end_offset_v1',
  'ma_configs_v2',
  'subchart_slots_v3',
  'flagship_main_cfg_v1',
  'limit_lamp_cfg_v1',
  'dashboard_layout_ratios_v1',
  'inst_card_mode_v1',
  'last_xq_group_idx_v1',
  'global_quote_cat_v1',
  'global_quote_orders_v1',
  'xq_group_orders_v1',
  'smart_screener_cfg_v1',
  'chart_drawings_v1',
  'stock_watchlist_v1',
  'stock_query_history_v1',
  'dashboard_ui_view_state_v1',
  'custom_default_indicator_preset_v1',
  'dashboard_card_font_scales_v1',
  'dashboard_widget_layout_v1',
  'dashboard_header_free_pos_v1',
  'dashboard_element_styles_v1',
]);
const DESKTOP_LAYOUT_ONLY_KEYS = new Set([
  'dashboard_layout_ratios_v1',
  'dashboard_card_font_scales_v1',
  'dashboard_widget_layout_v1',
  'dashboard_header_free_pos_v1',
  'dashboard_element_styles_v1',
]);
let _settingsHydrated = false;
let _settingsHydrationOk = false;
let _lastHydratedRemoteSettings = null;
let _localSettingsDirty = false;
let _bridgeSyncTimer = null;
const _origStorageSetItem = localStorage.setItem.bind(localStorage);

function isMobileViewportForLayoutSync() {
  return typeof window !== 'undefined' && window.innerWidth < 1024;
}

function collectPersistedSettingsSnapshot() {
  const settings = {};
  const mobileGuard = isMobileViewportForLayoutSync();
  PERSISTED_SETTING_KEYS.forEach(k => {
    if (mobileGuard && DESKTOP_LAYOUT_ONLY_KEYS.has(k)) {
      if (_lastHydratedRemoteSettings && typeof _lastHydratedRemoteSettings[k] === 'string') {
        settings[k] = _lastHydratedRemoteSettings[k];
      }
      return;
    }
    const val = localStorage.getItem(k);
    if (val !== null) settings[k] = val;
  });
  return {
    updatedAt: Number(localStorage.getItem('dashboard_settings_updated_at_v1') || Date.now()),
    settings,
  };
}

function scheduleSyncSettingsToBridge(immediate = false) {
  if (!_settingsHydrated || !state.bridgeUrl) return;
  if (!_settingsHydrationOk && !_localSettingsDirty) return;
  const sendNow = () => {
    try {
      const payloadStr = JSON.stringify(collectPersistedSettingsSnapshot());
      const endpoint = `${state.bridgeUrl}/api/user_settings`;
      if (immediate && navigator.sendBeacon) {
        // Use text/plain to keep cross-origin sendBeacon CORS-safelisted (no preflight rejection).
        const blob = new Blob([payloadStr], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(endpoint, blob)) return;
      }
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: payloadStr,
        keepalive: immediate,
      }).catch(() => {});
    } catch (_e) {}
  };
  if (immediate) {
    clearTimeout(_bridgeSyncTimer);
    sendNow();
    return;
  }
  clearTimeout(_bridgeSyncTimer);
  _bridgeSyncTimer = setTimeout(sendNow, 350);
}

localStorage.setItem = function(k, v) {
  const prevVal = localStorage.getItem(k);
  const nextVal = String(v);
  _origStorageSetItem(k, nextVal);
  if (_settingsHydrated && PERSISTED_SETTING_KEYS.has(k) && prevVal !== nextVal) {
    if (isMobileViewportForLayoutSync() && DESKTOP_LAYOUT_ONLY_KEYS.has(k)) {
      return;
    }
    _localSettingsDirty = true;
    _origStorageSetItem('dashboard_settings_updated_at_v1', String(Date.now()));
    scheduleSyncSettingsToBridge(false);
  }
};

function reloadStateFromLocalStorage() {
  const lsStock = localStorage.getItem('last_view_stock_v1');
  if (lsStock) state.currentStockId = lsStock;
  const lsMode = localStorage.getItem('last_chart_mode_v1');
  if (lsMode) state.chartMode = lsMode;
  const lsTf = localStorage.getItem('kline_tf_v1');
  if (lsTf) state.klineTimeframe = lsTf;
  const lsAdj = localStorage.getItem('kline_price_adjust_v1');
  if (lsAdj) state.priceAdjustMode = lsAdj;
  const lsCh = localStorage.getItem('last_crosshair_enabled_v1');
  if (lsCh !== null) state.crosshairEnabled = lsCh !== 'false';
  const lsInstMode = localStorage.getItem('inst_card_mode_v1');
  if (lsInstMode) state.instCardMode = lsInstMode;
  const lsGlobCat = localStorage.getItem('global_quote_cat_v1');
  if (lsGlobCat) state.globalQuoteCategory = lsGlobCat;
  try {
    const sGo = JSON.parse(localStorage.getItem('global_quote_orders_v1') || 'null');
    if (sGo && typeof sGo === 'object') state.globalQuoteOrders = sGo;
  } catch (_e) {}
  try {
    const sXo = JSON.parse(localStorage.getItem('xq_group_orders_v1') || 'null');
    if (sXo && typeof sXo === 'object') state.xqGroupOrders = sXo;
  } catch (_e) {}
  try {
    const sSc = JSON.parse(localStorage.getItem('smart_screener_cfg_v1') || 'null');
    if (sSc && typeof sSc === 'object') {
      state.smartScreener = {
        ...state.smartScreener,
        ...sSc,
        conditions: Array.isArray(sSc.conditions) ? sSc.conditions : [],
      };
    }
  } catch (_e) {}
  const lsXqIdx = localStorage.getItem('last_xq_group_idx_v1');
  if (lsXqIdx !== null) state.selectedXqGroupIdx = Math.max(0, parseInt(lsXqIdx, 10) || 0);
  try {
    const tfCfg = JSON.parse(localStorage.getItem('kline_tf_configs_v3') || 'null');
    if (tfCfg && typeof tfCfg === 'object') {
      Object.keys(DEFAULT_TF_CONFIGS).forEach(k => {
        state.tfConfigs[k] = { ...DEFAULT_TF_CONFIGS[k], ...(tfCfg[k] || {}) };
      });
      migrateMinuteDefaultBarsOnce(state.tfConfigs);
    }
  } catch (_e) {}
  try {
    const savedMA = JSON.parse(localStorage.getItem('ma_configs_v2') || 'null');
    if (Array.isArray(savedMA) && savedMA.length === 4) {
      state.maConfigs = savedMA.map((m, i) => ({ ...DEFAULT_PARAMS.maConfigs[i], ...m }));
    }
  } catch (_e) {}
  try {
    const savedSub = JSON.parse(localStorage.getItem('subchart_slots_v3') || 'null');
    if (Array.isArray(savedSub) && savedSub.length === 3 && savedSub.every(s => s && ['vol', 'macd', 'rsi', 'tower', 'bbp_rsi', 'rs_macd'].includes(s.type))) {
      state.subSlots = savedSub.map((s, i) => {
        const merged = { ...DEFAULT_SUB_SLOT(), ...DEFAULT_PARAMS.subSlots[i], ...s };
        if (!['auto', '1D', '1W', '1M'].includes(merged.tfLevel)) merged.tfLevel = 'auto';
        return merged;
      });
    }
  } catch (_e) {}
  try {
    const savedFlag = JSON.parse(localStorage.getItem('flagship_main_cfg_v1') || 'null');
    if (savedFlag && typeof savedFlag === 'object') {
      state.flagshipCfg = normalizeFlagshipCfg(savedFlag);
      if (!savedFlag._kdjXqParityV1) {
        _origStorageSetItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
      }
    }
  } catch (_e) {}
  try {
    const savedLamp = JSON.parse(localStorage.getItem('limit_lamp_cfg_v1') || 'null');
    if (savedLamp && typeof savedLamp === 'object') {
      state.limitLampCfg = normalizeLimitLampCfg(savedLamp);
      applyLimitLampTheme();
    }
  } catch (_e) {}
  try {
    const savedRatios = JSON.parse(localStorage.getItem('dashboard_layout_ratios_v1') || 'null');
    if (savedRatios && typeof savedRatios === 'object') {
      const curChartH = Array.isArray(savedRatios.chartHeights) ? savedRatios.chartHeights : [0.50, 0.16, 0.17, 0.17];
      state.layoutRatios = {
        ...(state.layoutRatios || {}),
        ...savedRatios,
        chartHeights: curChartH,
        customCardSizes: (savedRatios.customCardSizes && typeof savedRatios.customCardSizes === 'object') ? savedRatios.customCardSizes : {},
        freeCardRects: (typeof normalizeFreeCardRects === 'function')
          ? normalizeFreeCardRects(savedRatios.freeCardRects)
          : (savedRatios.freeCardRects || state.layoutRatios?.freeCardRects),
      };
    }
  } catch (_e) {}
  try {
    const savedDrw = JSON.parse(localStorage.getItem('chart_drawings_v1') || 'null');
    if (savedDrw && typeof savedDrw === 'object') state.chartDrawings = savedDrw;
  } catch (_e) {}
  try {
    const savedWl = JSON.parse(localStorage.getItem('stock_watchlist_v1') || 'null');
    if (Array.isArray(savedWl)) state.watchlist = savedWl;
  } catch (_e) {}
  try {
    const savedQh = JSON.parse(localStorage.getItem('stock_query_history_v1') || 'null');
    if (Array.isArray(savedQh)) state.queryHistory = savedQh.slice(0, 150);
  } catch (_e) {}
  try {
    const savedFs = JSON.parse(localStorage.getItem('dashboard_card_font_scales_v1') || 'null');
    if (savedFs && typeof savedFs === 'object') {
      state.cardFontScales = savedFs;
      applyAllCardFontScales();
    }
  } catch (_e) {}
  try {
    const savedWlLayout = JSON.parse(localStorage.getItem('dashboard_widget_layout_v1') || 'null');
    if (savedWlLayout && typeof savedWlLayout === 'object' && !Array.isArray(savedWlLayout)) {
      state.widgetLayoutOrders = savedWlLayout;
      if (typeof applyAllWidgetLayoutOrders === 'function') applyAllWidgetLayoutOrders();
    }
  } catch (_e) {}
  try {
    const savedHdrFree = JSON.parse(localStorage.getItem('dashboard_header_free_pos_v1') || 'null');
    state.headerFreeCoords = (savedHdrFree && typeof savedHdrFree === 'object' && !Array.isArray(savedHdrFree)) ? savedHdrFree : null;
    if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
  } catch (_e) {}
  try {
    const savedElStyles = JSON.parse(localStorage.getItem('dashboard_element_styles_v1') || '{}');
    state.elementStyles = (savedElStyles && typeof savedElStyles === 'object' && !Array.isArray(savedElStyles)) ? savedElStyles : {};
    if (typeof renderElementStyleSheet === 'function') renderElementStyleSheet();
  } catch (_e) {}
}

const ALL_FONT_SCALE_CARDS = ['headerBar', 'headerMetricsCard', 'leftChartSection', 'rightCard0', 'rightCard1', 'rightCard2'];

function getCardFontScale(cardKey) {
  const v = Number(state.cardFontScales?.[cardKey]);
  return Number.isFinite(v) && v >= 0.65 && v <= 1.85 ? v : 1;
}

function cPx(cardKey, basePx) {
  return Math.round(basePx * getCardFontScale(cardKey) * 10) / 10;
}

function applyCardFontScaleUI(cardKey) {
  const scale = getCardFontScale(cardKey);
  const cardEl = document.querySelector(`[data-fs-card="${cardKey}"]`);
  if (cardEl) cardEl.style.setProperty('--fs', String(scale));
  document.querySelectorAll(`[data-fs-badge="${cardKey}"]`).forEach(badge => {
    const pct = Math.round(scale * 100);
    badge.textContent = `${pct}%`;
    const alwaysShow = badge.hasAttribute('data-fs-badge-always');
    badge.classList.toggle('hidden', !alwaysShow && pct === 100);
  });
}

function applyAllCardFontScales() {
  ALL_FONT_SCALE_CARDS.forEach(applyCardFontScaleUI);
}

function adjustCardFont(cardKey, delta) {
  const cur = getCardFontScale(cardKey);
  const next = delta === 0
    ? 1
    : Math.max(0.7, Math.min(1.8, Math.round((cur + delta * 0.1) * 10) / 10));
  state.cardFontScales = state.cardFontScales || {};
  if (next === 1) delete state.cardFontScales[cardKey];
  else state.cardFontScales[cardKey] = next;
  localStorage.setItem('dashboard_card_font_scales_v1', JSON.stringify(state.cardFontScales));
  applyCardFontScaleUI(cardKey);
  if (cardKey === 'headerBar' || cardKey === 'headerMetricsCard') {
    applyLayoutRatios();
    if (typeof applyHeaderFreeCoords === 'function' && state.headerFreeCoords) applyHeaderFreeCoords();
    requestAnimationFrame(() => renderAllCharts());
  } else if (cardKey === 'leftChartSection') {
    renderMainFinancialChart();
  } else if (cardKey === 'rightCard0') {
    renderInstitutionalChart();
  } else if (cardKey === 'rightCard1') {
    renderMarginChart();
    renderRightIntradayChart();
  } else if (cardKey === 'rightCard2') {
    renderProfitabilityChart();
    renderRightTickTape();
  }
  if (typeof showActionToast === 'function') {
    const nameMap = {
      headerBar: '頂部選單區',
      headerMetricsCard: '上方報價卡',
      leftChartSection: '主圖卡片',
      rightCard0: '右側報價/選股卡',
      rightCard1: '右側信用/走勢卡',
      rightCard2: '右側三率/明細卡',
    };
    showActionToast(`已調整${nameMap[cardKey] || '卡片'}字體大小：${Math.round(next * 100)}%`);
  }
}

function adjustAllCardFonts(delta) {
  state.cardFontScales = state.cardFontScales || {};
  let refPct = 100;
  ALL_FONT_SCALE_CARDS.forEach(k => {
    const cur = getCardFontScale(k);
    const next = delta === 0
      ? 1
      : Math.max(0.7, Math.min(1.8, Math.round((cur + delta * 0.1) * 10) / 10));
    if (next === 1) delete state.cardFontScales[k];
    else state.cardFontScales[k] = next;
    refPct = Math.round(next * 100);
  });
  localStorage.setItem('dashboard_card_font_scales_v1', JSON.stringify(state.cardFontScales));
  applyAllCardFontScales();
  applyLayoutRatios();
  if (typeof applyHeaderFreeCoords === 'function' && state.headerFreeCoords) applyHeaderFreeCoords();
  requestAnimationFrame(() => renderAllCharts());
  if (typeof showActionToast === 'function') {
    showActionToast(delta === 0 ? '已還原全區字體為 100%' : `已同步調整全區字體（約 ${refPct}%）`);
  }
}

async function hydrateSettingsFromBridge() {
  if (!state.bridgeUrl) {
    _settingsHydrated = true;
    return;
  }
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4500);
    const resp = await fetch(`${state.bridgeUrl}/api/user_settings`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(tid);
    if (resp.ok) {
      _settingsHydrationOk = true;
      const data = await resp.json();
      const remoteTs = Number(data?.updatedAt || 0);
      const remoteSettings = data?.settings;
      if (remoteSettings && typeof remoteSettings === 'object') {
        _lastHydratedRemoteSettings = { ...remoteSettings };
      }
      const localTs = Number(localStorage.getItem('dashboard_settings_updated_at_v1') || 0);
      const localEmpty = !localStorage.getItem('dashboard_ui_view_state_v1') && !localStorage.getItem('last_view_stock_v1');
      if (remoteSettings && typeof remoteSettings === 'object' && remoteTs > 0 && (localEmpty || remoteTs > localTs)) {
        PERSISTED_SETTING_KEYS.forEach(k => {
          if (typeof remoteSettings[k] === 'string') {
            _origStorageSetItem(k, remoteSettings[k]);
          }
        });
        _origStorageSetItem('dashboard_settings_updated_at_v1', String(remoteTs));
        reloadStateFromLocalStorage();
      } else if (localTs > remoteTs && !isMobileViewportForLayoutSync()) {
        _settingsHydrated = true;
        _localSettingsDirty = true;
        scheduleSyncSettingsToBridge(true);
        return;
      }
    }
  } catch (_e) {}
  _settingsHydrated = true;
  try {
    const lsFlag = JSON.parse(localStorage.getItem('flagship_main_cfg_v1') || 'null');
    if (lsFlag && typeof lsFlag === 'object' && !lsFlag._kdjXqParityV1) {
      localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
    }
  } catch (_e) {}
}

async function rehydrateSettingsIfNewer() {
  if (!_settingsHydrated || !state.bridgeUrl) return;
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 3000);
    const resp = await fetch(`${state.bridgeUrl}/api/user_settings`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(tid);
    if (!resp.ok) return;
    _settingsHydrationOk = true;
    const data = await resp.json();
    const remoteTs = Number(data?.updatedAt || 0);
    const remoteSettings = data?.settings;
    const localTs = Number(localStorage.getItem('dashboard_settings_updated_at_v1') || 0);
    if (remoteSettings && typeof remoteSettings === 'object') {
      _lastHydratedRemoteSettings = { ...remoteSettings };
      if (remoteTs > localTs) {
        PERSISTED_SETTING_KEYS.forEach(k => {
          if (typeof remoteSettings[k] === 'string') {
            _origStorageSetItem(k, remoteSettings[k]);
          }
        });
        _origStorageSetItem('dashboard_settings_updated_at_v1', String(remoteTs));
        reloadStateFromLocalStorage();
        if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
        if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
        if (typeof renderAllCharts === 'function') renderAllCharts();
      }
    }
  } catch (_e) {}
}
