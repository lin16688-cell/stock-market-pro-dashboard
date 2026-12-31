/* Module: 11-split-panes.js — Multi-Window Split Chart Manager (Primary Protection, Customizable Borders, Isolated Child Panes, Optional Sync) */

const SPLIT_PANE_CFG_KEY = 'chart_split_panes_cfg_v1';
const SPLIT_MAX_PANES = 4;
const SPLIT_PANE_RUNTIME_VER = '20261231a';
const SPLIT_MSG_ORIGIN = (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null')
  ? window.location.origin
  : '*';

const SPLIT_BORDER_STYLES = [
  { value: 'solid',  label: '實線 (solid)' },
  { value: 'dashed', label: '虛線 (dashed)' },
  { value: 'dotted', label: '點線 (dotted)' },
  { value: 'double', label: '雙線 (double)' },
];

const SPLIT_COLOR_SWATCHES = ['#FF2D2D', '#1E88E5', '#F59E0B', '#06B6D4', '#10B981', '#A855F7', '#F43F5E', '#E2E8F0'];

function getDefaultPrimaryBorder() {
  return { color: '#FF2D2D', width: 3, style: 'solid' };
}

function getDefaultChildBorder() {
  return { color: '#1E88E5', width: 3, style: 'solid' };
}

function normalizeSplitBorder(raw, isPrimary = false) {
  const def = isPrimary ? getDefaultPrimaryBorder() : getDefaultChildBorder();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const color = /^#[0-9a-f]{6}$/i.test(String(s.color || '').trim()) ? String(s.color).trim() : def.color;
  const wNum = Number(s.width);
  const width = Number.isFinite(wNum) ? Math.max(1, Math.min(8, Math.round(wNum))) : def.width;
  const style = ['solid', 'dashed', 'dotted', 'double'].includes(s.style) ? s.style : def.style;
  return { color, width, style };
}

function getDefaultSplitPaneCfg() {
  return {
    layout: 'horizontal',          // 'horizontal' | 'vertical' | 'grid'
    showBorderWhenSingle: false,   // 單視窗預設不顯示外框
    sync: {
      stock: false,                // 預設獨立，可選同步標的
      timeframe: false,            // 預設獨立，可選同步週期
      crosshair: false,            // 預設獨立，可選同步十字線
    },
    sizes: {},                     // 各排列與視窗數量組合之自由拖曳比例 { "horizontal_2": { cols:[50,50], rows:[100] } }
    panes: [
      {
        id: 'primary',
        isPrimary: true,           // 基礎主視窗保護旗標：不可刪除或關閉
        label: '主視窗',
        border: getDefaultPrimaryBorder(),
      },
    ],
  };
}

function _normalizeRatioArray(arr, count) {
  if (count <= 1) return [100];
  const eq = Array.from({ length: count }, () => Number((100 / count).toFixed(2)));
  if (!Array.isArray(arr) || arr.length !== count) return eq;
  const nums = arr.map(v => Number(v));
  if (nums.some(v => !Number.isFinite(v) || v < 10)) return eq;
  const sum = nums.reduce((a, b) => a + b, 0);
  if (sum <= 0) return eq;
  return nums.map(v => Number(((v / sum) * 100).toFixed(2)));
}

function _getSplitGridDims(layout, total) {
  if (total <= 1) return { cols: 1, rows: 1 };
  if (layout === 'vertical') return { cols: 1, rows: total };
  if (layout === 'grid' && total >= 3) return { cols: 2, rows: 2 };
  const cols = total <= 2 ? 2 : (total === 3 ? 3 : 2);
  const rows = total <= 3 ? 1 : 2;
  return { cols, rows };
}

function _getSplitSizeBucketKey(layout, total) {
  return `${layout}_${total}`;
}

function _getSplitTrackSizes(cfg) {
  const total = cfg.panes.length;
  const { cols, rows } = _getSplitGridDims(cfg.layout, total);
  const key = _getSplitSizeBucketKey(cfg.layout, total);
  const raw = (cfg.sizes && typeof cfg.sizes === 'object') ? cfg.sizes[key] : null;
  return {
    cols,
    rows,
    key,
    colSizes: _normalizeRatioArray(raw?.cols, cols),
    rowSizes: _normalizeRatioArray(raw?.rows, rows),
  };
}

function _applySplitGridTemplates(container, colSizes, rowSizes) {
  const splitterPx = 8;
  if (colSizes.length <= 1) {
    container.style.gridTemplateColumns = 'minmax(0, 1fr)';
  } else {
    const minW = colSizes.length >= 3 ? 130 : 160;
    container.style.gridTemplateColumns = colSizes
      .map(pct => `minmax(${minW}px, ${pct}fr)`)
      .join(` ${splitterPx}px `);
  }
  if (rowSizes.length <= 1) {
    container.style.gridTemplateRows = 'minmax(0, 1fr)';
  } else {
    const minH = rowSizes.length >= 3 ? 110 : 140;
    container.style.gridTemplateRows = rowSizes
      .map(pct => `minmax(${minH}px, ${pct}fr)`)
      .join(` ${splitterPx}px `);
  }
}

function resetSplitPaneSizes() {
  if (isSplitChildWindow()) return;
  const cfg = getSplitPaneCfg();
  const key = _getSplitSizeBucketKey(cfg.layout, cfg.panes.length);
  if (cfg.sizes && typeof cfg.sizes === 'object') {
    delete cfg.sizes[key];
  }
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  if (typeof showActionToast === 'function') showActionToast('已還原各視窗均分大小');
}

function normalizeSplitPaneCfg(raw) {
  const def = getDefaultSplitPaneCfg();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const layout = ['horizontal', 'vertical', 'grid'].includes(s.layout) ? s.layout : def.layout;
  const sync = {
    stock: Boolean(s.sync?.stock),
    timeframe: Boolean(s.sync?.timeframe),
    crosshair: Boolean(s.sync?.crosshair),
  };
  const rawPanes = Array.isArray(s.panes) ? s.panes : [];
  const primaryRaw = rawPanes.find(p => p && (p.isPrimary || p.id === 'primary')) || {};
  const primaryPane = {
    id: 'primary',
    isPrimary: true,
    label: String(primaryRaw.label || '主視窗'),
    border: normalizeSplitBorder(primaryRaw.border, true),
  };
  const childPanes = rawPanes
    .filter(p => p && !p.isPrimary && p.id && p.id !== 'primary')
    .slice(0, SPLIT_MAX_PANES - 1)
    .map((p, idx) => ({
      id: String(p.id),
      isPrimary: false,
      label: String(p.label || `視窗 ${idx + 2}`),
      stock: p.stock ? String(p.stock) : '',
      timeframe: p.timeframe ? String(p.timeframe) : '',
      border: normalizeSplitBorder(p.border, false),
    }));
  const rawSizes = (s.sizes && typeof s.sizes === 'object' && !Array.isArray(s.sizes)) ? s.sizes : {};
  const sizes = {};
  Object.keys(rawSizes).forEach((k) => {
    const entry = rawSizes[k];
    if (entry && typeof entry === 'object') {
      sizes[k] = {
        cols: Array.isArray(entry.cols) ? entry.cols.map(Number).filter(Number.isFinite) : [],
        rows: Array.isArray(entry.rows) ? entry.rows.map(Number).filter(Number.isFinite) : [],
      };
    }
  });
  return {
    layout,
    showBorderWhenSingle: Boolean(s.showBorderWhenSingle),
    sync,
    sizes,
    panes: [primaryPane, ...childPanes],
  };
}

function isSplitChildWindow() {
  try {
    return new URLSearchParams(window.location.search).get('splitPane') === '1';
  } catch (_e) {
    return false;
  }
}

function getSplitPaneCfg() {
  if (!state.splitPaneCfg) {
    try {
      const saved = JSON.parse(localStorage.getItem(SPLIT_PANE_CFG_KEY) || 'null');
      state.splitPaneCfg = normalizeSplitPaneCfg(saved);
    } catch (_e) {
      state.splitPaneCfg = getDefaultSplitPaneCfg();
    }
  }
  return state.splitPaneCfg;
}

function saveSplitPaneCfg(nextCfg) {
  state.splitPaneCfg = normalizeSplitPaneCfg(nextCfg);
  try {
    localStorage.setItem(SPLIT_PANE_CFG_KEY, JSON.stringify(state.splitPaneCfg));
  } catch (_e) {}
}

function _buildChildPaneUrl(pane) {
  const url = new URL(window.location.href);
  url.searchParams.set('splitPane', '1');
  url.searchParams.set('paneId', pane.id);
  const initStock = pane.stock || state.currentStockId || 'TAIEX';
  const initTf = pane.timeframe || state.klineTimeframe || '1D';
  url.searchParams.set('initStock', initStock);
  url.searchParams.set('initTf', initTf);
  if (state.bridgeUrl) url.searchParams.set('bridge', state.bridgeUrl);
  url.searchParams.set('_sv', SPLIT_PANE_RUNTIME_VER);
  return url.toString();
}

function _applyPaneBorderStyle(el, borderCfg, shouldShow, isActive = false) {
  if (!el) return;
  if (!shouldShow) {
    el.style.border = '';
    el.style.boxShadow = '';
    el.style.zIndex = '';
    return;
  }
  const b = normalizeSplitBorder(borderCfg, el.id === 'primaryChartPane');
  const effW = isActive ? Math.min(10, b.width + 2) : b.width;
  el.style.border = `${effW}px ${b.style} ${b.color}`;
  if (isActive) {
    // 作用中視窗：外框加粗＋內外雙層螢光燈光暈（高辨識度）
    el.style.boxShadow = `0 0 8px ${b.color}, 0 0 18px ${b.color}cc, 0 0 32px ${b.color}77, inset 0 0 10px ${b.color}99, inset 0 0 2px rgba(255,255,255,0.85)`;
    el.style.zIndex = '6';
  } else {
    el.style.boxShadow = `inset 0 0 0 1px rgba(255,255,255,0.06), 0 0 8px ${b.color}28`;
    el.style.zIndex = '1';
  }
}

function getActiveSplitPaneId() {
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length <= 1) return 'primary';
  const cur = state.activeSplitPaneId || 'primary';
  return cfg.panes.some(p => p.id === cur) ? cur : 'primary';
}

