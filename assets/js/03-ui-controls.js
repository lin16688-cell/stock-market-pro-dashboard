/* Module: 03-ui-controls.js — Formatting helpers and MA/subchart/RS-MACD/timeframe/limit-lamp/drawing/flagship UI controls */

function fmtNum(num, decimals = 0) {
  if (num === null || num === undefined || isNaN(num)) return '-';
  return Number(num).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function fmtSigned(num) {
  if (num === null || num === undefined || isNaN(num)) return '-';
  const n = Math.round(num);
  return (n > 0 ? '+' : '') + n.toLocaleString('en-US');
}

function toggleBridgeBar() {
  const bar = document.getElementById('bridgeConfigBar');
  if (!bar) return;
  bar.classList.toggle('hidden');
  syncDataSourceModeSelect();
}

function syncDataSourceModeSelect() {
  const sel = document.getElementById('dataSourceModeSelect');
  if (!sel) return;
  const cur = state.preferredDataSource || 'auto';
  if (sel.value !== cur) sel.value = cur;
}

function setPreferredDataSource(mode) {
  const valid = ['auto', 'xq_bridge', 'cnyes_direct', 'finmind'];
  const next = valid.includes(mode) ? mode : 'auto';
  state.preferredDataSource = next;
  try { localStorage.setItem('preferred_data_source_v1', next); } catch (_e) {}
  syncDataSourceModeSelect();
  state.stockPayloadCache = {};
  state.intradayKlineCache = {};
  if (state._cnyes1mCache) state._cnyes1mCache = {};
  if (typeof connectLiveBridge === 'function') connectLiveBridge();
  if (typeof loadStockData === 'function' && state.currentStockId) {
    loadStockData(state.currentStockId).then(() => {
      if (typeof updateHeaderAndSidePanels === 'function') updateHeaderAndSidePanels();
      if (typeof renderAllCharts === 'function') renderAllCharts();
    });
  } else {
    updateDataSourceBadge();
  }
}

function saveAndReconnectBridge() {
  const val = document.getElementById('bridgeUrlInput').value.trim().replace(/\/+$/, '');
  if (val) {
    state.bridgeUrl = val;
    localStorage.setItem('xq_bridge_url', val);
  }
  connectLiveBridge();
}

function updateDataSourceBadge() {
  syncDataSourceModeSelect();
  const badge = document.getElementById('dataSourceBadge');
  const dot = document.getElementById('dataSourceDot');
  const txt = document.getElementById('dataSourceText');
  const detail = document.getElementById('bridgeStatusDetail');
  const bs = state.bridgeStatus;
  const pref = state.preferredDataSource || 'auto';
  const prefTagMap = {
    xq_bridge: '[手動:XQ橋接]',
    cnyes_direct: '[手動:鉅亨直連]',
    finmind: '[手動:FinMind]',
  };
  const prefTag = prefTagMap[pref] ? `${prefTagMap[pref]} ` : '';
  const modeTag = bs && bs.marketOpen ? '開盤高頻(XQ優先)' : '非開盤(XQ輔助)';
  const tStr = state.liveQuote?.time || '';
  const gw = bs?.dataGateway || null;
  const gwTag = gw
    ? ` · 閘道已驗 ${gw.acceptedTotal ?? 0} 筆 / 攔截異常 ${gw.rejectedTotal ?? 0} 筆`
    : '';
  const isMinTf = String(state.klineTimeframe || '1D').endsWith('m');
  const directMinHint = isMinTf ? ' · 鉅亨直連分K限當日1天(連本機橋接可看多日)' : '';

  const setDot = (cls) => { if (dot && dot.className !== cls) dot.className = cls; };
  const setTxt = (cls, text) => {
    if (!txt) return;
    if (txt.className !== cls) txt.className = cls;
    if (txt.textContent !== text) txt.textContent = text;
  };
  const setDetail = (fullMsg, titleMsg) => {
    if (detail && detail.textContent !== fullMsg) detail.textContent = fullMsg;
    if (badge && badge.title !== titleMsg) badge.title = titleMsg;
  };

  if (pref === 'cnyes_direct') {
    setDot('w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0');
    setTxt('text-teal-300 font-medium', `${prefTag}鉅亨${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `手動鎖定：鉅亨網公開直連（日K補齊 + 即時報價${directMinHint}）`;
    setDetail(fullMsg, `${fullMsg}（點擊展開切換資料來源）`);
  } else if (pref === 'finmind') {
    setDot('w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0');
    setTxt('text-amber-300 font-medium', `${prefTag}日線${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `手動鎖定：FinMind 台股日線 + 鉅亨即時報價${directMinHint}`;
    setDetail(fullMsg, `${fullMsg}（點擊展開切換資料來源）`);
  } else if (bs && bs.activeSource === 'xq_dde') {
    setDot('w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0');
    setTxt('text-emerald-400 font-medium', `${prefTag}XQ 即時${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `P1:XQ DDE 即時連線 (${bs.ddeService || 'XQLite'}) · ${modeTag}${tStr ? ' ' + tStr : ''}${gwTag}`;
    setDetail(fullMsg, `${fullMsg}（順位 P1:XQ → P2:鉅亨網/期交所/官方MIS → P3:Yahoo → P4:收盤/快取 · 點擊切換來源或設定 Bridge）`);
  } else if (bs && (bs.activeSource === 'cnyes_live' || bs.activeSource === 'cnyes_global')) {
    setDot('w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0');
    setTxt('text-cyan-300 font-medium', `${prefTag}鉅亨即時${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `${bs.lastError || `P2:鉅亨網／期交所即時串流 · ${modeTag}`}${gwTag}`;
    setDetail(fullMsg, `${fullMsg}（順位 P1:XQ → P2:鉅亨網/期交所/官方MIS → P3:Yahoo · 點擊切換來源或設定 Bridge）`);
  } else if (bs && bs.activeSource === 'taifex') {
    setDot('w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0');
    setTxt('text-sky-300 font-medium', `${prefTag}期交所即時${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `${bs.lastError || `P2:期交所 TAIFEX 即時串流 · ${modeTag}`}${gwTag}`;
    setDetail(fullMsg, `${fullMsg}（順位 P1:XQ → P2:鉅亨網/期交所/官方MIS → P3:Yahoo · 點擊切換來源或設定 Bridge）`);
  } else if (bs && bs.activeSource === 'twse_mis') {
    setDot('w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0');
    setTxt('text-sky-400 font-medium', `${prefTag}MIS 即時${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `${bs.lastError || `P2:TWSE MIS 官方即時備援 · ${modeTag}`}${gwTag}`;
    setDetail(fullMsg, `${fullMsg}（順位 P1:XQ → P2:鉅亨網/期交所/官方MIS → P3:Yahoo · 點擊切換來源或設定 Bridge）`);
  } else if (bs && (bs.activeSource === 'yahoo_live' || bs.activeSource === 'yahoo_global')) {
    setDot('w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0');
    setTxt('text-indigo-300 font-medium', `${prefTag}Yahoo 即時${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `${bs.lastError || `P3:Yahoo v8 即時備援 · ${modeTag}`}${gwTag}`;
    setDetail(fullMsg, `${fullMsg}（順位 P1:XQ → P2:鉅亨網/期交所/官方MIS → P3:Yahoo · 點擊切換來源或設定 Bridge）`);
  } else if (bs && bs.activeSource === 'cnyes_browser') {
    setDot('w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0');
    setTxt('text-teal-300 font-medium', `${prefTag}鉅亨直連${tStr ? ' · ' + tStr : ''}`);
    const fullMsg = `${bs.lastError || '本機 Bridge 暫離線，瀏覽器已自動直連鉅亨網即時報價'}${directMinHint}`;
    setDetail(fullMsg, `${fullMsg}（待本機 Bridge / XQ 上線後將自動回升至 P1:XQ，亦可點擊手動切換來源）`);
  } else if (bs && bs.updatedAt) {
    setDot('w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0');
    setTxt('text-amber-300 font-medium', `${prefTag}Bridge 待連線`);
    const fullMsg = `${bs.lastError || '等待 XQ DDE 連線'}${gwTag}`;
    setDetail(fullMsg, `${fullMsg}（點擊切換來源或設定 Bridge）`);
  } else {
    setDot('w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0');
    const latestBar = state.klineData[state.klineData.length - 1];
    const dateTag = latestBar ? latestBar.date : '無資料';
    setTxt('text-slate-300', `${prefTag}盤後資料 (${dateTag})`);
    const fullMsg = `${bs?.lastError || '未啟動本機 bridge/xq_bridge.py'}${directMinHint}`;
    setDetail(fullMsg, `${fullMsg}（點擊切換來源或設定 Bridge）`);
  }
}

/**
 * ============================================================================
 * 2. 渲染自訂 MA 控制項 DOM
 * ============================================================================
 */
let _indicatorScreenerSyncTimer = null;
function notifyIndicatorSettingsChanged(opts = {}) {
  const { recalc = true, renderChart = true, renderHeader = false, skipScreener = false } = opts;
  if (recalc && typeof recalculateIndicators === 'function') recalculateIndicators();
  if (renderChart && typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
  if (renderHeader && typeof updateHeaderAndSidePanels === 'function') updateHeaderAndSidePanels();
  const scModal = document.getElementById('screenerCondModal');
  if (scModal && !scModal.classList.contains('hidden') && typeof renderScreenerCondModalGrid === 'function') {
    renderScreenerCondModalGrid();
  }
  if (!skipScreener && state.instCardMode === 'screener' && typeof runSmartScreener === 'function') {
    clearTimeout(_indicatorScreenerSyncTimer);
    _indicatorScreenerSyncTimer = setTimeout(() => {
      if (state.instCardMode === 'screener' && !state.screenerScanning) {
        runSmartScreener(false);
      }
    }, 650);
  }
}

function renderMAControlsUI() {
  const container = document.getElementById('maControlsContainer');
  container.innerHTML = state.maConfigs.map((ma, idx) => {
    const maType = ma.maType === 'EMA' ? 'EMA' : 'MA';
    const lw = Number(ma.lineWidth ?? 1.4);
    const ls = String(ma.lineStyle || 'solid');
    const fs = Number(ma.fontSize ?? 11);
    const fc = String(ma.fontColor || '');
    const effFc = fc || ma.color;
    return `
    <div class="bg-terminal-bg border border-terminal-border rounded px-2 py-1.5 space-y-1 font-mono text-[10px]">
      <div class="flex items-center justify-between gap-1">
        <div class="flex items-center gap-1 text-[11px] select-none min-w-0">
          <input type="checkbox" ${ma.enabled ? 'checked' : ''} onchange="updateMAConfig(${idx}, 'enabled', this.checked)" class="rounded cursor-pointer shrink-0" style="accent-color: ${ma.color}">
          <input type="color" value="${ma.color}" oninput="updateMAConfig(${idx}, 'color', this.value, true)" onchange="updateMAConfig(${idx}, 'color', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer rounded shrink-0" title="線條顏色">
          <select title="均線類型（MA 簡單移動平均 / EMA 指數移動平均）" onchange="updateMAConfig(${idx}, 'maType', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 py-0.5 text-[10px] font-semibold text-amber-200 cursor-pointer focus:border-terminal-accent focus:outline-none">
            <option value="MA" ${maType === 'MA' ? 'selected' : ''}>MA</option>
            <option value="EMA" ${maType === 'EMA' ? 'selected' : ''}>EMA</option>
          </select>
        </div>
        <input type="number" value="${ma.period}" min="1" max="240" title="均線期數" oninput="updateMAConfig(${idx}, 'period', this.value, true)" onchange="updateMAConfig(${idx}, 'period', this.value, false)" class="w-12 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-center text-[11px] text-white focus:border-terminal-accent focus:outline-none">
      </div>
      <div class="flex items-center justify-between gap-1">
        <input type="number" value="${lw}" min="0.5" max="5" step="0.5" title="線條粗細 (px)" oninput="updateMAConfig(${idx}, 'lineWidth', this.value, true)" onchange="updateMAConfig(${idx}, 'lineWidth', this.value, false)" class="w-12 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
        <select title="線條樣式" onchange="updateMAConfig(${idx}, 'lineStyle', this.value)" class="flex-1 min-w-0 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-[10px] text-slate-200 cursor-pointer">
          <option value="solid" ${ls === 'solid' ? 'selected' : ''}>實線</option>
          <option value="dashed" ${ls === 'dashed' ? 'selected' : ''}>虛線</option>
          <option value="dotted" ${ls === 'dotted' ? 'selected' : ''}>點線</option>
        </select>
      </div>
      <div class="flex items-center justify-between gap-1 text-slate-400 pt-1 border-t border-terminal-border/50 whitespace-nowrap">
        <div class="flex items-center gap-1">
          <span>字色</span>
          <input type="color" value="${effFc}" title="圖例字體顏色（未設定時跟隨線色）" oninput="updateMAConfig(${idx}, 'fontColor', this.value, true)" onchange="updateMAConfig(${idx}, 'fontColor', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer shrink-0">
          ${fc ? `<button type="button" onclick="updateMAConfig(${idx}, 'fontColor', '', false)" class="px-1 rounded bg-slate-800 hover:bg-slate-700 text-[9px] text-slate-300 border border-slate-600 cursor-pointer" title="恢復跟隨線色">自動</button>` : ''}
        </div>
        <label class="flex items-center gap-0.5">
          <span>字</span>
          <input type="number" value="${fs}" min="8" max="20" step="1" title="圖例字體大小 (px)" oninput="updateMAConfig(${idx}, 'fontSize', this.value, true)" onchange="updateMAConfig(${idx}, 'fontSize', this.value, false)" class="w-10 bg-terminal-panel border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
        </label>
      </div>
    </div>`;
  }).join('');
}

function updateMAConfig(idx, field, val, isLiveInput = false) {
  let needsRecalc = false;
  if (field === 'enabled') {
    state.maConfigs[idx].enabled = Boolean(val);
    needsRecalc = true;
  } else if (field === 'maType') {
    state.maConfigs[idx].maType = String(val).toUpperCase() === 'EMA' ? 'EMA' : 'MA';
    needsRecalc = true;
  } else if (field === 'period') {
    if (isLiveInput && String(val).trim() === '') return;
    const parsed = parseInt(val, 10);
    if (isLiveInput && (isNaN(parsed) || parsed < 1)) return;
    state.maConfigs[idx].period = Math.max(1, Math.min(240, isNaN(parsed) ? 1 : parsed));
    needsRecalc = true;
  } else if (field === 'color') {
    state.maConfigs[idx].color = String(val);
    if (!isLiveInput) renderMAControlsUI();
  } else if (field === 'lineWidth') {
    if (isLiveInput && String(val).trim() === '') return;
    const parsedW = parseFloat(val);
    if (isLiveInput && (isNaN(parsedW) || parsedW < 0.5)) return;
    state.maConfigs[idx].lineWidth = Math.max(0.5, Math.min(5, isNaN(parsedW) ? 1.4 : parsedW));
  } else if (field === 'lineStyle') {
    state.maConfigs[idx].lineStyle = ['solid', 'dashed', 'dotted'].includes(String(val)) ? String(val) : 'solid';
  } else if (field === 'fontSize') {
    if (isLiveInput && String(val).trim() === '') return;
    const parsedFs = parseInt(val, 10);
    if (isLiveInput && (isNaN(parsedFs) || parsedFs < 8)) return;
    state.maConfigs[idx].fontSize = Math.max(8, Math.min(20, isNaN(parsedFs) ? 11 : parsedFs));
  } else if (field === 'fontColor') {
    state.maConfigs[idx].fontColor = String(val || '').trim();
    if (!isLiveInput) renderMAControlsUI();
  }
  localStorage.setItem('ma_configs_v2', JSON.stringify(state.maConfigs));
  notifyIndicatorSettingsChanged({ recalc: needsRecalc, skipScreener: isLiveInput || !needsRecalc });
}

function renderSubSlotsUI() {
  const container = document.getElementById('subSlotsContainer');
  const slotTitles = ['副圖一', '副圖二', '副圖三'];
  const subLineCtrl = (idx, slot, label, colK, defCol, widK, defW, styK, defS) => {
    const curW = Number(slot[widK] ?? defW);
    const curS = String(slot[styK] || defS);
    return `
      <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
        <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
        <span class="text-slate-300 shrink-0">${label}</span>
        <input type="number" value="${curW}" min="0.5" max="5" step="0.5" title="${label}粗細" oninput="onSubSlotParamChange(${idx}, '${widK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${widK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
        <select title="${label}線條樣式" onchange="onSubSlotParamChange(${idx}, '${styK}', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 text-[9.5px] text-slate-200 cursor-pointer">
          <option value="solid" ${curS === 'solid' ? 'selected' : ''}>實</option>
          <option value="dashed" ${curS === 'dashed' ? 'selected' : ''}>虛</option>
          <option value="dotted" ${curS === 'dotted' ? 'selected' : ''}>點</option>
        </select>
      </div>`;
  };
  const subFontBar = (idx, slot) => {
    const effFam = slot.type === 'kd_st_filter'
      ? (['mono', 'sans', 'serif'].includes(slot.subFontFamily) ? slot.subFontFamily : (['mono', 'sans', 'serif'].includes(slot.kdStFontFamily) ? slot.kdStFontFamily : 'mono'))
      : (['mono', 'sans', 'serif'].includes(slot.subFontFamily) ? slot.subFontFamily : 'mono');
    const effFs = slot.type === 'exceed_charge'
      ? Math.max(8, Math.min(18, Number(slot.subFontSize ?? slot.ecFontSize ?? 10)))
      : (slot.type === 'kd_st_filter'
        ? Math.max(8, Math.min(18, Number(slot.subFontSize ?? slot.kdStFontSize ?? 10)))
        : Math.max(8, Math.min(18, Number(slot.subFontSize ?? 10))));
    const rawFc = String(slot.subFontColor || '').trim();
    const effFc = rawFc || '#a8b3c7';
    return `
      <div class="flex items-center gap-1.5 flex-wrap bg-terminal-bg/60 border border-terminal-border/60 rounded px-1.5 py-1 mb-1 font-mono text-[10px] text-slate-400">
        <span class="text-sky-300 font-semibold">字形</span>
        <select title="指標標題與數值字體" onchange="onSubSlotParamChange(${idx}, 'subFontFamily', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-white text-[10px] cursor-pointer">
          <option value="mono" ${effFam === 'mono' ? 'selected' : ''}>等寬</option>
          <option value="sans" ${effFam === 'sans' ? 'selected' : ''}>黑體</option>
          <option value="serif" ${effFam === 'serif' ? 'selected' : ''}>明體</option>
        </select>
        <label class="flex items-center gap-0.5"><span>大小</span>
          <input type="number" value="${effFs}" min="8" max="18" step="1" title="指標字體大小 (px)" oninput="onSubSlotParamChange(${idx}, 'subFontSize', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'subFontSize', this.value, false)" class="w-9 bg-terminal-panel border border-terminal-border rounded px-0.5 py-0.5 text-center text-white">
        </label>
        <label class="flex items-center gap-0.5 cursor-pointer" title="自訂標題與數值字體顏色（留空自動跟隨各線色）">
          <span>字色</span>
          <input type="color" value="${effFc}" oninput="onSubSlotParamChange(${idx}, 'subFontColor', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'subFontColor', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer">
        </label>
        ${rawFc ? `<button type="button" onclick="onSubSlotParamChange(${idx}, 'subFontColor', '', false)" class="px-1 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-[9px] text-slate-300 border border-slate-600 cursor-pointer" title="還原自動配色">自動</button>` : '<span class="text-[9px] text-slate-500">自動</span>'}
      </div>`;
  };
  container.innerHTML = state.subSlots.map((slot, idx) => {
    let paramsHtml = '';
    if (slot.type === 'vol') {
      const vCol = (k, t, defCol) => `<label class="flex items-center gap-0.5 cursor-pointer" title="${t}顏色"><input type="color" value="${slot[k] || defCol}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>${t}</span></label>`;
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 text-[11px] flex-wrap">
            <label class="flex items-center gap-0.5 cursor-pointer" style="color:${slot.vma1Color}">
              <input type="checkbox" ${slot.vma1Enabled ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'vma1Enabled', this.checked)" class="rounded cursor-pointer" style="accent-color:${slot.vma1Color}">
              <input type="color" value="${slot.vma1Color}" oninput="onSubSlotParamChange(${idx}, 'vma1Color', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'vma1Color', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer" title="VMA短線顏色">
              <span>短</span>
            </label>
            <input type="number" value="${slot.vma1Period}" min="1" max="240" oninput="onSubSlotParamChange(${idx}, 'vma1Period', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'vma1Period', this.value, false)" class="w-10 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
            <label class="flex items-center gap-0.5 cursor-pointer ml-0.5" style="color:${slot.vma2Color}">
              <input type="checkbox" ${slot.vma2Enabled ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'vma2Enabled', this.checked)" class="rounded cursor-pointer" style="accent-color:${slot.vma2Color}">
              <input type="color" value="${slot.vma2Color}" oninput="onSubSlotParamChange(${idx}, 'vma2Color', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'vma2Color', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer" title="VMA長線顏色">
              <span>長</span>
            </label>
            <input type="number" value="${slot.vma2Period}" min="1" max="240" oninput="onSubSlotParamChange(${idx}, 'vma2Period', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'vma2Period', this.value, false)" class="w-10 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-sky-300 select-none">線圖樣式（顏色／粗細／線型）自訂</summary>
            <div class="mt-1.5 space-y-1">
              <div class="flex items-center gap-2 flex-wrap text-slate-300">
                ${vCol('volUpColor', '紅量柱', '#ef4444')}
                ${vCol('volDownColor', '綠量柱', '#10b981')}
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${subLineCtrl(idx, slot, 'VMA短', 'vma1Color', '#f59e0b', 'vma1Width', 1.2, 'vma1Style', 'solid')}
                ${subLineCtrl(idx, slot, 'VMA長', 'vma2Color', '#38bdf8', 'vma2Width', 1.2, 'vma2Style', 'solid')}
              </div>
            </div>
          </details>
        </div>`;
    } else if (slot.type === 'macd') {
      const mCol = (k, t, defCol) => `<label class="flex items-center gap-0.5 cursor-pointer" title="${t}顏色"><input type="color" value="${slot[k] || defCol}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>${t}</span></label>`;
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 text-[11px]">
            <input type="number" value="${slot.macdFast}" min="2" max="120" title="快線 Fast EMA" oninput="onSubSlotParamChange(${idx}, 'macdFast', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'macdFast', this.value, false)" class="w-10 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-sky-300 focus:border-terminal-accent focus:outline-none">
            <span class="text-terminal-muted">/</span>
            <input type="number" value="${slot.macdSlow}" min="3" max="200" title="慢線 Slow EMA" oninput="onSubSlotParamChange(${idx}, 'macdSlow', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'macdSlow', this.value, false)" class="w-10 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-amber-300 focus:border-terminal-accent focus:outline-none">
            <span class="text-terminal-muted">/</span>
            <input type="number" value="${slot.macdSignal}" min="2" max="60" title="訊號線 Signal DEA" oninput="onSubSlotParamChange(${idx}, 'macdSignal', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'macdSignal', this.value, false)" class="w-9 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-slate-200 focus:border-terminal-accent focus:outline-none">
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-sky-300 select-none">線圖樣式（顏色／粗細／線型）自訂</summary>
            <div class="mt-1.5 space-y-1">
              <div class="flex items-center gap-2 flex-wrap text-slate-300">
                ${mCol('macdPosColor', '正OSC柱', '#ef4444')}
                ${mCol('macdNegColor', '負OSC柱', '#10b981')}
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${subLineCtrl(idx, slot, 'DIF', 'difColor', '#38bdf8', 'difWidth', 1.3, 'difStyle', 'solid')}
                ${subLineCtrl(idx, slot, 'DEA', 'deaColor', '#f59e0b', 'deaWidth', 1.3, 'deaStyle', 'solid')}
              </div>
            </div>
          </details>
        </div>`;
    } else if (slot.type === 'rsi') {
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 text-[11px] flex-wrap">
            <label class="flex items-center gap-0.5 cursor-pointer" style="color:${slot.rsi1Color}">
              <input type="checkbox" ${slot.rsi1Enabled ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'rsi1Enabled', this.checked)" class="rounded cursor-pointer" style="accent-color:${slot.rsi1Color}">
              <input type="color" value="${slot.rsi1Color}" oninput="onSubSlotParamChange(${idx}, 'rsi1Color', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'rsi1Color', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer" title="RSI1顏色">
              <span>R1</span>
            </label>
            <input type="number" value="${slot.rsi1Period}" min="2" max="100" oninput="onSubSlotParamChange(${idx}, 'rsi1Period', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'rsi1Period', this.value, false)" class="w-10 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
            <label class="flex items-center gap-0.5 cursor-pointer ml-0.5" style="color:${slot.rsi2Color}">
              <input type="checkbox" ${slot.rsi2Enabled ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'rsi2Enabled', this.checked)" class="rounded cursor-pointer" style="accent-color:${slot.rsi2Color}">
              <input type="color" value="${slot.rsi2Color}" oninput="onSubSlotParamChange(${idx}, 'rsi2Color', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'rsi2Color', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer" title="RSI2顏色">
              <span>R2</span>
            </label>
            <input type="number" value="${slot.rsi2Period}" min="2" max="120" oninput="onSubSlotParamChange(${idx}, 'rsi2Period', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'rsi2Period', this.value, false)" class="w-10 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-sky-300 select-none">線圖樣式（顏色／粗細／線型）自訂</summary>
            <div class="mt-1.5 flex items-center gap-1 flex-wrap">
              ${subLineCtrl(idx, slot, 'R1', 'rsi1Color', '#e879f9', 'rsi1Width', 1.3, 'rsi1Style', 'solid')}
              ${subLineCtrl(idx, slot, 'R2', 'rsi2Color', '#38bdf8', 'rsi2Width', 1.2, 'rsi2Style', 'solid')}
              ${subLineCtrl(idx, slot, '70/30線', 'rsiObosColor', '#64748b', 'rsiObosWidth', 1.0, 'rsiObosStyle', 'dashed')}
            </div>
          </details>
        </div>`;
    } else if (slot.type === 'bbp_rsi') {
      const cCol = (k, t) => `<label class="flex items-center gap-0.5 cursor-pointer" title="${t}"><input type="color" value="${slot[k]}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>${t}</span></label>`;
      const cNum = (k, t, v, min=1, max=200) => `<label class="flex items-center gap-0.5 text-slate-400"><span>${t}</span><input type="number" value="${v}" min="${min}" max="${max}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value, false)" class="w-9 bg-terminal-bg border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none"></label>`;
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 flex-wrap">
            ${cNum('bbpLen1', '短E', slot.bbpLen1)}
            ${cNum('bbpLen2', '長E', slot.bbpLen2)}
            ${cNum('bbpRsiLen', 'R1', slot.bbpRsiLen)}
            ${cNum('bbpRsiLen2', 'R2', slot.bbpRsiLen2)}
            ${cNum('bbpRsiNeutral', '中軸', slot.bbpRsiNeutral, 10, 90)}
            ${cNum('bbpLookback', '回測', slot.bbpLookback)}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.bbpShowPower ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'bbpShowPower', this.checked)" class="accent-rose-400 rounded"><span>牛熊柱</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.bbpShowMarks ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'bbpShowMarks', this.checked)" class="accent-amber-400 rounded"><span>訊號標註</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.bbpShowRsi2 ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'bbpShowRsi2', this.checked)" class="accent-sky-400 rounded"><span>顯示R長</span></label>
            ${cCol('bbpSyncColor', '共振')}
            ${cCol('bbpCommonBuyColor', '共買')}
            ${cCol('bbpTrendColor', '多趨')}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            ${cCol('bbpEntryColor', '多進')}
            ${cCol('bbpExitColor', '空進')}
            ${cCol('bbpBullPosColor', '多牛')}
            ${cCol('bbpBearPosColor', '多熊')}
            ${cCol('bbpBearNegColor', '空熊')}
            ${cCol('bbpBullNegColor', '空牛')}
            ${cCol('bbpCond1Color', '多')}
            ${cCol('bbpCond2Color', '空')}
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-sky-300 select-none">線圖樣式（顏色／粗細／線型）自訂</summary>
            <div class="mt-1.5 flex items-center gap-1 flex-wrap">
              ${subLineCtrl(idx, slot, 'R1', 'bbpRsi1Color', '#facc15', 'bbpRsi1Width', 1.5, 'bbpRsi1Style', 'solid')}
              ${subLineCtrl(idx, slot, 'BBP', 'bbpAsRsiColor', '#22d3ee', 'bbpAsRsiWidth', 1.5, 'bbpAsRsiStyle', 'dashed')}
              ${subLineCtrl(idx, slot, 'R長', 'bbpRsi2Color', '#f59e0b', 'bbpRsi2Width', 1.1, 'bbpRsi2Style', 'solid')}
              ${subLineCtrl(idx, slot, '中軸', 'bbpMidColor', '#64748b', 'bbpMidWidth', 1.0, 'bbpMidStyle', 'solid')}
            </div>
          </details>
        </div>`;
    } else if (slot.type === 'rs_macd') {
      const rCol = (k, t, defCol = '#38bdf8') => `<label class="flex items-center gap-0.5 cursor-pointer" title="${t}顏色"><input type="color" value="${slot[k] || defCol}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>${t}</span></label>`;
      const rNum = (k, t, v, min=1, max=240) => `<label class="flex items-center gap-0.5 text-slate-400"><span>${t}</span><input type="number" value="${v}" min="${min}" max="${max}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value, false)" class="w-9 bg-terminal-bg border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none"></label>`;
      const rChk = (k, t, cls='accent-sky-400') => `<label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot[k] !== false ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, '${k}', this.checked)" class="${cls} rounded"><span>${t}</span></label>`;
      const rLineCtrl = (label, colK, defCol, widK, defW, styK, defS) => {
        const curW = Number(slot[widK] ?? defW);
        const curS = String(slot[styK] || defS);
        return `
          <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
            <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
            <span class="text-slate-300 shrink-0">${label}</span>
            <input type="number" value="${curW}" min="0.5" max="5" step="0.5" title="${label}粗細" oninput="onSubSlotParamChange(${idx}, '${widK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${widK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
            <select title="${label}線條樣式" onchange="onSubSlotParamChange(${idx}, '${styK}', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 text-[9.5px] text-slate-200 cursor-pointer">
              <option value="solid" ${curS === 'solid' ? 'selected' : ''}>實</option>
              <option value="dashed" ${curS === 'dashed' ? 'selected' : ''}>虛</option>
              <option value="dotted" ${curS === 'dotted' ? 'selected' : ''}>點</option>
            </select>
          </div>`;
      };
      const rMarkCtrl = (label, colK, defCol, szK, defSz) => {
        const curSz = Number(slot[szK] ?? defSz);
        return `
          <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
            <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
            <span class="text-slate-200 shrink-0">${label}</span>
            <input type="number" value="${curSz}" min="4" max="20" step="1" title="${label}大小(px)" oninput="onSubSlotParamChange(${idx}, '${szK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${szK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
          </div>`;
      };
      const disCnt = Object.values(slot.rsCondEnabled || {}).filter(v => v === false).length;
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 flex-wrap">
            ${rNum('rsFastLen', '快', slot.rsFastLen, 1, 120)}
            ${rNum('rsSlowLen', '慢', slot.rsSlowLen, 2, 240)}
            ${rNum('rsMacdLen', '平', slot.rsMacdLen, 1, 240)}
            ${rNum('rsRsiShortLen', 'R短', slot.rsRsiShortLen, 2, 120)}
            ${rNum('rsRsiLongLen', 'R長', slot.rsRsiLongLen, 2, 240)}
            ${rNum('rsRsiLongMaLen', 'R長均', slot.rsRsiLongMaLen ?? 10, 2, 240)}
            ${rNum('rsShortPeakLen', '前高', slot.rsShortPeakLen, 0, 120)}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            ${rChk('rsShowDif', 'DIF')}
            ${rChk('rsShowMacd', 'MACD', 'accent-fuchsia-400')}
            ${rChk('rsShowOsc', 'OSC柱', 'accent-rose-400')}
            ${rChk('rsShowRsiShort', 'R短', 'accent-yellow-400')}
            ${rChk('rsShowRsiLong', 'R長', 'accent-orange-400')}
            ${rChk('rsShowRsiLongMa', 'R長均', 'accent-violet-400')}
            ${rChk('rsShowRsiMid', '中軸50', 'accent-slate-400')}
            ${rChk('rsShowSignals', '多空圖示', 'accent-emerald-400')}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-200">
            ${rChk('rsShowRebound', '▲反彈', 'accent-slate-200')}
            ${rChk('rsShowLaunch', '■發動點', 'accent-blue-500')}
            ${rChk('rsShowRally', '■起漲', 'accent-yellow-400')}
            ${rChk('rsShowPullbackRally', '■回檔起漲', 'accent-pink-400')}
            ${rChk('rsShowStrongBull', '■強多頭', 'accent-red-500')}
            <button type="button" onclick="openRsMacdCondModal(${idx})" class="px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 cursor-pointer">多空1~74圖示(${74 - disCnt}/74)</button>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            ${rCol('rsOscPosUpColor', '正增', '#ef4444')}
            ${rCol('rsOscPosDnColor', '正減', '#fca5a5')}
            ${rCol('rsOscNegUpColor', '負增', '#86efac')}
            ${rCol('rsOscNegDnColor', '負減', '#10b981')}
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-sky-300 select-none">線條粗細/樣式/顏色 與 底部標示大小/顏色 自訂</summary>
            <div class="mt-1.5 space-y-1">
              <div class="flex items-center gap-1 flex-wrap">
                ${rLineCtrl('DIF', 'rsDifColor', '#38bdf8', 'rsDifWidth', 1.45, 'rsDifStyle', 'solid')}
                ${rLineCtrl('MACD', 'rsMacdColor', '#e879f9', 'rsMacdWidth', 1.35, 'rsMacdStyle', 'solid')}
                ${rLineCtrl('R短', 'rsRsiShortColor', '#facc15', 'rsRsiShortWidth', 1.45, 'rsRsiShortStyle', 'solid')}
                ${rLineCtrl('R長', 'rsRsiLongColor', '#fb923c', 'rsRsiLongWidth', 1.35, 'rsRsiLongStyle', 'solid')}
                ${rLineCtrl('R長均', 'rsRsiLongMaColor', '#a78bfa', 'rsRsiLongMaWidth', 1.35, 'rsRsiLongMaStyle', 'solid')}
                ${rLineCtrl('中軸', 'rsRsiMidColor', '#64748b', 'rsRsiMidWidth', 1.0, 'rsRsiMidStyle', 'dashed')}
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${rMarkCtrl('▲反彈', 'rsReboundColor', '#ffffff', 'rsReboundSize', 7)}
                ${rMarkCtrl('■發動點', 'rsLaunchColor', '#3b82f6', 'rsLaunchSize', 7)}
                ${rMarkCtrl('■起漲', 'rsRallyColor', '#facc15', 'rsRallySize', 7)}
                ${rMarkCtrl('■回檔起漲', 'rsPullbackRallyColor', '#f472b6', 'rsPullbackRallySize', 7)}
                ${rMarkCtrl('■強多頭', 'rsStrongBullColor', '#ef4444', 'rsStrongBullSize', 7)}
              </div>
            </div>
          </details>
        </div>`;
    } else if (slot.type === 'exceed_charge') {
      const eCol = (k, t, defCol) => `<label class="flex items-center gap-0.5 cursor-pointer" title="${t}顏色"><input type="color" value="${slot[k] || defCol}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>${t}</span></label>`;
      const eNum = (k, t, v, min = 1, max = 240, step = 1, wCls = 'w-9') => `<label class="flex items-center gap-0.5 text-slate-400"><span>${t}</span><input type="number" value="${v}" min="${min}" max="${max}" step="${step}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value, false)" class="${wCls} bg-terminal-bg border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none"></label>`;
      const eChk = (k, t, cls = 'accent-sky-400') => `<label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot[k] !== false ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, '${k}', this.checked)" class="${cls} rounded"><span>${t}</span></label>`;
      const eLineCtrl = (label, colK, defCol, widK, defW, styK, defS) => {
        const curW = Number(slot[widK] ?? defW);
        const curS = String(slot[styK] || defS);
        return `
          <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
            <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
            <span class="text-slate-300 shrink-0">${label}</span>
            <input type="number" value="${curW}" min="0.5" max="5" step="0.5" title="${label}粗細" oninput="onSubSlotParamChange(${idx}, '${widK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${widK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
            <select title="${label}線條樣式" onchange="onSubSlotParamChange(${idx}, '${styK}', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 text-[9.5px] text-slate-200 cursor-pointer">
              <option value="solid" ${curS === 'solid' ? 'selected' : ''}>實</option>
              <option value="dashed" ${curS === 'dashed' ? 'selected' : ''}>虛</option>
              <option value="dotted" ${curS === 'dotted' ? 'selected' : ''}>點</option>
            </select>
          </div>`;
      };
      const eMarkCtrl = (label, colK, defCol, szK, defSz, shpK, defShp, isSqz = false) => {
        const curSz = Number(slot[szK] ?? defSz);
        const curShp = String(slot[shpK] || defShp);
        const opts = isSqz
          ? [
              ['dot', '●圓'], ['square', '■方'], ['diamond', '◆菱'], ['cross', '＋十'],
            ]
          : [
              ['triangle_up', '▲上'], ['triangle_dn', '▼下'], ['diamond', '◆菱'], ['circle', '●圓'], ['square', '■方'], ['star', '★星'],
            ];
        return `
          <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
            <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
            <span class="text-slate-200 shrink-0">${label}</span>
            <input type="number" value="${curSz}" min="4" max="20" step="1" title="${label}大小(px)" oninput="onSubSlotParamChange(${idx}, '${szK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${szK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
            <select title="${label}標記樣式" onchange="onSubSlotParamChange(${idx}, '${shpK}', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 text-[9.5px] text-slate-200 cursor-pointer">
              ${opts.map(([v, t]) => `<option value="${v}" ${curShp === v ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>`;
      };
      const curMaLen = Number(slot.ecMaLength) || 20;
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 flex-wrap">
            ${eNum('ecLength', '期數', slot.ecLength ?? 20, 2, 240)}
            <label class="flex items-center gap-0.5 text-slate-400"><span>動能均</span>
              <select onchange="onSubSlotParamChange(${idx}, 'ecMaLength', this.value)" class="bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-white text-[10px] cursor-pointer">
                <option value="20" ${curMaLen === 20 ? 'selected' : ''}>20</option>
                <option value="60" ${curMaLen === 60 ? 'selected' : ''}>60</option>
                <option value="120" ${curMaLen === 120 ? 'selected' : ''}>120</option>
                <option value="240" ${curMaLen === 240 ? 'selected' : ''}>240</option>
              </select>
            </label>
            ${eNum('ecKcMultLow', '微壓', slot.ecKcMultLow ?? 2.0, 0.2, 5, 0.1, 'w-10')}
            ${eNum('ecKcMultMid', '中壓', slot.ecKcMultMid ?? 1.5, 0.2, 5, 0.1, 'w-10')}
            ${eNum('ecKcMultHigh', '極壓', slot.ecKcMultHigh ?? 1.0, 0.2, 5, 0.1, 'w-10')}
          </div>
          <div class="flex items-center gap-1 flex-wrap">
            ${eNum('ecMinSqzLevel', '買等級', slot.ecMinSqzLevel ?? 1, 1, 3, 1, 'w-8')}
            ${eNum('ecMinSqzBars', '壓K數', slot.ecMinSqzBars ?? 1, 1, 60, 1, 'w-8')}
            ${eNum('ecReleaseWindow', '確認K', slot.ecReleaseWindow ?? 8, 1, 60, 1, 'w-8')}
            ${eNum('ecHighWinExitBars', '連弱賣', slot.ecHighWinExitBars ?? 2, 1, 20, 1, 'w-8')}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            ${eChk('ecShowMom', '動能柱', 'accent-rose-400')}
            ${eChk('ecShowMomMA', '動能均線', 'accent-slate-200')}
            ${eChk('ecShowSqueeze', '擠壓燈號', 'accent-yellow-400')}
            ${eChk('ecShowSignals', '買賣點', 'accent-amber-400')}
            ${eChk('ecShowHwBuy', '高勝買', 'accent-yellow-400')}
            ${eChk('ecShowHwSell', '高勝賣', 'accent-sky-400')}
            ${eChk('ecShowHrEntry', '高報進', 'accent-pink-400')}
            ${eChk('ecShowHrExit', '高報出', 'accent-lime-400')}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            ${eCol('ecStrongBullColor', '強多', '#ef4444')}
            ${eCol('ecWeakBullColor', '弱多', '#fca5a5')}
            ${eCol('ecStrongBearColor', '強空', '#10b981')}
            ${eCol('ecWeakBearColor', '弱空', '#86efac')}
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-amber-300 select-none">線條粗細/樣式/顏色 與 擠壓/買賣標記(大小/顏色/樣式) 自訂</summary>
            <div class="mt-1.5 space-y-1">
              <div class="flex items-center gap-1 flex-wrap">
                ${eLineCtrl('動能均線', 'ecMomMaColor', '#ffffff', 'ecMomMaWidth', 1.4, 'ecMomMaStyle', 'dashed')}
                ${eLineCtrl('零軸線', 'ecZeroColor', '#64748b', 'ecZeroWidth', 1.0, 'ecZeroStyle', 'dashed')}
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${eMarkCtrl('微壓', 'ecSqzLowColor', '#22c55e', 'ecSqzLowSize', 5, 'ecSqzLowShape', 'dot', true)}
                ${eMarkCtrl('中壓', 'ecSqzMidColor', '#facc15', 'ecSqzMidSize', 6, 'ecSqzMidShape', 'dot', true)}
                ${eMarkCtrl('極壓', 'ecSqzHighColor', '#ef4444', 'ecSqzHighSize', 7, 'ecSqzHighShape', 'dot', true)}
                ${eMarkCtrl('釋放', 'ecSqzRelColor', '#38bdf8', 'ecSqzRelSize', 8, 'ecSqzRelShape', 'diamond', true)}
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${eMarkCtrl('高勝買', 'ecHwBuyColor', '#facc15', 'ecHwBuySize', 8, 'ecHwBuyShape', 'triangle_up', false)}
                ${eMarkCtrl('高勝賣', 'ecHwSellColor', '#38bdf8', 'ecHwSellSize', 8, 'ecHwSellShape', 'triangle_dn', false)}
                ${eMarkCtrl('高報進', 'ecHrEntryColor', '#f472b6', 'ecHrEntrySize', 7, 'ecHrEntryShape', 'diamond', false)}
                ${eMarkCtrl('高報出', 'ecHrExitColor', '#a3e635', 'ecHrExitSize', 7, 'ecHrExitShape', 'circle', false)}
              </div>
            </div>
          </details>
        </div>`;
    } else if (slot.type === 'kd_st_filter') {
      const kCol = (k, t, defCol) => `<label class="flex items-center gap-0.5 cursor-pointer" title="${t}顏色"><input type="color" value="${slot[k] || defCol}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>${t}</span></label>`;
      const kNum = (k, t, v, min = 1, max = 500, step = 1, wCls = 'w-9') => `<label class="flex items-center gap-0.5 text-slate-400"><span>${t}</span><input type="number" value="${v}" min="${min}" max="${max}" step="${step}" oninput="onSubSlotParamChange(${idx}, '${k}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${k}', this.value, false)" class="${wCls} bg-terminal-bg border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none"></label>`;
      const kChk = (k, t, cls = 'accent-sky-400') => `<label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot[k] !== false ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, '${k}', this.checked)" class="${cls} rounded"><span>${t}</span></label>`;
      const kLineCtrl = (label, colK, defCol, widK, defW, styK, defS) => {
        const curW = Number(slot[widK] ?? defW);
        const curS = String(slot[styK] || defS);
        return `
          <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
            <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
            <span class="text-slate-300 shrink-0">${label}</span>
            <input type="number" value="${curW}" min="0.5" max="5" step="0.5" title="${label}粗細" oninput="onSubSlotParamChange(${idx}, '${widK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${widK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
            <select title="${label}線條樣式" onchange="onSubSlotParamChange(${idx}, '${styK}', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 text-[9.5px] text-slate-200 cursor-pointer">
              <option value="solid" ${curS === 'solid' ? 'selected' : ''}>實</option>
              <option value="dashed" ${curS === 'dashed' ? 'selected' : ''}>虛</option>
              <option value="dotted" ${curS === 'dotted' ? 'selected' : ''}>點</option>
            </select>
          </div>`;
      };
      const kMarkCtrl = (label, colK, defCol, szK, defSz, shpK, defShp) => {
        const curSz = Number(slot[szK] ?? defSz);
        const curShp = String(slot[shpK] || defShp);
        const opts = [['triangle_up', '▲上'], ['triangle_dn', '▼下'], ['diamond', '◆菱'], ['circle', '●圓'], ['square', '■方'], ['star', '★星']];
        return `
          <div class="flex items-center gap-1 bg-terminal-bg/70 border border-terminal-border/60 rounded px-1 py-0.5">
            <input type="color" value="${slot[colK] || defCol}" title="${label}顏色" oninput="onSubSlotParamChange(${idx}, '${colK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${colK}', this.value)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer shrink-0">
            <span class="text-slate-200 shrink-0">${label}</span>
            <input type="number" value="${curSz}" min="4" max="20" step="1" title="${label}大小(px)" oninput="onSubSlotParamChange(${idx}, '${szK}', this.value, true)" onchange="onSubSlotParamChange(${idx}, '${szK}', this.value, false)" class="w-8 bg-terminal-panel border border-terminal-border rounded px-0.5 text-center text-white">
            <select title="${label}標記樣式" onchange="onSubSlotParamChange(${idx}, '${shpK}', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-0.5 text-[9.5px] text-slate-200 cursor-pointer">
              ${opts.map(([v, t]) => `<option value="${v}" ${curShp === v ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>`;
      };
      const curObos = Number(slot.kdStStrictOBOS) === 1 ? 1 : 0;
      const curFam = ['mono', 'sans', 'serif'].includes(slot.kdStFontFamily) ? slot.kdStFontFamily : 'mono';
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 flex-wrap">
            ${kNum('kdStEmaLen', 'EMA', slot.kdStEmaLen ?? 200, 2, 500, 1, 'w-11')}
            ${kNum('kdStAtrLen', 'ATR', slot.kdStAtrLen ?? 10, 2, 200)}
            ${kNum('kdStAtrMult', '倍', slot.kdStAtrMult ?? 3.0, 0.2, 10, 0.1, 'w-10')}
            ${kNum('kdStKdLen', 'KD', slot.kdStKdLen ?? 5, 2, 120, 1, 'w-8')}
            ${kNum('kdStKLen', 'K平', slot.kdStKLen ?? 3, 1, 60, 1, 'w-8')}
            ${kNum('kdStDLen', 'D平', slot.kdStDLen ?? 3, 1, 60, 1, 'w-8')}
          </div>
          <div class="flex items-center gap-1 flex-wrap">
            ${kNum('kdStBodyRatio', '實體比', slot.kdStBodyRatio ?? 0.30, 0, 1, 0.05, 'w-11')}
            ${kNum('kdStMaxDistATR', 'ST乖離', slot.kdStMaxDistATR ?? 2.5, 0.1, 20, 0.1, 'w-10')}
            ${kNum('kdStFlatCheckBars', '橫盤K', slot.kdStFlatCheckBars ?? 10, 1, 100, 1, 'w-9')}
            ${kNum('kdStFlatCrossMax', '穿次', slot.kdStFlatCrossMax ?? 2, 0, 50, 1, 'w-8')}
            <label class="flex items-center gap-0.5 text-slate-400"><span>超買賣</span>
              <select onchange="onSubSlotParamChange(${idx}, 'kdStStrictOBOS', this.value)" class="bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-white text-[10px] cursor-pointer">
                <option value="0" ${curObos === 0 ? 'selected' : ''}>智慧放行</option>
                <option value="1" ${curObos === 1 ? 'selected' : ''}>嚴格排除</option>
              </select>
            </label>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
            ${kChk('kdStShowKD', 'K/D線', 'accent-yellow-400')}
            ${kChk('kdStShowKdDiff', 'K-D柱(獨立軸)', 'accent-rose-400')}
            ${kChk('kdStShowKdAvg', 'KD平均', 'accent-fuchsia-400')}
            ${kChk('kdStShowOBOS', '80/20線', 'accent-slate-400')}
            ${kChk('kdStShowSignals', '建議買賣', 'accent-rose-400')}
            ${kChk('kdStShowTrendStrip', '趨勢條', 'accent-emerald-400')}
            ${kChk('kdStShowStateDots', '6狀態條', 'accent-amber-400')}
            ${kChk('kdStShowMainOverlay', '主圖疊加', 'accent-cyan-400')}
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-amber-300 select-none">線條粗細/樣式/顏色、買賣標記 與 趨勢/6狀態色 自訂</summary>
            <div class="mt-1.5 space-y-1">
              <div class="flex items-center gap-1 flex-wrap">
                ${kLineCtrl('K值', 'kdStKColor', '#facc15', 'kdStKWidth', 1.5, 'kdStKStyle', 'solid')}
                ${kLineCtrl('D值', 'kdStDColor', '#38bdf8', 'kdStDWidth', 1.4, 'kdStDStyle', 'solid')}
                ${kLineCtrl('KD平均', 'kdStKdAvgColor', '#e879f9', 'kdStKdAvgWidth', 1.3, 'kdStKdAvgStyle', 'dashed')}
                ${kCol('kdStKdDiffPosColor', 'K-D正柱', '#ef4444')}
                ${kCol('kdStKdDiffNegColor', 'K-D負柱', '#10b981')}
                ${kLineCtrl('80/20', 'kdStObosColor', '#64748b', 'kdStObosWidth', 1.0, 'kdStObosStyle', 'dashed')}
                ${kLineCtrl('主圖EMA', 'kdStEmaColor', '#f59e0b', 'kdStEmaWidth', 1.5, 'kdStEmaStyle', 'solid')}
                ${kLineCtrl('主圖ST', 'kdStStUpColor', '#22c55e', 'kdStStWidth', 1.5, 'kdStStStyle', 'dashed')}
                ${kCol('kdStStDnColor', 'ST空', '#ef4444')}
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${kMarkCtrl('建議買', 'kdStBuyColor', '#ef4444', 'kdStBuySize', 8, 'kdStBuyShape', 'triangle_up')}
                ${kMarkCtrl('建議賣', 'kdStSellColor', '#10b981', 'kdStSellSize', 8, 'kdStSellShape', 'triangle_dn')}
              </div>
              <div class="flex items-center gap-1.5 flex-wrap text-slate-300">
                ${kCol('kdStTrendBullColor', '趨勢=多', '#ef4444')}
                ${kCol('kdStTrendFlatColor', '趨勢=盤', '#64748b')}
                ${kCol('kdStTrendBearColor', '趨勢=空', '#10b981')}
                ${kCol('kdStState1Color', '1買進', '#ef4444')}
                ${kCol('kdStState2Color', '2多回檔', '#fb923c')}
                ${kCol('kdStState3Color', '3反彈', '#facc15')}
                ${kCol('kdStState4Color', '4回檔', '#94a3b8')}
                ${kCol('kdStState5Color', '5跌深反彈', '#38bdf8')}
                ${kCol('kdStState6Color', '6空', '#10b981')}
              </div>
            </div>
          </details>
        </div>`;
    } else {
      paramsHtml = `
        <div class="space-y-1 font-mono text-[10px]">
          <div class="flex items-center gap-1 flex-wrap">
            <span class="text-slate-400">反轉</span>
            <input type="number" value="${slot.towerLen}" min="1" max="60" title="反轉計算期數" oninput="onSubSlotParamChange(${idx}, 'towerLen', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerLen', this.value, false)" class="w-9 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
            <select onchange="onSubSlotParamChange(${idx}, 'towerMode', this.value)" title="趨勢反轉判斷模式" class="bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-[10px] text-slate-200 focus:border-terminal-accent focus:outline-none cursor-pointer">
              <option value="1" ${Number(slot.towerMode) === 1 ? 'selected' : ''}>收盤極值</option>
              <option value="2" ${Number(slot.towerMode) === 2 ? 'selected' : ''}>K線高低</option>
              <option value="3" ${Number(slot.towerMode) === 3 ? 'selected' : ''}>寶塔高低</option>
            </select>
            <label class="flex items-center gap-0.5 cursor-pointer" style="color:${slot.towerMAColor}" title="顯示寶塔線均線">
              <input type="checkbox" ${slot.towerShowMA ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowMA', this.checked)" class="rounded cursor-pointer" style="accent-color:${slot.towerMAColor}">
              <input type="color" value="${slot.towerMAColor}" oninput="onSubSlotParamChange(${idx}, 'towerMAColor', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerMAColor', this.value, false)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer">
              <span>均</span>
            </label>
            <input type="number" value="${slot.towerMALen}" min="1" max="120" title="寶塔線均線期數" oninput="onSubSlotParamChange(${idx}, 'towerMALen', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerMALen', this.value, false)" class="w-8 bg-terminal-bg border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
            <label class="flex items-center gap-0.5 cursor-pointer" style="color:${slot.towerTrendMAColor}" title="顯示寶塔線趨勢均線">
              <input type="checkbox" ${slot.towerShowTrendMA ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowTrendMA', this.checked)" class="rounded cursor-pointer" style="accent-color:${slot.towerTrendMAColor}">
              <input type="color" value="${slot.towerTrendMAColor}" oninput="onSubSlotParamChange(${idx}, 'towerTrendMAColor', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerTrendMAColor', this.value, false)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer">
              <span>趨</span>
            </label>
            <input type="number" value="${slot.towerTrendMALen}" min="1" max="240" title="寶塔線趨勢均線期數" oninput="onSubSlotParamChange(${idx}, 'towerTrendMALen', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerTrendMALen', this.value, false)" class="w-8 bg-terminal-bg border border-terminal-border rounded px-0.5 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
          </div>
          <div class="flex items-center gap-1 flex-wrap text-[10px] text-slate-300">
            <label class="flex items-center gap-0.5 cursor-pointer" title="多頭磚顏色"><input type="color" value="${slot.towerUpColor}" oninput="onSubSlotParamChange(${idx}, 'towerUpColor', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerUpColor', this.value, false)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>紅</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer" title="空頭磚顏色"><input type="color" value="${slot.towerDownColor}" oninput="onSubSlotParamChange(${idx}, 'towerDownColor', this.value, true)" onchange="onSubSlotParamChange(${idx}, 'towerDownColor', this.value, false)" class="w-3 h-3 p-0 border-0 bg-transparent cursor-pointer"><span>綠</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.towerShowSignal ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowSignal', this.checked)" class="accent-red-400 rounded cursor-pointer"><span>買賣</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.towerShowPullback ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowPullback', this.checked)" class="accent-amber-400 rounded cursor-pointer"><span>回檔</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.towerShowRebound ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowRebound', this.checked)" class="accent-sky-400 rounded cursor-pointer"><span>反彈</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.towerShowOtherStates ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowOtherStates', this.checked)" class="accent-teal-400 rounded cursor-pointer"><span>狀態</span></label>
            <label class="flex items-center gap-0.5 cursor-pointer"><input type="checkbox" ${slot.towerShowBestMarks ? 'checked' : ''} onchange="onSubSlotParamChange(${idx}, 'towerShowBestMarks', this.checked)" class="accent-yellow-400 rounded cursor-pointer"><span>最佳</span></label>
          </div>
          <details class="bg-terminal-bg/50 border border-terminal-border/70 rounded px-1.5 py-1">
            <summary class="cursor-pointer text-[10px] text-sky-300 select-none">線圖樣式（顏色／粗細／線型）自訂</summary>
            <div class="mt-1.5 flex items-center gap-1 flex-wrap">
              ${subLineCtrl(idx, slot, '寶塔均', 'towerMAColor', '#f59e0b', 'towerMAWidth', 1.2, 'towerMAStyle', 'solid')}
              ${subLineCtrl(idx, slot, '趨勢均', 'towerTrendMAColor', '#e879f9', 'towerTrendMAWidth', 1.2, 'towerTrendMAStyle', 'solid')}
            </div>
          </details>
        </div>`;
    }
    return `
      <div class="bg-terminal-panel/90 border border-terminal-border rounded-lg p-2 ${slot.enabled === false ? 'opacity-60' : ''}">
        <div class="font-semibold text-slate-200 text-[11px] mb-1.5 flex items-center justify-between gap-1">
          <label class="flex items-center gap-1 cursor-pointer select-none">
            <input type="checkbox" ${slot.enabled !== false ? 'checked' : ''} onchange="onSubSlotEnabledChange(${idx}, this.checked)" class="accent-sky-400 rounded cursor-pointer">
            <span>${slotTitles[idx]}</span>
          </label>
          <div class="flex items-center gap-1">
            <select onchange="onSubSlotParamChange(${idx}, 'tfLevel', this.value)" title="副圖指標級別 (可獨立切換周線/月線)" class="bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-[10px] text-amber-300 focus:border-terminal-accent focus:outline-none cursor-pointer">
              <option value="auto" ${(slot.tfLevel || 'auto') === 'auto' ? 'selected' : ''}>隨主圖</option>
              <option value="1D" ${slot.tfLevel === '1D' ? 'selected' : ''}>日線</option>
              <option value="1W" ${slot.tfLevel === '1W' ? 'selected' : ''}>周線</option>
              <option value="1M" ${slot.tfLevel === '1M' ? 'selected' : ''}>月線</option>
            </select>
            <select onchange="onSubSlotTypeChange(${idx}, this.value)" class="bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 text-[10px] text-sky-300 focus:border-terminal-accent focus:outline-none cursor-pointer">
            <option value="vol" ${slot.type === 'vol' ? 'selected' : ''}>成交量(VOL)</option>
            <option value="macd" ${slot.type === 'macd' ? 'selected' : ''}>MACD</option>
            <option value="rsi" ${slot.type === 'rsi' ? 'selected' : ''}>RSI</option>
            <option value="tower" ${slot.type === 'tower' ? 'selected' : ''}>寶塔線(TOWER)</option>
            <option value="bbp_rsi" ${slot.type === 'bbp_rsi' ? 'selected' : ''}>BBP+RSI共振</option>
            <option value="rs_macd" ${slot.type === 'rs_macd' ? 'selected' : ''}>RS-MACD</option>
            <option value="exceed_charge" ${slot.type === 'exceed_charge' ? 'selected' : ''}>充能爆發(EXCEED)</option>
            <option value="kd_st_filter" ${slot.type === 'kd_st_filter' ? 'selected' : ''}>KD/超級趨勢過濾</option>
          </select>
          </div>
        </div>
        ${subFontBar(idx, slot)}
        ${paramsHtml}
      </div>`;
  }).join('');
}

function onSubSlotEnabledChange(slotIdx, isEnabled) {
  state.subSlots[slotIdx].enabled = Boolean(isEnabled);
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  renderSubSlotsUI();
  notifyIndicatorSettingsChanged();
}

function onSubSlotTypeChange(slotIdx, newType) {
  state.subSlots[slotIdx].type = newType;
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  renderSubSlotsUI();
  notifyIndicatorSettingsChanged();
}

function onSubSlotParamChange(slotIdx, field, val, skipRebuild = false) {
  const slot = state.subSlots[slotIdx];
  let needsRecalc = true;
  if (field.endsWith('Enabled') || field.startsWith('towerShow') || field.startsWith('bbpShow') || field.startsWith('rsShow') || field.startsWith('ecShow') || field.startsWith('kdStShow')) {
    slot[field] = Boolean(val);
    needsRecalc = false;
  } else if (field === 'tfLevel') {
    slot[field] = String(val || 'auto');
  } else if (field === 'kdStFontFamily' || field === 'subFontFamily') {
    const fam = ['mono', 'sans', 'serif'].includes(String(val)) ? String(val) : 'mono';
    slot.subFontFamily = fam;
    slot.kdStFontFamily = fam;
    needsRecalc = false;
  } else if (field === 'subFontColor') {
    slot.subFontColor = String(val || '').trim();
    needsRecalc = false;
    if (!skipRebuild) renderSubSlotsUI();
  } else if (field.endsWith('Color')) {
    slot[field] = String(val);
    needsRecalc = false;
    if (!skipRebuild) renderSubSlotsUI();
  } else if (field.endsWith('Style')) {
    slot[field] = ['solid', 'dashed', 'dotted'].includes(String(val)) ? String(val) : 'solid';
    needsRecalc = false;
  } else if (field.endsWith('Shape')) {
    const allowedShapes = ['dot', 'circle', 'square', 'diamond', 'cross', 'triangle_up', 'triangle_dn', 'star'];
    slot[field] = allowedShapes.includes(String(val)) ? String(val) : 'dot';
    needsRecalc = false;
  } else if (field === 'subFontSize' || field === 'ecFontSize' || field === 'kdStFontSize') {
    if (skipRebuild && String(val).trim() === '') return;
    const parsedFs = parseInt(val, 10);
    if (skipRebuild && (isNaN(parsedFs) || parsedFs < 8)) return;
    const clampedFs = Math.max(8, Math.min(18, isNaN(parsedFs) ? 10 : parsedFs));
    slot.subFontSize = clampedFs;
    slot.ecFontSize = clampedFs;
    slot.kdStFontSize = clampedFs;
    needsRecalc = false;
  } else if (field.startsWith('ecKcMult') || field === 'kdStAtrMult' || field === 'kdStBodyRatio' || field === 'kdStMaxDistATR') {
    if (skipRebuild && String(val).trim() === '') return;
    const parsedMult = parseFloat(val);
    if (skipRebuild && (isNaN(parsedMult) || (field !== 'kdStBodyRatio' && parsedMult <= 0))) return;
    if (field === 'kdStAtrMult') slot[field] = Math.max(0.2, Math.min(10.0, isNaN(parsedMult) ? 3.0 : parsedMult));
    else if (field === 'kdStBodyRatio') slot[field] = Math.max(0.0, Math.min(1.0, isNaN(parsedMult) ? 0.30 : parsedMult));
    else if (field === 'kdStMaxDistATR') slot[field] = Math.max(0.1, Math.min(20.0, isNaN(parsedMult) ? 2.5 : parsedMult));
    else {
      const defM = field === 'ecKcMultLow' ? 2.0 : (field === 'ecKcMultMid' ? 1.5 : 1.0);
      slot[field] = Math.max(0.2, Math.min(5.0, isNaN(parsedMult) ? defM : parsedMult));
    }
  } else if (field.endsWith('Width')) {
    if (skipRebuild && String(val).trim() === '') return;
    const parsedF = parseFloat(val);
    if (skipRebuild && (isNaN(parsedF) || parsedF < 0.5)) return;
    slot[field] = Math.max(0.5, Math.min(5, isNaN(parsedF) ? 1.4 : parsedF));
    needsRecalc = false;
  } else if (field.endsWith('Size')) {
    if (skipRebuild && String(val).trim() === '') return;
    const parsedS = parseInt(val, 10);
    if (skipRebuild && (isNaN(parsedS) || parsedS < 4)) return;
    slot[field] = Math.max(4, Math.min(20, isNaN(parsedS) ? 7 : parsedS));
    needsRecalc = false;
  } else {
    if (skipRebuild && String(val).trim() === '') return;
    const bounds = {
      vma1Period: [1, 240, 5], vma2Period: [1, 240, 10],
      macdFast: [2, 120, 12], macdSlow: [3, 200, 26], macdSignal: [2, 60, 9],
      rsi1Period: [2, 100, 6], rsi2Period: [2, 120, 12],
      towerLen: [1, 60, 3], towerMode: [1, 3, 1],
      towerMALen: [1, 120, 5], towerTrendMALen: [1, 240, 20],
      towerFloorLen: [5, 120, 30],
      bbpLen1: [1, 120, 5], bbpLen2: [1, 240, 20],
      bbpRsiLen: [2, 120, 5], bbpRsiLen2: [2, 240, 20],
      bbpRsiNeutral: [10, 90, 50], bbpLookback: [1, 120, 10],
      rsFastLen: [1, 120, 6], rsSlowLen: [2, 240, 38], rsMacdLen: [1, 240, 64],
      rsRsiShortLen: [2, 120, 5], rsRsiLongLen: [2, 240, 60], rsRsiLongMaLen: [2, 240, 10], rsShortPeakLen: [0, 120, 5],
      ecLength: [2, 240, 20], ecMaLength: [2, 240, 20], ecMinSqzLevel: [1, 3, 1],
      ecMinSqzBars: [1, 60, 1], ecReleaseWindow: [1, 60, 8], ecHighWinExitBars: [1, 20, 2],
      kdStEmaLen: [2, 500, 200], kdStAtrLen: [2, 200, 10], kdStKdLen: [2, 120, 5],
      kdStKLen: [1, 60, 3], kdStDLen: [1, 60, 3], kdStFlatCheckBars: [1, 100, 10],
      kdStFlatCrossMax: [0, 50, 2], kdStStrictOBOS: [0, 1, 0],
    }[field] || [1, 240, 5];
    const parsed = parseInt(val, 10);
    if (skipRebuild && (isNaN(parsed) || parsed < bounds[0])) return;
    slot[field] = Math.max(bounds[0], Math.min(bounds[1], isNaN(parsed) ? bounds[2] : parsed));
  }
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  notifyIndicatorSettingsChanged({ recalc: needsRecalc, skipScreener: skipRebuild });
}

const RS_MACD_BULL_SET = new Set([1, 2, 3, 16, 20, 24, 25, 32, 34, 37, 39, 40, 44, 51, 55, 58, 60, 64, 65, 68, 73, 74]);
const RS_MACD_BEAR_SET = new Set([5, 6, 9, 12, 14, 15, 17, 18, 21, 23, 27, 29, 30, 38, 45, 46, 47, 49, 53, 54, 57, 59, 63, 71]);
function getDefaultRsCondColor(num) {
  if (num === 73 || num === 74) return '#fde047';
  if (num === 16 || num === 32 || num === 65) return '#ff2d55';
  if (RS_MACD_BULL_SET.has(num)) return '#ef4444';
  if (RS_MACD_BEAR_SET.has(num)) return '#10b981';
  return '#38bdf8';
}
function getRsCondColor(slot, num) {
  return (slot?.rsCondColors && slot.rsCondColors[num]) || getDefaultRsCondColor(num);
}
let _activeRsModalSlotIdx = null;
function openRsMacdCondModal(slotIdx) {
  _activeRsModalSlotIdx = slotIdx;
  renderRsMacdCondModalGrid();
  document.getElementById('rsMacdCondModal')?.classList.remove('hidden');
}
function closeRsMacdCondModal() {
  document.getElementById('rsMacdCondModal')?.classList.add('hidden');
  _activeRsModalSlotIdx = null;
}
function renderRsMacdCondModalGrid() {
  const grid = document.getElementById('rsMacdCondGrid');
  if (!grid || _activeRsModalSlotIdx === null) return;
  const slot = state.subSlots[_activeRsModalSlotIdx];
  if (!slot) return;
  if (!slot.rsCondEnabled) slot.rsCondEnabled = {};
  if (!slot.rsCondColors) slot.rsCondColors = {};
  let html = '';
  for (let num = 1; num <= 74; num++) {
    const enabled = slot.rsCondEnabled[num] !== false;
    const col = getRsCondColor(slot, num);
    html += `
      <div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-terminal-panel border border-terminal-border ${enabled ? '' : 'opacity-50'}">
        <label class="flex items-center gap-1.5 cursor-pointer flex-1 min-w-0">
          <input type="checkbox" ${enabled ? 'checked' : ''} onchange="toggleRsCondItem(${_activeRsModalSlotIdx}, ${num}, this.checked)" class="accent-sky-400 rounded cursor-pointer">
          <span class="truncate text-slate-200">多空${num}</span>
        </label>
        <input type="color" value="${col}" oninput="colorRsCondItem(${_activeRsModalSlotIdx}, ${num}, this.value, true)" onchange="colorRsCondItem(${_activeRsModalSlotIdx}, ${num}, this.value, false)" class="w-5 h-5 p-0 border border-slate-600 rounded bg-transparent cursor-pointer shrink-0">
      </div>`;
  }
  grid.innerHTML = html;
}
function toggleRsCondItem(slotIdx, num, checked) {
  const slot = state.subSlots[slotIdx];
  if (!slot) return;
  if (!slot.rsCondEnabled) slot.rsCondEnabled = {};
  slot.rsCondEnabled[num] = Boolean(checked);
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  renderSubSlotsUI();
  notifyIndicatorSettingsChanged({ recalc: false });
}
function colorRsCondItem(slotIdx, num, color, skipModalRebuild) {
  const slot = state.subSlots[slotIdx];
  if (!slot) return;
  if (!slot.rsCondColors) slot.rsCondColors = {};
  slot.rsCondColors[num] = String(color);
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  if (!skipModalRebuild) renderRsMacdCondModalGrid();
  notifyIndicatorSettingsChanged({ recalc: false, skipScreener: true });
}
function batchSetRsConds(action) {
  if (_activeRsModalSlotIdx === null) return;
  const slot = state.subSlots[_activeRsModalSlotIdx];
  if (!slot) return;
  if (!slot.rsCondEnabled) slot.rsCondEnabled = {};
  if (!slot.rsCondColors) slot.rsCondColors = {};
  for (let num = 1; num <= 74; num++) {
    if (action === 'enableAll') slot.rsCondEnabled[num] = true;
    else if (action === 'disableAll') slot.rsCondEnabled[num] = false;
    else if (action === 'resetColors') delete slot.rsCondColors[num];
  }
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  renderRsMacdCondModalGrid();
  renderSubSlotsUI();
  notifyIndicatorSettingsChanged({ recalc: false });
}

function renderTimeframeConfigUI() {
  const box = document.getElementById('timeframeConfigContainer');
  if (!box) return;
  const tf = state.klineTimeframe;
  const cfg = state.tfConfigs[tf] || { label: tf, minutes: 0, defaultBars: 0 };
  const isMinute = tf.endsWith('m');
  box.innerHTML = `
    <span class="font-semibold text-slate-200 flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
      K線週期與分線參數設定
    </span>
    <span class="text-terminal-muted">目前週期：<b class="text-sky-300">${cfg.label}</b></span>
    ${isMinute ? `
      <label class="flex items-center gap-1 font-mono text-slate-300">
        <span>分線週期(分)</span>
        <input type="number" value="${cfg.minutes}" min="1" max="240" onchange="updateTimeframeConfig('${tf}', 'minutes', this.value)" class="w-12 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
      </label>
    ` : ''}
    <label class="flex items-center gap-1 font-mono text-slate-300">
      <span>預設顯示K棒數 (0=全部資料)</span>
      <input type="number" value="${cfg.defaultBars}" min="0" max="5000" onchange="updateTimeframeConfig('${tf}', 'defaultBars', this.value)" class="w-14 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
    </label>
    <span class="text-[10px] text-terminal-muted">日/周/月線以完整歷史資料庫聚合；期指分線由 TAIFEX 歷史+即時逐筆聚合，ETF/個股分線由 Yahoo+本機歷史快取聚合</span>
    <div class="w-full pt-1.5 mt-1 border-t border-terminal-border/70 flex flex-wrap items-center gap-2.5 text-[11px]">
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-200 hover:text-white font-semibold">
        <input id="limitLampEnabledInput" data-limit-lamp-key="enabled" type="checkbox" ${state.limitLampCfg?.enabled !== false ? 'checked' : ''} onchange="updateLimitLampCfg('enabled', this.checked, true)" class="accent-amber-400">
        <span>漲跌停亮燈</span>
      </label>
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-300" title="調整漲停亮燈顏色">
        <span>漲停燈</span>
        <input id="limitUpColorInput" data-limit-lamp-key="upColor" type="color" value="${state.limitLampCfg?.upColor || '#ff1744'}" oninput="updateLimitLampCfg('upColor', this.value, true)" onchange="updateLimitLampCfg('upColor', this.value, false)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer">
      </label>
      <span class="limit-lamp-pill-up text-[10px] font-mono">漲停</span>
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-300" title="調整跌停亮燈顏色">
        <span>跌停燈</span>
        <input id="limitDownColorInput" data-limit-lamp-key="downColor" type="color" value="${state.limitLampCfg?.downColor || '#00c853'}" oninput="updateLimitLampCfg('downColor', this.value, true)" onchange="updateLimitLampCfg('downColor', this.value, false)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer">
      </label>
      <span class="limit-lamp-pill-down text-[10px] font-mono">跌停</span>
      <button type="button" onclick="resetLimitLampCfg()" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-[10px]">預設色</button>
    </div>
  `;
}

async function updateTimeframeConfig(tf, field, val) {
  const cfg = state.tfConfigs[tf];
  if (!cfg) return;
  if (field === 'minutes') {
    cfg.minutes = Math.max(1, Math.min(240, parseInt(val, 10) || 5));
    cfg.label = `${cfg.minutes}分線`;
    const btn = document.querySelector(`#klineTimeframeControls .tf-btn[data-tf="${tf}"]`);
    if (btn) btn.textContent = `${cfg.minutes}`;
    Object.keys(state.intradayKlineCache).forEach(k => {
      if (k.startsWith(`${state.currentStockId}_${tf}_`)) delete state.intradayKlineCache[k];
    });
  } else if (field === 'defaultBars') {
    cfg.defaultBars = Math.max(0, Math.min(5000, parseInt(val, 10) || 0));
  }
  localStorage.setItem('kline_tf_configs_v3', JSON.stringify(state.tfConfigs));
  renderTimeframeConfigUI();
  await applyKlineTimeframe();
  renderMainFinancialChart();
}

function renderCrosshairStyleConfigUI() {
  const el = document.getElementById('crosshairStyleConfigContainer');
  if (!el) return;
  const st = (typeof normalizeCrosshairStyle === 'function')
    ? normalizeCrosshairStyle(state.crosshairStyle)
    : { color: '#d1d4dc', lockedColor: '#38bdf8', lineStyle: 'dashed', lineWidth: 1.0 };
  const swatches = ['#d1d4dc', '#ffffff', '#facc15', '#38bdf8', '#ef4444', '#22c55e', '#f472b6'];
  el.innerHTML = `
    <span class="font-semibold text-cyan-300 flex items-center gap-1.5 shrink-0">
      <span class="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
      十字游標線條設定
    </span>
    <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer">
      <span>顏色</span>
      <input type="color" value="${st.color}" oninput="onCrosshairStyleChange('color', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer" title="一般移動時十字游標顏色">
    </label>
    <div class="inline-flex items-center gap-1">
      ${swatches.map(c => `<button type="button" onclick="onCrosshairStyleChange('color', '${c}')" class="w-3.5 h-3.5 rounded border ${st.color.toLowerCase() === c.toLowerCase() ? 'border-white ring-1 ring-sky-400' : 'border-white/25'} cursor-pointer" style="background:${c}" title="套用顏色 ${c}"></button>`).join('')}
    </div>
    <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer">
      <span>鎖定色</span>
      <input type="color" value="${st.lockedColor}" oninput="onCrosshairStyleChange('lockedColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer" title="左鍵固定十字游標時的顏色">
    </label>
    <label class="inline-flex items-center gap-1 text-slate-300">
      <span>樣式</span>
      <select onchange="onCrosshairStyleChange('lineStyle', this.value)" class="bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 text-[11px] text-white cursor-pointer">
        <option value="dashed" ${st.lineStyle === 'dashed' ? 'selected' : ''}>虛線</option>
        <option value="solid" ${st.lineStyle === 'solid' ? 'selected' : ''}>實線</option>
        <option value="dotted" ${st.lineStyle === 'dotted' ? 'selected' : ''}>點線</option>
        <option value="dashdot" ${st.lineStyle === 'dashdot' ? 'selected' : ''}>點劃線</option>
      </select>
    </label>
    <label class="inline-flex items-center gap-1 text-slate-300 font-mono">
      <span>粗細</span>
      <input type="number" min="0.5" max="5" step="0.5" value="${st.lineWidth}" oninput="onCrosshairStyleChange('lineWidth', this.value)" class="w-12 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white focus:border-terminal-accent focus:outline-none">
      <span class="text-slate-400">px</span>
    </label>
    <button type="button" onclick="resetCrosshairStyleDefault()" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-[10.5px] cursor-pointer ml-auto">↺ 恢復預設</button>
  `;
}

function onCrosshairStyleChange(field, val) {
  const cur = (typeof normalizeCrosshairStyle === 'function')
    ? normalizeCrosshairStyle(state.crosshairStyle)
    : { color: '#d1d4dc', lockedColor: '#38bdf8', lineStyle: 'dashed', lineWidth: 1.0 };
  if (field === 'lineWidth') {
    const n = parseFloat(val);
    if (!Number.isFinite(n)) return;
    cur.lineWidth = Math.max(0.5, Math.min(5, Math.round(n * 2) / 2));
  } else if (field === 'lineStyle') {
    if (['solid', 'dashed', 'dotted', 'dashdot'].includes(val)) cur.lineStyle = val;
  } else if (field === 'color' || field === 'lockedColor') {
    if (/^#[0-9a-f]{6}$/i.test(String(val || '').trim())) cur[field] = String(val).trim();
  }
  state.crosshairStyle = cur;
  try { localStorage.setItem('crosshair_style_cfg_v1', JSON.stringify(cur)); } catch (_e) {}
  renderCrosshairStyleConfigUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function resetCrosshairStyleDefault() {
  state.crosshairStyle = (typeof DEFAULT_CROSSHAIR_STYLE === 'function')
    ? DEFAULT_CROSSHAIR_STYLE()
    : { color: '#d1d4dc', lockedColor: '#38bdf8', lineStyle: 'dashed', lineWidth: 1.0 };
  try { localStorage.setItem('crosshair_style_cfg_v1', JSON.stringify(state.crosshairStyle)); } catch (_e) {}
  renderCrosshairStyleConfigUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function toggleResetPresetMenu(forceOrEvent = null) {
  const menu = document.getElementById('resetPresetMenu');
  if (!menu) return;
  if (forceOrEvent && typeof forceOrEvent === 'object' && typeof forceOrEvent.stopPropagation === 'function') {
    forceOrEvent.stopPropagation();
    menu.classList.toggle('hidden');
  } else if (forceOrEvent === false) {
    menu.classList.add('hidden');
  } else if (forceOrEvent === true) {
    menu.classList.remove('hidden');
  } else {
    menu.classList.toggle('hidden');
  }
  updateResetPresetMenuUI();
}

function updateResetPresetMenuUI() {
  const hasCustom = Boolean(localStorage.getItem('custom_default_indicator_preset_v1'));
  const tagEl = document.getElementById('resetPresetTag');
  const btnEl = document.getElementById('resetDefaultBtn');
  if (tagEl) {
    tagEl.textContent = hasCustom ? '★本機預設' : '系統最新';
    tagEl.className = hasCustom ? 'text-[10px] text-emerald-400 font-semibold' : 'text-[10px] text-sky-300';
  }
  if (btnEl) {
    btnEl.title = hasCustom
      ? '還原為您儲存在本機的「新設定預設值」(含均線/主圖旗艦指標/副圖/版面)'
      : '還原網頁系統最新版本預設參數';
  }
}

function saveAsNewDefaultPreset() {
  let visibleBarsMap = {};
  try {
    visibleBarsMap = JSON.parse(localStorage.getItem('last_visible_bars_by_tf_v1') || '{}') || {};
  } catch (_e) {}
  // 儲存「新設定預設值」時自動整理卡片為零重疊幾何，並標記跨裝置自適應模式
  const cleanLayoutRatios = JSON.parse(JSON.stringify(state.layoutRatios || {}));
  if (typeof resolveNonOverlappingFreeRects === 'function') {
    cleanLayoutRatios.freeCardRects = resolveNonOverlappingFreeRects(cleanLayoutRatios.freeCardRects, 'desktop');
  }
  const preset = {
    savedAt: Date.now(),
    autoAdaptiveLayout: true,
    maConfigs: JSON.parse(JSON.stringify(state.maConfigs)),
    subSlots: JSON.parse(JSON.stringify(state.subSlots)),
    flagshipCfg: JSON.parse(JSON.stringify(state.flagshipCfg)),
    tfConfigs: JSON.parse(JSON.stringify(state.tfConfigs)),
    layoutRatios: cleanLayoutRatios,
    widgetLayoutOrders: JSON.parse(JSON.stringify(state.widgetLayoutOrders || {})),
    cardFontScales: JSON.parse(JSON.stringify(state.cardFontScales || {})),
    headerFreeCoords: state.headerFreeCoords ? JSON.parse(JSON.stringify(state.headerFreeCoords)) : null,
    lockBtnPos: typeof loadLayoutLockBtnPos === 'function' ? loadLayoutLockBtnPos() : null,
    elementStyles: JSON.parse(JSON.stringify(state.elementStyles || {})),
    tradeScoreCfg: state.tradeScoreCfg ? JSON.parse(JSON.stringify(state.tradeScoreCfg)) : null,
    tradeSignalBadgeCfg: state.tradeSignalBadgeCfg ? JSON.parse(JSON.stringify(state.tradeSignalBadgeCfg)) : null,
    mainChartVis: state.mainChartVis ? JSON.parse(JSON.stringify(state.mainChartVis)) : null,
    chartTradeLampCfg: state.chartTradeLampCfg ? JSON.parse(JSON.stringify(state.chartTradeLampCfg)) : null,
    bestMaBadgeStyle: state.bestMaBadgeStyle ? JSON.parse(JSON.stringify(state.bestMaBadgeStyle)) : null,
    versionInfoBadgeCfg: state.versionInfoBadgeCfg ? JSON.parse(JSON.stringify(state.versionInfoBadgeCfg)) : null,
    crosshairStyle: state.crosshairStyle ? JSON.parse(JSON.stringify(state.crosshairStyle)) : null,
    chartTagStyle: state.chartTagStyle ? JSON.parse(JSON.stringify(state.chartTagStyle)) : null,
    limitLampCfg: state.limitLampCfg ? JSON.parse(JSON.stringify(state.limitLampCfg)) : null,
    backtestEndLineCfg: (() => {
      try { return JSON.parse(localStorage.getItem('backtest_end_line_cfg_v1') || 'null'); } catch (_e) { return null; }
    })(),
    crosshairTooltipPos: state.crosshairTooltipPos ? JSON.parse(JSON.stringify(state.crosshairTooltipPos)) : null,
    priceAdjustMode: state.priceAdjustMode || 'raw',
    visibleBarsMap,
  };
  localStorage.setItem('custom_default_indicator_preset_v1', JSON.stringify(preset));
  localStorage.setItem('applied_default_preset_ts_v1', String(preset.savedAt));
  // 僅儲存於本機瀏覽器為主，不覆寫雲端／他機設定；除非使用者主動執行「還原最新預設值」，否則永遠保留本機設定
  state.layoutRatios = cleanLayoutRatios;
  localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
  if (typeof applyAllCardFontScales === 'function') applyAllCardFontScales();
  if (typeof applyLayoutRatios === 'function') applyLayoutRatios();
  if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
  requestAnimationFrame(() => { if (typeof renderAllCharts === 'function') renderAllCharts(); });
  updateResetPresetMenuUI();
  showActionToast('★ 已儲存「新設定預設值」至本機！除非執行「還原最新預設值」，否則維持本機設定');
}

async function resetAllIndicatorParams(forceLatestSystem = false) {
  let customPreset = null;
  if (!forceLatestSystem) {
    try {
      customPreset = JSON.parse(localStorage.getItem('custom_default_indicator_preset_v1') || 'null');
    } catch (_e) {}
  }
  if (customPreset && typeof customPreset === 'object' && Array.isArray(customPreset.maConfigs) && Array.isArray(customPreset.subSlots)) {
    state.maConfigs = customPreset.maConfigs.map((m, i) => ({ ...DEFAULT_PARAMS.maConfigs[i], ...m }));
    state.subSlots = customPreset.subSlots.map((s, i) => ({ ...DEFAULT_SUB_SLOT(), ...DEFAULT_PARAMS.subSlots[i], ...s }));
    if (customPreset.flagshipCfg && typeof customPreset.flagshipCfg === 'object') {
      state.flagshipCfg = normalizeFlagshipCfg(customPreset.flagshipCfg);
    }
    if (customPreset.tfConfigs && typeof customPreset.tfConfigs === 'object') {
      Object.keys(DEFAULT_TF_CONFIGS).forEach(k => {
        state.tfConfigs[k] = { ...DEFAULT_TF_CONFIGS[k], ...(customPreset.tfConfigs[k] || {}) };
      });
    }
    if (customPreset.layoutRatios && typeof customPreset.layoutRatios === 'object') {
      state.layoutRatios = JSON.parse(JSON.stringify(customPreset.layoutRatios));
      if (typeof resolveNonOverlappingFreeRects === 'function') {
        state.layoutRatios.freeCardRects = resolveNonOverlappingFreeRects(state.layoutRatios.freeCardRects);
      }
    }
    if (customPreset.widgetLayoutOrders && typeof customPreset.widgetLayoutOrders === 'object') {
      state.widgetLayoutOrders = JSON.parse(JSON.stringify(customPreset.widgetLayoutOrders));
      localStorage.setItem('dashboard_widget_layout_v1', JSON.stringify(state.widgetLayoutOrders));
      if (typeof applyAllWidgetLayoutOrders === 'function') applyAllWidgetLayoutOrders();
    }
    if (customPreset.cardFontScales && typeof customPreset.cardFontScales === 'object') {
      state.cardFontScales = JSON.parse(JSON.stringify(customPreset.cardFontScales));
      localStorage.setItem('dashboard_card_font_scales_v1', JSON.stringify(state.cardFontScales));
      if (typeof applyAllCardFontScales === 'function') applyAllCardFontScales();
    }
    if (customPreset.headerFreeCoords !== undefined) {
      state.headerFreeCoords = customPreset.headerFreeCoords ? JSON.parse(JSON.stringify(customPreset.headerFreeCoords)) : null;
      if (state.headerFreeCoords) localStorage.setItem('dashboard_header_free_pos_v1', JSON.stringify(state.headerFreeCoords));
      else localStorage.removeItem('dashboard_header_free_pos_v1');
    }
    if (customPreset.lockBtnPos !== undefined) {
      if (customPreset.lockBtnPos) localStorage.setItem('dashboard_lock_btn_pos_v1', JSON.stringify(customPreset.lockBtnPos));
      else localStorage.removeItem('dashboard_lock_btn_pos_v1');
      if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
    }
    if (customPreset.elementStyles && typeof customPreset.elementStyles === 'object') {
      state.elementStyles = JSON.parse(JSON.stringify(customPreset.elementStyles));
      localStorage.setItem('dashboard_element_styles_v1', JSON.stringify(state.elementStyles));
      if (typeof renderElementStyleSheet === 'function') renderElementStyleSheet();
    }
    if (customPreset.tradeScoreCfg && typeof customPreset.tradeScoreCfg === 'object') {
      state.tradeScoreCfg = typeof normalizeTradeScoreCfg === 'function'
        ? normalizeTradeScoreCfg(customPreset.tradeScoreCfg)
        : JSON.parse(JSON.stringify(customPreset.tradeScoreCfg));
      localStorage.setItem('trade_score_cfg_v1', JSON.stringify(state.tradeScoreCfg));
    }
    if (customPreset.tradeSignalBadgeCfg && typeof customPreset.tradeSignalBadgeCfg === 'object') {
      state.tradeSignalBadgeCfg = JSON.parse(JSON.stringify(customPreset.tradeSignalBadgeCfg));
      localStorage.setItem('trade_signal_badge_cfg_v1', JSON.stringify(state.tradeSignalBadgeCfg));
      if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
    }
    if (customPreset.mainChartVis && typeof customPreset.mainChartVis === 'object') {
      state.mainChartVis = typeof normalizeMainChartVis === 'function'
        ? normalizeMainChartVis(customPreset.mainChartVis)
        : JSON.parse(JSON.stringify(customPreset.mainChartVis));
      localStorage.setItem('main_chart_vis_cfg_v1', JSON.stringify(state.mainChartVis));
      if (typeof updateMainVisBtnBadge === 'function') updateMainVisBtnBadge();
    }
    if (customPreset.chartTradeLampCfg && typeof customPreset.chartTradeLampCfg === 'object') {
      state.chartTradeLampCfg = typeof normalizeChartTradeLampCfg === 'function'
        ? normalizeChartTradeLampCfg(customPreset.chartTradeLampCfg)
        : JSON.parse(JSON.stringify(customPreset.chartTradeLampCfg));
      localStorage.setItem('chart_trade_lamp_cfg_v1', JSON.stringify(state.chartTradeLampCfg));
    }
    if (customPreset.bestMaBadgeStyle && typeof customPreset.bestMaBadgeStyle === 'object') {
      state.bestMaBadgeStyle = JSON.parse(JSON.stringify(customPreset.bestMaBadgeStyle));
      localStorage.setItem('best_ma_badge_style_v1', JSON.stringify(state.bestMaBadgeStyle));
      if (typeof refreshBestMaBadgeLayout === 'function') refreshBestMaBadgeLayout();
    }
    if (customPreset.versionInfoBadgeCfg && typeof customPreset.versionInfoBadgeCfg === 'object') {
      state.versionInfoBadgeCfg = JSON.parse(JSON.stringify(customPreset.versionInfoBadgeCfg));
      localStorage.setItem('version_info_badge_cfg_v1', JSON.stringify(state.versionInfoBadgeCfg));
      if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
    }
    if (customPreset.crosshairStyle && typeof customPreset.crosshairStyle === 'object') {
      state.crosshairStyle = typeof normalizeCrosshairStyle === 'function'
        ? normalizeCrosshairStyle(customPreset.crosshairStyle)
        : JSON.parse(JSON.stringify(customPreset.crosshairStyle));
      localStorage.setItem('crosshair_style_cfg_v1', JSON.stringify(state.crosshairStyle));
      if (typeof renderCrosshairStyleConfigUI === 'function') renderCrosshairStyleConfigUI();
    }
    if (customPreset.chartTagStyle && typeof customPreset.chartTagStyle === 'object') {
      state.chartTagStyle = typeof normalizeChartTagStyle === 'function'
        ? normalizeChartTagStyle(customPreset.chartTagStyle)
        : JSON.parse(JSON.stringify(customPreset.chartTagStyle));
      localStorage.setItem('chart_tag_style_cfg_v1', JSON.stringify(state.chartTagStyle));
    }
    if (customPreset.limitLampCfg && typeof customPreset.limitLampCfg === 'object') {
      state.limitLampCfg = typeof normalizeLimitLampCfg === 'function'
        ? normalizeLimitLampCfg(customPreset.limitLampCfg)
        : JSON.parse(JSON.stringify(customPreset.limitLampCfg));
      localStorage.setItem('limit_lamp_cfg_v1', JSON.stringify(state.limitLampCfg));
      if (typeof applyLimitLampTheme === 'function') applyLimitLampTheme();
    }
    if (customPreset.backtestEndLineCfg && typeof customPreset.backtestEndLineCfg === 'object') {
      localStorage.setItem('backtest_end_line_cfg_v1', JSON.stringify(customPreset.backtestEndLineCfg));
    }
    if (customPreset.crosshairTooltipPos !== undefined) {
      state.crosshairTooltipPos = customPreset.crosshairTooltipPos ? JSON.parse(JSON.stringify(customPreset.crosshairTooltipPos)) : null;
      if (state.crosshairTooltipPos) localStorage.setItem('crosshair_tooltip_pos_v1', JSON.stringify(state.crosshairTooltipPos));
      else localStorage.removeItem('crosshair_tooltip_pos_v1');
    }
    if (customPreset.priceAdjustMode) {
      state.priceAdjustMode = customPreset.priceAdjustMode;
      localStorage.setItem('kline_price_adjust_v1', state.priceAdjustMode);
    }
    if (customPreset.visibleBarsMap && typeof customPreset.visibleBarsMap === 'object') {
      localStorage.setItem('last_visible_bars_by_tf_v1', JSON.stringify(customPreset.visibleBarsMap));
    }
    showActionToast('已套用本機「新設定預設值」並依目前設備自動防重疊編排');
  } else {
    if (forceLatestSystem) {
      localStorage.removeItem('custom_default_indicator_preset_v1');
      localStorage.removeItem('applied_default_preset_ts_v1');
    }
    // 抓取網頁系統最新版本之預設值 (./data/default_user_preset.json)；若無則回退程式內建最新預設
    let latestWebPreset = null;
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetch(`./data/default_user_preset.json?t=${Date.now()}`, { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(tid);
      if (r.ok) {
        const j = await r.json();
        if (j && typeof j === 'object' && Array.isArray(j.maConfigs) && Array.isArray(j.subSlots)) {
          latestWebPreset = j;
        }
      }
    } catch (_e) {}

    if (latestWebPreset && typeof applyDefaultPresetSnapshotToStorage === 'function' && typeof reloadStateFromLocalStorage === 'function') {
      applyDefaultPresetSnapshotToStorage(latestWebPreset, { saveAsLocalCustom: false });
      reloadStateFromLocalStorage();
      const verTag = (typeof APP_VERSION_INFO !== 'undefined' && APP_VERSION_INFO?.current) ? ` (${APP_VERSION_INFO.current})` : '';
      showActionToast(`已還原網頁系統「最新預設值」${verTag}`);
    } else {
      state.maConfigs = JSON.parse(JSON.stringify(DEFAULT_PARAMS.maConfigs));
      state.subSlots = JSON.parse(JSON.stringify(DEFAULT_PARAMS.subSlots));
      state.flagshipCfg = DEFAULT_FLAGSHIP_CFG();
      state.tfConfigs = JSON.parse(JSON.stringify(DEFAULT_TF_CONFIGS));
      state.layoutRatios = { leftPct: 66.7, rightHeights: [34, 33, 33], chartHeights: [0.50, 0.16, 0.17, 0.17] };
      state.headerFreeCoords = null;
      localStorage.removeItem('dashboard_header_free_pos_v1');
      localStorage.removeItem('dashboard_lock_btn_pos_v1');
      if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
      showActionToast(forceLatestSystem ? '已還原網頁系統最新預設參數' : '已恢復預設參數');
    }
  }
  localStorage.setItem('ma_configs_v2', JSON.stringify(state.maConfigs));
  localStorage.setItem('subchart_slots_v3', JSON.stringify(state.subSlots));
  localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
  localStorage.setItem('kline_tf_configs_v3', JSON.stringify(state.tfConfigs));
  localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));

  applyLayoutRatios();
  if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
  renderMAControlsUI();
  renderSubSlotsUI();
  renderTimeframeConfigUI();
  renderFlagshipDrawerUI();
  updateResetPresetMenuUI();
  applyKlineTimeframe().then(() => renderMainFinancialChart());
}

function toggleParamDrawer() {
  state.paramDrawerOpen = !state.paramDrawerOpen;
  const drawer = document.getElementById('indicatorParamDrawer');
  const arrow = document.getElementById('paramDrawerArrow');
  if (state.paramDrawerOpen) {
    drawer.classList.remove('hidden');
    arrow.textContent = '▲';
  } else {
    drawer.classList.add('hidden');
    arrow.textContent = '▼';
  }
  renderMainFinancialChart();
  saveUiViewState();
}

function getDrawingKey() {
  return `${state.currentStockId}_${state.klineTimeframe || '1D'}`;
}

function toggleDrawToolbar() {
  state.drawDrawerOpen = !state.drawDrawerOpen;
  const drawer = document.getElementById('drawToolbarDrawer');
  const arrow = document.getElementById('drawToolbarArrow');
  if (drawer) drawer.classList.toggle('hidden', !state.drawDrawerOpen);
  if (arrow) arrow.textContent = state.drawDrawerOpen ? '▲' : '▼';
  if (!state.drawDrawerOpen) setDrawTool('pointer');
  renderMainFinancialChart();
  saveUiViewState();
}

function setDrawTool(tool) {
  state.drawTool = tool;
  state.drawPendingPoint = null;
  state.drawPendingChannel = null;
  state.drawPreviewPoint = null;
  const fc = document.getElementById('financialCanvas');
  if (fc) fc.style.touchAction = tool !== 'pointer' ? 'none' : 'pan-x pan-y pinch-zoom';
  if (tool === 'arrow_up') {
    state.drawColor = '#ef4444';
    const inp = document.getElementById('drawColorInput');
    if (inp) inp.value = '#ef4444';
  } else if (tool === 'arrow_down') {
    state.drawColor = '#22c55e';
    const inp = document.getElementById('drawColorInput');
    if (inp) inp.value = '#22c55e';
  } else if (tool === 'star') {
    state.drawColor = '#facc15';
    const inp = document.getElementById('drawColorInput');
    if (inp) inp.value = '#facc15';
  } else if (tool === 'check') {
    state.drawColor = '#38bdf8';
    const inp = document.getElementById('drawColorInput');
    if (inp) inp.value = '#38bdf8';
  }
  const textWrap = document.getElementById('drawTextWrap');
  if (textWrap) {
    const selList = state.chartDrawings?.[getDrawingKey()] || [];
    const selItem = selList.find(d => d.id === state.selectedDrawingId);
    textWrap.classList.toggle('hidden', !(tool === 'text' || selItem?.type === 'text'));
  }
  document.querySelectorAll('#drawToolButtons .draw-tool-btn').forEach(btn => {
    const active = btn.dataset.tool === tool;
    const t = btn.dataset.tool;
    const baseCol = t === 'arrow_up' ? 'text-red-400 font-bold'
      : (t === 'arrow_down' ? 'text-emerald-400 font-bold'
      : (t === 'star' ? 'text-yellow-300 font-bold'
      : (t === 'check' || t === 'channel' ? 'text-sky-300'
      : (t === 'fib' ? 'text-amber-300'
      : (t === 'range_box' ? 'text-cyan-300' : 'text-slate-300 hover:text-white')))));
    btn.className = active
      ? 'draw-tool-btn px-2 py-0.5 rounded text-[11px] bg-terminal-accent text-white font-medium'
      : `draw-tool-btn px-2 py-0.5 rounded text-[11px] bg-terminal-bg border border-terminal-border ${baseCol}`;
  });
  const hint = document.getElementById('drawHintText');
  if (hint) {
    const hints = {
      pointer: '點選線條／標記可改色字樣式；已完成元件需左鍵長壓 1 秒以上才可搬移或調整大小；雙擊斜線切換延伸',
      vline: '移動預覽，點擊放置垂直線（移動既有元件需長壓左鍵 1 秒）',
      hline: '移動預覽，點擊放置水平價位線（移動既有元件需長壓左鍵 1 秒）',
      trendline: '按住拖曳或兩點點擊畫斜線；雙擊線段可頭尾延伸/還原 (右鍵/Esc取消)',
      ray: '按住拖曳或兩點點擊畫單向延伸射線 (右鍵/Esc取消)',
      extline: '按住拖曳或兩點點擊畫雙向無限延長線 (右鍵/Esc取消)',
      channel: '步驟1：拖曳或點擊設定底線兩點 → 步驟2：移動點擊第3點設定平行通道寬度 (右鍵/Esc取消)',
      fib: '按住拖曳或兩點點擊拉出黃金分割回撤價位 (0% ~ 100%)',
      range_box: '按住拖曳或兩點點擊畫區間測距盒，顯示漲跌幅%、點數與K棒數',
      text: '點擊圖面放置文字註記，輸入內容按 Enter 完成；雙擊既有文字可重新編輯',
      circle: '點擊放置，或按住拖曳不限大小縮放',
      square: '按住拖曳可畫任意長方形/正方形，不限大小',
      arrow_up: '點擊放置紅↑買進標記，或按住拖曳縮放',
      arrow_down: '點擊放置綠↓賣出標記，或按住拖曳縮放',
      star: '點擊放置★轉折星標，或按住拖曳縮放',
      check: '點擊放置✔確認標記，或按住拖曳縮放',
      eraser: '點選欲刪除的單一線條或標記即可移除',
    };
    hint.textContent = hints[tool] || '';
  }
  renderMainFinancialChart();
}

function getRayEndCoords(x1, y1, x2, y2, minX, maxX, minY, maxY) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.hypot(dx, dy) < 1e-4) return { ex: x2, ey: y2 };
  let tMax = Infinity;
  if (Math.abs(dx) >= 1e-6) {
    const tx = dx > 0 ? (maxX - x1) / dx : (minX - x1) / dx;
    if (tx > 0) tMax = Math.min(tMax, tx);
  }
  if (Math.abs(dy) >= 1e-6) {
    const ty = dy > 0 ? (maxY - y1) / dy : (minY - y1) / dy;
    if (ty > 0) tMax = Math.min(tMax, ty);
  }
  if (!Number.isFinite(tMax) || tMax <= 0) return { ex: x2, ey: y2 };
  return { ex: x1 + tMax * dx, ey: y1 + tMax * dy };
}

function applySelectedDrawingText(val) {
  const txt = String(val ?? '');
  state.drawTextValue = txt;
  if (!state.selectedDrawingId) return;
  const list = state.chartDrawings[getDrawingKey()] || [];
  const sel = list.find(d => d.id === state.selectedDrawingId && d.type === 'text');
  if (sel) {
    sel.text = txt.trim() || '文字註記';
    localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
    renderMainFinancialChart();
  }
}

function getDrawingDashPattern(dashStyle, lineWidth = 2) {
  const lw = Math.max(1, Number(lineWidth) || 2);
  switch (dashStyle) {
    case 'dashed': return [Math.max(8, lw * 4), Math.max(5, lw * 2.5)];
    case 'dotted': return [Math.max(1.5, lw), Math.max(3, lw * 2.2)];
    case 'dashdot': return [Math.max(10, lw * 4.5), Math.max(4, lw * 1.8), Math.max(2, lw), Math.max(4, lw * 1.8)];
    default: return [];
  }
}

function getExtendedTrendCoords(x1, y1, x2, y2, minX, maxX, minY, maxY) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.hypot(dx, dy) < 1e-4) return { ex1: x1, ey1: y1, ex2: x2, ey2: y2 };
  let tMin = -Infinity;
  let tMax = Infinity;
  if (Math.abs(dx) >= 1e-6) {
    const tx1 = (minX - x1) / dx;
    const tx2 = (maxX - x1) / dx;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  } else if (x1 < minX || x1 > maxX) {
    return { ex1: x1, ey1: y1, ex2: x2, ey2: y2 };
  }
  if (Math.abs(dy) >= 1e-6) {
    const ty1 = (minY - y1) / dy;
    const ty2 = (maxY - y1) / dy;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  } else if (y1 < minY || y1 > maxY) {
    return { ex1: x1, ey1: y1, ex2: x2, ey2: y2 };
  }
  if (tMin > tMax || !Number.isFinite(tMin) || !Number.isFinite(tMax)) {
    return { ex1: x1, ey1: y1, ex2: x2, ey2: y2 };
  }
  return {
    ex1: x1 + tMin * dx,
    ey1: y1 + tMin * dy,
    ex2: x1 + tMax * dx,
    ey2: y1 + tMax * dy,
  };
}

function updateDrawStyle() {
  const col = document.getElementById('drawColorInput')?.value;
  const wid = Number(document.getElementById('drawWidthInput')?.value);
  const dash = document.getElementById('drawDashInput')?.value;
  const sz = Number(document.getElementById('drawSizeInput')?.value);
  if (col) state.drawColor = col;
  if (!isNaN(wid) && wid >= 1) state.drawLineWidth = Math.max(1, wid);
  if (dash) state.drawDashStyle = dash;
  if (!isNaN(sz) && sz >= 8) state.drawShapeSize = Math.max(8, sz);
  if (state.selectedDrawingId) {
    const list = state.chartDrawings[getDrawingKey()] || [];
    const sel = list.find(d => d.id === state.selectedDrawingId);
    if (sel) {
      if (col) sel.color = state.drawColor;
      sel.lineWidth = state.drawLineWidth;
      sel.dashStyle = state.drawDashStyle;
      sel.size = state.drawShapeSize;
      localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
    }
  }
  renderMainFinancialChart();
}

function duplicateSelectedDrawing(sourceItem = null) {
  const k = getDrawingKey();
  const list = state.chartDrawings[k];
  if (!Array.isArray(list) || !list.length) return;
  const src = sourceItem || list.find(d => d.id === state.selectedDrawingId);
  if (!src) {
    const hint = document.getElementById('drawHintText');
    if (hint) hint.textContent = '請先滑鼠點選要複製的線條或圖形';
    return;
  }
  const fullArr = state.klineData || [];
  const maxIdx = Math.max(0, fullArr.length - 1);
  const sc = state.lastMainScale;
  const priceSpan = sc ? Math.max(1e-4, sc.maxP - sc.minP) : Math.max(1, (src.price1 || 100) * 0.05);
  const dPrice = src.type === 'vline' ? 0 : -priceSpan * 0.035;
  const stepIdx = src.type === 'hline' ? 0 : Math.max(1, Math.round((sc?.dataLen || 60) * 0.03));
  const copy = { ...src, id: Date.now() + Math.floor(Math.random() * 1000) };
  if (fullArr.length && copy.idx1 !== undefined) {
    const maxOriginalIdx = (copy.idx2 !== undefined) ? Math.max(copy.idx1, copy.idx2) : copy.idx1;
    const dir = (maxOriginalIdx + stepIdx <= maxIdx) ? 1 : -1;
    const ni1 = Math.min(maxIdx, Math.max(0, copy.idx1 + dir * stepIdx));
    copy.idx1 = ni1;
    copy.date1 = fullArr[ni1]?.date || copy.date1;
    if (copy.idx2 !== undefined) {
      const ni2 = Math.min(maxIdx, Math.max(0, copy.idx2 + dir * stepIdx));
      copy.idx2 = ni2;
      copy.date2 = fullArr[ni2]?.date || copy.date2;
    }
    if (copy.idx3 !== undefined) {
      const ni3 = Math.min(maxIdx, Math.max(0, copy.idx3 + dir * stepIdx));
      copy.idx3 = ni3;
      copy.date3 = fullArr[ni3]?.date || copy.date3;
    }
  }
  if (copy.price1 !== undefined) copy.price1 = copy.price1 + dPrice;
  if (copy.price2 !== undefined) copy.price2 = copy.price2 + dPrice;
  if (copy.price3 !== undefined) copy.price3 = copy.price3 + dPrice;
  list.push(copy);
  state.selectedDrawingId = copy.id;
  localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
  renderMainFinancialChart();
}

function undoLastDrawing() {
  const k = getDrawingKey();
  const list = state.chartDrawings[k];
  if (Array.isArray(list) && list.length) {
    list.pop();
    localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
    renderMainFinancialChart();
  }
}

function clearCurrentDrawings() {
  const k = getDrawingKey();
  if (state.chartDrawings[k]) {
    delete state.chartDrawings[k];
    localStorage.setItem('chart_drawings_v1', JSON.stringify(state.chartDrawings));
  }
  state.drawPendingPoint = null;
  state.drawPreviewPoint = null;
  renderMainFinancialChart();
}

function toggleFlagshipDrawer() {
  state.flagshipDrawerOpen = !state.flagshipDrawerOpen;
  const drawer = document.getElementById('flagshipDrawer');
  const arrow = document.getElementById('flagshipDrawerArrow');
  if (state.flagshipDrawerOpen) {
    drawer.classList.remove('hidden');
    if (arrow) arrow.textContent = '▲';
    renderFlagshipDrawerUI();
  } else {
    drawer.classList.add('hidden');
    if (arrow) arrow.textContent = '▼';
  }
  renderMainFinancialChart();
  saveUiViewState();
}

function updateFlagshipCfg(key, val, isLiveInput = false) {
  let nextVal = val;
  if (typeof state.flagshipCfg[key] === 'number') {
    const rawStr = String(val ?? '').trim();
    if (isLiveInput && (rawStr === '' || rawStr === '-' || rawStr.endsWith('.'))) return;
    const parsed = Number(rawStr);
    if (!Number.isFinite(parsed)) return;
    nextVal = parsed;
  }
  state.flagshipCfg[key] = nextVal;
  localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
  if ((key === 'enableMtf3K' || key === 'enableSystem') && state.flagshipCfg.enableSystem && state.flagshipCfg.enableMtf3K && typeof ensureMtf3KData === 'function') {
    ensureMtf3KData(state.currentStockId);
  }
  const isStyleOnlyKey = String(key).startsWith('col') || [
    'stLineWidth', 'stLineStyle', 'atrLineWidth', 'atrLineStyle',
    'bestMaLineWidth', 'bestMaLineStyle', 'bestMaArrowSize', 'bestMaArrowWeight',
    'bestMaShowLine', 'bestMaShowUpArrow', 'bestMaShowLongIn', 'bestMaShowLongOut',
    'bestMaShowShortIn', 'bestMaShowShortOut', 'bestMaShowHud',
    'szShowBands', 'szShowStrikeBox', 'szShowSignals', 'szShowHud',
    'szFontFamily', 'szFontSize', 'szFontColor',
  ].includes(key);
  notifyIndicatorSettingsChanged({ recalc: !isStyleOnlyKey, skipScreener: isLiveInput || isStyleOnlyKey });
  if (typeof refreshCrosshairTooltipNow === 'function') refreshCrosshairTooltipNow();
  if (!isLiveInput && state.flagshipDrawerOpen && (String(key).startsWith('bestMa') || key === 'szRequireVol' || key === 'szFontColor') && (!isStyleOnlyKey || key === 'szFontColor')) {
    renderFlagshipDrawerUI();
  }
}

function resetFlagshipCfg() {
  state.flagshipCfg = DEFAULT_FLAGSHIP_CFG();
  localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg));
  renderFlagshipDrawerUI();
  notifyIndicatorSettingsChanged();
}

function renderFlagshipDrawerUI() {
  const container = document.getElementById('flagshipDrawer');
  if (!container) return;
  const c = state.flagshipCfg;
  const chk = (key, label) => `<label class="inline-flex items-center gap-1 cursor-pointer text-slate-200 hover:text-white"><input type="checkbox" ${c[key] ? 'checked' : ''} onchange="updateFlagshipCfg('${key}', this.checked, false)" class="accent-amber-400"><span>${label}</span></label>`;
  const num = (key, label, step = 1, w = 'w-14') => `<label class="inline-flex items-center gap-1 text-slate-400"><span>${label}</span><input type="number" step="${step}" value="${c[key]}" oninput="updateFlagshipCfg('${key}', this.value, true)" onchange="updateFlagshipCfg('${key}', this.value, false)" class="${w} bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100 font-mono text-[11px]"></label>`;
  const col = (key, title) => `<label class="inline-flex items-center gap-0.5 cursor-pointer text-[10px] text-slate-400" title="${title}"><span>${title}</span><input type="color" value="${c[key]}" oninput="updateFlagshipCfg('${key}', this.value, true)" onchange="updateFlagshipCfg('${key}', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"></label>`;
  const sel = (key, label, opts) => `<label class="inline-flex items-center gap-1 text-slate-400"><span>${label}</span><select onchange="updateFlagshipCfg('${key}', Number(this.value), false)" class="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100 text-[11px]">${opts.map(([v, t]) => `<option value="${v}" ${Number(c[key]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const strSel = (key, label, opts) => `<label class="inline-flex items-center gap-1 text-slate-400"><span>${label}</span><select onchange="updateFlagshipCfg('${key}', this.value, false)" class="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-slate-100 text-[11px]">${opts.map(([v, t]) => `<option value="${v}" ${String(c[key]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const bmaInfo = state.bestAutoMAAnalysis;
  const bmaBadge = (bmaInfo && bmaInfo.chartMA > 0)
    ? `<span class="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200 font-mono text-[10px]">目前 MA=${bmaInfo.chartMA} (${bmaInfo.chartModeOut === 2 ? '高原代表' : '單點最佳'}) · 勝率${bmaInfo.winRate.toFixed(1)}% · 報酬${bmaInfo.retPct >= 0 ? '+' : ''}${bmaInfo.retPct.toFixed(1)}%${bmaInfo.plateauStatus ? ` · 高原[${bmaInfo.plateauLowMA}~${bmaInfo.plateauHighMA}]` : ''}</span>`
    : '';

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-800">
      <div class="flex flex-wrap items-center gap-3">
        ${chk('enableSystem', '<strong class="text-amber-300">啟用主圖旗艦整合系統 (Plot1~Plot88)</strong>')}
        ${chk('showPlotK', 'K棒置頂 (PlotK)')}
        <span class="inline-flex items-center gap-1.5 pl-2 border-l border-slate-700/80 text-[11px]">
          <label class="inline-flex items-center gap-1 cursor-pointer text-slate-200"><input data-limit-lamp-key="enabled" type="checkbox" ${state.limitLampCfg?.enabled !== false ? 'checked' : ''} onchange="updateLimitLampCfg('enabled', this.checked, true)" class="accent-amber-400"><span>漲跌停亮燈</span></label>
          <label class="inline-flex items-center gap-0.5 cursor-pointer text-[10px] text-slate-300" title="漲停亮燈顏色"><span>漲停</span><input data-limit-lamp-key="upColor" type="color" value="${state.limitLampCfg?.upColor || '#ff1744'}" oninput="updateLimitLampCfg('upColor', this.value, true)" onchange="updateLimitLampCfg('upColor', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"></label>
          <label class="inline-flex items-center gap-0.5 cursor-pointer text-[10px] text-slate-300" title="跌停亮燈顏色"><span>跌停</span><input data-limit-lamp-key="downColor" type="color" value="${state.limitLampCfg?.downColor || '#00c853'}" oninput="updateLimitLampCfg('downColor', this.value, true)" onchange="updateLimitLampCfg('downColor', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"></label>
        </span>
      </div>
      <button onclick="resetFlagshipCfg()" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-[11px]">恢復旗艦腳本預設值</button>
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-2 gap-2.5 text-[11px]">
      <div class="bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2 font-semibold text-sky-300">
          ${chk('enableST', '模組一 SuperTrend')}
          ${chk('stShowSignals', '多空轉折訊號')}
          ${chk('stChangeATR', '標準ATR')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${num('stPeriods', 'ATR週期', 1)} ${num('stMultiplier', '倍數', 0.1)}
          ${col('colSTUp', '多軌')} ${col('colSTDn', '空軌')} ${col('colSTSigUp', '多點')} ${col('colSTSigDn', '空點')}
          ${num('stLineWidth', '粗細', 0.5, 'w-12')}
          ${strSel('stLineStyle', '樣式', [['solid', '實線'], ['dashed', '虛線'], ['dotted', '點線'], ['dashdot', '點劃線']])}
        </div>
      </div>

      <div class="bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2 font-semibold text-sky-300">
          ${chk('enableKDJSwing', '模組二 KDJ波段轉折')}
          ${chk('showTargetLine', '對標壓力線===')}
          ${chk('showTargetBreak', '突破對標=買')}
          ${chk('showSwingHigh', '波段K高點對應股價===')}
          ${chk('showSwingLow', '波段K低點對應股價===')}
          ${chk('showDoubleBreak', '▲雙重突破')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${num('kdjLength', '天數', 1)} ${num('kdjRSVt', 'RSVt', 1)} ${num('kdjKt', 'Kt', 1)} ${num('confirmBars', '確認K', 1)}
          ${sel('kdjJType', 'J模式', [[0, '0:3K-2D'], [1, '1:3D-2K']])}
          ${col('colTarget', '對標壓力')} ${col('colTargetBreak', '突破買點')} ${col('colSwingHigh', '波段K高')} ${col('colSwingLow', '波段K低')} ${col('colDoubleBreak', '雙重突破')}
        </div>
      </div>

      <div class="bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2 font-semibold text-sky-300">
          ${chk('enableStepLines', '模組三 昨收步進線 (分線自動)')}
          ${chk('showHistoryStep', '顯示歷史軌跡')}
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          ${num('d2', '+2%', 0.01, 'w-12')} ${num('d3', '+3%', 0.01, 'w-12')} ${num('d5', '+5%', 0.01, 'w-12')} ${num('d7', '+7%', 0.01, 'w-12')}
          ${num('dm2', '-2%', 0.01, 'w-12')} ${num('dm3', '-3%', 0.01, 'w-12')} ${num('dm5', '-5%', 0.01, 'w-12')} ${num('dm7', '-7%', 0.01, 'w-12')}
          ${col('colStepPreClose', '昨收')} ${col('colStepUp', '漲階')} ${col('colStepDn', '跌階')}
        </div>
      </div>

      <div class="bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-3 font-semibold text-sky-300">
          ${chk('enableUSMA', '模組四 US濾波均線')}
          ${chk('enableATR_TS', '系統三 ATR動態軌道')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${num('usShortLen', 'US短', 1, 'w-12')} ${num('usMedLen', 'US中', 1, 'w-12')} ${num('usLongLen', 'US長', 1, 'w-12')}
          ${col('colUSShort', 'US短')} ${col('colUSMed', 'US中')} ${col('colUSLong', 'US長')}
          <span class="text-slate-600">|</span>
          ${num('atrtsLength', 'ATR天數', 1, 'w-12')} ${num('atrtsMultiplier', 'ATR倍', 0.1, 'w-12')}
          ${col('colATRUp', 'ATR多')} ${col('colATRDn', 'ATR空')}
          ${num('atrLineWidth', '粗細', 0.5, 'w-12')}
          ${strSel('atrLineStyle', '樣式', [['solid', '實線'], ['dashed', '虛線'], ['dotted', '點線'], ['dashdot', '點劃線']])}
        </div>
      </div>

      <div class="bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2 font-semibold text-sky-300">
          ${chk('enableWMAReso', '模組五 WMA色塊 & EMA動態共振')}
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          ${num('wmaP1', 'P1', 1, 'w-11')} ${num('wmaP2', 'P2', 1, 'w-11')} ${num('wmaP3', 'P3', 1, 'w-11')} ${num('wmaP4', 'P4', 1, 'w-11')}
          ${num('emaP1', 'E1', 1, 'w-11')} ${num('emaP2', 'E2', 1, 'w-11')} ${num('lookback', '基準', 1, 'w-12')}
          ${col('colCondBull', '共振多')} ${col('colCondBear', '共振空')} ${col('colDistBull', '極強多')} ${col('colDistBear', '極強空')}
        </div>
      </div>

      <div class="bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2 font-semibold text-amber-300">
          ${chk('enableRiverModule', '系統二 雙均線河流圖')}
          ${chk('showRiverLines', '河流軌道線')}
          ${chk('showRiverFill', '河流填色')}
          ${chk('showRiverSignals', '買賣共振箭頭')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${num('len1', '短天期', 1, 'w-12')} ${num('len2', '長天期', 1, 'w-12')} ${num('displayDays', '顯示期數(0=全長)', 10, 'w-14')} ${num('riverFillAlpha', '填色透度', 0.05, 'w-12')}
          ${num('shortDiffTol', '短差容許', 0.1, 'w-12')} ${num('longDiffTol', '長差容許', 0.1, 'w-12')}
          ${sel('riverMode', '填色', [[1, '1.內部差值'], [2, '2.跨期大河流'], [3, '3.全效複合']])}
          ${sel('sigMode', '策略', [[1, '1.雙向'], [2, '2.僅多'], [3, '3.僅空']])}
          ${sel('filterMode', '過濾', [[1, '1.全顯示'], [2, '2.一買一賣']])}
          ${sel('plotPosMode', '標註位置', [[1, '1.貼K下緣'], [2, '2.底部軌道']])}
          ${num('offsetPercent', '偏移%', 0.1, 'w-12')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${sel('riverResoMode', '共振模式', [[0, '0.關閉'], [1, '1.全週期階層'], [2, '2.僅日線'], [3, '3.僅周線'], [4, '4.僅月線'], [5, '5.僅日周'], [6, '6.僅日周月']])}
          ${sel('resoBarHeightMode', '柱高', [[1, '1.全幅高價柱'], [2, '2.貼合軌道']])}
          ${col('colRiverSUpper', '短上')} ${col('colRiverSLower', '短下')} ${col('colRiverLUpper', '長上')} ${col('colRiverLLower', '長下')}
          ${col('colFillShortBull', '短多填')} ${col('colFillShortBear', '短空填')} ${col('colFillLongBull', '長多填')} ${col('colFillLongBear', '長空填')}
          ${col('colRiverBuy', '買訊')} ${col('colRiverSell', '賣訊')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${col('colResoDay', '日共振')} ${col('colResoWeek', '周共振')} ${col('colResoMonth', '月共振')} ${col('colResoDW', '日周')} ${col('colResoDWM', '日周月')} ${col('colResoNone', '無共振')}
        </div>
      </div>

      <div class="xl:col-span-2 bg-slate-900/60 border border-slate-800 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-3 font-semibold text-emerald-300">
          ${chk('enableTrendBlock', '系統二延伸 雙河流 7 大行情趨勢區塊 (Plot81~88)')}
          ${sel('trendBlockMode', '貼合軌道', [[1, '1.K棒下緣軌道'], [2, '2.買賣標註軌道'], [3, '3.雙河流上下緣'], [4, '4.ATR動態軌道'], [5, '5.全幅最高價柱']])}
          ${num('trendOffsetPct', '偏移%', 0.1, 'w-12')}
          ${num('entanglePct', '糾結寬度%', 0.1, 'w-12')}
          ${col('colTrend1', '1.強多')} ${col('colTrend2', '2.多回檔')} ${col('colTrend3', '3.多反轉')}
          ${col('colTrend4', '4.強空')} ${col('colTrend5', '5.空反彈')} ${col('colTrend6', '6.空轉多')} ${col('colTrend7', '7.糾結')}
        </div>
      </div>

      <div class="xl:col-span-2 bg-slate-900/70 border border-cyan-500/35 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2.5 font-semibold text-cyan-300">
          ${chk('enableMtf3K', '模組六 3K多週期進場流程 (1D定方向 → 1H找機會 → 5M第一根紅K回測買進)')}
          ${chk('mtfShowBuyLine', '參考買點線')}
          ${chk('mtfShowT1', 'T1(5M波段高)')}
          ${chk('mtfShowT2', 'T2(1H區間高)')}
          ${chk('mtfShowSignals', '進場標註')}
          ${chk('mtfShowHud', '3步驟狀態卡')}
          ${chk('mtfStrict1D', '嚴格串聯(先符合1D再找1H/5M)')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${chk('mtfRequireOutside1D', '1D條件(高>昨高+低<昨低+收>昨低)')}
          ${chk('mtfRequireOutside1H', '1H條件(高>前1H高+低<前1H低+收>前1H低)')}
          ${num('mtf1DValidDays', '1D有效日', 1, 'w-11')}
          ${num('mtf1HValidHours', '1H有效時', 1, 'w-11')}
          ${num('mtf5MImpulseAtr', '5M起漲ATR倍', 0.1, 'w-12')}
          ${num('mtfRetestTolPct', '回測容許%', 0.05, 'w-12')}
          ${sel('mtfBaseCandleMode', '上漲前第一根K', [[0, '紅K陽線(收>開)'], [1, '黑K陰線(美盤紅K·收<開)']])}
          ${col('colMtfBuy', '參考買點')}
          ${col('colMtfT1', 'T1目標')}
          ${col('colMtfT2', 'T2目標')}
          ${col('colMtfSignal', '買進標註')}
        </div>
      </div>

      <div class="xl:col-span-2 bg-slate-900/70 border border-amber-500/40 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2.5 font-semibold text-amber-300">
          ${chk('enableBestAutoMA', '模組七 自動 最佳均線 (V44 全自動單點最佳／高原代表)')}
          ${chk('bestMaShowLine', '自動 最佳均線')}
          ${chk('bestMaShowUpArrow', '主圖下方「↑」提示 (價>最佳MA)')}
          ${chk('bestMaShowLongIn', '多單進場')}
          ${chk('bestMaShowLongOut', '多單出場')}
          ${chk('bestMaShowShortIn', '空單進場')}
          ${chk('bestMaShowShortOut', '空單回補')}
          ${chk('bestMaShowHud', '統計摘要卡')}
          ${bmaBadge}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-amber-200/90 font-semibold">線條樣式:</span>
          ${col('colBestMa', '線色')}
          ${num('bestMaLineWidth', '粗細', 0.5, 'w-12')}
          ${strSel('bestMaLineStyle', '樣式', [['solid', '實線'], ['dashed', '虛線'], ['dotted', '點線'], ['dashdot', '點劃線']])}
          <span class="text-slate-600">|</span>
          <span class="text-rose-300/90 font-semibold">下方「↑」提示:</span>
          ${col('colBestMaArrow', '顏色')}
          ${num('bestMaArrowSize', '大小', 1, 'w-12')}
          ${num('bestMaArrowWeight', '粗細', 0.5, 'w-12')}
          <span class="text-slate-600">|</span>
          ${col('colBestMaLongIn', '多進')}
          ${col('colBestMaLongOut', '多出')}
          ${col('colBestMaShortIn', '空進')}
          ${col('colBestMaShortOut', '空補')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${sel('bestMaChartMode', '圖表採用', [[1, '單點最佳'], [2, '高原代表']])}
          ${sel('bestMaTradeMode', '交易方向', [[1, '只做多'], [-1, '只做空'], [2, '多空雙做']])}
          ${sel('bestMaIncludeOpen', '未平倉', [[0, '不納入'], [1, '納入']])}
          ${sel('bestMaStatMode', '統計區間', [[250, '近一年(250K)'], [500, '近二年(500K)'], [750, '近三年(750K)'], [-1, '指定起訖日期']])}
          ${sel('bestMaOptMode', '優化目標', [[1, '最高勝率優先'], [2, '最高報酬優先']])}
          ${num('bestMaFloor', '下限', 1, 'w-12')}
          ${num('bestMaCeiling', '上限', 5, 'w-14')}
          ${num('bestMaStep', '間距', 1, 'w-11')}
          ${num('bestMaMinGroups', '高原連續組', 1, 'w-11')}
          ${num('bestMaMinTrades', '最低交易數', 1, 'w-11')}
          ${num('bestMaKeepPct', '保留率%', 1, 'w-12')}
          ${num('bestMaWinGap', '勝率落差', 0.5, 'w-12')}
          ${Number(c.bestMaStatMode) === -1 ? `${num('bestMaStartDate', '起日', 1, 'w-20')} ${num('bestMaEndDate', '迄日', 1, 'w-20')}` : ''}
        </div>
      </div>

      <div class="xl:col-span-2 bg-slate-900/70 border border-teal-500/45 rounded p-2 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2.5 font-semibold text-teal-300">
          ${chk('enableStrikeZone', '模組八 大刻度邊界 × 破底翻打擊區 (買跌不下去／賣漲不上去)')}
          ${chk('szShowBands', '上下邊界帶')}
          ${chk('szShowStrikeBox', '打擊出手區/SL')}
          ${chk('szShowSignals', 'B1/B2·S1/S2標記')}
          ${chk('szShowHud', '邊界狀態卡')}
          ${chk('szRequireVol', '強制放量確認')}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${num('szLookback', '大刻度K棒數', 5, 'w-14')}
          ${strSel('szHtfMode', '邊界週期', [['current', '依目前週期'], ['auto_htf', '自動跨大一級'], ['1D', '強制跨日K'], ['1W', '強制跨週K'], ['1M', '強制跨月K']])}
          ${strSel('szDirection', '交易方向', [['both', '多空雙向'], ['long', '僅做多(破底翻)'], ['short', '僅做空(假突破)']])}
          ${num('szWickRatio', '尖腳影線比', 0.05, 'w-12')}
          ${num('szReclaimBars', '收回K數', 1, 'w-11')}
          ${num('szMinRR', '最小風報比', 0.5, 'w-12')}
          ${num('szBandAtrMult', '邊界ATR倍', 0.05, 'w-12')}
          ${c.szRequireVol ? num('szVolMult', '放量倍數', 0.1, 'w-12') : ''}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-teal-200/90 font-semibold">配色:</span>
          ${col('colSzUpper', '上邊界(賣壓)')}
          ${col('colSzLower', '下邊界(支撐)')}
          ${col('colSzMid', '中軸線')}
          ${col('colSzLongZone', '多方打擊區')}
          ${col('colSzShortZone', '空方打擊區')}
          <span class="text-slate-600">|</span>
          <span class="text-teal-200/90 font-semibold">字形:</span>
          ${strSel('szFontFamily', '', [['mono', '等寬'], ['sans', '黑體'], ['serif', '明體']])}
          ${num('szFontSize', '字大', 1, 'w-12')}
          <label class="inline-flex items-center gap-0.5 cursor-pointer text-[10px] text-slate-400" title="大刻度邊界標示與查價文字顏色（未設定時自動跟隨各線／打擊區色）">
            <span>字色</span>
            <input type="color" value="${c.szFontColor || '#e2e8f0'}" oninput="updateFlagshipCfg('szFontColor', this.value, true)" onchange="updateFlagshipCfg('szFontColor', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          </label>
          ${c.szFontColor ? `<button type="button" onclick="updateFlagshipCfg('szFontColor', '', false)" class="px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-[9.5px] text-slate-300 border border-slate-600 cursor-pointer" title="還原自動跟隨各線／打擊區配色">自動</button>` : '<span class="text-[9.5px] text-slate-500">自動</span>'}
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// 主圖顯示圖層獨立過濾開關（僅控制主圖畫面顯示與否，完全不影響底層指標運算、評分與買賣建議）
// ============================================================================
const MAIN_CHART_VIS_GROUPS = [
  {
    title: '均線與最佳均線',
    color: 'text-amber-300',
    items: [
      { key: 'ma',          label: 'K線均線 (MA1~MA4)',        dot: '#f59e0b', isEnabled: () => (state.maConfigs || []).some(m => m.enabled) },
      { key: 'bestMa',      label: '自動最佳均線（線條）',      dot: '#fbbf24', isEnabled: (c) => Boolean(c.enableSystem && c.enableBestAutoMA && c.bestMaShowLine !== false) },
      { key: 'bestMaMarks', label: '最佳均線（↑箭頭／進出場）',  dot: '#ef4444', isEnabled: (c) => Boolean(c.enableSystem && c.enableBestAutoMA && (c.bestMaShowUpArrow || c.bestMaShowLongIn || c.bestMaShowLongOut || c.bestMaShowShortIn || c.bestMaShowShortOut)) },
      { key: 'bestMaHud',   label: '最佳均線統計卡',            dot: '#fde047', isEnabled: (c) => Boolean(c.enableSystem && c.enableBestAutoMA && c.bestMaShowHud) },
      { key: 'usMa',        label: 'US 濾波均線 (短/中/長)',    dot: '#38bdf8', isEnabled: (c) => Boolean(c.enableSystem && c.enableUSMA) },
    ],
  },
  {
    title: '雙河流與趨勢區塊',
    color: 'text-emerald-300',
    items: [
      { key: 'riverFill',    label: '雙河流色帶（填色）',       dot: '#10b981', isEnabled: (c) => Boolean(c.enableSystem && c.enableRiverModule && c.showRiverFill) },
      { key: 'riverLines',   label: '雙河流軌道線',             dot: '#38bdf8', isEnabled: (c) => Boolean(c.enableSystem && c.enableRiverModule && c.showRiverLines) },
      { key: 'riverSignals', label: '雙河流買賣箭頭',           dot: '#ef4444', isEnabled: (c) => Boolean(c.enableSystem && c.enableRiverModule && c.showRiverSignals) },
      { key: 'riverReso',    label: '多頻共振背景柱',           dot: '#a855f7', isEnabled: (c) => Boolean(c.enableSystem && c.enableRiverModule && Number(c.riverResoMode) > 0) },
      { key: 'trendBlock',   label: '7大行情趨勢區塊',          dot: '#f97316', isEnabled: (c) => Boolean(c.enableSystem && c.enableTrendBlock) },
    ],
  },
  {
    title: '軌道、壓力支撐與共振標記',
    color: 'text-cyan-300',
    items: [
      { key: 'superTrend', label: 'SuperTrend 趨勢線與訊號',   dot: '#22c55e', isEnabled: (c) => Boolean(c.enableSystem && c.enableST) },
      { key: 'atrTrail',   label: 'ATR 動態軌道',              dot: '#f472b6', isEnabled: (c) => Boolean(c.enableSystem && c.enableATR_TS) },
      { key: 'kdjLevels',  label: 'KDJ 對標壓力／波段K高低線',  dot: '#f59e0b', isEnabled: (c) => Boolean(c.enableSystem && c.enableKDJSwing) },
      { key: 'kdjMarks',   label: 'KDJ 突破點／雙重突破箭頭',   dot: '#fde047', isEnabled: (c) => Boolean(c.enableSystem && c.enableKDJSwing && (c.showTargetBreak !== false || c.showDoubleBreak)) },
      { key: 'wmaReso',    label: 'WMA 色塊共振標記',          dot: '#fb7185', isEnabled: (c) => Boolean(c.enableSystem && c.enableWMAReso) },
      { key: 'stepLines',   label: '昨收強度步進線 (分線)',   dot: '#94a3b8', isEnabled: (c) => Boolean(c.enableSystem && c.enableStepLines) },
      { key: 'mtf3K',       label: '3K 多週期進場線／狀態卡', dot: '#22d3ee', isEnabled: (c) => Boolean(c.enableSystem && c.enableMtf3K) },
      { key: 'visibleHigh', label: '區間最高價標示',          dot: '#ef4444', isEnabled: () => true },
      { key: 'visibleLow',  label: '區間最低價標示',          dot: '#10b981', isEnabled: () => true },
      { key: 'tradeLamp',   label: '最佳買賣點亮燈(買/賣圓燈)', dot: '#ff5252', isEnabled: () => state.chartTradeLampCfg?.enabled !== false },
      { key: 'kdStMain',    label: 'KD/超級趨勢過濾(主圖疊加)', dot: '#f59e0b', isEnabled: () => (state.subSlots || []).some(s => s && s.enabled !== false && s.type === 'kd_st_filter' && s.kdStShowMainOverlay !== false) },
      { key: 'szBands',     label: '大刻度邊界（上下帶／中軸）', dot: '#14b8a6', isEnabled: (c) => Boolean(c.enableSystem && c.enableStrikeZone && c.szShowBands !== false) },
      { key: 'szStrikeBox', label: '大刻度邊界（多／空打擊區＋SL）', dot: '#f59e0b', isEnabled: (c) => Boolean(c.enableSystem && c.enableStrikeZone && c.szShowStrikeBox !== false) },
      { key: 'szSignals',   label: '大刻度邊界（B1/B2·S1/S2標記）', dot: '#a855f7', isEnabled: (c) => Boolean(c.enableSystem && c.enableStrikeZone && c.szShowSignals !== false) },
      { key: 'szHud',       label: '大刻度邊界（狀態摘要卡）', dot: '#38bdf8', isEnabled: (c) => Boolean(c.enableSystem && c.enableStrikeZone && c.szShowHud !== false) },
    ],
  },
];

function getMainChartVis() {
  state.mainChartVis = normalizeMainChartVis(state.mainChartVis);
  return state.mainChartVis;
}

function updateMainVisBtnBadge() {
  const btn = document.getElementById('toggleMainVisBtn');
  const lbl = document.getElementById('mainVisBtnLabel');
  if (!btn || !lbl) return;
  const vis = getMainChartVis();
  const keys = Object.keys(vis);
  const onCnt = keys.filter(k => vis[k]).length;
  const isFiltered = onCnt < keys.length;
  lbl.textContent = isFiltered ? `👁主圖顯示(${onCnt}/${keys.length})` : '👁主圖顯示';
  btn.classList.toggle('bg-cyan-500/20', isFiltered);
  btn.classList.toggle('border-cyan-400', isFiltered);
  btn.classList.toggle('text-cyan-200', isFiltered);
  btn.classList.toggle('bg-terminal-bg', !isFiltered);
}

function toggleMainVisDrawer() {
  state.mainVisDrawerOpen = !state.mainVisDrawerOpen;
  const drawer = document.getElementById('mainVisDrawer');
  const arrow = document.getElementById('mainVisDrawerArrow');
  if (!drawer) return;
  if (state.mainVisDrawerOpen) {
    drawer.classList.remove('hidden');
    if (arrow) arrow.textContent = '▲';
    renderMainVisDrawerUI();
  } else {
    drawer.classList.add('hidden');
    if (arrow) arrow.textContent = '▼';
  }
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function updateMainChartVis(key, checked) {
  const vis = getMainChartVis();
  if (!(key in vis)) return;
  vis[key] = Boolean(checked);
  state.mainChartVis = vis;
  try { localStorage.setItem('main_chart_vis_cfg_v1', JSON.stringify(vis)); } catch (_e) {}
  if (key === 'tradeLamp' && Boolean(checked) && typeof getChartTradeLampCfg === 'function' && typeof saveChartTradeLampCfg === 'function') {
    const lc = getChartTradeLampCfg();
    if (lc && lc.enabled === false) {
      lc.enabled = true;
      saveChartTradeLampCfg(lc);
    }
  }
  updateMainVisBtnBadge();
  if (state.mainVisDrawerOpen) renderMainVisDrawerUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function applyMainChartVisPreset(preset) {
  const base = DEFAULT_MAIN_CHART_VIS();
  const keys = Object.keys(base);
  if (preset === 'all') {
    keys.forEach(k => { base[k] = true; });
  } else if (preset === 'clean_kline') {
    keys.forEach(k => { base[k] = false; });
  } else if (preset === 'compact') {
    keys.forEach(k => { base[k] = false; });
    base.riverFill = true;
    base.bestMa = true;
    base.superTrend = true;
  } else if (preset === 'river_ma') {
    keys.forEach(k => { base[k] = false; });
    base.ma = true;
    base.bestMa = true;
    base.riverFill = true;
    base.riverLines = true;
  }
  state.mainChartVis = base;
  try { localStorage.setItem('main_chart_vis_cfg_v1', JSON.stringify(base)); } catch (_e) {}
  updateMainVisBtnBadge();
  if (state.mainVisDrawerOpen) renderMainVisDrawerUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function updateChartTagStyleField(field, val) {
  const st = (typeof normalizeChartTagStyle === 'function')
    ? normalizeChartTagStyle(state.chartTagStyle)
    : { fontFamily: 'mono', fontSize: 10, visHighColor: '#ef4444', visLowColor: '#10b981', resistColor: '', kHighColor: '', kLowColor: '', corpColor: '', bgColor: '#0b0e14', bgOpacity: 0.94 };
  if (field === 'fontSize') {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    st.fontSize = Math.max(8, Math.min(20, n));
  } else if (field === 'bgOpacity') {
    const f = parseFloat(val);
    if (!Number.isFinite(f)) return;
    st.bgOpacity = Math.max(0.3, Math.min(1, f));
  } else if (field === 'fontFamily') {
    if (['mono', 'sans', 'serif'].includes(val)) st.fontFamily = val;
  } else if (['visHighColor', 'visLowColor', 'resistColor', 'kHighColor', 'kLowColor', 'corpColor', 'bgColor'].includes(field)) {
    st[field] = String(val || '').trim();
  }
  state.chartTagStyle = st;
  try { localStorage.setItem('chart_tag_style_cfg_v1', JSON.stringify(st)); } catch (_e) {}
  if (state.mainVisDrawerOpen) renderMainVisDrawerUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function resetChartTagStyleDefault() {
  state.chartTagStyle = (typeof DEFAULT_CHART_TAG_STYLE === 'function')
    ? DEFAULT_CHART_TAG_STYLE()
    : { fontFamily: 'mono', fontSize: 10, visHighColor: '#ef4444', visLowColor: '#10b981', resistColor: '', kHighColor: '', kLowColor: '', corpColor: '', bgColor: '#0b0e14', bgOpacity: 0.94 };
  try { localStorage.setItem('chart_tag_style_cfg_v1', JSON.stringify(state.chartTagStyle)); } catch (_e) {}
  if (state.mainVisDrawerOpen) renderMainVisDrawerUI();
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

function renderMainVisDrawerUI() {
  const box = document.getElementById('mainVisDrawer');
  if (!box) return;
  const vis = getMainChartVis();
  const fCfg = state.flagshipCfg || {};
  const ts = (typeof normalizeChartTagStyle === 'function')
    ? normalizeChartTagStyle(state.chartTagStyle)
    : { fontFamily: 'mono', fontSize: 10, visHighColor: '#ef4444', visLowColor: '#10b981', resistColor: '', kHighColor: '', kLowColor: '', corpColor: '', bgColor: '#0b0e14', bgOpacity: 0.94 };
  const keys = Object.keys(vis);
  const onCnt = keys.filter(k => vis[k]).length;

  box.innerHTML = `
    <div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-cyan-500/25">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-bold text-cyan-300">👁 主圖顯示圖層開關（目前已顯示 ${onCnt} / ${keys.length} 項）</span>
          <span class="text-[10.5px] text-slate-400">僅控制主圖畫面顯示；未勾選項目不繪製，但不影響「旗艦指標／最佳均線」運算、綜合評分與買賣建議</span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          <button type="button" onclick="applyMainChartVisPreset('all')" class="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border border-cyan-400/50 cursor-pointer">全部顯示</button>
          <button type="button" onclick="applyMainChartVisPreset('compact')" class="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50 cursor-pointer">精簡看盤(河流+最佳MA+ST)</button>
          <button type="button" onclick="applyMainChartVisPreset('river_ma')" class="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 cursor-pointer">僅河流+均線</button>
          <button type="button" onclick="applyMainChartVisPreset('clean_kline')" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 cursor-pointer">純淨K線(全隱)</button>
        </div>
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-2">
        ${MAIN_CHART_VIS_GROUPS.map(grp => `
          <div class="bg-slate-900/70 border border-slate-800 rounded-lg p-2 space-y-1.5">
            <div class="font-semibold ${grp.color} text-[11px]">${grp.title}</div>
            <div class="flex flex-wrap gap-x-3 gap-y-1.5">
              ${grp.items.map(it => {
                const checked = vis[it.key] !== false;
                const active = it.isEnabled(fCfg);
                return `
                  <label class="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] ${checked ? 'text-slate-100' : 'text-slate-500'}">
                    <input type="checkbox" ${checked ? 'checked' : ''} onchange="updateMainChartVis('${it.key}', this.checked)" class="accent-cyan-400 rounded cursor-pointer">
                    <span class="w-2 h-2 rounded-full shrink-0" style="background:${it.dot};opacity:${checked ? 1 : 0.35}"></span>
                    <span>${it.label}</span>
                    ${!active ? '<span class="text-[9.5px] px-1 rounded bg-slate-800 text-slate-500 border border-slate-700/70">未啟用</span>' : ''}
                  </label>`;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
      <div class="bg-slate-900/75 border border-cyan-500/30 rounded-lg p-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
        <span class="font-semibold text-cyan-300 shrink-0">🏷 自動標示樣式（區間高低／對標壓力／波段K高低／除權息）</span>
        <label class="inline-flex items-center gap-1 text-slate-300">
          <span>字型</span>
          <select onchange="updateChartTagStyleField('fontFamily', this.value)" class="bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 text-[11px] text-white cursor-pointer">
            <option value="mono" ${ts.fontFamily === 'mono' ? 'selected' : ''}>等寬字體</option>
            <option value="sans" ${ts.fontFamily === 'sans' ? 'selected' : ''}>黑體無襯線</option>
            <option value="serif" ${ts.fontFamily === 'serif' ? 'selected' : ''}>明體襯線</option>
          </select>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 font-mono">
          <span>大小</span>
          <input type="number" min="8" max="20" step="1" value="${ts.fontSize}" oninput="updateChartTagStyleField('fontSize', this.value)" class="w-11 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white">
          <span class="text-slate-400">px</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer" title="螢幕區間最高價標籤顏色">
          <input type="color" value="${ts.visHighColor || '#ef4444'}" oninput="updateChartTagStyleField('visHighColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          <span>區間高</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer" title="螢幕區間最低價標籤顏色">
          <input type="color" value="${ts.visLowColor || '#10b981'}" oninput="updateChartTagStyleField('visLowColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          <span>區間低</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer" title="對標壓力標籤顏色">
          <input type="color" value="${ts.resistColor || fCfg.colTarget || '#f59e0b'}" oninput="updateChartTagStyleField('resistColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          <span>對標壓</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer" title="波段K高標籤顏色">
          <input type="color" value="${ts.kHighColor || fCfg.colSwingHigh || '#f87171'}" oninput="updateChartTagStyleField('kHighColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          <span>波段高</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer" title="波段K低標籤顏色">
          <input type="color" value="${ts.kLowColor || fCfg.colSwingLow || '#34d399'}" oninput="updateChartTagStyleField('kLowColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          <span>波段低</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer" title="標籤框底色">
          <input type="color" value="${ts.bgColor || '#0b0e14'}" oninput="updateChartTagStyleField('bgColor', this.value)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
          <span>底色</span>
        </label>
        <button type="button" onclick="resetChartTagStyleDefault()" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-[10px] cursor-pointer ml-auto">↺ 恢復預設</button>
      </div>
      ${(() => {
        const lc = (typeof getChartTradeLampCfg === 'function')
          ? getChartTradeLampCfg()
          : (state.chartTradeLampCfg || { enabled: true, showBuy: true, includeWatchInBuy: true, showSell: true, showScore: true, hideWhenIdle: false, minBuyScore: 60, maxSellScore: 50 });
        const lampOn = vis.tradeLamp !== false && lc.enabled !== false;
        return `
      <div class="bg-slate-900/75 border border-rose-500/35 rounded-lg p-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
        <span class="font-semibold text-rose-300 shrink-0">💡 最佳買賣點圓形霓虹亮燈</span>
        <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold ${lampOn ? 'text-white' : 'text-slate-400'}">
          <input type="checkbox" ${lampOn ? 'checked' : ''} onchange="updateChartTradeLampField('enabled', this.checked)" class="accent-rose-400 rounded cursor-pointer">
          <span>顯示圓燈</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-rose-300">
          <input type="checkbox" ${lc.showBuy !== false ? 'checked' : ''} onchange="updateChartTradeLampField('showBuy', this.checked)" class="accent-red-400 rounded cursor-pointer">
          <span>買點</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-amber-300" title="投資建議為「觀望」且綜合評分達買點門檻時，亦亮起買點圓燈">
          <input type="checkbox" ${lc.includeWatchInBuy !== false ? 'checked' : ''} onchange="updateChartTradeLampField('includeWatchInBuy', this.checked)" class="accent-amber-400 rounded cursor-pointer">
          <span>觀望納買點</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-emerald-300">
          <input type="checkbox" ${lc.showSell !== false ? 'checked' : ''} onchange="updateChartTradeLampField('showSell', this.checked)" class="accent-emerald-400 rounded cursor-pointer">
          <span>賣點</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-slate-300">
          <input type="checkbox" ${lc.showScore !== false ? 'checked' : ''} onchange="updateChartTradeLampField('showScore', this.checked)" class="accent-sky-400 rounded cursor-pointer">
          <span>評分</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-slate-300">
          <input type="checkbox" ${lc.hideWhenIdle ? 'checked' : ''} onchange="updateChartTradeLampField('hideWhenIdle', this.checked)" class="accent-slate-400 rounded cursor-pointer">
          <span>無訊號隱藏</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 font-mono">
          <span>買≥</span>
          <input type="number" min="0" max="100" step="5" value="${lc.minBuyScore ?? 60}" onchange="updateChartTradeLampField('minBuyScore', this.value)" class="w-11 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white">
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 font-mono">
          <span>賣≤</span>
          <input type="number" min="0" max="100" step="5" value="${lc.maxSellScore ?? 50}" onchange="updateChartTradeLampField('maxSellScore', this.value)" class="w-11 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-white">
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-amber-300" title="分K模式（含個股／加權／櫃買／台指期等）中，投資建議觸發「反彈／買進」配合最佳買點亮燈「買」時一閃一滅提醒">
          <input type="checkbox" ${lc.intradayBuyBlinkEnabled !== false ? 'checked' : ''} onchange="updateChartTradeLampField('intradayBuyBlinkEnabled', this.checked)" class="accent-amber-400 rounded cursor-pointer">
          <span>分K閃爍</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer text-rose-200" title="在「智慧選股」清單中，符合最佳買點亮燈條件的個股於股號前方顯示發光小圓點">
          <input type="checkbox" ${lc.showScreenerDot !== false ? 'checked' : ''} onchange="updateChartTradeLampField('showScreenerDot', this.checked)" class="accent-rose-400 rounded cursor-pointer">
          <span>選股買點圓點</span>
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 font-mono" title="設定一閃一滅頻率（次/秒，0.3 ~ 5.0）">
          <span>頻率</span>
          <input type="number" min="0.3" max="5" step="0.1" value="${Number(lc.intradayBuyBlinkFreq ?? 1.2).toFixed(1)}" onchange="updateChartTradeLampField('intradayBuyBlinkFreq', this.value)" class="w-12 bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-center text-amber-200">
          <span class="text-[10px] text-slate-400">Hz</span>
        </label>
        <div class="flex items-center gap-1.5 ml-auto">
          <button type="button" onclick="openChartTradeLampSettings()" class="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/50 text-[10px] cursor-pointer">⚙ 圓燈樣式設定</button>
          <button type="button" onclick="resetChartTradeLampPos()" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/45 text-[10px] cursor-pointer">↺ 還原位置</button>
        </div>
      </div>`;
      })()}
    </div>
  `;
}
