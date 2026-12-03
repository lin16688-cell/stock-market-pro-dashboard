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

  document.querySelectorAll('.range-btn').forEach(btn => {
    const b = Number(btn.dataset.bars);
    const isMatch = (bars <= 0 && b === 0) || (bars > 0 && b === bars);
    if (isMatch) {
      btn.className = 'range-btn px-1.5 py-0.5 rounded text-[11px] bg-slate-700 text-white font-medium';
    } else {
      btn.className = 'range-btn px-1.5 py-0.5 rounded text-[11px] text-terminal-muted hover:text-white hover:bg-slate-800';
    }
  });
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
    state.crosshairLocked = false;
    state.crosshairAnchor = null;
    tooltip.classList.add('hidden');
    renderMainFinancialChart();
  }
}

function updateCrosshairTooltipUI(item, relX, plotW, padRight) {
  const tooltip = document.getElementById('crosshairTooltip');
  if (!tooltip || !item) return;
  tooltip.classList.remove('hidden');
  if (relX < plotW * 0.45) {
    tooltip.style.left = 'auto';
    tooltip.style.right = `${padRight + 12}px`;
  } else {
    tooltip.style.right = 'auto';
    tooltip.style.left = '16px';
  }

  const ttCodeU = String(state.currentStockId || '').toUpperCase();
  const ttSec = String(state.stockMeta?.sector || '');
  const ttIsFut = ttCodeU.includes('*') || ttCodeU.startsWith('FITX') || ttSec.includes('期貨');
  const ttIsGlobal = !ttIsFut && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || ttSec.includes('國際') || (!['TAIEX', 'TPEX', '^TWII'].includes(ttCodeU) && (ttCodeU.startsWith('^') || ttCodeU.includes('=') || ttCodeU.includes('-USD'))));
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
    document.getElementById('ttDate').textContent = `${item.date} (${tfTag})${lockBadge}`;
    document.getElementById('ttBody').innerHTML = `
      <div class="flex justify-between gap-4"><span class="text-slate-400">開盤</span><span class="${cls}">${fmtNum(item.open, 1)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">最高</span><span class="${cls}">${fmtNum(item.high, 1)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">最低</span><span class="${cls}">${fmtNum(item.low, 1)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">收盤</span><span class="${cls} font-bold">${fmtNum(item.close, 1)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">成交量</span><span class="text-amber-400">${fmtNum(item.volume)}${ttUnit}</span></div>
      <div class="border-t border-slate-800 pt-1 mt-1 flex justify-between gap-2 text-[11px]">
        <span class="text-sky-400">DIF:${item.dif != null ? item.dif.toFixed(1) : '-'}</span>
        <span class="text-amber-400">DEM:${item.dea != null ? item.dea.toFixed(1) : '-'}</span>
        <span class="text-fuchsia-400">RSI${(state.subSlots.find(s => s.type === 'rsi')?.rsi1Period || 6)}:${item.rsi1 != null ? item.rsi1.toFixed(1) : '-'}</span>
      </div>
    `;
  } else {
    const prevBase = item.prevClose || item.price || 1;
    const chg = item.price - prevBase;
    const chgPct = prevBase ? (chg / prevBase) * 100 : 0;
    const cls = chg >= 0 ? 'text-terminal-up' : 'text-terminal-down';
    document.getElementById('ttDate').textContent = `盤中 ${item.time}${lockBadge}`;
    document.getElementById('ttBody').innerHTML = `
      <div class="flex justify-between gap-4"><span class="text-slate-400">成交價</span><span class="${cls} font-bold">${fmtNum(item.price, 1)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">均價線</span><span class="text-amber-400">${fmtNum(item.avgPrice, 1)}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">分時量</span><span class="text-slate-200">${fmtNum(item.volume)}${ttUnit}</span></div>
      <div class="flex justify-between gap-4"><span class="text-slate-400">RSI(${(state.subSlots.find(s => s.type === 'rsi')?.rsi1Period || 6)})</span><span class="text-fuchsia-400">${item.rsi1 != null ? item.rsi1.toFixed(1) : '-'}</span></div>
    `;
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
      if (state.layoutEditMode && typeof toggleLayoutEditMode === 'function') {
        toggleLayoutEditMode(false);
      }
      closeStockContextMenu();
      closeScreenerCondModal();
      if (state.drawPendingPoint || state.drawDragState) {
        state.drawPendingPoint = null;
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

  // 個股切換（同步更新查詢暫存排序）
  document.getElementById('stockSelector').addEventListener('change', async (e) => {
    state.currentStockId = e.target.value;
    pushQueryHistory(state.currentStockId);
    await loadStockData(state.currentStockId);
    document.getElementById('timeSlider').value = 100;
    updateHeaderAndSidePanels();
    renderAllCharts();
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

  const handlePointerMove = (clientX, forceUpdate = false) => {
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
      tooltip.classList.add('hidden');
      renderMainFinancialChart();
      return;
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
      if (state.chartMode === 'kline') {
        const fullIdx = startIdx + idx;
        const pinLatest = fullIdx === state.klineData.length - 1;
        state.crosshairAnchor = { mode: 'kline', date: item.date, fullIdx, pinLatest };
      } else {
        const pinLatest = idx === state.intradayData.length - 1;
        state.crosshairAnchor = { mode: 'intraday', time: item.time, idx, pinLatest };
      }
      updateCrosshairTooltipUI(item, relX, plotW, padRight);
    }
    renderMainFinancialChart();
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
  mainCanvas.addEventListener('mousedown', (e) => {
    if (state.hoverChartSplitter !== null) {
      e.preventDefault();
      state.activeChartSplitter = state.hoverChartSplitter;
      state.hoverIndex = null;
      tooltip.classList.add('hidden');
    }
  });
  window.addEventListener('mousemove', (e) => {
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
    renderMainFinancialChart();
  });
  window.addEventListener('mouseup', () => {
    if (state.activeChartSplitter !== null) {
      state.activeChartSplitter = null;
      localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
      renderMainFinancialChart();
    }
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
        tooltip.classList.add('hidden');
        renderMainFinancialChart();
      }
      return;
    }
    handlePointerMove(e.clientX);
  });
  mainCanvas.addEventListener('mouseleave', () => {
    state.hoverChartSplitter = null;
    if (!flagshipTagDragState) state.hoveredFlagshipTagKey = null;
    mainCanvas.style.cursor = 'crosshair';
    if (!state.crosshairLocked) {
      state.hoverIndex = null;
      tooltip.classList.add('hidden');
    }
    renderMainFinancialChart();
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
    const dateToFullIdx = new Map();
    for (let i = 0; i < fullArr.length; i++) dateToFullIdx.set(fullArr[i].date, i);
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
    const fullArr = state.klineData || [];
    const dateToFullIdx = new Map();
    for (let i = 0; i < fullArr.length; i++) dateToFullIdx.set(fullArr[i].date, i);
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
    const list = state.chartDrawings[getDrawingKey()] || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      const x1 = toX(item.date1, item.idx1), y1 = toY(item.price1);
      const sz = Math.max(8, Number(item.size) || 18);
      if (item.type === 'trendline') {
        const x2 = toX(item.date2, item.idx2), y2 = toY(item.price2);
        if (Math.hypot(relX - x1, relY - y1) <= 9) return { item, handle: 'p1' };
        if (Math.hypot(relX - x2, relY - y2) <= 9) return { item, handle: 'p2' };
        let hx1 = x1, hy1 = y1, hx2 = x2, hy2 = y2;
        if (item.extendBoth) {
          const ext = getExtendedTrendCoords(x1, y1, x2, y2, sc.padLeft, sc.padLeft + sc.plotW, sc.mainTop, sc.mainTop + sc.mainH);
          hx1 = ext.ex1; hy1 = ext.ey1; hx2 = ext.ex2; hy2 = ext.ey2;
        }
        if (distSeg(relX, relY, hx1, hy1, hx2, hy2) <= 8) return { item, handle: 'move' };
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
    if (cInp && item.color) { cInp.value = item.color; state.drawColor = item.color; }
    if (wInp && item.lineWidth) { wInp.value = item.lineWidth; state.drawLineWidth = item.lineWidth; }
    if (dInp) {
      const ds = item.dashStyle || 'solid';
      dInp.value = ds;
      state.drawDashStyle = ds;
    }
    if (sInp && item.size) { sInp.value = item.size; state.drawShapeSize = item.size; }
  };

  mainCanvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || state.hoverChartSplitter !== null) return;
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
    // 在非兩點斜線的第二點狀態下，滑鼠點擊已畫好的圖形即可直接選取、即時預覽修改與拖曳/縮放
    const isPendingSecondLinePt = state.drawTool === 'trendline' && state.drawPendingPoint;
    if (!isPendingSecondLinePt) {
      const hit = hitTestDrawing(pt.relX, pt.relY);
      if (hit) {
        state.selectedDrawingId = hit.item.id;
        syncInputsToItem(hit.item);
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
          origEnd: state.viewEndIndex,
          moved: false,
          wasSelectingDrawing: hadSel,
        };
      } else if (!hadSel && state.crosshairEnabled) {
        state.crosshairLocked = !state.crosshairLocked;
        handlePointerMove(e.clientX, true);
      }
      return;
    }
    if (state.drawTool === 'trendline') {
      if (!state.drawPendingPoint) {
        state.drawDragState = {
          mode: 'create_line',
          startPt: pt,
          draftItem: {
            id: Date.now(), type: 'trendline',
            date1: pt.date, idx1: pt.idx, price1: pt.price,
            date2: pt.date, idx2: pt.idx, price2: pt.price,
            color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
          },
        };
      } else {
        const newItem = {
          id: Date.now(), type: 'trendline',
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
    if (['circle', 'square', 'arrow_up', 'arrow_down'].includes(state.drawTool)) {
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
    if (state.drawTool !== 'pointer') {
      e.preventDefault();
      if (state.drawPendingPoint || state.drawDragState) {
        state.drawPendingPoint = null;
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
      } else if (ds.mode === 'move') {
        const dIdx = pt.idx - ds.startPt.idx;
        const dPrice = pt.price - ds.startPt.price;
        const ni1 = clampIdx((ds.orig.idx1 ?? 0) + dIdx);
        ds.item.idx1 = ni1;
        ds.item.date1 = fullArr[ni1]?.date || ds.orig.date1;
        ds.item.price1 = ds.orig.price1 + dPrice;
        if (ds.item.type === 'trendline' || (ds.item.type === 'square' && ds.orig.price2 !== undefined)) {
          const ni2 = clampIdx((ds.orig.idx2 ?? 0) + dIdx);
          ds.item.idx2 = ni2;
          ds.item.date2 = fullArr[ni2]?.date || ds.orig.date2;
          ds.item.price2 = ds.orig.price2 + dPrice;
        }
      }
      renderMainFinancialChart();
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
        renderMainFinancialChart();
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
      renderMainFinancialChart();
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
      renderMainFinancialChart();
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
        handlePointerMove(ps.startX, true);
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
      handlePointerMove(e.clientX);
    }
  }, { passive: false });
  let touchStartMeta = null;
  mainCanvas.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartMeta = { x: t.clientX, y: t.clientY, ts: Date.now(), moved: false, mouseDownSent: false };
    const rect = mainCanvas.getBoundingClientRect();
    const relY = t.clientY - rect.top;
    for (let i = 0; i < (state.chartSplitYs || []).length; i++) {
      if (Math.abs(relY - state.chartSplitYs[i]) <= 12) {
        state.activeChartSplitter = i;
        e.preventDefault();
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
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    if (touchStartMeta && Math.hypot(t.clientX - touchStartMeta.x, t.clientY - touchStartMeta.y) > 6) {
      touchStartMeta.moved = true;
    }
    if (state.activeChartSplitter !== null || flagshipTagDragState || state.drawDragState || state.drawTool !== 'pointer') {
      e.preventDefault();
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: t.clientX, clientY: t.clientY }));
      mainCanvas.dispatchEvent(new MouseEvent('mousemove', { clientX: t.clientX, clientY: t.clientY }));
      return;
    }
    if (touchStartMeta) {
      const dx = Math.abs(t.clientX - touchStartMeta.x);
      const dy = Math.abs(t.clientY - touchStartMeta.y);
      if (dx >= dy) {
        handlePointerMove(t.clientX);
      }
    } else {
      handlePointerMove(t.clientX);
    }
  }, { passive: false });
  mainCanvas.addEventListener('touchend', () => {
    if (state.activeChartSplitter !== null || flagshipTagDragState || state.drawDragState) {
      window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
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
      const isNight = arr.some(d => {
        const hh = parseInt(String(d.time || '09').slice(0, 2), 10);
        return hh >= 15 || hh < 6;
      });
      const span = isNight ? 840 : 270;
      const targetMin = (relX / plotW) * span;
      let bestIdx = 0, bestDist = Infinity;
      for (let i = 0; i < arr.length; i++) {
        const parts = String(arr[i].time || '09:00').split(':');
        const totalM = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
        const m = isNight ? (totalM >= 900 ? totalM - 900 : totalM + 540) : (totalM - 540);
        const d = Math.abs(m - targetMin);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      }
      state.rightIntradayHoverIdx = bestIdx;
      renderRightIntradayChart();
    };
    rightIntraCanvas.addEventListener('mousemove', (e) => handleRightIntraPointer(e.clientX));
    rightIntraCanvas.addEventListener('mouseleave', () => {
      state.rightIntradayHoverIdx = null;
      renderRightIntradayChart();
    });
    rightIntraCanvas.addEventListener('touchmove', (e) => {
      if (e.touches.length > 0) handleRightIntraPointer(e.touches[0].clientX);
    }, { passive: true });
    rightIntraCanvas.addEventListener('touchend', () => {
      state.rightIntradayHoverIdx = null;
      renderRightIntradayChart();
    });
  }

  // 三大法人圖表懸停
  const instCanvas = document.getElementById('institutionalCanvas');
  instCanvas.addEventListener('mousemove', (e) => {
    const rect = instCanvas.getBoundingClientRect();
    const padL = 6, padR = 46;
    const plotW = rect.width - padL - padR;
    const relX = e.clientX - rect.left - padL;
    if (relX < 0 || relX > plotW) {
      state.instHoverIdx = null;
    } else {
      state.instHoverIdx = Math.min(19, Math.max(0, Math.floor((relX / plotW) * 20)));
    }
    renderInstitutionalChart();
  });
  instCanvas.addEventListener('mouseleave', () => {
    state.instHoverIdx = null;
    renderInstitutionalChart();
  });

  // 融資融券圖表懸停
  const marginCanvas = document.getElementById('marginCanvas');
  marginCanvas.addEventListener('mousemove', (e) => {
    const rect = marginCanvas.getBoundingClientRect();
    const padL = 6, padR = 46;
    const plotW = rect.width - padL - padR;
    const relX = e.clientX - rect.left - padL;
    if (relX < 0 || relX > plotW) {
      state.marginHoverIdx = null;
      document.getElementById('marginHoverInfo').textContent = '近20日餘額變化 (懸停檢視)';
    } else {
      state.marginHoverIdx = Math.min(19, Math.max(0, Math.floor((relX / plotW) * 20)));
    }
    renderMarginChart();
  });
  marginCanvas.addEventListener('mouseleave', () => {
    state.marginHoverIdx = null;
    document.getElementById('marginHoverInfo').textContent = '近20日餘額變化 (懸停檢視)';
    renderMarginChart();
  });

  // 三率圖表懸停
  const profitCanvas = document.getElementById('profitCanvas');
  profitCanvas.addEventListener('mousemove', (e) => {
    const rect = profitCanvas.getBoundingClientRect();
    const cfg = state.stockMeta;
    if (!cfg || !cfg.quarters || !cfg.quarters.length) return;
    const padL = 10, padR = 38;
    const plotW = rect.width - padL - padR;
    const relX = e.clientX - rect.left - padL;
    const idx = Math.min(cfg.quarters.length - 1, Math.max(0, Math.round((relX / plotW) * (cfg.quarters.length - 1))));
    state.profitHoverIdx = idx;
    document.getElementById('profitHoverInfo').innerHTML =
      `<span class="text-white font-bold">${cfg.quarters[idx]}</span> 毛:${cfg.grossMargin[idx]}% 營:${cfg.opMargin[idx]}% 淨:${cfg.netMargin[idx]}%`;
    renderProfitabilityChart();
  });
  profitCanvas.addEventListener('mouseleave', () => {
    state.profitHoverIdx = null;
    document.getElementById('profitHoverInfo').textContent = '懸停查看各季';
    renderProfitabilityChart();
  });

  window.addEventListener('resize', () => {
    applyLayoutRatios();
    renderAllCharts();
  });
  window.addEventListener('orientationchange', () => {
    setTimeout(() => {
      applyLayoutRatios();
      renderAllCharts();
    }, 180);
  });
  window.addEventListener('beforeunload', () => {
    try {
      localStorage.setItem('last_view_stock_v1', state.currentStockId);
      localStorage.setItem('last_chart_mode_v1', state.chartMode);
      localStorage.setItem('last_crosshair_enabled_v1', String(state.crosshairEnabled));
      const offset = Math.max(0, (state.klineData?.length || 0) - (state.viewEndIndex || 0));
      localStorage.setItem('last_view_end_offset_v1', String(offset));
    } catch (_e) {}
  });
}