function setActiveSplitPane(paneId, silent = false) {
  if (isSplitChildWindow()) return;
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length <= 1) {
    state.activeSplitPaneId = 'primary';
    return;
  }
  const nextId = cfg.panes.some(p => p.id === paneId) ? paneId : 'primary';
  const changed = state.activeSplitPaneId !== nextId;
  state.activeSplitPaneId = nextId;

  const showBorders = true;
  const primaryPaneEl = document.getElementById('primaryChartPane');
  if (primaryPaneEl) {
    _applyPaneBorderStyle(primaryPaneEl, cfg.panes[0].border, showBorders, nextId === 'primary');
    const pBadge = document.getElementById('primaryPaneActiveTag');
    if (pBadge) pBadge.classList.toggle('hidden', nextId !== 'primary');
  }
  cfg.panes.forEach((pane) => {
    if (pane.isPrimary) return;
    const paneEl = document.querySelector(`#chartSplitContainer [data-split-child-pane="${pane.id}"]`);
    if (paneEl) {
      _applyPaneBorderStyle(paneEl, pane.border, showBorders, nextId === pane.id);
      const tag = paneEl.querySelector(`[data-pane-active-tag="${pane.id}"]`);
      if (tag) tag.classList.toggle('hidden', nextId !== pane.id);
    }
  });
  if (changed && !silent && typeof showActionToast === 'function') {
    const target = cfg.panes.find(p => p.id === nextId);
    showActionToast(nextId === 'primary'
      ? '已切換作用視窗：主視窗（點選個股將套用至主視窗）'
      : `已切換作用視窗：${target?.label || nextId}（點選任意個股將直接切換此新視窗）`);
  }
}

function routeStockSelectionToActiveSplitPane(code, market = '', name = '') {
  if (isSplitChildWindow()) return false;
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length <= 1 || cfg.sync.stock) return false;
  const activeId = getActiveSplitPaneId();
  if (!activeId || activeId === 'primary') return false;
  switchSplitChildStock(activeId, code, market, name);
  const pane = cfg.panes.find(p => p.id === activeId);
  const info = state.marketByCode?.[code] || {};
  const dispName = name || info.name || '';
  if (typeof showActionToast === 'function') {
    showActionToast(`已切換「${pane?.label || activeId}」個股：${code}${dispName && dispName !== code ? ' ' + dispName : ''}`);
  }
  return true;
}

function _notifyAllChildPanes(msg, excludePaneId = '') {
  document.querySelectorAll('#chartSplitContainer iframe[data-split-iframe]').forEach((ifr) => {
    if (excludePaneId && ifr.dataset.splitIframe === excludePaneId) return;
    try {
      ifr.contentWindow?.postMessage(msg, SPLIT_MSG_ORIGIN);
    } catch (_e) {}
  });
}

let _lastSplitLiveSnapTs = 0;
function broadcastSplitLiveSnapshot(payload) {
  if (isSplitChildWindow() || !payload) return;
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length <= 1) return;
  const now = Date.now();
  if (now - _lastSplitLiveSnapTs < 450) return;
  _lastSplitLiveSnapTs = now;
  _notifyAllChildPanes({ type: 'SPLIT_LIVE_SNAPSHOT', payload });
}

function broadcastSplitSyncStock(code, market, name) {
  if (isSplitChildWindow()) return;
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length <= 1 || !cfg.sync.stock) return;
  state._splitPendingStockByPane = state._splitPendingStockByPane || {};
  cfg.panes.forEach((p) => {
    if (p.isPrimary) return;
    state._splitPendingStockByPane[p.id] = { code, market: market || '', name: name || code };
    const inp = document.querySelector(`#chartSplitContainer input[data-pane-stock-input="${p.id}"]`);
    if (inp && inp.value !== code) inp.value = code;
  });
  _notifyAllChildPanes({ type: 'SPLIT_SYNC_STOCK', code, market, name });
}

function broadcastSplitSyncTimeframe(tf) {
  if (isSplitChildWindow()) return;
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length <= 1 || !cfg.sync.timeframe) return;
  _notifyAllChildPanes({ type: 'SPLIT_SYNC_TF', tf });
}

function _findNearestKlineIndexByDate(arr, targetDate) {
  if (!Array.isArray(arr) || !arr.length || !targetDate) return -1;
  const target = String(targetDate);
  // 1. O(1) 精準日期雜湊查找
  if (typeof DashboardCore !== 'undefined' && DashboardCore.getKlineDateIndexMap) {
    const map = DashboardCore.getKlineDateIndexMap(arr);
    if (map && map.has(target)) return map.get(target);
  }
  // 2. 二分搜尋最接近之日期/時間（跨不同週期或少數缺棒時仍能流暢對齊）
  let lo = 0, hi = arr.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const d = String(arr[mid]?.date || '');
    if (d === target) return mid;
    if (d < target) lo = mid + 1;
    else hi = mid - 1;
  }
  const candA = Math.min(arr.length - 1, Math.max(0, hi));
  const candB = Math.min(arr.length - 1, Math.max(0, lo));
  if (candA === candB) return candA;
  // 若僅日期前 10 碼相同（例如日K對分K），優先選同日最後一根或最接近棒
  const tDay = target.slice(0, 10);
  if (String(arr[candA]?.date || '').slice(0, 10) === tDay) return candA;
  if (String(arr[candB]?.date || '').slice(0, 10) === tDay) return candB;
  return candA;
}

