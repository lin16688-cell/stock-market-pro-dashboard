/* Module: 08-chart-events.js — Chart mode/zoom/crosshair controls and pointer/keyboard/touch event bindings */

/**
 * ============================================================================
 * 8. 互動控制與事件監聽器
 * ============================================================================
 */
function switchChartMode(mode) {
  state.chartMode = mode;
  localStorage.setItem('last_chart_mode_v1', mode);
  state.hoverIndex = null;
  document.getElementById('crosshairTooltip').classList.add('hidden');

  const btnIntraday = document.getElementById('btnModeIntraday');
  const btnKline = document.getElementById('btnModeKline');
  const badge = document.getElementById('chartTitleBadge');
  const rangeControls = document.getElementById('klineRangeControls');
  const scrollBar = document.getElementById('scrollControlBar');

  if (mode === 'kline') {
    btnKline.className = 'px-2 py-1 rounded-md text-[11px] font-medium transition-all bg-terminal-accent text-white shadow whitespace-nowrap';
    btnIntraday.className = 'px-2 py-1 rounded-md text-[11px] font-medium transition-all text-terminal-muted hover:text-white whitespace-nowrap';
    updateChartTitleBadge();
    rangeControls.classList.remove('opacity-40', 'pointer-events-none');
    scrollBar.classList.remove('opacity-40', 'pointer-events-none');
  } else {
    btnIntraday.className = 'px-2 py-1 rounded-md text-[11px] font-medium transition-all bg-terminal-accent text-white shadow whitespace-nowrap';
    btnKline.className = 'px-2 py-1 rounded-md text-[11px] font-medium transition-all text-terminal-muted hover:text-white whitespace-nowrap';
    updateChartTitleBadge();
    rangeControls.classList.add('opacity-40', 'pointer-events-none');
    scrollBar.classList.add('opacity-40', 'pointer-events-none');
  }
  renderMainFinancialChart();
}

function syncKlineRangeSelectUI(explicitBars = null) {
  const sel = document.getElementById('klineRangeSelect');
  if (!sel) return;
  const total = state.klineData?.length || 0;
  let targetVal;
  if (explicitBars !== null && explicitBars !== undefined) {
    targetVal = Number(explicitBars) <= 0 ? '0' : String(Math.round(Number(explicitBars)));
  } else if (total > 0 && state.visibleCount >= total && total > 500) {
    targetVal = '0';
  } else {
    targetVal = String(Math.max(1, Math.round(Number(state.visibleCount) || 240)));
  }
  if (sel.dataset.lastSyncedVal === targetVal && sel.value === targetVal) return;
  sel.dataset.lastSyncedVal = targetVal;
  const hasOpt = Array.from(sel.options).some(o => o.value === targetVal && !o.dataset.customRange);
  let customOpt = sel.querySelector('option[data-custom-range="1"]');
  if (hasOpt) {
    if (customOpt) customOpt.remove();
    sel.value = targetVal;
  } else {
    if (!customOpt) {
      customOpt = document.createElement('option');
      customOpt.dataset.customRange = '1';
      sel.insertBefore(customOpt, sel.firstChild);
    }
    customOpt.value = targetVal;
    customOpt.textContent = `${targetVal}K`;
    sel.value = targetVal;
  }
}

function setVisibleBars(bars) {
  if (state.chartMode !== 'kline') return;
  const total = state.klineData.length || 1;
  const reqBars = bars <= 0 ? total : bars;
  state.visibleCount = Math.min(total, Math.max(Math.min(20, total), reqBars));
  try {
    const map = JSON.parse(localStorage.getItem('last_visible_bars_by_tf_v1') || '{}');
    map[state.klineTimeframe || '1D'] = bars;
    localStorage.setItem('last_visible_bars_by_tf_v1', JSON.stringify(map));
  } catch (_e) {}
  if (state.viewEndIndex < state.visibleCount) {
    state.viewEndIndex = state.visibleCount;
  }
  updateChartTitleBadge();
  syncKlineRangeSelectUI(bars <= 0 ? 0 : state.visibleCount);
  renderMainFinancialChart();
}

function zoomChart(delta) {
  if (state.chartMode !== 'kline') return;
  setVisibleBars(state.visibleCount + delta);
}

function toggleCrosshair(clientX = null) {
  state.crosshairEnabled = !state.crosshairEnabled;
  localStorage.setItem('last_crosshair_enabled_v1', String(state.crosshairEnabled));
  const badge = document.getElementById('crosshairStatusBadge');
  const tooltip = document.getElementById('crosshairTooltip');
  if (state.crosshairEnabled) {
    badge.className = 'cursor-pointer px-1.5 py-0.5 rounded text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 select-none whitespace-nowrap';
    badge.textContent = '十字:開';
    if (clientX !== null) {
      document.getElementById('financialCanvas').dispatchEvent(new MouseEvent('mousemove', { clientX }));
    }
  } else {
    badge.className = 'cursor-pointer px-1.5 py-0.5 rounded text-[11px] bg-slate-800 text-slate-400 border border-terminal-border select-none whitespace-nowrap';
    badge.textContent = '十字:關';
    state.hoverIndex = null;
    state.hoverY = null;
    state.crosshairLocked = false;
    state.crosshairAnchor = null;
    tooltip.classList.add('hidden');
    renderMainFinancialChart();
  }
}

function fmtDeltaTri(curr, prev) {
  if (!Number.isFinite(curr) || !Number.isFinite(prev)) return '';
  if (curr > prev) return '<span class="text-[#ef4444] ml-0.5 text-[0.85em] font-bold">▲</span>';
  if (curr < prev) return '<span class="text-[#10b981] ml-0.5 text-[0.85em] font-bold">▼</span>';
  return '';
}

function fmtSignTri(val) {
  if (!Number.isFinite(val)) return '';
  if (val > 0) return '<span class="text-[#ef4444] ml-0.5 text-[0.85em] font-bold">▲</span>';
  if (val < 0) return '<span class="text-[#10b981] ml-0.5 text-[0.85em] font-bold">▼</span>';
  return '';
}

function isRiverMaBearAlign(item) {
  const fCfg = state.flagshipCfg;
  const fl = item?.flagship;
  if (!fCfg?.enableSystem || !fCfg?.enableRiverModule || !fl) return false;
  if (!Number.isFinite(fl.mid1) || !Number.isFinite(fl.mid2)) return false;
  const l1 = Number(fCfg.len1) || 10;
  const l2 = Number(fCfg.len2) || 46;
  const shortVal = l1 <= l2 ? fl.mid1 : fl.mid2;
  const longVal = l1 <= l2 ? fl.mid2 : fl.mid1;
  return shortVal < longVal;
}

function isBlackKShortRsiFalling(item, prevItem) {
  if (!item || !prevItem) return false;
  // 只要收盤 < 開盤即為黑K（不論上下影線）
  const isBlackCandle = Number.isFinite(item.close) && Number.isFinite(item.open) && item.close < item.open;
  if (!isBlackCandle) return false;
  const slots = (state.subSlots || [])
    .map((slot, sIdx) => ({ slot, sIdx }))
    .filter(({ slot }) => slot && slot.enabled && slot.type && slot.type !== 'none');
  for (const { slot, sIdx } of slots) {
    const sd = item?.subData?.[sIdx];
    const pSd = prevItem?.subData?.[sIdx];
    if (!sd) continue;
    if (slot.type === 'rs_macd') {
      if (Number.isFinite(sd.rsiShort) && Number.isFinite(pSd?.rsiShort) && sd.rsiShort < pSd.rsiShort) return true;
    } else if (slot.type === 'rsi') {
      const r1 = slot.rsi1Enabled ? sd.rsi1 : sd.rsi2;
      const pr1 = slot.rsi1Enabled ? pSd?.rsi1 : pSd?.rsi2;
      if (Number.isFinite(r1) && Number.isFinite(pr1) && r1 < pr1) return true;
    } else if (slot.type === 'bbp_rsi') {
      if (Number.isFinite(sd.rsi1) && Number.isFinite(pSd?.rsi1) && sd.rsi1 < pSd.rsi1) return true;
    }
  }
  return false;
}

function isSubTowerGreen(item) {
  if (!item) return false;
  const slots = (state.subSlots || [])
    .map((slot, sIdx) => ({ slot, sIdx }))
    .filter(({ slot }) => slot && slot.enabled && slot.type === 'tower');
  for (const { sIdx } of slots) {
    const sd = item?.subData?.[sIdx];
    if (sd && sd.trend !== 1) return true;
  }
  return false;
}

function isRiverBearPullbackReduce(item, prevItem) {
  if (!isBlackKShortRsiFalling(item, prevItem) || !isSubTowerGreen(item)) return false;
  const fCfg = state.flagshipCfg;
  const fl = item?.flagship;
  const pFl = prevItem?.flagship;
  if (!fCfg?.enableSystem || !fCfg?.enableRiverModule || !fl || !pFl) return false;
  if (!Number.isFinite(fl.mid1) || !Number.isFinite(fl.mid2) || !Number.isFinite(pFl.mid1) || !Number.isFinite(pFl.mid2)) return false;
  const l1 = Number(fCfg.len1) || 10;
  const l2 = Number(fCfg.len2) || 46;
  const shortVal = l1 <= l2 ? fl.mid1 : fl.mid2;
  const longVal = l1 <= l2 ? fl.mid2 : fl.mid1;
  const prevShort = l1 <= l2 ? pFl.mid1 : pFl.mid2;
  const prevLong = l1 <= l2 ? pFl.mid2 : pFl.mid1;
  return shortVal < longVal && shortVal >= prevShort && longVal < prevLong;
}

function getTradeScoreGrade(score, cfg, riverBearAlign = false, riverBearReduce = false, blackKSubWarn = false) {
  if (score >= cfg.tStrongBuy) {
    if (riverBearReduce) return { label: '多方減碼', color: cfg.colNeutral };
    if (blackKSubWarn) return { label: '多方觀察減碼', color: cfg.colNeutral };
    if (riverBearAlign) return { label: '保守反彈買進', color: cfg.colBuy };
    return { label: cfg.lblStrongBuy, color: cfg.colStrongBuy };
  }
  if (score >= cfg.tBuy) {
    if (riverBearReduce) return { label: '多方減碼', color: cfg.colNeutral };
    if (blackKSubWarn) return { label: '多方觀察減碼', color: cfg.colNeutral };
    return { label: cfg.lblBuy, color: cfg.colBuy };
  }
  if (score >= cfg.tNeutral) return { label: cfg.lblNeutral, color: cfg.colNeutral };
  if (score > cfg.tWeak) return { label: cfg.lblBear, color: cfg.colBear };
  return { label: cfg.lblWeak, color: cfg.colWeak };
}

function computeTradeScoreDetail(flStats, subStats, cfg) {
  const fw = cfg.flagshipWeight;
  const sw = cfg.subchartWeight;
  const hasFl = flStats.totalCnt > 0;
  const hasSub = subStats.totalCnt > 0;
  let flEffW = fw;
  let subEffW = sw;
  if (hasFl && !hasSub) { flEffW = 100; subEffW = 0; }
  else if (!hasFl && hasSub) { flEffW = 0; subEffW = 100; }
  else if (!hasFl && !hasSub) {
    return { totalScore: 50, flScore: 0, subScore: 0, flEffW: fw, subEffW: sw, hasFl: false, hasSub: false };
  }
  const calcGroup = (st, w) => {
    if (!st.totalCnt || w <= 0) return 0;
    const bullRatio = st.bullCnt / st.totalCnt;
    const bearRatio = st.bearCnt / st.totalCnt;
    return Math.max(0, Math.min(w, w * (0.5 + 0.5 * (bullRatio - bearRatio))));
  };
  const flScore = calcGroup(flStats, flEffW);
  const subScore = calcGroup(subStats, subEffW);
  const totalScore = Math.max(0, Math.min(100, Math.round(flScore + subScore)));
  return { totalScore, flScore, subScore, flEffW, subEffW, hasFl, hasSub };
}

function buildTradeScoreHtml(flStats, subStats, prevScore, item = null, prevItem = null) {
  const cfg = normalizeTradeScoreCfg(state.tradeScoreCfg);
  const det = computeTradeScoreDetail(flStats, subStats, cfg);
  const grade = getTradeScoreGrade(
    det.totalScore,
    cfg,
    isRiverMaBearAlign(item),
    isRiverBearPullbackReduce(item, prevItem),
    isBlackKShortRsiFalling(item, prevItem)
  );
  const scoreTri = Number.isFinite(prevScore) ? fmtDeltaTri(det.totalScore, prevScore) : '';
  const flDesc = det.hasFl
    ? `旗艦 ${Math.round(det.flScore)}/${det.flEffW} (${flStats.bullCnt}多${flStats.bearCnt > 0 ? `·${flStats.bearCnt}空` : ''})`
    : '旗艦 未啟用';
  const subDesc = det.hasSub
    ? `副圖 ${Math.round(det.subScore)}/${det.subEffW} (${subStats.bullCnt}多${subStats.bearCnt > 0 ? `·${subStats.bearCnt}空` : ''})`
    : '副圖 未啟用';
  return `
    <div id="ttTradeScoreSection" class="space-y-1 font-sans">
      <div class="flex items-center justify-between gap-2">
        <span class="font-bold tracking-wide" style="font-size:${cfg.titleFontSize}px; color:${cfg.titleColor};">交易綜合評分</span>
        <button type="button" onclick="event.stopPropagation(); openTradeScoreSettingsModal();" class="pointer-events-auto px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-amber-300 border border-slate-700 text-[9.5px] leading-none cursor-pointer" title="調整分數級距標準、權重、字型大小與顏色">⚙ 設定</button>
      </div>
      <div class="flex items-baseline justify-between gap-2">
        <div class="flex items-baseline gap-1 font-mono tabular-nums">
          <span class="font-extrabold leading-none" style="font-size:${cfg.scoreFontSize}px; color:${grade.color};">${det.totalScore}</span>
          <span class="text-slate-400" style="font-size:${Math.max(9, cfg.detailFontSize)}px;">/ 100 分</span>${scoreTri}
        </div>
        <span class="px-2 py-0.5 rounded border font-bold leading-tight shrink-0" style="font-size:${cfg.labelFontSize}px; color:${grade.color}; border-color:${grade.color}66; background:${grade.color}22;">${grade.label}</span>
      </div>
      <div class="relative w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div class="h-full rounded-full transition-all duration-150" style="width:${det.totalScore}%; background:${grade.color};"></div>
      </div>
      <div class="flex items-center justify-between gap-2 text-slate-300 font-mono tabular-nums" style="font-size:${cfg.detailFontSize}px;">
        <span class="truncate">${flDesc}</span>
        <span class="truncate text-right">${subDesc}</span>
      </div>
    </div>
  `;
}

function openTradeScoreSettingsModal() {
  const modal = document.getElementById('tradeScoreSettingsModal');
  if (!modal) return;
  renderTradeScoreSettingsBody();
  modal.classList.remove('hidden');
}

function closeTradeScoreSettingsModal() {
  const modal = document.getElementById('tradeScoreSettingsModal');
  if (modal) modal.classList.add('hidden');
}

function resolveActiveKlineFullIndex() {
  const arr = state.klineData || [];
  if (!arr.length) return -1;
  if (state.chartMode === 'kline' && Number.isInteger(state.hoverIndex) && state.hoverIndex >= 0) {
    const startIdx = state.lastMainScale?.startIdx ?? Math.max(0, (state.viewEndIndex || arr.length) - (state.visibleCount || arr.length));
    const fullIdx = startIdx + state.hoverIndex;
    if (fullIdx >= 0 && fullIdx < arr.length) return fullIdx;
  }
  return arr.length - 1;
}

function refreshCrosshairTooltipNow() {
  state._lastTooltipBodyHtml = '';
  const fullIdx = resolveActiveKlineFullIndex();
  if (state.chartMode === 'kline' && fullIdx >= 0 && state.klineData[fullIdx]) {
    const item = state.klineData[fullIdx];
    const tooltip = document.getElementById('crosshairTooltip');
    if (tooltip && !tooltip.classList.contains('hidden')) {
      const canvas = document.getElementById('financialCanvas');
      const plotW = canvas ? canvas.clientWidth : 800;
      const isRight = tooltip.style.left === 'auto';
      updateCrosshairTooltipUI(item, isRight ? 0 : plotW, plotW, 68, fullIdx);
    }
  }
  if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
}

// ============================================================================
// 綜合買賣提醒訊號徽章（依旗艦指標 + 副圖指標 + 交易綜合評分即時計算，可自訂外觀與全視窗拖曳）
// ============================================================================
function getDefaultTradeSignalBadgeCfg() {
  return {
    enabled: true,
    strategyMode: 'standard',  // 'standard' (標準模式) | 'swing_lock' (波段鎖利·終極進化S5/S2) | 'conservative_split' (保守分批·終極D)
    enableMarketFilter: true,  // 大盤季線濾網 (TAIEX >= 60MA 或 個股綜合評分 >= 85)
    enableBreathLock: true,    // 雙階梯呼吸式鎖利 (2.5~6%回吐1.5% / 6~14%回吐3% / >=14%抱大波段)
    enableEcPosFilter: true,   // 充能爆發正動能濾網 (開啟=S5 73.7%勝率 / 關閉=S2 37.3%高報酬)
    hardStopPct: 8,            // 極端黑天鵝硬停損 (%)
    shape: 'rect',         // 'rect' | 'square' | 'pill' | 'chamfer'
    borderStyle: 'solid',  // 'solid' | 'dashed' | 'double'
    borderWidth: 3,
    glowIntensity: 80,     // 霓虹內外光暈強度 (0~100%)
    bgOpacity: 0.85,
    fontSize: 16,
    minWidth: 96,
    padX: 16,
    padY: 5,
    showScore: false,
    pos: null,
    styles: {
      buy:     { label: '買進', bg: '#dc2626', border: '#ffffff', text: '#ffffff' },
      rebound: { label: '反彈', bg: '#0284c7', border: '#ffffff', text: '#ffffff' },
      sell:    { label: '賣出', bg: '#16a34a', border: '#ffffff', text: '#ffffff' },
      watch:   { label: '觀望', bg: '#facc15', border: '#ffffff', text: '#1d4ed8' },
      flat:    { label: '空手', bg: '#ffffff', border: '#16a34a', text: '#0f172a' },
      clear:   { label: '出清', bg: '#064e3b', border: '#ffffff', text: '#ffffff' },
    },
  };
}

function getTradeSignalBadgeCfg() {
  const def = getDefaultTradeSignalBadgeCfg();
  const cur = state.tradeSignalBadgeCfg || {};
  const styles = {};
  Object.keys(def.styles).forEach(k => {
    styles[k] = { ...def.styles[k], ...(cur.styles?.[k] || {}) };
  });
  const mode = ['standard', 'swing_lock', 'conservative_split'].includes(cur.strategyMode)
    ? cur.strategyMode
    : def.strategyMode;
  const hs = Number(cur.hardStopPct);
  return {
    ...def,
    ...cur,
    strategyMode: mode,
    enableMarketFilter: cur.enableMarketFilter !== false,
    enableBreathLock: cur.enableBreathLock !== false,
    enableEcPosFilter: cur.enableEcPosFilter !== false,
    hardStopPct: Number.isFinite(hs) ? Math.max(3, Math.min(15, hs)) : def.hardStopPct,
    styles,
  };
}

function invalidateTradeSignalSeriesCache() {
  state._tradeSignalSeriesCache = null;
}

function saveTradeSignalBadgeCfg(nextCfg) {
  state.tradeSignalBadgeCfg = nextCfg;
  invalidateTradeSignalSeriesCache();
  try { localStorage.setItem('trade_signal_badge_cfg_v1', JSON.stringify(nextCfg)); } catch (_e) {}
  if (nextCfg.strategyMode !== 'standard' && nextCfg.enableMarketFilter !== false) {
    ensureTaiexRegimeLoaded();
  }
  updateTradeSignalBadgeUI();
  if (typeof refreshCrosshairTooltipNow === 'function') refreshCrosshairTooltipNow();
}

// ============================================================================
// 加權指數 (TAIEX) 60MA 季線大盤濾網（完全取自真實日K資料，嚴禁假資料）
// ============================================================================
function _buildTaiexRegimeMapFromBars(bars) {
  if (!Array.isArray(bars) || bars.length < 60) return null;
  const map = new Map();
  let sum60 = 0;
  let latest = null;
  for (let i = 0; i < bars.length; i++) {
    const c = Number(bars[i]?.close);
    if (!Number.isFinite(c) || c <= 0) continue;
    sum60 += c;
    if (i >= 60) {
      const oldC = Number(bars[i - 60]?.close);
      if (Number.isFinite(oldC) && oldC > 0) sum60 -= oldC;
    }
    if (i >= 59) {
      const ma60 = sum60 / 60;
      const dKey = String(bars[i].date || '').slice(0, 10).replace(/-/g, '/');
      if (dKey) {
        const rec = { date: dKey, close: c, ma60, aboveMa60: c >= ma60 };
        map.set(dKey, rec);
        latest = rec;
      }
    }
  }
  return latest ? { map, latest, loadedAt: Date.now() } : null;
}

async function ensureTaiexRegimeLoaded(force = false) {
  if (!force && state._taiexRegime?.latest && (Date.now() - state._taiexRegime.loadedAt < 300000)) {
    return state._taiexRegime;
  }
  if (state._taiexRegimePromise && !force) return state._taiexRegimePromise;

  // 若目前主圖正是 TAIEX 日線，直接由現有真實 K 線即時計算
  const curCode = String(state.currentStockId || '').toUpperCase();
  if ((curCode === 'TAIEX' || curCode === '^TWII') && (state.klineTimeframe || '1D') === '1D' && Array.isArray(state.klineData) && state.klineData.length >= 60) {
    const built = _buildTaiexRegimeMapFromBars(state.klineData);
    if (built) {
      state._taiexRegime = built;
      invalidateTradeSignalSeriesCache();
      return built;
    }
  }

  state._taiexRegimePromise = (async () => {
    const urls = [];
    if (state.bridgeReachable && state.bridgeUrl) {
      urls.push(`${state.bridgeUrl}/api/stock/TAIEX`);
    }
    urls.push('./data/TAIEX.json');
    for (const url of urls) {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 3500);
        const resp = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (!resp.ok) continue;
        const j = await resp.json();
        const ks = Array.isArray(j?.klineData) ? j.klineData : [];
        const built = _buildTaiexRegimeMapFromBars(ks);
        if (built) {
          state._taiexRegime = built;
          invalidateTradeSignalSeriesCache();
          if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
          const modal = document.getElementById('tradeSignalBadgeModal');
          if (modal && !modal.classList.contains('hidden')) renderTradeSignalBadgeModalBody();
          if (typeof refreshCrosshairTooltipNow === 'function') refreshCrosshairTooltipNow();
          return built;
        }
      } catch (_e) {}
    }
    return state._taiexRegime || null;
  })().finally(() => {
    state._taiexRegimePromise = null;
  });
  return state._taiexRegimePromise;
}

function getTaiexRegimeForDate(dateStr) {
  const curCode = String(state.currentStockId || '').toUpperCase();
  if ((curCode === 'TAIEX' || curCode === '^TWII') && (state.klineTimeframe || '1D') === '1D' && Array.isArray(state.klineData) && state.klineData.length >= 60) {
    if (!state._taiexRegime || state._taiexRegime.latest?.date !== String(state.klineData[state.klineData.length - 1]?.date || '').slice(0, 10).replace(/-/g, '/')) {
      const built = _buildTaiexRegimeMapFromBars(state.klineData);
      if (built) state._taiexRegime = built;
    }
  }
  const reg = state._taiexRegime;
  if (!reg) return null;
  const dKey = String(dateStr || '').slice(0, 10).replace(/-/g, '/');
  if (dKey && reg.map.has(dKey)) return reg.map.get(dKey);
  return reg.latest || null;
}

function getTradeSignalStrategyMeta(mode, cfgOverride = null) {
  if (mode === 'swing_lock') {
    const cfg = cfgOverride || getTradeSignalBadgeCfg();
    const isS5 = cfg.enableEcPosFilter !== false;
    return {
      mode: 'swing_lock',
      name: isS5 ? '波段鎖利·終極進化 S5' : '波段鎖利·終極進化 S2',
      shortName: isS5 ? '終極進化S5' : '終極進化S2',
      badgeTag: isS5 ? 'S5' : 'S2',
      summary: isS5
        ? '大盤濾網＋充能正動能＋雙階梯呼吸鎖利(2.5~6%/6~14%/≥14%放飛)＋守長河連3日＋硬停損'
        : '大盤濾網＋雙階梯呼吸鎖利(2.5~6%/6~14%/≥14%放飛)＋守長河連3日＋硬停損',
    };
  }
  if (mode === 'conservative_split') {
    return {
      mode: 'conservative_split',
      name: '保守分批模式（終極 D）',
      shortName: '保守分批',
      badgeTag: '分批',
      summary: '大盤濾網 ＋ 漲5%分批鎖利50% ＋ 剩餘50%連2日破線抱大波段 ＋ 硬停損',
    };
  }
  return {
    mode: 'standard',
    name: '標準模式（v1.0.0 原版）',
    shortName: '標準',
    badgeTag: '',
    summary: '單日旗艦指標＋副圖＋綜合評分＋3K型態即時評斷（不含大盤濾網與波段鎖利）',
  };
}

// 即時計算單根充能爆發動能值（優先讀取已啟用副圖，未開啟時自動以標準 20 期線性迴歸公式補算）
function getExceedChargeMomAt(arr, idx) {
  const item = arr?.[idx];
  if (!item) return null;
  const slots = state.subSlots || [];
  for (let sIdx = 0; sIdx < slots.length; sIdx++) {
    if (slots[sIdx]?.enabled && slots[sIdx]?.type === 'exceed_charge') {
      const m = item.subData?.[sIdx]?.mom;
      if (Number.isFinite(m)) return m;
    }
  }
  const len = 20;
  if (idx < len * 2 - 2) return null;
  // 計算最近 len 根的 diff = close - (donchianMid + sma20)/2，並求線性迴歸端點值
  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (let j = 0; j < len; j++) {
    const k = idx - (len - 1) + j;
    let hi = -Infinity, lo = Infinity, cSum = 0;
    for (let m = k - len + 1; m <= k; m++) {
      const b = arr[m];
      if (!b) return null;
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
      cSum += b.close;
    }
    const mid = (((hi + lo) / 2) + (cSum / len)) / 2;
    const y = arr[k].close - mid;
    sumX += j;
    sumY += y;
    sumXY += j * y;
    sumXX += j * j;
  }
  const denom = len * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-12) return 0;
  const slope = (len * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / len;
  return intercept + slope * (len - 1);
}

function hexToRgbaSafe(hex, alpha = 0.85) {
  const a = Math.max(0.1, Math.min(1, Number(alpha) || 0.85));
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex || `rgba(250, 204, 21, ${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function detectThreeCandlePattern(b1, b2, b3) {
  if (!b1 || !b2 || !b3) return null;
  const parseBar = (b) => {
    const o = Number(b.open ?? b.close ?? 0);
    const h = Number(b.high ?? Math.max(o, b.close ?? o));
    const l = Number(b.low ?? Math.min(o, b.close ?? o));
    const c = Number(b.close ?? o);
    const body = Math.abs(c - o);
    const range = Math.max(1e-9, h - l);
    const upper = Math.max(0, h - Math.max(o, c));
    const lower = Math.max(0, Math.min(o, c) - l);
    const isRed = c > o;
    const isBlack = c < o;
    return { o, h, l, c, body, range, upper, lower, isRed, isBlack, mid: (o + c) / 2, top: Math.max(o, c), bot: Math.min(o, c) };
  };
  const k1 = parseBar(b1), k2 = parseBar(b2), k3 = parseBar(b3);
  if (!(k1.c > 0 && k2.c > 0 && k3.c > 0)) return null;
  const avgRange = (k1.range + k2.range + k3.range) / 3;
  const isMedLong = (k) => k.body > 0 && (k.body / k.range) >= 0.45 && k.body >= avgRange * 0.4;

  // --- 漲勢型態（看多） ---
  // 1. 紅三兵 (Three White Soldiers)
  if (
    k1.isRed && k2.isRed && k3.isRed &&
    isMedLong(k1) && isMedLong(k2) && isMedLong(k3) &&
    k1.upper <= k1.body * 0.45 && k2.upper <= k2.body * 0.45 && k3.upper <= k3.body * 0.45 &&
    k2.o >= k1.o && k2.o <= k1.c * 1.003 &&
    k3.o >= k2.o && k3.o <= k2.c * 1.003 &&
    k2.c > k1.c && k3.c > k2.c
  ) {
    return { key: 'three_white_soldiers', name: '紅三兵', side: 'bull', type: '動能延續', desc: '連3紅K實體推升創高' };
  }
  // 2. 晨星 (Morning Star)
  if (
    k1.isBlack && isMedLong(k1) &&
    k2.body <= k1.body * 0.42 &&
    k2.top <= k1.c * 1.004 &&
    k3.isRed && k3.body >= k1.body * 0.4 &&
    k3.c >= k1.mid
  ) {
    return { key: 'morning_star', name: '晨星', side: 'bull', type: '星形反轉', desc: '長黑+低位十字/小實體+長紅深入半數' };
  }
  // 3. 三內升 (Three Inside Up)
  if (
    k1.isBlack && (k1.body / k1.range) >= 0.4 &&
    k2.isRed && k2.o >= k1.c && k2.c <= k1.o && k2.body < k1.body * 0.85 &&
    k3.isRed && k3.c > k1.o
  ) {
    return { key: 'three_inside_up', name: '三內升', side: 'bull', type: '母子確認', desc: '多頭母子煞車+第3根突破首根開盤' };
  }
  // 4. 三外升 (Three Outside Up)
  if (
    k1.isBlack && k1.body > 0 &&
    k2.isRed && k2.o <= k1.c && k2.c >= k1.o && k2.body > k1.body &&
    k3.isRed && k3.c > k2.c
  ) {
    return { key: 'three_outside_up', name: '三外升', side: 'bull', type: '吞噬確認', desc: '多頭吞噬逆轉+第3根續創新高' };
  }
  // 5. 低檔黑轉連二紅反彈（第1根黑K → 第2根低開止跌紅K → 第3根紅K強拉突破第1根黑K開盤／上緣）
  if (
    k1.isBlack && k1.body > 0 &&
    k2.isRed && k2.body > 0 && k2.o <= k1.c * 1.004 && k2.c <= k1.o * 1.005 &&
    k3.isRed && k3.body > 0 && k3.c > k2.c && k3.c >= k1.o
  ) {
    return { key: 'bottom_rebound_3k', name: '低檔連紅反彈', side: 'bull', type: '止跌反彈', desc: '黑K後低檔收紅+第3根紅K強拉突破首根開盤' };
  }
  // 6. 長紅吞雙黑反彈（連2根黑K／低位停頓星線 → 第3根中長紅K強勢吞噬突破前2根實體上緣，如 1519 12/14~12/16）
  if (
    k1.isBlack &&
    (k2.isBlack || k2.body <= k2.range * 0.25) && k2.c <= k1.o * 1.003 &&
    k3.isRed && (k3.body / k3.range) >= 0.45 &&
    k3.body > k1.body && k3.body > k2.body &&
    k3.c > Math.max(k1.top, k2.top)
  ) {
    return { key: 'bull_engulf_2black_3k', name: '長紅吞雙黑反彈', side: 'bull', type: '吞噬反彈', desc: '連2黑K停頓+第3根長紅強勢吞噬突破前2根高點' };
  }
  // 7. 紅黑紅反彈（第1根紅K／跳空一字紅 → 第2根黑K回測洗盤 → 第3根紅K強勢反攻深入第2根黑K實體1/2以上，如 11/24~11/26）
  const k1IsBullOrLimitUp = k1.isRed || (k1.c >= k1.o && Number.isFinite(Number(b1.prevClose)) && k1.c > Number(b1.prevClose));
  if (
    k1IsBullOrLimitUp &&
    k2.isBlack && k2.body > 0 && k2.c < k1.c &&
    k3.isRed && k3.body > 0 && (k3.body / k3.range) >= 0.4 &&
    k3.c > k2.c && k3.c >= k2.mid
  ) {
    return { key: 'red_black_red_rebound_3k', name: '紅黑紅反彈', side: 'bull', type: '洗盤反彈', desc: '紅K後黑K回測+第3根紅K反攻收復半數以上' };
  }

  // --- 跌勢型態（看空） ---
  // 1. 黑三兵 / 三隻烏鴉 (Three Black Crows)
  if (
    k1.isBlack && k2.isBlack && k3.isBlack &&
    isMedLong(k1) && isMedLong(k2) && isMedLong(k3) &&
    k1.lower <= k1.body * 0.45 && k2.lower <= k2.body * 0.45 && k3.lower <= k3.body * 0.45 &&
    k2.o <= k1.o && k2.o >= k1.c * 0.997 &&
    k3.o <= k2.o && k3.o >= k2.c * 0.997 &&
    k2.c < k1.c && k3.c < k2.c
  ) {
    return { key: 'three_black_crows', name: '黑三兵', side: 'bear', type: '動能延續', desc: '連3黑K賣壓沉重創低' };
  }
  // 2. 夜星 / 黃昏之星 (Evening Star)
  if (
    k1.isRed && isMedLong(k1) &&
    k2.body <= k1.body * 0.42 &&
    k2.bot >= k1.c * 0.996 &&
    k3.isBlack && k3.body >= k1.body * 0.4 &&
    k3.c <= k1.mid
  ) {
    return { key: 'evening_star', name: '夜星', side: 'bear', type: '星形反轉', desc: '長紅+高位十字/小實體+長黑破半數' };
  }
  // 3. 三內降 (Three Inside Down)
  if (
    k1.isRed && (k1.body / k1.range) >= 0.4 &&
    k2.isBlack && k2.o <= k1.c && k2.c >= k1.o && k2.body < k1.body * 0.85 &&
    k3.isBlack && k3.c < k1.o
  ) {
    return { key: 'three_inside_down', name: '三內降', side: 'bear', type: '母子確認', desc: '空頭母子煞車+第3根跌破首根開盤' };
  }
  // 4. 三外降 (Three Outside Down)
  if (
    k1.isRed && k1.body > 0 &&
    k2.isBlack && k2.o >= k1.c && k2.c <= k1.o && k2.body > k1.body &&
    k3.isBlack && k3.c < k2.c
  ) {
    return { key: 'three_outside_down', name: '三外降', side: 'bear', type: '吞噬確認', desc: '空頭吞噬逆轉+第3根續創新低' };
  }
  return null;
}

function computeTradeSignalDecision(item, prevItem, prev2Item = null) {
  if (!item) return { key: 'watch', score: 50, flData: null, subData: null, reason: '等待K線資料' };
  const codeU = String(state.currentStockId || '').toUpperCase();
  const sec = String(state.stockMeta?.sector || '');
  const isGlobal = !['TAIEX', 'TPEX', '^TWII'].includes(codeU) && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || sec.includes('國際') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD'));
  const dec = isGlobal ? getPriceDecimals(state.currentStockId, item.close ?? item.price) : 2;
  const flData = buildFlagshipStatusData(item, prevItem, dec);
  const subData = buildSubchartsStatusData(item, prevItem, dec);
  const scoreCfg = normalizeTradeScoreCfg(state.tradeScoreCfg);
  const det = computeTradeScoreDetail(flData, subData, scoreCfg);
  const score = det.totalScore;
  const close = Number(item.close ?? item.price ?? 0);
  const prevClose = Number(prevItem?.close ?? prevItem?.price ?? close);
  const fCfg = state.flagshipCfg || {};
  const fl = item.flagship || null;
  const pFl = prevItem?.flagship || null;

  // --- 主評估 1：河流圖股價多空關係 ---
  const hasRiver = Boolean(fCfg.enableSystem && fCfg.enableRiverModule && fl && Number.isFinite(fl.mid1) && Number.isFinite(fl.mid2));
  let riverState = 'none'; // 'bull_strong' | 'bull_support' | 'bull_weak' | 'bear_rebound' | 'bear_cap' | 'bear_weak'
  let riverLabel = '未啟用';
  if (hasRiver) {
    const l1 = Number(fCfg.len1) || 10;
    const l2 = Number(fCfg.len2) || 46;
    const shortMid = l1 <= l2 ? fl.mid1 : fl.mid2;
    const longMid = l1 <= l2 ? fl.mid2 : fl.mid1;
    if (shortMid >= longMid) {
      if (Number.isFinite(fl.sUpper) && close > fl.sUpper) {
        riverState = 'bull_strong';
        riverLabel = '多河強勢';
      } else if (!Number.isFinite(fl.lLower) || close >= fl.lLower) {
        riverState = 'bull_support';
        riverLabel = '多河支撐';
      } else {
        riverState = 'bull_weak';
        riverLabel = '多河破撐';
      }
    } else {
      if (Number.isFinite(fl.sLower) && close < fl.sLower) {
        riverState = 'bear_weak';
        riverLabel = '空河弱勢';
      } else if (!Number.isFinite(fl.lUpper) || close <= fl.lUpper) {
        riverState = 'bear_cap';
        riverLabel = '空河反壓';
      } else {
        riverState = 'bear_rebound';
        riverLabel = '空河反彈';
      }
    }
  }
  const riverPriceBull = !hasRiver || riverState === 'bull_strong' || riverState === 'bull_support';
  const riverBearStrict = hasRiver && riverState === 'bear_weak';
  const riverBearPress = hasRiver && (riverState === 'bear_weak' || riverState === 'bear_cap');
  const riverBrokenBull = hasRiver && riverState === 'bull_weak';

  // --- 主評估 2：自動最佳均線（依模組七當時執行之「自動 最佳勝率均線／自動 最佳報酬均線」條件：股價站上/跌破 ＋ 均線向上/向下） ---
  const bestMaModeName = Number(fCfg.bestMaOptMode) === 1 ? '自動 最佳勝率均線' : '自動 最佳報酬均線';
  const bmVal = (fCfg.enableSystem && fCfg.enableBestAutoMA && fl?.bestMa && Number.isFinite(fl.bestMa.val)) ? fl.bestMa.val : null;
  const prevBmVal = (bmVal !== null && pFl?.bestMa && Number.isFinite(pFl.bestMa.val)) ? pFl.bestMa.val : null;
  const hasBestMa = bmVal !== null;
  const bestAbove = hasBestMa ? (close >= bmVal) : true;
  const bestBelow = hasBestMa ? (close < bmVal) : false;
  const bestSlopeUp = hasBestMa ? (prevBmVal === null || bmVal >= prevBmVal) : true;
  const bestSlopeDown = hasBestMa ? (prevBmVal !== null && bmVal < prevBmVal) : false;
  const bestJustLost = hasBestMa && prevBmVal !== null && prevClose >= prevBmVal && close < bmVal;
  const bestLabel = hasBestMa
    ? `${bestMaModeName}(MA${fl.bestMa.period || ''}) ${bestAbove ? '站上' : '跌破'}·${bestSlopeDown ? '下彎' : '向上'}`
    : '未啟用';

  // --- 輔助評估：已啟用副圖指標（過熱／反彈／殺盤發散／賣訊） ---
  const subNotBear = subData.totalCnt === 0 || subData.bullCnt >= subData.bearCnt;
  const subBearDom = subData.totalCnt > 0 && subData.bearCnt > subData.bullCnt;
  const isRedK = Number.isFinite(item.open) && close >= item.open;
  const isBlackK = Number.isFinite(item.open) && close < item.open;
  const blackKRsiDrop = isBlackKShortRsiFalling(item, prevItem);
  const bearPullback = isRiverBearPullbackReduce(item, prevItem);

  let shortRsiVal = null;
  let prevShortRsiVal = null;
  let hasOscNegExpand = false; // RS-MACD 負值發散 (oscType === 6)
  let hasOscNegShrink = false; // RS-MACD 負值收斂 (oscType === 5)
  let hasSubReboundSignal = false; // 副圖明確觸發「反彈」(RS-MACD ▲反彈 / 寶塔反彈)
  let hasActiveExitSignal = false;
  let hasActiveClearSignal = false;
  (state.subSlots || []).forEach((slot, sIdx) => {
    if (!slot || slot.enabled === false) return;
    const sd = item.subData?.[sIdx];
    const pSd = prevItem?.subData?.[sIdx];
    if (!sd) return;
    if (slot.type === 'rs_macd') {
      if (Number.isFinite(sd.rsiShort)) {
        shortRsiVal = sd.rsiShort;
        if (Number.isFinite(pSd?.rsiShort)) prevShortRsiVal = pSd.rsiShort;
      }
      if (sd.oscType === 6) hasOscNegExpand = true;
      if (sd.oscType === 5) hasOscNegShrink = true;
      if (sd.isRebound && !sd.isStrongBull && !sd.isPullbackRally && !sd.isRally && !sd.isLaunch) {
        hasSubReboundSignal = true;
      }
    } else if (slot.type === 'bbp_rsi') {
      if (shortRsiVal === null && Number.isFinite(sd.rsi1)) {
        shortRsiVal = sd.rsi1;
        if (Number.isFinite(pSd?.rsi1)) prevShortRsiVal = pSd.rsi1;
      }
    } else if (slot.type === 'rsi') {
      const rCur = slot.rsi1Enabled ? sd.rsi1 : sd.rsi2;
      const rPrv = slot.rsi1Enabled ? pSd?.rsi1 : pSd?.rsi2;
      if (shortRsiVal === null && Number.isFinite(rCur)) {
        shortRsiVal = rCur;
        if (Number.isFinite(rPrv)) prevShortRsiVal = rPrv;
      }
    } else if (slot.type === 'tower') {
      if (sd.state === 'take_profit' || sd.isTakeProfit) hasActiveClearSignal = true;
      if (sd.state === 'rebound' || sd.isRebound) hasSubReboundSignal = true;
    } else if (slot.type === 'exceed_charge') {
      if (sd.highWinSell || sd.highRetExit) hasActiveExitSignal = true;
    } else if (slot.type === 'kd_st_filter') {
      if (sd.sellSignal) hasActiveExitSignal = true;
      if (sd.stateTag === 3 || sd.stateTag === 5) hasSubReboundSignal = true;
    }
  });

  const pat3k = detectThreeCandlePattern(prev2Item, prevItem, item);
  const pat3kBull = pat3k?.side === 'bull';
  const pat3kBear = pat3k?.side === 'bear';
  const pat3kRebound = Boolean(
    pat3k && (
      ['morning_star', 'three_inside_up', 'three_outside_up', 'bottom_rebound_3k', 'bull_engulf_2black_3k', 'red_black_red_rebound_3k'].includes(pat3k.key) ||
      (pat3k.key === 'three_white_soldiers' && (!riverPriceBull || bestBelow || bestSlopeDown || score < scoreCfg.tBuy))
    )
  );
  const patTag = pat3k ? ` ｜ 3K:${pat3k.name}(${pat3kBull ? '看多' : '看空'})` : '';
  const summaryMeta = `評分:${score} ｜ 河流:${riverLabel} ｜ ${bestLabel}${patTag}`;
  let key = 'watch';
  let reason = summaryMeta;

  const scoreGrade = getTradeScoreGrade(
    score,
    scoreCfg,
    isRiverMaBearAlign(item),
    isRiverBearPullbackReduce(item, prevItem),
    blackKRsiDrop
  );
  const scoreGradeLabel = scoreGrade?.label || '';

  // 0. 最高優先：「反彈」條件成立時，不論多頭／空頭一律優先顯示「反彈」（但交易綜合評分 >= 90 分時維持原評斷建議，不受反彈限制）
  if (score < 90 && (pat3kRebound || hasSubReboundSignal)) {
    key = 'rebound';
    const rbSrc = pat3kRebound
      ? `3K「${pat3k.name}」反轉反彈`
      : '副圖觸發反彈訊號';
    reason = `${rbSrc}（不論多空優先顯示反彈｜${summaryMeta}）`;
    return { key, score, scoreGradeLabel, flData, subData, pat3k, reason };
  }

  // 核心一致原則：以「交易綜合評分」為主軸，嚴格對齊「河流圖多空」＋「自動最佳均線(站上/跌破 & 向上/向下)」＋「3根K線多空型態」
  // 1. 買進區（score >= tBuy）：絕不跳空手；若出現看空3K型態（黑三兵/夜星/三內降/三外降）立即降為觀望（破線則賣出）
  if (score >= scoreCfg.tBuy) {
    if (pat3kBear) {
      if (bestBelow || riverBrokenBull || subBearDom) {
        key = 'sell';
        reason = `高檔出現看空3K「${pat3k.name}」且轉弱，建議賣出（${summaryMeta}）`;
      } else {
        key = 'watch';
        reason = `高檔出現看空3K「${pat3k.name}」反轉警戒，先觀望（${summaryMeta}）`;
      }
    } else if (
      riverPriceBull &&
      bestAbove &&
      bestSlopeUp &&
      subNotBear &&
      !blackKRsiDrop &&
      !bearPullback &&
      !hasActiveExitSignal &&
      !hasActiveClearSignal
    ) {
      key = 'buy';
      reason = pat3kBull
        ? `高勝率多方共振＋看多3K「${pat3k.name}」確認（${summaryMeta}）`
        : `高勝率多方共振（${summaryMeta}）`;
    } else if (score < 90 && pat3kBull && (!bestAbove || !bestSlopeUp || !riverPriceBull)) {
      key = 'rebound';
      reason = `出現看多3K「${pat3k.name}」但大趨勢尚未完全翻多，屬反彈格局（${summaryMeta}）`;
    } else {
      key = 'watch';
      const why = !bestAbove
        ? `股價仍在${bestMaModeName}之下`
        : (!bestSlopeUp
          ? `${bestMaModeName}仍向下彎`
          : (!riverPriceBull
            ? '河流圖尚未翻多'
            : (blackKRsiDrop || bearPullback
              ? '黑K短RSI轉弱風控'
              : (hasActiveExitSignal || hasActiveClearSignal ? '副圖出現高檔賣訊' : '副圖尚未共振'))));
      reason = `${why}，先觀望（${summaryMeta}）`;
    }
  }
  // 2. 極弱區（score <= tWeak）：低檔出現看多3K反轉型態 → 「反彈」；其餘結構偏空給「出清」
  else if (score <= scoreCfg.tWeak) {
    if (pat3kBull) {
      key = 'rebound';
      reason = `低檔出現看多3K「${pat3k.name}」止跌反彈（遇壓調節、嚴守停損｜${summaryMeta}）`;
    } else if (bestBelow || riverBearPress || riverBrokenBull || hasActiveClearSignal || pat3kBear) {
      key = 'clear';
      reason = pat3kBear
        ? `評分極弱＋看空3K「${pat3k.name}」確認空頭主跌，建議出清（${summaryMeta}）`
        : `評分極弱且結構偏空，建議出清（${summaryMeta}）`;
    } else {
      key = 'sell';
      reason = `評分極弱（但尚未跌破${bestMaModeName}），先減碼賣出（${summaryMeta}）`;
    }
  }
  // 3. 偏空區（tWeak < score < tNeutral）：
  //    - 看空3K＋破最佳均線下彎＋空河壓制 → 「出清」
  //    - 出現看多3K反轉（晨星/三內升/三外升/紅三兵）→ 「反彈」（空頭架構中的跌深反彈，短線留意遇壓調節）
  //    - 破最佳均線下彎＋空河壓制 → 「空手」
  //    - 其餘 → 「賣出」
  else if (score < scoreCfg.tNeutral) {
    if ((hasActiveClearSignal && (bestBelow || riverBrokenBull)) || (pat3kBear && bestBelow && bestSlopeDown && riverBearPress)) {
      key = 'clear';
      reason = pat3kBear
        ? `偏空且觸發看空3K「${pat3k.name}」跌破${bestMaModeName}，建議出清（${summaryMeta}）`
        : `偏空且觸發停利清倉訊號（${summaryMeta}）`;
    } else if (pat3kBull) {
      key = 'rebound';
      reason = `偏空區出現看多3K「${pat3k.name}」反彈訊號（未翻多前逢壓留意｜${summaryMeta}）`;
    } else if (bestBelow && bestSlopeDown && (riverBearPress || !hasRiver)) {
      key = 'flat';
      reason = `跌破${bestMaModeName}且均線向下＋空河壓制，維持空手（${summaryMeta}）`;
    } else if (bestAbove && bestSlopeUp && riverPriceBull && !hasActiveExitSignal && !pat3kBear) {
      key = 'watch';
      reason = `評分偏弱但仍站穩${bestMaModeName}向上與多河，先觀望（${summaryMeta}）`;
    } else {
      key = 'sell';
      reason = pat3kBear
        ? `偏空＋看空3K「${pat3k.name}」確認轉弱，建議賣出（${summaryMeta}）`
        : `偏空轉弱／跌破支撐，建議賣出（${summaryMeta}）`;
    }
  }
  // 4. 中性觀望區（tNeutral <= score < tBuy）：
  //    - 看多3K（紅三兵/晨星/三內升/三外升）＋ 多河站穩 ＋ 站上最佳均線且向上 ＋ 副圖未偏空 → 順勢升級「買進」
  //    - 看多3K 但河流未翻多／未站上最佳均線／均線仍下彎 → 「反彈」
  //    - 看空3K（黑三兵/夜星/三內降/三外降）→ 依結構提示「賣出」或「出清」
  //    - 其餘維持「觀望」
  else {
    if (pat3kBull && riverPriceBull && bestAbove && bestSlopeUp && subNotBear && !blackKRsiDrop && !hasActiveExitSignal && !hasActiveClearSignal) {
      key = 'buy';
      reason = `看多3K「${pat3k.name}」確認轉強＋多河與${bestMaModeName}向上，建議買進（${summaryMeta}）`;
    } else if (pat3kBull) {
      key = 'rebound';
      reason = `出現看多3K「${pat3k.name}」展開反彈（待站穩${bestMaModeName}與多河確認轉買｜${summaryMeta}）`;
    } else if (bestBelow && bestSlopeDown && riverBearPress) {
      key = pat3kBear ? 'clear' : 'flat';
      reason = pat3kBear
        ? `跌破${bestMaModeName}下彎＋空河＋看空3K「${pat3k.name}」，建議出清（${summaryMeta}）`
        : `跌破${bestMaModeName}下彎且空河壓制，維持空手（${summaryMeta}）`;
    } else if (pat3kBear || ((bestJustLost || hasActiveExitSignal) && (bestBelow || bestSlopeDown || riverBrokenBull || subBearDom))) {
      key = 'sell';
      reason = pat3kBear
        ? `出現看空3K「${pat3k.name}」反轉訊號，建議賣出（${summaryMeta}）`
        : `觸發轉弱賣訊／跌破${bestMaModeName}，建議賣出（${summaryMeta}）`;
    } else {
      key = 'watch';
      reason = `多空拉鋸觀望（${summaryMeta}）`;
    }
  }

  return { key, score, scoreGradeLabel, flData, subData, pat3k, reason };
}

// ============================================================================
// 可切換策略模式引擎（標準模式 / 波段鎖利模式·終極B / 保守分批模式·終極D）
// ============================================================================
function computeTradeSignalDecisionAt(fullIdx) {
  const arr = state.klineData || [];
  if (!arr.length || fullIdx < 0 || fullIdx >= arr.length) {
    return computeTradeSignalDecision(null, null, null);
  }
  const cfg = getTradeSignalBadgeCfg();
  const mode = cfg.strategyMode || 'standard';
  if (mode === 'standard') {
    const base = computeTradeSignalDecision(
      arr[fullIdx],
      fullIdx > 0 ? arr[fullIdx - 1] : null,
      fullIdx > 1 ? arr[fullIdx - 2] : null
    );
    base.strategyMode = 'standard';
    base.strategyTag = '';
    return base;
  }

  // 非標準模式：確保已載入真實 TAIEX 季線資料（非同步不阻塞）
  if (cfg.enableMarketFilter) ensureTaiexRegimeLoaded();

  const codeU = String(state.currentStockId || '').toUpperCase();
  const sec = String(state.stockMeta?.sector || '');
  const isGlobal = !['TAIEX', 'TPEX', '^TWII'].includes(codeU) && (
    Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || sec.includes('國際') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD')
  );
  const fCfg = state.flagshipCfg || {};
  const lastBar = arr[arr.length - 1];
  const subSig = (state.subSlots || []).map(s => (s && s.enabled ? s.type : '-')).join(',');
  const scCfg = normalizeTradeScoreCfg(state.tradeScoreCfg);
  const taiexVer = state._taiexRegime?.latest ? `${state._taiexRegime.latest.date}:${state._taiexRegime.latest.aboveMa60 ? 1 : 0}` : 'none';
  const cacheKey = [
    codeU, state.klineTimeframe || '1D', arr.length, lastBar?.date, lastBar?.close,
    mode, cfg.enableMarketFilter ? 1 : 0, cfg.enableBreathLock ? 1 : 0, cfg.enableEcPosFilter ? 1 : 0, cfg.hardStopPct,
    fCfg.bestMaOptMode, fCfg.enableBestAutoMA ? 1 : 0, fCfg.enableRiverModule ? 1 : 0,
    subSig, scCfg.flagshipWeight, scCfg.tBuy, scCfg.tNeutral, scCfg.tWeak, taiexVer
  ].join('|');

  let cache = state._tradeSignalSeriesCache;
  if (!cache || cache.key !== cacheKey) {
    const scanStart = Math.max(0, arr.length - 300);
    const results = new Array(arr.length);
    let pos = null;
    let breakCnt = 0;
    const isSwingEvo = mode === 'swing_lock';
    const meta = getTradeSignalStrategyMeta(mode, cfg);
    const needBreakDays = isSwingEvo ? 3 : 2;

    for (let i = scanStart; i < arr.length; i++) {
      const item = arr[i];
      const prev = i > 0 ? arr[i - 1] : null;
      const prev2 = i > 1 ? arr[i - 2] : null;
      const base = computeTradeSignalDecision(item, prev, prev2);
      const fl = item?.flagship || {};
      const close = Number(item?.close ?? 0);
      const bmVal = (fCfg.enableSystem && fCfg.enableBestAutoMA && fl?.bestMa && Number.isFinite(fl.bestMa.val)) ? fl.bestMa.val : null;
      const bmAbove = bmVal === null ? true : (close >= bmVal);
      const hasRiver = Boolean(fCfg.enableSystem && fCfg.enableRiverModule && Number.isFinite(fl.lLower));
      const riverBelowLong = hasRiver && close < fl.lLower;
      const mktReg = (!isGlobal && cfg.enableMarketFilter) ? getTaiexRegimeForDate(item?.date) : null;
      const mktBull = !mktReg || mktReg.aboveMa60;
      const ecMom = isSwingEvo && cfg.enableEcPosFilter ? getExceedChargeMomAt(arr, i) : null;

      let key = base.key;
      let reason = base.reason;
      let strategyTag = meta.badgeTag;
      let actionNote = '';
      let posInfo = null;

      if (!pos) {
        if (base.key === 'buy') {
          if (cfg.enableMarketFilter && !isGlobal && mktReg && !mktReg.aboveMa60 && base.score < 85) {
            key = 'watch';
            strategyTag = '濾網';
            actionNote = `大盤濾網攔截（加權指數 ${fmtNum(mktReg.close, 0)} < 季線 ${fmtNum(mktReg.ma60, 0)} 且個股評分 ${base.score} < 85），暫轉觀望`;
            reason = `${actionNote} ｜ ${base.reason}`;
          } else if (isSwingEvo && cfg.enableEcPosFilter && ecMom !== null && ecMom < 0) {
            key = 'watch';
            strategyTag = '動能待正';
            actionNote = `充能正動能濾網(S5)：充能動能 ${ecMom.toFixed(2)} < 0 尚未翻正，暫轉觀望`;
            reason = `${actionNote} ｜ ${base.reason}`;
          } else {
            pos = { entryPx: close, peakPx: close, entryDate: item?.date || '', partialTaken: false, weight: 1.0 };
            breakCnt = 0;
            strategyTag = isSwingEvo ? (cfg.enableEcPosFilter ? 'S5進' : 'S2進') : '分批進';
            actionNote = `${meta.shortName}進場（成本 ${fmtNum(close, 2)}）`;
            posInfo = { inPos: true, entryPx: close, retPct: 0, peakRetPct: 0, weight: 1.0, breakCnt: 0, partialTaken: false };
          }
        }
      } else {
        if (close > pos.peakPx) pos.peakPx = close;
        const retPct = pos.entryPx > 0 ? ((close - pos.entryPx) / pos.entryPx * 100) : 0;
        const peakRetPct = pos.entryPx > 0 ? ((pos.peakPx - pos.entryPx) / pos.entryPx * 100) : 0;
        // 終極進化 S5/S2：出場改守「長河下緣（或極弱出清且破最佳均線）連 3 日」，避開短線 MA 洗盤
        const brk = isSwingEvo
          ? (hasRiver ? (riverBelowLong || (base.key === 'clear' && !bmAbove)) : (!bmAbove || base.key === 'clear'))
          : (!bmAbove || base.key === 'clear' || riverBelowLong);
        breakCnt = brk ? (breakCnt + 1) : 0;

        // 1. 極端黑天鵝硬停損
        if (cfg.hardStopPct > 0 && retPct <= -cfg.hardStopPct) {
          key = 'clear';
          strategyTag = '硬停損';
          actionNote = `觸發 -${cfg.hardStopPct}% 硬停損出清（成本 ${fmtNum(pos.entryPx, 2)} · 損益 ${retPct.toFixed(1)}%）`;
          reason = `${actionNote} ｜ ${base.reason}`;
          posInfo = { inPos: false, exited: true, entryPx: pos.entryPx, retPct, peakRetPct, weight: pos.weight, breakCnt, partialTaken: pos.partialTaken };
          pos = null;
          breakCnt = 0;
        }
        // 2. 終極進化 S5/S2：雙階梯呼吸式移動鎖利（2.5~6%回吐1.5%鎖勝 / 6~14%回吐3%鎖利 / ≥14%放飛大波段）
        else if (
          isSwingEvo &&
          cfg.enableBreathLock &&
          peakRetPct >= 2.5 && peakRetPct < 6 &&
          retPct <= Math.max(0.4, peakRetPct - 1.5)
        ) {
          key = 'sell';
          strategyTag = '微利鎖勝';
          actionNote = `第1階呼吸鎖勝（高點 +${peakRetPct.toFixed(1)}% 回吐至 +${retPct.toFixed(1)}%，將小賺鎖成勝單）`;
          reason = `${actionNote} ｜ ${base.reason}`;
          posInfo = { inPos: false, exited: true, entryPx: pos.entryPx, retPct, peakRetPct, weight: pos.weight, breakCnt, partialTaken: pos.partialTaken };
          pos = null;
          breakCnt = 0;
        } else if (
          isSwingEvo &&
          cfg.enableBreathLock &&
          peakRetPct >= 6 && peakRetPct < 14 &&
          retPct <= Math.max(2.0, peakRetPct - 3.0)
        ) {
          key = 'sell';
          strategyTag = '中波鎖利';
          actionNote = `第2階呼吸鎖利（高點 +${peakRetPct.toFixed(1)}% 回吐至 +${retPct.toFixed(1)}%，鎖住波段利潤）`;
          reason = `${actionNote} ｜ ${base.reason}`;
          posInfo = { inPos: false, exited: true, entryPx: pos.entryPx, retPct, peakRetPct, weight: pos.weight, breakCnt, partialTaken: pos.partialTaken };
          pos = null;
          breakCnt = 0;
        }
        // 3. 連 N 日破線防洗盤確認出場（S5/S2 守長河連3日；保守分批守連2日）
        else if (breakCnt >= needBreakDays) {
          key = base.key === 'clear' ? 'clear' : 'sell';
          strategyTag = isSwingEvo ? '破長河出' : '破線確認';
          actionNote = isSwingEvo
            ? `連3日跌破長河下緣確認出場（損益 ${retPct >= 0 ? '+' : ''}${retPct.toFixed(1)}%）`
            : `連2日跌破最佳均線／長河確認出場（損益 ${retPct >= 0 ? '+' : ''}${retPct.toFixed(1)}%）`;
          reason = `${actionNote} ｜ ${base.reason}`;
          posInfo = { inPos: false, exited: true, entryPx: pos.entryPx, retPct, peakRetPct, weight: pos.weight, breakCnt, partialTaken: pos.partialTaken };
          pos = null;
          breakCnt = 0;
        }
        // 4. 保守分批模式（終極 D）：首次獲利達 +5% 提示先賣一半鎖勝率
        else if (mode === 'conservative_split' && !pos.partialTaken && retPct >= 5) {
          pos.partialTaken = true;
          pos.weight = 0.5;
          key = 'sell';
          strategyTag = '分批出半';
          actionNote = `獲利達 +${retPct.toFixed(1)}%：先分批鎖利 50%，剩餘 50% 守連2日破線抱大波段`;
          reason = `${actionNote} ｜ ${base.reason}`;
          posInfo = { inPos: true, entryPx: pos.entryPx, retPct, peakRetPct, weight: 0.5, breakCnt, partialTaken: true };
        }
        // 5. 持倉續抱（未達連 N 日破線前防洗盤緩衝，或 ≥14% 大波段放飛）
        else {
          if (breakCnt > 0 && breakCnt < needBreakDays && ['sell', 'clear', 'flat'].includes(base.key)) {
            key = 'watch';
            strategyTag = `防洗${breakCnt}/${needBreakDays}`;
            actionNote = `防洗盤緩衝（破線第 ${breakCnt}/${needBreakDays} 日未確認，持倉 ${retPct >= 0 ? '+' : ''}${retPct.toFixed(1)}%）`;
            reason = `${actionNote} ｜ ${base.reason}`;
          } else if (['sell', 'flat'].includes(base.key)) {
            key = 'watch';
            strategyTag = (peakRetPct >= 14 && isSwingEvo) ? '大波段' : (pos.partialTaken ? '餘半抱' : '續抱');
            actionNote = `${isSwingEvo && peakRetPct >= 14 ? '已進 ≥14% 主升段放飛區續抱' : '波段續抱中'}（成本 ${fmtNum(pos.entryPx, 2)} · 損益 ${retPct >= 0 ? '+' : ''}${retPct.toFixed(1)}% · 高點 +${peakRetPct.toFixed(1)}%）`;
            reason = `${actionNote} ｜ ${base.reason}`;
          } else {
            strategyTag = (peakRetPct >= 14 && isSwingEvo) ? '大波段' : (pos.partialTaken ? '餘半抱' : meta.badgeTag);
            const tierHint = isSwingEvo && cfg.enableBreathLock
              ? (peakRetPct >= 14 ? ' · 主升段放飛區' : (peakRetPct >= 6 ? ' · 第2階鎖利警戒' : (peakRetPct >= 2.5 ? ' · 第1階微利保護' : '')))
              : '';
            actionNote = `持倉${pos.partialTaken ? '(餘50%)' : ''} ${retPct >= 0 ? '+' : ''}${retPct.toFixed(1)}%（高點 +${peakRetPct.toFixed(1)}%${tierHint}）`;
          }
          posInfo = { inPos: true, entryPx: pos.entryPx, retPct, peakRetPct, weight: pos.weight, breakCnt, partialTaken: pos.partialTaken };
        }
      }

      results[i] = {
        ...base,
        key,
        reason,
        strategyMode: mode,
        strategyTag,
        actionNote,
        posInfo,
        mktReg,
        mktBull,
      };
    }
    cache = { key: cacheKey, scanStart, results };
    state._tradeSignalSeriesCache = cache;
  }

  if (cache.results[fullIdx]) return cache.results[fullIdx];
  const fallback = computeTradeSignalDecision(
    arr[fullIdx],
    fullIdx > 0 ? arr[fullIdx - 1] : null,
    fullIdx > 1 ? arr[fullIdx - 2] : null
  );
  fallback.strategyMode = mode;
  fallback.strategyTag = getTradeSignalStrategyMeta(mode).badgeTag;
  return fallback;
}

function buildStrategyModeTooltipHtml(decRes) {
  if (!decRes || !decRes.strategyMode || decRes.strategyMode === 'standard') return '';
  const cfg = getTradeSignalBadgeCfg();
  const meta = getTradeSignalStrategyMeta(decRes.strategyMode);
  const mktTxt = !cfg.enableMarketFilter
    ? '<span class="text-slate-400">大盤濾網:關</span>'
    : (decRes.mktReg
      ? `<span class="${decRes.mktReg.aboveMa60 ? 'text-rose-300' : 'text-emerald-300'} font-semibold">大盤季線:${decRes.mktReg.aboveMa60 ? '多頭' : '空頭'}</span>`
      : '<span class="text-slate-400">大盤季線:載入中</span>');
  const posTxt = decRes.posInfo
    ? (decRes.posInfo.inPos
      ? `<span class="${decRes.posInfo.retPct >= 0 ? 'text-rose-300' : 'text-emerald-300'} font-mono">持倉${decRes.posInfo.partialTaken ? '(50%)' : ''} ${decRes.posInfo.retPct >= 0 ? '+' : ''}${decRes.posInfo.retPct.toFixed(1)}% · 高+${decRes.posInfo.peakRetPct.toFixed(1)}%</span>`
      : `<span class="text-amber-300 font-mono">當根出場 ${decRes.posInfo.retPct >= 0 ? '+' : ''}${decRes.posInfo.retPct.toFixed(1)}%</span>`)
    : '<span class="text-slate-400">策略空手待機</span>';
  const noteLine = decRes.actionNote
    ? `<div class="text-[9.5px] text-amber-200/95 leading-snug mt-0.5">${decRes.actionNote}</div>`
    : '';
  return `
    <div class="mt-1.5 px-2 py-1 rounded bg-sky-950/55 border border-sky-500/35 text-[10px] font-sans">
      <div class="flex items-center justify-between gap-2">
        <span class="text-sky-300 font-bold">⚡ ${meta.shortName}${decRes.strategyTag ? ` · ${decRes.strategyTag}` : ''}</span>
        ${mktTxt}
      </div>
      <div class="flex items-center justify-between gap-2 mt-0.5 text-[9.5px]">
        ${posTxt}
        <button type="button" onclick="event.stopPropagation(); openTradeSignalBadgeModal();" class="pointer-events-auto text-sky-300 hover:text-white underline cursor-pointer">切換模式</button>
      </div>
      ${noteLine}
    </div>
  `;
}

function initTradeSignalBadgeDrag() {
  const badge = document.getElementById('tradeSignalBadge');
  if (!badge || badge.dataset.dragBound === '1') return;
  badge.dataset.dragBound = '1';

  let dragState = null;
  const onPointerDown = (e) => {
    if (!state.layoutEditMode) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target && e.target.closest('button')) return;
    const rect = badge.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      moved: false,
    };
    e.stopPropagation();
    try { badge.setPointerCapture(e.pointerId); } catch (_e) {}
  };

  const onPointerMove = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < 3) return;
    dragState.moved = true;
    e.preventDefault();
    e.stopPropagation();
    if (badge.parentElement !== document.body) {
      document.body.appendChild(badge);
      try { badge.setPointerCapture(e.pointerId); } catch (_e) {}
    }
    badge.style.position = 'fixed';
    badge.style.zIndex = '9975';
    const maxX = Math.max(4, window.innerWidth - Math.max(badge.offsetWidth, 80) - 4);
    const maxY = Math.max(4, window.innerHeight - Math.max(badge.offsetHeight, 32) - 4);
    const nx = Math.max(4, Math.min(dragState.startLeft + dx, maxX));
    const ny = Math.max(4, Math.min(dragState.startTop + dy, maxY));
    badge.style.left = `${Math.round(nx)}px`;
    badge.style.top = `${Math.round(ny)}px`;
    const cfg = getTradeSignalBadgeCfg();
    cfg.pos = (typeof encodeFloatingBadgePos === 'function')
      ? encodeFloatingBadgePos(nx, ny, badge.offsetWidth || 100, badge.offsetHeight || 36)
      : {
          x: Math.round(nx),
          y: Math.round(ny),
          rx: Number(((nx - 4) / Math.max(1, maxX - 4)).toFixed(4)),
          ry: Number(((ny - 4) / Math.max(1, maxY - 4)).toFixed(4)),
          savedW: window.innerWidth,
          savedH: window.innerHeight,
        };
    state.tradeSignalBadgeCfg = cfg;
  };

  const finishDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    try { badge.releasePointerCapture(e.pointerId); } catch (_e) {}
    dragState = null;
    if (wasMoved && state.tradeSignalBadgeCfg?.pos) {
      e.stopPropagation();
      try { localStorage.setItem('trade_signal_badge_cfg_v1', JSON.stringify(state.tradeSignalBadgeCfg)); } catch (_e) {}
    }
  };

  badge.addEventListener('pointerdown', onPointerDown);
  badge.addEventListener('pointermove', onPointerMove);
  badge.addEventListener('pointerup', finishDrag);
  badge.addEventListener('pointercancel', finishDrag);
  badge.addEventListener('dblclick', (e) => {
    if (!state.layoutEditMode) return;
    if (e.target && e.target.closest('button')) return;
    e.stopPropagation();
    resetTradeSignalBadgePos();
  });
}

function updateTradeSignalBadgeUI() {
  const badge = document.getElementById('tradeSignalBadge');
  const home = document.getElementById('tradeSignalBadgeHome');
  const txtEl = document.getElementById('tradeSignalBadgeText');
  const modeTagEl = document.getElementById('tradeSignalBadgeModeTag');
  const scEl = document.getElementById('tradeSignalBadgeScore');
  if (!badge || !txtEl) return;
  initTradeSignalBadgeDrag();
  const cfg = getTradeSignalBadgeCfg();
  if (cfg.enabled === false) {
    badge.classList.add('hidden');
    return;
  }
  badge.classList.remove('hidden');

  const arr = state.klineData || [];
  const idx = resolveActiveKlineFullIndex();
  const item = idx >= 0 ? arr[idx] : null;
  const decRes = idx >= 0 ? computeTradeSignalDecisionAt(idx) : computeTradeSignalDecision(null, null, null);
  const st = cfg.styles[decRes.key] || cfg.styles.watch;

  const hdrZone = document.getElementById('headerLayoutZone');
  const isHdrFreeMode = Boolean(hdrZone && hdrZone.classList.contains('header-free-mode'));
  const nearSavedW = (typeof isFloatingBadgeNearSavedWidth === 'function')
    ? isFloatingBadgeNearSavedWidth(cfg.pos)
    : (!cfg.pos || !Number.isFinite(Number(cfg.pos.savedW)) || Math.abs(window.innerWidth - Number(cfg.pos.savedW)) <= 80);
  const useFloatingPos = Boolean(
    cfg.pos &&
    Number.isFinite(cfg.pos.x) &&
    Number.isFinite(cfg.pos.y) &&
    (state.layoutEditMode || (window.innerWidth >= 1280 && isHdrFreeMode && nearSavedW))
  );
  const isUnlocked = Boolean(state.layoutEditMode);
  const fullSig = [
    decRes.key, st.label, st.bg, st.border, st.text,
    cfg.strategyMode, decRes.strategyTag || '', cfg.showScore ? decRes.score : '',
    cfg.borderWidth, cfg.glowIntensity, cfg.bgOpacity, cfg.borderStyle, cfg.fontSize, cfg.minWidth, cfg.padX, cfg.padY, cfg.shape,
    useFloatingPos ? `F:${cfg.pos.x},${cfg.pos.y},${cfg.pos.rx},${cfg.pos.ry}` : 'D',
    window.innerWidth, window.innerHeight, isUnlocked ? 1 : 0, isHdrFreeMode ? 1 : 0,
  ].join('|');
  if (badge._lastFullSig === fullSig) {
    if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
    return;
  }
  badge._lastFullSig = fullSig;

  txtEl.textContent = st.label || '觀望';
  if (modeTagEl) {
    if (cfg.strategyMode !== 'standard' && decRes.strategyTag) {
      modeTagEl.textContent = decRes.strategyTag;
      modeTagEl.classList.remove('hidden');
    } else {
      modeTagEl.classList.add('hidden');
    }
  }
  if (scEl) {
    if (cfg.showScore && item) {
      scEl.textContent = `${decRes.score}`;
      scEl.classList.remove('hidden');
    } else {
      scEl.classList.add('hidden');
    }
  }

  // 套用外觀：圖框／大小／顏色／框形／字型大小／霓虹燈內外雙層光暈透感
  const bw = Math.max(1, Math.min(12, Number(cfg.borderWidth) || 3));
  const glowPct = Number.isFinite(Number(cfg.glowIntensity)) ? Math.max(0, Math.min(100, Number(cfg.glowIntensity))) : 80;
  const g = (glowPct / 100) * (0.85 + bw * 0.08);
  badge.style.backgroundColor = hexToRgbaSafe(st.bg, cfg.bgOpacity);
  badge.style.backgroundImage = 'linear-gradient(135deg, rgba(255,255,255,0.30) 0%, rgba(255,255,255,0.08) 38%, rgba(255,255,255,0.0) 62%, rgba(255,255,255,0.22) 100%)';
  badge.style.backdropFilter = 'blur(8px) saturate(1.3)';
  badge.style.color = st.text;
  badge.style.borderColor = hexToRgbaSafe(st.border, 0.92);
  badge.style.borderWidth = `${bw}px`;
  badge.style.borderStyle = ['solid', 'dashed', 'double'].includes(cfg.borderStyle) ? cfg.borderStyle : 'solid';
  badge.style.boxShadow = g > 0.01
    ? [
        `0 0 ${Math.round(5 + 3 * g)}px ${hexToRgbaSafe(st.border, Math.min(1, 0.92 * g))}`,
        `0 0 ${Math.round(12 + 10 * g)}px ${hexToRgbaSafe(st.border, Math.min(1, 0.68 * g))}`,
        `0 0 ${Math.round(22 + 18 * g)}px ${hexToRgbaSafe(st.border, Math.min(1, 0.38 * g))}`,
        `inset 0 0 ${Math.round(6 + 7 * g)}px ${hexToRgbaSafe(st.border, Math.min(1, 0.72 * g))}`,
        `inset 0 0 ${Math.round(14 + 12 * g)}px ${hexToRgbaSafe(st.border, Math.min(1, 0.34 * g))}`,
        'inset 0 1px 2px rgba(255,255,255,0.82)',
        '0 4px 16px rgba(0,0,0,0.48)',
      ].join(', ')
    : 'inset 0 1px 1.5px rgba(255,255,255,0.65), 0 4px 14px rgba(0,0,0,0.45)';
  badge.style.fontSize = `${Math.max(11, Math.min(36, Number(cfg.fontSize) || 16))}px`;
  badge.style.minWidth = `${Math.max(60, Math.min(260, Number(cfg.minWidth) || 96))}px`;
  badge.style.padding = `${Math.max(2, Math.min(22, Number(cfg.padY) || 5))}px ${Math.max(6, Math.min(44, Number(cfg.padX) || 16))}px`;

  if (cfg.shape === 'square') {
    badge.style.borderRadius = '0px';
    badge.style.clipPath = '';
  } else if (cfg.shape === 'pill') {
    badge.style.borderRadius = '9999px';
    badge.style.clipPath = '';
  } else if (cfg.shape === 'chamfer') {
    badge.style.borderRadius = '2px';
    badge.style.clipPath = 'polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%)';
  } else {
    badge.style.borderRadius = '6px';
    badge.style.clipPath = '';
  }

  // 套用位置：與頂部所有卡片同步自適應規則（已於上方計算 useFloatingPos 與簽章快取，避免重複 Reflow）
  if (useFloatingPos) {
    if (badge.parentElement !== document.body) document.body.appendChild(badge);
    badge.style.position = 'fixed';
    badge.style.zIndex = '9975';
    const bw = Math.max(badge.offsetWidth, 80);
    const bh = Math.max(badge.offsetHeight, 32);
    const resolved = (typeof resolveFloatingBadgeCoords === 'function')
      ? resolveFloatingBadgeCoords(cfg.pos, bw, bh)
      : { x: cfg.pos.x, y: cfg.pos.y, scale: 1 };
    badge.style.left = `${resolved.x}px`;
    badge.style.top = `${resolved.y}px`;
    if (resolved.scale && resolved.scale < 0.995) {
      badge.style.transformOrigin = 'top left';
      badge.style.transform = `scale(${resolved.scale.toFixed(4)})`;
    } else {
      badge.style.transformOrigin = '';
      badge.style.transform = '';
    }
  } else {
    if (home && badge.parentElement !== home) home.appendChild(badge);
    badge.style.position = '';
    badge.style.zIndex = '';
    badge.style.left = '';
    badge.style.top = '';
    badge.style.transformOrigin = '';
    badge.style.transform = '';
  }

  // 鎖定／解鎖狀態比照其他卡片（僅於解除「版面鎖定」時可自由拖曳移動）
  badge.classList.toggle('cursor-move', isUnlocked);
  badge.classList.toggle('cursor-default', !isUnlocked);
  badge.classList.toggle('touch-none', isUnlocked);
  badge.style.outline = isUnlocked ? '2px dashed rgba(251, 191, 36, 0.9)' : '';
  badge.style.outlineOffset = isUnlocked ? '2px' : '';

  const flCnt = decRes.flData ? `旗艦 ${decRes.flData.bullCnt}多/${decRes.flData.bearCnt}空` : '';
  const subCnt = decRes.subData ? `副圖 ${decRes.subData.bullCnt}多/${decRes.subData.bearCnt}空` : '';
  const modeMeta = getTradeSignalStrategyMeta(cfg.strategyMode);
  const lockHint = isUnlocked
    ? '已解鎖：按住拖曳可全視窗自由移動；雙擊還原頂部位置；點 ⚙ 切換模式與自訂外觀'
    : '位置已鎖定（解除右上「版面鎖定」後可自由移動）；點 ⚙ 切換策略模式與自訂外觀';
  badge.title = `【${st.label}｜${modeMeta.shortName}】${decRes.reason}${flCnt ? ' · ' + flCnt : ''}${subCnt ? ' · ' + subCnt : ''}\n${lockHint}`;
  if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
}

function setTradeSignalStrategyMode(mode) {
  const valid = ['standard', 'swing_lock', 'conservative_split'].includes(mode) ? mode : 'standard';
  const cfg = getTradeSignalBadgeCfg();
  cfg.strategyMode = valid;
  if (valid === 'swing_lock') {
    cfg.enableMarketFilter = true;
    cfg.enableBreathLock = true;
    cfg.hardStopPct = 8;
  } else if (valid === 'conservative_split') {
    cfg.enableMarketFilter = true;
    cfg.hardStopPct = 7;
  }
  saveTradeSignalBadgeCfg(cfg);
  renderTradeSignalBadgeModalBody();
}

function openTradeSignalBadgeModal() {
  const modal = document.getElementById('tradeSignalBadgeModal');
  if (!modal) return;
  ensureTaiexRegimeLoaded();
  renderTradeSignalBadgeModalBody();
  modal.classList.remove('hidden');
}

function closeTradeSignalBadgeModal() {
  document.getElementById('tradeSignalBadgeModal')?.classList.add('hidden');
}

function updateTradeSignalBadgeField(field, val) {
  const cfg = getTradeSignalBadgeCfg();
  if (field === 'enabled' || field === 'showScore' || field === 'enableMarketFilter' || field === 'enableBreathLock' || field === 'enableEcPosFilter') {
    cfg[field] = Boolean(val);
  } else if (field === 'shape' || field === 'borderStyle' || field === 'strategyMode') {
    cfg[field] = String(val);
  } else if (field === 'bgOpacity') {
    const f = parseFloat(val);
    if (Number.isFinite(f)) cfg.bgOpacity = Math.max(0.15, Math.min(1, f));
  } else if (field === 'hardStopPct') {
    const f = parseFloat(val);
    if (Number.isFinite(f)) cfg.hardStopPct = Math.max(3, Math.min(15, f));
  } else {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    const limits = {
      borderWidth: [1, 12], glowIntensity: [0, 100], fontSize: [11, 36], minWidth: [60, 260], padX: [6, 44], padY: [2, 22],
    }[field] || [0, 999];
    cfg[field] = Math.max(limits[0], Math.min(limits[1], n));
  }
  saveTradeSignalBadgeCfg(cfg);
  renderTradeSignalBadgeModalBody();
}

function updateTradeSignalBadgeStyle(stateKey, prop, val) {
  const cfg = getTradeSignalBadgeCfg();
  if (!cfg.styles[stateKey]) return;
  cfg.styles[stateKey][prop] = String(val);
  saveTradeSignalBadgeCfg(cfg);
}

function resetTradeSignalBadgePos() {
  const cfg = getTradeSignalBadgeCfg();
  cfg.pos = null;
  saveTradeSignalBadgeCfg(cfg);
  renderTradeSignalBadgeModalBody();
}

function getChartTradeLampCfg() {
  if (!state.chartTradeLampCfg) {
    try {
      const saved = JSON.parse(localStorage.getItem('chart_trade_lamp_cfg_v1') || 'null');
      state.chartTradeLampCfg = (typeof normalizeChartTradeLampCfg === 'function')
        ? normalizeChartTradeLampCfg(saved)
        : saved;
    } catch (_e) {}
  }
  return (typeof normalizeChartTradeLampCfg === 'function')
    ? normalizeChartTradeLampCfg(state.chartTradeLampCfg)
    : (state.chartTradeLampCfg || {
        enabled: true, showBuy: true, showSell: true, minBuyScore: 60, maxSellScore: 50,
        fontSize: 11, radius: 11, borderWidth: 2.2, glowIntensity: 85,
        buyText: '買', buyTextColor: '#ffffff', buyBgColor: '#dc2626', buyBorderColor: '#ff5252',
        sellText: '賣', sellTextColor: '#ffffff', sellBgColor: '#16a34a', sellBorderColor: '#4ade80',
      });
}

function saveChartTradeLampCfg(nextCfg) {
  state.chartTradeLampCfg = (typeof normalizeChartTradeLampCfg === 'function')
    ? normalizeChartTradeLampCfg(nextCfg)
    : nextCfg;
  try { localStorage.setItem('chart_trade_lamp_cfg_v1', JSON.stringify(state.chartTradeLampCfg)); } catch (_e) {}
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
  if (state.instCardMode === 'screener') {
    if (state.smartScreener?.mode === 'invest_report' && typeof renderInvestReportUI === 'function') renderInvestReportUI();
    else if (typeof renderSmartScreenerList === 'function') renderSmartScreenerList();
  }
}

function updateChartTradeLampField(field, val, isLiveRange = false) {
  const cur = getChartTradeLampCfg();
  if (['enabled', 'showBuy', 'includeWatchInBuy', 'showSell', 'showScore', 'hideWhenIdle', 'showBarMarkers', 'intradayBuyBlinkEnabled', 'showScreenerDot', 'screenerDotBlinkEnabled'].includes(field)) {
    cur[field] = Boolean(val);
  } else if (field === 'fontFamily') {
    cur.fontFamily = ['sans', 'mono', 'serif'].includes(val) ? val : 'sans';
  } else if (['buyText', 'sellText', 'idleText', 'buyTextColor', 'buyBgColor', 'buyBorderColor', 'sellTextColor', 'sellBgColor', 'sellBorderColor', 'screenerDotColor'].includes(field)) {
    cur[field] = String(val);
  } else if (field === 'borderWidth') {
    const f = parseFloat(val);
    if (!Number.isFinite(f)) return;
    cur.borderWidth = Math.max(1, Math.min(12, Number(f.toFixed(1))));
  } else if (field === 'bgOpacity') {
    const f = parseFloat(val);
    if (!Number.isFinite(f)) return;
    cur.bgOpacity = Math.max(0.2, Math.min(1, Number(f.toFixed(2))));
  } else if (field === 'intradayBuyBlinkFreq' || field === 'screenerDotBlinkFreq') {
    const f = parseFloat(val);
    if (!Number.isFinite(f)) return;
    cur[field] = Math.max(0.3, Math.min(5.0, Number(f.toFixed(1))));
  } else {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    cur[field] = n;
  }
  saveChartTradeLampCfg(cur);
  if (field === 'enabled' && typeof getMainChartVis === 'function') {
    const vis = getMainChartVis();
    vis.tradeLamp = Boolean(cur.enabled);
    state.mainChartVis = vis;
    try { localStorage.setItem('main_chart_vis_cfg_v1', JSON.stringify(vis)); } catch (_e) {}
    if (typeof updateMainVisBtnBadge === 'function') updateMainVisBtnBadge();
  }
  if (state.mainVisDrawerOpen && typeof renderMainVisDrawerUI === 'function') {
    renderMainVisDrawerUI();
  }
  const lampModal = document.getElementById('chartTradeLampModal');
  if (lampModal && !lampModal.classList.contains('hidden')) {
    if (isLiveRange) {
      if (field === 'intradayBuyBlinkFreq') {
        const el = document.getElementById('intradayBlinkFreqLabel');
        if (el) el.textContent = `${cur.intradayBuyBlinkFreq.toFixed(1)} 次/秒 (每 ${(1 / Math.max(0.3, cur.intradayBuyBlinkFreq)).toFixed(2)} 秒)`;
      } else if (field === 'screenerDotSize') {
        const el = document.getElementById('screenerDotSizeLabel');
        if (el) el.textContent = `${cur.screenerDotSize} px`;
      } else if (field === 'screenerDotBlinkFreq') {
        const el = document.getElementById('screenerDotBlinkFreqLabel');
        if (el) el.textContent = `${cur.screenerDotBlinkFreq.toFixed(1)} 次/秒 (每 ${(1 / Math.max(0.3, cur.screenerDotBlinkFreq)).toFixed(2)} 秒)`;
      }
    } else if (['enabled', 'showBuy', 'includeWatchInBuy', 'showSell', 'showScore', 'hideWhenIdle', 'showBarMarkers', 'intradayBuyBlinkEnabled', 'intradayBuyBlinkFreq', 'showScreenerDot', 'screenerDotSize', 'screenerDotColor', 'screenerDotBlinkEnabled', 'screenerDotBlinkFreq', 'fontFamily', 'glowIntensity', 'borderWidth', 'bgOpacity', 'size', 'fontSize', 'radius', 'minBuyScore', 'maxSellScore'].includes(field)) {
      renderChartTradeLampModalBody();
    }
  }
}

function resetChartTradeLampPos() {
  const cur = getChartTradeLampCfg();
  cur.pos = null;
  saveChartTradeLampCfg(cur);
  if (typeof showActionToast === 'function') showActionToast('已將買／賣圓形霓虹燈還原至主圖右上空白處');
}

function openChartTradeLampSettings() {
  const modal = document.getElementById('chartTradeLampModal');
  if (!modal) {
    openTradeSignalBadgeModal();
    return;
  }
  renderChartTradeLampModalBody();
  modal.classList.remove('hidden');
}

function closeChartTradeLampModal() {
  document.getElementById('chartTradeLampModal')?.classList.add('hidden');
}

function renderChartTradeLampModalBody() {
  const body = document.getElementById('chartTradeLampModalBody');
  if (!body) return;
  const lc = getChartTradeLampCfg();
  const esc = (s) => String(s ?? '').replace(/"/g, '&quot;');
  body.innerHTML = `
    <div id="chartTradeLampSettingsSection" class="space-y-3">
      <div class="bg-slate-900/80 border border-rose-500/35 rounded-lg p-2.5 space-y-2">
        <div class="text-rose-300 font-semibold">亮燈條件與顯示開關</div>
        <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-200">
          <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
            <input type="checkbox" ${lc.enabled ? 'checked' : ''} onchange="updateChartTradeLampField('enabled', this.checked)" class="accent-rose-400 rounded cursor-pointer">
            <span>啟用圓形亮燈</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${lc.showBuy ? 'checked' : ''} onchange="updateChartTradeLampField('showBuy', this.checked)" class="accent-red-400 rounded cursor-pointer">
            <span class="text-rose-300">買點亮燈</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer" title="投資建議為「觀望」且綜合評分達買點門檻時，亦亮起買點圓燈（自動排除多方觀察減碼／多方減碼）">
            <input type="checkbox" ${lc.includeWatchInBuy !== false ? 'checked' : ''} onchange="updateChartTradeLampField('includeWatchInBuy', this.checked)" class="accent-amber-400 rounded cursor-pointer">
            <span class="text-amber-300">觀望納買點(≥買分)</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${lc.showSell ? 'checked' : ''} onchange="updateChartTradeLampField('showSell', this.checked)" class="accent-emerald-400 rounded cursor-pointer">
            <span class="text-emerald-300">賣點亮燈</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${lc.showScore ? 'checked' : ''} onchange="updateChartTradeLampField('showScore', this.checked)" class="accent-sky-400 rounded cursor-pointer">
            <span>顯示評分</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${lc.hideWhenIdle ? 'checked' : ''} onchange="updateChartTradeLampField('hideWhenIdle', this.checked)" class="accent-slate-400 rounded cursor-pointer">
            <span>無訊號時隱藏</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${lc.showBarMarkers ? 'checked' : ''} onchange="updateChartTradeLampField('showBarMarkers', this.checked)" class="accent-cyan-400 rounded cursor-pointer">
            <span>同步標示歷史K棒</span>
          </label>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-1 font-mono text-[10.5px]">
          <label class="flex items-center justify-between gap-2 bg-terminal-bg/80 border border-terminal-border rounded px-2 py-1 text-slate-300">
            <span>買進評分門檻 ≥</span>
            <input type="number" min="0" max="100" step="5" value="${lc.minBuyScore}" onchange="updateChartTradeLampField('minBuyScore', this.value)" class="w-14 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-white text-center">
          </label>
          <label class="flex items-center justify-between gap-2 bg-terminal-bg/80 border border-terminal-border rounded px-2 py-1 text-slate-300">
            <span>賣出評分門檻 ≤</span>
            <input type="number" min="0" max="100" step="5" value="${lc.maxSellScore}" onchange="updateChartTradeLampField('maxSellScore', this.value)" class="w-14 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-white text-center">
          </label>
        </div>
        <div class="pt-2 mt-1 border-t border-rose-500/25 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-amber-300" title="於分K線模式（1/3/5/10/15/30/60分，含個股／加權／櫃買／台指期等）中，投資建議觸發「反彈／買進」並符合最佳買點亮燈「買」條件時，以一閃一滅方式提醒">
              <input type="checkbox" ${lc.intradayBuyBlinkEnabled !== false ? 'checked' : ''} onchange="updateChartTradeLampField('intradayBuyBlinkEnabled', this.checked)" class="accent-amber-400 rounded cursor-pointer">
              <span>⚡ 分K「反彈／買進」一閃一滅提醒</span>
            </label>
            <div class="flex items-center gap-1 text-[10px]">
              <button type="button" onclick="updateChartTradeLampField('intradayBuyBlinkFreq', 0.6)" class="px-1.5 py-0.5 rounded border cursor-pointer ${Math.abs((lc.intradayBuyBlinkFreq ?? 1.2) - 0.6) < 0.05 ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}">慢</button>
              <button type="button" onclick="updateChartTradeLampField('intradayBuyBlinkFreq', 1.2)" class="px-1.5 py-0.5 rounded border cursor-pointer ${Math.abs((lc.intradayBuyBlinkFreq ?? 1.2) - 1.2) < 0.05 ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}">中</button>
              <button type="button" onclick="updateChartTradeLampField('intradayBuyBlinkFreq', 2.5)" class="px-1.5 py-0.5 rounded border cursor-pointer ${Math.abs((lc.intradayBuyBlinkFreq ?? 1.2) - 2.5) < 0.05 ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}">快</button>
            </div>
          </div>
          <div class="flex items-center gap-2 font-mono text-[10.5px] ${lc.intradayBuyBlinkEnabled !== false ? 'text-slate-200' : 'text-slate-500 opacity-60'}">
            <span class="shrink-0">閃/滅頻率</span>
            <input type="range" min="0.3" max="5" step="0.1" value="${lc.intradayBuyBlinkFreq ?? 1.2}" oninput="updateChartTradeLampField('intradayBuyBlinkFreq', this.value, true)" onchange="updateChartTradeLampField('intradayBuyBlinkFreq', this.value, false)" class="flex-1 accent-amber-400 cursor-pointer">
            <span id="intradayBlinkFreqLabel" class="shrink-0 text-amber-300">${Number(lc.intradayBuyBlinkFreq ?? 1.2).toFixed(1)} 次/秒 (每 ${(1 / Math.max(0.3, Number(lc.intradayBuyBlinkFreq ?? 1.2))).toFixed(2)} 秒)</span>
          </div>
        </div>
        <div class="pt-2 mt-1 border-t border-rose-500/25 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-rose-200" title="智慧選股（含條件勾選／AI選股／回測）清單中，凡符合最佳買點亮燈「買」條件之個股，於股號前方比照漲停燈顯示發光小圓點">
              <input type="checkbox" ${lc.showScreenerDot !== false ? 'checked' : ''} onchange="updateChartTradeLampField('showScreenerDot', this.checked)" class="accent-rose-400 rounded cursor-pointer">
              <span>● 智慧選股 · 股號前最佳買點小圓點</span>
            </label>
            <div class="flex items-center gap-2 text-[10.5px] text-slate-300">
              <label class="inline-flex items-center gap-1 cursor-pointer">
                <input type="color" value="${lc.screenerDotColor || lc.buyBgColor || '#dc2626'}" oninput="updateChartTradeLampField('screenerDotColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
                <span>圓點色</span>
              </label>
              ${lc.screenerDotColor ? `<button type="button" onclick="updateChartTradeLampField('screenerDotColor', '')" class="px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-[9.5px] cursor-pointer">同圓燈色</button>` : ''}
            </div>
          </div>
          <div class="flex items-center gap-2 font-mono text-[10.5px] ${lc.showScreenerDot !== false ? 'text-slate-200' : 'text-slate-500 opacity-60'}">
            <span class="shrink-0">圓點大小</span>
            <input type="range" min="5" max="14" step="1" value="${lc.screenerDotSize ?? 8}" oninput="updateChartTradeLampField('screenerDotSize', this.value, true)" onchange="updateChartTradeLampField('screenerDotSize', this.value, false)" class="flex-1 accent-rose-400 cursor-pointer">
            <span id="screenerDotSizeLabel" class="shrink-0 text-rose-300">${Number(lc.screenerDotSize ?? 8)} px</span>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 ${lc.showScreenerDot !== false ? '' : 'opacity-50'}">
            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-amber-300" title="智慧選股股號前方符合最佳買點亮燈之小圓點，以一閃一滅方式提醒">
              <input type="checkbox" ${lc.screenerDotBlinkEnabled !== false ? 'checked' : ''} onchange="updateChartTradeLampField('screenerDotBlinkEnabled', this.checked)" class="accent-amber-400 rounded cursor-pointer">
              <span>⚡ 買點小圓點一閃一滅提醒</span>
            </label>
            <div class="flex items-center gap-1 text-[10px]">
              <button type="button" onclick="updateChartTradeLampField('screenerDotBlinkFreq', 0.6)" class="px-1.5 py-0.5 rounded border cursor-pointer ${Math.abs((lc.screenerDotBlinkFreq ?? 1.2) - 0.6) < 0.05 ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}">慢</button>
              <button type="button" onclick="updateChartTradeLampField('screenerDotBlinkFreq', 1.2)" class="px-1.5 py-0.5 rounded border cursor-pointer ${Math.abs((lc.screenerDotBlinkFreq ?? 1.2) - 1.2) < 0.05 ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}">中</button>
              <button type="button" onclick="updateChartTradeLampField('screenerDotBlinkFreq', 2.5)" class="px-1.5 py-0.5 rounded border cursor-pointer ${Math.abs((lc.screenerDotBlinkFreq ?? 1.2) - 2.5) < 0.05 ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}">快</button>
            </div>
          </div>
          <div class="flex items-center gap-2 font-mono text-[10.5px] ${(lc.showScreenerDot !== false && lc.screenerDotBlinkEnabled !== false) ? 'text-slate-200' : 'text-slate-500 opacity-60'}">
            <span class="shrink-0">閃/滅頻率</span>
            <input type="range" min="0.3" max="5" step="0.1" value="${lc.screenerDotBlinkFreq ?? 1.2}" oninput="updateChartTradeLampField('screenerDotBlinkFreq', this.value, true)" onchange="updateChartTradeLampField('screenerDotBlinkFreq', this.value, false)" class="flex-1 accent-amber-400 cursor-pointer">
            <span id="screenerDotBlinkFreqLabel" class="shrink-0 text-amber-300">${Number(lc.screenerDotBlinkFreq ?? 1.2).toFixed(1)} 次/秒 (每 ${(1 / Math.max(0.3, Number(lc.screenerDotBlinkFreq ?? 1.2))).toFixed(2)} 秒)</span>
          </div>
        </div>
      </div>

      <div class="bg-slate-900/80 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-cyan-300 font-semibold">字型、尺寸與霓虹光暈外觀</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型樣式</span>
            <select onchange="updateChartTradeLampField('fontFamily', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-[11px] font-sans cursor-pointer">
              <option value="sans" ${(lc.fontFamily || 'sans') === 'sans' ? 'selected' : ''}>黑體無襯線</option>
              <option value="mono" ${lc.fontFamily === 'mono' ? 'selected' : ''}>等寬字體</option>
              <option value="serif" ${lc.fontFamily === 'serif' ? 'selected' : ''}>明體襯線</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>圓圖大小 (${lc.size}px)</span>
            <input type="range" min="36" max="150" step="2" value="${lc.size}" oninput="updateChartTradeLampField('size', this.value)" class="accent-rose-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型大小 (${lc.fontSize}px)</span>
            <input type="range" min="10" max="52" step="1" value="${lc.fontSize}" oninput="updateChartTradeLampField('fontSize', this.value)" class="accent-rose-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>外框邊粗細 (${lc.borderWidth}px)</span>
            <input type="range" min="1" max="12" step="0.5" value="${lc.borderWidth}" oninput="updateChartTradeLampField('borderWidth', this.value)" class="accent-cyan-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>霓虹燈強度 (${lc.glowIntensity}%)</span>
            <input type="range" min="0" max="100" step="5" value="${lc.glowIntensity}" oninput="updateChartTradeLampField('glowIntensity', this.value)" class="accent-cyan-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>圓底透明度 (${Math.round((lc.bgOpacity ?? 0.88) * 100)}%)</span>
            <input type="range" min="0.2" max="1" step="0.05" value="${lc.bgOpacity ?? 0.88}" oninput="updateChartTradeLampField('bgOpacity', this.value)" class="accent-sky-400 mt-1 cursor-pointer">
          </label>
        </div>
      </div>

      <div class="bg-slate-900/80 border border-terminal-border rounded-lg p-2.5 space-y-2 text-[11px]">
        <div class="text-amber-300 font-semibold">文字與圓圖／霓虹外框顏色</div>
        <div class="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-terminal-border/60">
          <div class="flex items-center gap-1.5">
            <input type="text" maxlength="2" value="${esc(lc.buyText)}" oninput="updateChartTradeLampField('buyText', this.value)" class="w-11 bg-terminal-panel border border-rose-500/60 rounded px-1 py-0.5 text-center font-bold text-rose-200">
            <span class="text-rose-300 font-semibold">買點圓燈</span>
          </div>
          <div class="flex items-center gap-3 text-slate-300">
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${lc.buyBgColor}" oninput="updateChartTradeLampField('buyBgColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>圓圖色</span></label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${lc.buyBorderColor}" oninput="updateChartTradeLampField('buyBorderColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>霓虹框色</span></label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${lc.buyTextColor}" oninput="updateChartTradeLampField('buyTextColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>字色</span></label>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-terminal-border/60">
          <div class="flex items-center gap-1.5">
            <input type="text" maxlength="2" value="${esc(lc.sellText)}" oninput="updateChartTradeLampField('sellText', this.value)" class="w-11 bg-terminal-panel border border-emerald-500/60 rounded px-1 py-0.5 text-center font-bold text-emerald-200">
            <span class="text-emerald-300 font-semibold">賣點圓燈</span>
          </div>
          <div class="flex items-center gap-3 text-slate-300">
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${lc.sellBgColor}" oninput="updateChartTradeLampField('sellBgColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>圓圖色</span></label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${lc.sellBorderColor}" oninput="updateChartTradeLampField('sellBorderColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>霓虹框色</span></label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${lc.sellTextColor}" oninput="updateChartTradeLampField('sellTextColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>字色</span></label>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[10.5px] text-slate-400">
          <label class="inline-flex items-center gap-1.5">
            <span>待機顯示字</span>
            <input type="text" maxlength="2" value="${esc(lc.idleText || '觀')}" oninput="updateChartTradeLampField('idleText', this.value)" class="w-10 bg-terminal-panel border border-slate-600 rounded px-1 py-0.5 text-center font-bold text-slate-200">
          </label>
          <span>直接左鍵拖曳圓燈移動 · 雙擊還原位置</span>
        </div>
      </div>
    </div>
  `;
}

function resetChartTradeLampCfg() {
  const prevPos = getChartTradeLampCfg().pos || null;
  const def = (typeof DEFAULT_CHART_TRADE_LAMP_CFG === 'function')
    ? DEFAULT_CHART_TRADE_LAMP_CFG()
    : getChartTradeLampCfg();
  def.pos = prevPos;
  saveChartTradeLampCfg(def);
  if (state.mainVisDrawerOpen && typeof renderMainVisDrawerUI === 'function') renderMainVisDrawerUI();
  renderChartTradeLampModalBody();
}

function resetTradeSignalBadgeCfg() {
  const prevPos = state.tradeSignalBadgeCfg?.pos || null;
  const def = getDefaultTradeSignalBadgeCfg();
  def.pos = prevPos;
  saveTradeSignalBadgeCfg(def);
  renderTradeSignalBadgeModalBody();
}

function renderTradeSignalBadgeModalBody() {
  const body = document.getElementById('tradeSignalBadgeModalBody');
  if (!body) return;
  const cfg = getTradeSignalBadgeCfg();
  const mktLatest = state._taiexRegime?.latest || null;
  const mktStatusBadge = mktLatest
    ? `<span class="px-1.5 py-0.5 rounded font-mono text-[10px] ${mktLatest.aboveMa60 ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'}">加權 ${fmtNum(mktLatest.close, 0)} ${mktLatest.aboveMa60 ? '≥' : '<'} 季線 ${fmtNum(mktLatest.ma60, 0)}（${mktLatest.aboveMa60 ? '多頭放行' : '空頭濾網'}）</span>`
    : `<span class="px-1.5 py-0.5 rounded font-mono text-[10px] bg-slate-800 text-slate-400 border border-slate-700">加權季線載入中…</span>`;

  const modeCards = [
    {
      id: 'standard',
      title: '標準模式',
      tag: 'v1.0.0 原版',
      desc: '單日旗艦＋副圖＋綜合評分＋3K型態即時評斷',
      stats: '基準：勝率 33.1% · 年均 +17.1%',
    },
    {
      id: 'swing_lock',
      title: '波段鎖利模式（終極進化 S5/S2）',
      tag: cfg.enableEcPosFilter ? 'S5 · 73.7%勝率 ★推薦' : 'S2 · +37.3%報酬 ★推薦',
      desc: '大盤濾網 ＋ 雙階梯呼吸鎖利（2.5~6%回吐1.5% / 6~14%回吐3% / ≥14%放飛）＋ 守長河連3日防洗盤',
      stats: cfg.enableEcPosFilter
        ? '目前 S5（含充能正動能）：勝率 73.7% · 單筆 +7.65% · 年均 +33.9% · 回撤 16.9%'
        : '目前 S2（不限充能動能）：勝率 69.0% · 單筆 +7.25% · 年均 +37.3% · 盈虧比 2.48',
    },
    {
      id: 'conservative_split',
      title: '保守分批模式',
      tag: '終極 D · 低回撤',
      desc: '大盤濾網 ＋ 漲5%分批出半鎖勝 ＋ 剩餘50%連2日破線抱波段',
      stats: '實測：勝率 48.9% · 最大回撤僅 13.2%',
    },
  ];

  const stateList = [
    ['buy', '買進 (強勢多方共振)'],
    ['rebound', '反彈 (看多3K／未翻多反彈)'],
    ['sell', '賣出 (偏空／鎖利／分批出場)'],
    ['watch', '觀望 (震盪／防洗盤／大盤濾網)'],
    ['flat', '空手 (空方壓制)'],
    ['clear', '出清 (極弱／硬停損)'],
  ];
  body.innerHTML = `
    <div class="space-y-2.5">
      <div class="bg-slate-900/90 border border-sky-500/45 rounded-lg p-2.5 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-1.5">
          <span class="text-sky-300 font-bold">⚡ 策略模式一鍵切換（呼吸式鎖利／大盤濾網）</span>
          ${mktStatusBadge}
        </div>
        <div class="grid grid-cols-1 gap-1.5">
          ${modeCards.map(m => {
            const active = cfg.strategyMode === m.id;
            return `
              <button type="button" onclick="setTradeSignalStrategyMode('${m.id}')" class="w-full text-left rounded-lg px-2.5 py-2 border transition-all cursor-pointer ${active ? 'bg-sky-500/20 border-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.22)]' : 'bg-terminal-bg/80 border-terminal-border hover:border-slate-500'}">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5">
                    <span class="w-2 h-2 rounded-full ${active ? 'bg-sky-400' : 'bg-slate-600'}"></span>
                    <span class="font-bold ${active ? 'text-white' : 'text-slate-200'}">${m.title}</span>
                    <span class="px-1.5 py-0.5 rounded text-[9.5px] font-mono ${active ? 'bg-sky-400/25 text-sky-200 border border-sky-400/50' : 'bg-slate-800 text-slate-400'}">${m.tag}</span>
                  </div>
                  <span class="text-[10px] font-mono ${active ? 'text-amber-300 font-bold' : 'text-slate-400'}">${active ? '✓ 使用中' : '點擊切換'}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-1 leading-snug">${m.desc}</div>
                <div class="text-[9.5px] font-mono text-emerald-300/90 mt-0.5">${m.stats}</div>
              </button>
            `;
          }).join('')}
        </div>

        ${cfg.strategyMode !== 'standard' ? `
        <div class="pt-1.5 border-t border-terminal-border/70 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <label class="inline-flex items-center gap-1.5 cursor-pointer text-slate-200">
            <input type="checkbox" ${cfg.enableMarketFilter ? 'checked' : ''} onchange="updateTradeSignalBadgeField('enableMarketFilter', this.checked)" class="accent-sky-400 rounded">
            <span>大盤季線濾網（加權&lt;60MA僅放行≥85分）</span>
          </label>
          ${cfg.strategyMode === 'swing_lock' ? `
          <label class="inline-flex items-center gap-1.5 cursor-pointer text-amber-200">
            <input type="checkbox" ${cfg.enableEcPosFilter ? 'checked' : ''} onchange="updateTradeSignalBadgeField('enableEcPosFilter', this.checked)" class="accent-rose-400 rounded">
            <span>充能正動能共振（勾=S5 73.7%勝率 ／ 關=S2 +37.3%報酬）</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer text-slate-200">
            <input type="checkbox" ${cfg.enableBreathLock ? 'checked' : ''} onchange="updateTradeSignalBadgeField('enableBreathLock', this.checked)" class="accent-amber-400 rounded">
            <span>雙階梯呼吸鎖利（2.5~6% / 6~14% / ≥14%放飛）</span>
          </label>` : ''}
          <label class="inline-flex items-center gap-1 text-slate-300 font-mono">
            <span>硬停損</span>
            <input type="number" min="3" max="15" step="1" value="${cfg.hardStopPct}" onchange="updateTradeSignalBadgeField('hardStopPct', this.value)" class="w-12 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-center text-white">
            <span>%</span>
          </label>
        </div>` : ''}
      </div>

      <div class="flex items-center justify-between gap-2 bg-terminal-bg/80 border border-terminal-border rounded-lg px-2.5 py-2">
        <label class="flex items-center gap-1.5 cursor-pointer text-slate-200 font-semibold">
          <input type="checkbox" ${cfg.enabled !== false ? 'checked' : ''} onchange="updateTradeSignalBadgeField('enabled', this.checked)" class="accent-sky-400 rounded">
          <span>顯示買賣提醒訊號</span>
        </label>
        <label class="flex items-center gap-1.5 cursor-pointer text-slate-300">
          <input type="checkbox" ${cfg.showScore ? 'checked' : ''} onchange="updateTradeSignalBadgeField('showScore', this.checked)" class="accent-amber-400 rounded">
          <span>同步顯示評分數字</span>
        </label>
      </div>

      <div class="bg-terminal-bg/70 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-sky-300 font-semibold">圖框、框形、大小與字型</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框形</span>
            <select onchange="updateTradeSignalBadgeField('shape', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white">
              <option value="rect" ${cfg.shape === 'rect' ? 'selected' : ''}>長方形(微圓角)</option>
              <option value="square" ${cfg.shape === 'square' ? 'selected' : ''}>方角矩形</option>
              <option value="pill" ${cfg.shape === 'pill' ? 'selected' : ''}>膠囊圓形</option>
              <option value="chamfer" ${cfg.shape === 'chamfer' ? 'selected' : ''}>斜角徽章</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框線樣式</span>
            <select onchange="updateTradeSignalBadgeField('borderStyle', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white">
              <option value="solid" ${cfg.borderStyle === 'solid' ? 'selected' : ''}>實線框</option>
              <option value="dashed" ${cfg.borderStyle === 'dashed' ? 'selected' : ''}>虛線框</option>
              <option value="double" ${cfg.borderStyle === 'double' ? 'selected' : ''}>雙線框</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框線粗細 (1~12px)</span>
            <input type="number" min="1" max="12" value="${cfg.borderWidth}" oninput="updateTradeSignalBadgeField('borderWidth', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>霓虹內外光暈 (${Math.round(Number(cfg.glowIntensity ?? 80))}%)</span>
            <input type="range" min="0" max="100" step="5" value="${Number(cfg.glowIntensity ?? 80)}" oninput="updateTradeSignalBadgeField('glowIntensity', this.value)" class="accent-cyan-400 mt-1">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型大小 (px)</span>
            <input type="number" min="11" max="36" value="${cfg.fontSize}" oninput="updateTradeSignalBadgeField('fontSize', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>圖框寬度 (px)</span>
            <input type="number" min="60" max="260" step="4" value="${cfg.minWidth}" oninput="updateTradeSignalBadgeField('minWidth', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>底色透明度 (${Math.round(cfg.bgOpacity * 100)}%)</span>
            <input type="range" min="0.2" max="1" step="0.05" value="${cfg.bgOpacity}" oninput="updateTradeSignalBadgeField('bgOpacity', this.value)" class="accent-sky-400 mt-1">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>左右內距 (px)</span>
            <input type="number" min="6" max="44" value="${cfg.padX}" oninput="updateTradeSignalBadgeField('padX', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>上下內距 (px)</span>
            <input type="number" min="2" max="22" value="${cfg.padY}" oninput="updateTradeSignalBadgeField('padY', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <div class="flex flex-col justify-end text-[10px] text-slate-400">
            <span>位置：${cfg.pos ? `自訂 (${cfg.pos.x}, ${cfg.pos.y})` : '頂部預設區'}</span>
            <span class="text-sky-300/90">解除右上「版面鎖定」後可拖曳移動</span>
          </div>
        </div>
      </div>

      <div class="bg-terminal-bg/70 border border-terminal-border rounded-lg p-2.5 space-y-1.5">
        <div class="text-sky-300 font-semibold">六種提醒訊號顏色與文字自訂</div>
        ${stateList.map(([k, desc]) => {
          const s = cfg.styles[k];
          return `
            <div class="flex items-center justify-between gap-2 py-1 border-b border-terminal-border/50 last:border-b-0">
              <div class="flex items-center gap-1.5 min-w-0">
                <input type="text" value="${s.label}" maxlength="6" oninput="updateTradeSignalBadgeStyle('${k}', 'label', this.value)" class="w-14 bg-terminal-panel border border-terminal-border rounded px-1.5 py-0.5 text-center font-bold text-white text-[11px]">
                <span class="text-slate-400 text-[10px] truncate">${desc}</span>
              </div>
              <div class="flex items-center gap-2 shrink-0 text-[10px] text-slate-300">
                <label class="flex items-center gap-0.5 cursor-pointer"><input type="color" value="${s.bg}" oninput="updateTradeSignalBadgeStyle('${k}', 'bg', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"><span>底</span></label>
                <label class="flex items-center gap-0.5 cursor-pointer"><input type="color" value="${s.border}" oninput="updateTradeSignalBadgeStyle('${k}', 'border', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"><span>邊</span></label>
                <label class="flex items-center gap-0.5 cursor-pointer"><input type="color" value="${s.text}" oninput="updateTradeSignalBadgeStyle('${k}', 'text', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"><span>字</span></label>
              </div>
            </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

// ============================================================================
// 網頁版本資訊卡片（可自由設定字型／卡片大小／位置／顏色，並檢視可回復歷史版本）
// ============================================================================
const APP_VERSION_INFO = {
  current: '27.01.01v1.29.0',
  date: '2027/01/01',
  summary: '徹底根治螢幕閃頻＋智慧選股 KD 轉折與防追高風控升級：1. 移除小圓買燈 100+ 獨立 CSS 動畫與主圖圓燈 backdrop-blur，改以單一共享計時器同步閃滅，徹底消除 Windows 瀏覽器硬體合成閃頻；2. 副圖「KD/超級趨勢過濾」新增狀態4首日成立且K>D、狀態5買進（多買進／盤反彈／空跌深反彈）與狀態6首日成立且K>D 共 3 項實戰轉折條件；3. 新增「🛡 防追高過熱濾網（位階與漲幅風控）」獨立群組（前3日≤10%、20MA乖離≤12%、排除高檔爆量長紅與一鍵綜合濾網），大幅過濾追高地雷股並提升波段勝率',
  history: [
    { ver: '27.01.01v1.29.0', date: '2027/01/01', note: '1. 徹底根治 Windows 瀏覽器螢幕閃頻問題（index.html / dashboard.css / 07-chart-engine.js / 04-quotes-screener.js）：移除 @keyframes filter 濾鏡動畫與主圖圓形霓虹燈覆蓋 Canvas 的 backdrop-filter: blur(8px)，並將智慧選股清單數十至上百顆小圓買燈之獨立 60fps CSS 動畫改寫為單一極輕量共享計時器（syncScreenerDotBlinkTimer + body.screener-dots-off），零多層 GPU 合成負擔、整齊同步閃滅且完全不閃頻；2. 智慧選股「副圖 · KD/超級趨勢過濾」新增 3 項多方條件（scripts/smart_screener.py / 04-quotes-screener.js）：狀態4首日成立且 K > D（kdst_state4_first_k_gt_d）、狀態5·買進（趨勢=多+買進 或 盤+反彈 或 空+跌深反彈，kdst_state5_buy_rebound_oversold）與狀態6·買進首日成立且 K > D（kdst_state6_first_k_gt_d）；3. 智慧選股條件設定新增獨立群組「🛡 防追高過熱濾網（位階與漲幅風控）」共 4 項條件（★防追高綜合濾網 anti_chase_combo、前3日漲幅≤10%、20MA乖離≤12%、排除高檔爆量長紅），完整同步即時選股、歷史回測、長線保護短線與投資報告' },
    { ver: '26.12.31v1.28.9', date: '2026/12/31', note: '1. 模組八「大上緣／中軸／大下緣」價位標籤移出 K 線區，改置於右側 Y 軸價格欄內（07-chart-engine.js），附細虛線導引、左側指針與三層垂直防重疊避讓，徹底不遮擋 K 棒與任何主圖指標；2. 修復盤中不定時閃頻（07-chart-engine.js / 05-data-bridge.js）：鎖定 Y 軸三枚標籤於可視範圍並統一最寬字串格式／字級與整數像素對齊，同時移除 scheduleLiveChartRedraw 重複重繪右側走勢與逐筆明細；3. 最佳買點圓燈與智慧選股小圓買燈新增 KD 空頭下彎防呆過濾（07-chart-engine.js / 04-quotes-screener.js / scripts/smart_screener.py 前後端 100% 同步）：當副圖「KD/超級趨勢過濾」啟用且呈現「K<D 且同步向下」或「K<50」時一律維持「觀」燈不亮買燈、不閃爍；4. 新增點擊個股「反色＋外框」自訂樣式（09-layout-style.js / 04-quotes-screener.js）：提供智慧選股工具列「✨反色」鈕與個股右鍵入口，支援 5 組快速主題、底色／濃度、四邊或左側外框、線型、粗細與光暈自訂並即時套用全清單；5. 頁首「自動 最佳勝率／報酬均線」卡片漲跌箭頭改為紅 ▲（漲）／綠 ▼（跌）／平不顯示，並於卡片 ⚙ 設定新增三角形大小（8～32px）與漲／跌顏色自訂' },
    { ver: '26.12.31v1.28.8', date: '2026/12/31', note: '1. 盤前試搓報價即時化（bridge/xq_bridge.py）：08:30～08:59 盤前試搓時段於 /api/xq_group_quotes 與可視列優先採用 TWSE/TPEx 官方 MIS 試搓買賣價與試搓量，確保開盤前即可掌握即時試搓跳價；2. 修復旗艦模組八多／空方打擊區方框盤中不規律閃滅（06-indicators.js / 07-chart-engine.js 改以 K 棒日期對齊 b1Date／s1Date／endDate）；3. 修復智慧選股「小圓買燈」跟隨不同步：後端補齊 tradeAdviceScoreGrade（多方觀察減碼／多方減碼）與 S5 動能濾網（動能待正／濾網）標記，前端小圓點直接信任 liveDec.lampState 並加速刷新前 36 筆可視／排序個股；4. 優化多視窗切換個股速度：分割子視窗停用隱藏右側面板輪詢、透傳 bridge 網址並複用主視窗快取目錄，改並行廣播換股且新增 SPLIT_CHILD_READY 握手確保首次點擊即秒切；5. 模組八大刻度邊界完整同步十字游標（移動／固定皆即時更新上／中／下邊界值、多／空方打擊區與紅▲／綠▼增減符號），同步更新十字說明卡與左下狀態卡，並提供字型／顏色／大小自訂；6. 模組八完整併入智慧選股（含「股價≥上邊界／上邊界>前值／中軸～上邊界」3 多方與「股價≤下邊界／下邊界<前值／下邊界～中軸」3 空方共 6 項新增條件）、AI 多空評分、即時智慧選股、投資報告與回測（未啟用時嚴格 0 影響原評分與回測），並於「👁主圖顯示」新增上下邊界帶、打擊出手區、破底翻標記、左下狀態卡 4 項獨立開關' },
    { ver: '26.12.30v1.28.7', date: '2026/12/30', note: '1. 新增旗艦指標模組八「大刻度邊界 × 破底翻打擊區（買跌不下去／賣漲不上去）」獨立主圖模組（01-state.js / 03-ui-controls.js / 06-indicators.js / 07-chart-engine.js，預設關閉不影響現有指標與評分），同步納入「👁主圖顯示」獨立開關；2. 完整支援自訂大刻度 K 棒數（10～500K）、邊界週期模式（依目前週期／自動跨大一級／強制跨日K／週K／月K）、交易方向（多空雙向／僅做多／僅做空）、尖腳影線比例、收回 K 棒數、最小風報比 R:R、強制放量確認與 5 色自訂配色；3. 無偷看未來引擎即時於主圖繪製半透明大刻度上／下邊界帶與中軸線、B1破底翻／B2回測買與 S1假突破／S2反彈空標記、打擊出手區光框（含 SL 防守停損虛線與 1:R 風報比）及左下精簡邊界狀態卡，並修復主圖繪製變數順序確保十字線與全部副圖正常連動' },
    { ver: '26.12.30v1.28.6', date: '2026/12/30', note: '1. 修復外部電腦登入 Render 雲端伺服器 502 / Failed to fetch 問題（bridge/xq_bridge.py）：於 Linux／Render 雲端環境停用開機大型預熱、收斂歷史與分K快取上限（8 檔／12 筆）並捕捉 BrokenPipeError，徹底消除 512MB RAM OOM 重啟循環；2. 新增 60 分鐘閒置自動休眠與記憶體回收機制：前端 initCloudIdleSleepController() 於連續 60 分鐘無操作時暫停遠端輪詢讓雲端自然休眠，後端 _idle_memory_reclaimer() 閒置滿 60 分鐘自動清空記憶體快取並執行 gc.collect()；.github/workflows/keep-render-warm.yml 僅於台股盤中（週一～五 08:00～13:50）保活，盤後／夜間／假日自動省額度；3. 優化遠端快速喚醒體驗：assets/js/10-bootstrap.js 於開頁第 0 毫秒並行送出輕量 /healthz 預熱並消除死等舊通道 3 秒延遲，assets/js/12-auth-rbac.js 登入驗證支援最多 4 次 1.8 秒快速自動重連與「⚡ 雲端主機喚醒中」提示' },
    { ver: '26.12.30v1.28.5', date: '2026/12/30', note: '1. 右側報價可視列零點擊 XQ DDE 即時串流：bridge/xq_bridge.py 新增 visible_stocks 優先佇列與超輕量 2~3 欄位 _poll_dde_visible_batch()（每 0.4s 輪詢 12 檔可視列約 30ms），前端 getVisibleRightPanelStockTokens() 於開啟與捲動時自動回報可視個股，讓「XQ 報價組合（198 檔熱門股）／智慧選股／台股特別報價」不須點擊即享 0 秒 XQ 即時跳價，並修復 record_tick KeyError 防護；2. 修正主圖回測「驗證至」垂直軸線（07-chart-engine.js 區塊 4.8）限定僅在 state.instCardMode === "screener"（執行智慧選股）時顯示，切換其他報價頁籤自動隱藏並即時重繪；3. 智慧選股「最佳買點亮燈」小圓點支援多視窗跟隨切換（主視窗／視窗 2／視窗 3／視窗 4，單一視窗時自動隱藏並以主視窗為主），子視窗透過 SPLIT_CHILD_TRADE_DECISION 即時回傳買賣決策與週期，嚴格依所選視窗週期與最新一根 K 棒同步亮燈（即使十字游標鎖定於歷史 K 棒亦不漏更新）' },
    { ver: '26.12.30v1.28.4', date: '2026/12/30', note: '1. 重設預設選單之「還原出廠最初預設」更名為「還原最新預設值」（點擊時清除本機自訂預設並即時套用網頁系統最新預設檔），「★ 新設定預設值」改為純本機瀏覽器儲存（不再同步覆蓋他機，開頁與輪詢亦不自動覆蓋本機預設）；2. 盤中 K 棒回傳速度大幅優化：bridge/xq_bridge.py 改為 DDE 焦點股優先＋背景 6 檔切片輪詢（徹底消除 50+ 檔同步阻塞）、主圖焦點股異動 0.12s 極速 SSE 推送、移除 /api/historical 重複 MIS 查詢、盤中 /api/intraday_kline 快取縮短至 4s；前端 scheduleLiveChartRedraw 縮短至 100ms 並同步重繪右側走勢／逐筆，即時指標重算縮短至 450ms 且新 K 棒即時觸發；3. 智慧選股「最佳買點亮燈」小圓點大幅提速：報價更新改為原地 DOM 局部修補（patchSmartScreenerRowPrices + data-dot-sig 簽章比對），不重建清單 DOM 避免閃爍動畫重置卡頓，並新增盤中每 8 秒定向背景刷新（fastRefreshScreenerBuyDots）即時亮滅清單個股小圓點' },
    { ver: '26.12.30v1.28.3', date: '2026/12/30', note: '1. 右側「智慧選股」與「台股特別報價」加入開啟與盤中自動批次即時報價刷新機制（fastRefreshActiveRightPanelQuotes + cnyes_live 狀態辨識），無須逐檔點擊即可直接顯示最新價量，並修正 scripts/smart_screener.py 盤前分K昨收計算避免漲跌幅歸零；2. 修復 assets/js/05-data-bridge.js 切股載入競態（將 state.intradayData 重置移至 intradayPromise 啟動前，並於分時返回後自動合併更新分K／主圖即時走勢），徹底解決初次點擊個股需按兩次才完整顯示線圖的問題；3. assets/js/07-chart-engine.js 台股個股／ETF 即時走勢圖（右側即時走勢卡與主圖即時模式）升級為依台股升降單位計算之 ±10% 漲跌停完整區間 7 刻度（6 等分），頂部漲停紅底白字、底部跌停綠底白字、昨收粗白字（大盤指數、期貨與國際商品維持動態縮放）' },
    { ver: '26.12.30v1.28.2', date: '2026/12/30', note: '1. 智慧選股條件設定新增 5 組「🔥 飆股實戰型態 · 主/副圖共通條件一鍵套用」卡片（全滿貫領頭羊 11項AND、標準起漲波段型 8項AND、底部急拉轉折型 5項AND、提早卡位 7項AND、計分篩選法 9項OR），點擊即自動勾選主／副圖條件並切換 AND/OR 邏輯；2. 標題加入「當沖(1日)／3日／5日／10日／20日／60日／120日」下拉選單，即時切換 5 組型態於各持有天數的真實歷史勝率、均報與樣本數（scripts/horizon_optimizer.py 同步補齊 bestma_above 運算並更新 data/horizon_presets_cache.json 1～3 年全週期實證數據）；3. 智慧選股回測區間報酬率欄加上方向前綴：紅字「多」與綠字「空」（如 多+21.84%、空+27.44%），清晰區分股價漲跌與多空方向報酬' },
    { ver: '26.12.29v1.28.1', date: '2026/12/29', note: '1. 智慧選股新增「🛡 長線保護短線」多週期同步達標功能（scripts/smart_screener.py + assets/js/04-quotes-screener.js）：分K可選大於2級分線或日/週/月K，日K可選週/月K，週K可選月K，支援開/關與自動預設保護週期，即時選股與歷史回測皆同步驗證並標註「🛡週期✓」徽章；2. 主圖 MA1~MA4 新增「MA / EMA」類型選擇，同步主圖均線計算（XQ XAverage 同源公式）、圖例標籤與智慧選股均線條件，並修正卡片線寬輸入框截斷與底部字色列換行；3. 移除條件設定／回測紀錄彈窗之全螢幕 backdrop-blur 並於開啟時暫停背景亮燈閃爍與同步定位，徹底消除開啟條件視窗時螢幕閃爍問題' },
    { ver: '26.12.29v1.28.0', date: '2026/12/29', note: '1. 新增 3 種即時報價分頁（scripts/extra_quotes_service.py + GET /api/extra_quotes）：籌碼主力報價（TWSE/TPEx 外資、投信、自營、三大法人、嘉實/XQ同源主力1/5/10日、TDCC 400張與千張大戶、法人大額億元）、區間漲跌幅報價（5/10/20/60日即時價動態重算）、估值殖利率報價（高殖利率/低PE/高PE/低PB/高息低估精選），每 15 秒自動刷新；2. 智慧選股「條件勾選」於 OR 模式下在投資建議徽章後方顯示「命中X/Y·X分」（命中1項計1分累計，AND 模式隱藏）；3. 主圖 MA1~MA4 與全部 8 大副圖指標統一補齊字形（字體/大小/字色）與線圖樣式（顏色/粗細/實虛點）自訂與 Canvas 繪圖同步；4. 右側智慧選股篩選列與條件標籤精簡收合、強化即時走勢與明細排版，並修正「最佳自動均線」盤中以已收盤 K 棒鎖定最佳週期避免即時跳動' },
    { ver: '26.12.29v1.27.0', date: '2026/12/29', note: '1. 右側報價／選股卡片頁首新增「資金流向」頁籤（assets/js/13-money-flow.js + scripts/money_flow_service.py + GET /api/sector_money_flow），同步支援版面解鎖拖曳與權限分級；2. 提供「長條圖（產業資金流）／熱力圖（Squarified Treemap）／泡泡圖（漲跌% × 淨流向 × 成交額氣泡）」三種視覺化一鍵切換，搭配 -3%～+3% 7 階色票、全市場／上市／上櫃篩選與點擊任一產業展開前 15 大成分股直接換股；3. 升級為盤中即時全市場引擎（平日 09:00～14:35 並行抓取鉅亨網全市場 1,700+ 檔即時價量並以本機 XQ DDE 優先覆蓋，前端每 10 秒自動刷新並顯示即時綠點燈號；盤後無縫切回 TWSE/TPEx 官方精確成交金額），並修復 XQ DDE Big5 股名覆蓋亂碼問題；4. 新增「⚙ 樣式」即時自訂面板，可自由調整字體、字體大小（75%～160%）、背景色、文字色、7 階漲跌% 色票與經典／亮彩／護眼三組主題' },
    { ver: '26.12.29v1.26.3', date: '2026/12/29', note: '1. 智慧選股「實證回測 · 各週期最佳條件一鍵套用」全面升級：新建 scripts/horizon_optimizer.py 多週期實證回測引擎與本機 POST /api/screener_horizon_presets 端點，支援 1年／2年／3年 快速切換與自訂「起日 ～ 訖日」即時重新回測（涵蓋當沖/3日/5日/10日/20日/60日/120日 7 大週期、最高勝率與最高報酬雙榜）；2. 已實測並內建最新 1年／2年／3年（各 14,400+ 組條件）實證最佳組合至 data/horizon_presets_cache.json 與前端選單，新加入之充能爆發動能與 KD超趨 K>D 條件於 10日／20日／60日／120日表現亮眼；3. 副圖「KD/超級趨勢過濾」新增「趨勢=反彈 (趨勢=空 / 狀態=跌深反彈)」條件 (kdst_state_oversold_rebound)，前後端即時選股、歷史回測與多週期最佳條件引擎全面同步支援' },
    { ver: '26.12.28v1.26.2', date: '2026/12/28', note: '智慧選股條件擴充：1. 副圖「充能爆發指標 (EXCEED CHARGE)」新增 4 項多方條件：動能大於前一值 (ec_mom_up)、動能大於 0 (ec_mom_gt0)、動能均大於前一值 (ec_mom_ma_up)、動能均大於 0 (ec_mom_ma_gt0)；2. 副圖「KD/超級趨勢過濾」新增多方條件：K > D (KD多方) (kdst_k_gt_d)；前後端即時選股、歷史回測與投資報告全面同步支援' },
    { ver: '26.12.28v1.26.1', date: '2026/12/28', note: '個股資料與 XQ 報價組合更新速度全面加速：1. bridge/data_gateway.py 之 fetch_cnyes_live_batch 改為 ThreadPoolExecutor 最多 6 執行緒並行批次抓取；2. bridge/xq_bridge.py 新增超輕量 /api/xq_group_quotes 端點（僅查目前組別標的，優先 XQ DDE 記憶體，其餘並行鉅亨網 TTL 2 秒＋TAIFEX 期貨即時補齊，冷啟動耗時由 5,859ms 降至 326ms、快取 18.8ms、封包由 1,975KB 縮至 50.8KB）；3. 報價組合前端改為盤中每 2.5 秒原地修補 DOM，移除每 15 秒寫入 2MB localStorage 造成的主執行緒卡頓；4. 盤中切股日K尾端補缺改背景非同步（0 阻塞）、歷史快取延長至 5 分鐘、遠端/直連輪詢縮短至 1.5s/2.5s' },
    { ver: '26.12.28v1.26.0', date: '2026/12/28', note: '1. 導入 5 級權限與使用者帳號管理（最高管理權限／核心管理權限／鑽石級／黃金級／一般高級）：支援新增／編輯／刪除使用者、設定授權啟用與結束日期、依登入帳號自動辨識權限並隱藏未開放區塊且自動重排版面（一般高級將右側卡片拉滿整頁），帳號資料透過 GitHub 私有 Gist 與 Render 24H 雲端後端即時同步，本機 localhost 維持最高管理者自動登入；2. 頁首「管理者／權限」膠囊納入頂部自由拖曳區域，解除版面鎖定後可自由移動位置；3. 智慧選股與投資報告清單新增股號前「最佳買點亮燈」小圓點（比照漲停燈與主圖圓燈），支援快捷列「●買燈:開/關」、自訂圓點顏色／大小、獨立「一閃一滅提醒」開關與 0.3～5.0 次/秒頻率滑桿（含慢／中／快快捷鈕）並內嵌動畫避免快取失效；4. 嚴格對齊上方投資建議與主圖策略濾網（S5 充能正動能／大盤季線濾網／多方減碼）：未達最佳買點條件或遭策略攔截（動能待正／濾網）者完全不亮燈，且僅當上方投資建議真正觸發「買進／反彈」時才啟用閃滅提醒' },
    { ver: '26.12.27v1.25.2', date: '2026/12/27', note: '1. 分K「反彈／買進」配合最佳買點亮燈一閃一滅提醒移除大盤指數限制，全面納入加權指數(TAIEX)、櫃買指數(TPEX)、台指期(FITX)與所有個股/ETF/國際商品；2. 修復「★ 儲存新設定預設值」跨電腦不同步問題：補齊👁主圖顯示、買賣圓形霓虹燈(含分K閃爍頻率)、最佳均線卡片、版本卡片、十字游標、自動標示標籤、漲跌停配色與驗證至垂直軸線共8項設定，儲存時自動同步本機 Bridge 與 Render 24H 雲端後端，並內建靜態預設檔 data/default_user_preset.json，確保他台電腦／全新瀏覽器／離線開啟皆自動套用最新預設介面' },
    { ver: '26.12.27v1.25.1', date: '2026/12/27', note: '個股分K線（1/3/5/10/15/30/60分）模式中，當投資建議觸發「反彈」或「買進」並符合主圖最佳買點圓形霓虹亮燈「買」條件（排除多方觀察減碼／多方減碼與大盤指數）時，圓燈自動以一閃一滅方式提醒；於圓燈⚙設定視窗與「👁主圖顯示」快捷列同步新增分K閃爍開／關、0.3～5.0 次/秒閃／滅頻率調整與慢／中／快快捷鈕，設定自動記憶與跨裝置同步' },
    { ver: '26.12.27v1.25.0', date: '2026/12/27', note: '智慧選股與回測全面升級：1. 修正條件勾選回測與投資報告之多空方向歸類（依實際命中條件方向優先，避免多方買進漲停股因防追高扣分被誤判做空）並還原高勝率主流流動性抽樣池；2. 條件設定視窗新增「1年期真實回測 · 7大週期（當沖/3/5/10/20/60/120日）最佳條件一鍵套用」（含最高勝率與最高報酬切換），並修正視窗層級不被浮動徽章/游標卡遮擋且支援自由拖曳移動；3. 回測支援自訂「驗證至」日期區間（空白預設最新開盤日），個股列新增粗紅/粗綠區間價差與嚴格區間%，並於主圖與副圖繪製可開關、可自訂顏色/樣式/粗細的「驗證至」垂直軸線；4. 回測「最佳/最弱」個股支援直接點擊跳轉鎖定基準日，個股清單頂部內建快捷排序列（預設/股號/獲利%/股價）；5. BBP+RSI 將標1/標2更名為多/空，並新增多、空、共同買點、多方趨勢與多頭趨勢條件；6. A4 PDF 輸出新增自動端點備援重試、離線精簡降級、Blob預覽分頁與「複製純文字」替代輸出' },
    { ver: '26.12.27v1.24.1', date: '2026/12/27', note: '新增全頁直接鍵入股號／代號即時換股（鍵盤精靈）：在主畫面直接輸入數字或英數代號即於右下角彈出快速換股視窗，即時搜尋全市場上市櫃／ETF／指數／期貨與國際報價，支援 ↑↓ 選取、Enter 立即換股（同步支援多視窗切換目前作用中視窗）與 Esc 關閉，並於輸入框與設定視窗開啟時自動避讓零誤觸' },
    { ver: '26.12.27v1.24.0', date: '2026/12/27', note: '智慧選股與投資報告升級：1. 回測模式點擊個股自動將主圖十字游標鎖定基準日並修復首次點擊漲幅%延遲；2. 新增 KD/超級趨勢過濾多方條件「狀態4·買進(趨勢=多+買進 或 趨勢=盤+反彈)」並對齊前後端建議評分；3. 工具列新增即時排序下拉選單（含股號小→大／大→小）與全市場深掃上限（180／300／500檔）；4. 投資報告頁籤與 A4 PDF 完全同步回測基準日與深掃上限，回測時自動結合基準日全市場行情抽樣、修正股名顯示與條件勾選排序；5. A4 PDF 第六項改用 TWSE／TPEx 官方真實成交張數（移除歷史日 1,000 佔位值）、輸出設定新增「排除認購／認售權證」勾選開關，並於第六項結尾新增「★全方位共同選股」（交叉比對強弱勢族群前5大、強弱勢股、三大法人買賣超、主力買賣超、AI精選、即時智慧選股與條件勾選共7大維度共振交集）' },
    { ver: '26.12.26v1.23.0', date: '2026/12/26', note: 'A4 PDF 投資報告第六項升級：強／弱勢族群精簡為前 5 大，並於各族群下展開前 3／5／10 名個股明細（輸出與樣式設定可自選）；強／弱勢股改依族群性均漲跌幅與個股漲跌幅群聚排名；新增「三大法人買／賣超」（TWSE T86＋TPEx）與「主力買／賣超」（嘉實 MoneyDJ 上市櫃）排行榜，輸出與樣式設定支援獨立調整前 10～100 排名與近 10／20／30／60／100 交易日入榜統計，完整標註當日與累計張數／金額、入榜天數（首日）及自第一次入榜收盤價起算之期間漲幅%' },
    { ver: '26.12.26v1.22.0', date: '2026/12/26', note: '完成 24H 雲端後端架構與 Render 新加坡免費機房上線（https://stock-market-pro-api.onrender.com）：xq_bridge.py 支援 Linux 無 DDE 雲端運行、自動讀取 $PORT 與 /healthz 健康檢查；新增 render.yaml 自動部署藍圖；start_tunnel_and_sync.py 與 data/tunnel_url.json 支援同步保留 cloudUrl；前端 10-bootstrap.js 升級為「本機 → Cloudflare 通道 → 雲端後端」三層自動無縫備援，家裡電腦關機時外部裝置仍可正常使用智慧選股、即時選股、回測、投資報告與 A4 PDF' },
    { ver: '26.12.26v1.21.1', date: '2026/12/26', note: '將「KD/超級趨勢過濾」於十字游標說明卡、副圖標題列與均線／副圖配色設定中的趨勢標示統一更新為「趨勢=多／趨勢=空／趨勢=盤」' },
    { ver: '26.12.26v1.21.0', date: '2026/12/26', note: '投資報告與A4 PDF升級：加權指數改紅綠粗體標題並雙揭露TWSE盤後收盤與XQ盤中即時成交金額；修復三大法人與期貨未平倉資料來源（改TAIFEX OpenAPI＋FinMind備援）；刊頭對齊實際開盤基準日並改為「報表時間」；輸出與樣式設定新增輸出檔數（10/20/30/50檔）選單；櫃買指數（天藍）／台指期近全（琥珀金）／台指期夜盤（紫）三色分流並含漲跌點數、成交金額與口數且修正跨休假日夜盤日期；AI選股經20開盤日實測優化5日/10日勝率（5日54.3%、10日58.5%）；修復休市日XQ舊報價重複新增日K棒與Yahoo 1年期覆蓋長年歷史導致V44最佳均線失真問題' },
    { ver: '26.12.25v1.20.0', date: '2026/12/25', note: '投資報告新增 A4 PDF 輸出與樣式自訂（基準日/字型樣式與大小/色彩主題與全配色/離線HTML下載），含國際股市6指數、油金4期貨、VIX/美10年債/BTC、5大匯率、TWSE三大法人合計與TAIFEX臺股期貨未平倉、強弱勢族群與前20名；投資報告與PDF除AI篩選外同步新增即時智慧選股多空全選各前30檔，及有勾選條件時之條件勾選多空各前30檔' },
    { ver: '26.12.25v1.19.0', date: '2026/12/25', note: '新增 XQ 轉譯副圖指標「KD/超級趨勢過濾」(EMA200+Supertrend+KD(5,3,3)+橫盤濾網+訊號K實體比+ST乖離+超買賣過濾+建議買賣+6狀態分類)，完整支援均線/副圖全參數與字型/線條/標記自訂、主圖疊加與「👁主圖顯示」開關、十字游標說明/建議/綜合評分及智慧選股/即時選股8項條件' },
    { ver: '26.12.24v1.18.0', date: '2026/12/24', note: '新增主圖空白處獨立可拖曳「買／賣」圓形霓虹亮燈（結合投資建議與交易綜合評分、觀望達買分納買點、自動排除多方觀察減碼／多方減碼）＋「👁主圖顯示」新增獨立圓燈開關與門檻快捷列＋圓燈專屬⚙設定視窗（字型／大小／顏色／外框粗細／霓虹強度／透明度，與頂部買賣提醒徽章設定分離）' },
    { ver: '26.12.24v1.17.0', date: '2026/12/24', note: '台股盤前試搓(08:30~08:59)官方MIS即時更新＋XQ內嵌與外部電腦排版完全對齊(補齊充能爆發與顯示層同步/頁首等比縮放)＋最佳均線改為標準頁首卡片/自由寬度/防裁切自動隱顯前綴＋K棒數量下拉選單與右鍵字型/底色自訂＋2K滿版填滿兩側黑邊' },
    { ver: '26.12.24v1.16.0', date: '2026/12/24', note: '於「👁主圖顯示」新增自動標示樣式設定（區間高低、對標壓力、波段K高低、3K買點、除權息皆可自訂字型、大小、顏色與底色）' },
    { ver: '26.12.24v1.15.0', date: '2026/12/24', note: '新增螢幕區間最高／最低價標示（比照對標壓力支援虛線連接、自由拖曳與獨立開關）＋自動最佳均線卡片字型/外框/大小/顏色自訂＋修復2K(2560×1440)與HD(1920×1080)布局誤差' },
    { ver: '26.12.23v1.14.0', date: '2026/12/23', note: '多視窗點擊主／新視窗外框自動加粗並亮起螢光燈光暈、點新視窗後可直接從報價／搜尋／選單自由切換該窗個股，且新視窗日期下方顯示股號／名稱' },
    { ver: '26.12.23v1.13.0', date: '2026/12/23', note: '於「均線/副圖」新增十字游標線條自訂功能（顏色、鎖定色、虛/實/點/點劃線樣式、0.5~5px粗細與一鍵恢復預設）' },
    { ver: '26.12.23v1.12.0', date: '2026/12/23', note: '分割新視窗十字游標說明卡改以頂層全視窗浮動層顯示，支援跨主／子視窗自由拖曳、獨立記憶位置與收合／關閉同步' },
    { ver: '26.12.23v1.11.0', date: '2026/12/23', note: '修復微軟 Surface Pro 平板頂部換行高度被鎖死溢出蓋住K線工具列與卡片堆疊＋電腦版完成鎖定精準保留自訂位置不跑位' },
    { ver: '26.12.22v1.10.0', date: '2026/12/22', note: '修復多視窗十字線卡頓與子視窗顯示異常（雙向同步+rAF節流）＋消除螢幕不定時閃跳（主窗共享SSE廣播、防子窗重載迴圈、徽章簽章快取）' },
    { ver: '26.12.22v1.9.0', date: '2026/12/22', note: '新增獨立「👁主圖顯示」17項圖層過濾開關與4組一鍵預設（精簡看盤/純淨K線），不影響底層指標運算、評分與買賣建議' },
    { ver: '26.12.22v1.8.0', date: '2026/12/22', note: 'K線主圖多視窗分割(+/-視窗、主視窗防刪保護、獨立紅藍外框、拖曳分隔線自由調大小)＋買賣提示/最佳均線縮放自適應歸位' },
    { ver: '26.12.21v1.7.0', date: '2026/12/21', note: '智慧選股與觸發紀錄支援同性質批次調整字/框樣式＋字/框調整框全視窗自由拖曳' },
    { ver: '26.12.21v1.6.0', date: '2026/12/21', note: '即時買入/賣出建議顯示觸發日期時間＋雙擊個股跳出觸發紀錄視窗(可調大小/字型/顏色)' },
    { ver: '26.12.21v1.5.0', date: '2026/12/21', note: '即時智慧選股新增「即時買入/賣出建議」欄位與篩選（對齊投資建議買進／反彈與3K型態）' },
    { ver: '26.12.21v1.4.0', date: '2026/12/21', note: '鉅亨直連批次更新XQ報價組合＋多日歷史分K補齊＋霓虹內外光暈邊框(1~12px)' },
    { ver: '26.12.21v1.3.0', date: '2026/12/21', note: '新增網頁版本資訊卡片（可自訂字型／卡片大小／位置／顏色）' },
    { ver: '26.12.20v1.2.0', date: '2026/12/20', note: '波段鎖利升級終極進化 S5/S2（雙階梯呼吸鎖利、長河連3日防洗盤）' },
    { ver: '26.12.20v1.1.0', date: '2026/12/20', note: '投資建議三模式一鍵切換初版（標準／波段鎖利／保守分批）' },
    { ver: 'v1.0.0',         date: '2026/12/20', note: '勝率優化改造前之原版穩定基準' },
  ],
};

function getDefaultVersionInfoBadgeCfg() {
  return {
    enabled: true,
    prefix: 'VER',
    showDate: false,
    fontFamily: 'mono',    // 'mono' | 'sans' | 'serif'
    fontSize: 11,
    minWidth: 112,
    padX: 10,
    padY: 4,
    shape: 'rect',         // 'rect' | 'square' | 'pill' | 'chamfer'
    borderStyle: 'solid',  // 'solid' | 'dashed' | 'double'
    borderWidth: 2,
    glowIntensity: 75,     // 霓虹內外光暈強度 (0~100%)
    bg: '#0f172a',
    bgOpacity: 0.9,
    border: '#38bdf8',
    text: '#e0f2fe',
    pos: null,
  };
}

function getVersionInfoBadgeCfg() {
  const def = getDefaultVersionInfoBadgeCfg();
  if (!state.versionInfoBadgeCfg) {
    try {
      const saved = JSON.parse(localStorage.getItem('version_info_badge_cfg_v1') || 'null');
      if (saved && typeof saved === 'object') state.versionInfoBadgeCfg = saved;
    } catch (_e) {}
  }
  const cur = state.versionInfoBadgeCfg || {};
  return { ...def, ...cur };
}

function saveVersionInfoBadgeCfg(nextCfg) {
  state.versionInfoBadgeCfg = nextCfg;
  try { localStorage.setItem('version_info_badge_cfg_v1', JSON.stringify(nextCfg)); } catch (_e) {}
  updateVersionInfoBadgeUI();
}

function initVersionInfoBadgeDrag() {
  const badge = document.getElementById('versionInfoBadge');
  if (!badge || badge.dataset.dragBound === '1') return;
  badge.dataset.dragBound = '1';

  let dragState = null;
  const onPointerDown = (e) => {
    if (!state.layoutEditMode) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target && e.target.closest('button')) return;
    const rect = badge.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      moved: false,
    };
    e.stopPropagation();
    try { badge.setPointerCapture(e.pointerId); } catch (_e) {}
  };

  const onPointerMove = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < 3) return;
    dragState.moved = true;
    e.preventDefault();
    e.stopPropagation();
    if (badge.parentElement !== document.body) {
      document.body.appendChild(badge);
      try { badge.setPointerCapture(e.pointerId); } catch (_e) {}
    }
    badge.style.position = 'fixed';
    badge.style.zIndex = '9974';
    const maxX = Math.max(4, window.innerWidth - Math.max(badge.offsetWidth, 80) - 4);
    const maxY = Math.max(4, window.innerHeight - Math.max(badge.offsetHeight, 26) - 4);
    const nx = Math.max(4, Math.min(dragState.startLeft + dx, maxX));
    const ny = Math.max(4, Math.min(dragState.startTop + dy, maxY));
    badge.style.left = `${Math.round(nx)}px`;
    badge.style.top = `${Math.round(ny)}px`;
    const cfg = getVersionInfoBadgeCfg();
    cfg.pos = (typeof encodeFloatingBadgePos === 'function')
      ? encodeFloatingBadgePos(nx, ny, badge.offsetWidth || 120, badge.offsetHeight || 26)
      : {
          x: Math.round(nx),
          y: Math.round(ny),
          rx: Number(((nx - 4) / Math.max(1, maxX - 4)).toFixed(4)),
          ry: Number(((ny - 4) / Math.max(1, maxY - 4)).toFixed(4)),
          savedW: window.innerWidth,
          savedH: window.innerHeight,
        };
    state.versionInfoBadgeCfg = cfg;
  };

  const finishDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    try { badge.releasePointerCapture(e.pointerId); } catch (_e) {}
    dragState = null;
    if (wasMoved && state.versionInfoBadgeCfg?.pos) {
      e.stopPropagation();
      try { localStorage.setItem('version_info_badge_cfg_v1', JSON.stringify(state.versionInfoBadgeCfg)); } catch (_e) {}
    }
  };

  badge.addEventListener('pointerdown', onPointerDown);
  badge.addEventListener('pointermove', onPointerMove);
  badge.addEventListener('pointerup', finishDrag);
  badge.addEventListener('pointercancel', finishDrag);
  badge.addEventListener('dblclick', (e) => {
    if (!state.layoutEditMode) return;
    if (e.target && e.target.closest('button')) return;
    e.stopPropagation();
    resetVersionInfoBadgePos();
  });
}

function updateVersionInfoBadgeUI() {
  const badge = document.getElementById('versionInfoBadge');
  const home = document.getElementById('versionInfoBadgeHome');
  const txtEl = document.getElementById('versionInfoBadgeText');
  if (!badge || !txtEl) return;
  initVersionInfoBadgeDrag();
  const cfg = getVersionInfoBadgeCfg();
  if (cfg.enabled === false) {
    badge.classList.add('hidden');
    return;
  }
  badge.classList.remove('hidden');

  const prefix = String(cfg.prefix ?? '').trim();
  const datePart = cfg.showDate ? ` · ${APP_VERSION_INFO.date}` : '';
  const hdrZone = document.getElementById('headerLayoutZone');
  const isHdrFreeMode = Boolean(hdrZone && hdrZone.classList.contains('header-free-mode'));
  const nearSavedW = (typeof isFloatingBadgeNearSavedWidth === 'function')
    ? isFloatingBadgeNearSavedWidth(cfg.pos)
    : (!cfg.pos || !Number.isFinite(Number(cfg.pos.savedW)) || Math.abs(window.innerWidth - Number(cfg.pos.savedW)) <= 80);
  const useFloatingPos = Boolean(
    cfg.pos &&
    Number.isFinite(cfg.pos.x) &&
    Number.isFinite(cfg.pos.y) &&
    (state.layoutEditMode || (window.innerWidth >= 1280 && isHdrFreeMode && nearSavedW))
  );
  const isUnlocked = Boolean(state.layoutEditMode);
  const vFullSig = [
    prefix, datePart, APP_VERSION_INFO.current,
    cfg.fontFamily, cfg.fontSize, cfg.minWidth, cfg.padX, cfg.padY, cfg.borderWidth, cfg.glowIntensity,
    cfg.bg, cfg.bgOpacity, cfg.border, cfg.text, cfg.borderStyle, cfg.shape,
    useFloatingPos ? `F:${cfg.pos.x},${cfg.pos.y},${cfg.pos.rx},${cfg.pos.ry}` : 'D',
    window.innerWidth, window.innerHeight, isUnlocked ? 1 : 0, isHdrFreeMode ? 1 : 0,
  ].join('|');
  if (badge._lastFullSig === vFullSig) return;
  badge._lastFullSig = vFullSig;

  txtEl.textContent = `${prefix ? prefix + ' ' : ''}${APP_VERSION_INFO.current}${datePart}`;

  // 外觀套用：字型／卡片大小／顏色／框線／框形
  badge.style.fontFamily = cfg.fontFamily === 'sans'
    ? '"Inter", "Microsoft JhengHei", system-ui, sans-serif'
    : (cfg.fontFamily === 'serif'
      ? '"Noto Serif TC", Georgia, serif'
      : 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace');
  badge.style.fontSize = `${Math.max(9, Math.min(28, Number(cfg.fontSize) || 11))}px`;
  badge.style.minWidth = `${Math.max(60, Math.min(280, Number(cfg.minWidth) || 112))}px`;
  badge.style.padding = `${Math.max(2, Math.min(20, Number(cfg.padY) || 4))}px ${Math.max(4, Math.min(40, Number(cfg.padX) || 10))}px`;
  const vbw = Math.max(1, Math.min(12, Number(cfg.borderWidth) || 2));
  const vGlowPct = Number.isFinite(Number(cfg.glowIntensity)) ? Math.max(0, Math.min(100, Number(cfg.glowIntensity))) : 75;
  const vg = (vGlowPct / 100) * (0.85 + vbw * 0.08);
  const vBorderCol = cfg.border || '#38bdf8';
  badge.style.backgroundColor = hexToRgbaSafe(cfg.bg, cfg.bgOpacity);
  badge.style.backgroundImage = 'linear-gradient(135deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 45%, rgba(255,255,255,0.16) 100%)';
  badge.style.color = cfg.text || '#e0f2fe';
  badge.style.borderColor = hexToRgbaSafe(vBorderCol, 0.92);
  badge.style.borderWidth = `${vbw}px`;
  badge.style.borderStyle = ['solid', 'dashed', 'double'].includes(cfg.borderStyle) ? cfg.borderStyle : 'solid';
  badge.style.backdropFilter = 'blur(8px) saturate(1.25)';
  badge.style.boxShadow = vg > 0.01
    ? [
        `0 0 ${Math.round(5 + 3 * vg)}px ${hexToRgbaSafe(vBorderCol, Math.min(1, 0.9 * vg))}`,
        `0 0 ${Math.round(12 + 10 * vg)}px ${hexToRgbaSafe(vBorderCol, Math.min(1, 0.65 * vg))}`,
        `0 0 ${Math.round(20 + 16 * vg)}px ${hexToRgbaSafe(vBorderCol, Math.min(1, 0.35 * vg))}`,
        `inset 0 0 ${Math.round(6 + 6 * vg)}px ${hexToRgbaSafe(vBorderCol, Math.min(1, 0.68 * vg))}`,
        `inset 0 0 ${Math.round(12 + 10 * vg)}px ${hexToRgbaSafe(vBorderCol, Math.min(1, 0.30 * vg))}`,
        'inset 0 1px 1.5px rgba(255,255,255,0.75)',
        '0 3px 12px rgba(0,0,0,0.42)',
      ].join(', ')
    : '0 3px 10px rgba(0,0,0,0.4)';

  if (cfg.shape === 'square') {
    badge.style.borderRadius = '0px';
    badge.style.clipPath = '';
  } else if (cfg.shape === 'pill') {
    badge.style.borderRadius = '9999px';
    badge.style.clipPath = '';
  } else if (cfg.shape === 'chamfer') {
    badge.style.borderRadius = '2px';
    badge.style.clipPath = 'polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%)';
  } else {
    badge.style.borderRadius = '6px';
    badge.style.clipPath = '';
  }

  // 位置套用：比照其他卡片（已於上方計算 useFloatingPos 與簽章快取，避免重複 Reflow）
  if (useFloatingPos) {
    if (badge.parentElement !== document.body) document.body.appendChild(badge);
    badge.style.position = 'fixed';
    badge.style.zIndex = '9974';
    const bw = Math.max(badge.offsetWidth, 80);
    const bh = Math.max(badge.offsetHeight, 26);
    const resolved = (typeof resolveFloatingBadgeCoords === 'function')
      ? resolveFloatingBadgeCoords(cfg.pos, bw, bh)
      : { x: cfg.pos.x, y: cfg.pos.y, scale: 1 };
    badge.style.left = `${resolved.x}px`;
    badge.style.top = `${resolved.y}px`;
    if (resolved.scale && resolved.scale < 0.995) {
      badge.style.transformOrigin = 'top left';
      badge.style.transform = `scale(${resolved.scale.toFixed(4)})`;
    } else {
      badge.style.transformOrigin = '';
      badge.style.transform = '';
    }
  } else {
    if (home && badge.parentElement !== home) home.appendChild(badge);
    badge.style.position = '';
    badge.style.zIndex = '';
    badge.style.left = '';
    badge.style.top = '';
    badge.style.transformOrigin = '';
    badge.style.transform = '';
  }

  badge.classList.toggle('cursor-move', isUnlocked);
  badge.classList.toggle('cursor-default', !isUnlocked);
  badge.classList.toggle('touch-none', isUnlocked);
  badge.style.outline = isUnlocked ? '2px dashed rgba(34, 211, 238, 0.9)' : '';
  badge.style.outlineOffset = isUnlocked ? '2px' : '';
  const lockHint = isUnlocked
    ? '已解鎖：按住拖曳可自由移動；雙擊還原頂部位置；點 ⚙ 自訂外觀與查看歷史版本'
    : '位置已鎖定（解除右上「版面鎖定」後可自由移動）；點 ⚙ 自訂字型/大小/位置/顏色';
  badge.title = `目前版本：${APP_VERSION_INFO.current} (${APP_VERSION_INFO.date})\n${APP_VERSION_INFO.summary}\n${lockHint}`;
}

function openVersionInfoModal() {
  const modal = document.getElementById('versionInfoModal');
  if (!modal) return;
  renderVersionInfoModalBody();
  modal.classList.remove('hidden');
}

function closeVersionInfoModal() {
  document.getElementById('versionInfoModal')?.classList.add('hidden');
}

function updateVersionInfoBadgeField(field, val) {
  const cfg = getVersionInfoBadgeCfg();
  if (field === 'enabled' || field === 'showDate') {
    cfg[field] = Boolean(val);
  } else if (field === 'prefix' || field === 'fontFamily' || field === 'shape' || field === 'borderStyle' || field === 'bg' || field === 'border' || field === 'text') {
    cfg[field] = String(val);
  } else if (field === 'bgOpacity') {
    const f = parseFloat(val);
    if (Number.isFinite(f)) cfg.bgOpacity = Math.max(0.2, Math.min(1, f));
  } else {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    const limits = {
      fontSize: [9, 28], minWidth: [60, 280], padX: [4, 40], padY: [2, 20], borderWidth: [1, 12], glowIntensity: [0, 100],
    }[field] || [0, 999];
    cfg[field] = Math.max(limits[0], Math.min(limits[1], n));
  }
  saveVersionInfoBadgeCfg(cfg);
  renderVersionInfoModalBody();
}

function resetVersionInfoBadgePos() {
  const cfg = getVersionInfoBadgeCfg();
  cfg.pos = null;
  saveVersionInfoBadgeCfg(cfg);
  renderVersionInfoModalBody();
}

function resetVersionInfoBadgeCfg() {
  const prevPos = state.versionInfoBadgeCfg?.pos || null;
  const def = getDefaultVersionInfoBadgeCfg();
  def.pos = prevPos;
  saveVersionInfoBadgeCfg(def);
  renderVersionInfoModalBody();
}

function copyVersionTagText(ver, btnEl) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ver);
    }
  } catch (_e) {}
  if (btnEl) {
    const orig = btnEl.textContent;
    btnEl.textContent = '已複製 ✓';
    setTimeout(() => { btnEl.textContent = orig; }, 1100);
  }
}

function renderVersionInfoModalBody() {
  const body = document.getElementById('versionInfoModalBody');
  if (!body) return;
  const cfg = getVersionInfoBadgeCfg();
  const esc = (s) => String(s ?? '').replace(/"/g, '&quot;');
  body.innerHTML = `
    <div class="space-y-2.5">
      <div class="bg-slate-900/90 border border-cyan-500/45 rounded-lg p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-cyan-300 font-bold">目前線上版本</span>
          <span class="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono font-bold">${APP_VERSION_INFO.current}</span>
        </div>
        <div class="text-[10.5px] text-slate-300">${APP_VERSION_INFO.summary}（${APP_VERSION_INFO.date}）</div>
        <div class="pt-1.5 border-t border-terminal-border/70 space-y-1">
          <div class="text-[10px] text-slate-400">可回復之歷史版本編號（點擊右側可複製版本號）：</div>
          ${APP_VERSION_INFO.history.map((h, i) => `
            <div class="flex items-center justify-between gap-2 py-0.5 text-[10px] border-b border-terminal-border/40 last:border-b-0">
              <div class="min-w-0 flex items-center gap-1.5">
                <span class="font-mono font-bold ${i === 0 ? 'text-cyan-300' : 'text-amber-300'} shrink-0">${h.ver}</span>
                <span class="text-slate-400 truncate">${h.note}</span>
              </div>
              <button type="button" onclick="copyVersionTagText('${h.ver}', this)" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 shrink-0 cursor-pointer">複製</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 bg-terminal-bg/80 border border-terminal-border rounded-lg px-2.5 py-2">
        <label class="flex items-center gap-1.5 cursor-pointer text-slate-200 font-semibold">
          <input type="checkbox" ${cfg.enabled !== false ? 'checked' : ''} onchange="updateVersionInfoBadgeField('enabled', this.checked)" class="accent-cyan-400 rounded">
          <span>顯示版本資訊卡片</span>
        </label>
        <label class="flex items-center gap-1.5 cursor-pointer text-slate-300">
          <input type="checkbox" ${cfg.showDate ? 'checked' : ''} onchange="updateVersionInfoBadgeField('showDate', this.checked)" class="accent-amber-400 rounded">
          <span>同步顯示日期</span>
        </label>
      </div>

      <div class="bg-terminal-bg/70 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-cyan-300 font-semibold">字型、卡片大小、框形與位置</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
          <label class="flex flex-col gap-0.5 text-slate-400"><span>前綴文字</span>
            <input type="text" maxlength="8" value="${esc(cfg.prefix)}" oninput="updateVersionInfoBadgeField('prefix', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型樣式</span>
            <select onchange="updateVersionInfoBadgeField('fontFamily', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white">
              <option value="mono" ${cfg.fontFamily === 'mono' ? 'selected' : ''}>等寬字體</option>
              <option value="sans" ${cfg.fontFamily === 'sans' ? 'selected' : ''}>黑體無襯線</option>
              <option value="serif" ${cfg.fontFamily === 'serif' ? 'selected' : ''}>明體襯線</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型大小 (px)</span>
            <input type="number" min="9" max="28" value="${cfg.fontSize}" oninput="updateVersionInfoBadgeField('fontSize', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>卡片寬度 (px)</span>
            <input type="number" min="60" max="280" step="4" value="${cfg.minWidth}" oninput="updateVersionInfoBadgeField('minWidth', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>左右內距 (px)</span>
            <input type="number" min="4" max="40" value="${cfg.padX}" oninput="updateVersionInfoBadgeField('padX', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>上下內距 (px)</span>
            <input type="number" min="2" max="20" value="${cfg.padY}" oninput="updateVersionInfoBadgeField('padY', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>卡片框形</span>
            <select onchange="updateVersionInfoBadgeField('shape', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white">
              <option value="rect" ${cfg.shape === 'rect' ? 'selected' : ''}>微圓角矩形</option>
              <option value="square" ${cfg.shape === 'square' ? 'selected' : ''}>方角矩形</option>
              <option value="pill" ${cfg.shape === 'pill' ? 'selected' : ''}>膠囊圓形</option>
              <option value="chamfer" ${cfg.shape === 'chamfer' ? 'selected' : ''}>斜角徽章</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框線樣式</span>
            <select onchange="updateVersionInfoBadgeField('borderStyle', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white">
              <option value="solid" ${cfg.borderStyle === 'solid' ? 'selected' : ''}>實線框</option>
              <option value="dashed" ${cfg.borderStyle === 'dashed' ? 'selected' : ''}>虛線框</option>
              <option value="double" ${cfg.borderStyle === 'double' ? 'selected' : ''}>雙線框</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框線粗細 (1~12px)</span>
            <input type="number" min="1" max="12" value="${cfg.borderWidth}" oninput="updateVersionInfoBadgeField('borderWidth', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>霓虹內外光暈 (${Math.round(Number(cfg.glowIntensity ?? 75))}%)</span>
            <input type="range" min="0" max="100" step="5" value="${Number(cfg.glowIntensity ?? 75)}" oninput="updateVersionInfoBadgeField('glowIntensity', this.value)" class="accent-cyan-400 mt-1">
          </label>
        </div>

        <div class="pt-2 border-t border-terminal-border/60 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <div class="flex items-center gap-3 text-slate-200">
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${cfg.bg}" oninput="updateVersionInfoBadgeField('bg', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>底色</span></label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${cfg.border}" oninput="updateVersionInfoBadgeField('border', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>邊框色</span></label>
            <label class="flex items-center gap-1 cursor-pointer"><input type="color" value="${cfg.text}" oninput="updateVersionInfoBadgeField('text', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>文字色</span></label>
          </div>
          <label class="flex items-center gap-1.5 text-slate-400 font-mono">
            <span>透明度 ${Math.round(cfg.bgOpacity * 100)}%</span>
            <input type="range" min="0.2" max="1" step="0.05" value="${cfg.bgOpacity}" oninput="updateVersionInfoBadgeField('bgOpacity', this.value)" class="w-20 accent-cyan-400">
          </label>
        </div>

        <div class="pt-1 text-[10px] text-slate-400 flex items-center justify-between gap-2">
          <span>目前位置：${cfg.pos ? `自訂 (${cfg.pos.x}, ${cfg.pos.y})` : '頂部預設區'}</span>
          <span class="text-cyan-300/90">解除右上「版面鎖定」後可拖曳至任意位置</span>
        </div>
      </div>
    </div>
  `;
}

function updateTradeScoreCfgField(key, val) {
  const cur = normalizeTradeScoreCfg(state.tradeScoreCfg);
  cur[key] = val;
  if (key === 'flagshipWeight') {
    const fw = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    cur.flagshipWeight = fw;
    cur.subchartWeight = 100 - fw;
  } else if (key === 'subchartWeight') {
    const sw = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    cur.subchartWeight = sw;
    cur.flagshipWeight = 100 - sw;
  }
  state.tradeScoreCfg = normalizeTradeScoreCfg(cur);
  try { localStorage.setItem('trade_score_cfg_v1', JSON.stringify(state.tradeScoreCfg)); } catch (_e) {}
  renderTradeScoreSettingsBody();
  refreshCrosshairTooltipNow();
}

function resetTradeScoreCfg() {
  state.tradeScoreCfg = DEFAULT_TRADE_SCORE_CFG();
  try { localStorage.setItem('trade_score_cfg_v1', JSON.stringify(state.tradeScoreCfg)); } catch (_e) {}
  renderTradeScoreSettingsBody();
  refreshCrosshairTooltipNow();
}

function renderTradeScoreSettingsBody() {
  const body = document.getElementById('tradeScoreSettingsBody');
  if (!body) return;
  const c = normalizeTradeScoreCfg(state.tradeScoreCfg);
  const esc = (s) => String(s ?? '').replace(/"/g, '&quot;');
  body.innerHTML = `
    <div class="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5 space-y-2">
      <div class="text-sky-300 font-semibold">指標權重占比（合計 100%）</div>
      <div class="grid grid-cols-2 gap-2.5">
        <label class="flex items-center justify-between gap-2 text-slate-300">
          <span>旗艦指標 %</span>
          <input type="number" min="0" max="100" value="${c.flagshipWeight}" onchange="updateTradeScoreCfgField('flagshipWeight', this.value)" class="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white" />
        </label>
        <label class="flex items-center justify-between gap-2 text-slate-300">
          <span>副圖指標 %</span>
          <input type="number" min="0" max="100" value="${c.subchartWeight}" onchange="updateTradeScoreCfgField('subchartWeight', this.value)" class="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white" />
        </label>
      </div>
    </div>

    <div class="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5 space-y-2">
      <div class="text-amber-300 font-semibold">分數級距標準、名稱與顏色</div>
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-slate-400 w-24 shrink-0">≥ <input type="number" min="1" max="100" value="${c.tStrongBuy}" onchange="updateTradeScoreCfgField('tStrongBuy', this.value)" class="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-white" /> 分</span>
          <input type="text" maxlength="12" value="${esc(c.lblStrongBuy)}" onchange="updateTradeScoreCfgField('lblStrongBuy', this.value)" class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-white" />
          <input type="color" value="${c.colStrongBuy}" oninput="updateTradeScoreCfgField('colStrongBuy', this.value)" class="w-7 h-6 rounded border border-slate-700 bg-transparent cursor-pointer" />
        </div>
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-slate-400 w-24 shrink-0">≥ <input type="number" min="1" max="100" value="${c.tBuy}" onchange="updateTradeScoreCfgField('tBuy', this.value)" class="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-white" /> 分</span>
          <input type="text" maxlength="12" value="${esc(c.lblBuy)}" onchange="updateTradeScoreCfgField('lblBuy', this.value)" class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-white" />
          <input type="color" value="${c.colBuy}" oninput="updateTradeScoreCfgField('colBuy', this.value)" class="w-7 h-6 rounded border border-slate-700 bg-transparent cursor-pointer" />
        </div>
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-slate-400 w-24 shrink-0">≥ <input type="number" min="0" max="100" value="${c.tNeutral}" onchange="updateTradeScoreCfgField('tNeutral', this.value)" class="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-white" /> 分</span>
          <input type="text" maxlength="12" value="${esc(c.lblNeutral)}" onchange="updateTradeScoreCfgField('lblNeutral', this.value)" class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-white" />
          <input type="color" value="${c.colNeutral}" oninput="updateTradeScoreCfgField('colNeutral', this.value)" class="w-7 h-6 rounded border border-slate-700 bg-transparent cursor-pointer" />
        </div>
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-slate-400 w-24 shrink-0">&gt; <input type="number" min="0" max="100" value="${c.tWeak}" onchange="updateTradeScoreCfgField('tWeak', this.value)" class="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-white" /> 分</span>
          <input type="text" maxlength="12" value="${esc(c.lblBear)}" onchange="updateTradeScoreCfgField('lblBear', this.value)" class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-white" />
          <input type="color" value="${c.colBear}" oninput="updateTradeScoreCfgField('colBear', this.value)" class="w-7 h-6 rounded border border-slate-700 bg-transparent cursor-pointer" />
        </div>
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-slate-400 w-24 shrink-0">≤ ${c.tWeak} 分</span>
          <input type="text" maxlength="12" value="${esc(c.lblWeak)}" onchange="updateTradeScoreCfgField('lblWeak', this.value)" class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-white" />
          <input type="color" value="${c.colWeak}" oninput="updateTradeScoreCfgField('colWeak', this.value)" class="w-7 h-6 rounded border border-slate-700 bg-transparent cursor-pointer" />
        </div>
      </div>
    </div>

    <div class="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5 space-y-2">
      <div class="text-emerald-300 font-semibold">字型大小 (px) 與標題顏色</div>
      <div class="grid grid-cols-2 gap-2">
        <label class="flex items-center justify-between gap-1.5 text-slate-300">
          <span>標題大小</span>
          <input type="number" min="9" max="20" value="${c.titleFontSize}" onchange="updateTradeScoreCfgField('titleFontSize', this.value)" class="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white" />
        </label>
        <label class="flex items-center justify-between gap-1.5 text-slate-300">
          <span>標題顏色</span>
          <input type="color" value="${c.titleColor}" oninput="updateTradeScoreCfgField('titleColor', this.value)" class="w-8 h-6 rounded border border-slate-700 bg-transparent cursor-pointer" />
        </label>
        <label class="flex items-center justify-between gap-1.5 text-slate-300">
          <span>分數大小</span>
          <input type="number" min="12" max="34" value="${c.scoreFontSize}" onchange="updateTradeScoreCfgField('scoreFontSize', this.value)" class="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white" />
        </label>
        <label class="flex items-center justify-between gap-1.5 text-slate-300">
          <span>評語大小</span>
          <input type="number" min="9" max="22" value="${c.labelFontSize}" onchange="updateTradeScoreCfgField('labelFontSize', this.value)" class="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white" />
        </label>
        <label class="flex items-center justify-between gap-1.5 text-slate-300">
          <span>細項大小</span>
          <input type="number" min="8" max="16" value="${c.detailFontSize}" onchange="updateTradeScoreCfgField('detailFontSize', this.value)" class="w-14 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-white" />
        </label>
      </div>
    </div>
  `;
}

function buildPriceAndMaSummaryHtml(item, prevItem, dec, ttIsGlobal, ttIsFut, prev2Item = null) {
  const prevBase = item.prevClose || item.open || item.close || 1;
  const chg = item.close - prevBase;
  const codeU = String(state.currentStockId || '').toUpperCase();
  const secStr = String(state.stockMeta?.sector || '');
  const isIdx = secStr.includes('指數') || ['TAIEX', 'TPEX', '^TWII'].includes(codeU);
  const mHint = isIdx ? 'idx' : (ttIsGlobal ? 'global' : (ttIsFut ? 'fut' : ''));
  const tf = state.klineTimeframe || '1D';
  const limSt = tf === '1D' ? getTwLimitState(item.close, prevBase, state.currentStockId, mHint, secStr) : null;

  // 1. 當根 K 棒型態判讀
  const body = item.close - item.open;
  const absBody = Math.abs(body);
  const range = Math.max(0, item.high - item.low);
  const upperShadow = Math.max(0, item.high - Math.max(item.open, item.close));
  const lowerShadow = Math.max(0, Math.min(item.open, item.close) - item.low);
  let candleText = '平盤整理';
  let candleCls = 'text-slate-200';
  if (limSt === 'up') {
    candleText = '漲停亮燈';
    candleCls = 'text-terminal-up font-bold';
  } else if (limSt === 'down') {
    candleText = '跌停亮燈';
    candleCls = 'text-terminal-down font-bold';
  } else if (range > 0 && absBody / range <= 0.12) {
    candleText = '十字變盤K';
    candleCls = 'text-amber-300';
  } else if (range > 0 && upperShadow > Math.max(absBody * 1.4, range * 0.45)) {
    candleText = body >= 0 ? '長上影逢壓' : '長上影收黑';
    candleCls = 'text-amber-300';
  } else if (range > 0 && lowerShadow > Math.max(absBody * 1.4, range * 0.45)) {
    candleText = body >= 0 ? '長下影承接' : '下影測支撐';
    candleCls = 'text-sky-300';
  } else if (body > 0 && range > 0 && absBody / range >= 0.65 && (absBody / Math.max(1e-6, prevBase)) >= 0.02) {
    candleText = '長紅強攻';
    candleCls = 'text-terminal-up font-semibold';
  } else if (body < 0 && range > 0 && absBody / range >= 0.65 && (absBody / Math.max(1e-6, prevBase)) >= 0.02) {
    candleText = '長黑壓回';
    candleCls = 'text-terminal-down font-semibold';
  } else if (body > 0) {
    candleText = chg >= 0 ? '紅K收漲' : '紅K反彈';
    candleCls = 'text-terminal-up';
  } else if (body < 0) {
    candleText = chg < 0 ? '黑K收跌' : '黑K拉回';
    candleCls = 'text-terminal-down';
  }

  // 2. 已啟用均線排列、斜率、股價相對位置與突破/回測說明（優先主圖 MA1~4；若未啟用則自動改讀已啟動之旗艦均線：US濾波均線 / 雙河流均線）
  let maSourceTag = '';
  let enabledMas = (state.maConfigs || [])
    .map((cfg, idx) => ({
      label: `MA${Number(cfg.period) || 0}`,
      period: Number(cfg.period) || 0,
      color: cfg.color || '#cbd5e1',
      val: item.maValues?.[idx] ?? null,
      prevVal: prevItem?.maValues?.[idx] ?? null,
      enabled: Boolean(cfg.enabled),
    }))
    .filter(m => m.enabled && m.val !== null && Number.isFinite(m.val))
    .sort((a, b) => a.period - b.period);

  if (!enabledMas.length && state.flagshipCfg?.enableSystem && item.flagship) {
    const fCfg = state.flagshipCfg;
    const fl = item.flagship;
    const pFl = prevItem?.flagship || null;
    const fallbackMas = [];
    if (fCfg.enableUSMA) {
      fallbackMas.push(
        { label: `US${fCfg.usShortLen}`, period: Number(fCfg.usShortLen) || 5, color: fCfg.colUSShort, val: fl.usShort, prevVal: pFl?.usShort ?? null },
        { label: `US${fCfg.usMedLen}`, period: Number(fCfg.usMedLen) || 20, color: fCfg.colUSMed, val: fl.usMed, prevVal: pFl?.usMed ?? null },
        { label: `US${fCfg.usLongLen}`, period: Number(fCfg.usLongLen) || 60, color: fCfg.colUSLong, val: fl.usLong, prevVal: pFl?.usLong ?? null }
      );
      maSourceTag = 'US均線';
    } else if (fCfg.enableRiverModule) {
      fallbackMas.push(
        { label: `短河${fCfg.len1}`, period: Number(fCfg.len1) || 10, color: fCfg.colRiverSUpper, val: fl.mid1, prevVal: pFl?.mid1 ?? null },
        { label: `長河${fCfg.len2}`, period: Number(fCfg.len2) || 46, color: fCfg.colRiverLUpper, val: fl.mid2, prevVal: pFl?.mid2 ?? null }
      );
      maSourceTag = '河流均線';
    } else if (fCfg.enableBestAutoMA && fl.bestMa && Number.isFinite(fl.bestMa.val)) {
      fallbackMas.push(
        { label: `最佳MA${fl.bestMa.period}`, period: Number(fl.bestMa.period) || 5, color: fCfg.colBestMa || '#fbbf24', val: fl.bestMa.val, prevVal: pFl?.bestMa?.val ?? null }
      );
      maSourceTag = '最佳均線';
    }
    enabledMas = fallbackMas
      .filter(m => m.val !== null && Number.isFinite(m.val))
      .sort((a, b) => a.period - b.period);
  }

  if (!enabledMas.length) {
    return `
      <div class="border-t border-slate-800 pt-1.5 mt-1.5 space-y-0.5 text-[10px] leading-snug font-sans">
        <div class="flex items-center justify-between gap-2">
          <span class="text-slate-400 font-semibold">股價與均線</span>
          <span class="${candleCls}">${candleText}</span>
        </div>
        <div class="text-slate-500">主圖均線皆未啟用或資料不足</div>
      </div>
    `;
  }

  let alignText = '';
  let alignCls = 'text-slate-200';
  let slopeText = '';
  if (enabledMas.length === 1) {
    const m0 = enabledMas[0];
    alignText = item.close >= m0.val ? `站上${m0.label}` : `跌破${m0.label}`;
    alignCls = item.close >= m0.val ? 'text-terminal-up' : 'text-terminal-down';
    if (m0.prevVal !== null) {
      slopeText = m0.val > m0.prevVal ? '上揚' : (m0.val < m0.prevVal ? '下彎' : '走平');
    }
  } else {
    let isBullAlign = true;
    let isBearAlign = true;
    let maxMa = -Infinity, minMa = Infinity;
    for (let i = 0; i < enabledMas.length; i++) {
      maxMa = Math.max(maxMa, enabledMas[i].val);
      minMa = Math.min(minMa, enabledMas[i].val);
      if (i > 0) {
        if (!(enabledMas[i - 1].val > enabledMas[i].val)) isBullAlign = false;
        if (!(enabledMas[i - 1].val < enabledMas[i].val)) isBearAlign = false;
      }
    }
    const spreadPct = ((maxMa - minMa) / Math.max(1e-6, item.close)) * 100;
    const alignPrefix = maSourceTag ? `${maSourceTag}` : '';
    if (isBullAlign) {
      alignText = `${alignPrefix}多頭排列`;
      alignCls = 'text-terminal-up font-semibold';
    } else if (isBearAlign) {
      alignText = `${alignPrefix}空頭排列`;
      alignCls = 'text-terminal-down font-semibold';
    } else if (spreadPct <= 1.5) {
      alignText = `${alignPrefix}均線糾結`;
      alignCls = 'text-amber-300 font-semibold';
    } else {
      alignText = `${alignPrefix}均線交錯`;
      alignCls = 'text-slate-200';
    }

    const withPrev = enabledMas.filter(m => m.prevVal !== null);
    if (withPrev.length) {
      const upCnt = withPrev.filter(m => m.val > m.prevVal).length;
      const dnCnt = withPrev.filter(m => m.val < m.prevVal).length;
      const shortUp = withPrev[0].val >= withPrev[0].prevVal;
      const longUp = withPrev[withPrev.length - 1].val >= withPrev[withPrev.length - 1].prevVal;
      if (upCnt === withPrev.length) slopeText = '全線上揚';
      else if (dnCnt === withPrev.length) slopeText = '全線下彎';
      else if (shortUp && !longUp) slopeText = '短揚長壓';
      else if (!shortUp && longUp) slopeText = '短壓長撐';
      else slopeText = '斜率分歧';
    }
  }

  // 股價與均線支撐壓力位置
  const aboveMas = enabledMas.filter(m => item.close >= m.val);
  const belowMas = enabledMas.filter(m => item.close < m.val);
  let posText = '';
  let posCls = 'text-slate-200';
  if (belowMas.length === 0) {
    posText = enabledMas.length > 1 ? `站上全均線(${enabledMas[0].label}~${enabledMas[enabledMas.length - 1].label})` : `站上${enabledMas[0].label}`;
    posCls = 'text-terminal-up';
  } else if (aboveMas.length === 0) {
    posText = enabledMas.length > 1 ? `跌破全均線(${enabledMas[0].label}~${enabledMas[enabledMas.length - 1].label})` : `跌破${enabledMas[0].label}`;
    posCls = 'text-terminal-down';
  } else {
    const nearestSup = aboveMas.reduce((best, m) => (!best || m.val > best.val ? m : best), null);
    const nearestRes = belowMas.reduce((best, m) => (!best || m.val < best.val ? m : best), null);
    posText = `撐${nearestSup.label}(${fmtNum(nearestSup.val, dec)}${fmtDeltaTri(nearestSup.val, nearestSup.prevVal)}) · 壓${nearestRes.label}(${fmtNum(nearestRes.val, dec)}${fmtDeltaTri(nearestRes.val, nearestRes.prevVal)})`;
    posCls = 'text-sky-200';
  }

  // 當根 K 棒與均線互動事件（突破 / 跌破 / 回測守穩 / 反彈受壓）
  const maActions = [];
  for (const m of enabledMas) {
    if (prevItem && m.prevVal !== null) {
      if (prevItem.close <= m.prevVal && item.close > m.val) {
        maActions.push({ text: `突破${m.label}`, cls: 'text-terminal-up' });
        continue;
      }
      if (prevItem.close >= m.prevVal && item.close < m.val) {
        maActions.push({ text: `跌破${m.label}`, cls: 'text-terminal-down' });
        continue;
      }
    }
    if (item.low <= m.val && item.close > m.val) {
      maActions.push({ text: `回測${m.label}守穩`, cls: 'text-cyan-300' });
    } else if (item.high >= m.val && item.close < m.val) {
      maActions.push({ text: `觸${m.label}受壓`, cls: 'text-amber-300' });
    }
  }
  const actionHtml = maActions.slice(0, 2).map(a => `<span class="${a.cls}">${a.text}</span>`).join('<span class="text-slate-600"> · </span>');

  // 最短啟用均線乖離
  const shortMa = enabledMas[0];
  const biasPct = ((item.close - shortMa.val) / Math.max(1e-6, shortMa.val)) * 100;
  const prevBiasPct = (prevItem && shortMa.prevVal != null && shortMa.prevVal > 0)
    ? ((prevItem.close - shortMa.prevVal) / Math.max(1e-6, shortMa.prevVal)) * 100
    : null;
  const biasTri = prevBiasPct !== null ? fmtDeltaTri(biasPct, prevBiasPct) : fmtSignTri(biasPct);
  const biasHint = biasPct >= 5 ? '偏熱' : (biasPct <= -5 ? '超跌' : '');
  const biasCls = biasPct >= 0 ? 'text-rose-300' : 'text-emerald-300';

  const pat3k = detectThreeCandlePattern(prev2Item, prevItem, item);
  const pat3kHtml = pat3k
    ? `<div class="text-[10px] flex items-center justify-between gap-2"><span class="text-slate-500">3K多空型態:</span><span class="${pat3k.side === 'bull' ? 'text-terminal-up' : 'text-terminal-down'} font-semibold">${pat3k.name}（${pat3k.type} · ${pat3k.desc}）</span></div>`
    : '';
  return `
    <div class="border-t border-slate-800 pt-1.5 mt-1.5 space-y-1 text-[10px] leading-snug font-sans">
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-400 font-semibold shrink-0">股價與均線</span>
        <span class="text-right truncate"><span class="${candleCls}">${candleText}</span><span class="text-slate-600 mx-1">|</span><span class="${alignCls}">${alignText}</span>${slopeText ? `<span class="text-slate-400 ml-1">${slopeText}</span>` : ''}</span>
      </div>
      <div class="flex items-center justify-between gap-2 text-[10px]">
        <span class="${posCls} truncate">${posText}</span>
        <span class="font-mono ${biasCls} shrink-0">${shortMa.label}乖離${biasPct >= 0 ? '+' : ''}${biasPct.toFixed(1)}%${biasTri}${biasHint ? `(${biasHint})` : ''}</span>
      </div>
      ${pat3kHtml}
      ${actionHtml ? `<div class="text-[10px] flex flex-wrap items-center gap-x-1"><span class="text-slate-500">均線互動:</span>${actionHtml}</div>` : ''}
    </div>
  `;
}

function buildFlagshipStatusData(item, prevItem, dec) {
  const emptyStats = { bullCnt: 0, bearCnt: 0, neutralCnt: 0, totalCnt: 0 };
  const fCfg = state.flagshipCfg;
  if (!fCfg?.enableSystem) {
    return {
      ...emptyStats,
      html: `
      <div class="border-t border-slate-800 pt-1.5 mt-1.5 flex items-center justify-between gap-2 text-[10px] font-sans">
        <span class="text-amber-300/90 font-semibold">旗艦指標狀態</span>
        <span class="text-slate-500">未啟用</span>
      </div>
    `,
    };
  }
  const fl = item?.flagship;
  const pFl = prevItem?.flagship || null;
  if (!fl) {
    return {
      ...emptyStats,
      html: `
      <div class="border-t border-slate-800 pt-1.5 mt-1.5 flex items-center justify-between gap-2 text-[10px] font-sans">
        <span class="text-amber-300/90 font-semibold">旗艦指標狀態</span>
        <span class="text-slate-500">此K棒尚無計算資料</span>
      </div>
    `,
    };
  }

  const rows = [];
  let bullScore = 0;
  let bearScore = 0;
  let bullCnt = 0;
  let bearCnt = 0;
  let neutralCnt = 0;
  const pushRow = (name, dotColor, statusText, textCls = 'text-slate-200', adviceText = '', adviceCls = 'text-slate-300', dir = 0, rowStyle = '') => {
    if (dir > 0) { bullScore += dir; bullCnt++; }
    else if (dir < 0) { bearScore += Math.abs(dir); bearCnt++; }
    else { neutralCnt++; }
    rows.push({ name, dotColor: dotColor || '#94a3b8', statusText, textCls, adviceText, adviceCls, rowStyle });
  };

  // 模組一：SuperTrend
  if (fCfg.enableST) {
    const isUp = fl.stTrend === 1;
    const dotCol = isUp ? (fCfg.colSTUp || '#22c55e') : (fCfg.colSTDn || '#ef4444');
    const stValStr = `${fmtNum(fl.stValue, dec)}${fmtDeltaTri(fl.stValue, pFl?.stValue)}`;
    if (fCfg.stShowSignals && fl.stSigUp) {
      pushRow('SuperTrend', fCfg.colSTSigUp || dotCol, `★翻多轉折 (${stValStr})`, 'text-terminal-up font-semibold', `翻多買進轉折，可沿支撐 ${stValStr} 偏多切入`, 'text-rose-200', 2);
    } else if (fCfg.stShowSignals && fl.stSigDn) {
      pushRow('SuperTrend', fCfg.colSTSigDn || dotCol, `★翻空轉折 (${stValStr})`, 'text-terminal-down font-semibold', `翻空轉折出現，跌破 ${stValStr} 建議減碼或賣出`, 'text-emerald-200', -2);
    } else if (isUp) {
      pushRow('SuperTrend', dotCol, `多頭支撐 (${stValStr})`, 'text-rose-300', `守穩 ${stValStr} 可續抱偏多，跌破宜停利`, 'text-rose-200', 1);
    } else {
      pushRow('SuperTrend', dotCol, `空頭壓制 (${stValStr})`, 'text-emerald-300', `上檔壓力 ${stValStr}，突破翻多前保守觀望`, 'text-emerald-200', -1);
    }
  }

  // 模組二：KDJ 波段轉折 & 雙重突破
  if (fCfg.enableKDJSwing) {
    const showHighLine = fCfg.showSwingHigh !== undefined ? fCfg.showSwingHigh : (fCfg.showSwingHL !== false);
    const showLowLine = fCfg.showSwingLow !== undefined ? fCfg.showSwingLow : (fCfg.showSwingHL !== false);
    const parts = [];
    let kdjDot = fCfg.colTarget || '#f59e0b';
    let kdjCls = 'text-slate-200';
    let kdjAdv = '留意波段支撐與對標壓力突破方向';
    let kdjAdvCls = 'text-slate-300';
    let kdjDir = 0;

    if (fCfg.showDoubleBreak && fl.isDoubleBreak) {
      parts.push('▲雙重突破');
      kdjDot = fCfg.colDoubleBreak || '#fde047';
      kdjCls = 'text-yellow-300 font-semibold';
    }
    if (fCfg.showTargetBreak !== false && fl.targetBreakPrice > 0) {
      parts.push('突破對標(買)');
      if (!fl.isDoubleBreak) {
        kdjDot = fCfg.colTargetBreak || '#38bdf8';
        kdjCls = 'text-sky-300 font-semibold';
      }
    } else if (fCfg.showTargetLine && fl.targetResistPrice > 0) {
      parts.push(`對標壓 ${fmtNum(fl.targetResistPrice, dec)}${fmtDeltaTri(fl.targetResistPrice, pFl?.targetResistPrice)}`);
      if (kdjCls === 'text-slate-200') kdjCls = 'text-amber-300';
    }
    if (showHighLine) {
      if (fl.isSwingHigh) parts.push('K高轉折');
      else if (fl.kHighPrice > 0) parts.push(`K高壓 ${fmtNum(fl.kHighPrice, dec)}${fmtDeltaTri(fl.kHighPrice, pFl?.kHighPrice)}`);
    }
    if (showLowLine) {
      if (fl.isSwingLow) parts.push('K低轉折');
      else if (fl.kLowPrice > 0) parts.push(`K低撐 ${fmtNum(fl.kLowPrice, dec)}${fmtDeltaTri(fl.kLowPrice, pFl?.kLowPrice)}`);
    }

    if (fCfg.showDoubleBreak && fl.isDoubleBreak) {
      kdjAdv = '雙重突破買訊啟動，強勢表態可順勢買進';
      kdjAdvCls = 'text-yellow-200';
      kdjDir = 2;
    } else if (fCfg.showTargetBreak !== false && fl.targetBreakPrice > 0) {
      kdjAdv = `突破對標買點成立，守穩突破價可偏多布局`;
      kdjAdvCls = 'text-sky-200';
      kdjDir = 2;
    } else if (showHighLine && fl.isSwingHigh) {
      kdjAdv = 'K高轉折成型，留意高檔遇壓可先分批停利';
      kdjAdvCls = 'text-amber-200';
      kdjDir = -1;
    } else if (showLowLine && fl.isSwingLow) {
      kdjAdv = 'K低轉折浮現，止穩不破前低可觀察低吸';
      kdjAdvCls = 'text-cyan-200';
      kdjDir = 1;
    } else if (fl.targetResistPrice > 0 && fl.kLowPrice > 0) {
      kdjAdv = `區間觀察：過壓 ${fmtNum(fl.targetResistPrice, dec)} 轉強、破撐 ${fmtNum(fl.kLowPrice, dec)} 防守`;
      kdjAdvCls = 'text-amber-200';
    } else if (fl.targetResistPrice > 0) {
      kdjAdv = `未站上對標壓 ${fmtNum(fl.targetResistPrice, dec)} 前，勿追高待帶量突破`;
      kdjAdvCls = 'text-amber-200';
    } else if (fl.kLowPrice > 0) {
      kdjAdv = `以 K低撐 ${fmtNum(fl.kLowPrice, dec)} 為下檔保護，守穩偏多看待`;
      kdjAdvCls = 'text-sky-200';
    }
    pushRow('KDJ波段', kdjDot, parts.length ? parts.join(' · ') : '無有效壓撐', parts.length ? kdjCls : 'text-slate-400', kdjAdv, kdjAdvCls, kdjDir);
  }

  // 模組三：昨收步進線（僅分線生效）
  if (fCfg.enableStepLines && String(state.klineTimeframe || '').endsWith('m') && fl.stablePreClose > 0) {
    const r = item.close / fl.stablePreClose;
    let stepText = r >= 1 ? '昨收之上' : '昨收之下';
    let stepCls = r >= 1 ? 'text-rose-300' : 'text-emerald-300';
    let stepDot = fCfg.colStepPreClose || '#94a3b8';
    let stepAdv = r >= 1 ? '維持平盤之上，日內結構相對偏多' : '處平盤之下震盪，宜觀察能否站回昨收';
    let stepAdvCls = r >= 1 ? 'text-rose-200' : 'text-emerald-200';
    let stepDir = r >= 1.005 ? 1 : (r <= 0.995 ? -1 : 0);
    const upSteps = [
      [fCfg.d7, '+7%'], [fCfg.d5, '+5%'], [fCfg.d3, '+3%'], [fCfg.d2, '+2%']
    ];
    const dnSteps = [
      [fCfg.dm7, '-7%'], [fCfg.dm5, '-5%'], [fCfg.dm3, '-3%'], [fCfg.dm2, '-2%']
    ];
    for (const [thr, lbl] of upSteps) {
      if (thr > 1 && r >= thr) {
        stepText = `站上${lbl}階`;
        stepCls = 'text-terminal-up font-semibold';
        stepDot = fCfg.colStepUp || '#f87171';
        stepAdv = `日內強勢站上 ${lbl} 階，防過熱留意高檔調節`;
        stepAdvCls = 'text-rose-200';
        stepDir = 1;
        break;
      }
    }
    if (r < 1) {
      for (const [thr, lbl] of dnSteps) {
        if (thr > 0 && thr < 1 && r <= thr) {
          stepText = `跌破${lbl}階`;
          stepCls = 'text-terminal-down font-semibold';
          stepDot = fCfg.colStepDn || '#34d399';
          stepAdv = `日內跌破 ${lbl} 階，短線賣壓較重勿急接刀`;
          stepAdvCls = 'text-emerald-200';
          stepDir = -1;
          break;
        }
      }
    }
    pushRow('昨收步進', stepDot, `${stepText} (昨收 ${fmtNum(fl.stablePreClose, dec)})`, stepCls, stepAdv, stepAdvCls, stepDir);
  }

  // 模組四：US 濾波均線
  if (fCfg.enableUSMA) {
    const isBull = fl.usShort > fl.usMed && fl.usMed > fl.usLong;
    const isBear = fl.usShort < fl.usMed && fl.usMed < fl.usLong;
    if (isBull) {
      const aboveShort = item.close >= fl.usShort;
      pushRow(
        'US均線',
        fCfg.colUSShort || '#38bdf8',
        `多頭排列 (${aboveShort ? '價在短US上' : '回測US帶'})`,
        'text-rose-300',
        aboveShort ? '均線多頭發散，順勢續抱偏多操作' : '回測中短US均線支撐，守穩可觀察買點',
        'text-rose-200',
        1
      );
    } else if (isBear) {
      const belowShort = item.close <= fl.usShort;
      pushRow(
        'US均線',
        fCfg.colUSLong || '#c084fc',
        `空頭排列 (${belowShort ? '價在短US下' : '反彈US帶'})`,
        'text-emerald-300',
        belowShort ? '均線空頭蓋頂，宜觀望避開或保守減碼' : '反彈測試US反壓帶，過不了留意調節',
        'text-emerald-200',
        -1
      );
    } else {
      pushRow('US均線', fCfg.colUSMed || '#facc15', '均線糾結整理', 'text-slate-300', '長短均線糾結，待帶量突破或跌破表態', 'text-amber-200', 0);
    }
  }

  // 模組五：WMA 色塊 & EMA 動態共振
  if (fCfg.enableWMAReso) {
    if (fl.distBull) pushRow('WMA共振', fCfg.colDistBull || '#f43f5e', '★極強多頭共振', 'text-terminal-up font-semibold', '極強多方共振啟動，偏多積極操作／續抱', 'text-rose-200', 2);
    else if (fl.condBull) pushRow('WMA共振', fCfg.colCondBull || '#fb7185', '多方動態共振', 'text-rose-300', '多方共振偏強，回測不破支撐可偏多觀察', 'text-rose-200', 1);
    else if (fl.distBear) pushRow('WMA共振', fCfg.colDistBear || '#10b981', '★極強空頭共振', 'text-terminal-down font-semibold', '極強空方共振殺盤，建議減碼出清避開風險', 'text-emerald-200', -2);
    else if (fl.condBear) pushRow('WMA共振', fCfg.colCondBear || '#4ade80', '空方動態共振', 'text-emerald-300', '空方動能佔優，保守觀望待止跌翻多', 'text-emerald-200', -1);
    else pushRow('WMA共振', '#64748b', '無共振訊號', 'text-slate-400', '無明顯多空共振，配合雙河流及均線判讀', 'text-slate-300', 0);
  }

  // 系統二：雙均線河流圖 ＋ 多頻共振
  if (fCfg.enableRiverModule) {
    const parts = [];
    let rvDot = fl.mid1 >= fl.mid2 ? (fCfg.colFillLongBull || '#f59e0b') : (fCfg.colFillLongBear || '#06b6d4');
    let rvCls = fl.mid1 >= fl.mid2 ? 'text-rose-300' : 'text-emerald-300';
    let rvAdv = '';
    let rvAdvCls = fl.mid1 >= fl.mid2 ? 'text-rose-200' : 'text-emerald-200';
    let rvDir = 0;

    if (fl.mid1 >= fl.mid2) {
      if (item.close > fl.sUpper) {
        parts.push('多河強勢');
        rvAdv = `站穩多河上緣，波段強勢建議續抱偏多`;
        rvDir = 1;
      } else if (item.close >= fl.lLower) {
        parts.push('多河支撐');
        rvAdv = `回測多河支撐帶，守穩長河 ${fmtNum(fl.lLower, dec)} 可偏多承接`;
        rvDir = 1;
      } else {
        parts.push('多河轉弱');
        rvCls = 'text-amber-300';
        rvAdv = `跌破長河下緣 ${fmtNum(fl.lLower, dec)}，宜減碼並等站回再進`;
        rvAdvCls = 'text-amber-200';
        rvDir = -1;
      }
    } else {
      if (item.close < fl.sLower) {
        parts.push('空河弱勢');
        rvAdv = `沿空河下壓走弱，空手觀望勿急搶反彈`;
        rvDir = -1;
      } else if (item.close <= fl.lUpper) {
        parts.push('空河反壓');
        rvAdv = `反彈遇長河上壓 ${fmtNum(fl.lUpper, dec)}，未有效站上勿追高`;
        rvDir = -1;
      } else {
        parts.push('空河反彈');
        rvCls = 'text-amber-300';
        rvAdv = `站上空河展開反彈，觀察是否黃金交叉翻多河`;
        rvAdvCls = 'text-amber-200';
        rvDir = 0;
      }
    }
    if (fCfg.showRiverSignals) {
      if (fl.finalEntry) {
        parts.push('▲買訊');
        rvDot = fCfg.colRiverBuy || '#ef4444';
        rvCls = 'text-terminal-up font-semibold';
        rvAdv = '雙河流▲買訊成立，可分批偏多進場布局';
        rvAdvCls = 'text-rose-200';
        rvDir = 2;
      } else if (fl.finalExit) {
        parts.push('▼賣訊');
        rvDot = fCfg.colRiverSell || '#22c55e';
        rvCls = 'text-terminal-down font-semibold';
        rvAdv = '雙河流▼賣訊觸發，建議逢彈減碼或停利出清';
        rvAdvCls = 'text-emerald-200';
        rvDir = -2;
      }
    }
    const rm = Number(fCfg.riverResoMode) || 0;
    if (rm > 0 && fl.resoType && fl.resoType !== 'none') {
      const t = fl.resoType;
      const matched = rm === 1
        || (rm === 2 && (t === 'd' || t === 'dw' || t === 'dwm'))
        || (rm === 3 && (t === 'w' || t === 'dw' || t === 'dwm'))
        || (rm === 4 && (t === 'm' || t === 'dwm'))
        || (rm === 5 && (t === 'dw' || t === 'dwm'))
        || (rm === 6 && t === 'dwm');
      if (matched) {
        const resoLabels = { d: '日共振', w: '周共振', m: '月共振', dw: '日周共振', dwm: '日周月共振' };
        if (resoLabels[t]) parts.push(resoLabels[t]);
      }
    }
    pushRow('雙河流', rvDot, parts.join(' · '), rvCls, rvAdv, rvAdvCls, rvDir);
  }

  // 系統二延伸：雙河流 7 大趨勢區塊
  if (fCfg.enableTrendBlock && fl.trendCode) {
    const tInfo = {
      1: ['1.強多加速', fCfg.colTrend1, 'text-terminal-up font-semibold', '強多加速主升段，續抱不預設高點', 'text-rose-200', 2],
      2: ['2.多頭回檔', fCfg.colTrend2, 'text-amber-300', '多頭回檔修正，留意均線止穩低接點', 'text-amber-200', 1],
      3: ['3.多轉空警訊', fCfg.colTrend3, 'text-yellow-300', '高檔轉弱警訊，建議先行減碼並設停利', 'text-yellow-200', -1],
      4: ['4.強空下殺', fCfg.colTrend4, 'text-terminal-down font-semibold', '空頭加速下殺區，嚴控風險觀望勿接刀', 'text-emerald-200', -2],
      5: ['5.空頭反彈', fCfg.colTrend5, 'text-cyan-300', '空方跌深反彈，遇壓建議短線調節不戀戰', 'text-cyan-200', 0],
      6: ['6.空轉多契機', fCfg.colTrend6, 'text-sky-300', '空轉多築底契機，站穩確認可分批試多', 'text-sky-200', 1],
      7: ['7.河道糾結', fCfg.colTrend7, 'text-slate-300', '多空河道糾結震盪，耐心等待突破方向', 'text-slate-300', 0],
    }[fl.trendCode];
    if (tInfo) pushRow('趨勢區塊', tInfo[1], tInfo[0], tInfo[2], tInfo[3], tInfo[4], tInfo[5]);
  }

  // 系統三：ATR 動態軌道追蹤
  if (fCfg.enableATR_TS) {
    const isUp = fl.atrTrend === 1;
    const atrStr = `${fmtNum(fl.atrTrail, dec)}${fmtDeltaTri(fl.atrTrail, pFl?.atrTrail)}`;
    pushRow(
      'ATR軌道',
      isUp ? (fCfg.colATRUp || '#f472b6') : (fCfg.colATRDn || '#2dd4bf'),
      `${isUp ? '多頭保護' : '空頭壓制'} (${atrStr})`,
      isUp ? 'text-rose-300' : 'text-emerald-300',
      isUp ? `以 ${atrStr} 為移動停利防守，未破續抱偏多` : `ATR 壓力在 ${atrStr}，未突破站上前宜保守`,
      isUp ? 'text-rose-200' : 'text-emerald-200',
      isUp ? 1 : -1
    );
  }

  // 模組六：3K 多週期進場流程
  if (fCfg.enableMtf3K) {
    const m3 = fl.mtf3k;
    const colBuy = fCfg.colMtfBuy || '#22d3ee';
    const colT2 = fCfg.colMtfT2 || '#fb923c';
    const colSig = fCfg.colMtfSignal || '#f43f5e';
    const fmtTargets = (st) => {
      const segs = [];
      if (fCfg.mtfShowT1 !== false && st.t1 > 0) segs.push(`T1 ${fmtNum(st.t1, dec)}`);
      if (fCfg.mtfShowT2 !== false && st.t2 > 0) segs.push(`T2 ${fmtNum(st.t2, dec)}`);
      return segs.length ? `｜${segs.join(' ')}` : '';
    };
    if (fCfg.mtfShowSignals !== false && m3?.buySig5M) {
      pushRow('3K流程', colSig, `★3K買進 (${fmtNum(m3.buySig5M.refBuy, dec)}${fmtTargets(m3.buySig5M)})`, 'text-rose-300 font-semibold', `3K共振買訊觸發，參考價 ${fmtNum(m3.buySig5M.refBuy, dec)} 分批買進`, 'text-rose-200', 2);
    } else if (m3?.activeSetupAtBar) {
      const st = m3.activeSetupAtBar;
      if (st.status === 'triggered') {
        pushRow('3K流程', colSig, `已觸發買進 (${fmtNum(st.refBuy, dec)}${fmtTargets(st)})`, 'text-rose-300 font-semibold', '已進場區間，依 T1/T2 目標分批停利並守停損', 'text-rose-200', 2);
      } else {
        pushRow('3K流程', colBuy, `等回測買點 ${fmtNum(st.refBuy, dec)}${fmtTargets(st)}`, 'text-cyan-300', `掛單等待回測 ${fmtNum(st.refBuy, dec)} 承接，不追高`, 'text-cyan-200', 1);
      }
    } else if (m3?.base5M) {
      pushRow('3K流程', colBuy, `5M第一根紅K (買點 ${fmtNum(m3.base5M.refBuy, dec)})`, 'text-cyan-300', `5M起漲表態，回測不破 ${fmtNum(m3.base5M.refBuy, dec)} 可留意切入`, 'text-cyan-200', 1);
    } else if (m3?.sweep1H) {
      pushRow('3K流程', colT2, `1H買方拒絕下跌 (T2 ${fmtNum(m3.sweep1H.rangeHighT2, dec)})`, 'text-amber-300 font-semibold', '1H出現止跌承接，密切關注 5M 第一根紅K進場', 'text-amber-200', 1);
    } else if (m3?.active1HAtBar) {
      pushRow('3K流程', colT2, `1H機會有效 · 等5M起漲`, 'text-amber-300', '1H條件成立，耐心等 5M 轉強紅K再出手', 'text-amber-200', 0);
    } else if (m3?.sweep1D) {
      pushRow('3K流程', colBuy, `1D跌破失敗 → 隔天偏多`, 'text-emerald-300 font-semibold', '日線破低收腳偏多，觀察日內 1H/5M 進場訊號', 'text-emerald-200', 1);
    } else if (m3?.is1DBullDay) {
      pushRow('3K流程', colBuy, `1D隔天偏多 · 待1H機會`, 'text-emerald-300', '日線架構偏多，靜待 1H 止跌機會成型', 'text-emerald-200', 1);
    } else {
      pushRow('3K流程', '#64748b', '觀望 (未符合1D條件)', 'text-slate-400', '未達多週期 1D 進場門檻，保持空手觀望', 'text-slate-400', 0);
    }
  }

  // 模組七：最佳自動均線 (V44)
  if (fCfg.enableBestAutoMA) {
    const bm = fl.bestMa;
    const lineCol = fCfg.colBestMa || '#fbbf24';
    if (bm && Number.isFinite(bm.val)) {
      const modeLbl = bm.modeOut === 2 ? '高原' : '最佳';
      const sigParts = [];
      if (bm.longIn) sigParts.push('▲多進');
      if (bm.longOut) sigParts.push('▼多出');
      if (bm.shortIn) sigParts.push('▼空進');
      if (bm.shortOut) sigParts.push('▲空補');
      const posTxt = bm.above ? '股價大於均線 ↑' : '股價於均線下';
      const valStr = `${fmtNum(bm.val, dec)}${fmtDeltaTri(bm.val, pFl?.bestMa?.val)}`;
      const txt = `MA${bm.period}(${modeLbl}) ${valStr} · ${posTxt}${sigParts.length ? ` · ${sigParts.join('/')}` : ''}`;
      let bmAdv = '';
      let bmAdvCls = bm.above ? 'text-rose-200' : 'text-emerald-200';
      let bmDir = bm.above ? 1 : -1;
      if (bm.longIn) {
        bmAdv = `突破 MA${bm.period} 多方進場訊號，順勢買進／加碼`;
        bmDir = 2;
      } else if (bm.longOut || bm.shortIn) {
        bmAdv = `跌破 MA${bm.period} 轉弱訊號，建議停利出場或轉防守`;
        bmDir = -2;
      } else if (bm.shortOut) {
        bmAdv = `站回 MA${bm.period} 空單回補，觀察能否續強翻多`;
        bmDir = 1;
      } else if (bm.above) {
        bmAdv = `收盤站穩 MA${bm.period}(${valStr}) 之上，續抱偏多操作`;
        bmDir = 1;
      } else {
        bmAdv = `位處 MA${bm.period}(${valStr}) 之下，待放量站上均線再進場`;
        bmDir = -1;
      }
      pushRow('最佳均線', bm.above ? (fCfg.colBestMaArrow || lineCol) : lineCol, txt, bm.above ? 'text-rose-300 font-semibold' : 'text-emerald-300', bmAdv, bmAdvCls, bmDir);
    } else {
      pushRow('最佳均線', '#64748b', '暖身資料不足', 'text-slate-400', 'K棒數不足尚待回測收斂，先參考其餘均線', 'text-slate-400', 0);
    }
  }

  // 模組八：大刻度邊界 × 破底翻打擊區（同步十字游標移動／固定顯示：上線值／中線值／下線值／多空方打擊區 + ▲/▼ 增減符號 + 自訂字形/顏色/大小）
  if (fCfg.enableStrikeZone) {
    const sz = fl.strikeZone;
    const pSz = pFl?.strikeZone || null;
    const szFs = Math.max(8, Math.min(20, Number(fCfg.szFontSize) || 10));
    const szFam = fCfg.szFontFamily === 'sans'
      ? '"Noto Sans TC", "Inter", system-ui, sans-serif'
      : (fCfg.szFontFamily === 'serif'
        ? '"Noto Serif TC", Georgia, serif'
        : '"JetBrains Mono", ui-monospace, monospace');
    const customCol = String(fCfg.szFontColor || '').trim();
    const colUp = customCol || fCfg.colSzUpper || '#ef4444';
    const colMid = customCol || fCfg.colSzMid || '#94a3b8';
    const colLo = customCol || fCfg.colSzLower || '#14b8a6';
    const colLong = customCol || fCfg.colSzLongZone || '#f59e0b';
    const colShort = customCol || fCfg.colSzShortZone || '#a855f7';
    const rowStyle = `font-family:${szFam};font-size:${szFs}px;${customCol ? `color:${customCol};` : ''}`;

    if (sz && Number.isFinite(sz.upper) && Number.isFinite(sz.lower)) {
      const upStr = `<span style="color:${colUp}">上:${fmtNum(sz.upper, dec)}${fmtDeltaTri(sz.upper, pSz?.upper)}</span>`;
      const midStr = `<span style="color:${colMid}">中:${fmtNum(sz.mid, dec)}${fmtDeltaTri(sz.mid, pSz?.mid)}</span>`;
      const loStr = `<span style="color:${colLo}">下:${fmtNum(sz.lower, dec)}${fmtDeltaTri(sz.lower, pSz?.lower)}</span>`;
      const parts = [upStr, midStr, loStr];

      const al = sz.activeLong;
      const pAl = pSz?.activeLong || null;
      const as = sz.activeShort;
      const pAs = pSz?.activeShort || null;
      if (al && Number.isFinite(al.zoneBot) && Number.isFinite(al.zoneTop)) {
        parts.push(`<span style="color:${colLong};font-weight:700">多方打擊區 ${fmtNum(al.zoneBot, dec)}${fmtDeltaTri(al.zoneBot, pAl?.zoneBot)}~${fmtNum(al.zoneTop, dec)}${fmtDeltaTri(al.zoneTop, pAl?.zoneTop)} (SL:${fmtNum(al.sl, dec)} 1:${al.rr})</span>`);
      }
      if (as && Number.isFinite(as.zoneBot) && Number.isFinite(as.zoneTop)) {
        parts.push(`<span style="color:${colShort};font-weight:700">空方打擊區 ${fmtNum(as.zoneBot, dec)}${fmtDeltaTri(as.zoneBot, pAs?.zoneBot)}~${fmtNum(as.zoneTop, dec)}${fmtDeltaTri(as.zoneTop, pAs?.zoneTop)} (SL:${fmtNum(as.sl, dec)} 1:${as.rr})</span>`);
      }
      if (!al && !as) {
        parts.push('<span class="text-slate-400">打擊區:待機中</span>');
      }

      let szDot = colLo;
      let szAdv = '';
      let szAdvCls = 'text-slate-300';
      let szDir = 0;
      const posPct = sz.upper > sz.lower ? Math.round(((item.close - sz.lower) / (sz.upper - sz.lower)) * 100) : 50;
      if (sz.sig === 'B1' || sz.sig === 'B2') {
        szDot = colLong;
        const sigLbl = sz.sig === 'B1' ? '▲B1破底翻' : '▲B2回測買';
        parts.unshift(`<span style="color:${colLong};font-weight:700">${sigLbl}</span>`);
        szAdv = `${sigLbl} 觸發多方打擊區（1:${sz.rr ?? al?.rr ?? '-'}），守 SL ${fmtNum(sz.sl ?? al?.sl, dec)} 偏多操作`;
        szAdvCls = 'text-amber-200';
        szDir = 2;
      } else if (sz.sig === 'S1' || sz.sig === 'S2') {
        szDot = colShort;
        const sigLbl = sz.sig === 'S1' ? '▼S1假突破' : '▼S2反彈空';
        parts.unshift(`<span style="color:${colShort};font-weight:700">${sigLbl}</span>`);
        szAdv = `${sigLbl} 觸發空方打擊區（1:${sz.rr ?? as?.rr ?? '-'}），守 SL ${fmtNum(sz.sl ?? as?.sl, dec)} 逢高調節/偏空`;
        szAdvCls = 'text-purple-200';
        szDir = -2;
      } else if (al && !as) {
        szDot = colLong;
        szAdv = `多方打擊區生效中（區間位子 ${posPct}%），守穩 SL ${fmtNum(al.sl, dec)} 看向中軸 ${fmtNum(al.tp1, dec)} / 上緣 ${fmtNum(al.tp2, dec)}`;
        szAdvCls = 'text-amber-200';
        szDir = 1;
      } else if (as && !al) {
        szDot = colShort;
        szAdv = `空方打擊區生效中（區間位子 ${posPct}%），未過 SL ${fmtNum(as.sl, dec)} 前偏向逢壓減碼／看向下緣 ${fmtNum(as.tp2, dec)}`;
        szAdvCls = 'text-purple-200';
        szDir = -1;
      } else {
        szDot = posPct <= 25 ? colLo : (posPct >= 75 ? colUp : colMid);
        szAdv = posPct <= 25
          ? `接近大下緣支撐區（位子 ${posPct}%），靜待尖腳破底翻 B1/B2 出現`
          : (posPct >= 75
            ? `接近大上緣壓力區（位子 ${posPct}%），留意尖頭假突破 S1/S2 賣訊`
            : `位處大刻度中段（位子 ${posPct}%），耐心等待靠上下邊界再出手`);
        szDir = 0;
      }
      pushRow('大刻度邊界', szDot, parts.join(' · '), customCol ? '' : 'text-slate-200', szAdv, szAdvCls, szDir, rowStyle);
    } else {
      pushRow('大刻度邊界', '#64748b', '暖身K棒不足', 'text-slate-400', '大刻度回看K棒數不足，尚無法畫出上下邊界', 'text-slate-400', 0, rowStyle);
    }
  }

  if (!rows.length) {
    return {
      ...emptyStats,
      html: `
      <div class="border-t border-slate-800 pt-1.5 mt-1.5 flex items-center justify-between gap-2 text-[10px] font-sans">
        <span class="text-amber-300/90 font-semibold">旗艦指標狀態與建議</span>
        <span class="text-slate-500">尚未勾選子模組</span>
      </div>
    `,
    };
  }

  const netScore = bullScore - bearScore;
  let summaryBadge = '多空拉鋸 · 觀望為主';
  let summaryBadgeCls = 'bg-amber-500/15 text-amber-300 border-amber-400/40';
  let summaryAdvice = '多空旗艦指標分歧，建議待關鍵價位突破或共振訊號同步再出手';
  let summaryAdviceCls = 'text-amber-200';
  if (netScore >= 5) {
    summaryBadge = '多方強勢 · 建議偏買';
    summaryBadgeCls = 'bg-rose-500/20 text-rose-300 border-rose-400/50';
    summaryAdvice = '多數核心旗艦共振看多，可順勢買進或續抱並沿均線／ATR保護防守';
    summaryAdviceCls = 'text-rose-200';
  } else if (netScore >= 2) {
    summaryBadge = '結構偏多 · 逢回偏買';
    summaryBadgeCls = 'bg-rose-500/15 text-rose-200 border-rose-400/35';
    summaryAdvice = '整體多頭架構佔優，不宜過度追高，回測支撐守穩可分批偏多操作';
    summaryAdviceCls = 'text-rose-200';
  } else if (netScore <= -5) {
    summaryBadge = '空方主導 · 建議賣出/避開';
    summaryBadgeCls = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50';
    summaryAdvice = '空方壓制訊號高度一致，建議減碼出清、嚴設停損並空手觀望';
    summaryAdviceCls = 'text-emerald-200';
  } else if (netScore <= -2) {
    summaryBadge = '結構偏空 · 宜減碼觀望';
    summaryBadgeCls = 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35';
    summaryAdvice = '上檔均線與軌道反壓仍在，反彈不急追高，宜保守控管持股水位';
    summaryAdviceCls = 'text-emerald-200';
  }

  return {
    bullCnt,
    bearCnt,
    neutralCnt,
    totalCnt: rows.length,
    html: `
    <div id="ttFlagshipSection" class="border-t border-slate-800 pt-1.5 mt-1.5 space-y-1 text-[10px] leading-tight font-sans">
      <div class="flex items-center justify-between gap-2 pb-0.5">
        <span class="text-amber-300/95 font-semibold shrink-0">旗艦指標狀態與建議</span>
        <span class="flex items-center gap-1.5">
          <span class="px-1.5 py-0.2 rounded border text-[9px] font-semibold ${summaryBadgeCls}">${summaryBadge}</span>
          <span class="text-[9px] text-slate-500 font-normal">(${rows.length}項)</span>
        </span>
      </div>
      <div class="px-1.5 py-1 rounded bg-slate-900/75 border border-slate-800/90 ${summaryAdviceCls} text-[9.5px] leading-tight">綜合分析：${summaryAdvice}</div>
      ${rows.map(r => `
        <div class="space-y-0.5" ${r.rowStyle ? `style="${r.rowStyle}"` : ''}>
          <div class="flex items-start justify-between gap-2">
            <span class="inline-flex items-center gap-1 text-slate-300 shrink-0"><i class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${r.dotColor}"></i>${r.name}</span>
            <span class="${r.textCls} text-right break-words">${r.statusText}</span>
          </div>
          ${r.adviceText ? `<div class="${r.adviceCls} text-[0.92em] pl-2.5 leading-tight">建議：${r.adviceText}</div>` : ''}
        </div>
      `).join('')}
    </div>
  `,
  };
}

function buildFlagshipStatusHtml(item, dec, prevItem = null) {
  return buildFlagshipStatusData(item, prevItem, dec).html;
}

function buildSubchartsStatusData(item, prevItem, dec) {
  const emptyStats = { bullCnt: 0, bearCnt: 0, neutralCnt: 0, totalCnt: 0, html: '' };
  const slots = (state.subSlots || [])
    .map((slot, sIdx) => ({ slot, sIdx }))
    .filter(({ slot }) => slot && slot.enabled && slot.type && slot.type !== 'none');
  if (!slots.length) return emptyStats;

  const rows = [];
  let bullScore = 0;
  let bearScore = 0;
  let bullCnt = 0;
  let bearCnt = 0;
  let neutralCnt = 0;
  const tfPrefix = (slot) => (slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : '')));
  const pushSub = (name, dotColor, statusText, statusCls, adviceText, adviceCls, dir = 0) => {
    if (dir > 0) { bullScore += dir; bullCnt++; }
    else if (dir < 0) { bearScore += Math.abs(dir); bearCnt++; }
    else { neutralCnt++; }
    rows.push({ name, dotColor: dotColor || '#94a3b8', statusText, statusCls, adviceText, adviceCls });
  };

  slots.forEach(({ slot, sIdx }) => {
    const sd = item?.subData?.[sIdx];
    const pSd = prevItem?.subData?.[sIdx] || {};
    const pref = tfPrefix(slot);

    if (slot.type === 'vol') {
      const vol = (sd && Number.isFinite(sd.volPlot)) ? sd.volPlot : Number(item.volume || 0);
      const prevVol = (pSd && Number.isFinite(pSd.volPlot)) ? pSd.volPlot : Number(prevItem?.volume || 0);
      const refVol = (sd?.vma1 > 0 ? sd.vma1 : (prevVol > 0 ? prevVol : 0));
      const ratio = refVol > 0 ? vol / refVol : 1;
      const chg = (item.close ?? item.price ?? 0) - (item.prevClose || item.open || item.close || 0);
      const volTitle = sd?.volIsIdxAmt ? `${pref}成交值` : `${pref}成交量`;
      const volTri = fmtDeltaTri(vol, prevVol);
      const ratioStr = `${ratio.toFixed(1)}x均量${volTri}`;
      if (ratio >= 1.25 && chg > 0) {
        pushSub(volTitle, '#f87171', `量增價漲 (${ratioStr})`, 'text-terminal-up font-semibold', '買盤推升，順勢偏多留意延續性', 'text-rose-200', 1);
      } else if (ratio >= 1.25 && chg < 0) {
        pushSub(volTitle, '#34d399', `帶量下殺 (${ratioStr})`, 'text-terminal-down font-semibold', '籌碼鬆動，避開急跌勿盲目接刀', 'text-emerald-200', -1);
      } else if (ratio <= 0.8 && chg > 0) {
        pushSub(volTitle, '#fbbf24', `量縮收紅 (${ratioStr})`, 'text-amber-300', '追價動能不足，觀察補量表態', 'text-amber-200', 0);
      } else if (ratio <= 0.8 && chg <= 0) {
        pushSub(volTitle, '#38bdf8', `量縮整理 (${ratioStr})`, 'text-sky-300', '賣壓趨緩，留意支撐止穩再評估', 'text-sky-200', 0);
      } else {
        pushSub(volTitle, '#94a3b8', `量能平穩 (${ratioStr})`, 'text-slate-200', '配合主圖均線與趨勢方向操作', 'text-slate-300', 0);
      }
      return;
    }

    if (slot.type === 'macd') {
      if (!sd || sd.dif == null || sd.dea == null) {
        pushSub(`${pref}MACD`, slot.difColor || '#38bdf8', '暖身資料不足', 'text-slate-400', '等待完整週期計算', 'text-slate-400', 0);
        return;
      }
      const osc = sd.osc ?? (sd.dif - sd.dea);
      const pOsc = pSd.osc ?? (pSd.dif != null && pSd.dea != null ? pSd.dif - pSd.dea : null);
      const golden = pSd.dif != null && pSd.dea != null && pSd.dif <= pSd.dea && sd.dif > sd.dea;
      const dead = pSd.dif != null && pSd.dea != null && pSd.dif >= pSd.dea && sd.dif < sd.dea;
      const oscTxt = `${osc >= 0 ? '+' : ''}${osc.toFixed(2)}${pOsc !== null ? fmtDeltaTri(osc, pOsc) : fmtSignTri(osc)}`;
      if (golden) {
        pushSub(`${pref}MACD`, '#ef4444', `★黃金交叉 (OSC ${oscTxt})`, 'text-terminal-up font-semibold', '多方動能啟動，可留意偏多布局', 'text-rose-200', 2);
      } else if (dead) {
        pushSub(`${pref}MACD`, '#10b981', `▼死亡交叉 (OSC ${oscTxt})`, 'text-terminal-down font-semibold', '動能轉弱，建議減碼或嚴設防守', 'text-emerald-200', -2);
      } else if (sd.dif >= 0 && osc >= 0) {
        const exp = pOsc === null || osc >= pOsc;
        pushSub(`${pref}MACD`, '#f87171', exp ? `零軸上紅柱擴張 (${oscTxt})` : `零軸上動能收斂 (${oscTxt})`, exp ? 'text-rose-300 font-semibold' : 'text-amber-300', exp ? '多頭波段延續，續抱或回測偏多' : '漲勢趨緩，留意高檔獲利調節', exp ? 'text-rose-200' : 'text-amber-200', exp ? 1 : 0);
      } else if (sd.dif < 0 && osc < 0) {
        const exp = pOsc === null || osc <= pOsc;
        pushSub(`${pref}MACD`, '#34d399', exp ? `零軸下綠柱擴張 (${oscTxt})` : `空方動能收斂 (${oscTxt})`, exp ? 'text-emerald-300 font-semibold' : 'text-cyan-300', exp ? '空方主導，保守觀望為宜' : '跌勢趨緩，待翻紅或金叉再評估', exp ? 'text-emerald-200' : 'text-cyan-200', exp ? -1 : 0);
      } else if (osc >= 0) {
        pushSub(`${pref}MACD`, '#fbbf24', `零軸下反彈翻紅 (${oscTxt})`, 'text-amber-300', '跌深反彈格局，留意零軸壓力', 'text-amber-200', 0);
      } else {
        pushSub(`${pref}MACD`, '#38bdf8', `零軸上拉回修正 (${oscTxt})`, 'text-sky-300', '多頭回檔整理，觀察止穩轉紅', 'text-sky-200', 0);
      }
      return;
    }

    if (slot.type === 'rsi') {
      const r1 = slot.rsi1Enabled ? sd?.rsi1 : sd?.rsi2;
      const r2 = (slot.rsi1Enabled && slot.rsi2Enabled) ? sd?.rsi2 : null;
      const pr1 = slot.rsi1Enabled ? pSd?.rsi1 : pSd?.rsi2;
      const pr2 = (slot.rsi1Enabled && slot.rsi2Enabled) ? pSd?.rsi2 : null;
      if (r1 == null) {
        pushSub(`${pref}RSI`, slot.rsi1Color || '#e879f9', '暖身資料不足', 'text-slate-400', '等待完整週期計算', 'text-slate-400', 0);
        return;
      }
      const gCross = r2 != null && pr1 != null && pr2 != null && pr1 <= pr2 && r1 > r2;
      const dCross = r2 != null && pr1 != null && pr2 != null && pr1 >= pr2 && r1 < r2;
      const r1Str = `${r1.toFixed(1)}${fmtDeltaTri(r1, pr1)}`;
      if (r1 >= 75) {
        pushSub(`${pref}RSI`, '#f87171', `高檔超買 (${r1Str})`, 'text-amber-300 font-semibold', '短線過熱，勿追高留意獲利了結', 'text-amber-200', 0);
      } else if (r1 <= 25) {
        pushSub(`${pref}RSI`, '#34d399', `低檔超賣 (${r1Str})`, 'text-cyan-300 font-semibold', '跌幅已深，留意止跌反彈契機', 'text-cyan-200', 0);
      } else if (gCross) {
        pushSub(`${pref}RSI`, '#ef4444', `★短線金叉 (${r1Str})`, 'text-terminal-up font-semibold', '短線動能翻強，可順勢偏多觀察', 'text-rose-200', 1);
      } else if (dCross) {
        pushSub(`${pref}RSI`, '#10b981', `▼短線死叉 (${r1Str})`, 'text-terminal-down font-semibold', '短線轉弱，宜減碼或觀望', 'text-emerald-200', -1);
      } else if (r1 >= 50) {
        pushSub(`${pref}RSI`, slot.rsi1Color || '#e879f9', `50軸上偏多 (${r1Str})`, 'text-rose-300', '多方動能佔優，順勢偏多操作', 'text-rose-200', 1);
      } else {
        pushSub(`${pref}RSI`, slot.rsi2Color || '#38bdf8', `50軸下偏空 (${r1Str})`, 'text-emerald-300', '動能偏弱，宜保守待站回50軸', 'text-emerald-200', -1);
      }
      return;
    }

    if (slot.type === 'tower') {
      const label = `${pref}寶塔線(${slot.towerLen})`;
      if (!sd) {
        pushSub(label, '#94a3b8', '尚無資料', 'text-slate-400', '等待資料計算', 'text-slate-400', 0);
        return;
      }
      const stNames = { 1: '買盤', 2: '賣盤', 3: '回檔', 4: '反彈', 5: '高檔鈍化', 6: '止穩抗跌', 7: '多空轉折', 8: '築底復甦', 9: '空方盤跌' };
      const stTxt = stNames[sd.stateCode] || (sd.trend === 1 ? '多頭紅' : '空頭綠');
      const dot = sd.trend === 1 ? (slot.towerUpColor || '#ef4444') : (slot.towerDownColor || '#10b981');
      if (slot.towerShowBestMarks && sd.isBestBuy) {
        pushSub(label, '#facc15', `多頭紅 · ${stTxt} · ★最佳買點`, 'text-yellow-300 font-semibold', '翻紅起漲訊號，可分批偏多進場', 'text-yellow-200', 2);
      } else if (slot.towerShowBestMarks && sd.isBestClearSellFirst) {
        pushSub(label, '#22c55e', `空頭綠 · ${stTxt} · ★最佳清倉`, 'text-terminal-down font-semibold', '趨勢翻空轉弱，建議嚴格停損出清', 'text-emerald-200', -2);
      } else if (slot.towerShowBestMarks && sd.isBestTakeProfitFirst) {
        pushSub(label, '#c084fc', `${stTxt} · ★最佳停利`, 'text-fuchsia-300 font-semibold', '波段漲多轉折，建議分批獲利了結', 'text-fuchsia-200', -1);
      } else if (sd.flipRed) {
        pushSub(label, '#ff4d6d', `▲翻紅轉多 (${stTxt})`, 'text-terminal-up font-semibold', '由綠翻紅轉強，可觀察順勢偏多', 'text-rose-200', 2);
      } else if (sd.flipGreen) {
        pushSub(label, '#00e676', `▼翻綠轉空 (${stTxt})`, 'text-terminal-down font-semibold', '由紅翻綠轉弱，宜減碼並嚴設防守', 'text-emerald-200', -2);
      } else if (sd.trend === 1) {
        const adv = sd.stateCode === 5
          ? '強勢續抱，勿盲目追高留意轉折'
          : (sd.stateCode === 3 ? `多頭回檔，觀察 MA${slot.towerMALen} 支撐守穩` : '多頭買盤延續，續抱偏多操作');
        pushSub(label, dot, `多頭紅 · ${stTxt}`, 'text-rose-300', adv, 'text-rose-200', 1);
      } else {
        const adv = [4, 6, 8].includes(sd.stateCode)
          ? '跌勢止穩反彈，待翻紅確認再進場'
          : '空頭賣盤主導，保守觀望勿急接刀';
        pushSub(label, dot, `空頭綠 · ${stTxt}`, 'text-emerald-300', adv, 'text-emerald-200', -1);
      }
      return;
    }

    if (slot.type === 'bbp_rsi') {
      const label = `${pref}牛熊力道(${slot.bbpLen1},${slot.bbpLen2})`;
      if (!sd || sd.rsi1 == null) {
        pushSub(label, slot.bbpRsi1Color || '#facc15', '暖身資料不足', 'text-slate-400', '等待完整週期計算', 'text-slate-400', 0);
        return;
      }
      const mid = Number(slot.bbpRsiNeutral) || 50;
      const tags = [];
      if (sd.plot20) tags.push('多進');
      if (sd.plot21) tags.push('空進');
      if (sd.plot14) tags.push('多頭趨勢');
      else if (sd.plot12) tags.push('共同買點');
      else if (sd.plot11) tags.push('共振');
      const rTxt = `RSI ${sd.rsi1.toFixed(1)}${fmtDeltaTri(sd.rsi1, pSd?.rsi1)} · BBP ${sd.bbpAsRsi != null ? `${sd.bbpAsRsi.toFixed(1)}${fmtDeltaTri(sd.bbpAsRsi, pSd?.bbpAsRsi)}` : '-'}`;
      if (sd.plot20) {
        pushSub(label, slot.bbpEntryColor || '#ef4444', `${tags.join('·')} (${rTxt})`, 'text-terminal-up font-semibold', '牛市力道啟動，偏多進場／續抱', 'text-rose-200', 2);
      } else if (sd.plot21) {
        pushSub(label, slot.bbpExitColor || '#22c55e', `${tags.join('·')} (${rTxt})`, 'text-terminal-down font-semibold', '空方力道轉強，宜減碼或避險觀望', 'text-emerald-200', -2);
      } else if (sd.plot14 || sd.plot12) {
        pushSub(label, sd.plot14 ? (slot.bbpTrendColor || '#ef4444') : (slot.bbpCommonBuyColor || '#c026d3'), `${tags.join('·')} (${rTxt})`, 'text-rose-300 font-semibold', sd.plot14 ? '多頭波段延續，沿支撐偏多操作' : '多方買訊共振，可留意切入機會', 'text-rose-200', 1);
      } else if (sd.rsi1 >= mid && (sd.bbpAsRsi == null || sd.bbpAsRsi >= mid)) {
        pushSub(label, slot.bbpRsi1Color || '#facc15', `雙線站上${mid}軸 (${rTxt})`, 'text-rose-300', '多方格局佔優，拉回守支撐偏多', 'text-rose-200', 1);
      } else if (sd.rsi1 < mid && (sd.bbpAsRsi == null || sd.bbpAsRsi < mid)) {
        pushSub(label, slot.bbpAsRsiColor || '#22d3ee', `雙線處${mid}軸下 (${rTxt})`, 'text-emerald-300', '空方偏弱，先觀望待站回中軸轉強', 'text-emerald-200', -1);
      } else {
        pushSub(label, '#94a3b8', `多空震盪 (${rTxt})`, 'text-amber-300', '牛熊力道拉鋸，待共振訊號明朗', 'text-amber-200', 0);
      }
      return;
    }

    if (slot.type === 'rs_macd') {
      const label = `${pref}RS-MACD`;
      if (!sd || sd.osc == null) {
        pushSub(label, slot.rsDifColor || '#38bdf8', '暖身資料不足', 'text-slate-400', '等待完整週期計算', 'text-slate-400', 0);
        return;
      }
      const rShort = sd.rsiShort != null ? `${sd.rsiShort.toFixed(1)}${fmtDeltaTri(sd.rsiShort, pSd?.rsiShort)}` : '-';
      const rLongMaTxt = sd.rsiLongMa != null ? ` · R長均 ${sd.rsiLongMa.toFixed(1)}${fmtDeltaTri(sd.rsiLongMa, pSd?.rsiLongMa)}` : '';
      const condNote = Array.isArray(sd.conds) && sd.conds.length ? ` · 訊號${sd.conds.slice(0, 2).join('/')}` : '';
      if (sd.isStrongBull) {
        pushSub(label, slot.rsStrongBullColor || '#ef4444', `■強多頭 · R短 ${rShort}${rLongMaTxt}${condNote}`, 'text-terminal-up font-semibold', '雙RSI齊揚且OSC正值增加，強勢多頭可順勢續抱操作', 'text-rose-200', 2);
      } else if (sd.isPullbackRally) {
        pushSub(label, slot.rsPullbackRallyColor || '#f472b6', `■回檔起漲 · R短 ${rShort}${rLongMaTxt}${condNote}`, 'text-pink-300 font-semibold', '多頭格局中OSC正值縮減整理、長RSI續揚，留意回檔再起漲買點', 'text-pink-200', 1);
      } else if (sd.isRally) {
        pushSub(label, slot.rsRallyColor || '#facc15', `■起漲 · R短 ${rShort}${rLongMaTxt}${condNote}`, 'text-yellow-300 font-semibold', '短RSI強勢且長RSI翻揚、OSC負值收縮，起漲布局區', 'text-yellow-200', 2);
      } else if (sd.isLaunch) {
        pushSub(label, slot.rsLaunchColor || '#3b82f6', `■發動點 · R短 ${rShort}${rLongMaTxt}${condNote}`, 'text-sky-300 font-semibold', '短RSI站上50且強於長RSI、OSC負值收縮，留意發動轉強', 'text-sky-200', 1);
      } else if (sd.isRebound) {
        pushSub(label, slot.rsReboundColor || '#ffffff', `▲反彈 · R短 ${rShort}${rLongMaTxt}${condNote}`, 'text-slate-100 font-semibold', '短RSI高於長RSI且OSC負值收縮，跌深反彈觀察站上50軸', 'text-slate-200', 1);
      } else if (sd.oscType === 3) {
        pushSub(label, slot.rsOscPosUpColor || '#ef4444', `OSC正增 · RSI短 ${rShort}${rLongMaTxt}${condNote}`, 'text-terminal-up font-semibold', '動能加速偏多，順勢操作續抱', 'text-rose-200', 2);
      } else if (sd.oscType === 4) {
        pushSub(label, slot.rsOscPosDnColor || '#fca5a5', `OSC正減 · RSI短 ${rShort}${rLongMaTxt}${condNote}`, 'text-amber-300', '高檔動能趨緩，留意逢高調節', 'text-amber-200', 0);
      } else if (sd.oscType === 5) {
        pushSub(label, slot.rsOscNegUpColor || '#86efac', `OSC負收斂 · RSI短 ${rShort}${rLongMaTxt}${condNote}`, 'text-cyan-300', '空方力道收斂，觀察止跌翻正契機', 'text-cyan-200', 0);
      } else {
        pushSub(label, slot.rsOscNegDnColor || '#10b981', `OSC負發散 · RSI短 ${rShort}${rLongMaTxt}${condNote}`, 'text-terminal-down font-semibold', '下跌動能擴大，嚴控風險保守觀望', 'text-emerald-200', -2);
      }
      return;
    }

    if (slot.type === 'exceed_charge') {
      const label = `${pref}充能爆發(${slot.ecLength ?? 20})`;
      if (!sd || sd.mom == null) {
        pushSub(label, slot.ecStrongBullColor || '#ef4444', '暖身資料不足', 'text-slate-400', '等待完整週期計算', 'text-slate-400', 0);
        return;
      }
      const momTxt = `${sd.mom.toFixed(2)}${fmtDeltaTri(sd.mom, pSd?.mom)}`;
      const sqzMap = { 0: '無壓縮', 1: '微壓', 2: '中壓', 3: '極壓' };
      const sqzTag = sd.sqzRelease ? '◆擠壓釋放' : (sqzMap[sd.sqzLevel ?? 0] || '無壓縮');
      if (sd.highWinBuy) {
        pushSub(label, slot.ecHwBuyColor || '#facc15', `▲高勝率買點 · 動能 ${momTxt} · ${sqzTag}`, 'text-yellow-300 font-semibold', '壓縮釋放或突破動能均線且站上均線，高勝率順勢偏多買點', 'text-yellow-200', 2);
      } else if (sd.highRetEntry) {
        pushSub(label, slot.ecHrEntryColor || '#f472b6', `◆高報酬進場 · 動能 ${momTxt} · ${sqzTag}`, 'text-pink-300 font-semibold', '動能翻揚／空翻多轉折提早卡位，分批布局並嚴守停損', 'text-pink-200', 2);
      } else if (sd.highWinSell) {
        pushSub(label, slot.ecHwSellColor || '#38bdf8', `▼高勝率賣點 · 動能 ${momTxt} · ${sqzTag}`, 'text-sky-300 font-semibold', '高檔連續出現弱多動能柱，建議分批獲利了結鎖利', 'text-sky-200', -2);
      } else if (sd.highRetExit) {
        pushSub(label, slot.ecHrExitColor || '#a3e635', `●高報酬出場 · 動能 ${momTxt} · ${sqzTag}`, 'text-lime-300 font-semibold', '多頭動能高檔回落跌破動能均線，波段獲利出場避險', 'text-lime-200', -2);
      } else if (sd.sqzRelease) {
        const bullRel = sd.mom >= (pSd?.mom ?? sd.mom);
        pushSub(label, slot.ecSqzRelColor || '#38bdf8', `◆擠壓釋放 · 動能 ${momTxt}`, bullRel ? 'text-terminal-up font-semibold' : 'text-terminal-down font-semibold', bullRel ? '能量壓縮釋放且動能向上，留意爆發方向順勢切入' : '能量壓縮釋放但動能偏弱，提防向下變盤風險', bullRel ? 'text-rose-200' : 'text-emerald-200', bullRel ? 1 : -1);
      } else if (sd.momType === 1) {
        pushSub(label, slot.ecStrongBullColor || '#ef4444', `強多動能 · ${momTxt} · ${sqzTag}`, 'text-terminal-up font-semibold', '深紅強多動能擴張，多頭續抱操作', 'text-rose-200', 2);
      } else if (sd.momType === 2) {
        pushSub(label, slot.ecWeakBullColor || '#fca5a5', `弱多動能 · ${momTxt} · ${sqzTag}`, 'text-amber-300', '多頭動能收斂趨緩，留意高檔獲利調節', 'text-amber-200', 0);
      } else if (sd.momType === 4) {
        pushSub(label, slot.ecWeakBearColor || '#86efac', `弱空收斂 · ${momTxt} · ${sqzTag}`, 'text-cyan-300', '空方動能收斂止穩，觀察翻正轉折訊號', 'text-cyan-200', 0);
      } else {
        pushSub(label, slot.ecStrongBearColor || '#10b981', `強空動能 · ${momTxt} · ${sqzTag}`, 'text-terminal-down font-semibold', '深綠強空動能擴大，保守觀望嚴控風險', 'text-emerald-200', -2);
      }
      return;
    }

    if (slot.type === 'kd_st_filter') {
      const label = `${pref}KD/超級趨勢過濾(${slot.kdStKdLen ?? 5},${slot.kdStKLen ?? 3},${slot.kdStDLen ?? 3})`;
      if (!sd || sd.k == null) {
        pushSub(label, slot.kdStKColor || '#facc15', '暖身資料不足', 'text-slate-400', '等待完整週期計算', 'text-slate-400', 0);
        return;
      }
      const kdDiffVal = Number.isFinite(sd.kdDiff) ? sd.kdDiff : (sd.k - sd.d);
      const pKdDiffVal = Number.isFinite(pSd?.kdDiff) ? pSd.kdDiff : (pSd?.k != null && pSd?.d != null ? pSd.k - pSd.d : null);
      const kdAvgVal = Number.isFinite(sd.kdAvg) ? sd.kdAvg : ((sd.k + sd.d) * 0.5);
      const pKdAvgVal = Number.isFinite(pSd?.kdAvg) ? pSd.kdAvg : (pSd?.k != null && pSd?.d != null ? (pSd.k + pSd.d) * 0.5 : null);
      const useKdMomentum = slot.kdStShowKdDiff !== false || slot.kdStShowKdAvg !== false;
      const isKdAvgBull = Boolean(useKdMomentum && pKdAvgVal !== null && kdAvgVal > 48 && kdAvgVal > pKdAvgVal && kdDiffVal > 0);
      const isKdAvgBear = Boolean(useKdMomentum && pKdAvgVal !== null && kdAvgVal < 50 && kdAvgVal < pKdAvgVal && kdDiffVal < 0);
      const momBadge = isKdAvgBull ? ' · ★KD均>48上揚正動能' : (isKdAvgBear ? ' · KD均下彎負動能' : '');
      const kdTxt = `K ${sd.k.toFixed(1)}${fmtDeltaTri(sd.k, pSd?.k)} · D ${sd.d.toFixed(1)}${fmtDeltaTri(sd.d, pSd?.d)} · K-D ${kdDiffVal >= 0 ? '+' : ''}${kdDiffVal.toFixed(1)}${fmtDeltaTri(kdDiffVal, pKdDiffVal)} · KD均 ${kdAvgVal.toFixed(1)}${fmtDeltaTri(kdAvgVal, pKdAvgVal)}`;
      const distTxt = Number.isFinite(sd.distATR) && sd.distATR < 900 ? ` · 乖離 ${sd.distATR.toFixed(2)}ATR` : '';
      const trendTxt = sd.trendState === 1 ? '趨勢=多' : (sd.trendState === -1 ? '趨勢=空' : '趨勢=盤');
      if (sd.buySignal) {
        pushSub(label, slot.kdStBuyColor || '#ef4444', `▲建議買${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, 'text-terminal-up font-semibold', 'EMA趨勢多＋Supertrend翻多＋KD黃金交叉紅K且乖離可控，高勝率順勢買點', 'text-rose-200', 2);
      } else if (sd.sellSignal) {
        pushSub(label, slot.kdStSellColor || '#10b981', `▼建議賣${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, 'text-terminal-down font-semibold', 'EMA趨勢空＋Supertrend翻空＋KD死亡交叉黑K，宜減碼出清或偏空避險', 'text-emerald-200', -2);
      } else if (sd.stateTag === 1) {
        pushSub(label, slot.kdStState1Color || '#ef4444', `買進(1)${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, 'text-terminal-up font-semibold', isKdAvgBull ? '多方趨勢延續＋KD均>48上揚且K-D正動能，順勢偏多續抱或拉回布局' : '多方趨勢延續且KD偏強，順勢偏多續抱或拉回布局', 'text-rose-200', 2);
      } else if (sd.stateTag === 2) {
        const dir2 = isKdAvgBull ? 2 : (isKdAvgBear ? 0 : 1);
        pushSub(label, slot.kdStState2Color || '#fb923c', `多回檔(2)${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, isKdAvgBull ? 'text-rose-300 font-semibold' : 'text-orange-300 font-semibold', isKdAvgBull ? '多頭回檔中KD均>48翻揚且K-D翻正，留意回檔結束轉強買點' : (isKdAvgBear ? '多頭回檔中KD均下彎且K-D為負，先觀望待止穩再接' : '多頭架構中短線回檔整理，觀察守穩EMA與ST再伺機低接'), isKdAvgBull ? 'text-rose-200' : 'text-orange-200', dir2);
      } else if (sd.stateTag === 3) {
        const dir3 = isKdAvgBull ? 2 : (isKdAvgBear ? 0 : 1);
        pushSub(label, slot.kdStState3Color || '#facc15', `反彈(3)${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, isKdAvgBull ? 'text-rose-300 font-semibold' : 'text-yellow-300 font-semibold', isKdAvgBull ? '盤整區KD均>48同步上揚且K-D正動能，短線轉強可偏多操作' : '盤整區KD同步上揚展開反彈，短線操作留意壓力', isKdAvgBull ? 'text-rose-200' : 'text-yellow-200', dir3);
      } else if (sd.stateTag === 4) {
        const dir4 = isKdAvgBull ? 1 : (isKdAvgBear ? -1 : 0);
        const cls4 = isKdAvgBull ? 'text-rose-300 font-semibold' : (isKdAvgBear ? 'text-emerald-300' : 'text-slate-300');
        const adv4 = isKdAvgBull ? '橫盤中KD均>48翻揚且K-D為正，短線動能偏多可觀察突破' : (isKdAvgBear ? '橫盤中KD均<50下彎且K-D為負，短線偏弱保守觀望' : '橫盤震盪整理回檔，建議觀望待明確突破方向');
        pushSub(label, isKdAvgBull ? (slot.kdStKdDiffPosColor || '#ef4444') : (isKdAvgBear ? (slot.kdStKdDiffNegColor || '#10b981') : (slot.kdStState4Color || '#94a3b8')), `回檔(4)${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, cls4, adv4, isKdAvgBull ? 'text-rose-200' : (isKdAvgBear ? 'text-emerald-200' : 'text-slate-300'), dir4);
      } else if (sd.stateTag === 5) {
        const dir5 = isKdAvgBull ? 0 : (isKdAvgBear ? -2 : -1);
        pushSub(label, slot.kdStState5Color || '#38bdf8', `跌深反彈(5)${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, 'text-sky-300 font-semibold', isKdAvgBull ? '空頭跌深反彈且KD均>48轉強、K-D正動能，反彈力道增強但仍留意EMA壓力' : '空頭趨勢中的跌深反彈，未站回EMA前宜逢高調節勿追高', 'text-sky-200', dir5);
      } else {
        pushSub(label, slot.kdStState6Color || '#10b981', `空(6)${momBadge} · ${trendTxt} · ${kdTxt}${distTxt}`, 'text-terminal-down font-semibold', '空頭趨勢且KD偏弱，嚴控風險保守空手觀望', 'text-emerald-200', -2);
      }
    }
  });

  if (!rows.length) return emptyStats;

  let summaryBadge = '震盪觀望';
  let summaryCls = 'bg-amber-500/15 text-amber-300 border-amber-400/40';
  if (bullScore >= bearScore + 2) {
    summaryBadge = '副圖共振偏多';
    summaryCls = 'bg-rose-500/20 text-rose-300 border-rose-400/50';
  } else if (bearScore >= bullScore + 2) {
    summaryBadge = '副圖共振偏空';
    summaryCls = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50';
  } else if (bullScore > bearScore) {
    summaryBadge = '略偏多操作';
    summaryCls = 'bg-rose-500/15 text-rose-200 border-rose-400/35';
  } else if (bearScore > bullScore) {
    summaryBadge = '略偏空保守';
    summaryCls = 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35';
  }

  return {
    bullCnt,
    bearCnt,
    neutralCnt,
    totalCnt: rows.length,
    html: `
    <div id="ttSubchartsSection" class="border-t border-slate-800 pt-1.5 mt-1.5 space-y-1 text-[10px] leading-snug font-sans">
      <div class="flex items-center justify-between gap-2 pb-0.5">
        <span class="text-sky-300 font-semibold">副圖指標狀態與建議</span>
        <span class="px-1.5 py-0.2 rounded border text-[9px] font-semibold ${summaryCls}">${summaryBadge}</span>
      </div>
      ${rows.map(r => `
        <div class="space-y-0.5">
          <div class="flex items-start justify-between gap-2">
            <span class="inline-flex items-center gap-1 text-slate-300 shrink-0"><i class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${r.dotColor}"></i>${r.name}</span>
            <span class="${r.statusCls} text-right break-words">${r.statusText}</span>
          </div>
          <div class="${r.adviceCls} text-[9.5px] pl-2.5 leading-tight">建議：${r.adviceText}</div>
        </div>
      `).join('')}
    </div>
  `,
  };
}

function buildSubchartsStatusAndAdviceHtml(item, prevItem, dec) {
  return buildSubchartsStatusData(item, prevItem, dec).html;
}

function toggleCrosshairTooltipCollapse(forceVal = null) {
  const next = typeof forceVal === 'boolean' ? forceVal : !Boolean(state.crosshairTooltipCollapsed);
  state.crosshairTooltipCollapsed = next;
  try { localStorage.setItem('crosshair_tooltip_collapsed_v1', next ? '1' : '0'); } catch (_e) {}
  applyCrosshairTooltipCollapseUI();
}

function applyCrosshairTooltipCollapseUI() {
  const tooltip = document.getElementById('crosshairTooltip');
  const body = document.getElementById('ttBody');
  const btn = document.getElementById('ttCollapseBtn');
  const collapsed = Boolean(state.crosshairTooltipCollapsed);
  if (body) body.classList.toggle('hidden', collapsed);
  if (btn) btn.textContent = collapsed ? '▸展開' : '▾收合';
  if (tooltip && tooltip.classList.contains('tt-docked-mobile')) {
    tooltip.style.maxHeight = collapsed ? '' : '240px';
  }
}

function closeCrosshairTooltipAndUnlock() {
  state.crosshairLocked = false;
  state.crosshairAnchor = null;
  state.hoverIndex = null;
  const tooltip = document.getElementById('crosshairTooltip');
  if (tooltip) tooltip.classList.add('hidden');
  if (typeof syncSplitChildTooltipToParent === 'function') syncSplitChildTooltipToParent({ visible: false });
  if (typeof updateCrosshairLockBtnUI === 'function') updateCrosshairLockBtnUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function applyCrosshairTooltipPosition(tooltip, relX, plotW, padRight) {
  if (!tooltip) return;
  if (!tooltip._origParent && tooltip.parentElement && tooltip.parentElement !== document.body && tooltip.parentElement.id !== 'leftChartSection') {
    tooltip._origParent = tooltip.parentElement;
  }
  if (state.crosshairTooltipCollapsed === undefined) {
    try {
      const savedCol = localStorage.getItem('crosshair_tooltip_collapsed_v1');
      state.crosshairTooltipCollapsed = savedCol === '1';
    } catch (_e) {
      state.crosshairTooltipCollapsed = false;
    }
  }
  applyCrosshairTooltipCollapseUI();

  // 平板直向／手機觸控螢幕 (< 1024px)：自動停靠於主圖正下方（捲動控制列上方），完全不遮擋主圖與副圖 K 線！
  // 分割子視窗（iframe 寬度通常 < 1024px）必須維持懸浮覆蓋，禁止靜態停靠導致畫布高度劇烈跳動與十字線失效
  const isSplitChild = (typeof isSplitChildWindow === 'function' && isSplitChildWindow()) || document.documentElement.classList.contains('split-child-mode');
  const isCompactDock = !isSplitChild && window.innerWidth < 1024;
  const leftSec = document.getElementById('leftChartSection');
  const scrollBar = document.getElementById('scrollControlBar');
  if (isCompactDock && leftSec && scrollBar) {
    if (tooltip.parentElement !== leftSec) {
      leftSec.insertBefore(tooltip, scrollBar);
    }
    tooltip.classList.add('tt-docked-mobile');
    tooltip.style.position = 'static';
    tooltip.style.left = '';
    tooltip.style.right = '';
    tooltip.style.top = '';
    tooltip.style.zIndex = '';
    tooltip.style.maxWidth = '100%';
    tooltip.style.maxHeight = state.crosshairTooltipCollapsed ? '' : '240px';
    return;
  }

  tooltip.classList.remove('tt-docked-mobile');
  if (state.crosshairTooltipPos === undefined) {
    try {
      const saved = JSON.parse(localStorage.getItem('crosshair_tooltip_pos_v1') || 'null');
      state.crosshairTooltipPos = (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) ? saved : null;
    } catch (_e) {
      state.crosshairTooltipPos = null;
    }
  }
  const pos = state.crosshairTooltipPos;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    if (tooltip.parentElement !== document.body) {
      document.body.appendChild(tooltip);
    }
    tooltip.style.position = 'fixed';
    tooltip.style.zIndex = '9980';
    tooltip.style.maxHeight = 'calc(100vh - 16px)';
    tooltip.style.maxWidth = '';
    const maxX = Math.max(4, window.innerWidth - Math.max(tooltip.offsetWidth, 120) - 4);
    const maxY = Math.max(4, window.innerHeight - Math.min(tooltip.offsetHeight || 80, 120) - 4);
    const clampedX = Math.max(4, Math.min(pos.x, maxX));
    const clampedY = Math.max(4, Math.min(pos.y, maxY));
    tooltip.style.right = 'auto';
    tooltip.style.left = `${Math.round(clampedX)}px`;
    tooltip.style.top = `${Math.round(clampedY)}px`;
    return;
  }
  if (tooltip._origParent && tooltip.parentElement !== tooltip._origParent) {
    tooltip._origParent.appendChild(tooltip);
  }
  tooltip.style.position = '';
  tooltip.style.zIndex = '';
  tooltip.style.maxHeight = '';
  tooltip.style.maxWidth = '';
  tooltip.style.top = '';
  if (relX < plotW * 0.45) {
    tooltip.style.left = 'auto';
    tooltip.style.right = `${padRight + 12}px`;
  } else {
    tooltip.style.right = 'auto';
    tooltip.style.left = '16px';
  }
}

function initCrosshairTooltipDrag() {
  const tooltip = document.getElementById('crosshairTooltip');
  const handle = document.getElementById('ttHeader') || document.getElementById('ttDate');
  if (!tooltip || !handle || tooltip.dataset.dragBound === '1') return;
  if (!tooltip._origParent && tooltip.parentElement && tooltip.parentElement !== document.body && tooltip.parentElement.id !== 'leftChartSection') {
    tooltip._origParent = tooltip.parentElement;
  }
  tooltip.dataset.dragBound = '1';
  handle.classList.add('cursor-move', 'select-none', 'touch-none');
  handle.title = '按住拖曳全視窗自由移動說明卡片位置（雙擊還原自動位置）';

  let dragState = null;

  const onPointerDown = (e) => {
    const isSplitChild = (typeof isSplitChildWindow === 'function' && isSplitChildWindow()) || document.documentElement.classList.contains('split-child-mode');
    if (!isSplitChild && window.innerWidth < 1024) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target && e.target.closest('button, a, input, select, textarea')) return;
    const onHeader = Boolean(e.target && e.target.closest('#ttHeader, #ttDate'));
    // 觸控裝置由標題列拖曳（保留卡片內文垂直捲動）；滑鼠可由卡片任意非按鈕處拖曳
    if (e.pointerType !== 'mouse' && !onHeader) return;
    const tRect = tooltip.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: tRect.left,
      startTop: tRect.top,
      moved: false,
      captureEl: onHeader ? handle : tooltip,
    };
    e.stopPropagation();
    try { dragState.captureEl.setPointerCapture(e.pointerId); } catch (_e) {}
  };

  const onPointerMove = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < 3) return;
    dragState.moved = true;
    e.preventDefault();
    e.stopPropagation();
    if (tooltip.parentElement !== document.body) {
      document.body.appendChild(tooltip);
      try { dragState.captureEl.setPointerCapture(e.pointerId); } catch (_e) {}
    }
    tooltip.style.position = 'fixed';
    tooltip.style.zIndex = '9980';
    tooltip.style.maxHeight = 'calc(100vh - 16px)';
    const maxX = Math.max(4, window.innerWidth - Math.max(tooltip.offsetWidth, 120) - 4);
    const maxY = Math.max(4, window.innerHeight - Math.min(tooltip.offsetHeight || 80, 120) - 4);
    const nextX = Math.max(4, Math.min(dragState.startLeft + dx, maxX));
    const nextY = Math.max(4, Math.min(dragState.startTop + dy, maxY));
    tooltip.style.right = 'auto';
    tooltip.style.left = `${Math.round(nextX)}px`;
    tooltip.style.top = `${Math.round(nextY)}px`;
    state.crosshairTooltipPos = { x: Math.round(nextX), y: Math.round(nextY) };
  };

  const finishDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    try { dragState.captureEl.releasePointerCapture(e.pointerId); } catch (_e) {}
    dragState = null;
    if (wasMoved && state.crosshairTooltipPos) {
      e.stopPropagation();
      try { localStorage.setItem('crosshair_tooltip_pos_v1', JSON.stringify(state.crosshairTooltipPos)); } catch (_e) {}
    }
  };

  tooltip.addEventListener('pointerdown', onPointerDown);
  tooltip.addEventListener('pointermove', onPointerMove);
  tooltip.addEventListener('pointerup', finishDrag);
  tooltip.addEventListener('pointercancel', finishDrag);
  handle.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    state.crosshairTooltipPos = null;
    try { localStorage.removeItem('crosshair_tooltip_pos_v1'); } catch (_e) {}
    if (tooltip._origParent && tooltip.parentElement !== tooltip._origParent) {
      tooltip._origParent.appendChild(tooltip);
    }
    tooltip.style.position = '';
    tooltip.style.zIndex = '';
    tooltip.style.maxHeight = '';
    tooltip.style.top = '';
    if (typeof refreshCrosshairTooltipNow === 'function') refreshCrosshairTooltipNow();
  });
}

function updateCrosshairTooltipUI(item, relX, plotW, padRight, fullIdx = -1) {
  const tooltip = document.getElementById('crosshairTooltip');
  if (!tooltip || !item) return;
  const isChildPortal = typeof isSplitChildWindow === 'function' && isSplitChildWindow();
  if (!isChildPortal) {
    initCrosshairTooltipDrag();
    tooltip.classList.remove('hidden');
    tooltip.classList.toggle('pointer-events-none', !state.crosshairLocked);
    tooltip.classList.toggle('pointer-events-auto', Boolean(state.crosshairLocked));
    applyCrosshairTooltipPosition(tooltip, relX, plotW, padRight);
  } else {
    tooltip.classList.add('hidden');
  }

  const ttCodeU = String(state.currentStockId || '').toUpperCase();
  const ttSec = String(state.stockMeta?.sector || '');
  const ttIsIdx = ['TAIEX', 'TPEX', '^TWII'].includes(ttCodeU) || ttSec.includes('指數');
  const ttIsFut = !ttIsIdx && (ttCodeU.includes('*') || ttCodeU.startsWith('FITX') || ttSec.includes('期貨'));
  const ttIsGlobal = !ttIsIdx && !ttIsFut && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || ttSec.includes('國際') || ttCodeU.startsWith('^') || ttCodeU.includes('=') || ttCodeU.includes('-USD'));
  const ttUnit = ttIsFut ? ' 口' : (ttIsGlobal ? '' : ' 張');
  const lockBadge = state.crosshairLocked
    ? (state.crosshairAnchor?.pinLatest ? ' 📌追蹤最新K' : ' 📌已固定')
    : '';

  if (state.chartMode === 'kline') {
    const tf = state.klineTimeframe || '1D';
    const tfTag = tf === '1D' ? '日K' : (tf === '1W' ? '週K' : (tf === '1M' ? '月K' : `${state.tfConfigs[tf]?.minutes || tf.replace('m', '')}分K`));
    const prevBase = item.prevClose || item.open || item.close || 1;
    const chg = item.close - prevBase;
    const chgPct = prevBase ? (chg / prevBase) * 100 : 0;
    const cls = chg >= 0 ? 'text-terminal-up' : 'text-terminal-down';
    const dec = ttIsGlobal ? getPriceDecimals(state.currentStockId, item.close) : 2;

    let resolvedIdx = Number.isInteger(fullIdx) && fullIdx >= 0 ? fullIdx : state.klineData.indexOf(item);
    if (resolvedIdx < 0 && item.date) resolvedIdx = state.klineData.findIndex(d => d.date === item.date);

    const nextTtDate = `${item.date} (${tfTag})${lockBadge}`;
    if (!state._applyingSplitSyncCrosshair && typeof broadcastSplitSyncCrosshair === 'function') {
      broadcastSplitSyncCrosshair(item.date);
    }

    // 同根 K 棒滑鼠僅上下微移時直接命中快取，跳過重算所有旗艦/副圖/評分 HTML，消除多視窗同步卡頓
    const subSig = (state.subSlots || []).map(s => (s && s.enabled) ? s.type : '').join(',');
    const ttComputeKey = `${state.currentStockId}|${tf}|${resolvedIdx}|${item.date}|${item.close}|${item.high}|${item.low}|${item.volume}|${state.crosshairLocked ? 1 : 0}|${state.tradeSignalBadgeCfg?.strategyMode || ''}|${subSig}`;
    const ttDateEl = document.getElementById('ttDate');
    const ttBodyEl = document.getElementById('ttBody');
    if (ttDateEl && ttDateEl.textContent !== nextTtDate) ttDateEl.textContent = nextTtDate;
    if (state._lastTooltipComputeKey === ttComputeKey && ttBodyEl && ttBodyEl.childElementCount > 0) {
      if (isChildPortal && typeof syncSplitChildTooltipToParent === 'function') {
        tooltip.classList.add('hidden');
        syncSplitChildTooltipToParent({
          visible: true,
          dateText: nextTtDate,
          bodyHtml: state._lastTooltipBodyHtml || ttBodyEl.innerHTML,
          locked: Boolean(state.crosshairLocked),
          collapsed: Boolean(state.crosshairTooltipCollapsed),
          relX, plotW, padRight,
        });
      }
      return;
    }
    state._lastTooltipComputeKey = ttComputeKey;

    const prevItem = resolvedIdx > 0 ? state.klineData[resolvedIdx - 1] : null;
    const prevPrevItem = resolvedIdx > 1 ? state.klineData[resolvedIdx - 2] : null;

    const flData = buildFlagshipStatusData(item, prevItem, dec);
    const subData = buildSubchartsStatusData(item, prevItem, dec);
    let prevScore = null;
    if (prevItem) {
      const cfg = normalizeTradeScoreCfg(state.tradeScoreCfg);
      const prevFlData = buildFlagshipStatusData(prevItem, prevPrevItem, dec);
      const prevSubData = buildSubchartsStatusData(prevItem, prevPrevItem, dec);
      prevScore = computeTradeScoreDetail(prevFlData, prevSubData, cfg).totalScore;
    }

    const stratDec = resolvedIdx >= 0 ? computeTradeSignalDecisionAt(resolvedIdx) : null;
    const stratHtml = buildStrategyModeTooltipHtml(stratDec);
    const nextTtBody = `
      ${buildTradeScoreHtml(flData, subData, prevScore, item, prevItem)}
      ${stratHtml}
      ${buildPriceAndMaSummaryHtml(item, prevItem, dec, ttIsGlobal, ttIsFut, prevPrevItem)}
      ${flData.html}
      ${subData.html}
    `;
    if (ttBodyEl && state._lastTooltipBodyHtml !== nextTtBody) {
      state._lastTooltipBodyHtml = nextTtBody;
      ttBodyEl.innerHTML = nextTtBody;
    }
    if (isChildPortal && typeof syncSplitChildTooltipToParent === 'function') {
      tooltip.classList.add('hidden');
      syncSplitChildTooltipToParent({
        visible: true,
        dateText: nextTtDate,
        bodyHtml: nextTtBody,
        locked: Boolean(state.crosshairLocked),
        collapsed: Boolean(state.crosshairTooltipCollapsed),
        relX, plotW, padRight,
      });
    }
  } else {
    const prevBase = item.prevClose || item.price || 1;
    const chg = item.price - prevBase;
    const chgPct = prevBase ? (chg / prevBase) * 100 : 0;
    const cls = chg >= 0 ? 'text-terminal-up' : 'text-terminal-down';
    const dec = ttIsGlobal ? getPriceDecimals(state.currentStockId, item.price) : 2;
    const iIdx = Number.isInteger(fullIdx) && fullIdx >= 0 ? fullIdx : state.intradayData.indexOf(item);
    const prevIntraday = iIdx > 0 ? state.intradayData[iIdx - 1] : null;
    const avgDiffPct = item.avgPrice > 0 ? ((item.price - item.avgPrice) / item.avgPrice) * 100 : null;
    const avgStateText = avgDiffPct === null
      ? '-'
      : `${avgDiffPct >= 0 ? '站上均價線' : '跌破均價線'} (${avgDiffPct >= 0 ? '+' : ''}${avgDiffPct.toFixed(2)}%${fmtSignTri(avgDiffPct)})`;
    const avgStateCls = avgDiffPct === null ? 'text-slate-400' : (avgDiffPct >= 0 ? 'text-terminal-up' : 'text-terminal-down');
    const intraDateTxt = `盤中 ${item.time}${lockBadge}`;
    const intraBodyHtml = `
      <div class="flex justify-between gap-4"><span class="text-slate-400">成交價</span><span class="${cls} font-bold">${fmtNum(item.price, dec)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)${fmtSignTri(chg)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">均價線</span><span class="text-amber-400">${fmtNum(item.avgPrice, dec)}${fmtDeltaTri(item.avgPrice, prevIntraday?.avgPrice)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">分時量</span><span class="text-slate-200">${fmtNum(item.volume)}${ttUnit}${fmtDeltaTri(item.volume, prevIntraday?.volume)}</span></div>
      <div class="border-t border-slate-800 pt-1 mt-1 flex justify-between gap-2 text-[10px] font-sans">
        <span class="text-slate-400">均價狀況</span>
        <span class="${avgStateCls} font-semibold">${avgStateText}</span>
      </div>
    `;
    document.getElementById('ttDate').textContent = intraDateTxt;
    document.getElementById('ttBody').innerHTML = intraBodyHtml;
    if (isChildPortal && typeof syncSplitChildTooltipToParent === 'function') {
      syncSplitChildTooltipToParent({
        visible: true,
        dateText: intraDateTxt,
        bodyHtml: intraBodyHtml,
        locked: Boolean(state.crosshairLocked),
        collapsed: Boolean(state.crosshairTooltipCollapsed),
        relX, plotW, padRight,
      });
    }
  }
}

function bindEvents() {
  // 全市場搜尋篩選
  const searchInput = document.getElementById('marketSearchInput');
  const searchBox = document.getElementById('marketSearchResults');
  const renderSearchMatches = (qRaw) => {
    const q = qRaw.trim().toUpperCase();
    if (!q || !state.marketDirectory.length) {
      searchBox.classList.add('hidden');
      searchBox.innerHTML = '';
      return;
    }
    const matches = state.marketDirectory
      .filter(s => s.code.toUpperCase().includes(q) || s.name.toUpperCase().includes(q))
      .slice(0, 12);
    if (!matches.length) {
      searchBox.innerHTML = '<div class="px-3 py-2 text-xs text-terminal-muted">找不到相符的上市櫃或 ETF 代號</div>';
      searchBox.classList.remove('hidden');
      return;
    }
    searchBox.innerHTML = matches.map(s => {
      const safeName = (s.name || s.code).replace(/'/g, "\\'");
      return `
      <button type="button" onclick="selectMarketStock('${s.code}', '${s.market}', '${safeName}')" oncontextmenu="openStockContextMenu(event, '${s.code}', '${s.market}', '${safeName}');" title="左鍵切換 / 右鍵開啟關注選單" class="w-full px-3 py-2 text-left hover:bg-slate-800/80 flex items-center justify-between text-xs transition-colors">
        <span><b class="font-mono text-white">${s.code}</b> <span class="text-slate-300 ml-1">${s.name}</span></span>
        <span class="flex items-center gap-1.5">
          <span class="text-[9px] text-amber-400/70">右鍵★</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded ${s.market === 'otc' ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'}">${s.market === 'otc' ? '上櫃' : '上市'}</span>
        </span>
      </button>`;
    }).join('');
    searchBox.classList.remove('hidden');
  };
  searchInput.addEventListener('input', (e) => renderSearchMatches(e.target.value));
  searchInput.addEventListener('focus', (e) => { if (e.target.value.trim()) renderSearchMatches(e.target.value); });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const q = e.target.value.trim().toUpperCase();
      const first = state.marketDirectory.find(s => s.code.toUpperCase() === q) ||
        state.marketDirectory.find(s => s.code.toUpperCase().includes(q) || s.name.toUpperCase().includes(q));
      if (first) selectMarketStock(first.code, first.market, first.name);
    }
  });
  document.addEventListener('click', (e) => {
    if (!searchInput.contains(e.target) && !searchBox.contains(e.target)) {
      searchBox.classList.add('hidden');
    }
    const watchWrap = document.getElementById('watchlistCardWrap');
    if (watchWrap && !watchWrap.contains(e.target)) {
      toggleWatchlistPanel(false);
    }
    const ctxMenu = document.getElementById('stockContextMenu');
    if (ctxMenu && !ctxMenu.contains(e.target)) {
      closeStockContextMenu();
    }
    const resetWrap = document.getElementById('resetPresetWrap');
    if (resetWrap && !resetWrap.contains(e.target)) {
      toggleResetPresetMenu(false);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.mainChartFullscreen && typeof toggleMainChartFullscreen === 'function') {
        toggleMainChartFullscreen(false);
        return;
      }
      if (state.layoutEditMode && typeof toggleLayoutEditMode === 'function') {
        toggleLayoutEditMode(false);
      }
      closeStockContextMenu();
      closeScreenerCondModal();
      if (state.drawPendingPoint || state.drawPendingChannel || state.drawDragState) {
        state.drawPendingPoint = null;
        state.drawPendingChannel = null;
        state.drawPreviewPoint = null;
        state.drawDragState = null;
        renderMainFinancialChart();
      } else if (state.selectedDrawingId) {
        state.selectedDrawingId = null;
        renderMainFinancialChart();
      } else if (state.drawTool !== 'pointer') {
        setDrawTool('pointer');
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedDrawingId && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      const k = getDrawingKey();
      const list = state.chartDrawings[k] || [];
      state.chartDrawings[k] = list.filter(d => d.id !== state.selectedDrawingId);
      state.selectedDrawingId = null;
      localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
      renderMainFinancialChart();
    } else if ((e.ctrlKey || e.metaKey) && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      const lk = e.key.toLowerCase();
      if (lk === 'd' && state.selectedDrawingId) {
        e.preventDefault();
        duplicateSelectedDrawing();
      } else if (lk === 'c' && state.selectedDrawingId) {
        const list = state.chartDrawings[getDrawingKey()] || [];
        const sel = list.find(d => d.id === state.selectedDrawingId);
        if (sel) state.copiedDrawingItem = { ...sel };
      } else if (lk === 'v' && state.copiedDrawingItem) {
        e.preventDefault();
        duplicateSelectedDrawing(state.copiedDrawingItem);
      }
    } else if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
      && !e.ctrlKey && !e.metaKey && !e.altKey
      && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)
      && !document.activeElement?.isContentEditable
      && state.crosshairEnabled
    ) {
      const btCal = document.getElementById('backtestCalendarModal');
      const condModal = document.getElementById('screenerCondModal');
      if ((btCal && !btCal.classList.contains('hidden')) || (condModal && !condModal.classList.contains('hidden'))) return;
      const sc = state.lastMainScale;
      if (!sc || !sc.dataLen) return;
      e.preventDefault();

      const isKline = state.chartMode === 'kline';
      const totalLen = isKline ? (state.klineData?.length || 0) : (state.intradayData?.length || 0);
      if (!totalLen) return;

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const step = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1);
        if (isKline) {
          const curStart = sc.startIdx ?? Math.max(0, state.viewEndIndex - state.visibleCount);
          const curRel = (state.hoverIndex !== null && state.hoverIndex < sc.dataLen) ? state.hoverIndex : (sc.dataLen - 1);
          const curFull = curStart + curRel;
          const nextFull = Math.max(0, Math.min(totalLen - 1, curFull + step));
          let nextEnd = state.viewEndIndex;
          const minEnd = Math.min(totalLen, state.visibleCount);
          let nextStart = Math.max(0, nextEnd - state.visibleCount);
          if (nextFull < nextStart) {
            nextEnd = Math.max(minEnd, nextFull + state.visibleCount);
          } else if (nextFull >= nextEnd) {
            nextEnd = Math.min(totalLen, nextFull + 1);
          }
          if (nextEnd !== state.viewEndIndex) {
            state.viewEndIndex = nextEnd;
            localStorage.setItem('last_view_end_offset_v1', String(Math.max(0, totalLen - nextEnd)));
            const sliderEl = document.getElementById('timeSlider');
            if (sliderEl && totalLen > minEnd) {
              sliderEl.value = Math.round(((nextEnd - minEnd) / (totalLen - minEnd)) * 100);
            }
          }
          nextStart = Math.max(0, state.viewEndIndex - state.visibleCount);
          const nextRel = Math.max(0, nextFull - nextStart);
          state.hoverIndex = nextRel;
          const item = state.klineData[nextFull];
          if (item) {
            state.crosshairAnchor = { mode: 'kline', date: item.date, fullIdx: nextFull, pinLatest: nextFull === totalLen - 1 };
            const relX = (nextRel + 0.5) * (sc.stepX || (sc.plotW / Math.max(1, sc.dataLen)));
            updateCrosshairTooltipUI(item, relX, sc.plotW, sc.padRight, nextFull);
          }
        } else {
          const curIdx = (state.hoverIndex !== null && state.hoverIndex < totalLen) ? state.hoverIndex : (totalLen - 1);
          const nextIdx = Math.max(0, Math.min(totalLen - 1, curIdx + step));
          state.hoverIndex = nextIdx;
          const item = state.intradayData[nextIdx];
          if (item) {
            state.crosshairAnchor = { mode: 'intraday', time: item.time, idx: nextIdx, pinLatest: nextIdx === totalLen - 1 };
            const relX = (nextIdx + 0.5) * (sc.stepX || (sc.plotW / Math.max(1, totalLen)));
            updateCrosshairTooltipUI(item, relX, sc.plotW, sc.padRight, -1);
          }
        }
        renderMainFinancialChart();
      } else {
        // ArrowUp / ArrowDown：垂直移動十字水平線，即時於右側數值軸顯示股價或各副圖指標數值
        const curStart = isKline ? (sc.startIdx ?? Math.max(0, state.viewEndIndex - state.visibleCount)) : 0;
        if (state.hoverIndex === null || state.hoverIndex >= sc.dataLen) {
          state.hoverIndex = sc.dataLen - 1;
        }
        const activeFull = curStart + state.hoverIndex;
        const item = isKline ? state.klineData[activeFull] : state.intradayData[state.hoverIndex];
        let baseY = state.hoverY;
        if (!Number.isFinite(baseY)) {
          const refP = isKline ? item?.close : item?.price;
          if (Number.isFinite(refP) && sc.maxP > sc.minP) {
            baseY = sc.mainTop + sc.mainH - ((refP - sc.minP) / (sc.maxP - sc.minP)) * sc.mainH;
          } else {
            baseY = sc.mainTop + sc.mainH * 0.5;
          }
        }
        const minY = sc.mainTop;
        const maxY = Math.max(sc.mainTop + sc.mainH, sc.usableH || (sc.mainTop + sc.mainH));
        const dy = (e.key === 'ArrowUp' ? -1 : 1) * (e.shiftKey ? 24 : 8);
        state.hoverY = Math.max(minY, Math.min(maxY, Math.round(baseY + dy)));
        if (item) {
          if (isKline) {
            state.crosshairAnchor = { mode: 'kline', date: item.date, fullIdx: activeFull, pinLatest: activeFull === totalLen - 1 };
          } else {
            state.crosshairAnchor = { mode: 'intraday', time: item.time, idx: state.hoverIndex, pinLatest: state.hoverIndex === totalLen - 1 };
          }
          const relX = (state.hoverIndex + 0.5) * (sc.stepX || (sc.plotW / Math.max(1, sc.dataLen)));
          updateCrosshairTooltipUI(item, relX, sc.plotW, sc.padRight, isKline ? activeFull : -1);
        }
        renderMainFinancialChart();
      }
    }
  });

  // 右鍵開啟「加入我的關注 / 取消我的關注」下拉選單
  ['stockSelector', 'stockSectorBadge', 'stockEnName'].forEach(elId => {
    const el = document.getElementById(elId);
    if (!el) return;
    el.addEventListener('contextmenu', (e) => {
      openStockContextMenu(e, state.currentStockId, '', state.stockMeta?.name || '');
    });
  });

  // 個股切換（同步更新查詢暫存排序；若作用中為分割新視窗則直接切換該新視窗）
  document.getElementById('stockSelector').addEventListener('change', async (e) => {
    const pickedCode = e.target.value;
    if (typeof routeStockSelectionToActiveSplitPane === 'function' && routeStockSelectionToActiveSplitPane(pickedCode)) {
      e.target.value = state.currentStockId;
      return;
    }
    state.currentStockId = pickedCode;
    pushQueryHistory(state.currentStockId);
    await loadStockData(state.currentStockId);
    document.getElementById('timeSlider').value = 100;
    updateHeaderAndSidePanels();
    renderAllCharts();
    if (typeof broadcastSplitSyncStock === 'function') broadcastSplitSyncStock(state.currentStockId, '', state.stockMeta?.name || '');
  });

  // 時間軸滑桿
  document.getElementById('timeSlider').addEventListener('input', (e) => {
    if (state.chartMode !== 'kline') return;
    const pct = Number(e.target.value) / 100;
    const minEnd = state.visibleCount;
    const maxEnd = state.klineData.length;
    state.viewEndIndex = Math.round(minEnd + pct * (maxEnd - minEnd));
    localStorage.setItem('last_view_end_offset_v1', String(Math.max(0, maxEnd - state.viewEndIndex)));
    renderMainFinancialChart();
  });

  // 主圖滑鼠與觸控十字準線
  const mainCanvas = document.getElementById('financialCanvas');
  const tooltip = document.getElementById('crosshairTooltip');

  const handlePointerMove = (clientX, forceUpdate = false, clientY = null) => {
    if (!state.crosshairEnabled) return;
    if (state.crosshairLocked && !forceUpdate) return;
    const rect = mainCanvas.getBoundingClientRect();
    const sc = state.lastMainScale && state.lastMainScale.mode === state.chartMode ? state.lastMainScale : null;
    const padLeft = sc ? sc.padLeft : 12;
    const padRight = sc
      ? sc.padRight
      : Math.round((rect.width < 640 ? 54 : 68) * Math.max(1, getCardFontScale('leftChartSection')));
    const plotW = sc ? sc.plotW : (rect.width - padLeft - padRight);
    const relX = clientX - rect.left - padLeft;

    if (relX < 0 || relX > plotW || plotW <= 0) {
      state.hoverIndex = null;
      state.hoverY = null;
      tooltip.classList.add('hidden');
      if (typeof syncSplitChildTooltipToParent === 'function') syncSplitChildTooltipToParent({ visible: false });
      renderMainFinancialChart();
      return;
    }

    if (!state.crosshairLocked && clientY !== null && Number.isFinite(clientY)) {
      state.hoverY = clientY - rect.top;
    } else if (state.crosshairLocked) {
      state.hoverY = null;
    }

    const startIdx = state.chartMode === 'kline'
      ? (sc ? sc.startIdx : Math.max(0, state.viewEndIndex - state.visibleCount))
      : 0;
    const dataLen = sc
      ? sc.dataLen
      : (state.chartMode === 'kline'
        ? Math.max(0, Math.min(state.klineData.length, state.viewEndIndex) - startIdx)
        : state.intradayData.length);
    if (!dataLen) return;

    const stepX = sc ? sc.stepX : (plotW / dataLen);
    const idx = Math.min(dataLen - 1, Math.max(0, Math.floor(relX / stepX)));
    state.hoverIndex = idx;

    let item;
    if (state.chartMode === 'kline') {
      item = state.klineData[startIdx + idx];
    } else {
      item = state.intradayData[idx];
    }

    if (item) {
      let fullIdxPass = -1;
      if (state.chartMode === 'kline') {
        const fullIdx = startIdx + idx;
        fullIdxPass = fullIdx;
        const pinLatest = fullIdx === state.klineData.length - 1;
        state.crosshairAnchor = { mode: 'kline', date: item.date, fullIdx, pinLatest };
      } else {
        const pinLatest = idx === state.intradayData.length - 1;
        state.crosshairAnchor = { mode: 'intraday', time: item.time, idx, pinLatest };
      }
      updateCrosshairTooltipUI(item, relX, plotW, padRight, fullIdxPass);
    }
    if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
    else renderMainFinancialChart();
  };

  let klinePanState = null;
  let flagshipTagDragState = null;
  const hitTestFlagshipTag = (clientX, clientY) => {
    const list = state.flagshipLevelTagRects || [];
    if (!list.length) return null;
    const rect = mainCanvas.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (relX >= r.x - 2 && relX <= r.x + r.w + 2 && relY >= r.y - 2 && relY <= r.y + r.h + 2) {
        return { rect: r, relX, relY };
      }
    }
    return null;
  };
  let pendingCanvasHold = null;
  const LONG_PRESS_UNLOCK_MS = 1000;
  const clearCanvasLongPressHold = (hideHud = true) => {
    if (!pendingCanvasHold) return;
    if (pendingCanvasHold.timer) clearTimeout(pendingCanvasHold.timer);
    if (pendingCanvasHold.tickTimer) clearInterval(pendingCanvasHold.tickTimer);
    pendingCanvasHold = null;
    state.longPressHud = null;
    if (hideHud && typeof hideResizeHud === 'function') hideResizeHud(0);
    renderMainFinancialChart();
  };
  const startCanvasLongPressHold = ({ startX, startY, canvasX, canvasY, label, onArmed }) => {
    clearCanvasLongPressHold(false);
    const startTs = Date.now();
    const holdObj = {
      startX,
      startY,
      canvasX,
      canvasY,
      label,
      armed: false,
      timer: null,
      tickTimer: null,
    };
    pendingCanvasHold = holdObj;
    const updateProgress = () => {
      if (pendingCanvasHold !== holdObj) return;
      const elapsed = Date.now() - startTs;
      const prog = Math.max(0, Math.min(1, elapsed / LONG_PRESS_UNLOCK_MS));
      const remainSec = Math.max(0, (LONG_PRESS_UNLOCK_MS - elapsed) / 1000);
      state.longPressHud = { x: canvasX, y: canvasY - 24, progress: prog, remainSec, label };
      if (typeof showResizeHud === 'function') {
        showResizeHud(`⏳ 左鍵長壓 1 秒解鎖「${label}」(還需 ${remainSec.toFixed(1)}s)`);
      }
      renderMainFinancialChart();
    };
    updateProgress();
    holdObj.tickTimer = setInterval(updateProgress, 100);
    holdObj.timer = setTimeout(() => {
      if (pendingCanvasHold !== holdObj) return;
      if (holdObj.timer) clearTimeout(holdObj.timer);
      if (holdObj.tickTimer) clearInterval(holdObj.tickTimer);
      holdObj.armed = true;
      pendingCanvasHold = null;
      state.longPressHud = null;
      if (typeof showResizeHud === 'function') {
        showResizeHud(`✓ 已長壓滿 1 秒：可拖曳「${label}」`);
        if (typeof hideResizeHud === 'function') hideResizeHud(1400);
      }
      if (typeof onArmed === 'function') onArmed();
    }, LONG_PRESS_UNLOCK_MS);
  };

  // 文字註記浮動輸入框
  const drawTextPopover = document.getElementById('drawTextPopover');
  const drawTextPopoverInput = document.getElementById('drawTextPopoverInput');
  const drawTextPopoverOk = document.getElementById('drawTextPopoverOk');
  const drawTextPopoverCancel = document.getElementById('drawTextPopoverCancel');
  let _activeTextPopoverMeta = null;
  const closeDrawTextPopover = () => {
    if (drawTextPopover) drawTextPopover.classList.add('hidden');
    _activeTextPopoverMeta = null;
  };
  const commitDrawTextPopover = () => {
    if (!_activeTextPopoverMeta) return;
    const txt = String(drawTextPopoverInput?.value || '').trim() || '文字註記';
    state.drawTextValue = txt;
    const toolTextInp = document.getElementById('drawTextInput');
    if (toolTextInp) toolTextInp.value = txt;
    const k = getDrawingKey();
    if (!Array.isArray(state.chartDrawings[k])) state.chartDrawings[k] = [];
    if (_activeTextPopoverMeta.editItemId) {
      const target = state.chartDrawings[k].find(d => d.id === _activeTextPopoverMeta.editItemId);
      if (target) {
        target.text = txt;
        state.selectedDrawingId = target.id;
      }
    } else if (_activeTextPopoverMeta.pt) {
      const pt = _activeTextPopoverMeta.pt;
      const newItem = {
        id: Date.now(), type: 'text',
        date1: pt.date, idx1: pt.idx, price1: pt.price,
        text: txt,
        color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
      };
      state.chartDrawings[k].push(newItem);
      state.selectedDrawingId = newItem.id;
    }
    localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
    closeDrawTextPopover();
    renderMainFinancialChart();
  };
  const openDrawTextPopover = ({ relX, relY, pt = null, editItem = null }) => {
    if (!drawTextPopover || !drawTextPopoverInput) return;
    _activeTextPopoverMeta = { pt, editItemId: editItem ? editItem.id : null };
    const cw = mainCanvas.clientWidth || 600;
    const ch = mainCanvas.clientHeight || 400;
    const px = Math.max(8, Math.min(cw - 260, relX - 40));
    const py = Math.max(8, Math.min(ch - 52, relY - 38));
    drawTextPopover.style.left = `${Math.round(px)}px`;
    drawTextPopover.style.top = `${Math.round(py)}px`;
    drawTextPopover.classList.remove('hidden');
    drawTextPopoverInput.value = editItem ? (editItem.text || '') : (state.drawTextValue || '關鍵觀察');
    setTimeout(() => {
      drawTextPopoverInput.focus();
      drawTextPopoverInput.select();
    }, 10);
  };
  if (drawTextPopoverOk) drawTextPopoverOk.addEventListener('click', commitDrawTextPopover);
  if (drawTextPopoverCancel) drawTextPopoverCancel.addEventListener('click', closeDrawTextPopover);
  if (drawTextPopoverInput) {
    drawTextPopoverInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitDrawTextPopover(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeDrawTextPopover(); }
    });
  }

  mainCanvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 && state.hoverChartSplitter !== null) {
      e.preventDefault();
      const splitterIdx = state.hoverChartSplitter;
      const rect = mainCanvas.getBoundingClientRect();
      startCanvasLongPressHold({
        startX: e.clientX,
        startY: e.clientY,
        canvasX: e.clientX - rect.left,
        canvasY: e.clientY - rect.top,
        label: '調整主／副圖大小',
        onArmed: () => {
          state.activeChartSplitter = splitterIdx;
          state.hoverIndex = null;
          tooltip.classList.add('hidden');
          mainCanvas.style.cursor = 'ns-resize';
          renderMainFinancialChart();
        },
      });
    }
  });
  window.addEventListener('mousemove', (e) => {
    if (pendingCanvasHold) {
      if ((e.buttons !== undefined && (e.buttons & 1) === 0 && e.isTrusted) || Math.hypot(e.clientX - pendingCanvasHold.startX, e.clientY - pendingCanvasHold.startY) > 8) {
        clearCanvasLongPressHold(true);
      }
    }
    if (state.activeChartSplitter === null) return;
    const meta = state.chartSplitMeta;
    const idx = state.activeChartSplitter;
    const split = meta?.splits?.[idx];
    if (!meta || !split) return;
    const rect = mainCanvas.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const ratios = [...(state.layoutRatios.chartHeights || [0.50, 0.16, 0.17, 0.17])];
    const pairSum = (ratios[split.topRatioIdx] || 0.16) + (ratios[split.botRatioIdx] || 0.16);
    const frac = (relY - meta.top) / Math.max(1, meta.totalH);
    const targetTopWeight = frac * meta.rSum - split.cumWeightBefore;
    const minTop = split.topRatioIdx === 0 ? meta.rSum * 0.18 : meta.rSum * 0.07;
    const minBot = meta.rSum * 0.07;
    const clampedTop = Math.max(minTop, Math.min(pairSum - minBot, targetTopWeight));
    ratios[split.topRatioIdx] = Number(clampedTop.toFixed(4));
    ratios[split.botRatioIdx] = Number((pairSum - clampedTop).toFixed(4));
    state.layoutRatios.chartHeights = ratios;
    if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
    else renderMainFinancialChart();
  });
  window.addEventListener('mouseup', () => {
    if (pendingCanvasHold) {
      clearCanvasLongPressHold(true);
    }
    if (state.activeChartSplitter !== null) {
      state.activeChartSplitter = null;
      localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
      renderMainFinancialChart();
    }
  });
  window.addEventListener('blur', () => {
    if (pendingCanvasHold) clearCanvasLongPressHold(true);
  });

  mainCanvas.addEventListener('mousemove', (e) => {
    if (state.activeChartSplitter !== null || klinePanState?.moved || flagshipTagDragState) return;
    const rect = mainCanvas.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    let hitSplitter = null;
    for (let i = 0; i < (state.chartSplitYs || []).length; i++) {
      if (Math.abs(relY - state.chartSplitYs[i]) <= 8) {
        hitSplitter = i;
        break;
      }
    }
    state.hoverChartSplitter = hitSplitter;
    mainCanvas.style.cursor = hitSplitter !== null ? 'ns-resize' : 'crosshair';
    if (hitSplitter !== null) {
      if (!state.crosshairLocked) {
        state.hoverIndex = null;
        state.hoverY = null;
        tooltip.classList.add('hidden');
        renderMainFinancialChart();
      }
      return;
    }
    handlePointerMove(e.clientX, false, e.clientY);
  });
  mainCanvas.addEventListener('mouseleave', () => {
    state.hoverChartSplitter = null;
    if (!flagshipTagDragState) state.hoveredFlagshipTagKey = null;
    mainCanvas.style.cursor = 'crosshair';
    if (!state.crosshairLocked) {
      state.hoverIndex = null;
      state.hoverY = null;
      tooltip.classList.add('hidden');
      if (typeof syncSplitChildTooltipToParent === 'function') syncSplitChildTooltipToParent({ visible: false });
      if (typeof broadcastSplitSyncCrosshair === 'function') broadcastSplitSyncCrosshair('');
    }
    if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
    else renderMainFinancialChart();
  });
  mainCanvas.addEventListener('dblclick', (e) => {
    if (state.drawTool === 'pointer') {
      const tagHit = hitTestFlagshipTag(e.clientX, e.clientY);
      if (tagHit) {
        if (state.flagshipCfg.levelTagPos && state.flagshipCfg.levelTagPos[tagHit.rect.key]) {
          delete state.flagshipCfg.levelTagPos[tagHit.rect.key];
          localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
          renderMainFinancialChart();
          if (typeof showActionToast === 'function') showActionToast('已還原標註框預設位置');
        }
        return;
      }
    }
    const pt = getMainDataPoint(e.clientX, e.clientY);
    if (pt && state.drawTool !== 'eraser') {
      const hit = hitTestDrawing(pt.relX, pt.relY);
      if (hit && hit.item && hit.item.type === 'trendline') {
        hit.item.extendBoth = !hit.item.extendBoth;
        state.selectedDrawingId = hit.item.id;
        syncInputsToItem(hit.item);
        localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
        renderMainFinancialChart();
        return;
      }
      if (hit && hit.item && hit.item.type === 'text') {
        state.selectedDrawingId = hit.item.id;
        syncInputsToItem(hit.item);
        openDrawTextPopover({ relX: pt.relX, relY: pt.relY, editItem: hit.item });
        return;
      }
    }
    if (state.drawTool !== 'pointer') return;
    state.crosshairLocked = false;
    state.crosshairAnchor = null;
    toggleCrosshair(e.clientX);
  });
  const getMainDataPoint = (clientX, clientY, allowOutside = false) => {
    const sc = state.lastMainScale;
    if (!sc || state.chartMode !== 'kline' || !state.klineData.length) return null;
    const rect = mainCanvas.getBoundingClientRect();
    let relX = clientX - rect.left;
    let relY = clientY - rect.top;
    if (!allowOutside && (relX < sc.padLeft || relX > sc.padLeft + sc.plotW || relY < sc.mainTop || relY > sc.mainTop + sc.mainH)) return null;
    if (allowOutside) {
      relX = Math.min(sc.padLeft + sc.plotW, Math.max(sc.padLeft, relX));
      relY = Math.min(sc.mainTop + sc.mainH, Math.max(sc.mainTop, relY));
    }
    const visIdx = Math.min(sc.dataLen - 1, Math.max(0, Math.floor((relX - sc.padLeft) / sc.stepX)));
    const fullIdx = Math.min(state.klineData.length - 1, Math.max(0, sc.startIdx + visIdx));
    const price = sc.minP + (1 - (relY - sc.mainTop) / sc.mainH) * (sc.maxP - sc.minP);
    return { idx: fullIdx, date: state.klineData[fullIdx]?.date || '', price, relX, relY };
  };
  const getRectBounds = (item, sc, fullArr) => {
    const dateToFullIdx = (typeof DashboardCore !== 'undefined' && DashboardCore.getKlineDateIndexMap)
      ? DashboardCore.getKlineDateIndexMap(fullArr)
      : (() => {
          const m = new Map();
          for (let i = 0; i < fullArr.length; i++) m.set(fullArr[i].date, i);
          return m;
        })();
    const toX = (dStr, fb) => {
      const fi = dStr && dateToFullIdx.has(dStr) ? dateToFullIdx.get(dStr) : (fb ?? 0);
      return sc.padLeft + (fi - sc.startIdx + 0.5) * sc.stepX;
    };
    const toY = (val) => sc.mainTop + sc.mainH - ((val - sc.minP) / (sc.maxP - sc.minP)) * sc.mainH;
    const x1 = toX(item.date1, item.idx1), y1 = toY(item.price1);
    const sz = Math.max(8, Number(item.size) || 18);
    const hasDual = (item.date2 !== undefined || item.idx2 !== undefined) && item.price2 !== undefined;
    if (hasDual) {
      const x2 = toX(item.date2, item.idx2), y2 = toY(item.price2);
      return { x1, y1, x2, y2, minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minY: Math.min(y1, y2), maxY: Math.max(y1, y2), hasDual: true };
    }
    return { x1, y1, x2: x1 + sz / 2, y2: y1 + sz / 2, minX: x1 - sz / 2, maxX: x1 + sz / 2, minY: y1 - sz / 2, maxY: y1 + sz / 2, hasDual: false };
  };
  const ensureSquareDualPoints = (item, sc, fullArr) => {
    if ((item.date2 !== undefined || item.idx2 !== undefined) && item.price2 !== undefined) return;
    const sz = Math.max(8, Number(item.size) || 18);
    const cx = sc.padLeft + ((item.idx1 ?? 0) - sc.startIdx + 0.5) * sc.stepX;
    const cy = sc.mainTop + sc.mainH - ((item.price1 - sc.minP) / (sc.maxP - sc.minP)) * sc.mainH;
    const px1 = cx - sz / 2, py1 = cy - sz / 2;
    const px2 = cx + sz / 2, py2 = cy + sz / 2;
    const toIdx = (px) => Math.min(fullArr.length - 1, Math.max(0, sc.startIdx + Math.floor((px - sc.padLeft) / sc.stepX)));
    const toPrice = (py) => sc.minP + (1 - (py - sc.mainTop) / sc.mainH) * (sc.maxP - sc.minP);
    const i1 = toIdx(px1), i2 = toIdx(px2);
    item.idx1 = i1; item.date1 = fullArr[i1]?.date || item.date1; item.price1 = toPrice(py1);
    item.idx2 = i2; item.date2 = fullArr[i2]?.date || item.date1; item.price2 = toPrice(py2);
  };
  const hitTestDrawing = (relX, relY) => {
    const sc = state.lastMainScale;
    if (!sc || state.chartMode !== 'kline') return null;
    const list = state.chartDrawings[getDrawingKey()] || [];
    if (!list.length) return null;
    const fullArr = state.klineData || [];
    const dateToFullIdx = (typeof DashboardCore !== 'undefined' && DashboardCore.getKlineDateIndexMap)
      ? DashboardCore.getKlineDateIndexMap(fullArr)
      : (() => {
          const m = new Map();
          for (let i = 0; i < fullArr.length; i++) m.set(fullArr[i].date, i);
          return m;
        })();
    const toX = (dStr, fb) => {
      const fi = dStr && dateToFullIdx.has(dStr) ? dateToFullIdx.get(dStr) : (fb ?? 0);
      return sc.padLeft + (fi - sc.startIdx + 0.5) * sc.stepX;
    };
    const toY = (val) => sc.mainTop + sc.mainH - ((val - sc.minP) / (sc.maxP - sc.minP)) * sc.mainH;
    const distSeg = (px, py, x1, y1, x2, y2) => {
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
      if (len2 === 0) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      const x1 = toX(item.date1, item.idx1), y1 = toY(item.price1);
      const sz = Math.max(8, Number(item.size) || 18);
      if (item.type === 'trendline' || item.type === 'ray' || item.type === 'extline') {
        const x2 = toX(item.date2, item.idx2), y2 = toY(item.price2);
        if (Math.hypot(relX - x1, relY - y1) <= 9) return { item, handle: 'p1' };
        if (Math.hypot(relX - x2, relY - y2) <= 9) return { item, handle: 'p2' };
        let hx1 = x1, hy1 = y1, hx2 = x2, hy2 = y2;
        if (item.type === 'extline' || (item.type === 'trendline' && item.extendBoth)) {
          const ext = getExtendedTrendCoords(x1, y1, x2, y2, sc.padLeft, sc.padLeft + sc.plotW, sc.mainTop, sc.mainTop + sc.mainH);
          hx1 = ext.ex1; hy1 = ext.ey1; hx2 = ext.ex2; hy2 = ext.ey2;
        } else if (item.type === 'ray') {
          const rayEnd = getRayEndCoords(x1, y1, x2, y2, sc.padLeft, sc.padLeft + sc.plotW, sc.mainTop, sc.mainTop + sc.mainH);
          hx2 = rayEnd.ex; hy2 = rayEnd.ey;
        }
        if (distSeg(relX, relY, hx1, hy1, hx2, hy2) <= 8) return { item, handle: 'move' };
      } else if (item.type === 'channel') {
        const x2 = toX(item.date2, item.idx2), y2 = toY(item.price2);
        if (Math.hypot(relX - x1, relY - y1) <= 9) return { item, handle: 'p1' };
        if (Math.hypot(relX - x2, relY - y2) <= 9) return { item, handle: 'p2' };
        if (item.price3 !== undefined) {
          const x3 = toX(item.date3, item.idx3), y3 = toY(item.price3);
          if (Math.hypot(relX - x3, relY - y3) <= 9) return { item, handle: 'p3' };
          const i1 = dateToFullIdx.has(item.date1) ? dateToFullIdx.get(item.date1) : (item.idx1 ?? 0);
          const i2 = dateToFullIdx.has(item.date2) ? dateToFullIdx.get(item.date2) : (item.idx2 ?? i1);
          const i3 = dateToFullIdx.has(item.date3) ? dateToFullIdx.get(item.date3) : (item.idx3 ?? i2);
          const dIdx = i2 - i1;
          const tAt3 = Math.abs(dIdx) >= 1e-6 ? (i3 - i1) / dIdx : 0;
          const dPriceOff = item.price3 - (item.price1 + (item.price2 - item.price1) * tAt3);
          const py1 = toY(item.price1 + dPriceOff), py2 = toY(item.price2 + dPriceOff);
          if (distSeg(relX, relY, x1, py1, x2, py2) <= 8 || distSeg(relX, relY, x1, (y1 + py1) * 0.5, x2, (y2 + py2) * 0.5) <= 7) {
            return { item, handle: 'move' };
          }
        }
        if (distSeg(relX, relY, x1, y1, x2, y2) <= 8) return { item, handle: 'move' };
      } else if (item.type === 'fib') {
        const x2 = toX(item.date2, item.idx2), y2 = toY(item.price2);
        if (Math.hypot(relX - x1, relY - y1) <= 9) return { item, handle: 'p1' };
        if (Math.hypot(relX - x2, relY - y2) <= 9) return { item, handle: 'p2' };
        const spanLeft = Math.max(sc.padLeft + 2, Math.min(x1, x2));
        const spanRight = Math.min(sc.padLeft + sc.plotW - 2, Math.max(spanLeft + 70, Math.max(x1, x2)));
        if (relX >= spanLeft - 4 && relX <= spanRight + 4) {
          const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
          for (const rt of ratios) {
            const ly = toY(item.price2 + (item.price1 - item.price2) * rt);
            if (Math.abs(relY - ly) <= 6) return { item, handle: 'move' };
          }
        }
        if (distSeg(relX, relY, x1, y1, x2, y2) <= 8) return { item, handle: 'move' };
      } else if (item.type === 'range_box') {
        const x2 = toX(item.date2, item.idx2), y2 = toY(item.price2);
        if (Math.hypot(relX - x1, relY - y1) <= 9) return { item, handle: 'p1' };
        if (Math.hypot(relX - x2, relY - y2) <= 9) return { item, handle: 'p2' };
        const minRx = Math.min(x1, x2), maxRx = Math.max(x1, x2);
        const minRy = Math.min(y1, y2), maxRy = Math.max(y1, y2);
        if (relX >= minRx - 6 && relX <= maxRx + 6 && relY >= minRy - 6 && relY <= maxRy + 6) {
          return { item, handle: 'move' };
        }
      } else if (item.type === 'text') {
        const fontPx = Math.max(11, Math.min(34, Math.round(sz * 0.72)));
        const txt = String(item.text || '文字註記');
        const pw = Math.max(36, txt.length * fontPx * 0.92 + 16);
        const ph = Math.max(20, Math.round(fontPx * 1.45));
        const bx = x1 - pw * 0.5, by = y1 - ph * 0.5;
        if (item.id === state.selectedDrawingId && Math.hypot(relX - (bx + pw + 2), relY - (by + ph + 2)) <= 9) {
          return { item, handle: 'resize' };
        }
        if (relX >= bx - 6 && relX <= bx + pw + 6 && relY >= by - 6 && relY <= by + ph + 6) {
          return { item, handle: 'move' };
        }
      } else if (item.type === 'vline') {
        if (Math.abs(relX - x1) <= 7 && relY >= sc.mainTop) return { item, handle: 'move' };
      } else if (item.type === 'hline') {
        if (Math.abs(relY - y1) <= 7 && relX >= sc.padLeft && relX <= sc.padLeft + sc.plotW) return { item, handle: 'move' };
      } else if (item.type === 'square') {
        const b = getRectBounds(item, sc, fullArr);
        if (item.id === state.selectedDrawingId) {
          if (Math.hypot(relX - b.minX, relY - b.minY) <= 9) return { item, handle: 'sq_tl' };
          if (Math.hypot(relX - b.maxX, relY - b.minY) <= 9) return { item, handle: 'sq_tr' };
          if (Math.hypot(relX - b.minX, relY - b.maxY) <= 9) return { item, handle: 'sq_bl' };
          if (Math.hypot(relX - b.maxX, relY - b.maxY) <= 9) return { item, handle: 'sq_br' };
        }
        if (relX >= b.minX - 6 && relX <= b.maxX + 6 && relY >= b.minY - 6 && relY <= b.maxY + 6) {
          return { item, handle: 'move' };
        }
      } else {
        if (item.id === state.selectedDrawingId && Math.hypot(relX - (x1 + sz / 2 + 2), relY - (y1 + sz / 2 + 2)) <= 9) {
          return { item, handle: 'resize' };
        }
        if (Math.abs(relX - x1) <= sz / 2 + 6 && Math.abs(relY - y1) <= sz / 2 + 6) return { item, handle: 'move' };
      }
    }
    return null;
  };
  const syncInputsToItem = (item) => {
    if (!item) return;
    const cInp = document.getElementById('drawColorInput');
    const wInp = document.getElementById('drawWidthInput');
    const dInp = document.getElementById('drawDashInput');
    const sInp = document.getElementById('drawSizeInput');
    const tWrap = document.getElementById('drawTextWrap');
    const tInp = document.getElementById('drawTextInput');
    if (cInp && item.color) { cInp.value = item.color; state.drawColor = item.color; }
    if (wInp && item.lineWidth) { wInp.value = item.lineWidth; state.drawLineWidth = item.lineWidth; }
    if (dInp) {
      const ds = item.dashStyle || 'solid';
      dInp.value = ds;
      state.drawDashStyle = ds;
    }
    if (sInp && item.size) { sInp.value = item.size; state.drawShapeSize = item.size; }
    if (tWrap) {
      const isText = item.type === 'text' || state.drawTool === 'text';
      tWrap.classList.toggle('hidden', !isText);
      if (tInp && item.type === 'text') tInp.value = item.text || '';
    }
  };

  mainCanvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || state.hoverChartSplitter !== null) return;
    closeDrawTextPopover();
    if (state.drawTool === 'pointer') {
      const tagHit = hitTestFlagshipTag(e.clientX, e.clientY);
      if (tagHit) {
        e.preventDefault();
        flagshipTagDragState = {
          key: tagHit.rect.key,
          grabOffsetX: tagHit.relX - tagHit.rect.x,
          grabOffsetY: tagHit.relY - tagHit.rect.y,
          w: tagHit.rect.w,
          h: tagHit.rect.h,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        state.activeFlagshipTagKey = tagHit.rect.key;
        state.hoveredFlagshipTagKey = tagHit.rect.key;
        mainCanvas.style.cursor = 'grabbing';
        renderMainFinancialChart();
        return;
      }
    }
    const pt = getMainDataPoint(e.clientX, e.clientY);
    if (!pt) {
      if (state.drawTool === 'pointer') {
        if (state.chartMode === 'kline' && state.klineData.length) {
          klinePanState = {
            startX: e.clientX,
            origEnd: state.viewEndIndex,
            moved: false,
            wasSelectingDrawing: Boolean(state.selectedDrawingId),
          };
        } else if (state.crosshairEnabled) {
          state.crosshairLocked = !state.crosshairLocked;
          handlePointerMove(e.clientX, true);
        }
      }
      return;
    }
    const k = getDrawingKey();
    if (!Array.isArray(state.chartDrawings[k])) state.chartDrawings[k] = [];

    if (state.drawTool === 'eraser') {
      const hit = hitTestDrawing(pt.relX, pt.relY);
      if (hit) {
        state.chartDrawings[k] = state.chartDrawings[k].filter(d => d.id !== hit.item.id);
        if (state.selectedDrawingId === hit.item.id) state.selectedDrawingId = null;
        state.hoveredDrawingId = null;
        localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
        renderMainFinancialChart();
      }
      return;
    }

    // 平行通道第 3 點點擊完成
    if (state.drawTool === 'channel' && state.drawPendingChannel) {
      const pc = state.drawPendingChannel;
      const newChannel = {
        id: Date.now(), type: 'channel',
        date1: pc.p1.date, idx1: pc.p1.idx, price1: pc.p1.price,
        date2: pc.p2.date, idx2: pc.p2.idx, price2: pc.p2.price,
        date3: pt.date, idx3: pt.idx, price3: pt.price,
        color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
      };
      state.chartDrawings[k].push(newChannel);
      state.selectedDrawingId = newChannel.id;
      state.drawPendingChannel = null;
      state.drawPendingPoint = null;
      state.drawPreviewPoint = null;
      localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
      renderMainFinancialChart();
      return;
    }

    // 已完成的「畫線」與「標記」：單擊立刻選取，左鍵長壓滿 1 秒才可移動或調整端點大小
    const twoPtLineTools = ['trendline', 'ray', 'extline', 'channel', 'fib', 'range_box'];
    const isPendingSecondLinePt = twoPtLineTools.includes(state.drawTool) && Boolean(state.drawPendingPoint);
    if (!isPendingSecondLinePt) {
      const hit = hitTestDrawing(pt.relX, pt.relY);
      if (hit) {
        e.preventDefault();
        state.selectedDrawingId = hit.item.id;
        syncInputsToItem(hit.item);
        const startClientX = e.clientX;
        const startClientY = e.clientY;
        startCanvasLongPressHold({
          startX: startClientX,
          startY: startClientY,
          canvasX: pt.relX,
          canvasY: pt.relY,
          label: hit.handle === 'move' ? '移動畫線／標記位置' : '調整畫線／標記大小',
          onArmed: () => {
            if (hit.item.type === 'square' && hit.handle.startsWith('sq_')) {
              const sc = state.lastMainScale;
              const fullArr = state.klineData || [];
              ensureSquareDualPoints(hit.item, sc, fullArr);
              const b = getRectBounds(hit.item, sc, fullArr);
              const px1 = (hit.handle === 'sq_tl' || hit.handle === 'sq_bl') ? b.maxX : b.minX;
              const py1 = (hit.handle === 'sq_tl' || hit.handle === 'sq_tr') ? b.maxY : b.minY;
              const anchorIdx = Math.min(fullArr.length - 1, Math.max(0, sc.startIdx + Math.floor((px1 - sc.padLeft) / sc.stepX)));
              const anchorPrice = sc.minP + (1 - (py1 - sc.mainTop) / sc.mainH) * (sc.maxP - sc.minP);
              hit.item.idx1 = anchorIdx;
              hit.item.date1 = fullArr[anchorIdx]?.date || hit.item.date1;
              hit.item.price1 = anchorPrice;
            }
            state.drawDragState = {
              mode: hit.handle,
              item: hit.item,
              startPt: pt,
              orig: { ...hit.item },
            };
            mainCanvas.style.cursor = (hit.handle === 'resize' || hit.handle.startsWith('sq_')) ? 'nwse-resize' : 'grabbing';
            renderMainFinancialChart();
          },
        });
        renderMainFinancialChart();
        return;
      }
    }

    if (state.drawTool === 'pointer') {
      const hadSel = Boolean(state.selectedDrawingId);
      if (hadSel) {
        state.selectedDrawingId = null;
        renderMainFinancialChart();
      }
      if (state.chartMode === 'kline' && state.klineData.length) {
        klinePanState = {
          startX: e.clientX,
          startY: e.clientY,
          origEnd: state.viewEndIndex,
          moved: false,
          wasSelectingDrawing: hadSel,
        };
      } else if (!hadSel && state.crosshairEnabled) {
        state.crosshairLocked = !state.crosshairLocked;
        handlePointerMove(e.clientX, true, e.clientY);
      }
      return;
    }

    if (twoPtLineTools.includes(state.drawTool)) {
      if (!state.drawPendingPoint) {
        state.drawDragState = {
          mode: 'create_line',
          startPt: pt,
          draftItem: {
            id: Date.now(), type: state.drawTool,
            date1: pt.date, idx1: pt.idx, price1: pt.price,
            date2: pt.date, idx2: pt.idx, price2: pt.price,
            color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
          },
        };
      } else {
        if (state.drawTool === 'channel') {
          state.drawPendingChannel = { p1: state.drawPendingPoint, p2: pt };
          state.drawPendingPoint = null;
          state.drawPreviewPoint = pt;
          renderMainFinancialChart();
          return;
        }
        const newItem = {
          id: Date.now(), type: state.drawTool,
          date1: state.drawPendingPoint.date, idx1: state.drawPendingPoint.idx, price1: state.drawPendingPoint.price,
          date2: pt.date, idx2: pt.idx, price2: pt.price,
          color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
        };
        state.chartDrawings[k].push(newItem);
        state.selectedDrawingId = newItem.id;
        state.drawPendingPoint = null;
        state.drawPreviewPoint = null;
        localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
        renderMainFinancialChart();
      }
      return;
    }

    if (state.drawTool === 'text') {
      openDrawTextPopover({ relX: pt.relX, relY: pt.relY, pt });
      return;
    }

    if (['circle', 'square', 'arrow_up', 'arrow_down', 'star', 'check'].includes(state.drawTool)) {
      const draft = {
        id: Date.now(), type: state.drawTool,
        date1: pt.date, idx1: pt.idx, price1: pt.price,
        color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
      };
      if (state.drawTool === 'square') {
        draft.date2 = pt.date; draft.idx2 = pt.idx; draft.price2 = pt.price;
        draft._isDragged = false;
      }
      state.drawDragState = {
        mode: 'create_shape',
        startPt: pt,
        draftItem: draft,
      };
      renderMainFinancialChart();
      return;
    }
    // vline / hline: 單擊放置
    const newItem = {
      id: Date.now(), type: state.drawTool,
      date1: pt.date, idx1: pt.idx, price1: pt.price,
      color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
    };
    state.chartDrawings[k].push(newItem);
    state.selectedDrawingId = newItem.id;
    localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
    renderMainFinancialChart();
  });

  mainCanvas.addEventListener('contextmenu', (e) => {
    if (pendingCanvasHold) {
      e.preventDefault();
      clearCanvasLongPressHold(true);
      return;
    }
    if (state.drawTool !== 'pointer') {
      e.preventDefault();
      if (state.drawPendingPoint || state.drawPendingChannel || state.drawDragState) {
        state.drawPendingPoint = null;
        state.drawPendingChannel = null;
        state.drawPreviewPoint = null;
        state.drawDragState = null;
        renderMainFinancialChart();
      } else {
        setDrawTool('pointer');
      }
    }
  });
  mainCanvas.addEventListener('mousemove', (e) => {
    if (klinePanState?.moved || flagshipTagDragState) return;
    if (!state.drawDragState && state.hoverChartSplitter === null && state.drawTool === 'pointer') {
      const tagHit = hitTestFlagshipTag(e.clientX, e.clientY);
      if (tagHit) {
        mainCanvas.style.cursor = 'grab';
        if (state.hoveredFlagshipTagKey !== tagHit.rect.key) {
          state.hoveredFlagshipTagKey = tagHit.rect.key;
          state.hoveredDrawingId = null;
          renderMainFinancialChart();
        }
        return;
      } else if (state.hoveredFlagshipTagKey !== null) {
        state.hoveredFlagshipTagKey = null;
        renderMainFinancialChart();
      }
    }
    const pt = getMainDataPoint(e.clientX, e.clientY, !!state.drawDragState);
    if (state.drawDragState && pt) {
      const ds = state.drawDragState;
      const fullArr = state.klineData || [];
      const clampIdx = (i) => Math.min(fullArr.length - 1, Math.max(0, i));
      if (ds.mode === 'create_shape') {
        if (ds.draftItem.type === 'square') {
          const dist = Math.hypot(pt.relX - ds.startPt.relX, pt.relY - ds.startPt.relY);
          if (dist > 4) {
            ds.draftItem._isDragged = true;
            ds.draftItem.date2 = pt.date;
            ds.draftItem.idx2 = pt.idx;
            ds.draftItem.price2 = pt.price;
          }
        } else {
          const dist = Math.hypot(pt.relX - ds.startPt.relX, pt.relY - ds.startPt.relY);
          if (dist > 4) {
            const newSz = Math.max(8, Math.round(dist * 2));
            ds.draftItem.size = newSz;
            state.drawShapeSize = newSz;
            const sInp = document.getElementById('drawSizeInput');
            if (sInp) sInp.value = newSz;
          }
        }
      } else if (ds.mode === 'create_line') {
        ds.draftItem.date2 = pt.date;
        ds.draftItem.idx2 = pt.idx;
        ds.draftItem.price2 = pt.price;
      } else if (ds.mode.startsWith('sq_')) {
        ds.item.date2 = pt.date;
        ds.item.idx2 = pt.idx;
        ds.item.price2 = pt.price;
      } else if (ds.mode === 'resize') {
        const sc = state.lastMainScale;
        const cx = sc.padLeft + (ds.orig.idx1 - sc.startIdx + 0.5) * sc.stepX;
        const cy = sc.mainTop + sc.mainH - ((ds.orig.price1 - sc.minP) / (sc.maxP - sc.minP)) * sc.mainH;
        const newSz = Math.max(8, Math.round(Math.max(Math.abs(pt.relX - cx), Math.abs(pt.relY - cy)) * 2));
        ds.item.size = newSz;
        state.drawShapeSize = newSz;
        const sInp = document.getElementById('drawSizeInput');
        if (sInp) sInp.value = newSz;
      } else if (ds.mode === 'p1') {
        ds.item.date1 = pt.date; ds.item.idx1 = pt.idx; ds.item.price1 = pt.price;
      } else if (ds.mode === 'p2') {
        ds.item.date2 = pt.date; ds.item.idx2 = pt.idx; ds.item.price2 = pt.price;
      } else if (ds.mode === 'p3') {
        ds.item.date3 = pt.date; ds.item.idx3 = pt.idx; ds.item.price3 = pt.price;
      } else if (ds.mode === 'move') {
        const dIdx = pt.idx - ds.startPt.idx;
        const dPrice = pt.price - ds.startPt.price;
        const ni1 = clampIdx((ds.orig.idx1 ?? 0) + dIdx);
        ds.item.idx1 = ni1;
        ds.item.date1 = fullArr[ni1]?.date || ds.orig.date1;
        ds.item.price1 = ds.orig.price1 + dPrice;
        if (['trendline', 'ray', 'extline', 'channel', 'fib', 'range_box'].includes(ds.item.type) || (ds.item.type === 'square' && ds.orig.price2 !== undefined)) {
          const ni2 = clampIdx((ds.orig.idx2 ?? 0) + dIdx);
          ds.item.idx2 = ni2;
          ds.item.date2 = fullArr[ni2]?.date || ds.orig.date2;
          ds.item.price2 = ds.orig.price2 + dPrice;
        }
        if (ds.item.type === 'channel' && ds.orig.price3 !== undefined) {
          const ni3 = clampIdx((ds.orig.idx3 ?? 0) + dIdx);
          ds.item.idx3 = ni3;
          ds.item.date3 = fullArr[ni3]?.date || ds.orig.date3;
          ds.item.price3 = ds.orig.price3 + dPrice;
        }
      }
      if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
      else renderMainFinancialChart();
      return;
    }
    if (pt) {
      const hit = hitTestDrawing(pt.relX, pt.relY);
      const nextHover = hit ? hit.item.id : null;
      if (state.drawTool === 'eraser') {
        mainCanvas.style.cursor = nextHover ? 'pointer' : 'not-allowed';
      } else if (hit) {
        mainCanvas.style.cursor = (hit.handle === 'resize' || hit.handle.startsWith('sq_')) ? 'nwse-resize' : 'move';
      } else {
        mainCanvas.style.cursor = state.drawTool === 'pointer' ? 'crosshair' : 'cell';
      }
      if (nextHover !== state.hoveredDrawingId || (state.drawTool !== 'pointer' && state.drawTool !== 'eraser')) {
        state.hoveredDrawingId = nextHover;
        state.drawPreviewPoint = state.drawTool !== 'pointer' && state.drawTool !== 'eraser' ? pt : null;
        if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
        else renderMainFinancialChart();
      }
    }
  });
  window.addEventListener('mousemove', (e) => {
    if (flagshipTagDragState) {
      const rect = mainCanvas.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      if (Math.hypot(e.clientX - flagshipTagDragState.startX, e.clientY - flagshipTagDragState.startY) >= 2) {
        flagshipTagDragState.moved = true;
      }
      const sc = state.lastMainScale;
      if (!sc) return;
      const minX = sc.padLeft + 2;
      const maxX = Math.max(minX, sc.padLeft + sc.plotW - flagshipTagDragState.w - 2);
      const minY = sc.mainTop + 2;
      const maxY = Math.max(minY, sc.mainTop + sc.mainH - flagshipTagDragState.h - 2);
      const nextX = Math.max(minX, Math.min(maxX, relX - flagshipTagDragState.grabOffsetX));
      const nextY = Math.max(minY, Math.min(maxY, relY - flagshipTagDragState.grabOffsetY));
      const rx = maxX > minX ? (nextX - minX) / (maxX - minX) : 1;
      const ry = maxY > minY ? (nextY - minY) / (maxY - minY) : 0.5;
      if (!state.flagshipCfg.levelTagPos || typeof state.flagshipCfg.levelTagPos !== 'object') {
        state.flagshipCfg.levelTagPos = {};
      }
      state.flagshipCfg.levelTagPos[flagshipTagDragState.key] = {
        rx: Number(rx.toFixed(4)),
        ry: Number(ry.toFixed(4)),
      };
      mainCanvas.style.cursor = 'grabbing';
      if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
      else renderMainFinancialChart();
      return;
    }
    if (!klinePanState) return;
    const dx = e.clientX - klinePanState.startX;
    if (Math.abs(dx) >= 4) {
      klinePanState.moved = true;
      mainCanvas.style.cursor = 'grabbing';
    }
    if (!klinePanState.moved) return;
    const stepX = state.lastMainScale?.stepX || Math.max(2, (mainCanvas.getBoundingClientRect().width - 80) / Math.max(1, state.visibleCount));
    const barDelta = Math.round(dx / Math.max(1.5, stepX));
    const maxEnd = state.klineData.length;
    const minEnd = Math.min(maxEnd, state.visibleCount);
    const nextEnd = Math.max(minEnd, Math.min(maxEnd, klinePanState.origEnd - barDelta));
    if (nextEnd !== state.viewEndIndex) {
      state.viewEndIndex = nextEnd;
      const sliderEl = document.getElementById('timeSlider');
      if (sliderEl && maxEnd > minEnd) {
        sliderEl.value = Math.round(((nextEnd - minEnd) / (maxEnd - minEnd)) * 100);
      }
      if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
      else renderMainFinancialChart();
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (flagshipTagDragState) {
      const td = flagshipTagDragState;
      flagshipTagDragState = null;
      state.activeFlagshipTagKey = null;
      mainCanvas.style.cursor = (e && hitTestFlagshipTag(e.clientX, e.clientY)) ? 'grab' : 'crosshair';
      if (td.moved) {
        localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
      }
      renderMainFinancialChart();
      return;
    }
    if (klinePanState) {
      const ps = klinePanState;
      klinePanState = null;
      mainCanvas.style.cursor = 'crosshair';
      if (ps.moved) {
        const maxEnd = state.klineData?.length || 0;
        localStorage.setItem('last_view_end_offset_v1', String(Math.max(0, maxEnd - state.viewEndIndex)));
      } else if (!ps.wasSelectingDrawing && state.crosshairEnabled) {
        state.crosshairLocked = !state.crosshairLocked;
        handlePointerMove(ps.startX, true, ps.startY ?? null);
      }
    }
    if (!state.drawDragState) return;
    const ds = state.drawDragState;
    state.drawDragState = null;
    const k = getDrawingKey();
    if (!Array.isArray(state.chartDrawings[k])) state.chartDrawings[k] = [];
    if (ds.mode === 'create_shape') {
      if (ds.draftItem.type === 'square') {
        if (!ds.draftItem._isDragged) {
          delete ds.draftItem.date2; delete ds.draftItem.idx2; delete ds.draftItem.price2;
        }
        delete ds.draftItem._isDragged;
      }
      state.chartDrawings[k].push(ds.draftItem);
      state.selectedDrawingId = ds.draftItem.id;
    } else if (ds.mode === 'create_line') {
      const dist = Math.hypot(
        (ds.draftItem.idx2 - ds.draftItem.idx1),
        (ds.draftItem.price2 - ds.draftItem.price1)
      );
      if (dist < 1e-6) {
        // 單純點擊起點：進入兩點點擊模式
        state.drawPendingPoint = ds.startPt;
        state.drawPreviewPoint = ds.startPt;
        renderMainFinancialChart();
        return;
      }
      if (ds.draftItem.type === 'channel') {
        state.drawPendingChannel = {
          p1: ds.startPt,
          p2: { date: ds.draftItem.date2, idx: ds.draftItem.idx2, price: ds.draftItem.price2 },
        };
        state.drawPreviewPoint = state.drawPendingChannel.p2;
        renderMainFinancialChart();
        return;
      }
      state.chartDrawings[k].push(ds.draftItem);
      state.selectedDrawingId = ds.draftItem.id;
    }
    localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
    renderMainFinancialChart();
  });
  mainCanvas.addEventListener('wheel', (e) => {
    if (state.chartMode !== 'kline' || !state.klineData.length) return;
    e.preventDefault();
    const step = Math.max(5, Math.round(state.visibleCount * 0.12));
    zoomChart(e.deltaY < 0 ? -step : step);
    if (state.crosshairEnabled) {
      handlePointerMove(e.clientX, false, e.clientY);
    }
  }, { passive: false });
  let touchStartMeta = null;
  let twoFingerState = null;
  let _suppressSingleTouchUntil = 0;
  const finishTwoFingerGesture = (remainingTouches) => {
    if (!twoFingerState) return;
    if (twoFingerState.mode === 'pan' && twoFingerState.moved) {
      const maxEnd = state.klineData?.length || 0;
      localStorage.setItem('last_view_end_offset_v1', String(Math.max(0, maxEnd - state.viewEndIndex)));
    }
    if (remainingTouches < 2) {
      twoFingerState = null;
      _suppressSingleTouchUntil = Date.now() + 260;
    }
  };

  mainCanvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2 && state.drawTool === 'pointer') {
      // 雙指觸控：同時支援「2指捏合縮放網頁(交給瀏覽器原生)」與「2指平行左右滑動移動時間軸」
      if (pendingCanvasHold) clearCanvasLongPressHold(true);
      touchStartMeta = null;
      if (state.activeChartSplitter !== null || flagshipTagDragState || state.drawDragState) {
        window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
      }
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      twoFingerState = {
        startX0: t0.clientX,
        startY0: t0.clientY,
        startX1: t1.clientX,
        startY1: t1.clientY,
        startMidX: (t0.clientX + t1.clientX) / 2,
        startMidY: (t0.clientY + t1.clientY) / 2,
        startDist: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        origEnd: state.viewEndIndex,
        mode: 'undecided',
        moved: false,
      };
      return;
    }
    if (e.touches.length !== 1) {
      touchStartMeta = null;
      return;
    }
    if (Date.now() < _suppressSingleTouchUntil) {
      touchStartMeta = null;
      return;
    }
    const t = e.touches[0];
    if (state.layoutEditMode && window.innerWidth >= 1024) {
      touchStartMeta = null;
      return;
    }
    touchStartMeta = {
      x: t.clientX,
      y: t.clientY,
      ts: Date.now(),
      moved: false,
      mouseDownSent: false,
      gesture: 'undecided',
      origEnd: state.viewEndIndex,
      panned: false,
    };
    const rect = mainCanvas.getBoundingClientRect();
    const relY = t.clientY - rect.top;
    for (let i = 0; i < (state.chartSplitYs || []).length; i++) {
      if (Math.abs(relY - state.chartSplitYs[i]) <= 12) {
        state.hoverChartSplitter = i;
        e.preventDefault();
        touchStartMeta.mouseDownSent = true;
        mainCanvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: t.clientX, clientY: t.clientY, bubbles: true }));
        return;
      }
    }
    if (state.drawTool !== 'pointer') {
      e.preventDefault();
      touchStartMeta.mouseDownSent = true;
      mainCanvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: t.clientX, clientY: t.clientY, bubbles: true }));
      return;
    }
    if (hitTestFlagshipTag(t.clientX, t.clientY)) {
      e.preventDefault();
      touchStartMeta.mouseDownSent = true;
      mainCanvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: t.clientX, clientY: t.clientY, bubbles: true }));
      return;
    }
    const pt = getMainDataPoint(t.clientX, t.clientY);
    if (pt && hitTestDrawing(pt.relX, pt.relY)) {
      e.preventDefault();
      touchStartMeta.mouseDownSent = true;
      mainCanvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: t.clientX, clientY: t.clientY, bubbles: true }));
    }
  }, { passive: false });

  mainCanvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && twoFingerState && state.drawTool === 'pointer') {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dx0 = t0.clientX - twoFingerState.startX0;
      const dx1 = t1.clientX - twoFingerState.startX1;
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const panDX = midX - twoFingerState.startMidX;
      const panDY = midY - twoFingerState.startMidY;
      const curDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const distDelta = Math.abs(curDist - twoFingerState.startDist);

      if (twoFingerState.mode === 'undecided') {
        const canTimelinePan = state.chartMode === 'kline' && state.klineData.length > state.visibleCount;
        const sameHorizDir = (dx0 * dx1 > 0) && Math.abs(dx0) >= 3 && Math.abs(dx1) >= 3;
        const isParallelHorizPan = canTimelinePan
          && sameHorizDir
          && Math.abs(panDX) >= 5
          && Math.abs(panDX) > Math.abs(panDY) * 1.1
          && distDelta <= Math.max(10, Math.abs(panDX) * 0.65);
        const isPinchOrVert = distDelta >= 10
          || (dx0 * dx1 < -16 && distDelta >= 6)
          || (Math.abs(panDY) >= 10 && Math.abs(panDY) > Math.abs(panDX));

        if (isParallelHorizPan) {
          twoFingerState.mode = 'pan';
        } else if (isPinchOrVert) {
          twoFingerState.mode = 'pinch';
        }
      }

      if (twoFingerState.mode === 'pan') {
        if (e.cancelable) e.preventDefault();
        const stepX = state.lastMainScale?.stepX || Math.max(2, (mainCanvas.getBoundingClientRect().width - 80) / Math.max(1, state.visibleCount));
        const barDelta = Math.round(panDX / Math.max(1.5, stepX));
        const maxEnd = state.klineData.length;
        const minEnd = Math.min(maxEnd, state.visibleCount);
        const nextEnd = Math.max(minEnd, Math.min(maxEnd, twoFingerState.origEnd - barDelta));
        if (nextEnd !== state.viewEndIndex) {
          state.viewEndIndex = nextEnd;
          twoFingerState.moved = true;
          const sliderEl = document.getElementById('timeSlider');
          if (sliderEl && maxEnd > minEnd) {
            sliderEl.value = Math.round(((nextEnd - minEnd) / (maxEnd - minEnd)) * 100);
          }
          renderMainFinancialChart();
        }
      }
      // 若為 'pinch'（雙指張合縮放網頁）則刻意不攔截，交由平板／手機瀏覽器原生流暢縮放網頁大小
      return;
    }

    if (e.touches.length !== 1) return;
    if (Date.now() < _suppressSingleTouchUntil) return;
    const t = e.touches[0];
    if (pendingCanvasHold && Math.hypot(t.clientX - pendingCanvasHold.startX, t.clientY - pendingCanvasHold.startY) > 8) {
      // 觸碰後滑動（未持續定點長壓）立即取消長壓計時，不可在 1 秒後誤觸調整
      clearCanvasLongPressHold(true);
    }
    if (touchStartMeta && Math.hypot(t.clientX - touchStartMeta.x, t.clientY - touchStartMeta.y) > 6) {
      touchStartMeta.moved = true;
    }
    if (state.activeChartSplitter !== null || flagshipTagDragState || state.drawDragState || state.drawTool !== 'pointer') {
      if (e.cancelable) e.preventDefault();
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: t.clientX, clientY: t.clientY }));
      mainCanvas.dispatchEvent(new MouseEvent('mousemove', { clientX: t.clientX, clientY: t.clientY }));
      return;
    }
    // 觸控全頁自由滑動模式：非繪圖／非拖曳分隔線時，單指滑動完全不呼叫 preventDefault()，
    // 交由平板／手機瀏覽器原生上下左右斜向自由滑動整張畫面（K線左右平移請用雙指平行左右滑動，點按仍可定位十字座標）
    if (touchStartMeta) {
      touchStartMeta.gesture = 'scroll';
    }
  }, { passive: false });

  mainCanvas.addEventListener('touchend', (e) => {
    if (pendingCanvasHold) {
      // 手指放開未滿 1 秒：立即取消長壓計時，絕不於放開後 1 秒才啟動調整
      clearCanvasLongPressHold(true);
    }
    if (twoFingerState) {
      finishTwoFingerGesture(e.touches.length);
      return;
    }
    if (Date.now() < _suppressSingleTouchUntil) {
      touchStartMeta = null;
      return;
    }
    if (state.activeChartSplitter !== null || flagshipTagDragState || state.drawDragState || touchStartMeta?.mouseDownSent) {
      window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    }
    if (touchStartMeta?.panned) {
      const maxEnd = state.klineData?.length || 0;
      localStorage.setItem('last_view_end_offset_v1', String(Math.max(0, maxEnd - state.viewEndIndex)));
    }
    if (touchStartMeta && !touchStartMeta.moved && !touchStartMeta.mouseDownSent && state.drawTool === 'pointer') {
      mainCanvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: touchStartMeta.x, clientY: touchStartMeta.y, bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    }
    touchStartMeta = null;
    if (!state.crosshairLocked) {
      state.hoverIndex = null;
      tooltip.classList.add('hidden');
    }
    renderMainFinancialChart();
  });

  mainCanvas.addEventListener('touchcancel', (e) => {
    if (pendingCanvasHold) {
      clearCanvasLongPressHold(true);
    }
    if (twoFingerState) {
      finishTwoFingerGesture(e.touches ? e.touches.length : 0);
    }
    const hadSentDown = Boolean(touchStartMeta?.mouseDownSent);
    touchStartMeta = null;
    if (state.activeChartSplitter !== null || flagshipTagDragState || state.drawDragState || hadSentDown) {
      window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    }
  });

  // 右側即時走勢圖十字查價線
  const rightIntraCanvas = document.getElementById('rightIntradayCanvas');
  if (rightIntraCanvas) {
    rightIntraCanvas.style.cursor = 'crosshair';
    const handleRightIntraPointer = (clientX) => {
      const arr = state.intradayData || [];
      if (!arr.length) return;
      const rect = rightIntraCanvas.getBoundingClientRect();
      const lastBar = state.klineData[state.klineData.length - 1];
      const pc = state.liveQuote?.prevClose || arr[0]?.prevClose || lastBar?.prevClose || lastBar?.close || 0;
      const padL = pc >= 10000 ? 52 : 44, padR = 10;
      const plotW = Math.max(30, rect.width - padL - padR);
      const relX = clientX - rect.left - padL;
      if (relX < 0 || relX > plotW) {
        state.rightIntradayHoverIdx = null;
        renderRightIntradayChart();
        return;
      }
      const curCodeU = String(state.currentStockId || '').toUpperCase();
      const isFutIntra = curCodeU.includes('*') || curCodeU.startsWith('FITX') || (state.stockMeta?.sector || '').includes('期貨');
      const isNight = arr.some(d => {
        const hh = parseInt(String(d.time || '09').slice(0, 2), 10);
        return hh >= 15 || hh < 6;
      });
      const dayStartMin = isFutIntra ? 525 : 540;
      const span = isNight ? 840 : (isFutIntra ? 300 : 270);
      const targetMin = (relX / plotW) * span;
      let bestIdx = 0, bestDist = Infinity;
      for (let i = 0; i < arr.length; i++) {
        const parts = String(arr[i].time || (isFutIntra ? '08:45' : '09:00')).split(':');
        const totalM = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
        const m = isNight ? (totalM >= 900 ? totalM - 900 : totalM + 540) : (totalM - dayStartMin);
        const d = Math.abs(m - targetMin);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      }
      if (state.rightIntradayHoverIdx !== bestIdx) {
        state.rightIntradayHoverIdx = bestIdx;
        renderRightIntradayChart();
      }
    };
    rightIntraCanvas.addEventListener('mousemove', (e) => handleRightIntraPointer(e.clientX));
    rightIntraCanvas.addEventListener('mouseleave', () => {
      state.rightIntradayHoverIdx = null;
      renderRightIntradayChart();
    });
    rightIntraCanvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1) handleRightIntraPointer(e.touches[0].clientX);
    }, { passive: true });
    rightIntraCanvas.addEventListener('touchend', () => {
      state.rightIntradayHoverIdx = null;
      renderRightIntradayChart();
    });
  }

  // 三大法人圖表懸停與單指觸控查價
  const instCanvas = document.getElementById('institutionalCanvas');
  if (instCanvas) {
    const handleInstPointer = (clientX) => {
      const rect = instCanvas.getBoundingClientRect();
      const padL = 6, padR = 46;
      const plotW = rect.width - padL - padR;
      const relX = clientX - rect.left - padL;
      const nextInstHover = (relX < 0 || relX > plotW)
        ? null
        : Math.min(19, Math.max(0, Math.floor((relX / plotW) * 20)));
      if (state.instHoverIdx !== nextInstHover) {
        state.instHoverIdx = nextInstHover;
        renderInstitutionalChart();
      }
    };
    instCanvas.addEventListener('mousemove', (e) => handleInstPointer(e.clientX));
    instCanvas.addEventListener('mouseleave', () => {
      state.instHoverIdx = null;
      renderInstitutionalChart();
    });
    instCanvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) handleInstPointer(e.touches[0].clientX);
    }, { passive: true });
    instCanvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1) handleInstPointer(e.touches[0].clientX);
    }, { passive: true });
    instCanvas.addEventListener('touchend', () => {
      state.instHoverIdx = null;
      renderInstitutionalChart();
    }, { passive: true });
  }

  // 融資融券圖表懸停與單指觸控查價
  const marginCanvas = document.getElementById('marginCanvas');
  if (marginCanvas) {
    const handleMarginPointer = (clientX) => {
      const rect = marginCanvas.getBoundingClientRect();
      const padL = 6, padR = 46;
      const plotW = rect.width - padL - padR;
      const relX = clientX - rect.left - padL;
      const nextMarginHover = (relX < 0 || relX > plotW)
        ? null
        : Math.min(19, Math.max(0, Math.floor((relX / plotW) * 20)));
      if (state.marginHoverIdx !== nextMarginHover) {
        state.marginHoverIdx = nextMarginHover;
        if (nextMarginHover === null) {
          document.getElementById('marginHoverInfo').textContent = '近20日餘額變化 (懸停檢視)';
        }
        renderMarginChart();
      }
    };
    marginCanvas.addEventListener('mousemove', (e) => handleMarginPointer(e.clientX));
    marginCanvas.addEventListener('mouseleave', () => {
      state.marginHoverIdx = null;
      document.getElementById('marginHoverInfo').textContent = '近20日餘額變化 (懸停檢視)';
      renderMarginChart();
    });
    marginCanvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) handleMarginPointer(e.touches[0].clientX);
    }, { passive: true });
    marginCanvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1) handleMarginPointer(e.touches[0].clientX);
    }, { passive: true });
    marginCanvas.addEventListener('touchend', () => {
      state.marginHoverIdx = null;
      document.getElementById('marginHoverInfo').textContent = '近20日餘額變化 (懸停檢視)';
      renderMarginChart();
    }, { passive: true });
  }

  // 三率圖表懸停與單指觸控查價
  const profitCanvas = document.getElementById('profitCanvas');
  if (profitCanvas) {
    const handleProfitPointer = (clientX) => {
      const rect = profitCanvas.getBoundingClientRect();
      const cfg = state.stockMeta;
      if (!cfg || !cfg.quarters || !cfg.quarters.length) return;
      const padL = 10, padR = 38;
      const plotW = rect.width - padL - padR;
      const relX = clientX - rect.left - padL;
      const idx = Math.min(cfg.quarters.length - 1, Math.max(0, Math.round((relX / plotW) * (cfg.quarters.length - 1))));
      if (state.profitHoverIdx !== idx) {
        state.profitHoverIdx = idx;
        document.getElementById('profitHoverInfo').innerHTML =
          `<span class="text-white font-bold">${cfg.quarters[idx]}</span> 毛:${cfg.grossMargin[idx]}% 營:${cfg.opMargin[idx]}% 淨:${cfg.netMargin[idx]}%`;
        renderProfitabilityChart();
      }
    };
    profitCanvas.addEventListener('mousemove', (e) => handleProfitPointer(e.clientX));
    profitCanvas.addEventListener('mouseleave', () => {
      state.profitHoverIdx = null;
      document.getElementById('profitHoverInfo').textContent = '懸停查看各季';
      renderProfitabilityChart();
    });
    profitCanvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) handleProfitPointer(e.touches[0].clientX);
    }, { passive: true });
    profitCanvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1) handleProfitPointer(e.touches[0].clientX);
    }, { passive: true });
    profitCanvas.addEventListener('touchend', () => {
      state.profitHoverIdx = null;
      document.getElementById('profitHoverInfo').textContent = '懸停查看各季';
      renderProfitabilityChart();
    }, { passive: true });
  }

  let _resizeRafId = 0;
  window.addEventListener('resize', () => {
    if (_resizeRafId) return;
    _resizeRafId = requestAnimationFrame(() => {
      _resizeRafId = 0;
      applyLayoutRatios();
      renderAllCharts();
    });
  });
  window.addEventListener('orientationchange', () => {
    setTimeout(() => {
      applyLayoutRatios();
      renderAllCharts();
    }, 180);
  });
}
