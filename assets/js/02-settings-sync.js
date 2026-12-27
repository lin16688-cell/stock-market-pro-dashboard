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
  'main_chart_vis_cfg_v1',
  'crosshair_style_cfg_v1',
  'backtest_end_line_cfg_v1',
  'chart_tag_style_cfg_v1',
  'chart_trade_lamp_cfg_v1',
  'limit_lamp_cfg_v1',
  'trade_score_cfg_v1',
  'trade_signal_badge_cfg_v1',
  'version_info_badge_cfg_v1',
  'best_ma_badge_style_v1',
  'trade_advice_modal_cfg_v1',
  'chart_split_panes_cfg_v1',
  'dashboard_layout_ratios_v1',
  'inst_card_mode_v1',
  'last_xq_group_idx_v1',
  'global_quote_cat_v1',
  'global_quote_orders_v1',
  'xq_group_orders_v1',
  'smart_screener_cfg_v1',
  'invest_report_pdf_cfg_v1',
  'chart_drawings_v1',
  'stock_watchlist_v1',
  'stock_query_history_v1',
  'dashboard_ui_view_state_v1',
  'custom_default_indicator_preset_v1',
  'dashboard_card_font_scales_v1',
  'dashboard_widget_layout_v1',
  'dashboard_header_free_pos_v1',
  'dashboard_lock_btn_pos_v1',
  'dashboard_element_styles_v1',
]);
const DESKTOP_LAYOUT_ONLY_KEYS = new Set([
  'dashboard_layout_ratios_v1',
  'dashboard_card_font_scales_v1',
  'dashboard_widget_layout_v1',
  'dashboard_header_free_pos_v1',
  'dashboard_lock_btn_pos_v1',
  'dashboard_element_styles_v1',
]);
let _settingsHydrated = false;
let _settingsHydrationOk = false;
let _lastHydratedRemoteSettings = null;
let _localSettingsDirty = false;
let _bridgeSyncTimer = null;
let _lastSyncedSettingsJson = '';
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
  if (window.__IS_SPLIT_CHILD_PANE) return;
  if (!_settingsHydrated || !state.bridgeUrl) return;
  if (!_settingsHydrationOk && !_localSettingsDirty) return;
  const sendNow = () => {
    _bridgeSyncTimer = null;
    try {
      const snap = collectPersistedSettingsSnapshot();
      const settingsOnlyJson = JSON.stringify(snap.settings);
      if (!immediate && settingsOnlyJson === _lastSyncedSettingsJson) return;
      _lastSyncedSettingsJson = settingsOnlyJson;
      const payloadStr = JSON.stringify(snap);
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
    _bridgeSyncTimer = null;
    sendNow();
    return;
  }
  clearTimeout(_bridgeSyncTimer);
  _bridgeSyncTimer = setTimeout(sendNow, 600);
}

let _lastLocalEditTs = 0;
localStorage.setItem = function(k, v) {
  const prevVal = localStorage.getItem(k);
  const nextVal = String(v);
  _origStorageSetItem(k, nextVal);
  if (_settingsHydrated && PERSISTED_SETTING_KEYS.has(k) && prevVal !== nextVal) {
    if (isMobileViewportForLayoutSync() && DESKTOP_LAYOUT_ONLY_KEYS.has(k)) {
      return;
    }
    _localSettingsDirty = true;
    _lastLocalEditTs = Date.now();
    _origStorageSetItem('dashboard_settings_updated_at_v1', String(_lastLocalEditTs));
    scheduleSyncSettingsToBridge(false);
  }
};

let _cachedCloudMirrorUrl = null;
async function syncSettingsToCloudMirror(snapOverride = null) {
  if (window.__IS_SPLIT_CHILD_PANE) return;
  try {
    if (_cachedCloudMirrorUrl === null) {
      _cachedCloudMirrorUrl = '';
      const r = await fetch(`./data/tunnel_url.json?t=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        if (typeof j?.cloudUrl === 'string' && j.cloudUrl.startsWith('https://')) {
          _cachedCloudMirrorUrl = j.cloudUrl.replace(/\/+$/, '');
        }
      }
    }
    const cloudUrl = _cachedCloudMirrorUrl;
    if (!cloudUrl) return;
    if (state.bridgeUrl && state.bridgeUrl.replace(/\/+$/, '') === cloudUrl) return;
    const snap = snapOverride || collectPersistedSettingsSnapshot();
    fetch(`${cloudUrl}/api/user_settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(snap),
    }).catch(() => {});
  } catch (_e) {}
}