function _applyIncomingSplitCrosshair(dateStr) {
  if (state.crosshairLocked) return;
  const arr = state.klineData || [];
  if (!dateStr) {
    if (state.hoverIndex !== null) {
      state.hoverIndex = null;
      state.hoverY = null;
      const tt = document.getElementById('crosshairTooltip');
      if (tt) tt.classList.add('hidden');
      if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
      else if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
    }
    return;
  }
  const idx = _findNearestKlineIndexByDate(arr, dateStr);
  if (idx < 0) return;
  const sc = state.lastMainScale;
  const startIdx = sc ? sc.startIdx : Math.max(0, (state.viewEndIndex || arr.length) - (state.visibleCount || arr.length));
  const dataLen = sc ? sc.dataLen : Math.max(0, Math.min(arr.length, state.viewEndIndex || arr.length) - startIdx);
  const relIdx = idx - startIdx;
  if (relIdx < 0 || relIdx >= dataLen) {
    if (state.hoverIndex !== null) {
      state.hoverIndex = null;
      state.hoverY = null;
      if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
      else if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
    }
    return;
  }
  if (state.hoverIndex === relIdx && state.hoverY === null) return;
  state._applyingSplitSyncCrosshair = true;
  state.hoverIndex = relIdx;
  state.hoverY = null;
  if (typeof scheduleMainChartRender === 'function') scheduleMainChartRender();
  else if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
  requestAnimationFrame(() => { state._applyingSplitSyncCrosshair = false; });
}

let _lastSplitCrosshairDate = null;
let _splitCrosshairRaf = 0;
let _pendingSplitCrosshairDate = null;
function broadcastSplitSyncCrosshair(dateStr) {
  if (state._applyingSplitSyncCrosshair) return;
  const d = String(dateStr || '');
  if (d === _lastSplitCrosshairDate) return;
  _pendingSplitCrosshairDate = d;
  if (_splitCrosshairRaf) return;
  _splitCrosshairRaf = requestAnimationFrame(() => {
    _splitCrosshairRaf = 0;
    const sendDate = _pendingSplitCrosshairDate;
    if (sendDate === _lastSplitCrosshairDate) return;
    _lastSplitCrosshairDate = sendDate;
    if (isSplitChildWindow()) {
      try {
        window.parent?.postMessage({
          type: 'SPLIT_CHILD_CROSSHAIR',
          paneId: window.__SPLIT_PANE_ID || '',
          date: sendDate,
        }, window.location.origin);
      } catch (_e) {}
      return;
    }
    const cfg = getSplitPaneCfg();
    if (cfg.panes.length <= 1 || !cfg.sync.crosshair) return;
    _notifyAllChildPanes({ type: 'SPLIT_SYNC_CROSSHAIR', date: sendDate });
  });
}

// 子視窗十字說明卡傳送至父視窗全視窗浮動層（不侷限於子視窗 iframe 邊界內）
let _lastSentChildTtHtml = '';
function syncSplitChildTooltipToParent(payload) {
  if (!isSplitChildWindow()) return;
  try {
    const msg = {
      type: 'SPLIT_CHILD_TOOLTIP',
      paneId: window.__SPLIT_PANE_ID || 'child',
      stockId: state.currentStockId || '',
      visible: Boolean(payload?.visible),
      locked: Boolean(payload?.locked),
      collapsed: Boolean(payload?.collapsed),
      dateText: payload?.dateText || '',
      relX: Number(payload?.relX || 0),
      plotW: Number(payload?.plotW || 0),
      padRight: Number(payload?.padRight || 0),
    };
    if (msg.visible && typeof payload?.bodyHtml === 'string') {
      if (payload.bodyHtml !== _lastSentChildTtHtml || payload.forceBody) {
        _lastSentChildTtHtml = payload.bodyHtml;
        msg.bodyHtml = payload.bodyHtml;
      }
    } else if (!msg.visible) {
      _lastSentChildTtHtml = '';
    }
    window.parent?.postMessage(msg, SPLIT_MSG_ORIGIN);
  } catch (_e) {}
}

function _removeSplitChildPortalTooltip(paneId) {
  if (!paneId) return;
  const el = document.getElementById(`splitChildTooltip_${paneId}`);
  if (el) el.remove();
}

function _getOrCreateSplitChildPortalTooltip(paneId) {
  const domId = `splitChildTooltip_${paneId}`;
  let el = document.getElementById(domId);
  if (el) return el;

  const cfg = getSplitPaneCfg();
  const pane = cfg.panes.find(p => p.id === paneId);
  const paneColor = pane?.border?.color || '#1E88E5';
  const paneLabel = pane?.label || paneId;
  const posKey = `split_child_tooltip_pos_${paneId}_v1`;

  el = document.createElement('div');
  el.id = domId;
  el.dataset.splitPortalTooltip = paneId;
  el.className = 'hidden fixed z-[9982] bg-[#0b0e14] border rounded-lg p-2 sm:p-2.5 text-[11px] sm:text-xs font-mono shadow-2xl space-y-1 min-w-[225px] sm:min-w-[285px] max-w-[330px] sm:max-w-[395px] max-h-[calc(100vh-16px)] overflow-y-auto';
  el.style.borderColor = paneColor;
  el.style.boxShadow = `0 14px 36px rgba(0,0,0,0.82), 0 0 0 1px ${paneColor}66`;
  el.innerHTML = `
    <div data-pt-header="1" title="按住拖曳全視窗自由移動（不侷限於分割子視窗內；雙擊還原預設位置）" class="flex items-center justify-between gap-2 border-b border-terminal-border pb-1 mb-1 cursor-move select-none touch-none">
      <div class="flex items-center gap-1.5 min-w-0">
        <span data-pt-dot="1" class="w-2 h-2 rounded-full shrink-0" style="background:${paneColor}"></span>
        <span data-pt-pane-lbl="1" class="px-1 py-0.2 rounded bg-slate-800 text-[9.5px] font-bold text-sky-200 border border-sky-500/40 shrink-0">${paneLabel}</span>
        <div data-pt-date="1" class="text-slate-200 font-bold truncate"></div>
      </div>
      <div class="flex items-center gap-1 shrink-0 pointer-events-auto">
        <button type="button" data-pt-collapse="1" title="收合／展開說明內容" class="px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-[10px] leading-none cursor-pointer">▾收合</button>
        <button type="button" data-pt-close="1" title="關閉說明並解除十字固定" class="px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-rose-600/80 text-slate-300 hover:text-white border border-slate-700 text-[10px] leading-none cursor-pointer">✕</button>
      </div>
    </div>
    <div data-pt-body="1" class="space-y-0.5 tabular-nums"></div>
  `;
  document.body.appendChild(el);

  const sendActionToChild = (action) => {
    const ifr = document.querySelector(`#chartSplitContainer iframe[data-split-iframe="${paneId}"]`);
    try {
      ifr?.contentWindow?.postMessage({ type: 'SPLIT_TOOLTIP_ACTION', action }, SPLIT_MSG_ORIGIN);
    } catch (_e) {}
  };
  el.querySelector('[data-pt-collapse]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    sendActionToChild('toggle_collapse');
  });
  el.querySelector('[data-pt-close]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    el.classList.add('hidden');
    sendActionToChild('close_unlock');
  });

  const headerEl = el.querySelector('[data-pt-header]');
  let dragState = null;
  const setAllIframesPE = (enabled) => {
    document.querySelectorAll('#chartSplitContainer iframe[data-split-iframe]').forEach((ifr) => {
      ifr.style.pointerEvents = enabled ? '' : 'none';
    });
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target && e.target.closest('button, a, input, select, textarea')) return;
    const onHeader = Boolean(e.target && e.target.closest('[data-pt-header]'));
    if (e.pointerType !== 'mouse' && !onHeader) return;
    const r = el.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: r.left,
      startTop: r.top,
      moved: false,
      captureEl: onHeader ? headerEl : el,
    };
    e.stopPropagation();
    setAllIframesPE(false);
    try { dragState.captureEl.setPointerCapture(e.pointerId); } catch (_e) {}
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < 3) return;
    dragState.moved = true;
    e.preventDefault();
    e.stopPropagation();
    const maxX = Math.max(4, window.innerWidth - Math.max(el.offsetWidth, 120) - 4);
    const maxY = Math.max(4, window.innerHeight - Math.min(el.offsetHeight || 80, 120) - 4);
    const nx = Math.round(Math.max(4, Math.min(dragState.startLeft + dx, maxX)));
    const ny = Math.round(Math.max(4, Math.min(dragState.startTop + dy, maxY)));
    el.style.right = 'auto';
    el.style.left = `${nx}px`;
    el.style.top = `${ny}px`;
    el._savedPos = { x: nx, y: ny };
  });
  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    try { dragState.captureEl.releasePointerCapture(e.pointerId); } catch (_e) {}
    dragState = null;
    setAllIframesPE(true);
    if (wasMoved && el._savedPos) {
      e.stopPropagation();
      try { localStorage.setItem(posKey, JSON.stringify(el._savedPos)); } catch (_e) {}
    }
  };
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);
  headerEl?.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    el._savedPos = null;
    try { localStorage.removeItem(posKey); } catch (_e) {}
    if (el._lastMsg) _renderSplitChildPortalTooltip(el._lastMsg);
  });

  return el;
}

