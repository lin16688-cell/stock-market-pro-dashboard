/* Module: 07-chart-engine.js — Header/side panels, main Canvas chart engine, side cards, right intraday & tick tape */

/**
 * ============================================================================
 * 4. 更新頂部個股摘要列與右側籌碼/三率 DOM 卡片
 * ============================================================================
 */
function updateHeaderAndSidePanels() {
  const cfg = state.stockMeta || { code: state.currentStockId, name: state.currentStockId, sector: '-', enName: '-', pe: '-', yieldRate: '-', marginLimit: 0, marginBalance: 0, marginChange: 0, shortBalance: 0, shortChange: 0, quarters: [], grossMargin: [], opMargin: [], netMargin: [] };
  const lastBar = state.klineData[state.klineData.length - 1];
  const q = state.liveQuote;

  const curPrice = q ? q.price : (lastBar ? lastBar.close : null);
  const curPrevClose = q ? q.prevClose : (lastBar ? lastBar.prevClose : null);
  const curOpen = q ? q.open : (lastBar ? lastBar.open : null);
  const curHigh = q ? q.high : (lastBar ? lastBar.high : null);
  const curLow = q ? q.low : (lastBar ? lastBar.low : null);
  const curVol = q ? q.volume : (lastBar ? lastBar.volume : null);

  document.getElementById('stockSectorBadge').textContent = cfg.sector || '-';
  const enEl = document.getElementById('stockEnName');
  if (enEl) {
    const rawEn = String(cfg.enName || '').trim();
    const codeStr = String(cfg.code || state.currentStockId || '').trim();
    const nameStr = String(cfg.name || '').trim();
    const cleanedEn = rawEn
      .replace(new RegExp(`^${codeStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*·\\s*`, 'i'), '')
      .replace(/\s*\(FinMind.*\)$/i, '')
      .trim();
    const isRedundantEn = !cleanedEn || cleanedEn === '-' || cleanedEn === codeStr || cleanedEn === nameStr || cleanedEn === `${codeStr} · ${nameStr}`;
    if (isRedundantEn) {
      enEl.textContent = '';
      enEl.classList.add('hidden');
    } else {
      enEl.textContent = cleanedEn;
      enEl.classList.remove('hidden');
    }
  }
  updateDataSourceBadge();

  const hdrPrice = document.getElementById('hdrPrice');
  const hdrLimitBadge = document.getElementById('hdrLimitBadge');
  const hdrChange = document.getElementById('hdrChange');
  const hdrChangePct = document.getElementById('hdrChangePct');
  const fsStockBadge = document.getElementById('mainChartFsStockBadge');
  const codeU = String(state.currentStockId || '').toUpperCase();
  const isIdx = (cfg.sector || '').includes('指數') || ['TAIEX', 'TPEX', '^TWII'].includes(codeU);
  const isGlobal = !isIdx && ((cfg.sector || '').includes('國際') || !!GLOBAL_QUOTES_META[state.currentStockId] || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD'));
  const isFut = !isIdx && !isGlobal && ((cfg.sector || '').includes('期貨') || state.currentStockId.includes('*') || codeU.startsWith('FITX'));
  const dec = isGlobal ? getPriceDecimals(state.currentStockId, curPrice ?? curPrevClose) : 2;
  const curMarketHint = isIdx ? 'idx' : (isGlobal ? 'global' : (isFut ? 'fut' : ''));
  const curLimitSt = getTwLimitState(curPrice, curPrevClose, state.currentStockId, curMarketHint, cfg.sector || '');

  const splitChildStockEl = document.getElementById('splitChildStockLabel');
  if (splitChildStockEl) {
    const sCode = String(cfg.code || state.currentStockId || '').trim();
    const sName = String(cfg.name || state.marketByCode?.[sCode]?.name || '').trim();
    const sTxt = (sName && sName !== sCode) ? `${sCode} ${sName}` : sCode;
    if (splitChildStockEl.textContent !== sTxt) {
      splitChildStockEl.textContent = sTxt;
      splitChildStockEl.title = sTxt;
    }
  }
  if (fsStockBadge) {
    const fsName = cfg.name && cfg.name !== cfg.code ? ` ${cfg.name}` : '';
    const fsPriceText = curPrice !== null ? fmtNum(curPrice, dec) : '-';
    const fsChg = (curPrice !== null && curPrevClose) ? (curPrice - curPrevClose) : null;
    const fsColorCls = fsChg === null ? 'text-slate-200' : (fsChg > 0 ? 'text-terminal-up' : (fsChg < 0 ? 'text-terminal-down' : 'text-slate-200'));
    const nextFsHtml = `<span class="text-white font-bold">${cfg.code || state.currentStockId}${fsName}</span><span class="${fsColorCls} font-bold ml-1.5">${fsPriceText}</span>`;
    if (fsStockBadge._lastHtml !== nextFsHtml) {
      fsStockBadge._lastHtml = nextFsHtml;
      fsStockBadge.innerHTML = nextFsHtml;
    }
  }

  if (curPrice !== null && curPrevClose) {
    const change = curPrice - curPrevClose;
    const changePct = (change / curPrevClose) * 100;
    const isUp = change > 0;
    const isDown = change < 0;
    const colorClass = isUp ? 'text-terminal-up' : (isDown ? 'text-terminal-down' : 'text-slate-200');
    const arrow = isUp ? '▲' : (isDown ? '▼' : '▬');

    hdrPrice.textContent = fmtNum(curPrice, dec);
    const priceLampCls = curLimitSt === 'up' ? 'limit-lamp-up' : (curLimitSt === 'down' ? 'limit-lamp-down' : colorClass);
    hdrPrice.className = `font-mono text-xl sm:text-2xl font-bold tabular-nums tracking-tight px-1.5 py-0.5 rounded-md transition-colors ${priceLampCls}`;
    if (hdrLimitBadge) {
      if (curLimitSt === 'up') {
        hdrLimitBadge.innerHTML = '<span>●</span><span>漲停</span>';
        hdrLimitBadge.className = 'absolute -bottom-2 left-1/2 -translate-x-1/2 z-30 pointer-events-none inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[10px] leading-none font-bold tracking-wide whitespace-nowrap shadow limit-lamp-pill-up';
      } else if (curLimitSt === 'down') {
        hdrLimitBadge.innerHTML = '<span>●</span><span>跌停</span>';
        hdrLimitBadge.className = 'absolute -bottom-2 left-1/2 -translate-x-1/2 z-30 pointer-events-none inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[10px] leading-none font-bold tracking-wide whitespace-nowrap shadow limit-lamp-pill-down';
      } else {
        hdrLimitBadge.innerHTML = '';
        hdrLimitBadge.className = 'hidden';
      }
    }
    hdrChange.textContent = `${arrow} ${change > 0 ? '+' : ''}${fmtNum(change, dec)}`;
    hdrChange.className = `flex items-center gap-0.5 ${colorClass}`;
    hdrChangePct.textContent = `(${changePct > 0 ? '+' : ''}${changePct.toFixed(2)}%)`;
    hdrChangePct.className = colorClass;
  } else {
    hdrPrice.textContent = '-';
    hdrPrice.className = 'font-mono text-xl sm:text-2xl font-bold tabular-nums tracking-tight text-slate-200';
    if (hdrLimitBadge) { hdrLimitBadge.innerHTML = ''; hdrLimitBadge.className = 'hidden'; }
    hdrChange.textContent = '-';
    hdrChangePct.textContent = '(-)';
  }

  const getPriceColor = (val) => {
    const lim = getTwLimitState(val, curPrevClose, state.currentStockId, curMarketHint, cfg.sector || '');
    if (lim === 'up') return 'limit-lamp-pill-up';
    if (lim === 'down') return 'limit-lamp-pill-down';
    return (val !== null && curPrevClose)
      ? (val > curPrevClose ? 'text-terminal-up' : (val < curPrevClose ? 'text-terminal-down' : 'text-slate-200'))
      : 'text-slate-200';
  };
  const elOpen = document.getElementById('hdrOpen');
  elOpen.textContent = fmtNum(curOpen, dec);
  elOpen.className = `hm-val font-mono font-semibold mt-0.5 ${getPriceColor(curOpen)}`;

  const elHigh = document.getElementById('hdrHigh');
  elHigh.textContent = fmtNum(curHigh, dec);
  elHigh.className = `hm-val font-mono font-semibold mt-0.5 ${getPriceColor(curHigh)}`;

  const elLow = document.getElementById('hdrLow');
  elLow.textContent = fmtNum(curLow, dec);
  elLow.className = `hm-val font-mono font-semibold mt-0.5 ${getPriceColor(curLow)}`;

  const elClose = document.getElementById('hdrClose');
  if (elClose) {
    elClose.textContent = curPrice !== null ? fmtNum(curPrice, dec) : '-';
    elClose.className = `hm-val font-mono font-semibold mt-0.5 ${getPriceColor(curPrice)}`;
  }

  const elMetricChg = document.getElementById('hdrMetricChange');
  if (elMetricChg) {
    if (curPrice !== null && curPrevClose) {
      const chg = curPrice - curPrevClose;
      const chgPct = (chg / curPrevClose) * 100;
      const arrow = chg > 0 ? '▲' : (chg < 0 ? '▼' : '');
      const chgCls = chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-200');
      elMetricChg.textContent = `${arrow}${chg > 0 ? '+' : ''}${fmtNum(chg, dec)}`;
      elMetricChg.className = `hm-val font-mono font-semibold mt-0.5 ${chgCls}`;
      elMetricChg.title = `${chg > 0 ? '+' : ''}${fmtNum(chg, dec)} (${chgPct > 0 ? '+' : ''}${chgPct.toFixed(2)}%)`;
    } else {
      elMetricChg.textContent = '-';
      elMetricChg.className = 'hm-val font-mono font-semibold mt-0.5 text-slate-200';
      elMetricChg.title = '';
    }
  }

  document.getElementById('hdrPrevClose').textContent = fmtNum(curPrevClose, dec);
  const volLabelEl = document.getElementById('hdrVolumeLabel');
  const volWrap = document.getElementById('hdrMetricVolWrap');
  const amtWrap = document.getElementById('hdrMetricAmtWrap');
  const peWrap = document.getElementById('hdrMetricPEWrap');
  const yieldWrap = document.getElementById('hdrMetricYieldWrap');
  const peText = cfg.pe && cfg.pe !== '-' ? cfg.pe : '-';
  const yieldText = cfg.yieldRate && cfg.yieldRate !== '-' ? cfg.yieldRate : '-';

  if (volWrap) volWrap.classList.remove('hidden');
  if (amtWrap) amtWrap.classList.remove('hidden');
  if (peWrap) peWrap.classList.remove('hidden');
  if (yieldWrap) yieldWrap.classList.remove('hidden');

  if (isIdx) {
    // XQ DDE 指數 TotalVolume 單位為「萬元」(例: 58,251,068 萬元 = 5,825.1 億元)；官方收盤 bar.amount 單位為「元」，bar.volume 為「張」
    const qAmtYi = q
      ? (Number(q.amount) > 0 ? Number(q.amount) / 100000000 : (Number(q.volume) > 0 ? Number(q.volume) / 10000 : null))
      : null;
    const barAmtYi = (lastBar && Number(lastBar.amount) > 0) ? Number(lastBar.amount) / 100000000 : null;
    const sameDateBar = Boolean(q && lastBar && q.date && lastBar.date && q.date === lastBar.date);
    const idxAmtYi = sameDateBar
      ? (Math.max(qAmtYi || 0, barAmtYi || 0) || null)
      : (qAmtYi !== null ? qAmtYi : barAmtYi);
    const officialVolLots = (lastBar && Number(lastBar.volume) > 0 && (!q || !q.date || sameDateBar))
      ? Number(lastBar.volume)
      : null;
    if (officialVolLots !== null) {
      if (volLabelEl) {
        volLabelEl.textContent = '成交量';
        volLabelEl.title = '大盤成交量 (張)';
      }
      document.getElementById('hdrVolume').textContent = officialVolLots >= 100000
        ? `${fmtNum(officialVolLots / 10000, 1)}萬張`
        : `${fmtNum(officialVolLots)}張`;
    } else {
      if (volLabelEl) {
        volLabelEl.textContent = '成交值';
        volLabelEl.title = '大盤即時成交金額 (億元)';
      }
      document.getElementById('hdrVolume').textContent = idxAmtYi !== null ? `${fmtNum(idxAmtYi, 2)}億` : '-';
    }
    document.getElementById('hdrAmount').textContent = idxAmtYi !== null ? `${fmtNum(idxAmtYi, 2)}億` : '-';
  } else if (isGlobal || isFut) {
    if (volLabelEl) {
      volLabelEl.textContent = '成交量';
      volLabelEl.title = isFut ? '成交量 (口)' : '成交量';
    }
    document.getElementById('hdrVolume').textContent = curVol ? fmtNum(curVol) : '-';
    document.getElementById('hdrAmount').textContent = '-';
  } else {
    if (volLabelEl) {
      volLabelEl.textContent = '成交量';
      volLabelEl.title = '成交量 (張)';
    }
    document.getElementById('hdrVolume').textContent = fmtNum(curVol);
    const estAmt = (q || !lastBar?.amount)
      ? (curVol && curPrice ? (curVol * curPrice) / 100000 : null)
      : lastBar.amount / 100000000;
    document.getElementById('hdrAmount').textContent = estAmt !== null ? `${fmtNum(estAmt, 2)}億` : '-';
  }
  document.getElementById('hdrPE').textContent = peText;
  document.getElementById('hdrYield').textContent = yieldText;
  if (state.instCardMode !== 'institutional') {
    renderRightIntradayChart();
    renderRightTickTape();
  }

  // --- 靜態法人／融資券／三率卡片：僅在切換個股或資料變動時重建 DOM，避免盤中每秒反覆重寫 innerHTML 造成閃爍 ---
  const recent20Inst = state.inst40Data.slice(-20);
  const lastInst = recent20Inst[recent20Inst.length - 1];
  const staticCardSig = `${cfg.code || ''}|${state.instCardMode}|${recent20Inst.length}|${lastInst?.date || ''}|${lastInst?.total ?? ''}|${cfg.marginBalance ?? ''}|${cfg.shortBalance ?? ''}|${cfg.quarters?.length || 0}`;
  if (state._lastStaticSideCardSig === staticCardSig) {
    return;
  }
  state._lastStaticSideCardSig = staticCardSig;

  // --- 渲染三大法人並列摘要卡片 ---
  const cumBadge = document.getElementById('instCumTotalBadge');
  const hideCumBadge = state.instCardMode !== 'institutional';
  if (recent20Inst.length) {
    const latestInst = recent20Inst[recent20Inst.length - 1];
    const cum20Total = recent20Inst.reduce((acc, d) => acc + d.total, 0);

    cumBadge.textContent = `20日合計: ${fmtSigned(cum20Total)}`;
    cumBadge.className = `${hideCumBadge ? 'hidden ' : ''}text-[11px] font-mono px-2 py-0.5 rounded font-semibold shrink-0 ${cum20Total >= 0 ? 'bg-terminal-upBg text-terminal-up' : 'bg-terminal-downBg text-terminal-down'}`;

    const calcStreak = (key) => {
      let count = 0;
      const sign = latestInst[key] >= 0 ? 1 : -1;
      for (let i = recent20Inst.length - 1; i >= 0; i--) {
        if ((recent20Inst[i][key] >= 0 ? 1 : -1) === sign) count++;
        else break;
      }
      return sign > 0 ? `連${count}買` : `連${count}賣`;
    };

    const instMeta = [
      { key: 'foreign', label: '外資買賣', val: latestInst.foreign, streak: calcStreak('foreign'), dot: '#ef4444' },
      { key: 'trust',   label: '投信買賣', val: latestInst.trust,   streak: calcStreak('trust'),   dot: '#f59e0b' },
      { key: 'dealer',  label: '自營商買賣', val: latestInst.dealer, streak: calcStreak('dealer'), dot: '#38bdf8' },
    ];

    document.getElementById('institutionalCards').innerHTML = instMeta.map(item => {
      const up = item.val >= 0;
      return `
        <div class="bg-terminal-bg/85 border border-terminal-border rounded-lg p-2">
          <div class="text-[11px] text-terminal-muted flex items-center justify-between">
            <span class="flex items-center gap-1"><i class="w-1.5 h-1.5 rounded-full" style="background:${item.dot}"></i>${item.label}</span>
          </div>
          <div class="font-mono font-bold text-sm mt-1 ${up ? 'text-terminal-up' : 'text-terminal-down'}">
            ${fmtSigned(item.val)}
          </div>
          <div class="mt-1 inline-block text-[10px] px-1.5 py-0.2 rounded ${up ? 'bg-terminal-upBg text-terminal-up' : 'bg-terminal-downBg text-terminal-down'}">
            ${item.streak}
          </div>
        </div>
      `;
    }).join('');
  } else {
    cumBadge.textContent = '無資料';
    cumBadge.className = `${hideCumBadge ? 'hidden ' : ''}text-[11px] font-mono px-2 py-0.5 rounded font-semibold shrink-0 bg-slate-800 text-slate-400`;
    document.getElementById('institutionalCards').innerHTML = '<div class="col-span-3 text-xs text-terminal-muted py-2">尚無三大法人資料</div>';
  }

  // --- 渲染信用交易 (融資 / 融券) 卡片 ---
  const marginUsage = cfg.marginLimit > 0 ? ((cfg.marginBalance / cfg.marginLimit) * 100).toFixed(2) : '0.0';
  const shortRatio = cfg.marginBalance > 0 ? ((cfg.shortBalance / cfg.marginBalance) * 100).toFixed(2) : '0.00';
  document.getElementById('marginRatioBadge').textContent = `券資比 ${shortRatio}%`;

  document.getElementById('marginCards').innerHTML = `
    <div class="bg-terminal-bg/85 border border-terminal-border rounded-lg p-2.5">
      <div class="flex items-center justify-between text-[11px] text-terminal-muted">
        <span>融資 (張)</span>
        <span class="font-mono font-semibold ${cfg.marginChange >= 0 ? 'text-terminal-up' : 'text-terminal-down'}">${fmtSigned(cfg.marginChange)}</span>
      </div>
      <div class="font-mono font-bold text-base text-white mt-0.5">${fmtNum(cfg.marginBalance)}</div>
      <div class="mt-1.5">
        <div class="flex justify-between text-[10px] text-terminal-muted mb-0.5">
          <span>使用率</span>
          <span class="font-mono text-amber-400">${marginUsage}%</span>
        </div>
        <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full bg-amber-400 rounded-full" style="width: ${Math.min(100, marginUsage)}%"></div>
        </div>
      </div>
    </div>

    <div class="bg-terminal-bg/85 border border-terminal-border rounded-lg p-2.5">
      <div class="flex items-center justify-between text-[11px] text-terminal-muted">
        <span>融券 (張)</span>
        <span class="font-mono font-semibold ${cfg.shortChange >= 0 ? 'text-terminal-up' : 'text-terminal-down'}">${fmtSigned(cfg.shortChange)}</span>
      </div>
      <div class="font-mono font-bold text-base text-white mt-0.5">${fmtNum(cfg.shortBalance)}</div>
      <div class="mt-1.5">
        <div class="flex justify-between text-[10px] text-terminal-muted mb-0.5">
          <span>券資比佔比</span>
          <span class="font-mono text-sky-400">${shortRatio}%</span>
        </div>
        <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full bg-sky-400 rounded-full" style="width: ${Math.min(100, shortRatio * 4)}%"></div>
        </div>
      </div>
    </div>
  `;

  // --- 渲染獲利能力三率卡片 ---
  const qLen = cfg.quarters ? cfg.quarters.length : 0;
  document.getElementById('profitLatestQuarter').textContent = qLen ? `最新: ${cfg.quarters[qLen - 1]}` : '最新: -';
  if (qLen >= 1) {
    const idxLast = qLen - 1;
    const diffOf = (arr) => (qLen >= 2 ? arr[idxLast] - arr[idxLast - 1] : 0);
    const rateItems = [
      { name: '毛利率', val: cfg.grossMargin[idxLast], diff: diffOf(cfg.grossMargin), color: 'text-rose-400', border: 'border-rose-500/30' },
      { name: '營業利益率', val: cfg.opMargin[idxLast], diff: diffOf(cfg.opMargin), color: 'text-amber-400', border: 'border-amber-500/30' },
      { name: '稅後淨利率', val: cfg.netMargin[idxLast], diff: diffOf(cfg.netMargin), color: 'text-emerald-400', border: 'border-emerald-500/30' }
    ];

    document.getElementById('marginRateCards').innerHTML = rateItems.map(r => {
      const qoqUp = r.diff >= 0;
      return `
        <div class="bg-terminal-bg/85 border ${r.border} rounded-lg p-2">
          <div class="text-[11px] text-terminal-muted">${r.name}</div>
          <div class="font-mono font-bold text-sm sm:text-base ${r.color} mt-0.5">${r.val.toFixed(1)}%</div>
          <div class="text-[10px] font-mono mt-0.5 ${qoqUp ? 'text-terminal-up' : 'text-terminal-down'}">
            季增 ${qoqUp ? '+' : ''}${r.diff.toFixed(2)}%
          </div>
        </div>
      `;
    }).join('');
  } else {
    document.getElementById('marginRateCards').innerHTML = '<div class="col-span-3 text-xs text-terminal-muted py-2">尚無季報三率資料</div>';
  }
}

/**
 * ============================================================================
 * 5. 左側主圖 + 成交量 + MACD + RSI 同步 Canvas 繪製引擎
 * ============================================================================
 */
function initCanvas(canvas, boxEl = canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = boxEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const targetW = Math.max(1, Math.round(rect.width * dpr));
  const targetH = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  return { ctx, W: rect.width, H: rect.height };
}

function renderMainFinancialChart() {
  state.flagshipLevelTagRects = [];
  const canvas = document.getElementById('financialCanvas');
  const container = document.getElementById('chartContainer');
  const surface = initCanvas(canvas, container);
  if (!surface) return;
  const { ctx, W, H } = surface;

  ctx.fillStyle = '#131722';
  ctx.fillRect(0, 0, W, H);

  let data = [];
  if (state.chartMode === 'kline') {
    if (typeof syncKlineRangeSelectUI === 'function') syncKlineRangeSelectUI();
    const startIdx = Math.max(0, state.viewEndIndex - state.visibleCount);
    data = state.klineData.slice(startIdx, state.viewEndIndex);
  } else {
    data = state.intradayData;
  }
  if (!data.length) {
    const boxEl = document.getElementById('xqDateWeekdayText') || document.getElementById('xqDateWeekdayBox');
    const readEl = document.getElementById('xqBarReadout');
    const legEl = document.getElementById('mainLegend');
    if (boxEl) boxEl.textContent = '--/--/--(-)';
    if (readEl) readEl.innerHTML = '<span class="text-terminal-muted">尚無圖表數值</span>';
    if (legEl) { legEl.classList.add('hidden'); legEl.innerHTML = ''; }
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    const msg = state.chartMode === 'intraday'
      ? '尚未收到盤中即時分時明細（請執行本機 bridge/start_xq_bridge.bat 並開啟 XQ 全球贏家，或於盤中連線）'
      : '尚無日K線資料（請先執行 python scripts/fetch_twse_data.py 或透過 HTTP 伺服器開啟）';
    ctx.fillText(msg, W / 2, H / 2);
    return;
  }

  // 若十字游標已固定，依定錨的日期/時間（或最新一根 K 棒自動跟蹤）重新對應當前縮放與時間軸範圍的相對索引
  if (state.crosshairEnabled && state.crosshairLocked && state.crosshairAnchor) {
    const anc = state.crosshairAnchor;
    if (state.chartMode === 'kline' && (anc.mode === 'kline' || anc.pinLatest)) {
      const startIdx = Math.max(0, state.viewEndIndex - state.visibleCount);
      let fullIdx;
      if (anc.pinLatest) {
        fullIdx = state.klineData.length - 1;
        anc.mode = 'kline';
        anc.fullIdx = fullIdx;
        anc.date = state.klineData[fullIdx]?.date || anc.date;
      } else {
        fullIdx = anc.date ? state.klineData.findIndex(d => d.date === anc.date) : -1;
        if (fullIdx < 0 && anc.fullIdx !== undefined) fullIdx = anc.fullIdx;
      }
      const relIdx = fullIdx - startIdx;
      if (relIdx >= 0 && relIdx < data.length) {
        state.hoverIndex = relIdx;
      } else {
        state.hoverIndex = null;
        const tt = document.getElementById('crosshairTooltip');
        if (tt) tt.classList.add('hidden');
      }
    } else if (state.chartMode === 'intraday' && (anc.mode === 'intraday' || anc.pinLatest)) {
      let idx;
      if (anc.pinLatest) {
        idx = data.length - 1;
        anc.mode = 'intraday';
        anc.idx = idx;
        anc.time = data[idx]?.time || anc.time;
      } else {
        idx = anc.time ? data.findIndex(d => d.time === anc.time) : -1;
        if (idx < 0 && anc.idx !== undefined) idx = anc.idx;
      }
      if (idx >= 0 && idx < data.length) {
        state.hoverIndex = idx;
      } else {
        state.hoverIndex = null;
        const tt = document.getElementById('crosshairTooltip');
        if (tt) tt.classList.add('hidden');
      }
    }
  }

  // X 軸嚴格對齊配置
  const padLeft = 12;
  const padRight = Math.round((W < 640 ? 54 : 68) * Math.max(1, getCardFontScale('leftChartSection')));
  const plotW = W - padLeft - padRight;
  const bottomAxisH = 22;
  const usableH = H - bottomAxisH;

  const gap = 4;
  const mainTop = 8;
  const rawRatios = state.layoutRatios.chartHeights || [0.50, 0.16, 0.17, 0.17];
  const enabledIndices = state.subSlots.map((s, i) => (s.enabled !== false ? i : -1)).filter(i => i >= 0);
  const activeWeights = [rawRatios[0], ...enabledIndices.map(i => rawRatios[i + 1] || 0.16)];
  const rSum = activeWeights.reduce((a, b) => a + b, 0) || 1;
  const totalPlotH = Math.max(80, usableH - mainTop - gap * enabledIndices.length - 2);
  const mainH = enabledIndices.length
    ? Math.max(24, Math.floor(totalPlotH * (activeWeights[0] / rSum)))
    : Math.max(40, usableH - mainTop - 2);

  const subSlots = [null, null, null];
  const splitYs = [];
  const splitList = [];
  const sectionRatioIndices = [0, ...enabledIndices.map(i => i + 1)];
  let curTop = mainTop + mainH + gap;
  let cumW = 0;
  enabledIndices.forEach((slotIdx, pos) => {
    const sy = curTop - gap / 2;
    splitYs.push(sy);
    splitList.push({
      y: sy,
      topRatioIdx: sectionRatioIndices[pos],
      botRatioIdx: sectionRatioIndices[pos + 1],
      cumWeightBefore: cumW,
    });
    cumW += activeWeights[pos];
    const isLast = pos === enabledIndices.length - 1;
    const h = isLast
      ? Math.max(16, usableH - curTop - 2)
      : Math.max(16, Math.floor(totalPlotH * (activeWeights[pos + 1] / rSum)));
    subSlots[slotIdx] = { top: curTop, h };
    curTop += h + gap;
  });
  state.chartSplitYs = splitYs;
  state.chartSplitMeta = { top: mainTop, totalH: totalPlotH, rSum, splits: splitList };

  const stepX = plotW / data.length;
  const getX = (i) => padLeft + (i + 0.5) * stepX;

  // 繪製主圖與已啟用副圖外框
  ctx.strokeStyle = '#232936';
  ctx.lineWidth = 1;
  [
    { top: mainTop, h: mainH },
    ...subSlots.filter(Boolean)
  ].forEach(sec => ctx.strokeRect(padLeft, sec.top, plotW, sec.h));

  // 拖曳或懸停圖框交界處時繪製高亮輔助線
  const activeLine = state.activeChartSplitter ?? state.hoverChartSplitter;
  if (activeLine !== null && state.chartSplitYs[activeLine] !== undefined) {
    const sy = state.chartSplitYs[activeLine];
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padLeft, sy);
    ctx.lineTo(padLeft + plotW, sy);
    ctx.stroke();
    ctx.restore();
  }

  // 垂直時間網格與 X 軸日期標籤
  const tickCount = W < 640 ? 4 : 7;
  ctx.font = `${cPx('leftChartSection', 10)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#787b86';
  ctx.textAlign = 'center';

  for (let t = 0; t < tickCount; t++) {
    const idx = Math.min(data.length - 1, Math.floor((t / (tickCount - 1)) * (data.length - 1)));
    const x = getX(idx);
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(35, 41, 54, 0.65)';
    ctx.moveTo(x, mainTop);
    ctx.lineTo(x, usableH);
    ctx.stroke();

    const labelText = state.chartMode === 'kline' ? data[idx].shortDate : data[idx].time;
    ctx.textAlign = t === 0 ? 'left' : (t === tickCount - 1 ? 'right' : 'center');
    const labelX = t === 0 ? Math.max(4, x - 4) : (t === tickCount - 1 ? Math.min(padLeft + plotW, x + 4) : x);
    ctx.fillText(labelText, labelX, H - 7);
  }
  ctx.textAlign = 'center';

  // -------------------- 區塊 1: 主圖 --------------------
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, mainTop, W, mainH);
  ctx.clip();
  let getMainY;
  if (state.chartMode === 'kline') {
    const fCfg = state.flagshipCfg;
    const fActive = Boolean(fCfg?.enableSystem);
    const vis = (typeof getMainChartVis === 'function') ? getMainChartVis() : (state.mainChartVis || {});
    const showLayer = (k) => vis[k] !== false;
    const tagStyle = (typeof normalizeChartTagStyle === 'function')
      ? normalizeChartTagStyle(state.chartTagStyle)
      : { fontFamily: 'mono', fontSize: 10, visHighColor: '#ef4444', visLowColor: '#10b981', resistColor: '', kHighColor: '', kLowColor: '', corpColor: '', bgColor: '#0b0e14', bgOpacity: 0.94 };
    const tagFontFace = tagStyle.fontFamily === 'sans'
      ? '"Noto Sans TC", "Inter", sans-serif'
      : (tagStyle.fontFamily === 'serif' ? '"Noto Serif TC", Georgia, serif' : '"JetBrains Mono", "Noto Sans TC", monospace');
    const tagFontPx = Math.max(8, Math.min(20, Number(tagStyle.fontSize) || 10));
    const tagFontStr = `bold ${tagFontPx}px ${tagFontFace}`;
    const tagPillH = Math.max(15, Math.round(tagFontPx * 1.55));
    const tagBgRgba = (alpha) => {
      if (typeof hexToRgbaSafe === 'function') return hexToRgbaSafe(tagStyle.bgColor || '#0b0e14', alpha);
      return `rgba(11, 14, 20, ${alpha})`;
    };
    if (typeof updateMainVisBtnBadge === 'function') updateMainVisBtnBadge();
    let minP = Infinity, maxP = -Infinity;
    data.forEach(d => {
      minP = Math.min(minP, d.low);
      maxP = Math.max(maxP, d.high);
      if (showLayer('ma')) {
        d.maValues.forEach(mv => {
          if (mv !== null) {
            minP = Math.min(minP, mv);
            maxP = Math.max(maxP, mv);
          }
        });
      }
      if (fActive && d.flagship) {
        const fl = d.flagship;
        if (fCfg.enableST && showLayer('superTrend') && fl.stValue) { minP = Math.min(minP, fl.stValue); maxP = Math.max(maxP, fl.stValue); }
        if (fCfg.enableATR_TS && showLayer('atrTrail') && fl.atrTrail) { minP = Math.min(minP, fl.atrTrail); maxP = Math.max(maxP, fl.atrTrail); }
        if (fCfg.enableRiverModule && ((fCfg.showRiverLines && showLayer('riverLines')) || (fCfg.showRiverFill && showLayer('riverFill')))) {
          minP = Math.min(minP, fl.sLower, fl.lLower);
          maxP = Math.max(maxP, fl.sUpper, fl.lUpper);
        }
        if (fCfg.enableUSMA && showLayer('usMa')) {
          minP = Math.min(minP, fl.usShort, fl.usMed, fl.usLong);
          maxP = Math.max(maxP, fl.usShort, fl.usMed, fl.usLong);
        }
        if (fCfg.enableKDJSwing && showLayer('kdjLevels')) {
          const showHighLine = fCfg.showSwingHigh !== undefined ? fCfg.showSwingHigh : (fCfg.showSwingHL !== false);
          const showLowLine = fCfg.showSwingLow !== undefined ? fCfg.showSwingLow : (fCfg.showSwingHL !== false);
          if (fCfg.showTargetLine && fl.targetResistPrice > 0) {
            minP = Math.min(minP, fl.targetResistPrice);
            maxP = Math.max(maxP, fl.targetResistPrice);
          }
          if (showHighLine && fl.kHighPrice > 0) {
            minP = Math.min(minP, fl.kHighPrice);
            maxP = Math.max(maxP, fl.kHighPrice);
          }
          if (showLowLine && fl.kLowPrice > 0) {
            minP = Math.min(minP, fl.kLowPrice);
            maxP = Math.max(maxP, fl.kLowPrice);
          }
        }
        if (fCfg.enableMtf3K && showLayer('mtf3K') && fl.mtf3k) {
          const m3 = fl.mtf3k;
          const refMid = d.close || 1;
          const inBound = (v) => v > 0 && Math.abs(v - refMid) <= refMid * 0.18;
          if (fCfg.mtfShowBuyLine !== false && inBound(m3.lineBuy)) { minP = Math.min(minP, m3.lineBuy); maxP = Math.max(maxP, m3.lineBuy); }
          if (fCfg.mtfShowT1 !== false && inBound(m3.lineT1)) { minP = Math.min(minP, m3.lineT1); maxP = Math.max(maxP, m3.lineT1); }
          if (fCfg.mtfShowT2 !== false && inBound(m3.lineT2)) { minP = Math.min(minP, m3.lineT2); maxP = Math.max(maxP, m3.lineT2); }
        }
        if (fCfg.enableBestAutoMA && showLayer('bestMa') && fCfg.bestMaShowLine !== false && fl.bestMa && Number.isFinite(fl.bestMa.val)) {
          minP = Math.min(minP, fl.bestMa.val);
          maxP = Math.max(maxP, fl.bestMa.val);
        }
      }
    });
    // 自動計算主圖底部多軌標註分層高度，確保「7大趨勢區塊 / 買賣共振箭頭 / 自動最佳均線↑」永不重疊且不壓住K線
    const bottomLanes = { bestMaArrow: null, riverSig: null, trendBlock: null, riverReso: null };
    let bottomLaneCursor = mainTop + mainH - 3;
    const BOTTOM_LANE_GAP = 3;
    if (fActive) {
      if (fCfg.enableBestAutoMA && fCfg.bestMaShowUpArrow && showLayer('bestMaMarks')) {
        const arrowSz = Math.max(6, Math.min(32, Number(fCfg.bestMaArrowSize) || 12));
        const arrowWt = Math.max(1, Math.min(6, Number(fCfg.bestMaArrowWeight) || 2));
        const padWt = Math.ceil(arrowWt * 0.5);
        const bot = bottomLaneCursor - padWt;
        const top = Math.max(mainTop + 24, bot - arrowSz);
        bottomLanes.bestMaArrow = { top, bottom: bot, size: bot - top, weight: arrowWt };
        bottomLaneCursor = top - padWt - BOTTOM_LANE_GAP;
      }
      if (fCfg.enableRiverModule && fCfg.showRiverSignals && showLayer('riverSignals') && Number(fCfg.plotPosMode) === 2) {
        const h = 10;
        const bot = bottomLaneCursor;
        const top = Math.max(mainTop + 16, bot - h);
        bottomLanes.riverSig = { top, bottom: bot, midY: (top + bot) / 2 };
        bottomLaneCursor = top - BOTTOM_LANE_GAP;
      }
      if (fCfg.enableTrendBlock && showLayer('trendBlock') && Number(fCfg.trendBlockMode) === 2) {
        const h = 6;
        const bot = bottomLaneCursor;
        const top = Math.max(mainTop + 10, bot - h);
        bottomLanes.trendBlock = { top, bottom: bot, height: 5 };
        bottomLaneCursor = top - BOTTOM_LANE_GAP;
      }
      if (fCfg.enableRiverModule && showLayer('riverReso') && Number(fCfg.riverResoMode) > 0 && Number(fCfg.resoBarHeightMode) === 2) {
        const usedH = Math.max(12, (mainTop + mainH - 2) - bottomLaneCursor);
        bottomLanes.riverReso = { top: Math.max(mainTop + 6, mainTop + mainH - 2 - usedH), height: usedH };
      }
    }
    const bottomReservedPx = Math.min(
      Math.floor(mainH * 0.34),
      Math.max(0, (mainTop + mainH) - bottomLaneCursor)
    );
    const pricePlotH = Math.max(48, mainH - bottomReservedPx);

    const padP = (maxP - minP) * 0.06 || 1;
    minP -= padP;
    maxP += padP;
    getMainY = (val) => mainTop + pricePlotH - ((val - minP) / (maxP - minP)) * pricePlotH;

    drawHorizontalGrid(ctx, padLeft, plotW, mainTop, pricePlotH, minP, maxP, 4, (v) => fmtNum(v, 1));

    // 繪製主圖旗艦整合系統 (Layers 1 ~ 4，確保 Layer 5 K棒永遠置頂不被遮擋)
    if (fActive) {
      const hexToRgba = (typeof DashboardCore !== 'undefined' && DashboardCore.hexToRgbaCached)
        ? DashboardCore.hexToRgbaCached
        : ((hex, a) => {
            const h = String(hex || '#38bdf8').replace('#', '');
            const r = parseInt(h.slice(0, 2), 16) || 0;
            const g = parseInt(h.slice(2, 4), 16) || 0;
            const b = parseInt(h.slice(4, 6), 16) || 0;
            return `rgba(${r},${g},${b},${a})`;
          });
      const barW = Math.max(1.5, Math.min(12, stepX * 0.68));
      const displayLimit = Math.max(0, Number(fCfg.displayDays) || 0);
      const riverStartIdx = displayLimit > 0 ? Math.max(0, data.length - displayLimit) : 0;

      // --- Layer 1: 共振背景柱 (Plot71~76) + 雙河流 7 大趨勢區塊 (Plot81~88) ---
      if (fCfg.enableRiverModule && showLayer('riverReso') && Number(fCfg.riverResoMode) > 0) {
        const rm = Number(fCfg.riverResoMode);
        const resoColors = {
          d: fCfg.colResoDay, w: fCfg.colResoWeek, m: fCfg.colResoMonth,
          dw: fCfg.colResoDW, dwm: fCfg.colResoDWM, none: fCfg.colResoNone
        };
        const showReso = (t) => {
          if (rm === 1) return true;
          if (rm === 2) return t === 'd' || t === 'dw' || t === 'dwm';
          if (rm === 3) return t === 'w' || t === 'dw' || t === 'dwm';
          if (rm === 4) return t === 'm' || t === 'dwm';
          if (rm === 5) return t === 'dw' || t === 'dwm';
          if (rm === 6) return t === 'dwm';
          return false;
        };
        data.forEach((d, i) => {
          if (i < riverStartIdx || !d.flagship) return;
          const t = d.flagship.resoType;
          if (!showReso(t)) return;
          ctx.fillStyle = hexToRgba(resoColors[t] || fCfg.colResoNone, 0.16);
          const x = getX(i) - Math.max(1, stepX * 0.45);
          const w = Math.max(2, stepX * 0.9);
          if (Number(fCfg.resoBarHeightMode) === 1) {
            const yTop = getMainY(d.high);
            ctx.fillRect(x, yTop, w, Math.max(2, mainTop + pricePlotH - yTop));
          } else {
            const yOrb = bottomLanes.riverReso ? bottomLanes.riverReso.top : (mainTop + mainH - 18);
            const hOrb = bottomLanes.riverReso ? bottomLanes.riverReso.height : 16;
            ctx.fillRect(x, yOrb, w, hOrb);
          }
        });
      }

      if (fCfg.enableTrendBlock && showLayer('trendBlock')) {
        const tCols = [null, fCfg.colTrend1, fCfg.colTrend2, fCfg.colTrend3, fCfg.colTrend4, fCfg.colTrend5, fCfg.colTrend6, fCfg.colTrend7];
        const tbMode = Number(fCfg.trendBlockMode) || 1;
        const offPct = (Number(fCfg.trendOffsetPct) || 2.2) / 100;
        data.forEach((d, i) => {
          const fl = d.flagship;
          if (!fl || !fl.trendCode) return;
          ctx.fillStyle = hexToRgba(tCols[fl.trendCode] || '#94a3b8', tbMode === 5 ? 0.22 : 0.78);
          const x = getX(i) - Math.max(1, stepX * 0.36);
          const w = Math.max(2, stepX * 0.72);
          if (tbMode === 5) {
            const yTop = getMainY(d.high);
            ctx.fillRect(x, yTop, w, Math.max(2, mainTop + pricePlotH - yTop));
          } else if (tbMode === 2 && bottomLanes.trendBlock) {
            ctx.fillRect(x, bottomLanes.trendBlock.top, w, bottomLanes.trendBlock.height);
          } else {
            let anchorVal = d.low * (1 - offPct);
            if (tbMode === 2) anchorVal = minP + (maxP - minP) * 0.05;
            else if (tbMode === 3) anchorVal = fl.mid1 >= fl.mid2 ? fl.lLower * (1 - offPct * 0.4) : fl.lUpper * (1 + offPct * 0.4);
            else if (tbMode === 4) anchorVal = fl.atrTrail;
            const y = Math.min(mainTop + pricePlotH - 7, Math.max(mainTop + 3, getMainY(anchorVal)));
            ctx.fillRect(x, y, w, 5);
          }
        });
      }

      // --- Layer 2: 雙均線河流圖 Fill 色帶 (壓在 K 棒底層，支援自訂透度) ---
      if (fCfg.enableRiverModule && fCfg.showRiverFill && showLayer('riverFill') && data.length > riverStartIdx + 1) {
        const rMode = Number(fCfg.riverMode) || 1;
        const riverAlpha = Math.max(0.05, Math.min(0.95, Number(fCfg.riverFillAlpha ?? 0.24)));
        const drawBandSeg = (i0, i1, getTop, getBot, fillCol) => {
          ctx.fillStyle = hexToRgba(fillCol, riverAlpha);
          ctx.beginPath();
          ctx.moveTo(getX(i0), getMainY(getTop(data[i0].flagship)));
          ctx.lineTo(getX(i1), getMainY(getTop(data[i1].flagship)));
          ctx.lineTo(getX(i1), getMainY(getBot(data[i1].flagship)));
          ctx.lineTo(getX(i0), getMainY(getBot(data[i0].flagship)));
          ctx.closePath();
          ctx.fill();
        };
        for (let i = riverStartIdx + 1; i < data.length; i++) {
          const f0 = data[i - 1].flagship, f1 = data[i].flagship;
          if (!f0 || !f1) continue;
          if (rMode === 1 || rMode === 3) {
            drawBandSeg(i - 1, i, f => f.sUpper, f => f.sLower, f1.isBullReso ? fCfg.colFillShortBull : fCfg.colFillShortBear);
            drawBandSeg(i - 1, i, f => f.lUpper, f => f.lLower, f1.mid1 >= f1.mid2 ? fCfg.colFillLongBull : fCfg.colFillLongBear);
          }
          if (rMode === 2 || rMode === 3) {
            drawBandSeg(i - 1, i, f => Math.max(f.mid1, f.mid2), f => Math.min(f.mid1, f.mid2), f1.mid1 >= f1.mid2 ? fCfg.colFillLongBull : fCfg.colFillLongBear);
          }
        }
      }

      // --- Layer 3: 指標軌道線、昨收步進線、US均線、ATR軌道、訊號標記 (同色批次繪製) ---
      const drawFlagshipSegLine = (getter, colorFn, width = 1.4, dash = []) => {
        ctx.save();
        ctx.setLineDash(dash);
        ctx.lineWidth = width;
        const isDynamicColor = typeof colorFn === 'function';
        let activeColor = null;
        let pathOpen = false;
        let lastX = 0;
        let lastY = 0;
        const flushPath = () => {
          if (pathOpen) {
            ctx.stroke();
            pathOpen = false;
          }
        };
        for (let i = 1; i < data.length; i++) {
          const v0 = getter(data[i - 1], i - 1), v1 = getter(data[i], i);
          if (v0 === null || v0 === undefined || v1 === null || v1 === undefined) {
            flushPath();
            activeColor = null;
            continue;
          }
          const col = isDynamicColor ? colorFn(data[i], i) : colorFn;
          const x0 = getX(i - 1), y0 = getMainY(v0);
          const x1 = getX(i), y1 = getMainY(v1);
          if (!pathOpen || col !== activeColor) {
            flushPath();
            activeColor = col;
            ctx.strokeStyle = col;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            pathOpen = true;
          } else if (x0 !== lastX || y0 !== lastY) {
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
          } else {
            ctx.lineTo(x1, y1);
          }
          lastX = x1;
          lastY = y1;
        }
        flushPath();
        ctx.restore();
      };

      if (fCfg.enableST && showLayer('superTrend')) {
        const stLw = Math.max(0.5, Math.min(8, Number(fCfg.stLineWidth) || 1.7));
        const stDash = getDrawingDashPattern(fCfg.stLineStyle || 'solid', stLw);
        drawFlagshipSegLine(d => d.flagship?.stValue, d => (d.flagship?.stTrend === 1 ? fCfg.colSTUp : fCfg.colSTDn), stLw, stDash);
        if (fCfg.stShowSignals) {
          data.forEach((d, i) => {
            const fl = d.flagship;
            if (!fl) return;
            if (fl.stSigUp) {
              ctx.fillStyle = fCfg.colSTSigUp;
              ctx.beginPath();
              ctx.arc(getX(i), getMainY(fl.stValue), 3.8, 0, Math.PI * 2);
              ctx.fill();
            } else if (fl.stSigDn) {
              ctx.fillStyle = fCfg.colSTSigDn;
              ctx.beginPath();
              ctx.arc(getX(i), getMainY(fl.stValue), 3.8, 0, Math.PI * 2);
              ctx.fill();
            }
          });
        }
      }

      if (fCfg.enableStepLines && showLayer('stepLines') && String(state.klineTimeframe || '').endsWith('m')) {
        const lastDay = data[data.length - 1]?.flagship?.curDay;
        const stepFilter = (d) => d.flagship && (fCfg.showHistoryStep || d.flagship.curDay === lastDay);
        drawFlagshipSegLine(d => stepFilter(d) ? d.flagship.stablePreClose : null, fCfg.colStepPreClose, 1.1, [4, 4]);
        [fCfg.d2, fCfg.d3, fCfg.d5, fCfg.d7].forEach(r => {
          drawFlagshipSegLine(d => stepFilter(d) ? d.flagship.stablePreClose * r : null, hexToRgba(fCfg.colStepUp, 0.65), 1, [2, 3]);
        });
        [fCfg.dm2, fCfg.dm3, fCfg.dm5, fCfg.dm7].forEach(r => {
          drawFlagshipSegLine(d => stepFilter(d) ? d.flagship.stablePreClose * r : null, hexToRgba(fCfg.colStepDn, 0.65), 1, [2, 3]);
        });
      }

      if (fCfg.enableUSMA && showLayer('usMa')) {
        drawFlagshipSegLine(d => d.flagship?.usShort, fCfg.colUSShort, 1.25);
        drawFlagshipSegLine(d => d.flagship?.usMed, fCfg.colUSMed, 1.35);
        drawFlagshipSegLine(d => d.flagship?.usLong, fCfg.colUSLong, 1.45);
      }

      if (fCfg.enableRiverModule && fCfg.showRiverLines && showLayer('riverLines')) {
        drawFlagshipSegLine((d, i) => i >= riverStartIdx ? d.flagship?.sUpper : null, fCfg.colRiverSUpper, 1.15);
        drawFlagshipSegLine((d, i) => i >= riverStartIdx ? d.flagship?.sLower : null, fCfg.colRiverSLower, 1.15);
        drawFlagshipSegLine((d, i) => i >= riverStartIdx ? d.flagship?.lUpper : null, fCfg.colRiverLUpper, 1.25);
        drawFlagshipSegLine((d, i) => i >= riverStartIdx ? d.flagship?.lLower : null, fCfg.colRiverLLower, 1.25);
      }

      if (fCfg.enableATR_TS && showLayer('atrTrail')) {
        const atrLw = Math.max(0.5, Math.min(8, Number(fCfg.atrLineWidth) || 1.5));
        const atrDash = getDrawingDashPattern(fCfg.atrLineStyle || 'dashed', atrLw);
        drawFlagshipSegLine(d => d.flagship?.atrTrail, d => (d.flagship?.atrTrend === 1 ? fCfg.colATRUp : fCfg.colATRDn), atrLw, atrDash);
      }

      if (fCfg.enableWMAReso && showLayer('wmaReso')) {
        data.forEach((d, i) => {
          const fl = d.flagship;
          if (!fl) return;
          if (fl.distBull || fl.condBull) {
            ctx.fillStyle = fl.distBull ? fCfg.colDistBull : fCfg.colCondBull;
            ctx.fillRect(getX(i) - 2, getMainY(d.low) + 4, 4, fl.distBull ? 5 : 3);
          } else if (fl.distBear || fl.condBear) {
            ctx.fillStyle = fl.distBear ? fCfg.colDistBear : fCfg.colCondBear;
            ctx.fillRect(getX(i) - 2, getMainY(d.high) - 9, 4, fl.distBear ? 5 : 3);
          }
        });
      }

      // --- Layer 4: 雙河流買賣共振箭頭 (Plot68 / Plot69) ---
      if (fCfg.enableRiverModule && fCfg.showRiverSignals && showLayer('riverSignals')) {
        const offPct = (Number(fCfg.offsetPercent) || 1.5) / 100;
        const posMode = Number(fCfg.plotPosMode) || 1;
        data.forEach((d, i) => {
          if (i < riverStartIdx || !d.flagship) return;
          const fl = d.flagship;
          const x = getX(i);
          if (fl.finalEntry) {
            ctx.fillStyle = fCfg.colRiverBuy;
            ctx.beginPath();
            if (posMode === 2 && bottomLanes.riverSig) {
              const my = bottomLanes.riverSig.midY;
              ctx.moveTo(x, my - 4); ctx.lineTo(x + 4, my + 4); ctx.lineTo(x - 4, my + 4);
            } else {
              const y = getMainY(d.low * (1 - offPct));
              ctx.moveTo(x, y - 6); ctx.lineTo(x + 4.5, y + 2); ctx.lineTo(x - 4.5, y + 2);
            }
            ctx.closePath(); ctx.fill();
          } else if (fl.finalExit) {
            ctx.fillStyle = fCfg.colRiverSell;
            ctx.beginPath();
            if (posMode === 2 && bottomLanes.riverSig) {
              const my = bottomLanes.riverSig.midY;
              ctx.moveTo(x, my + 4); ctx.lineTo(x + 4, my - 4); ctx.lineTo(x - 4, my - 4);
            } else {
              const y = getMainY(d.high * (1 + offPct));
              ctx.moveTo(x, y + 6); ctx.lineTo(x + 4.5, y - 2); ctx.lineTo(x - 4.5, y - 2);
            }
            ctx.closePath(); ctx.fill();
          }
        });
      }
    }

    // --- Layer 5: 繪製 K 棒 (PlotK 置頂，含日K漲停亮紅燈／跌停亮綠燈) ---
    if (!fActive || fCfg.showPlotK !== false) {
      const candleW = Math.max(1.5, Math.min(12, stepX * 0.68));
      const isDailyLimitCheck = (state.klineTimeframe || '1D') === '1D' && Boolean(state.limitLampCfg?.enabled);
      const lampUpCol = state.limitLampCfg?.upColor || '#ff1744';
      const lampDnCol = state.limitLampCfg?.downColor || '#00c853';
      const curSec = String(state.stockMeta?.sector || '');
      data.forEach((d, i) => {
        const x = getX(i);
        const isUp = d.close !== d.open ? (d.close > d.open) : (d.close >= d.prevClose);
        const limSt = isDailyLimitCheck ? getTwLimitState(d.close, d.prevClose, state.currentStockId, '', curSec) : null;
        const color = limSt === 'up' ? lampUpCol : (limSt === 'down' ? lampDnCol : (isUp ? '#ef4444' : '#10b981'));

        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = limSt ? 1.4 : 1;

        const yHigh = getMainY(d.high);
        const yLow = getMainY(d.low);
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        const yOpen = getMainY(d.open);
        const yClose = getMainY(d.close);
        const bodyH = Math.max(limSt ? 2.2 : 1.2, Math.abs(yClose - yOpen));
        const bodyTop = Math.min(yOpen, yClose);
        if (limSt) {
          ctx.save();
          ctx.shadowColor = color;
          ctx.shadowBlur = 7;
          ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
          ctx.strokeStyle = getLampContrastColor(color);
          ctx.lineWidth = 0.7;
          ctx.strokeRect(x - candleW / 2, bodyTop, candleW, bodyH);
          // 亮燈圓點標示（漲停置頂、跌停置底）
          const dotY = limSt === 'up' ? Math.max(mainTop + 5, yHigh - 6) : Math.min(mainTop + mainH - 5, yLow + 6);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(x, dotY, Math.max(2.2, Math.min(3.5, candleW * 0.42)), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
        }
      });
    }

    // 繪製 4 條可自訂 MA 均線（支援線色／粗細／實虛點樣式）
    if (showLayer('ma')) {
      state.maConfigs.forEach((maCfg, mIdx) => {
        if (!maCfg.enabled) return;
        const maW = Math.max(0.5, Math.min(5, Number(maCfg.lineWidth) || 1.4));
        const maSty = maCfg.lineStyle || 'solid';
        ctx.save();
        if (maSty === 'dashed') ctx.setLineDash([Math.max(4, maW * 3.5), Math.max(3, maW * 2.2)]);
        else if (maSty === 'dotted') ctx.setLineDash([Math.max(1.5, maW * 1.1), Math.max(2.5, maW * 2)]);
        else ctx.setLineDash([]);
        drawSmoothLineFn(ctx, data, getX, getMainY, (d) => d.maValues[mIdx], maCfg.color, maW);
        ctx.restore();
      });
    }

    // --- Layer 5.2: 模組七「最佳自動均線 V44」(可自訂線條顏色/粗細/樣式、下方「↑」提示、進出場標記與統計卡) ---
    if (fActive && fCfg.enableBestAutoMA) {
      // 1. 圖表均線（預設開啟）
      if (fCfg.bestMaShowLine !== false && showLayer('bestMa')) {
        const lw = Math.max(0.5, Math.min(8, Number(fCfg.bestMaLineWidth) || 2));
        const dashPat = getDrawingDashPattern(fCfg.bestMaLineStyle || 'solid', lw);
        ctx.save();
        ctx.strokeStyle = fCfg.colBestMa || '#fbbf24';
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash(dashPat);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < data.length; i++) {
          const v = data[i].flagship?.bestMa?.val;
          if (v === null || v === undefined || !Number.isFinite(v)) {
            started = false;
            continue;
          }
          const x = getX(i);
          const y = getMainY(v);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // 2. 當股價大於「最佳均線」時，在主圖下方標註符號「↑」（預設關閉，可自訂大小/粗細/顏色；採獨立底部軌道永不與買賣/趨勢標註重疊）
      if (fCfg.bestMaShowUpArrow && showLayer('bestMaMarks') && bottomLanes.bestMaArrow) {
        const arrowCol = fCfg.colBestMaArrow || '#ef4444';
        const { top: topY, bottom: bottomY, size: arrowSz, weight: arrowWt } = bottomLanes.bestMaArrow;
        const headH = Math.max(3, Math.min(arrowSz * 0.45, arrowSz - 2));
        const headW = Math.min(arrowSz * 0.36, Math.max(2.2, stepX * 0.42));
        ctx.save();
        ctx.strokeStyle = arrowCol;
        ctx.lineWidth = arrowWt;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < data.length; i++) {
          const bm = data[i].flagship?.bestMa;
          if (!bm || !bm.above) continue;
          const x = getX(i);
          ctx.moveTo(x, bottomY);
          ctx.lineTo(x, topY);
          ctx.moveTo(x - headW, topY + headH);
          ctx.lineTo(x, topY);
          ctx.lineTo(x + headW, topY + headH);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 3. 進出場訊號標記（預設全關閉）
      if (showLayer('bestMaMarks') && (fCfg.bestMaShowLongIn || fCfg.bestMaShowLongOut || fCfg.bestMaShowShortIn || fCfg.bestMaShowShortOut)) {
        const r = Math.max(3.5, Math.min(6, stepX * 0.42));
        const drawTri = (x, y, dirUp, fillCol) => {
          ctx.save();
          ctx.fillStyle = fillCol;
          ctx.strokeStyle = '#0b0e14';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          if (dirUp) {
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r * 0.85, y + r * 0.75);
            ctx.lineTo(x - r * 0.85, y + r * 0.75);
          } else {
            ctx.moveTo(x, y + r);
            ctx.lineTo(x + r * 0.85, y - r * 0.75);
            ctx.lineTo(x - r * 0.85, y - r * 0.75);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        };
        for (let i = 0; i < data.length; i++) {
          const bm = data[i].flagship?.bestMa;
          if (!bm || !Number.isFinite(bm.val)) continue;
          const x = getX(i);
          const y = getMainY(bm.val);
          if (fCfg.bestMaShowLongIn && bm.longIn) drawTri(x, y, true, fCfg.colBestMaLongIn || '#ef4444');
          if (fCfg.bestMaShowLongOut && bm.longOut) drawTri(x, y, false, fCfg.colBestMaLongOut || '#f97316');
          if (fCfg.bestMaShowShortIn && bm.shortIn) drawTri(x, y, false, fCfg.colBestMaShortIn || '#10b981');
          if (fCfg.bestMaShowShortOut && bm.shortOut) drawTri(x, y, true, fCfg.colBestMaShortOut || '#38bdf8');
        }
      }

      // 4. 最佳均線統計摘要卡（預設關閉，開啟後可自由拖曳）
      const bma = state.bestAutoMAAnalysis;
      if (fCfg.bestMaShowHud && showLayer('bestMaHud') && bma && bma.chartMA > 0 && mainH >= 85) {
        const optLabel = Number(fCfg.bestMaOptMode) === 1 ? '勝率' : '報酬';
        const modeTxt = bma.chartModeOut === 2 ? '高原代表' : '單點最佳';
        const posTxt = bma.pos === 1 ? '持多' : (bma.pos === -1 ? '持空' : '空手');
        const lines = [
          {
            text: `自動 最佳${optLabel}均線 · MA=${bma.chartMA} (${modeTxt}) · 持倉:${posTxt}`,
            color: fCfg.colBestMa || '#fbbf24',
          },
          {
            text: `勝率 ${bma.winRate.toFixed(1)}% (${bma.wins}勝/${bma.losses}敗·${bma.trades}筆) · 報酬 ${bma.retPct >= 0 ? '+' : ''}${bma.retPct.toFixed(1)}% · 未平倉 ${bma.openRetPct >= 0 ? '+' : ''}${bma.openRetPct.toFixed(1)}%`,
            color: bma.retPct >= 0 ? '#fda4af' : '#6ee7b7',
          },
          {
            text: bma.plateauStatus
              ? `高原區間 MA[${bma.plateauLowMA}~${bma.plateauHighMA}] (${bma.plateauGroups}組·保留${bma.plateauKeepPct.toFixed(0)}%) · 單點最佳 MA=${bma.bestMA} (${bma.bestRetPct >= 0 ? '+' : ''}${bma.bestRetPct.toFixed(1)}%)`
              : `無符合高原區間 · 採單點最佳 MA=${bma.bestMA} · 測試${bma.numCands}組 (${bma.actBarCount}K)`,
            color: '#cbd5e1',
          },
        ];
        ctx.save();
        ctx.font = 'bold 10px "JetBrains Mono", "Noto Sans TC", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const maxTw = Math.max(...lines.map(l => ctx.measureText(l.text).width));
        const boxW = Math.min(plotW - 12, maxTw + 14);
        const rowH = 14;
        const boxH = lines.length * rowH + 8;
        const customHud = fCfg.levelTagPos?.bestMaHud;
        const hasHudPos = Boolean(customHud && Number.isFinite(Number(customHud.rx)) && Number.isFinite(Number(customHud.ry)));
        const minHX = padLeft + 4;
        const maxHX = Math.max(minHX, padLeft + plotW - boxW - 4);
        const minHY = mainTop + 4;
        const maxHY = Math.max(minHY, mainTop + mainH - boxH - 4);
        const defaultY = (fCfg.enableMtf3K && fCfg.mtfShowHud !== false && state.mtf3KAnalysis) ? Math.min(maxHY, minHY + 56) : minHY;
        const bx = hasHudPos ? (minHX + Math.max(0, Math.min(1, Number(customHud.rx))) * (maxHX - minHX)) : minHX;
        const by = hasHudPos ? (minHY + Math.max(0, Math.min(1, Number(customHud.ry))) * (maxHY - minHY)) : defaultY;
        const hudActive = state.activeFlagshipTagKey === 'bestMaHud';
        const hudHover = state.hoveredFlagshipTagKey === 'bestMaHud';
        ctx.fillStyle = (hudActive || hudHover) ? 'rgba(11, 14, 20, 0.98)' : 'rgba(11, 14, 20, 0.93)';
        ctx.strokeStyle = hudActive ? '#fbbf24' : 'rgba(251, 191, 36, 0.45)';
        ctx.lineWidth = hudActive ? 1.8 : 1;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);
        lines.forEach((ln, idx) => {
          ctx.fillStyle = ln.color;
          ctx.fillText(ln.text, bx + 7, by + 4 + idx * rowH + rowH / 2);
        });
        state.flagshipLevelTagRects.push({ key: 'bestMaHud', x: bx, y: by, w: boxW, h: boxH, lineY: NaN });
        ctx.restore();
      }
    }

    // --- Layer 5.5: 模組二 (對標壓力線 / 波段K高低) 與 模組六 (3K多週期進場流程) ---
    if (fActive && (fCfg.enableKDJSwing || fCfg.enableMtf3K)) {
      const drawFlagshipStepLevel = (getter, color, width = 2.0, dash = [6, 3]) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        const halfW = Math.max(2, stepX * 0.46);
        let segStart = -1;
        let segVal = null;
        let lastSeg = null;
        const flushSeg = (endIdx) => {
          if (segStart < 0 || segVal === null) return;
          const y = getMainY(segVal);
          const x1 = Math.max(padLeft, getX(segStart) - halfW);
          const x2 = Math.max(x1 + 3, Math.min(padLeft + plotW, getX(endIdx) + halfW));
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
          lastSeg = { idx: endIdx, startIdx: segStart, endIdx, startX: x1, endX: x2, val: segVal };
        };
        for (let i = 0; i < data.length; i++) {
          const v = getter(data[i], i);
          const valid = v !== null && v !== undefined && Number.isFinite(v) && v > 0;
          if (valid) {
            if (segStart < 0) {
              segStart = i;
              segVal = v;
            } else if (Math.abs(v - segVal) > 1e-6) {
              flushSeg(i - 1);
              segStart = i;
              segVal = v;
            }
          } else if (segStart >= 0) {
            flushSeg(i - 1);
            segStart = -1;
            segVal = null;
          }
        }
        if (segStart >= 0) flushSeg(data.length - 1);
        ctx.restore();
        return lastSeg;
      };

      const levelTags = [];

      if (fCfg.enableKDJSwing && (showLayer('kdjLevels') || showLayer('kdjMarks'))) {
        const showHighLine = fCfg.showSwingHigh !== undefined ? fCfg.showSwingHigh : (fCfg.showSwingHL !== false);
        const showLowLine = fCfg.showSwingLow !== undefined ? fCfg.showSwingLow : (fCfg.showSwingHL !== false);

        const lastResist = (showLayer('kdjLevels') && fCfg.showTargetLine)
          ? drawFlagshipStepLevel(d => d.flagship?.targetResistPrice, fCfg.colTarget || '#f59e0b', 2.0, [7, 3])
          : null;
        const lastKHigh = (showLayer('kdjLevels') && showHighLine)
          ? drawFlagshipStepLevel(d => d.flagship?.kHighPrice, fCfg.colSwingHigh || '#f87171', 1.9, [5, 2.5])
          : null;
        const lastKLow = (showLayer('kdjLevels') && showLowLine)
          ? drawFlagshipStepLevel(d => d.flagship?.kLowPrice, fCfg.colSwingLow || '#34d399', 1.9, [5, 2.5])
          : null;

        if (showLayer('kdjMarks') && fCfg.showTargetBreak !== false) {
          const breakCol = fCfg.colTargetBreak || '#38bdf8';
          const rDot = Math.max(2.3, Math.min(3.6, stepX * 0.26));
          data.forEach((d, i) => {
            const tp = d.flagship?.targetBreakPrice;
            if (!(tp > 0)) return;
            const x = getX(i), y = getMainY(tp);
            ctx.save();
            ctx.fillStyle = breakCol;
            ctx.strokeStyle = '#0b0e14';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(x, y, rDot, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          });
        }

        if (showLayer('kdjMarks') && fCfg.showDoubleBreak) {
          const dbCol = fCfg.colDoubleBreak || '#fde047';
          data.forEach((d, i) => {
            const fl = d.flagship;
            if (!fl?.isDoubleBreak) return;
            const x = getX(i);
            const rawY = getMainY(d.low - (fl.plotOffset || d.close * 0.003) * 2.4);
            const y = Math.min(mainTop + mainH - 6, Math.max(mainTop + 10, rawY));
            ctx.save();
            ctx.fillStyle = dbCol;
            ctx.strokeStyle = '#0b0e14';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(x, y - 5);
            ctx.lineTo(x + 4, y + 3);
            ctx.lineTo(x - 4, y + 3);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          });
        }

        if (lastResist) levelTags.push({ key: 'resist', label: `對標壓力 ${fmtNum(lastResist.val, 1)}`, color: tagStyle.resistColor || fCfg.colTarget || '#f59e0b', anchorX: lastResist.startX, lineY: getMainY(lastResist.val), y: getMainY(lastResist.val) });
        if (lastKHigh) levelTags.push({ key: 'kHigh', label: `波段K高 ${fmtNum(lastKHigh.val, 1)}`, color: tagStyle.kHighColor || fCfg.colSwingHigh || '#f87171', anchorX: lastKHigh.startX, lineY: getMainY(lastKHigh.val), y: getMainY(lastKHigh.val) });
        if (lastKLow) levelTags.push({ key: 'kLow', label: `波段K低 ${fmtNum(lastKLow.val, 1)}`, color: tagStyle.kLowColor || fCfg.colSwingLow || '#34d399', anchorX: lastKLow.startX, lineY: getMainY(lastKLow.val), y: getMainY(lastKLow.val) });
      }

      // --- 模組六：3K 多週期進場流程 (參考買點線 / T1 / T2 / 1D·1H·5M 訊號標註 / 3步驟狀態卡) ---
      if (fCfg.enableMtf3K && showLayer('mtf3K')) {
        const colBuy = fCfg.colMtfBuy || '#22d3ee';
        const colT1 = fCfg.colMtfT1 || '#facc15';
        const colT2 = fCfg.colMtfT2 || '#fb923c';
        const colSig = fCfg.colMtfSignal || '#f43f5e';

        const lastMtfBuy = fCfg.mtfShowBuyLine !== false
          ? drawFlagshipStepLevel(d => d.flagship?.mtf3k?.lineBuy, colBuy, 1.9, [6, 3])
          : null;
        const lastMtfT1 = fCfg.mtfShowT1 !== false
          ? drawFlagshipStepLevel(d => d.flagship?.mtf3k?.lineT1, colT1, 1.7, [4, 3])
          : null;
        const lastMtfT2 = fCfg.mtfShowT2 !== false
          ? drawFlagshipStepLevel(d => d.flagship?.mtf3k?.lineT2, colT2, 1.8, [8, 3, 2, 3])
          : null;

        if (fCfg.mtfShowSignals !== false) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          data.forEach((d, i) => {
            const m3 = d.flagship?.mtf3k;
            if (!m3) return;
            const x = getX(i);
            const off = d.flagship?.plotOffset || d.close * 0.003;

            // 1D 日線破底翻方向標記
            if (m3.sweep1D) {
              const y = Math.min(mainTop + mainH - 12, Math.max(mainTop + 14, getMainY(d.low - off * 1.4)));
              ctx.fillStyle = colBuy;
              ctx.strokeStyle = '#0b0e14';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x, y - 5);
              ctx.lineTo(x + 4.5, y);
              ctx.lineTo(x, y + 5);
              ctx.lineTo(x - 4.5, y);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              if (stepX >= 7) {
                ctx.font = 'bold 9px "Noto Sans TC", sans-serif';
                ctx.fillStyle = colBuy;
                ctx.fillText(m3.sweep1D.isOutside ? '1D包覆多' : '1D偏多', x, Math.min(mainTop + mainH - 5, y + 11));
              }
            }

            // 1H 掃低收回機會標記
            if (m3.sweep1H) {
              const y = Math.min(mainTop + mainH - 12, Math.max(mainTop + 14, getMainY(d.low - off * 1.5)));
              ctx.fillStyle = colT2;
              ctx.strokeStyle = '#0b0e14';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x, y - 5);
              ctx.lineTo(x + 4.5, y + 3.5);
              ctx.lineTo(x - 4.5, y + 3.5);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              if (stepX >= 7) {
                ctx.font = 'bold 9px "Noto Sans TC", sans-serif';
                ctx.fillStyle = colT2;
                ctx.fillText('1H收回', x, Math.min(mainTop + mainH - 5, y + 11));
              }
            }

            // 5M 起漲基準紅K小點提示
            if (m3.base5M) {
              const y = Math.min(mainTop + mainH - 8, Math.max(mainTop + 10, getMainY(d.low - off * 0.9)));
              ctx.fillStyle = colBuy;
              ctx.strokeStyle = '#0b0e14';
              ctx.lineWidth = 0.8;
              ctx.beginPath();
              ctx.arc(x, y, 2.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }

            // 5M 回測參考買點 → 買進建議標註（自動虛線連接觸發點，並支援自由拖曳與雙擊還原）
            if (m3.buySig5M) {
              const sigKey = `mtfSig_${String(m3.buySig5M.triggerTime || d.date || i)}`;
              const anchorY = Math.max(mainTop + 2, Math.min(mainTop + mainH - 2, getMainY(m3.buySig5M.refBuy || d.low)));
              const defaultY = Math.min(mainTop + mainH - 16, Math.max(mainTop + 16, getMainY(d.low - off * 2.1)));
              const label = m3.buySig5M.has1DBull ? '★3K買進' : '3K買進';
              ctx.font = 'bold 9.5px "Noto Sans TC", "JetBrains Mono", sans-serif';
              const tw = ctx.measureText(label).width;
              const bw = tw + 8;
              const bh = 14;
              const minBX = padLeft + 2;
              const maxBX = Math.max(minBX, padLeft + plotW - bw - 2);
              const minBY = mainTop + 2;
              const maxBY = Math.max(minBY, mainTop + mainH - bh - 2);
              const customSigPos = fCfg.levelTagPos?.[sigKey];
              const hasSigPos = Boolean(customSigPos && Number.isFinite(Number(customSigPos.rx)) && Number.isFinite(Number(customSigPos.ry)));
              const bx = hasSigPos
                ? (minBX + Math.max(0, Math.min(1, Number(customSigPos.rx))) * (maxBX - minBX))
                : Math.max(minBX, Math.min(maxBX, x - bw / 2));
              const by = hasSigPos
                ? (minBY + Math.max(0, Math.min(1, Number(customSigPos.ry))) * (maxBY - minBY))
                : Math.max(minBY, Math.min(maxBY, defaultY + 3));
              const sigActive = state.activeFlagshipTagKey === sigKey;
              const sigHover = state.hoveredFlagshipTagKey === sigKey;

              // 虛線從 3K買進 窗口外框連接至發生觸發點 (x, anchorY)
              const scx = bx + bw / 2;
              const scy = by + bh / 2;
              const sdx = x - scx;
              const sdy = anchorY - scy;
              const sigInside = x >= bx && x <= bx + bw && anchorY >= by && anchorY <= by + bh;
              ctx.save();
              if (!sigInside && Math.hypot(sdx, sdy) > 2) {
                const ssx = Math.abs(sdx) > 1e-6 ? (bw / 2) / Math.abs(sdx) : Infinity;
                const ssy = Math.abs(sdy) > 1e-6 ? (bh / 2) / Math.abs(sdy) : Infinity;
                const ss = Math.min(ssx, ssy);
                const sex = scx + sdx * ss;
                const sey = scy + sdy * ss;
                ctx.globalAlpha = sigActive ? 0.96 : (sigHover ? 0.9 : 0.78);
                ctx.strokeStyle = colSig;
                ctx.lineWidth = sigActive ? 1.7 : (sigHover ? 1.4 : 1.15);
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.moveTo(sex, sey);
                ctx.lineTo(x, anchorY);
                ctx.stroke();
              }
              // 觸發起始點圓形錨點
              ctx.setLineDash([]);
              ctx.globalAlpha = 1;
              ctx.fillStyle = colSig;
              ctx.strokeStyle = '#0b0e14';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.arc(x, anchorY, sigActive ? 3.4 : 2.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();

              // 膠囊文字框（支援滑鼠左鍵長壓拖曳移動，放開仍保持虛線連接）
              ctx.fillStyle = (sigActive || sigHover) ? 'rgba(15, 23, 42, 0.98)' : 'rgba(15, 23, 42, 0.94)';
              ctx.strokeStyle = colSig;
              ctx.lineWidth = sigActive ? 2 : (sigHover ? 1.6 : 1.3);
              ctx.fillRect(bx, by, bw, bh);
              ctx.strokeRect(bx, by, bw, bh);
              ctx.fillStyle = colSig;
              ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5);
              state.flagshipLevelTagRects.push({ key: sigKey, x: bx, y: by, w: bw, h: bh, lineY: anchorY });
            }
          });
          ctx.restore();
        }

        if (lastMtfBuy) levelTags.push({ key: 'mtfBuy', label: `3K買點 ${fmtNum(lastMtfBuy.val, 1)}`, color: colBuy, anchorX: lastMtfBuy.startX, lineY: getMainY(lastMtfBuy.val), y: getMainY(lastMtfBuy.val) });
        if (lastMtfT1) levelTags.push({ key: 'mtfT1', label: `T1(5M高) ${fmtNum(lastMtfT1.val, 1)}`, color: colT1, anchorX: lastMtfT1.startX, lineY: getMainY(lastMtfT1.val), y: getMainY(lastMtfT1.val) });
        if (lastMtfT2) levelTags.push({ key: 'mtfT2', label: `T2(1H高) ${fmtNum(lastMtfT2.val, 1)}`, color: colT2, anchorX: lastMtfT2.startX, lineY: getMainY(lastMtfT2.val), y: getMainY(lastMtfT2.val) });

        // 3 步驟多週期狀態面板 (1D方向 / 1H機會 / 5M進場) — 精簡呈現於主圖左上角（不干擾K線）
        const mtf = state.mtf3KAnalysis;
        if (fCfg.mtfShowHud !== false && mtf && mainH >= 85) {
          const d1 = mtf.dir1D;
          const h1 = mtf.h1Latest;
          const m5 = mtf.m5Active;
          const s1Text = d1?.isBull
            ? `1D方向: 隔天偏多 (${String(d1.activeSweep?.date || '').slice(5)}高破昨高+破低收回)`
            : (d1?.formingToday ? `1D方向: 今日高破昨高+破低收回→明日偏多` : `1D方向: 觀望 (等1D高>昨高+低<昨低+收>昨低)`);
          const s1Col = (d1?.isBull || d1?.formingToday) ? '#34d399' : '#94a3b8';

          const s2Text = !mtf.has1HData
            ? `1H機會: 載入60分K中...`
            : (h1
              ? `1H機會: 買方拒絕下跌 (${String(h1.time || '').slice(5)}) · T2=${fmtNum(h1.rangeHighT2, 1)}`
              : (mtf.strict1D && !d1?.isBull ? `1H機會: 待先符合1D隔天偏多後再找1H機會` : `1H機會: 等待1H高>前高+低<前低+收>前低`));
          const s2Col = h1 ? colT2 : '#94a3b8';

          let s3Text = !mtf.has5MData
            ? `5M進場: 載入5分K中...`
            : (!h1 ? `5M進場: 待符合1D+1H前2條件` : `5M進場: 等明顯上漲找第一根紅K買點`);
          let s3Col = '#94a3b8';
          if (m5) {
            if (m5.status === 'triggered') {
              s3Text = `5M進場: ★已回測買進 ${fmtNum(m5.refBuy, 1)} | T1 ${fmtNum(m5.t1, 1)} | T2 ${fmtNum(m5.t2, 1)}`;
              s3Col = colSig;
            } else if (m5.status === 'waiting_retest') {
              s3Text = `5M進場: 不追高·等回測第一根紅K ${fmtNum(m5.refBuy, 1)} | T1 ${fmtNum(m5.t1, 1)} | T2 ${fmtNum(m5.t2, 1)}`;
              s3Col = colBuy;
            } else {
              s3Text = `5M進場: 前單結束(${m5.hitT2 ? '達T2' : '失效'})·等下波符合條件`;
              s3Col = '#94a3b8';
            }
          }

          ctx.save();
          ctx.font = 'bold 10px "JetBrains Mono", "Noto Sans TC", monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const lines = [
            { text: `3K流程 · ${s1Text}`, color: s1Col },
            { text: s2Text, color: s2Col },
            { text: s3Text, color: s3Col },
          ];
          const maxTw = Math.max(...lines.map(l => ctx.measureText(l.text).width));
          const boxW = Math.min(plotW - 12, maxTw + 14);
          const rowH = 14;
          const boxH = lines.length * rowH + 8;
          const customHud = fCfg.levelTagPos?.mtfHud;
          const hasHudPos = Boolean(customHud && Number.isFinite(Number(customHud.rx)) && Number.isFinite(Number(customHud.ry)));
          const minHX = padLeft + 4;
          const maxHX = Math.max(minHX, padLeft + plotW - boxW - 4);
          const minHY = mainTop + 4;
          const maxHY = Math.max(minHY, mainTop + mainH - boxH - 4);
          const bx = hasHudPos ? (minHX + Math.max(0, Math.min(1, Number(customHud.rx))) * (maxHX - minHX)) : minHX;
          const by = hasHudPos ? (minHY + Math.max(0, Math.min(1, Number(customHud.ry))) * (maxHY - minHY)) : minHY;
          const hudActive = state.activeFlagshipTagKey === 'mtfHud';
          const hudHover = state.hoveredFlagshipTagKey === 'mtfHud';

          ctx.fillStyle = (hudActive || hudHover) ? 'rgba(11, 14, 20, 0.98)' : 'rgba(11, 14, 20, 0.93)';
          ctx.strokeStyle = hudActive ? '#38bdf8' : 'rgba(34, 211, 238, 0.45)';
          ctx.lineWidth = hudActive ? 1.8 : 1;
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.strokeRect(bx, by, boxW, boxH);
          lines.forEach((ln, idx) => {
            ctx.fillStyle = ln.color;
            ctx.fillText(ln.text, bx + 7, by + 4 + idx * rowH + rowH / 2);
          });
          state.flagshipLevelTagRects.push({ key: 'mtfHud', x: bx, y: by, w: boxW, h: boxH, lineY: NaN });
          ctx.restore();
        }
      }

      // 右側精簡價格標籤（支援滑鼠左鍵長壓自由拖曳移動 + 雙擊還原預設位置）
      if (levelTags.length) {
        const customPosMap = (fCfg.levelTagPos && typeof fCfg.levelTagPos === 'object' && !Array.isArray(fCfg.levelTagPos)) ? fCfg.levelTagPos : {};
        const hasCustomPos = (k) => {
          const p = customPosMap[k];
          return Boolean(p && Number.isFinite(Number(p.rx)) && Number.isFinite(Number(p.ry)));
        };
        const defaultTags = levelTags.filter(t => !hasCustomPos(t.key));
        const customTags = levelTags.filter(t => hasCustomPos(t.key));
        if (defaultTags.length) {
          defaultTags.sort((a, b) => a.y - b.y);
          for (let k = 1; k < defaultTags.length; k++) {
            if (defaultTags[k].y - defaultTags[k - 1].y < 16) {
              defaultTags[k].y = defaultTags[k - 1].y + 16;
            }
          }
          for (let k = defaultTags.length - 1; k >= 0; k--) {
            const maxClampY = mainTop + mainH - 10;
            if (defaultTags[k].y > maxClampY) defaultTags[k].y = maxClampY;
            if (k > 0 && defaultTags[k - 1].y > defaultTags[k].y - 16) {
              defaultTags[k - 1].y = defaultTags[k].y - 16;
            }
          }
        }
        const drawOrder = [...defaultTags, ...customTags];
        drawOrder.sort((a, b) => (a.key === state.activeFlagshipTagKey ? 1 : (b.key === state.activeFlagshipTagKey ? -1 : 0)));
        ctx.save();
        ctx.font = tagFontStr;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        // Pass 1: 計算所有提示窗口最終座標
        const placedTags = [];
        drawOrder.forEach(t => {
          const isCustom = hasCustomPos(t.key);
          if (!isCustom && (t.y < mainTop + 8 || t.y > mainTop + mainH - 6)) return;
          const tw = ctx.measureText(t.label).width;
          const pillW = Math.ceil(tw + 10);
          const pillH = tagPillH;
          const minX = padLeft + 2;
          const maxX = Math.max(minX, padLeft + plotW - pillW - 2);
          const minY = mainTop + 2;
          const maxY = Math.max(minY, mainTop + mainH - pillH - 2);
          let pillX, pillY;
          if (isCustom) {
            const p = customPosMap[t.key];
            const rx = Math.max(0, Math.min(1, Number(p.rx)));
            const ry = Math.max(0, Math.min(1, Number(p.ry)));
            pillX = minX + rx * (maxX - minX);
            pillY = minY + ry * (maxY - minY);
          } else {
            pillX = Math.max(minX, padLeft + plotW - pillW - 4);
            pillY = Math.max(minY, Math.min(maxY, t.y - pillH / 2));
          }
          placedTags.push({
            t,
            pillX,
            pillY,
            pillW,
            pillH,
            isActive: state.activeFlagshipTagKey === t.key,
            isHover: state.hoveredFlagshipTagKey === t.key,
          });
        });

        // Pass 2: 持續繪製從每個提示窗口外框連往「發生線段起始點」的虛線＋起點圓點（拖曳調整位置仍保持連接，關閉指標即消失）
        placedTags.forEach(({ t, pillX, pillY, pillW, pillH, isActive, isHover }) => {
          if (!Number.isFinite(t.anchorX) || !Number.isFinite(t.lineY)) return;
          const ax = Math.max(padLeft + 1, Math.min(padLeft + plotW - 1, t.anchorX));
          const ay = Math.max(mainTop + 2, Math.min(mainTop + mainH - 2, t.lineY));
          const cx = pillX + pillW / 2;
          const cy = pillY + pillH / 2;
          const dx = ax - cx;
          const dy = ay - cy;
          const insideBox = ax >= pillX && ax <= pillX + pillW && ay >= pillY && ay <= pillY + pillH;

          ctx.save();
          if (!insideBox && Math.hypot(dx, dy) > 2) {
            const sx = Math.abs(dx) > 1e-6 ? (pillW / 2) / Math.abs(dx) : Infinity;
            const sy = Math.abs(dy) > 1e-6 ? (pillH / 2) / Math.abs(dy) : Infinity;
            const s = Math.min(sx, sy);
            const ex = cx + dx * s;
            const ey = cy + dy * s;
            ctx.globalAlpha = isActive ? 0.95 : (isHover ? 0.88 : 0.72);
            ctx.strokeStyle = t.color;
            ctx.lineWidth = isActive ? 1.6 : (isHover ? 1.3 : 1.05);
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(ax, ay);
            ctx.stroke();
          }
          // 發生線段起始點圓形錨點
          ctx.setLineDash([]);
          ctx.globalAlpha = isActive ? 1 : 0.9;
          ctx.fillStyle = t.color;
          ctx.strokeStyle = '#0b0e14';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ax, ay, isActive ? 3.2 : 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });

        // Pass 3: 繪製提示窗口本體（置於虛線上方避免遮字）
        placedTags.forEach(({ t, pillX, pillY, pillW, pillH, isActive, isHover }) => {
          ctx.fillStyle = (isActive || isHover) ? tagBgRgba(Math.min(1, tagStyle.bgOpacity + 0.04)) : tagBgRgba(tagStyle.bgOpacity);
          ctx.strokeStyle = t.color;
          ctx.lineWidth = isActive ? 2 : (isHover ? 1.6 : 1);
          ctx.fillRect(pillX, pillY, pillW, pillH);
          ctx.strokeRect(pillX, pillY, pillW, pillH);
          ctx.fillStyle = t.color;
          ctx.fillText(t.label, pillX + 5, pillY + pillH / 2 + 0.5);
          state.flagshipLevelTagRects.push({ key: t.key, x: pillX, y: pillY, w: pillW, h: pillH, lineY: t.lineY });
        });
        ctx.restore();
      }
    }

    // --- Layer 5.7: 螢幕顯示區間最高價與最低價（完全比照「對標壓力」樣式：虛線連接錨點、可自由拖曳移動、雙擊還原、獨立開關） ---
    const showVisHigh = showLayer('visibleHigh');
    const showVisLow = showLayer('visibleLow');
    if ((showVisHigh || showVisLow) && data.length >= 2) {
      let hiIdx = 0;
      let loIdx = 0;
      for (let i = 1; i < data.length; i++) {
        if (Number(data[i].high) >= Number(data[hiIdx].high)) hiIdx = i;
        if (Number(data[i].low) <= Number(data[loIdx].low)) loIdx = i;
      }
      const codeUHL = String(state.currentStockId || '').toUpperCase();
      const isGlobalHL = Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || (state.stockMeta?.sector || '').includes('國際') || codeUHL.startsWith('^') || codeUHL.includes('=') || codeUHL.includes('-USD');
      const customPosMapHL = (state.flagshipCfg?.levelTagPos && typeof state.flagshipCfg.levelTagPos === 'object' && !Array.isArray(state.flagshipCfg.levelTagPos))
        ? state.flagshipCfg.levelTagPos
        : {};

      const hlTags = [];
      if (showVisHigh && Number.isFinite(Number(data[hiIdx].high))) {
        const hv = Number(data[hiIdx].high);
        const dec = isGlobalHL ? getPriceDecimals(state.currentStockId, hv) : 2;
        hlTags.push({
          key: 'visHigh',
          label: `區間最高 ${fmtNum(hv, dec)}`,
          color: tagStyle.visHighColor || '#ef4444',
          anchorX: getX(hiIdx),
          lineY: getMainY(hv),
          isHigh: true,
        });
      }
      if (showVisLow && Number.isFinite(Number(data[loIdx].low))) {
        const lv = Number(data[loIdx].low);
        const dec = isGlobalHL ? getPriceDecimals(state.currentStockId, lv) : 2;
        hlTags.push({
          key: 'visLow',
          label: `區間最低 ${fmtNum(lv, dec)}`,
          color: tagStyle.visLowColor || '#10b981',
          anchorX: getX(loIdx),
          lineY: getMainY(lv),
          isHigh: false,
        });
      }

      if (hlTags.length) {
        ctx.save();
        ctx.font = tagFontStr;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        const placedHL = hlTags.map((t) => {
          const pillW = Math.ceil(ctx.measureText(t.label).width + 10);
          const pillH = tagPillH;
          const minX = padLeft + 2;
          const maxX = Math.max(minX, padLeft + plotW - pillW - 2);
          const minY = mainTop + 2;
          const maxY = Math.max(minY, mainTop + mainH - pillH - 2);
          const cp = customPosMapHL[t.key];
          const hasCustom = Boolean(cp && Number.isFinite(Number(cp.rx)) && Number.isFinite(Number(cp.ry)));
          let pillX, pillY;
          if (hasCustom) {
            pillX = minX + Math.max(0, Math.min(1, Number(cp.rx))) * (maxX - minX);
            pillY = minY + Math.max(0, Math.min(1, Number(cp.ry))) * (maxY - minY);
          } else {
            const canRight = (t.anchorX + 18 + pillW) <= (padLeft + plotW - 2);
            pillX = canRight
              ? Math.min(maxX, t.anchorX + 18)
              : Math.max(minX, t.anchorX - 18 - pillW);
            const rawY = t.isHigh ? (t.lineY - pillH * 0.55) : (t.lineY - pillH * 0.45);
            pillY = Math.max(minY, Math.min(maxY, rawY));
          }
          return {
            t,
            pillX,
            pillY,
            pillW,
            pillH,
            isActive: state.activeFlagshipTagKey === t.key,
            isHover: state.hoveredFlagshipTagKey === t.key,
          };
        });

        // Pass 1: 虛線連接提示窗口最近外緣至最高／最低點錨點（拖曳後仍持續連接）
        placedHL.forEach(({ t, pillX, pillY, pillW, pillH, isActive, isHover }) => {
          const ax = Math.max(padLeft + 1, Math.min(padLeft + plotW - 1, t.anchorX));
          const ay = Math.max(mainTop + 2, Math.min(mainTop + mainH - 2, t.lineY));
          const cx = pillX + pillW / 2;
          const cy = pillY + pillH / 2;
          const dx = ax - cx;
          const dy = ay - cy;
          const insideBox = ax >= pillX && ax <= pillX + pillW && ay >= pillY && ay <= pillY + pillH;

          ctx.save();
          if (!insideBox && Math.hypot(dx, dy) > 2) {
            const sx = Math.abs(dx) > 1e-6 ? (pillW / 2) / Math.abs(dx) : Infinity;
            const sy = Math.abs(dy) > 1e-6 ? (pillH / 2) / Math.abs(dy) : Infinity;
            const s = Math.min(sx, sy);
            const ex = cx + dx * s;
            const ey = cy + dy * s;
            ctx.globalAlpha = isActive ? 0.95 : (isHover ? 0.88 : 0.78);
            ctx.strokeStyle = t.color;
            ctx.lineWidth = isActive ? 1.6 : (isHover ? 1.3 : 1.05);
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(ax, ay);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.globalAlpha = isActive ? 1 : 0.92;
          ctx.fillStyle = t.color;
          ctx.strokeStyle = '#0b0e14';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ax, ay, isActive ? 3.2 : 2.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });

        // Pass 2: 繪製提示窗口本體並註冊至可拖曳清單（支援左鍵拖曳與雙擊復位）
        placedHL.forEach(({ t, pillX, pillY, pillW, pillH, isActive, isHover }) => {
          ctx.fillStyle = (isActive || isHover) ? tagBgRgba(Math.min(1, tagStyle.bgOpacity + 0.04)) : tagBgRgba(tagStyle.bgOpacity);
          ctx.strokeStyle = t.color;
          ctx.lineWidth = isActive ? 2 : (isHover ? 1.6 : 1);
          ctx.fillRect(pillX, pillY, pillW, pillH);
          ctx.strokeRect(pillX, pillY, pillW, pillH);
          ctx.fillStyle = t.color;
          ctx.fillText(t.label, pillX + 5, pillY + pillH / 2 + 0.5);
          state.flagshipLevelTagRects.push({ key: t.key, x: pillX, y: pillY, w: pillW, h: pillH, lineY: t.lineY });
        });
        ctx.restore();
      }
    }

    // --- Layer 5.8: 除權 / 除息 / 減資 / 分割小框標註（可自由拖曳移動、雙擊還原，並以虛線連至該 K 棒高點） ---
    const corpEvents = Array.isArray(state.corporateEvents) ? state.corporateEvents : [];
    if (corpEvents.length && data.length) {
      const curTf = state.klineTimeframe || '1D';
      const isMinTf = curTf.endsWith('m');
      const visFirstDate = String(data[0].date || '').slice(0, 10);
      const visLastDate = String(data[data.length - 1].date || '').slice(0, 10);
      const customPosMap = (state.flagshipCfg?.levelTagPos && typeof state.flagshipCfg.levelTagPos === 'object' && !Array.isArray(state.flagshipCfg.levelTagPos))
        ? state.flagshipCfg.levelTagPos
        : {};
      const hasCustomPos = (k) => {
        const p = customPosMap[k];
        return Boolean(p && Number.isFinite(Number(p.rx)) && Number.isFinite(Number(p.ry)));
      };

      const matchedCorpTags = [];
      corpEvents.forEach((ev) => {
        if (!ev || !ev.label) return;
        const targetDate = String(ev.barDate || ev.date || '').slice(0, 10);
        if (!targetDate) return;
        let barIdx = -1;
        if (curTf === '1D') {
          if (targetDate < visFirstDate || targetDate > visLastDate) return;
          barIdx = data.findIndex(d => String(d.date || '').slice(0, 10) === targetDate);
          if (barIdx < 0) {
            barIdx = data.findIndex(d => String(d.date || '').slice(0, 10) >= targetDate);
          }
        } else if (curTf === '1W') {
          if (targetDate < visFirstDate && targetDate.slice(0, 7) !== visFirstDate.slice(0, 7)) return;
          if (targetDate > visLastDate) return;
          barIdx = data.findIndex(d => String(d.date || '').slice(0, 10) >= targetDate);
        } else if (curTf === '1M') {
          const ym = targetDate.slice(0, 7);
          barIdx = data.findIndex(d => String(d.date || '').slice(0, 7) === ym);
        } else if (isMinTf) {
          // 分K模式：若該事件日位於可視區間內，自動錨定在該日最高價那根分K高點
          let bestH = -Infinity;
          for (let i = 0; i < data.length; i++) {
            if (String(data[i].date || '').slice(0, 10) === targetDate && data[i].high > bestH) {
              bestH = data[i].high;
              barIdx = i;
            }
          }
        }
        if (barIdx < 0 || barIdx >= data.length) return;
        const bar = data[barIdx];
        const anchorX = getX(barIdx);
        const anchorY = Math.max(mainTop + 2, Math.min(mainTop + pricePlotH - 2, getMainY(bar.high)));
        const evCol = ev.type === 'capital_reduction'
          ? '#e879f9'
          : (ev.type === 'split'
            ? '#c084fc'
            : ((ev.type === 'ex_both' || ev.type === 'ex_right') ? '#fb923c' : '#38bdf8'));
        const evKey = `corpEv_${state.currentStockId}_${ev.date}`;
        const dateShort = targetDate.slice(5);
        matchedCorpTags.push({
          key: evKey,
          text: `${dateShort} ${ev.label}`,
          color: evCol,
          anchorX,
          anchorY,
        });
      });

      if (matchedCorpTags.length) {
        // 最多顯示可視區間內最近 12 筆，避免全覽多年時過密遮擋畫面
        const visibleCorpTags = matchedCorpTags.length > 12 ? matchedCorpTags.slice(-12) : matchedCorpTags;
        ctx.save();
        ctx.font = tagFontStr;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        const occupied = (state.flagshipLevelTagRects || []).map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
        const overlapsAny = (x, y, w, h) => occupied.some(o => (
          x < o.x + o.w + 4 && x + w + 4 > o.x && y < o.y + o.h + 3 && y + h + 3 > o.y
        ));

        const placedCorp = [];
        visibleCorpTags.forEach((ev) => {
          const tw = ctx.measureText(ev.text).width;
          const bw = Math.ceil(tw + 10);
          const bh = tagPillH;
          const minX = padLeft + 2;
          const maxX = Math.max(minX, padLeft + plotW - bw - 2);
          const minY = mainTop + 2;
          const maxY = Math.max(minY, mainTop + pricePlotH - bh - 2);
          let bx, by;
          if (hasCustomPos(ev.key)) {
            const p = customPosMap[ev.key];
            const rx = Math.max(0, Math.min(1, Number(p.rx)));
            const ry = Math.max(0, Math.min(1, Number(p.ry)));
            bx = minX + rx * (maxX - minX);
            by = minY + ry * (maxY - minY);
          } else {
            bx = Math.max(minX, Math.min(maxX, ev.anchorX - bw / 2));
            by = Math.max(minY, Math.min(maxY, ev.anchorY - bh - 18));
            // 簡易避讓：若與其他標籤框重疊，先往上/往側邊錯開，避免疊字
            const tries = [
              [0, 0],
              [0, -(bh + 5)],
              [-(bw * 0.65), -8],
              [bw * 0.65, -8],
              [0, -(bh * 2 + 10)],
              [0, bh + 28],
            ];
            for (const [ox, oy] of tries) {
              const cx = Math.max(minX, Math.min(maxX, bx + ox));
              const cy = Math.max(minY, Math.min(maxY, by + oy));
              if (!overlapsAny(cx, cy, bw, bh)) {
                bx = cx;
                by = cy;
                break;
              }
            }
          }
          occupied.push({ x: bx, y: by, w: bw, h: bh });
          placedCorp.push({
            ev,
            bx,
            by,
            bw,
            bh,
            isActive: state.activeFlagshipTagKey === ev.key,
            isHover: state.hoveredFlagshipTagKey === ev.key,
          });
        });

        // 活動拖曳中的小框排到最後繪製以置頂
        placedCorp.sort((a, b) => (a.isActive ? 1 : (b.isActive ? -1 : 0)));

        // Pass 1: 虛線導引（從小框最近外緣連到該 K 棒高點 + 高點圓形錨點）
        placedCorp.forEach(({ ev, bx, by, bw, bh, isActive, isHover }) => {
          const ax = Math.max(padLeft + 1, Math.min(padLeft + plotW - 1, ev.anchorX));
          const ay = ev.anchorY;
          const cx = bx + bw / 2;
          const cy = by + bh / 2;
          const dx = ax - cx;
          const dy = ay - cy;
          const insideBox = ax >= bx && ax <= bx + bw && ay >= by && ay <= by + bh;

          ctx.save();
          if (!insideBox && Math.hypot(dx, dy) > 2) {
            const sx = Math.abs(dx) > 1e-6 ? (bw / 2) / Math.abs(dx) : Infinity;
            const sy = Math.abs(dy) > 1e-6 ? (bh / 2) / Math.abs(dy) : Infinity;
            const s = Math.min(sx, sy);
            const ex = cx + dx * s;
            const ey = cy + dy * s;
            ctx.globalAlpha = isActive ? 0.98 : (isHover ? 0.92 : 0.8);
            ctx.strokeStyle = ev.color;
            ctx.lineWidth = isActive ? 1.7 : (isHover ? 1.4 : 1.15);
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(ax, ay);
            ctx.stroke();
          }
          // K 棒高點圓形錨點
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          ctx.fillStyle = ev.color;
          ctx.strokeStyle = '#0b0e14';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ax, ay, isActive ? 3.4 : 2.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });

        // Pass 2: 繪製圓角說明小框（置於虛線上方，支援滑鼠/觸控拖曳與雙擊復位）
        const drawRoundedRect = (x, y, w, h, r) => {
          const rad = Math.min(r, w / 2, h / 2);
          ctx.beginPath();
          ctx.moveTo(x + rad, y);
          ctx.lineTo(x + w - rad, y);
          ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
          ctx.lineTo(x + w, y + h - rad);
          ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
          ctx.lineTo(x + rad, y + h);
          ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
          ctx.lineTo(x, y + rad);
          ctx.quadraticCurveTo(x, y, x + rad, y);
          ctx.closePath();
        };
        placedCorp.forEach(({ ev, bx, by, bw, bh, isActive, isHover }) => {
          ctx.save();
          ctx.fillStyle = (isActive || isHover) ? 'rgba(15, 23, 42, 0.97)' : 'rgba(11, 14, 20, 0.9)';
          ctx.strokeStyle = ev.color;
          ctx.lineWidth = isActive ? 2 : (isHover ? 1.6 : 1.15);
          drawRoundedRect(bx, by, bw, bh, 3.5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ev.color;
          ctx.fillText(ev.text, bx + 5, by + bh / 2 + 0.5);
          ctx.restore();
          state.flagshipLevelTagRects.push({ key: ev.key, x: bx, y: by, w: bw, h: bh, lineY: ev.anchorY });
        });
        ctx.restore();
      }
    }

    // 模組八：大刻度邊界 × 破底翻打擊區（買跌不下去／賣漲不上去；獨立開關，完全不干擾現有指標）
    if (fCfg?.enableSystem && fCfg?.enableStrikeZone && data.length) {
      const szAn = state.strikeZoneAnalysis;
      const hexA = (hex, a) => (typeof hexToRgbaSafe === 'function' ? hexToRgbaSafe(hex, a) : hex);
      const colUp = fCfg.colSzUpper || '#ef4444';
      const colLo = fCfg.colSzLower || '#14b8a6';
      const colMid = fCfg.colSzMid || '#94a3b8';
      const colLong = fCfg.colSzLongZone || '#f59e0b';
      const colShort = fCfg.colSzShortZone || '#a855f7';
      const szDec = typeof getPriceDecimals === 'function' ? getPriceDecimals(state.currentStockId, data[data.length - 1]?.close) : 2;

      // 1. 大刻度上下邊界帶與中軸線
      if (fCfg.szShowBands !== false && showLayer('szBands')) {
        ctx.save();
        // 上邊界壓力帶填充（漲不上去區）
        ctx.beginPath();
        let startedUp = false;
        const upPts = [];
        for (let i = 0; i < data.length; i++) {
          const sz = data[i]?.flagship?.strikeZone;
          if (!sz || !Number.isFinite(sz.upper) || !Number.isFinite(sz.upperZoneBot)) continue;
          const x = getX(i);
          upPts.push({ x, yTop: getMainY(sz.upper), yBot: getMainY(sz.upperZoneBot) });
        }
        if (upPts.length >= 2) {
          ctx.moveTo(upPts[0].x, upPts[0].yTop);
          for (let k = 1; k < upPts.length; k++) ctx.lineTo(upPts[k].x, upPts[k].yTop);
          for (let k = upPts.length - 1; k >= 0; k--) ctx.lineTo(upPts[k].x, upPts[k].yBot);
          ctx.closePath();
          ctx.fillStyle = hexA(colUp, 0.12);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(upPts[0].x, upPts[0].yTop);
          for (let k = 1; k < upPts.length; k++) ctx.lineTo(upPts[k].x, upPts[k].yTop);
          ctx.strokeStyle = hexA(colUp, 0.82);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([]);
          ctx.stroke();
          startedUp = true;
        }
        // 下邊界支撐帶填充（跌不下去區）
        const loPts = [];
        for (let i = 0; i < data.length; i++) {
          const sz = data[i]?.flagship?.strikeZone;
          if (!sz || !Number.isFinite(sz.lower) || !Number.isFinite(sz.lowerZoneTop)) continue;
          const x = getX(i);
          loPts.push({ x, yBot: getMainY(sz.lower), yTop: getMainY(sz.lowerZoneTop) });
        }
        if (loPts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(loPts[0].x, loPts[0].yTop);
          for (let k = 1; k < loPts.length; k++) ctx.lineTo(loPts[k].x, loPts[k].yTop);
          for (let k = loPts.length - 1; k >= 0; k--) ctx.lineTo(loPts[k].x, loPts[k].yBot);
          ctx.closePath();
          ctx.fillStyle = hexA(colLo, 0.13);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(loPts[0].x, loPts[0].yBot);
          for (let k = 1; k < loPts.length; k++) ctx.lineTo(loPts[k].x, loPts[k].yBot);
          ctx.strokeStyle = hexA(colLo, 0.85);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([]);
          ctx.stroke();
        }
        // 大刻度中軸虛線
        ctx.beginPath();
        let midStarted = false;
        for (let i = 0; i < data.length; i++) {
          const sz = data[i]?.flagship?.strikeZone;
          if (!sz || !Number.isFinite(sz.mid)) { midStarted = false; continue; }
          const x = getX(i), y = getMainY(sz.mid);
          if (!midStarted) { ctx.moveTo(x, y); midStarted = true; } else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexA(colMid, 0.55);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // 右側價格軸大刻度上下邊界與中軸價位標籤（改置於右側 Y 軸價位欄，徹底避免遮擋 K 棒與主圖指標，並穩定防閃爍＋自動垂直避讓）
        const szFontPx = Math.max(8, Math.min(20, Number(fCfg.szFontSize) || 10));
        const szFontCss = fCfg.szFontFamily === 'sans'
          ? '"Noto Sans TC", "Inter", sans-serif'
          : (fCfg.szFontFamily === 'serif'
            ? '"Noto Serif TC", Georgia, serif'
            : '"JetBrains Mono", monospace');
        const szCustomTxtCol = String(fCfg.szFontColor || '').trim();
        const lastSz = data[data.length - 1]?.flagship?.strikeZone;
        if (lastSz && startedUp) {
          const axisX = Math.round(padLeft + plotW + 1);
          const axisW = Math.max(44, Math.round(padRight - 2));
          const baseTagH = Math.max(14, Math.min(20, Math.round(szFontPx + 4)));
          const minTagY = Math.round(mainTop + baseTagH / 2 + 1);
          const maxTagY = Math.round(mainTop + pricePlotH - baseTagH / 2 - 1);
          const rawTags = [
            { price: lastSz.upper, shortPrefix: '上', color: colUp },
            { price: lastSz.mid, shortPrefix: '中', color: colMid },
            { price: lastSz.lower, shortPrefix: '下', color: colLo },
          ].filter(t => Number.isFinite(t.price)).map(t => {
            const rawY = Math.round(getMainY(t.price));
            return { ...t, rawY, drawY: rawY };
          });

          // 依垂直座標由上而下排序並做最小間距避讓（始終鎖定在可視 Y 軸範圍內，不因邊緣 1px 跳動而閃滅）
          rawTags.sort((a, b) => a.rawY - b.rawY);
          const minGap = baseTagH + 2;
          for (let i = 0; i < rawTags.length; i++) {
            rawTags[i].drawY = Math.max(minTagY, Math.min(maxTagY, rawTags[i].rawY));
            if (i > 0 && rawTags[i].drawY < rawTags[i - 1].drawY + minGap) {
              rawTags[i].drawY = rawTags[i - 1].drawY + minGap;
            }
          }
          if (rawTags.length && rawTags[rawTags.length - 1].drawY > maxTagY) {
            rawTags[rawTags.length - 1].drawY = maxTagY;
            for (let i = rawTags.length - 2; i >= 0; i--) {
              if (rawTags[i].drawY > rawTags[i + 1].drawY - minGap) {
                rawTags[i].drawY = Math.max(minTagY, rawTags[i + 1].drawY - minGap);
              }
            }
          }

          // 三枚軸標籤統一採用一致的小數位與字級（以最寬字串決定一次，避免盤中數字微跳造成字級來回切換閃頻）
          const maxTextW = axisW - 8;
          const formatModes = [
            (p, pf) => `${pf} ${fmtNum(p, szDec)}`,
            (p, pf) => `${pf} ${Math.abs(p) >= 1000 ? Number(p).toFixed(szDec > 1 ? 1 : szDec) : Number(p).toFixed(szDec)}`,
            (p, pf) => `${pf}${Math.abs(p) >= 1000 ? Number(p).toFixed(szDec > 1 ? 1 : szDec) : Number(p).toFixed(szDec)}`,
          ];
          let chosenModeIdx = formatModes.length - 1;
          let chosenFontPx = Math.min(szFontPx, 11);
          let fittedAll = false;
          for (let mIdx = 0; mIdx < formatModes.length; mIdx++) {
            ctx.font = `bold ${chosenFontPx}px ${szFontCss}`;
            const maxW = rawTags.reduce((mx, t) => Math.max(mx, ctx.measureText(formatModes[mIdx](t.price, t.shortPrefix)).width), 0);
            if (maxW <= maxTextW) {
              chosenModeIdx = mIdx;
              fittedAll = true;
              break;
            }
          }
          if (!fittedAll) {
            while (chosenFontPx > 7.5) {
              chosenFontPx -= 0.5;
              ctx.font = `bold ${chosenFontPx}px ${szFontCss}`;
              const maxW = rawTags.reduce((mx, t) => Math.max(mx, ctx.measureText(formatModes[chosenModeIdx](t.price, t.shortPrefix)).width), 0);
              if (maxW <= maxTextW) break;
            }
          }

          const lastBarX = Math.round(getX(data.length - 1));
          const pillX = axisX + 3;
          const pillW = Math.max(38, axisW - 4);
          rawTags.forEach((t) => {
            const py = t.rawY;
            const dy = Math.round(t.drawY);
            const inMainY = py >= mainTop && py <= mainTop + pricePlotH;
            // 細虛線自最後一根 K 棒延伸至右框線，引導視線對應至右側 Y 軸價位膠囊
            if (inMainY && lastBarX < padLeft + plotW - 1) {
              ctx.save();
              ctx.strokeStyle = hexA(t.color, 0.55);
              ctx.lineWidth = 1;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(lastBarX, py + 0.5);
              ctx.lineTo(padLeft + plotW, py + 0.5);
              if (Math.abs(dy - py) > 1.5) ctx.lineTo(axisX + 2, dy + 0.5);
              ctx.stroke();
              ctx.restore();
            }

            const chosenTxt = formatModes[chosenModeIdx](t.price, t.shortPrefix);
            const pillY = Math.round(dy - baseTagH / 2);

            // 左側小三角指針（指向對應水平價位線）
            ctx.beginPath();
            ctx.moveTo(axisX, dy);
            ctx.lineTo(pillX, dy - 3.5);
            ctx.lineTo(pillX, dy + 3.5);
            ctx.closePath();
            ctx.fillStyle = t.color;
            ctx.fill();

            // 右側 Y 軸高對比膠囊底框（整數像素對齊消除反鋸齒微閃）
            ctx.fillStyle = 'rgba(11, 14, 20, 0.96)';
            ctx.fillRect(pillX, pillY, pillW, baseTagH);
            ctx.fillStyle = hexA(t.color, 0.18);
            ctx.fillRect(pillX, pillY, pillW, baseTagH);
            ctx.strokeStyle = hexA(t.color, 0.92);
            ctx.lineWidth = 1;
            ctx.strokeRect(pillX + 0.5, pillY + 0.5, pillW - 1, baseTagH - 1);

            ctx.font = `bold ${chosenFontPx}px ${szFontCss}`;
            ctx.fillStyle = szCustomTxtCol || t.color;
            ctx.textAlign = 'left';
            ctx.fillText(chosenTxt, pillX + 3, dy + Math.round(chosenFontPx * 0.35));
          });
        }
        ctx.restore();
      }

      // 模組八共用字形設定
      const szFontPxAll = Math.max(8, Math.min(20, Number(fCfg.szFontSize) || 10));
      const szFontCssAll = fCfg.szFontFamily === 'sans'
        ? '"Noto Sans TC", "Inter", sans-serif'
        : (fCfg.szFontFamily === 'serif'
          ? '"Noto Serif TC", Georgia, serif'
          : '"JetBrains Mono", monospace');
      const szCustomTxtColAll = String(fCfg.szFontColor || '').trim();

      // 2. 打擊出手區方框 + SL 停損線 + TP1/TP2 目標線（以 K 棒日期對齊可視區，徹底消除盤中切片重算造成索引偏移閃滅）
      const szStartIdx = Math.max(0, state.viewEndIndex - state.visibleCount);
      if (fCfg.szShowStrikeBox !== false && showLayer('szStrikeBox') && szAn?.latestSetup) {
        const st = szAn.latestSetup;
        const isLongSt = st.side === 'long';
        const sDate = String(isLongSt ? (st.b1Date || '') : (st.s1Date || ''));
        const eDate = st.endDate ? String(st.endDate) : '';
        const visFirstDate = String(data[0]?.date || '');
        const visLastDate = String(data[data.length - 1]?.date || '');
        let relStart = -1;
        let relEnd = -1;
        if (sDate) {
          if (sDate <= visFirstDate) {
            relStart = 0;
          } else if (sDate <= visLastDate) {
            relStart = data.findIndex(d => String(d?.date || '') >= sDate);
          }
          if (!eDate || eDate >= visLastDate) {
            relEnd = data.length - 1;
          } else if (eDate >= visFirstDate) {
            for (let k = data.length - 1; k >= 0; k--) {
              if (String(data[k]?.date || '') <= eDate) { relEnd = k; break; }
            }
          }
        } else {
          const fullOffset = Math.max(0, (state.klineData?.length || 0) - (szAn.totalBars || 0));
          const sFullIdx = (isLongSt ? st.b1Idx : st.s1Idx) + fullOffset;
          const eFullIdx = (st.endIdx >= 0 ? st.endIdx : (szAn.totalBars - 1)) + fullOffset;
          relStart = Math.max(0, sFullIdx - szStartIdx);
          relEnd = Math.min(data.length - 1, eFullIdx - szStartIdx);
        }
        if (relStart >= 0 && relEnd >= 0 && relStart <= data.length - 1 && relEnd >= relStart) {
          const zCol = isLongSt ? colLong : colShort;
          const x1 = getX(relStart);
          const x2 = Math.min(padLeft + plotW - 2, Math.max(x1 + 36, getX(relEnd) + Math.max(12, stepX * 0.8)));
          const yTop = getMainY(st.zoneTop);
          const yBot = getMainY(st.zoneBot);
          const boxY = Math.min(yTop, yBot);
          const boxH = Math.max(8, Math.abs(yBot - yTop));

          ctx.save();
          // 打擊出手區半透明光框
          ctx.fillStyle = hexA(zCol, 0.16);
          ctx.fillRect(x1, boxY, x2 - x1, boxH);
          ctx.strokeStyle = hexA(zCol, 0.9);
          ctx.lineWidth = 1.35;
          ctx.setLineDash([4, 2]);
          ctx.strokeRect(x1 + 0.5, boxY + 0.5, Math.max(1, x2 - x1 - 1), Math.max(1, boxH - 1));

          // 打擊區標題膠囊
          const zLbl = `${isLongSt ? '多方打擊區' : '空方打擊區'} 1:${st.rr}`;
          const zCapH = Math.max(15, Math.round(szFontPxAll + 5));
          ctx.font = `bold ${szFontPxAll}px ${szFontCssAll}`;
          const zW = ctx.measureText(zLbl).width + 10;
          const zLblY = isLongSt ? Math.max(mainTop + 2, boxY - zCapH - 1) : Math.min(mainTop + pricePlotH - zCapH - 1, boxY + boxH + 2);
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(11, 14, 20, 0.92)';
          ctx.fillRect(x1, zLblY, zW, zCapH);
          ctx.strokeStyle = zCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(x1 + 0.5, zLblY + 0.5, zW - 1, zCapH - 1);
          ctx.fillStyle = szCustomTxtColAll || zCol;
          ctx.textAlign = 'left';
          ctx.fillText(zLbl, x1 + 5, zLblY + Math.round(zCapH * 0.74));

          // SL 防守停損線（尖腳外緣）
          const ySl = getMainY(st.sl);
          if (ySl >= mainTop && ySl <= mainTop + pricePlotH) {
            ctx.strokeStyle = '#fb7185';
            ctx.lineWidth = 1.2;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(x1, ySl);
            ctx.lineTo(x2, ySl);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = szCustomTxtColAll || '#fb7185';
            ctx.font = `bold ${Math.max(8, szFontPxAll - 0.5)}px ${szFontCssAll}`;
            ctx.fillText(`SL ${fmtNum(st.sl, szDec)}`, x1 + 3, isLongSt ? (ySl + szFontPxAll + 1) : (ySl - 3));
          }
          ctx.restore();
        }
      }

      // 3. B1/B2（破底翻／回測買）與 S1/S2（假突破／反彈空）標記
      if (fCfg.szShowSignals !== false && showLayer('szSignals')) {
        ctx.save();
        const sigH = Math.max(14, Math.round(szFontPxAll + 4));
        ctx.font = `bold ${Math.max(8, szFontPxAll - 0.5)}px ${szFontCssAll}`;
        ctx.textAlign = 'center';
        for (let i = 0; i < data.length; i++) {
          const sz = data[i]?.flagship?.strikeZone;
          if (!sz || !sz.sig) continue;
          const x = getX(i);
          if (sz.sig === 'B1' || sz.sig === 'B2') {
            const y = Math.min(mainTop + pricePlotH - sigH, getMainY(data[i].low) + sigH);
            const txt = sz.sig === 'B1' ? `▲B1破底翻` : `▲B2回測買`;
            const tw = ctx.measureText(txt).width + 8;
            ctx.fillStyle = 'rgba(11, 14, 20, 0.90)';
            ctx.fillRect(x - tw / 2, y - sigH * 0.65, tw, sigH);
            ctx.strokeStyle = colLong;
            ctx.lineWidth = 1;
            ctx.strokeRect(x - tw / 2 + 0.5, y - sigH * 0.65 + 0.5, tw - 1, sigH - 1);
            ctx.fillStyle = szCustomTxtColAll || colLong;
            ctx.fillText(txt, x, y + Math.round(szFontPxAll * 0.12));
          } else if (sz.sig === 'S1' || sz.sig === 'S2') {
            const y = Math.max(mainTop + sigH, getMainY(data[i].high) - Math.round(sigH * 0.7));
            const txt = sz.sig === 'S1' ? `▼S1假突破` : `▼S2反彈空`;
            const tw = ctx.measureText(txt).width + 8;
            ctx.fillStyle = 'rgba(11, 14, 20, 0.90)';
            ctx.fillRect(x - tw / 2, y - sigH * 0.7, tw, sigH);
            ctx.strokeStyle = colShort;
            ctx.lineWidth = 1;
            ctx.strokeRect(x - tw / 2 + 0.5, y - sigH * 0.7 + 0.5, tw - 1, sigH - 1);
            ctx.fillStyle = szCustomTxtColAll || colShort;
            ctx.fillText(txt, x, y + Math.round(szFontPxAll * 0.05));
          }
        }
        ctx.restore();
      }

      // 4. 狀態摘要小卡（同步跟隨十字游標移動／固定 K 棒；顯示上線／中線／下線與多／空方打擊區，附 ▲/▼ 增減符號與自訂字形/顏色/大小）
      if (fCfg.szShowHud !== false && showLayer('szHud') && szAn) {
        const hudRelIdx = (state.hoverIndex !== null && state.hoverIndex >= 0 && state.hoverIndex < data.length)
          ? state.hoverIndex
          : (data.length - 1);
        const hudBar = data[hudRelIdx] || data[data.length - 1];
        const hudFullIdx = szStartIdx + hudRelIdx;
        const hudPrevBar = hudRelIdx > 0
          ? data[hudRelIdx - 1]
          : (hudFullIdx > 0 ? state.klineData?.[hudFullIdx - 1] : null);
        const hudSz = hudBar?.flagship?.strikeZone || null;
        const hudPrevSz = hudPrevBar?.flagship?.strikeZone || null;

        if (hudSz && Number.isFinite(hudSz.upper) && Number.isFinite(hudSz.lower)) {
          ctx.save();
          ctx.font = `bold ${szFontPxAll}px ${szFontCssAll}`;
          const deltaSeg = (curV, prevV) => {
            if (!Number.isFinite(curV) || !Number.isFinite(prevV)) return null;
            if (curV > prevV + 1e-9) return { text: '▲', color: '#ef4444' };
            if (curV < prevV - 1e-9) return { text: '▼', color: '#10b981' };
            return null;
          };
          const pushValSegs = (arrSegs, prefix, curV, prevV, color) => {
            arrSegs.push({ text: `${prefix}${fmtNum(curV, szDec)}`, color: szCustomTxtColAll || color });
            const ds = deltaSeg(curV, prevV);
            if (ds) arrSegs.push(ds);
          };

          const hudPosPct = hudSz.upper > hudSz.lower
            ? Math.round(((Number(hudBar.close) - hudSz.lower) / (hudSz.upper - hudSz.lower)) * 100)
            : null;
          const isCursorActive = state.hoverIndex !== null && state.hoverIndex >= 0 && state.hoverIndex < data.length;
          const barTag = isCursorActive && hudBar?.date ? ` [${String(hudBar.date).slice(5)}]` : '';

          const line1Segs = [
            { text: `大刻度邊界(${szAn.htfLabel}·${szAn.lookback}K)${barTag} `, color: szCustomTxtColAll || '#e2e8f0' },
          ];
          pushValSegs(line1Segs, '上:', hudSz.upper, hudPrevSz?.upper, colUp);
          line1Segs.push({ text: ' ', color: '#94a3b8' });
          pushValSegs(line1Segs, '中:', hudSz.mid, hudPrevSz?.mid, colMid);
          line1Segs.push({ text: ' ', color: '#94a3b8' });
          pushValSegs(line1Segs, '下:', hudSz.lower, hudPrevSz?.lower, colLo);
          if (hudPosPct !== null) {
            line1Segs.push({ text: ` 位子${hudPosPct}%`, color: szCustomTxtColAll || '#cbd5e1' });
          }

          const line2Segs = [];
          const al = hudSz.activeLong;
          const pAl = hudPrevSz?.activeLong || null;
          const as = hudSz.activeShort;
          const pAs = hudPrevSz?.activeShort || null;
          if (hudSz.sig) {
            const sigTxt = { B1: '▲B1破底翻 ', B2: '▲B2回測買 ', S1: '▼S1假突破 ', S2: '▼S2反彈空 ' }[hudSz.sig] || '';
            if (sigTxt) {
              const sCol = (hudSz.sig === 'B1' || hudSz.sig === 'B2') ? colLong : colShort;
              line2Segs.push({ text: sigTxt, color: szCustomTxtColAll || sCol });
            }
          }
          if (al && Number.isFinite(al.zoneBot) && Number.isFinite(al.zoneTop)) {
            line2Segs.push({ text: '多方打擊區 ', color: szCustomTxtColAll || colLong });
            pushValSegs(line2Segs, '', al.zoneBot, pAl?.zoneBot, colLong);
            line2Segs.push({ text: '~', color: szCustomTxtColAll || colLong });
            pushValSegs(line2Segs, '', al.zoneTop, pAl?.zoneTop, colLong);
            line2Segs.push({ text: ` SL:${fmtNum(al.sl, szDec)} TP2:${fmtNum(al.tp2, szDec)} (1:${al.rr})`, color: szCustomTxtColAll || colLong });
          }
          if (as && Number.isFinite(as.zoneBot) && Number.isFinite(as.zoneTop)) {
            if (line2Segs.length) line2Segs.push({ text: ' ｜ ', color: '#64748b' });
            line2Segs.push({ text: '空方打擊區 ', color: szCustomTxtColAll || colShort });
            pushValSegs(line2Segs, '', as.zoneBot, pAs?.zoneBot, colShort);
            line2Segs.push({ text: '~', color: szCustomTxtColAll || colShort });
            pushValSegs(line2Segs, '', as.zoneTop, pAs?.zoneTop, colShort);
            line2Segs.push({ text: ` SL:${fmtNum(as.sl, szDec)} TP2:${fmtNum(as.tp2, szDec)} (1:${as.rr})`, color: szCustomTxtColAll || colShort });
          }
          if (!al && !as) {
            line2Segs.push({ text: '多/空方打擊區：待機中（等待邊界尖腳破底翻／假突破）', color: szCustomTxtColAll || '#94a3b8' });
          }

          const measureSegs = (segs) => segs.reduce((acc, s) => acc + ctx.measureText(s.text).width, 0);
          const drawSegs = (segs, x0, y0, maxX) => {
            let cx = x0;
            ctx.textAlign = 'left';
            for (const s of segs) {
              const sw = ctx.measureText(s.text).width;
              if (cx >= maxX) break;
              ctx.fillStyle = s.color;
              ctx.fillText(s.text, cx, y0);
              cx += sw;
            }
          };

          const w1 = measureSegs(line1Segs);
          const w2 = measureSegs(line2Segs);
          const cardW = Math.min(plotW - 16, Math.max(w1, w2) + 18);
          const lineH = Math.max(14, Math.round(szFontPxAll * 1.45));
          const cardH = lineH * 2 + 8;
          const cardX = padLeft + 8;
          const cardY = mainTop + pricePlotH - cardH - 8;
          ctx.fillStyle = 'rgba(11, 14, 20, 0.90)';
          ctx.fillRect(cardX, cardY, cardW, cardH);
          ctx.strokeStyle = isCursorActive ? hexA('#38bdf8', 0.85) : hexA(colLo, 0.7);
          ctx.lineWidth = isCursorActive ? 1.3 : 1;
          ctx.strokeRect(cardX + 0.5, cardY + 0.5, cardW - 1, cardH - 1);
          ctx.beginPath();
          ctx.rect(cardX + 2, cardY + 2, cardW - 4, cardH - 4);
          ctx.clip();
          drawSegs(line1Segs, cardX + 8, cardY + Math.round(lineH * 0.95), cardX + cardW - 6);
          drawSegs(line2Segs, cardX + 8, cardY + Math.round(lineH * 1.95), cardX + cardW - 6);
          ctx.restore();
        }
      }
    }

    // 紀錄主圖座標換算資訊供十字游標與畫線工具共用（確保 0 偏移）
    const startIdxMain = Math.max(0, state.viewEndIndex - state.visibleCount);
    state.lastMainScale = { mode: 'kline', minP, maxP, mainTop, mainH: pricePlotH, padLeft, padRight, plotW, stepX, startIdx: startIdxMain, dataLen: data.length };

    // --- Layer 6: 使用者自訂畫線與圖形標記 ---
    const fullArr = state.klineData || [];
    const dateToFullIdx = new Map();
    for (let i = 0; i < fullArr.length; i++) dateToFullIdx.set(fullArr[i].date, i);
    const resolveDrawX = (dateStr, fallbackIdx) => {
      const fullIdx = dateStr && dateToFullIdx.has(dateStr) ? dateToFullIdx.get(dateStr) : (fallbackIdx ?? 0);
      const relIdx = fullIdx - startIdxMain;
      return getX(relIdx);
    };
    const drawPriceDec = (() => {
      const codeU = String(state.currentStockId || '').toUpperCase();
      const secStr = String(state.stockMeta?.sector || '');
      const isIdx = secStr.includes('指數') || ['TAIEX', 'TPEX', '^TWII'].includes(codeU);
      const isGlobal = !isIdx && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || secStr.includes('國際') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD'));
      const refP = data[data.length - 1]?.close;
      return isGlobal ? getPriceDecimals(state.currentStockId, refP) : (isIdx ? 2 : 1);
    })();
    const renderDrawingItem = (item, isPreview = false) => {
      ctx.save();
      const isEraserHover = !isPreview && state.drawTool === 'eraser' && item.id === state.hoveredDrawingId;
      const isSelected = !isPreview && state.drawTool !== 'eraser' && item.id === state.selectedDrawingId;
      const isHover = !isPreview && state.drawTool !== 'eraser' && !isSelected && item.id === state.hoveredDrawingId;
      ctx.strokeStyle = isEraserHover ? '#ff2d55' : (item.color || '#facc15');
      ctx.fillStyle = isEraserHover ? '#ff2d55' : (item.color || '#facc15');
      ctx.lineWidth = Math.max(1, Number(item.lineWidth) || 2) + (isEraserHover ? 2 : (isHover ? 1 : 0));
      const dashPat = getDrawingDashPattern(item.dashStyle, ctx.lineWidth);
      if (isEraserHover) {
        ctx.setLineDash([5, 3]);
      } else if (isPreview) {
        ctx.globalAlpha = 0.65;
        ctx.setLineDash(dashPat.length ? dashPat : [4, 4]);
      } else {
        ctx.setLineDash(dashPat);
      }
      const sz = Math.max(8, Number(item.size) || 18);
      const x1 = resolveDrawX(item.date1, item.idx1);
      const y1 = getMainY(item.price1);
      const hasDualSquare = item.type === 'square' && (item.date2 !== undefined || item.idx2 !== undefined) && item.price2 !== undefined;
      let sqMinX = x1 - sz / 2, sqMaxX = x1 + sz / 2, sqMinY = y1 - sz / 2, sqMaxY = y1 + sz / 2;
      if (hasDualSquare) {
        const x2 = resolveDrawX(item.date2, item.idx2);
        const y2 = getMainY(item.price2);
        sqMinX = Math.min(x1, x2); sqMaxX = Math.max(x1, x2);
        sqMinY = Math.min(y1, y2); sqMaxY = Math.max(y1, y2);
      }
      const x2p = item.price2 !== undefined ? resolveDrawX(item.date2, item.idx2) : x1;
      const y2p = item.price2 !== undefined ? getMainY(item.price2) : y1;
      let textBoxBounds = null;

      if (item.type === 'vline') {
        ctx.beginPath(); ctx.moveTo(x1, mainTop); ctx.lineTo(x1, usableH); ctx.stroke();
      } else if (item.type === 'hline') {
        ctx.beginPath(); ctx.moveTo(padLeft, y1); ctx.lineTo(padLeft + plotW, y1); ctx.stroke();
        ctx.fillRect(padLeft + plotW + 2, y1 - 7, padRight - 4, 14);
        ctx.fillStyle = '#0b0e14';
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(fmtNum(item.price1, 1), padLeft + plotW + 5, y1 + 3);
      } else if (item.type === 'trendline') {
        if (item.extendBoth) {
          const ext = getExtendedTrendCoords(x1, y1, x2p, y2p, padLeft, padLeft + plotW, mainTop, mainTop + pricePlotH);
          ctx.beginPath(); ctx.moveTo(ext.ex1, ext.ey1); ctx.lineTo(ext.ex2, ext.ey2); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2p, y2p); ctx.stroke();
        }
      } else if (item.type === 'ray') {
        const rayEnd = getRayEndCoords(x1, y1, x2p, y2p, padLeft, padLeft + plotW, mainTop, mainTop + pricePlotH);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(rayEnd.ex, rayEnd.ey); ctx.stroke();
      } else if (item.type === 'extline') {
        const ext = getExtendedTrendCoords(x1, y1, x2p, y2p, padLeft, padLeft + plotW, mainTop, mainTop + pricePlotH);
        ctx.beginPath(); ctx.moveTo(ext.ex1, ext.ey1); ctx.lineTo(ext.ex2, ext.ey2); ctx.stroke();
      } else if (item.type === 'channel') {
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2p, y2p); ctx.stroke();
        if (item.price3 !== undefined) {
          const i1 = dateToFullIdx.has(item.date1) ? dateToFullIdx.get(item.date1) : (item.idx1 ?? 0);
          const i2 = dateToFullIdx.has(item.date2) ? dateToFullIdx.get(item.date2) : (item.idx2 ?? i1);
          const i3 = dateToFullIdx.has(item.date3) ? dateToFullIdx.get(item.date3) : (item.idx3 ?? i2);
          const dIdx = i2 - i1;
          const tAt3 = Math.abs(dIdx) >= 1e-6 ? (i3 - i1) / dIdx : 0;
          const baseP3 = item.price1 + (item.price2 - item.price1) * tAt3;
          const dPriceOff = item.price3 - baseP3;
          const py1 = getMainY(item.price1 + dPriceOff);
          const py2 = getMainY(item.price2 + dPriceOff);
          ctx.save();
          ctx.globalAlpha = isPreview ? 0.08 : 0.11;
          ctx.beginPath();
          ctx.moveTo(x1, y1); ctx.lineTo(x2p, y2p); ctx.lineTo(x2p, py2); ctx.lineTo(x1, py1);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          ctx.beginPath(); ctx.moveTo(x1, py1); ctx.lineTo(x2p, py2); ctx.stroke();
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = Math.max(1, ctx.lineWidth * 0.8);
          ctx.beginPath();
          ctx.moveTo(x1, (y1 + py1) * 0.5);
          ctx.lineTo(x2p, (y2p + py2) * 0.5);
          ctx.stroke();
          ctx.restore();
        }
      } else if (item.type === 'fib') {
        const spanLeft = Math.max(padLeft + 2, Math.min(x1, x2p));
        const rawRight = Math.max(x1, x2p);
        const spanRight = Math.min(padLeft + plotW - 2, Math.max(spanLeft + 70, rawRight));
        const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
        const ratioColors = ['#94a3b8', '#38bdf8', '#22d3ee', '#facc15', '#fb923c', '#f472b6', '#ef4444'];
        // 半透明波段背景
        const topFy = Math.min(y1, y2p);
        const botFy = Math.max(y1, y2p);
        ctx.save();
        ctx.globalAlpha = isPreview ? 0.05 : 0.07;
        ctx.fillStyle = item.color || '#facc15';
        ctx.fillRect(spanLeft, topFy, spanRight - spanLeft, Math.max(2, botFy - topFy));
        ctx.restore();
        // 斜向基準連接虛線
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.globalAlpha = 0.45;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2p, y2p); ctx.stroke();
        ctx.restore();
        // 黃金分割水平線與百分比價位標註
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textBaseline = 'bottom';
        ctx.textAlign = 'left';
        ratios.forEach((rt, rIdx) => {
          const lp = item.price2 + (item.price1 - item.price2) * rt;
          const ly = getMainY(lp);
          const lCol = ratioColors[rIdx] || (item.color || '#facc15');
          ctx.save();
          ctx.strokeStyle = isEraserHover ? '#ff2d55' : lCol;
          ctx.fillStyle = isEraserHover ? '#ff2d55' : lCol;
          ctx.lineWidth = (rt === 0.382 || rt === 0.5 || rt === 0.618) ? Math.max(1.2, ctx.lineWidth * 0.9) : 1;
          ctx.setLineDash(rt === 0 || rt === 1 ? [] : [4, 3]);
          ctx.beginPath(); ctx.moveTo(spanLeft, ly); ctx.lineTo(spanRight, ly); ctx.stroke();
          ctx.fillText(`${(rt * 100).toFixed(1)}% (${fmtNum(lp, drawPriceDec)})`, spanLeft + 4, ly - 1);
          ctx.restore();
        });
      } else if (item.type === 'range_box') {
        const minRx = Math.min(x1, x2p), maxRx = Math.max(x1, x2p);
        const minRy = Math.min(y1, y2p), maxRy = Math.max(y1, y2p);
        const rw = Math.max(4, maxRx - minRx), rh = Math.max(4, maxRy - minRy);
        const isUpRange = item.price2 >= item.price1;
        const boxCol = isEraserHover ? '#ff2d55' : (item.color || (isUpRange ? '#f87171' : '#34d399'));
        ctx.save();
        ctx.strokeStyle = boxCol;
        ctx.fillStyle = boxCol;
        ctx.globalAlpha = isPreview ? 0.1 : 0.14;
        ctx.fillRect(minRx, minRy, rw, rh);
        ctx.globalAlpha = isPreview ? 0.7 : 0.95;
        ctx.strokeRect(minRx, minRy, rw, rh);
        // 垂直雙向指示虛線＋箭頭
        const midX = (minRx + maxRx) * 0.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(midX, y1); ctx.lineTo(midX, y2p); ctx.stroke();
        ctx.setLineDash([]);
        const dirY = y2p <= y1 ? -1 : 1;
        if (Math.abs(y2p - y1) >= 8) {
          ctx.beginPath();
          ctx.moveTo(midX, y2p);
          ctx.lineTo(midX - 4, y2p - dirY * 7);
          ctx.lineTo(midX + 4, y2p - dirY * 7);
          ctx.closePath();
          ctx.fill();
        }
        const dP = item.price2 - item.price1;
        const pct = item.price1 ? (dP / item.price1) * 100 : 0;
        const i1 = dateToFullIdx.has(item.date1) ? dateToFullIdx.get(item.date1) : (item.idx1 ?? 0);
        const i2 = dateToFullIdx.has(item.date2) ? dateToFullIdx.get(item.date2) : (item.idx2 ?? i1);
        const barSpan = Math.abs(i2 - i1) + 1;
        const label = `${dP >= 0 ? '+' : ''}${fmtNum(dP, drawPriceDec)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barSpan}K`;
        ctx.font = 'bold 10px "JetBrains Mono", "Noto Sans TC", monospace';
        const tw = Math.ceil(ctx.measureText(label).width + 12);
        const lx = Math.max(padLeft + 2, Math.min(padLeft + plotW - tw - 2, midX - tw * 0.5));
        const ly = Math.max(mainTop + 2, Math.min(mainTop + pricePlotH - 18, minRy - 18));
        ctx.fillStyle = 'rgba(11, 14, 20, 0.92)';
        ctx.fillRect(lx, ly, tw, 16);
        ctx.strokeRect(lx, ly, tw, 16);
        ctx.fillStyle = boxCol;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, lx + 6, ly + 8);
        ctx.restore();
      } else if (item.type === 'text') {
        const txt = String(item.text || '文字註記');
        const fontPx = Math.max(11, Math.min(34, Math.round(sz * 0.72)));
        ctx.save();
        ctx.setLineDash([]);
        ctx.font = `bold ${fontPx}px "Noto Sans TC", "JetBrains Mono", sans-serif`;
        const tw = Math.ceil(ctx.measureText(txt).width);
        const pw = Math.max(36, tw + 14);
        const ph = Math.max(20, Math.round(fontPx * 1.45));
        const bx = x1 - pw * 0.5;
        const by = y1 - ph * 0.5;
        ctx.fillStyle = 'rgba(11, 14, 20, 0.9)';
        ctx.fillRect(bx, by, pw, ph);
        ctx.lineWidth = Math.max(1.2, (Number(item.lineWidth) || 2) * 0.75);
        ctx.strokeRect(bx, by, pw, ph);
        ctx.fillStyle = isEraserHover ? '#ff2d55' : (item.color || '#facc15');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, x1, y1 + 0.5);
        ctx.restore();
        textBoxBounds = { bx, by, pw, ph };
      } else if (item.type === 'circle') {
        ctx.beginPath(); ctx.arc(x1, y1, sz / 2, 0, Math.PI * 2); ctx.stroke();
      } else if (item.type === 'square') {
        ctx.strokeRect(sqMinX, sqMinY, Math.max(4, sqMaxX - sqMinX), Math.max(4, sqMaxY - sqMinY));
      } else if (item.type === 'arrow_up') {
        const h = sz, w = sz * 0.68, stemW = Math.max(2, Math.min(w * 0.34, ctx.lineWidth + 1.5));
        ctx.beginPath();
        ctx.moveTo(x1, y1 - h * 0.55);
        ctx.lineTo(x1 + w * 0.5, y1);
        ctx.lineTo(x1 + stemW * 0.5, y1);
        ctx.lineTo(x1 + stemW * 0.5, y1 + h * 0.45);
        ctx.lineTo(x1 - stemW * 0.5, y1 + h * 0.45);
        ctx.lineTo(x1 - stemW * 0.5, y1);
        ctx.lineTo(x1 - w * 0.5, y1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (item.type === 'arrow_down') {
        const h = sz, w = sz * 0.68, stemW = Math.max(2, Math.min(w * 0.34, ctx.lineWidth + 1.5));
        ctx.beginPath();
        ctx.moveTo(x1, y1 + h * 0.55);
        ctx.lineTo(x1 + w * 0.5, y1);
        ctx.lineTo(x1 + stemW * 0.5, y1);
        ctx.lineTo(x1 + stemW * 0.5, y1 - h * 0.45);
        ctx.lineTo(x1 - stemW * 0.5, y1 - h * 0.45);
        ctx.lineTo(x1 - stemW * 0.5, y1);
        ctx.lineTo(x1 - w * 0.5, y1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (item.type === 'star') {
        const outerR = sz * 0.52;
        const innerR = outerR * 0.44;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? outerR : innerR;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          const px = x1 + Math.cos(a) * r;
          const py = y1 + Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (item.type === 'check') {
        const r = sz * 0.48;
        ctx.save();
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2.2, ctx.lineWidth + 1);
        ctx.beginPath();
        ctx.moveTo(x1 - r * 0.72, y1 + r * 0.04);
        ctx.lineTo(x1 - r * 0.16, y1 + r * 0.58);
        ctx.lineTo(x1 + r * 0.76, y1 - r * 0.54);
        ctx.stroke();
        ctx.restore();
      }
      if (isSelected) {
        const drawHandle = (hx, hy, fill = '#38bdf8') => {
          ctx.setLineDash([]);
          ctx.fillStyle = fill;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.fillRect(hx - 4, hy - 4, 8, 8);
          ctx.strokeRect(hx - 4, hy - 4, 8, 8);
        };
        if (item.type === 'trendline' || item.type === 'ray' || item.type === 'extline' || item.type === 'fib' || item.type === 'range_box') {
          drawHandle(x1, y1);
          drawHandle(x2p, y2p);
        } else if (item.type === 'channel') {
          drawHandle(x1, y1);
          drawHandle(x2p, y2p);
          if (item.price3 !== undefined) {
            const x3p = resolveDrawX(item.date3, item.idx3);
            const y3p = getMainY(item.price3);
            drawHandle(x3p, y3p, '#facc15');
          }
        } else if (item.type === 'vline') {
          drawHandle(x1, mainTop + mainH * 0.5);
        } else if (item.type === 'hline') {
          drawHandle(padLeft + plotW * 0.5, y1);
        } else if (item.type === 'square') {
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
          ctx.lineWidth = 1;
          ctx.strokeRect(sqMinX - 2, sqMinY - 2, Math.max(4, sqMaxX - sqMinX) + 4, Math.max(4, sqMaxY - sqMinY) + 4);
          drawHandle(sqMinX, sqMinY, '#facc15');
          drawHandle(sqMaxX, sqMinY, '#facc15');
          drawHandle(sqMinX, sqMaxY, '#facc15');
          drawHandle(sqMaxX, sqMaxY, '#facc15');
        } else if (item.type === 'text' && textBoxBounds) {
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
          ctx.lineWidth = 1;
          ctx.strokeRect(textBoxBounds.bx - 2, textBoxBounds.by - 2, textBoxBounds.pw + 4, textBoxBounds.ph + 4);
          drawHandle(x1, textBoxBounds.by - 2, '#38bdf8');
          drawHandle(textBoxBounds.bx + textBoxBounds.pw + 2, textBoxBounds.by + textBoxBounds.ph + 2, '#facc15');
        } else {
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x1 - sz / 2 - 2, y1 - sz / 2 - 2, sz + 4, sz + 4);
          drawHandle(x1, y1, '#38bdf8');
          drawHandle(x1 + sz / 2 + 2, y1 + sz / 2 + 2, '#facc15');
        }
      }
      ctx.restore();
    };
    const savedList = state.chartDrawings[getDrawingKey()] || [];
    savedList.forEach(item => renderDrawingItem(item, false));
    if (state.drawDragState && state.drawDragState.draftItem) {
      renderDrawingItem(state.drawDragState.draftItem, true);
    } else if (state.drawTool === 'channel' && state.drawPendingChannel && state.drawPreviewPoint) {
      const pc = state.drawPendingChannel;
      renderDrawingItem({
        type: 'channel',
        date1: pc.p1.date, idx1: pc.p1.idx, price1: pc.p1.price,
        date2: pc.p2.date, idx2: pc.p2.idx, price2: pc.p2.price,
        date3: state.drawPreviewPoint.date, idx3: state.drawPreviewPoint.idx, price3: state.drawPreviewPoint.price,
        color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
      }, true);
    } else if (['trendline', 'ray', 'extline', 'channel', 'fib', 'range_box'].includes(state.drawTool) && state.drawPendingPoint && state.drawPreviewPoint) {
      renderDrawingItem({
        type: state.drawTool,
        date1: state.drawPendingPoint.date, idx1: state.drawPendingPoint.idx, price1: state.drawPendingPoint.price,
        date2: state.drawPreviewPoint.date, idx2: state.drawPreviewPoint.idx, price2: state.drawPreviewPoint.price,
        color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
      }, true);
    } else if (state.drawTool !== 'pointer' && state.drawTool !== 'eraser' && !state.hoveredDrawingId && state.drawPreviewPoint) {
      renderDrawingItem({
        type: state.drawTool,
        date1: state.drawPreviewPoint.date, idx1: state.drawPreviewPoint.idx, price1: state.drawPreviewPoint.price,
        text: state.drawTool === 'text' ? (state.drawTextValue || '文字註記') : undefined,
        color: state.drawColor, lineWidth: state.drawLineWidth, dashStyle: state.drawDashStyle, size: state.drawShapeSize,
      }, true);
    }

    // KD/超級趨勢過濾 主圖疊加（EMA200 趨勢線 + Supertrend 軌道 + 建議買/賣標記，受「👁主圖顯示」kdStMain 與副圖開關控制）
    if (vis.kdStMain !== false) {
      const kdStSlotIdx = (state.subSlots || []).findIndex(sl => sl && sl.enabled !== false && sl.type === 'kd_st_filter' && sl.kdStShowMainOverlay !== false);
      if (kdStSlotIdx >= 0) {
        const ks = state.subSlots[kdStSlotIdx];
        const applyKsDash = (style) => {
          if (style === 'dashed') ctx.setLineDash([5, 3]);
          else if (style === 'dotted') ctx.setLineDash([2, 3]);
          else ctx.setLineDash([]);
        };
        // 1. EMA 趨勢均線
        ctx.save();
        ctx.strokeStyle = ks.kdStEmaColor || '#f59e0b';
        ctx.lineWidth = Math.max(0.5, Math.min(5, Number(ks.kdStEmaWidth) || 1.5));
        applyKsDash(ks.kdStEmaStyle || 'solid');
        ctx.beginPath();
        let emaStarted = false;
        data.forEach((d, i) => {
          const v = d.subData?.[kdStSlotIdx]?.ema;
          if (!Number.isFinite(v)) { emaStarted = false; return; }
          const x = getX(i), y = getMainY(v);
          if (!emaStarted) { ctx.moveTo(x, y); emaStarted = true; } else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();

        // 2. Supertrend 軌道（分段著色：多頭綠／空頭紅）
        ctx.save();
        ctx.lineWidth = Math.max(0.5, Math.min(5, Number(ks.kdStStWidth) || 1.5));
        applyKsDash(ks.kdStStStyle || 'dashed');
        let prevStPt = null;
        data.forEach((d, i) => {
          const sd = d.subData?.[kdStSlotIdx];
          if (!sd || !Number.isFinite(sd.st)) { prevStPt = null; return; }
          const x = getX(i), y = getMainY(sd.st);
          if (prevStPt && prevStPt.dir === sd.stDir) {
            ctx.strokeStyle = sd.stDir === 1 ? (ks.kdStStUpColor || '#22c55e') : (ks.kdStStDnColor || '#ef4444');
            ctx.beginPath();
            ctx.moveTo(prevStPt.x, prevStPt.y);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
          prevStPt = { x, y, dir: sd.stDir };
        });
        ctx.restore();

        // 3. 主圖建議買 / 建議賣標記
        if (ks.kdStShowSignals !== false) {
          ctx.save();
          const bSz = Math.max(4, Math.min(18, Number(ks.kdStBuySize) || 8));
          const sSz = Math.max(4, Math.min(18, Number(ks.kdStSellSize) || 8));
          data.forEach((d, i) => {
            const sd = d.subData?.[kdStSlotIdx];
            if (!sd) return;
            const x = getX(i);
            if (sd.buySignal) {
              const y = Math.min(mainTop + pricePlotH - bSz - 2, getMainY(d.low) + bSz + 4);
              ctx.fillStyle = ks.kdStBuyColor || '#ef4444';
              ctx.beginPath();
              ctx.moveTo(x, y - bSz * 0.65);
              ctx.lineTo(x - bSz * 0.58, y + bSz * 0.5);
              ctx.lineTo(x + bSz * 0.58, y + bSz * 0.5);
              ctx.closePath();
              ctx.fill();
            }
            if (sd.sellSignal) {
              const y = Math.max(mainTop + sSz + 2, getMainY(d.high) - sSz - 4);
              ctx.fillStyle = ks.kdStSellColor || '#10b981';
              ctx.beginPath();
              ctx.moveTo(x, y + sSz * 0.65);
              ctx.lineTo(x - sSz * 0.58, y - sSz * 0.5);
              ctx.lineTo(x + sSz * 0.58, y - sSz * 0.5);
              ctx.closePath();
              ctx.fill();
            }
          });
          ctx.restore();
        }
      }
    }

    // 結合「投資建議」與「交易綜合評分」之最佳買賣點主圖圓形霓虹亮燈（可選於歷史K棒同步標示）
    const lampCfg = (typeof getChartTradeLampCfg === 'function')
      ? getChartTradeLampCfg()
      : (state.chartTradeLampCfg || null);
    if (
      lampCfg && lampCfg.enabled !== false && lampCfg.showBarMarkers === true && vis.tradeLamp !== false
      && typeof computeTradeSignalDecisionAt === 'function'
      && data.length >= 2
    ) {
      const startIdxLamp = Math.max(0, state.viewEndIndex - data.length);
      const badgeCfgLamp = (typeof getTradeSignalBadgeCfg === 'function') ? getTradeSignalBadgeCfg() : {};
      const isStratPosMode = badgeCfgLamp.strategyMode && badgeCfgLamp.strategyMode !== 'standard';
      const minBuySc = Number.isFinite(Number(lampCfg.minBuyScore)) ? Number(lampCfg.minBuyScore) : 60;
      const maxSellSc = Number.isFinite(Number(lampCfg.maxSellScore)) ? Number(lampCfg.maxSellScore) : 50;
      const rBase = Math.max(8, Math.min(26, Number(lampCfg.radius) || 11));
      const fsLamp = Math.max(8, Math.min(24, Number(lampCfg.fontSize) || 11));
      const bwLamp = Math.max(1, Math.min(6, Number(lampCfg.borderWidth) || 2.2));
      const gLamp = Math.max(0, Math.min(100, Number(lampCfg.glowIntensity ?? 85))) / 100;

      const drawNeonCircleLamp = (cx, cy, label, bgCol, borderCol, textCol) => {
        const clampedY = Math.max(mainTop + rBase + 3, Math.min(mainTop + pricePlotH - rBase - 3, cy));
        ctx.save();
        // 1. 外層霓虹發光光暈＋實心圓底
        if (gLamp > 0.01) {
          ctx.shadowColor = borderCol;
          ctx.shadowBlur = Math.round((7 + 18 * gLamp) * (0.75 + bwLamp * 0.12));
        }
        ctx.beginPath();
        ctx.arc(cx, clampedY, rBase, 0, Math.PI * 2);
        ctx.fillStyle = bgCol;
        ctx.fill();

        // 2. 微立體玻璃高光漸層
        ctx.shadowBlur = 0;
        const gradL = ctx.createRadialGradient(cx - rBase * 0.3, clampedY - rBase * 0.35, rBase * 0.1, cx, clampedY, rBase);
        gradL.addColorStop(0, 'rgba(255,255,255,0.34)');
        gradL.addColorStop(0.55, 'rgba(255,255,255,0.05)');
        gradL.addColorStop(1, 'rgba(0,0,0,0.22)');
        ctx.fillStyle = gradL;
        ctx.fill();

        // 3. 霓虹外框（主發光環＋內亮白芯）
        if (gLamp > 0.01) {
          ctx.shadowColor = borderCol;
          ctx.shadowBlur = Math.round(6 + 14 * gLamp);
        }
        ctx.beginPath();
        ctx.arc(cx, clampedY, rBase, 0, Math.PI * 2);
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = bwLamp;
        ctx.stroke();

        if (gLamp > 0.15) {
          ctx.shadowBlur = 0;
          ctx.beginPath();
          ctx.arc(cx, clampedY, Math.max(1, rBase - bwLamp * 0.18), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255,255,255,${(0.68 * gLamp).toFixed(2)})`;
          ctx.lineWidth = Math.max(0.7, bwLamp * 0.32);
          ctx.stroke();
        }

        // 4. 居中「買 / 賣」粗體文字
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = 3;
        ctx.fillStyle = textCol;
        ctx.font = `800 ${fsLamp}px "Noto Sans TC", "JetBrains Mono", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, clampedY + 0.5);
        ctx.restore();
      };

      // 先確保尾端已計算完整策略狀態序列快取
      computeTradeSignalDecisionAt(startIdxLamp + data.length - 1);
      for (let i = 0; i < data.length; i++) {
        const fIdx = startIdxLamp + i;
        const curDec = computeTradeSignalDecisionAt(fIdx);
        if (!curDec) continue;
        const prevDec = fIdx > 0 ? computeTradeSignalDecisionAt(fIdx - 1) : null;
        const curScore = Number(curDec.score);
        const prevScore = Number(prevDec?.score);
        const allowWatchBuy = lampCfg.includeWatchInBuy !== false;
        const curReduceBlocked = ['多方觀察減碼', '多方減碼'].includes(String(curDec?.scoreGradeLabel || ''));
        const prevReduceBlocked = ['多方觀察減碼', '多方減碼'].includes(String(prevDec?.scoreGradeLabel || ''));
        let isBestBuy = false;
        let isBestSell = false;
        if (isStratPosMode) {
          // 波段鎖利 (S5/S2) 或保守分批模式：精準鎖定正式建倉買點（含觀望＋高評分，排除多方觀察減碼／多方減碼）與鎖利／破線／停損出場賣點
          const enteredPos = Boolean(curDec.posInfo?.inPos) && !Boolean(prevDec?.posInfo?.inPos);
          const curWatchBuy = !curReduceBlocked && allowWatchBuy && curDec.key === 'watch' && Number.isFinite(curScore) && curScore >= minBuySc;
          const prevWatchBuy = !prevReduceBlocked && allowWatchBuy && prevDec?.key === 'watch' && Number.isFinite(prevScore) && prevScore >= minBuySc;
          const exitedPos = Boolean(curDec.posInfo?.exited) || (curDec.strategyTag === '分批出半' && prevDec?.strategyTag !== '分批出半');
          if (
            !curReduceBlocked && (
              (enteredPos && (!Number.isFinite(curScore) || curScore >= minBuySc || curDec.key === 'buy'))
              || (curWatchBuy && !prevWatchBuy && !Boolean(prevDec?.posInfo?.inPos))
            )
          ) {
            isBestBuy = true;
          }
          if (exitedPos) {
            isBestSell = true;
          }
        } else {
          // 標準模式：投資建議轉為買進（或觀望納買點，排除多方觀察減碼／多方減碼）＋綜合評分達標；轉為賣出／出清＋綜合評分偏弱
          const curBuyMatch = !curReduceBlocked && (curDec.key === 'buy' || (allowWatchBuy && curDec.key === 'watch')) && (!Number.isFinite(curScore) || curScore >= minBuySc);
          const prevBuyMatch = !prevReduceBlocked && (prevDec?.key === 'buy' || (allowWatchBuy && prevDec?.key === 'watch')) && (!Number.isFinite(prevScore) || prevScore >= minBuySc);
          if (curBuyMatch && !prevBuyMatch) {
            isBestBuy = true;
          }
          if (['sell', 'clear'].includes(curDec.key) && !['sell', 'clear'].includes(prevDec?.key) && (!Number.isFinite(curScore) || curScore <= maxSellSc)) {
            isBestSell = true;
          }
        }
        if (!isBestBuy && !isBestSell) continue;
        const bar = data[i];
        const x = getX(i);
        if (isBestBuy && lampCfg.showBuy !== false) {
          const yBot = getMainY(bar.low) + rBase + 8;
          drawNeonCircleLamp(x, yBot, lampCfg.buyText || '買', lampCfg.buyBgColor || '#dc2626', lampCfg.buyBorderColor || '#ff5252', lampCfg.buyTextColor || '#ffffff');
        }
        if (isBestSell && lampCfg.showSell !== false) {
          const yTop = getMainY(bar.high) - rBase - 8;
          drawNeonCircleLamp(x, yTop, lampCfg.sellText || '賣', lampCfg.sellBgColor || '#16a34a', lampCfg.sellBorderColor || '#4ade80', lampCfg.sellTextColor || '#ffffff');
        }
      }
    }

  } else {
    // 即時走勢圖模式（台股個股／ETF 預設顯示 ±10% 漲跌停完整區間，指數／期貨／國際維持自動縮放）
    const prevClose = data[0].prevClose;
    const mCodeMain = String(state.currentStockId || '').toUpperCase();
    const mSecMain = String(state.stockMeta?.sector || '');
    const isIdxMain = ['TAIEX', 'TPEX', '^TWII'].includes(mCodeMain) || mSecMain.includes('指數');
    const isGlobalMain = !isIdxMain && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || mSecMain.includes('國際') || mCodeMain.startsWith('^') || mCodeMain.includes('=') || mCodeMain.includes('-USD'));
    const isFutMain = !isIdxMain && !isGlobalMain && (mCodeMain.includes('*') || mCodeMain.startsWith('FITX') || mSecMain.includes('期貨'));
    const useTw10PctMain = !isIdxMain && !isGlobalMain && !isFutMain && prevClose > 0;
    let maxDiff = 0;
    data.forEach(d => {
      maxDiff = Math.max(maxDiff, Math.abs(d.price - prevClose), Math.abs(d.avgPrice - prevClose));
    });
    if (useTw10PctMain) {
      const isEtfMain = mCodeMain.startsWith('00');
      const twTick = (p) => isEtfMain ? (p < 50 ? 0.01 : 0.05) : (p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5);
      const rawUp = prevClose * 1.10;
      const rawDn = prevClose * 0.90;
      const upTick = twTick(rawUp);
      const dnTick = twTick(rawDn);
      const limUp = Math.floor(rawUp / upTick + 1e-9) * upTick;
      const limDn = Math.ceil(rawDn / dnTick - 1e-9) * dnTick;
      const limDiff = Math.max(Math.abs(limUp - prevClose), Math.abs(prevClose - limDn), prevClose * 0.099);
      maxDiff = Math.max(limDiff, maxDiff * 1.02);
    } else {
      maxDiff = Math.max(maxDiff * 1.15, prevClose * 0.012);
    }
    const minP = prevClose - maxDiff;
    const maxP = prevClose + maxDiff;
    getMainY = (val) => mainTop + mainH - ((val - minP) / (maxP - minP)) * mainH;

    drawHorizontalGrid(ctx, padLeft, plotW, mainTop, mainH, minP, maxP, useTw10PctMain ? 6 : 4, (v) => fmtNum(v, prevClose >= 1000 ? 0 : 2));

    // 昨收虛線
    const yRef = getMainY(prevClose);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, yRef);
    ctx.lineTo(padLeft + plotW, yRef);
    ctx.stroke();
    ctx.restore();

    // 面積漸層
    const grad = ctx.createLinearGradient(0, mainTop, 0, mainTop + mainH);
    grad.addColorStop(0, 'rgba(41, 98, 255, 0.28)');
    grad.addColorStop(1, 'rgba(41, 98, 255, 0.01)');

    ctx.beginPath();
    data.forEach((d, i) => {
      const x = getX(i);
      const y = getMainY(d.price);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(getX(data.length - 1), mainTop + mainH);
    ctx.lineTo(getX(0), mainTop + mainH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    drawSmoothLineFn(ctx, data, getX, getMainY, d => d.price, '#60a5fa', 1.8);
    drawSmoothLineFn(ctx, data, getX, getMainY, d => d.avgPrice, '#f59e0b', 1.3);
    state.lastMainScale = { mode: 'intraday', minP, maxP, mainTop, mainH, padLeft, padRight, plotW, stepX, startIdx: 0, dataLen: data.length };
  }
  ctx.restore();

  const barW = Math.max(1.2, Math.min(10, stepX * 0.65));
  const activeIdx = state.hoverIndex !== null && state.hoverIndex < data.length
    ? state.hoverIndex
    : data.length - 1;
  const activeItem = data[activeIdx];
  const prevItem = activeIdx > 0 ? data[activeIdx - 1] : null;
  const mainDecForAxis = (() => {
    const codeU = String(state.currentStockId || '').toUpperCase();
    const secStr = String(state.stockMeta?.sector || '');
    const isIdx = secStr.includes('指數') || ['TAIEX', 'TPEX', '^TWII'].includes(codeU);
    const isGlobal = !isIdx && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || secStr.includes('國際') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD'));
    const refP = state.chartMode === 'kline' ? activeItem?.close : activeItem?.price;
    return isGlobal ? getPriceDecimals(state.currentStockId, refP) : (isIdx ? 2 : 1);
  })();
  const paneScales = [];
  if (state.lastMainScale) {
    state.lastMainScale.usableH = usableH;
    const ms = state.lastMainScale;
    const actPrice = state.chartMode === 'kline' ? activeItem?.close : activeItem?.price;
    paneScales.push({
      kind: 'main',
      type: 'price',
      top: ms.mainTop,
      bottom: ms.mainTop + ms.mainH,
      innerTop: ms.mainTop,
      innerH: ms.mainH,
      minVal: ms.minP,
      maxVal: ms.maxP,
      fmt: (v) => fmtNum(v, mainDecForAxis),
      activeVal: actPrice,
      activeY: Number.isFinite(actPrice) ? getMainY(actPrice) : null,
    });
  }
  const diffArrow = (cur, prev) => {
    if (cur === null || cur === undefined || prev === null || prev === undefined || isNaN(cur) || isNaN(prev)) return null;
    if (cur > prev) return 'up';
    if (cur < prev) return 'down';
    return null;
  };

  const baseSubFontPx = cPx('leftChartSection', 10);
  const getSubHeaderMetrics = (subH) => {
    const fontPx = Math.max(9, Math.min(baseSubFontPx, Math.floor(subH * 0.34)));
    const headerH = Math.min(Math.max(15, Math.ceil(fontPx + 6)), Math.max(14, Math.floor(subH * 0.42)));
    const baselineOffset = Math.round((headerH + fontPx * 0.74) / 2);
    return { fontPx, headerH, baselineOffset };
  };
  const getSubSlotFontOpts = (slot, hm) => {
    const rawFs = slot?.subFontSize ?? (slot?.type === 'exceed_charge' ? slot?.ecFontSize : (slot?.type === 'kd_st_filter' ? slot?.kdStFontSize : null));
    const fontPx = (rawFs !== null && rawFs !== undefined && Number.isFinite(Number(rawFs)) && Number(rawFs) >= 8)
      ? Math.max(8, Math.min(18, Number(rawFs)))
      : hm.fontPx;
    const rawFam = slot?.subFontFamily || (slot?.type === 'kd_st_filter' ? slot?.kdStFontFamily : 'mono');
    const fontFamily = ['mono', 'sans', 'serif'].includes(rawFam) ? rawFam : 'mono';
    const fontColor = String(slot?.subFontColor || '').trim();
    const headerH = Math.max(hm.headerH, Math.ceil(fontPx + 6));
    const baselineOffset = Math.round((headerH + fontPx * 0.74) / 2);
    return { fontPx, fontFamily, fontColor, headerH, baselineOffset };
  };
  const drawStyledSubLine = (getYFn, getter, color, width = 1.3, style = 'solid') => {
    ctx.save();
    const w = Math.max(0.5, Math.min(5, Number(width) || 1.3));
    if (style === 'dashed') ctx.setLineDash([Math.max(4, w * 3.5), Math.max(3, w * 2.2)]);
    else if (style === 'dotted') ctx.setLineDash([Math.max(1.5, w * 1.1), Math.max(2.5, w * 2)]);
    else ctx.setLineDash([]);
    drawSmoothLineFn(ctx, data, getX, getYFn, getter, color, w);
    ctx.restore();
  };

  const drawVolSubchart = (volTop, volH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(volH);
    const sf = getSubSlotFontOpts(slot, hm);
    const vCodeU = String(state.currentStockId || state.stockMeta?.code || '').toUpperCase();
    const vSec = String(state.stockMeta?.sector || '');
    const vIsIdx = ['TAIEX', 'TPEX', '^TWII'].includes(vCodeU) || vSec.includes('指數');
    const vIsFut = !vIsIdx && (vCodeU.includes('*') || vCodeU.startsWith('FITX') || vSec.includes('期貨'));
    const vIsGlobal = !vIsIdx && !vIsFut && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || vSec.includes('國際') || vCodeU.startsWith('^') || vCodeU.includes('=') || vCodeU.includes('-USD'));
    const vHasIdxAmt = vIsIdx && data.some(d => Number(d.amount || 0) > 0);
    const getBarVolPlot = (d) => {
      if (!d) return 0;
      const sd = d.subData?.[sIdx];
      if (sd && Number.isFinite(sd.volPlot)) return sd.volPlot;
      if (vIsIdx) return vHasIdxAmt ? (Number(d.amount || 0) / 100000000) : (Number(d.volume || 0) / 10000);
      return Number(d.volume || 0);
    };
    const fmtVolVal = (v, withUnit = false) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return '-';
      if (vIsIdx) {
        const dec = v >= 100 ? 1 : 2;
        return withUnit ? `${fmtNum(v, dec)}億` : fmtNum(v, dec);
      }
      const base = fmtNum(Math.max(0, Math.round(v)));
      if (!withUnit) return base;
      return vIsFut ? `${base}口` : (vIsGlobal ? base : `${base}張`);
    };

    let maxVol = 0;
    data.forEach(d => {
      const sd = d.subData?.[sIdx] || {};
      maxVol = Math.max(maxVol, getBarVolPlot(d), sd.vma1 || 0, sd.vma2 || 0);
    });
    maxVol = maxVol * 1.15 || 1;
    const innerTop = volTop + sf.headerH + 2;
    const innerH = Math.max(12, volH - sf.headerH - 3);
    const getVolY = (v) => innerTop + innerH - (v / maxVol) * innerH;

    drawRightAxisText(ctx, padLeft + plotW + 6, innerTop + 7, vIsIdx ? `${fmtNum(maxVol, maxVol >= 100 ? 0 : 1)}億` : fmtNum(maxVol));
    drawRightAxisText(ctx, padLeft + plotW + 6, volTop + volH - 2, '0');
    const actVolVal = getBarVolPlot(activeItem);
    const prevVolVal = prevItem ? getBarVolPlot(prevItem) : null;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'vol',
      top: volTop, bottom: volTop + volH, innerTop, innerH,
      minVal: 0, maxVal: maxVol,
      fmt: (v) => vIsIdx ? `${fmtNum(Math.max(0, v), v >= 100 ? 1 : 2)}億` : fmtNum(Math.max(0, Math.round(v))),
      activeVal: actVolVal,
      activeY: Number.isFinite(actVolVal) ? getVolY(actVolVal) : null,
    });

    const volUpCol = slot.volUpColor || '#ef4444';
    const volDnCol = slot.volDownColor || '#10b981';
    ctx.save();
    ctx.globalAlpha = 0.85;
    data.forEach((d, i) => {
      const x = getX(i);
      const isUp = state.chartMode === 'kline' ? (d.close >= d.prevClose) : (d.price >= d.prevClose);
      ctx.fillStyle = isUp ? volUpCol : volDnCol;
      const y = getVolY(getBarVolPlot(d));
      ctx.fillRect(x - barW / 2, y, barW, innerTop + innerH - y);
    });
    ctx.restore();

    if (slot.vma1Enabled) drawStyledSubLine(getVolY, d => d.subData?.[sIdx]?.vma1 ?? null, slot.vma1Color, slot.vma1Width ?? 1.2, slot.vma1Style || 'solid');
    if (slot.vma2Enabled) drawStyledSubLine(getVolY, d => d.subData?.[sIdx]?.vma2 ?? null, slot.vma2Color, slot.vma2Width ?? 1.2, slot.vma2Style || 'solid');

    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const isUpAct = activeItem ? (state.chartMode === 'kline' ? activeItem.close >= activeItem.prevClose : activeItem.price >= activeItem.prevClose) : true;
    const volSegs = [
      { text: `${vIsIdx ? '值' : '量'}:${fmtVolVal(actVolVal, true)}`, color: isUpAct ? volUpCol : volDnCol, arrow: diffArrow(actVolVal, prevVolVal) },
    ];
    if (slot.vma1Enabled) volSegs.push({ text: `VMA${slot.vma1Period}:${actSd.vma1 != null ? fmtVolVal(actSd.vma1, vIsIdx) : '-'}`, color: slot.vma1Color, arrow: diffArrow(actSd.vma1, prevSd.vma1) });
    if (slot.vma2Enabled) volSegs.push({ text: `VMA${slot.vma2Period}:${actSd.vma2 != null ? fmtVolVal(actSd.vma2, vIsIdx) : '-'}`, color: slot.vma2Color, arrow: diffArrow(actSd.vma2, prevSd.vma2) });
    const tfTagVol = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    const volTitle = vIsIdx ? `${tfTagVol}成交金額(億)` : `${tfTagVol}成交量(VOL)`;
    drawSubHeaderValues(ctx, padLeft + 6, volTop + sf.baselineOffset, volTitle, volSegs, padLeft + plotW - 4, {
      fontPx: sf.fontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: volTop + 1, barW: plotW - 2, barH: sf.headerH - 1,
    });
  };

  const drawMacdSubchart = (macdTop, macdH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(macdH);
    const sf = getSubSlotFontOpts(slot, hm);
    let maxMacd = 0.01;
    data.forEach(d => {
      const sd = d.subData?.[sIdx] || {};
      maxMacd = Math.max(maxMacd, Math.abs(sd.dif || 0), Math.abs(sd.dea || 0), Math.abs(sd.osc || 0));
    });
    maxMacd *= 1.18;
    const innerTop = macdTop + sf.headerH + 3;
    const innerH = Math.max(14, macdH - sf.headerH - 6);
    const macdMidY = innerTop + innerH / 2;
    const getMacdY = (v) => macdMidY - (v / maxMacd) * (innerH / 2);

    ctx.strokeStyle = '#2a3246';
    ctx.beginPath();
    ctx.moveTo(padLeft, macdMidY);
    ctx.lineTo(padLeft + plotW, macdMidY);
    ctx.stroke();

    drawRightAxisText(ctx, padLeft + plotW + 6, innerTop + 7, maxMacd.toFixed(1));
    drawRightAxisText(ctx, padLeft + plotW + 6, macdTop + macdH - 2, (-maxMacd).toFixed(1));
    const actMacdVal = activeItem?.subData?.[sIdx]?.dif;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'macd',
      top: macdTop, bottom: macdTop + macdH, innerTop, innerH,
      minVal: -maxMacd, maxVal: maxMacd,
      fmt: (v) => v.toFixed(2),
      activeVal: actMacdVal,
      activeY: Number.isFinite(actMacdVal) ? getMacdY(actMacdVal) : null,
    });

    const macdPosCol = slot.macdPosColor || '#ef4444';
    const macdNegCol = slot.macdNegColor || '#10b981';
    ctx.save();
    ctx.globalAlpha = 0.78;
    data.forEach((d, i) => {
      const osc = d.subData?.[sIdx]?.osc || 0;
      const x = getX(i);
      const y = getMacdY(osc);
      ctx.fillStyle = osc >= 0 ? macdPosCol : macdNegCol;
      const h = Math.abs(y - macdMidY);
      ctx.fillRect(x - barW / 2, Math.min(y, macdMidY), barW, Math.max(1, h));
    });
    ctx.restore();

    drawStyledSubLine(getMacdY, d => d.subData?.[sIdx]?.dif ?? null, slot.difColor, slot.difWidth ?? 1.3, slot.difStyle || 'solid');
    drawStyledSubLine(getMacdY, d => d.subData?.[sIdx]?.dea ?? null, slot.deaColor, slot.deaWidth ?? 1.3, slot.deaStyle || 'solid');

    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const oscVal = actSd.osc ?? 0;
    const tfTag = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, macdTop + sf.baselineOffset, `${tfTag}MACD(${slot.macdFast},${slot.macdSlow},${slot.macdSignal})`, [
      { text: `DIF:${actSd.dif != null ? actSd.dif.toFixed(2) : '-'}`, color: slot.difColor, arrow: diffArrow(actSd.dif, prevSd.dif) },
      { text: `DEA:${actSd.dea != null ? actSd.dea.toFixed(2) : '-'}`, color: slot.deaColor, arrow: diffArrow(actSd.dea, prevSd.dea) },
      { text: `OSC:${actSd.osc != null ? (oscVal >= 0 ? '+' : '') + oscVal.toFixed(2) : '-'}`, color: oscVal >= 0 ? macdPosCol : macdNegCol, arrow: diffArrow(actSd.osc, prevSd.osc) },
    ], padLeft + plotW - 4, {
      fontPx: sf.fontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: macdTop + 1, barW: plotW - 2, barH: sf.headerH - 1,
    });
  };

  const drawRsiSubchart = (rsiTop, rsiH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(rsiH);
    const sf = getSubSlotFontOpts(slot, hm);
    const innerTop = rsiTop + sf.headerH + 2;
    const innerH = Math.max(14, rsiH - sf.headerH - 4);
    const getRsiY = (v) => innerTop + innerH - (v / 100) * innerH;
    const y70 = getRsiY(70);
    const y30 = getRsiY(30);

    ctx.fillStyle = 'rgba(239, 68, 68, 0.05)';
    ctx.fillRect(padLeft, innerTop, plotW, Math.max(0, y70 - innerTop));
    ctx.fillStyle = 'rgba(16, 185, 129, 0.05)';
    ctx.fillRect(padLeft, y30, plotW, Math.max(0, innerTop + innerH - y30));

    ctx.save();
    const obosW = Math.max(0.5, Math.min(5, Number(slot.rsiObosWidth) || 1.0));
    const obosSty = slot.rsiObosStyle || 'dashed';
    if (obosSty === 'dashed') ctx.setLineDash([4, 3]);
    else if (obosSty === 'dotted') ctx.setLineDash([1.5, 2.5]);
    else ctx.setLineDash([]);
    ctx.lineWidth = obosW;
    ctx.strokeStyle = slot.rsiObosColor || '#64748b';
    ctx.globalAlpha = 0.65;
    ctx.beginPath(); ctx.moveTo(padLeft, y70); ctx.lineTo(padLeft + plotW, y70); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(padLeft, y30); ctx.lineTo(padLeft + plotW, y30); ctx.stroke();
    ctx.restore();

    drawRightAxisText(ctx, padLeft + plotW + 6, y70 + 3, '70');
    drawRightAxisText(ctx, padLeft + plotW + 6, y30 + 3, '30');
    const actRsiVal = slot.rsi1Enabled ? activeItem?.subData?.[sIdx]?.rsi1 : activeItem?.subData?.[sIdx]?.rsi2;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'rsi',
      top: rsiTop, bottom: rsiTop + rsiH, innerTop, innerH,
      minVal: 0, maxVal: 100,
      fmt: (v) => Math.max(0, Math.min(100, v)).toFixed(1),
      activeVal: actRsiVal,
      activeY: Number.isFinite(actRsiVal) ? getRsiY(actRsiVal) : null,
    });

    if (slot.rsi1Enabled) drawStyledSubLine(getRsiY, d => d.subData?.[sIdx]?.rsi1 ?? null, slot.rsi1Color, slot.rsi1Width ?? 1.3, slot.rsi1Style || 'solid');
    if (slot.rsi2Enabled) drawStyledSubLine(getRsiY, d => d.subData?.[sIdx]?.rsi2 ?? null, slot.rsi2Color, slot.rsi2Width ?? 1.2, slot.rsi2Style || 'solid');

    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const rsiParts = [];
    const rsiSegs = [];
    if (slot.rsi1Enabled) {
      rsiParts.push(`RSI${slot.rsi1Period}`);
      rsiSegs.push({ text: `RSI${slot.rsi1Period}:${actSd.rsi1 != null ? actSd.rsi1.toFixed(1) : '-'}`, color: slot.rsi1Color, arrow: diffArrow(actSd.rsi1, prevSd.rsi1) });
    }
    if (slot.rsi2Enabled) {
      rsiParts.push(`RSI${slot.rsi2Period}`);
      rsiSegs.push({ text: `RSI${slot.rsi2Period}:${actSd.rsi2 != null ? actSd.rsi2.toFixed(1) : '-'}`, color: slot.rsi2Color, arrow: diffArrow(actSd.rsi2, prevSd.rsi2) });
    }
    const tfTag = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, rsiTop + sf.baselineOffset, `${tfTag}RSI(${rsiParts.join(', ') || '關閉'})`, rsiSegs, padLeft + plotW - 4, {
      fontPx: sf.fontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: rsiTop + 1, barW: plotW - 2, barH: sf.headerH - 1,
    });
  };

  const drawTowerSubchart = (tTop, tH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(tH);
    const sf = getSubSlotFontOpts(slot, hm);
    const topMarkPad = Math.min(9, Math.max(4, Math.floor((tH - sf.headerH) * 0.12)));
    const footerH = Math.min(15, Math.max(10, Math.floor((tH - sf.headerH) * 0.18)));
    const innerTop = tTop + sf.headerH + topMarkPad;
    const innerH = Math.max(14, tH - sf.headerH - topMarkPad - footerH);

    let minVal = Infinity, maxVal = -Infinity;
    data.forEach(d => {
      const sd = d.subData?.[sIdx];
      if (!sd) return;
      minVal = Math.min(minVal, sd.barBot);
      maxVal = Math.max(maxVal, sd.barTop);
      if (slot.towerShowMA && sd.tMA !== null) {
        minVal = Math.min(minVal, sd.tMA);
        maxVal = Math.max(maxVal, sd.tMA);
      }
      if (slot.towerShowTrendMA && sd.tTrendMA !== null) {
        minVal = Math.min(minVal, sd.tTrendMA);
        maxVal = Math.max(maxVal, sd.tTrendMA);
      }
    });
    if (!isFinite(minVal) || !isFinite(maxVal)) return;
    const padV = (maxVal - minVal) * 0.08 || 0.5;
    minVal -= padV;
    maxVal += padV;
    const getTY = (v) => innerTop + innerH - ((v - minVal) / (maxVal - minVal)) * innerH;

    drawRightAxisText(ctx, padLeft + plotW + 6, innerTop + 6, fmtNum(maxVal, 1));
    drawRightAxisText(ctx, padLeft + plotW + 6, innerTop + innerH, fmtNum(minVal, 1));
    const actTowerSd = activeItem?.subData?.[sIdx];
    const actTowerVal = actTowerSd ? (actTowerSd.trend === 1 ? actTowerSd.barTop : actTowerSd.barBot) : null;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'tower',
      top: tTop, bottom: tTop + tH, innerTop, innerH,
      minVal, maxVal,
      fmt: (v) => fmtNum(v, mainDecForAxis),
      activeVal: actTowerVal,
      activeY: Number.isFinite(actTowerVal) ? getTY(actTowerVal) : null,
    });

    // 繪製寶塔磚塊（紅/綠無影線，可自訂顏色）
    data.forEach((d, i) => {
      const sd = d.subData?.[sIdx];
      if (!sd) return;
      const x = getX(i);
      const yTop = getTY(sd.barTop);
      const yBot = getTY(sd.barBot);
      const bh = Math.max(1.5, yBot - yTop);
      ctx.fillStyle = sd.trend === 1 ? (slot.towerUpColor || '#ef4444') : (slot.towerDownColor || '#10b981');
      ctx.fillRect(x - barW / 2, yTop, barW, bh);
    });

    // 寶塔線均線 & 趨勢均線
    if (slot.towerShowMA) {
      drawStyledSubLine(getTY, d => d.subData?.[sIdx]?.tMA ?? null, slot.towerMAColor || '#f59e0b', slot.towerMAWidth ?? 1.2, slot.towerMAStyle || 'solid');
    }
    if (slot.towerShowTrendMA) {
      drawStyledSubLine(getTY, d => d.subData?.[sIdx]?.tTrendMA ?? null, slot.towerTrendMAColor || '#e879f9', slot.towerTrendMAWidth ?? 1.2, slot.towerTrendMAStyle || 'solid');
    }

    // 狀態標記與轉折／最佳買賣點（自動避讓頂部標題列與底部狀態點）
    const floorY = tTop + tH - 4;
    const minMarkY = tTop + sf.headerH + 2;
    const maxMarkY = Math.max(minMarkY + 4, floorY - 4);
    const stateColorMap = {
      1: '#ef4444', // 買盤
      2: '#10b981', // 賣盤
      5: '#fb923c', // 高檔鈍化
      6: '#38bdf8', // 止穩抗跌
      7: '#facc15', // 多空轉折
      8: '#2dd4bf', // 築底復甦
      9: '#64748b', // 空方盤跌
    };

    data.forEach((d, i) => {
      const sd = d.subData?.[sIdx];
      if (!sd) return;
      const x = getX(i);
      const yTop = getTY(sd.barTop);
      const yBot = getTY(sd.barBot);

      // 底層狀態點 (Plot4,5 & Plot10~14)
      if ((slot.towerShowSignal && (sd.stateCode === 1 || sd.stateCode === 2)) ||
          (slot.towerShowOtherStates && sd.stateCode >= 5 && sd.stateCode <= 9)) {
        ctx.fillStyle = stateColorMap[sd.stateCode] || '#94a3b8';
        ctx.beginPath();
        ctx.arc(x, floorY, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 翻紅 / 翻綠轉折 (Plot6, Plot7)
      if (sd.flipRed) {
        const triTipY = Math.min(maxMarkY - 5, yBot + 2);
        ctx.fillStyle = '#ff4d6d';
        ctx.beginPath();
        ctx.moveTo(x, triTipY);
        ctx.lineTo(x - 3, triTipY + 5);
        ctx.lineTo(x + 3, triTipY + 5);
        ctx.closePath();
        ctx.fill();
      } else if (sd.flipGreen) {
        const triBaseY = Math.max(minMarkY, yTop - 7);
        ctx.fillStyle = '#00e676';
        ctx.beginPath();
        ctx.moveTo(x, triBaseY + 5);
        ctx.lineTo(x - 3, triBaseY);
        ctx.lineTo(x + 3, triBaseY);
        ctx.closePath();
        ctx.fill();
      }

      // 回檔 / 反彈 (Plot8, Plot9)
      if (slot.towerShowPullback && sd.stateCode === 3) {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(x, Math.max(minMarkY + 2, yTop - 3), 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (slot.towerShowRebound && sd.stateCode === 4) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(x, Math.min(maxMarkY, yBot + 3), 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 最佳買點 / 停利 / 清倉 (Plot15 ~ Plot17)
      if (slot.towerShowBestMarks) {
        if (sd.isBestBuy) {
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          const by = Math.min(maxMarkY, yBot + 5);
          ctx.moveTo(x, by - 2.5);
          ctx.lineTo(x + 2.5, by);
          ctx.lineTo(x, by + 2.5);
          ctx.lineTo(x - 2.5, by);
          ctx.closePath();
          ctx.fill();
        }
      }
    });

    // 副圖標題後直接顯示數值與狀態（含紅▲/綠▼增減箭頭）
    const actSd = activeItem?.subData?.[sIdx];
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const stateNames = {
      1: ['買盤', '#f87171'], 2: ['賣盤', '#34d399'],
      3: ['回檔', '#fbbf24'], 4: ['反彈', '#38bdf8'],
      5: ['高檔鈍化', '#fb923c'], 6: ['止穩抗跌', '#38bdf8'],
      7: ['多空轉折', '#facc15'], 8: ['築底復甦', '#2dd4bf'],
      9: ['空方盤跌', '#94a3b8'],
    };
    const towerSegs = [];
    if (actSd) {
      towerSegs.push({ text: actSd.trend === 1 ? '多頭紅' : '空頭綠', color: actSd.trend === 1 ? (slot.towerUpColor || '#f87171') : (slot.towerDownColor || '#34d399') });
      towerSegs.push({ text: `頂:${fmtNum(actSd.barTop, 1)}`, color: '#cbd5e1', arrow: diffArrow(actSd.barTop, prevSd.barTop) });
      towerSegs.push({ text: `底:${fmtNum(actSd.barBot, 1)}`, color: '#cbd5e1', arrow: diffArrow(actSd.barBot, prevSd.barBot) });
      if (slot.towerShowMA) towerSegs.push({ text: `MA${slot.towerMALen}:${actSd.tMA != null ? actSd.tMA.toFixed(1) : '-'}`, color: slot.towerMAColor || '#f59e0b', arrow: diffArrow(actSd.tMA, prevSd.tMA) });
      if (slot.towerShowTrendMA) towerSegs.push({ text: `MA${slot.towerTrendMALen}:${actSd.tTrendMA != null ? actSd.tTrendMA.toFixed(1) : '-'}`, color: slot.towerTrendMAColor || '#e879f9', arrow: diffArrow(actSd.tTrendMA, prevSd.tTrendMA) });
      const stInfo = stateNames[actSd.stateCode];
      if (stInfo) towerSegs.push({ text: `狀態:${stInfo[0]}`, color: stInfo[1] });
      if (actSd.flipRed) towerSegs.push({ text: '▲翻紅', color: '#ff4d6d' });
      if (actSd.flipGreen) towerSegs.push({ text: '▼翻綠', color: '#00e676' });
      if (slot.towerShowBestMarks && actSd.isBestBuy) towerSegs.push({ text: '★最佳買點', color: '#facc15' });
      if (slot.towerShowBestMarks && actSd.isBestTakeProfitFirst) towerSegs.push({ text: '★最佳停利', color: '#c084fc' });
      if (slot.towerShowBestMarks && actSd.isBestClearSellFirst) towerSegs.push({ text: '★最佳清倉', color: '#22c55e' });
    }
    const tfTagTower = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, tTop + sf.baselineOffset, `${tfTagTower}寶塔線(${slot.towerLen})`, towerSegs, padLeft + plotW - 4, {
      fontPx: sf.fontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: tTop + 1, barW: plotW - 2, barH: sf.headerH - 1,
    });
  };

  const drawBbpRsiSubchart = (subTop, subH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(subH);
    const sf = getSubSlotFontOpts(slot, hm);
    const showMarks = slot.bbpShowMarks !== false;
    const availAfterHeader = Math.max(18, subH - sf.headerH);
    const sq = showMarks
      ? Math.max(4, Math.min(8, stepX * 0.62, Math.floor(availAfterHeader * 0.14)))
      : 0;
    const topMarkY = subTop + sf.headerH + 2;
    const botMarkY = subTop + subH - sq - 2;
    const innerTop = showMarks ? (topMarkY + sq + 3) : (subTop + sf.headerH + 3);
    const innerBot = showMarks ? (botMarkY - 2) : (subTop + subH - 3);
    const innerH = Math.max(16, innerBot - innerTop);
    const minY = 0, maxY = 100;
    const getBY = (v) => innerTop + innerH - ((v - minY) / (maxY - minY)) * innerH;
    const midVal = Number(slot.bbpRsiNeutral) || 50;
    const yMid = getBY(midVal);

    // 1. 底部狀態柱狀區 (Plot14 暗紅長柱 > Plot12 紫紅柱 > Plot11 青柱)
    if (showMarks) {
      const bw = Math.max(1.5, Math.min(9, stepX * 0.62));
      const yBot = getBY(0);
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        const x = getX(i) - bw / 2;
        const drawVBar = (val, col, alpha = 0.85) => {
          const yTop = getBY(val);
          ctx.save();
          ctx.fillStyle = col;
          ctx.globalAlpha = alpha;
          ctx.fillRect(x, yTop, bw, Math.max(1, yBot - yTop));
          ctx.restore();
        };
        if (sd.plot14) drawVBar(30, slot.bbpTrendColor || '#991b1b', 0.82);
        else if (sd.plot12) drawVBar(20, slot.bbpCommonBuyColor || '#c026d3', 0.85);
        else if (sd.plot11) drawVBar(10, slot.bbpSyncColor || '#06b6d4', 0.72);
      });
    }

    // 2. 50 中軸線 (Plot3)
    ctx.save();
    ctx.strokeStyle = slot.bbpMidColor || '#64748b';
    const bbpMidW = Math.max(0.5, Math.min(5, Number(slot.bbpMidWidth) || 1.0));
    ctx.lineWidth = bbpMidW;
    const bbpMidSty = slot.bbpMidStyle || 'solid';
    if (bbpMidSty === 'dashed') ctx.setLineDash([Math.max(4, bbpMidW * 3.5), Math.max(3, bbpMidW * 2.2)]);
    else if (bbpMidSty === 'dotted') ctx.setLineDash([Math.max(1.5, bbpMidW * 1.1), Math.max(2.5, bbpMidW * 2)]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(padLeft, yMid); ctx.lineTo(padLeft + plotW, yMid);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(String(midVal), padLeft + plotW + 6, yMid + 3);
    const actBbpVal = activeItem?.subData?.[sIdx]?.rsi1;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'bbp_rsi',
      top: subTop, bottom: subTop + subH, innerTop, innerH,
      minVal: minY, maxVal: maxY,
      fmt: (v) => Math.max(0, Math.min(100, v)).toFixed(1),
      activeVal: actBbpVal,
      activeY: Number.isFinite(actBbpVal) ? getBY(actBbpVal) : null,
    });

    // 3. Plot31~34: 多空牛熊市力量柱 (以 50 中軸線為基準上下延伸，完全比照 XQ 圖示)
    if (slot.bbpShowPower !== false) {
      let maxPow = 0;
      data.forEach(d => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        maxPow = Math.max(maxPow, Math.abs(sd.bullPower || 0), Math.abs(sd.bearPower || 0));
      });
      maxPow = maxPow || 1;
      const pScale = 30 / maxPow;
      const pw = Math.max(1.4, Math.min(8, stepX * 0.58));
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        const x = getX(i) - pw / 2;
        const drawMidBar = (val, col) => {
          const yVal = getBY(midVal + val * pScale);
          ctx.fillStyle = col;
          ctx.fillRect(x, Math.min(yMid, yVal), pw, Math.max(1.2, Math.abs(yVal - yMid)));
        };
        // 先畫較長的外層柱，再疊畫較短的內層柱，呈現雙色疊加效果
        if (sd.bullPower > 0) drawMidBar(sd.bullPower, slot.bbpBullPosColor || '#dc2626');
        if (sd.bearPower > 0) drawMidBar(sd.bearPower, slot.bbpBearPosColor || '#16a34a');
        if (sd.bearPower < 0) drawMidBar(sd.bearPower, slot.bbpBearNegColor || '#365314');
        if (sd.bullPower < 0) drawMidBar(sd.bullPower, slot.bbpBullNegColor || '#865a7e');
      });
    }

    // 4. Plot1 (RSI-1), Plot2 (自動縮放BBP), Plot4 (RSI-長 選用)
    if (slot.bbpShowRsi2) {
      drawStyledSubLine(getBY, d => d.subData?.[sIdx]?.rsi2, slot.bbpRsi2Color || '#f59e0b', slot.bbpRsi2Width ?? 1.1, slot.bbpRsi2Style || 'solid');
    }
    drawStyledSubLine(getBY, d => d.subData?.[sIdx]?.bbpAsRsi, slot.bbpAsRsiColor || '#22d3ee', slot.bbpAsRsiWidth ?? 1.5, slot.bbpAsRsiStyle || 'dashed');
    drawStyledSubLine(getBY, d => d.subData?.[sIdx]?.rsi1, slot.bbpRsi1Color || '#facc15', slot.bbpRsi1Width ?? 1.5, slot.bbpRsi1Style || 'solid');

    // 5. 頂部互斥方塊標註 (Plot41/42，自動置於標題列正下方獨立軌道) 與底部進出場小方塊 (Plot20/21)
    if (showMarks && sq >= 3) {
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        const x = getX(i) - sq / 2;
        if (sd.cond1) {
          ctx.fillStyle = slot.bbpCond1Color || '#ef4444';
          ctx.fillRect(x, topMarkY, sq, sq);
        } else if (sd.cond2) {
          ctx.fillStyle = slot.bbpCond2Color || '#22c55e';
          ctx.fillRect(x, topMarkY, sq, sq);
        }
        if (sd.plot20) {
          ctx.fillStyle = slot.bbpEntryColor || '#ef4444';
          ctx.fillRect(x, botMarkY, sq, sq);
        } else if (sd.plot21) {
          ctx.fillStyle = slot.bbpExitColor || '#22c55e';
          ctx.fillRect(x, botMarkY, sq, sq);
        }
      });
    }

    // 副圖標題與即時數值列（獨立標題帶，與下方紅綠方塊完全分離不重疊）
    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const segs = [
      { text: `RSI-1:${actSd.rsi1 != null ? actSd.rsi1.toFixed(2) : '-'}`, color: slot.bbpRsi1Color, arrow: diffArrow(actSd.rsi1, prevSd.rsi1) },
      { text: `縮放BBP:${actSd.bbpAsRsi != null ? actSd.bbpAsRsi.toFixed(2) : '-'}`, color: slot.bbpAsRsiColor, arrow: diffArrow(actSd.bbpAsRsi, prevSd.bbpAsRsi) },
      { text: `多牛:${actSd.bullPower != null ? actSd.bullPower.toFixed(2) : '-'}`, color: slot.bbpBullPosColor },
    ];
    if (actSd.plot12) segs.push({ text: '共同買點:20', color: slot.bbpCommonBuyColor });
    if (actSd.plot14) segs.push({ text: '多頭趨勢:30', color: slot.bbpTrendColor });
    if (actSd.plot20) segs.push({ text: '多進', color: slot.bbpEntryColor });
    if (actSd.plot21) segs.push({ text: '空進', color: slot.bbpExitColor });
    const tfTag = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, subTop + sf.baselineOffset, `${tfTag}2026-牛熊力道指標(${slot.bbpLen1},${slot.bbpLen2})`, segs, padLeft + plotW - 4, {
      fontPx: sf.fontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: subTop + 1, barW: plotW - 2, barH: sf.headerH - 1,
    });
  };

  const drawRsMacdSubchart = (subTop, subH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(subH);
    const sf = getSubSlotFontOpts(slot, hm);
    const innerTop = subTop + sf.headerH + 4;
    const innerH = Math.max(18, subH - sf.headerH - 8);
    const getRY = (v) => innerTop + innerH - (v / 100) * innerH;
    const yZero = getRY(50);

    let maxAbsMacd = 1e-6;
    data.forEach(d => {
      const sd = d.subData?.[sIdx];
      if (!sd) return;
      if (slot.rsShowDif !== false && sd.dif != null) maxAbsMacd = Math.max(maxAbsMacd, Math.abs(sd.dif));
      if (slot.rsShowMacd !== false && sd.macd != null) maxAbsMacd = Math.max(maxAbsMacd, Math.abs(sd.macd));
      if (slot.rsShowOsc !== false && sd.osc != null) maxAbsMacd = Math.max(maxAbsMacd, Math.abs(sd.osc));
    });
    maxAbsMacd *= 1.12;
    const getMY = (v) => innerTop + innerH / 2 - (v / maxAbsMacd) * (innerH / 2);

    const getRsDash = (style, w = 1.4) => {
      if (style === 'dashed') return [Math.max(4, w * 3.5), Math.max(3, w * 2.2)];
      if (style === 'dotted') return [Math.max(1.5, w * 1.1), Math.max(2.5, w * 2)];
      return [];
    };
    const drawStyledRsLine = (getYFn, getter, color, width, style) => {
      ctx.save();
      const w = Math.max(0.5, Number(width) || 1.35);
      ctx.setLineDash(getRsDash(style, w));
      drawSmoothLineFn(ctx, data, getX, getYFn, getter, color, w);
      ctx.restore();
    };

    // 第 2 軸：RSI 50 中軸 (Plot9)
    if (slot.rsShowRsiMid !== false) {
      ctx.save();
      const midW = Math.max(0.5, Number(slot.rsRsiMidWidth) || 1.0);
      ctx.strokeStyle = slot.rsRsiMidColor || '#64748b';
      ctx.setLineDash(getRsDash(slot.rsRsiMidStyle || 'dashed', midW));
      ctx.lineWidth = midW;
      ctx.beginPath();
      ctx.moveTo(padLeft, yZero);
      ctx.lineTo(padLeft + plotW, yZero);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('50', padLeft + plotW + 6, yZero + 3);
    }
    const actRsVal = activeItem?.subData?.[sIdx]?.rsiShort;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'rs_macd',
      top: subTop, bottom: subTop + subH, innerTop, innerH,
      minVal: 0, maxVal: 100,
      fmt: (v) => Math.max(0, Math.min(100, v)).toFixed(1),
      activeVal: actRsVal,
      activeY: Number.isFinite(actRsVal) ? getRY(actRsVal) : null,
    });

    // 第 1 軸：OSC 四色柱狀圖 (Plot3~6)
    if (slot.rsShowOsc !== false) {
      const bw = Math.max(1.5, Math.min(9, stepX * 0.62));
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd || sd.osc == null) return;
        const col = sd.oscType === 3 ? (slot.rsOscPosUpColor || '#ef4444')
          : (sd.oscType === 4 ? (slot.rsOscPosDnColor || '#fca5a5')
          : (sd.oscType === 5 ? (slot.rsOscNegUpColor || '#86efac')
          : (slot.rsOscNegDnColor || '#10b981')));
        const yVal = getMY(sd.osc);
        ctx.fillStyle = col;
        ctx.fillRect(getX(i) - bw / 2, Math.min(yZero, yVal), bw, Math.max(1, Math.abs(yVal - yZero)));
      });
    }

    // 第 1 軸：DIF (Plot1) & MACD (Plot2)
    if (slot.rsShowMacd !== false) {
      drawStyledRsLine(getMY, d => d.subData?.[sIdx]?.macd, slot.rsMacdColor || '#e879f9', slot.rsMacdWidth ?? 1.35, slot.rsMacdStyle || 'solid');
    }
    if (slot.rsShowDif !== false) {
      drawStyledRsLine(getMY, d => d.subData?.[sIdx]?.dif, slot.rsDifColor || '#38bdf8', slot.rsDifWidth ?? 1.45, slot.rsDifStyle || 'solid');
    }

    // 第 2 軸：RSI 短 / 長 / 長天期均線 (Plot7, Plot8, RSI Long MA)
    if (slot.rsShowRsiLongMa !== false) {
      drawStyledRsLine(getRY, d => d.subData?.[sIdx]?.rsiLongMa, slot.rsRsiLongMaColor || '#a78bfa', slot.rsRsiLongMaWidth ?? 1.35, slot.rsRsiLongMaStyle || 'solid');
    }
    if (slot.rsShowRsiLong !== false) {
      drawStyledRsLine(getRY, d => d.subData?.[sIdx]?.rsiLong, slot.rsRsiLongColor || '#fb923c', slot.rsRsiLongWidth ?? 1.35, slot.rsRsiLongStyle || 'solid');
    }
    if (slot.rsShowRsiShort !== false) {
      drawStyledRsLine(getRY, d => d.subData?.[sIdx]?.rsiShort, slot.rsRsiShortColor || '#facc15', slot.rsRsiShortWidth ?? 1.45, slot.rsRsiShortStyle || 'solid');
    }

    // 置底五階段多頭訊號標示：反彈(白▲) / 發動點(藍■) / 起漲(黃■) / 回檔起漲(粉■) / 強多頭(紅■)
    if (slot.rsShowRebound !== false || slot.rsShowLaunch !== false || slot.rsShowRally !== false || slot.rsShowPullbackRally !== false || slot.rsShowStrongBull !== false) {
      const botEdgeY = innerTop + innerH - 1;
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        const x = getX(i);
        let mark = null;
        if (slot.rsShowStrongBull !== false && sd.isStrongBull) {
          mark = { shape: 'square', color: slot.rsStrongBullColor || '#ef4444', size: Math.max(4, Math.min(20, Number(slot.rsStrongBullSize) || 7)) };
        } else if (slot.rsShowPullbackRally !== false && sd.isPullbackRally) {
          mark = { shape: 'square', color: slot.rsPullbackRallyColor || '#f472b6', size: Math.max(4, Math.min(20, Number(slot.rsPullbackRallySize) || 7)) };
        } else if (slot.rsShowRally !== false && sd.isRally) {
          mark = { shape: 'square', color: slot.rsRallyColor || '#facc15', size: Math.max(4, Math.min(20, Number(slot.rsRallySize) || 7)) };
        } else if (slot.rsShowLaunch !== false && sd.isLaunch) {
          mark = { shape: 'square', color: slot.rsLaunchColor || '#3b82f6', size: Math.max(4, Math.min(20, Number(slot.rsLaunchSize) || 7)) };
        } else if (slot.rsShowRebound !== false && sd.isRebound) {
          mark = { shape: 'triangle', color: slot.rsReboundColor || '#ffffff', size: Math.max(4, Math.min(20, Number(slot.rsReboundSize) || 7)) };
        }
        if (!mark) return;
        const sz = Math.min(mark.size, Math.max(4, innerH * 0.45));
        ctx.fillStyle = mark.color;
        if (mark.shape === 'square') {
          ctx.fillRect(x - sz / 2, botEdgeY - sz, sz, sz);
        } else {
          ctx.beginPath();
          ctx.moveTo(x, botEdgeY - sz);
          ctx.lineTo(x - sz * 0.58, botEdgeY);
          ctx.lineTo(x + sz * 0.58, botEdgeY);
          ctx.closePath();
          ctx.fill();
        }
      });
    }

    // 多空 1 ~ 74 標註圖示 (Plot10 ~ Plot83，繪於零軸處，自動避讓頂部標題帶)
    if (slot.rsShowSignals !== false) {
      const enMap = slot.rsCondEnabled || {};
      const showNum = stepX >= 7;
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd || !Array.isArray(sd.conds) || !sd.conds.length) return;
        const activeConds = sd.conds.filter(num => enMap[num] !== false);
        if (!activeConds.length) return;
        const x = getX(i);
        const r = Math.max(2.2, Math.min(4.2, stepX * 0.34));
        const minDotY = innerTop + r + (showNum ? 9 : 1);
        const maxDotY = Math.max(minDotY, innerTop + innerH - r);
        activeConds.forEach((num, kIdx) => {
          const offsetY = activeConds.length > 1 ? ((kIdx - (activeConds.length - 1) / 2) * (r * 2.2)) : 0;
          const py = Math.max(minDotY, Math.min(maxDotY, yZero + offsetY));
          const col = getRsCondColor(slot, num);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(x, py, r, 0, Math.PI * 2);
          ctx.fill();
          if (showNum) {
            ctx.fillStyle = col;
            ctx.font = 'bold 8px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(String(num), x, py - r - 2);
          }
        });
      });
    }

    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const segs = [];
    if (slot.rsShowDif !== false) segs.push({ text: `DIF(${slot.rsFastLen},${slot.rsSlowLen}):${actSd.dif != null ? actSd.dif.toFixed(2) : '-'}`, color: slot.rsDifColor || '#38bdf8', arrow: diffArrow(actSd.dif, prevSd.dif) });
    if (slot.rsShowMacd !== false) segs.push({ text: `MACD(${slot.rsMacdLen}):${actSd.macd != null ? actSd.macd.toFixed(2) : '-'}`, color: slot.rsMacdColor || '#e879f9', arrow: diffArrow(actSd.macd, prevSd.macd) });
    if (slot.rsShowOsc !== false) segs.push({ text: `OSC:${actSd.osc != null ? actSd.osc.toFixed(2) : '-'}`, color: actSd.osc >= 0 ? (slot.rsOscPosUpColor || '#ef4444') : (slot.rsOscNegDnColor || '#10b981'), arrow: diffArrow(actSd.osc, prevSd.osc) });
    if (slot.rsShowRsiShort !== false) segs.push({ text: `RSI(${slot.rsRsiShortLen}):${actSd.rsiShort != null ? actSd.rsiShort.toFixed(2) : '-'}`, color: slot.rsRsiShortColor || '#facc15', arrow: diffArrow(actSd.rsiShort, prevSd.rsiShort) });
    if (slot.rsShowRsiLong !== false) segs.push({ text: `RSI(${slot.rsRsiLongLen}):${actSd.rsiLong != null ? actSd.rsiLong.toFixed(2) : '-'}`, color: slot.rsRsiLongColor || '#fb923c', arrow: diffArrow(actSd.rsiLong, prevSd.rsiLong) });
    if (slot.rsShowRsiLongMa !== false) segs.push({ text: `R長均(${slot.rsRsiLongMaLen ?? 10}):${actSd.rsiLongMa != null ? actSd.rsiLongMa.toFixed(2) : '-'}`, color: slot.rsRsiLongMaColor || '#a78bfa', arrow: diffArrow(actSd.rsiLongMa, prevSd.rsiLongMa) });
    if (slot.rsShowStrongBull !== false && actSd.isStrongBull) segs.push({ text: '■強多頭', color: slot.rsStrongBullColor || '#ef4444' });
    else if (slot.rsShowPullbackRally !== false && actSd.isPullbackRally) segs.push({ text: '■回檔起漲', color: slot.rsPullbackRallyColor || '#f472b6' });
    else if (slot.rsShowRally !== false && actSd.isRally) segs.push({ text: '■起漲', color: slot.rsRallyColor || '#facc15' });
    else if (slot.rsShowLaunch !== false && actSd.isLaunch) segs.push({ text: '■發動點', color: slot.rsLaunchColor || '#3b82f6' });
    else if (slot.rsShowRebound !== false && actSd.isRebound) segs.push({ text: '▲反彈', color: slot.rsReboundColor || '#ffffff' });
    if (slot.rsShowSignals !== false && Array.isArray(actSd.conds)) {
      const enMap = slot.rsCondEnabled || {};
      actSd.conds.filter(num => enMap[num] !== false).forEach(num => {
        segs.push({ text: `多空${num}`, color: getRsCondColor(slot, num) });
      });
    }
    const tfTag = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, subTop + sf.baselineOffset, `${tfTag}RS-MACD`, segs, padLeft + plotW - 4, {
      fontPx: sf.fontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: subTop + 1, barW: plotW - 2, barH: sf.headerH - 1,
    });
  };

  // --- 副圖渲染器 7: 充能爆發指標 (EXCEED CHARGE: TTM Squeeze Pro 三級擠壓 + 四色動能柱 + 動能均線 + 四組買賣訊號) ---
  const drawExceedChargeSubchart = (subTop, subH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(subH);
    const sf = getSubSlotFontOpts(slot, hm);
    const customFontPx = sf.fontPx;
    const effHeaderH = sf.headerH;
    const innerTop = subTop + effHeaderH + 4;
    const innerH = Math.max(12, subH - effHeaderH - 10);

    let maxAbs = 0.001;
    data.forEach(d => {
      const sd = d.subData?.[sIdx];
      if (!sd) return;
      if (sd.mom != null) maxAbs = Math.max(maxAbs, Math.abs(sd.mom));
      if (slot.ecShowMomMA !== false && sd.momMa != null) maxAbs = Math.max(maxAbs, Math.abs(sd.momMa));
    });
    maxAbs *= 1.15;
    const getY = (val) => innerTop + innerH / 2 - (val / maxAbs) * (innerH / 2);
    const yZero = getY(0);

    const applyDash = (sty) => {
      if (sty === 'dashed') ctx.setLineDash([5, 3]);
      else if (sty === 'dotted') ctx.setLineDash([2, 2.5]);
      else ctx.setLineDash([]);
    };

    const drawEcShape = (shape, x, y, sz, color) => {
      const r = Math.max(2, sz / 2);
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      if (shape === 'square') {
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      } else if (shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(x, y - r * 1.15);
        ctx.lineTo(x + r * 1.15, y);
        ctx.lineTo(x, y + r * 1.15);
        ctx.lineTo(x - r * 1.15, y);
        ctx.closePath();
        ctx.fill();
      } else if (shape === 'cross') {
        ctx.lineWidth = Math.max(1.5, sz * 0.25);
        ctx.beginPath();
        ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
        ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
        ctx.stroke();
      } else if (shape === 'triangle_up') {
        ctx.beginPath();
        ctx.moveTo(x, y - r * 1.2);
        ctx.lineTo(x - r * 1.1, y + r * 0.9);
        ctx.lineTo(x + r * 1.1, y + r * 0.9);
        ctx.closePath();
        ctx.fill();
      } else if (shape === 'triangle_dn') {
        ctx.beginPath();
        ctx.moveTo(x, y + r * 1.2);
        ctx.lineTo(x - r * 1.1, y - r * 0.9);
        ctx.lineTo(x + r * 1.1, y - r * 0.9);
        ctx.closePath();
        ctx.fill();
      } else if (shape === 'star') {
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const ang = -Math.PI / 2 + (k * Math.PI) / 5;
          const rad = (k % 2 === 0) ? r * 1.25 : r * 0.52;
          const px = x + Math.cos(ang) * rad;
          const py = y + Math.sin(ang) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    // 零軸線 (可自訂顏色/粗細/樣式)
    ctx.save();
    ctx.strokeStyle = slot.ecZeroColor || '#64748b';
    ctx.lineWidth = Math.max(0.5, Math.min(5, Number(slot.ecZeroWidth) || 1.0));
    applyDash(slot.ecZeroStyle || 'dashed');
    ctx.beginPath();
    ctx.moveTo(padLeft, yZero);
    ctx.lineTo(padLeft + plotW, yZero);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#64748b';
    ctx.font = `${Math.max(8, customFontPx - 1)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('0', padLeft + plotW + 6, yZero + 3);

    const actMomVal = activeItem?.subData?.[sIdx]?.mom;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'exceed_charge',
      top: subTop, bottom: subTop + subH, innerTop, innerH,
      minVal: -maxAbs, maxVal: maxAbs,
      fmt: (v) => v.toFixed(2),
      activeVal: actMomVal,
      activeY: Number.isFinite(actMomVal) ? getY(actMomVal) : null,
    });

    // 1. 四色動能柱 (Plot1~4)
    if (slot.ecShowMom !== false) {
      const bw = Math.max(1.5, Math.min(9, stepX * 0.62));
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd || sd.mom == null) return;
        const col = sd.momType === 1 ? (slot.ecStrongBullColor || '#ef4444')
          : (sd.momType === 2 ? (slot.ecWeakBullColor || '#fca5a5')
          : (sd.momType === 3 ? (slot.ecStrongBearColor || '#10b981')
          : (slot.ecWeakBearColor || '#86efac')));
        const yVal = getY(sd.mom);
        ctx.fillStyle = col;
        ctx.fillRect(getX(i) - bw / 2, Math.min(yZero, yVal), bw, Math.max(1, Math.abs(yVal - yZero)));
      });
    }

    // 2. 動能均線 (Plot5)
    if (slot.ecShowMomMA !== false) {
      ctx.save();
      ctx.strokeStyle = slot.ecMomMaColor || '#ffffff';
      ctx.lineWidth = Math.max(0.5, Math.min(5, Number(slot.ecMomMaWidth) || 1.4));
      applyDash(slot.ecMomMaStyle || 'dashed');
      ctx.beginPath();
      let started = false;
      data.forEach((d, i) => {
        const v = d.subData?.[sIdx]?.momMa;
        if (v == null || !Number.isFinite(v)) { started = false; return; }
        const x = getX(i), y = getY(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 3. 零軸三級擠壓燈號 (Plot6~8) 與 擠壓釋放 (Plot9)
    if (slot.ecShowSqueeze !== false) {
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        const x = getX(i);
        if (sd.sqzRelease) {
          drawEcShape(slot.ecSqzRelShape || 'diamond', x, yZero, Math.max(4, Math.min(20, Number(slot.ecSqzRelSize) || 8)), slot.ecSqzRelColor || '#38bdf8');
        } else if (sd.sqzLevel === 3) {
          drawEcShape(slot.ecSqzHighShape || 'dot', x, yZero, Math.max(4, Math.min(20, Number(slot.ecSqzHighSize) || 7)), slot.ecSqzHighColor || '#ef4444');
        } else if (sd.sqzLevel === 2) {
          drawEcShape(slot.ecSqzMidShape || 'dot', x, yZero, Math.max(4, Math.min(20, Number(slot.ecSqzMidSize) || 6)), slot.ecSqzMidColor || '#facc15');
        } else if (sd.sqzLevel === 1) {
          drawEcShape(slot.ecSqzLowShape || 'dot', x, yZero, Math.max(4, Math.min(20, Number(slot.ecSqzLowSize) || 5)), slot.ecSqzLowColor || '#22c55e');
        }
      });
    }

    // 4. 實戰四組買賣訊號標記 (Plot13~16)
    if (slot.ecShowSignals !== false) {
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd || sd.mom == null) return;
        const x = getX(i);
        const baseY = Math.max(innerTop + 6, Math.min(innerTop + innerH - 6, getY(sd.mom)));
        const hasHwBuy = slot.ecShowHwBuy !== false && sd.highWinBuy;
        const hasHwSell = slot.ecShowHwSell !== false && sd.highWinSell;
        const hasHrEntry = slot.ecShowHrEntry !== false && sd.highRetEntry;
        const hasHrExit = slot.ecShowHrExit !== false && sd.highRetExit;
        if (hasHrEntry) {
          const yOff = hasHwBuy ? 7 : 0;
          drawEcShape(slot.ecHrEntryShape || 'diamond', x, Math.min(innerTop + innerH - 4, baseY + yOff), Math.max(4, Math.min(20, Number(slot.ecHrEntrySize) || 7)), slot.ecHrEntryColor || '#f472b6');
        }
        if (hasHwBuy) {
          const yOff = hasHrEntry ? -7 : 0;
          drawEcShape(slot.ecHwBuyShape || 'triangle_up', x, Math.max(innerTop + 4, baseY + yOff), Math.max(4, Math.min(20, Number(slot.ecHwBuySize) || 8)), slot.ecHwBuyColor || '#facc15');
        }
        if (hasHrExit) {
          const yOff = hasHwSell ? 7 : 0;
          drawEcShape(slot.ecHrExitShape || 'circle', x, Math.min(innerTop + innerH - 4, baseY + yOff), Math.max(4, Math.min(20, Number(slot.ecHrExitSize) || 7)), slot.ecHrExitColor || '#a3e635');
        }
        if (hasHwSell) {
          const yOff = hasHrExit ? -7 : 0;
          drawEcShape(slot.ecHwSellShape || 'triangle_dn', x, Math.max(innerTop + 4, baseY + yOff), Math.max(4, Math.min(20, Number(slot.ecHwSellSize) || 8)), slot.ecHwSellColor || '#38bdf8');
        }
      });
    }

    // 5. 標題列與查價數值 (Plot10~12 + 觸發訊號)
    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const sqzTxtMap = { 0: '無壓縮(0)', 1: '微壓(1)', 2: '中壓(2)', 3: '極壓(3)' };
    const sqzColMap = {
      0: '#94a3b8',
      1: slot.ecSqzLowColor || '#22c55e',
      2: slot.ecSqzMidColor || '#facc15',
      3: slot.ecSqzHighColor || '#ef4444',
    };
    const momColor = actSd.momType === 1 ? (slot.ecStrongBullColor || '#ef4444')
      : (actSd.momType === 2 ? (slot.ecWeakBullColor || '#fca5a5')
      : (actSd.momType === 3 ? (slot.ecStrongBearColor || '#10b981')
      : (slot.ecWeakBearColor || '#86efac')));
    const segs = [
      { text: `動能:${actSd.mom != null ? actSd.mom.toFixed(2) : '-'}`, color: momColor, arrow: diffArrow(actSd.mom, prevSd.mom) },
      { text: `增減差:${actSd.momDiff != null ? (actSd.momDiff >= 0 ? '+' : '') + actSd.momDiff.toFixed(2) : '-'}`, color: (actSd.momDiff ?? 0) >= 0 ? '#f87171' : '#34d399' },
      { text: `動能均(${slot.ecMaLength ?? 20}):${actSd.momMa != null ? actSd.momMa.toFixed(2) : '-'}`, color: slot.ecMomMaColor || '#ffffff', arrow: diffArrow(actSd.momMa, prevSd.momMa) },
      { text: `壓縮:${sqzTxtMap[actSd.sqzLevel ?? 0] || '無'}`, color: sqzColMap[actSd.sqzLevel ?? 0] || '#94a3b8' },
    ];
    if (actSd.sqzRelease) segs.push({ text: '◆擠壓釋放', color: slot.ecSqzRelColor || '#38bdf8' });
    if (actSd.highWinBuy) segs.push({ text: '▲高勝率買點', color: slot.ecHwBuyColor || '#facc15' });
    if (actSd.highWinSell) segs.push({ text: '▼高勝率賣點', color: slot.ecHwSellColor || '#38bdf8' });
    if (actSd.highRetEntry) segs.push({ text: '◆高報酬進場', color: slot.ecHrEntryColor || '#f472b6' });
    if (actSd.highRetExit) segs.push({ text: '●高報酬出場', color: slot.ecHrExitColor || '#a3e635' });

    const tfTag = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, subTop + Math.round(effHeaderH * 0.72), `${tfTag}充能爆發(${slot.ecLength ?? 20})`, segs, padLeft + plotW - 4, {
      fontPx: customFontPx, fontFamily: sf.fontFamily, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: subTop + 1, barW: plotW - 2, barH: effHeaderH - 1,
    });
  };

  // 副圖：KD/超級趨勢過濾（K/D、超買80/超賣20、建議買/賣、趨勢多盤空色帶、6種狀態分類、與ST乖離）
  const drawKdStFilterSubchart = (subTop, subH, slot, sIdx) => {
    const hm = getSubHeaderMetrics(subH);
    const sf = getSubSlotFontOpts(slot, hm);
    const customFontPx = sf.fontPx;
    const customFontFam = sf.fontFamily;
    const effHeaderH = sf.headerH;
    const stripH = (slot.kdStShowTrendStrip !== false || slot.kdStShowStateDots !== false) ? 10 : 0;
    const innerTop = subTop + effHeaderH + 4;
    const innerH = Math.max(16, subH - effHeaderH - stripH - 8);
    const getY = (v) => innerTop + innerH - (Math.max(0, Math.min(100, v)) / 100) * innerH;

    const applyDash = (style) => {
      if (style === 'dashed') ctx.setLineDash([4, 3]);
      else if (style === 'dotted') ctx.setLineDash([1.5, 2.5]);
      else ctx.setLineDash([]);
    };

    const drawMarkerShape = (shape, cx, cy, sz, col) => {
      const r = Math.max(2.5, sz * 0.55);
      ctx.save();
      ctx.fillStyle = col;
      ctx.strokeStyle = 'rgba(11,14,20,0.85)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (shape === 'square') {
        ctx.rect(cx - r, cy - r, r * 2, r * 2);
      } else if (shape === 'diamond') {
        ctx.moveTo(cx, cy - r * 1.15);
        ctx.lineTo(cx + r * 1.1, cy);
        ctx.lineTo(cx, cy + r * 1.15);
        ctx.lineTo(cx - r * 1.1, cy);
        ctx.closePath();
      } else if (shape === 'triangle_up') {
        ctx.moveTo(cx, cy - r * 1.2);
        ctx.lineTo(cx + r * 1.1, cy + r * 0.95);
        ctx.lineTo(cx - r * 1.1, cy + r * 0.95);
        ctx.closePath();
      } else if (shape === 'triangle_dn') {
        ctx.moveTo(cx, cy + r * 1.2);
        ctx.lineTo(cx + r * 1.1, cy - r * 0.95);
        ctx.lineTo(cx - r * 1.1, cy - r * 0.95);
        ctx.closePath();
      } else if (shape === 'star') {
        for (let k = 0; k < 10; k++) {
          const ang = -Math.PI / 2 + (k * Math.PI) / 5;
          const rad = k % 2 === 0 ? r * 1.25 : r * 0.52;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    // 1. 超買80 / 中軸50 / 超賣20 參考線 (Plot3, Plot4)
    const y80 = getY(80);
    const y50 = getY(50);
    const y20 = getY(20);
    if (slot.kdStShowOBOS !== false) {
      ctx.save();
      ctx.strokeStyle = slot.kdStObosColor || '#64748b';
      ctx.lineWidth = Math.max(0.5, Math.min(4, Number(slot.kdStObosWidth) || 1.0));
      applyDash(slot.kdStObosStyle || 'dashed');
      [y80, y20].forEach(yy => {
        ctx.beginPath();
        ctx.moveTo(padLeft, yy);
        ctx.lineTo(padLeft + plotW, yy);
        ctx.stroke();
      });
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(padLeft, y50);
      ctx.lineTo(padLeft + plotW, y50);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#64748b';
    ctx.font = `${Math.max(8, customFontPx - 1)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('80', padLeft + plotW + 6, y80 + 3);
    ctx.fillText('50', padLeft + plotW + 6, y50 + 3);
    ctx.fillText('20', padLeft + plotW + 6, y20 + 3);

    const actKVal = activeItem?.subData?.[sIdx]?.k;
    paneScales.push({
      kind: 'sub', slotIdx: sIdx, type: 'kd_st_filter',
      top: subTop, bottom: subTop + subH, innerTop, innerH,
      minVal: 0, maxVal: 100,
      fmt: (v) => v.toFixed(1),
      activeVal: actKVal,
      activeY: Number.isFinite(actKVal) ? getY(actKVal) : null,
    });

    // 2. 底部趨勢色帶 (Plot7~9: 趨勢多/盤/空) 與 6狀態分類條 (Plot10~15)
    if (stripH > 0) {
      const bw = Math.max(1.5, Math.min(10, stepX * 0.72));
      const stripTop = innerTop + innerH + 3;
      const stateColMap = {
        1: slot.kdStState1Color || '#ef4444',
        2: slot.kdStState2Color || '#fb923c',
        3: slot.kdStState3Color || '#facc15',
        4: slot.kdStState4Color || '#94a3b8',
        5: slot.kdStState5Color || '#38bdf8',
        6: slot.kdStState6Color || '#10b981',
      };
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd) return;
        const x = getX(i);
        if (slot.kdStShowTrendStrip !== false) {
          ctx.fillStyle = sd.trendState === 1
            ? (slot.kdStTrendBullColor || '#ef4444')
            : (sd.trendState === -1 ? (slot.kdStTrendBearColor || '#10b981') : (slot.kdStTrendFlatColor || '#64748b'));
          ctx.fillRect(x - bw / 2, stripTop, bw, 4);
        }
        if (slot.kdStShowStateDots !== false && sd.stateTag >= 1 && sd.stateTag <= 6) {
          ctx.fillStyle = stateColMap[sd.stateTag] || '#94a3b8';
          ctx.fillRect(x - bw / 2, stripTop + 5, bw, 3.5);
        }
      });
    }

    // 2.5. K-D 動能柱狀圖（獨立對稱座標軸：正值紅色多頭動能、負值綠色空頭動能）
    if (slot.kdStShowKdDiff !== false) {
      let maxAbsDiff = 5;
      data.forEach((d) => {
        const sd = d.subData?.[sIdx];
        const v = sd ? (Number.isFinite(sd.kdDiff) ? sd.kdDiff : (Number.isFinite(sd.k) && Number.isFinite(sd.d) ? sd.k - sd.d : null)) : null;
        if (v !== null && Number.isFinite(v)) maxAbsDiff = Math.max(maxAbsDiff, Math.abs(v));
      });
      maxAbsDiff *= 1.15;
      const diffMidY = innerTop + innerH * 0.5;
      const getDiffY = (v) => diffMidY - (v / maxAbsDiff) * (innerH * 0.46);
      const barW = Math.max(1.5, Math.min(10, stepX * 0.62));
      const posCol = slot.kdStKdDiffPosColor || '#ef4444';
      const negCol = slot.kdStKdDiffNegColor || '#10b981';

      ctx.save();
      // 獨立座標軸左側微標示（+max / 0 / -max，與右側 80/50/20 主軸區隔不重疊）
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = `${Math.max(8, customFontPx - 2)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.fillText(`+${maxAbsDiff.toFixed(0)}`, padLeft + 3, innerTop + 8);
      ctx.fillText('0', padLeft + 3, diffMidY + 3);
      ctx.fillText(`-${maxAbsDiff.toFixed(0)}`, padLeft + 3, innerTop + innerH - 2);

      // 繪製柱狀圖（半透明鋪底，確保 K / D / KD平均折線置頂清晰）
      ctx.globalAlpha = 0.46;
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        const v = sd ? (Number.isFinite(sd.kdDiff) ? sd.kdDiff : (Number.isFinite(sd.k) && Number.isFinite(sd.d) ? sd.k - sd.d : null)) : null;
        if (v === null || !Number.isFinite(v)) return;
        const x = getX(i);
        const yVal = getDiffY(v);
        const topY = Math.min(diffMidY, yVal);
        const hBar = Math.max(1, Math.abs(yVal - diffMidY));
        ctx.fillStyle = v >= 0 ? posCol : negCol;
        ctx.fillRect(x - barW / 2, topY, barW, hBar);
      });
      ctx.restore();
    }

    // 3. K值 (Plot1)、D值 (Plot2) 與 KD平均 (K+D)/2 折線
    const drawKdLine = (getter, color, width, style) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.5, Math.min(5, Number(width) || 1.4));
      applyDash(style || 'solid');
      ctx.beginPath();
      let started = false;
      data.forEach((d, i) => {
        const v = getter(d.subData?.[sIdx]);
        if (v == null || !Number.isFinite(v)) { started = false; return; }
        const x = getX(i), y = getY(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };
    if (slot.kdStShowKdAvg !== false) {
      drawKdLine(
        sd => (sd ? (Number.isFinite(sd.kdAvg) ? sd.kdAvg : (Number.isFinite(sd.k) && Number.isFinite(sd.d) ? (sd.k + sd.d) * 0.5 : null)) : null),
        slot.kdStKdAvgColor || '#e879f9',
        slot.kdStKdAvgWidth ?? 1.3,
        slot.kdStKdAvgStyle || 'dashed'
      );
    }
    if (slot.kdStShowKD !== false) {
      drawKdLine(sd => sd?.k, slot.kdStKColor || '#facc15', slot.kdStKWidth ?? 1.5, slot.kdStKStyle || 'solid');
      drawKdLine(sd => sd?.d, slot.kdStDColor || '#38bdf8', slot.kdStDWidth ?? 1.4, slot.kdStDStyle || 'solid');
    }

    // 4. 建議買 (Plot5) & 建議賣 (Plot6) 訊號標記
    if (slot.kdStShowSignals !== false) {
      const bSz = Math.max(4, Math.min(20, Number(slot.kdStBuySize) || 8));
      const sSz = Math.max(4, Math.min(20, Number(slot.kdStSellSize) || 8));
      data.forEach((d, i) => {
        const sd = d.subData?.[sIdx];
        if (!sd || sd.k == null) return;
        const x = getX(i);
        const yK = Math.max(innerTop + 5, Math.min(innerTop + innerH - 5, getY(sd.k)));
        if (sd.buySignal) {
          drawMarkerShape(slot.kdStBuyShape || 'triangle_up', x, yK, bSz, slot.kdStBuyColor || '#ef4444');
        }
        if (sd.sellSignal) {
          drawMarkerShape(slot.kdStSellShape || 'triangle_dn', x, yK, sSz, slot.kdStSellColor || '#10b981');
        }
      });
    }

    // 5. 標題列與查價數值
    const actSd = activeItem?.subData?.[sIdx] || {};
    const prevSd = prevItem?.subData?.[sIdx] || {};
    const trendTxt = actSd.trendState === 1 ? '趨勢=多' : (actSd.trendState === -1 ? '趨勢=空' : '趨勢=盤');
    const trendCol = actSd.trendState === 1 ? (slot.kdStTrendBullColor || '#ef4444')
      : (actSd.trendState === -1 ? (slot.kdStTrendBearColor || '#10b981') : (slot.kdStTrendFlatColor || '#94a3b8'));
    const stNames = { 1: '買進', 2: '多回檔', 3: '反彈', 4: '回檔', 5: '跌深反彈', 6: '空' };
    const stCols = {
      1: slot.kdStState1Color || '#ef4444',
      2: slot.kdStState2Color || '#fb923c',
      3: slot.kdStState3Color || '#facc15',
      4: slot.kdStState4Color || '#94a3b8',
      5: slot.kdStState5Color || '#38bdf8',
      6: slot.kdStState6Color || '#10b981',
    };
    const actKdDiff = Number.isFinite(actSd.kdDiff) ? actSd.kdDiff : (Number.isFinite(actSd.k) && Number.isFinite(actSd.d) ? actSd.k - actSd.d : null);
    const prevKdDiff = Number.isFinite(prevSd.kdDiff) ? prevSd.kdDiff : (Number.isFinite(prevSd.k) && Number.isFinite(prevSd.d) ? prevSd.k - prevSd.d : null);
    const actKdAvg = Number.isFinite(actSd.kdAvg) ? actSd.kdAvg : (Number.isFinite(actSd.k) && Number.isFinite(actSd.d) ? (actSd.k + actSd.d) * 0.5 : null);
    const prevKdAvg = Number.isFinite(prevSd.kdAvg) ? prevSd.kdAvg : (Number.isFinite(prevSd.k) && Number.isFinite(prevSd.d) ? (prevSd.k + prevSd.d) * 0.5 : null);
    const segs = [
      { text: `K:${actSd.k != null ? actSd.k.toFixed(1) : '-'}`, color: slot.kdStKColor || '#facc15', arrow: diffArrow(actSd.k, prevSd.k) },
      { text: `D:${actSd.d != null ? actSd.d.toFixed(1) : '-'}`, color: slot.kdStDColor || '#38bdf8', arrow: diffArrow(actSd.d, prevSd.d) },
    ];
    if (slot.kdStShowKdDiff !== false) {
      segs.push({
        text: `K-D:${actKdDiff != null ? (actKdDiff >= 0 ? '+' : '') + actKdDiff.toFixed(1) : '-'}`,
        color: actKdDiff != null && actKdDiff < 0 ? (slot.kdStKdDiffNegColor || '#10b981') : (slot.kdStKdDiffPosColor || '#ef4444'),
        arrow: diffArrow(actKdDiff, prevKdDiff),
      });
    }
    if (slot.kdStShowKdAvg !== false) {
      segs.push({
        text: `KD均:${actKdAvg != null ? actKdAvg.toFixed(1) : '-'}`,
        color: slot.kdStKdAvgColor || '#e879f9',
        arrow: diffArrow(actKdAvg, prevKdAvg),
      });
    }
    segs.push(
      { text: trendTxt, color: trendCol },
      { text: `狀態:${stNames[actSd.stateTag] || '-'}`, color: stCols[actSd.stateTag] || '#94a3b8' },
      { text: `ST乖離:${actSd.distATR != null && actSd.distATR < 900 ? actSd.distATR.toFixed(2) + 'ATR' : '-'}`, color: (actSd.distATR ?? 99) <= (Number(slot.kdStMaxDistATR) || 2.5) ? '#cbd5e1' : '#f59e0b' },
    );
    if (actSd.buySignal) segs.push({ text: '▲建議買', color: slot.kdStBuyColor || '#ef4444' });
    if (actSd.sellSignal) segs.push({ text: '▼建議賣', color: slot.kdStSellColor || '#10b981' });

    const tfTag = slot.tfLevel === '1W' ? '[周]' : (slot.tfLevel === '1M' ? '[月]' : (slot.tfLevel === '1D' ? '[日]' : ''));
    drawSubHeaderValues(ctx, padLeft + 6, subTop + Math.round(effHeaderH * 0.72), `${tfTag}KD/超級趨勢過濾(${slot.kdStKdLen ?? 5},${slot.kdStKLen ?? 3},${slot.kdStDLen ?? 3})`, segs, padLeft + plotW - 4, {
      fontPx: customFontPx, fontFamily: customFontFam, fontColor: sf.fontColor, barLeft: padLeft + 1, barTop: subTop + 1, barW: plotW - 2, barH: effHeaderH - 1,
    });
  };

  const subchartRenderers = {
    vol: drawVolSubchart,
    macd: drawMacdSubchart,
    rsi: drawRsiSubchart,
    tower: drawTowerSubchart,
    bbp_rsi: drawBbpRsiSubchart,
    rs_macd: drawRsMacdSubchart,
    exceed_charge: drawExceedChargeSubchart,
    kd_st_filter: drawKdStFilterSubchart
  };
  state.subSlots.forEach((slotCfg, idx) => {
    const rectSlot = subSlots[idx];
    const fn = subchartRenderers[slotCfg.type];
    if (rectSlot && fn && rectSlot.h >= 12) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, rectSlot.top, W, rectSlot.h);
      ctx.clip();
      fn(rectSlot.top, rectSlot.h, slotCfg, idx);
      ctx.restore();
    }
  });
  if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();

  // 確保所有直線 (vline) 貫穿主圖與所有副圖指標最上層
  if (state.chartMode === 'kline') {
    const startIdxMain = state.lastMainScale?.startIdx ?? Math.max(0, state.viewEndIndex - state.visibleCount);
    const fullArr = state.klineData || [];
    const dateToFullIdx = new Map();
    for (let i = 0; i < fullArr.length; i++) dateToFullIdx.set(fullArr[i].date, i);
    const getContrastText = (hex) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
      if (!m) return '#0b0e14';
      const n = parseInt(m[1], 16);
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      return (r * 299 + g * 587 + b * 114) / 1000 > 145 ? '#0b0e14' : '#ffffff';
    };
    const drawFullVLine = (item, isPreview = false) => {
      const fi = item.date1 && dateToFullIdx.has(item.date1) ? dateToFullIdx.get(item.date1) : (item.idx1 ?? 0);
      const vx = getX(fi - startIdxMain);
      if (vx < padLeft || vx > padLeft + plotW) return;
      ctx.save();
      const isEraserHover = !isPreview && state.drawTool === 'eraser' && item.id === state.hoveredDrawingId;
      const lineCol = isEraserHover ? '#ff2d55' : (item.color || '#facc15');
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = Math.max(1, Number(item.lineWidth) || 2) + (isEraserHover ? 2 : 0);
      const vDashPat = getDrawingDashPattern(item.dashStyle, ctx.lineWidth);
      if (isEraserHover) {
        ctx.setLineDash([5, 3]);
      } else if (isPreview) {
        ctx.globalAlpha = 0.65;
        ctx.setLineDash(vDashPat.length ? vDashPat : [4, 4]);
      } else {
        ctx.setLineDash(vDashPat);
      }
      ctx.beginPath();
      ctx.moveTo(vx, mainTop);
      ctx.lineTo(vx, usableH);
      ctx.stroke();

      // 底部時間軸加上日期/時間標記
      const lbl = fullArr[fi]?.date || item.date1 || '';
      if (lbl) {
        ctx.setLineDash([]);
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        const boxW = Math.max(54, Math.ceil(ctx.measureText(lbl).width + 10));
        const boxX = Math.max(padLeft, Math.min(padLeft + plotW - boxW, vx - boxW / 2));
        ctx.fillStyle = lineCol;
        ctx.fillRect(boxX, usableH + 2, boxW, 16);
        ctx.fillStyle = getContrastText(lineCol);
        ctx.textAlign = 'center';
        ctx.fillText(lbl, boxX + boxW / 2, usableH + 13);
      }
      ctx.restore();
    };
    (state.chartDrawings[getDrawingKey()] || []).forEach(it => {
      if (it.type === 'vline') drawFullVLine(it, false);
    });
    if (state.drawTool === 'vline' && !state.hoveredDrawingId && !state.drawDragState && state.drawPreviewPoint) {
      drawFullVLine({
        type: 'vline',
        date1: state.drawPreviewPoint.date,
        idx1: state.drawPreviewPoint.idx,
        color: state.drawColor,
        lineWidth: state.drawLineWidth,
        dashStyle: state.drawDashStyle,
      }, true);
    }
  }

  // -------------------- 區塊 4.8: 回測「驗證至」垂直軸線（僅於「智慧選股」執行時顯示，貫穿主圖與所有副圖，可自訂開關/樣式/粗細/顏色） --------------------
  if (state.chartMode === 'kline' && state.instCardMode === 'screener' && data && data.length) {
    const btLineCfg = typeof getBacktestEndLineCfg === 'function'
      ? getBacktestEndLineCfg()
      : { enabled: true, color: '#f59e0b', lineStyle: 'dashed', lineWidth: 1.5 };
    const btRes = state.screenerLastResult;
    const btStartDay = String(btRes?.backtestDate || state.smartScreener?.backtestDate || '').trim().replace(/-/g, '/').slice(0, 10);
    if (btLineCfg.enabled && btStartDay && state.smartScreener?.mode !== 'invest_report') {
      const curRow = Array.isArray(btRes?.items) ? btRes.items.find(x => x.code === state.currentStockId) : null;
      const rawEndDay = String(
        curRow?.backtest?.latestDate ||
        state.smartScreener?.backtestEndDate ||
        btRes?.backtestEndDate ||
        btRes?.backtestSummary?.latestRefDate ||
        ''
      ).trim().replace(/-/g, '/').slice(0, 10);
      if (rawEndDay && rawEndDay >= btStartDay) {
        let endVisIdx = -1;
        for (let i = data.length - 1; i >= 0; i--) {
          const dStr = String(data[i]?.date || '').replace(/-/g, '/').slice(0, 10);
          if (dStr === rawEndDay) { endVisIdx = i; break; }
          if (dStr < rawEndDay) {
            if (dStr >= btStartDay) endVisIdx = i;
            break;
          }
        }
        if (endVisIdx >= 0 && data[endVisIdx]) {
          const ex = getX(endVisIdx);
          const eLw = Math.max(1, Math.min(5, Number(btLineCfg.lineWidth) || 1.5));
          const eDash = typeof getDrawingDashPattern === 'function'
            ? getDrawingDashPattern(btLineCfg.lineStyle || 'dashed', eLw)
            : (btLineCfg.lineStyle === 'solid' ? [] : (btLineCfg.lineStyle === 'dotted' ? [2, 3] : [6, 4]));
          const eCol = btLineCfg.color || '#f59e0b';
          ctx.save();
          ctx.setLineDash(eDash);
          ctx.strokeStyle = eCol;
          ctx.lineWidth = eLw;
          ctx.beginPath();
          ctx.moveTo(ex, mainTop);
          ctx.lineTo(ex, usableH);
          ctx.stroke();
          ctx.setLineDash([]);

          // 頂部標籤：驗證至 MM/DD (收盤價)
          const endBar = data[endVisIdx];
          const endDec = typeof getPriceDecimals === 'function' ? getPriceDecimals(state.currentStockId, endBar.close) : 2;
          const topTag = `驗證至 ${String(endBar.date || rawEndDay).slice(5, 10)} (${fmtNum(endBar.close, endDec)})`;
          ctx.font = 'bold 10px "JetBrains Mono", monospace';
          const tagW = Math.ceil(ctx.measureText(topTag).width + 10);
          const tagH = 16;
          const tagX = Math.max(padLeft + 2, Math.min(padLeft + plotW - tagW - 2, ex - tagW / 2));
          const tagY = mainTop + 4;
          ctx.fillStyle = 'rgba(11, 14, 20, 0.90)';
          ctx.fillRect(tagX, tagY, tagW, tagH);
          ctx.strokeStyle = eCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(tagX + 0.5, tagY + 0.5, tagW - 1, tagH - 1);
          ctx.fillStyle = eCol;
          ctx.textAlign = 'center';
          ctx.fillText(topTag, tagX + tagW / 2, tagY + 11.5);

          // 底部時間軸標籤
          const botLbl = String(endBar.date || rawEndDay).slice(0, 10);
          ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
          const botW = Math.max(66, Math.ceil(ctx.measureText(botLbl).width + 10));
          const botX = Math.max(padLeft, Math.min(padLeft + plotW - botW, ex - botW / 2));
          ctx.fillStyle = eCol;
          ctx.fillRect(botX, usableH + 2, botW, 17);
          ctx.fillStyle = '#0b0e14';
          ctx.fillText(botLbl, botX + botW / 2, usableH + 14);
          ctx.restore();
        }
      }
    }
  }

  // -------------------- 區塊 5: 十字準線與圖例更新 --------------------
  updateMainLegend(activeItem);

  if (state.hoverIndex !== null && state.hoverIndex < data.length) {
    const cx = getX(state.hoverIndex);
    const defaultMainY = state.chartMode === 'kline' ? getMainY(activeItem.close) : getMainY(activeItem.price);
    const isFreeMove = Number.isFinite(state.hoverY);
    const hoveredPane = isFreeMove
      ? (paneScales.find(p => state.hoverY >= p.top && state.hoverY <= p.bottom) || paneScales[0] || null)
      : (paneScales[0] || null);
    const activeCrossY = (isFreeMove && hoveredPane)
      ? Math.max(hoveredPane.innerTop, Math.min(hoveredPane.innerTop + hoveredPane.innerH, state.hoverY))
      : defaultMainY;

    const chStyle = (typeof normalizeCrosshairStyle === 'function')
      ? normalizeCrosshairStyle(state.crosshairStyle)
      : { color: '#d1d4dc', lockedColor: '#38bdf8', lineStyle: 'dashed', lineWidth: 1.0 };
    const chLw = state.crosshairLocked ? Math.min(6, chStyle.lineWidth + 0.3) : chStyle.lineWidth;
    const chDash = (typeof getDrawingDashPattern === 'function')
      ? getDrawingDashPattern(chStyle.lineStyle, chLw)
      : (chStyle.lineStyle === 'solid' ? [] : [4, 4]);
    ctx.save();
    ctx.setLineDash(chDash);
    ctx.strokeStyle = state.crosshairLocked ? chStyle.lockedColor : chStyle.color;
    ctx.lineWidth = chLw;
    // 垂直十字線貫穿主圖與所有副圖
    ctx.beginPath();
    ctx.moveTo(cx, mainTop);
    ctx.lineTo(cx, usableH);
    ctx.stroke();
    // 水平十字線：未固定時跟隨滑鼠所在區塊(主圖或副圖)即時移動；已固定時對齊主圖收盤價
    ctx.beginPath();
    ctx.moveTo(padLeft, activeCrossY);
    ctx.lineTo(padLeft + plotW, activeCrossY);
    ctx.stroke();
    ctx.restore();

    const drawAxisPill = (pane, yRaw, text, isPrimary) => {
      if (!pane || !text || !Number.isFinite(yRaw)) return;
      const minY = pane.top + 8;
      const maxY = Math.max(minY, pane.bottom - 8);
      const y = Math.max(minY, Math.min(maxY, yRaw));
      const bx = padLeft + plotW + 2;
      const bw = Math.max(36, padRight - 4);
      ctx.save();
      ctx.fillStyle = isPrimary ? '#2962ff' : '#1e293b';
      ctx.fillRect(bx, y - 8, bw, 16);
      if (!isPrimary) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, y - 7.5, bw - 1, 15);
      }
      ctx.fillStyle = isPrimary ? '#ffffff' : '#e2e8f0';
      let fPx = 10;
      ctx.font = `${isPrimary ? 'bold ' : ''}${fPx}px "JetBrains Mono", monospace`;
      if (ctx.measureText(text).width > bw - 6) {
        fPx = 9;
        ctx.font = `${isPrimary ? 'bold ' : ''}${fPx}px "JetBrains Mono", monospace`;
      }
      ctx.textAlign = 'left';
      ctx.fillText(text, padLeft + plotW + 5, y + 3, Math.max(24, bw - 5));
      ctx.restore();
    };

    const axisReadouts = [];
    paneScales.forEach(pane => {
      if (isFreeMove && hoveredPane === pane) {
        const ratio = pane.innerH > 0 ? Math.max(0, Math.min(1, 1 - (activeCrossY - pane.innerTop) / pane.innerH)) : 0;
        const cursorVal = pane.minVal + ratio * (pane.maxVal - pane.minVal);
        const txt = pane.fmt(cursorVal);
        drawAxisPill(pane, activeCrossY, txt, true);
        axisReadouts.push({ kind: pane.kind, type: pane.type, text: txt, isCursor: true, y: Math.round(activeCrossY) });
      } else if (pane.kind === 'main') {
        const priceVal = state.chartMode === 'kline' ? activeItem.close : activeItem.price;
        const txt = pane.fmt(priceVal);
        drawAxisPill(pane, defaultMainY, txt, !isFreeMove);
        axisReadouts.push({ kind: 'main', type: 'price', text: txt, isCursor: false, y: Math.round(defaultMainY) });
      } else if (Number.isFinite(pane.activeVal) && Number.isFinite(pane.activeY)) {
        const txt = pane.fmt(pane.activeVal);
        drawAxisPill(pane, pane.activeY, txt, false);
        axisReadouts.push({ kind: 'sub', type: pane.type, text: txt, isCursor: false, y: Math.round(pane.activeY) });
      }
    });
    state._lastCrosshairAxisReadout = axisReadouts;

    // 底部時間高亮框
    const lbl = state.chartMode === 'kline' ? activeItem.date : activeItem.time;
    ctx.font = '10px "JetBrains Mono", monospace';
    const lblW = Math.max(68, Math.ceil(ctx.measureText(lbl).width + 12));
    const lblX = Math.max(padLeft, Math.min(padLeft + plotW - lblW, cx - lblW / 2));
    ctx.fillStyle = '#2962ff';
    ctx.fillRect(lblX, usableH + 2, lblW, 17);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(lbl, lblX + lblW / 2, usableH + 14);

    const ttEl = document.getElementById('crosshairTooltip');
    if ((state.crosshairLocked || (ttEl && !ttEl.classList.contains('hidden'))) && typeof updateCrosshairTooltipUI === 'function') {
      const fullIdxForTt = state.chartMode === 'kline'
        ? ((state.lastMainScale?.startIdx ?? Math.max(0, state.viewEndIndex - state.visibleCount)) + state.hoverIndex)
        : -1;
      updateCrosshairTooltipUI(activeItem, cx - padLeft, plotW, padRight, fullIdxForTt);
    }
  }

  // -------------------- 區塊 6: 左鍵長壓 1 秒解鎖進度圓環 --------------------
  if (state.longPressHud && Number.isFinite(state.longPressHud.x) && Number.isFinite(state.longPressHud.y)) {
    const lp = state.longPressHud;
    const prog = Math.max(0, Math.min(1, Number(lp.progress) || 0));
    const lx = Math.max(24, Math.min(W - 24, lp.x));
    const ly = Math.max(24, Math.min(H - 24, lp.y));
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx, ly, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
    ctx.strokeStyle = prog >= 1 ? '#22c55e' : '#fbbf24';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.fillStyle = prog >= 1 ? '#4ade80' : '#fde047';
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prog >= 1 ? 'OK' : `${(lp.remainSec ?? (1 * (1 - prog))).toFixed(1)}s`, lx, ly + 0.5);
    ctx.restore();
  }

  if (typeof updateChartNeonTradeLampUI === 'function') {
    updateChartNeonTradeLampUI(activeIdx, data);
  }
}

function drawSmoothLineFn(ctx, data, getX, getY, valueGetter, color, width) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  let started = false;
  for (let i = 0; i < data.length; i++) {
    const val = valueGetter(data[i]);
    if (val === null || val === undefined || isNaN(val)) continue;
    const x = getX(i);
    const y = getY(val);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
}

function drawHorizontalGrid(ctx, padLeft, plotW, top, h, minVal, maxVal, steps, formatter) {
  ctx.font = `${cPx('leftChartSection', 10)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  for (let s = 0; s <= steps; s++) {
    const ratio = s / steps;
    const y = top + h - ratio * h;
    const val = minVal + ratio * (maxVal - minVal);
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(35, 41, 54, 0.65)';
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = '#8b92a5';
    const textY = s === steps ? Math.max(top + 10, y + 3) : (s === 0 ? Math.min(top + h - 2, y + 3) : y + 3);
    ctx.fillText(formatter(val), padLeft + plotW + 6, textY);
  }
}

function drawSubLabel(ctx, x, y, text, color) {
  ctx.font = `600 ${cPx('leftChartSection', 10)}px "Noto Sans TC", sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.fillText(text, x, y);
}

function liftDarkHeaderColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex || '#cbd5e1';
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (r * 299 + g * 587 + b * 114) / 1000;
  if (lum >= 92) return `#${m[1]}`;
  const mix = Math.min(0.55, (105 - lum) / 160);
  r = Math.min(255, Math.round(r + (255 - r) * mix));
  g = Math.min(255, Math.round(g + (255 - g) * mix));
  b = Math.min(255, Math.round(b + (255 - b) * mix));
  return `rgb(${r},${g},${b})`;
}

function drawSubHeaderValues(ctx, x, y, title, segments, maxX, opts = null) {
  ctx.save();
  const fontPx = opts?.fontPx || cPx('leftChartSection', 10);
  if (opts && opts.barW > 0 && opts.barH > 0) {
    ctx.fillStyle = 'rgba(15, 20, 30, 0.88)';
    ctx.fillRect(opts.barLeft, opts.barTop, opts.barW, opts.barH);
    ctx.strokeStyle = 'rgba(35, 41, 54, 0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(opts.barLeft, opts.barTop + opts.barH - 0.5);
    ctx.lineTo(opts.barLeft + opts.barW, opts.barTop + opts.barH - 0.5);
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const famTitle = opts?.fontFamily === 'serif'
    ? '"Noto Serif TC", Georgia, serif'
    : (opts?.fontFamily === 'mono' ? '"JetBrains Mono", "Noto Sans TC", monospace' : '"Noto Sans TC", sans-serif');
  const famVal = opts?.fontFamily === 'serif'
    ? '"Noto Serif TC", Georgia, serif'
    : (opts?.fontFamily === 'sans' ? '"Noto Sans TC", "Microsoft JhengHei", sans-serif' : '"JetBrains Mono", "Noto Sans TC", monospace');
  const customColor = String(opts?.fontColor || '').trim();
  ctx.font = `600 ${fontPx}px ${famTitle}`;
  ctx.fillStyle = customColor || '#a8b3c7';
  ctx.fillText(title, x, y);
  let curX = x + ctx.measureText(title).width + 8;

  ctx.font = `${fontPx}px ${famVal}`;
  for (const seg of segments) {
    if (!seg || !seg.text) continue;
    const arrowChar = seg.arrow === 'up' ? '▲' : (seg.arrow === 'down' ? '▼' : '');
    const arrowW = arrowChar ? ctx.measureText(arrowChar).width + 1 : 0;
    const w = ctx.measureText(seg.text).width;
    if (curX + w + arrowW > maxX) break;
    ctx.fillStyle = customColor || liftDarkHeaderColor(seg.color || '#cbd5e1');
    ctx.fillText(seg.text, curX, y);
    if (arrowChar) {
      ctx.fillStyle = seg.arrow === 'up' ? '#ef4444' : '#10b981';
      ctx.fillText(arrowChar, curX + w + 1, y);
    }
    curX += w + arrowW + 8;
  }
  ctx.restore();
}

function drawRightAxisText(ctx, x, y, text) {
  ctx.font = `${cPx('leftChartSection', 10)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#787b86';
  ctx.textAlign = 'left';
  ctx.fillText(text, x, y);
}

function formatDateWithWeekday(dateStr) {
  const raw = String(dateStr || '').trim();
  const fullM = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(.*))?$/);
  if (fullM) {
    const y = Number(fullM[1]), m = Number(fullM[2]), d = Number(fullM[3]);
    const dt = new Date(y, m - 1, d);
    const w = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()] || '';
    const dateOnly = `${fullM[1]}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
    const timeOnly = (fullM[4] || '').trim();
    return { dateOnly, timeOnly, boxText: w ? `${dateOnly}(${w})` : dateOnly };
  }
  return { dateOnly: raw || '-', timeOnly: '', boxText: raw || '--/--/--(-)' };
}

let _bestMaFloatingBadgeEl = null;

function getOrCreateBestMaFloatingBadge() {
  if (_bestMaFloatingBadgeEl) return _bestMaFloatingBadgeEl;
  let el = document.getElementById('bestMaFloatingBadge');
  if (el) {
    _bestMaFloatingBadgeEl = el;
    return el;
  }
  el = document.createElement('div');
  _bestMaFloatingBadgeEl = el;
  el.id = 'bestMaFloatingBadge';
  el.style.touchAction = 'manipulation';
  el.title = '位置比照其他頂部卡片統一管理（解鎖右上「版面鎖定」後可直接拖曳；右鍵或點 ⚙ 調整寬度與樣式）';

  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openBestMaBadgeStyleModal();
  });

  window.addEventListener('resize', () => {
    refreshBestMaBadgeLayout();
  });

  return el;
}

const BEST_MA_BADGE_STYLE_KEY = 'best_ma_badge_style_v1';

function getDefaultBestMaBadgeStyle() {
  return {
    fontFamily: 'mono',       // 'mono' | 'sans' | 'serif'
    fontSize: 11,             // 9 ~ 28 px
    fontWeight: 700,          // 500 | 700 | 800
    followLineColor: true,    // true = 跟隨最佳均線線色
    textColor: '#fbbf24',
    bgColor: '#0b0e14',
    bgOpacity: 0.94,          // 0.2 ~ 1.0
    shape: 'rect',            // 'rect' | 'square' | 'pill' | 'chamfer'
    borderStyle: 'solid',     // 'solid' | 'dashed' | 'dotted' | 'double'
    borderWidth: 1,           // 0 ~ 8 px (0 = 無外框)
    borderColor: '#fbbf24',
    glowIntensity: 20,        // 0 ~ 100 %
    customWidth: 0,           // 0 = 自動依文字寬度；80 ~ 480 px = 自訂固定寬度（過窄時自動遮蔽「自動」二字防裁切）
    minWidth: 160,            // 80 ~ 420 px
    padX: 10,                 // 4 ~ 36 px
    padY: 3,                  // 1 ~ 20 px
    arrowSize: 12,            // 8 ~ 32 px（漲跌三角形 ▲／▼ 大小）
    arrowUpColor: '#ef4444',  // 漲（向上三角形 ▲）顏色
    arrowDownColor: '#10b981',// 跌（向下三角形 ▼）顏色
  };
}

function getBestMaBadgeStyle() {
  const def = getDefaultBestMaBadgeStyle();
  if (!state.bestMaBadgeStyle) {
    try {
      const saved = JSON.parse(localStorage.getItem(BEST_MA_BADGE_STYLE_KEY) || 'null');
      if (saved && typeof saved === 'object') state.bestMaBadgeStyle = saved;
    } catch (_e) {}
  }
  return { ...def, ...(state.bestMaBadgeStyle || {}) };
}

function saveBestMaBadgeStyle(nextStyle) {
  state.bestMaBadgeStyle = { ...getDefaultBestMaBadgeStyle(), ...(nextStyle || {}) };
  try { localStorage.setItem(BEST_MA_BADGE_STYLE_KEY, JSON.stringify(state.bestMaBadgeStyle)); } catch (_e) {}
  refreshBestMaBadgeLayout();
}

function openBestMaBadgeStyleModal() {
  const modal = document.getElementById('bestMaBadgeStyleModal');
  if (!modal) return;
  renderBestMaBadgeStyleModalBody();
  modal.classList.remove('hidden');
}

function closeBestMaBadgeStyleModal() {
  document.getElementById('bestMaBadgeStyleModal')?.classList.add('hidden');
}

function updateBestMaBadgeStyleField(field, val) {
  const st = getBestMaBadgeStyle();
  if (field === 'followLineColor') {
    st.followLineColor = Boolean(val);
  } else if (['fontFamily', 'shape', 'borderStyle', 'textColor', 'bgColor', 'borderColor', 'arrowUpColor', 'arrowDownColor'].includes(field)) {
    st[field] = String(val);
    if (field === 'textColor') st.followLineColor = false;
  } else if (field === 'bgOpacity') {
    const f = parseFloat(val);
    if (Number.isFinite(f)) st.bgOpacity = Math.max(0.2, Math.min(1, f));
  } else {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return;
    const limits = {
      fontSize: [9, 28],
      fontWeight: [400, 900],
      borderWidth: [0, 8],
      glowIntensity: [0, 100],
      customWidth: [0, 480],
      minWidth: [80, 420],
      padX: [4, 36],
      padY: [1, 20],
      arrowSize: [8, 32],
    }[field] || [0, 999];
    if (field === 'customWidth') {
      st.customWidth = n <= 0 ? 0 : Math.max(80, Math.min(480, n));
    } else {
      st[field] = Math.max(limits[0], Math.min(limits[1], n));
    }
  }
  saveBestMaBadgeStyle(st);
  renderBestMaBadgeStyleModalBody();
}

function resetBestMaBadgeStyle() {
  state.bestMaBadgeStyle = getDefaultBestMaBadgeStyle();
  try { localStorage.removeItem(BEST_MA_BADGE_STYLE_KEY); } catch (_e) {}
  refreshBestMaBadgeLayout();
  renderBestMaBadgeStyleModalBody();
}

function resetBestMaBadgePosFromModal() {
  if (state.flagshipCfg) {
    state.flagshipCfg.bestMaBadgePos = null;
    try { localStorage.setItem('flagship_main_cfg_v1', JSON.stringify(state.flagshipCfg)); } catch (_e) {}
  }
  if (state.headerFreeCoords && state.headerFreeCoords['hdr-best-ma']) {
    const stockPos = state.headerFreeCoords['hdr-stock'];
    state.headerFreeCoords['hdr-best-ma'] = stockPos
      ? { x: Math.round(Number(stockPos.x) || 172), y: Math.round((Number(stockPos.y) || 0) + 52), z: 12 }
      : { x: 172, y: 52, z: 12 };
    try { localStorage.setItem('dashboard_header_free_pos_v1', JSON.stringify(state.headerFreeCoords)); } catch (_e) {}
    if (typeof applyHeaderFreeCoords === 'function') applyHeaderFreeCoords();
  }
  refreshBestMaBadgeLayout();
  renderBestMaBadgeStyleModalBody();
}

function renderBestMaBadgeStyleModalBody() {
  const body = document.getElementById('bestMaBadgeStyleModalBody');
  if (!body) return;
  const st = getBestMaBadgeStyle();
  const fCfg = state.flagshipCfg || {};
  const lineCol = fCfg.colBestMa || '#fbbf24';
  const effTextCol = st.followLineColor ? lineCol : (st.textColor || lineCol);
  const pos = fCfg.bestMaBadgePos;
  body.innerHTML = `
    <div class="space-y-2.5">
      <div class="bg-terminal-bg/80 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-amber-300 font-semibold">字型與大小</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型樣式</span>
            <select onchange="updateBestMaBadgeStyleField('fontFamily', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white cursor-pointer">
              <option value="mono" ${st.fontFamily === 'mono' ? 'selected' : ''}>等寬字體</option>
              <option value="sans" ${st.fontFamily === 'sans' ? 'selected' : ''}>黑體無襯線</option>
              <option value="serif" ${st.fontFamily === 'serif' ? 'selected' : ''}>明體襯線</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字型大小 (px)</span>
            <input type="number" min="9" max="28" value="${st.fontSize}" oninput="updateBestMaBadgeStyleField('fontSize', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>字體粗細</span>
            <select onchange="updateBestMaBadgeStyleField('fontWeight', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white cursor-pointer">
              <option value="500" ${Number(st.fontWeight) === 500 ? 'selected' : ''}>標準 (500)</option>
              <option value="700" ${Number(st.fontWeight) === 700 ? 'selected' : ''}>粗體 (700)</option>
              <option value="800" ${Number(st.fontWeight) === 800 ? 'selected' : ''}>特粗 (800)</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>最小寬度 (px)</span>
            <input type="number" min="80" max="420" step="8" value="${st.minWidth}" oninput="updateBestMaBadgeStyleField('minWidth', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>左右內距 (px)</span>
            <input type="number" min="4" max="36" value="${st.padX}" oninput="updateBestMaBadgeStyleField('padX', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>上下內距 (px)</span>
            <input type="number" min="1" max="20" value="${st.padY}" oninput="updateBestMaBadgeStyleField('padY', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <div class="col-span-2 sm:col-span-3 flex flex-col gap-1 pt-1 border-t border-terminal-border/50 text-slate-300">
            <div class="flex items-center justify-between gap-2">
              <span class="text-amber-200">自由調整卡片寬度：${Number(st.customWidth) > 0 ? `${st.customWidth}px（過窄時自動隱藏「自動」二字）` : '自動貼合內容'}</span>
              <div class="flex items-center gap-1.5">
                <input type="number" min="0" max="480" step="4" value="${Number(st.customWidth) || 0}" oninput="updateBestMaBadgeStyleField('customWidth', this.value)" class="w-16 bg-terminal-panel border border-terminal-border rounded px-1.5 py-0.5 text-white text-center" title="0 表示自動寬度，80~480 表示固定寬度">
                <button type="button" onclick="updateBestMaBadgeStyleField('customWidth', 0)" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-[10px] cursor-pointer">自動</button>
              </div>
            </div>
            <input type="range" min="80" max="480" step="4" value="${Number(st.customWidth) > 0 ? st.customWidth : Math.max(120, Math.min(480, Math.round(document.getElementById('bestMaFloatingBadge')?.offsetWidth || 240)))}" oninput="updateBestMaBadgeStyleField('customWidth', this.value)" class="w-full accent-amber-400 cursor-pointer">
          </div>
        </div>
      </div>

      <div class="bg-terminal-bg/80 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-amber-300 font-semibold">外框形狀、線型與光暈</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框形</span>
            <select onchange="updateBestMaBadgeStyleField('shape', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white cursor-pointer">
              <option value="rect" ${st.shape === 'rect' ? 'selected' : ''}>長方形(微圓角)</option>
              <option value="square" ${st.shape === 'square' ? 'selected' : ''}>方角矩形</option>
              <option value="pill" ${st.shape === 'pill' ? 'selected' : ''}>膠囊圓形</option>
              <option value="chamfer" ${st.shape === 'chamfer' ? 'selected' : ''}>斜角徽章</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框線樣式</span>
            <select onchange="updateBestMaBadgeStyleField('borderStyle', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white cursor-pointer">
              <option value="solid" ${st.borderStyle === 'solid' ? 'selected' : ''}>實線框</option>
              <option value="dashed" ${st.borderStyle === 'dashed' ? 'selected' : ''}>虛線框</option>
              <option value="dotted" ${st.borderStyle === 'dotted' ? 'selected' : ''}>點線框</option>
              <option value="double" ${st.borderStyle === 'double' ? 'selected' : ''}>雙線框</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>框線粗細 (0=無框)</span>
            <input type="number" min="0" max="8" value="${st.borderWidth}" oninput="updateBestMaBadgeStyleField('borderWidth', this.value)" class="bg-terminal-panel border border-terminal-border rounded px-1.5 py-1 text-white text-center">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400"><span>背景透明度 (${Math.round(Number(st.bgOpacity) * 100)}%)</span>
            <input type="range" min="0.2" max="1" step="0.05" value="${st.bgOpacity}" oninput="updateBestMaBadgeStyleField('bgOpacity', this.value)" class="accent-amber-400 mt-1 cursor-pointer">
          </label>
          <label class="flex flex-col gap-0.5 text-slate-400 sm:col-span-2"><span>霓虹內外光暈 (${Math.round(Number(st.glowIntensity ?? 20))}%)</span>
            <input type="range" min="0" max="100" step="5" value="${Number(st.glowIntensity ?? 20)}" oninput="updateBestMaBadgeStyleField('glowIntensity', this.value)" class="accent-amber-400 mt-1 cursor-pointer">
          </label>
        </div>
      </div>

      <div class="bg-terminal-bg/80 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-amber-300 font-semibold">文字、外框與底色自訂</span>
          <label class="inline-flex items-center gap-1.5 cursor-pointer text-[10.5px] text-slate-300">
            <input type="checkbox" ${st.followLineColor ? 'checked' : ''} onchange="updateBestMaBadgeStyleField('followLineColor', this.checked)" class="accent-amber-400 rounded">
            <span>字色跟隨均線顏色</span>
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-4 text-[11px] text-slate-200">
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="color" value="${effTextCol}" oninput="updateBestMaBadgeStyleField('textColor', this.value)" class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer">
            <span>文字顏色</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="color" value="${st.borderColor || '#fbbf24'}" oninput="updateBestMaBadgeStyleField('borderColor', this.value)" class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer">
            <span>外框顏色</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="color" value="${st.bgColor || '#0b0e14'}" oninput="updateBestMaBadgeStyleField('bgColor', this.value)" class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer">
            <span>背景底色</span>
          </label>
        </div>
        <div class="pt-2 border-t border-terminal-border/60 space-y-1.5">
          <div class="text-sky-300 font-semibold text-[11px]">漲跌三角形（▲／▼）大小與顏色</div>
          <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-200">
            <label class="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="color" value="${st.arrowUpColor || '#ef4444'}" oninput="updateBestMaBadgeStyleField('arrowUpColor', this.value)" class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer">
              <span>漲 <b style="color:${st.arrowUpColor || '#ef4444'}">▲</b> 顏色</span>
            </label>
            <label class="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="color" value="${st.arrowDownColor || '#10b981'}" oninput="updateBestMaBadgeStyleField('arrowDownColor', this.value)" class="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer">
              <span>跌 <b style="color:${st.arrowDownColor || '#10b981'}">▼</b> 顏色</span>
            </label>
            <label class="inline-flex items-center gap-1.5 font-mono">
              <span class="text-slate-300">大小</span>
              <input type="range" min="8" max="32" step="1" value="${Number(st.arrowSize) || 12}" oninput="updateBestMaBadgeStyleField('arrowSize', this.value)" class="w-20 accent-sky-400 cursor-pointer">
              <span class="text-sky-300 w-8 text-right">${Number(st.arrowSize) || 12}px</span>
            </label>
          </div>
        </div>
        <div class="text-[10px] text-slate-400 pt-1 border-t border-terminal-border/60">
          目前位置：${pos ? `自訂固定 (${pos.px ?? Math.round(pos.rx * 100) + '%'}, ${pos.py ?? Math.round(pos.ry * 100) + '%'})` : '圖例列預設位置'} · 右鍵點擊標籤或點 ⚙ 隨時開啟此設定
        </div>
      </div>
    </div>
  `;
}

function refreshBestMaBadgeLayout() {
  const el = _bestMaFloatingBadgeEl || document.getElementById('bestMaFloatingBadge');
  if (!el || el._isDragging) return;
  el._lastPosSig = '';
  const lastBar = state.klineData?.[state.klineData.length - 1];
  if (lastBar) updateMainLegend(lastBar);
}

function shouldFloatBestMaBadge() {
  // 改由頂部標準卡片槽位 #bestMaBadgeHome (data-layout-item="hdr-best-ma") 比照其他卡片統一管理，不再使用獨立懸浮座標
  return !window.__IS_SPLIT_CHILD_PANE && Boolean(document.getElementById('bestMaBadgeHome'));
}

function syncBestMaFloatingBadge(bm, dec, legendEl, prevBm = null) {
  const el = getOrCreateBestMaFloatingBadge();
  const homeEl = !window.__IS_SPLIT_CHILD_PANE ? document.getElementById('bestMaBadgeHome') : null;
  if (!bm || !Number.isFinite(bm.val) || state.chartMode !== 'kline') {
    el.classList.add('hidden');
    if (homeEl) homeEl.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');
  if (homeEl) homeEl.classList.remove('hidden');
  const fCfg = state.flagshipCfg || {};
  const st = getBestMaBadgeStyle();
  const lineCol = fCfg.colBestMa || '#fbbf24';
  const textCol = st.followLineColor ? lineCol : (st.textColor || lineCol);
  const prevVal = prevBm && Number.isFinite(prevBm.val) ? prevBm.val : null;
  const arrowSz = Math.max(8, Math.min(32, Number(st.arrowSize) || 12));
  const arrowUpCol = st.arrowUpColor || '#ef4444';
  const arrowDnCol = st.arrowDownColor || '#10b981';
  let arrowBadge = '';
  if (prevVal !== null) {
    if (bm.val > prevVal + 1e-9) {
      arrowBadge = ` <span style="color:${arrowUpCol};font-size:${arrowSz}px;line-height:1;font-style:normal;vertical-align:middle;">▲</span>`;
    } else if (bm.val < prevVal - 1e-9) {
      arrowBadge = ` <span style="color:${arrowDnCol};font-size:${arrowSz}px;line-height:1;font-style:normal;vertical-align:middle;">▼</span>`;
    }
  }
  const isUnlocked = Boolean(state.layoutEditMode);
  const optLabel = Number(fCfg.bestMaOptMode) === 1 ? '勝率' : '報酬';
  const gearHtml = '<button type="button" data-layout-exempt="true" onclick="event.stopPropagation(); openBestMaBadgeStyleModal();" title="自訂「自動 最佳均線」字型／外框／大小／顏色" class="ml-0.5 px-1 py-0.2 rounded bg-white/10 hover:bg-white/25 text-[10px] leading-none font-normal cursor-pointer opacity-80 hover:opacity-100 shrink-0">⚙</button>';
  const nextHtml = `<span class="bma-label-wrap min-w-0 truncate whitespace-nowrap"><span class="bma-auto-prefix">自動 </span>最佳${optLabel}均線 MA=${bm.period}:${fmtNum(bm.val, dec)}${arrowBadge}</span>${gearHtml}`;
  let htmlChanged = false;
  if (el._lastHtml !== nextHtml) {
    el._lastHtml = nextHtml;
    el.innerHTML = nextHtml;
    htmlChanged = true;
  }

  // 套用使用者自訂之字型、大小、框形、框線、底色與光暈
  const hexRgba = (hex, a) => {
    if (typeof hexToRgbaSafe === 'function') return hexToRgbaSafe(hex, a);
    const h = String(hex || '#fbbf24').replace('#', '');
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return `rgba(${r},${g},${b},${a})`;
  };
  const customW = Number(st.customWidth) > 0 ? Math.max(80, Math.min(480, Math.round(Number(st.customWidth)))) : 0;
  const styleSig = [
    st.fontFamily, st.fontSize, st.fontWeight, textCol, st.bgColor, st.bgOpacity,
    st.shape, st.borderStyle, st.borderWidth, st.borderColor, st.glowIntensity,
    customW, st.minWidth, st.padX, st.padY, isUnlocked ? 1 : 0, homeEl ? 1 : 0,
  ].join('|');
  let styleChanged = false;
  if (el._lastCustomStyleSig !== styleSig) {
    el._lastCustomStyleSig = styleSig;
    styleChanged = true;
    el.style.fontFamily = st.fontFamily === 'sans'
      ? '"Noto Sans TC", "Inter", system-ui, sans-serif'
      : (st.fontFamily === 'serif'
        ? '"Noto Serif TC", Georgia, serif'
        : '"JetBrains Mono", ui-monospace, monospace');
    el.style.fontSize = `${Math.max(9, Math.min(28, Number(st.fontSize) || 11))}px`;
    el.style.fontWeight = String(Number(st.fontWeight) || 700);
    el.style.color = textCol;
    el.style.backgroundColor = hexRgba(st.bgColor || '#0b0e14', Number(st.bgOpacity ?? 0.94));
    el.style.boxSizing = 'border-box';
    el.style.overflow = 'hidden';
    if (customW > 0) {
      el.style.width = `${customW}px`;
      el.style.minWidth = `${customW}px`;
      el.style.maxWidth = `${customW}px`;
    } else {
      el.style.width = '';
      el.style.minWidth = `${Math.max(80, Math.min(420, Number(st.minWidth) || 160))}px`;
      el.style.maxWidth = '100%';
    }
    el.style.padding = `${Math.max(1, Math.min(20, Number(st.padY) || 3))}px ${Math.max(4, Math.min(36, Number(st.padX) || 10))}px`;
    const bw = Math.max(0, Math.min(8, Number(st.borderWidth ?? 1)));
    const bCol = st.borderColor || lineCol;
    el.style.borderWidth = `${bw}px`;
    el.style.borderStyle = bw > 0 && ['solid', 'dashed', 'dotted', 'double'].includes(st.borderStyle) ? st.borderStyle : (bw > 0 ? 'solid' : 'none');
    el.style.borderColor = bw > 0 ? hexRgba(bCol, 0.85) : 'transparent';
    const gPct = Math.max(0, Math.min(100, Number(st.glowIntensity ?? 20)));
    const g = gPct / 100;
    el.style.boxShadow = g > 0.01
      ? `0 0 ${Math.round(4 + 8 * g)}px ${hexRgba(bCol, Math.min(1, 0.85 * g))}, 0 0 ${Math.round(12 + 16 * g)}px ${hexRgba(bCol, Math.min(1, 0.45 * g))}, inset 0 0 ${Math.round(4 + 8 * g)}px ${hexRgba(bCol, Math.min(1, 0.45 * g))}, 0 4px 14px rgba(0,0,0,0.45)`
      : '0 3px 10px rgba(0,0,0,0.35)';
    if (st.shape === 'square') {
      el.style.borderRadius = '0px';
      el.style.clipPath = '';
    } else if (st.shape === 'pill') {
      el.style.borderRadius = '9999px';
      el.style.clipPath = '';
    } else if (st.shape === 'chamfer') {
      el.style.borderRadius = '2px';
      el.style.clipPath = 'polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%)';
    } else {
      el.style.borderRadius = '8px';
      el.style.clipPath = '';
    }
  }

  // 一律掛入標準頂部卡片槽位 #bestMaBadgeHome（分割子視窗無頁首時退回圖例列），完全比照其他卡片統一管理位置
  el.style.position = '';
  el.style.zIndex = '';
  el.style.left = '';
  el.style.top = '';
  el.style.transform = '';
  el.style.transformOrigin = '';
  const targetParent = homeEl || legendEl;
  const badgeCls = isUnlocked
    ? 'inline-flex items-center justify-center gap-1 tabular-nums select-none cursor-grab'
    : 'inline-flex items-center justify-center gap-1 tabular-nums select-none cursor-default';
  if (el.className !== badgeCls) el.className = badgeCls;
  el.title = isUnlocked
    ? '版面已解鎖：直接左鍵拖曳移動位置（比照其他頂部卡片）· 右鍵或點 ⚙ 調整寬度與樣式'
    : '已隨版面鎖定位置 · 解鎖右上「版面鎖定」即可自由拖曳 · 右鍵或點 ⚙ 調整寬度與樣式';
  if (targetParent && el.parentElement !== targetParent) {
    targetParent.appendChild(el);
    if (homeEl && typeof applyHeaderFreeCoords === 'function') {
      applyHeaderFreeCoords();
    }
  }

  // 智慧防裁切偵測：先恢復「自動 」前綴實測是否溢位；若會裁切則暫時隱藏「自動 」二字，卡片寬度足夠時立即自動恢復顯示
  const fitSig = `${htmlChanged ? 1 : 0}|${styleChanged ? 1 : 0}|${customW}|${window.innerWidth}|${el.clientWidth}|${el._lastHtml}`;
  if (el._lastPrefixFitSig !== fitSig) {
    el._lastPrefixFitSig = fitSig;
    const prefixEl = el.querySelector('.bma-auto-prefix');
    const wrapEl = el.querySelector('.bma-label-wrap');
    if (prefixEl && wrapEl) {
      prefixEl.style.display = '';
      const clipped = (wrapEl.scrollWidth > wrapEl.clientWidth + 1) || (el.scrollWidth > el.clientWidth + 1);
      if (clipped) {
        prefixEl.style.display = 'none';
      }
    }
  }
}

function updateMainLegend(item) {
  const legendEl = document.getElementById('mainLegend');
  const boxEl = document.getElementById('xqDateWeekdayText') || document.getElementById('xqDateWeekdayBox');
  const readoutEl = document.getElementById('xqBarReadout');
  if (!item) return;

  const meta = state.stockMeta || { code: state.currentStockId, name: state.currentStockId, sector: '' };
  const code = String(state.currentStockId || meta.code || '');
  const splitChildStockEl = document.getElementById('splitChildStockLabel');
  if (splitChildStockEl) {
    const sName = String(meta.name || state.marketByCode?.[code]?.name || '').trim();
    const sTxt = (sName && sName !== code) ? `${code} ${sName}` : code;
    if (splitChildStockEl.textContent !== sTxt) {
      splitChildStockEl.textContent = sTxt;
      splitChildStockEl.title = sTxt;
    }
  }
  const codeUpper = code.toUpperCase();
  const isIdx = (meta.sector || '').includes('指數') || ['TAIEX', 'TPEX', '^TWII'].includes(codeUpper);
  const isGlobal = !isIdx && ((meta.sector || '').includes('國際') || !!GLOBAL_QUOTES_META[code] || codeUpper.startsWith('^') || codeUpper.includes('=') || codeUpper.includes('-USD'));
  const isFut = !isIdx && !isGlobal && ((meta.sector || '').includes('期貨') || codeUpper.includes('*') || codeUpper.startsWith('FITX'));

  if (state.chartMode === 'kline') {
    const tf = state.klineTimeframe || '1D';
    const tfLabel = tf === '1D' ? '日線圖' : (tf === '1W' ? '週線圖' : (tf === '1M' ? '月線圖' : (state.tfConfigs[tf]?.label || tf)));
    const dw = formatDateWithWeekday(item.date);
    if (boxEl) boxEl.textContent = dw.boxText;

    const prevC = item.prevClose || item.open || item.close;
    const mHint = isIdx ? 'idx' : (isGlobal ? 'global' : (isFut ? 'fut' : ''));
    const pCol = (v) => {
      const lim = tf === '1D' ? getTwLimitState(v, prevC, code, mHint, meta.sector || '') : null;
      if (lim === 'up') return 'limit-lamp-pill-up';
      if (lim === 'down') return 'limit-lamp-pill-down';
      return (v !== null && prevC)
        ? (v > prevC ? 'text-terminal-up' : (v < prevC ? 'text-terminal-down' : 'text-slate-100'))
        : 'text-slate-100';
    };
    const closeLim = tf === '1D' ? getTwLimitState(item.close, prevC, code, mHint, meta.sector || '') : null;
    const limitTagHtml = closeLim === 'up'
      ? '<span class="limit-lamp-pill-up text-[10px]">漲停</span>'
      : (closeLim === 'down' ? '<span class="limit-lamp-pill-down text-[10px]">跌停</span>' : '');
    const dec = isGlobal ? getPriceDecimals(code, item.close) : 2;
    const arrow = item.close > prevC ? '↑' : (item.close < prevC ? '↓' : '');
    const chg = item.close - prevC;
    const chgPct = prevC ? (chg / prevC) * 100 : 0;
    const chgCls = chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-200');
    const chgStr = `${chg > 0 ? '+' : ''}${fmtNum(chg, dec)} (${chgPct > 0 ? '+' : ''}${chgPct.toFixed(2)}%)`;

    let volStr = '-';
    if (isIdx) {
      const lastBar = state.klineData[state.klineData.length - 1];
      const isLiveLast = item === lastBar && tf === '1D' && state.liveQuote && (!state.liveQuote.date || state.liveQuote.date === item.date);
      const qAmtYi = isLiveLast
        ? (Number(state.liveQuote.amount) > 0 ? Number(state.liveQuote.amount) / 100000000 : (Number(state.liveQuote.volume) > 0 ? Number(state.liveQuote.volume) / 10000 : 0))
        : 0;
      const barAmtYi = Number(item.amount || 0) > 0
        ? Number(item.amount) / 100000000
        : (['1D', '1W', '1M'].includes(tf) ? 0 : (Number(item.volume || 0) / 10000));
      const amtYi = Math.max(qAmtYi, barAmtYi);
      if (amtYi > 0) volStr = `${fmtNum(amtYi, 2)} 億`;
      else if (item.volume > 0) volStr = fmtNum(item.volume);
    } else if (isGlobal) {
      volStr = item.volume > 0 ? fmtNum(item.volume) : '-';
    } else if (isFut) {
      volStr = `${fmtNum(item.volume)} 口`;
    } else {
      volStr = `${fmtNum(item.volume)} 張`;
    }

    if (readoutEl) {
      const nextReadoutHtml = `
        <span class="text-sky-300 font-semibold">${tfLabel}</span>
        ${dw.timeOnly ? `<span class="text-slate-200">${dw.timeOnly}</span>` : ''}
        <span class="text-slate-400">開 <b class="${pCol(item.open)}">${fmtNum(item.open, dec)}</b></span>
        <span class="text-slate-400">高 <b class="${pCol(item.high)}">${fmtNum(item.high, dec)}</b></span>
        <span class="text-slate-400">低 <b class="${pCol(item.low)}">${fmtNum(item.low, dec)}</b></span>
        <span class="text-slate-400">收 <b class="${pCol(item.close)}">${fmtNum(item.close, dec)}${arrow}</b>${isIdx ? '<span class="text-slate-200 ml-0.5">點</span>' : ''}</span>
        ${limitTagHtml}
        <span class="text-slate-400">量 <b class="text-slate-100">${volStr}</b></span>
        <b class="${chgCls}">${chgStr}</b>
      `;
      if (state._lastXqBarReadoutHtml !== nextReadoutHtml) {
        state._lastXqBarReadoutHtml = nextReadoutHtml;
        readoutEl.innerHTML = nextReadoutHtml;
      }
    }

    if (legendEl) {
      const maSpansList = state.maConfigs.map((cfg, idx) => {
        if (!cfg.enabled) return '';
        const v = item.maValues[idx];
        const maTextCol = String(cfg.fontColor || '').trim() || cfg.color;
        const maFontSz = Math.max(8, Math.min(20, Number(cfg.fontSize) || 11));
        const maLbl = String(cfg.maType || 'MA').toUpperCase() === 'EMA' ? 'EMA' : 'MA';
        return `<span style="color:${maTextCol};font-size:${maFontSz}px">${maLbl}${cfg.period}:${v !== null ? fmtNum(v, dec) : '-'}</span>`;
      }).filter(Boolean);
      const fCfg = state.flagshipCfg;
      const showBestMaBadge = Boolean(
        fCfg?.enableSystem && fCfg.enableBestAutoMA && fCfg.bestMaShowLine !== false
        && item.flagship?.bestMa && Number.isFinite(item.flagship.bestMa.val)
      );
      const hasCustomPos = shouldFloatBestMaBadge(fCfg?.bestMaBadgePos);
      const maSpans = maSpansList.join('');
      const dockBestMaInLegend = showBestMaBadge && !hasCustomPos;
      if (maSpans || dockBestMaInLegend) {
        legendEl.classList.remove('hidden');
        let maBox = document.getElementById('mainLegendMaSpans');
        if (!maBox || maBox.parentElement !== legendEl) {
          maBox = document.createElement('span');
          maBox.id = 'mainLegendMaSpans';
          maBox.className = 'contents';
          legendEl.prepend(maBox);
        }
        if (state._lastMainLegendMaHtml !== maSpans) {
          state._lastMainLegendMaHtml = maSpans;
          maBox.innerHTML = maSpans;
        }
      } else {
        legendEl.classList.add('hidden');
        const maBox = document.getElementById('mainLegendMaSpans');
        if (maBox && maBox.innerHTML) maBox.innerHTML = '';
        state._lastMainLegendMaHtml = '';
      }
      let prevBmForBadge = null;
      if (showBestMaBadge && Array.isArray(state.klineData) && state.klineData.length >= 2) {
        const curFullIdx = state.klineData.lastIndexOf(item);
        if (curFullIdx > 0) {
          prevBmForBadge = state.klineData[curFullIdx - 1]?.flagship?.bestMa || null;
        }
      }
      syncBestMaFloatingBadge(showBestMaBadge ? item.flagship.bestMa : null, dec, legendEl, prevBmForBadge);
    }
  } else {
    syncBestMaFloatingBadge(null, 1, legendEl);
    const refDate = state.liveQuote?.date || state.rawDailyKlineData?.[state.rawDailyKlineData.length - 1]?.date || '';
    const dw = formatDateWithWeekday(refDate);
    if (boxEl) boxEl.textContent = dw.boxText;
    const prevC = item.prevClose || item.price;
    const isUp = item.price >= prevC;
    const cCls = isUp ? 'text-terminal-up' : 'text-terminal-down';
    const chg = item.price - prevC;
    const chgPct = prevC ? (chg / prevC) * 100 : 0;
    const dec = isGlobal ? getPriceDecimals(code, item.price) : 2;
    const unitLabel = isGlobal ? '' : (isFut ? ' 口' : ' 張');
    if (readoutEl) {
      readoutEl.innerHTML = `
        <span class="text-emerald-300 font-semibold">即時走勢</span>
        <span class="text-slate-200">${item.time}</span>
        <span class="text-slate-400">成交 <b class="${cCls}">${fmtNum(item.price, dec)}</b></span>
        <span class="text-amber-400">均價 <b>${fmtNum(item.avgPrice, dec)}</b></span>
        <span class="text-slate-400">單量 <b class="text-slate-100">${fmtNum(item.volume)}${unitLabel}</b></span>
        <b class="${cCls}">${chg > 0 ? '+' : ''}${fmtNum(chg, dec)} (${chgPct > 0 ? '+' : ''}${chgPct.toFixed(2)}%)</b>
      `;
    }
    if (legendEl) {
      legendEl.classList.remove('hidden');
      const difStr = Number.isFinite(Number(item.dif)) ? Number(item.dif).toFixed(2) : '-';
      const rsiStr = Number.isFinite(Number(item.rsi1)) ? Number(item.rsi1).toFixed(1) : '-';
      const rsiPeriod = state.subSlots.find(s => s.type === 'rsi')?.rsi1Period || 6;
      const nextIntraLegend = `
        <span class="text-sky-400">DIF:${difStr}</span>
        <span class="text-fuchsia-400">RSI${rsiPeriod}:${rsiStr}</span>
      `;
      if (state._lastIntradayLegendHtml !== nextIntraLegend) {
        state._lastIntradayLegendHtml = nextIntraLegend;
        legendEl.innerHTML = nextIntraLegend;
      }
    }
  }
}

/**
 * ============================================================================
 * 6. 右側三大法人買賣超同框圖 + 買賣超移動均線 (Canvas 繪製)
 * ============================================================================
 */
function toggleInstSeries(seriesKey) {
  state.instVisible[seriesKey] = !state.instVisible[seriesKey];
  const btn = document.getElementById(`leg-inst-${seriesKey}`);
  if (state.instVisible[seriesKey]) {
    btn.classList.remove('opacity-40');
  } else {
    btn.classList.add('opacity-40');
  }
  renderInstitutionalChart();
}

function renderInstitutionalChart() {
  const surface = initCanvas(document.getElementById('institutionalCanvas'));
  if (!surface) return;
  const { ctx, W, H } = surface;

  const maEnabled = document.getElementById('instMaEnabled').checked;
  const maPeriod = parseInt(document.getElementById('instMaPeriod').value, 10) || 5;

  if (!state.inst40Data || !state.inst40Data.length) {
    document.getElementById('instHoverBar').innerHTML = '<span class="text-terminal-muted">尚無三大法人買賣超資料</span>';
    return;
  }

  // 計算 40 日資料中的「已啟用法人合計」與其移動均線，再切片近 20 日顯示
  const fullData = state.inst40Data.map(d => {
    const activeSum =
      (state.instVisible.foreign ? d.foreign : 0) +
      (state.instVisible.trust ? d.trust : 0) +
      (state.instVisible.dealer ? d.dealer : 0);
    return { ...d, activeSum };
  });

  for (let i = 0; i < fullData.length; i++) {
    if (i >= maPeriod - 1) {
      let s = 0;
      for (let j = 0; j < maPeriod; j++) s += fullData[i - j].activeSum;
      fullData[i].maVal = s / maPeriod;
    } else {
      fullData[i].maVal = null;
    }
  }

  const data = fullData.slice(-20);

  // 計算垂直刻度最大值 (涵蓋個別法人柱高與合計均線高度)
  let maxAbs = 200;
  data.forEach(d => {
    if (state.instVisible.foreign) maxAbs = Math.max(maxAbs, Math.abs(d.foreign));
    if (state.instVisible.trust) maxAbs = Math.max(maxAbs, Math.abs(d.trust));
    if (state.instVisible.dealer) maxAbs = Math.max(maxAbs, Math.abs(d.dealer));
    if (maEnabled && d.maVal !== null) maxAbs = Math.max(maxAbs, Math.abs(d.maVal));
  });
  maxAbs *= 1.15;

  const padL = 6, padR = 46, padT = 8, padB = 16;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  if (plotW < 20 || plotH < 10) return;
  const midY = padT + plotH * 0.5;
  const getY = (val) => midY - (val / maxAbs) * (plotH * 0.5);

  // 零軸線與上下網格
  ctx.strokeStyle = '#2a3246';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, midY);
  ctx.lineTo(padL + plotW, midY);
  ctx.stroke();

  ctx.fillStyle = '#787b86';
  ctx.font = `${cPx('rightCard0', 9)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(fmtSigned(maxAbs), padL + plotW + 4, padT + 6);
  ctx.fillText('0', padL + plotW + 4, midY + 3);
  ctx.fillText(fmtSigned(-maxAbs), padL + plotW + 4, padT + plotH);

  const step = plotW / data.length;
  const activeKeys = ['foreign', 'trust', 'dealer'].filter(k => state.instVisible[k]);
  const seriesColors = { foreign: '#ef4444', trust: '#f59e0b', dealer: '#38bdf8' };

  // 繪製分組柱狀圖 (三者同時並列顯示)
  const groupW = step * 0.78;
  const subBarW = activeKeys.length > 0 ? Math.max(2, groupW / activeKeys.length) : 0;

  data.forEach((d, i) => {
    const groupStartX = padL + i * step + (step - groupW) / 2;

    // 懸停背景高亮條
    if (state.instHoverIdx === i) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(padL + i * step, padT, step, plotH);
    }

    activeKeys.forEach((key, kIdx) => {
      const val = d[key];
      const x = groupStartX + kIdx * subBarW;
      const y = getY(val);
      ctx.fillStyle = seriesColors[key];
      if (val >= 0) {
        ctx.fillRect(x, y, subBarW - 0.6, Math.max(1.2, midY - y));
      } else {
        ctx.fillRect(x, midY, subBarW - 0.6, Math.max(1.2, y - midY));
      }
    });

    // 底部日期每隔 4 天標註
    if (i % 4 === 0 || i === data.length - 1) {
      ctx.fillStyle = '#787b86';
      ctx.font = `${cPx('rightCard0', 9)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(d.date, padL + (i + 0.5) * step, H - 3);
    }
  });

  // 疊加繪製「三大法人買賣超移動均線」
  if (maEnabled) {
    ctx.beginPath();
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 2;
    let started = false;
    data.forEach((d, i) => {
      if (d.maVal === null) return;
      const x = padL + (i + 0.5) * step;
      const y = getY(d.maVal);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    // 均線節點圓點
    data.forEach((d, i) => {
      if (d.maVal === null) return;
      const x = padL + (i + 0.5) * step;
      const y = getY(d.maVal);
      ctx.beginPath();
      ctx.fillStyle = '#e879f9';
      ctx.arc(x, y, state.instHoverIdx === i ? 3.5 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // 更新頂部懸停明細列
  const hoverBar = document.getElementById('instHoverBar');
  const targetIdx = state.instHoverIdx !== null ? state.instHoverIdx : data.length - 1;
  const item = data[targetIdx];
  if (item) {
    hoverBar.innerHTML = `
      <span class="text-slate-300 font-semibold">${item.date}</span>
      <span>外:<b class="${item.foreign >= 0 ? 'text-terminal-up' : 'text-terminal-down'}">${fmtSigned(item.foreign)}</b></span>
      <span>投:<b class="${item.trust >= 0 ? 'text-terminal-up' : 'text-terminal-down'}">${fmtSigned(item.trust)}</b></span>
      <span>自:<b class="${item.dealer >= 0 ? 'text-terminal-up' : 'text-terminal-down'}">${fmtSigned(item.dealer)}</b></span>
      <span class="text-fuchsia-400">MA${maPeriod}:<b>${item.maVal !== null ? fmtSigned(item.maVal) : '-'}</b></span>
    `;
  }
}

/**
 * ============================================================================
 * 7. 信用交易 (融資/融券) 與 獲利三率 圖表繪製
 * ============================================================================
 */
function renderMarginChart() {
  const surface = initCanvas(document.getElementById('marginCanvas'));
  if (!surface) return;
  const { ctx, W, H } = surface;

  const data = state.margin20Data;
  if (!data || !data.length) return;
  const padL = 6, padR = 46, padT = 10, padB = 14;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const mVals = data.map(d => d.marginBal);
  const sVals = data.map(d => d.shortBal);
  const minM = Math.min(...mVals) * 0.96;
  const maxM = Math.max(...mVals) * 1.03;
  const minS = Math.min(...sVals) * 0.90;
  const maxS = Math.max(...sVals) * 1.08;

  const step = plotW / data.length;
  if (plotW < 20 || plotH < 10) return;
  const barW = Math.max(2, step * 0.55);

  // 融券餘額柱狀圖
  data.forEach((d, i) => {
    const x = padL + (i + 0.5) * step;
    if (state.marginHoverIdx === i) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(padL + i * step, padT, step, plotH);
    }
    const ratio = (d.shortBal - minS) / (maxS - minS || 1);
    const h = Math.max(4, ratio * plotH);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.fillRect(x - barW / 2, padT + plotH - h, barW, h);
  });

  // 融資餘額折線
  ctx.beginPath();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  data.forEach((d, i) => {
    const x = padL + (i + 0.5) * step;
    const ratio = (d.marginBal - minM) / (maxM - minM || 1);
    const y = padT + plotH - ratio * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = '#787b86';
  ctx.font = `${cPx('rightCard1', 9)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(fmtNum(maxM), padL + plotW + 4, padT + 4);
  ctx.fillText(fmtNum(minM), padL + plotW + 4, padT + plotH);

  if (state.marginHoverIdx !== null && data[state.marginHoverIdx]) {
    const item = data[state.marginHoverIdx];
    document.getElementById('marginHoverInfo').innerHTML =
      `<span class="text-white">${item.date}</span> 資:<b class="text-amber-400">${fmtNum(item.marginBal)}</b> 券:<b class="text-sky-400">${fmtNum(item.shortBal)}</b>`;
  }
}

function renderProfitabilityChart() {
  const surface = initCanvas(document.getElementById('profitCanvas'));
  if (!surface) return;
  const { ctx, W, H } = surface;

  const cfg = state.stockMeta;
  if (!cfg || !cfg.quarters || !cfg.quarters.length) return;
  const allRates = [...cfg.grossMargin, ...cfg.opMargin, ...cfg.netMargin];
  const minR = Math.max(0, Math.floor(Math.min(...allRates) * 0.85));
  const maxR = Math.ceil(Math.max(...allRates) * 1.08);

  const padL = 10, padR = 38, padT = 12, padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  ctx.strokeStyle = 'rgba(35, 41, 54, 0.75)';
  ctx.lineWidth = 1;
  ctx.font = `${cPx('rightCard2', 9)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#787b86';
  ctx.textAlign = 'left';

  for (let g = 0; g <= 2; g++) {
    const ratio = g / 2;
    const y = padT + plotH - ratio * plotH;
    const val = minR + ratio * (maxR - minR);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(`${val.toFixed(0)}%`, padL + plotW + 4, y + 3);
  }

  if (plotW < 20 || plotH < 10) return;
  const step = plotW / (cfg.quarters.length - 1);
  const getX = (i) => padL + i * step;
  const getY = (v) => padT + plotH - ((v - minR) / (maxR - minR || 1)) * plotH;

  ctx.textAlign = 'center';
  cfg.quarters.forEach((q, i) => {
    ctx.fillStyle = state.profitHoverIdx === i ? '#ffffff' : '#787b86';
    ctx.fillText(q, getX(i), H - 4);
  });

  const lines = [
    { data: cfg.grossMargin, color: '#fb7185' },
    { data: cfg.opMargin,    color: '#fbbf24' },
    { data: cfg.netMargin,   color: '#34d399' }
  ];

  lines.forEach(line => {
    ctx.beginPath();
    ctx.strokeStyle = line.color;
    ctx.lineWidth = 2;
    line.data.forEach((v, i) => {
      const x = getX(i);
      const y = getY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    line.data.forEach((v, i) => {
      const x = getX(i);
      const y = getY(v);
      ctx.beginPath();
      ctx.fillStyle = '#131722';
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 2;
      ctx.arc(x, y, state.profitHoverIdx === i ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  });

  if (state.profitHoverIdx !== null) {
    const hx = getX(state.profitHoverIdx);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, padT + plotH);
    ctx.stroke();
    ctx.restore();
  }
}


let _chartNeonTradeLampEl = null;

function getOrCreateChartNeonTradeLamp() {
  const container = document.getElementById('chartContainer');
  if (!container) return null;
  if (_chartNeonTradeLampEl && _chartNeonTradeLampEl.parentElement === container) {
    return _chartNeonTradeLampEl;
  }
  let el = document.getElementById('chartNeonTradeLamp');
  if (!el) {
    el = document.createElement('div');
    el.id = 'chartNeonTradeLamp';
    el.setAttribute('data-layout-exempt', 'true');
    el.className = 'hidden absolute z-[26] flex flex-col items-center justify-center rounded-full select-none cursor-move touch-none';
    el.innerHTML = `
      <span id="chartNeonTradeLampText" class="font-extrabold leading-none tracking-tight pointer-events-none">買</span>
      <span id="chartNeonTradeLampSub" class="text-[10px] font-mono font-bold leading-none mt-0.5 opacity-90 pointer-events-none"></span>
      <button type="button" id="chartNeonTradeLampGear" title="調整買／賣圓形霓虹燈樣式（大小／字型／顏色／外框粗細／霓虹強度）" class="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900/90 hover:bg-slate-700 border border-white/45 text-white text-[10px] flex items-center justify-center shadow cursor-pointer opacity-80 hover:opacity-100">⚙</button>
    `;
    container.appendChild(el);

    const gearBtn = el.querySelector('#chartNeonTradeLampGear');
    if (gearBtn) {
      gearBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
      gearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof openChartTradeLampSettings === 'function') openChartTradeLampSettings();
        else if (typeof openTradeSignalBadgeModal === 'function') openTradeSignalBadgeModal();
      });
    }

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof openChartTradeLampSettings === 'function') openChartTradeLampSettings();
      else if (typeof openTradeSignalBadgeModal === 'function') openTradeSignalBadgeModal();
    });

    el.addEventListener('dblclick', (e) => {
      if (e.target && e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof resetChartTradeLampPos === 'function') resetChartTradeLampPos();
    });

    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest('button')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'touch' && !e.isPrimary) return;
      e.stopPropagation();
      const cr = container.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      drag = {
        pid: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        origLeft: er.left - cr.left,
        origTop: er.top - cr.top,
        cw: cr.width,
        ch: cr.height,
        ew: er.width,
        eh: er.height,
        moved: false,
        lastPos: null,
      };
      try { el.setPointerCapture(e.pointerId); } catch (_err) {}
    });

    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pid) return;
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      e.preventDefault();
      e.stopPropagation();
      const maxX = Math.max(4, drag.cw - drag.ew - 4);
      const maxY = Math.max(4, drag.ch - drag.eh - 4);
      const nx = Math.max(4, Math.min(maxX, drag.origLeft + dx));
      const ny = Math.max(4, Math.min(maxY, drag.origTop + dy));
      el.style.left = `${Math.round(nx)}px`;
      el.style.top = `${Math.round(ny)}px`;
      drag.lastPos = {
        rx: Number(((nx - 4) / Math.max(1, maxX - 4)).toFixed(4)),
        ry: Number(((ny - 4) / Math.max(1, maxY - 4)).toFixed(4)),
      };
    });

    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.pid) return;
      const moved = drag.moved;
      const pos = drag.lastPos;
      const pid = drag.pid;
      drag = null;
      try { el.releasePointerCapture(pid); } catch (_err) {}
      if (moved && pos && typeof getChartTradeLampCfg === 'function' && typeof saveChartTradeLampCfg === 'function') {
        const cur = getChartTradeLampCfg();
        cur.pos = pos;
        saveChartTradeLampCfg(cur);
      }
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  } else if (el.parentElement !== container) {
    container.appendChild(el);
  }
  _chartNeonTradeLampEl = el;
  return el;
}

function updateChartNeonTradeLampUI(activeRelIdx = null, visibleData = null) {
  const el = getOrCreateChartNeonTradeLamp();
  if (!el) return;
  const vis = (typeof getMainChartVis === 'function') ? getMainChartVis() : (state.mainChartVis || {});
  const cfg = (typeof getChartTradeLampCfg === 'function') ? getChartTradeLampCfg() : (state.chartTradeLampCfg || null);
  if (!cfg || cfg.enabled === false || vis.tradeLamp === false || state.chartMode !== 'kline') {
    el.classList.remove('chart-trade-lamp-blink');
    el.classList.add('hidden');
    return;
  }

  const arr = state.klineData || [];
  let fullIdx = arr.length - 1;
  if (typeof resolveActiveKlineFullIndex === 'function') {
    const rIdx = resolveActiveKlineFullIndex();
    if (rIdx >= 0) fullIdx = rIdx;
  } else if (activeRelIdx !== null && visibleData && visibleData.length) {
    const startIdx = Math.max(0, state.viewEndIndex - visibleData.length);
    fullIdx = Math.max(0, Math.min(arr.length - 1, startIdx + activeRelIdx));
  }

  const decRes = (fullIdx >= 0 && typeof computeTradeSignalDecisionAt === 'function')
    ? computeTradeSignalDecisionAt(fullIdx)
    : null;
  const score = Number(decRes?.score);
  const key = decRes?.key || 'watch';
  const minBuySc = Number.isFinite(Number(cfg.minBuyScore)) ? Number(cfg.minBuyScore) : 60;
  const maxSellSc = Number.isFinite(Number(cfg.maxSellScore)) ? Number(cfg.maxSellScore) : 50;

  const isKdBearishDownAt = (barArr, barIdx) => {
    if (!Array.isArray(barArr) || barIdx < 1 || barIdx >= barArr.length) return false;
    const slots = Array.isArray(state.subSlots) ? state.subSlots : [];
    const kdSlotIdx = slots.findIndex(s => s && s.enabled !== false && s.type === 'kd_st_filter');
    if (kdSlotIdx < 0) return false;
    const curKd = barArr[barIdx]?.subData?.[kdSlotIdx];
    const prevKd = barArr[barIdx - 1]?.subData?.[kdSlotIdx];
    if (!curKd || !prevKd) return false;
    const kNow = Number(curKd.k), dNow = Number(curKd.d);
    const kPrev = Number(prevKd.k), dPrev = Number(prevKd.d);
    if (![kNow, dNow, kPrev, dPrev].every(Number.isFinite)) return false;
    return (kNow < dNow && kNow < kPrev && dNow < dPrev) || (kNow < 50);
  };

  const scoreGradeLabel = String(decRes?.scoreGradeLabel || '');
  const stratTag = String(decRes?.strategyTag || '');
  const isReduceBlocked = scoreGradeLabel === '多方觀察減碼' || scoreGradeLabel === '多方減碼';
  const isStrategyBlocked = stratTag === '動能待正' || stratTag === '濾網';
  const isKdBearDown = isKdBearishDownAt(arr, fullIdx);
  const allowWatchBuy = cfg.includeWatchInBuy !== false;
  const isWatchBuy = !isStrategyBlocked && !isKdBearDown && allowWatchBuy && key === 'watch' && Number.isFinite(score) && score >= minBuySc;
  const isReboundBuy = !isKdBearDown && key === 'rebound' && Number.isFinite(score) && score >= minBuySc;

  let lampState = 'idle'; // 'buy' | 'sell' | 'idle'
  if (!isReduceBlocked && !isStrategyBlocked && !isKdBearDown && cfg.showBuy !== false && (key === 'buy' || isReboundBuy || isWatchBuy || (decRes?.posInfo?.inPos && Number.isFinite(score) && score >= minBuySc))) {
    if (Number.isFinite(score) ? score >= minBuySc : key === 'buy') {
      lampState = 'buy';
    }
  } else if (cfg.showSell !== false && (['sell', 'clear'].includes(key) || decRes?.posInfo?.exited)) {
    if (!Number.isFinite(score) || score <= maxSellSc || ['sell', 'clear'].includes(key)) {
      lampState = 'sell';
    }
  }

  const isMinuteTf = state.chartMode === 'kline' && String(state.klineTimeframe || '').endsWith('m');
  const blinkEnabled = cfg.intradayBuyBlinkEnabled !== false;
  const blinkFreq = Math.max(0.3, Math.min(5.0, Number(cfg.intradayBuyBlinkFreq) || 1.2));
  const shouldBlink = Boolean(
    blinkEnabled &&
    isMinuteTf &&
    lampState === 'buy' &&
    (key === 'buy' || key === 'rebound')
  );

  if (state.currentStockId && state.klineLoadedStockId === state.currentStockId && arr.length) {
    const tfKey = state.klineTimeframe || '1D';
    const lastIdx = arr.length - 1;
    let liveDecRes = decRes;
    let liveKey = key;
    let liveScore = score;
    let liveGrade = scoreGradeLabel;
    let liveStrat = stratTag;
    let liveKdBearDown = isKdBearDown;
    let liveLampState = lampState;
    let liveBlink = shouldBlink;
    if (fullIdx !== lastIdx && typeof computeTradeSignalDecisionAt === 'function') {
      liveDecRes = computeTradeSignalDecisionAt(lastIdx);
      if (liveDecRes) {
        liveScore = Number(liveDecRes.score);
        liveKey = liveDecRes.key || 'watch';
        liveGrade = String(liveDecRes.scoreGradeLabel || '');
        liveStrat = String(liveDecRes.strategyTag || '');
        liveKdBearDown = isKdBearishDownAt(arr, lastIdx);
        const lRedBlk = liveGrade === '多方觀察減碼' || liveGrade === '多方減碼';
        const lStrBlk = liveStrat === '動能待正' || liveStrat === '濾網';
        const lWatchBuy = !lStrBlk && !liveKdBearDown && allowWatchBuy && liveKey === 'watch' && Number.isFinite(liveScore) && liveScore >= minBuySc;
        const lRebBuy = !liveKdBearDown && liveKey === 'rebound' && Number.isFinite(liveScore) && liveScore >= minBuySc;
        liveLampState = 'idle';
        if (!lRedBlk && !lStrBlk && !liveKdBearDown && cfg.showBuy !== false && (liveKey === 'buy' || lRebBuy || lWatchBuy || (liveDecRes.posInfo?.inPos && Number.isFinite(liveScore) && liveScore >= minBuySc))) {
          if (Number.isFinite(liveScore) ? liveScore >= minBuySc : liveKey === 'buy') liveLampState = 'buy';
        } else if (cfg.showSell !== false && (['sell', 'clear'].includes(liveKey) || liveDecRes.posInfo?.exited)) {
          if (!Number.isFinite(liveScore) || liveScore <= maxSellSc || ['sell', 'clear'].includes(liveKey)) liveLampState = 'sell';
        }
        liveBlink = Boolean(blinkEnabled && isMinuteTf && liveLampState === 'buy' && (liveKey === 'buy' || liveKey === 'rebound'));
      }
    }
    if (liveDecRes) {
      const livePayload = {
        key: liveKey,
        score: liveScore,
        scoreGradeLabel: liveGrade,
        strategyTag: liveStrat,
        kdBearDown: liveKdBearDown,
        lampState: liveLampState,
        shouldBlink: liveBlink,
      };
      if (typeof isSplitChildWindow === 'function' && isSplitChildWindow()) {
        try {
          const origin = (typeof SPLIT_MSG_ORIGIN !== 'undefined') ? SPLIT_MSG_ORIGIN : window.location.origin;
          window.parent?.postMessage({
            type: 'SPLIT_CHILD_TRADE_DECISION',
            paneId: window.__SPLIT_PANE_ID || '',
            stockId: state.currentStockId,
            timeframe: tfKey,
            decision: livePayload,
          }, origin);
        } catch (_e) {}
      } else {
        state._liveTradeDecisionByCode = state._liveTradeDecisionByCode || {};
        state._liveTradeDecisionByCode[`${state.currentStockId}|${tfKey}`] = livePayload;
        if (typeof syncScreenerDotForStock === 'function') {
          syncScreenerDotForStock(state.currentStockId);
        }
      }
    }
  }

  if (lampState === 'idle' && cfg.hideWhenIdle) {
    el.classList.remove('chart-trade-lamp-blink');
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');

  const container = document.getElementById('chartContainer');
  const cw = container?.clientWidth || 800;
  const ch = container?.clientHeight || 500;
  const sz = Math.max(36, Math.min(150, Number(cfg.size) || 72));
  const fs = Math.max(10, Math.min(52, Number(cfg.fontSize) || 28));
  const bw = Math.max(1, Math.min(12, Number(cfg.borderWidth) || 5));
  const gPct = Math.max(0, Math.min(100, Number(cfg.glowIntensity ?? 95)));
  const bgOp = Math.max(0.2, Math.min(1, Number(cfg.bgOpacity ?? 0.88)));

  let label, bgCol, borderCol, textCol, gEff;
  if (lampState === 'buy') {
    label = cfg.buyText || '買';
    bgCol = cfg.buyBgColor || '#dc2626';
    borderCol = cfg.buyBorderColor || '#ffffff';
    textCol = cfg.buyTextColor || '#ffffff';
    gEff = (gPct / 100) * (0.85 + bw * 0.08);
  } else if (lampState === 'sell') {
    label = cfg.sellText || '賣';
    bgCol = cfg.sellBgColor || '#16a34a';
    borderCol = cfg.sellBorderColor || '#ffffff';
    textCol = cfg.sellTextColor || '#ffffff';
    gEff = (gPct / 100) * (0.85 + bw * 0.08);
  } else {
    label = cfg.idleText || '觀';
    bgCol = '#334155';
    borderCol = '#94a3b8';
    textCol = '#cbd5e1';
    gEff = (gPct / 100) * 0.22;
  }

  const subTxt = (cfg.showScore && Number.isFinite(score)) ? `${Math.round(score)}分` : '';
  const fontFam = ['sans', 'mono', 'serif'].includes(cfg.fontFamily) ? cfg.fontFamily : 'sans';
  const posRx = cfg.pos ? cfg.pos.rx : 0.84;
  const posRy = cfg.pos ? cfg.pos.ry : 0.08;
  const renderSig = [
    lampState, label, subTxt, bgCol, borderCol, textCol, fontFam,
    sz, fs, bw, gPct, bgOp, posRx, posRy, cw, ch,
    shouldBlink ? `B:${blinkFreq.toFixed(1)}` : 'N',
  ].join('|');
  if (el._lastSig === renderSig) return;
  el._lastSig = renderSig;

  const hexRgba = (hex, a) => {
    if (typeof hexToRgbaSafe === 'function') return hexToRgbaSafe(hex, a);
    const h = String(hex || '#ffffff').replace('#', '');
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return `rgba(${r},${g},${b},${a})`;
  };

  el.style.width = `${sz}px`;
  el.style.height = `${sz}px`;
  el.style.backgroundColor = hexRgba(bgCol, lampState === 'idle' ? Math.min(bgOp, 0.55) : bgOp);
  el.style.backgroundImage = 'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0.08) 46%, rgba(0,0,0,0.22) 100%)';
  el.style.backdropFilter = 'none';
  el.style.color = textCol;
  el.style.borderWidth = `${bw}px`;
  el.style.borderStyle = 'solid';
  el.style.borderColor = hexRgba(borderCol, lampState === 'idle' ? 0.5 : 0.94);
  el.style.boxShadow = gEff > 0.01
    ? [
        `0 0 ${Math.round(5 + 4 * gEff)}px ${hexRgba(borderCol, Math.min(1, 0.94 * gEff))}`,
        `0 0 ${Math.round(14 + 12 * gEff)}px ${hexRgba(borderCol, Math.min(1, 0.72 * gEff))}`,
        `0 0 ${Math.round(26 + 20 * gEff)}px ${hexRgba(bgCol, Math.min(1, 0.55 * gEff))}`,
        `inset 0 0 ${Math.round(6 + 8 * gEff)}px ${hexRgba(borderCol, Math.min(1, 0.72 * gEff))}`,
        `inset 0 0 ${Math.round(14 + 12 * gEff)}px ${hexRgba(borderCol, Math.min(1, 0.34 * gEff))}`,
        '0 6px 18px rgba(0,0,0,0.52)',
      ].join(', ')
    : '0 4px 14px rgba(0,0,0,0.45)';

  const txtEl = el.querySelector('#chartNeonTradeLampText');
  const subEl = el.querySelector('#chartNeonTradeLampSub');
  if (txtEl) {
    txtEl.textContent = label;
    txtEl.style.fontFamily = fontFam === 'mono'
      ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
      : (fontFam === 'serif'
        ? '"Noto Serif TC", Georgia, serif'
        : '"Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif');
    txtEl.style.fontSize = `${fs}px`;
    txtEl.style.color = textCol;
    txtEl.style.textShadow = lampState === 'idle' ? 'none' : '0 2px 6px rgba(0,0,0,0.55)';
  }
  if (subEl) {
    subEl.textContent = subTxt;
    subEl.style.fontSize = `${Math.max(9, Math.round(fs * 0.36))}px`;
    subEl.classList.toggle('hidden', !subTxt);
  }

  const maxX = Math.max(4, cw - sz - 4);
  const maxY = Math.max(4, ch - sz - 4);
  const lx = Math.round(4 + Math.max(0, Math.min(1, posRx)) * Math.max(0, maxX - 4));
  const ly = Math.round(4 + Math.max(0, Math.min(1, posRy)) * Math.max(0, maxY - 4));
  el.style.left = `${lx}px`;
  el.style.top = `${ly}px`;

  if (shouldBlink) {
    el.style.setProperty('--lamp-blink-duration', `${(1 / blinkFreq).toFixed(3)}s`);
    el.classList.add('chart-trade-lamp-blink');
  } else {
    el.classList.remove('chart-trade-lamp-blink');
    el.style.removeProperty('--lamp-blink-duration');
  }

  const stateName = lampState === 'buy' ? '最佳買點亮燈' : (lampState === 'sell' ? '最佳賣點亮燈' : (isKdBearDown ? '排除買進(KD空頭下彎·K<D同步向下或K<50)' : (isStrategyBlocked ? `策略過濾(${stratTag})` : (isReduceBlocked ? `排除買進(${scoreGradeLabel})` : '觀望待機'))));
  const blinkHint = shouldBlink ? ` · ⚡ 分K「${key === 'rebound' ? '反彈' : '買進'}」閃爍提醒中 (${blinkFreq.toFixed(1)}次/秒)` : '';
  el.title = `【${stateName}】綜合評分 ${Number.isFinite(score) ? Math.round(score) : '-'} 分${scoreGradeLabel ? `(${scoreGradeLabel})` : ''}${blinkHint} · ${decRes?.reason || ''}\n直接左鍵拖曳可自由移動於 K 線圖空白處 · 雙擊還原預設位置 · 右鍵或點 ⚙ 更改樣式`;
}

function renderRightIntradayChart() {
  if (state.instCardMode === 'institutional') return;
  const canvas = document.getElementById('rightIntradayCanvas');
  if (!canvas) return;
  const parent = canvas.parentElement;
  const rect = parent ? parent.getBoundingClientRect() : null;
  if (!rect || rect.width < 40 || rect.height < 40) return;

  const dpr = window.devicePixelRatio || 1;
  const W = Math.floor(rect.width), H = Math.floor(rect.height);
  if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const meta = state.stockMeta || { code: state.currentStockId, name: '', sector: '' };
  const titleEl = document.getElementById('rightIntradayTitle');
  if (titleEl) titleEl.textContent = `${meta.code} ${meta.name || ''} 即時走勢`;

  const arr = state.intradayData || [];
  const q = state.liveQuote;
  const lastBar = state.klineData[state.klineData.length - 1];
  const prevClose = q?.prevClose || arr[0]?.prevClose || lastBar?.prevClose || lastBar?.close || 0;
  const mCodeU = String(meta.code || '').toUpperCase();
  const isGlobalChart = !['TAIEX', 'TPEX', '^TWII'].includes(mCodeU) && ((meta.sector || '').includes('國際') || !!GLOBAL_QUOTES_META[meta.code] || mCodeU.startsWith('^') || mCodeU.includes('=') || mCodeU.includes('-USD'));
  const gDec = isGlobalChart ? getPriceDecimals(meta.code, prevClose) : (prevClose >= 1000 ? 0 : 2);
  const lastPt = arr[arr.length - 1];
  const badgeEl = document.getElementById('rightIntradayBadge');
  const hoverIdx = (state.rightIntradayHoverIdx !== null && arr[state.rightIntradayHoverIdx]) ? state.rightIntradayHoverIdx : -1;
  const hoverPt = hoverIdx >= 0 ? arr[hoverIdx] : null;
  if (badgeEl) {
    if (hoverPt) {
      badgeEl.textContent = `${hoverPt.time} 價:${fmtNum(hoverPt.price, gDec)} 均:${fmtNum(hoverPt.avgPrice, gDec)} 量:${fmtNum(hoverPt.volume)}`;
    } else {
      const avgP = lastPt?.avgPrice;
      badgeEl.textContent = avgP ? `均價 ${fmtNum(avgP, gDec)}` : '等待即時走勢';
    }
  }

  // 內外盤統計 (優先使用即時逐筆累計，若尚未累積則由分時 K 棒漲跌量統計)
  let innerV = state.innerOuter.inner || 0;
  let outerV = state.innerOuter.outer || 0;
  if (innerV + outerV === 0 && arr.length) {
    for (let i = 0; i < arr.length; i++) {
      const curP = arr[i].price;
      const prevP = i > 0 ? arr[i - 1].price : prevClose;
      if (curP >= prevP) outerV += (arr[i].volume || 0);
      else innerV += (arr[i].volume || 0);
    }
  }
  const totIO = innerV + outerV;
  const innerPct = totIO > 0 ? (innerV / totIO) * 100 : 50;
  const outerPct = totIO > 0 ? (100 - innerPct) : 50;
  const inTxt = document.getElementById('innerPctText');
  const outTxt = document.getElementById('outerPctText');
  const inBar = document.getElementById('innerBarFill');
  const outBar = document.getElementById('outerBarFill');
  if (inTxt) inTxt.textContent = `內 ${innerPct.toFixed(1)}%`;
  if (outTxt) outTxt.textContent = `外 ${outerPct.toFixed(1)}%`;
  if (inBar) inBar.style.width = `${innerPct.toFixed(1)}%`;
  if (outBar) outBar.style.width = `${outerPct.toFixed(1)}%`;

  if (!arr.length || !prevClose) {
    ctx.fillStyle = '#64748b';
    ctx.font = '11px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('尚無盤中即時分時資料', W / 2, H / 2);
    return;
  }

  let maxDiff = 0, hiVal = -Infinity, loVal = Infinity, hiIdx = 0, loIdx = 0, maxVol = 1;
  let cumOut = 0, cumIn = 0;
  const ioSeries = arr.map((d, idx) => {
    const p = Number(d.price) || prevClose;
    const ap = (d.avgPrice && Math.abs(d.avgPrice - prevClose) < prevClose * 0.25) ? Number(d.avgPrice) : p;
    maxDiff = Math.max(maxDiff, Math.abs(p - prevClose), Math.abs(ap - prevClose));
    if (p > hiVal) { hiVal = p; hiIdx = idx; }
    if (p < loVal) { loVal = p; loIdx = idx; }
    maxVol = Math.max(maxVol, d.volume || 0);
    const prevP = idx > 0 ? arr[idx - 1].price : prevClose;
    if (p >= prevP) cumOut += (d.volume || 0);
    else cumIn += (d.volume || 0);
    return { time: d.time, outV: cumOut, inV: cumIn };
  });
  let maxIO = 1;
  ioSeries.forEach(pt => { maxIO = Math.max(maxIO, pt.outV, pt.inV); });

  const isIdxChart = ['TAIEX', 'TPEX', '^TWII'].includes(mCodeU) || (meta.sector || '').includes('指數');
  const isFutChart = !isGlobalChart && !isIdxChart && (String(meta.code || '').includes('*') || mCodeU.startsWith('FITX') || (meta.sector || '').includes('期貨'));
  const useTw10PctLimit = !isGlobalChart && !isFutChart && !isIdxChart && prevClose > 0;
  const basePadL = (prevClose >= 10000 || gDec >= 3) ? 52 : 44;
  const axisFontPx = cPx('rightCard1', 9);
  ctx.font = `${axisFontPx}px "JetBrains Mono", monospace`;
  const maxAxisLabelW = Math.max(
    ctx.measureText(fmtNum(maxVol)).width,
    ctx.measureText(fmtNum(maxIO)).width,
    ctx.measureText(fmtNum(prevClose * 1.1, gDec)).width
  );
  const padL = Math.min(Math.floor(W * 0.30), Math.max(basePadL, Math.ceil(maxAxisLabelW) + (useTw10PctLimit ? 12 : 8)));
  const padR = 10, padT = 8, padB = 16;
  const plotW = Math.max(30, W - padL - padR);
  const totalH = Math.max(60, H - padT - padB);
  const priceH = Math.floor(totalH * 0.56);
  const volTop = padT + priceH + 2;
  const volH = Math.floor(totalH * 0.22);
  const ioTop = volTop + volH + 2;
  const ioH = Math.max(18, totalH - priceH - volH - 4);

  // X 軸：台股現貨 (09:00-13:30) / 期貨日盤 (08:45-13:45) / 期貨夜盤 (15:00-05:00) / 國際商品等距鋪滿
  const isNightSession = !isGlobalChart && arr.some(d => {
    const hh = parseInt(String(d.time || '09').slice(0, 2), 10);
    return hh >= 15 || hh < 6;
  });
  const dayStartMin = isFutChart ? 525 : 540;
  const axisSpan = isNightSession ? 840 : (isFutChart ? 300 : 270);
  const getTimeMin = (tStr) => {
    const parts = String(tStr || (isFutChart ? '08:45' : '09:00')).split(':');
    const totalM = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
    if (isNightSession) {
      const offset = totalM >= 900 ? (totalM - 900) : (totalM + 540);
      return Math.max(0, Math.min(840, offset));
    }
    return Math.max(0, Math.min(axisSpan, totalM - dayStartMin));
  };
  const getXByTime = (tStr) => padL + (getTimeMin(tStr) / axisSpan) * plotW;
  const getX = (i) => isGlobalChart
    ? (padL + ((arr.length > 1 ? i / (arr.length - 1) : 0.5) * plotW))
    : getXByTime(arr[i]?.time);
  if (useTw10PctLimit) {
    // 依台股升降單位計算實際漲停／跌停價，預設呈現完整 ±10% 區間（比照 XQ 即時走勢）
    const isEtfCode = mCodeU.startsWith('00');
    const twTick = (p) => isEtfCode ? (p < 50 ? 0.01 : 0.05) : (p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5);
    const rawUp = prevClose * 1.10;
    const rawDn = prevClose * 0.90;
    const upTick = twTick(rawUp);
    const dnTick = twTick(rawDn);
    const limUp = Math.floor(rawUp / upTick + 1e-9) * upTick;
    const limDn = Math.ceil(rawDn / dnTick - 1e-9) * dnTick;
    const limDiff = Math.max(Math.abs(limUp - prevClose), Math.abs(prevClose - limDn), prevClose * 0.099);
    maxDiff = Math.max(limDiff, maxDiff * 1.02);
  } else {
    maxDiff = Math.max(maxDiff * 1.12, prevClose * 0.012);
  }
  const minP = prevClose - maxDiff, maxP = prevClose + maxDiff;
  const getY = (v) => padT + priceH - ((v - minP) / (maxP - minP)) * priceH;

  // 外框與分隔線
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, priceH);
  ctx.strokeRect(padL, volTop, plotW, volH);
  ctx.strokeRect(padL, ioTop, plotW, ioH);

  // 垂直時間網格 (現貨 9~13:30 / 期貨日盤 8:45~13:45 / 期貨夜盤 15~05:00 / 國際商品依樣本時間分佈)
  const timeMarks = isGlobalChart
    ? [0, 0.25, 0.5, 0.75, 1].map(r => {
        const idx = Math.min(arr.length - 1, Math.max(0, Math.round(r * (arr.length - 1))));
        return { ratio: r, label: arr[idx]?.time || '' };
      })
    : (isNightSession ? [
        { min: 0, label: '15' },
        { min: 180, label: '18' },
        { min: 300, label: '20' },
        { min: 420, label: '22' },
        { min: 540, label: '00' },
        { min: 660, label: '02' },
        { min: 840, label: '05:00' },
      ] : (isFutChart ? [
        { min: 0, label: '8:45' },
        { min: 75, label: '10' },
        { min: 135, label: '11' },
        { min: 195, label: '12' },
        { min: 300, label: '13:45' },
      ] : [
        { min: 0, label: '9' },
        { min: 60, label: '10' },
        { min: 120, label: '11' },
        { min: 180, label: '12' },
        { min: 270, label: '13:30' },
      ]));
  ctx.font = `bold ${cPx('rightCard1', 10)}px "JetBrains Mono", monospace`;
  timeMarks.forEach((tm, idx) => {
    const tx = padL + (tm.ratio !== undefined ? tm.ratio : (tm.min / axisSpan)) * plotW;
    if (idx > 0 && idx < timeMarks.length - 1) {
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
      ctx.beginPath();
      ctx.moveTo(tx, padT);
      ctx.lineTo(tx, ioTop + ioH);
      ctx.stroke();
    }
    ctx.fillStyle = '#facc15';
    ctx.textAlign = idx === 0 ? 'left' : (idx === timeMarks.length - 1 ? 'right' : 'center');
    ctx.fillText(tm.label, tx, H - 3);
  });

  // 上區：價格水平網格 + 左軸價位 (台股 ±10% 7 刻度，頂部漲停紅底白字、底部跌停綠底白字)
  ctx.textAlign = 'right';
  const pSteps = useTw10PctLimit ? 6 : 4;
  for (let s = 0; s <= pSteps; s++) {
    const ratio = s / pSteps;
    const y = padT + priceH - ratio * priceH;
    const val = minP + ratio * (maxP - minP);
    if (s > 0 && s < pSteps) {
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
    }
    const labelStr = fmtNum(val, gDec);
    if (useTw10PctLimit && (s === pSteps || s === 0)) {
      ctx.font = `bold ${axisFontPx}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(labelStr).width;
      const boxW = Math.min(padL - 3, Math.ceil(tw) + 6);
      const boxH = axisFontPx + 4;
      const boxX = padL - 2 - boxW;
      const boxY = s === pSteps ? padT : (padT + priceH - boxH);
      ctx.fillStyle = s === pSteps ? '#ef4444' : '#16a34a';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(labelStr, padL - 5, boxY + boxH - 3);
    } else if (useTw10PctLimit && s === pSteps / 2) {
      ctx.font = `bold ${axisFontPx}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(labelStr, padL - 4, y + 3);
    } else {
      ctx.font = `${axisFontPx}px "JetBrains Mono", monospace`;
      ctx.fillStyle = val > prevClose + 1e-6 ? '#ef4444' : (val < prevClose - 1e-6 ? '#22c55e' : '#cbd5e1');
      const lblY = s === 0 ? (y - 2) : (s === pSteps ? (y + 8) : (y + 3));
      ctx.fillText(labelStr, padL - 4, lblY);
    }
  }

  // 昨收基準線 (白線)
  const yPrev = getY(prevClose);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padL, yPrev); ctx.lineTo(padL + plotW, yPrev); ctx.stroke();

  // 成交價線 (黃線) 與均價線 (綠線)
  drawSmoothLineFn(ctx, arr, getX, getY, d => (d.avgPrice && Math.abs(d.avgPrice - prevClose) < prevClose * 0.25) ? d.avgPrice : d.price, '#22c55e', 1.15);
  drawSmoothLineFn(ctx, arr, getX, getY, d => d.price, '#facc15', 1.65);
  if (arr.length === 1) {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(getX(0), getY(arr[0].price), 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 最高 / 最低箭頭標註 (紅最高 / 青藍最低，避開左軸刻度並加淡底墊防重疊)
  const drawExtremeLabel = (txt, rawX, rawY, col, alignRight) => {
    ctx.font = `bold ${cPx('rightCard1', 9)}px "JetBrains Mono", monospace`;
    const tw = ctx.measureText(txt).width;
    const minX = padL + 6;
    const maxX = padL + plotW - 4;
    let drawX = Math.max(minX, Math.min(maxX, rawX));
    if (!alignRight && drawX + tw > maxX) drawX = Math.max(minX, maxX - tw);
    if (alignRight && drawX - tw < minX) drawX = Math.min(maxX, minX + tw);
    const boxX = alignRight ? (drawX - tw - 2) : (drawX - 2);
    ctx.fillStyle = 'rgba(9, 13, 20, 0.78)';
    ctx.fillRect(boxX, rawY - 8.5, tw + 4, 11);
    ctx.fillStyle = col;
    ctx.textAlign = alignRight ? 'right' : 'left';
    ctx.fillText(txt, drawX, rawY);
  };
  const hx = getX(hiIdx), hy = Math.max(padT + 10, getY(hiVal) - 2);
  drawExtremeLabel(`${fmtNum(hiVal, 2)}→`, hx + 4, hy, '#ef4444', hx > padL + plotW * 0.55);

  const lx = getX(loIdx), ly = Math.min(padT + priceH - 2, getY(loVal) + 9);
  drawExtremeLabel(`←${fmtNum(loVal, 2)}`, lx + 4, ly, '#38bdf8', lx > padL + plotW * 0.65);

  // 中區：分時量柱 (亮紫紅色) + 左軸量刻度
  const bw = Math.max(1.2, Math.min(3.5, plotW / 270 * 1.4));
  ctx.fillStyle = '#e800e8';
  arr.forEach((d, i) => {
    const vh = ((d.volume || 0) / maxVol) * (volH - 4);
    ctx.fillRect(getX(i) - bw / 2, volTop + volH - vh, bw, Math.max(1, vh));
  });
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `${cPx('rightCard1', 9)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.fillText(fmtNum(maxVol), padL - 4, volTop + 9);
  ctx.fillText('0', padL - 4, volTop + volH - 1);

  // 下區：內外盤累計量線 (紅外盤 / 綠內盤)
  const getIOY = (v) => ioTop + ioH - 2 - (v / maxIO) * (ioH - 12);
  drawSmoothLineFn(ctx, ioSeries, i => getX(i), getIOY, d => d.outV, '#ef4444', 1.25);
  drawSmoothLineFn(ctx, ioSeries, i => getX(i), getIOY, d => d.inV, '#22c55e', 1.25);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `${cPx('rightCard1', 9)}px "Noto Sans TC", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('內外盤量線', padL + 4, ioTop + 10);
  ctx.font = `${cPx('rightCard1', 9)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.fillText(fmtNum(maxIO), padL - 4, ioTop + 9);
  ctx.fillText('0', padL - 4, ioTop + ioH - 1);

  // 十字查價線 (貫穿走勢、分時量、內外盤三區)
  if (hoverPt) {
    const cx = isGlobalChart ? getX(hoverIdx) : getXByTime(hoverPt.time);
    const cy = getY(hoverPt.price);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, ioTop + ioH);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(padL, cy);
    ctx.lineTo(padL + plotW, cy);
    ctx.stroke();
    ctx.restore();

    // 左軸價位標籤
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(1, cy - 7, padL - 3, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(fmtNum(hoverPt.price, gDec), padL - 4, cy + 3);

    // 底軸時間標籤
    const tx = Math.max(padL + 18, Math.min(padL + plotW - 18, cx));
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(tx - 18, ioTop + ioH + 1, 36, 13);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(hoverPt.time, tx, ioTop + ioH + 10);
  }
}

function patchRightQuoteBidAsk(q) {
  if (state.instCardMode === 'institutional' || !q) return;
  const summaryEl = document.getElementById('rightQuoteSummaryGrid');
  if (!summaryEl || summaryEl.dataset.rqsBuilt !== '1') return;
  const dec = getPriceDecimals(state.currentStockId, q.price ?? q.prevClose);
  const bidEl = summaryEl.querySelector('[data-rqs="bid"]');
  const askEl = summaryEl.querySelector('[data-rqs="ask"]');
  const bidTxt = q.bid != null ? fmtNum(q.bid, dec) : '-';
  const askTxt = q.ask != null ? fmtNum(q.ask, dec) : '-';
  if (bidEl && bidEl.textContent !== bidTxt) bidEl.textContent = bidTxt;
  if (askEl && askEl.textContent !== askTxt) askEl.textContent = askTxt;
}

function renderRightTickTape() {
  if (state.instCardMode === 'institutional') return;
  const summaryEl = document.getElementById('rightQuoteSummaryGrid');
  const listEl = document.getElementById('rightTickTapeList');
  const timeEl = document.getElementById('rightTapeTime');
  if (!summaryEl || !listEl) return;

  const q = state.liveQuote;
  const lastBar = state.klineData[state.klineData.length - 1];
  const p = q ? q.price : lastBar?.close;
  const pc = q ? q.prevClose : lastBar?.prevClose;
  const o = q ? q.open : lastBar?.open;
  const h = q ? q.high : lastBar?.high;
  const l = q ? q.low : lastBar?.low;
  const v = q ? q.volume : lastBar?.volume;
  const chg = (p != null && pc) ? (p - pc) : null;
  const pct = (chg != null && pc) ? (chg / pc) * 100 : null;
  const cls = (val) => (val != null && pc) ? (val > pc ? 'text-terminal-up' : (val < pc ? 'text-terminal-down' : 'text-slate-200')) : 'text-slate-200';
  const chgCls = chg != null ? (chg > 0 ? 'text-terminal-up' : (chg < 0 ? 'text-terminal-down' : 'text-slate-200')) : 'text-slate-200';
  const avgP = state.intradayData[state.intradayData.length - 1]?.avgPrice;

  const nextTimeStr = q?.time || lastBar?.date || '--:--:--';
  if (timeEl && timeEl.textContent !== nextTimeStr) timeEl.textContent = nextTimeStr;
  const dec = getPriceDecimals(state.currentStockId, p ?? pc);
  if (summaryEl.dataset.rqsBuilt !== '1') {
    const mkRow = (key, label) => `<div class="flex items-center justify-between"><span class="text-terminal-muted">${label}</span><span data-rqs="${key}">-</span></div>`;
    summaryEl.innerHTML = [
      mkRow('price', '成交'),
      mkRow('chg', '漲跌'),
      mkRow('pct', '漲幅'),
      mkRow('avg', '均價'),
      mkRow('high', '最高'),
      mkRow('low', '最低'),
      mkRow('open', '開盤'),
      mkRow('prev', '昨收'),
      mkRow('bid', '買價'),
      mkRow('ask', '賣價'),
    ].join('');
    summaryEl.dataset.rqsBuilt = '1';
  }
  const setCell = (key, text, className) => {
    const el = summaryEl.querySelector(`[data-rqs="${key}"]`);
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    if (el.className !== className) el.className = className;
  };
  setCell('price', fmtNum(p, dec), `${cls(p)} font-bold`);
  setCell('chg', chg != null ? (chg > 0 ? '▲' : (chg < 0 ? '▼' : '')) + fmtNum(chg, dec) : '-', chgCls);
  setCell('pct', pct != null ? (pct > 0 ? '+' : '') + pct.toFixed(2) + '%' : '-', chgCls);
  setCell('avg', avgP ? fmtNum(avgP, dec) : '-', 'text-amber-300');
  setCell('high', fmtNum(h, dec), cls(h));
  setCell('low', fmtNum(l, dec), cls(l));
  setCell('open', fmtNum(o, dec), cls(o));
  setCell('prev', fmtNum(pc, dec), 'text-slate-300');
  setCell('bid', q?.bid != null ? fmtNum(q.bid, dec) : '-', 'text-terminal-down');
  setCell('ask', q?.ask != null ? fmtNum(q.ask, dec) : '-', 'text-terminal-up');

  let rows = state.tickTape;
  if (!rows.length && state.intradayData.length) {
    rows = state.intradayData.slice(-30).reverse().map((b, idx, src) => {
      const prevP = idx < src.length - 1 ? src[idx + 1].price : (pc || b.price);
      const side = b.price > prevP ? 'outer' : (b.price < prevP ? 'inner' : 'mid');
      return { time: b.time, price: b.price, prevClose: pc, deltaVol: b.volume, totalVol: v || b.volume, side };
    });
  }
  const tapeSig = rows.length
    ? `${state.currentStockId}|${rows.length}|${rows[0].time}|${rows[0].price}|${rows[0].deltaVol}|${rows[0].totalVol}`
    : `${state.currentStockId}|empty`;
  if (state._lastRightTickTapeSig === tapeSig) return;
  state._lastRightTickTapeSig = tapeSig;

  if (!rows.length) {
    listEl.innerHTML = '<div class="text-center text-terminal-muted py-4 text-[11px]">等待即時成交明細...</div>';
    return;
  }
  listEl.innerHTML = rows.map(r => {
    const pCls = cls(r.price);
    const vCls = r.side === 'outer' ? 'text-terminal-up' : (r.side === 'inner' ? 'text-terminal-down' : 'text-slate-300');
    return `
      <div class="grid grid-cols-4 py-0.5 items-center">
        <span class="text-slate-400">${r.time}</span>
        <span class="text-right font-semibold ${pCls}">${fmtNum(r.price, dec)}</span>
        <span class="text-right ${vCls}">${fmtNum(r.deltaVol)}</span>
        <span class="text-right text-slate-300">${fmtNum(r.totalVol)}</span>
      </div>`;
  }).join('');
}

function renderAllCharts() {
  renderMainFinancialChart();
  renderInstitutionalChart();
  renderMarginChart();
  renderProfitabilityChart();
  renderRightIntradayChart();
  renderRightTickTape();
}