function applyDefaultPresetSnapshotToStorage(preset) {
  if (!preset || typeof preset !== 'object') return false;
  const mobileGuard = isMobileViewportForLayoutSync();
  const putJson = (key, val) => {
    if (val === undefined || val === null) return;
    if (mobileGuard && DESKTOP_LAYOUT_ONLY_KEYS.has(key)) return;
    _origStorageSetItem(key, typeof val === 'string' ? val : JSON.stringify(val));
  };
  if (Array.isArray(preset.maConfigs)) putJson('ma_configs_v2', preset.maConfigs);
  if (Array.isArray(preset.subSlots)) putJson('subchart_slots_v3', preset.subSlots);
  if (preset.flagshipCfg && typeof preset.flagshipCfg === 'object') putJson('flagship_main_cfg_v1', preset.flagshipCfg);
  if (preset.tfConfigs && typeof preset.tfConfigs === 'object') putJson('kline_tf_configs_v3', preset.tfConfigs);
  if (preset.layoutRatios && typeof preset.layoutRatios === 'object') putJson('dashboard_layout_ratios_v1', preset.layoutRatios);
  if (preset.widgetLayoutOrders && typeof preset.widgetLayoutOrders === 'object') putJson('dashboard_widget_layout_v1', preset.widgetLayoutOrders);
  if (preset.cardFontScales && typeof preset.cardFontScales === 'object') putJson('dashboard_card_font_scales_v1', preset.cardFontScales);
  if (preset.headerFreeCoords !== undefined && !mobileGuard) {
    if (preset.headerFreeCoords) _origStorageSetItem('dashboard_header_free_pos_v1', JSON.stringify(preset.headerFreeCoords));
    else localStorage.removeItem('dashboard_header_free_pos_v1');
  }
  if (preset.lockBtnPos !== undefined && !mobileGuard) {
    if (preset.lockBtnPos) _origStorageSetItem('dashboard_lock_btn_pos_v1', JSON.stringify(preset.lockBtnPos));
    else localStorage.removeItem('dashboard_lock_btn_pos_v1');
  }
  if (preset.elementStyles && typeof preset.elementStyles === 'object') putJson('dashboard_element_styles_v1', preset.elementStyles);
  if (preset.tradeScoreCfg && typeof preset.tradeScoreCfg === 'object') putJson('trade_score_cfg_v1', preset.tradeScoreCfg);
  if (preset.tradeSignalBadgeCfg && typeof preset.tradeSignalBadgeCfg === 'object') putJson('trade_signal_badge_cfg_v1', preset.tradeSignalBadgeCfg);
  if (preset.mainChartVis && typeof preset.mainChartVis === 'object') putJson('main_chart_vis_cfg_v1', preset.mainChartVis);
  if (preset.chartTradeLampCfg && typeof preset.chartTradeLampCfg === 'object') putJson('chart_trade_lamp_cfg_v1', preset.chartTradeLampCfg);
  if (preset.bestMaBadgeStyle && typeof preset.bestMaBadgeStyle === 'object') putJson('best_ma_badge_style_v1', preset.bestMaBadgeStyle);
  if (preset.versionInfoBadgeCfg && typeof preset.versionInfoBadgeCfg === 'object') putJson('version_info_badge_cfg_v1', preset.versionInfoBadgeCfg);
  if (preset.crosshairStyle && typeof preset.crosshairStyle === 'object') putJson('crosshair_style_cfg_v1', preset.crosshairStyle);
  if (preset.chartTagStyle && typeof preset.chartTagStyle === 'object') putJson('chart_tag_style_cfg_v1', preset.chartTagStyle);
  if (preset.limitLampCfg && typeof preset.limitLampCfg === 'object') putJson('limit_lamp_cfg_v1', preset.limitLampCfg);
  if (preset.backtestEndLineCfg && typeof preset.backtestEndLineCfg === 'object') putJson('backtest_end_line_cfg_v1', preset.backtestEndLineCfg);
  if (preset.priceAdjustMode) _origStorageSetItem('kline_price_adjust_v1', String(preset.priceAdjustMode));
  if (preset.visibleBarsMap && typeof preset.visibleBarsMap === 'object') putJson('last_visible_bars_by_tf_v1', preset.visibleBarsMap);
  if (preset.crosshairTooltipPos !== undefined) {
    if (preset.crosshairTooltipPos) _origStorageSetItem('crosshair_tooltip_pos_v1', JSON.stringify(preset.crosshairTooltipPos));
    else localStorage.removeItem('crosshair_tooltip_pos_v1');
  }
  _origStorageSetItem('custom_default_indicator_preset_v1', JSON.stringify(preset));
  if (Number(preset.savedAt) > 0) {
    _origStorageSetItem('applied_default_preset_ts_v1', String(Number(preset.savedAt)));
  }
  return true;
}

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
    if (Array.isArray(savedSub) && savedSub.length === 3 && savedSub.every(s => s && ['vol', 'macd', 'rsi', 'tower', 'bbp_rsi', 'rs_macd', 'exceed_charge', 'kd_st_filter'].includes(s.type))) {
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
      if (!savedFlag._kdjXqParityV1 || !savedFlag._mtf3kStrictV2) {
        _origStorageSetItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
      }
    }
  } catch (_e) {}
  try {
    const savedBmStyle = JSON.parse(localStorage.getItem('best_ma_badge_style_v1') || 'null');
    if (savedBmStyle && typeof savedBmStyle === 'object') {
      state.bestMaBadgeStyle = savedBmStyle;
      if (typeof refreshBestMaBadgeLayout === 'function') refreshBestMaBadgeLayout();
    }
  } catch (_e) {}
  try {
    const savedTagStyle = JSON.parse(localStorage.getItem('chart_tag_style_cfg_v1') || 'null');
    if (savedTagStyle && typeof savedTagStyle === 'object' && typeof normalizeChartTagStyle === 'function') {
      state.chartTagStyle = normalizeChartTagStyle(savedTagStyle);
    }
  } catch (_e) {}
  try {
    const savedTradeLamp = JSON.parse(localStorage.getItem('chart_trade_lamp_cfg_v1') || 'null');
    if (savedTradeLamp && typeof savedTradeLamp === 'object' && typeof normalizeChartTradeLampCfg === 'function') {
      state.chartTradeLampCfg = normalizeChartTradeLampCfg(savedTradeLamp);
    }
  } catch (_e) {}
  try {
    const savedChStyle = JSON.parse(localStorage.getItem('crosshair_style_cfg_v1') || 'null');
    if (savedChStyle && typeof savedChStyle === 'object' && typeof normalizeCrosshairStyle === 'function') {
      state.crosshairStyle = normalizeCrosshairStyle(savedChStyle);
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
    const savedTs = JSON.parse(localStorage.getItem('trade_score_cfg_v1') || 'null');
    if (savedTs && typeof savedTs === 'object') {
      state.tradeScoreCfg = normalizeTradeScoreCfg(savedTs);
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
    const savedMainVis = JSON.parse(localStorage.getItem('main_chart_vis_cfg_v1') || 'null');
    if (savedMainVis && typeof savedMainVis === 'object' && typeof normalizeMainChartVis === 'function') {
      state.mainChartVis = normalizeMainChartVis(savedMainVis);
      if (typeof updateMainVisBtnBadge === 'function') updateMainVisBtnBadge();
    }
  } catch (_e) {}
  try {
    const savedTsBadge = JSON.parse(localStorage.getItem('trade_signal_badge_cfg_v1') || 'null');
    if (savedTsBadge && typeof savedTsBadge === 'object') {
      state.tradeSignalBadgeCfg = (typeof normalizeTradeSignalBadgeCfg === 'function')
        ? normalizeTradeSignalBadgeCfg(savedTsBadge)
        : savedTsBadge;
      if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
    }
  } catch (_e) {}
  try {
    const savedVerBadge = JSON.parse(localStorage.getItem('version_info_badge_cfg_v1') || 'null');
    if (savedVerBadge && typeof savedVerBadge === 'object') {
      state.versionInfoBadgeCfg = (typeof normalizeVersionInfoBadgeCfg === 'function')
        ? normalizeVersionInfoBadgeCfg(savedVerBadge)
        : savedVerBadge;
      if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
    }
  } catch (_e) {}
  try {
    const savedAdvModal = JSON.parse(localStorage.getItem('trade_advice_modal_cfg_v1') || 'null');
    if (savedAdvModal && typeof savedAdvModal === 'object') {
      state.tradeAdviceModalCfg = savedAdvModal;
    }
  } catch (_e) {}
  try {
    const savedElStyles = JSON.parse(localStorage.getItem('dashboard_element_styles_v1') || '{}');
    state.elementStyles = (savedElStyles && typeof savedElStyles === 'object' && !Array.isArray(savedElStyles)) ? savedElStyles : {};
    if (typeof renderElementStyleSheet === 'function') renderElementStyleSheet();
  } catch (_e) {}
  if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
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
  const rawScale = getCardFontScale(cardKey);
  // 僅在手機／平板直向或純觸控平板時自動溫和限縮字級；桌機（含 XQ 內嵌瀏覽器 >=1024px）完整保留使用者原設定字級，確保排版一致性
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const isPureTouch = typeof isPureTouchTabletViewport === 'function' && isPureTouchTabletViewport();
  const effScale = vw < 768
    ? Math.max(0.85, Math.min(1.05, rawScale))
    : (vw < 1024
      ? Math.max(0.85, Math.min(1.12, rawScale))
      : (isPureTouch ? Math.max(0.85, Math.min(1.18, rawScale)) : rawScale));
  const cardEl = document.querySelector(`[data-fs-card="${cardKey}"]`);
  if (cardEl) cardEl.style.setProperty('--fs', String(effScale));
  document.querySelectorAll(`[data-fs-badge="${cardKey}"]`).forEach(badge => {
    const pct = Math.round(rawScale * 100);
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
  const localEmpty = !localStorage.getItem('dashboard_ui_view_state_v1') && !localStorage.getItem('last_view_stock_v1');
  let remotePreset = null;
  let hydratedFromBridge = false;

  if (state.bridgeUrl) {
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
          _lastSyncedSettingsJson = JSON.stringify(remoteSettings);
          if (typeof remoteSettings.custom_default_indicator_preset_v1 === 'string') {
            try {
              const parsed = JSON.parse(remoteSettings.custom_default_indicator_preset_v1);
              if (parsed && typeof parsed === 'object' && Number(parsed.savedAt) > 0) {
                remotePreset = parsed;
              }
            } catch (_e) {}
          }
        }
        const localTs = Number(localStorage.getItem('dashboard_settings_updated_at_v1') || 0);
        if (remoteSettings && typeof remoteSettings === 'object' && remoteTs > 0 && (localEmpty || remoteTs > localTs)) {
          PERSISTED_SETTING_KEYS.forEach(k => {
            if (typeof remoteSettings[k] === 'string') {
              _origStorageSetItem(k, remoteSettings[k]);
            }
          });
          _origStorageSetItem('dashboard_settings_updated_at_v1', String(remoteTs));
          if (remotePreset && Number(remotePreset.savedAt) > 0) {
            _origStorageSetItem('applied_default_preset_ts_v1', String(Number(remotePreset.savedAt)));
          }
          reloadStateFromLocalStorage();
          hydratedFromBridge = true;
        } else if (localTs > remoteTs && !isMobileViewportForLayoutSync()) {
          _settingsHydrated = true;
          _localSettingsDirty = true;
          scheduleSyncSettingsToBridge(true);
        }
      }
    } catch (_e) {}
  }

  // 檢查靜態預設檔 (./data/default_user_preset.json) 與遠端最新「新設定預設值」：
  // 確保外部電腦／全新瀏覽器（即使連到雲端後端或舊快取）皆能自動套用最新儲存之預設介面
  let staticPreset = null;
  try {
    const ctrl2 = new AbortController();
    const tid2 = setTimeout(() => ctrl2.abort(), 3000);
    const r2 = await fetch(`./data/default_user_preset.json?t=${Date.now()}`, { signal: ctrl2.signal, cache: 'no-store' });
    clearTimeout(tid2);
    if (r2.ok) {
      const j2 = await r2.json();
      if (j2 && typeof j2 === 'object' && Number(j2.savedAt) > 0) {
        staticPreset = j2;
      }
    }
  } catch (_e) {}

  let localPresetSavedAt = 0;
  try {
    const lp = JSON.parse(localStorage.getItem('custom_default_indicator_preset_v1') || 'null');
    if (lp && typeof lp === 'object') localPresetSavedAt = Number(lp.savedAt || 0);
  } catch (_e) {}
  const lastAppliedTs = Math.max(
    Number(localStorage.getItem('applied_default_preset_ts_v1') || 0),
    localPresetSavedAt
  );

  let bestPreset = null;
  if (remotePreset && staticPreset) {
    bestPreset = Number(remotePreset.savedAt) >= Number(staticPreset.savedAt) ? remotePreset : staticPreset;
  } else {
    bestPreset = remotePreset || staticPreset;
  }

  if (bestPreset && Number(bestPreset.savedAt) > 0) {
    const bestTs = Number(bestPreset.savedAt);
    if (bestTs > lastAppliedTs || (localEmpty && !hydratedFromBridge)) {
      applyDefaultPresetSnapshotToStorage(bestPreset);
      _origStorageSetItem('dashboard_settings_updated_at_v1', String(Math.max(bestTs, Number(localStorage.getItem('dashboard_settings_updated_at_v1') || 0))));
      reloadStateFromLocalStorage();
    }
  }

  _settingsHydrated = true;
  try {
    const lsFlag = JSON.parse(localStorage.getItem('flagship_main_cfg_v1') || 'null');
    if (lsFlag && typeof lsFlag === 'object' && (!lsFlag._kdjXqParityV1 || !lsFlag._mtf3kStrictV2)) {
      localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
    }
  } catch (_e) {}
}