function _renderSplitChildPortalTooltip(msg) {
  const paneId = String(msg?.paneId || '');
  if (!paneId) return;
  if (!msg.visible) {
    const ex = document.getElementById(`splitChildTooltip_${paneId}`);
    if (ex) ex.classList.add('hidden');
    return;
  }
  const el = _getOrCreateSplitChildPortalTooltip(paneId);
  el._lastMsg = msg;
  const cfg = getSplitPaneCfg();
  const pane = cfg.panes.find(p => p.id === paneId);
  const paneColor = pane?.border?.color || '#1E88E5';
  el.style.borderColor = paneColor;
  const dotEl = el.querySelector('[data-pt-dot]');
  if (dotEl) dotEl.style.background = paneColor;
  const lblEl = el.querySelector('[data-pt-pane-lbl]');
  if (lblEl) lblEl.textContent = `${pane?.label || paneId}${msg.stockId ? ' · ' + msg.stockId : ''}`;

  const dateEl = el.querySelector('[data-pt-date]');
  if (dateEl && dateEl.textContent !== msg.dateText) dateEl.textContent = msg.dateText || '';
  const bodyEl = el.querySelector('[data-pt-body]');
  if (bodyEl && typeof msg.bodyHtml === 'string') {
    bodyEl.innerHTML = msg.bodyHtml;
  }
  const collapsed = Boolean(msg.collapsed);
  if (bodyEl) bodyEl.classList.toggle('hidden', collapsed);
  const colBtn = el.querySelector('[data-pt-collapse]');
  if (colBtn) colBtn.textContent = collapsed ? '▸展開' : '▾收合';

  el.classList.remove('hidden');
  el.classList.toggle('pointer-events-none', !msg.locked);
  el.classList.toggle('pointer-events-auto', Boolean(msg.locked));

  // 載入已存檔的全視窗自由位置（否則自動貼齊該子視窗左右側不遮擋游標）
  const posKey = `split_child_tooltip_pos_${paneId}_v1`;
  if (el._savedPos === undefined) {
    try {
      const saved = JSON.parse(localStorage.getItem(posKey) || 'null');
      el._savedPos = (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) ? saved : null;
    } catch (_e) {
      el._savedPos = null;
    }
  }
  const maxX = Math.max(4, window.innerWidth - Math.max(el.offsetWidth, 160) - 4);
  const maxY = Math.max(4, window.innerHeight - Math.min(el.offsetHeight || 100, 140) - 4);
  if (el._savedPos && Number.isFinite(el._savedPos.x) && Number.isFinite(el._savedPos.y)) {
    el.style.right = 'auto';
    el.style.left = `${Math.round(Math.max(4, Math.min(el._savedPos.x, maxX)))}px`;
    el.style.top = `${Math.round(Math.max(4, Math.min(el._savedPos.y, maxY)))}px`;
  } else {
    const ifr = document.querySelector(`#chartSplitContainer iframe[data-split-iframe="${paneId}"]`);
    const ir = ifr ? ifr.getBoundingClientRect() : { left: 16, top: 80, right: window.innerWidth - 16, width: window.innerWidth - 32 };
    const cardW = Math.max(240, el.offsetWidth || 300);
    const putRight = Number(msg.relX) < Number(msg.plotW || 400) * 0.45;
    const rawX = putRight ? (ir.right - cardW - Number(msg.padRight || 54) - 12) : (ir.left + 12);
    const rawY = ir.top + 48;
    el.style.right = 'auto';
    el.style.left = `${Math.round(Math.max(4, Math.min(rawX, maxX)))}px`;
    el.style.top = `${Math.round(Math.max(4, Math.min(rawY, maxY)))}px`;
  }
}

// 主視窗監聽來自子視窗的雙向十字線同步與全視窗說明卡訊息（rAF 節流零卡頓）
if (typeof window !== 'undefined' && !window.__SPLIT_PARENT_CROSSHAIR_BOUND) {
  window.__SPLIT_PARENT_CROSSHAIR_BOUND = true;
  window.addEventListener('message', (evt) => {
    if (isSplitChildWindow()) return;
    if (SPLIT_MSG_ORIGIN !== '*' && evt.origin !== SPLIT_MSG_ORIGIN) return;
    const msg = evt.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SPLIT_CHILD_FOCUS' && msg.paneId) {
      setActiveSplitPane(String(msg.paneId), true);
      return;
    }
    if (msg.type === 'SPLIT_CHILD_READY' && msg.paneId) {
      const pId = String(msg.paneId);
      const pending = state._splitPendingStockByPane?.[pId];
      if (pending && pending.code) {
        delete state._splitPendingStockByPane[pId];
        const ifr = document.querySelector(`#chartSplitContainer iframe[data-split-iframe="${pId}"]`);
        try {
          ifr?.contentWindow?.postMessage({
            type: 'SPLIT_SYNC_STOCK',
            code: pending.code,
            market: pending.market || '',
            name: pending.name || pending.code,
          }, SPLIT_MSG_ORIGIN);
        } catch (_e) {}
      }
      return;
    }
    if (msg.type === 'SPLIT_CHILD_TOOLTIP') {
      _renderSplitChildPortalTooltip(msg);
      return;
    }
    if (msg.type === 'SPLIT_CHILD_TRADE_DECISION' && msg.paneId && msg.stockId && msg.decision) {
      const pId = String(msg.paneId);
      const sId = String(msg.stockId);
      const tf = String(msg.timeframe || '1D');
      state._splitPaneRuntimeState = state._splitPaneRuntimeState || {};
      const prevTf = state._splitPaneRuntimeState[pId]?.timeframe || '';
      state._splitPaneRuntimeState[pId] = { stockId: sId, timeframe: tf, updatedAt: Date.now() };
      state._liveTradeDecisionByPane = state._liveTradeDecisionByPane || {};
      state._liveTradeDecisionByPane[pId] = state._liveTradeDecisionByPane[pId] || {};
      state._liveTradeDecisionByPane[pId][`${sId}|${tf}`] = msg.decision;
      const srcPane = (typeof getEffectiveScreenerDotSourcePane === 'function') ? getEffectiveScreenerDotSourcePane() : { id: 'primary' };
      if (srcPane.id === pId) {
        if (typeof syncScreenerDotForStock === 'function') syncScreenerDotForStock(sId);
        if (prevTf && prevTf !== tf && typeof fastRefreshScreenerBuyDots === 'function') {
          fastRefreshScreenerBuyDots(true);
        }
      }
      return;
    }
    if (msg.type !== 'SPLIT_CHILD_CROSSHAIR') return;
    const cfg = getSplitPaneCfg();
    if (cfg.panes.length <= 1 || !cfg.sync.crosshair) return;
    const d = String(msg.date || '');
    _applyIncomingSplitCrosshair(d);
    _notifyAllChildPanes({ type: 'SPLIT_SYNC_CROSSHAIR', date: d }, String(msg.paneId || ''));
  });
}

