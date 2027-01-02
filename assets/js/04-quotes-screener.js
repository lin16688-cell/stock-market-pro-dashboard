/* Module: 04-quotes-screener.js — Toast, watchlist, global quotes, smart screener UI, XQ groups, and special quotes */

/**
 * ============================================================================
 * 3. 載入真實 TWSE/MOPS 歷史資料 + 本機 XQ Bridge 即時串流
 * ============================================================================
 */
function showActionToast(msg) {
  let el = document.getElementById('actionToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'actionToast';
    el.className = 'fixed top-14 right-4 z-[90] px-3 py-2 rounded-lg bg-[#0f172a] border border-amber-400/50 text-amber-200 text-xs font-medium shadow-2xl transition-opacity duration-200 pointer-events-none';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.remove('hidden', 'opacity-0');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => {
    el.classList.add('opacity-0');
    setTimeout(() => el.classList.add('hidden'), 200);
  }, 2200);
}

function pushQueryHistory(code, market = '', name = '') {
  if (!code) return;
  const info = state.marketByCode[code] || {};
  const item = {
    code,
    market: market || info.market || 'tse',
    name: name || info.name || (state.stockMeta && state.stockMeta.code === code ? state.stockMeta.name : '') || code,
  };
  state.queryHistory = [item, ...state.queryHistory.filter(x => x.code !== code)].slice(0, state.queryHistoryLimit);
  localStorage.setItem('stock_query_history_v1', JSON.stringify(state.queryHistory));
  renderQueryHistorySelector();
}

function renderQueryHistorySelector() {
  const sel = document.getElementById('stockSelector');
  if (!sel) return;
  if (state.queryHistory.length) {
    sel.innerHTML = state.queryHistory.map(s => `<option value="${s.code}">${s.code} ${s.name || s.code}</option>`).join('');
    if (state.queryHistory.some(s => s.code === state.currentStockId)) {
      sel.value = state.currentStockId;
    }
  }
  sel.title = `查詢暫存 ${state.queryHistory.length}/${state.queryHistoryLimit} · 右鍵點擊將目前個股加入「我的關注」`;
}

function toggleWatchlistPanel(forceState = null) {
  const panel = document.getElementById('watchlistPanel');
  if (!panel) return;
  if (forceState === true) panel.classList.remove('hidden');
  else if (forceState === false) panel.classList.add('hidden');
  else panel.classList.toggle('hidden');
  const wrap = document.getElementById('watchlistCardWrap');
  if (wrap) wrap.classList.toggle('header-item-elevated', !panel.classList.contains('hidden'));
}

function addToWatchlist(code, market = '', name = '') {
  if (!code) return;
  const info = state.marketByCode[code] || {};
  const resolvedName = name || info.name || (state.stockMeta && state.stockMeta.code === code ? state.stockMeta.name : '') || code;
  const resolvedMarket = market || info.market || 'tse';
  const exists = state.watchlist.some(x => x.code === code);
  if (exists) {
    showActionToast(`★ 已在「我的關注」：${code} ${resolvedName}`);
    return;
  }
  state.watchlist.unshift({ code, market: resolvedMarket, name: resolvedName });
  localStorage.setItem('stock_watchlist_v1', JSON.stringify(state.watchlist));
  renderWatchlistCard();
  showActionToast(`★ 已加入「我的關注」：${code} ${resolvedName}`);
}

function removeFromWatchlist(code, evt = null) {
  if (evt) evt.stopPropagation();
  const target = state.watchlist.find(x => x.code === code);
  state.watchlist = state.watchlist.filter(x => x.code !== code);
  localStorage.setItem('stock_watchlist_v1', JSON.stringify(state.watchlist));
  renderWatchlistCard();
  if (target) {
    showActionToast(`已取消「我的關注」：${code} ${target.name || ''}`);
  } else {
    showActionToast(`此個股尚未加入「我的關注」：${code}`);
  }
}

function openStockContextMenu(e, code, market = '', name = '') {
  e.preventDefault();
  e.stopPropagation();
  const info = state.marketByCode[code] || {};
  const resolvedName = name || info.name || (state.stockMeta && state.stockMeta.code === code ? state.stockMeta.name : '') || code;
  const resolvedMarket = market || info.market || 'tse';
  const inWatchlist = state.watchlist.some(x => x.code === code);

  let menu = document.getElementById('stockContextMenu');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'stockContextMenu';
    menu.className = 'hidden fixed z-[95] w-44 bg-[#0f131d] border border-terminal-border rounded-lg shadow-2xl py-1 text-xs select-none';
    document.body.appendChild(menu);
  }

  const safeName = resolvedName.replace(/'/g, "\\'");
  menu.innerHTML = `
    <div class="px-3 py-1 text-[10px] font-mono text-terminal-muted border-b border-terminal-border/70 truncate">${code} ${resolvedName}</div>
    <button type="button" onclick="addToWatchlist('${code}', '${resolvedMarket}', '${safeName}'); closeStockContextMenu();" class="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between transition-colors ${inWatchlist ? 'text-slate-400' : 'text-amber-300 font-medium'}">
      <span>★ 加入我的關注</span>
      ${inWatchlist ? '<span class="text-[10px] text-amber-400">已關注</span>' : ''}
    </button>
    <button type="button" onclick="removeFromWatchlist('${code}'); closeStockContextMenu();" class="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between transition-colors ${inWatchlist ? 'text-red-300 font-medium' : 'text-slate-500'}">
      <span>✕ 取消我的關注</span>
    </button>
    <div class="border-t border-terminal-border/70 my-0.5"></div>
    <button type="button" onclick="closeStockContextMenu(); openElementStyleMenuFromLast();" class="w-full px-3 py-1.5 text-left hover:bg-slate-800 text-sky-300 transition-colors">
      <span>🎨 調整此處字／框樣式</span>
    </button>
    <button type="button" onclick="closeStockContextMenu(); if(typeof openSelectedStockRowStyleModal==='function') openSelectedStockRowStyleModal();" class="w-full px-3 py-1.5 text-left hover:bg-slate-800 text-amber-300 transition-colors">
      <span>✨ 點擊個股反色＋外框</span>
    </button>
  `;
  state._lastCtxTarget = e.target;
  state._lastCtxPos = { x: e.clientX, y: e.clientY };

  menu.classList.remove('hidden');
  const maxX = window.innerWidth - 184;
  const maxY = window.innerHeight - 130;
  menu.style.left = `${Math.max(8, Math.min(maxX, e.clientX))}px`;
  menu.style.top = `${Math.max(8, Math.min(maxY, e.clientY))}px`;
}

function closeStockContextMenu() {
  const menu = document.getElementById('stockContextMenu');
  if (menu) menu.classList.add('hidden');
}

function renderWatchlistCard() {
  const countBadge = document.getElementById('watchlistCountBadge');
  const panelCount = document.getElementById('watchlistPanelCount');
  const container = document.getElementById('watchlistItemsContainer');
  if (countBadge) countBadge.textContent = state.watchlist.length;
  if (panelCount) panelCount.textContent = `(${state.watchlist.length} 檔)`;
  if (!container) return;

  if (!state.watchlist.length) {
    container.innerHTML = '<div class="text-[11px] text-terminal-muted py-4 text-center">尚無關注個股<br/>於股號或名稱上按滑鼠右鍵即可加入</div>';
    return;
  }
  container.innerHTML = state.watchlist.map(s => `
    <div onclick="selectMarketStock('${s.code}', '${s.market}', '${(s.name || s.code).replace(/'/g, "\\'")}'); toggleWatchlistPanel(false);" class="flex items-center justify-between px-2 py-1.5 rounded-lg bg-terminal-panel/80 hover:bg-slate-800 border border-terminal-border/70 cursor-pointer transition-colors group">
      <div class="flex items-center gap-1.5 text-xs truncate">
        <span class="text-amber-400 text-[11px]">★</span>
        <span class="font-mono font-bold text-white">${s.code}</span>
        <span class="text-slate-300 truncate">${s.name || s.code}</span>
        <span class="text-[9px] px-1 py-0.2 rounded ${s.market === 'otc' ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'}">${s.market === 'otc' ? '櫃' : '市'}</span>
      </div>
      <button type="button" onclick="removeFromWatchlist('${s.code}', event)" title="從我的關注移除" class="text-slate-500 hover:text-red-400 px-1 text-xs font-bold">×</button>
    </div>
  `).join('');
  renderInstCardWatchlist();
}

function renderInstCardWatchlist() {
  const cnt = document.getElementById('instWatchlistCount');
  const box = document.getElementById('instWatchlistContainer');
  if (cnt) cnt.textContent = `${state.watchlist.length} 檔`;
  if (!box) return;
  if (!state.watchlist.length) {
    box.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">尚無關注個股<br/>於股號或名稱上按滑鼠右鍵即可加入</div>';
    return;
  }
  box.innerHTML = state.watchlist.map(s => `
    <div onclick="selectMarketStock('${s.code}', '${s.market}', '${(s.name || s.code).replace(/'/g, "\\'")}')" oncontextmenu="openStockContextMenu(event, '${s.code}', '${s.market}', '${(s.name || s.code).replace(/'/g, "\\'")}');" class="flex items-center justify-between px-2 py-1.5 rounded bg-terminal-panel/80 hover:bg-slate-800 border border-terminal-border/60 cursor-pointer transition-colors">
      <div class="flex items-center gap-1.5 text-xs truncate">
        <span class="text-amber-400 text-[11px]">★</span>
        <span class="font-mono font-bold text-white">${s.code}</span>
        <span class="text-slate-300 truncate">${s.name || s.code}</span>
        <span class="text-[9px] px-1 rounded ${s.market === 'otc' ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'}">${s.market === 'otc' ? '櫃' : '市'}</span>
      </div>
      <button type="button" onclick="removeFromWatchlist('${s.code}', event)" title="移除" class="text-slate-500 hover:text-red-400 px-1 text-xs font-bold">×</button>
    </div>
  `).join('');
}

async function switchInstCardMode(mode) {
  if (window.__IS_SPLIT_CHILD_PANE) return;
  state.instCardMode = mode;
  localStorage.setItem('inst_card_mode_v1', mode);
  const instBody = document.getElementById('instModeBody');
  const sqBody = document.getElementById('specialQuoteBody');
  const eqBody = document.getElementById('extraQuotesBody');
  const wlBody = document.getElementById('watchlistCardBody');
  const xqBody = document.getElementById('xqGroupsBody');
  const gBody = document.getElementById('globalQuotesBody');
  const scBody = document.getElementById('smartScreenerBody');
  const mfBody = document.getElementById('moneyFlowBody');
  const badge = document.getElementById('instCumTotalBadge');
  const modeSel = document.getElementById('instCardModeSelect');
  const gSel = document.getElementById('globalMarketSelect');
  const scBtn = document.getElementById('smartScreenerBtn');
  const mfBtn = document.getElementById('moneyFlowBtn');
  const isExtraQuoteMode = ['chip_quotes', 'range_perf', 'valuation_quotes'].includes(mode);

  instBody.classList.toggle('hidden', mode !== 'institutional');
  sqBody.classList.toggle('hidden', mode !== 'special');
  if (eqBody) eqBody.classList.toggle('hidden', !isExtraQuoteMode);
  wlBody.classList.toggle('hidden', mode !== 'watchlist');
  if (xqBody) xqBody.classList.toggle('hidden', mode !== 'xq_groups');
  if (gBody) gBody.classList.toggle('hidden', mode !== 'global');
  if (scBody) scBody.classList.toggle('hidden', mode !== 'screener');
  if (mfBody) mfBody.classList.toggle('hidden', mode !== 'money_flow');
  if (modeSel && modeSel.value !== mode) modeSel.value = mode;
  if (gSel) {
    if (mode === 'global') {
      gSel.value = state.globalQuoteCategory || 'global_stocks';
      gSel.className = 'bg-terminal-bg border border-sky-400 rounded px-1.5 py-0.5 font-bold text-xs text-amber-300 focus:outline-none focus:border-terminal-accent cursor-pointer max-w-[138px]';
    } else {
      gSel.value = '';
      gSel.className = 'bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 font-bold text-xs text-sky-300 focus:outline-none focus:border-terminal-accent cursor-pointer max-w-[138px]';
    }
  }
  if (scBtn) {
    scBtn.className = mode === 'screener'
      ? 'inline-flex items-center gap-1 bg-amber-500/20 border border-amber-400 rounded px-1.5 py-0.5 font-bold text-xs text-amber-300 transition-colors cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.97]'
      : 'inline-flex items-center gap-1 bg-terminal-bg border border-terminal-border hover:border-amber-400/70 hover:text-amber-300 rounded px-1.5 py-0.5 font-bold text-xs text-amber-300/90 transition-colors cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.97]';
  }
  if (mfBtn) {
    mfBtn.className = mode === 'money_flow'
      ? 'inline-flex items-center gap-1 bg-rose-500/25 border border-rose-400 rounded px-1.5 py-0.5 font-bold text-xs text-rose-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.97]'
      : 'inline-flex items-center gap-1 bg-terminal-bg border border-terminal-border hover:border-rose-400/70 hover:text-rose-300 rounded px-1.5 py-0.5 font-bold text-xs text-rose-300/90 transition-colors cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.97]';
  }

  const showLivePanels = mode !== 'institutional';
  const marginDef = document.getElementById('marginDefaultBody');
  const rightIntra = document.getElementById('rightIntradayBody');
  const profitDef = document.getElementById('profitDefaultBody');
  const rightTape = document.getElementById('rightTapeBody');
  if (marginDef && rightIntra) {
    marginDef.classList.toggle('hidden', showLivePanels);
    rightIntra.classList.toggle('hidden', !showLivePanels);
  }
  if (profitDef && rightTape) {
    profitDef.classList.toggle('hidden', showLivePanels);
    rightTape.classList.toggle('hidden', !showLivePanels);
  }

  if (mode === 'institutional') {
    badge.classList.remove('hidden');
    renderInstitutionalChart();
    renderMarginChart();
    renderProfitabilityChart();
  } else {
    if (mode === 'special') {
      badge.classList.add('hidden');
      await loadSpecialQuotes();
      if (typeof fastRefreshActiveRightPanelQuotes === 'function') fastRefreshActiveRightPanelQuotes(true);
    } else if (isExtraQuoteMode) {
      badge.classList.add('hidden');
      await loadExtraQuotes(mode, false);
    } else if (mode === 'xq_groups') {
      badge.classList.add('hidden');
      await loadXqGroups();
    } else if (mode === 'global') {
      badge.classList.add('hidden');
      await loadGlobalQuotes(state.globalQuoteCategory);
    } else if (mode === 'money_flow') {
      badge.classList.add('hidden');
      if (typeof loadSectorMoneyFlow === 'function') {
        await loadSectorMoneyFlow(false);
      }
    } else if (mode === 'screener') {
      badge.classList.add('hidden');
      syncScreenerControlsUI();
      if (typeof loadBacktestHistoryFromBridge === 'function') loadBacktestHistoryFromBridge();
      if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
      if (state.smartScreener?.mode === 'invest_report') {
        const curMainTf = state.klineTimeframe || '1D';
        if (state.investReportLastResult && state.investReportLastResult.timeframe === curMainTf) {
          renderInvestReportUI();
        } else {
          await runSmartScreener(false);
        }
      } else if (state.screenerLastResult) {
        renderSmartScreenerList();
        if (typeof fastRefreshActiveRightPanelQuotes === 'function') fastRefreshActiveRightPanelQuotes(true);
      } else {
        await runSmartScreener(false);
      }
    } else {
      badge.classList.add('hidden');
      renderInstCardWatchlist();
    }
    if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
    if (typeof syncSmartScreenerRealtimeTimer === 'function') syncSmartScreenerRealtimeTimer();
    if (!(typeof isInvestReportLayoutActive === 'function' && isInvestReportLayoutActive())) {
      renderRightIntradayChart();
      renderRightTickTape();
    }
  }
  if (mode === 'institutional') {
    if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
    if (typeof syncSmartScreenerRealtimeTimer === 'function') syncSmartScreenerRealtimeTimer();
  }
  if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
}

const GLOBAL_QUOTES_META = {
  '^DJI': { name: '道瓊指數', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:DJI:INDEX' },
  '^IXIC': { name: 'NASDAQ', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:IXIC:INDEX' },
  '^NDX': { name: 'NASDAQ100', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:NDX:INDEX' },
  '^GSPC': { name: 'S&P 500', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:INX:INDEX' },
  '^SOX': { name: '費城半導體', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:SOX:INDEX' },
  '^N225': { name: '日經225指數', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:NKY:INDEX' },
  '^KS11': { name: '南韓綜合指數', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:KOSPI:INDEX' },
  '^HSI': { name: '恆生指數', category: 'global_stocks', unit: '點', decimals: 2, cnyes: 'GI:HSI:INDEX' },
  'YM=F': { name: '小道瓊期 (YM=F)', category: 'global_us_futures', unit: '點', decimals: 1 },
  'NQ=F': { name: '小那斯達克期 (NQ=F)', category: 'global_us_futures', unit: '點', decimals: 2 },
  'ES=F': { name: '小S&P500期 (ES=F)', category: 'global_us_futures', unit: '點', decimals: 2 },
  'RTY=F': { name: '小羅素2000期 (RTY=F)', category: 'global_us_futures', unit: '點', decimals: 2 },
  'TSM': { name: '台積電ADR', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:TSM:STOCK' },
  'NVDA': { name: '輝達', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:NVDA:STOCK' },
  'AAPL': { name: '蘋果', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:AAPL:STOCK' },
  'MSFT': { name: '微軟', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:MSFT:STOCK' },
  'TSLA': { name: '特斯拉', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:TSLA:STOCK' },
  'AMD': { name: '超微半導體', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:AMD:STOCK' },
  'AVGO': { name: '博通', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:AVGO:STOCK' },
  'META': { name: 'Meta平台', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:META:STOCK' },
  'GOOGL': { name: 'Alphabet(A)', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:GOOGL:STOCK' },
  'AMZN': { name: '亞馬遜', category: 'global_us_stocks', unit: 'USD', decimals: 2, cnyes: 'USS:AMZN:STOCK' },
  'BZ=F': { name: '倫敦原油期 (Brent)', category: 'global_energy', unit: 'USD', decimals: 2 },
  'CL=F': { name: '道瓊原油期 (WTI)', category: 'global_energy', unit: 'USD', decimals: 2 },
  'GC=F': { name: '現貨黃金/期 (GC=F)', category: 'global_energy', unit: 'USD', decimals: 2 },
  'SI=F': { name: '現貨白銀/期 (SI=F)', category: 'global_energy', unit: 'USD', decimals: 3 },
  'ZS=F': { name: '道瓊黃豆', category: 'global_agri', unit: 'USX', decimals: 2 },
  'ZW=F': { name: '道瓊小麥', category: 'global_agri', unit: 'USX', decimals: 2 },
  'ZC=F': { name: '道瓊玉米', category: 'global_agri', unit: 'USX', decimals: 2 },
  'CT=F': { name: '近月紐約棉花', category: 'global_agri', unit: 'USX', decimals: 2 },
  'BTC-USD': { name: '比特幣 BTC', category: 'global_crypto', unit: 'USD', decimals: 2 },
  'ETH-USD': { name: '以太幣 ETH', category: 'global_crypto', unit: 'USD', decimals: 2 },
  'BNB-USD': { name: '幣安幣 BNB', category: 'global_crypto', unit: 'USD', decimals: 2 },
  'XRP-USD': { name: '瑞波幣 XRP', category: 'global_crypto', unit: 'USD', decimals: 4 },
  '^VIX': { name: 'VIX恐慌指數', category: 'global_rates', unit: '點', decimals: 2 },
  '^TNX': { name: '美國10年公債殖利率', category: 'global_rates', unit: '%', decimals: 3 },
  '^TYX': { name: '美國30年公債殖利率', category: 'global_rates', unit: '%', decimals: 3 },
};

const GLOBAL_CATEGORIES_DEF = {
  global_stocks: ['^DJI', '^IXIC', '^NDX', '^GSPC', '^SOX', '^N225', '^KS11', '^HSI'],
  global_us_futures: ['YM=F', 'NQ=F', 'ES=F', 'RTY=F'],
  global_us_stocks: ['TSM', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'AVGO', 'META', 'GOOGL', 'AMZN'],
  global_energy: ['BZ=F', 'CL=F', 'GC=F', 'SI=F'],
  global_agri: ['ZS=F', 'ZW=F', 'ZC=F', 'CT=F'],
  global_crypto: ['BTC-USD', 'ETH-USD', 'BNB-USD', 'XRP-USD'],
  global_rates: ['^VIX', '^TNX', '^TYX'],
};

function getPriceDecimals(code, fallbackVal = null) {
  const m = GLOBAL_QUOTES_META[code];
  if (m && m.decimals != null) return m.decimals;
  const u = String(code || '').toUpperCase();
  if (u === 'TAIEX' || u === 'TPEX' || u === '^TWII') return 2;
  const isGlobalCode = u.startsWith('^') || u.includes('=') || u.includes('-USD') || /^[A-Z]{1,5}(\.[A-Z])?$/.test(u);
  if (isGlobalCode && fallbackVal != null && Math.abs(fallbackVal) > 0 && Math.abs(fallbackVal) < 10) return 4;
  return 2;
}

function applySavedOrder(items, savedKeys) {
  if (!Array.isArray(savedKeys) || !savedKeys.length) return items;
  const rank = new Map();
  savedKeys.forEach((k, idx) => rank.set(k, idx));
  return [...items].sort((a, b) => {
    const ra = rank.has(a.code) ? rank.get(a.code) : 9999;
    const rb = rank.has(b.code) ? rank.get(b.code) : 9999;
    return ra - rb;
  });
}

function attachLongPressDragReorder(containerEl, onOrderChanged) {
  if (!containerEl) return;
  containerEl._onOrderChanged = onOrderChanged;
  if (containerEl.dataset.dragBound === '1') return;
  containerEl.dataset.dragBound = '1';
  let holdTimer = null;
  let draggingRow = null;
  let overRow = null;
  let insertAfter = false;
  let startX = 0;
  let startY = 0;
  let pointerId = null;

  const clearIndicators = () => {
    containerEl.querySelectorAll('.quote-drag-item').forEach(el => {
      el.classList.remove('is-dragging', 'drag-over-top', 'drag-over-bottom');
    });
  };

  const finishDrag = (commit) => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (!draggingRow) return;
    const srcKey = draggingRow.dataset.sortKey;
    const dstKey = overRow && overRow !== draggingRow ? overRow.dataset.sortKey : null;
    const afterFlag = insertAfter;
    const rows = Array.from(containerEl.querySelectorAll('.quote-drag-item'));
    const curKeys = rows.map(el => el.dataset.sortKey).filter(Boolean);
    clearIndicators();
    containerEl.style.touchAction = '';
    draggingRow = null;
    overRow = null;
    pointerId = null;
    state._suppressRowClickUntil = Date.now() + 120;
    if (commit && srcKey && dstKey && srcKey !== dstKey) {
      const filtered = curKeys.filter(k => k !== srcKey);
      const targetIdx = filtered.indexOf(dstKey);
      if (targetIdx >= 0) {
        filtered.splice(afterFlag ? targetIdx + 1 : targetIdx, 0, srcKey);
        if (typeof containerEl._onOrderChanged === 'function') {
          containerEl._onOrderChanged(filtered);
        }
      }
    }
  };

  containerEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const row = e.target.closest('.quote-drag-item');
    if (!row || !containerEl.contains(row)) return;
    startX = e.clientX;
    startY = e.clientY;
    pointerId = e.pointerId;
    holdTimer = setTimeout(() => {
      holdTimer = null;
      draggingRow = row;
      row.classList.add('is-dragging');
      containerEl.style.touchAction = 'none';
      try { row.setPointerCapture(pointerId); } catch (_e) {}
    }, 210);
  });

  containerEl.addEventListener('pointermove', (e) => {
    if (holdTimer && !draggingRow) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      return;
    }
    if (!draggingRow) return;
    e.preventDefault();
    const rows = Array.from(containerEl.querySelectorAll('.quote-drag-item')).filter(el => el !== draggingRow);
    let bestRow = null;
    let bestAfter = false;
    for (const r of rows) {
      const rect = r.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        bestRow = r;
        bestAfter = e.clientY > (rect.top + rect.height / 2);
        break;
      }
    }
    if (!bestRow && rows.length) {
      const firstRect = rows[0].getBoundingClientRect();
      const lastRect = rows[rows.length - 1].getBoundingClientRect();
      if (e.clientY < firstRect.top) { bestRow = rows[0]; bestAfter = false; }
      else if (e.clientY > lastRect.bottom) { bestRow = rows[rows.length - 1]; bestAfter = true; }
    }
    rows.forEach(el => el.classList.remove('drag-over-top', 'drag-over-bottom'));
    overRow = bestRow;
    insertAfter = bestAfter;
    if (bestRow) {
      bestRow.classList.add(bestAfter ? 'drag-over-bottom' : 'drag-over-top');
    }
  });

  containerEl.addEventListener('pointerup', () => finishDrag(true));
  containerEl.addEventListener('pointercancel', () => finishDrag(false));
}

let _globalRefreshTimer = null;
async function selectGlobalMarketCategory(cat) {
  if (!cat) return;
  state.globalQuoteCategory = cat;
  localStorage.setItem('global_quote_cat_v1', cat);
  await switchInstCardMode('global');
}

async function loadGlobalQuotes(cat = state.globalQuoteCategory || 'global_stocks', forceRefresh = false) {
  const catKey = GLOBAL_CATEGORIES_DEF[cat] ? cat : 'global_stocks';
  state.globalQuoteCategory = catKey;
  const listEl = document.getElementById('globalQuoteList');
  const srcEl = document.getElementById('globalQuoteSourceBar');
  if (!listEl) return;

  const cachedCat = state.globalQuotesData?.[catKey];
  if (cachedCat && !forceRefresh) {
    renderGlobalQuoteList();
  } else if (!cachedCat) {
    renderGlobalQuoteList();
    if (srcEl) srcEl.textContent = '載入即時國際報價中...';
  }

  try {
    const u = `${state.bridgeUrl}/api/global_quotes?cat=${encodeURIComponent(catKey)}${forceRefresh ? '&force=1' : ''}`;
    const resp = await fetch(u, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok && data.categories?.[catKey]) {
        state.globalQuotesData = state.globalQuotesData || {};
        state.globalQuotesData[catKey] = data.categories[catKey];
        (data.categories[catKey].items || []).forEach(it => {
          state.globalQuotesMap[it.code] = it;
          if (it.code === state.currentStockId && it.price != null) {
            state.liveQuote = {
              code: it.code,
              name: it.name,
              price: it.price,
              open: it.open ?? it.price,
              high: it.high ?? it.price,
              low: it.low ?? it.price,
              prevClose: it.prevClose ?? it.price,
              volume: it.volume || 0,
              time: it.time || '',
              source: it.source || 'cnyes_global',
            };
          }
        });
        if (srcEl) {
          const tStr = data.categories[catKey].items.find(x => x.time)?.time || '';
          const sLbl = data.source || '鉅亨網為主/Yahoo備援';
          srcEl.textContent = `${sLbl} · 點擊切換主圖${tStr ? ' · 更新 ' + tStr : ''}`;
        }
        renderGlobalQuoteList();
        if (GLOBAL_QUOTES_META[state.currentStockId]) updateHeaderAndSidePanels();
      }
    }
  } catch (_e) {
    // Bridge 暫離線時，對支援鉅亨網 CORS 的分類（國際股市指數／熱門美股）直接由瀏覽器拉取即時行情，絕不中斷
    const codesInCat = GLOBAL_CATEGORIES_DEF[catKey] || [];
    const cnyesPairs = codesInCat.map(c => ({ code: c, meta: GLOBAL_QUOTES_META[c] })).filter(x => x.meta?.cnyes);
    if (cnyesPairs.length) {
      try {
        const cResp = await fetch(`https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${cnyesPairs.map(x => x.meta.cnyes).join(',')}`, { cache: 'no-store' });
        if (cResp.ok) {
          const cJson = await cResp.json();
          const byCsym = new Map((cJson?.data || []).map(it => [String(it['0'] || ''), it]));
          const directItems = cnyesPairs.map(({ code, meta }) => {
            const it = byCsym.get(meta.cnyes);
            if (!it || it['6'] == null) return { code, name: meta.name, market: 'global', unit: meta.unit, decimals: meta.decimals, price: null };
            const px = Number(it['6']);
            const prev = Number(it['21'] ?? px);
            const chg = it['11'] != null ? Number(it['11']) : (px - prev);
            const pct = it['56'] != null ? Number(it['56']) : (prev > 0 ? (chg / prev) * 100 : 0);
            const ts = Number(it['200007'] || 0);
            const tStr = ts > 1e9 ? new Date(ts * 1000).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
            const rec = {
              code, name: String(it['200009'] || meta.name), category: catKey, market: 'global',
              unit: meta.unit, decimals: meta.decimals,
              price: Number(px.toFixed(meta.decimals)), prevClose: Number(prev.toFixed(meta.decimals)),
              change: Number(chg.toFixed(meta.decimals)), changePct: Number(pct.toFixed(2)),
              open: it['19'] != null ? Number(it['19']) : px, high: it['12'] != null ? Number(it['12']) : px,
              low: it['13'] != null ? Number(it['13']) : px, volume: Number(it['200013'] || 0),
              time: tStr, source: 'cnyes_browser',
            };
            state.globalQuotesMap[code] = rec;
            return rec;
          });
          state.globalQuotesData = state.globalQuotesData || {};
          state.globalQuotesData[catKey] = { label: catKey, items: directItems };
          if (srcEl) srcEl.textContent = '瀏覽器直連 · 鉅亨網即時行情（Bridge 重連中）';
          renderGlobalQuoteList();
          if (GLOBAL_QUOTES_META[state.currentStockId]) updateHeaderAndSidePanels();
          return;
        }
      } catch (_ce) {}
    }
    if (srcEl) srcEl.textContent = 'Bridge 重連中 · 長按拖拉仍可使用';
  }

  if (!_globalRefreshTimer) {
    _globalRefreshTimer = setInterval(() => {
      const viewingGlobal = Boolean(GLOBAL_QUOTES_META[state.currentStockId]);
      if ((state.instCardMode === 'global' || viewingGlobal) && document.visibilityState === 'visible') {
        loadGlobalQuotes(state.globalQuoteCategory, false);
      }
    }, 15000);
  }
}

function resetCurrentGlobalOrder() {
  const catKey = state.globalQuoteCategory || 'global_stocks';
  if (state.globalQuoteOrders && state.globalQuoteOrders[catKey]) {
    delete state.globalQuoteOrders[catKey];
    localStorage.setItem('global_quote_orders_v1', JSON.stringify(state.globalQuoteOrders));
    renderGlobalQuoteList();
    showActionToast('已還原此國際分類預設排序');
  }
}

function onQuoteRowSelect(code, market, safeName, isGlobal = false) {
  if (Date.now() < (state._suppressRowClickUntil || 0)) return;
  selectMarketStock(code, market, safeName);
  if (state.instCardMode === 'screener') {
    if (state.smartScreener?.mode === 'invest_report') {
      updateInvestReportActiveStock(code);
    } else {
      renderSmartScreenerList();
    }
  } else if (isGlobal) renderGlobalQuoteList();
  else renderXqGroupList();
}

const SCREENER_CONDITION_GROUPS = [
  {
    id: 'st', title: '旗艦模組一 · SuperTrend 超級趨勢', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableST,
    paramText: (f) => `ATR(${f.stPeriods}) × ${f.stMultiplier}`,
    items: [
      { key: 'st_bull', label: '多頭軌道中', tone: 'bull' },
      { key: 'st_flip_buy', label: '近2日剛翻多', tone: 'bull' },
      { key: 'st_bear', label: '空頭軌道中', tone: 'bear' },
      { key: 'st_flip_sell', label: '近2日剛翻空', tone: 'bear' },
    ],
  },
  {
    id: 'kdj', title: '旗艦模組二 · KDJ 波段轉折', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableKDJSwing,
    paramText: (f) => `(${f.kdjLength},${f.kdjRSVt},${f.kdjKt}) 確認${f.confirmBars}K`,
    items: [
      { key: 'kdj_double_break', label: '近2日雙重突破(對標+波段高)', tone: 'bull' },
      { key: 'kdj_above_target', label: '突破對標壓力線(=買)', tone: 'bull' },
      { key: 'kdj_below_target', label: '處於對標壓力線下', tone: 'bear' },
    ],
  },
  {
    id: 'step', title: '旗艦模組三 · 昨收步進預顯線', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableStepLines,
    paramText: (f) => `+${((f.d2 - 1) * 100).toFixed(0)}% / ${((f.dm2 - 1) * 100).toFixed(0)}%`,
    items: [
      { key: 'step_up2', label: '漲幅達步進上階 (+d2)', tone: 'bull' },
      { key: 'step_dn2', label: '跌幅達步進下階 (-dm2)', tone: 'bear' },
    ],
  },
  {
    id: 'us', title: '旗艦模組四 · US 濾波均線', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableUSMA,
    paramText: (f) => `${f.usShortLen} / ${f.usMedLen} / ${f.usLongLen}`,
    items: [
      { key: 'us_bull', label: 'US均線多頭排列', tone: 'bull' },
      { key: 'us_bear', label: 'US均線空頭排列', tone: 'bear' },
    ],
  },
  {
    id: 'wma', title: '旗艦模組五 · WMA/EMA 動態共振', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableWMAReso,
    paramText: (f) => `WMA(${f.wmaP1},${f.wmaP4},${f.wmaP3},${f.wmaP2})`,
    items: [
      { key: 'wma_cond_bull', label: 'WMA/EMA 多方共振', tone: 'bull' },
      { key: 'wma_dist_bull', label: '極強多頭共振', tone: 'bull' },
      { key: 'wma_cond_bear', label: 'WMA/EMA 空方共振', tone: 'bear' },
      { key: 'wma_dist_bear', label: '極強空頭共振', tone: 'bear' },
    ],
  },
  {
    id: 'river', title: '旗艦系統二 · 雙河流與多週期共振', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableRiverModule,
    paramText: (f) => `短${f.len1} / 長${f.len2}`,
    items: [
      { key: 'river_bull', label: '雙河流多頭格局', tone: 'bull' },
      { key: 'river_buy_sig', label: '近2日買訊箭頭', tone: 'bull' },
      { key: 'river_dw_reso', label: '日週以上多方共振', tone: 'bull' },
      { key: 'river_dwm_reso', label: '日週月大共振', tone: 'bull' },
      { key: 'river_bear', label: '雙河流空頭格局', tone: 'bear' },
      { key: 'river_sell_sig', label: '近2日賣訊箭頭', tone: 'bear' },
    ],
  },
  {
    id: 'trend', title: '旗艦延伸 · 雙河流 7 大趨勢區塊', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableTrendBlock,
    paramText: (f) => `糾結寬度 ${f.entanglePct}%`,
    items: [
      { key: 'trend_1_strong_bull', label: '1.強多區', tone: 'bull' },
      { key: 'trend_2_pullback', label: '2.多回檔', tone: 'bull' },
      { key: 'trend_6_bear_to_bull', label: '6.空轉多', tone: 'bull' },
      { key: 'trend_4_strong_bear', label: '4.強空區', tone: 'bear' },
      { key: 'trend_3_bull_rev', label: '3.多反轉', tone: 'bear' },
      { key: 'trend_7_entangle', label: '7.糾結整理', tone: 'neutral' },
    ],
  },
  {
    id: 'atr', title: '旗艦系統三 · ATR 動態追蹤軌道', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableATR_TS,
    paramText: (f) => `ATR(${f.atrtsLength}) × ${f.atrtsMultiplier}`,
    items: [
      { key: 'atr_bull', label: 'ATR軌道偏多', tone: 'bull' },
      { key: 'atr_bear', label: 'ATR軌道偏空', tone: 'bear' },
    ],
  },
  {
    id: 'bestma', title: '旗艦模組七 · 最佳自動均線 (V44)', category: 'flagship',
    isActive: (f) => f.enableSystem && f.enableBestAutoMA,
    paramText: (f) => `${Number(f.bestMaChartMode) === 1 ? '單點最佳' : '高原代表'} · MA(${f.bestMaFloor ?? 5}~${f.bestMaCeiling ?? 240}/${f.bestMaStep ?? 5})`,
    items: [
      { key: 'bestma_above', label: '股價大於最佳均線 (↑多方)', tone: 'bull' },
      { key: 'bestma_cross_up', label: '近2K上穿最佳均線 (多進)', tone: 'bull' },
      { key: 'bestma_plateau_bull', label: '通過高原區間且站上最佳均線', tone: 'bull' },
      { key: 'bestma_below', label: '股價小於最佳均線 (空方)', tone: 'bear' },
      { key: 'bestma_cross_dn', label: '近2K下穿最佳均線 (出場/空)', tone: 'bear' },
    ],
  },
  {
    id: 'strike_zone', title: '旗艦模組八 · 大刻度邊界×破底翻打擊區', category: 'flagship',
    isActive: (f) => Boolean(f.enableSystem && f.enableStrikeZone),
    paramText: (f) => `${f.szLookback ?? 60}K · ${{ current: '本週期', auto_htf: '跨大一級', '1D': '日K', '1W': '週K', '1M': '月K' }[f.szHtfMode || 'current'] || '本週期'} · R:R≥${f.szMinRR ?? 2}`,
    items: [
      { key: 'sz_b1_spring', label: '▲B1 破底翻買訊 (近2K尖腳收回)', tone: 'bull' },
      { key: 'sz_b2_retest', label: '▲B2 回測買點 (多方打擊區確認)', tone: 'bull' },
      { key: 'sz_long_zone', label: '多方打擊區生效中 (守SL偏多)', tone: 'bull' },
      { key: 'sz_near_lower', label: '接近大下緣支撐區 (位子 ≤ 25%)', tone: 'bull' },
      { key: 'sz_price_ge_upper', label: '股價 ≥ 上邊界 (突破大上緣)', tone: 'bull' },
      { key: 'sz_upper_gt_prev', label: '上邊界值 > 前上邊界高點 (上緣墊高▲)', tone: 'bull' },
      { key: 'sz_price_mid_to_upper', label: '股價位於中軸及上邊界之間 (多方半區)', tone: 'bull' },
      { key: 'sz_s1_upthrust', label: '▼S1 假突破賣訊 (近2K尖頭跌回)', tone: 'bear' },
      { key: 'sz_s2_retest', label: '▼S2 反彈空點 (空方打擊區確認)', tone: 'bear' },
      { key: 'sz_short_zone', label: '空方打擊區生效中 (守SL偏空)', tone: 'bear' },
      { key: 'sz_near_upper', label: '接近大上緣壓力區 (位子 ≥ 75%)', tone: 'bear' },
      { key: 'sz_price_le_lower', label: '股價 ≤ 下邊界 (跌破大下緣)', tone: 'bear' },
      { key: 'sz_lower_lt_prev', label: '下邊界值 < 前下邊界低點 (下緣破低▼)', tone: 'bear' },
      { key: 'sz_price_mid_to_lower', label: '股價位於下邊界及中軸之間 (空方半區)', tone: 'bear' },
    ],
  },
  {
    id: 'ma', title: '主圖均線 · MA1 ~ MA4 均線排列', category: 'sub',
    isActive: (_f, ma) => ma.filter(m => m.enabled).length >= 2,
    paramText: (_f, ma) => {
      const on = ma.filter(m => m.enabled).map(m => `MA${m.period}`);
      return on.length ? on.join('/') : '預設 5/10/20';
    },
    items: [
      { key: 'ma_bull_align', label: '均線多排且站上短均', tone: 'bull' },
      { key: 'ma_golden_cross', label: '短均線上穿黃金交叉', tone: 'bull' },
      { key: 'ma_bear_align', label: '均線空排且破短均', tone: 'bear' },
      { key: 'ma_death_cross', label: '短均線下穿死亡交叉', tone: 'bear' },
    ],
  },
  {
    id: 'vol', title: '副圖 · 成交量 (VOL)', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'vol'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'vol');
      return sl ? `VMA(${sl.vma1Period},${sl.vma2Period})` : 'VMA(5,10)';
    },
    items: [
      { key: 'vol_expand', label: '放量突破 (>1.3倍 VMA)', tone: 'bull' },
      { key: 'vol_shrink', label: '量縮整理 (<0.7倍 VMA)', tone: 'neutral' },
    ],
  },
  {
    id: 'macd', title: '副圖 · MACD 指數平滑異同移動平均', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'macd'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'macd');
      return sl ? `(${sl.macdFast},${sl.macdSlow},${sl.macdSignal})` : '(12,26,9)';
    },
    items: [
      { key: 'macd_bull', label: 'DIF>DEA 且 OSC紅柱', tone: 'bull' },
      { key: 'macd_golden', label: '近2日黃金交叉', tone: 'bull' },
      { key: 'macd_bear', label: 'DIF<DEA 且 OSC綠柱', tone: 'bear' },
      { key: 'macd_death', label: '近2日死亡交叉', tone: 'bear' },
    ],
  },
  {
    id: 'rsi', title: '副圖 · 相對強弱指標 (RSI)', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'rsi'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'rsi');
      return sl ? `RSI(${sl.rsi1Period},${sl.rsi2Period})` : 'RSI(6,12)';
    },
    items: [
      { key: 'rsi_bull', label: 'R1>50 且 R1>R2', tone: 'bull' },
      { key: 'rsi_oversold', label: '超賣區 (R1 < 30)', tone: 'bull' },
      { key: 'rsi_overbought', label: '超買警戒 (R1 > 75)', tone: 'bear' },
    ],
  },
  {
    id: 'tower', title: '副圖 · 寶塔線 (TOWER)', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'tower'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'tower');
      return sl ? `反轉${sl.towerLen} · 均${sl.towerMALen}/趨${sl.towerTrendMALen}` : '反轉3 · 均5/趨20';
    },
    items: [
      { key: 'tower_red', label: '多頭紅磚中', tone: 'bull' },
      { key: 'tower_flip_red', label: '近2日由綠翻紅', tone: 'bull' },
      { key: 'tower_best_buy', label: '★最佳買點共振', tone: 'bull' },
      { key: 'tower_green', label: '空頭綠磚中', tone: 'bear' },
      { key: 'tower_flip_green', label: '近2日由紅翻綠', tone: 'bear' },
      { key: 'tower_take_profit', label: '最佳停利 / 清倉', tone: 'bear' },
    ],
  },
  {
    id: 'bbp_rsi', title: '副圖 · 牛熊力道 (BBP+RSI 共振)', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'bbp_rsi'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'bbp_rsi');
      return sl ? `E(${sl.bbpLen1},${sl.bbpLen2}) R${sl.bbpRsiLen}` : 'E(5,20) R5';
    },
    items: [
      { key: 'bbp_sync_bull', label: '多頭共振 (R1>50 & BBP>50)', tone: 'bull' },
      { key: 'bbp_entry_buy', label: '多頭進場訊號', tone: 'bull' },
      { key: 'bbp_common_buy', label: '共同買點', tone: 'bull' },
      { key: 'bbp_bull_trend', label: '多方趨勢 (R1>R2 & BBP>50)', tone: 'bull' },
      { key: 'bbp_bull_trend_strong', label: '多頭趨勢 (C>EMA & R1>R2 & R1>50 & BBP>50)', tone: 'bull' },
      { key: 'bbp_cond1_bull', label: '多 (BBP/RSI 轉強標記)', tone: 'bull' },
      { key: 'bbp_exit_sell', label: '空頭進場訊號', tone: 'bear' },
      { key: 'bbp_cond2_bear', label: '空 (BBP/RSI 轉弱標記)', tone: 'bear' },
    ],
  },
  {
    id: 'rs_macd', title: '副圖 · RS-MACD 多空動能系統', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'rs_macd'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'rs_macd');
      return sl ? `(${sl.rsFastLen},${sl.rsSlowLen},${sl.rsMacdLen}) R(${sl.rsRsiShortLen},${sl.rsRsiLongLen}/均${sl.rsRsiLongMaLen ?? 10})` : '(6,38,64) R(5,60/均10)';
    },
    items: [
      { key: 'rsmacd_rsi_long_above_ma', label: '長RSI站上長天期均線', tone: 'bull' },
      { key: 'rsmacd_rebound', label: '反彈 (短R>長R · OSC負收縮 ▲白)', tone: 'bull' },
      { key: 'rsmacd_launch', label: '發動點 (短R>長R且>50 · OSC負收縮 ■藍)', tone: 'bull' },
      { key: 'rsmacd_rally', label: '起漲 (長R翻揚 · OSC負收縮 ■黃)', tone: 'bull' },
      { key: 'rsmacd_pullback_rally', label: '回檔起漲 (短R>長R且>50 · 長R揚 · OSC正減 ■粉紅)', tone: 'bull' },
      { key: 'rsmacd_strong_bull', label: '強多頭 (雙R齊揚 · OSC正增 ■紅)', tone: 'bull' },
      { key: 'rsmacd_bull', label: '觸發多頭動能組合', tone: 'bull' },
      { key: 'rsmacd_super_buy', label: '強力突破 (16/32/65/73/74)', tone: 'bull' },
      { key: 'rsmacd_bear', label: '觸發空頭動能組合', tone: 'bear' },
    ],
  },
  {
    id: 'exceed_charge', title: '副圖 · 充能爆發指標 (EXCEED CHARGE)', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'exceed_charge'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'exceed_charge');
      return sl ? `期${sl.ecLength ?? 20} · 均${sl.ecMaLength ?? 20} · 壓(${sl.ecKcMultLow ?? 2}/${sl.ecKcMultMid ?? 1.5}/${sl.ecKcMultHigh ?? 1})` : '期20 · 均20 · 壓(2/1.5/1)';
    },
    items: [
      { key: 'ec_high_win_buy', label: '高勝率買點 (壓縮釋放/破動能均線)', tone: 'bull' },
      { key: 'ec_high_ret_entry', label: '高報酬進場點 (動能翻揚/空翻多卡位)', tone: 'bull' },
      { key: 'ec_sqz_release', label: '擠壓釋放 (能量壓縮結束爆發)', tone: 'bull' },
      { key: 'ec_sqz_high', label: '極壓蓄勢 (壓縮等級3)', tone: 'bull' },
      { key: 'ec_sqz_any', label: '擠壓蓄勢中 (微/中/極壓)', tone: 'bull' },
      { key: 'ec_strong_bull_mom', label: '強多動能 (深紅柱擴張)', tone: 'bull' },
      { key: 'ec_mom_up', label: '動能大於前一值 (動能▲)', tone: 'bull' },
      { key: 'ec_mom_gt0', label: '動能大於 0 (正動能)', tone: 'bull' },
      { key: 'ec_mom_ma_up', label: '動能均大於前一值 (動能均▲)', tone: 'bull' },
      { key: 'ec_mom_ma_gt0', label: '動能均大於 0 (正動能均)', tone: 'bull' },
      { key: 'ec_high_win_sell', label: '高勝率賣點 (高檔連弱鎖利)', tone: 'bear' },
      { key: 'ec_high_ret_exit', label: '高報酬出場點 (跌破動能均線)', tone: 'bear' },
    ],
  },
  {
    id: 'kd_st_filter', title: '副圖 · KD/超級趨勢過濾', category: 'sub',
    isActive: (_f, _ma, subs) => subs.some(s => s.enabled !== false && s.type === 'kd_st_filter'),
    paramText: (_f, _ma, subs) => {
      const sl = subs.find(s => s.type === 'kd_st_filter');
      return sl ? `EMA${sl.kdStEmaLen ?? 200} · ST(${sl.kdStAtrLen ?? 10},${sl.kdStAtrMult ?? 3}) · KD(${sl.kdStKdLen ?? 5},${sl.kdStKLen ?? 3},${sl.kdStDLen ?? 3})` : 'EMA200 · ST(10,3) · KD(5,3,3)';
    },
    items: [
      { key: 'kdst_buy_signal', label: '▲建議買 (趨勢多＋KD金叉紅K＋乖離可控)', tone: 'bull' },
      { key: 'kdst_state_buy', label: '狀態1 · 買進 (趨勢多＋KD偏強)', tone: 'bull' },
      { key: 'kdst_state_pullback_bull', label: '狀態2 · 多回檔 (多頭趨勢整理)', tone: 'bull' },
      { key: 'kdst_state_rebound', label: '狀態3 · 反彈 (盤整KD同步揚)', tone: 'bull' },
      { key: 'kdst_state_buy_or_rebound', label: '狀態4 · 買進 (趨勢=多+狀態:買進 或 趨勢=盤+狀態:反彈)', tone: 'bull' },
      { key: 'kdst_state4_first_k_gt_d', label: '狀態4首日成立且 K > D (昨不成立、今成立且 K > D)', tone: 'bull' },
      { key: 'kdst_state5_buy_rebound_oversold', label: '狀態5 · 買進 (趨勢=多+狀態:買進 或 趨勢=盤+狀態:反彈 或 趨勢=空+狀態:跌深反彈)', tone: 'bull' },
      { key: 'kdst_state6_first_k_gt_d', label: '狀態6 · 買進 (趨勢=多+狀態:買進 或 趨勢=盤+狀態:反彈 或 趨勢=空+狀態:跌深反彈)首日成立且 K > D (昨不成立、今成立且 K > D)', tone: 'bull' },
      { key: 'kdst_trend_bull', label: '趨勢=多 (非橫盤＋實體>EMA＋ST多)', tone: 'bull' },
      { key: 'kdst_k_gt_d', label: 'K > D (KD多方)', tone: 'bull' },
      { key: 'kdst_kdavg_gt48_up_diff_pos', label: 'KD均 > 48 且大於前值 且 K-D > 0 (KD中軸轉強正動能)', tone: 'bull' },
      { key: 'kdst_state_oversold_rebound', label: '趨勢=反彈 (趨勢=空 / 狀態=跌深反彈)', tone: 'bull' },
      { key: 'kdst_sell_signal', label: '▼建議賣 (趨勢空＋KD死叉黑K＋乖離可控)', tone: 'bear' },
      { key: 'kdst_state_bear', label: '狀態6 · 空 (趨勢空＋KD偏弱)', tone: 'bear' },
      { key: 'kdst_trend_bear', label: '趨勢空 (非橫盤＋實體<EMA＋ST空)', tone: 'bear' },
    ],
  },
  {
    id: 'anti_chase', title: '🛡 防追高過熱濾網（位階與漲幅風控）', category: 'sub',
    isActive: () => true,
    paramText: () => '3日≤10% · 20MA乖離≤12% · 排除爆量長紅',
    items: [
      { key: 'anti_chase_combo', label: '★ 防追高綜合濾網（前3日≤10% 且 20MA乖離≤12% 且 非高檔爆量長紅）', tone: 'neutral' },
      { key: 'anti_chase_prev3_le10', label: '前3日累計漲幅 ≤ 10%（避開短線連噴）', tone: 'neutral' },
      { key: 'anti_chase_ma20_le12', label: '20MA 月線乖離 ≤ 12%（緊貼月線低位階）', tone: 'neutral' },
      { key: 'anti_chase_no_climax_vol', label: '排除高檔爆量長紅（非當日≥5%且量≥1.8倍20日均量）', tone: 'neutral' },
    ],
  },
];

const SCREENER_COND_LABEL_MAP = (() => {
  const m = {};
  SCREENER_CONDITION_GROUPS.forEach(g => g.items.forEach(it => { m[it.key] = it.label; }));
  return m;
})();

function saveSmartScreenerConfig() {
  try {
    localStorage.setItem('smart_screener_cfg_v1', JSON.stringify(state.smartScreener));
  } catch (_e) {}
}

function openSmartScreenerMode() {
  switchInstCardMode('screener');
}

const SCREENER_TF_LABELS = {
  '1D': '日K',
  '1W': '週K',
  '1M': '月K',
  '60m': '60分K',
  '30m': '30分K',
  '15m': '15分K',
  '10m': '10分K',
  '5m': '5分K',
  '3m': '3分K',
  '1m': '1分K',
};

let _screenerRealtimeTimer = null;

const MAX_SCREENER_BACKTEST_HISTORY = 100;

function syncSmartScreenerRealtimeTimer() {
  clearInterval(_screenerRealtimeTimer);
  _screenerRealtimeTimer = null;
  if (
    state.instCardMode === 'screener' &&
    state.smartScreener?.mode === 'realtime_ai' &&
    !(state.smartScreener?.backtestDate)
  ) {
    const intervalMs = state.bridgeStatus?.marketOpen ? 20000 : 45000;
    _screenerRealtimeTimer = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        state.instCardMode === 'screener' &&
        state.smartScreener?.mode === 'realtime_ai' &&
        !(state.smartScreener?.backtestDate) &&
        !state.screenerScanning
      ) {
        runSmartScreener(false);
      }
    }, intervalMs);
  }
}

function setSmartScreenerMode(m) {
  state.smartScreener.mode = m;
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
  syncSmartScreenerRealtimeTimer();
  if (m === 'invest_report') {
    const curMainTf = state.klineTimeframe || '1D';
    if (state.investReportLastResult && state.investReportLastResult.timeframe === curMainTf) {
      renderInvestReportUI();
      runSmartScreener(false);
    } else {
      runSmartScreener(true);
    }
  } else {
    runSmartScreener(true);
  }
}

function setSmartScreenerTimeframe(tf) {
  state.smartScreener.timeframe = tf || '1D';
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  runSmartScreener(true);
}

function setSmartScreenerRealtimeDir(dir) {
  state.smartScreener.realtimeDir = ['buy', 'trade_advice', 'sell', 'both'].includes(dir) ? dir : 'buy';
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  runSmartScreener(true);
}

function setSmartScreenerPool(pool) {
  state.smartScreener.pool = pool || 'all_tw';
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  runSmartScreener(true);
}

function setSmartScreenerExcludeEtf(checked) {
  state.smartScreener.excludeEtf = Boolean(checked);
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  state.investReportLastResult = null;
  runSmartScreener(true);
}

function setSmartScreenerBacktestDate(val) {
  const norm = String(val || '').trim().replace(/\//g, '-').slice(0, 10);
  state.smartScreener.backtestDate = /^\d{4}-\d{2}-\d{2}$/.test(norm) ? norm : '';
  // 同步清空 PDF 輸出視窗先前殘留的舊基準日，使投資報告與 A4 PDF 自動跟隨「即時智慧選股」回測日期
  if (typeof getInvestReportPdfCfg === 'function' && typeof saveInvestReportPdfCfg === 'function') {
    const pdfCfg = getInvestReportPdfCfg();
    if (pdfCfg.baseDate) {
      pdfCfg.baseDate = '';
      saveInvestReportPdfCfg(pdfCfg);
    }
  }
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  syncSmartScreenerRealtimeTimer();
  runSmartScreener(true);
}

let _btCalViewYear = 2026;
let _btCalViewMonth = 12; // 1..12

function _getTodayTwParts() {
  const d = new Date(Date.now() + 8 * 3600000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { y, m, day, iso };
}

function openBacktestCalendarModal() {
  const today = _getTodayTwParts();
  const cur = String(state.smartScreener?.backtestDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cur)) {
    _btCalViewYear = parseInt(cur.slice(0, 4), 10) || today.y;
    _btCalViewMonth = parseInt(cur.slice(5, 7), 10) || today.m;
  } else {
    _btCalViewYear = today.y;
    _btCalViewMonth = today.m;
  }
  renderBacktestCalendarGrid();
  document.getElementById('backtestCalendarModal')?.classList.remove('hidden');
}

function closeBacktestCalendarModal() {
  document.getElementById('backtestCalendarModal')?.classList.add('hidden');
}

function shiftBacktestCalMonth(delta) {
  const today = _getTodayTwParts();
  let total = _btCalViewYear * 12 + (_btCalViewMonth - 1) + Number(delta || 0);
  const minTotal = 2020 * 12;
  const maxTotal = today.y * 12 + (today.m - 1);
  total = Math.max(minTotal, Math.min(maxTotal, total));
  _btCalViewYear = Math.floor(total / 12);
  _btCalViewMonth = (total % 12) + 1;
  renderBacktestCalendarGrid();
}

function setBacktestCalYearMonth(yearVal, monthVal) {
  const today = _getTodayTwParts();
  if (yearVal != null) _btCalViewYear = Math.max(2020, Math.min(today.y, parseInt(yearVal, 10) || today.y));
  if (monthVal != null) _btCalViewMonth = Math.max(1, Math.min(12, parseInt(monthVal, 10) || 1));
  if (_btCalViewYear === today.y && _btCalViewMonth > today.m) {
    _btCalViewMonth = today.m;
  }
  renderBacktestCalendarGrid();
}

function pickBacktestCalendarDay(isoDate) {
  closeBacktestCalendarModal();
  setSmartScreenerBacktestDate(isoDate);
}

function pickBacktestOffsetTradingDays(nDays) {
  const today = _getTodayTwParts();
  const d = new Date(Date.UTC(today.y, today.m - 1, today.day));
  let left = Math.max(1, Number(nDays) || 1);
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() - 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  closeBacktestCalendarModal();
  setSmartScreenerBacktestDate(iso);
}

function renderBacktestCalendarGrid() {
  const ySel = document.getElementById('btCalYearSelect');
  const mSel = document.getElementById('btCalMonthSelect');
  const grid = document.getElementById('btCalDaysGrid');
  if (!grid) return;

  const today = _getTodayTwParts();
  if (ySel) {
    const yrs = [];
    for (let y = today.y; y >= 2020; y--) {
      yrs.push(`<option value="${y}" ${y === _btCalViewYear ? 'selected' : ''}>${y} 年</option>`);
    }
    ySel.innerHTML = yrs.join('');
  }
  if (mSel) {
    const maxM = (_btCalViewYear === today.y) ? today.m : 12;
    const ms = [];
    for (let m = 1; m <= 12; m++) {
      const dis = m > maxM ? 'disabled' : '';
      ms.push(`<option value="${m}" ${m === _btCalViewMonth ? 'selected' : ''} ${dis}>${m} 月</option>`);
    }
    mSel.innerHTML = ms.join('');
  }

  const testedSet = new Set(
    (state.screenerBacktestHistory || [])
      .map(r => String(r.backtestDate || '').replace(/\//g, '-').slice(0, 10))
      .filter(Boolean)
  );
  const selectedIso = String(state.smartScreener?.backtestDate || '').trim();
  const firstDow = new Date(Date.UTC(_btCalViewYear, _btCalViewMonth - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(_btCalViewYear, _btCalViewMonth, 0)).getUTCDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) {
    cells.push('<div class="h-9"></div>');
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${_btCalViewYear}-${String(_btCalViewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dow = (firstDow + day - 1) % 7;
    const isWeekend = dow === 0 || dow === 6;
    const isFuture = iso > today.iso;
    const isToday = iso === today.iso;
    const isSelected = iso === selectedIso;
    const isTested = testedSet.has(iso);
    const dotHtml = isTested ? '<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>' : '<span class="w-1.5 h-1.5"></span>';

    if (isFuture) {
      cells.push(`
        <button type="button" disabled title="未來日期不可選" class="h-9 rounded-lg flex flex-col items-center justify-center text-slate-600/45 cursor-not-allowed">
          <span>${day}</span>${dotHtml}
        </button>`);
    } else if (isWeekend) {
      cells.push(`
        <button type="button" disabled title="週末休市" class="h-9 rounded-lg flex flex-col items-center justify-center text-slate-600 bg-slate-900/35 cursor-not-allowed">
          <span>${day}</span>${dotHtml}
        </button>`);
    } else {
      const cls = isSelected
        ? 'bg-violet-500 text-white font-bold shadow-md shadow-violet-500/30 border border-violet-300'
        : (isToday
          ? 'bg-amber-500/15 text-amber-200 font-bold border border-amber-400/70 hover:bg-violet-500/35 hover:text-white'
          : 'bg-slate-900/70 text-slate-200 border border-terminal-border/50 hover:bg-violet-500/30 hover:border-violet-400/70 hover:text-white');
      cells.push(`
        <button type="button" data-bt-cal-date="${iso}" onclick="pickBacktestCalendarDay('${iso}')" title="點選以 ${iso.replace(/-/g, '/')} 進行回測驗證" class="h-9 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${cls}">
          <span class="leading-none">${day}</span>${dotHtml}
        </button>`);
    }
  }
  grid.innerHTML = cells.join('');
}

function _saveLocalBacktestHistory(records) {
  const capped = (Array.isArray(records) ? records : []).slice(0, MAX_SCREENER_BACKTEST_HISTORY);
  state.screenerBacktestHistory = capped;
  try {
    localStorage.setItem('screener_backtest_history_v1', JSON.stringify(capped));
  } catch (_e) {
    try {
      // 若瀏覽器儲存空間有限，精簡每筆 items 後再存
      const slim = capped.map(r => ({ ...r, items: (r.items || []).slice(0, 25) }));
      localStorage.setItem('screener_backtest_history_v1', JSON.stringify(slim));
    } catch (_e2) {}
  }
  const histBtn = document.getElementById('openBacktestHistoryBtn');
  if (histBtn) histBtn.textContent = `紀錄(${capped.length}/${MAX_SCREENER_BACKTEST_HISTORY})`;
}

async function loadBacktestHistoryFromBridge() {
  try {
    const resp = await fetch(`${state.bridgeUrl}/api/screener_backtest_history`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok && Array.isArray(data.records)) {
        _saveLocalBacktestHistory(data.records);
        const modal = document.getElementById('backtestHistoryModal');
        if (modal && !modal.classList.contains('hidden')) {
          renderBacktestHistoryModal();
        }
      }
    }
  } catch (_e) {}
}

function openBacktestHistoryModal() {
  renderBacktestHistoryModal();
  document.getElementById('backtestHistoryModal')?.classList.remove('hidden');
  loadBacktestHistoryFromBridge();
}

function closeBacktestHistoryModal() {
  document.getElementById('backtestHistoryModal')?.classList.add('hidden');
}

function loadSavedBacktestRecord(recId) {
  const rec = (state.screenerBacktestHistory || []).find(r => r.id === recId);
  if (!rec) return;
  closeBacktestHistoryModal();
  state.smartScreener.mode = rec.mode || 'ai_buy';
  if (rec.realtimeDir) state.smartScreener.realtimeDir = rec.realtimeDir;
  if (rec.requestedTimeframe || rec.timeframe) state.smartScreener.timeframe = rec.requestedTimeframe || rec.timeframe;
  if (rec.pool) state.smartScreener.pool = rec.pool;
  state.smartScreener.excludeEtf = Boolean(rec.excludeEtf);
  state.smartScreener.backtestDate = String(rec.backtestDate || '').replace(/\//g, '-');
  if (Array.isArray(rec.conditions)) state.smartScreener.conditions = [...rec.conditions];
  if (rec.matchLogic) state.smartScreener.matchLogic = rec.matchLogic;
  saveSmartScreenerConfig();
  state.screenerLastResult = {
    ok: true,
    mode: rec.mode,
    realtimeDir: rec.realtimeDir || 'buy',
    pool: rec.pool || 'all_tw',
    excludeEtf: Boolean(rec.excludeEtf),
    universeCount: rec.universeCount || 0,
    backtestDate: rec.backtestDate,
    requestedTimeframe: rec.requestedTimeframe || rec.timeframe,
    timeframe: rec.timeframe,
    timeframeLabel: rec.timeframeLabel,
    updatedAt: `紀錄 ${rec.savedAt || ''}`,
    scannedCount: rec.scannedCount || 0,
    matchedCount: rec.matchedCount || (rec.items || []).length,
    elapsedMs: 0,
    activeModulesSummary: rec.activeModulesSummary || [],
    backtestSummary: rec.backtestSummary,
    items: rec.items || [],
    _fromHistory: true,
  };
  syncScreenerControlsUI();
  syncSmartScreenerRealtimeTimer();
  renderSmartScreenerList();
  showActionToast(`已載入回測紀錄：${rec.backtestDate} · ${rec.modeLabel || rec.mode}`);
}

function rerunSavedBacktestRecord(recId) {
  const rec = (state.screenerBacktestHistory || []).find(r => r.id === recId);
  if (!rec) return;
  closeBacktestHistoryModal();
  state.smartScreener.mode = rec.mode || 'ai_buy';
  if (rec.realtimeDir) state.smartScreener.realtimeDir = rec.realtimeDir;
  if (rec.requestedTimeframe || rec.timeframe) state.smartScreener.timeframe = rec.requestedTimeframe || rec.timeframe;
  if (rec.pool) state.smartScreener.pool = rec.pool;
  state.smartScreener.excludeEtf = Boolean(rec.excludeEtf);
  state.smartScreener.backtestDate = String(rec.backtestDate || '').replace(/\//g, '-');
  if (Array.isArray(rec.conditions)) state.smartScreener.conditions = [...rec.conditions];
  if (rec.matchLogic) state.smartScreener.matchLogic = rec.matchLogic;
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  syncSmartScreenerRealtimeTimer();
  runSmartScreener(true);
}

async function deleteSavedBacktestRecord(recId) {
  const nextLocal = (state.screenerBacktestHistory || []).filter(r => r.id !== recId);
  _saveLocalBacktestHistory(nextLocal);
  renderBacktestHistoryModal();
  try {
    const resp = await fetch(`${state.bridgeUrl}/api/screener_backtest_history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id: recId }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok && Array.isArray(data.records)) {
        _saveLocalBacktestHistory(data.records);
        renderBacktestHistoryModal();
      }
    }
  } catch (_e) {}
}

async function clearAllBacktestHistory() {
  if (!(state.screenerBacktestHistory || []).length) return;
  if (!confirm('確定要清空全部歷史回測紀錄嗎？')) return;
  _saveLocalBacktestHistory([]);
  renderBacktestHistoryModal();
  try {
    await fetch(`${state.bridgeUrl}/api/screener_backtest_history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear' }),
    });
  } catch (_e) {}
  showActionToast('已清空所有回測紀錄');
}

function renderBacktestHistoryModal() {
  const metaEl = document.getElementById('backtestHistoryMetaBar');
  const listEl = document.getElementById('backtestHistoryList');
  if (!listEl) return;
  const recs = state.screenerBacktestHistory || [];
  const validWrs = recs.map(r => r.backtestSummary?.latestWinRate).filter(v => v != null && Number.isFinite(Number(v)));
  const avgWr = validWrs.length ? (validWrs.reduce((a, b) => a + Number(b), 0) / validWrs.length) : null;
  const validRets = recs.map(r => r.backtestSummary?.avgDirRetLatest).filter(v => v != null && Number.isFinite(Number(v)));
  const avgRet = validRets.length ? (validRets.reduce((a, b) => a + Number(b), 0) / validRets.length) : null;

  if (metaEl) {
    metaEl.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 font-mono">
        <span class="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/50 text-violet-200 font-bold">已保存 ${recs.length} / ${MAX_SCREENER_BACKTEST_HISTORY} 則</span>
        ${avgWr != null ? `<span class="text-slate-300">平均總勝率 <b class="${avgWr >= 50 ? 'text-rose-300' : 'text-emerald-300'}">${avgWr.toFixed(1)}%</b></span>` : ''}
        ${avgRet != null ? `<span class="text-slate-300">平均方向報酬 <b class="${avgRet >= 0 ? 'text-rose-300' : 'text-emerald-300'}">${avgRet >= 0 ? '+' : ''}${avgRet.toFixed(2)}%</b></span>` : ''}
      </div>
      <span class="text-[10px] text-slate-400">點選「檢視」立即載入當時明細，點選「重跑」以最新收盤重算勝率</span>
    `;
  }

  if (!recs.length) {
    listEl.innerHTML = '<div class="text-center text-terminal-muted py-10 text-xs">尚無回測紀錄<br/>請於智慧選股工具列選擇「回測日」後按「回測」，系統將自動驗證多空與勝率並保留最近 100 則紀錄。</div>';
    return;
  }

  const fmtPct = (v) => (v == null ? '-' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
  const fmtWr = (v) => (v == null ? '-' : `${Number(v).toFixed(1)}%`);
  const poolNames = { all_tw: '全市場', xq_current: 'XQ組合', hot_tw: '熱門60', cached_all: '本機快取', watchlist: '關注', global_all: '國際22' };

  listEl.innerHTML = recs.map((r, idx) => {
    const s = r.backtestSummary || {};
    const wr = s.latestWinRate;
    const avg = s.avgDirRetLatest;
    const wrCls = wr == null ? 'text-slate-400' : (wr >= 55 ? 'text-rose-300' : (wr >= 45 ? 'text-amber-300' : 'text-emerald-300'));
    const retCls = avg == null ? 'text-slate-400' : (avg >= 0 ? 'text-rose-300' : 'text-emerald-300');
    const u = s.horizonUnit || '日';
    return `
      <div class="bg-slate-900/75 border border-terminal-border/80 hover:border-violet-400/50 rounded-lg p-2.5 flex flex-col gap-1.5 transition-colors">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5 font-mono">
            <span class="text-[10px] text-slate-500">#${idx + 1}</span>
            <span class="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/45 text-violet-200 font-bold">${r.backtestDate || '-'}</span>
            <span class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-amber-300 font-semibold">${r.modeLabel || r.mode}</span>
            <span class="px-1 py-0.5 rounded bg-slate-800 text-sky-300 text-[10px]">${r.timeframeLabel || r.timeframe}</span>
            <span class="text-[10px] text-slate-300">${poolNames[r.pool] || r.pool}${r.excludeEtf ? '·排除ETF' : ''}</span>
            <span class="text-[10px] text-slate-400">符合 <b class="text-white">${r.matchedCount ?? 0}</b> 檔</span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="text-[10px] font-mono text-slate-500">${r.savedAt || ''}</span>
            <button type="button" onclick="loadSavedBacktestRecord('${r.id}')" class="px-2 py-0.5 rounded bg-violet-500/25 hover:bg-violet-500/40 text-violet-200 border border-violet-400/50 text-[10px] font-semibold cursor-pointer">檢視</button>
            <button type="button" onclick="rerunSavedBacktestRecord('${r.id}')" class="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border border-sky-400/40 text-[10px] font-semibold cursor-pointer">重跑</button>
            <button type="button" onclick="deleteSavedBacktestRecord('${r.id}')" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-500/25 text-slate-400 hover:text-rose-300 text-[10px] cursor-pointer" title="刪除此則紀錄">✕</button>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums">
          <span>總勝率 <b class="${wrCls}">${fmtWr(wr)}</b> <span class="text-[10px] text-slate-400">(${s.latestWinCount ?? 0}勝/${s.latestLossCount ?? 0}敗)</span></span>
          <span>最新均報 <b class="${retCls}">${fmtPct(avg)}</b></span>
          ${s.benchmarkRetLatest != null ? `<span class="text-slate-400">大盤 <b class="${s.benchmarkRetLatest >= 0 ? 'text-rose-300' : 'text-emerald-300'}">${fmtPct(s.benchmarkRetLatest)}</b></span>` : ''}
          ${s.alphaLatest != null ? `<span class="text-slate-400">Alpha <b class="${s.alphaLatest >= 0 ? 'text-amber-300' : 'text-emerald-300'}">${fmtPct(s.alphaLatest)}</b></span>` : ''}
          <span class="text-slate-400">+1${u}: <b class="text-slate-200">${fmtWr(s.d1WinRate)}</b> (${fmtPct(s.d1AvgRet)})</span>
          <span class="text-slate-400">+3${u}: <b class="text-slate-200">${fmtWr(s.d3WinRate)}</b> (${fmtPct(s.d3AvgRet)})</span>
          <span class="text-slate-400">+5${u}: <b class="text-slate-200">${fmtWr(s.d5WinRate)}</b> (${fmtPct(s.d5AvgRet)})</span>
          ${s.longEvalCount ? `<span class="text-rose-300/90">多方 ${fmtWr(s.longWinRate)} (${fmtPct(s.longAvgRet)})</span>` : ''}
          ${s.shortEvalCount ? `<span class="text-emerald-300/90">空方 ${fmtWr(s.shortWinRate)} (${fmtPct(s.shortAvgRet)})</span>` : ''}
        </div>
      </div>`;
  }).join('');
}

let _screenerFilterDrawerOpen = false;
let _screenerCondChipsExpanded = false;
let _screenerRowTagsMode = (() => {
  try {
    return localStorage.getItem('screener_row_tags_mode_v1') === 'full' ? 'full' : 'compact';
  } catch (_e) {
    return 'compact';
  }
})();

function toggleScreenerFilterDrawer() {
  _screenerFilterDrawerOpen = !_screenerFilterDrawerOpen;
  syncScreenerControlsUI();
}

function toggleScreenerCondChipsExpand() {
  _screenerCondChipsExpanded = !_screenerCondChipsExpanded;
  renderSmartScreenerList();
}

function toggleScreenerRowTagsMode() {
  _screenerRowTagsMode = _screenerRowTagsMode === 'full' ? 'compact' : 'full';
  try { localStorage.setItem('screener_row_tags_mode_v1', _screenerRowTagsMode); } catch (_e) {}
  renderSmartScreenerList();
}

function syncScreenerControlsUI() {
  const sc = state.smartScreener;
  const isReport = sc.mode === 'invest_report';
  const mainLbl = SCREENER_TF_LABELS[state.klineTimeframe || '1D'] || (state.klineTimeframe || '1D');
  const btns = [
    ['scModeAiBuy', 'ai_buy', 'bg-red-500/25 text-red-300', 'text-slate-400 hover:text-white'],
    ['scModeAiSell', 'ai_sell', 'bg-emerald-500/25 text-emerald-300', 'text-slate-400 hover:text-white'],
    ['scModeCustom', 'custom', 'bg-sky-500/25 text-sky-300', 'text-slate-400 hover:text-white'],
    ['scModeRealtime', 'realtime_ai', 'bg-amber-500/25 text-amber-300', 'text-amber-300/80 hover:text-amber-200'],
    ['scModeReport', 'invest_report', 'bg-indigo-500/30 text-indigo-200', 'text-indigo-300/85 hover:text-indigo-200'],
  ];
  btns.forEach(([id, val, onCls, offCls]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const sep = id === 'scModeAiSell'
      ? ' border-x border-terminal-border'
      : ((id === 'scModeCustom' || id === 'scModeRealtime') ? ' border-r border-terminal-border' : '');
    el.className = `px-1.5 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap${sep} ${sc.mode === val ? onCls : offCls}`;
  });
  const stdCtrl = document.getElementById('screenerStdControls');
  if (stdCtrl) stdCtrl.classList.toggle('hidden', isReport);
  const repBar = document.getElementById('investReportToolbar');
  if (repBar) repBar.classList.toggle('hidden', !isReport);
  const repTfBadge = document.getElementById('investReportTfBadge');
  if (repTfBadge) repTfBadge.textContent = `隨主圖:${mainLbl}`;

  const listEl = document.getElementById('smartScreenerList');
  if (listEl) listEl.classList.toggle('hidden', isReport);
  const repBox = document.getElementById('investReportContainer');
  if (repBox) repBox.classList.toggle('hidden', !isReport);

  const tfSel = document.getElementById('screenerTfSelect');
  if (tfSel) {
    const curTf = sc.timeframe || '1D';
    tfSel.value = curTf;
    const followOpt = tfSel.querySelector('option[value="follow"]');
    if (followOpt) {
      followOpt.textContent = `跟隨主圖(${mainLbl})`;
    }
  }
  const rtDirSel = document.getElementById('screenerRealtimeDir');
  if (rtDirSel) {
    rtDirSel.classList.toggle('hidden', sc.mode !== 'realtime_ai');
    rtDirSel.value = sc.realtimeDir || 'buy';
  }
  const poolSel = document.getElementById('screenerPoolSelect');
  if (poolSel) {
    poolSel.value = sc.pool || 'all_tw';
    const allOpt = poolSel.querySelector('option[value="all_tw"]');
    if (allOpt) allOpt.textContent = sc.excludeEtf ? '全市場(上市/上櫃)' : '全市場(上市/上櫃/ETF)';
  }
  const sortSel = document.getElementById('screenerSortSelect');
  if (sortSel) {
    sortSel.value = sc.sortBy || 'default';
  }
  const limSel = document.getElementById('screenerScanLimitSelect');
  if (limSel) {
    const curLim = [180, 300, 500].includes(Number(sc.scanLimit)) ? Number(sc.scanLimit) : 180;
    limSel.value = String(curLim);
    limSel.classList.toggle('hidden', (sc.pool || 'all_tw') !== 'all_tw');
  }
  const exEtf1 = document.getElementById('screenerExcludeEtfChk');
  if (exEtf1) exEtf1.checked = Boolean(sc.excludeEtf);
  const exEtf2 = document.getElementById('investReportExcludeEtfChk');
  if (exEtf2) exEtf2.checked = Boolean(sc.excludeEtf);

  const btDateTxt = document.getElementById('screenerBacktestDateText');
  const btClearBtn = document.getElementById('clearScreenerDateBtn');
  const btDateBox = document.getElementById('screenerDateBox');
  const btBanner = document.getElementById('screenerBacktestBanner');
  const hasBtDate = Boolean(sc.backtestDate);
  if (btDateTxt) {
    btDateTxt.textContent = hasBtDate ? String(sc.backtestDate).replace(/-/g, '/') : '回測日:即時';
  }
  if (btClearBtn) btClearBtn.classList.toggle('hidden', !hasBtDate);
  if (btDateBox) {
    btDateBox.className = hasBtDate
      ? 'inline-flex items-center rounded border border-violet-400 bg-violet-500/20 overflow-hidden shrink-0'
      : 'inline-flex items-center rounded border border-violet-500/45 bg-terminal-bg overflow-hidden shrink-0';
  }
  const repDateTxt = document.getElementById('investReportDateText');
  const repClearBtn = document.getElementById('clearInvestReportDateBtn');
  const repDateBox = document.getElementById('investReportDateBox');
  if (repDateTxt) {
    repDateTxt.textContent = hasBtDate ? `基準:${String(sc.backtestDate).replace(/-/g, '/')}` : '基準日:最新';
  }
  if (repClearBtn) repClearBtn.classList.toggle('hidden', !hasBtDate);
  if (repDateBox) {
    repDateBox.className = hasBtDate
      ? 'inline-flex items-center rounded border border-violet-400 bg-violet-500/20 overflow-hidden shrink-0'
      : 'inline-flex items-center rounded border border-violet-500/45 bg-terminal-bg overflow-hidden shrink-0';
  }
  if (btBanner && isReport) btBanner.classList.add('hidden');
  const histBtn = document.getElementById('openBacktestHistoryBtn');
  if (histBtn) {
    const hCnt = (state.screenerBacktestHistory || []).length;
    histBtn.textContent = `紀錄(${hCnt}/${MAX_SCREENER_BACKTEST_HISTORY})`;
  }
  const runBtn = document.getElementById('runScreenerBtn');
  if (runBtn && !state.screenerScanning) {
    runBtn.textContent = hasBtDate ? '回測' : '掃描';
  }
  const condBtn = document.getElementById('openScreenerCondBtn');
  if (condBtn) {
    const cnt = (sc.conditions || []).length;
    condBtn.textContent = `條件(${cnt})`;
    condBtn.className = cnt > 0
      ? 'px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/70 text-amber-300 font-semibold cursor-pointer'
      : 'px-1.5 py-0.5 rounded bg-terminal-bg border border-sky-500/40 hover:border-sky-400 text-sky-300 font-semibold cursor-pointer';
  }
  const fDrawer = document.getElementById('screenerFilterDrawer');
  const fBtn = document.getElementById('screenerFilterToggleBtn');
  const fSum = document.getElementById('screenerFilterSummaryText');
  const fArr = document.getElementById('screenerFilterArrow');
  if (fDrawer) fDrawer.classList.toggle('hidden', !_screenerFilterDrawerOpen);
  if (fArr) fArr.textContent = _screenerFilterDrawerOpen ? '▴' : '▾';
  if (fBtn) {
    fBtn.className = _screenerFilterDrawerOpen
      ? 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400 text-[10px] font-mono text-amber-200 font-semibold cursor-pointer whitespace-nowrap'
      : 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-terminal-bg border border-amber-500/40 hover:border-amber-400 text-[10px] font-mono text-amber-200 cursor-pointer whitespace-nowrap';
  }
  if (fSum) {
    const tfLblShort = (sc.timeframe || '1D') === 'follow' ? `隨:${mainLbl}` : (SCREENER_TF_LABELS[sc.timeframe || '1D'] || sc.timeframe || '日K');
    const poolShortMap = { all_tw: '全市場', xq_current: 'XQ組', hot_tw: '熱門60', cached_all: '快取', watchlist: '關注', global_all: '國際22' };
    const pShort = poolShortMap[sc.pool || 'all_tw'] || '全市場';
    const limShort = (sc.pool || 'all_tw') === 'all_tw' ? String([180, 300, 500].includes(Number(sc.scanLimit)) ? Number(sc.scanLimit) : 180) : '';
    const etfShort = sc.excludeEtf ? '·無ETF' : '';
    const effBaseTf = (sc.timeframe || '1D') === 'follow' ? (state.klineTimeframe || '1D') : (sc.timeframe || '1D');
    const resolvedMtfTf = resolveEffectiveMtfProtectTf(effBaseTf, sc.mtfProtectTf);
    const mtfShort = (sc.mtfProtectEnabled && resolvedMtfTf) ? `·🛡${SCREENER_TF_LABELS[resolvedMtfTf] || resolvedMtfTf}` : '';
    fSum.textContent = `⚙ ${tfLblShort}·${pShort}${limShort}${etfShort}${mtfShort}`;
  }
  syncMtfProtectControlsUI();
}

const SCREENER_TF_ORDER = ['1m', '3m', '5m', '10m', '15m', '30m', '60m', '1D', '1W', '1M'];

function getEligibleMtfProtectTfs(baseTf) {
  const tf = String(baseTf || '1D');
  const idx = SCREENER_TF_ORDER.indexOf(tf);
  if (idx < 0) return [];
  if (tf.endsWith('m')) {
    const mins = SCREENER_TF_ORDER.filter((t, i) => t.endsWith('m') && i >= idx + 2);
    return [...mins, '1D', '1W', '1M'];
  }
  if (tf === '1D') return ['1W', '1M'];
  if (tf === '1W') return ['1M'];
  return [];
}

function resolveEffectiveMtfProtectTf(baseTf, reqTf) {
  const elig = getEligibleMtfProtectTfs(baseTf);
  if (!elig.length) return '';
  if (reqTf && reqTf !== 'auto' && elig.includes(reqTf)) return reqTf;
  return elig[0];
}

function syncMtfProtectControlsUI() {
  const sc = state.smartScreener || {};
  const effBaseTf = (sc.timeframe || '1D') === 'follow' ? (state.klineTimeframe || '1D') : (sc.timeframe || '1D');
  const elig = getEligibleMtfProtectTfs(effBaseTf);
  const autoTarget = elig[0] || '';
  const curSel = (sc.mtfProtectTf && elig.includes(sc.mtfProtectTf)) ? sc.mtfProtectTf : 'auto';
  const enabled = Boolean(sc.mtfProtectEnabled) && elig.length > 0;
  const optsHtml = elig.length
    ? `<option value="auto" ${curSel === 'auto' ? 'selected' : ''}>自動(${SCREENER_TF_LABELS[autoTarget] || autoTarget})</option>` +
      elig.map(t => `<option value="${t}" ${curSel === t ? 'selected' : ''}>${SCREENER_TF_LABELS[t] || t}</option>`).join('')
    : '<option value="">月K無更高週期</option>';

  [['screenerMtfProtectChk', 'screenerMtfProtectTfSelect'], ['scModalMtfProtectChk', 'scModalMtfProtectTfSelect']].forEach(([chkId, selId]) => {
    const chk = document.getElementById(chkId);
    const sel = document.getElementById(selId);
    if (chk) {
      chk.checked = enabled;
      chk.disabled = elig.length === 0;
    }
    if (sel) {
      sel.innerHTML = optsHtml;
      sel.disabled = elig.length === 0 || !enabled;
      sel.classList.toggle('opacity-50', sel.disabled);
    }
  });
}

function setSmartScreenerMtfProtectEnabled(checked, fromModal = false) {
  state.smartScreener.mtfProtectEnabled = Boolean(checked);
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  if (!fromModal) runSmartScreener(true);
}

function setSmartScreenerMtfProtectTf(tfVal, fromModal = false) {
  state.smartScreener.mtfProtectTf = String(tfVal || 'auto');
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  if (!fromModal && state.smartScreener.mtfProtectEnabled) runSmartScreener(true);
}

let _screenerCondDragInited = false;
function _applyScreenerCondModalPos(dialogEl) {
  if (!dialogEl) return;
  try {
    const saved = JSON.parse(localStorage.getItem('screener_cond_modal_pos_v1') || 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const rect = dialogEl.getBoundingClientRect();
      const maxX = Math.max(8, window.innerWidth - Math.max(280, rect.width) - 8);
      const maxY = Math.max(8, window.innerHeight - 64);
      const nx = Math.max(8, Math.min(maxX, saved.x));
      const ny = Math.max(8, Math.min(maxY, saved.y));
      dialogEl.style.position = 'fixed';
      dialogEl.style.left = `${nx}px`;
      dialogEl.style.top = `${ny}px`;
      dialogEl.style.margin = '0';
      return;
    }
  } catch (_e) {}
  dialogEl.style.position = '';
  dialogEl.style.left = '';
  dialogEl.style.top = '';
  dialogEl.style.margin = '';
}

function initScreenerCondModalDrag() {
  if (_screenerCondDragInited) return;
  const dialog = document.getElementById('screenerCondModalDialog');
  const header = document.getElementById('screenerCondModalHeader');
  if (!dialog || !header) return;
  _screenerCondDragInited = true;

  let dragging = false;
  let startX = 0, startY = 0, origL = 0, origT = 0;

  const startDrag = (clientX, clientY) => {
    const rect = dialog.getBoundingClientRect();
    dragging = true;
    startX = clientX;
    startY = clientY;
    origL = rect.left;
    origT = rect.top;
    dialog.style.position = 'fixed';
    dialog.style.left = `${origL}px`;
    dialog.style.top = `${origT}px`;
    dialog.style.margin = '0';
  };

  const moveDrag = (clientX, clientY) => {
    if (!dragging) return;
    const rect = dialog.getBoundingClientRect();
    const maxL = Math.max(8, window.innerWidth - Math.min(rect.width, window.innerWidth - 16) - 8);
    const maxT = Math.max(8, window.innerHeight - 56);
    const nl = Math.max(8, Math.min(maxL, origL + (clientX - startX)));
    const nt = Math.max(8, Math.min(maxT, origT + (clientY - startY)));
    dialog.style.left = `${nl}px`;
    dialog.style.top = `${nt}px`;
  };

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const rect = dialog.getBoundingClientRect();
    try {
      localStorage.setItem('screener_cond_modal_pos_v1', JSON.stringify({ x: Math.round(rect.left), y: Math.round(rect.top) }));
    } catch (_e) {}
  };

  header.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('button, input, select, a')) return;
    e.preventDefault();
    startDrag(e.clientX, e.clientY);
  });
  window.addEventListener('mousemove', (e) => moveDrag(e.clientX, e.clientY));
  window.addEventListener('mouseup', endDrag);

  header.addEventListener('touchstart', (e) => {
    if (e.target.closest('button, input, select, a') || !e.touches?.length) return;
    const t = e.touches[0];
    startDrag(t.clientX, t.clientY);
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (!dragging || !e.touches?.length) return;
    const t = e.touches[0];
    moveDrag(t.clientX, t.clientY);
  }, { passive: true });
  window.addEventListener('touchend', endDrag);

  header.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, input, select, a')) return;
    try { localStorage.removeItem('screener_cond_modal_pos_v1'); } catch (_e2) {}
    _applyScreenerCondModalPos(dialog);
  });
}

function openScreenerCondModal() {
  renderScreenerCondModalGrid();
  const modal = document.getElementById('screenerCondModal');
  const dialog = document.getElementById('screenerCondModalDialog');
  document.body.classList.add('screener-modal-open');
  if (modal) {
    if (dialog) dialog.style.visibility = 'hidden';
    modal.classList.remove('hidden');
    initScreenerCondModalDrag();
    _applyScreenerCondModalPos(dialog);
    if (dialog) dialog.style.visibility = '';
  } else {
    initScreenerCondModalDrag();
  }
}

function closeScreenerCondModal() {
  document.getElementById('screenerCondModal')?.classList.add('hidden');
  document.body.classList.remove('screener-modal-open');
}

const BACKTEST_END_LINE_CFG_KEY = 'backtest_end_line_cfg_v1';
let _btEndLineStyleOpen = false;

function getDefaultBacktestEndLineCfg() {
  return {
    enabled: true,
    color: '#f59e0b',
    lineStyle: 'dashed', // 'solid' | 'dashed' | 'dotted'
    lineWidth: 1.5,      // 1 ~ 5
  };
}

function getBacktestEndLineCfg() {
  const def = getDefaultBacktestEndLineCfg();
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(BACKTEST_END_LINE_CFG_KEY) || 'null');
  } catch (_e) {}
  const s = (saved && typeof saved === 'object') ? saved : {};
  const lw = parseFloat(s.lineWidth);
  return {
    enabled: s.enabled !== false,
    color: /^#[0-9a-f]{6}$/i.test(String(s.color || '').trim()) ? String(s.color).trim() : def.color,
    lineStyle: ['solid', 'dashed', 'dotted'].includes(s.lineStyle) ? s.lineStyle : def.lineStyle,
    lineWidth: Number.isFinite(lw) ? Math.max(1, Math.min(5, lw)) : def.lineWidth,
  };
}

function saveBacktestEndLineCfg(nextCfg) {
  try {
    localStorage.setItem(BACKTEST_END_LINE_CFG_KEY, JSON.stringify(nextCfg));
  } catch (_e) {}
  if (typeof renderChart === 'function') renderChart();
  else if (typeof renderAllCharts === 'function') renderAllCharts();
  renderSmartScreenerList();
}

function updateBacktestEndLineField(field, val) {
  const cur = getBacktestEndLineCfg();
  if (field === 'enabled') cur.enabled = Boolean(val);
  else if (field === 'color') cur.color = String(val || '#f59e0b');
  else if (field === 'lineStyle') cur.lineStyle = ['solid', 'dashed', 'dotted'].includes(val) ? val : 'dashed';
  else if (field === 'lineWidth') {
    const n = parseFloat(val);
    if (Number.isFinite(n)) cur.lineWidth = Math.max(1, Math.min(5, n));
  }
  saveBacktestEndLineCfg(cur);
}

function toggleBacktestEndLineEnabled() {
  const cur = getBacktestEndLineCfg();
  cur.enabled = !cur.enabled;
  saveBacktestEndLineCfg(cur);
}

function toggleBacktestEndLineStylePanel() {
  _btEndLineStyleOpen = !_btEndLineStyleOpen;
  renderSmartScreenerList();
}

function resetBacktestEndLineCfg() {
  saveBacktestEndLineCfg(getDefaultBacktestEndLineCfg());
}

function setSmartScreenerBacktestEndDate(dateVal) {
  const clean = String(dateVal || '').trim().replace(/\//g, '-');
  const start = String(state.smartScreener?.backtestDate || '').trim().replace(/\//g, '-');
  if (clean && start && clean < start) {
    if (typeof showActionToast === 'function') {
      showActionToast(`驗證截止日 (${clean}) 不可早於回測起始日 (${start})`);
    }
    renderSmartScreenerList();
    return;
  }
  state.smartScreener.backtestEndDate = clean;
  saveSmartScreenerConfig();
  runSmartScreener(true);
}

function setSmartScreenerScanLimit(val) {
  const n = parseInt(val, 10);
  state.smartScreener.scanLimit = [180, 300, 500].includes(n) ? n : 180;
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  runSmartScreener(true);
}

function setSmartScreenerSortBy(sortBy) {
  const allowed = ['default', 'ai_desc', 'ai_asc', 'pct_desc', 'pct_asc', 'price_desc', 'price_asc', 'vol_desc', 'amt_desc', 'cond_desc', 'advice_desc', 'code_asc', 'code_desc'];
  state.smartScreener.sortBy = allowed.includes(sortBy) ? sortBy : 'default';
  saveSmartScreenerConfig();
  if (typeof syncScreenerControlsUI === 'function') syncScreenerControlsUI();
  renderSmartScreenerList();
}

function toggleSmartScreenerQuickSort(group) {
  const cur = state.smartScreener?.sortBy || 'default';
  let next = 'default';
  if (group === 'code') next = cur === 'code_asc' ? 'code_desc' : 'code_asc';
  else if (group === 'pct') next = cur === 'pct_desc' ? 'pct_asc' : 'pct_desc';
  else if (group === 'price') next = cur === 'price_desc' ? 'price_asc' : 'price_desc';
  setSmartScreenerSortBy(next);
}

function setScreenerModalOption(field, value) {
  state.smartScreener[field] = value;
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
}

function toggleScreenerCond(condKey, checked) {
  const list = new Set(state.smartScreener.conditions || []);
  if (checked) list.add(condKey);
  else list.delete(condKey);
  state.smartScreener.conditions = Array.from(list);
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  const cntEl = document.getElementById('screenerModalCountText');
  if (cntEl) cntEl.textContent = `已勾選 ${state.smartScreener.conditions.length} 項條件`;
}

const SCREENER_HORIZON_PRESETS_BY_PERIOD = {
  '1y': {
    period: '1y', periodLabel: '1年期', startDate: '2025/12/28', endDate: '2026/12/28',
    stockCount: 30, sampleCount: 600, conditionCount: 63, comboCount: 14824, computedAt: '2026/12/29 00:20',
    winrate: [
      { id: 'wr_intraday', horizon: '當沖(T+1)', wr: '100.0%', ret: '+4.87%', n: 13, conds: ['st_flip_buy', 'macd_golden', 'rsmacd_super_buy'], desc: 'ST近2日翻多 + MACD黃金交叉 + RS-MACD強力突破' },
      { id: 'wr_d3', horizon: '3日短線', wr: '100.0%', ret: '+8.75%', n: 12, conds: ['st_flip_buy', 'ma_golden_cross', 'rsmacd_super_buy'], desc: 'ST近2日翻多 + 均線黃金交叉 + RS-MACD強力突破' },
      { id: 'wr_d5', horizon: '5日短波', wr: '86.7%', ret: '+4.67%', n: 15, conds: ['st_flip_buy', 'macd_bull', 'kdst_state_rebound'], desc: 'ST近2日翻多 + MACD多方(DIF>DEA,OSC>0) + KD超趨·狀態3反彈' },
      { id: 'wr_d10', horizon: '10日波段', wr: '92.3%', ret: '+14.51%', n: 13, conds: ['river_dwm_reso', 'tower_flip_red', 'kdst_k_gt_d'], desc: '河流日週月大共振 + 寶塔線近2日翻紅 + KD超趨·K>D' },
      { id: 'wr_d20', horizon: '20日月線', wr: '93.3%', ret: '+32.87%', n: 15, conds: ['vol_shrink', 'tower_best_buy', 'ec_mom_ma_up'], desc: '成交量萎縮(<0.7x VMA) + 寶塔線★最佳買點 + 充能爆發·動能均大於前一值' },
      { id: 'wr_d60', horizon: '60日季線', wr: '100.0%', ret: '+87.15%', n: 14, conds: ['river_buy_sig', 'trend_2_pullback', 'ec_mom_gt0'], desc: '雙河流買訊 + 趨勢區塊2.多回檔 + 充能爆發·動能>0' },
      { id: 'wr_d120', horizon: '120日長波', wr: '100.0%', ret: '+165.74%', n: 9, conds: ['step_up2', 'trend_7_entangle', 'ec_mom_up'], desc: '漲幅達步進上階 + 趨勢區塊7.糾結整理 + 充能爆發·動能大於前一值' },
    ],
    return: [
      { id: 'ret_intraday', horizon: '當沖(T+1)', wr: '86.7%', ret: '+5.60%', n: 15, conds: ['vol_expand', 'rsi_overbought', 'bbp_entry_buy'], desc: '成交量放量(>1.3x VMA) + RSI超買(>75) + BBP多頭進場' },
      { id: 'ret_d3', horizon: '3日短線', wr: '83.3%', ret: '+11.00%', n: 12, conds: ['vol_shrink', 'bbp_sync_bull', 'ec_sqz_any'], desc: '成交量萎縮(<0.7x VMA) + BBP多頭共振 + 充能爆發·擠壓蓄勢中' },
      { id: 'ret_d5', horizon: '5日短波', wr: '83.3%', ret: '+13.32%', n: 12, conds: ['vol_shrink', 'bbp_sync_bull', 'ec_sqz_any'], desc: '成交量萎縮(<0.7x VMA) + BBP多頭共振 + 充能爆發·擠壓蓄勢中' },
      { id: 'ret_d10', horizon: '10日波段', wr: '92.3%', ret: '+14.51%', n: 13, conds: ['river_dwm_reso', 'tower_flip_red', 'kdst_k_gt_d'], desc: '河流日週月大共振 + 寶塔線近2日翻紅 + KD超趨·K>D' },
      { id: 'ret_d20', horizon: '20日月線', wr: '87.5%', ret: '+33.91%', n: 16, conds: ['ma_golden_cross', 'tower_best_buy', 'ec_mom_ma_gt0'], desc: '均線黃金交叉 + 寶塔線★最佳買點 + 充能爆發·動能均>0' },
      { id: 'ret_d60', horizon: '60日季線', wr: '100.0%', ret: '+87.15%', n: 14, conds: ['river_buy_sig', 'trend_2_pullback', 'ec_mom_gt0'], desc: '雙河流買訊 + 趨勢區塊2.多回檔 + 充能爆發·動能>0' },
      { id: 'ret_d120', horizon: '120日長波', wr: '100.0%', ret: '+165.74%', n: 9, conds: ['step_up2', 'trend_7_entangle', 'ec_mom_up'], desc: '漲幅達步進上階 + 趨勢區塊7.糾結整理 + 充能爆發·動能大於前一值' },
    ],
    rallyStats: {
      rally_grand_slam: { wr: '76.9%', ret: '+7.30%', n: 39 },
      rally_standard_swing: { wr: '66.7%', ret: '+5.08%', n: 84 },
      rally_bottom_turn: { wr: '63.6%', ret: '+3.99%', n: 88 },
      rally_early_entry: { wr: '61.8%', ret: '+4.42%', n: 76 },
      rally_or_scoring: { wr: '51.8%', ret: '+1.78%', n: 523 },
    },
    rallyStatsByHorizon: {
      '1':   { rally_grand_slam: { wr: '64.1%', ret: '+1.96%', n: 39 }, rally_standard_swing: { wr: '57.1%', ret: '+1.45%', n: 84 }, rally_bottom_turn: { wr: '60.2%', ret: '+1.65%', n: 88 }, rally_early_entry: { wr: '56.6%', ret: '+1.48%', n: 76 }, rally_or_scoring: { wr: '49.5%', ret: '+0.64%', n: 550 } },
      '3':   { rally_grand_slam: { wr: '64.1%', ret: '+3.52%', n: 39 }, rally_standard_swing: { wr: '54.8%', ret: '+1.82%', n: 84 }, rally_bottom_turn: { wr: '58.0%', ret: '+2.13%', n: 88 }, rally_early_entry: { wr: '53.9%', ret: '+1.66%', n: 76 }, rally_or_scoring: { wr: '55.4%', ret: '+1.78%', n: 525 } },
      '5':   { rally_grand_slam: { wr: '76.9%', ret: '+7.30%', n: 39 }, rally_standard_swing: { wr: '66.7%', ret: '+5.08%', n: 84 }, rally_bottom_turn: { wr: '63.6%', ret: '+3.99%', n: 88 }, rally_early_entry: { wr: '61.8%', ret: '+4.42%', n: 76 }, rally_or_scoring: { wr: '51.8%', ret: '+1.78%', n: 523 } },
      '10':  { rally_grand_slam: { wr: '57.9%', ret: '+8.03%', n: 38 }, rally_standard_swing: { wr: '65.8%', ret: '+8.41%', n: 79 }, rally_bottom_turn: { wr: '59.8%', ret: '+6.98%', n: 82 }, rally_early_entry: { wr: '64.3%', ret: '+8.67%', n: 70 }, rally_or_scoring: { wr: '56.5%', ret: '+3.11%', n: 497 } },
      '20':  { rally_grand_slam: { wr: '63.2%', ret: '+19.09%', n: 38 }, rally_standard_swing: { wr: '71.8%', ret: '+20.57%', n: 78 }, rally_bottom_turn: { wr: '67.9%', ret: '+18.16%', n: 81 }, rally_early_entry: { wr: '68.1%', ret: '+20.82%', n: 69 }, rally_or_scoring: { wr: '59.3%', ret: '+7.97%', n: 486 } },
      '60':  { rally_grand_slam: { wr: '80.0%', ret: '+33.85%', n: 30 }, rally_standard_swing: { wr: '75.0%', ret: '+29.64%', n: 72 }, rally_bottom_turn: { wr: '67.6%', ret: '+24.63%', n: 68 }, rally_early_entry: { wr: '74.2%', ret: '+30.59%', n: 62 }, rally_or_scoring: { wr: '65.4%', ret: '+28.94%', n: 381 } },
      '120': { rally_grand_slam: { wr: '96.7%', ret: '+81.00%', n: 30 }, rally_standard_swing: { wr: '92.1%', ret: '+80.27%', n: 63 }, rally_bottom_turn: { wr: '88.9%', ret: '+74.18%', n: 54 }, rally_early_entry: { wr: '90.6%', ret: '+79.17%', n: 53 }, rally_or_scoring: { wr: '77.2%', ret: '+59.15%', n: 276 } },
    },
  },
  '2y': {
    period: '2y', periodLabel: '2年期', startDate: '2024/12/28', endDate: '2026/12/28',
    stockCount: 30, sampleCount: 599, conditionCount: 63, comboCount: 14437, computedAt: '2026/12/29 00:20',
    winrate: [
      { id: 'wr_intraday', horizon: '當沖(T+1)', wr: '91.7%', ret: '+2.24%', n: 12, conds: ['vol_shrink', 'bbp_bull_trend', 'ec_sqz_any'], desc: '成交量萎縮(<0.7x VMA) + BBP多方趨勢 + 充能爆發·擠壓蓄勢中' },
      { id: 'wr_d3', horizon: '3日短線', wr: '92.3%', ret: '+2.92%', n: 13, conds: ['vol_shrink', 'tower_red', 'kdst_state_pullback_bull'], desc: '成交量萎縮(<0.7x VMA) + 寶塔線多頭紅磚 + KD超趨·狀態2多回檔' },
      { id: 'wr_d5', horizon: '5日短波', wr: '92.3%', ret: '+8.55%', n: 13, conds: ['trend_6_bear_to_bull', 'ec_mom_ma_up'], desc: '趨勢區塊6.空轉多 + 充能爆發·動能均大於前一值' },
      { id: 'wr_d10', horizon: '10日波段', wr: '88.2%', ret: '+12.13%', n: 17, conds: ['vol_shrink', 'bbp_bull_trend', 'kdst_state_buy'], desc: '成交量萎縮(<0.7x VMA) + BBP多方趨勢 + KD超趨·狀態1買進' },
      { id: 'wr_d20', horizon: '20日月線', wr: '100.0%', ret: '+21.61%', n: 13, conds: ['macd_golden', 'ec_strong_bull_mom'], desc: 'MACD黃金交叉 + 充能爆發·強多動能' },
      { id: 'wr_d60', horizon: '60日季線', wr: '95.0%', ret: '+43.48%', n: 20, conds: ['vol_shrink', 'rsmacd_bull', 'ec_mom_ma_gt0'], desc: '成交量萎縮(<0.7x VMA) + RS-MACD多頭動能 + 充能爆發·動能均>0' },
      { id: 'wr_d120', horizon: '120日長波', wr: '100.0%', ret: '+139.46%', n: 12, conds: ['rsmacd_rebound', 'ec_sqz_any', 'kdst_trend_bull'], desc: 'RS-MACD反彈(▲白) + 充能爆發·擠壓蓄勢中 + KD超趨·趨勢=多' },
    ],
    return: [
      { id: 'ret_intraday', horizon: '當沖(T+1)', wr: '76.9%', ret: '+4.48%', n: 13, conds: ['kdj_double_break', 'river_dwm_reso', 'bbp_entry_buy'], desc: 'KDJ雙重突破(對標+波段高) + 河流日週月大共振 + BBP多頭進場' },
      { id: 'ret_d3', horizon: '3日短線', wr: '83.3%', ret: '+8.08%', n: 12, conds: ['macd_golden', 'ec_mom_gt0', 'kdst_state_buy'], desc: 'MACD黃金交叉 + 充能爆發·動能>0 + KD超趨·狀態1買進' },
      { id: 'ret_d5', horizon: '5日短波', wr: '91.7%', ret: '+8.61%', n: 12, conds: ['trend_6_bear_to_bull', 'tower_best_buy', 'ec_strong_bull_mom'], desc: '趨勢區塊6.空轉多 + 寶塔線★最佳買點 + 充能爆發·強多動能' },
      { id: 'ret_d10', horizon: '10日波段', wr: '87.5%', ret: '+12.84%', n: 16, conds: ['vol_shrink', 'bbp_bull_trend_strong', 'kdst_state_buy'], desc: '成交量萎縮(<0.7x VMA) + BBP多頭趨勢 + KD超趨·狀態1買進' },
      { id: 'ret_d20', horizon: '20日月線', wr: '85.7%', ret: '+21.69%', n: 14, conds: ['vol_shrink', 'bbp_cond1_bull', 'ec_strong_bull_mom'], desc: '成交量萎縮(<0.7x VMA) + BBP多(轉強) + 充能爆發·強多動能' },
      { id: 'ret_d60', horizon: '60日季線', wr: '75.0%', ret: '+66.95%', n: 12, conds: ['kdj_double_break', 'wma_cond_bull', 'ma_bull_align'], desc: 'KDJ雙重突破(對標+波段高) + WMA/EMA多方共振 + 均線多排且站上短均' },
      { id: 'ret_d120', horizon: '120日長波', wr: '100.0%', ret: '+139.46%', n: 12, conds: ['rsmacd_rebound', 'ec_sqz_any', 'kdst_trend_bull'], desc: 'RS-MACD反彈(▲白) + 充能爆發·擠壓蓄勢中 + KD超趨·趨勢=多' },
    ],
    rallyStats: {
      rally_grand_slam: { wr: '53.8%', ret: '+1.86%', n: 65 },
      rally_standard_swing: { wr: '59.3%', ret: '+1.91%', n: 86 },
      rally_bottom_turn: { wr: '64.6%', ret: '+2.84%', n: 79 },
      rally_early_entry: { wr: '59.7%', ret: '+2.21%', n: 72 },
      rally_or_scoring: { wr: '51.0%', ret: '+0.75%', n: 526 },
    },
    rallyStatsByHorizon: {
      '1':   { rally_grand_slam: { wr: '55.4%', ret: '+0.95%', n: 65 }, rally_standard_swing: { wr: '51.2%', ret: '+0.50%', n: 86 }, rally_bottom_turn: { wr: '57.0%', ret: '+0.80%', n: 79 }, rally_early_entry: { wr: '52.8%', ret: '+0.57%', n: 72 }, rally_or_scoring: { wr: '51.7%', ret: '+0.69%', n: 551 } },
      '3':   { rally_grand_slam: { wr: '53.8%', ret: '+2.36%', n: 65 }, rally_standard_swing: { wr: '52.3%', ret: '+1.30%', n: 86 }, rally_bottom_turn: { wr: '59.5%', ret: '+2.34%', n: 79 }, rally_early_entry: { wr: '55.6%', ret: '+1.80%', n: 72 }, rally_or_scoring: { wr: '51.8%', ret: '+0.93%', n: 527 } },
      '5':   { rally_grand_slam: { wr: '53.8%', ret: '+1.86%', n: 65 }, rally_standard_swing: { wr: '59.3%', ret: '+1.91%', n: 86 }, rally_bottom_turn: { wr: '64.6%', ret: '+2.84%', n: 79 }, rally_early_entry: { wr: '59.7%', ret: '+2.21%', n: 72 }, rally_or_scoring: { wr: '51.0%', ret: '+0.75%', n: 526 } },
      '10':  { rally_grand_slam: { wr: '60.0%', ret: '+3.75%', n: 65 }, rally_standard_swing: { wr: '59.3%', ret: '+4.27%', n: 86 }, rally_bottom_turn: { wr: '60.8%', ret: '+4.71%', n: 79 }, rally_early_entry: { wr: '61.1%', ret: '+4.99%', n: 72 }, rally_or_scoring: { wr: '50.9%', ret: '+1.80%', n: 525 } },
      '20':  { rally_grand_slam: { wr: '72.3%', ret: '+9.93%', n: 65 }, rally_standard_swing: { wr: '72.1%', ret: '+9.48%', n: 86 }, rally_bottom_turn: { wr: '73.4%', ret: '+10.00%', n: 79 }, rally_early_entry: { wr: '75.0%', ret: '+10.64%', n: 72 }, rally_or_scoring: { wr: '58.8%', ret: '+6.66%', n: 500 } },
      '60':  { rally_grand_slam: { wr: '71.4%', ret: '+29.84%', n: 63 }, rally_standard_swing: { wr: '68.2%', ret: '+20.70%', n: 85 }, rally_bottom_turn: { wr: '68.8%', ret: '+21.87%', n: 77 }, rally_early_entry: { wr: '69.0%', ret: '+22.40%', n: 71 }, rally_or_scoring: { wr: '66.3%', ret: '+22.43%', n: 475 } },
      '120': { rally_grand_slam: { wr: '69.5%', ret: '+46.17%', n: 59 }, rally_standard_swing: { wr: '78.3%', ret: '+62.65%', n: 69 }, rally_bottom_turn: { wr: '76.2%', ret: '+55.18%', n: 63 }, rally_early_entry: { wr: '79.3%', ret: '+60.32%', n: 58 }, rally_or_scoring: { wr: '77.9%', ret: '+67.16%', n: 390 } },
    },
  },
  '3y': {
    period: '3y', periodLabel: '3年期', startDate: '2023/12/29', endDate: '2026/12/28',
    stockCount: 30, sampleCount: 590, conditionCount: 63, comboCount: 14850, computedAt: '2026/12/29 00:21',
    winrate: [
      { id: 'wr_intraday', horizon: '當沖(T+1)', wr: '89.5%', ret: '+3.41%', n: 19, conds: ['macd_golden', 'rsmacd_rebound', 'kdst_state_buy_or_rebound'], desc: 'MACD黃金交叉 + RS-MACD反彈(▲白) + KD超趨·狀態4買進(多買進/盤反彈)' },
      { id: 'wr_d3', horizon: '3日短線', wr: '84.6%', ret: '+4.33%', n: 13, conds: ['step_up2', 'rsmacd_rebound', 'rsmacd_super_buy'], desc: '漲幅達步進上階 + RS-MACD反彈(▲白) + RS-MACD強力突破' },
      { id: 'wr_d5', horizon: '5日短波', wr: '92.9%', ret: '+4.58%', n: 14, conds: ['atr_bull', 'rsmacd_rally', 'rsmacd_super_buy'], desc: 'ATR動態軌道偏多 + RS-MACD起漲(■黃) + RS-MACD強力突破' },
      { id: 'wr_d10', horizon: '10日波段', wr: '92.3%', ret: '+6.86%', n: 13, conds: ['trend_7_entangle', 'ec_mom_gt0', 'ec_mom_ma_gt0'], desc: '趨勢區塊7.糾結整理 + 充能爆發·動能>0 + 充能爆發·動能均>0' },
      { id: 'wr_d20', horizon: '20日月線', wr: '100.0%', ret: '+19.48%', n: 12, conds: ['atr_bull', 'rsmacd_rebound', 'rsmacd_super_buy'], desc: 'ATR動態軌道偏多 + RS-MACD反彈(▲白) + RS-MACD強力突破' },
      { id: 'wr_d60', horizon: '60日季線', wr: '100.0%', ret: '+40.63%', n: 12, conds: ['atr_bull', 'rsmacd_rebound', 'rsmacd_super_buy'], desc: 'ATR動態軌道偏多 + RS-MACD反彈(▲白) + RS-MACD強力突破' },
      { id: 'wr_d120', horizon: '120日長波', wr: '100.0%', ret: '+65.66%', n: 11, conds: ['vol_shrink', 'bbp_entry_buy'], desc: '成交量萎縮(<0.7x VMA) + BBP多頭進場' },
    ],
    return: [
      { id: 'ret_intraday', horizon: '當沖(T+1)', wr: '83.3%', ret: '+4.08%', n: 18, conds: ['st_bull', 'macd_golden', 'rsmacd_rebound'], desc: 'ST多頭軌道 + MACD黃金交叉 + RS-MACD反彈(▲白)' },
      { id: 'ret_d3', horizon: '3日短線', wr: '69.6%', ret: '+5.66%', n: 23, conds: ['river_dwm_reso', 'bbp_common_buy', 'ec_strong_bull_mom'], desc: '河流日週月大共振 + BBP共同買點 + 充能爆發·強多動能' },
      { id: 'ret_d5', horizon: '5日短波', wr: '83.3%', ret: '+7.74%', n: 12, conds: ['kdj_above_target', 'rsmacd_strong_bull', 'kdst_state_rebound'], desc: '突破對標壓力線(=買) + RS-MACD強多頭(■紅) + KD超趨·狀態3反彈' },
      { id: 'ret_d10', horizon: '10日波段', wr: '75.0%', ret: '+11.14%', n: 12, conds: ['river_buy_sig', 'trend_2_pullback', 'macd_bull'], desc: '雙河流買訊 + 趨勢區塊2.多回檔 + MACD多方(DIF>DEA,OSC>0)' },
      { id: 'ret_d20', horizon: '20日月線', wr: '78.6%', ret: '+20.39%', n: 14, conds: ['kdj_above_target', 'vol_shrink', 'kdst_trend_bull'], desc: '突破對標壓力線(=買) + 成交量萎縮(<0.7x VMA) + KD超趨·趨勢=多' },
      { id: 'ret_d60', horizon: '60日季線', wr: '92.3%', ret: '+49.88%', n: 13, conds: ['ma_golden_cross', 'ec_sqz_any', 'kdst_trend_bull'], desc: '均線黃金交叉 + 充能爆發·擠壓蓄勢中 + KD超趨·趨勢=多' },
      { id: 'ret_d120', horizon: '120日長波', wr: '88.2%', ret: '+121.97%', n: 17, conds: ['trend_2_pullback', 'atr_bull', 'vol_shrink'], desc: '趨勢區塊2.多回檔 + ATR動態軌道偏多 + 成交量萎縮(<0.7x VMA)' },
    ],
    rallyStats: {
      rally_grand_slam: { wr: '53.5%', ret: '+2.11%', n: 43 },
      rally_standard_swing: { wr: '55.6%', ret: '+1.80%', n: 90 },
      rally_bottom_turn: { wr: '58.1%', ret: '+3.27%', n: 62 },
      rally_early_entry: { wr: '58.0%', ret: '+2.30%', n: 69 },
      rally_or_scoring: { wr: '47.9%', ret: '-0.07%', n: 503 },
    },
    rallyStatsByHorizon: {
      '1':   { rally_grand_slam: { wr: '46.5%', ret: '+0.57%', n: 43 }, rally_standard_swing: { wr: '45.6%', ret: '+0.50%', n: 90 }, rally_bottom_turn: { wr: '50.0%', ret: '+1.20%', n: 62 }, rally_early_entry: { wr: '49.3%', ret: '+0.98%', n: 69 }, rally_or_scoring: { wr: '41.6%', ret: '-0.02%', n: 534 } },
      '3':   { rally_grand_slam: { wr: '48.8%', ret: '+0.31%', n: 43 }, rally_standard_swing: { wr: '53.3%', ret: '+0.17%', n: 90 }, rally_bottom_turn: { wr: '61.3%', ret: '+1.69%', n: 62 }, rally_early_entry: { wr: '58.0%', ret: '+0.75%', n: 69 }, rally_or_scoring: { wr: '43.7%', ret: '-0.61%', n: 503 } },
      '5':   { rally_grand_slam: { wr: '53.5%', ret: '+2.11%', n: 43 }, rally_standard_swing: { wr: '55.6%', ret: '+1.80%', n: 90 }, rally_bottom_turn: { wr: '58.1%', ret: '+3.27%', n: 62 }, rally_early_entry: { wr: '58.0%', ret: '+2.30%', n: 69 }, rally_or_scoring: { wr: '47.9%', ret: '-0.07%', n: 503 } },
      '10':  { rally_grand_slam: { wr: '53.5%', ret: '+4.82%', n: 43 }, rally_standard_swing: { wr: '51.1%', ret: '+2.73%', n: 90 }, rally_bottom_turn: { wr: '59.7%', ret: '+4.36%', n: 62 }, rally_early_entry: { wr: '52.2%', ret: '+2.76%', n: 69 }, rally_or_scoring: { wr: '48.7%', ret: '+1.54%', n: 501 } },
      '20':  { rally_grand_slam: { wr: '58.1%', ret: '+6.01%', n: 43 }, rally_standard_swing: { wr: '56.2%', ret: '+7.29%', n: 89 }, rally_bottom_turn: { wr: '56.5%', ret: '+6.85%', n: 62 }, rally_early_entry: { wr: '55.1%', ret: '+5.90%', n: 69 }, rally_or_scoring: { wr: '49.6%', ret: '+2.63%', n: 494 } },
      '60':  { rally_grand_slam: { wr: '71.4%', ret: '+25.64%', n: 42 }, rally_standard_swing: { wr: '59.1%', ret: '+17.24%', n: 88 }, rally_bottom_turn: { wr: '65.6%', ret: '+21.11%', n: 61 }, rally_early_entry: { wr: '60.3%', ret: '+16.65%', n: 68 }, rally_or_scoring: { wr: '58.8%', ret: '+15.96%', n: 464 } },
      '120': { rally_grand_slam: { wr: '80.5%', ret: '+49.38%', n: 41 }, rally_standard_swing: { wr: '76.1%', ret: '+54.52%', n: 71 }, rally_bottom_turn: { wr: '80.0%', ret: '+49.81%', n: 55 }, rally_early_entry: { wr: '80.4%', ret: '+52.62%', n: 56 }, rally_or_scoring: { wr: '65.4%', ret: '+43.41%', n: 428 } },
    },
  },
};

let _screenerHorizonPresetTab = 'winrate';
let _screenerHorizonState = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('screener_horizon_period_v1') || 'null');
    if (saved && typeof saved === 'object') {
      return {
        period: ['1y', '2y', '3y', 'custom'].includes(saved.period) ? saved.period : '1y',
        startDate: String(saved.startDate || ''),
        endDate: String(saved.endDate || ''),
      };
    }
  } catch (_e) {}
  return { period: '1y', startDate: '', endDate: '' };
})();
let _screenerHorizonLoading = false;
let _screenerHorizonError = '';
let _screenerHorizonCustomData = null;

function _saveScreenerHorizonState() {
  try {
    localStorage.setItem('screener_horizon_period_v1', JSON.stringify(_screenerHorizonState));
  } catch (_e) {}
}

function getActiveHorizonPresetBundle() {
  if (_screenerHorizonState.period === 'custom' && _screenerHorizonCustomData?.ok) {
    return _screenerHorizonCustomData;
  }
  return SCREENER_HORIZON_PRESETS_BY_PERIOD[_screenerHorizonState.period] || SCREENER_HORIZON_PRESETS_BY_PERIOD['1y'];
}

function setScreenerHorizonPresetTab(tab) {
  _screenerHorizonPresetTab = tab === 'return' ? 'return' : 'winrate';
  renderScreenerCondModalGrid();
}

function setScreenerHorizonPeriod(periodKey) {
  const p = ['1y', '2y', '3y', 'custom'].includes(periodKey) ? periodKey : '1y';
  _screenerHorizonState.period = p;
  _screenerHorizonError = '';
  if (p !== 'custom') {
    const b = SCREENER_HORIZON_PRESETS_BY_PERIOD[p];
    if (b) {
      _screenerHorizonState.startDate = String(b.startDate || '').replace(/\//g, '-');
      _screenerHorizonState.endDate = String(b.endDate || '').replace(/\//g, '-');
    }
  }
  _saveScreenerHorizonState();
  renderScreenerCondModalGrid();
}

function setScreenerHorizonDate(which, val) {
  const iso = String(val || '').trim().slice(0, 10);
  if (which === 'start') _screenerHorizonState.startDate = iso;
  else _screenerHorizonState.endDate = iso;
  _screenerHorizonState.period = 'custom';
  _screenerHorizonError = '';
  _saveScreenerHorizonState();
  renderScreenerCondModalGrid();
}

async function runScreenerHorizonBacktest(force = true) {
  if (_screenerHorizonLoading) return;
  const p = _screenerHorizonState.period || '1y';
  const sIso = String(_screenerHorizonState.startDate || '').trim();
  const eIso = String(_screenerHorizonState.endDate || '').trim();
  if (p === 'custom' && (!sIso || !eIso)) {
    _screenerHorizonError = '請先選擇自訂起日與訖日';
    renderScreenerCondModalGrid();
    return;
  }
  _screenerHorizonLoading = true;
  _screenerHorizonError = '';
  renderScreenerCondModalGrid();
  try {
    const resp = await fetch(`${state.bridgeUrl}/api/screener_horizon_presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        period: p,
        startDate: sIso,
        endDate: eIso,
        force: Boolean(force),
        flagshipCfg: state.flagshipCfg,
        maConfigs: state.maConfigs,
        subSlots: state.subSlots,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data || !data.ok) {
      _screenerHorizonError = data?.error || `回測失敗 (HTTP ${resp.status})`;
    } else {
      if (p === 'custom') {
        _screenerHorizonCustomData = data;
      } else {
        SCREENER_HORIZON_PRESETS_BY_PERIOD[p] = data;
      }
      if (data.startDate) _screenerHorizonState.startDate = String(data.startDate).replace(/\//g, '-');
      if (data.endDate) _screenerHorizonState.endDate = String(data.endDate).replace(/\//g, '-');
      _saveScreenerHorizonState();
      if (typeof showActionToast === 'function') {
        showActionToast(`已完成【${data.periodLabel}】全多方條件回測（${data.conditionCount || 63}項條件 · ${data.sampleCount || 0}樣本 · ${(Number(data.elapsedMs || 0) / 1000).toFixed(1)}s）`);
      }
    }
  } catch (err) {
    _screenerHorizonError = `無法連線至後端回測引擎（${err?.message || '離線'}），已顯示內建實證預設`;
  } finally {
    _screenerHorizonLoading = false;
    renderScreenerCondModalGrid();
  }
}

function applyScreenerHorizonPreset(presetId) {
  const bundle = getActiveHorizonPresetBundle();
  const all = [...(bundle.winrate || []), ...(bundle.return || [])];
  const hit = all.find(p => p.id === presetId);
  if (!hit || !Array.isArray(hit.conds) || !hit.conds.length) return;
  state.smartScreener.conditions = [...hit.conds];
  state.smartScreener.matchLogic = 'AND';
  state.smartScreener.mode = 'custom';
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  renderScreenerCondModalGrid();
  if (typeof showActionToast === 'function') {
    showActionToast(`已套用【${bundle.periodLabel || '1年期'} · ${hit.horizon}】實證最佳條件（勝率 ${hit.wr} · 均報 ${hit.ret}）`);
  }
}

const SCREENER_RALLY_PATTERN_PRESETS = [
  {
    id: 'rally_grand_slam',
    name: '全滿貫領頭羊',
    logic: 'AND',
    tag: 'AND · 11項全共振',
    tagCls: 'text-rose-300',
    conds: [
      'bestma_above', 'st_bull', 'atr_bull', 'river_bull', 'ma_bull_align',
      'tower_red', 'bbp_bull_trend', 'ec_mom_gt0', 'ec_mom_up', 'kdst_k_gt_d', 'kdst_state_buy_or_rebound',
    ],
    desc: '主圖(最佳MA↑+ST/ATR/雙河多+均線多排) + 副圖(寶塔紅+BBP多趨+充能>0▲+KD多/狀態4買)',
  },
  {
    id: 'rally_standard_swing',
    name: '標準起漲波段型',
    logic: 'AND',
    tag: 'AND · 8項核心',
    tagCls: 'text-amber-300',
    conds: [
      'bestma_above', 'st_bull', 'atr_bull',
      'tower_red', 'bbp_bull_trend', 'ec_mom_gt0', 'ec_mom_ma_up', 'kdst_k_gt_d',
    ],
    desc: '主圖(最佳MA↑+ST/ATR多) + 副圖(寶塔紅+BBP多趨+充能>0/動能均▲+KD:K>D)',
  },
  {
    id: 'rally_bottom_turn',
    name: '底部急拉轉折型',
    logic: 'AND',
    tag: 'AND · 5項先行',
    tagCls: 'text-cyan-300',
    conds: [
      'kdj_above_target',
      'ec_mom_ma_up', 'ec_mom_up', 'tower_red', 'kdst_k_gt_d',
    ],
    desc: '主圖(破對標壓力=買) + 副圖(充能動能▲/動能均▲+寶塔紅+KD:K>D，不限均線多排)',
  },
  {
    id: 'rally_early_entry',
    name: '提早卡位',
    logic: 'AND',
    tag: 'AND · 7項起漲',
    tagCls: 'text-emerald-300',
    conds: [
      'st_bull', 'bestma_above', 'kdj_above_target',
      'ec_mom_ma_up', 'tower_red', 'kdst_k_gt_d', 'bbp_bull_trend',
    ],
    desc: '主圖(ST多+最佳MA↑+破對標壓力) + 副圖(充能動能均▲+寶塔紅+KD:K>D+BBP多趨)',
  },
  {
    id: 'rally_or_scoring',
    name: '計分篩選法',
    logic: 'OR',
    tag: 'OR · 9項計分',
    tagCls: 'text-violet-300',
    conds: [
      'st_bull', 'atr_bull', 'bestma_above', 'kdj_above_target',
      'ec_mom_ma_up', 'ec_mom_gt0', 'tower_red', 'bbp_bull_trend', 'kdst_k_gt_d',
    ],
    desc: 'OR 累計計分（命中1項計1分、依分數高→低排序，兼顧全共振與底部剛轉強股）',
  },
];

let _screenerRallyHorizonDays = (() => {
  const saved = String(localStorage.getItem('screener_rally_horizon_days_v1') || '5');
  return ['1', '3', '5', '10', '20', '60', '120'].includes(saved) ? saved : '5';
})();

const SCREENER_RALLY_HORIZON_LABELS = {
  '1': '當沖(1日)', '3': '3日', '5': '5日', '10': '10日', '20': '20日', '60': '60日', '120': '120日',
};

function setScreenerRallyHorizonDays(daysVal) {
  const d = String(daysVal || '5');
  _screenerRallyHorizonDays = ['1', '3', '5', '10', '20', '60', '120'].includes(d) ? d : '5';
  try { localStorage.setItem('screener_rally_horizon_days_v1', _screenerRallyHorizonDays); } catch (_e) {}
  renderScreenerCondModalGrid();
}

function getRallyPresetStat(bundle, presetId) {
  const dKey = _screenerRallyHorizonDays || '5';
  const byH = bundle?.rallyStatsByHorizon?.[dKey];
  if (byH && byH[presetId]) return byH[presetId];
  if (dKey === '5' && bundle?.rallyStats?.[presetId]) return bundle.rallyStats[presetId];
  return { wr: '-', ret: '-', n: 0 };
}

function applyScreenerRallyPreset(presetId) {
  const hit = SCREENER_RALLY_PATTERN_PRESETS.find(p => p.id === presetId);
  if (!hit) return;
  state.smartScreener.conditions = [...hit.conds];
  state.smartScreener.matchLogic = hit.logic === 'OR' ? 'OR' : 'AND';
  state.smartScreener.mode = 'custom';
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  renderScreenerCondModalGrid();
  if (typeof showActionToast === 'function') {
    const bundle = getActiveHorizonPresetBundle();
    const st = getRallyPresetStat(bundle, hit.id);
    const hLbl = SCREENER_RALLY_HORIZON_LABELS[_screenerRallyHorizonDays] || `${_screenerRallyHorizonDays}日`;
    const stTxt = st && st.n > 0 ? `（${hLbl}勝率 ${st.wr} · 均報 ${st.ret} · N=${st.n}）` : '';
    showActionToast(`已套用【${hit.name}】（${hit.logic} · ${hit.conds.length} 項主/副圖共通條件）${stTxt}`);
  }
}

function applyScreenerPreset(kind) {
  if (kind === 'bull') {
    state.smartScreener.conditions = ['st_bull', 'river_bull', 'tower_red', 'bbp_sync_bull'];
    state.smartScreener.matchLogic = 'AND';
    state.smartScreener.mode = 'custom';
  } else if (kind === 'bear') {
    state.smartScreener.conditions = ['st_bear', 'river_bear', 'tower_green'];
    state.smartScreener.matchLogic = 'AND';
    state.smartScreener.mode = 'custom';
  } else {
    state.smartScreener.conditions = [];
  }
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  renderScreenerCondModalGrid();
}

function applyScreenerCondAndRun() {
  if (state.smartScreener.conditions.length && state.smartScreener.mode !== 'custom' && !state.smartScreener.applyCustomWithAi) {
    state.smartScreener.mode = 'custom';
    saveSmartScreenerConfig();
  }
  closeScreenerCondModal();
  syncScreenerControlsUI();
  if (state.instCardMode !== 'screener') {
    switchInstCardMode('screener');
  } else {
    runSmartScreener(true);
  }
}

function removeScreenerConditionChip(condKey) {
  state.smartScreener.conditions = (state.smartScreener.conditions || []).filter(k => k !== condKey);
  saveSmartScreenerConfig();
  syncScreenerControlsUI();
  runSmartScreener(true);
}

function renderScreenerCondModalGrid() {
  const sc = state.smartScreener;
  const andEl = document.getElementById('scLogicAnd');
  const orEl = document.getElementById('scLogicOr');
  if (andEl) andEl.checked = sc.matchLogic !== 'OR';
  if (orEl) orEl.checked = sc.matchLogic === 'OR';
  const activeChk = document.getElementById('scAiOnlyActiveChk');
  if (activeChk) activeChk.checked = sc.aiOnlyActiveModules !== false;
  const applyChk = document.getElementById('scApplyCustomWithAiChk');
  if (applyChk) applyChk.checked = Boolean(sc.applyCustomWithAi);
  const sensSel = document.getElementById('scAiSensSelect');
  if (sensSel) sensSel.value = sc.aiSensitivity || 'normal';
  syncMtfProtectControlsUI();
  const cntEl = document.getElementById('screenerModalCountText');
  if (cntEl) cntEl.textContent = `已勾選 ${(sc.conditions || []).length} 項條件`;

  const grid = document.getElementById('screenerCondGrid');
  if (!grid) return;
  const selectedSet = new Set(sc.conditions || []);

  const renderCard = (grp) => {
    const active = grp.isActive(state.flagshipCfg, state.maConfigs, state.subSlots);
    const paramStr = grp.paramText(state.flagshipCfg, state.maConfigs, state.subSlots);
    const itemsHtml = grp.items.map(it => {
      const chk = selectedSet.has(it.key);
      const toneCls = it.tone === 'bull' ? 'text-rose-300' : (it.tone === 'bear' ? 'text-emerald-300' : 'text-slate-300');
      return `
        <label class="inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer transition-colors ${chk ? 'bg-sky-500/15 border-sky-400/60 text-white' : 'bg-terminal-panel/80 border-terminal-border/70 text-slate-300 hover:border-slate-600'}">
          <input type="checkbox" ${chk ? 'checked' : ''} onchange="toggleScreenerCond('${it.key}', this.checked)" class="accent-sky-400 rounded cursor-pointer">
          <span class="${toneCls}">${it.label}</span>
        </label>`;
    }).join('');
    return `
      <div class="bg-slate-900/65 border ${grp.category === 'flagship' ? 'border-amber-500/25' : 'border-sky-500/25'} rounded-lg p-2.5 flex flex-col gap-1.5">
        <div class="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1">
          <span class="font-bold ${grp.category === 'flagship' ? 'text-amber-300' : 'text-sky-300'}">${grp.title}</span>
          <div class="flex items-center gap-1.5 font-mono text-[10px]">
            <span class="text-slate-400">${paramStr}</span>
            <span class="px-1.5 py-0.2 rounded ${active ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-slate-800 text-slate-500'}">${active ? '● 主/副圖已啟用' : '未啟用'}</span>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5">${itemsHtml}</div>
      </div>`;
  };

  const flagshipHtml = SCREENER_CONDITION_GROUPS.filter(g => g.category === 'flagship').map(renderCard).join('');
  const subHtml = SCREENER_CONDITION_GROUPS.filter(g => g.category === 'sub').map(renderCard).join('');
  const curSig = [...(sc.conditions || [])].sort().join(',');
  const activeTab = _screenerHorizonPresetTab === 'return' ? 'return' : 'winrate';
  const hBundle = getActiveHorizonPresetBundle();
  const hPeriod = _screenerHorizonState.period || '1y';
  const startIso = _screenerHorizonState.startDate || String(hBundle.startDate || '').replace(/\//g, '-');
  const endIso = _screenerHorizonState.endDate || String(hBundle.endDate || '').replace(/\//g, '-');
  const presetList = hBundle[activeTab] || hBundle.winrate || [];
  const horizonCardsHtml = presetList.map(p => {
    const hasConds = Array.isArray(p.conds) && p.conds.length > 0;
    const isMatched = hasConds && curSig === [...p.conds].sort().join(',') && (sc.matchLogic !== 'OR');
    return `
      <button type="button" ${hasConds ? `onclick="applyScreenerHorizonPreset('${p.id}')"` : 'disabled'} title="${p.desc}（${hBundle.periodLabel || ''}實測 N=${p.n}）" class="text-left px-2 py-1.5 rounded-lg border transition-colors ${hasConds ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'} ${isMatched ? 'bg-amber-500/20 border-amber-400 text-white shadow-sm' : 'bg-terminal-panel/85 border-slate-700/80 hover:border-amber-400/60 text-slate-200'}">
        <div class="flex items-center justify-between gap-1">
          <span class="font-bold text-[11px] ${isMatched ? 'text-amber-200' : 'text-white'}">${p.horizon}</span>
          <span class="font-mono text-[10px] ${activeTab === 'winrate' ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}">${activeTab === 'winrate' ? `勝 ${p.wr}` : `報 ${p.ret}`}</span>
        </div>
        <div class="font-mono text-[9.5px] text-slate-400 mt-0.5">${activeTab === 'winrate' ? `均報 ${p.ret}` : `勝率 ${p.wr}`} · N=${p.n}</div>
        <div class="text-[9.5px] text-sky-300/90 truncate mt-0.5">${p.desc}</div>
      </button>`;
  }).join('');
  const pBtnCls = (pk) => hPeriod === pk
    ? 'px-2 py-0.5 cursor-pointer font-bold bg-amber-500/30 text-amber-200 border-amber-400'
    : 'px-2 py-0.5 cursor-pointer font-semibold bg-slate-800/80 text-slate-300 hover:text-white';
  const horizonPresetBoxHtml = `
    <div class="lg:col-span-2 bg-gradient-to-br from-slate-900/90 via-[#121826] to-slate-900/90 border border-amber-500/40 rounded-lg p-2.5 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5 text-xs font-bold text-amber-300">
          <span>🏆 ${hBundle.periodLabel || '1年期'}實證回測 · 各週期最佳條件一鍵套用</span>
          <span class="text-[10px] font-normal text-slate-400">(${hBundle.startDate || '-'}～${hBundle.endDate || '-'} · ${hBundle.conditionCount || 63}項多方條件 · 樣本 ${hBundle.sampleCount || 0})</span>
        </div>
        <div class="inline-flex rounded-md border border-slate-700 overflow-hidden text-[10.5px]">
          <button type="button" onclick="setScreenerHorizonPresetTab('winrate')" class="px-2 py-0.5 cursor-pointer font-semibold ${activeTab === 'winrate' ? 'bg-emerald-500/25 text-emerald-200' : 'bg-slate-800/80 text-slate-400 hover:text-white'}">🎯 最高勝率</button>
          <button type="button" onclick="setScreenerHorizonPresetTab('return')" class="px-2 py-0.5 cursor-pointer font-semibold border-l border-slate-700 ${activeTab === 'return' ? 'bg-rose-500/25 text-rose-200' : 'bg-slate-800/80 text-slate-400 hover:text-white'}">🚀 最高報酬</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-[10.5px] bg-slate-950/60 border border-slate-700/70 rounded-md px-2 py-1.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-slate-400 font-semibold">回測期：</span>
          <div class="inline-flex rounded border border-slate-600 overflow-hidden">
            <button type="button" onclick="setScreenerHorizonPeriod('1y')" class="${pBtnCls('1y')}">1年</button>
            <button type="button" onclick="setScreenerHorizonPeriod('2y')" class="${pBtnCls('2y')} border-l border-slate-600">2年</button>
            <button type="button" onclick="setScreenerHorizonPeriod('3y')" class="${pBtnCls('3y')} border-l border-slate-600">3年</button>
          </div>
          <span class="text-slate-500 ml-1">自訂起訖：</span>
          <input type="date" value="${startIso}" onchange="setScreenerHorizonDate('start', this.value)" class="bg-terminal-panel border border-slate-600 rounded px-1.5 py-0.5 text-[10.5px] font-mono text-white cursor-pointer" style="color-scheme:dark;">
          <span class="text-slate-400">～</span>
          <input type="date" value="${endIso}" onchange="setScreenerHorizonDate('end', this.value)" class="bg-terminal-panel border border-slate-600 rounded px-1.5 py-0.5 text-[10.5px] font-mono text-white cursor-pointer" style="color-scheme:dark;">
        </div>
        <button type="button" onclick="runScreenerHorizonBacktest(true)" ${_screenerHorizonLoading ? 'disabled' : ''} class="px-2.5 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 disabled:opacity-50 border border-amber-400/70 text-amber-200 font-bold cursor-pointer whitespace-nowrap">
          ${_screenerHorizonLoading ? '⏳ 實證回測計算中…' : '▶ 重新回測'}
        </button>
      </div>
      ${_screenerHorizonError ? `<div class="text-[10.5px] text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded px-2 py-1">${_screenerHorizonError}</div>` : ''}
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 ${_screenerHorizonLoading ? 'opacity-60 pointer-events-none' : ''}">${horizonCardsHtml}</div>
      <div class="pt-2 mt-1 border-t border-amber-500/25 space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-rose-300">
          <div class="inline-flex items-center gap-1.5 flex-wrap">
            <span>🔥</span>
            <select onchange="setScreenerRallyHorizonDays(this.value)" title="選擇飆股實戰型態的持有驗證天數（即時切換勝率與均報）" class="bg-slate-900 border border-rose-400/60 rounded px-1.5 py-0.5 text-[11px] font-mono font-bold text-amber-200 cursor-pointer focus:outline-none focus:border-amber-400">
              ${['1', '3', '5', '10', '20', '60', '120'].map(d => `<option value="${d}" ${_screenerRallyHorizonDays === d ? 'selected' : ''}>${SCREENER_RALLY_HORIZON_LABELS[d]}</option>`).join('')}
            </select>
            <span>飆股實戰型態 · 主/副圖共通條件一鍵套用</span>
          </div>
          <span class="text-[9.5px] font-normal text-slate-400">依「${hBundle.periodLabel || '1年期'}」實證計算 ${SCREENER_RALLY_HORIZON_LABELS[_screenerRallyHorizonDays] || '5日'} 勝率／均報</span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 ${_screenerHorizonLoading ? 'opacity-60 pointer-events-none' : ''}">
          ${SCREENER_RALLY_PATTERN_PRESETS.map(rp => {
            const rpSig = [...rp.conds].sort().join(',');
            const curLogic = sc.matchLogic === 'OR' ? 'OR' : 'AND';
            const isActiveRp = curSig === rpSig && curLogic === rp.logic;
            const st = getRallyPresetStat(hBundle, rp.id);
            const hLbl = SCREENER_RALLY_HORIZON_LABELS[_screenerRallyHorizonDays] || '5日';
            const retNeg = String(st.ret || '').startsWith('-');
            return `
              <button type="button" onclick="applyScreenerRallyPreset('${rp.id}')" title="${rp.desc}（${hBundle.periodLabel || ''} ${hLbl}實測 勝率 ${st.wr} · 均報 ${st.ret} · N=${st.n}）" class="text-left px-2 py-1.5 rounded-lg border transition-colors cursor-pointer ${isActiveRp ? 'bg-rose-500/20 border-rose-400 text-white shadow-sm' : 'bg-terminal-panel/85 border-slate-700/80 hover:border-rose-400/60 text-slate-200'}">
                <div class="flex items-center justify-between gap-1">
                  <span class="font-bold text-[11px] ${isActiveRp ? 'text-rose-200' : 'text-white'} truncate">${rp.name}</span>
                  <span class="font-mono text-[10px] ${activeTab === 'winrate' ? 'text-emerald-300 font-bold' : (retNeg ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold')} shrink-0">${activeTab === 'winrate' ? `勝 ${st.wr}` : `報 ${st.ret}`}</span>
                </div>
                <div class="flex items-center justify-between gap-1 font-mono text-[9.5px] mt-0.5">
                  <span class="${activeTab === 'winrate' ? (retNeg ? 'text-emerald-300/90' : 'text-rose-300/90') : 'text-emerald-300/90'}">${activeTab === 'winrate' ? `均報 ${st.ret}` : `勝率 ${st.wr}`}</span>
                  <span class="text-slate-400">N=${st.n}</span>
                </div>
                <div class="font-mono text-[9px] font-semibold ${rp.tagCls} mt-0.5">${rp.tag}</div>
                <div class="text-[9.5px] text-sky-300/90 truncate mt-0.5">${rp.desc}</div>
              </button>`;
          }).join('')}
        </div>
      </div>
    </div>`;

  grid.innerHTML = `
    ${horizonPresetBoxHtml}
    <div class="lg:col-span-2 text-xs font-bold text-amber-300 flex items-center gap-1.5 pt-1">
      <span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
      <span>主圖「旗艦指標」模組條件（同步目前參數）</span>
    </div>
    ${flagshipHtml}
    <div class="lg:col-span-2 text-xs font-bold text-sky-300 flex items-center gap-1.5 pt-2">
      <span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
      <span>「均線 / 副圖」模組條件（同步目前均線與 3 副圖參數）</span>
    </div>
    ${subHtml}
  `;
}

let _screenerReqSeq = 0;

async function runSmartScreener(forceRun = true) {
  const listEl = document.getElementById('smartScreenerList');
  const repEl = document.getElementById('investReportContainer');
  const statusEl = document.getElementById('screenerStatusBar');
  const btnEl = document.getElementById('runScreenerBtn');
  const repBtnEl = document.getElementById('refreshInvestReportBtn');
  if (!listEl && !repEl) return;
  const reqSeq = ++_screenerReqSeq;
  const sc = state.smartScreener;
  const isReport = sc.mode === 'invest_report';
  syncScreenerControlsUI();

  if ((sc.pool === 'xq_current' || sc.pool === 'all_tw' || isReport) && (!state.xqGroups || !state.xqGroups.length)) {
    await loadXqGroups(false).catch(() => {});
  }

  let symbols = [];
  if (isReport || sc.pool === 'all_tw') {
    const grp = state.xqGroups?.[state.selectedXqGroupIdx] || state.xqGroups?.[0];
    const xqSyms = (grp?.items || []).filter(r => r.kind !== 'header' && r.code).map(r => ({ code: r.code, name: r.name, market: r.market || 'tse' }));
    const wlSyms = (state.watchlist || []).map(s => ({ code: s.code, name: s.name, market: s.market || 'tse' }));
    const curObj = (state.queryHistory || []).find(s => s.code === state.currentStockId)
      || (state.watchlist || []).find(s => s.code === state.currentStockId)
      || (state.stocksIndexList || []).find(s => s.code === state.currentStockId)
      || state.liveQuotesMap[state.currentStockId];
    const curSym = state.currentStockId
      ? [{ code: state.currentStockId, name: (curObj?.name && curObj.name !== state.currentStockId) ? curObj.name : '', market: curObj?.market || state.currentStockMarket || 'tse' }]
      : [];
    const histSyms = (state.queryHistory || []).slice(0, 15).map(s => ({ code: s.code, name: s.name, market: s.market || 'tse' }));
    const seenSym = new Set();
    symbols = [...curSym, ...wlSyms, ...histSyms, ...xqSyms].filter(s => {
      if (!s || !s.code || seenSym.has(s.code)) return false;
      seenSym.add(s.code);
      return true;
    });
  } else if (sc.pool === 'xq_current') {
    const grp = state.xqGroups?.[state.selectedXqGroupIdx] || state.xqGroups?.[0];
    symbols = (grp?.items || []).filter(r => r.kind !== 'header' && r.code).map(r => ({ code: r.code, name: r.name, market: r.market || 'tse' }));
    if (!symbols.length && state.stocksIndexList?.length) {
      symbols = state.stocksIndexList.map(s => ({ code: s.code, name: s.name, market: s.market || 'tse' }));
    }
  } else if (sc.pool === 'watchlist') {
    symbols = (state.watchlist || []).map(s => ({ code: s.code, name: s.name, market: s.market || 'tse' }));
  }

  if (!isReport && (sc.pool === 'watchlist' || sc.pool === 'xq_current') && !symbols.length) {
    state.screenerLastResult = { ok: true, scannedCount: 0, matchedCount: 0, elapsedMs: 0, activeModulesSummary: [], items: [] };
    if (statusEl) statusEl.innerHTML = `<span class="text-amber-300">${sc.pool === 'watchlist' ? '我的關注清單尚無個股' : '目前尚無 XQ 報價組合清單'}</span>`;
    if (listEl) listEl.innerHTML = '<div class="text-center text-terminal-muted py-6 text-[11px]">請先選擇「台股熱門60」、「本機已快取」或「國際22檔」，或先加入標的後再掃描</div>';
    return;
  }

  if (!isReport && sc.mode === 'custom' && !(sc.conditions || []).length) {
    if (statusEl) statusEl.innerHTML = '<span class="text-sky-300">尚未勾選自訂條件，請按上方「條件(0)」勾選或切換「AI 買進 / AI 賣出」</span>';
  }

  state.screenerScanning = true;
  const btDateVal = String(sc.backtestDate || '').trim();
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = btDateVal ? '回測中' : '掃描中'; }
  if (repBtnEl) { repBtnEl.disabled = true; repBtnEl.textContent = '分析中...'; }
  const reqTf = isReport ? 'follow' : (sc.timeframe || '1D');
  const effTf = reqTf === 'follow' ? (state.klineTimeframe || '1D') : reqTf;
  const effTfLbl = SCREENER_TF_LABELS[effTf] || effTf;

  const repTopN = (typeof getInvestReportPdfCfg === 'function' ? getInvestReportPdfCfg().topN : 30) || 30;
  if (isReport) {
    if (statusEl) statusEl.innerHTML = `<span class="text-indigo-300">正在以隨主圖 <b class="text-white">${effTfLbl}</b> 真實數據分析大盤旗艦/最佳均線/價量/各副圖指標，並 AI 篩選多空各 ${repTopN} 檔...</span>`;
    if (repEl && (!state.investReportLastResult || forceRun)) {
      repEl.innerHTML = `
        <div class="bg-terminal-bg/80 border border-indigo-500/35 rounded-lg p-6 text-center space-y-2">
          <div class="text-indigo-300 font-semibold text-xs">正在生成「投資報告」（隨主圖 ${effTfLbl}）</div>
          <div class="text-[11px] text-terminal-muted">即時演算加權指數（旗艦指標 / 自動最佳均線 / 價量關係 / 六大副圖）並掃描台股篩選多方 ${repTopN} 檔與空方 ${repTopN} 檔...</div>
        </div>`;
    }
  } else if (listEl && (!state.screenerLastResult || forceRun)) {
    const loadMsg = btDateVal
      ? `正在回測 <b class="text-violet-300">${btDateVal}</b>（${effTfLbl}）歷史條件並以真實後續行情驗證多空及勝率...`
      : `正在以真實 ${effTfLbl} 與主圖旗艦/副圖公式即時分析中...`;
    listEl.innerHTML = `<div class="text-center text-sky-300 py-6 text-[11px]">${loadMsg}</div>`;
  }

  try {
    const payload = {
      mode: sc.mode || 'ai_buy',
      realtimeDir: sc.realtimeDir || 'buy',
      timeframe: reqTf,
      mainTimeframe: state.klineTimeframe || '1D',
      pool: sc.pool || 'all_tw',
      scanLimit: [180, 300, 500].includes(Number(sc.scanLimit)) ? Number(sc.scanLimit) : 180,
      excludeEtf: Boolean(sc.excludeEtf),
      backtestDate: btDateVal,
      backtestEndDate: isReport ? '' : String(sc.backtestEndDate || '').trim(),
      topN: repTopN,
      saveHistory: !isReport && Boolean(btDateVal),
      force: Boolean(forceRun),
      conditions: sc.conditions || [],
      matchLogic: sc.matchLogic || 'AND',
      mtfProtectEnabled: Boolean(sc.mtfProtectEnabled),
      mtfProtectTf: sc.mtfProtectTf || 'auto',
      aiOnlyActiveModules: sc.aiOnlyActiveModules !== false,
      applyCustomWithAi: Boolean(sc.applyCustomWithAi),
      aiSensitivity: sc.aiSensitivity || 'normal',
      flagshipCfg: state.flagshipCfg,
      maConfigs: state.maConfigs,
      subSlots: state.subSlots,
      tradeSignalBadgeCfg: (typeof getTradeSignalBadgeCfg === 'function' ? getTradeSignalBadgeCfg() : state.tradeSignalBadgeCfg),
      tradeScoreCfg: state.tradeScoreCfg,
      symbols,
    };
    const resp = await fetch(`${state.bridgeUrl}/api/smart_screener`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    if (reqSeq !== _screenerReqSeq) return;
    if (resp.ok && data && data.ok) {
      if (isReport) {
        state.investReportLastResult = data;
        renderInvestReportUI();
      } else {
        state.screenerLastResult = data;
        if (!data.backtestDate && Array.isArray(data.items) && data.items.length) {
          recordScreenerTradeAdviceLogs(data.items, data.timeframeLabel || effTfLbl, data.updatedAt || '');
        }
        renderSmartScreenerList();
        if (!data.backtestDate && typeof fastRefreshActiveRightPanelQuotes === 'function') {
          fastRefreshActiveRightPanelQuotes(true);
        }
        if (!data.backtestDate && typeof fastRefreshScreenerBuyDots === 'function') {
          const srcP = getEffectiveScreenerDotSourcePane();
          if (srcP.timeframe && srcP.timeframe !== data.timeframe) {
            fastRefreshScreenerBuyDots(true);
          }
        }
        if (data.backtestDate) {
          loadBacktestHistoryFromBridge();
        }
      }
    } else {
      const errHtml = `<div class="text-center text-rose-400 py-5 text-[11px]">${isReport ? '報告生成失敗' : '篩選失敗'}：${data?.error || resp.status}</div>`;
      if (isReport && repEl) repEl.innerHTML = errHtml;
      else if (listEl) listEl.innerHTML = errHtml;
    }
  } catch (_err) {
    if (reqSeq !== _screenerReqSeq) return;
    const errHtml = '<div class="text-center text-rose-400 py-5 text-[11px]">無法連線至本機 Bridge (/api/smart_screener)，請確認本機橋接已啟動</div>';
    if (isReport && repEl) repEl.innerHTML = errHtml;
    else if (listEl) listEl.innerHTML = errHtml;
  } finally {
    if (reqSeq === _screenerReqSeq) {
      state.screenerScanning = false;
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = (state.smartScreener?.backtestDate ? '回測' : '掃描'); }
      if (repBtnEl) { repBtnEl.disabled = false; repBtnEl.textContent = '重整報告'; }
    }
  }
}

function scrollInvestReportSection(which) {
  const box = document.getElementById('investReportContainer');
  if (!box) return;
  if (which === 'top') {
    box.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const targetId = which === 'bull' ? 'investReportBullSec' : 'investReportBearSec';
  const el = document.getElementById(targetId);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function updateInvestReportActiveStock(activeCode) {
  const box = document.getElementById('investReportContainer');
  if (!box) return;
  box.querySelectorAll('[data-report-stock-code]').forEach(row => {
    const isCur = row.dataset.reportStockCode === activeCode;
    row.classList.toggle('bg-terminal-accent/25', isCur);
    row.classList.toggle('border-l-2', isCur);
    row.classList.toggle('border-terminal-accent', isCur);
    const arrow = row.querySelector('[data-report-cur-arrow]');
    if (arrow) arrow.classList.toggle('hidden', !isCur);
  });
}

function renderInvestReportUI() {
  const box = document.getElementById('investReportContainer');
  const statusEl = document.getElementById('screenerStatusBar');
  if (!box) return;
  const res = state.investReportLastResult;
  if (!res || !res.marketReport) {
    box.innerHTML = '<div class="text-center text-terminal-muted py-6 text-[11px]">點擊「重整報告」開始即時分析大盤與多空各 30 檔</div>';
    return;
  }

  const escH = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const mr = res.marketReport;
  const pv = mr.priceVolume || {};
  const sum = mr.summary || {};
  const br = res.marketBreadth || {};
  const repTopN = Number(res.topN || (typeof getInvestReportPdfCfg === 'function' ? getInvestReportPdfCfg().topN : 30) || 30);
  const bullList = (res.bullTop30 || []).slice(0, repTopN);
  const bearList = (res.bearTop30 || []).slice(0, repTopN);
  const rtBullList = (res.realtimeBullTop30 || []).slice(0, repTopN);
  const rtBearList = (res.realtimeBearTop30 || []).slice(0, repTopN);
  const customConds = Array.isArray(res.customConditions) ? res.customConditions : [];
  const customCondLabels = Array.isArray(res.customConditionLabels) ? res.customConditionLabels : [];
  const customLogic = res.customMatchLogic || 'AND';
  const customBullList = (res.customBullTop30 || []).slice(0, repTopN);
  const customBearList = (res.customBearTop30 || []).slice(0, repTopN);
  const tfLbl = res.timeframeLabel || SCREENER_TF_LABELS[res.timeframe || state.klineTimeframe || '1D'] || '日K';

  if (statusEl) {
    const univCnt = Number(res.universeCount || 0);
    const btBadgeRep = res.backtestDate ? `<span class="px-1 py-0 rounded bg-violet-500/25 text-violet-200 border border-violet-400/50 font-mono font-semibold">回測基準:${escH(res.backtestDate)}</span>` : '';
    const exBadge = res.excludeEtf ? '<span class="px-1 py-0 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 font-semibold">排除ETF</span>' : '';
    const scopeTxt = univCnt > 0 ? `全市場 ${univCnt.toLocaleString()} 檔(深掃 ${res.scannedCount || 0})` : `掃描 ${res.scannedCount || 0} 檔`;
    statusEl.innerHTML = `
      ${btBadgeRep}
      <span class="px-1 py-0 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-400/40 font-mono font-semibold">隨主圖:${escH(tfLbl)}</span>
      ${exBadge}
      <span class="text-slate-300 font-mono">大盤基準 <b class="text-white">${escH(mr.lastDate || '-')}</b> · ${scopeTxt} · 多<b class="text-rose-300">${bullList.length}</b> / 空<b class="text-emerald-300">${bearList.length}</b></span>
      <span class="text-terminal-muted font-mono">(${res.elapsedMs || 0}ms · ${escH(res.updatedAt || '')})</span>
    `;
  }

  const toneBadge = (tone, txt) => {
    const cls = tone === 'bull'
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
      : (tone === 'bear' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-slate-800/90 text-slate-300 border-slate-600/70');
    return `<span class="inline-block px-1.5 py-0.2 rounded border text-[10px] font-semibold leading-snug ${cls}">${escH(txt)}</span>`;
  };

  const chg = Number(mr.change || 0);
  const chgPct = Number(mr.changePct || 0);
  const idxChgCls = chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-200');
  const idxArrow = chg > 0 ? '▲' : (chg < 0 ? '▼' : '');
  const score = Number(sum.aiScore || 0);
  const scoreStr = score > 0 ? `+${score}` : `${score}`;
  const stanceCls = sum.stanceTone === 'bull'
    ? 'bg-rose-500/20 text-rose-200 border-rose-500/50'
    : (sum.stanceTone === 'bear' ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50' : 'bg-amber-500/15 text-amber-200 border-amber-500/40');

  const peersHtml = (mr.peers || []).map(p => {
    const pc = Number(p.change || 0);
    const pp = Number(p.changePct || 0);
    const pCls = pc > 0 ? 'text-terminal-up' : (pc < 0 ? 'text-terminal-down' : 'text-slate-300');
    const pArrow = pc > 0 ? '▲' : (pc < 0 ? '▼' : '');
    const chgPtTxt = `${pArrow}${pc > 0 ? '+' : ''}${fmtNum(pc, 2)}`;
    const safeNm = (p.name || p.code).replace(/'/g, "\\'");
    const isFutPeer = p.market === 'fut';
    const isNightPeer = Boolean(p.isNight);
    const pillCls = isNightPeer
      ? 'bg-violet-950/60 border-violet-400/55 hover:border-violet-300'
      : (isFutPeer
        ? 'bg-amber-950/55 border-amber-400/55 hover:border-amber-300'
        : 'bg-sky-950/60 border-sky-400/55 hover:border-sky-300');
    const nameCls = isNightPeer
      ? 'text-violet-300 font-bold'
      : (isFutPeer ? 'text-amber-300 font-bold' : 'text-sky-300 font-bold');
    const amtCls = isNightPeer
      ? 'text-violet-200 border-l border-violet-500/40'
      : (isFutPeer
        ? 'text-amber-200 border-l border-amber-500/40'
        : 'text-sky-200 border-l border-sky-500/40');
    const amtTxt = p.amountBillion != null
      ? (isFutPeer && p.volume ? `${fmtNum(p.amountBillion, 2)}億(${fmtNum(p.volume, 0)}口)` : `${fmtNum(p.amountBillion, 2)}億`)
      : (isFutPeer && p.volume ? `${fmtNum(p.volume, 0)}口` : '');
    const amtTip = isFutPeer
      ? `台指期名目成交金額 ${p.amountBillion != null ? fmtNum(p.amountBillion, 2) + ' 億元' : '-'}（成交量 ${p.volume != null ? fmtNum(p.volume, 0) + ' 口' : '-'}）`
      : `櫃買成交金額 ${p.amountBillion != null ? fmtNum(p.amountBillion, 2) + ' 億元' : '-'}${p.xqAmountBillion != null ? `｜XQ 盤中即時 ${fmtNum(p.xqAmountBillion, 2)} 億元` : ''}`;
    return `
      <button type="button" title="${escH(amtTip)}" onclick="onQuoteRowSelect('${p.code}', '${p.market || 'idx'}', '${safeNm}', false)" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition-colors tabular-nums ${pillCls}">
        <span class="${nameCls}">${p.name}</span>
        <span class="font-mono font-bold text-white">${fmtNum(p.price, 2)}</span>
        <span class="font-mono text-[10px] font-semibold ${pCls}">${chgPtTxt} (${pp >= 0 ? '+' : ''}${pp.toFixed(2)}%)</span>
        ${amtTxt ? `<span class="font-mono text-[9.5px] pl-1 ${amtCls}">${amtTxt}</span>` : ''}
      </button>`;
  }).join('');

  const brTotal = Math.max(1, Number(br.scanned || 0));
  const brBullPct = Math.round(((br.bullishCount || 0) / brTotal) * 100);
  const brBearPct = Math.round(((br.bearishCount || 0) / brTotal) * 100);
  const brNeuPct = Math.max(0, 100 - brBullPct - brBearPct);

  const fsItems = mr.flagshipItems || [];
  const bestMaItem = fsItems.find(x => x.key === 'bestma');
  const otherFsItems = fsItems.filter(x => x.key !== 'bestma');
  const subItems = mr.subchartItems || [];

  const renderStockRows = (list, side) => {
    if (!list.length) {
      return '<div class="text-center text-terminal-muted py-4 text-[11px]">暫無符合資料</div>';
    }
    const isBullSide = side === 'bull';
    return list.map((r, idx) => {
      const isCurrent = state.currentStockId === r.code;
      const safeName = (r.name || r.code).replace(/'/g, "\\'");
      const liveQ = !res.backtestDate ? state.liveQuotesMap[r.code] : null;
      const hasFreshLiveQ = Boolean(liveQ && liveQ.price != null && (liveQ.source === 'xq_dde' || liveQ.source === 'twse_mis'));
      const dispPrice = hasFreshLiveQ ? liveQ.price : r.price;
      const dispPrev = (hasFreshLiveQ && liveQ.prevClose > 0) ? liveQ.prevClose : (r.prevClose > 0 ? r.prevClose : 0);
      const dec = getPriceDecimals(r.code, dispPrice);
      const pct = (dispPrice != null && dispPrev > 0) ? ((dispPrice - dispPrev) / dispPrev) * 100 : Number(r.changePct || 0);
      const limSt = getTwLimitState(dispPrice, dispPrev, r.code, r.market || 'tse');
      const pCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : (pct > 0 ? 'text-terminal-up' : (pct < 0 ? 'text-terminal-down' : 'text-slate-300')));
      const limDot = limSt === 'up' ? '<span class="limit-lamp-dot-up" title="漲停"></span>' : (limSt === 'down' ? '<span class="limit-lamp-dot-down" title="跌停"></span>' : '');
      const buyLampDot = `<span data-screener-dot-slot="${r.code}" class="contents">${buildScreenerBestBuyDotHtml(r)}</span>`;
      const aiCls = r.aiScore > 0
        ? (r.aiAction === 'strong_buy' ? 'bg-red-500/25 text-red-200 border-red-500/50' : 'bg-red-500/15 text-red-300 border-red-500/35')
        : (r.aiScore < 0
          ? (r.aiAction === 'strong_sell' ? 'bg-emerald-500/25 text-emerald-200 border-emerald-500/50' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35')
          : 'bg-slate-800 text-slate-300 border-slate-700');
      const sStr = r.aiScore > 0 ? `+${r.aiScore}` : `${r.aiScore}`;
      const tags = (isBullSide ? (r.bullTags?.length ? r.bullTags : r.bearTags) : (r.bearTags?.length ? r.bearTags : r.bullTags)) || [];
      const tagsHtml = tags.slice(0, 3).map(t => `<span class="px-1 py-0 rounded bg-slate-800/90 text-slate-300 text-[9px] truncate max-w-[92px]">${t}</span>`).join('');
      const advObj = r.tradeAdvice || null;
      const advChip = (advObj && advObj.label && advObj.key !== 'watch' && advObj.key !== 'flat')
        ? `<span class="px-1 py-0 rounded border font-semibold text-[9px] ${['buy', 'rebound'].includes(advObj.key) ? 'bg-rose-500/20 text-rose-200 border-rose-400/50' : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'}">${escH(advObj.label)}</span>`
        : '';
      const condChips = Array.isArray(r.matchedConditions) && r.matchedConditions.length
        ? r.matchedConditions.slice(0, 2).map(mc => `<span class="px-1 py-0 rounded bg-sky-500/20 text-sky-200 border border-sky-400/40 text-[9px] truncate max-w-[110px]">✓${escH(mc)}</span>`).join('')
        : '';
      const bmaChip = r.bestMaPeriod ? `<span class="px-1 py-0 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono text-[9px]">MA${r.bestMaPeriod}</span>` : '';
      const rowClickExpr = res.backtestDate
        ? `selectBacktestStockAtDate('${r.code}', '${r.market || 'tse'}', '${safeName}', false, '${String(res.backtestDate).replace(/'/g, "\\'")}')`
        : `onQuoteRowSelect('${r.code}', '${r.market || 'tse'}', '${safeName}', false)`;
      return `
        <div data-report-stock-code="${r.code}" onclick="${rowClickExpr}" oncontextmenu="openStockContextMenu(event, '${r.code}', '${r.market || 'tse'}', '${safeName}');" title="${r.aiSummary || ''}（點擊直接切換左側主圖K線與副圖）" class="py-1.5 px-1.5 rounded cursor-pointer transition-colors ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/75'}">
          <div class="flex items-center justify-between gap-1 tabular-nums">
            <div class="flex items-center gap-1 truncate min-w-0">
              <span class="font-mono text-[9px] w-4 text-right shrink-0 ${isBullSide ? 'text-rose-400/90' : 'text-emerald-400/90'}">${idx + 1}.</span>
              <span data-report-cur-arrow class="font-mono text-[10px] text-amber-300 font-bold ${isCurrent ? '' : 'hidden'}">&gt;</span>
              ${limDot}${buyLampDot}
              <span class="font-mono font-bold text-white shrink-0">${r.code}</span>
              <span class="text-slate-200 truncate">${r.name}</span>
              <span class="px-1 py-0 rounded border font-mono text-[9px] font-semibold shrink-0 ${aiCls}">${r.aiLabel} ${sStr}</span>
            </div>
            <div class="flex items-center gap-1.5 font-mono text-[11px] shrink-0">
              <span class="${pCls} font-semibold min-w-[3.2rem] text-right">${dispPrice != null ? fmtNum(dispPrice, dec) : '-'}</span>
              <span class="${limSt ? pCls : (pct > 0 ? 'text-terminal-up' : (pct < 0 ? 'text-terminal-down' : 'text-slate-300'))} min-w-[3.3rem] text-right">${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</span>
            </div>
          </div>
          ${(advChip || condChips || tagsHtml || bmaChip) ? `<div class="mt-0.5 pl-5 flex flex-wrap items-center gap-1">${advChip}${condChips}${bmaChip}${tagsHtml}</div>` : ''}
        </div>`;
    }).join('');
  };

  box.innerHTML = `
    <!-- 1. 大盤總評卡 -->
    <div class="bg-terminal-bg/90 border border-indigo-500/35 rounded-lg p-2.5 space-y-2">
      <div class="flex flex-wrap items-start justify-between gap-1.5">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" onclick="onQuoteRowSelect('TAIEX', 'idx', '加權指數(上市)', false)" title="點擊切換左側主圖為加權指數" class="font-extrabold text-base ${idxChgCls} hover:opacity-85 transition-colors cursor-pointer">加權指數 TAIEX</button>
            <span class="px-1.5 py-0.2 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-mono text-[10px] font-semibold">${tfLbl}</span>
          </div>
          <div class="flex flex-wrap items-baseline gap-2 mt-0.5 tabular-nums font-mono">
            <span class="text-lg font-extrabold ${idxChgCls}">${mr.price != null ? fmtNum(mr.price, 2) : '-'}</span>
            <span class="text-xs font-bold ${idxChgCls}">${idxArrow}${chg >= 0 ? '+' : ''}${fmtNum(chg, 2)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</span>
          </div>
          <div class="mt-0.5 font-mono tabular-nums leading-tight">
            <div class="text-[10.5px] text-slate-200 font-semibold">成交金額：${mr.amountBillion ? `${fmtNum(mr.amountBillion, 2)} 億元 <span class="text-[9.5px] text-slate-400 font-normal">(盤後收盤)</span>` : '-'}</div>
            ${mr.xqAmountBillion ? `<div class="text-[9.5px] text-slate-400">XQ 成交金額：${fmtNum(mr.xqAmountBillion, 2)} 億元 (盤中即時)</div>` : ''}
          </div>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <span class="px-2 py-0.5 rounded-md border font-bold text-[11px] ${stanceCls}">${sum.stanceLabel || '盤勢分析'} · AI ${scoreStr}</span>
          <span class="text-[10px] font-mono text-slate-400">多 <b class="text-rose-300">${sum.bullCount || 0}</b> · 空 <b class="text-emerald-300">${sum.bearCount || 0}</b> · 中 <b class="text-slate-300">${sum.neutralCount || 0}</b></span>
        </div>
      </div>

      ${peersHtml ? `<div class="flex flex-wrap items-center gap-1.5 text-[10px]">${peersHtml}</div>` : ''}

      <!-- 市場多空廣度條 -->
      <div class="space-y-1">
        <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] font-mono text-slate-400">
          <span class="whitespace-nowrap">活躍台股廣度 (${br.scanned || 0}檔)：多 <b class="text-rose-300">${br.bullishCount || 0}</b> · 中 ${br.neutralCount || 0} · 空 <b class="text-emerald-300">${br.bearishCount || 0}</b></span>
          <span class="whitespace-nowrap">漲 <b class="text-rose-300">${br.upCount || 0}</b> / 跌 <b class="text-emerald-300">${br.downCount || 0}</b></span>
        </div>
        <div class="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-800">
          <div style="width:${brBullPct}%" class="bg-rose-500/85"></div>
          <div style="width:${brNeuPct}%" class="bg-slate-500/60"></div>
          <div style="width:${brBearPct}%" class="bg-emerald-500/85"></div>
        </div>
      </div>

      <!-- AI 研判要點 -->
      <div class="bg-slate-900/75 border border-terminal-border/80 rounded-md p-2 space-y-1 text-[11px] leading-relaxed text-slate-200">
        ${(sum.bullets || []).map(b => `<div class="flex items-start gap-1.5"><span class="text-indigo-400 shrink-0">▪</span><span>${escH(b)}</span></div>`).join('')}
        ${sum.strategyNote ? `<div class="mt-1 pt-1 border-t border-terminal-border/70 text-[10.5px] text-amber-200/95"><b class="text-amber-300">操作參考：</b>${escH(sum.strategyNote)}</div>` : ''}
      </div>
    </div>

    <!-- 2. 價量關係與均線結構 -->
    <div class="bg-terminal-bg/85 border border-terminal-border rounded-lg p-2 space-y-1.5">
      <div class="flex flex-wrap items-center justify-between gap-1 border-b border-terminal-border/70 pb-1">
        <span class="font-bold text-[11px] text-sky-300 whitespace-nowrap">價量關係與均線結構</span>
        <span class="font-mono text-[10px] text-slate-400 tabular-nums whitespace-nowrap">開 ${fmtNum(mr.open, 1)} · 高 ${fmtNum(mr.high, 1)} · 低 ${fmtNum(mr.low, 1)}</span>
      </div>
      <div class="grid grid-cols-2 gap-1.5 text-[10.5px]">
        <div class="bg-slate-900/75 border border-terminal-border/70 rounded p-1.5">
          <div class="text-[9.5px] text-slate-400 mb-0.5">當根 K 棒型態</div>
          <div>${toneBadge(pv.candleTone, pv.candlePattern || '-')}</div>
        </div>
        <div class="bg-slate-900/75 border border-terminal-border/70 rounded p-1.5">
          <div class="text-[9.5px] text-slate-400 mb-0.5">價量配合研判</div>
          <div>${toneBadge(pv.priceVolTone, pv.priceVolVerdict || '-')}</div>
        </div>
        <div class="bg-slate-900/75 border border-terminal-border/70 rounded p-1.5">
          <div class="text-[9.5px] text-slate-400 mb-0.5">成交量能</div>
          <div class="text-slate-200 font-medium">${escH(pv.volState || '-')}</div>
        </div>
        <div class="bg-slate-900/75 border border-terminal-border/70 rounded p-1.5">
          <div class="text-[9.5px] text-slate-400 mb-0.5">均線排列 · 20MA乖離</div>
          <div class="text-slate-200 font-medium">${escH(pv.maAlignment || '-')} <span class="font-mono ${(pv.bias20Pct || 0) >= 0 ? 'text-rose-300' : 'text-emerald-300'}">(${(pv.bias20Pct || 0) >= 0 ? '+' : ''}${Number(pv.bias20Pct || 0).toFixed(2)}%)</span></div>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-1 px-1.5 py-1 rounded bg-slate-900/60 font-mono text-[10px] text-slate-300 tabular-nums">
        <span>MA5: <b class="text-white">${pv.ma5 != null ? fmtNum(pv.ma5, 1) : '-'}</b></span>
        <span>MA10: <b class="text-white">${pv.ma10 != null ? fmtNum(pv.ma10, 1) : '-'}</b></span>
        <span>MA20: <b class="text-white">${pv.ma20 != null ? fmtNum(pv.ma20, 1) : '-'}</b></span>
        <span>MA60: <b class="text-white">${pv.ma60 != null ? fmtNum(pv.ma60, 1) : '-'}</b></span>
      </div>
    </div>

    <!-- 3. 主圖旗艦指標 & 自動最佳均線 (V44) -->
    <div class="bg-terminal-bg/85 border border-amber-500/30 rounded-lg p-2 space-y-1.5">
      <div class="flex items-center justify-between border-b border-terminal-border/70 pb-1">
        <span class="font-bold text-[11px] text-amber-300">旗艦指標 & 自動 最佳均線 (V44)</span>
        <span class="text-[10px] text-slate-400 font-mono">${escH(tfLbl)} 即時計算</span>
      </div>
      ${bestMaItem ? `
        <div class="bg-amber-500/10 border border-amber-400/45 rounded-md p-2 flex flex-col gap-0.5">
          <div class="flex items-center justify-between gap-1.5">
            <span class="font-bold text-[11px] text-amber-200">★ ${escH(bestMaItem.name)}</span>
            ${toneBadge(bestMaItem.tone, bestMaItem.status)}
          </div>
          <div class="text-[10px] font-mono text-amber-100/90 tabular-nums">${escH(bestMaItem.detail)}</div>
        </div>
      ` : ''}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        ${otherFsItems.map(it => `
          <div class="bg-slate-900/75 border border-terminal-border/70 rounded p-1.5 flex flex-col gap-0.5">
            <div class="flex items-center justify-between gap-1">
              <span class="font-semibold text-[10.5px] text-slate-200 truncate">${escH(it.name)}</span>
              ${toneBadge(it.tone, it.status)}
            </div>
            <div class="text-[9.5px] font-mono text-slate-400 tabular-nums leading-snug">${escH(it.detail)}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- 4. 各副圖指標多空狀態分析 -->
    <div class="bg-terminal-bg/85 border border-sky-500/30 rounded-lg p-2 space-y-1.5">
      <div class="flex items-center justify-between border-b border-terminal-border/70 pb-1">
        <span class="font-bold text-[11px] text-sky-300">各副圖指標多空狀態分析</span>
        <span class="text-[9.5px] text-slate-400">● 標記為目前主圖已顯示副圖</span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        ${subItems.map(it => `
          <div class="bg-slate-900/75 border ${it.enabledInChart ? 'border-sky-500/45' : 'border-terminal-border/70'} rounded p-1.5 flex flex-col gap-0.5">
            <div class="flex items-center justify-between gap-1">
              <span class="font-semibold text-[10.5px] text-slate-200 truncate">${it.enabledInChart ? '<span class="text-sky-400 mr-0.5">●</span>' : ''}${escH(it.name)}</span>
              ${toneBadge(it.tone, it.status)}
            </div>
            <div class="text-[9.5px] font-mono text-slate-400 tabular-nums leading-snug">${escH(it.detail)}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- 5. AI 篩選：多方精選（最多 ${repTopN} 檔，嚴格剔除重挫/跌停與低於最佳均線股） -->
    <div id="investReportBullSec" class="bg-terminal-bg/90 border border-rose-500/40 rounded-lg overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-rose-500/15 border-b border-rose-500/30">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-rose-400"></span>
          <span class="font-bold text-xs text-rose-200">AI 篩選 · 多方 ${bullList.length} 檔</span>
          <span class="text-[10px] font-mono text-rose-300/90">(上限${repTopN} · 剔除重挫/破最佳MA)</span>
        </div>
        <span class="text-[9.5px] text-slate-300">點擊股號/名稱直接顯示K線與副圖</span>
      </div>
      <div class="divide-y divide-terminal-border/40 px-1 py-1">
        ${renderStockRows(bullList, 'bull')}
      </div>
    </div>

    <!-- 6. AI 篩選：空方精選（最多 ${repTopN} 檔，嚴格剔除急漲/漲停股） -->
    <div id="investReportBearSec" class="bg-terminal-bg/90 border border-emerald-500/40 rounded-lg overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-emerald-500/15 border-b border-emerald-500/30">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
          <span class="font-bold text-xs text-emerald-200">AI 篩選 · 空方 ${bearList.length} 檔</span>
          <span class="text-[10px] font-mono text-emerald-300/90">(上限${repTopN} · 弱勢/破線空方)</span>
        </div>
        <span class="text-[9.5px] text-slate-300">點擊股號/名稱直接顯示K線與副圖</span>
      </div>
      <div class="divide-y divide-terminal-border/40 px-1 py-1">
        ${renderStockRows(bearList, 'bear')}
      </div>
    </div>

    <!-- 7. 即時智慧選股：多空全選各前 ${repTopN} 檔 -->
    <div id="investReportRtBullSec" class="bg-terminal-bg/90 border border-amber-500/45 rounded-lg overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-amber-500/15 border-b border-amber-500/30">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-amber-400"></span>
          <span class="font-bold text-xs text-amber-200">⚡ 即時智慧選股 · 多方前 ${rtBullList.length} 檔</span>
          <span class="text-[10px] font-mono text-amber-300/90">(上限${repTopN} · 即時買進／反彈全選)</span>
        </div>
        <span class="text-[9.5px] text-slate-300">點擊股號/名稱直接顯示K線與副圖</span>
      </div>
      <div class="divide-y divide-terminal-border/40 px-1 py-1">
        ${renderStockRows(rtBullList, 'bull')}
      </div>
    </div>

    <div id="investReportRtBearSec" class="bg-terminal-bg/90 border border-teal-500/45 rounded-lg overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-teal-500/15 border-b border-teal-500/30">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-teal-400"></span>
          <span class="font-bold text-xs text-teal-200">⚡ 即時智慧選股 · 空方前 ${rtBearList.length} 檔</span>
          <span class="text-[10px] font-mono text-teal-300/90">(上限${repTopN} · 即時賣出／出清全選)</span>
        </div>
        <span class="text-[9.5px] text-slate-300">點擊股號/名稱直接顯示K線與副圖</span>
      </div>
      <div class="divide-y divide-terminal-border/40 px-1 py-1">
        ${renderStockRows(rtBearList, 'bear')}
      </div>
    </div>

    ${customConds.length > 0 ? `
    <!-- 8. 條件勾選：多／空各前 30 檔（有勾選條件時才顯示） -->
    <div id="investReportCondBullSec" class="bg-terminal-bg/90 border border-sky-500/45 rounded-lg overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-sky-500/15 border-b border-sky-500/30">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="w-2 h-2 rounded-full bg-sky-400"></span>
          <span class="font-bold text-xs text-sky-200">🎯 條件勾選 · 多方前 ${customBullList.length} 檔</span>
          <span class="text-[10px] font-mono text-sky-300/90">(${escH(customLogic)} · ${escH(customCondLabels.join(' + '))})</span>
        </div>
      </div>
      <div class="divide-y divide-terminal-border/40 px-1 py-1">
        ${renderStockRows(customBullList, 'bull')}
      </div>
    </div>

    <div id="investReportCondBearSec" class="bg-terminal-bg/90 border border-cyan-500/45 rounded-lg overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-cyan-500/15 border-b border-cyan-500/30">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="w-2 h-2 rounded-full bg-cyan-400"></span>
          <span class="font-bold text-xs text-cyan-200">🎯 條件勾選 · 空方前 ${customBearList.length} 檔</span>
          <span class="text-[10px] font-mono text-cyan-300/90">(${escH(customLogic)} · ${escH(customCondLabels.join(' + '))})</span>
        </div>
      </div>
      <div class="divide-y divide-terminal-border/40 px-1 py-1">
        ${renderStockRows(customBearList, 'bear')}
      </div>
    </div>` : ''}
  `;
}

// ============================================================================
// 投資報告 A4 PDF 輸出功能（設定基準日、字型大小與顏色、完整 6 大市場總覽＋智慧選股投資報告）
// ============================================================================
function getDefaultInvestReportPdfCfg() {
  return {
    baseDate: '',             // 空白＝自動依「回測日期」，無回測日期則以最新收盤日為主
    reportTitle: '台股專業盤後投資分析報告',
    topN: 30,                 // 10 | 20 | 30 | 50 檔
    chipTopN: 20,             // 10 ~ 100 名（三大法人／主力買賣超排名）
    sectorTopK: 5,            // 3 | 5 | 10 名（前 5 大族群各列個股數）
    chipWindowDays: 10,       // 10 | 20 | 30 | 60 | 100 交易日（入榜統計區間）
    excludeWarrants: true,    // 排除權證（認購／認售／牛熊證）
    fontFamily: 'sans',       // 'sans' | 'serif' | 'mono'
    titleFontSize: 18,        // 14 ~ 28 px
    sectionFontSize: 12.5,    // 10 ~ 18 px
    bodyFontSize: 10.5,       // 8 ~ 15 px
    tableFontSize: 9.5,       // 7.5 ~ 13 px
    pageBg: '#ffffff',
    textColor: '#1e293b',
    titleColor: '#0f172a',
    accentColor: '#1d4ed8',
    tableHeaderBg: '#e2e8f0',
    tableHeaderText: '#0f172a',
    upColor: '#dc2626',
    downColor: '#059669',
  };
}

function getInvestReportPdfCfg() {
  const def = getDefaultInvestReportPdfCfg();
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('invest_report_pdf_cfg_v1') || 'null');
  } catch (_e) {}
  const s = (saved && typeof saved === 'object') ? saved : {};
  const hex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  const clamp = (v, lo, hi, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
  };
  return {
    baseDate: /^\d{4}-\d{2}-\d{2}$/.test(String(s.baseDate || '')) ? String(s.baseDate) : '',
    reportTitle: String(s.reportTitle || def.reportTitle).trim().slice(0, 40) || def.reportTitle,
    topN: [10, 20, 30, 50].includes(Number(s.topN)) ? Number(s.topN) : def.topN,
    chipTopN: Math.round(clamp(s.chipTopN, 10, 100, def.chipTopN)),
    sectorTopK: [3, 5, 10].includes(Number(s.sectorTopK)) ? Number(s.sectorTopK) : def.sectorTopK,
    chipWindowDays: [10, 20, 30, 60, 100].includes(Number(s.chipWindowDays)) ? Number(s.chipWindowDays) : def.chipWindowDays,
    excludeWarrants: s.excludeWarrants !== false,
    fontFamily: ['sans', 'serif', 'mono'].includes(s.fontFamily) ? s.fontFamily : def.fontFamily,
    titleFontSize: clamp(s.titleFontSize, 14, 28, def.titleFontSize),
    sectionFontSize: clamp(s.sectionFontSize, 10, 18, def.sectionFontSize),
    bodyFontSize: clamp(s.bodyFontSize, 8, 15, def.bodyFontSize),
    tableFontSize: clamp(s.tableFontSize, 7.5, 13, def.tableFontSize),
    pageBg: hex(s.pageBg, def.pageBg),
    textColor: hex(s.textColor, def.textColor),
    titleColor: hex(s.titleColor, def.titleColor),
    accentColor: hex(s.accentColor, def.accentColor),
    tableHeaderBg: hex(s.tableHeaderBg, def.tableHeaderBg),
    tableHeaderText: hex(s.tableHeaderText, def.tableHeaderText),
    upColor: hex(s.upColor, def.upColor),
    downColor: hex(s.downColor, def.downColor),
  };
}

function saveInvestReportPdfCfg(nextCfg) {
  try {
    localStorage.setItem('invest_report_pdf_cfg_v1', JSON.stringify(nextCfg));
  } catch (_e) {}
}

function updateInvestReportPdfField(field, val) {
  const cur = getInvestReportPdfCfg();
  if (field === 'topN') {
    const n = parseInt(val, 10);
    if (![10, 20, 30, 50].includes(n)) return;
    cur.topN = n;
  } else if (field === 'chipTopN') {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    cur.chipTopN = Math.max(10, Math.min(100, n));
  } else if (field === 'sectorTopK') {
    const n = parseInt(val, 10);
    if (![3, 5, 10].includes(n)) return;
    cur.sectorTopK = n;
  } else if (field === 'chipWindowDays') {
    const n = parseInt(val, 10);
    if (![10, 20, 30, 60, 100].includes(n)) return;
    cur.chipWindowDays = n;
  } else if (field === 'excludeWarrants') {
    cur.excludeWarrants = Boolean(val);
  } else if (['titleFontSize', 'sectionFontSize', 'bodyFontSize', 'tableFontSize'].includes(field)) {
    const n = parseFloat(val);
    if (!Number.isFinite(n)) return;
    cur[field] = n;
  } else {
    cur[field] = String(val ?? '');
  }
  saveInvestReportPdfCfg(cur);
  if (['baseDate', 'topN', 'chipTopN', 'sectorTopK', 'chipWindowDays', 'excludeWarrants', 'titleFontSize', 'sectionFontSize', 'bodyFontSize', 'tableFontSize', 'fontFamily'].includes(field)) {
    renderInvestReportPdfModalBody();
  }
}

function applyInvestReportPdfTheme(preset) {
  const cur = getInvestReportPdfCfg();
  if (preset === 'print_white') {
    Object.assign(cur, {
      pageBg: '#ffffff', textColor: '#1e293b', titleColor: '#0f172a',
      accentColor: '#1d4ed8', tableHeaderBg: '#e2e8f0', tableHeaderText: '#0f172a',
      upColor: '#dc2626', downColor: '#059669',
    });
  } else if (preset === 'warm_ivory') {
    Object.assign(cur, {
      pageBg: '#fdfbf7', textColor: '#292524', titleColor: '#1c1917',
      accentColor: '#b45309', tableHeaderBg: '#f5efe6', tableHeaderText: '#1c1917',
      upColor: '#dc2626', downColor: '#15803d',
    });
  } else if (preset === 'dark_finance') {
    Object.assign(cur, {
      pageBg: '#0f172a', textColor: '#e2e8f0', titleColor: '#f8fafc',
      accentColor: '#38bdf8', tableHeaderBg: '#1e293b', tableHeaderText: '#f8fafc',
      upColor: '#f87171', downColor: '#34d399',
    });
  }
  saveInvestReportPdfCfg(cur);
  renderInvestReportPdfModalBody();
}

function resetInvestReportPdfCfg() {
  saveInvestReportPdfCfg(getDefaultInvestReportPdfCfg());
  renderInvestReportPdfModalBody();
}

function openInvestReportPdfModal() {
  const modal = document.getElementById('investReportPdfModal');
  if (!modal) return;
  renderInvestReportPdfModalBody();
  modal.classList.remove('hidden');
}

function closeInvestReportPdfModal() {
  document.getElementById('investReportPdfModal')?.classList.add('hidden');
}

function renderInvestReportPdfModalBody() {
  const body = document.getElementById('investReportPdfModalBody');
  if (!body) return;
  const c = getInvestReportPdfCfg();
  const esc = (s) => String(s ?? '').replace(/"/g, '&quot;');
  body.innerHTML = `
    <div class="space-y-3">
      <div class="bg-slate-900/80 border border-amber-500/35 rounded-lg p-2.5 space-y-2">
        <div class="text-amber-300 font-semibold">基準日期與報告標題（有設定基準／回測日以該日為主；未設定以最新收盤日為主）</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div class="flex flex-col gap-0.5 text-slate-300">
            <span>設定基準日（空白＝${state.smartScreener?.backtestDate ? `沿用回測日 ${esc(state.smartScreener.backtestDate)}` : '最新收盤日'}）</span>
            <div class="flex items-center gap-1">
              <input type="date" value="${esc(c.baseDate)}" onchange="updateInvestReportPdfField('baseDate', this.value)" class="flex-1 bg-terminal-panel border border-terminal-border rounded px-2 py-1 text-white font-mono">
              ${c.baseDate ? `<button type="button" onclick="updateInvestReportPdfField('baseDate', '')" class="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 text-[10px] cursor-pointer whitespace-nowrap">最新日</button>` : ''}
            </div>
          </div>
          <label class="flex flex-col gap-0.5 text-slate-300">
            <span>報告標題</span>
            <input type="text" maxlength="40" value="${esc(c.reportTitle)}" oninput="updateInvestReportPdfField('reportTitle', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-2 py-1 text-white">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300">
            <span>選股輸出檔數（多／空各前 N 檔）</span>
            <select onchange="updateInvestReportPdfField('topN', this.value)" class="bg-terminal-panel border border-amber-500/45 rounded px-2 py-1 text-amber-200 font-mono font-bold cursor-pointer">
              <option value="10" ${c.topN === 10 ? 'selected' : ''}>10 檔</option>
              <option value="20" ${c.topN === 20 ? 'selected' : ''}>20 檔</option>
              <option value="30" ${c.topN === 30 ? 'selected' : ''}>30 檔（預設）</option>
              <option value="50" ${c.topN === 50 ? 'selected' : ''}>50 檔</option>
            </select>
          </label>
          <div class="flex flex-col gap-0.5 text-slate-300">
            <span>三大法人／主力買賣超排名（10～100 名）</span>
            <div class="flex items-center gap-1.5">
              <select onchange="updateInvestReportPdfField('chipTopN', this.value)" class="flex-1 bg-terminal-panel border border-sky-500/45 rounded px-2 py-1 text-sky-200 font-mono font-bold cursor-pointer">
                ${[10, 20, 30, 50, 80, 100].map(n => `<option value="${n}" ${c.chipTopN === n ? 'selected' : ''}>前 ${n} 名${n === 20 ? '（預設）' : ''}</option>`).join('')}
                ${![10, 20, 30, 50, 80, 100].includes(c.chipTopN) ? `<option value="${c.chipTopN}" selected>自訂前 ${c.chipTopN} 名</option>` : ''}
              </select>
              <input type="number" min="10" max="100" step="5" value="${c.chipTopN}" onchange="updateInvestReportPdfField('chipTopN', this.value)" title="可直接輸入 10~100 任意名次" class="w-16 bg-terminal-panel border border-sky-500/45 rounded px-1.5 py-1 text-center text-white font-mono">
            </div>
          </div>
          <label class="flex flex-col gap-0.5 text-slate-300">
            <span>前 5 大強弱勢族群 · 各列個股數</span>
            <select onchange="updateInvestReportPdfField('sectorTopK', this.value)" class="bg-terminal-panel border border-emerald-500/45 rounded px-2 py-1 text-emerald-200 font-mono font-bold cursor-pointer">
              <option value="3" ${c.sectorTopK === 3 ? 'selected' : ''}>各前 3 名個股</option>
              <option value="5" ${c.sectorTopK === 5 ? 'selected' : ''}>各前 5 名個股（預設）</option>
              <option value="10" ${c.sectorTopK === 10 ? 'selected' : ''}>各前 10 名個股</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300">
            <span>三大法人／主力入榜統計天數</span>
            <select onchange="updateInvestReportPdfField('chipWindowDays', this.value)" class="bg-terminal-panel border border-violet-500/45 rounded px-2 py-1 text-violet-200 font-mono font-bold cursor-pointer">
              <option value="10" ${c.chipWindowDays === 10 ? 'selected' : ''}>近 10 交易日（預設）</option>
              <option value="20" ${c.chipWindowDays === 20 ? 'selected' : ''}>近 20 交易日（月線）</option>
              <option value="30" ${c.chipWindowDays === 30 ? 'selected' : ''}>近 30 交易日</option>
              <option value="60" ${c.chipWindowDays === 60 ? 'selected' : ''}>近 60 交易日（季線）</option>
              <option value="100" ${c.chipWindowDays === 100 ? 'selected' : ''}>近 100 交易日（半年）</option>
            </select>
          </label>
          <label class="sm:col-span-2 flex items-center gap-2 px-2.5 py-1.5 rounded bg-terminal-panel/90 border border-rose-500/35 text-slate-200 cursor-pointer hover:border-rose-400/60 transition-colors">
            <input type="checkbox" ${c.excludeWarrants !== false ? 'checked' : ''} onchange="updateInvestReportPdfField('excludeWarrants', this.checked)" class="accent-rose-400 w-3.5 h-3.5 cursor-pointer">
            <span class="font-semibold text-rose-200">排除認購／認售權證</span>
            <span class="text-[10px] text-slate-400">（勾選後強弱勢股與法人排行只列個股，排除 03～08 / 70～73 認購、認售、牛熊證）</span>
          </label>
        </div>
        <div class="text-[10px] text-slate-400 leading-relaxed">
          輸出包含：1. 國際股市(道瓊/NASDAQ/S&P500/費半/日經/南韓) · 2. 油金期貨(倫敦油/道瓊油/黃金/白銀) · 3. VIX/美10年債/BTC · 4. 匯率(美元指數/台幣/日幣/韓幣/人民幣) · 5. 三大法人合計與臺股期貨法人未平倉 · 6. 強弱勢前5大族群(各前${c.sectorTopK}名)、強弱勢股前${Math.max(10, Math.min(30, c.topN))}、三大法人／主力買賣超前${c.chipTopN}名(近${c.chipWindowDays}日統計)及「全方位共同選股」 · 7. 智慧選股「投資報告」完整內容（大盤/價量/旗艦/副圖/多空精選各前 ${c.topN} 檔）。
        </div>
      </div>

      <div class="bg-slate-900/80 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-sky-300 font-semibold">字型樣式與字型大小設定</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型樣式</span>
            <select onchange="updateInvestReportPdfField('fontFamily', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-[11px] font-sans cursor-pointer">
              <option value="sans" ${c.fontFamily === 'sans' ? 'selected' : ''}>黑體無襯線</option>
              <option value="serif" ${c.fontFamily === 'serif' ? 'selected' : ''}>明體襯線</option>
              <option value="mono" ${c.fontFamily === 'mono' ? 'selected' : ''}>等寬字體</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>主標題 (${c.titleFontSize}px)</span>
            <input type="range" min="14" max="28" step="1" value="${c.titleFontSize}" oninput="updateInvestReportPdfField('titleFontSize', this.value)" class="accent-amber-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>章節標題 (${c.sectionFontSize}px)</span>
            <input type="range" min="10" max="18" step="0.5" value="${c.sectionFontSize}" oninput="updateInvestReportPdfField('sectionFontSize', this.value)" class="accent-amber-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>內文大小 (${c.bodyFontSize}px)</span>
            <input type="range" min="8" max="15" step="0.5" value="${c.bodyFontSize}" oninput="updateInvestReportPdfField('bodyFontSize', this.value)" class="accent-sky-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>表格字體 (${c.tableFontSize}px)</span>
            <input type="range" min="7.5" max="13" step="0.5" value="${c.tableFontSize}" oninput="updateInvestReportPdfField('tableFontSize', this.value)" class="accent-sky-400 mt-1 cursor-pointer">
          </label>
        </div>
      </div>

      <div class="bg-slate-900/80 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-emerald-300 font-semibold">色彩主題與各項顏色自訂</span>
          <div class="flex items-center gap-1 text-[10px]">
            <button type="button" onclick="applyInvestReportPdfTheme('print_white')" class="px-1.5 py-0.5 rounded bg-white text-slate-900 font-semibold cursor-pointer">經典印刷白</button>
            <button type="button" onclick="applyInvestReportPdfTheme('warm_ivory')" class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 font-semibold cursor-pointer">暖白護眼</button>
            <button type="button" onclick="applyInvestReportPdfTheme('dark_finance')" class="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 border border-sky-500/40 font-semibold cursor-pointer">金融深色</button>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] text-slate-200">
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.pageBg}" oninput="updateInvestReportPdfField('pageBg', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>紙面底色</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.titleColor}" oninput="updateInvestReportPdfField('titleColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>標題文字</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.textColor}" oninput="updateInvestReportPdfField('textColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>內文文字</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.accentColor}" oninput="updateInvestReportPdfField('accentColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>強調邊框</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.tableHeaderBg}" oninput="updateInvestReportPdfField('tableHeaderBg', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>表頭底色</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.tableHeaderText}" oninput="updateInvestReportPdfField('tableHeaderText', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>表頭文字</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.upColor}" oninput="updateInvestReportPdfField('upColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>上漲/多方</span></label>
          <label class="flex items-center gap-1.5 cursor-pointer"><input type="color" value="${c.downColor}" oninput="updateInvestReportPdfField('downColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>下跌/空方</span></label>
        </div>
      </div>

      <div id="investReportPdfStatusMsg" class="hidden px-2.5 py-1.5 rounded bg-sky-950/60 border border-sky-500/40 text-sky-200 text-[10.5px]"></div>
    </div>
  `;
}

function buildInvestReportPdfHtml(pdfData, investRes, cfg) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const famCss = cfg.fontFamily === 'serif'
    ? '"Noto Serif TC", "PMingLiU", Georgia, serif'
    : (cfg.fontFamily === 'mono'
      ? '"JetBrains Mono", "Consolas", "Noto Sans TC", monospace'
      : '"Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif');

  const isDarkBg = (() => {
    const m = /^#?([0-9a-f]{6})$/i.exec(cfg.pageBg || '#ffffff');
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum < 128;
  })();
  const borderCol = isDarkBg ? 'rgba(148,163,184,0.28)' : '#cbd5e1';
  const rowAltBg = isDarkBg ? 'rgba(30,41,59,0.55)' : '#f8fafc';
  const mutedCol = isDarkBg ? '#94a3b8' : '#64748b';

  const fmtVal = (v, dec = 2) => (v == null || isNaN(Number(v))) ? '-' : Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const fmtChg = (v, dec = 2) => (v == null || isNaN(Number(v))) ? '-' : `${Number(v) > 0 ? '+' : ''}${fmtVal(v, dec)}`;
  const fmtPct = (v) => (v == null || isNaN(Number(v))) ? '-' : `${Number(v) > 0 ? '+' : ''}${Number(v).toFixed(2)}%`;
  const chgColor = (v) => (Number(v) > 0 ? cfg.upColor : (Number(v) < 0 ? cfg.downColor : cfg.textColor));

  const renderQuoteTable = (rows, showCode = true) => `
    <table>
      <thead>
        <tr>
          <th class="l">名稱</th>
          ${showCode ? '<th class="l">代碼</th>' : ''}
          <th class="r">收盤價</th>
          <th class="r">漲跌</th>
          <th class="r">漲跌幅</th>
          <th class="r">基準收盤日</th>
        </tr>
      </thead>
      <tbody>
        ${(rows || []).map(r => `
          <tr>
            <td class="l bold">${esc(r.name || r.code)}</td>
            ${showCode ? `<td class="l mono muted">${esc(r.code)}</td>` : ''}
            <td class="r mono bold">${r.close != null ? `${fmtVal(r.close, r.decimals ?? 2)}${r.unit === '%' ? '%' : ''}` : '-'}</td>
            <td class="r mono" style="color:${chgColor(r.change)}">${fmtChg(r.change, r.decimals ?? 2)}</td>
            <td class="r mono bold" style="color:${chgColor(r.changePct)}">${fmtPct(r.changePct)}</td>
            <td class="r mono muted">${esc(r.date || '-')}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;

  // 5. 三大法人合計 & 臺股期貨法人未平倉
  const spotInst = pdfData?.institutional?.spot || {};
  const futInst = pdfData?.institutional?.futures || {};
  const spotHtml = spotInst.ok && spotInst.rows?.length
    ? `<table>
        <thead><tr><th class="l">法人別 (${esc(spotInst.date)})</th><th class="r">買進(億)</th><th class="r">賣出(億)</th><th class="r">買賣超(億)</th></tr></thead>
        <tbody>
          ${spotInst.rows.map(r => {
            const isTot = String(r.name || '').includes('合計');
            return `<tr style="${isTot ? `font-weight:700;background:${rowAltBg};` : ''}">
              <td class="l">${esc(r.name)}</td>
              <td class="r mono">${fmtVal(r.buyBillion, 2)}</td>
              <td class="r mono">${fmtVal(r.sellBillion, 2)}</td>
              <td class="r mono bold" style="color:${chgColor(r.netBillion)}">${fmtChg(r.netBillion, 2)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`
    : `<div class="empty-note">查無 ${esc(pdfData?.baseDate || '')} 近期 TWSE 三大法人資料</div>`;

  const futHtml = futInst.ok && futInst.rows?.length
    ? `<table>
        <thead><tr><th class="l">臺股期貨 TX (${esc(futInst.date)})</th><th class="r">交易淨口</th><th class="r">未平倉多</th><th class="r">未平倉空</th><th class="r">未平倉淨額</th></tr></thead>
        <tbody>
          ${futInst.rows.map(r => {
            const isTot = String(r.name || '').includes('合計');
            return `<tr style="${isTot ? `font-weight:700;background:${rowAltBg};` : ''}">
              <td class="l">${esc(r.name)}</td>
              <td class="r mono" style="color:${chgColor(r.tradeNet)}">${fmtChg(r.tradeNet, 0)}</td>
              <td class="r mono">${fmtVal(r.oiLong, 0)}</td>
              <td class="r mono">${fmtVal(r.oiShort, 0)}</td>
              <td class="r mono bold" style="color:${chgColor(r.oiNet)}">${fmtChg(r.oiNet, 0)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`
    : `<div class="empty-note">查無 ${esc(pdfData?.baseDate || '')} 近期 TAIFEX 臺股期貨法人未平倉資料</div>`;

  // 6. 今日強弱勢族群前 5 大（含各族群前 5 名）＆ 強弱勢股前 10~30（族群性＋漲跌幅排名）＆ 三大法人／主力買賣超前 10~100
  const mv = pdfData?.marketMovers || {};
  const chips = pdfData?.chipRankings || {};
  const sec6TopN = Number(mv.topN || Math.max(10, Math.min(30, Number(cfg.topN) || 20)));
  const sec6TopK = Number(mv.sectorTopK || cfg.sectorTopK || 5);
  const chipTopN = Number(chips.topN || Math.max(10, Math.min(100, Number(cfg.chipTopN) || 20)));
  const chipWinDays = Number(chips.windowDays || cfg.chipWindowDays || 10);

  const renderSectorTop5Cards = (list, isStrong) => (list && list.length)
    ? list.map((s, idx) => {
        const stocks = isStrong ? (s.topStocks || []) : (s.weakStocks || []);
        const headCol = isStrong ? cfg.upColor : cfg.downColor;
        return `<div class="card" style="margin-bottom:5px;padding:4px 6px;">
          <div class="flex-between" style="border-bottom:1px solid ${borderCol};padding-bottom:2px;margin-bottom:3px;">
            <span class="bold" style="color:${headCol};">${idx + 1}. ${esc(s.sector)}</span>
            <span class="mono bold" style="color:${chgColor(s.avgPct)};">${fmtPct(s.avgPct)} <span class="muted" style="font-weight:400;">(漲${s.upCount}/跌${s.downCount}·共${s.count})</span></span>
          </div>
          ${stocks.length
            ? `<table style="margin-bottom:0;">
                <thead><tr><th class="r">#</th><th class="l">個股</th><th class="r">收盤</th><th class="r">漲跌幅</th><th class="r">量(張)</th></tr></thead>
                <tbody>
                  ${stocks.map((st, si) => `<tr>
                    <td class="r mono muted">${si + 1}</td>
                    <td class="l bold"><span class="mono">${esc(st.code)}</span> ${esc(st.name)}</td>
                    <td class="r mono">${fmtVal(st.close, 2)}</td>
                    <td class="r mono bold" style="color:${chgColor(st.changePct)}">${fmtPct(st.changePct)}</td>
                    <td class="r mono muted">${fmtVal(st.volume, 0)}</td>
                  </tr>`).join('')}
                </tbody>
              </table>`
            : `<div class="muted">${esc((isStrong ? s.topLeaders : s.weakLeaders || []).join('、'))}</div>`}
        </div>`;
      }).join('')
    : '<div class="empty-note">暫無族群資料</div>';

  const renderMoverTable = (list, titleLabel) => (list && list.length)
    ? `<table>
        <thead><tr><th class="r">#</th><th class="l">${titleLabel}</th><th class="l">族群(均漲跌)</th><th class="r">收盤</th><th class="r">漲跌幅</th><th class="r">量(張)</th></tr></thead>
        <tbody>
          ${list.map((r, i) => `<tr>
            <td class="r mono muted">${i + 1}</td>
            <td class="l bold"><span class="mono">${esc(r.code)}</span> ${esc(r.name)}</td>
            <td class="l muted">${esc(r.sector)}${r.sectorAvgPct != null ? ` <span class="mono" style="color:${chgColor(r.sectorAvgPct)}">(${fmtPct(r.sectorAvgPct)})</span>` : ''}</td>
            <td class="r mono">${fmtVal(r.close, 2)}</td>
            <td class="r mono bold" style="color:${chgColor(r.changePct)}">${fmtPct(r.changePct)}</td>
            <td class="r mono muted">${fmtVal(r.volume, 0)}</td>
          </tr>`).join('')}
        </tbody>
      </table>`
    : '<div class="empty-note">暫無排行資料</div>';

  const renderChipRankTable = (list, titleLabel, isBuy, isMainForce) => (list && list.length)
    ? `<table>
        <thead>
          <tr>
            <th class="r">#</th>
            <th class="l">${titleLabel}</th>
            <th class="l">族群</th>
            <th class="r">收盤 / 漲跌%</th>
            <th class="r">${isMainForce ? '當日主力' : '當日法人'}(張/億)</th>
            <th class="r">累計張數 / 金額(億)</th>
            <th class="r">入榜天數(首日)</th>
            <th class="r">入榜期間漲幅%</th>
          </tr>
        </thead>
        <tbody>
          ${list.map((r, i) => {
            const lotsCol = isBuy ? cfg.upColor : cfg.downColor;
            const dayTag = isMainForce ? `${r.entryDays}日榜` : `${r.entryDays}天`;
            return `<tr>
              <td class="r mono muted">${i + 1}</td>
              <td class="l bold"><span class="mono">${esc(r.code)}</span> ${esc(r.name)}</td>
              <td class="l muted">${esc(r.sector)}</td>
              <td class="r mono">${fmtVal(r.close, 2)} <span class="bold" style="color:${chgColor(r.changePct)}">(${fmtPct(r.changePct)})</span></td>
              <td class="r mono bold" style="color:${lotsCol}">${fmtChg(r.netLots, 0)}張 <span class="muted" style="font-weight:500;">/ ${fmtChg(r.netAmountBillion, 2)}億</span></td>
              <td class="r mono bold" style="color:${lotsCol}">${fmtChg(r.cumLots, 0)}張 <span class="muted" style="font-weight:500;">/ ${fmtChg(r.cumAmountBillion, 2)}億</span></td>
              <td class="r mono">${dayTag} <span class="muted">(${esc(r.firstEntryDate || '-')})</span></td>
              <td class="r mono bold" style="color:${chgColor(r.periodGainPct)}">${fmtPct(r.periodGainPct)} <span class="muted" style="font-weight:400;">(${fmtVal(r.firstEntryClose, 1)}起)</span></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`
    : `<div class="empty-note">查無 ${esc(titleLabel)} 資料</div>`;

  // 7. 智慧選股「投資報告」完整內容
  let investSecHtml = '<div class="empty-note">尚未載入「智慧選股 → 投資報告」資料</div>';
  if (investRes && investRes.marketReport) {
    const mr = investRes.marketReport;
    const pv = mr.priceVolume || {};
    const sum = mr.summary || {};
    const br = investRes.marketBreadth || {};
    const fsItems = mr.flagshipItems || [];
    const subItems = mr.subchartItems || [];
    const pdfTopN = Number(cfg.topN) || 30;
    const bullList = (investRes.bullTop30 || []).slice(0, pdfTopN);
    const bearList = (investRes.bearTop30 || []).slice(0, pdfTopN);
    const rtBullList = (investRes.realtimeBullTop30 || []).slice(0, pdfTopN);
    const rtBearList = (investRes.realtimeBearTop30 || []).slice(0, pdfTopN);
    const customConds = Array.isArray(investRes.customConditions) ? investRes.customConditions : [];
    const customCondLabels = Array.isArray(investRes.customConditionLabels) ? investRes.customConditionLabels : [];
    const customLogic = investRes.customMatchLogic || 'AND';
    const customBullList = (investRes.customBullTop30 || []).slice(0, pdfTopN);
    const customBearList = (investRes.customBearTop30 || []).slice(0, pdfTopN);
    const tfLbl = investRes.timeframeLabel || '日K';
    const toneColor = (t) => (t === 'bull' ? cfg.upColor : (t === 'bear' ? cfg.downColor : cfg.textColor));

    const renderAiPickTable = (list, sideTitle) => (list && list.length)
      ? `<table>
          <thead><tr><th class="r">#</th><th class="l">${sideTitle}</th><th class="r">AI評分</th><th class="r">收盤價</th><th class="r">漲跌幅</th><th class="l">關鍵共振訊號</th></tr></thead>
          <tbody>
            ${list.map((r, i) => {
              const tags = ((r.aiScore >= 0 ? r.bullTags : r.bearTags) || []).slice(0, 3).join(' · ');
              const maTxt = r.bestMaPeriod ? `MA${r.bestMaPeriod} · ` : '';
              return `<tr>
                <td class="r mono muted">${i + 1}</td>
                <td class="l bold"><span class="mono">${esc(r.code)}</span> ${esc(r.name)}</td>
                <td class="r mono bold" style="color:${chgColor(r.aiScore)}">${esc(r.aiLabel)} ${r.aiScore > 0 ? '+' : ''}${r.aiScore}</td>
                <td class="r mono">${fmtVal(r.price, 2)}</td>
                <td class="r mono bold" style="color:${chgColor(r.changePct)}">${fmtPct(r.changePct)}</td>
                <td class="l muted">${esc(maTxt + tags)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>`
      : '<div class="empty-note">暫無符合個股</div>';

    const taiexArrow = Number(mr.change) > 0 ? '▲' : (Number(mr.change) < 0 ? '▼' : '');
    const taiexCol = chgColor(mr.change);
    const taiexVolText = mr.amountBillion ? `${fmtVal(mr.amountBillion, 2)} 億元 (盤後收盤)` : '-';
    const taiexXqSubHtml = mr.xqAmountBillion
      ? `<div class="mono muted" style="font-size:${Math.max(7.5, cfg.bodyFontSize - 1.5)}px;font-weight:500;margin-top:1px;">XQ 成交金額：${fmtVal(mr.xqAmountBillion, 2)} 億元 (盤中即時)</div>`
      : '';
    const pdfPeersHtml = (mr.peers && mr.peers.length)
      ? `<div class="mono" style="margin-top:4px;font-size:${Math.max(8, cfg.bodyFontSize - 0.5)}px;display:flex;flex-wrap:wrap;gap:6px;">
          ${mr.peers.map(p => {
            const pCol = chgColor(p.change);
            const pArrow = Number(p.change) > 0 ? '▲' : (Number(p.change) < 0 ? '▼' : '');
            const isFutPeer = p.market === 'fut';
            const isNightPeer = Boolean(p.isNight);
            const badgeBorder = isNightPeer ? (isDarkBg ? '#a78bfa' : '#7c3aed') : (isFutPeer ? (isDarkBg ? '#f59e0b' : '#d97706') : (isDarkBg ? '#38bdf8' : '#0284c7'));
            const badgeBg = isNightPeer ? (isDarkBg ? 'rgba(167,139,250,0.14)' : 'rgba(124,58,237,0.09)') : (isFutPeer ? (isDarkBg ? 'rgba(245,158,11,0.14)' : 'rgba(217,119,6,0.09)') : (isDarkBg ? 'rgba(56,189,248,0.14)' : 'rgba(2,132,199,0.09)'));
            const badgeLbl = isNightPeer ? (isDarkBg ? '#c4b5fd' : '#6d28d9') : (isFutPeer ? (isDarkBg ? '#fbbf24' : '#b45309') : (isDarkBg ? '#7dd3fc' : '#0369a1'));
            const amtPart = p.amountBillion != null
              ? (isFutPeer && p.volume ? ` ｜ ${fmtVal(p.amountBillion, 2)} 億 (${fmtVal(p.volume, 0)} 口)` : ` ｜ ${fmtVal(p.amountBillion, 2)} 億`)
              : (isFutPeer && p.volume ? ` ｜ ${fmtVal(p.volume, 0)} 口` : '');
            return `<span style="display:inline-block;padding:1.5px 6px;border-radius:4px;border:1px solid ${badgeBorder};background:${badgeBg};"><b style="color:${badgeLbl};">${esc(p.name)}</b> <b>${fmtVal(p.price, 2)}</b> <b style="color:${pCol};">${pArrow}${fmtChg(p.change, 2)} (${fmtPct(p.changePct)})</b><span style="color:${badgeLbl};">${amtPart}</span></span>`;
          }).join('')}
        </div>`
      : '';

    investSecHtml = `
      <div class="card">
        <div class="flex-between" style="padding-bottom:5px;margin-bottom:5px;border-bottom:1.5px solid ${taiexCol};">
          <div style="line-height:1.3;">
            <div style="font-size:${cfg.sectionFontSize + 2.5}px;font-weight:900;color:${taiexCol};letter-spacing:0.4px;">
              加權指數 TAIEX　${fmtVal(mr.price, 2)}　${taiexArrow}${fmtChg(mr.change, 2)}（${fmtPct(mr.changePct)}）
            </div>
            <div class="mono" style="margin-top:2px;font-size:${cfg.bodyFontSize}px;font-weight:700;color:${cfg.titleColor};">
              週期：${esc(tfLbl)} ｜ 開盤基準日：${esc(mr.lastDate || '-')} ｜ 當日成交金額：<span style="color:${taiexCol};">${taiexVolText}</span>
            </div>
            ${taiexXqSubHtml}
            ${pdfPeersHtml}
          </div>
          <div class="mono bold" style="color:${toneColor(sum.stanceTone)};text-align:right;">
            <div>${esc(sum.stanceLabel || '盤勢分析')} · AI ${sum.aiScore > 0 ? '+' : ''}${sum.aiScore ?? 0}</div>
            <div class="muted" style="font-weight:600;">多 ${sum.bullCount || 0} / 空 ${sum.bearCount || 0} / 中 ${sum.neutralCount || 0}</div>
          </div>
        </div>
        <div class="muted mono" style="margin-top:4px;">
          開 ${fmtVal(mr.open, 1)} · 高 ${fmtVal(mr.high, 1)} · 低 ${fmtVal(mr.low, 1)} ｜ MA5 ${fmtVal(pv.ma5, 1)} · MA10 ${fmtVal(pv.ma10, 1)} · MA20 ${fmtVal(pv.ma20, 1)} · MA60 ${fmtVal(pv.ma60, 1)} ｜ 均線：${esc(pv.maAlignment || '-')} (20MA乖離 ${fmtPct(pv.bias20Pct)})
        </div>
        <div class="muted" style="margin-top:3px;">
          K棒型態：<b style="color:${toneColor(pv.candleTone)}">${esc(pv.candlePattern || '-')}</b> ｜ 價量配合：<b style="color:${toneColor(pv.priceVolTone)}">${esc(pv.priceVolVerdict || '-')}</b> ｜ 成交量能：${esc(pv.volState || '-')} ｜ 活躍台股廣度(${br.scanned || 0}檔)：多 ${br.bullishCount || 0} · 中 ${br.neutralCount || 0} · 空 ${br.bearishCount || 0}（漲 ${br.upCount || 0} / 跌 ${br.downCount || 0}）
        </div>
        <ul class="bullets">
          ${(sum.bullets || []).map(b => `<li>${esc(b)}</li>`).join('')}
        </ul>
        ${sum.strategyNote ? `<div class="note-box"><b>操作參考：</b>${esc(sum.strategyNote)}</div>` : ''}
      </div>

      <div class="grid-2" style="margin-top:8px;">
        <div>
          <div class="sub-h">主圖旗艦指標 & 自動最佳均線 (V44)</div>
          <table>
            <thead><tr><th class="l">指標模組</th><th class="l">狀態</th><th class="l">細節</th></tr></thead>
            <tbody>
              ${fsItems.map(it => `<tr>
                <td class="l bold">${esc(it.name)}</td>
                <td class="l bold" style="color:${toneColor(it.tone)}">${esc(it.status)}</td>
                <td class="l muted">${esc(it.detail)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div>
          <div class="sub-h">各副圖指標多空狀態分析</div>
          <table>
            <thead><tr><th class="l">副圖指標</th><th class="l">狀態</th><th class="l">細節</th></tr></thead>
            <tbody>
              ${subItems.map(it => `<tr>
                <td class="l bold">${it.enabledInChart ? '● ' : ''}${esc(it.name)}</td>
                <td class="l bold" style="color:${toneColor(it.tone)}">${esc(it.status)}</td>
                <td class="l muted">${esc(it.detail)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="sec-break">
        <div class="sub-h" style="color:${cfg.upColor};">AI 篩選 · 多方精選（共 ${bullList.length} 檔 · 剔除重挫與破最佳均線）</div>
        ${renderAiPickTable(bullList, '多方個股')}
      </div>
      <div class="sec-break">
        <div class="sub-h" style="color:${cfg.downColor};">AI 篩選 · 空方精選（共 ${bearList.length} 檔 · 弱勢／破線空方）</div>
        ${renderAiPickTable(bearList, '空方個股')}
      </div>
      <div class="sec-break">
        <div class="sub-h" style="color:${cfg.upColor};">即時智慧選股 · 多方前 ${rtBullList.length} 檔（多空全選 · 即時買進／反彈）</div>
        ${renderAiPickTable(rtBullList, '即時多方個股')}
      </div>
      <div class="sec-break">
        <div class="sub-h" style="color:${cfg.downColor};">即時智慧選股 · 空方前 ${rtBearList.length} 檔（多空全選 · 即時賣出／出清）</div>
        ${renderAiPickTable(rtBearList, '即時空方個股')}
      </div>
      ${customConds.length > 0 ? `
      <div class="sec-break">
        <div class="sub-h" style="color:${cfg.upColor};">條件勾選（${esc(customLogic)}：${esc(customCondLabels.join(' + '))}）· 多方前 ${customBullList.length} 檔</div>
        ${renderAiPickTable(customBullList, '條件多方個股')}
      </div>
      <div class="sec-break">
        <div class="sub-h" style="color:${cfg.downColor};">條件勾選（${esc(customLogic)}：${esc(customCondLabels.join(' + '))}）· 空方前 ${customBearList.length} 檔</div>
        ${renderAiPickTable(customBearList, '條件空方個股')}
      </div>` : ''}
    `;
  }

  // 全方位共同選股（第六項結尾）：交叉比對 7 大維度（強/弱勢族群前5大、強/弱勢股、三大法人買/賣超、主力買/賣超、AI精選、即時智慧選股、條件勾選）
  const omniTopN = Number(cfg.topN || investRes?.topN || 30);
  const hasOmniCustom = Array.isArray(investRes?.customConditions) && investRes.customConditions.length > 0;
  const _collectOmniConsensus = (isBull) => {
    const dims = [];
    const secList = isBull ? (mv.strongSectors || []) : (mv.weakSectors || []);
    const secFlat = [];
    secList.forEach(s => {
      const arr = isBull ? (s.topStocks || []) : (s.weakStocks || []);
      arr.forEach(st => secFlat.push({ ...st, sector: s.sector || st.sector || '' }));
    });
    dims.push({ key: 'sector', label: isBull ? '強勢族群前5' : '弱勢族群前5', list: secFlat });
    dims.push({ key: 'mover', label: isBull ? `強勢股前${sec6TopN}` : `弱勢股前${sec6TopN}`, list: isBull ? (mv.topGainers20 || []) : (mv.topLosers20 || []) });
    dims.push({ key: 'inst', label: isBull ? `法人買超前${chipTopN}` : `法人賣超前${chipTopN}`, list: isBull ? (chips.instBuy || []) : (chips.instSell || []) });
    dims.push({ key: 'main', label: isBull ? `主力買超前${chipTopN}` : `主力賣超前${chipTopN}`, list: isBull ? (chips.mainBuy || []) : (chips.mainSell || []) });
    dims.push({ key: 'ai', label: isBull ? 'AI多方精選' : 'AI空方精選', list: ((isBull ? investRes?.bullTop30 : investRes?.bearTop30) || []).slice(0, omniTopN) });
    dims.push({ key: 'rt', label: isBull ? '即時選股多' : '即時選股空', list: ((isBull ? investRes?.realtimeBullTop30 : investRes?.realtimeBearTop30) || []).slice(0, omniTopN) });
    if (hasOmniCustom) {
      dims.push({ key: 'custom', label: isBull ? '條件勾選多' : '條件勾選空', list: ((isBull ? investRes?.customBullTop30 : investRes?.customBearTop30) || []).slice(0, omniTopN) });
    }

    const totalDims = dims.length;
    const byCode = new Map();
    dims.forEach(d => {
      const seenInDim = new Set();
      (d.list || []).forEach(r => {
        const code = String(r?.code || '').trim();
        if (!code || seenInDim.has(code)) return;
        seenInDim.add(code);
        let entry = byCode.get(code);
        if (!entry) {
          entry = {
            code,
            name: String(r.name || code),
            sector: String(r.sector || ''),
            close: r.close ?? r.price ?? null,
            changePct: r.changePct != null ? Number(r.changePct) : null,
            aiScore: r.aiScore != null ? Number(r.aiScore) : null,
            sources: [],
          };
          byCode.set(code, entry);
        } else {
          if ((!entry.name || entry.name === code) && r.name && r.name !== code) entry.name = String(r.name);
          if (!entry.sector && r.sector) entry.sector = String(r.sector);
          if (entry.close == null && (r.close != null || r.price != null)) entry.close = r.close ?? r.price;
          if (entry.changePct == null && r.changePct != null) entry.changePct = Number(r.changePct);
          if (entry.aiScore == null && r.aiScore != null) entry.aiScore = Number(r.aiScore);
        }
        entry.sources.push(d.label);
      });
    });

    const rows = Array.from(byCode.values())
      .filter(x => x.sources.length >= 2)
      .sort((a, b) => {
        if (b.sources.length !== a.sources.length) return b.sources.length - a.sources.length;
        const aiA = a.aiScore != null ? (isBull ? a.aiScore : -a.aiScore) : -999;
        const aiB = b.aiScore != null ? (isBull ? b.aiScore : -b.aiScore) : -999;
        if (aiB !== aiA) return aiB - aiA;
        const pA = a.changePct != null ? (isBull ? a.changePct : -a.changePct) : -999;
        const pB = b.changePct != null ? (isBull ? b.changePct : -b.changePct) : -999;
        return pB - pA;
      });
    const fullCount = rows.filter(x => x.sources.length === totalDims).length;
    return { rows: rows.slice(0, omniTopN), totalMatched: rows.length, fullCount, totalDims };
  };

  const omniBull = _collectOmniConsensus(true);
  const omniBear = _collectOmniConsensus(false);

  const renderOmniTable = (pack, isBull) => {
    const colTone = isBull ? cfg.upColor : cfg.downColor;
    const badgeBgFull = isDarkBg ? 'rgba(245,158,11,0.22)' : '#fef3c7';
    const badgeBorderFull = isDarkBg ? '#fbbf24' : '#d97706';
    const badgeTxtFull = isDarkBg ? '#fde68a' : '#92400e';
    const badgeBgSub = isBull
      ? (isDarkBg ? 'rgba(239,68,68,0.16)' : '#fee2e2')
      : (isDarkBg ? 'rgba(16,185,129,0.16)' : '#dcfce7');
    if (!pack.rows.length) {
      return `<div class="empty-note">本日暫無跨 ${pack.totalDims} 大維度共同符合（≥ 2 項共振）之${isBull ? '多方' : '空方'}個股</div>`;
    }
    return `<table>
      <thead>
        <tr>
          <th class="r" style="width:24px;">#</th>
          <th class="l" style="width:108px;">${isBull ? '多方共同個股' : '空方共同個股'}</th>
          <th class="l" style="width:66px;">族群</th>
          <th class="r" style="width:52px;">收盤</th>
          <th class="r" style="width:54px;">漲跌幅</th>
          <th class="r" style="width:46px;">AI分</th>
          <th class="l" style="width:74px;">共振強度</th>
          <th class="l">符合榜單來源（共 ${pack.totalDims} 項維度）</th>
        </tr>
      </thead>
      <tbody>
        ${pack.rows.map((r, i) => {
          const isFull = r.sources.length === pack.totalDims;
          const badgeHtml = isFull
            ? `<span class="mono bold" style="display:inline-block;padding:0 4px;border-radius:3px;border:1px solid ${badgeBorderFull};background:${badgeBgFull};color:${badgeTxtFull};">★全符合 ${r.sources.length}/${pack.totalDims}</span>`
            : `<span class="mono bold" style="display:inline-block;padding:0 4px;border-radius:3px;background:${badgeBgSub};color:${colTone};">${r.sources.length}/${pack.totalDims} 共振</span>`;
          const aiTxt = r.aiScore != null ? `${r.aiScore > 0 ? '+' : ''}${r.aiScore}` : '-';
          return `<tr>
            <td class="r mono muted">${i + 1}</td>
            <td class="l bold"><span class="mono">${esc(r.code)}</span> ${esc(r.name)}</td>
            <td class="l muted">${esc(r.sector || '其他')}</td>
            <td class="r mono">${r.close != null ? fmtVal(r.close, 2) : '-'}</td>
            <td class="r mono bold" style="color:${chgColor(r.changePct)}">${r.changePct != null ? fmtPct(r.changePct) : '-'}</td>
            <td class="r mono bold" style="color:${r.aiScore != null ? chgColor(r.aiScore) : mutedCol}">${aiTxt}</td>
            <td class="l">${badgeHtml}</td>
            <td class="l" style="font-size:${Math.max(7.5, cfg.tableFontSize - 0.5)}px;line-height:1.35;">${r.sources.map(s => `<span style="display:inline-block;margin:0 3px 1px 0;padding:0 3px;border-radius:2px;border:1px solid ${borderCol};">${esc(s)}</span>`).join('')}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
  };

  const omniDimsDesc = hasOmniCustom
    ? '強/弱勢族群前5大 · 強/弱勢股 · 三大法人買/賣超 · 主力買/賣超 · AI精選 · 即時智慧選股 · 條件勾選（共 7 大維度）'
    : '強/弱勢族群前5大 · 強/弱勢股 · 三大法人買/賣超 · 主力買/賣超 · AI精選 · 即時智慧選股（共 6 大維度）';

  const omniConsensusHtml = `
    <div class="sec-break">
      <div class="sub-h" style="color:${cfg.accentColor};border-bottom:1.5px solid ${cfg.accentColor};padding-bottom:2px;">
        ★ 全方位共同選股（跨榜單多面向共振交集 · ${omniDimsDesc}）
      </div>
      <div class="sub-h" style="color:${cfg.upColor};margin-top:5px;">
        多方全方位共同選股（全部符合 ${omniBull.fullCount} 檔 · 共振 ≥ 2 項共 ${omniBull.totalMatched} 檔）
      </div>
      ${renderOmniTable(omniBull, true)}
      <div class="sub-h" style="color:${cfg.downColor};margin-top:6px;">
        空方全方位共同選股（全部符合 ${omniBear.fullCount} 檔 · 共振 ≥ 2 項共 ${omniBear.totalMatched} 檔）
      </div>
      ${renderOmniTable(omniBear, false)}
    </div>`;

  const reportMarketDate = investRes?.marketReport?.lastDate || pdfData?.baseDate || cfg.baseDate || '-';

  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8" />
<title>${esc(cfg.reportTitle)} (${esc(reportMarketDate)})</title>
<style>
  @page { size: A4 portrait; margin: 10mm 10.5mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body {
    margin: 0; padding: 0;
    background: ${cfg.pageBg};
    color: ${cfg.textColor};
    font-family: ${famCss};
    font-size: ${cfg.bodyFontSize}px;
    line-height: 1.42;
  }
  .print-bar {
    position: sticky; top: 0; z-index: 99;
    background: #0f172a; color: #f8fafc; padding: 8px 14px;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    border-bottom: 2px solid #f59e0b; font-family: "Noto Sans TC", sans-serif; font-size: 12px;
  }
  .print-bar button {
    padding: 5px 12px; border-radius: 6px; border: 0; cursor: pointer; font-weight: 700; font-size: 12px;
  }
  .btn-print { background: #f59e0b; color: #0f172a; }
  .btn-close { background: #334155; color: #f8fafc; }
  .sheet {
    width: 210mm; max-width: 100%; margin: 0 auto; padding: 8mm 9mm 12mm;
    background: ${cfg.pageBg};
  }
  @media print {
    .print-bar { display: none !important; }
    .sheet { width: auto; padding: 0; margin: 0; }
  }
  .hdr {
    border-bottom: 2.5px solid ${cfg.accentColor};
    padding-bottom: 6px; margin-bottom: 10px;
    display: flex; align-items: flex-end; justify-content: space-between; gap: 12px;
  }
  .hdr-title { font-size: ${cfg.titleFontSize}px; font-weight: 800; color: ${cfg.titleColor}; letter-spacing: 0.5px; }
  .hdr-meta { font-size: ${Math.max(8, cfg.bodyFontSize - 1)}px; color: ${mutedCol}; text-align: right; font-family: "JetBrains Mono", monospace; }
  .sec-title {
    margin: 11px 0 5px; padding: 3px 8px;
    font-size: ${cfg.sectionFontSize}px; font-weight: 800; color: ${cfg.titleColor};
    border-left: 4px solid ${cfg.accentColor};
    background: ${rowAltBg};
    break-after: avoid; page-break-after: avoid;
  }
  .sub-h {
    margin: 7px 0 4px; font-size: ${Math.max(9.5, cfg.sectionFontSize - 1)}px; font-weight: 700; color: ${cfg.titleColor};
    break-after: avoid; page-break-after: avoid;
  }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; align-items: start; }
  .card {
    border: 1px solid ${borderCol}; border-radius: 6px; padding: 7px 9px;
    background: ${rowAltBg}; break-inside: avoid;
  }
  .flex-between { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px; }
  .bullets { margin: 5px 0 4px 16px; padding: 0; }
  .bullets li { margin-bottom: 2px; }
  .note-box { margin-top: 5px; padding-top: 4px; border-top: 1px dashed ${borderCol}; }
  table { width: 100%; border-collapse: collapse; font-size: ${cfg.tableFontSize}px; margin-bottom: 4px; }
  th, td { padding: 3px 5px; border: 1px solid ${borderCol}; vertical-align: middle; }
  thead th { background: ${cfg.tableHeaderBg}; color: ${cfg.tableHeaderText}; font-weight: 700; white-space: nowrap; }
  tbody tr:nth-child(even) { background: ${rowAltBg}; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .l { text-align: left; }
  .r { text-align: right; }
  .bold { font-weight: 700; }
  .mono { font-family: "JetBrains Mono", "Consolas", monospace; font-variant-numeric: tabular-nums; }
  .muted { color: ${mutedCol}; }
  .empty-note { padding: 6px 8px; border: 1px dashed ${borderCol}; color: ${mutedCol}; font-size: ${cfg.tableFontSize}px; }
  .sec-break { margin-top: 8px; }
  .footer-note { margin-top: 12px; padding-top: 6px; border-top: 1px solid ${borderCol}; font-size: 8.5px; color: ${mutedCol}; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <div class="print-bar">
    <span>📄 A4 投資報告預覽（點右側按鈕選擇「另存為 PDF」、紙張 A4、勾選「背景圖形」）</span>
    <div style="display:flex;gap:8px;">
      <button class="btn-print" onclick="window.print()">🖨 列印 / 另存 A4 PDF</button>
      <button class="btn-close" onclick="window.close()">✕ 關閉</button>
    </div>
  </div>
  <div class="sheet">
    <div class="hdr">
      <div>
        <div class="hdr-title">${esc(cfg.reportTitle)}</div>
        <div class="muted" style="margin-top:2px;">以設定基準日最近一日真實收盤價為準 · A4 格式</div>
      </div>
      <div class="hdr-meta">
        <div>設定基準日：<b>${esc(reportMarketDate)}</b></div>
        <div>報表時間：${esc(pdfData?.generatedAt || '')}</div>
      </div>
    </div>

    <div class="sec-title">一、國際股市最新收盤價</div>
    ${renderQuoteTable(pdfData?.globalStocks, true)}

    <div class="grid-2">
      <div>
        <div class="sec-title">二、國際能源與貴金屬期貨</div>
        ${renderQuoteTable(pdfData?.commodities, false)}
      </div>
      <div>
        <div class="sec-title">三、恐慌指數／美國10年公債／比特幣</div>
        ${renderQuoteTable(pdfData?.riskAssets, false)}
      </div>
    </div>

    <div class="sec-title">四、最新國際匯率</div>
    ${renderQuoteTable(pdfData?.fxRates, true)}

    <div class="sec-title">五、三大法人合計 與 臺股期貨法人未平倉概況</div>
    <div class="grid-2">
      <div>${spotHtml}</div>
      <div>${futHtml}</div>
    </div>

    <div class="sec-title">六、今日強弱勢前 5 大族群（各前 ${sec6TopK} 名）、強弱勢股前 ${sec6TopN} 及 三大法人／主力買賣超前 ${chipTopN}（近 ${chipWinDays} 日 · 掃描 ${mv.totalScanned || 0} 檔 · ${esc(mv.date || '')}）</div>
    <div class="grid-2">
      <div>
        <div class="sub-h" style="color:${cfg.upColor};">強勢族群前 5 大（各列前 ${sec6TopK} 名個股）</div>
        ${renderSectorTop5Cards(mv.strongSectors, true)}
      </div>
      <div>
        <div class="sub-h" style="color:${cfg.downColor};">弱勢族群前 5 大（各列前 ${sec6TopK} 名個股）</div>
        ${renderSectorTop5Cards(mv.weakSectors, false)}
      </div>
    </div>
    <div class="sec-break">
      <div class="sub-h">強勢股／弱勢股前 ${sec6TopN} 名（依族群性強度及個股漲跌幅排名）</div>
      <div class="grid-2">
        <div>${renderMoverTable(mv.topGainers20, `強勢股前 ${sec6TopN}`)}</div>
        <div>${renderMoverTable(mv.topLosers20, `弱勢股前 ${sec6TopN}`)}</div>
      </div>
    </div>
    <div class="sec-break">
      <div class="sub-h" style="color:${cfg.upColor};">三大法人買超前 ${chipTopN} 名（近 ${chipWinDays} 交易日入榜統計 · ${esc(chips.date || mv.date || '')}）</div>
      ${renderChipRankTable(chips.instBuy, '三大法人買超個股', true, false)}
    </div>
    <div class="sec-break">
      <div class="sub-h" style="color:${cfg.downColor};">三大法人賣超前 ${chipTopN} 名（近 ${chipWinDays} 交易日入榜統計 · ${esc(chips.date || mv.date || '')}）</div>
      ${renderChipRankTable(chips.instSell, '三大法人賣超個股', false, false)}
    </div>
    <div class="sec-break">
      <div class="sub-h" style="color:${cfg.upColor};">主力買超前 ${chipTopN} 名（上市＋上櫃 · 累計張數／金額與首次入榜收盤價起算漲幅%）</div>
      ${renderChipRankTable(chips.mainBuy, '主力買超個股', true, true)}
    </div>
    <div class="sec-break">
      <div class="sub-h" style="color:${cfg.downColor};">主力賣超前 ${chipTopN} 名（上市＋上櫃 · 累計張數／金額與首次入榜收盤價起算漲幅%）</div>
      ${renderChipRankTable(chips.mainSell, '主力賣超個股', false, true)}
    </div>
    ${omniConsensusHtml}

    <div class="sec-title">七、智慧選股「投資報告」大盤技術結構與多空精選</div>
    ${investSecHtml}

    <div class="footer-note">
      <span>資料來源：Yahoo Finance、TWSE 臺灣證券交易所、TAIFEX 臺灣期貨交易所、本機看盤儀表板即時引擎（全真實市場資料）</span>
      <span>基準日 ${esc(reportMarketDate)} · 僅供研究參考，投資請自負風險</span>
    </div>
  </div>
</body>
</html>`;
}

function _buildInvestReportPlainText(pdfData, investRes, cfg) {
  const lines = [];
  const dStr = investRes?.marketReport?.lastDate || pdfData?.baseDate || cfg.baseDate || '-';
  lines.push(`【${cfg.reportTitle || '台股專業盤後投資分析報告'}】`);
  lines.push(`設定基準日：${dStr} ｜ 報表時間：${pdfData?.generatedAt || new Date().toLocaleString('zh-TW')}`);
  lines.push('');
  const mr = investRes?.marketReport;
  if (mr) {
    const chg = Number(mr.change || 0);
    const pct = Number(mr.changePct || 0);
    lines.push(`■ 加權指數 TAIEX：${mr.price} (${chg >= 0 ? '+' : ''}${chg}, ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) 成交金額：${mr.amountBillion ? mr.amountBillion + '億' : '-'}`);
    if (mr.summary) {
      lines.push(`  綜合研判：${mr.summary.stanceLabel || ''}（AI ${mr.summary.aiScore > 0 ? '+' : ''}${mr.summary.aiScore}）`);
    }
    lines.push('');
  }
  const mv = pdfData?.marketMovers;
  if (mv && mv.ok) {
    if (mv.strongSectors?.length) {
      lines.push('■ 強勢族群前 5 大：' + mv.strongSectors.map(s => `${s.sector}(${s.avgPct >= 0 ? '+' : ''}${s.avgPct}%)`).join('、'));
    }
    if (mv.weakSectors?.length) {
      lines.push('■ 弱勢族群前 5 大：' + mv.weakSectors.map(s => `${s.sector}(${s.avgPct >= 0 ? '+' : ''}${s.avgPct}%)`).join('、'));
    }
    lines.push('');
  }
  const topN = Number(cfg.topN || 20);
  const fmtList = (title, arr) => {
    if (!arr || !arr.length) return;
    lines.push(`■ ${title}（${arr.length} 檔）：`);
    arr.slice(0, topN).forEach((r, i) => {
      const p = r.changePct != null ? `${Number(r.changePct) >= 0 ? '+' : ''}${Number(r.changePct).toFixed(2)}%` : '';
      const ai = r.aiScore != null ? ` AI:${r.aiScore > 0 ? '+' : ''}${r.aiScore}` : '';
      lines.push(`  ${i + 1}. ${r.code} ${r.name}  ${r.price ?? r.close ?? '-'} (${p})${ai}`);
    });
    lines.push('');
  };
  fmtList('AI 多方精選', investRes?.bullTop30);
  fmtList('AI 空方精選', investRes?.bearTop30);
  fmtList('即時智慧選股 · 多方', investRes?.realtimeBullTop30);
  fmtList('即時智慧選股 · 空方', investRes?.realtimeBearTop30);
  if (investRes?.customConditions?.length) {
    fmtList('條件勾選 · 多方', investRes?.customBullTop30);
    fmtList('條件勾選 · 空方', investRes?.customBearTop30);
  }
  return lines.join('\n');
}

async function exportInvestReportPdf(format = 'pdf') {
  const cfg = getInvestReportPdfCfg();
  const statusEl = document.getElementById('investReportPdfStatusMsg');
  const pdfBtn = document.getElementById('exportInvestReportPdfBtn');
  const htmlBtn = document.getElementById('downloadInvestReportHtmlBtn');
  const textBtn = document.getElementById('copyInvestReportTextBtn');
  const setStatus = (msg, isErr = false) => {
    if (!statusEl) return;
    statusEl.classList.remove('hidden');
    statusEl.className = isErr
      ? 'px-2.5 py-1.5 rounded bg-rose-950/70 border border-rose-500/50 text-rose-200 text-[10.5px]'
      : 'px-2.5 py-1.5 rounded bg-sky-950/60 border border-sky-500/40 text-sky-200 text-[10.5px]';
    statusEl.textContent = msg;
  };

  // 自動端點備援重試：若舊 Tunnel 斷線或 Render 雲端休眠中，自動重新探測最新本機／通道／24H 雲端並重試
  const postWithFailover = async (apiPath, bodyObj, timeoutMs = 95000) => {
    const attempt = async (baseUrl) => {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const r = await fetch(`${baseUrl}${apiPath}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyObj),
          signal: ctrl.signal,
        });
        clearTimeout(tid);
        if (!r.ok && [502, 503, 504].includes(r.status)) {
          throw new Error(`HTTP ${r.status}`);
        }
        return r;
      } catch (e) {
        clearTimeout(tid);
        throw e;
      }
    };
    try {
      return await attempt(state.bridgeUrl);
    } catch (_firstErr) {
      setStatus('原連線暫無回應（可能通道已更換或雲端喚醒中），正在自動切換備援伺服器重試…');
      if (typeof resolveSmartBridgeUrl === 'function') {
        await resolveSmartBridgeUrl();
      }
      return await attempt(state.bridgeUrl);
    }
  };

  if (pdfBtn) pdfBtn.disabled = true;
  if (htmlBtn) htmlBtn.disabled = true;
  if (textBtn) textBtn.disabled = true;
  try {
    // 基準日優先順序：PDF 視窗自訂基準日 > 智慧選股回測日期 > 空白（最新收盤日）
    const effectiveBaseDate = String(cfg.baseDate || state.smartScreener?.backtestDate || '').trim();
    const normDateSlash = effectiveBaseDate ? effectiveBaseDate.replace(/-/g, '/') : '';
    setStatus(`正在抓取${normDateSlash ? `基準日 ${normDateSlash}` : '最新收盤日'}之國際股市、油金、VIX/美債/BTC、匯率、三大法人、台指期未平倉與投資報告資料…`);

    // 同步以相同基準日（或最新收盤日）、深掃上限、條件與輸出檔數重算「智慧選股 → 投資報告」
    let investResForPdf = state.investReportLastResult;
    const sc = state.smartScreener || {};
    const curResDate = String(investResForPdf?.backtestDate || '').trim();
    const wantTopN = Number(cfg.topN) || 30;
    const curResTopN = Number(investResForPdf?.topN || 30);
    const wantScanLimit = [180, 300, 500].includes(Number(sc.scanLimit)) ? Number(sc.scanLimit) : 180;
    const curResScanLimit = Number(investResForPdf?.scanLimit || 180);
    const wantCondSig = [...(sc.conditions || [])].sort().join(',');
    const curResCondSig = [...(investResForPdf?.customConditions || [])].sort().join(',');
    if (!investResForPdf || curResDate !== normDateSlash || curResTopN !== wantTopN || curResScanLimit !== wantScanLimit || curResCondSig !== wantCondSig) {
      const grp = state.xqGroups?.[state.selectedXqGroupIdx] || state.xqGroups?.[0];
      const xqSyms = (grp?.items || []).filter(r => r.kind !== 'header' && r.code).map(r => ({ code: r.code, name: r.name, market: r.market || 'tse' }));
      const wlSyms = (state.watchlist || []).map(s => ({ code: s.code, name: s.name, market: s.market || 'tse' }));
      const curObj = (state.queryHistory || []).find(s => s.code === state.currentStockId)
        || (state.watchlist || []).find(s => s.code === state.currentStockId)
        || (state.stocksIndexList || []).find(s => s.code === state.currentStockId)
        || state.liveQuotesMap[state.currentStockId];
      const curSym = state.currentStockId
        ? [{ code: state.currentStockId, name: (curObj?.name && curObj.name !== state.currentStockId) ? curObj.name : '', market: curObj?.market || state.currentStockMarket || 'tse' }]
        : [];
      const histSyms = (state.queryHistory || []).slice(0, 15).map(s => ({ code: s.code, name: s.name, market: s.market || 'tse' }));
      const seenSym = new Set();
      const repSymbols = [...curSym, ...wlSyms, ...histSyms, ...xqSyms].filter(s => {
        if (!s || !s.code || seenSym.has(s.code)) return false;
        seenSym.add(s.code);
        return true;
      });
      try {
        const invResp = await postWithFailover('/api/smart_screener', {
          mode: 'invest_report',
          mainTimeframe: state.klineTimeframe || '1D',
          scanLimit: wantScanLimit,
          excludeEtf: Boolean(sc.excludeEtf),
          backtestDate: effectiveBaseDate,
          topN: wantTopN,
          conditions: sc.conditions || [],
          matchLogic: sc.matchLogic || 'AND',
          aiOnlyActiveModules: sc.aiOnlyActiveModules !== false,
          aiSensitivity: sc.aiSensitivity || 'normal',
          flagshipCfg: state.flagshipCfg,
          maConfigs: state.maConfigs,
          subSlots: state.subSlots,
          symbols: repSymbols,
          force: true,
        });
        const invJson = await invResp.json();
        if (invResp.ok && invJson && invJson.ok) {
          investResForPdf = invJson;
          if (!effectiveBaseDate || effectiveBaseDate === (sc.backtestDate || '')) {
            state.investReportLastResult = invJson;
            if (sc.mode === 'invest_report') renderInvestReportUI();
          }
        }
      } catch (_invErr) {
        if (!investResForPdf) throw _invErr;
      }
    }

    const chipWin = Number(cfg.chipWindowDays) || 10;
    if (chipWin >= 30) {
      setStatus(`正在抓取${normDateSlash ? `基準日 ${normDateSlash}` : '最新收盤日'}資料與近 ${chipWin} 交易日法人／主力入榜統計（首次下載歷史籌碼約需 20～50 秒，之後自動快取加速）…`);
    }
    let pdfData = null;
    let usedOfflineFallback = false;
    try {
      const resp = await postWithFailover('/api/invest_report_pdf_data', {
        baseDate: effectiveBaseDate,
        excludeEtf: Boolean(state.smartScreener?.excludeEtf),
        excludeWarrants: cfg.excludeWarrants !== false,
        topN: Math.max(10, Math.min(30, wantTopN)),
        chipTopN: Math.max(10, Math.min(100, Number(cfg.chipTopN) || 20)),
        sectorTopK: [3, 5, 10].includes(Number(cfg.sectorTopK)) ? Number(cfg.sectorTopK) : 5,
        chipWindowDays: [10, 20, 30, 60, 100].includes(chipWin) ? chipWin : 10,
      });
      pdfData = await resp.json();
      if (!resp.ok || !pdfData || !pdfData.ok) {
        throw new Error(pdfData?.error || `HTTP ${resp.status}`);
      }
    } catch (pdfErr) {
      if (investResForPdf && investResForPdf.marketReport) {
        usedOfflineFallback = true;
        pdfData = {
          ok: true,
          baseDate: investResForPdf.marketReport.lastDate || normDateSlash || '',
          generatedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
          globalStocks: [],
          commodities: [],
          riskAssets: [],
          fxRates: [],
          institutional: { spot: {}, futures: {} },
          marketMovers: { ok: false, totalScanned: 0, strongSectors: [], weakSectors: [], topGainers20: [], topLosers20: [] },
          chipRankings: { ok: false, instBuy: [], instSell: [], mainBuy: [], mainSell: [] },
        };
      } else {
        throw pdfErr;
      }
    }

    if (format === 'text') {
      const plainTxt = _buildInvestReportPlainText(pdfData, investResForPdf, cfg);
      try {
        await navigator.clipboard.writeText(plainTxt);
        setStatus(`已複製純文字投資報告摘要${usedOfflineFallback ? '（離線精簡模式）' : ''}，可直接貼到 LINE、備忘錄或群組！`);
      } catch (_clipErr) {
        const ta = document.createElement('textarea');
        ta.value = plainTxt;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        setStatus(`已複製純文字投資報告摘要${usedOfflineFallback ? '（離線精簡模式）' : ''}！`);
      }
      return;
    }

    const htmlDoc = buildInvestReportPdfHtml(pdfData, investResForPdf, cfg);
    const fnameDate = String(investResForPdf?.marketReport?.lastDate || pdfData.baseDate || cfg.baseDate || 'latest').replace(/\//g, '-');
    const fname = `台股投資分析報告_${fnameDate}.html`;
    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);

    const triggerDownload = () => {
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    };

    if (format === 'html') {
      triggerDownload();
      setStatus(`已下載離線 A4 報告檔：${fname}${usedOfflineFallback ? '（後端暫時離線，已改以畫面資料產出第 7 項精簡版）' : '（手機／平板直接開啟即可閱讀或列印存 PDF）'}`);
      return;
    }

    // 改用 Blob URL 開啟新分頁，徹底避免手機／平板 Chrome 出現 about:blank 空白分頁
    const win = window.open(blobUrl, '_blank');
    if (win) {
      setStatus(`已開啟 A4 報告預覽分頁${usedOfflineFallback ? '（後端暫時離線，已產出第 7 項精簡版）' : ''}！請點頁面上方「列印 / 另存 A4 PDF」按鈕。`);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
    } else {
      triggerDownload();
      setStatus(`瀏覽器封鎖彈出視窗，已自動改為下載離線檔 ${fname}，開啟後即可閱讀或存成 A4 PDF。`);
    }
  } catch (err) {
    setStatus(`輸出失敗：${err?.message || err}（建議改點「⬇ 下載 HTML」或重新整理網頁重連雲端）`, true);
  } finally {
    if (pdfBtn) pdfBtn.disabled = false;
    if (htmlBtn) htmlBtn.disabled = false;
    if (textBtn) textBtn.disabled = false;
  }
}

async function selectBacktestStockAtDate(code, market, name, isGlobal, asOfDate) {
  try {
    if (typeof onQuoteRowSelect === 'function') {
      await Promise.resolve(onQuoteRowSelect(code, market, name, isGlobal));
    }
    const targetDay = String(asOfDate || '').trim().slice(0, 10);
    if (!targetDay) return;
    // 等待主圖 K 線真正載入「此檔個股」的資料完成（避免誤讀上一檔殘留的 state.klineData）
    for (let t = 0; t < 40; t++) {
      if (state.klineLoadedStockId === code && state.currentStockId === code && Array.isArray(state.klineData) && state.klineData.length) break;
      await new Promise(r => setTimeout(r, 100));
    }
    if (state.klineLoadedStockId !== code || state.currentStockId !== code || !Array.isArray(state.klineData) || !state.klineData.length) return;
    const arr = state.klineData;
    let targetIdx = arr.findIndex(b => String(b?.date || '').slice(0, 10) === targetDay);
    if (targetIdx < 0) {
      for (let i = arr.length - 1; i >= 0; i--) {
        if (String(arr[i]?.date || '').slice(0, 10) <= targetDay) {
          targetIdx = i;
          break;
        }
      }
    }
    if (targetIdx < 0) return;

    // 確保目標回測 K 棒落在可視畫面內
    const visBars = Math.max(20, Number(state.visibleCount || state.visibleBars) || 90);
    const curEnd = Number(state.viewEndIndex) || arr.length;
    const curStart = Math.max(0, curEnd - visBars);
    if (targetIdx < curStart + 3 || targetIdx > curEnd - 2) {
      state.viewEndIndex = Math.min(arr.length, Math.max(visBars, targetIdx + Math.floor(visBars * 0.35)));
    }
    state.chartMode = 'kline';
    state.crosshairEnabled = true;
    state.crosshairLocked = true;
    const item = arr[targetIdx];
    state.crosshairAnchor = { mode: 'kline', date: item.date, fullIdx: targetIdx, pinLatest: false };
    const visStartNow = Math.max(0, (Number(state.viewEndIndex) || arr.length) - visBars);
    state.hoverIndex = Math.max(0, targetIdx - visStartNow);
    if (typeof updateCrosshairButtonUI === 'function') updateCrosshairButtonUI();
    if (typeof renderChart === 'function') renderChart();
    else if (typeof drawChart === 'function') drawChart();
    if (typeof renderSmartScreenerList === 'function') renderSmartScreenerList();
    if (typeof showActionToast === 'function') {
      showActionToast(`已將主圖十字游標定位於回測基準日 ${targetDay}（${code} ${name}）`);
    }
  } catch (_e) {}
}

function getEffectiveScreenerDotSourcePane() {
  const splitCfg = (typeof getSplitPaneCfg === 'function') ? getSplitPaneCfg() : null;
  const panes = Array.isArray(splitCfg?.panes) && splitCfg.panes.length
    ? splitCfg.panes
    : [{ id: 'primary', isPrimary: true, label: '主視窗' }];
  const isSplit = panes.length > 1;
  const primaryTf = state.klineTimeframe || '1D';
  if (!isSplit) {
    return { id: 'primary', label: '主視窗', timeframe: primaryTf, isSplit: false, panes };
  }
  const lampCfg = (typeof getChartTradeLampCfg === 'function') ? getChartTradeLampCfg() : (state.chartTradeLampCfg || {});
  const prefId = String(lampCfg.screenerDotSourcePane || 'primary');
  const matched = panes.find(p => p.id === prefId) || panes[0];
  if (matched.isPrimary || matched.id === 'primary') {
    return { id: 'primary', label: matched.label || '主視窗', timeframe: primaryTf, isSplit: true, panes };
  }
  const rtTf = state._splitPaneRuntimeState?.[matched.id]?.timeframe || matched.timeframe || primaryTf;
  return { id: matched.id, label: matched.label || matched.id, timeframe: rtTf, isSplit: true, panes };
}

function setScreenerDotSourcePane(paneId) {
  const nextId = String(paneId || 'primary').trim() || 'primary';
  if (typeof getChartTradeLampCfg === 'function' && typeof saveChartTradeLampCfg === 'function') {
    const cfg = getChartTradeLampCfg();
    cfg.screenerDotSourcePane = nextId;
    saveChartTradeLampCfg(cfg);
  } else if (state.chartTradeLampCfg) {
    state.chartTradeLampCfg.screenerDotSourcePane = nextId;
  }
  const srcPane = getEffectiveScreenerDotSourcePane();
  renderSmartScreenerList();
  if (typeof fastRefreshScreenerBuyDots === 'function') fastRefreshScreenerBuyDots(true);
  if (typeof showActionToast === 'function') {
    showActionToast(`最佳買點小圓點已切換跟隨：「${srcPane.label}」(${SCREENER_TF_LABELS[srcPane.timeframe] || srcPane.timeframe})`);
  }
}

function buildScreenerBestBuyDotHtml(r, lcOverride = null) {
  const cfg = lcOverride || (typeof getChartTradeLampCfg === 'function' ? getChartTradeLampCfg() : state.chartTradeLampCfg);
  if (!cfg || cfg.enabled === false || cfg.showScreenerDot === false || cfg.showBuy === false) return '';
  const code = String(r?.code || '');
  const srcPane = getEffectiveScreenerDotSourcePane();
  const targetTf = srcPane.timeframe || state.klineTimeframe || '1D';
  const rawResTf = state.screenerLastResult?.timeframe || '';
  const isBt = Boolean(state.screenerLastResult?.backtestDate);

  let liveDec = null;
  if (!isBt && code) {
    if (srcPane.id === 'primary') {
      if (state._liveTradeDecisionByCode) {
        liveDec = state._liveTradeDecisionByCode[`${code}|${targetTf}`] || null;
      }
    } else if (state._liveTradeDecisionByPane?.[srcPane.id]) {
      const pMap = state._liveTradeDecisionByPane[srcPane.id];
      liveDec = pMap[`${code}|${targetTf}`] || null;
    }
  }
  const rawPaneAdv = (!isBt && r?._paneTradeAdvice?.[srcPane.id]) ? r._paneTradeAdvice[srcPane.id] : null;
  const paneRowAdv = (rawPaneAdv && (!rawPaneAdv.tf || rawPaneAdv.tf === targetTf)) ? rawPaneAdv : null;
  const canUseScreenerFallback = isBt || !rawResTf || rawResTf === targetTf;

  const key = String(liveDec?.key ?? paneRowAdv?.tradeAdviceKey ?? (canUseScreenerFallback ? (r?.tradeAdviceKey ?? r?.tradeAdvice?.key ?? '') : ''));
  const score = Number(liveDec?.score ?? paneRowAdv?.tradeAdviceScore ?? (canUseScreenerFallback ? (r?.tradeAdviceScore ?? r?.tradeAdvice?.score) : NaN));
  const scoreGradeLabel = String(liveDec?.scoreGradeLabel ?? paneRowAdv?.tradeAdviceScoreGrade ?? (canUseScreenerFallback ? (r?.tradeAdviceScoreGrade ?? r?.tradeAdvice?.scoreGradeLabel ?? '') : ''));
  const stratTag = String(liveDec?.strategyTag ?? paneRowAdv?.tradeAdviceStrategyTag ?? (canUseScreenerFallback ? (r?.tradeAdviceStrategyTag ?? r?.tradeAdvice?.strategyTag ?? '') : ''));
  const minBuySc = Number.isFinite(Number(cfg.minBuyScore)) ? Number(cfg.minBuyScore) : 60;

  // 若目標視窗已即時計算出精確的圓形霓虹亮燈狀態（liveDec.lampState），100% 直接以該視窗圓燈結果為準
  let isBestBuy = false;
  if (liveDec && typeof liveDec.lampState === 'string') {
    isBestBuy = liveDec.lampState === 'buy';
  } else {
    const isReduceBlocked = scoreGradeLabel === '多方觀察減碼' || scoreGradeLabel === '多方減碼';
    const isStrategyBlocked = stratTag === '動能待正' || stratTag === '濾網';
    const isKdBearDown = Boolean(liveDec?.kdBearDown ?? paneRowAdv?.tradeAdviceKdBearDown ?? (canUseScreenerFallback ? r?.tradeAdviceKdBearDown : false));
    if (isReduceBlocked || isStrategyBlocked || isKdBearDown) return '';
    const allowWatchBuy = cfg.includeWatchInBuy !== false;
    const isWatchBuy = allowWatchBuy && key === 'watch' && Number.isFinite(score) && score >= minBuySc;
    const isReboundBuy = key === 'rebound' && Number.isFinite(score) && score >= minBuySc;
    const isDirectBuy = key === 'buy' && (Number.isFinite(score) ? score >= minBuySc : true);
    isBestBuy = isDirectBuy || isReboundBuy || isWatchBuy;
  }
  if (!isBestBuy) return '';

  const dotSize = Math.max(5, Math.min(14, Number(cfg.screenerDotSize) || 8));
  const dotCol = cfg.screenerDotColor || cfg.buyBgColor || '#dc2626';
  const borderCol = cfg.buyBorderColor || '#ffffff';
  const glowPct = Math.max(0, Math.min(100, Number(cfg.glowIntensity ?? 95))) / 100;
  const shadow = glowPct > 0.01
    ? `0 0 ${Math.round(4 + 6 * glowPct)}px ${dotCol}, 0 0 ${Math.round(2 + 4 * glowPct)}px ${borderCol}`
    : 'none';
  const advLbl = { buy: '買進', rebound: '反彈', watch: '觀望' }[key] || paneRowAdv?.tradeAdviceLabel || r?.tradeAdviceLabel || r?.tradeAdvice?.label || '';
  // 僅當上方「投資建議」真正觸發「買進／反彈」條件時才啟用閃滅；「觀望」狀態不閃爍
  const isAdviceBuyOrRebound = (key === 'buy' || key === 'rebound');
  const dotBlinkOn = cfg.screenerDotBlinkEnabled !== false && isAdviceBuyOrRebound;
  const dotBlinkFreq = Math.max(0.3, Math.min(5.0, Number(cfg.screenerDotBlinkFreq) || 1.2));
  const dotBlinkDur = (1 / dotBlinkFreq).toFixed(3);
  const dotSig = `${srcPane.id}|${targetTf}|${key}|${dotBlinkOn ? dotBlinkDur : '0'}|${dotSize}|${dotCol}|${borderCol}|${Math.round(glowPct * 100)}`;
  const paneHint = `跟隨:${srcPane.label}(${SCREENER_TF_LABELS[targetTf] || targetTf}) · `;
  const tip = `最佳買點亮燈符合（${paneHint}${advLbl} · 評分 ${Number.isFinite(score) ? Math.round(score) : '-'} ≥ ${minBuySc}${dotBlinkOn ? ` · ⚡閃爍 ${dotBlinkFreq.toFixed(1)}次/秒` : ' · 恆亮(投資建議非買進/反彈不閃)'}）\n點上方「●買燈」可切換開關，點「⚙」可自訂顏色／大小／閃爍頻率／門檻`;
  return `<span class="screener-buy-lamp-dot ${dotBlinkOn ? 'screener-dot-blink ' : ''}shrink-0" data-dot-sig="${dotSig}" title="${tip.replace(/"/g, '&quot;')}" style="display:inline-block;width:${dotSize}px;height:${dotSize}px;border-radius:9999px;background-color:${dotCol};border:1px solid ${borderCol};box-shadow:${shadow};"></span>`;
}

let _screenerDotBlinkTimer = null;
let _screenerDotBlinkFreqActive = 0;

function syncScreenerDotBlinkTimer() {
  const cfg = (typeof getChartTradeLampCfg === 'function') ? getChartTradeLampCfg() : state.chartTradeLampCfg;
  const enabled = Boolean(
    cfg &&
    cfg.enabled !== false &&
    cfg.showScreenerDot !== false &&
    cfg.showBuy !== false &&
    cfg.screenerDotBlinkEnabled !== false &&
    state.instCardMode === 'screener'
  );
  const hasBlinkingDot = enabled && Boolean(document.querySelector('.screener-buy-lamp-dot.screener-dot-blink'));
  if (!hasBlinkingDot) {
    if (_screenerDotBlinkTimer) {
      clearInterval(_screenerDotBlinkTimer);
      _screenerDotBlinkTimer = null;
      _screenerDotBlinkFreqActive = 0;
    }
    document.body?.classList.remove('screener-dots-off');
    return;
  }
  const freq = Math.max(0.3, Math.min(5.0, Number(cfg.screenerDotBlinkFreq) || 1.2));
  if (_screenerDotBlinkTimer && Math.abs(_screenerDotBlinkFreqActive - freq) < 0.01) return;
  if (_screenerDotBlinkTimer) clearInterval(_screenerDotBlinkTimer);
  _screenerDotBlinkFreqActive = freq;
  const halfPeriodMs = Math.max(100, Math.round(500 / freq));
  _screenerDotBlinkTimer = setInterval(() => {
    if (document.visibilityState !== 'visible' || document.body.classList.contains('screener-modal-open')) return;
    if (state.instCardMode !== 'screener') {
      syncScreenerDotBlinkTimer();
      return;
    }
    document.body.classList.toggle('screener-dots-off');
  }, halfPeriodMs);
}

function syncScreenerDotForStock(code) {
  if (!code || state.instCardMode !== 'screener') return;
  const slots = document.querySelectorAll(`[data-screener-dot-slot="${CSS.escape(String(code))}"]`);
  if (!slots.length) return;
  const items = state.screenerLastResult?.items || [];
  const row = items.find(x => String(x?.code || '') === String(code)) || { code };
  const nextHtml = buildScreenerBestBuyDotHtml(row);
  const sigMatch = nextHtml.match(/data-dot-sig="([^"]*)"/);
  const nextSig = sigMatch ? sigMatch[1] : '';
  slots.forEach(sl => {
    const curDot = sl.firstElementChild;
    const curSig = curDot ? (curDot.getAttribute('data-dot-sig') || '') : '';
    if (curSig === nextSig) {
      // 狀態與閃爍頻率未變時只更新 tooltip，不重建 DOM 避免閃爍動畫歸零卡頓
      if (curDot && nextHtml) {
        const tipM = nextHtml.match(/title="([^"]*)"/);
        if (tipM) curDot.title = tipM[1].replace(/&quot;/g, '"');
      }
      return;
    }
    sl.innerHTML = nextHtml;
  });
  syncScreenerDotBlinkTimer();
}

function toggleScreenerBestBuyDot() {
  if (typeof getChartTradeLampCfg !== 'function' || typeof updateChartTradeLampField !== 'function') return;
  const cur = getChartTradeLampCfg();
  updateChartTradeLampField('showScreenerDot', cur.showScreenerDot === false);
  syncScreenerDotBlinkTimer();
}

function renderSmartScreenerList() {
  const listEl = document.getElementById('smartScreenerList');
  const statusEl = document.getElementById('screenerStatusBar');
  const btBanner = document.getElementById('screenerBacktestBanner');
  if (!listEl) return;
  const sc = state.smartScreener;
  if (sc?.mode === 'invest_report') return;
  const res = state.screenerLastResult;
  if (!res) {
    if (btBanner) btBanner.classList.add('hidden');
    listEl.innerHTML = '<div class="text-center text-terminal-muted py-6 text-[11px]">點擊「掃描」開始分析</div>';
    return;
  }

  const isBt = Boolean(res.backtestDate);
  const hasCustomBtEnd = Boolean(res.backtestEndDate || sc.backtestEndDate);
  if (isBt && !hasCustomBtEnd && Array.isArray(res.items) && res.items.length) {
    // 確保「回測日期 → 驗證日期」一律以最新一根 K 線收盤價（主圖 K 線或最新即時/收盤報價）同步重算漲跌%、總勝率與均報
    let btUpdated = false;
    const isDailyLike = ['1D', '1W', '1M'].includes(res.timeframe || '1D');
    const curLastBar = (state.klineData && state.klineData.length)
      ? state.klineData[state.klineData.length - 1]
      : null;

    for (const r of res.items) {
      const bt = r.backtest;
      if (!bt || !(Number(bt.entryPrice) > 0)) continue;
      const isGlobal = r.market === 'global';
      const liveQ = isGlobal ? state.globalQuotesMap[r.code] : state.liveQuotesMap[r.code];
      let nextPx = null;
      let nextDate = null;

      if (
        r.code === state.currentStockId &&
        state.klineLoadedStockId === r.code &&
        curLastBar &&
        Number(curLastBar.close) > 0 &&
        String(curLastBar.date || '') >= String(bt.latestDate || '') &&
        (!isDailyLike || String(state.klineTimeframe || '1D') === (res.timeframe || '1D'))
      ) {
        nextPx = Number(curLastBar.close);
        nextDate = String(curLastBar.date);
      } else if (liveQ && Number(liveQ.price) > 0) {
        const qDate = String(liveQ.date || '').slice(0, 10);
        const btDateDay = String(bt.latestDate || bt.asOfDate || '').slice(0, 10);
        if (qDate && qDate >= btDateDay && qDate > String(bt.asOfDate || '').slice(0, 10)) {
          nextPx = Number(liveQ.price);
          nextDate = isDailyLike ? qDate : `${qDate}${liveQ.time ? ' ' + String(liveQ.time).slice(0, 5) : ''}`;
        }
      }

      if (nextPx !== null && (Math.abs(nextPx - Number(bt.latestPrice || 0)) > 1e-6 || (nextDate && nextDate > String(bt.latestDate || '')))) {
        const entryPx = Number(bt.entryPrice);
        const sign = bt.direction === 'short' ? -1 : 1;
        bt.latestPrice = nextPx;
        if (nextDate) bt.latestDate = nextDate;
        bt.rawRetLatest = Number((((nextPx - entryPx) / entryPx) * 100).toFixed(2));
        bt.dirRetLatest = Number((bt.rawRetLatest * sign).toFixed(2));
        bt.isWin = bt.dirRetLatest > 0;
        btUpdated = true;
      }
    }

    if (btUpdated && res.backtestSummary) {
      const s = res.backtestSummary;
      const evalRows = res.items.filter(x => x.backtest && x.backtest.dirRetLatest != null);
      if (evalRows.length) {
        const agg = (arr) => {
          const vals = arr.map(x => Number(x.backtest.dirRetLatest)).filter(v => Number.isFinite(v));
          if (!vals.length) return { cnt: 0, wins: 0, wr: null, avg: null };
          const wins = vals.filter(v => v > 0).length;
          return {
            cnt: vals.length,
            wins,
            wr: Number(((wins / vals.length) * 100).toFixed(1)),
            avg: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)),
          };
        };
        const allA = agg(evalRows);
        const longA = agg(evalRows.filter(x => x.backtest.direction === 'long'));
        const shortA = agg(evalRows.filter(x => x.backtest.direction === 'short'));
        s.evaluatedCount = allA.cnt;
        s.latestWinCount = allA.wins;
        s.latestLossCount = Math.max(0, allA.cnt - allA.wins);
        s.latestWinRate = allA.wr;
        s.avgDirRetLatest = allA.avg;
        const rawVals = evalRows.map(x => Number(x.backtest.rawRetLatest)).filter(v => Number.isFinite(v));
        if (rawVals.length) {
          s.avgRawRetLatest = Number((rawVals.reduce((a, b) => a + b, 0) / rawVals.length).toFixed(2));
        }
        s.longEvalCount = longA.cnt;
        s.longWinRate = longA.wr;
        s.longAvgRet = longA.avg;
        s.shortEvalCount = shortA.cnt;
        s.shortWinRate = shortA.wr;
        s.shortAvgRet = shortA.avg;
        const bestR = evalRows.reduce((a, b) => (Number(b.backtest.dirRetLatest) > Number(a.backtest.dirRetLatest) ? b : a), evalRows[0]);
        const worstR = evalRows.reduce((a, b) => (Number(b.backtest.dirRetLatest) < Number(a.backtest.dirRetLatest) ? b : a), evalRows[0]);
        s.bestPick = { code: bestR.code, name: bestR.name, direction: bestR.backtest.direction, dirRetPct: bestR.backtest.dirRetLatest };
        s.worstPick = { code: worstR.code, name: worstR.name, direction: worstR.backtest.direction, dirRetPct: worstR.backtest.dirRetLatest };
        s.latestRefDate = evalRows.reduce((mx, x) => {
          const d = String(x.backtest.latestDate || '');
          return d > mx ? d : mx;
        }, String(s.latestRefDate || ''));
        if (s.benchmarkRetLatest != null && Number.isFinite(Number(s.benchmarkRetLatest))) {
          const bmRet = Number(s.benchmarkRetLatest);
          let beatCnt = 0;
          let sumAlpha = 0;
          evalRows.forEach(x => {
            const sd = x.backtest.direction === 'short' ? -1 : 1;
            const av = Number(x.backtest.dirRetLatest) - bmRet * sd;
            sumAlpha += av;
            if (av > 0) beatCnt++;
          });
          s.alphaLatest = Number((sumAlpha / evalRows.length).toFixed(2));
          s.beatBenchmarkRate = Number(((beatCnt / evalRows.length) * 100).toFixed(1));
        }
      }
    }
  }
  const btSum = res.backtestSummary || null;

  const condList = sc.conditions || [];
  const chips = condList.map(k => `
    <span class="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
      <span>${SCREENER_COND_LABEL_MAP[k] || k}</span>
      <button type="button" onclick="removeScreenerConditionChip('${k}')" class="hover:text-white ml-0.5 cursor-pointer">×</button>
    </span>
  `).join('');

  if (statusEl) {
    const modFull = (res.activeModulesSummary || []).join('、');
    const rtDirTxt = sc.realtimeDir === 'trade_advice'
      ? '即時建議'
      : (sc.realtimeDir === 'sell' ? '賣出' : (sc.realtimeDir === 'both' ? '多空' : '買進'));
    const modeTxt = sc.mode === 'ai_buy'
      ? 'AI買進'
      : (sc.mode === 'ai_sell'
        ? 'AI賣出'
        : (sc.mode === 'realtime_ai' ? `⚡即時(${rtDirTxt})` : `${sc.matchLogic || 'AND'}條件`));
    const resTfLbl = res.timeframeLabel || SCREENER_TF_LABELS[res.timeframe || sc.timeframe || '1D'] || '日K';
    const updTxt = res.updatedAt ? ` · ${res.updatedAt}` : '';
    const btBadge = isBt ? `<span class="px-1 py-0 rounded bg-violet-500/25 text-violet-200 border border-violet-400/50 font-mono font-semibold">回測:${res.backtestDate}</span>` : '';
    const mtfBadge = (res.mtfProtectEnabled && res.mtfProtectTfLabel)
      ? `<span class="px-1 py-0 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 font-mono font-semibold" title="長線保護短線已啟用：初篩 ${res.mtfBaseCount ?? res.matchedCount} 檔 → ${res.mtfProtectTfLabel} 同步達標 ${res.matchedCount} 檔">🛡${res.mtfProtectTfLabel}同步</span>`
      : '';
    const condSummaryBtn = condList.length
      ? `<button type="button" onclick="toggleScreenerCondChipsExpand()" title="點擊展開／收合已套用的 ${condList.length} 項條件標籤" class="inline-flex items-center gap-1 px-1.5 py-0 rounded border font-medium cursor-pointer transition-colors ${_screenerCondChipsExpanded ? 'bg-sky-500/25 border-sky-400 text-sky-200' : 'bg-sky-500/10 border-sky-500/35 text-sky-300 hover:border-sky-400'}">已套用 ${condList.length} 項條件 ${_screenerCondChipsExpanded ? '▴' : '▾'}</button>`
      : '';
    const metaTip = `週期: ${resTfLbl} | 耗時: ${res.elapsedMs}ms | 採計模組: ${modFull || '預設'}`;
    statusEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-1 w-full" title="${metaTip.replace(/"/g, '&quot;')}">
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          ${btBadge}
          ${mtfBadge}
          <span class="text-slate-300 font-mono">符合 <b class="text-amber-300">${res.matchedCount}</b> / ${res.scannedCount} 檔<span class="text-slate-500">${updTxt}</span></span>
          <span class="text-slate-500 text-[9.5px]">${modeTxt}</span>
        </div>
        ${condSummaryBtn}
      </div>
      ${(_screenerCondChipsExpanded && chips) ? `<div class="flex flex-wrap items-center gap-1 w-full pt-1 mt-0.5 border-t border-terminal-border/60">${chips}</div>` : ''}
    `;
  }

  if (btBanner) {
    if (isBt && btSum) {
      const u = btSum.horizonUnit || '日';
      const fmtPct = (v) => (v == null ? '-' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
      const fmtWr = (v) => (v == null ? '-' : `${Number(v).toFixed(1)}%`);
      const wr = btSum.latestWinRate;
      const avg = btSum.avgDirRetLatest;
      const wrCls = wr == null ? 'text-slate-300' : (wr >= 55 ? 'text-rose-300' : (wr >= 45 ? 'text-amber-300' : 'text-emerald-300'));
      const avgCls = avg == null ? 'text-slate-300' : (avg >= 0 ? 'text-rose-300' : 'text-emerald-300');
      const refTxt = btSum.latestRefDate ? `${btSum.latestRefDate}` : '無後續K棒';
      const curEndIso = String(sc.backtestEndDate || res.backtestEndDate || '').trim().replace(/\//g, '-');
      const curStartIso = String(sc.backtestDate || res.backtestDate || '').trim().replace(/\//g, '-');
      const endLineCfg = getBacktestEndLineCfg();
      const endPickerHtml = `
        <span class="inline-flex flex-wrap items-center gap-1">
          <span class="text-violet-300">→ 驗證至</span>
          <input type="date" value="${curEndIso}" min="${curStartIso}" onchange="setSmartScreenerBacktestEndDate(this.value)" title="自訂回測驗證截止日（空白＝預設最新開盤日）" class="bg-slate-900/90 border border-violet-400/55 rounded px-1 py-0 text-[10px] text-amber-200 font-mono cursor-pointer focus:outline-none focus:border-amber-400" style="color-scheme:dark;height:19px;" />
          <span class="text-[10px] text-slate-300" title="實際驗證收盤交易日">(${refTxt}${curEndIso ? '' : '·最新'})</span>
          ${curEndIso ? `<button type="button" onclick="setSmartScreenerBacktestEndDate('')" title="清除自訂截止日，恢復預設最新開盤日" class="px-1 py-0 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 text-[9.5px] cursor-pointer">最新</button>` : ''}
          <button type="button" onclick="toggleBacktestEndLineEnabled()" title="開啟／關閉主圖「驗證至」垂直軸線" class="px-1.5 py-0 rounded border text-[9.5px] font-semibold cursor-pointer ${endLineCfg.enabled ? 'bg-amber-500/20 border-amber-400/70 text-amber-200' : 'bg-slate-900/80 border-slate-600 text-slate-400'}">│軸線:${endLineCfg.enabled ? '開' : '關'}</button>
          <button type="button" onclick="toggleBacktestEndLineStylePanel()" title="設定「驗證至」垂直軸線顏色／樣式／粗細" class="px-1 py-0 rounded border text-[9.5px] cursor-pointer ${_btEndLineStyleOpen ? 'bg-sky-500/25 border-sky-400 text-sky-200' : 'bg-slate-900/80 border-slate-600/80 text-slate-300 hover:text-white'}">⚙</button>
        </span>`;
      const endLinePanelHtml = _btEndLineStyleOpen
        ? `<div class="mt-1 px-2 py-1.5 rounded bg-slate-950/90 border border-amber-500/40 flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-200">
            <label class="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" ${endLineCfg.enabled ? 'checked' : ''} onchange="updateBacktestEndLineField('enabled', this.checked)" class="accent-amber-400 cursor-pointer" />
              <span class="text-amber-200 font-semibold">顯示驗證至軸線</span>
            </label>
            <label class="inline-flex items-center gap-1">
              <span class="text-slate-400">顏色</span>
              <input type="color" value="${endLineCfg.color}" oninput="updateBacktestEndLineField('color', this.value)" class="w-5 h-4 p-0 border-0 bg-transparent cursor-pointer" />
            </label>
            <label class="inline-flex items-center gap-1">
              <span class="text-slate-400">樣式</span>
              <select onchange="updateBacktestEndLineField('lineStyle', this.value)" class="bg-slate-900 border border-slate-600 rounded px-1 py-0.5 text-[10px] text-white cursor-pointer">
                <option value="solid" ${endLineCfg.lineStyle === 'solid' ? 'selected' : ''}>實線</option>
                <option value="dashed" ${endLineCfg.lineStyle === 'dashed' ? 'selected' : ''}>虛線</option>
                <option value="dotted" ${endLineCfg.lineStyle === 'dotted' ? 'selected' : ''}>點線</option>
              </select>
            </label>
            <label class="inline-flex items-center gap-1">
              <span class="text-slate-400">粗細</span>
              <input type="range" min="1" max="5" step="0.5" value="${endLineCfg.lineWidth}" oninput="updateBacktestEndLineField('lineWidth', this.value)" class="w-16 accent-amber-400 cursor-pointer" />
              <span class="text-amber-200 w-6">${Number(endLineCfg.lineWidth).toFixed(1)}</span>
            </label>
            <button type="button" onclick="resetBacktestEndLineCfg()" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-[9.5px] cursor-pointer">↺ 預設</button>
          </div>`
        : '';
      const _renderPickBtn = (pickObj, prefix, colorCls) => {
        if (!pickObj || !pickObj.code) return '';
        const rowMatch = (res.items || []).find(x => x.code === pickObj.code);
        const pMkt = rowMatch?.market || 'tse';
        const pIsGlobal = pMkt === 'global';
        const pName = String(pickObj.name || rowMatch?.name || pickObj.code);
        const safePName = pName.replace(/'/g, "\\'");
        const safeAsOf = String(rowMatch?.backtest?.asOfDate || btSum.backtestDate || '').replace(/'/g, '');
        return `<button type="button" onclick="selectBacktestStockAtDate('${pickObj.code}', '${pMkt}', '${safePName}', ${pIsGlobal}, '${safeAsOf}')" title="點擊切換主圖檢視 ${pickObj.code} ${pName}（自動鎖定回測基準日）" class="${colorCls} hover:underline cursor-pointer font-mono text-left">${prefix} ${pickObj.code}${pName} (${fmtPct(pickObj.dirRetPct)})</button>`;
      };
      const bestHtml = _renderPickBtn(btSum.bestPick, '最佳', 'text-rose-300 hover:text-rose-200');
      const worstHtml = _renderPickBtn(btSum.worstPick, '最弱', 'text-emerald-300 hover:text-emerald-200');
      const hasBm = btSum.benchmarkRetLatest != null;
      const bmCls = hasBm && btSum.benchmarkRetLatest >= 0 ? 'text-rose-300' : 'text-emerald-300';
      const alphaCls = btSum.alphaLatest != null && btSum.alphaLatest >= 0 ? 'text-amber-300' : 'text-emerald-300';
      const bmRowHtml = (hasBm || btSum.touchedProfit2Rate != null)
        ? `<div class="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] font-mono tabular-nums text-slate-300">
            ${hasBm ? `<span>同期大盤 <b class="${bmCls}">${fmtPct(btSum.benchmarkRetLatest)}</b></span>` : ''}
            ${btSum.alphaLatest != null ? `<span>超額Alpha <b class="${alphaCls}">${fmtPct(btSum.alphaLatest)}</b></span>` : ''}
            ${btSum.beatBenchmarkRate != null ? `<span>勝大盤 <b class="${btSum.beatBenchmarkRate >= 50 ? 'text-amber-300' : 'text-slate-300'}">${fmtWr(btSum.beatBenchmarkRate)}</b></span>` : ''}
            ${btSum.touchedProfit2Rate != null ? `<span class="text-slate-400">曾獲利≥2%: <b class="text-sky-300">${fmtWr(btSum.touchedProfit2Rate)}</b>${btSum.avgMaxFavPct != null ? ` (均高${fmtPct(btSum.avgMaxFavPct)})` : ''}</span>` : ''}
          </div>`
        : '';
      btBanner.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-1.5 font-mono tabular-nums">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-bold text-violet-200">回測 ${btSum.backtestDate}</span>
            ${endPickerHtml}
            <span class="px-1.5 py-0.2 rounded bg-slate-900/90 border border-violet-400/40">總勝率 <b class="${wrCls}">${fmtWr(wr)}</b> <span class="text-[9.5px] text-slate-400">(${btSum.latestWinCount ?? 0}勝/${btSum.latestLossCount ?? 0}敗)</span></span>
            <span>均報 <b class="${avgCls}">${fmtPct(avg)}</b></span>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-[10px] text-slate-300">
            <span>+1${u}:<b>${fmtWr(btSum.d1WinRate)}</b>(${fmtPct(btSum.d1AvgRet)})</span>
            <span>+3${u}:<b>${fmtWr(btSum.d3WinRate)}</b>(${fmtPct(btSum.d3AvgRet)})</span>
            <span>+5${u}:<b>${fmtWr(btSum.d5WinRate)}</b>(${fmtPct(btSum.d5AvgRet)})</span>
            ${btSum.longEvalCount ? `<span class="text-rose-300">多${btSum.longEvalCount}檔:${fmtWr(btSum.longWinRate)}</span>` : ''}
            ${btSum.shortEvalCount ? `<span class="text-emerald-300">空${btSum.shortEvalCount}檔:${fmtWr(btSum.shortWinRate)}</span>` : ''}
          </div>
        </div>
        ${endLinePanelHtml}
        ${bmRowHtml}
        ${(bestHtml || worstHtml) ? `<div class="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[9.5px] font-mono text-slate-400">${bestHtml}${worstHtml}</div>` : ''}
      `;
      btBanner.classList.remove('hidden');
    } else {
      btBanner.classList.add('hidden');
    }
  }

  const rawItems = res.items || [];
  const sortMode = sc?.sortBy || 'default';
  const getEffPct = (x) => {
    if (isBt && x.backtest && x.backtest.dirRetLatest != null) return Number(x.backtest.dirRetLatest);
    return Number(x.changePct ?? 0);
  };
  const getEffPrice = (x) => {
    if (isBt && x.backtest && Number(x.backtest.latestPrice) > 0) return Number(x.backtest.latestPrice);
    const lq = x.market === 'global' ? state.globalQuotesMap[x.code] : state.liveQuotesMap[x.code];
    if (!isBt && lq && Number(lq.price) > 0) return Number(lq.price);
    return Number(x.price || 0);
  };
  const getEffAmt = (x) => Number(x.price || 0) * Number(x.volume || 0);
  const items = (sortMode === 'default' || rawItems.length <= 1)
    ? rawItems
    : [...rawItems].sort((a, b) => {
        if (sortMode === 'ai_desc') return (Number(b.aiScore || 0) - Number(a.aiScore || 0)) || (Number(b.volume || 0) - Number(a.volume || 0));
        if (sortMode === 'ai_asc') return (Number(a.aiScore || 0) - Number(b.aiScore || 0)) || (Number(b.volume || 0) - Number(a.volume || 0));
        if (sortMode === 'pct_desc') return (getEffPct(b) - getEffPct(a)) || (Number(b.volume || 0) - Number(a.volume || 0));
        if (sortMode === 'pct_asc') return (getEffPct(a) - getEffPct(b)) || (Number(b.volume || 0) - Number(a.volume || 0));
        if (sortMode === 'price_desc') return (getEffPrice(b) - getEffPrice(a)) || (getEffPct(b) - getEffPct(a));
        if (sortMode === 'price_asc') return (getEffPrice(a) - getEffPrice(b)) || (getEffPct(b) - getEffPct(a));
        if (sortMode === 'vol_desc') return (Number(b.volume || 0) - Number(a.volume || 0)) || (Number(b.aiScore || 0) - Number(a.aiScore || 0));
        if (sortMode === 'amt_desc') return (getEffAmt(b) - getEffAmt(a)) || (Number(b.aiScore || 0) - Number(a.aiScore || 0));
        if (sortMode === 'cond_desc') return (Number(b.matchedCount || 0) - Number(a.matchedCount || 0)) || (Number(b.aiScore || 0) - Number(a.aiScore || 0));
        if (sortMode === 'advice_desc') {
          const rankK = (k) => (k === 'buy' ? 0 : (k === 'rebound' ? 1 : (k === 'watch' ? 2 : 3)));
          return (rankK(a.tradeAdviceKey) - rankK(b.tradeAdviceKey))
            || (Number(b.tradeAdviceScore || 0) - Number(a.tradeAdviceScore || 0))
            || (Number(b.aiScore || 0) - Number(a.aiScore || 0));
        }
        if (sortMode === 'code_asc') return String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });
        if (sortMode === 'code_desc') return String(b.code || '').localeCompare(String(a.code || ''), undefined, { numeric: true });
        return 0;
      });
  if (!items.length) {
    const emptyMsg = isBt
      ? `回測日期 ${res.backtestDate}（${res.timeframeLabel || ''}）無完全符合條件之標的；若為分K回測請選擇近 5~30 個交易日內日期。`
      : '目前沒有完全符合條件的標的，可嘗試放寬條件或切換標的範圍';
    listEl.innerHTML = `<div class="text-center text-terminal-muted py-6 text-[11px]">${emptyMsg}</div>`;
    return;
  }

  const prevScrollTop = listEl.scrollTop;
  const uUnit = btSum?.horizonUnit || '日';
  const showTradeAdviceCol = sc.mode === 'realtime_ai' || items.some(x => x.tradeAdviceKey);
  const isCondPickOr = (sc.mode === 'custom') && String(res.matchLogic || sc.matchLogic || 'AND').toUpperCase() === 'OR';
  const totalCondCnt = Number(res.selectedCount ?? (sc.conditions?.length || 0));
  const renderOrHitBadge = (r) => {
    if (!isCondPickOr || totalCondCnt <= 0) return '';
    const hitCnt = Number.isFinite(Number(r.matchedCount))
      ? Number(r.matchedCount)
      : (Array.isArray(r.matchedConditions) ? r.matchedConditions.length : 0);
    const tip = `OR條件勾選 ${totalCondCnt} 項 · 命中 ${hitCnt} 項 · 累計 ${hitCnt} 分（命中 1 項計 1 分）`;
    return `<span data-style-group="sc-or-hit" data-style-label="智慧選股 · OR命中分數" title="${tip}" class="px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 font-mono text-[9.5px] font-bold shrink-0 tabular-nums">命中${hitCnt}/${totalCondCnt}·${hitCnt}分</span>`;
  };
  const renderTradeAdvicePill = (r) => {
    const k = String(r.tradeAdviceKey || '');
    if (!k) return '';
    const lbl = r.tradeAdviceLabel || { buy: '買進', rebound: '反彈', sell: '賣出', watch: '觀望', flat: '空手', clear: '出清' }[k] || '觀望';
    const clsMap = {
      buy: 'bg-red-600/90 text-white border-white/80 shadow-[0_0_6px_rgba(220,38,38,0.5)]',
      rebound: 'bg-sky-600/90 text-white border-white/80 shadow-[0_0_6px_rgba(2,132,199,0.5)]',
      sell: 'bg-emerald-600/90 text-white border-white/80',
      clear: 'bg-emerald-950 text-white border-white/75',
      watch: 'bg-yellow-400/90 text-blue-800 border-white/80',
      flat: 'bg-white/95 text-slate-900 border-emerald-500',
    };
    const pillCls = clsMap[k] || clsMap.watch;
    const trigTime = String(r.tradeAdviceTriggerTime || (String(r.lastDate || '').length >= 16 ? String(r.lastDate).slice(5, 16) : String(r.lastDate || '').slice(5, 10)) || '').trim();
    const tip = `${lbl}（評分 ${r.tradeAdviceScore ?? '-'} · 觸發 ${trigTime || '-'}）${r.tradeAdviceReason ? '：' + r.tradeAdviceReason : ''}\n雙擊滑鼠左鍵開啟此股觸發紀錄視窗`;
    return `
      <span title="${tip.replace(/"/g, '&quot;')}" class="inline-flex flex-col items-end leading-none shrink-0">
        <span data-style-group="sc-advice-pill" data-style-label="智慧選股 · 即時建議徽章" class="px-1.5 py-0.2 rounded border text-[9.5px] font-extrabold leading-tight ${pillCls}">${lbl}</span>
        ${trigTime ? `<span data-style-group="sc-trigger-time" data-style-label="智慧選股 · 觸發日期/時間" class="text-[8.5px] font-mono text-slate-400 mt-0.5 tabular-nums">${trigTime}</span>` : ''}
      </span>`;
  };
  const sortPillCls = (active) => active
    ? 'px-1.5 py-0 rounded bg-amber-500/25 border border-amber-400/70 text-amber-200 font-bold cursor-pointer'
    : 'px-1.5 py-0 rounded bg-slate-900/80 border border-slate-700/80 text-slate-400 hover:text-white hover:border-slate-500 cursor-pointer';
  const codeArrow = sortMode === 'code_asc' ? '↑' : (sortMode === 'code_desc' ? '↓' : '');
  const pctArrow = sortMode === 'pct_desc' ? '↓' : (sortMode === 'pct_asc' ? '↑' : '');
  const pxArrow = sortMode === 'price_desc' ? '↓' : (sortMode === 'price_asc' ? '↑' : '');
  const lampCfgSc = (typeof getChartTradeLampCfg === 'function') ? getChartTradeLampCfg() : (state.chartTradeLampCfg || {});
  const scDotOn = lampCfgSc.enabled !== false && lampCfgSc.showScreenerDot !== false && lampCfgSc.showBuy !== false;
  const scDotCol = lampCfgSc.screenerDotColor || lampCfgSc.buyBgColor || '#dc2626';
  const dotSrcPane = getEffectiveScreenerDotSourcePane();
  const dotPaneSelHtml = dotSrcPane.isSplit
    ? `<select onchange="setScreenerDotSourcePane(this.value)" title="選擇「最佳買點亮燈」小圓點要跟隨哪一個視窗（單一視窗時自動以主視窗為主）" class="bg-slate-900/95 text-sky-200 border-l border-current/25 px-1 py-0 text-[9.5px] font-mono cursor-pointer outline-none">${dotSrcPane.panes.map(p => `<option value="${p.id}" ${p.id === dotSrcPane.id ? 'selected' : ''}>${p.label || (p.isPrimary ? '主視窗' : p.id)}</option>`).join('')}</select>`
    : '';
  const isFullRowTags = _screenerRowTagsMode === 'full';
  const headerBarHtml = `
    <div class="sticky top-0 z-10 -mx-1.5 flex flex-wrap items-center justify-between gap-1 px-2 py-1 text-[9.5px] font-mono text-slate-400 bg-[#0e131e] border-b border-terminal-border/90">
      <div class="flex flex-wrap items-center gap-1">
        <span class="text-slate-500">排序:</span>
        <button type="button" onclick="setSmartScreenerSortBy('default')" class="${sortPillCls(sortMode === 'default')}">預設</button>
        <button type="button" onclick="toggleSmartScreenerQuickSort('code')" title="依股號 小→大 / 大→小 切換" class="${sortPillCls(sortMode === 'code_asc' || sortMode === 'code_desc')}">股號${codeArrow}</button>
        <button type="button" onclick="toggleSmartScreenerQuickSort('pct')" title="依${isBt ? '區間獲利%' : '當日漲幅%'}正負大小 高→低 / 低→高 切換" class="${sortPillCls(sortMode === 'pct_desc' || sortMode === 'pct_asc')}">${isBt ? '獲利%' : '漲幅%'}${pctArrow}</button>
        <button type="button" onclick="toggleSmartScreenerQuickSort('price')" title="依股價 高→低 / 低→高 切換" class="${sortPillCls(sortMode === 'price_desc' || sortMode === 'price_asc')}">股價${pxArrow}</button>
        <span class="inline-flex items-center rounded border overflow-hidden ml-0.5 ${scDotOn ? 'border-rose-400/60 bg-rose-500/15 text-rose-200' : 'border-slate-700 bg-slate-900/80 text-slate-400'}">
          <button type="button" onclick="toggleScreenerBestBuyDot()" title="切換股號前方「最佳買點亮燈」小圓點顯示開／關" class="inline-flex items-center gap-1 px-1.5 py-0 cursor-pointer hover:text-white">
            <span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${scDotOn ? scDotCol : '#64748b'};${scDotOn ? `box-shadow:0 0 5px ${scDotCol};` : ''}"></span>
            <span>買燈:${scDotOn ? '開' : '關'}</span>
          </button>
          ${dotPaneSelHtml}
          <button type="button" onclick="openChartTradeLampSettings()" title="調整最佳買點亮燈條件、門檻與小圓點顏色／大小" class="px-1 py-0 border-l border-current/25 hover:bg-slate-700/70 cursor-pointer">⚙</button>
        </span>
        <button type="button" onclick="toggleScreenerRowTagsMode()" title="切換個股列條件標籤：簡（只顯示3K型態、單屏可看更多檔）／全（展開全部條件膠囊）" class="px-1.5 py-0 rounded border cursor-pointer ${isFullRowTags ? 'bg-sky-500/20 border-sky-400/60 text-sky-200' : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-white'}">標籤:${isFullRowTags ? '全' : '簡'}</button>
        <button type="button" onclick="if(typeof openSelectedStockRowStyleModal==='function') openSelectedStockRowStyleModal()" title="自訂點擊選取個股的反色底色與外框樣式（全報價與選股清單通用）" class="px-1.5 py-0 rounded border border-amber-500/45 bg-amber-500/10 text-amber-200 hover:bg-amber-500/25 cursor-pointer">✨反色</button>
      </div>
      ${(showTradeAdviceCol && !isBt) ? '<span class="text-cyan-300/85 text-[9px]">雙擊看紀錄</span>' : `<span class="text-slate-500 text-[9px]">共 ${items.length} 檔</span>`}
    </div>`;
  listEl.innerHTML = headerBarHtml + items.map(r => {
    const isCurrent = state.currentStockId === r.code;
    const safeName = (r.name || r.code).replace(/'/g, "\\'");
    const isGlobal = r.market === 'global';
    const aiCls = r.aiScore > 0
      ? (r.aiAction === 'strong_buy' ? 'bg-rose-500/12 text-rose-300 border-rose-500/40' : 'bg-rose-500/8 text-rose-300/90 border-rose-500/25')
      : (r.aiScore < 0
        ? (r.aiAction === 'strong_sell' ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/40' : 'bg-emerald-500/8 text-emerald-300/90 border-emerald-500/25')
        : 'bg-slate-800/80 text-slate-400 border-slate-700');
    const aiShortLbl = r.aiAction === 'strong_buy' ? '強買' : (r.aiAction === 'buy' ? '買進' : (r.aiAction === 'strong_sell' ? '強賣' : (r.aiAction === 'sell' ? '賣出' : (r.aiLabel || '觀望'))));
    const scoreStr = r.aiScore > 0 ? `+${r.aiScore}` : `${r.aiScore}`;
    const tagList = (r.matchedConditions && r.matchedConditions.length ? r.matchedConditions : (r.aiScore >= 0 ? r.bullTags : r.bearTags) || []).slice(0, 4);
    const tagsHtml = isFullRowTags
      ? tagList.map(t => `<span data-style-group="sc-cond-tag" data-style-label="智慧選股 · 條件標籤" class="px-1 py-0 rounded bg-slate-800/90 text-slate-300 text-[9px] truncate max-w-[96px]">${t}</span>`).join('')
      : '';

    if (isBt && r.backtest) {
      const bt = r.backtest;
      const dec = getPriceDecimals(r.code, bt.entryPrice);
      const isLong = bt.direction === 'long';
      const asOfShort = String(bt.asOfDate || '').slice(5, 10);
      const dirBadge = isLong
        ? `<span class="px-1 py-0 rounded bg-rose-500/25 text-rose-200 border border-rose-500/45 text-[9px] font-bold shrink-0" title="以 ${bt.asOfDate} 收盤資料判定多方">${asOfShort ? asOfShort + '判多' : '多'}</span>`
        : `<span class="px-1 py-0 rounded bg-emerald-500/25 text-emerald-200 border border-emerald-500/45 text-[9px] font-bold shrink-0" title="以 ${bt.asOfDate} 收盤資料判定空方">${asOfShort ? asOfShort + '判空' : '空'}</span>`;
      const winBadge = bt.isWin === true
        ? '<span class="px-1 py-0 rounded bg-rose-500/30 text-rose-200 border border-rose-400/60 text-[9px] font-bold shrink-0">勝</span>'
        : (bt.isWin === false
          ? '<span class="px-1 py-0 rounded bg-emerald-500/25 text-emerald-200 border border-emerald-400/50 text-[9px] font-bold shrink-0">敗</span>'
          : '<span class="px-1 py-0 rounded bg-slate-800 text-slate-400 text-[9px] shrink-0">待驗</span>');
      const entryPx = Number(bt.entryPrice);
      const endPx = Number(bt.latestPrice);
      const hasValidEnd = Number.isFinite(entryPx) && entryPx > 0 && Number.isFinite(endPx) && endPx > 0 && Number(bt.barsAfter || 0) > 0;
      const priceDiff = hasValidEnd ? (endPx - entryPx) : null;
      const diffCls = priceDiff == null ? 'text-slate-400' : (priceDiff > 0 ? 'text-terminal-up font-bold' : (priceDiff < 0 ? 'text-terminal-down font-bold' : 'text-slate-300 font-bold'));
      const diffTxt = priceDiff == null ? '' : `${priceDiff > 0 ? '+' : ''}${fmtNum(priceDiff, dec)}`;
      const dRet = hasValidEnd
        ? (bt.dirRetLatest != null ? Number(bt.dirRetLatest) : Number((((endPx - entryPx) / entryPx) * 100 * (isLong ? 1 : -1)).toFixed(2)))
        : null;
      const dRetCls = dRet == null ? 'text-slate-400' : (dRet > 0 ? 'text-terminal-up' : (dRet < 0 ? 'text-terminal-down' : 'text-slate-300'));
      const fmtMini = (v) => (v == null ? '-' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(1)}%`);
      const safeAsOf = String(bt.asOfDate || '').replace(/'/g, '');
      return `
        <div onclick="selectBacktestStockAtDate('${r.code}', '${r.market || 'tse'}', '${safeName}', ${isGlobal}, '${safeAsOf}')" oncontextmenu="openStockContextMenu(event, '${r.code}', '${r.market || 'tse'}', '${safeName}');" title="${r.aiSummary || ''}（回測日 ${bt.asOfDate} 收盤 ${fmtNum(entryPx, dec)} → 驗證至 ${bt.latestDate} 收盤 ${fmtNum(endPx, dec)}，價差 ${diffTxt || '-'}）" class="py-1.5 px-1.5 rounded cursor-pointer transition-colors ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/70'}">
          <div class="flex items-center justify-between gap-1.5 tabular-nums">
            <div class="flex items-center gap-1 truncate min-w-0">
              <span class="font-mono text-[10px] ${isCurrent ? 'text-amber-300 font-bold' : 'hidden'}">&gt;&gt;</span>
              ${dirBadge}
              <span data-screener-dot-slot="${r.code}" class="contents">${buildScreenerBestBuyDotHtml(r, lampCfgSc)}</span>
              <span class="font-mono font-bold text-white shrink-0">${r.code}</span>
              <span class="text-slate-200 truncate">${r.name}</span>
              <span class="px-1 py-0.2 rounded border font-mono text-[9px] font-semibold shrink-0 ${aiCls}">${r.aiLabel} ${scoreStr}</span>
              ${renderOrHitBadge(r)}
            </div>
            <div class="flex items-center gap-1 font-mono text-[10.5px] shrink-0">
              <span class="text-slate-400">${fmtNum(bt.entryPrice, dec)}→</span>
              <span class="text-white font-semibold">${fmtNum(bt.latestPrice, dec)}</span>
              ${diffTxt ? `<span class="${diffCls} min-w-[2.9rem] text-right" title="驗證區間價差（驗證至收盤 − 回測日收盤）">${diffTxt}</span>` : ''}
              <span class="${dRetCls} font-bold min-w-[4.1rem] text-right" title="${isLong ? '做多方向報酬%' : '放空方向報酬%（股價下跌即為放空獲利）'}（${bt.asOfDate} → ${bt.latestDate}）">${dRet == null ? '-' : `<span class="${isLong ? 'text-terminal-up' : 'text-terminal-down'}">${isLong ? '多' : '空'}</span>${dRet >= 0 ? '+' : ''}${dRet.toFixed(2)}%`}</span>
              ${winBadge}
            </div>
          </div>
          <div class="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[9.5px] font-mono text-slate-400">
            <div class="flex flex-wrap items-center gap-1.5">
              <span>+1${uUnit}:<b class="${(bt.dirRet1 ?? 0) >= 0 ? 'text-rose-300' : 'text-emerald-300'}">${fmtMini(bt.dirRet1)}</b></span>
              <span>+3${uUnit}:<b class="${(bt.dirRet3 ?? 0) >= 0 ? 'text-rose-300' : 'text-emerald-300'}">${fmtMini(bt.dirRet3)}</b></span>
              <span>+5${uUnit}:<b class="${(bt.dirRet5 ?? 0) >= 0 ? 'text-rose-300' : 'text-emerald-300'}">${fmtMini(bt.dirRet5)}</b></span>
              ${bt.maxFavorablePct != null ? `<span class="text-slate-500">最優${fmtMini(bt.maxFavorablePct)}/回撤${fmtMini(bt.maxAdversePct)}</span>` : ''}
            </div>
            ${tagsHtml ? `<div class="flex flex-wrap items-center gap-1">${tagsHtml}</div>` : ''}
          </div>
        </div>`;
    }

    const liveQ = isGlobal ? state.globalQuotesMap[r.code] : state.liveQuotesMap[r.code];
    const hasFreshLiveQ = Boolean(liveQ && liveQ.price != null && (isGlobal || liveQ.source === 'xq_dde' || liveQ.source === 'twse_mis' || liveQ.source === 'cnyes_live'));
    const dispPrice = hasFreshLiveQ ? liveQ.price : r.price;
    const dispPrev = (hasFreshLiveQ && liveQ.prevClose > 0)
      ? liveQ.prevClose
      : ((r.prevClose > 0)
        ? r.prevClose
        : ((r.price > 0 && Math.abs(1 + Number(r.changePct || 0) / 100) > 0.01) ? (r.price / (1 + Number(r.changePct || 0) / 100)) : 0));
    const dec = getPriceDecimals(r.code, dispPrice);
    const pct = (dispPrice != null && dispPrev > 0)
      ? ((dispPrice - dispPrev) / dispPrev) * 100
      : Number(r.changePct || 0);
    const limSt = getTwLimitState(dispPrice, dispPrev, r.code, r.market || 'tse');
    const pCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : (pct > 0 ? 'text-terminal-up' : (pct < 0 ? 'text-terminal-down' : 'text-slate-300')));
    const limDot = limSt === 'up' ? '<span class="limit-lamp-dot-up" title="漲停"></span>' : (limSt === 'down' ? '<span class="limit-lamp-dot-down" title="跌停"></span>' : '');
    const rowTipExtra = tagList.length ? `｜命中: ${tagList.join('、')}` : '';
    return `
      <div data-style-group="sc-row" data-style-label="智慧選股 · 個股列框" onclick="onQuoteRowSelect('${r.code}', '${r.market || 'tse'}', '${safeName}', ${isGlobal})" ondblclick="event.stopPropagation(); openTradeAdviceHistoryModal('${r.code}', '${r.market || 'tse'}', '${safeName}');" oncontextmenu="openStockContextMenu(event, '${r.code}', '${r.market || 'tse'}', '${safeName}');" title="${(r.aiSummary || '').replace(/"/g, '&quot;')}${rowTipExtra.replace(/"/g, '&quot;')} (資料日: ${r.lastDate || '-'} · 雙擊開啟觸發紀錄視窗)" class="py-1 px-1.5 rounded cursor-pointer transition-colors ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/70'}">
        <div class="flex items-center justify-between gap-1.5 tabular-nums">
          <div class="flex items-center gap-1.5 truncate min-w-0">
            <span class="font-mono text-[10px] ${isCurrent ? 'text-amber-300 font-bold' : 'hidden'}">&gt;&gt;</span>
            ${limDot}<span data-screener-dot-slot="${r.code}" class="contents">${buildScreenerBestBuyDotHtml(r, lampCfgSc)}</span>
            <span data-style-group="sc-code" data-style-label="智慧選股 · 股票代號" class="font-mono font-bold text-white shrink-0">${r.code}</span>
            <span data-style-group="sc-name" data-style-label="智慧選股 · 股票名稱" class="text-slate-200 truncate">${r.name}</span>
            <span data-style-group="sc-ai-badge" data-style-label="智慧選股 · AI評分徽章" class="px-1 py-0.2 rounded border font-mono text-[9px] font-semibold shrink-0 ${aiCls}">${aiShortLbl} ${scoreStr}</span>
            ${r.mtfProtect?.tfLabel ? `<span class="px-1 py-0 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 font-mono text-[8.5px] font-bold shrink-0" title="長線保護短線已通過：${r.mtfProtect.tfLabel} 同步達標（${r.mtfProtect.aiLabel || ''} ${r.mtfProtect.aiScore > 0 ? '+' : ''}${r.mtfProtect.aiScore ?? ''}）">🛡${r.mtfProtect.tfLabel}✓</span>` : ''}
            ${(!isFullRowTags && r.pat3kName) ? `<span data-style-group="sc-pat3k" data-style-label="智慧選股 · 3K型態標籤" class="px-1 py-0 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-400/35 text-[8.5px] font-semibold shrink-0">3K:${r.pat3kName}</span>` : ''}
          </div>
          <div class="flex items-center gap-1.5 font-mono text-[11px] shrink-0">
            <span data-screener-advice-slot="${r.code}" class="contents">${showTradeAdviceCol ? renderTradeAdvicePill(r) : ''}</span>
            ${renderOrHitBadge(r)}
            <span data-sc-price-slot="${r.code}" data-style-group="sc-price" data-style-label="智慧選股 · 現價" class="${pCls} font-semibold min-w-[3.4rem] text-right">${dispPrice != null ? fmtNum(dispPrice, dec) : '-'}</span>
            <span data-sc-pct-slot="${r.code}" data-style-group="sc-pct" data-style-label="智慧選股 · 漲跌幅%" class="${limSt ? pCls : (pct > 0 ? 'text-terminal-up' : (pct < 0 ? 'text-terminal-down' : 'text-slate-300'))} min-w-[3.4rem] text-right">${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</span>
          </div>
        </div>
        ${(isFullRowTags && (tagsHtml || r.pat3kName)) ? `<div class="mt-0.5 flex flex-wrap items-center gap-1">${r.pat3kName ? `<span data-style-group="sc-pat3k" data-style-label="智慧選股 · 3K型態標籤" class="px-1 py-0 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 text-[9px] font-semibold">3K:${r.pat3kName}</span>` : ''}${tagsHtml}</div>` : ''}
      </div>`;
  }).join('');
  listEl.scrollTop = prevScrollTop;
  syncScreenerDotBlinkTimer();
}

function patchSmartScreenerRowPrices(codesSet = null) {
  if (state.instCardMode !== 'screener') return false;
  const res = state.screenerLastResult;
  if (!res || res.backtestDate || !Array.isArray(res.items) || !res.items.length) return false;
  let patchedAny = false;
  for (const r of res.items) {
    if (!r || !r.code) continue;
    if (codesSet && !codesSet.has(r.code)) continue;
    const isGlobal = r.market === 'global';
    const liveQ = isGlobal ? state.globalQuotesMap[r.code] : state.liveQuotesMap[r.code];
    const hasFreshLiveQ = Boolean(liveQ && liveQ.price != null && (isGlobal || liveQ.source === 'xq_dde' || liveQ.source === 'twse_mis' || liveQ.source === 'cnyes_live'));
    if (!hasFreshLiveQ) continue;
    const dispPrice = liveQ.price;
    const dispPrev = (liveQ.prevClose > 0) ? liveQ.prevClose : (r.prevClose > 0 ? r.prevClose : 0);
    const dec = getPriceDecimals(r.code, dispPrice);
    const pct = (dispPrice != null && dispPrev > 0) ? ((dispPrice - dispPrev) / dispPrev) * 100 : Number(r.changePct || 0);
    const limSt = getTwLimitState(dispPrice, dispPrev, r.code, r.market || 'tse');
    const pCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : (pct > 0 ? 'text-terminal-up' : (pct < 0 ? 'text-terminal-down' : 'text-slate-300')));
    const pctCls = limSt ? pCls : (pct > 0 ? 'text-terminal-up' : (pct < 0 ? 'text-terminal-down' : 'text-slate-300'));
    const escCode = CSS.escape(String(r.code));
    const pEl = document.querySelector(`[data-sc-price-slot="${escCode}"]`);
    const pctEl = document.querySelector(`[data-sc-pct-slot="${escCode}"]`);
    if (pEl) {
      const nextPTxt = dispPrice != null ? fmtNum(dispPrice, dec) : '-';
      if (pEl.textContent !== nextPTxt) pEl.textContent = nextPTxt;
      pEl.className = `${pCls} font-semibold min-w-[3.4rem] text-right`;
      patchedAny = true;
    }
    if (pctEl) {
      const nextPctTxt = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
      if (pctEl.textContent !== nextPctTxt) pctEl.textContent = nextPctTxt;
      pctEl.className = `${pctCls} min-w-[3.4rem] text-right`;
      patchedAny = true;
    }
  }
  return patchedAny;
}

let _screenerBuyDotRefreshTimer = null;
let _screenerBuyDotRefreshInFlight = false;

async function fastRefreshScreenerBuyDots(forceNow = false) {
  if ((_screenerBuyDotRefreshInFlight && !forceNow) || document.visibilityState !== 'visible') return;
  if (state.instCardMode !== 'screener' || state.screenerScanning) return;
  const sc = state.smartScreener;
  if (!sc || sc.mode === 'invest_report') return;
  const res = state.screenerLastResult;
  if (!res || res.backtestDate || !Array.isArray(res.items) || !res.items.length) return;
  const cfg = typeof getChartTradeLampCfg === 'function' ? getChartTradeLampCfg() : state.chartTradeLampCfg;
  if (cfg && (cfg.enabled === false || cfg.showScreenerDot === false)) return;

  const byCodeItem = new Map(res.items.filter(r => r && r.code && r.market !== 'global').map(r => [String(r.code), r]));
  const orderedCodes = [];
  const seenCodes = new Set();
  const listEl = document.getElementById('smartScreenerList');
  if (listEl) {
    const boxRect = listEl.getBoundingClientRect();
    const slots = listEl.querySelectorAll('[data-screener-dot-slot]');
    // 優先刷新目前畫面可視區內的個股，再補齊清單前段（確保依漲幅%/股號排序後仍即時更新）
    const visCodes = [];
    const topCodes = [];
    slots.forEach(sl => {
      const c = String(sl.getAttribute('data-screener-dot-slot') || '').trim();
      if (!c || !byCodeItem.has(c)) return;
      if (topCodes.length < 40) topCodes.push(c);
      const rr = sl.getBoundingClientRect();
      if (boxRect.height > 20 && rr.bottom >= boxRect.top - 80 && rr.top <= boxRect.bottom + 80) {
        visCodes.push(c);
      }
    });
    for (const c of [...visCodes, ...topCodes]) {
      if (!seenCodes.has(c)) {
        seenCodes.add(c);
        orderedCodes.push(c);
        if (orderedCodes.length >= 36) break;
      }
    }
  }
  if (!orderedCodes.length) {
    for (const c of byCodeItem.keys()) {
      orderedCodes.push(c);
      if (orderedCodes.length >= 36) break;
    }
  }
  const targets = orderedCodes.map(c => {
    const r = byCodeItem.get(c);
    return { code: r.code, name: r.name || r.code, market: r.market || 'tse' };
  });
  if (!targets.length) return;

  const srcPane = getEffectiveScreenerDotSourcePane();
  const effTf = srcPane.timeframe || state.klineTimeframe || '1D';

  _screenerBuyDotRefreshInFlight = true;
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(`${state.bridgeUrl}/api/smart_screener`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          mode: 'custom',
          pool: 'watchlist',
          timeframe: effTf,
          mainTimeframe: effTf,
          conditions: [],
          matchLogic: 'AND',
          saveHistory: false,
          force: false,
          flagshipCfg: state.flagshipCfg,
          maConfigs: state.maConfigs,
          subSlots: state.subSlots,
          tradeSignalBadgeCfg: (typeof getTradeSignalBadgeCfg === 'function' ? getTradeSignalBadgeCfg() : state.tradeSignalBadgeCfg),
          tradeScoreCfg: state.tradeScoreCfg,
          symbols: targets,
        }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !data.ok || !Array.isArray(data.items)) return;
      const byCode = new Map(data.items.map(it => [String(it.code || ''), it]));
      for (const r of res.items) {
        const fresh = byCode.get(String(r.code || ''));
        if (!fresh) continue;
        r._paneTradeAdvice = r._paneTradeAdvice || {};
        r._paneTradeAdvice[srcPane.id] = {
          tf: effTf,
          tradeAdviceKey: fresh.tradeAdviceKey,
          tradeAdviceLabel: fresh.tradeAdviceLabel,
          tradeAdviceScore: fresh.tradeAdviceScore,
          tradeAdviceScoreGrade: fresh.tradeAdviceScoreGrade,
          tradeAdviceStrategyTag: fresh.tradeAdviceStrategyTag,
          tradeAdviceKdBearDown: Boolean(fresh.tradeAdviceKdBearDown),
          tradeAdviceTriggerTime: fresh.tradeAdviceTriggerTime,
          tradeAdviceReason: fresh.tradeAdviceReason,
        };
        if (srcPane.id === 'primary' && (!res.timeframe || res.timeframe === effTf)) {
          r.tradeAdviceKey = fresh.tradeAdviceKey;
          r.tradeAdviceLabel = fresh.tradeAdviceLabel;
          r.tradeAdviceScore = fresh.tradeAdviceScore;
          r.tradeAdviceScoreGrade = fresh.tradeAdviceScoreGrade;
          r.tradeAdviceStrategyTag = fresh.tradeAdviceStrategyTag;
          r.tradeAdviceKdBearDown = Boolean(fresh.tradeAdviceKdBearDown);
          r.tradeAdviceTriggerTime = fresh.tradeAdviceTriggerTime;
          r.tradeAdviceReason = fresh.tradeAdviceReason;
        }
        syncScreenerDotForStock(r.code);
      }
    } finally {
      clearTimeout(tid);
    }
  } catch (_e) {
  } finally {
    _screenerBuyDotRefreshInFlight = false;
  }
}

function getVisibleRightPanelStockTokens(containerId, rowAttr, itemsByCode, maxCount = 30) {
  const listEl = document.getElementById(containerId);
  if (!listEl) return [];
  const boxRect = listEl.getBoundingClientRect();
  if (boxRect.height < 20) return [];
  const topLim = boxRect.top - 90;
  const botLim = boxRect.bottom + 90;
  const rows = listEl.querySelectorAll(`[${rowAttr}]`);
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const rr = row.getBoundingClientRect();
    if (rr.bottom < topLim) continue;
    if (rr.top > botLim) break;
    const code = String(row.getAttribute(rowAttr) || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const meta = itemsByCode ? itemsByCode.get(code) : null;
    out.push(`${code}:${meta?.market || ''}`);
    if (out.length >= maxCount) break;
  }
  return out;
}

let _rightPanelLiveQuoteTimer = null;
let _rightPanelLiveQuoteInFlight = false;

async function fastRefreshActiveRightPanelQuotes(forceNow = false) {
  if (_rightPanelLiveQuoteInFlight || document.visibilityState !== 'visible') return;
  const mode = state.instCardMode;
  if (!['screener', 'special'].includes(mode)) return;
  if (mode === 'screener' && (state.smartScreener?.mode === 'invest_report' || state.screenerLastResult?.backtestDate)) return;

  let items = [];
  if (mode === 'screener') {
    items = (state.screenerLastResult?.items || []).filter(r => r && r.code && r.market !== 'global');
  } else if (mode === 'special') {
    items = (state.specialQuotesData?.[state.specialQuoteTab] || []).filter(r => r && r.code);
  }
  if (!items.length) return;

  if (!_rightPanelLiveQuoteTimer) {
    _rightPanelLiveQuoteTimer = setInterval(() => {
      if (['screener', 'special'].includes(state.instCardMode) && document.visibilityState === 'visible') {
        fastRefreshActiveRightPanelQuotes(false);
      }
    }, 2500);
  }
  if (!_screenerBuyDotRefreshTimer) {
    _screenerBuyDotRefreshTimer = setInterval(() => {
      if (state.instCardMode === 'screener' && state.bridgeStatus?.marketOpen && document.visibilityState === 'visible') {
        fastRefreshScreenerBuyDots();
      }
    }, 8000);
  }

  _rightPanelLiveQuoteInFlight = true;
  try {
    const tokens = items.slice(0, 120).map(r => `${r.code}:${r.market || 'tse'}`);
    const visTokens = tokens.slice(0, 28);
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4500);
    try {
      const resp = await fetch(
        `${state.bridgeUrl}/api/xq_group_quotes?codes=${encodeURIComponent(tokens.join(','))}&visible=${encodeURIComponent(visTokens.join(','))}`,
        { cache: 'no-store', signal: ctrl.signal }
      );
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !data.ok || !data.quotes) return;
      const changedCodes = new Set();
      for (const [code, q] of Object.entries(data.quotes)) {
        if (!q || q.price == null) continue;
        const prevQ = state.liveQuotesMap[code];
        if (prevQ && prevQ.source === 'xq_dde' && q.source !== 'xq_dde' && state.bridgeStatus?.ddeConnected) {
          continue;
        }
        if (
          forceNow ||
          !prevQ ||
          prevQ.price !== q.price ||
          prevQ.prevClose !== q.prevClose ||
          prevQ.volume !== q.volume
        ) {
          changedCodes.add(code);
        }
        state.liveQuotesMap[code] = q;
      }
      if (changedCodes.size) {
        if (state.instCardMode === 'screener') {
          if (!patchSmartScreenerRowPrices(changedCodes)) renderSmartScreenerList();
        } else if (state.instCardMode === 'special') {
          renderSpecialQuotesBody();
        }
      }
    } finally {
      clearTimeout(tid);
    }
  } catch (_e) {
  } finally {
    _rightPanelLiveQuoteInFlight = false;
  }
}

function renderGlobalQuoteList() {
  const listEl = document.getElementById('globalQuoteList');
  if (!listEl) return;
  const prevScrollTop = listEl.scrollTop;
  const catKey = state.globalQuoteCategory || 'global_stocks';
  const defaultCodes = GLOBAL_CATEGORIES_DEF[catKey] || [];
  const catObj = state.globalQuotesData?.[catKey];
  const byCode = new Map((catObj?.items || []).map(x => [x.code, x]));
  const rawItems = defaultCodes.map(c => {
    const meta = GLOBAL_QUOTES_META[c] || { name: c, decimals: 2, unit: '' };
    return byCode.get(c) || state.globalQuotesMap[c] || { code: c, name: meta.name, market: 'global', decimals: meta.decimals, unit: meta.unit, price: null, prevClose: null, change: null, changePct: null };
  });
  const ordered = applySavedOrder(rawItems, state.globalQuoteOrders?.[catKey]);

  listEl.innerHTML = ordered.map(r => {
    const dec = r.decimals ?? getPriceDecimals(r.code, r.price);
    const price = r.price;
    const chg = (r.change != null) ? r.change : ((price != null && r.prevClose > 0) ? (price - r.prevClose) : null);
    const pct = (r.changePct != null) ? r.changePct : ((chg != null && r.prevClose > 0) ? ((chg / r.prevClose) * 100) : null);
    let chgStr = '-';
    let pctStr = '-';
    let cls = 'text-slate-300';
    if (chg != null) {
      cls = chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-300');
      const arrow = chg > 0 ? '▲' : (chg < 0 ? '▼' : '=');
      chgStr = `${arrow}${chg > 0 ? '+' : ''}${fmtNum(chg, dec)}`;
    }
    if (pct != null) {
      pctStr = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    }
    const isCurrent = state.currentStockId === r.code;
    const safeName = (r.name || r.code).replace(/'/g, "\\'");
    const unitSuffix = r.unit === '%' ? '%' : '';
    return `
      <div data-sort-key="${r.code}" onclick="onQuoteRowSelect('${r.code}', 'global', '${safeName}', true)" oncontextmenu="openStockContextMenu(event, '${r.code}', 'global', '${safeName}');" class="quote-drag-item flex items-center justify-between py-1.5 px-1.5 rounded cursor-pointer tabular-nums ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/70'}">
        <div class="flex items-center gap-1.5 truncate min-w-0">
          <span class="text-slate-500 hover:text-sky-300 cursor-grab font-mono text-[11px] shrink-0" title="長按左鍵上下拖拉排序">⋮⋮</span>
          <span class="font-mono text-[10px] ${isCurrent ? 'text-amber-300 font-bold' : 'hidden'}">&gt;&gt;</span>
          <span class="text-slate-100 font-semibold truncate">${r.name}</span>
          <span class="font-mono text-[10px] text-slate-400 shrink-0">${r.code}</span>
        </div>
        <div class="flex items-center gap-1.5 font-mono text-[11px] shrink-0">
          <span class="${cls} font-semibold w-16 text-right">${price != null ? fmtNum(price, dec) + unitSuffix : '-'}</span>
          <span class="${cls} w-14 text-right">${chgStr}</span>
          <span class="${cls} w-12 text-right">${pctStr}</span>
        </div>
      </div>`;
  }).join('');
  listEl.scrollTop = prevScrollTop;

  attachLongPressDragReorder(listEl, (newKeys) => {
    state.globalQuoteOrders = state.globalQuoteOrders || {};
    state.globalQuoteOrders[catKey] = newKeys;
    localStorage.setItem('global_quote_orders_v1', JSON.stringify(state.globalQuoteOrders));
    renderGlobalQuoteList();
  });
}

let _xqGroupRefreshTimer = null;
let _xqGroupFastQuoteTimer = null;
let _xqGroupFastQuoteInFlight = false;
let _xqGroupFetchInFlight = false;

async function fastRefreshActiveXqGroupQuotes() {
  if (_xqGroupFastQuoteInFlight || state.instCardMode !== 'xq_groups' || document.visibilityState !== 'visible') return;
  const grp = state.xqGroups?.[state.selectedXqGroupIdx];
  if (!grp || !Array.isArray(grp.items) || !grp.items.length) return;
  const itemRows = grp.items.filter(r => r && r.kind === 'item' && r.code);
  if (!itemRows.length) return;
  _xqGroupFastQuoteInFlight = true;
  try {
    const preferDirect = ['cnyes_direct', 'finmind'].includes(state.preferredDataSource) || state.bridgeReachable === false;
    if (preferDirect) {
      if (typeof pollDirectCnyesQuoteFallback === 'function') {
        await pollDirectCnyesQuoteFallback(state.currentStockId);
      }
      return;
    }
    const itemsByCode = new Map(itemRows.map(r => [r.code, r]));
    const visTokens = getVisibleRightPanelStockTokens('xqGroupList', 'data-xq-row', itemsByCode, 30);
    const tokens = itemRows.slice(0, 300).map(r => `${r.code}:${r.market || ''}`);
    const visQs = visTokens.length ? `&visible=${encodeURIComponent(visTokens.join(','))}` : '';
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4500);
    try {
      const resp = await fetch(
        `${state.bridgeUrl}/api/xq_group_quotes?codes=${encodeURIComponent(tokens.join(','))}${visQs}`,
        { cache: 'no-store', signal: ctrl.signal }
      );
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !data.ok || !data.quotes) return;
      const changedCodes = new Set();
      for (const [code, q] of Object.entries(data.quotes)) {
        if (!q || q.price == null) continue;
        const prevQ = state.liveQuotesMap[code];
        // 若已有即時 XQ DDE 資料且新回傳非 DDE，避免被較慢來源覆蓋
        if (prevQ && prevQ.source === 'xq_dde' && q.source !== 'xq_dde' && state.bridgeStatus?.ddeConnected) {
          continue;
        }
        if (
          !prevQ ||
          prevQ.price !== q.price ||
          prevQ.volume !== q.volume ||
          prevQ.prevClose !== q.prevClose ||
          prevQ.date !== q.date
        ) {
          changedCodes.add(code);
        }
        state.liveQuotesMap[code] = q;
      }
      if (changedCodes.size) {
        patchXqGroupListQuotes(changedCodes);
        if (changedCodes.has(state.currentStockId) && typeof applyLiveQuote === 'function' && !state.isLoadingStock) {
          applyLiveQuote(state.liveQuotesMap[state.currentStockId]);
        }
      }
    } finally {
      clearTimeout(tid);
    }
  } catch (_e) {
    if (typeof pollDirectCnyesQuoteFallback === 'function') {
      pollDirectCnyesQuoteFallback(state.currentStockId);
    }
  } finally {
    _xqGroupFastQuoteInFlight = false;
  }
}

function scheduleXqGroupFastQuotePoll() {
  clearTimeout(_xqGroupFastQuoteTimer);
  const intervalMs = state.bridgeStatus?.marketOpen ? 1500 : 6000;
  _xqGroupFastQuoteTimer = setTimeout(async () => {
    if (state.instCardMode === 'xq_groups' && document.visibilityState === 'visible') {
      await fastRefreshActiveXqGroupQuotes();
    }
    scheduleXqGroupFastQuotePoll();
  }, intervalMs);
}

async function loadXqGroups(forceRefresh = false, silent = false) {
  const listEl = document.getElementById('xqGroupList');
  const selEl = document.getElementById('xqGroupSelect');
  const refreshBtn = document.getElementById('xqGroupRefreshBtn');
  if (!listEl || !selEl) return;
  if (!_xqGroupFastQuoteTimer) {
    scheduleXqGroupFastQuotePoll();
  }
  if (!_xqGroupRefreshTimer) {
    // 僅每 5 分鐘重讀一次完整 XQ 報價組合結構 (XML)；日常盤中報價由 2.5 秒超輕量 /api/xq_group_quotes 即時更新
    _xqGroupRefreshTimer = setInterval(() => {
      if (state.instCardMode === 'xq_groups' && document.visibilityState === 'visible') {
        loadXqGroups(false, true);
      }
    }, 300000);
  }
  if (state.xqGroups.length && !forceRefresh) {
    renderXqGroupList();
    fastRefreshActiveXqGroupQuotes();
    return;
  }
  if (_xqGroupFetchInFlight) return;
  _xqGroupFetchInFlight = true;
  const isManualRefresh = Boolean(forceRefresh && !silent);
  if (isManualRefresh && refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = '重整中...';
  }
  if (!silent && !state.xqGroups.length) {
    listEl.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">讀取 XQ 全球贏家報價組合中...</div>';
  }
  try {
    const prevGrpBefore = state.xqGroups?.[state.selectedXqGroupIdx] || null;
    const prevGrpId = prevGrpBefore ? String(prevGrpBefore.id || '') : '';
    const prevGrpName = prevGrpBefore ? String(prevGrpBefore.name || '') : '';
    const qIdx = localStorage.getItem('last_xq_group_idx_v1');
    const qsParts = [];
    if (qIdx !== null && /^\d+$/.test(qIdx)) qsParts.push(`group_idx=${qIdx}`);
    if (isManualRefresh) {
      qsParts.push('force=1');
      qsParts.push(`t=${Date.now()}`);
    }
    const gParam = qsParts.length ? `?${qsParts.join('&')}` : '';
    const resp = await fetch(`${state.bridgeUrl}/api/xq_groups${gParam}`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok && Array.isArray(data.groups) && data.groups.length) {
        const prevGrp = state.xqGroups?.[state.selectedXqGroupIdx];
        const prevCodesSig = prevGrp ? prevGrp.items.map(x => `${x.kind}:${x.code || x.label || ''}`).join(',') : '';
        const prevGrpNamesSig = (state.xqGroups || []).map(g => `${g.name}:${g.items.filter(x => x.kind === 'item').length}`).join('|');
        state.xqGroups = data.groups;
        try { localStorage.setItem('xq_groups_cache_v1', JSON.stringify(data.groups)); } catch (_e) {}
        let nextIdx = -1;
        if (prevGrpId) nextIdx = data.groups.findIndex(g => String(g.id || '') === prevGrpId);
        if (nextIdx < 0 && prevGrpName) nextIdx = data.groups.findIndex(g => String(g.name || '') === prevGrpName);
        if (nextIdx < 0) {
          const savedXqIdx = localStorage.getItem('last_xq_group_idx_v1');
          const defIdx = data.groups.findIndex(g => g.isDefault);
          nextIdx = savedXqIdx !== null ? Math.min(data.groups.length - 1, Math.max(0, parseInt(savedXqIdx, 10) || 0)) : (defIdx >= 0 ? defIdx : 0);
        }
        state.selectedXqGroupIdx = Math.max(0, Math.min(data.groups.length - 1, nextIdx));
        localStorage.setItem('last_xq_group_idx_v1', String(state.selectedXqGroupIdx));
        const nextGrp = state.xqGroups[state.selectedXqGroupIdx];
        const nextCodesSig = nextGrp ? nextGrp.items.map(x => `${x.kind}:${x.code || x.label || ''}`).join(',') : '';
        const nextGrpNamesSig = data.groups.map(g => `${g.name}:${g.items.filter(x => x.kind === 'item').length}`).join('|');
        if (!silent || prevGrpNamesSig !== nextGrpNamesSig || selEl.options.length !== data.groups.length) {
          selEl.innerHTML = data.groups.map((g, i) => `<option value="${i}">${g.name} (${g.items.filter(x => x.kind === 'item').length})</option>`).join('');
          selEl.value = String(state.selectedXqGroupIdx);
        }
        if (silent && prevCodesSig && prevCodesSig === nextCodesSig && listEl.children.length) {
          patchXqGroupListQuotes(null);
        } else {
          renderXqGroupList();
        }
        if (isManualRefresh && typeof showActionToast === 'function') {
          const curItemCnt = nextGrp ? nextGrp.items.filter(x => x.kind === 'item').length : 0;
          showActionToast(`已重新抓取 XQ 報價組合（共 ${data.groups.length} 組 · ${nextGrp?.name || ''} ${curItemCnt} 檔）`);
        }
        if ((['cnyes_direct', 'finmind'].includes(state.preferredDataSource) || state.bridgeReachable === false) && typeof pollDirectCnyesQuoteFallback === 'function') {
          pollDirectCnyesQuoteFallback(state.currentStockId);
        }
        return;
      }
    }
  } catch (_e) {
  } finally {
    _xqGroupFetchInFlight = false;
    if (isManualRefresh && refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = '重整';
    }
  }
  if (silent && state.xqGroups.length) return;
  // XQ 主機未開機時：改用上次快取的報價組合或內建精選個股，仍可點選查看歷史 K 線
  try {
    const cached = JSON.parse(localStorage.getItem('xq_groups_cache_v1') || 'null');
    if (Array.isArray(cached) && cached.length) {
      state.xqGroups = cached;
      const savedXqIdx = localStorage.getItem('last_xq_group_idx_v1');
      state.selectedXqGroupIdx = savedXqIdx !== null ? Math.min(cached.length - 1, Math.max(0, parseInt(savedXqIdx, 10) || 0)) : 0;
      selEl.innerHTML = cached.map((g, i) => `<option value="${i}">${g.name} (離線快取)</option>`).join('');
      selEl.value = String(state.selectedXqGroupIdx);
      renderXqGroupList();
      if (typeof pollDirectCnyesQuoteFallback === 'function') pollDirectCnyesQuoteFallback(state.currentStockId);
      return;
    }
  } catch (_e) {}
  const fallbackItems = [
    { kind: 'header', label: '離線精選 (XQ主機未開機)' },
    ...(state.stocksIndexList || [
      { code: 'TAIEX', name: '加權指數', market: 'idx' },
      { code: 'TPEx', name: '櫃買指數', market: 'idx' },
      { code: '2330', name: '台積電', market: 'tse' },
      { code: '2317', name: '鴻海', market: 'tse' },
      { code: '2454', name: '聯發科', market: 'tse' },
      { code: '2303', name: '聯電', market: 'tse' },
      { code: '0050', name: '元大台灣50', market: 'tse' },
    ]).map(s => ({ kind: 'item', code: s.code, name: s.name, market: s.market || 'tse', price: s.close ?? null, prevClose: s.prevClose ?? null, volume: s.volume ?? null }))
  ];
  state.xqGroups = [{ name: '離線精選個股', isDefault: true, items: fallbackItems }];
  state.selectedXqGroupIdx = 0;
  selEl.innerHTML = `<option value="0">離線精選個股 (${fallbackItems.length - 1})</option>`;
  renderXqGroupList();
}

function selectXqGroup(idxStr) {
  state.selectedXqGroupIdx = Math.max(0, parseInt(idxStr, 10) || 0);
  localStorage.setItem('last_xq_group_idx_v1', String(state.selectedXqGroupIdx));
  renderXqGroupList();
  fastRefreshActiveXqGroupQuotes();
}

function resetCurrentXqGroupOrder() {
  const grp = state.xqGroups?.[state.selectedXqGroupIdx];
  if (!grp) return;
  const grpKey = String(grp.id || grp.name || state.selectedXqGroupIdx);
  if (state.xqGroupOrders && state.xqGroupOrders[grpKey]) {
    delete state.xqGroupOrders[grpKey];
    localStorage.setItem('xq_group_orders_v1', JSON.stringify(state.xqGroupOrders));
    if (typeof scheduleSyncSettingsToBridge === 'function') scheduleSyncSettingsToBridge(false);
  }
  renderXqGroupList();
  if (typeof showActionToast === 'function') {
    showActionToast(`已還原「${grp.name || '此組合'}」為 XQ 原始順序（含次標）`);
  }
}

function buildKeyedXqRows(rawItems) {
  const headerCounts = {};
  const codeCounts = {};
  return (rawItems || []).map((r) => {
    if (r.kind === 'header') {
      const lbl = String(r.label || '').trim();
      const cnt = (headerCounts[lbl] || 0) + 1;
      headerCounts[lbl] = cnt;
      const sortKey = cnt === 1 ? `H:${lbl}` : `H:${lbl}#${cnt}`;
      return { ...r, _sortKey: sortKey };
    }
    const code = String(r.code || '').trim();
    const cnt = (codeCounts[code] || 0) + 1;
    codeCounts[code] = cnt;
    const sortKey = cnt === 1 ? code : `${code}#${cnt}`;
    return { ...r, _sortKey: sortKey };
  });
}

function applySavedXqRowOrder(keyedRows, savedKeys) {
  if (!Array.isArray(savedKeys) || !savedKeys.length) return keyedRows;
  const hasHeaderKeys = savedKeys.some(k => String(k || '').startsWith('H:'));
  if (!hasHeaderKeys) {
    // 舊版僅存個股代號時：保留次標位置並排序個股；一旦拖動任一列（含次標）即升級為全自由排序
    const onlyItems = keyedRows.filter(r => r.kind !== 'header');
    const sortedItems = applySavedOrder(onlyItems, savedKeys);
    let ptr = 0;
    return keyedRows.map(r => (r.kind === 'header' ? r : sortedItems[ptr++]));
  }
  const rank = new Map();
  savedKeys.forEach((k, idx) => rank.set(String(k), idx));
  return [...keyedRows].sort((a, b) => {
    const ra = rank.has(a._sortKey) ? rank.get(a._sortKey) : 99999;
    const rb = rank.has(b._sortKey) ? rank.get(b._sortKey) : 99999;
    return ra - rb;
  });
}

function renderXqGroupList() {
  const listEl = document.getElementById('xqGroupList');
  const grp = state.xqGroups[state.selectedXqGroupIdx];
  if (!listEl || !grp) return;
  const prevScrollTop = listEl.scrollTop;
  const grpKey = String(grp.id || grp.name || state.selectedXqGroupIdx);
  const keyedRows = buildKeyedXqRows(grp.items);
  const displayRows = applySavedXqRowOrder(keyedRows, state.xqGroupOrders?.[grpKey]);

  listEl.innerHTML = displayRows.map(r => {
    const safeSortKey = String(r._sortKey || '').replace(/"/g, '&quot;');
    if (r.kind === 'header') {
      return `
        <div data-sort-key="${safeSortKey}" data-xq-header="1" title="長按左鍵上下拖拉調整次標順序" class="quote-drag-item flex items-center gap-1.5 px-1.5 py-0.5 text-[10px] font-bold text-amber-400 bg-slate-800/75 hover:bg-slate-700/80 border border-amber-500/25 rounded mt-0.5 cursor-grab select-none">
          <span class="text-amber-300/80 font-mono text-[10px] shrink-0">⋮⋮</span>
          <span class="truncate">${r.label}</span>
        </div>`;
    }
    const liveQ = state.liveQuotesMap[r.code];
    const price = liveQ?.price ?? r.price;
    const prev = liveQ?.prevClose ?? r.prevClose;
    const vol = liveQ?.volume ?? r.volume;
    let chgStr = '-';
    let pctStr = '-';
    let cls = 'text-slate-300';
    const limSt = getTwLimitState(price, prev, r.code, r.market || '');
    if (price != null && prev > 0) {
      const chg = price - prev;
      const pct = (chg / prev) * 100;
      cls = chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-300');
      const arrow = chg > 0 ? '▲' : (chg < 0 ? '▼' : '=');
      const dec = Math.abs(chg) >= 100 ? 0 : 2;
      chgStr = `${arrow}${chg > 0 ? '+' : ''}${fmtNum(chg, dec)}`;
      pctStr = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    }
    const priceCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : cls);
    const limDot = limSt === 'up' ? '<span class="limit-lamp-dot-up" title="漲停"></span>' : (limSt === 'down' ? '<span class="limit-lamp-dot-down" title="跌停"></span>' : '');
    const isCurrent = state.currentStockId === r.code;
    const safeName = (r.name || r.code).replace(/'/g, "\\'");
    return `
      <div data-sort-key="${safeSortKey}" data-xq-row="${r.code}" onclick="onQuoteRowSelect('${r.code}', '${r.market}', '${safeName}', false)" oncontextmenu="openStockContextMenu(event, '${r.code}', '${r.market}', '${safeName}');" class="quote-drag-item flex items-center justify-between py-1 px-1 rounded cursor-pointer tabular-nums ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/70'}">
        <div class="flex items-center gap-1 truncate min-w-0">
          <span class="text-slate-500 hover:text-sky-300 cursor-grab font-mono text-[10px] shrink-0" title="長按左鍵上下拖拉排序">⋮⋮</span>
          <span class="font-mono text-[10px] ${isCurrent ? 'text-amber-300 font-bold' : 'text-slate-500'}">${isCurrent ? '>>' : ''}</span>
          <span data-xq-cell="dot">${limDot}</span>
          <span class="font-mono font-bold text-white">${r.code}</span>
          <span class="text-slate-300 truncate">${r.name}</span>
        </div>
        <div class="flex items-center gap-1.5 font-mono text-[11px] shrink-0">
          <span data-xq-cell="price" class="${priceCls} font-semibold min-w-[3.5rem] text-right">${price != null ? fmtNum(price, 2) : '-'}</span>
          <span data-xq-cell="chg" class="${cls} w-14 text-right">${chgStr}</span>
          <span data-xq-cell="pct" class="${limSt ? priceCls : cls} min-w-[3.2rem] text-right">${pctStr}</span>
          <span data-xq-cell="vol" class="text-slate-400 w-12 text-right">${vol != null ? fmtNum(vol) : '-'}</span>
        </div>
      </div>`;
  }).join('');
  listEl.scrollTop = prevScrollTop;

  attachLongPressDragReorder(listEl, (newKeys) => {
    state.xqGroupOrders = state.xqGroupOrders || {};
    state.xqGroupOrders[grpKey] = newKeys;
    localStorage.setItem('xq_group_orders_v1', JSON.stringify(state.xqGroupOrders));
    if (typeof scheduleSyncSettingsToBridge === 'function') scheduleSyncSettingsToBridge(false);
    renderXqGroupList();
  });

  if (!listEl.dataset.visScrollBound) {
    listEl.dataset.visScrollBound = '1';
    let scrollTid = null;
    listEl.addEventListener('scroll', () => {
      clearTimeout(scrollTid);
      scrollTid = setTimeout(() => {
        if (state.instCardMode === 'xq_groups') fastRefreshActiveXqGroupQuotes();
      }, 180);
    }, { passive: true });
  }
}

// 原地更新 XQ 報價組合中有變動的個股數值，不拆毀重建整份 197 列 DOM，徹底消除盤中與夜盤列表頻閃
function patchXqGroupListQuotes(changedCodes = null) {
  const listEl = document.getElementById('xqGroupList');
  const grp = state.xqGroups?.[state.selectedXqGroupIdx];
  if (!listEl || !grp) return;
  if (!listEl.querySelector('[data-xq-row]')) {
    renderXqGroupList();
    return;
  }
  const byCode = new Map();
  grp.items.forEach(r => { if (r.kind !== 'header' && r.code) byCode.set(r.code, r); });
  const targetCodes = changedCodes instanceof Set
    ? Array.from(changedCodes).filter(c => byCode.has(c))
    : Array.from(byCode.keys());
  if (!targetCodes.length) return;
  for (const code of targetCodes) {
    const r = byCode.get(code);
    if (!r) continue;
    const rowEl = listEl.querySelector(`[data-xq-row="${CSS.escape(code)}"]`);
    if (!rowEl) continue;
    const liveQ = state.liveQuotesMap[code];
    const price = liveQ?.price ?? r.price;
    const prev = liveQ?.prevClose ?? r.prevClose;
    const vol = liveQ?.volume ?? r.volume;
    let chgStr = '-';
    let pctStr = '-';
    let cls = 'text-slate-300';
    const limSt = getTwLimitState(price, prev, code, r.market || '');
    if (price != null && prev > 0) {
      const chg = price - prev;
      const pct = (chg / prev) * 100;
      cls = chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-300');
      const arrow = chg > 0 ? '▲' : (chg < 0 ? '▼' : '=');
      const dec = Math.abs(chg) >= 100 ? 0 : 2;
      chgStr = `${arrow}${chg > 0 ? '+' : ''}${fmtNum(chg, dec)}`;
      pctStr = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    }
    const priceCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : cls);
    const limDot = limSt === 'up' ? '<span class="limit-lamp-dot-up" title="漲停"></span>' : (limSt === 'down' ? '<span class="limit-lamp-dot-down" title="跌停"></span>' : '');
    const pEl = rowEl.querySelector('[data-xq-cell="price"]');
    const cEl = rowEl.querySelector('[data-xq-cell="chg"]');
    const pctEl = rowEl.querySelector('[data-xq-cell="pct"]');
    const vEl = rowEl.querySelector('[data-xq-cell="vol"]');
    const dEl = rowEl.querySelector('[data-xq-cell="dot"]');
    const nextPriceText = price != null ? fmtNum(price, price >= 1000 ? 0 : 2) : '-';
    const nextPriceCls = `${priceCls} font-semibold min-w-[3.5rem] text-right`;
    const nextChgCls = `${cls} w-14 text-right`;
    const nextPctCls = `${limSt ? priceCls : cls} min-w-[3.2rem] text-right`;
    const nextVolText = vol != null ? fmtNum(vol) : '-';
    if (pEl) {
      if (pEl.textContent !== nextPriceText) pEl.textContent = nextPriceText;
      if (pEl.className !== nextPriceCls) pEl.className = nextPriceCls;
    }
    if (cEl) {
      if (cEl.textContent !== chgStr) cEl.textContent = chgStr;
      if (cEl.className !== nextChgCls) cEl.className = nextChgCls;
    }
    if (pctEl) {
      if (pctEl.textContent !== pctStr) pctEl.textContent = pctStr;
      if (pctEl.className !== nextPctCls) pctEl.className = nextPctCls;
    }
    if (vEl && vEl.textContent !== nextVolText) vEl.textContent = nextVolText;
    if (dEl && dEl.innerHTML !== limDot) dEl.innerHTML = limDot;
  }
}

let _specialQuoteRefreshTimer = null;
let _specialQuoteFetchInFlight = false;

async function loadSpecialQuotes(forceRefresh = false, silent = false) {
  const listEl = document.getElementById('specialQuoteList');
  if (!listEl) return;
  if (!_specialQuoteRefreshTimer) {
    _specialQuoteRefreshTimer = setInterval(() => {
      if (state.instCardMode === 'special' && document.visibilityState === 'visible') {
        loadSpecialQuotes(false, true);
      }
    }, 45000);
  }
  if (state.specialQuotesData && !forceRefresh && !silent) {
    renderSpecialQuotesBody();
    // 盤中切回台股特別報價時，背景以伺服器快取週期刷新即時排行（不強制穿透 MIS 限流）
    if (state.bridgeStatus?.marketOpen) {
      loadSpecialQuotes(false, true);
    }
    return;
  }
  if (_specialQuoteFetchInFlight) return;
  _specialQuoteFetchInFlight = true;
  if (!silent && !state.specialQuotesData) {
    listEl.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">載入台股即時特別報價中...</div>';
  }
  try {
    const qStr = forceRefresh ? '?force=1' : '';
    const resp = await fetch(`${state.bridgeUrl}/api/special_quotes${qStr}`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok) {
        // 避免盤中偶發降級覆蓋已顯示的即時報價
        if (state.specialQuotesData?.isRealtime && !data.isRealtime && state.bridgeStatus?.marketOpen) {
          return;
        }
        state.specialQuotesData = data;
        renderSpecialQuotesBody();
        return;
      }
    }
  } catch (_e) {
  } finally {
    _specialQuoteFetchInFlight = false;
  }
  if (silent && state.specialQuotesData) return;
  // XQ 主機未開機時：以靜態預載清單建置離線特別報價排行
  const baseList = (state.stocksIndexList || []).filter(s => s.close != null && s.prevClose > 0).map(s => {
    const chg = s.close - s.prevClose;
    const pct = (chg / s.prevClose) * 100;
    return { code: s.code, name: s.name, market: s.market || 'tse', price: s.close, change: chg, changePct: pct, volume: s.volume || 0 };
  });
  if (baseList.length) {
    state.specialQuotesData = {
      ok: true,
      source: '離線精選預載排行 (XQ主機未開機)',
      byVol: [...baseList].sort((a, b) => b.volume - a.volume),
      byGain: [...baseList].sort((a, b) => b.changePct - a.changePct),
      byLoss: [...baseList].sort((a, b) => a.changePct - b.changePct),
    };
    renderSpecialQuotesBody();
    return;
  }
  listEl.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">目前為離線模式，請點選查詢列或搜尋個股查看日K線</div>';
}

function setSpecialQuoteTab(tab) {
  state.specialQuoteTab = tab;
  const sel = document.getElementById('specialQuoteSelect');
  if (sel && sel.value !== tab) sel.value = tab;
  renderSpecialQuotesBody();
}

function renderSpecialQuotesBody() {
  const listEl = document.getElementById('specialQuoteList');
  const srcEl = document.getElementById('specialQuoteSourceBar');
  const data = state.specialQuotesData;
  if (!listEl || !data) return;
  if (srcEl) {
    srcEl.textContent = data.source || '';
    srcEl.className = data.isRealtime
      ? 'text-[9.5px] font-mono text-emerald-300 mb-1 truncate shrink-0'
      : 'text-[9px] text-terminal-muted mb-1 truncate shrink-0';
  }
  const rows = data[state.specialQuoteTab] || [];
  if (!rows.length) {
    listEl.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">尚無符合此條件之排行資料</div>';
    return;
  }
  const prevScrollTop = listEl.scrollTop;
  const isVolTab = state.specialQuoteTab === 'byVol' || state.specialQuoteTab === 'byGain' || state.specialQuoteTab === 'byLoss';
  listEl.innerHTML = rows.map(r => {
    const liveQ = state.liveQuotesMap[r.code];
    const hasFreshLiveQ = Boolean(liveQ && liveQ.price != null && (liveQ.source === 'xq_dde' || liveQ.source === 'twse_mis' || liveQ.source === 'cnyes_live'));
    const dispPrice = hasFreshLiveQ ? Number(liveQ.price) : Number(r.price);
    const prevC = (hasFreshLiveQ && liveQ.prevClose > 0)
      ? Number(liveQ.prevClose)
      : (r.prevClose > 0 ? Number(r.prevClose) : ((r.price != null && r.change != null) ? (Number(r.price) - Number(r.change)) : 0));
    const dispChg = (prevC > 0 && Number.isFinite(dispPrice)) ? (dispPrice - prevC) : Number(r.change || 0);
    const dispPct = (prevC > 0 && Number.isFinite(dispPrice)) ? ((dispChg / prevC) * 100) : Number(r.changePct || 0);
    const dispVol = (hasFreshLiveQ && liveQ.volume > 0) ? Math.round(Number(liveQ.volume)) : Number(r.volume || 0);
    const isUp = dispChg >= 0;
    const cls = isUp ? 'text-terminal-up' : 'text-terminal-down';
    const limSt = getTwLimitState(dispPrice, prevC, r.code, r.market || 'tse');
    const pCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : cls);
    const limDot = limSt === 'up' ? '<span class="limit-lamp-dot-up" title="漲停"></span>' : (limSt === 'down' ? '<span class="limit-lamp-dot-down" title="跌停"></span>' : '');
    const safeName = (r.name || r.code).replace(/'/g, "\\'");
    const metricText = isVolTab ? `${fmtNum(dispVol)}張` : (r.metricLabel || `${fmtNum(dispVol)}張`);
    const isCurrent = state.currentStockId === r.code;
    return `
      <div onclick="selectMarketStock('${r.code}', '${r.market || 'tse'}', '${safeName}')" oncontextmenu="openStockContextMenu(event, '${r.code}', '${r.market || 'tse'}', '${safeName}');" class="flex items-center justify-between py-1.5 px-1 rounded cursor-pointer tabular-nums ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/70'}">
        <div class="flex items-center gap-1.5 truncate">
          ${limDot}
          <span class="font-mono font-bold text-white">${r.code}</span>
          <span class="text-slate-300 truncate">${r.name}</span>
        </div>
        <div class="flex items-center gap-2 font-mono text-[11px] shrink-0">
          <span class="text-sky-300">${metricText}</span>
          <span class="${pCls} font-semibold min-w-[3.5rem] text-right">${fmtNum(dispPrice, 2)}</span>
          <span class="${limSt ? pCls : cls} min-w-[3.5rem] text-right">${dispPct >= 0 ? '+' : ''}${dispPct.toFixed(2)}%</span>
        </div>
      </div>`;
  }).join('');
  listEl.scrollTop = prevScrollTop;
  syncScreenerDotBlinkTimer();
}

// ============================================================================
// 擴充即時報價：1) 籌碼主力報價 2) 區間漲跌幅報價 3) 估值殖利率報價
// ============================================================================
const _extraQuoteState = {
  chipSub: localStorage.getItem('extra_quote_chip_sub_v1') || 'foreign_buy',
  chipPeriod: parseInt(localStorage.getItem('extra_quote_chip_period_v1') || '1', 10) || 1,
  rangePeriod: parseInt(localStorage.getItem('extra_quote_range_period_v1') || '5', 10) || 5,
  rangeSide: localStorage.getItem('extra_quote_range_side_v1') || 'gain',
  valSub: localStorage.getItem('extra_quote_val_sub_v1') || 'yield_high',
  cache: {},
  inFlight: false,
  timer: null,
};

function _extraQuoteParamsForMode(mode) {
  if (mode === 'chip_quotes') {
    return { kind: 'chip', sub: _extraQuoteState.chipSub, period: _extraQuoteState.chipPeriod, side: 'gain' };
  }
  if (mode === 'range_perf') {
    return { kind: 'range', sub: '', period: _extraQuoteState.rangePeriod, side: _extraQuoteState.rangeSide };
  }
  return { kind: 'valuation', sub: _extraQuoteState.valSub, period: 5, side: 'gain' };
}

function renderExtraQuotesControlBar(mode) {
  const bar = document.getElementById('extraQuotesControlBar');
  if (!bar) return;
  if (mode === 'chip_quotes') {
    const sub = _extraQuoteState.chipSub;
    const isMain = sub === 'main_buy' || sub === 'main_sell';
    const per = _extraQuoteState.chipPeriod;
    bar.innerHTML = `
      <select onchange="setExtraQuoteParam('chipSub', this.value)" class="flex-1 min-w-0 bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-[11px] font-medium text-amber-300 focus:outline-none focus:border-terminal-accent cursor-pointer">
        <optgroup label="外資 / 投信 / 自營 / 三大法人">
          <option value="foreign_buy" ${sub === 'foreign_buy' ? 'selected' : ''}>外資買超排行</option>
          <option value="foreign_sell" ${sub === 'foreign_sell' ? 'selected' : ''}>外資賣超排行</option>
          <option value="trust_buy" ${sub === 'trust_buy' ? 'selected' : ''}>投信買超排行</option>
          <option value="trust_sell" ${sub === 'trust_sell' ? 'selected' : ''}>投信賣超排行</option>
          <option value="dealer_buy" ${sub === 'dealer_buy' ? 'selected' : ''}>自營商買超排行</option>
          <option value="dealer_sell" ${sub === 'dealer_sell' ? 'selected' : ''}>自營商賣超排行</option>
          <option value="inst_buy" ${sub === 'inst_buy' ? 'selected' : ''}>三大法人合計買超</option>
          <option value="inst_sell" ${sub === 'inst_sell' ? 'selected' : ''}>三大法人合計賣超</option>
        </optgroup>
        <optgroup label="主力進出 (嘉實/XQ同源)">
          <option value="main_buy" ${sub === 'main_buy' ? 'selected' : ''}>主力買超排行</option>
          <option value="main_sell" ${sub === 'main_sell' ? 'selected' : ''}>主力賣超排行</option>
        </optgroup>
        <optgroup label="大戶籌碼與大額資金">
          <option value="big_400" ${sub === 'big_400' ? 'selected' : ''}>大戶 · 400張以上持股比例</option>
          <option value="big_1000" ${sub === 'big_1000' ? 'selected' : ''}>大戶 · 千張超大戶持股比例</option>
          <option value="big_amt_buy" ${sub === 'big_amt_buy' ? 'selected' : ''}>大戶 · 法人大額買超金額(億)</option>
          <option value="big_amt_sell" ${sub === 'big_amt_sell' ? 'selected' : ''}>大戶 · 法人大額賣超金額(億)</option>
        </optgroup>
      </select>
      ${isMain ? `
        <select onchange="setExtraQuoteParam('chipPeriod', this.value)" title="主力統計天數" class="bg-terminal-bg border border-terminal-border rounded px-1.5 py-1 text-[10.5px] text-sky-300 cursor-pointer">
          <option value="1" ${per === 1 ? 'selected' : ''}>1日</option>
          <option value="5" ${per === 5 ? 'selected' : ''}>5日</option>
          <option value="10" ${per === 10 ? 'selected' : ''}>10日</option>
        </select>` : ''}
      <button type="button" onclick="loadExtraQuotes('chip_quotes', true)" class="px-2 py-1 rounded bg-terminal-bg border border-terminal-border text-sky-400 hover:border-sky-400 shrink-0 cursor-pointer">重整</button>
    `;
  } else if (mode === 'range_perf') {
    const per = _extraQuoteState.rangePeriod;
    const sd = _extraQuoteState.rangeSide;
    const pBtn = (d, lbl) => `<button type="button" onclick="setExtraQuoteParam('rangePeriod', ${d})" class="px-1.5 py-0.5 rounded border text-[10.5px] cursor-pointer ${per === d ? 'bg-sky-500/25 border-sky-400 text-sky-200 font-bold' : 'bg-terminal-bg border-terminal-border text-slate-300 hover:text-white'}">${lbl}</button>`;
    bar.innerHTML = `
      <div class="flex items-center gap-1 flex-wrap">
        ${pBtn(5, '5日')}
        ${pBtn(10, '10日')}
        ${pBtn(20, '20日')}
        ${pBtn(60, '60日')}
        <select onchange="setExtraQuoteParam('rangeSide', this.value)" class="bg-terminal-bg border border-terminal-border rounded px-1.5 py-0.5 text-[10.5px] font-semibold cursor-pointer ${sd === 'gain' ? 'text-rose-300' : 'text-emerald-300'}">
          <option value="gain" ${sd === 'gain' ? 'selected' : ''}>區間漲幅排行</option>
          <option value="loss" ${sd === 'loss' ? 'selected' : ''}>區間跌幅排行</option>
        </select>
      </div>
      <button type="button" onclick="loadExtraQuotes('range_perf', true)" class="px-2 py-0.5 rounded bg-terminal-bg border border-terminal-border text-sky-400 hover:border-sky-400 shrink-0 cursor-pointer">重整</button>
    `;
  } else {
    const sub = _extraQuoteState.valSub;
    bar.innerHTML = `
      <select onchange="setExtraQuoteParam('valSub', this.value)" class="flex-1 min-w-0 bg-terminal-bg border border-terminal-border rounded px-2 py-1 text-[11px] font-medium text-emerald-300 focus:outline-none focus:border-terminal-accent cursor-pointer">
        <option value="yield_high" ${sub === 'yield_high' ? 'selected' : ''}>高殖利率排行 (Dividend Yield)</option>
        <option value="pe_low" ${sub === 'pe_low' ? 'selected' : ''}>低本益比排行 (低 PE)</option>
        <option value="pe_high" ${sub === 'pe_high' ? 'selected' : ''}>高本益比排行 (高 PE)</option>
        <option value="pb_low" ${sub === 'pb_low' ? 'selected' : ''}>低股價淨值比排行 (低 PB)</option>
        <option value="value_pick" ${sub === 'value_pick' ? 'selected' : ''}>高息低估精選 (殖利率≥4% 且 PE≤15)</option>
      </select>
      <button type="button" onclick="loadExtraQuotes('valuation_quotes', true)" class="px-2 py-1 rounded bg-terminal-bg border border-terminal-border text-sky-400 hover:border-sky-400 shrink-0 cursor-pointer">重整</button>
    `;
  }
}

function setExtraQuoteParam(key, val) {
  if (key === 'chipSub') {
    _extraQuoteState.chipSub = String(val);
    localStorage.setItem('extra_quote_chip_sub_v1', _extraQuoteState.chipSub);
  } else if (key === 'chipPeriod') {
    _extraQuoteState.chipPeriod = parseInt(val, 10) || 1;
    localStorage.setItem('extra_quote_chip_period_v1', String(_extraQuoteState.chipPeriod));
  } else if (key === 'rangePeriod') {
    _extraQuoteState.rangePeriod = parseInt(val, 10) || 5;
    localStorage.setItem('extra_quote_range_period_v1', String(_extraQuoteState.rangePeriod));
  } else if (key === 'rangeSide') {
    _extraQuoteState.rangeSide = String(val) === 'loss' ? 'loss' : 'gain';
    localStorage.setItem('extra_quote_range_side_v1', _extraQuoteState.rangeSide);
  } else if (key === 'valSub') {
    _extraQuoteState.valSub = String(val);
    localStorage.setItem('extra_quote_val_sub_v1', _extraQuoteState.valSub);
  }
  loadExtraQuotes(state.instCardMode, false);
}

async function loadExtraQuotes(mode, forceRefresh = false, silent = false) {
  if (!['chip_quotes', 'range_perf', 'valuation_quotes'].includes(mode)) return;
  renderExtraQuotesControlBar(mode);
  const listEl = document.getElementById('extraQuotesList');
  if (!listEl) return;

  if (!_extraQuoteState.timer) {
    _extraQuoteState.timer = setInterval(() => {
      if (['chip_quotes', 'range_perf', 'valuation_quotes'].includes(state.instCardMode) && document.visibilityState === 'visible') {
        loadExtraQuotes(state.instCardMode, false, true);
      }
    }, 15000);
  }

  const p = _extraQuoteParamsForMode(mode);
  const cacheKey = `${p.kind}|${p.sub}|${p.period}|${p.side}`;
  const cached = _extraQuoteState.cache[cacheKey];
  if (cached && !forceRefresh && !silent) {
    renderExtraQuotesBody(cached);
    if (state.bridgeStatus?.marketOpen) {
      loadExtraQuotes(mode, false, true);
    }
    return;
  }
  if (_extraQuoteState.inFlight) return;
  _extraQuoteState.inFlight = true;
  if (!silent && !cached) {
    listEl.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">載入台股即時報價資料中...</div>';
  }
  try {
    const qs = new URLSearchParams({
      kind: p.kind,
      sub: p.sub,
      period: String(p.period),
      side: p.side,
      limit: '30',
      force: forceRefresh ? '1' : '0',
    });
    const resp = await fetch(`${state.bridgeUrl}/api/extra_quotes?${qs.toString()}`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok) {
        _extraQuoteState.cache[cacheKey] = data;
        if (state.instCardMode === mode) {
          renderExtraQuotesBody(data);
        }
        return;
      }
    }
    if (!silent && !cached) {
      listEl.innerHTML = '<div class="text-[11px] text-amber-300 py-6 text-center">目前無法取得即時報價，請確認本機橋接或雲端後端連線</div>';
    }
  } catch (_e) {
    if (!silent && !cached) {
      listEl.innerHTML = '<div class="text-[11px] text-amber-300 py-6 text-center">連線逾時，請稍後點擊「重整」再試</div>';
    }
  } finally {
    _extraQuoteState.inFlight = false;
  }
}

function renderExtraQuotesBody(data) {
  const listEl = document.getElementById('extraQuotesList');
  const srcEl = document.getElementById('extraQuotesSourceBar');
  if (!listEl || !data) return;
  if (srcEl) {
    srcEl.textContent = data.source || '';
    srcEl.className = data.isRealtime
      ? 'text-[9.5px] font-mono text-emerald-300 mb-1 truncate shrink-0'
      : 'text-[9.5px] font-mono text-terminal-muted mb-1 truncate shrink-0';
  }
  const rows = Array.isArray(data.items) ? data.items : [];
  if (!rows.length) {
    listEl.innerHTML = '<div class="text-[11px] text-terminal-muted py-6 text-center">尚無符合此條件之即時報價資料</div>';
    return;
  }
  const prevScrollTop = listEl.scrollTop;
  listEl.innerHTML = rows.map(r => {
    const liveQ = state.liveQuotesMap[r.code];
    const hasFreshLiveQ = Boolean(liveQ && liveQ.price != null && (liveQ.source === 'xq_dde' || liveQ.source === 'twse_mis' || liveQ.source === 'cnyes_live'));
    const dispPrice = hasFreshLiveQ ? Number(liveQ.price) : (r.price != null ? Number(r.price) : null);
    const prevC = (hasFreshLiveQ && liveQ.prevClose > 0)
      ? Number(liveQ.prevClose)
      : (r.prevClose > 0 ? Number(r.prevClose) : 0);
    const dispChg = (prevC > 0 && dispPrice != null) ? (dispPrice - prevC) : Number(r.change || 0);
    const dispPct = (prevC > 0 && dispPrice != null) ? ((dispChg / prevC) * 100) : Number(r.changePct || 0);
    const isUp = dispChg >= 0;
    const cls = isUp ? 'text-terminal-up' : 'text-terminal-down';
    const limSt = getTwLimitState(dispPrice, prevC, r.code, r.market || 'tse');
    const pCls = limSt === 'up' ? 'limit-lamp-pill-up' : (limSt === 'down' ? 'limit-lamp-pill-down' : cls);
    const limDot = limSt === 'up' ? '<span class="limit-lamp-dot-up" title="漲停"></span>' : (limSt === 'down' ? '<span class="limit-lamp-dot-down" title="跌停"></span>' : '');
    const safeName = (r.name || r.code).replace(/'/g, "\\'");
    const isCurrent = state.currentStockId === r.code;
    const mVal = Number(r.metricVal || 0);
    const metricCls = data.kind === 'range'
      ? (mVal >= 0 ? 'text-rose-300 font-bold' : 'text-emerald-300 font-bold')
      : (data.kind === 'chip' && (String(data.sub || '').endsWith('_sell'))
        ? 'text-emerald-300 font-semibold'
        : 'text-amber-300 font-semibold');
    return `
      <div onclick="selectMarketStock('${r.code}', '${r.market || 'tse'}', '${safeName}')" oncontextmenu="openStockContextMenu(event, '${r.code}', '${r.market || 'tse'}', '${safeName}');" class="flex items-center justify-between py-1.5 px-1 rounded cursor-pointer tabular-nums ${isCurrent ? 'bg-terminal-accent/25 border-l-2 border-terminal-accent' : 'hover:bg-slate-800/70'}">
        <div class="flex items-center gap-1.5 truncate min-w-0">
          ${limDot}
          <span class="font-mono font-bold text-white shrink-0">${r.code}</span>
          <span class="text-slate-300 truncate">${r.name}</span>
          ${r.subMetric ? `<span class="text-[9.5px] font-mono text-slate-400 shrink-0">${r.subMetric}</span>` : ''}
        </div>
        <div class="flex items-center gap-1.5 font-mono text-[11px] shrink-0">
          <span class="${metricCls}">${r.metricLabel || '-'}</span>
          <span class="${pCls} font-semibold min-w-[3.3rem] text-right">${dispPrice != null ? fmtNum(dispPrice, 2) : '-'}</span>
          <span class="${limSt ? pCls : cls} min-w-[3.3rem] text-right">${dispPct >= 0 ? '+' : ''}${dispPct.toFixed(2)}%</span>
        </div>
      </div>`;
  }).join('');
  listEl.scrollTop = prevScrollTop;
  syncScreenerDotBlinkTimer();
}
// ============================================================================
const TRADE_ADVICE_LOG_STORAGE_KEY = 'screener_trade_advice_log_v1';
const TRADE_ADVICE_MODAL_CFG_KEY = 'trade_advice_modal_cfg_v1';

function _loadTradeAdviceLogMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(TRADE_ADVICE_LOG_STORAGE_KEY) || '{}');
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  } catch (_e) {
    return {};
  }
}

function _saveTradeAdviceLogMap(mapObj) {
  try {
    localStorage.setItem(TRADE_ADVICE_LOG_STORAGE_KEY, JSON.stringify(mapObj));
  } catch (_e) {}
}

function recordScreenerTradeAdviceLogs(items, tfLabel = '日K', updatedAt = '') {
  if (!Array.isArray(items) || !items.length) return;
  const mapObj = _loadTradeAdviceLogMap();
  const nowTw = new Date(Date.now() + 8 * 3600000);
  const nowStr = `${String(nowTw.getUTCMonth() + 1).padStart(2, '0')}/${String(nowTw.getUTCDate()).padStart(2, '0')} ${updatedAt || nowTw.toISOString().slice(11, 19)}`;
  let changed = false;

  for (const r of items) {
    if (!r || !r.code || !r.tradeAdviceKey) continue;
    const code = String(r.code);
    const list = Array.isArray(mapObj[code]) ? mapObj[code] : [];
    const trigTime = String(r.tradeAdviceTriggerTime || (String(r.lastDate || '').length >= 16 ? String(r.lastDate).slice(5, 16) : String(r.lastDate || '').slice(5, 10)) || nowStr);
    const prev = list[0];
    const isDup = Boolean(
      prev &&
      prev.key === r.tradeAdviceKey &&
      prev.barDate === String(r.lastDate || '') &&
      prev.tf === tfLabel &&
      Number(prev.score) === Number(r.tradeAdviceScore)
    );
    if (!isDup) {
      list.unshift({
        time: nowStr,
        trigTime,
        barDate: String(r.lastDate || ''),
        tf: tfLabel,
        key: r.tradeAdviceKey,
        label: r.tradeAdviceLabel || r.tradeAdviceKey,
        score: r.tradeAdviceScore ?? null,
        price: r.price ?? null,
        changePct: r.changePct ?? null,
        pat3kName: r.pat3kName || '',
        reason: r.tradeAdviceReason || '',
      });
      mapObj[code] = list.slice(0, 50);
      changed = true;
    }
  }
  if (changed) {
    // 僅保留最近活躍的 150 檔避免 localStorage 膨脹
    const keys = Object.keys(mapObj);
    if (keys.length > 150) {
      keys.slice(0, keys.length - 150).forEach(k => delete mapObj[k]);
    }
    _saveTradeAdviceLogMap(mapObj);
    if (state._tradeAdviceModalStock && !document.getElementById('tradeAdviceHistoryModal')?.classList.contains('hidden')) {
      renderTradeAdviceHistoryModalBody();
    }
  }
}

function getDefaultTradeAdviceModalCfg() {
  return {
    width: 560,
    height: 480,
    fontSize: 12,
    bg: '#0f172a',
    border: '#38bdf8',
    titleColor: '#7dd3fc',
    textColor: '#e2e8f0',
    pos: null,
  };
}

function getTradeAdviceModalCfg() {
  const def = getDefaultTradeAdviceModalCfg();
  if (!state.tradeAdviceModalCfg) {
    try {
      const s = JSON.parse(localStorage.getItem(TRADE_ADVICE_MODAL_CFG_KEY) || 'null');
      if (s && typeof s === 'object') state.tradeAdviceModalCfg = s;
    } catch (_e) {}
  }
  return { ...def, ...(state.tradeAdviceModalCfg || {}) };
}

function saveTradeAdviceModalCfg(cfg) {
  state.tradeAdviceModalCfg = cfg;
  try { localStorage.setItem(TRADE_ADVICE_MODAL_CFG_KEY, JSON.stringify(cfg)); } catch (_e) {}
  applyTradeAdviceModalStyle();
}

function applyTradeAdviceModalStyle() {
  const win = document.getElementById('tradeAdviceHistoryWin');
  const titleEl = document.getElementById('tradeAdviceHistoryTitle');
  const bodyEl = document.getElementById('tradeAdviceHistoryBody');
  if (!win) return;
  const cfg = getTradeAdviceModalCfg();
  const w = Math.max(340, Math.min(1000, Number(cfg.width) || 560));
  const h = Math.max(240, Math.min(820, Number(cfg.height) || 480));
  const fs = Math.max(10, Math.min(22, Number(cfg.fontSize) || 12));

  win.style.width = `${w}px`;
  win.style.height = `${h}px`;
  win.style.backgroundColor = cfg.bg || '#0f172a';
  win.style.border = `2px solid ${cfg.border || '#38bdf8'}`;
  win.style.color = cfg.textColor || '#e2e8f0';
  win.style.fontSize = `${fs}px`;
  if (titleEl) titleEl.style.color = cfg.titleColor || '#7dd3fc';
  if (bodyEl) bodyEl.style.fontSize = `${fs}px`;

  if (cfg.pos && Number.isFinite(cfg.pos.x) && Number.isFinite(cfg.pos.y)) {
    const maxX = Math.max(8, window.innerWidth - Math.min(w, window.innerWidth - 16) - 8);
    const maxY = Math.max(8, window.innerHeight - Math.min(h, window.innerHeight - 16) - 8);
    win.style.transform = '';
    win.style.left = `${Math.round(Math.max(8, Math.min(cfg.pos.x, maxX)))}px`;
    win.style.top = `${Math.round(Math.max(8, Math.min(cfg.pos.y, maxY)))}px`;
  } else {
    win.style.left = '50%';
    win.style.top = '50%';
    win.style.transform = 'translate(-50%, -50%)';
  }
}

function initTradeAdviceModalDragAndResize() {
  const win = document.getElementById('tradeAdviceHistoryWin');
  const header = document.getElementById('tradeAdviceHistoryHeader');
  if (!win || !header || win.dataset.dragInit === '1') return;
  win.dataset.dragInit = '1';

  let drag = null;
  header.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest('button')) return;
    const rect = win.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, sl: rect.left, st: rect.top };
    win.style.transform = '';
    win.style.left = `${Math.round(rect.left)}px`;
    win.style.top = `${Math.round(rect.top)}px`;
    try { header.setPointerCapture(e.pointerId); } catch (_e) {}
  });
  header.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const maxX = Math.max(8, window.innerWidth - win.offsetWidth - 8);
    const maxY = Math.max(8, window.innerHeight - win.offsetHeight - 8);
    const nx = Math.max(8, Math.min(maxX, drag.sl + (e.clientX - drag.sx)));
    const ny = Math.max(8, Math.min(maxY, drag.st + (e.clientY - drag.sy)));
    win.style.left = `${Math.round(nx)}px`;
    win.style.top = `${Math.round(ny)}px`;
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    try { header.releasePointerCapture(e.pointerId); } catch (_e) {}
    const rect = win.getBoundingClientRect();
    const cfg = getTradeAdviceModalCfg();
    cfg.pos = { x: Math.round(rect.left), y: Math.round(rect.top) };
    saveTradeAdviceModalCfg(cfg);
    drag = null;
  };
  header.addEventListener('pointerup', endDrag);
  header.addEventListener('pointercancel', endDrag);

  if (typeof ResizeObserver !== 'undefined') {
    let rzTimer = null;
    const ro = new ResizeObserver(() => {
      if (document.getElementById('tradeAdviceHistoryModal')?.classList.contains('hidden')) return;
      clearTimeout(rzTimer);
      rzTimer = setTimeout(() => {
        const w = Math.round(win.offsetWidth);
        const h = Math.round(win.offsetHeight);
        if (w >= 340 && h >= 240) {
          const cfg = getTradeAdviceModalCfg();
          if (Math.abs(cfg.width - w) > 2 || Math.abs(cfg.height - h) > 2) {
            cfg.width = w;
            cfg.height = h;
            state.tradeAdviceModalCfg = cfg;
            try { localStorage.setItem(TRADE_ADVICE_MODAL_CFG_KEY, JSON.stringify(cfg)); } catch (_e) {}
            const bar = document.getElementById('tradeAdviceHistoryStyleBar');
            if (bar && !bar.classList.contains('hidden')) renderTradeAdviceModalStyleBar();
          }
        }
      }, 250);
    });
    ro.observe(win);
  }
}

function toggleTradeAdviceModalStyleBar() {
  const bar = document.getElementById('tradeAdviceHistoryStyleBar');
  if (!bar) return;
  bar.classList.toggle('hidden');
  if (!bar.classList.contains('hidden')) renderTradeAdviceModalStyleBar();
}

function renderTradeAdviceModalStyleBar() {
  const bar = document.getElementById('tradeAdviceHistoryStyleBar');
  if (!bar) return;
  const cfg = getTradeAdviceModalCfg();
  bar.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 font-mono">
      <label class="inline-flex items-center gap-1 text-slate-300"><span>寬</span>
        <input type="number" min="340" max="1000" step="20" value="${cfg.width}" oninput="updateTradeAdviceModalCfgField('width', this.value)" class="w-16 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-center text-white">
      </label>
      <label class="inline-flex items-center gap-1 text-slate-300"><span>高</span>
        <input type="number" min="240" max="820" step="20" value="${cfg.height}" oninput="updateTradeAdviceModalCfgField('height', this.value)" class="w-16 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-center text-white">
      </label>
      <label class="inline-flex items-center gap-1 text-slate-300"><span>字型</span>
        <input type="number" min="10" max="22" step="1" value="${cfg.fontSize}" oninput="updateTradeAdviceModalCfgField('fontSize', this.value)" class="w-12 bg-terminal-panel border border-terminal-border rounded px-1 py-0.5 text-center text-white">px
      </label>
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-200"><input type="color" value="${cfg.bg}" oninput="updateTradeAdviceModalCfgField('bg', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>底色</span></label>
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-200"><input type="color" value="${cfg.border}" oninput="updateTradeAdviceModalCfgField('border', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>邊框</span></label>
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-200"><input type="color" value="${cfg.titleColor}" oninput="updateTradeAdviceModalCfgField('titleColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>標題</span></label>
      <label class="inline-flex items-center gap-1 cursor-pointer text-slate-200"><input type="color" value="${cfg.textColor}" oninput="updateTradeAdviceModalCfgField('textColor', this.value)" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>文字</span></label>
      <button type="button" onclick="resetTradeAdviceModalCfg()" class="ml-auto px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 cursor-pointer">↺ 恢復預設</button>
    </div>
  `;
}

function updateTradeAdviceModalCfgField(field, val) {
  const cfg = getTradeAdviceModalCfg();
  if (field === 'bg' || field === 'border' || field === 'titleColor' || field === 'textColor') {
    cfg[field] = String(val);
  } else {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    const lim = { width: [340, 1000], height: [240, 820], fontSize: [10, 22] }[field] || [0, 9999];
    cfg[field] = Math.max(lim[0], Math.min(lim[1], n));
  }
  saveTradeAdviceModalCfg(cfg);
}

function resetTradeAdviceModalCfg() {
  saveTradeAdviceModalCfg(getDefaultTradeAdviceModalCfg());
  renderTradeAdviceModalStyleBar();
}

function clearCurrentStockTradeAdviceLog() {
  const target = state._tradeAdviceModalStock;
  if (!target?.code) return;
  const mapObj = _loadTradeAdviceLogMap();
  delete mapObj[target.code];
  _saveTradeAdviceLogMap(mapObj);
  renderTradeAdviceHistoryModalBody();
}

function openTradeAdviceHistoryModal(code, market = 'tse', name = '') {
  const modal = document.getElementById('tradeAdviceHistoryModal');
  if (!modal) return;
  state._tradeAdviceModalStock = { code: String(code), market: String(market || 'tse'), name: String(name || code) };
  initTradeAdviceModalDragAndResize();
  applyTradeAdviceModalStyle();
  modal.classList.remove('hidden');
  renderTradeAdviceHistoryModalBody();

  // 若主圖尚未載入此個股，背景載入完畢後自動補齊該股近 60 根 K 棒之歷史觸發紀錄
  if (state.currentStockId !== String(code) && typeof selectMarketStock === 'function') {
    Promise.resolve(selectMarketStock(String(code), String(market || 'tse'), String(name || code))).then(() => {
      if (state._tradeAdviceModalStock?.code === String(code) && !modal.classList.contains('hidden')) {
        renderTradeAdviceHistoryModalBody();
      }
    }).catch(() => {});
  }
}

function closeTradeAdviceHistoryModal() {
  document.getElementById('tradeAdviceHistoryModal')?.classList.add('hidden');
}

function renderTradeAdviceHistoryModalBody() {
  const titleEl = document.getElementById('tradeAdviceHistoryTitle');
  const bodyEl = document.getElementById('tradeAdviceHistoryBody');
  const target = state._tradeAdviceModalStock;
  if (!bodyEl || !target) return;
  if (titleEl) titleEl.textContent = `${target.code} ${target.name} · 即時買入/賣出建議觸發紀錄`;

  const badgeClsMap = {
    buy: 'bg-red-600/90 text-white border-white/80',
    rebound: 'bg-sky-600/90 text-white border-white/80',
    sell: 'bg-emerald-600/90 text-white border-white/80',
    clear: 'bg-emerald-950 text-white border-white/75',
    watch: 'bg-yellow-400/90 text-blue-800 border-white/80',
    flat: 'bg-white/95 text-slate-900 border-emerald-500',
  };
  const labelMap = { buy: '買進', rebound: '反彈', sell: '賣出', watch: '觀望', flat: '空手', clear: '出清' };
  const pill = (k, lbl) => `<span data-style-group="ta-pill" data-style-label="觸發紀錄 · 建議徽章" class="px-1.5 py-0.2 rounded border font-extrabold text-[0.82em] leading-tight shrink-0 ${badgeClsMap[k] || badgeClsMap.watch}">${lbl || labelMap[k] || k}</span>`;

  // 1. 本機即時監控累積觸發紀錄
  const logMap = _loadTradeAdviceLogMap();
  const liveLogs = Array.isArray(logMap[target.code]) ? logMap[target.code] : [];
  const liveHtml = liveLogs.length
    ? liveLogs.map(ev => `
        <div data-style-group="ta-row" data-style-label="觸發紀錄 · 紀錄列框" class="flex items-start justify-between gap-2 py-1.5 px-2 rounded bg-black/25 border border-white/10">
          <div class="flex items-center gap-1.5 flex-wrap min-w-0">
            ${pill(ev.key, ev.label)}
            <span data-style-group="ta-time" data-style-label="觸發紀錄 · 觸發日期/時間" class="font-mono opacity-90 shrink-0">${ev.trigTime || ev.time}</span>
            <span data-style-group="ta-tf" data-style-label="觸發紀錄 · 週期標籤" class="px-1 rounded bg-slate-800/90 text-amber-300 font-mono text-[0.82em]">${ev.tf || '日K'}</span>
            ${ev.pat3kName ? `<span data-style-group="ta-pat3k" data-style-label="觸發紀錄 · 3K型態" class="px-1 rounded bg-cyan-500/20 text-cyan-200 text-[0.82em]">3K:${ev.pat3kName}</span>` : ''}
            <span data-style-group="ta-reason" data-style-label="觸發紀錄 · 觸發原因" class="opacity-85 truncate">${ev.reason || ''}</span>
          </div>
          <div data-style-group="ta-price" data-style-label="觸發紀錄 · 價格與評分" class="font-mono text-right shrink-0 tabular-nums">
            <span class="font-bold">${ev.price != null ? fmtNum(ev.price, 2) : '-'}</span>
            ${ev.score != null ? `<span class="ml-1 opacity-75 text-[0.85em]">${ev.score}分</span>` : ''}
          </div>
        </div>
      `).join('')
    : '<div class="opacity-65 py-2 text-center">尚無即時輪詢累積紀錄（於即時智慧選股掃描觸發後將自動寫入）</div>';

  // 2. 若主圖正是此個股，掃描近 60 根 K 棒之真實「買進／反彈／賣出／出清」歷史觸發點
  let histRows = [];
  if (state.currentStockId === target.code && Array.isArray(state.klineData) && state.klineData.length && typeof computeTradeSignalDecisionAt === 'function') {
    const arr = state.klineData;
    const startI = Math.max(0, arr.length - 60);
    let prevKey = '';
    for (let i = startI; i < arr.length; i++) {
      const dec = computeTradeSignalDecisionAt(i);
      const k = dec?.key || 'watch';
      if (['buy', 'rebound', 'sell', 'clear'].includes(k) && k !== prevKey) {
        const b = arr[i];
        histRows.push({
          date: b.date,
          price: b.close,
          key: k,
          label: labelMap[k] || k,
          score: dec.score,
          tag: dec.strategyTag || '',
          pat3k: dec.pat3k?.name || '',
          reason: dec.actionNote || dec.reason || '',
        });
      }
      prevKey = k;
    }
    histRows.reverse();
  }
  const curTfLbl = SCREENER_TF_LABELS[state.klineTimeframe || '1D'] || state.klineTimeframe || '日K';
  const histHtml = state.currentStockId !== target.code
    ? '<div class="opacity-70 py-2 text-center">正在背景載入此股 K 線以回溯近 60 根歷史觸發紀錄…</div>'
    : (histRows.length
      ? histRows.map(h => `
          <div data-style-group="ta-row" data-style-label="觸發紀錄 · 紀錄列框" class="flex items-start justify-between gap-2 py-1.5 px-2 rounded bg-black/20 border border-white/10">
            <div class="flex items-center gap-1.5 flex-wrap min-w-0">
              ${pill(h.key, h.label)}
              <span data-style-group="ta-time" data-style-label="觸發紀錄 · 觸發日期/時間" class="font-mono opacity-95 shrink-0">${h.date}</span>
              ${h.tag ? `<span data-style-group="ta-tf" data-style-label="觸發紀錄 · 週期/模式標籤" class="px-1 rounded bg-sky-500/20 text-sky-200 font-mono text-[0.82em]">${h.tag}</span>` : ''}
              ${h.pat3k ? `<span data-style-group="ta-pat3k" data-style-label="觸發紀錄 · 3K型態" class="px-1 rounded bg-cyan-500/20 text-cyan-200 text-[0.82em]">3K:${h.pat3k}</span>` : ''}
              <span data-style-group="ta-reason" data-style-label="觸發紀錄 · 觸發原因" class="opacity-80 truncate">${h.reason}</span>
            </div>
            <div data-style-group="ta-price" data-style-label="觸發紀錄 · 價格與評分" class="font-mono text-right shrink-0 tabular-nums">
              <span class="font-bold">${fmtNum(h.price, 2)}</span>
              <span class="ml-1 opacity-75 text-[0.85em]">${h.score}分</span>
            </div>
          </div>
        `).join('')
      : '<div class="opacity-65 py-2 text-center">近 60 根 K 棒內無觸發買進／反彈／賣出／出清轉折</div>');

  bodyEl.innerHTML = `
    <div class="space-y-1.5">
      <div class="font-bold opacity-90 flex items-center justify-between">
        <span>⚡ 即時智慧選股觸發紀錄（共 ${liveLogs.length} 筆）</span>
      </div>
      <div class="space-y-1">${liveHtml}</div>
    </div>
    <div class="space-y-1.5 pt-2 border-t border-white/15">
      <div class="font-bold opacity-90 flex items-center justify-between">
        <span>📈 主圖近 60 根 ${curTfLbl} 投資建議轉折紀錄（共 ${histRows.length} 筆）</span>
      </div>
      <div class="space-y-1">${histHtml}</div>
    </div>
  `;
}