function applySyncedIndicatorAndLayoutUI() {
  const activeEl = document.activeElement;
  const paramDrawerEl = document.getElementById('indicatorParamDrawer');
  const flagDrawerEl = document.getElementById('flagshipDrawer');
  const editingParamDrawer = Boolean(activeEl && paramDrawerEl && paramDrawerEl.contains(activeEl) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName));
  const editingFlagDrawer = Boolean(activeEl && flagDrawerEl && flagDrawerEl.contains(activeEl) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName));

  if (typeof applyLimitLampTheme === 'function') applyLimitLampTheme();
  if (!editingParamDrawer) {
    if (typeof renderMAControlsUI === 'function') renderMAControlsUI();
    if (typeof renderSubSlotsUI === 'function') renderSubSlotsUI();
    if (typeof renderTimeframeConfigUI === 'function') renderTimeframeConfigUI();
    if (typeof renderCrosshairStyleConfigUI === 'function') renderCrosshairStyleConfigUI();
  }
  if (!editingFlagDrawer && typeof renderFlagshipDrawerUI === 'function' && state.flagshipDrawerOpen) {
    const prevScroll = flagDrawerEl ? flagDrawerEl.scrollTop : 0;
    renderFlagshipDrawerUI();
    if (flagDrawerEl) flagDrawerEl.scrollTop = prevScroll;
  }
  if (typeof renderRsMacdCondModalGrid === 'function') {
    const rsModal = document.getElementById('rsMacdCondModal');
    if (rsModal && !rsModal.classList.contains('hidden')) renderRsMacdCondModalGrid();
  }
  if (typeof syncScreenerControlsUI === 'function') syncScreenerControlsUI();
  if (typeof renderScreenerCondModalGrid === 'function') {
    const scModal = document.getElementById('screenerCondModal');
    if (scModal && !scModal.classList.contains('hidden')) renderScreenerCondModalGrid();
  }
  if (state.flagshipCfg?.enableSystem && state.flagshipCfg?.enableMtf3K && typeof ensureMtf3KData === 'function') {
    ensureMtf3KData(state.currentStockId);
  }
  if (typeof recalculateIndicators === 'function') recalculateIndicators();
  if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
  if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
  if (typeof updateHeaderAndSidePanels === 'function') updateHeaderAndSidePanels();
  if (typeof renderAllCharts === 'function') renderAllCharts();
}