function renderSplitPanesWorkspace() {
  if (isSplitChildWindow()) return;
  const container = document.getElementById('chartSplitContainer');
  const primaryPaneEl = document.getElementById('primaryChartPane');
  const primaryStripEl = document.getElementById('primaryPaneHeaderStrip');
  const removeBtn = document.getElementById('splitRemovePaneBtn');
  const addBtn = document.getElementById('splitAddPaneBtn');
  const countBadge = document.getElementById('splitPaneCountBadge');
  if (!container || !primaryPaneEl) return;

  const cfg = getSplitPaneCfg();
  const total = cfg.panes.length;
  const isSplit = total > 1;
  const showBorders = isSplit || cfg.showBorderWhenSingle;

  // 更新工具列「+視窗 / -視窗」按鈕狀態（主視窗永遠受保護，單視窗時停用 -視窗）
  if (removeBtn) {
    removeBtn.disabled = !isSplit;
    removeBtn.classList.toggle('opacity-40', !isSplit);
    removeBtn.classList.toggle('cursor-not-allowed', !isSplit);
    removeBtn.classList.toggle('cursor-pointer', isSplit);
  }
  if (addBtn) {
    const maxed = total >= SPLIT_MAX_PANES;
    addBtn.disabled = maxed;
    addBtn.classList.toggle('opacity-40', maxed);
    addBtn.classList.toggle('cursor-not-allowed', maxed);
  }
  if (countBadge) {
    countBadge.textContent = `${total}窗`;
    countBadge.classList.toggle('hidden', !isSplit);
  }

  // 主視窗保護標題條：分割模式時顯示「🔒 主視窗」與外框按鈕，絕不顯示關閉鈕
  if (primaryStripEl) {
    primaryStripEl.classList.toggle('hidden', !isSplit);
  }

  // 套用主視窗外框與點擊作用中偵測
  const primaryMeta = cfg.panes[0];
  const activeId = getActiveSplitPaneId();
  if (!isSplit) state.activeSplitPaneId = 'primary';
  if (primaryPaneEl.dataset.splitFocusBound !== '1') {
    primaryPaneEl.dataset.splitFocusBound = '1';
    primaryPaneEl.addEventListener('pointerdown', () => {
      if (getSplitPaneCfg().panes.length > 1) setActiveSplitPane('primary', true);
    }, true);
  }
  _applyPaneBorderStyle(primaryPaneEl, primaryMeta.border, showBorders, isSplit && activeId === 'primary');
  primaryPaneEl.classList.toggle('rounded-lg', isSplit);
  const pActiveTag = document.getElementById('primaryPaneActiveTag');
  if (pActiveTag) pActiveTag.classList.toggle('hidden', !(isSplit && activeId === 'primary'));

  // 套用容器排列方式（左右並排 / 上下分割 / 自動網格 + 自由拖曳分隔線調整視窗大小）
  container.classList.toggle('p-1', isSplit);
  container.classList.remove('gap-1.5');
  // 清除舊的拖曳分隔線，重新依最新視窗數建立
  container.querySelectorAll('[data-split-resizer]').forEach((n) => n.remove());

  const { cols, rows, key: sizeKey, colSizes, rowSizes } = _getSplitTrackSizes(cfg);
  if (!isSplit) {
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gridTemplateColumns = '';
    container.style.gridTemplateRows = '';
    primaryPaneEl.style.gridColumn = '';
    primaryPaneEl.style.gridRow = '';
  } else {
    container.style.display = 'grid';
    container.style.flexDirection = '';
    _applySplitGridTemplates(container, colSizes, rowSizes);
    primaryPaneEl.style.gridColumn = '1';
    primaryPaneEl.style.gridRow = '1';
  }

  // 同步子視窗 DOM（保留已存在的 iframe 避免閃爍重載，並清理已移除視窗之全視窗說明卡）
  const wantedChildIds = new Set(cfg.panes.filter(p => !p.isPrimary).map(p => p.id));
  if (state._splitPaneRuntimeState) {
    Object.keys(state._splitPaneRuntimeState).forEach(k => {
      if (!wantedChildIds.has(k)) delete state._splitPaneRuntimeState[k];
    });
  }
  if (state.instCardMode === 'screener' && state.screenerLastResult && typeof renderSmartScreenerList === 'function') {
    setTimeout(() => {
      if (state.instCardMode === 'screener' && state.screenerLastResult) renderSmartScreenerList();
    }, 0);
  }
  container.querySelectorAll('[data-split-child-pane]').forEach((node) => {
    if (!wantedChildIds.has(node.dataset.splitChildPane)) {
      _removeSplitChildPortalTooltip(node.dataset.splitChildPane);
      node.remove();
    }
  });
  document.querySelectorAll('[data-split-portal-tooltip]').forEach((el) => {
    if (!wantedChildIds.has(el.dataset.splitPortalTooltip)) el.remove();
  });

  cfg.panes.forEach((pane, paneIdx) => {
    if (pane.isPrimary) return;
    let paneEl = container.querySelector(`[data-split-child-pane="${pane.id}"]`);
    if (!paneEl) {
      paneEl = document.createElement('div');
      paneEl.dataset.splitChildPane = pane.id;
      paneEl.className = 'relative flex flex-col min-w-0 min-h-0 overflow-hidden rounded-lg bg-terminal-panel';
      paneEl.innerHTML = `
        <div class="px-2 py-0.5 bg-[#0c111b] border-b border-terminal-border/80 flex items-center justify-between gap-1.5 text-[10px] shrink-0 select-none">
          <div class="flex items-center gap-1.5 min-w-0">
            <span data-pane-dot="${pane.id}" class="w-2 h-2 rounded-full shrink-0" style="background:${pane.border.color}"></span>
            <span class="font-bold text-slate-200 shrink-0">${pane.label}</span>
            <span data-pane-active-tag="${pane.id}" class="hidden px-1.5 py-0.2 rounded bg-sky-500/25 text-sky-200 border border-sky-400/70 text-[9px] font-bold shrink-0">● 作用中</span>
            <input data-pane-stock-input="${pane.id}" type="text" value="${pane.stock || state.currentStockId || 'TAIEX'}" placeholder="輸入代號按Enter" title="輸入台股代號或 TAIEX / FITXN*1 按 Enter 即可獨立切換此視窗標的" onkeydown="if(event.key==='Enter'){ switchSplitChildStock('${pane.id}', this.value); this.blur(); }" class="w-24 bg-terminal-bg border border-terminal-border focus:border-sky-400 rounded px-1.5 py-0 text-[10px] font-mono text-sky-200 focus:outline-none" />
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="openSplitPaneModal('${pane.id}')" title="設定此分割視窗外框樣式" class="px-1.5 py-0.2 rounded bg-slate-800/90 hover:bg-slate-700 text-sky-300 border border-sky-500/40 cursor-pointer">⚙ 外框</button>
            <button type="button" onclick="removeSplitPane('${pane.id}')" title="移除此分割視窗" class="px-1.5 py-0.2 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 border border-rose-500/50 font-bold cursor-pointer">✕ 移除</button>
          </div>
        </div>
        <iframe data-split-iframe="${pane.id}" src="${_buildChildPaneUrl(pane)}" class="w-full flex-1 min-h-0 border-0 bg-terminal-bg" loading="eager"></iframe>
      `;
      paneEl.addEventListener('pointerdown', () => {
        setActiveSplitPane(pane.id, true);
      }, true);
      container.appendChild(paneEl);
    }
    if (isSplit) {
      const cIdx = paneIdx % cols;
      const rIdx = Math.floor(paneIdx / cols);
      // 3 窗 2×2 網格時，第 3 窗橫跨底列全寬避免右下空白
      if (cols === 2 && rows === 2 && total === 3 && paneIdx === 2) {
        paneEl.style.gridColumn = '1 / -1';
        paneEl.style.gridRow = '3';
      } else {
        paneEl.style.gridColumn = String(cIdx * 2 + 1);
        paneEl.style.gridRow = String(rIdx * 2 + 1);
      }
    } else {
      paneEl.style.gridColumn = '';
      paneEl.style.gridRow = '';
    }
    const dot = paneEl.querySelector(`[data-pane-dot="${pane.id}"]`);
    if (dot) dot.style.background = pane.border.color;
    const isAct = isSplit && activeId === pane.id;
    const actTag = paneEl.querySelector(`[data-pane-active-tag="${pane.id}"]`);
    if (actTag) actTag.classList.toggle('hidden', !isAct);
    _applyPaneBorderStyle(paneEl, pane.border, showBorders, isAct);
  });

  // 建立自由拖曳分隔線（垂直 / 水平 / 2×2 四向十字交叉點）
  if (isSplit) {
    _mountSplitPaneResizers(container, cfg, sizeKey, cols, rows, total, colSizes, rowSizes);
  }

  // 視窗尺寸改變後立即重繪主圖與通知子視窗自適應重繪
  requestAnimationFrame(() => {
    if (typeof renderAllCharts === 'function') renderAllCharts();
    _notifyAllChildPanes({ type: 'SPLIT_RESIZE' });
  });
}

function _mountSplitPaneResizers(container, cfg, sizeKey, cols, rows, total, initCols, initRows) {
  let curCols = [...initCols];
  let curRows = [...initRows];
  const splitterPx = 8;

  const setIframesPointerEvents = (enabled) => {
    container.querySelectorAll('iframe[data-split-iframe]').forEach((ifr) => {
      ifr.style.pointerEvents = enabled ? '' : 'none';
    });
  };

  const showResizeHud = (text) => {
    const hud = document.getElementById('layoutResizeHud');
    if (!hud) return;
    if (!text) {
      hud.classList.add('hidden');
      return;
    }
    hud.textContent = text;
    hud.classList.remove('hidden');
  };

  let rafToken = 0;
  const scheduleRedraw = () => {
    if (rafToken) return;
    rafToken = requestAnimationFrame(() => {
      rafToken = 0;
      if (typeof renderAllCharts === 'function') renderAllCharts();
      _notifyAllChildPanes({ type: 'SPLIT_RESIZE' });
    });
  };

  const attachDrag = (handleEl, mode, colIdx, rowIdx) => {
    handleEl.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      resetSplitPaneSizes();
    });

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      const rect = container.getBoundingClientRect();
      const usableW = Math.max(200, rect.width - (cols - 1) * splitterPx - 8);
      const usableH = Math.max(200, rect.height - (rows - 1) * splitterPx - 8);
      const startX = e.clientX;
      const startY = e.clientY;
      const startCols = [...curCols];
      const startRows = [...curRows];
      const minColPct = cols >= 3 ? 16 : 20;
      const minRowPct = rows >= 3 ? 16 : 20;

      handleEl.setPointerCapture?.(e.pointerId);
      handleEl.classList.add('bg-sky-400/50');
      setIframesPointerEvents(false);
      document.body.style.userSelect = 'none';
      document.body.style.cursor = mode === 'both' ? 'move' : (mode === 'col' ? 'col-resize' : 'row-resize');

      const onMove = (ev) => {
        if (mode === 'col' || mode === 'both') {
          const dxPct = ((ev.clientX - startX) / usableW) * 100;
          const pairSum = startCols[colIdx] + startCols[colIdx + 1];
          const nextA = Math.max(minColPct, Math.min(pairSum - minColPct, startCols[colIdx] + dxPct));
          curCols[colIdx] = Number(nextA.toFixed(2));
          curCols[colIdx + 1] = Number((pairSum - nextA).toFixed(2));
        }
        if (mode === 'row' || mode === 'both') {
          const dyPct = ((ev.clientY - startY) / usableH) * 100;
          const pairSum = startRows[rowIdx] + startRows[rowIdx + 1];
          const nextA = Math.max(minRowPct, Math.min(pairSum - minRowPct, startRows[rowIdx] + dyPct));
          curRows[rowIdx] = Number(nextA.toFixed(2));
          curRows[rowIdx + 1] = Number((pairSum - nextA).toFixed(2));
        }
        _applySplitGridTemplates(container, curCols, curRows);
        const colTxt = curCols.length > 1 ? `寬 ${curCols.map(v => `${Math.round(v)}%`).join(' : ')}` : '';
        const rowTxt = curRows.length > 1 ? `高 ${curRows.map(v => `${Math.round(v)}%`).join(' : ')}` : '';
        showResizeHud([colTxt, rowTxt].filter(Boolean).join(' ｜ '));
        scheduleRedraw();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        handleEl.classList.remove('bg-sky-400/50');
        setIframesPointerEvents(true);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        showResizeHud('');
        const latestCfg = getSplitPaneCfg();
        if (!latestCfg.sizes || typeof latestCfg.sizes !== 'object') latestCfg.sizes = {};
        latestCfg.sizes[sizeKey] = { cols: [...curCols], rows: [...curRows] };
        saveSplitPaneCfg(latestCfg);
        requestAnimationFrame(() => {
          if (typeof renderAllCharts === 'function') renderAllCharts();
          _notifyAllChildPanes({ type: 'SPLIT_RESIZE' });
        });
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  };

  // 垂直分隔線（調整左右視窗寬度）
  for (let c = 0; c < cols - 1; c++) {
    const bar = document.createElement('div');
    bar.dataset.splitResizer = `col-${c}`;
    bar.title = '左右拖曳自由調整視窗寬度（雙擊還原均分）';
    bar.className = 'group relative flex items-center justify-center cursor-col-resize select-none touch-none hover:bg-sky-500/25 transition-colors rounded';
    bar.style.gridColumn = String((c + 1) * 2);
    bar.style.gridRow = (cols === 2 && rows === 2 && total === 3) ? '1 / 2' : '1 / -1';
    bar.innerHTML = '<span class="w-1 h-12 rounded-full bg-slate-500/70 group-hover:bg-sky-300 group-hover:h-16 transition-all pointer-events-none"></span>';
    attachDrag(bar, 'col', c, 0);
    container.appendChild(bar);
  }

  // 水平分隔線（調整上下視窗高度）
  for (let r = 0; r < rows - 1; r++) {
    const bar = document.createElement('div');
    bar.dataset.splitResizer = `row-${r}`;
    bar.title = '上下拖曳自由調整視窗高度（雙擊還原均分）';
    bar.className = 'group relative flex items-center justify-center cursor-row-resize select-none touch-none hover:bg-sky-500/25 transition-colors rounded';
    bar.style.gridColumn = '1 / -1';
    bar.style.gridRow = String((r + 1) * 2);
    bar.innerHTML = '<span class="h-1 w-12 rounded-full bg-slate-500/70 group-hover:bg-sky-300 group-hover:w-16 transition-all pointer-events-none"></span>';
    attachDrag(bar, 'row', 0, r);
    container.appendChild(bar);
  }

  // 2×2 四窗中心交叉點（一次同時調整四窗寬高）
  if (cols === 2 && rows === 2 && total === 4) {
    const cross = document.createElement('div');
    cross.dataset.splitResizer = 'cross-0-0';
    cross.title = '拖曳中心點同時自由調整四視窗寬高（雙擊還原均分）';
    cross.className = 'relative z-20 flex items-center justify-center cursor-move select-none touch-none rounded-full bg-slate-700/80 hover:bg-sky-400 transition-colors';
    cross.style.gridColumn = '2';
    cross.style.gridRow = '2';
    attachDrag(cross, 'both', 0, 0);
    container.appendChild(cross);
  }
}