// 即時跨分頁／跨裝置同步時保留各分頁當下檢視的個股與週期，避免 1D/60m 資料錯位
function reloadLiveSyncedSettingsPreserveView() {
  const keepStock = state.currentStockId;
  const keepTf = state.klineTimeframe;
  const keepMode = state.chartMode;
  const keepAdj = state.priceAdjustMode;
  const keepInstMode = state.instCardMode;
  reloadStateFromLocalStorage();
  if (keepStock) state.currentStockId = keepStock;
  if (keepTf) state.klineTimeframe = keepTf;
  if (keepMode) state.chartMode = keepMode;
  if (keepAdj) state.priceAdjustMode = keepAdj;
  if (keepInstMode) state.instCardMode = keepInstMode;
}

let _rehydrateInFlight = false;
let _lastAppliedRemoteSettingsTs = 0;
async function rehydrateSettingsIfNewer() {
  if (window.__IS_SPLIT_CHILD_PANE) return;
  if (!_settingsHydrated || !state.bridgeUrl || _rehydrateInFlight) return;
  if (_bridgeSyncTimer !== null || (Date.now() - _lastLocalEditTs) < 600) return;
  _rehydrateInFlight = true;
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
    const localTs = Math.max(_lastAppliedRemoteSettingsTs, Number(localStorage.getItem('dashboard_settings_updated_at_v1') || 0));
    if (remoteSettings && typeof remoteSettings === 'object') {
      _lastHydratedRemoteSettings = { ...remoteSettings };
      if (remoteTs > localTs) {
        _lastAppliedRemoteSettingsTs = remoteTs;
        let anyDiff = false;
        PERSISTED_SETTING_KEYS.forEach(k => {
          if (typeof remoteSettings[k] === 'string') {
            if (localStorage.getItem(k) !== remoteSettings[k]) anyDiff = true;
            _origStorageSetItem(k, remoteSettings[k]);
          }
        });
        _origStorageSetItem('dashboard_settings_updated_at_v1', String(remoteTs));
        if (anyDiff) {
          reloadLiveSyncedSettingsPreserveView();
          applySyncedIndicatorAndLayoutUI();
        }
      }
    }
  } catch (_e) {
  } finally {
    _rehydrateInFlight = false;
  }
}