function addSplitPane() {
  if (isSplitChildWindow()) return;
  const cfg = getSplitPaneCfg();
  if (cfg.panes.length >= SPLIT_MAX_PANES) {
    if (typeof showActionToast === 'function') showActionToast(`最多同時分割 ${SPLIT_MAX_PANES} 個視窗`);
    return;
  }
  let seq = cfg.panes.length + 1;
  while (cfg.panes.some(p => p.id === `pane-${seq}`)) seq++;
  // 繼承最後一個子視窗的外框樣式，若為首個新增視窗則採預設藍色粗框 (#1E88E5, 3px, solid)
  const lastChild = [...cfg.panes].reverse().find(p => !p.isPrimary);
  const nextBorder = lastChild ? normalizeSplitBorder(lastChild.border, false) : getDefaultChildBorder();
  cfg.panes.push({
    id: `pane-${seq}`,
    isPrimary: false,
    label: `視窗 ${seq}`,
    stock: state.currentStockId || 'TAIEX',
    timeframe: state.klineTimeframe || '1D',
    border: nextBorder,
  });
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  if (document.getElementById('splitPaneModal') && !document.getElementById('splitPaneModal').classList.contains('hidden')) {
    renderSplitPaneModalBody();
  }
  if (typeof showActionToast === 'function') {
    showActionToast(`已新增分割視窗（目前共 ${cfg.panes.length} 視窗）`);
  }
}

function removeSplitPane(paneId) {
  if (isSplitChildWindow()) return false;
  const cfg = getSplitPaneCfg();
  const target = cfg.panes.find(p => p.id === paneId);
  // 主視窗防刪除保護：isPrimary === true 絕對不可刪除或關閉
  if (!target || target.isPrimary) {
    if (typeof showActionToast === 'function') showActionToast('主視窗為基礎視窗，不可移除或關閉');
    return false;
  }
  cfg.panes = cfg.panes.filter(p => p.id !== paneId);
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  if (document.getElementById('splitPaneModal') && !document.getElementById('splitPaneModal').classList.contains('hidden')) {
    renderSplitPaneModalBody();
  }
  if (typeof showActionToast === 'function') {
    showActionToast(cfg.panes.length <= 1 ? '已還原為單一主視窗' : `已移除「${target.label}」（剩餘 ${cfg.panes.length} 視窗）`);
  }
  return true;
}

function removeLastSplitPane() {
  if (isSplitChildWindow()) return false;
  const cfg = getSplitPaneCfg();
  const lastChild = [...cfg.panes].reverse().find(p => !p.isPrimary);
  if (!lastChild) return false;
  return removeSplitPane(lastChild.id);
}

function switchSplitChildStock(paneId, rawCode, market = '', name = '') {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return;
  const cfg = getSplitPaneCfg();
  const pane = cfg.panes.find(p => p.id === paneId && !p.isPrimary);
  if (pane) {
    pane.stock = code;
    saveSplitPaneCfg(cfg);
  }
  const inp = document.querySelector(`#chartSplitContainer input[data-pane-stock-input="${paneId}"]`);
  if (inp && inp.value !== code) inp.value = code;
  const ifr = document.querySelector(`#chartSplitContainer iframe[data-split-iframe="${paneId}"]`);
  const info = state.marketByCode?.[code] || {};
  const payload = {
    type: 'SPLIT_SYNC_STOCK',
    code,
    market: market || info.market || '',
    name: name || info.name || code,
  };
  // 暫存待同步標的：若子視窗仍在初始化尚未註冊監聽器，待 SPLIT_CHILD_READY 後自動補發不漏單
  state._splitPendingStockByPane = state._splitPendingStockByPane || {};
  state._splitPendingStockByPane[paneId] = { code: payload.code, market: payload.market, name: payload.name };
  try {
    ifr?.contentWindow?.postMessage(payload, SPLIT_MSG_ORIGIN);
  } catch (_e) {}
}

function setSplitPaneLayout(layout) {
  const cfg = getSplitPaneCfg();
  cfg.layout = ['horizontal', 'vertical', 'grid'].includes(layout) ? layout : 'horizontal';
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  renderSplitPaneModalBody();
}

function toggleSplitSyncOption(field, checked) {
  const cfg = getSplitPaneCfg();
  if (field === 'showBorderWhenSingle') {
    cfg.showBorderWhenSingle = Boolean(checked);
  } else if (['stock', 'timeframe', 'crosshair'].includes(field)) {
    cfg.sync[field] = Boolean(checked);
  }
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  renderSplitPaneModalBody();
}

function updateSplitPaneBorderField(paneId, prop, val) {
  const cfg = getSplitPaneCfg();
  const targets = paneId === '__all_children__'
    ? cfg.panes.filter(p => !p.isPrimary)
    : cfg.panes.filter(p => p.id === paneId);
  if (!targets.length) return;
  for (const p of targets) {
    p.border = normalizeSplitBorder({ ...p.border, [prop]: val }, p.isPrimary);
  }
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  renderSplitPaneModalBody();
}

function resetSplitPaneBordersDefault() {
  const cfg = getSplitPaneCfg();
  cfg.panes.forEach((p) => {
    p.border = p.isPrimary ? getDefaultPrimaryBorder() : getDefaultChildBorder();
  });
  saveSplitPaneCfg(cfg);
  renderSplitPanesWorkspace();
  renderSplitPaneModalBody();
}

function openSplitPaneModal(focusPaneId = '') {
  if (isSplitChildWindow()) return;
  const modal = document.getElementById('splitPaneModal');
  if (!modal) return;
  state._splitModalFocusId = focusPaneId || '';
  renderSplitPaneModalBody();
  modal.classList.remove('hidden');
}

function closeSplitPaneModal() {
  document.getElementById('splitPaneModal')?.classList.add('hidden');
}

function renderSplitPaneModalBody() {
  const body = document.getElementById('splitPaneModalBody');
  if (!body) return;
  const cfg = getSplitPaneCfg();
  const isSplit = cfg.panes.length > 1;
  const renderBorderRow = (pane) => {
    const b = pane.border;
    const isFocus = state._splitModalFocusId && state._splitModalFocusId === pane.id;
    return `
      <div class="rounded-lg p-2.5 border ${isFocus ? 'border-sky-400 bg-sky-950/35' : 'border-terminal-border bg-terminal-bg/75'} space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${b.color}"></span>
            <span class="font-bold text-white">${pane.label}</span>
            ${pane.isPrimary
              ? '<span class="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[9.5px] font-mono">🔒 主視窗不可刪除</span>'
              : `<button type="button" onclick="removeSplitPane('${pane.id}')" class="px-1.5 py-0.2 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-[9.5px] cursor-pointer">✕ 移除此窗</button>`}
          </div>
          <span class="font-mono text-[10px] text-slate-400">${b.width}px · ${b.style} · ${b.color.toUpperCase()}</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[10.5px]">
          <label class="flex flex-col gap-1 text-slate-300">
            <span>外框顏色</span>
            <div class="flex items-center gap-1 flex-wrap">
              <input type="color" value="${b.color}" oninput="updateSplitPaneBorderField('${pane.id}', 'color', this.value)" class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer">
              ${SPLIT_COLOR_SWATCHES.slice(0, 6).map(c => `<button type="button" onclick="updateSplitPaneBorderField('${pane.id}', 'color', '${c}')" class="w-4 h-4 rounded border border-white/30 cursor-pointer" style="background:${c}" title="${c}"></button>`).join('')}
            </div>
          </label>
          <label class="flex flex-col gap-1 text-slate-300">
            <span>線段粗細 (${b.width}px)</span>
            <input type="range" min="1" max="8" step="1" value="${b.width}" oninput="updateSplitPaneBorderField('${pane.id}', 'width', this.value)" class="accent-sky-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-1 text-slate-300">
            <span>線段樣式</span>
            <select onchange="updateSplitPaneBorderField('${pane.id}', 'style', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white cursor-pointer">
              ${SPLIT_BORDER_STYLES.map(st => `<option value="${st.value}" ${b.style === st.value ? 'selected' : ''}>${st.label}</option>`).join('')}
            </select>
          </label>
        </div>
      </div>`;
  };

  body.innerHTML = `
    <div class="space-y-3">
      <div class="bg-slate-900/90 border border-sky-500/40 rounded-lg p-2.5 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-bold text-sky-300">視窗數量與排列方式（目前 ${cfg.panes.length} / ${SPLIT_MAX_PANES} 窗）</span>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="addSplitPane()" ${cfg.panes.length >= SPLIT_MAX_PANES ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-sky-500/25 hover:bg-sky-500/40 text-sky-200 border border-sky-400/60 font-bold cursor-pointer disabled:opacity-40">＋ 增加視窗</button>
            <button type="button" onclick="removeLastSplitPane()" ${!isSplit ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/50 font-bold cursor-pointer disabled:opacity-40">－ 減少視窗</button>
            <button type="button" onclick="resetSplitPaneSizes()" ${!isSplit ? 'disabled' : ''} class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-400/40 font-semibold cursor-pointer disabled:opacity-40" title="將所有視窗恢復為均分比例">↺ 均分大小</button>
          </div>
        </div>
        <div class="text-[10px] text-slate-400">提示：直接按住視窗之間的分隔線左右／上下拖曳，即可自由調整主視窗與新視窗大小（雙擊分隔線可還原均分）。</div>
        <div class="grid grid-cols-3 gap-1.5 text-[10.5px]">
          ${[
            ['horizontal', '◫ 左右並排'],
            ['vertical',   '⬓ 上下分割'],
            ['grid',       '⊞ 自動網格'],
          ].map(([val, lbl]) => `
            <button type="button" onclick="setSplitPaneLayout('${val}')" class="px-2 py-1.5 rounded border font-semibold cursor-pointer transition-colors ${cfg.layout === val ? 'bg-sky-500/25 border-sky-400 text-white' : 'bg-terminal-bg border-terminal-border text-slate-300 hover:border-slate-500'}">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div class="bg-terminal-bg/80 border border-terminal-border rounded-lg p-2.5 space-y-1.5">
        <div class="font-semibold text-amber-300">與主視窗連動同步（預設各窗完全獨立）</div>
        <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-200">
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${cfg.sync.stock ? 'checked' : ''} onchange="toggleSplitSyncOption('stock', this.checked)" class="accent-sky-400 rounded">
            <span>同步標的</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${cfg.sync.timeframe ? 'checked' : ''} onchange="toggleSplitSyncOption('timeframe', this.checked)" class="accent-sky-400 rounded">
            <span>同步週期</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" ${cfg.sync.crosshair ? 'checked' : ''} onchange="toggleSplitSyncOption('crosshair', this.checked)" class="accent-sky-400 rounded">
            <span>同步十字線</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer text-slate-400">
            <input type="checkbox" ${cfg.showBorderWhenSingle ? 'checked' : ''} onchange="toggleSplitSyncOption('showBorderWhenSingle', this.checked)" class="accent-rose-400 rounded">
            <span>單視窗亦顯示外框</span>
          </label>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <span class="font-semibold text-cyan-300">各視窗辨識外框獨立設定（主紅／新增加藍）</span>
          <button type="button" onclick="resetSplitPaneBordersDefault()" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-[10px] cursor-pointer">↺ 恢復預設紅/藍外框</button>
        </div>
        ${cfg.panes.map(renderBorderRow).join('')}
      </div>
    </div>
  `;
}

// ============================================================================
// 子視窗隔離模式初始化（?splitPane=1&paneId=xxx）：隱藏右側三卡、獨立命名空間、監聽主視窗同步訊息
// ============================================================================
function initSplitChildPaneRuntime() {
  if (!isSplitChildWindow()) return;
  document.body.classList.add('split-child-mode');
  const params = new URLSearchParams(window.location.search);
  const initStock = params.get('initStock');
  const initTf = params.get('initTf');
  if (initStock) state.currentStockId = initStock;
  if (initTf) state.klineTimeframe = initTf;

  // 點擊子視窗內任意位置時通知父視窗將此子視窗設為作用中（外框加粗螢光燈＋後續點選個股直接套用至此新視窗）
  const notifyFocus = () => {
    try {
      window.parent?.postMessage({
        type: 'SPLIT_CHILD_FOCUS',
        paneId: window.__SPLIT_PANE_ID || 'child',
      }, SPLIT_MSG_ORIGIN);
    } catch (_e) {}
  };
  window.addEventListener('pointerdown', notifyFocus, true);
  window.addEventListener('focus', notifyFocus);

  window.addEventListener('message', (evt) => {
    if (SPLIT_MSG_ORIGIN !== '*' && evt.origin !== SPLIT_MSG_ORIGIN) return;
    const msg = evt.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SPLIT_RESIZE') {
      if (typeof renderAllCharts === 'function') renderAllCharts();
    } else if (msg.type === 'SPLIT_SYNC_STOCK' && msg.code) {
      const nextCode = String(msg.code).trim();
      if (!nextCode) return;
      if ((nextCode !== state.currentStockId || state.klineLoadedStockId !== nextCode) && typeof selectMarketStock === 'function') {
        selectMarketStock(nextCode, msg.market || '', msg.name || '');
      }
    } else if (msg.type === 'SPLIT_SYNC_TF' && msg.tf) {
      if (msg.tf !== state.klineTimeframe && typeof setKlineTimeframe === 'function') {
        setKlineTimeframe(msg.tf);
      }
    } else if (msg.type === 'SPLIT_SYNC_CROSSHAIR') {
      _applyIncomingSplitCrosshair(String(msg.date || ''));
    } else if (msg.type === 'SPLIT_LIVE_SNAPSHOT' && msg.payload) {
      if (typeof handleBridgeSnapshotPayload === 'function') {
        handleBridgeSnapshotPayload(msg.payload);
      }
    } else if (msg.type === 'SPLIT_TOOLTIP_ACTION') {
      if (msg.action === 'toggle_collapse' && typeof toggleCrosshairTooltipCollapse === 'function') {
        toggleCrosshairTooltipCollapse();
        if (typeof refreshCrosshairTooltipNow === 'function') refreshCrosshairTooltipNow();
      } else if (msg.action === 'close_unlock' && typeof closeCrosshairTooltipAndUnlock === 'function') {
        closeCrosshairTooltipAndUnlock();
      }
    }
  });

  try {
    window.parent?.postMessage({
      type: 'SPLIT_CHILD_READY',
      paneId: window.__SPLIT_PANE_ID || 'child',
    }, SPLIT_MSG_ORIGIN);
  } catch (_e) {}
}