// 同瀏覽器多分頁即時同步：僅同步指標／版面等實質設定，排除分割子視窗與單純捲動/切換檢視鍵，並防抖避免畫面閃跳
const STORAGE_SYNC_IGNORE_KEYS = new Set([
  'dashboard_settings_updated_at_v1',
  'last_view_stock_v1',
  'last_chart_mode_v1',
  'kline_tf_v1',
  'last_view_end_offset_v1',
  'last_visible_bars_by_tf_v1',
  'stock_query_history_v1',
  'dashboard_ui_view_state_v1',
  'chart_split_panes_cfg_v1',
  'last_xq_group_idx_v1',
]);
let _storageSyncDebounceTimer = null;
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (window.__IS_SPLIT_CHILD_PANE) return;
    if (!e || !e.key || STORAGE_SYNC_IGNORE_KEYS.has(e.key)) return;
    if (!PERSISTED_SETTING_KEYS.has(e.key)) return;
    if (e.oldValue === e.newValue) return;
    clearTimeout(_storageSyncDebounceTimer);
    _storageSyncDebounceTimer = setTimeout(() => {
      _storageSyncDebounceTimer = null;
      reloadLiveSyncedSettingsPreserveView();
      applySyncedIndicatorAndLayoutUI();
    }, 350);
  });
}
