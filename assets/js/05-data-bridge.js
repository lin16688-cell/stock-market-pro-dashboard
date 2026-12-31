/* Module: 05-data-bridge.js — Stock index/data loader, period aggregation, intraday/minute loader, and live SSE/poll bridge */

async function loadStocksIndex() {
  try {
    const resp = await fetch('./data/stocks_index.json', { cache: 'no-store' });
    if (resp.ok) {
      const idx = await resp.json();
      if (Array.isArray(idx.stocks) && idx.stocks.length) {
        state.stocksIndexList = idx.stocks;
        state.stocksIndexSet = new Set(idx.stocks.map(s => s.code));
        if (!state.queryHistory.length) {
          state.queryHistory = idx.stocks.slice(0, state.queryHistoryLimit).map(s => ({
            code: s.code,
            name: s.name,
            market: s.market || 'tse'
          }));
          localStorage.setItem('stock_query_history_v1', JSON.stringify(state.queryHistory));
        }
        let histChanged = false;
        [
          { code: 'TAIEX', name: '加權指數(上市)', market: 'idx' },
          { code: 'TPEx', name: '櫃買指數(上櫃)', market: 'idx' },
          { code: 'FITXN*1', name: '台指期近全', market: 'fut' }
        ].forEach(preset => {
          if (!state.queryHistory.some(s => s.code === preset.code)) {
            state.queryHistory.push(preset);
            histChanged = true;
          }
        });
        if (histChanged) {
          state.queryHistory = state.queryHistory.slice(0, state.queryHistoryLimit);
          localStorage.setItem('stock_query_history_v1', JSON.stringify(state.queryHistory));
        }
        if (!state.queryHistory.some(s => s.code === state.currentStockId)) {
          state.currentStockId = state.queryHistory[0]?.code || idx.stocks[0].code;
        }
        renderQueryHistorySelector();
      }
    }
  } catch (err) {
    console.warn('無法載入 ./data/stocks_index.json:', err);
  }

  for (const dirUrl of ['./data/market_directory.json', `${state.bridgeUrl}/api/directory`]) {
    try {
      const resp = await fetch(dirUrl, { cache: 'no-store' });
      if (resp.ok) {
        const dir = await resp.json();
        if (Array.isArray(dir.stocks) && dir.stocks.length) {
          const presets = [
            { code: 'TAIEX', name: '加權指數(上市)', market: 'idx' },
            { code: 'TPEx', name: '櫃買指數(上櫃)', market: 'idx' },
            { code: 'FITXN*1', name: '台指期近全', market: 'fut' }
          ];
          const presetCodes = new Set(presets.map(p => p.code));
          state.marketDirectory = [...presets, ...dir.stocks.filter(s => !presetCodes.has(s.code))];
          state.marketByCode = {};
          state.marketDirectory.forEach(s => { state.marketByCode[s.code] = s; });
          document.getElementById('marketSearchInput').placeholder = `搜尋全市場 (${state.marketDirectory.length} 檔上市櫃/指數/期貨)`;
          break;
        }
      }
    } catch (_e) {}
  }
}

async function selectMarketStock(code, market, name) {
  // 多視窗模式：若目前點擊作用中為新分割視窗（且未鎖定同步標的），直接切換該新視窗個股而不影響主視窗
  if (typeof routeStockSelectionToActiveSplitPane === 'function' && routeStockSelectionToActiveSplitPane(code, market, name)) {
    document.getElementById('marketSearchResults')?.classList.add('hidden');
    const searchInp = document.getElementById('marketSearchInput');
    if (searchInp) searchInp.value = '';
    return;
  }
  state.currentStockId = code;
  pushQueryHistory(code, market, name);
  document.getElementById('marketSearchResults')?.classList.add('hidden');
  const searchInp2 = document.getElementById('marketSearchInput');
  if (searchInp2) searchInp2.value = '';
  // 若啟用多視窗「同步標的」，立即先行廣播給子視窗並行載入，免等主視窗載完才開始換股
  if (typeof broadcastSplitSyncStock === 'function') broadcastSplitSyncStock(code, market, name);
  await loadStockData(code, market, name);
  const sliderEl = document.getElementById('timeSlider');
  if (sliderEl) sliderEl.value = 100;
  updateHeaderAndSidePanels();
  renderAllCharts();
}

const CNYES_DIRECT_GLOBAL_MAP = {
  '^DJI': 'GI:DJI:INDEX',
  '^IXIC': 'GI:IXIC:INDEX',
  '^NDX': 'GI:NDX:INDEX',
  '^GSPC': 'GI:INX:INDEX',
  '^SOX': 'GI:SOX:INDEX',
  '^N225': 'GI:NKY:INDEX',
  '^KS11': 'GI:KOSPI:INDEX',
  '^HSI': 'GI:HSI:INDEX',
};

function toCnyesDirectSymbol(stockId, market = 'tse') {
  const code = String(stockId || '').trim();
  const cu = code.toUpperCase();
  if (!cu) return null;
  if (cu === 'TAIEX' || cu === '^TWII') return 'TWS:TSE01:INDEX';
  if (cu === 'TPEX' || cu === '^TWOII') return 'TWS:OTC01:INDEX';
  if (market === 'fut' || cu.includes('*') || cu.startsWith('FITX')) return 'TWF:TXF:FUTURES';
  if (CNYES_DIRECT_GLOBAL_MAP[cu]) return CNYES_DIRECT_GLOBAL_MAP[cu];
  if (market === 'global' || /^[A-Z]{1,5}(\.[A-Z])?$/.test(cu)) {
    if (cu.startsWith('^') || cu.includes('=') || cu.includes('-USD')) return null;
    return `USS:${cu}:STOCK`;
  }
  return `TWS:${cu}:STOCK`;
}

async function fetchCnyesIntradayKlineDirect(stockId, market = 'tse', intervalMin = 5, signal = undefined) {
  const csym = toCnyesDirectSymbol(stockId, market);
  if (!csym) return [];
  const step = Math.max(1, Number(intervalMin) || 5);
  const cu = String(stockId || '').trim().toUpperCase();
  const isIdx = ['TAIEX', 'TPEX', '^TWII', '^TWOII'].includes(cu) || market === 'idx';
  const isFut = !isIdx && (market === 'fut' || cu.includes('*') || cu.startsWith('FITX'));
  const isGlobal = !isIdx && !isFut && (market === 'global' || csym.startsWith('GI:') || csym.startsWith('USS:'));
  const isFutFull = isFut && isFutFullSessionCode(stockId);

  if (!state._cnyes1mCache) state._cnyes1mCache = {};
  const cacheHit = state._cnyes1mCache[csym];
  let rawRows = (cacheHit && (Date.now() - cacheHit.ts < 15000)) ? cacheHit.rows : null;

  if (!rawRows) {
    const nowSec = Math.floor(Date.now() / 1000);
    const fromSec = nowSec;
    const toSec = nowSec - 4 * 86400;
    const url = `https://ws.api.cnyes.com/ws/api/v1/charting/history?symbol=${encodeURIComponent(csym)}&resolution=1&from=${fromSec}&to=${toSec}`;
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const tid = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      if (!resp.ok) return [];
      const payload = await resp.json();
      const d = payload && payload.data ? payload.data : null;
      const tsArr = Array.isArray(d?.t) ? d.t : [];
      const oArr = Array.isArray(d?.o) ? d.o : [];
      const hArr = Array.isArray(d?.h) ? d.h : [];
      const lArr = Array.isArray(d?.l) ? d.l : [];
      const cArr = Array.isArray(d?.c) ? d.c : [];
      const vArr = Array.isArray(d?.v) ? d.v : [];
      const cutoff = nowSec + 60;
      const byTs = new Map();
      for (let i = 0; i < tsArr.length; i++) {
        const ts = Number(tsArr[i]);
        const o = Number(oArr[i]);
        const h = Number(hArr[i]);
        const l = Number(lArr[i]);
        const c = Number(cArr[i]);
        const v = Number(vArr[i] || 0);
        if (!Number.isFinite(ts) || ts > cutoff) continue;
        if (![o, h, l, c].every(Number.isFinite) || c <= 0) continue;
        byTs.set(ts, { ts, o, h, l, c, v: Number.isFinite(v) && v >= 0 ? Math.round(v) : 0 });
      }
      rawRows = Array.from(byTs.values()).sort((a, b) => a.ts - b.ts);
      if (rawRows.length) {
        state._cnyes1mCache[csym] = { ts: Date.now(), rows: rawRows };
      }
    } catch (_e) {
      return [];
    } finally {
      clearTimeout(tid);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  if (!rawRows || !rawRows.length) return [];

  const buckets = new Map();
  for (const r of rawRows) {
    const tw = new Date((r.ts + 8 * 3600) * 1000);
    const yyyy = tw.getUTCFullYear();
    const mmMo = String(tw.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(tw.getUTCDate()).padStart(2, '0');
    const hh = tw.getUTCHours();
    const mi = tw.getUTCMinutes();
    const totMin = hh * 60 + mi;
    const dateStr = `${yyyy}/${mmMo}/${dd}`;
    const hmStr = `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;

    if (isFut) {
      if (isFutFull) {
        if (!((totMin >= 525 && totMin <= 825) || totMin >= 900 || totMin <= 300)) continue;
      } else {
        if (!(totMin >= 525 && totMin <= 825)) continue;
      }
    } else if (!isGlobal) {
      if (totMin < 540 || totMin > 810) continue;
    }

    let fullKey;
    let shortKey;
    if (isFut) {
      const bkInfo = getMinuteBucketKey(dateStr, hmStr, step, true);
      fullKey = bkInfo.fullKey;
      shortKey = bkInfo.shortKey;
    } else {
      const slotMin = isGlobal
        ? Math.floor(totMin / step) * step
        : (540 + Math.floor((totMin - 540) / step) * step);
      const bh = String(Math.floor(slotMin / 60)).padStart(2, '0');
      const bm = String(slotMin % 60).padStart(2, '0');
      fullKey = `${dateStr} ${bh}:${bm}`;
      shortKey = `${mmMo}/${dd} ${bh}:${bm}`;
    }

    const ex = buckets.get(fullKey);
    if (!ex) {
      buckets.set(fullKey, {
        date: fullKey,
        shortDate: shortKey,
        open: r.o,
        high: r.h,
        low: r.l,
        close: r.c,
        volume: isIdx ? Math.round(r.v / 1000) : r.v,
        maValues: [null, null, null, null],
      });
    } else {
      ex.high = Math.max(ex.high, r.h);
      ex.low = Math.min(ex.low, r.l);
      ex.close = r.c;
      ex.volume += (isIdx ? Math.round(r.v / 1000) : r.v);
    }
  }

  const out = Array.from(buckets.values());
  for (let i = 0; i < out.length; i++) {
    out[i].prevClose = i > 0 ? out[i - 1].close : out[i].open;
  }
  return out;
}

async function fetchCnyesDailyKlineDirect(stockId, market = 'tse', daysBack = 90, signal = undefined) {
  const csym = toCnyesDirectSymbol(stockId, market);
  if (!csym) return [];
  const cu = String(stockId || '').trim().toUpperCase();
  const isIdx = ['TAIEX', 'TPEX', '^TWII', '^TWOII'].includes(cu) || market === 'idx';
  const isFut = !isIdx && (market === 'fut' || cu.includes('*') || cu.startsWith('FITX'));
  const nowSec = Math.floor(Date.now() / 1000);
  const spanSec = Math.max(14, Number(daysBack) || 90) * 86400;
  const fromSec = nowSec;
  const toSec = nowSec - spanSec;
  const url = `https://ws.api.cnyes.com/ws/api/v1/charting/history?symbol=${encodeURIComponent(csym)}&resolution=D&from=${fromSec}&to=${toSec}`;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const tid = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    if (!resp.ok) return [];
    const payload = await resp.json();
    const d = payload && payload.data ? payload.data : null;
    const tsArr = Array.isArray(d?.t) ? d.t : [];
    const oArr = Array.isArray(d?.o) ? d.o : [];
    const hArr = Array.isArray(d?.h) ? d.h : [];
    const lArr = Array.isArray(d?.l) ? d.l : [];
    const cArr = Array.isArray(d?.c) ? d.c : [];
    const vArr = Array.isArray(d?.v) ? d.v : [];
    const nowTw = new Date(Date.now() + 8 * 3600000);
    const todayTwStr = nowTw.toISOString().slice(0, 10).replace(/-/g, '/');
    const hhmmNow = nowTw.getUTCHours() * 100 + nowTw.getUTCMinutes();
    const maxAllowedDate = (() => {
      if (!isFut) return todayTwStr;
      if (hhmmNow >= 1500 || nowTw.getUTCDay() === 0 || nowTw.getUTCDay() === 6) {
        const nd = new Date(Date.now() + 8 * 3600000);
        nd.setUTCDate(nd.getUTCDate() + 1);
        while (nd.getUTCDay() === 0 || nd.getUTCDay() === 6) nd.setUTCDate(nd.getUTCDate() + 1);
        return nd.toISOString().slice(0, 10).replace(/-/g, '/');
      }
      return todayTwStr;
    })();
    const byDate = new Map();
    for (let i = 0; i < tsArr.length; i++) {
      const ts = Number(tsArr[i]);
      const o = Number(oArr[i]);
      const h = Number(hArr[i]);
      const l = Number(lArr[i]);
      const c = Number(cArr[i]);
      const v = Number(vArr[i] || 0);
      if (!Number.isFinite(ts) || ![o, h, l, c].every(Number.isFinite) || c <= 0) continue;
      const tw = new Date((ts + 8 * 3600) * 1000);
      const dStr = `${tw.getUTCFullYear()}/${String(tw.getUTCMonth() + 1).padStart(2, '0')}/${String(tw.getUTCDate()).padStart(2, '0')}`;
      if (dStr > maxAllowedDate) continue;
      const volVal = Number.isFinite(v) && v >= 0 ? Math.round(isIdx ? (v / 1000) : v) : 0;
      byDate.set(dStr, {
        date: dStr,
        shortDate: dStr.slice(5),
        open: Number(o.toFixed(2)),
        high: Number(h.toFixed(2)),
        low: Number(l.toFixed(2)),
        close: Number(c.toFixed(2)),
        adjOpen: Number(o.toFixed(2)),
        adjHigh: Number(h.toFixed(2)),
        adjLow: Number(l.toFixed(2)),
        adjClose: Number(c.toFixed(2)),
        volume: volVal,
        maValues: [null, null, null, null],
      });
    }
    const out = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < out.length; i++) {
      const pc = i > 0 ? out[i - 1].close : out[i].open;
      out[i].prevClose = pc;
      out[i].adjPrevClose = pc;
    }
    return out;
  } catch (_e) {
    return [];
  } finally {
    clearTimeout(tid);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function fetchFinMindDailyKlineDirect(stockId, daysBack = 420, signal = undefined) {
  try {
    const cu = String(stockId || '').toUpperCase();
    const finId = cu === 'TAIEX' ? 'TAIEX' : (cu === 'TPEX' ? 'TPEx' : stockId);
    const startDt = new Date(Date.now() - Math.max(30, daysBack) * 86400000).toISOString().slice(0, 10);
    const finUrl = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=${encodeURIComponent(finId)}&start_date=${startDt}`;
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const tid = setTimeout(() => ctrl.abort(), 9000);
    try {
      const fResp = await fetch(finUrl, { signal: ctrl.signal });
      if (!fResp.ok) return [];
      const fJson = await fResp.json();
      const rows = Array.isArray(fJson?.data) ? fJson.data : [];
      if (!rows.length) return [];
      return rows.map((r, idx) => {
        const dStr = String(r.date).replace(/-/g, '/');
        const c = Number(r.close);
        const o = Number(r.open || c);
        const h = Number(r.max || c);
        const l = Number(r.min || c);
        const prevC = idx > 0 ? Number(rows[idx - 1].close) : (c - Number(r.spread || 0));
        const volLots = Math.round(Number(r.Trading_Volume || 0) / 1000);
        return {
          date: dStr, shortDate: dStr.slice(5),
          open: o, high: h, low: l, close: c,
          adjOpen: o, adjHigh: h, adjLow: l, adjClose: c,
          volume: volLots, amount: Number(r.Trading_money || 0),
          prevClose: prevC, adjPrevClose: prevC,
          maValues: [null, null, null, null],
        };
      });
    } finally {
      clearTimeout(tid);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  } catch (_e) {
    return [];
  }
}

function mergeDailyKlineBars(baseBars, patchBars) {
  const base = Array.isArray(baseBars) ? baseBars : [];
  const patch = Array.isArray(patchBars) ? patchBars : [];
  if (!patch.length) return base;
  if (!base.length) return patch;
  const byDate = new Map();
  for (const b of base) {
    if (b && b.date) byDate.set(b.date, b);
  }
  const lastBaseDate = base[base.length - 1]?.date || '';
  for (const p of patch) {
    if (!p || !p.date) continue;
    if (!byDate.has(p.date) || p.date >= lastBaseDate) {
      const prev = byDate.get(p.date);
      byDate.set(p.date, prev ? { ...prev, ...p, volume: p.volume || prev.volume || 0 } : p);
    }
  }
  const merged = Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (let i = 1; i < merged.length; i++) {
    if (merged[i].date > lastBaseDate || !(Number(merged[i].prevClose) > 0)) {
      merged[i].prevClose = merged[i - 1].close;
      merged[i].adjPrevClose = merged[i - 1].adjClose ?? merged[i - 1].close;
    }
  }
  return merged;
}

function detectDailyKlineGaps(bars, expectedLatestDaily) {
  if (!Array.isArray(bars) || !bars.length) {
    return { hasGap: true, tailStale: true, internalGapDays: 0 };
  }
  const lastDate = String(bars[bars.length - 1]?.date || '');
  const tailStale = Boolean(expectedLatestDaily && lastDate < expectedLatestDaily);
  let internalGapDays = 0;
  const tail = bars.slice(-30);
  for (let i = 1; i < tail.length; i++) {
    const t0 = Date.parse(String(tail[i - 1]?.date || '').slice(0, 10).replace(/\//g, '-') + 'T00:00:00Z');
    const t1 = Date.parse(String(tail[i]?.date || '').slice(0, 10).replace(/\//g, '-') + 'T00:00:00Z');
    if (Number.isFinite(t0) && Number.isFinite(t1)) {
      const diffDays = Math.round((t1 - t0) / 86400000);
      if (diffDays >= 6) internalGapDays = Math.max(internalGapDays, diffDays);
    }
  }
  return { hasGap: tailStale || internalGapDays > 0, tailStale, internalGapDays };
}

function detectMinuteKlineGaps(bars, mins, stockId, isFut = false, isFutFull = false) {
  const codeU = String(stockId || '').toUpperCase();
  const isGlobal = !isFut && (codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD') || Boolean(GLOBAL_QUOTES_META[stockId]));
  if (isGlobal) return { hasGap: false, missing: 0 };
  if (!Array.isArray(bars) || !bars.length) return { hasGap: true, missing: 1 };
  const step = Math.max(1, Number(mins) || 5);
  const twNow = new Date(Date.now() + 8 * 3600000);
  const twDay = twNow.getUTCDay();
  const twMin = twNow.getUTCHours() * 60 + twNow.getUTCMinutes();
  const todayStr = twNow.toISOString().slice(0, 10).replace(/-/g, '/');
  const lastD = String(bars[bars.length - 1]?.date || '');
  let missing = 0;

  if (twDay >= 1 && twDay <= 5) {
    const inActiveSession = isFut
      ? ((twMin >= 525 + step && twMin <= 825) || (isFutFull && (twMin >= 900 + step || twMin <= 300)))
      : (twMin >= 540 + step && twMin <= 810);
    if (inActiveSession) {
      if (!lastD.startsWith(todayStr)) {
        missing += 1;
      } else if (lastD.length >= 16 && lastD[13] === ':') {
        const lastMin = (parseInt(lastD.slice(11, 13), 10) || 0) * 60 + (parseInt(lastD.slice(14, 16), 10) || 0);
        if ((twMin - lastMin) > (step + 2)) {
          missing += Math.max(1, Math.floor((twMin - lastMin) / step) - 1);
        }
      }
    }
  }

  const latestDay = lastD.slice(0, 10);
  const dayBars = bars.filter(b => String(b?.date || '').startsWith(latestDay));
  for (let i = 1; i < dayBars.length; i++) {
    const d0 = String(dayBars[i - 1]?.date || '');
    const d1 = String(dayBars[i]?.date || '');
    if (d0.length < 16 || d1.length < 16) continue;
    const t0 = (parseInt(d0.slice(11, 13), 10) || 0) * 60 + (parseInt(d0.slice(14, 16), 10) || 0);
    const t1 = (parseInt(d1.slice(11, 13), 10) || 0) * 60 + (parseInt(d1.slice(14, 16), 10) || 0);
    if (isFut && ((t0 <= 825 && t1 >= 900) || (t0 <= 300 && t1 >= 525))) continue;
    if (!isFut && t0 >= 800 && t1 === 810) continue;
    if ((t1 - t0) > step) {
      missing += Math.floor((t1 - t0) / step) - 1;
    }
  }
  return { hasGap: missing > 0, missing };
}

const _minuteGapHealCooldown = {};
async function autoHealMinuteKlineGaps(stockId, market, mins, tf) {
  const key = `${stockId}_${tf}_${mins}`;
  const now = Date.now();
  if (_minuteGapHealCooldown[key] && (now - _minuteGapHealCooldown[key]) < 15000) return 0;
  _minuteGapHealCooldown[key] = now;
  try {
    const patchBars = await fetchCnyesIntradayKlineDirect(stockId, market, mins);
    if (!Array.isArray(patchBars) || !patchBars.length) return 0;
    if (stockId !== state.currentStockId || state.klineTimeframe !== tf) return 0;
    const cur = Array.isArray(state.klineData) ? state.klineData : [];
    const byDate = new Map(cur.map(b => [b.date, b]));
    let added = 0;
    for (const pb of patchBars) {
      if (pb && pb.date && !byDate.has(pb.date)) {
        byDate.set(pb.date, { ...pb, maValues: [null, null, null, null] });
        added++;
      }
    }
    if (added > 0) {
      const merged = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
      for (let i = 0; i < merged.length; i++) {
        merged[i].prevClose = i > 0 ? merged[i - 1].close : merged[i].open;
      }
      const wasAtEnd = state.viewEndIndex >= cur.length;
      state.klineData = merged;
      state.intradayKlineCache[key] = { ts: Date.now(), bars: merged };
      if (wasAtEnd) state.viewEndIndex = merged.length;
      recalculateIndicators();
      updateChartTitleBadge();
      renderMainFinancialChart();
    }
    return added;
  } catch (_e) {
    return 0;
  }
}

async function fetchIntradayKlineWithFallback(stockId, market = 'tse', intervalMin = 5, signal = undefined, todayOnly = false) {
  const pref = state.preferredDataSource || 'auto';
  const forceDirect = pref === 'cnyes_direct' || pref === 'finmind';

  const fetchBridgeMinuteBars = async (timeoutMs) => {
    if (!state.bridgeUrl) return [];
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const tid = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const qToday = todayOnly ? '&today_only=1' : '';
      const resp = await fetch(
        `${state.bridgeUrl}/api/intraday_kline?code=${encodeURIComponent(stockId)}&market=${encodeURIComponent(market)}&interval=${intervalMin}${qToday}`,
        { cache: 'no-store', signal: ctrl.signal }
      );
      if (resp.ok) {
        const pl = await resp.json();
        if (pl && Array.isArray(pl.bars) && pl.bars.length) return pl.bars;
      }
    } catch (_e) {
    } finally {
      clearTimeout(tid);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    return [];
  };

  if (forceDirect) {
    // 鉅亨公開 API 的 1m/5m 僅提供當日盤中分K；若本機/遠端 Bridge 可連線（無須開啟 XQ），同步抓取多日歷史分K並以鉅亨當日即時分K覆蓋最新進度
    const canPullHist = Boolean(state.bridgeUrl) && !todayOnly && !(state.bridgeReachable === false && window.location.hostname.endsWith('github.io'));
    const [histBars, directBars] = await Promise.all([
      canPullHist ? fetchBridgeMinuteBars(4500) : Promise.resolve([]),
      fetchCnyesIntradayKlineDirect(stockId, market, intervalMin, signal),
    ]);
    if (histBars.length && directBars.length) {
      const byDate = new Map(histBars.map(b => [b.date, b]));
      for (const db of directBars) {
        if (db && db.date) byDate.set(db.date, db);
      }
      const merged = Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      for (let i = 0; i < merged.length; i++) {
        merged[i].prevClose = i > 0 ? merged[i - 1].close : merged[i].open;
      }
      return merged;
    }
    return directBars.length ? directBars : histBars;
  }

  const skipBridge = pref !== 'xq_bridge' && state.bridgeReachable === false && window.location.hostname.endsWith('github.io');
  if (!skipBridge) {
    const timeoutMs = (pref === 'xq_bridge') ? 10000 : (state.bridgeReachable === false ? 1500 : 10000);
    const bridgeBars = await fetchBridgeMinuteBars(timeoutMs);
    if (bridgeBars.length) return bridgeBars;
  }
  return await fetchCnyesIntradayKlineDirect(stockId, market, intervalMin, signal);
}

function isIntradayKlineCacheFresh(entry, mins, stockId) {
  if (!entry || !Array.isArray(entry.bars) || entry.bars.length < 15) return false;
  const isMarketOpen = Boolean(state.bridgeStatus?.marketOpen);
  const ttlMs = isMarketOpen ? Math.min(30000, Math.max(15000, mins * 30000)) : 60000;
  if (Date.now() - entry.ts >= ttlMs) return false;
  if (!isMarketOpen) return true;
  const codeU = String(stockId || '').toUpperCase();
  const isGlobalOrFut = codeU.includes('*') || codeU.startsWith('FITX') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD') || Boolean(GLOBAL_QUOTES_META[stockId]);
  if (isGlobalOrFut) return true;
  const twNow = new Date(Date.now() + 8 * 3600000);
  const twDay = twNow.getUTCDay();
  const twMin = twNow.getUTCHours() * 60 + twNow.getUTCMinutes();
  if (twDay === 0 || twDay === 6 || twMin < 540 + mins || twMin > 810) return true;
  const todayStr = twNow.toISOString().slice(0, 10).replace(/-/g, '/');
  const lastDate = String(entry.bars[entry.bars.length - 1]?.date || '');
  if (!lastDate.startsWith(todayStr)) return false;
  const hm = lastDate.slice(11, 16);
  if (hm.length === 5 && hm[2] === ':') {
    const lastMin = (parseInt(hm.slice(0, 2), 10) || 0) * 60 + (parseInt(hm.slice(3, 5), 10) || 0);
    if ((twMin - lastMin) > (mins + 2)) return false;
  }
  return true;
}

async function loadStockData(stockId, marketHint = '', nameHint = '') {
  localStorage.setItem('last_view_stock_v1', stockId);
  const info = state.marketByCode[stockId] || {};
  const gInfo = GLOBAL_QUOTES_META[stockId] || state.globalQuotesMap[stockId] || null;
  const codeU = String(stockId || '').toUpperCase();
  const isIdx = marketHint === 'idx' || info.market === 'idx' || ['TAIEX', 'TPEX', '^TWII'].includes(codeU);
  const isFut = !isIdx && (marketHint === 'fut' || info.market === 'fut' || stockId.includes('*') || codeU.startsWith('FITX'));
  const isUsAlpha = !isIdx && !isFut && /^[A-Z]{1,5}(\.[A-Z])?$/.test(codeU);
  const isGlobal = !isIdx && !isFut && (marketHint === 'global' || info.market === 'global' || !!gInfo || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD') || isUsAlpha);
  const market = isIdx ? 'idx' : (isGlobal ? 'global' : (isFut ? 'fut' : (marketHint || info.market || 'tse')));
  const defaultName = isIdx ? (codeU === 'TPEX' ? '櫃買指數(上櫃)' : '加權指數(上市)') : (isGlobal ? (gInfo?.name || stockId) : (isFut ? '台指期近全' : stockId));
  const name = nameHint || info.name || gInfo?.name || defaultName;
  const reqSeq = ++state.loadSeq;
  if (state._loadAbortCtrl) {
    try { state._loadAbortCtrl.abort(); } catch (_e) {}
  }
  const loadAbort = new AbortController();
  state._loadAbortCtrl = loadAbort;

  state.isLoadingStock = true;
  const sectorText = market === 'idx'
    ? (codeU === 'TPEX' ? '上櫃指數 · TPEx' : '上市指數 · TWSE')
    : (market === 'global'
      ? `國際行情 · ${gInfo?.categoryLabel || 'Global'}`
      : (market === 'fut' ? '期貨 · TAIFEX' : (market === 'otc' ? '上櫃 · TPEx' : '上市 · TWSE')));
  state.klineLoadedStockId = '';
  state.stockMeta = { code: stockId, name, sector: sectorText, enName: `${stockId} · ${name} 載入中...`, pe: '-', yieldRate: '-', marginLimit: 0, marginBalance: 0, marginChange: 0, shortBalance: 0, shortChange: 0, quarters: [], grossMargin: [], opMargin: [], netMargin: [] };
  const cachedGQuote = isGlobal ? state.globalQuotesMap[stockId] : state.liveQuotesMap[stockId];
  state.liveQuote = (cachedGQuote && cachedGQuote.price != null) ? {
    code: stockId,
    price: cachedGQuote.price,
    prevClose: cachedGQuote.prevClose,
    open: cachedGQuote.open ?? cachedGQuote.price,
    high: cachedGQuote.high ?? cachedGQuote.price,
    low: cachedGQuote.low ?? cachedGQuote.price,
    volume: cachedGQuote.volume,
    time: cachedGQuote.time || '',
    date: cachedGQuote.date || '',
  } : null;
  state.intradayData = [];
  state.tickTape = [];
  state.innerOuter = { inner: 0, outer: 0, lastVol: null, lastPrice: null };
  updateHeaderAndSidePanels();

  document.getElementById('dataSourceText').textContent = `載入 ${stockId} ${name}...`;
  fetch(`${state.bridgeUrl}/api/subscribe?code=${encodeURIComponent(stockId)}&market=${encodeURIComponent(market)}&name=${encodeURIComponent(name)}`, { signal: loadAbort.signal }).catch(() => {});

  const curTf = state.klineTimeframe || '1D';
  if (curTf.endsWith('m')) {
    const mins = Math.max(1, Number(state.tfConfigs[curTf]?.minutes) || 5);
    const mkKey = `${stockId}_${curTf}_${mins}`;
    const mkCached = state.intradayKlineCache[mkKey];
    if (!isIntradayKlineCacheFresh(mkCached, mins, stockId)) {
      state._minuteKlinePromise = {
        key: mkKey,
        promise: fetchIntradayKlineWithFallback(stockId, market, mins, loadAbort.signal, false)
          .then(bars => {
            if (Array.isArray(bars) && bars.length) {
              state.intradayKlineCache[mkKey] = { ts: Date.now(), bars };
              return bars;
            }
            return null;
          })
          .catch(() => null),
      };
    }
  }

  let cacheEntry = state.stockPayloadCache[stockId] || null;
  if ((!cacheEntry || !cacheEntry.payload) && window.__IS_SPLIT_CHILD_PANE) {
    try {
      const pEntry = window.parent?.state?.stockPayloadCache?.[stockId];
      if (pEntry && pEntry.payload && (Date.now() - pEntry.ts) < 300000) {
        cacheEntry = pEntry;
      }
    } catch (_e) {}
  }
  // 盤中由 syncDailyBarWithLiveQuote 即時更新當日 K 棒，歷史快取可安全保留 5 分鐘避免切換個股重抓 1MB 歷史檔
  const cacheTtlMs = 300000;
  let payload = (cacheEntry && cacheEntry.payload && (Date.now() - cacheEntry.ts) < cacheTtlMs)
    ? cacheEntry.payload
    : null;
  const safeFile = stockId.replace(/\*/g, '_');
  const staticUrl = `./data/${safeFile}.json`;
  const bridgeHistUrl = `${state.bridgeUrl}/api/historical?code=${encodeURIComponent(stockId)}&market=${encodeURIComponent(market)}&name=${encodeURIComponent(name)}`;
  const needIntradayFetch = !window.__IS_SPLIT_CHILD_PANE || state.chartMode === 'intraday' || curTf.endsWith('m');
  const intradayPromise = needIntradayFetch
    ? refreshIntradayFromBridge(stockId, market, loadAbort.signal, reqSeq)
    : Promise.resolve();

  if (!payload) {
    const pref = state.preferredDataSource || 'auto';
    const forceCnyesDirect = pref === 'cnyes_direct';
    const forceFinMind = pref === 'finmind';
    const preferBridgeFirst = !forceCnyesDirect && !forceFinMind && (pref === 'xq_bridge' || window.location.port === '8765' || Boolean(state.bridgeStatus?.updatedAt));
    const expectedLatestDaily = (() => {
      const d = new Date(Date.now() + 8 * 3600000);
      const hhmm = d.getUTCHours() * 100 + d.getUTCMinutes();
      if (d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
      else if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() - 2);
      else if (hhmm < 900) {
        d.setUTCDate(d.getUTCDate() - 1);
        while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
      }
      return d.toISOString().slice(0, 10).replace(/-/g, '/');
    })();
    const tryFetchBridge = async () => {
      const bridgeHistCtrl = new AbortController();
      const onLoadAbort = () => bridgeHistCtrl.abort();
      loadAbort.signal.addEventListener('abort', onLoadAbort, { once: true });
      const histTimeoutMs = (pref === 'xq_bridge') ? 12000 : (state.bridgeReachable === false ? 4000 : (isFut ? 20000 : 12000));
      const tid = setTimeout(() => bridgeHistCtrl.abort(), histTimeoutMs);
      try {
        const resp = await fetch(bridgeHistUrl, { signal: bridgeHistCtrl.signal });
        if (resp.ok) {
          const bridgePayload = await resp.json();
          if (bridgePayload && Array.isArray(bridgePayload.klineData) && bridgePayload.klineData.length) {
            return bridgePayload;
          }
        }
      } catch (_e) {} finally {
        clearTimeout(tid);
        loadAbort.signal.removeEventListener('abort', onLoadAbort);
      }
      return null;
    };

    if (preferBridgeFirst) {
      payload = await tryFetchBridge();
    }

    if (!payload && (reqSeq === state.loadSeq)) {
      const hasStatic = state.stocksIndexSet.has(stockId) || ['TAIEX', 'TPEx', '2330', 'FITXN*1'].includes(stockId);
      if (hasStatic) {
        try {
          const resp = await fetch(staticUrl, { signal: loadAbort.signal });
          if (resp.ok) payload = await resp.json();
        } catch (_e) {}
      }
      if (!preferBridgeFirst && !forceCnyesDirect && !forceFinMind) {
        const staticLastDate = payload?.klineData?.length ? String(payload.klineData[payload.klineData.length - 1].date || '') : '';
        const isStaticStale = !staticLastDate || staticLastDate < expectedLatestDaily;
        const expectedHistVer = isGlobal ? 'global_v1' : (isFut ? 'max_fut_v3' : 'max_adj_v3');
        if (!payload || !payload.klineData || payload.meta?.historyVersion !== expectedHistVer || isStaticStale) {
          const bp = await tryFetchBridge();
          if (bp) payload = bp;
        }
      }
    }

    // 自動偵測日K遺漏（尾部過期或中段斷層）：
    // 若已有近期歷史 K 線（盤中當日尚未收盤或距今 ≤ 7 天），改於背景非同步補齊，絕不卡住切股速度！
    const dailyGap = detectDailyKlineGaps(payload?.klineData, expectedLatestDaily);
    const curLastDate = payload?.klineData?.length ? String(payload.klineData[payload.klineData.length - 1].date || '') : '';
    const lastDateAgeDays = (() => {
      if (!curLastDate) return 999;
      const t0 = Date.parse(curLastDate.replace(/\//g, '-') + 'T00:00:00Z');
      return Number.isFinite(t0) ? Math.floor((Date.now() - t0) / 86400000) : 999;
    })();
    const needDirectPatch = forceCnyesDirect || forceFinMind || !payload || !payload.klineData || dailyGap.hasGap;
    const canDeferPatchToBg = Boolean(
      !forceCnyesDirect && !forceFinMind && payload && Array.isArray(payload.klineData) && payload.klineData.length >= 20 &&
      !dailyGap.internalGapDays && lastDateAgeDays <= 7
    );
    const runDirectPatch = async (isBg) => {
      const gapDays = (() => {
        if (!curLastDate) return 420;
        const t0 = Date.parse(curLastDate.replace(/\//g, '-') + 'T00:00:00Z');
        const tailSpan = Number.isFinite(t0) ? Math.ceil((Date.now() - t0) / 86400000) + 14 : 90;
        const internalSpan = dailyGap.internalGapDays > 0 ? (dailyGap.internalGapDays + 45) : 0;
        return Math.min(420, Math.max(45, tailSpan, internalSpan));
      })();
      let directBars = [];
      let directSourceLabel = '';
      if (forceFinMind && !isFut && !isGlobal) {
        directBars = await fetchFinMindDailyKlineDirect(stockId, gapDays, loadAbort.signal);
        directSourceLabel = 'FinMind / TWSE 公開真實日線';
      }
      if (!directBars.length) {
        directBars = await fetchCnyesDailyKlineDirect(stockId, market, gapDays, loadAbort.signal);
        if (directBars.length) directSourceLabel = '鉅亨網公開直連日線';
      }
      if (!directBars.length && !isFut && !isGlobal) {
        directBars = await fetchFinMindDailyKlineDirect(stockId, gapDays, loadAbort.signal);
        if (directBars.length) directSourceLabel = 'FinMind / TWSE 公開真實日線';
      }
      if (!directBars.length) return;
      if (isBg) {
        if (reqSeq !== state.loadSeq || stockId !== state.currentStockId) return;
        const prevLen = state.rawDailyKlineData.length;
        const prevLast = prevLen ? state.rawDailyKlineData[prevLen - 1]?.date : '';
        const merged = mergeDailyKlineBars(state.rawDailyKlineData, directBars);
        if (merged.length !== prevLen || (merged[merged.length - 1]?.date || '') !== prevLast) {
          state.rawDailyKlineData = merged;
          if (state.liveQuote) syncDailyBarWithLiveQuote(state.liveQuote, isGlobal, isFut);
          if (state.stockPayloadCache[stockId]?.payload) {
            state.stockPayloadCache[stockId].payload = {
              ...state.stockPayloadCache[stockId].payload,
              klineData: merged,
            };
          }
          if (!state.klineTimeframe.endsWith('m')) {
            await applyKlineTimeframe();
            renderMainFinancialChart();
          }
        }
        return;
      }
      if (payload && Array.isArray(payload.klineData) && payload.klineData.length) {
        payload = {
          ...payload,
          meta: {
            ...(payload.meta || {}),
            dataSource: `${payload.meta?.source || payload.meta?.dataSource || '靜態歷史'} + ${directSourceLabel}補齊`,
          },
          klineData: mergeDailyKlineBars(payload.klineData, directBars),
        };
      } else {
        payload = {
          meta: {
            code: stockId, name, sector: sectorText,
            enName: `${stockId} · ${name} (${directSourceLabel})`,
            dataSource: `${directSourceLabel} (XQ主機離線/直連模式)`,
            pe: '-', yieldRate: '-',
            marginLimit: 0, marginBalance: 0, marginChange: 0, shortBalance: 0, shortChange: 0,
            quarters: [], grossMargin: [], opMargin: [], netMargin: [],
          },
          klineData: directBars,
          inst40Data: [],
          margin20Data: [],
        };
      }
    };
    if (needDirectPatch && (reqSeq === state.loadSeq)) {
      if (canDeferPatchToBg) {
        setTimeout(() => { runDirectPatch(true).catch(() => {}); }, 60);
      } else {
        await runDirectPatch(false);
      }
    }

    if (payload && payload.klineData) {
      const keys = Object.keys(state.stockPayloadCache);
      if (keys.length >= 60) delete state.stockPayloadCache[keys[0]];
      state.stockPayloadCache[stockId] = { ts: Date.now(), payload };
    }
  }

  if (reqSeq !== state.loadSeq) return;
  state.isLoadingStock = false;

  if (!payload || !payload.klineData) {
    state.stockMeta = { code: stockId, name, sector: '無資料', enName: '請確認本機 Bridge 已啟動', pe: '-', yieldRate: '-', marginLimit: 0, marginBalance: 0, marginChange: 0, shortBalance: 0, shortChange: 0, quarters: [], grossMargin: [], opMargin: [], netMargin: [] };
    state.corporateEvents = [];
    updateDataSourceBadge();
    return;
  }

  state.stockMeta = payload.meta;
  state.corporateEvents = Array.isArray(payload.corporateEvents) ? payload.corporateEvents : [];
  const rawBarsIn = Array.isArray(payload.klineData) ? payload.klineData : [];
  const shouldDropZeroVolFlat = !isIdx && !isGlobal && !isFut;
  const cleanedBars = shouldDropZeroVolFlat
    ? rawBarsIn.filter(b => !(Number(b?.volume || 0) <= 0 && b.open === b.high && b.high === b.low && b.low === b.close))
    : rawBarsIn;
  state.rawDailyKlineData = cleanedBars.map((b, idx) => {
    const prevFallback = idx > 0 ? cleanedBars[idx - 1].close : (b.prevClose ?? b.open);
    const adjPrevFallback = idx > 0 ? (cleanedBars[idx - 1].adjClose ?? cleanedBars[idx - 1].close) : (b.adjPrevClose ?? b.adjOpen ?? b.open);
    const futPrevClose = (isFut && Number(b.prevClose) > 0) ? Number(b.prevClose) : prevFallback;
    const futAdjPrevClose = (isFut && Number(b.adjPrevClose || b.prevClose) > 0) ? Number(b.adjPrevClose || b.prevClose) : adjPrevFallback;
    return {
      ...b,
      prevClose: futPrevClose,
      adjPrevClose: futAdjPrevClose,
      maValues: [null, null, null, null],
    };
  });
  state.inst40Data = payload.inst40Data || [];
  state.margin20Data = payload.margin20Data || [];
  const latestGQuote = isGlobal ? state.globalQuotesMap[stockId] : state.liveQuotesMap[stockId];
  // 注意：不可在此清空 state.intradayData！intradayPromise 在上方已與歷史 K 線並行啟動，若先返回會被誤清空，導致首按無分時線圖需按第二次才顯示
  state.liveQuote = (latestGQuote && latestGQuote.price != null) ? {
    code: stockId,
    price: latestGQuote.price,
    prevClose: latestGQuote.prevClose,
    open: latestGQuote.open ?? latestGQuote.price,
    high: latestGQuote.high ?? latestGQuote.price,
    low: latestGQuote.low ?? latestGQuote.price,
    volume: latestGQuote.volume,
    time: latestGQuote.time || '',
    date: latestGQuote.date || '',
  } : null;
  state._wmResoCache = null;
  if (state.liveQuote) syncDailyBarWithLiveQuote(state.liveQuote, isGlobal, isFut);

  const hadIntradayAtApply = state.intradayData.length > 0;
  await applyKlineTimeframe();
  updateDataSourceBadge();
  if (typeof DashboardCore !== 'undefined') {
    DashboardCore.emit('stock:loaded', { stockId, market, meta: state.stockMeta });
  }
  if (state.flagshipCfg?.enableSystem && state.flagshipCfg?.enableMtf3K) {
    ensureMtf3KData(stockId, market, reqSeq);
  }
  intradayPromise.then(async () => {
    if (reqSeq !== state.loadSeq || stockId !== state.currentStockId) return;
    if (!hadIntradayAtApply && state.intradayData.length) {
      if (state.klineTimeframe.endsWith('m')) {
        await applyKlineTimeframe();
        updateHeaderAndSidePanels();
        renderMainFinancialChart();
      } else if (state.chartMode === 'intraday') {
        recalculateIndicators();
        updateHeaderAndSidePanels();
        renderMainFinancialChart();
      }
    }
    if (state.instCardMode !== 'institutional') {
      renderRightIntradayChart();
      renderRightTickTape();
    }
  });
}

const _mtf3KFetchInFlight = new Set();

function resolveCurrentMarketHint(stockId) {
  const info = state.marketByCode[stockId] || {};
  const qInfo = state.liveQuotesMap[stockId] || {};
  const gInfo = GLOBAL_QUOTES_META[stockId] || state.globalQuotesMap[stockId] || null;
  const sec = String(state.stockMeta?.sector || '');
  const codeU = String(stockId || '').toUpperCase();
  const isIdx = ['TAIEX', 'TPEX', '^TWII'].includes(codeU) || sec.includes('指數');
  const isGlobal = !isIdx && (Boolean(gInfo) || sec.includes('國際') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD'));
  if (isIdx) return 'idx';
  if (isGlobal) return 'global';
  if (codeU.includes('*') || codeU.startsWith('FITX') || sec.includes('期貨')) return 'fut';
  return sec.includes('上櫃') ? 'otc' : (info.market || qInfo.market || 'tse');
}

async function ensureMtf3KData(stockId = state.currentStockId, marketHint = '', reqSeq = null) {
  if (!stockId || !state.bridgeUrl) return;
  if (!state.flagshipCfg?.enableSystem || !state.flagshipCfg?.enableMtf3K) return;
  const market = marketHint || resolveCurrentMarketHint(stockId);
  const nowTs = Date.now();
  const ttlMs = state.bridgeStatus?.marketOpen ? 60000 : 180000;
  const targets = [
    { tf: '60m', mins: 60 },
    { tf: '5m', mins: 5 },
  ];
  const need = targets.filter(t => {
    if (state.klineTimeframe === t.tf && state.klineData?.length >= 15) {
      const k = `${stockId}_${t.tf}_${t.mins}`;
      state.intradayKlineCache[k] = { ts: nowTs, bars: state.klineData };
      return false;
    }
    const k = `${stockId}_${t.tf}_${t.mins}`;
    const hit = state.intradayKlineCache[k];
    if (hit && Array.isArray(hit.bars) && hit.bars.length >= 10 && (nowTs - hit.ts) < ttlMs) return false;
    return !_mtf3KFetchInFlight.has(k);
  });
  if (!need.length) return;

  let anyLoaded = false;
  await Promise.all(need.map(async (t) => {
    const k = `${stockId}_${t.tf}_${t.mins}`;
    _mtf3KFetchInFlight.add(k);
    try {
      const resp = await fetch(
        `${state.bridgeUrl}/api/intraday_kline?code=${encodeURIComponent(stockId)}&market=${encodeURIComponent(market)}&interval=${t.mins}`,
        { cache: 'no-store' }
      );
      if (resp.ok) {
        const pl = await resp.json();
        if (pl && Array.isArray(pl.bars) && pl.bars.length) {
          state.intradayKlineCache[k] = { ts: Date.now(), bars: pl.bars };
          anyLoaded = true;
        }
      }
    } catch (_e) {
    } finally {
      _mtf3KFetchInFlight.delete(k);
    }
  }));

  if (anyLoaded && stockId === state.currentStockId && (reqSeq === null || reqSeq === state.loadSeq)) {
    if (typeof computeFlagshipIndicators === 'function' && state.flagshipCfg?.enableSystem) {
      computeFlagshipIndicators(state.klineData);
    }
    if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
  }
}

function aggregateDailyToWeekly(daily) {
  if (!daily || !daily.length) return [];
  const groups = [];
  let curKey = null;
  let cur = null;
  for (const b of daily) {
    const dtObj = new Date(b.date.replace(/\//g, '-') + 'T00:00:00');
    const day = dtObj.getDay() || 7;
    const mon = new Date(dtObj);
    mon.setDate(dtObj.getDate() - day + 1);
    const wkKey = `${mon.getFullYear()}/${String(mon.getMonth() + 1).padStart(2, '0')}/${String(mon.getDate()).padStart(2, '0')}`;
    if (wkKey !== curKey) {
      if (cur) groups.push(cur);
      curKey = wkKey;
      cur = {
        date: b.date,
        shortDate: b.date.slice(5),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0,
        amount: b.amount || 0,
        maValues: [null, null, null, null],
      };
    } else {
      cur.date = b.date;
      cur.shortDate = b.date.slice(5);
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += (b.volume || 0);
      cur.amount += (b.amount || 0);
    }
  }
  if (cur) groups.push(cur);
  for (let i = 0; i < groups.length; i++) {
    groups[i].prevClose = i > 0 ? groups[i - 1].close : groups[i].open;
  }
  return groups;
}

function aggregateDailyToMonthly(daily) {
  if (!daily || !daily.length) return [];
  const groups = [];
  let curKey = null;
  let cur = null;
  for (const b of daily) {
    const mKey = b.date.slice(0, 7);
    if (mKey !== curKey) {
      if (cur) groups.push(cur);
      curKey = mKey;
      cur = {
        date: mKey,
        shortDate: mKey.slice(2),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0,
        amount: b.amount || 0,
        maValues: [null, null, null, null],
      };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += (b.volume || 0);
      cur.amount += (b.amount || 0);
    }
  }
  if (cur) groups.push(cur);
  for (let i = 0; i < groups.length; i++) {
    groups[i].prevClose = i > 0 ? groups[i - 1].close : groups[i].open;
  }
  return groups;
}

function isFutFullSessionCode(code) {
  const cu = String(code || '').trim().toUpperCase();
  return cu.includes('FITXN') || cu.includes('FIMTXN') || cu.includes('TXN') || cu.endsWith('N*1') || cu.endsWith('N1');
}

function getMinuteBucketKey(dateStr, timeStr, minutes, isFut = false) {
  const mStep = Math.max(1, Number(minutes) || 5);
  const parts = String(timeStr || '09:00').split(':');
  const totalMin = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
  let slotMin;
  if (isFut && totalMin >= 525 && totalMin <= 825) {
    // 期貨上午盤 (08:45-13:45) 嚴格對齊開盤 08:45 (525)，與 XQ/TAIFEX 一致，不丟失 10/30/60 分首根 K 棒
    const eff = Math.min(totalMin, 824);
    slotMin = 525 + Math.floor((eff - 525) / mStep) * mStep;
  } else if (isFut && totalMin === 300) {
    slotMin = Math.floor(299 / mStep) * mStep;
  } else {
    slotMin = Math.floor(totalMin / mStep) * mStep;
  }
  const hh = String(Math.floor(slotMin / 60)).padStart(2, '0');
  const mm = String(slotMin % 60).padStart(2, '0');
  const d = dateStr || '今日';
  return {
    fullKey: `${d} ${hh}:${mm}`,
    shortKey: `${d.length >= 10 ? d.slice(5) : d} ${hh}:${mm}`,
  };
}

function aggregateIntradayTicksToBars(intraday, minutes, tradeDate = '', isFut = false) {
  if (!intraday || !intraday.length) return [];
  const mStep = Math.max(1, Number(minutes) || 5);
  const isFutFull = isFut && isFutFullSessionCode(state.currentStockId);
  const twNowDateObj = new Date(Date.now() + 8 * 3600000);
  const twCalDate = twNowDateObj.toISOString().slice(0, 10).replace(/-/g, '/');
  const twYesterdayDate = new Date(Date.now() + 8 * 3600000 - 86400000).toISOString().slice(0, 10).replace(/-/g, '/');
  const twNowHm = twNowDateObj.getUTCHours() * 100 + twNowDateObj.getUTCMinutes();
  const fallbackDate = tradeDate || state.liveQuote?.date || twCalDate;
  const buckets = new Map();
  for (const tick of intraday) {
    const hmParts = String(tick.time || '').split(':');
    if (hmParts.length < 2) continue;
    const hh = parseInt(hmParts[0], 10);
    const mm = parseInt(hmParts[1], 10);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue;
    const totMin = hh * 60 + mm;
    if (isFut) {
      // 過濾期貨盤前試撮 (08:30~08:44) 等非正式撮合時段；日盤限定商品僅留上午盤
      if (isFutFull) {
        if (!((totMin >= 525 && totMin <= 825) || totMin >= 900 || totMin <= 300)) continue;
      } else {
        if (!(totMin >= 525 && totMin <= 825)) continue;
      }
    } else if (!state.stockMeta?.sector?.includes('國際')) {
      if (!(totMin >= 540 && totMin <= 815)) continue;
    }
    const hasRawDate = Boolean(tick.rawDate && String(tick.rawDate).length >= 10);
    // 期貨白天時段若收到缺少 rawDate 的夜盤殘留 tick，略過避免誤蓋到當日未來時間
    if (isFut && !hasRawDate && (totMin >= 900 && twNowHm < 1430)) continue;
    if (isFut && !hasRawDate && (totMin <= 300 && twNowHm >= 600)) continue;
    let tickDate;
    if (isFut && totMin >= 900) {
      // 期貨夜盤上半場 (15:00~23:59) 一律使用真實日曆日期，避免 XQ 次營業日(如週一 12/21)造成跨午夜倒序
      tickDate = twNowHm >= 1430 ? twCalDate : twYesterdayDate;
    } else if (isFut && totMin <= 300) {
      // 期貨夜盤下半場 (00:00~05:00) 一律使用真實日曆日期 (如週六 12/19)
      tickDate = twNowHm < 1430 ? twCalDate : twYesterdayDate;
    } else {
      tickDate = hasRawDate ? String(tick.rawDate).slice(0, 10) : fallbackDate;
    }
    if (!isFut && !state.stockMeta?.sector?.includes('國際') && tickDate === twCalDate) {
      const twNowTot = Math.floor(twNowHm / 100) * 60 + (twNowHm % 100);
      if (totMin > twNowTot + 1) continue;
    }
    const bkInfo = getMinuteBucketKey(tickDate, tick.time, mStep, isFut);
    const price = tick.price ?? tick.close;
    if (!buckets.has(bkInfo.fullKey)) {
      buckets.set(bkInfo.fullKey, {
        date: bkInfo.fullKey,
        shortDate: bkInfo.shortKey,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: tick.volume || 0,
        maValues: [null, null, null, null],
      });
    } else {
      const bk = buckets.get(bkInfo.fullKey);
      bk.high = Math.max(bk.high, price);
      bk.low = Math.min(bk.low, price);
      bk.close = price;
      bk.volume += (tick.volume || 0);
    }
  }
  const out = Array.from(buckets.values());
  for (let i = 0; i < out.length; i++) {
    out[i].prevClose = i > 0 ? out[i - 1].close : (intraday[0].prevClose || out[0].open);
  }
  return out;
}

async function setKlineTimeframe(tf) {
  state.klineTimeframe = tf;
  localStorage.setItem('kline_tf_v1', tf);
  if (state.chartMode !== 'kline') {
    switchChartMode('kline');
  }
  document.querySelectorAll('#klineTimeframeControls .tf-btn').forEach(btn => {
    const active = btn.dataset.tf === tf;
    btn.className = active
      ? 'tf-btn px-1.5 py-0.5 text-[11px] font-mono bg-slate-700 text-white font-bold transition-colors'
      : 'tf-btn px-1.5 py-0.5 text-[11px] font-mono text-sky-300 hover:bg-slate-800 hover:text-white transition-colors';
  });
  renderTimeframeConfigUI();
  await applyKlineTimeframe();
  renderMainFinancialChart();
  if (typeof broadcastSplitSyncTimeframe === 'function') broadcastSplitSyncTimeframe(tf);
  if (typeof DashboardCore !== 'undefined') {
    DashboardCore.emit('timeframe:changed', { stockId: state.currentStockId, timeframe: tf });
  }
  if (typeof syncScreenerControlsUI === 'function') syncScreenerControlsUI();
  if (
    state.instCardMode === 'screener' &&
    (state.smartScreener?.timeframe === 'follow' || state.smartScreener?.mode === 'invest_report') &&
    typeof runSmartScreener === 'function'
  ) {
    runSmartScreener(false);
  } else if (
    state.instCardMode === 'screener' &&
    state.screenerLastResult &&
    !state.screenerLastResult.backtestDate &&
    typeof getEffectiveScreenerDotSourcePane === 'function' &&
    getEffectiveScreenerDotSourcePane().id === 'primary' &&
    typeof fastRefreshScreenerBuyDots === 'function'
  ) {
    fastRefreshScreenerBuyDots(true);
  }
}

async function setPriceAdjustMode(mode) {
  state.priceAdjustMode = mode === 'adj' ? 'adj' : 'raw';
  localStorage.setItem('kline_price_adjust_v1', state.priceAdjustMode);
  document.querySelectorAll('#priceAdjustControls .adj-btn').forEach(btn => {
    const active = btn.dataset.adj === state.priceAdjustMode;
    btn.className = active
      ? 'adj-btn px-1.5 py-0.5 rounded text-[11px] bg-amber-500/20 text-amber-300 font-medium'
      : 'adj-btn px-1.5 py-0.5 rounded text-[11px] text-terminal-muted hover:text-white';
  });
  await applyKlineTimeframe();
  renderMainFinancialChart();
}

async function applyKlineTimeframe() {
  const tf = state.klineTimeframe || '1D';
  const cfg = state.tfConfigs[tf] || { label: tf, minutes: 0, defaultBars: 240 };
  const useAdj = state.priceAdjustMode === 'adj';
  const daily = (state.rawDailyKlineData || []).map(b => {
    if (useAdj && b.adjClose !== undefined) {
      return {
        ...b,
        open: b.adjOpen ?? b.open,
        high: b.adjHigh ?? b.high,
        low: b.adjLow ?? b.low,
        close: b.adjClose ?? b.close,
        prevClose: b.adjPrevClose ?? b.prevClose,
        maValues: [null, null, null, null],
      };
    }
    return { ...b, maValues: [null, null, null, null] };
  });
  let series = [];

  if (tf === '1D') {
    series = daily;
  } else if (tf === '1W') {
    series = aggregateDailyToWeekly(daily);
  } else if (tf === '1M') {
    series = aggregateDailyToMonthly(daily);
  } else {
    const mins = Math.max(1, Number(cfg.minutes) || 5);
    const cacheKey = `${state.currentStockId}_${tf}_${mins}`;
    const cachedEntry = state.intradayKlineCache[cacheKey];
    if (isIntradayKlineCacheFresh(cachedEntry, mins, state.currentStockId)) {
      series = cachedEntry.bars.map(b => ({ ...b, maValues: [null, null, null, null] }));
    } else if (state._minuteKlinePromise && state._minuteKlinePromise.key === cacheKey) {
      const pRef = state._minuteKlinePromise;
      state._minuteKlinePromise = null;
      const prefetchedBars = await pRef.promise;
      if (Array.isArray(prefetchedBars) && prefetchedBars.length) {
        series = prefetchedBars.map(b => ({ ...b, maValues: [null, null, null, null] }));
      }
    }
    if (!series.length) {
      const info = state.marketByCode[state.currentStockId] || {};
      const qInfo = state.liveQuotesMap[state.currentStockId] || {};
      const gInfo = GLOBAL_QUOTES_META[state.currentStockId] || state.globalQuotesMap[state.currentStockId] || null;
      const sec = String(state.stockMeta?.sector || '');
      const codeU = String(state.currentStockId || '').toUpperCase();
      const isIdxTf = ['TAIEX', 'TPEX', '^TWII'].includes(codeU) || sec.includes('指數');
      const isGlobalTf = !isIdxTf && (Boolean(gInfo) || sec.includes('國際') || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD'));
      const market = isIdxTf
        ? 'idx'
        : (isGlobalTf
          ? 'global'
          : ((codeU.includes('*') || codeU.startsWith('FITX') || sec.includes('期貨'))
            ? 'fut'
            : (sec.includes('上櫃') ? 'otc' : (info.market || qInfo.market || 'tse'))));
      try {
        const fetchedBars = await fetchIntradayKlineWithFallback(state.currentStockId, market, mins, undefined, false);
        if (Array.isArray(fetchedBars) && fetchedBars.length) {
          state.intradayKlineCache[cacheKey] = { ts: Date.now(), bars: fetchedBars };
          series = fetchedBars.map(b => ({ ...b, maValues: [null, null, null, null] }));
        }
      } catch (_e) {}
    }
    if (state.intradayData.length) {
      const twCalDateTf = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
      const codeU_tf = String(state.currentStockId || '').toUpperCase();
      const sec_tf = String(state.stockMeta?.sector || '');
      const isFut_tf = codeU_tf.includes('*') || codeU_tf.startsWith('FITX') || sec_tf.includes('期貨');
      const minTradeDate = (isFut_tf && state.liveQuote?.date && String(state.liveQuote.date) > twCalDateTf)
        ? twCalDateTf
        : (state.liveQuote?.date || twCalDateTf);
      if (!series.length) {
        series = aggregateIntradayTicksToBars(state.intradayData, mins, minTradeDate, isFut_tf);
      } else {
        const liveBars = aggregateIntradayTicksToBars(state.intradayData, mins, minTradeDate, isFut_tf);
        const byDate = new Map(series.map(b => [b.date, b]));
        liveBars.forEach(lb => {
          const ex = byDate.get(lb.date);
          if (ex) {
            ex.high = Math.max(ex.high, lb.high);
            ex.low = Math.min(ex.low, lb.low);
            ex.close = lb.close;
            ex.volume = Math.max(ex.volume || 0, lb.volume || 0);
          } else {
            byDate.set(lb.date, lb);
          }
        });
        series = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
        for (let i = 0; i < series.length; i++) {
          series[i].prevClose = i > 0 ? series[i - 1].close : series[i].open;
        }
      }
    }
    if (series.length) {
      const codeU_g = String(state.currentStockId || '').toUpperCase();
      const sec_g = String(state.stockMeta?.sector || '');
      const isFut_g = codeU_g.includes('*') || codeU_g.startsWith('FITX') || sec_g.includes('期貨');
      const isFutFull_g = isFut_g && isFutFullSessionCode(state.currentStockId);
      const minGap = detectMinuteKlineGaps(series, mins, state.currentStockId, isFut_g, isFutFull_g);
      if (minGap.hasGap) {
        const mkt_g = ['TAIEX', 'TPEX', '^TWII'].includes(codeU_g) || sec_g.includes('指數')
          ? 'idx'
          : (isFut_g ? 'fut' : (sec_g.includes('上櫃') ? 'otc' : (state.marketByCode[state.currentStockId]?.market || 'tse')));
        setTimeout(() => { autoHealMinuteKlineGaps(state.currentStockId, mkt_g, mins, tf); }, 80);
      }
    }
    // 清理台股現貨／指數分線中的無效空窗平盤棒（如 13:27 集合競價無量平盤）與收盤後多餘棒（> 13:30，如 13:33），對齊 XQ 官方交易時段
    if (series.length) {
      const codeU_s = String(state.currentStockId || '').toUpperCase();
      const sec_s = String(state.stockMeta?.sector || '');
      const isIdx_s = ['TAIEX', 'TPEX', '^TWII'].includes(codeU_s) || sec_s.includes('指數');
      const isGlobal_s = !isIdx_s && (Boolean(GLOBAL_QUOTES_META[state.currentStockId]) || sec_s.includes('國際') || codeU_s.startsWith('^') || codeU_s.includes('=') || codeU_s.includes('-USD'));
      const isFut_s = !isIdx_s && !isGlobal_s && (codeU_s.includes('*') || codeU_s.startsWith('FITX') || sec_s.includes('期貨'));
      if (!isFut_s && !isGlobal_s) {
        const prevLen = series.length;
        series = series.filter(b => {
          const hhmm = String(b?.date || '').slice(11, 16);
          if (hhmm && (hhmm < '09:00' || hhmm > '13:30')) return false;
          const isZeroVolFlat = Number(b?.volume || 0) <= 0 && b.open === b.high && b.high === b.low && b.low === b.close;
          return !isZeroVolFlat;
        });
        if (series.length !== prevLen) {
          for (let i = 0; i < series.length; i++) {
            series[i].prevClose = i > 0 ? series[i - 1].close : series[i].open;
          }
        }
      }
    }
  }

  state.klineData = series;
  state.klineLoadedStockId = state.currentStockId;
  const total = series.length;
  let prefBars = cfg.defaultBars;
  try {
    const savedMap = JSON.parse(localStorage.getItem('last_visible_bars_by_tf_v1') || '{}');
    if (savedMap[tf] !== undefined) prefBars = Number(savedMap[tf]);
  } catch (_e) {}
  const targetBars = prefBars > 0 ? Math.min(total, prefBars) : total;
  state.visibleCount = Math.max(1, targetBars);
  let endOffset = 0;
  if (!state._restoredOffsetOnce) {
    state._restoredOffsetOnce = true;
    endOffset = Math.max(0, parseInt(localStorage.getItem('last_view_end_offset_v1') || '0', 10) || 0);
  }
  state.viewEndIndex = Math.max(state.visibleCount, total - endOffset);
  recalculateIndicators();
  updateChartTitleBadge();
  document.querySelectorAll('.range-btn').forEach(btn => {
    const b = Number(btn.dataset.bars);
    const isMatch = (prefBars <= 0 && b === 0) || (prefBars > 0 && b === prefBars);
    btn.className = isMatch
      ? 'range-btn px-1.5 py-0.5 rounded text-[11px] bg-slate-700 text-white font-medium'
      : 'range-btn px-1.5 py-0.5 rounded text-[11px] text-terminal-muted hover:text-white hover:bg-slate-800';
  });
}

function updateChartTitleBadge() {
  const badge = document.getElementById('chartTitleBadge');
  if (!badge) return;
  if (state.chartMode === 'kline') {
    const total = state.klineData.length;
    badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-terminal-accent"></span>${state.visibleCount}/${total}`;
  } else {
    badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>即時`;
  }
}

async function refreshIntradayFromBridge(stockId, market = 'tse', signal = undefined, reqSeq = null) {
  try {
    const fetchOpts = signal ? { cache: 'no-store', signal } : { cache: 'no-store' };
    const [intraResp, k1mBars] = await Promise.all([
      fetch(`${state.bridgeUrl}/api/intraday?code=${encodeURIComponent(stockId)}`, fetchOpts).catch(() => null),
      fetchIntradayKlineWithFallback(stockId, market, 1, signal, true).catch(() => []),
    ]);
    if ((reqSeq !== null && reqSeq !== state.loadSeq) || stockId !== state.currentStockId) return;
    const liveTicks = (intraResp && intraResp.ok) ? ((await intraResp.json()).intraday || []) : [];
    if ((reqSeq !== null && reqSeq !== state.loadSeq) || stockId !== state.currentStockId) return;

    const codeU = String(stockId || '').toUpperCase();
    const isGlobal = market === 'global' || (!!GLOBAL_QUOTES_META[stockId] || codeU.startsWith('^') || codeU.includes('=') || codeU.includes('-USD')) && !['TAIEX', 'TPEX', '^TWII'].includes(codeU);
    const isFut = !isGlobal && (market === 'fut' || stockId.includes('*') || codeU.startsWith('FITX'));
    const isFutFull = isFut && isFutFullSessionCode(stockId);
    const twNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
    const twHHMM = twNow.getHours() * 100 + twNow.getMinutes();
    const twCalDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    const wantNight = isFutFull && (twHHMM >= 1450 || twHHMM < 600);
    const validHHMM = (t) => {
      if (!t || !t.includes(':')) return false;
      if (isGlobal) return true;
      if (!isFut) return t >= '09:00' && t <= '13:30';
      if (wantNight) {
        if (twHHMM >= 1450) return t >= '15:00' && t <= '23:59';
        return t >= '15:00' || t <= '05:05';
      }
      return t >= '08:45' && t <= '13:45';
    };
    const sessionOrder = (t, rawDate = '') => {
      if (isGlobal && rawDate) return rawDate;
      const [h, m] = String(t || '00:00').split(':').map(Number);
      const tot = (h || 0) * 60 + (m || 0);
      return (wantNight && h < 6) ? (tot + 1440) : tot;
    };

    const byTime = new Map();
    const todayStr = state.liveQuote?.date || twCalDate;
    if (k1mBars.length) {
      const latestDay = String(k1mBars[k1mBars.length - 1].date).slice(0, 10);
      const dayBarsOnly = isFut ? k1mBars.filter(b => b.session === 'day' || (!b.session && String(b.date || '').slice(11, 16) >= '08:45' && String(b.date || '').slice(11, 16) <= '13:45')) : [];
      const latestFutDayDate = dayBarsOnly.length ? String(dayBarsOnly[dayBarsOnly.length - 1].date).slice(0, 10) : latestDay;
      const hasLiveDayTicks = isFut && !wantNight && liveTicks.some(t => {
        const hm = String(t?.time || '').slice(0, 5);
        return hm >= '08:45' && hm <= '13:45';
      });
      if (latestDay === todayStr || !liveTicks.length || wantNight || isGlobal || (isFut && !wantNight && latestFutDayDate === todayStr)) {
        const sessionBars = k1mBars.filter(b => {
          const dStr = String(b.date || '');
          const hhmm = dStr.slice(11, 16);
          if (!validHHMM(hhmm)) return false;
          if (isGlobal) return true;
          if (wantNight) {
            if (b.session && b.session !== 'night') return false;
            if (twHHMM >= 1450 && !dStr.startsWith(twCalDate)) return false;
            return true;
          }
          if (isFut) {
            if (b.session && b.session !== 'day') return false;
            if (hasLiveDayTicks && !dStr.startsWith(todayStr)) return false;
            return dStr.startsWith(latestFutDayDate);
          }
          return dStr.startsWith(latestDay);
        });
        const decPrecision = isGlobal ? getPriceDecimals(stockId, sessionBars[0]?.close) : 2;
        const refPrevClose = state.liveQuote?.prevClose || state.klineData?.[state.klineData.length - 1]?.prevClose || sessionBars[0]?.prevClose || sessionBars[0]?.open;
        let cumPV = 0, cumV = 0;
        sessionBars.forEach(b => {
          const dStr = String(b.date || '');
          const hhmm = dStr.slice(11, 16);
          const v = b.volume || 0;
          cumPV += b.close * v;
          cumV += v;
          byTime.set(isGlobal ? dStr : hhmm, {
            time: hhmm,
            rawDate: dStr,
            price: b.close,
            close: b.close,
            avgPrice: cumV > 0 ? Number((cumPV / cumV).toFixed(decPrecision)) : b.close,
            volume: v,
            prevClose: refPrevClose,
          });
        });
      }
    }
    liveTicks.forEach(t => {
      const hhmm = t && t.time ? String(t.time).slice(0, 5) : '';
      if (hhmm && validHHMM(hhmm)) {
        const existing = byTime.get(hhmm);
        const p = Number(t.price || t.close || 0);
        let ap = Number(t.avgPrice || 0);
        if (!(ap > 0 && p > 0 && Math.abs(ap - p) < p * 0.25)) {
          ap = existing?.avgPrice || p;
        }
        const rawV = Number(t.volume || 0);
        const qTotal = Number(state.liveQuote?.volume || 0);
        const barVol = (existing && qTotal > 0 && rawV >= qTotal * 0.5) ? existing.volume : rawV;
        byTime.set(hhmm, { ...t, price: p, close: p, avgPrice: ap, volume: barVol });
      }
    });

    const merged = Array.from(byTime.values()).sort((a, b) => {
      if (isGlobal && a.rawDate && b.rawDate) return a.rawDate.localeCompare(b.rawDate);
      return sessionOrder(a.time, a.rawDate) - sessionOrder(b.time, b.rawDate);
    });
    // 若合併資料中有任何 avgPrice 偏差過大（舊快取污染），重算平滑量價加權均線
    if (merged.length) {
      const hasCorruptAvg = merged.some(m => !m.avgPrice || Math.abs(m.avgPrice - m.price) > m.price * 0.25);
      if (hasCorruptAvg) {
        let rPV = 0, rV = 0;
        merged.forEach(m => {
          const v = m.volume || 1;
          rPV += m.price * v;
          rV += v;
          m.avgPrice = Number((rPV / rV).toFixed(2));
        });
      }
      if (reqSeq !== null && reqSeq !== state.loadSeq) return;
      if (stockId !== state.currentStockId) return;
      state.intradayData = merged;
      if (!state.isLoadingStock) recalculateIndicators();
    }
  } catch (_e) {
    // 本機 Bridge 未啟動時保持空陣列，不產生假分時資料
  }
}

let _liveRenderPending = false;
let _liveRenderTimer = null;
let _lastLiveRenderTs = 0;
function scheduleLiveChartRedraw() {
  if (_liveRenderPending) return;
  const now = performance.now();
  const minIntervalMs = 100;
  const wait = Math.max(0, minIntervalMs - (now - _lastLiveRenderTs));
  _liveRenderPending = true;
  const flush = () => {
    _liveRenderTimer = null;
    requestAnimationFrame(() => {
      _liveRenderPending = false;
      _lastLiveRenderTs = performance.now();
      updateHeaderAndSidePanels();
      renderMainFinancialChart();
      if (state.instCardMode !== 'institutional') {
        if (typeof renderRightIntradayChart === 'function') renderRightIntradayChart();
        if (typeof renderRightTickTape === 'function') renderRightTickTape();
      }
    });
  };
  if (wait > 16) {
    _liveRenderTimer = setTimeout(flush, wait);
  } else {
    flush();
  }
}

function syncDailyBarWithLiveQuote(quote, isGlobalQuote = false, isFutQuote = false) {
  if (!quote || !quote.date || quote.price === null || quote.price === undefined) {
    return { isWeekday: false, canPushNewDailyBar: false };
  }
  const qDateObj = new Date(quote.date.replace(/\//g, '-') + 'T00:00:00');
  const isWeekday = !isNaN(qDateObj.getTime()) && qDateObj.getDay() >= 1 && qDateObj.getDay() <= 5;
  const twNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  const twDateStr = `${twNow.getFullYear()}/${String(twNow.getMonth() + 1).padStart(2, '0')}/${String(twNow.getDate()).padStart(2, '0')}`;
  const twHHMM = `${String(twNow.getHours()).padStart(2, '0')}:${String(twNow.getMinutes()).padStart(2, '0')}`;
  const marketOpenedForNewBar = isGlobalQuote
    ? true
    : (isFutQuote
      ? (quote.date < twDateStr ||
        (quote.date === twDateStr && (twHHMM <= '05:05' || twHHMM >= '08:45')) ||
        (quote.date > twDateStr && (twHHMM >= '15:00' || twNow.getDay() === 0 || twNow.getDay() === 6)))
      : (quote.date < twDateStr || (quote.date === twDateStr && twHHMM >= '09:00')));
  const rawLastForDup = state.rawDailyKlineData.length ? state.rawDailyKlineData[state.rawDailyKlineData.length - 1] : null;
  const isSameOhlcAsLast = Boolean(
    rawLastForDup &&
    Math.abs(Number(quote.open || quote.price) - Number(rawLastForDup.open)) < 0.005 &&
    Math.abs(Number(quote.high || quote.price) - Number(rawLastForDup.high)) < 0.005 &&
    Math.abs(Number(quote.low || quote.price) - Number(rawLastForDup.low)) < 0.005 &&
    Math.abs(Number(quote.price) - Number(rawLastForDup.close)) < 0.005
  );
  const qPcNum = Number(quote.prevClose || 0);
  const lastPcNum = Number(rawLastForDup?.prevClose || 0);
  const lastClsNum = Number(rawLastForDup?.close || 0);
  const isStaleHolidayQuote = Boolean(
    rawLastForDup &&
    qPcNum > 0 && lastPcNum > 0 &&
    Math.abs(qPcNum - lastPcNum) < 0.005 &&
    Math.abs(qPcNum - lastClsNum) >= 0.005
  );
  const qCodeUpper = String(quote.code || '').toUpperCase();
  const isIdxQuote = !isGlobalQuote && !isFutQuote && (['TAIEX', 'TPEX', '^TWII'].includes(qCodeUpper) || String(state.stockMeta?.sector || '').includes('指數'));
  const idxLiveAmtYuan = isIdxQuote
    ? (Number(quote.amount) > 0 ? Math.round(Number(quote.amount)) : (Number(quote.volume) > 0 ? Math.round(Number(quote.volume) * 10000) : 0))
    : 0;
  const canPushNewDailyBar = isWeekday && marketOpenedForNewBar && !isSameOhlcAsLast && !isStaleHolidayQuote && (isGlobalQuote || isIdxQuote || Number(quote.volume || 0) > 0);
  if (state.rawDailyKlineData.length) {
    const rawLast = state.rawDailyKlineData[state.rawDailyKlineData.length - 1];
    if (quote.date === rawLast.date || !isWeekday) {
      rawLast.close = quote.price;
      rawLast.high = Math.max(rawLast.high, quote.high || quote.price);
      rawLast.low = Math.min(rawLast.low, quote.low || quote.price);
      rawLast.adjClose = rawLast.close;
      rawLast.adjHigh = rawLast.high;
      rawLast.adjLow = rawLast.low;
      rawLast.adjOpen = rawLast.open;
      if (isIdxQuote) {
        if (idxLiveAmtYuan > 0) rawLast.amount = Math.max(Number(rawLast.amount || 0), idxLiveAmtYuan);
      } else {
        if (quote.volume) rawLast.volume = Math.max(rawLast.volume || 0, quote.volume);
        if (Number(quote.amount) > 0) {
          rawLast.amount = Math.max(Number(rawLast.amount || 0), Math.round(Number(quote.amount)));
        } else if (!isFutQuote && !isGlobalQuote && rawLast.volume > 0 && !(rawLast.amount > 0)) {
          rawLast.amount = Math.round(rawLast.close * rawLast.volume * 1000);
        }
      }
      if (isFutQuote && Number(quote.prevClose) > 0) {
        rawLast.prevClose = Number(quote.prevClose);
        rawLast.adjPrevClose = Number(quote.prevClose);
      }
    } else if (quote.date > rawLast.date && canPushNewDailyBar) {
      const ro = quote.open || quote.price;
      const rh = quote.high || quote.price;
      const rl = quote.low || quote.price;
      const rc = quote.price;
      const rp = quote.prevClose || rawLast.close;
      const pushVol = isIdxQuote ? 0 : (quote.volume || 0);
      const pushAmt = isIdxQuote
        ? idxLiveAmtYuan
        : (Number(quote.amount) > 0 ? Math.round(Number(quote.amount)) : ((!isFutQuote && !isGlobalQuote && pushVol > 0) ? Math.round(rc * pushVol * 1000) : 0));
      state.rawDailyKlineData.push({
        date: quote.date,
        shortDate: quote.date.slice(5),
        open: ro,
        high: rh,
        low: rl,
        close: rc,
        adjOpen: ro,
        adjHigh: rh,
        adjLow: rl,
        adjClose: rc,
        volume: pushVol,
        amount: pushAmt,
        prevClose: rp,
        adjPrevClose: rp,
        maValues: [null, null, null, null]
      });
    }
  }
  return { isWeekday, canPushNewDailyBar };
}

function applyLiveQuote(quote) {
  if (!quote || quote.code !== state.currentStockId || state.isLoadingStock) return;
  if (!state.stockMeta || state.stockMeta.code !== quote.code) return;
  const prevQ = state.liveQuote;
  const ohlcvChanged = !(
    prevQ &&
    prevQ.code === quote.code &&
    prevQ.price === quote.price &&
    prevQ.open === quote.open &&
    prevQ.high === quote.high &&
    prevQ.low === quote.low &&
    prevQ.prevClose === quote.prevClose &&
    prevQ.volume === quote.volume &&
    prevQ.date === quote.date
  );
  const bookChanged = !(
    prevQ &&
    prevQ.bid === quote.bid &&
    prevQ.ask === quote.ask
  );
  state.liveQuote = quote;
  if (!ohlcvChanged) {
    // 僅時間心跳或買賣五檔微跳（無真實成交價量異動）：僅原地更新時間與買賣價文字，絕不觸發主圖/副圖重繪與指標重算
    updateDataSourceBadge();
    const timeEl = document.getElementById('rightTapeTime');
    if (timeEl && quote.time && timeEl.textContent !== quote.time) timeEl.textContent = quote.time;
    if (bookChanged && typeof patchRightQuoteBidAsk === 'function') {
      patchRightQuoteBidAsk(quote);
    }
    return;
  }

  // 0. 記錄真實成交明細 (Tick Tape) 與內外盤累計
  let tickDeltaVol = 0;
  if (quote.price !== null && quote.time) {
    const io = state.innerOuter;
    const curV = quote.volume || 0;
    const deltaVol = (io.lastVol !== null && curV >= io.lastVol) ? (curV - io.lastVol) : 0;
    tickDeltaVol = deltaVol;
    let side = 'mid';
    if (quote.ask && quote.price >= quote.ask) side = 'outer';
    else if (quote.bid && quote.price <= quote.bid) side = 'inner';
    else if (io.lastPrice !== null) {
      side = quote.price > io.lastPrice ? 'outer' : (quote.price < io.lastPrice ? 'inner' : 'mid');
    }
    if (deltaVol > 0 || (io.lastPrice !== null && quote.price !== io.lastPrice) || !state.tickTape.length) {
      if (side === 'outer') io.outer += deltaVol;
      else if (side === 'inner') io.inner += deltaVol;
      state.tickTape.unshift({
        time: String(quote.time).slice(0, 8),
        price: quote.price,
        prevClose: quote.prevClose,
        deltaVol,
        totalVol: curV,
        side,
      });
      if (state.tickTape.length > 60) state.tickTape.length = 60;
    }
    io.lastVol = curV;
    io.lastPrice = quote.price;
  }

  // 1. 將即時跳動報價推入即時分時陣列 (現貨僅限 09:00~13:30，期貨依日/夜盤別不混雜，國際商品全時段)
  const qCodeU = String(quote.code || '').toUpperCase();
  const isGlobalQuote = !!GLOBAL_QUOTES_META[quote.code] || (state.stockMeta?.sector || '').includes('國際') || (!['TAIEX', 'TPEX', '^TWII'].includes(qCodeU) && (qCodeU.startsWith('^') || qCodeU.includes('=') || qCodeU.includes('-USD')));
  const isFutQuote = !isGlobalQuote && (quote.code.includes('*') || qCodeU.startsWith('FITX') || (state.stockMeta?.sector || '').includes('期貨'));
  const isFutFullQuote = isFutQuote && isFutFullSessionCode(quote.code);
  const qHHMM = quote.time ? String(quote.time).slice(0, 5) : '';
  const inCashSession = isGlobalQuote
    ? Boolean(qHHMM)
    : (isFutQuote
      ? (isFutFullQuote
        ? ((qHHMM >= '08:45' && qHHMM <= '13:45') || qHHMM >= '15:00' || qHHMM <= '05:05')
        : (qHHMM >= '08:45' && qHHMM <= '13:45'))
      : (qHHMM >= '09:00' && qHHMM <= '13:30'));

  if (quote.price !== null && quote.price > 0 && qHHMM && inCashSession) {
    const lastIn = state.intradayData[state.intradayData.length - 1];
    if (lastIn && lastIn.time === qHHMM) {
      lastIn.price = quote.price;
      lastIn.close = quote.price;
      if (tickDeltaVol > 0) lastIn.volume = (lastIn.volume || 0) + tickDeltaVol;
      if (!(lastIn.avgPrice > 0 && Math.abs(lastIn.avgPrice - quote.price) < quote.price * 0.25)) {
        lastIn.avgPrice = quote.price;
      }
    } else {
      const prevAvg = (lastIn && lastIn.avgPrice > 0 && Math.abs(lastIn.avgPrice - quote.price) < quote.price * 0.25)
        ? lastIn.avgPrice
        : quote.price;
      state.intradayData.push({
        time: qHHMM,
        rawDate: `${(isFutQuote && qHHMM >= '15:00') ? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/') : (quote.date || '')} ${qHHMM}`,
        price: quote.price,
        close: quote.price,
        avgPrice: prevAvg,
        volume: tickDeltaVol,
        prevClose: quote.prevClose || quote.price,
      });
      computeSeriesIndicators(state.intradayData);
    }
  }

  // 2. 同步更新原始日線與當前檢視週期的 K 棒（日/周/月 vs 分線分別處理；未開盤或盤前重複快照不得提前新增明日 K 棒）
  if (quote.date && quote.price !== null) {
    const { isWeekday, canPushNewDailyBar } = syncDailyBarWithLiveQuote(quote, isGlobalQuote, isFutQuote);
    const tf = state.klineTimeframe || '1D';

    const twCalDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    const minBarDate = (isFutQuote && (qHHMM >= '15:00' || qHHMM <= '05:05')) ? twCalDate : quote.date;

    if (!state.klineData.length && tf.endsWith('m') && inCashSession) {
      const mins = Math.max(1, Number(state.tfConfigs[tf]?.minutes) || 5);
      const bk = getMinuteBucketKey(minBarDate, quote.time, mins, isFutQuote);
      state.klineData.push({
        date: bk.fullKey,
        shortDate: bk.shortKey,
        open: quote.price,
        high: quote.price,
        low: quote.price,
        close: quote.price,
        volume: 0,
        prevClose: quote.prevClose || quote.price,
        maValues: [null, null, null, null]
      });
      state.visibleCount = 1;
      state.viewEndIndex = 1;
      recalculateIndicators();
      updateChartTitleBadge();
    } else if (state.klineData.length) {
      const last = state.klineData[state.klineData.length - 1];
      const wasAtEnd = state.viewEndIndex >= state.klineData.length;
      let pushedNewBar = false;
      if (tf.endsWith('m')) {
        if (!inCashSession) {
          // 現貨收盤後 (13:30 之後) 不再產生假橫盤分 K 棒
        } else {
          const mins = Math.max(1, Number(state.tfConfigs[tf]?.minutes) || 5);
          const bk = getMinuteBucketKey(minBarDate, quote.time, mins, isFutQuote);
          if (last.date === bk.fullKey) {
            last.close = quote.price;
            last.high = Math.max(last.high, quote.price);
            last.low = Math.min(last.low, quote.price);
            if (tickDeltaVol > 0) last.volume = (last.volume || 0) + tickDeltaVol;
          } else if (bk.fullKey > last.date) {
            const prevFullDate = String(last.date || '');
            state.klineData.push({
              date: bk.fullKey,
              shortDate: bk.shortKey,
              open: quote.price,
              high: quote.price,
              low: quote.price,
              close: quote.price,
              volume: tickDeltaVol,
              prevClose: last.close,
              maValues: [null, null, null, null]
            });
            pushedNewBar = true;
            if (wasAtEnd) state.viewEndIndex = state.klineData.length;
            updateChartTitleBadge();
            // 若新進分K與前一根跳空超過 1 個週期（例如短暫斷線或喚醒），立即自動背景補齊中間缺漏分K
            if (!isGlobalQuote && prevFullDate.length >= 16 && bk.fullKey.length >= 16 && prevFullDate.slice(0, 10) === bk.fullKey.slice(0, 10)) {
              const tPrev = (parseInt(prevFullDate.slice(11, 13), 10) || 0) * 60 + (parseInt(prevFullDate.slice(14, 16), 10) || 0);
              const tCur = (parseInt(bk.fullKey.slice(11, 13), 10) || 0) * 60 + (parseInt(bk.fullKey.slice(14, 16), 10) || 0);
              const isNaturalFutBreak = isFutQuote && ((tPrev <= 825 && tCur >= 900) || (tPrev <= 300 && tCur >= 525));
              if (!isNaturalFutBreak && (tCur - tPrev) > mins) {
                const mktAuto = isFutQuote ? 'fut' : (['TAIEX', 'TPEX', '^TWII'].includes(String(state.currentStockId || '').toUpperCase()) ? 'idx' : (state.marketByCode[state.currentStockId]?.market || 'tse'));
                autoHealMinuteKlineGaps(state.currentStockId, mktAuto, mins, tf);
              }
            }
          }
        }
      } else {
        const allowUpdateHistBar = !quote.preMarket || canPushNewDailyBar;
        if (allowUpdateHistBar && (quote.date === last.date || !isWeekday || tf === '1W' || tf === '1M')) {
          last.close = quote.price;
          last.high = Math.max(last.high, quote.high || quote.price);
          last.low = Math.min(last.low, quote.low || quote.price);
          if (quote.volume && tf === '1D') last.volume = quote.volume;
          if (isFutQuote && tf === '1D' && Number(quote.prevClose) > 0) {
            last.prevClose = Number(quote.prevClose);
            last.adjPrevClose = Number(quote.prevClose);
          }
        } else if (quote.date > last.date && canPushNewDailyBar) {
          state.klineData.push({
            date: quote.date,
            shortDate: quote.date.slice(5),
            open: quote.open || quote.price,
            high: quote.high || quote.price,
            low: quote.low || quote.price,
            close: quote.price,
            volume: quote.volume || 0,
            prevClose: quote.prevClose || last.close,
            maValues: [null, null, null, null]
          });
          pushedNewBar = true;
          if (wasAtEnd) state.viewEndIndex = state.klineData.length;
          updateChartTitleBadge();
        }
      }
      const nowTs = Date.now();
      if (pushedNewBar || !state._lastLiveIndTs || nowTs - state._lastLiveIndTs >= 450) {
        state._lastLiveIndTs = nowTs;
        const tailStart = Math.max(0, state.klineData.length - 400);
        computeSeriesIndicators(state.klineData.slice(tailStart), true);
        if (state.flagshipCfg?.enableSystem) {
          const bestLookback = Number(state.flagshipCfg?.bestMaStatMode);
          const needWin = Math.max(1200, (state.visibleCount || 240) + 600, Number.isFinite(bestLookback) && bestLookback > 0 ? bestLookback + 350 : 900);
          const useTailFlagship = state.klineData.length > needWin + 200 && bestLookback !== -1;
          computeFlagshipIndicators(useTailFlagship ? state.klineData.slice(-needWin) : state.klineData);
        }
      }
    }
  }

  scheduleLiveChartRedraw();
}

let _lastBridgeMsgTs = 0;
let _bridgeWatchdogTimer = null;
let _bridgePollTimer = null;
let _bridgePollInFlight = false;
let _remotePollFailCount = 0;

function isRemoteBridgeUrl(url) {
  const s = String(url || '').trim();
  return Boolean(s) && !s.includes('127.0.0.1') && !s.includes('localhost');
}

function handleBridgeSnapshotPayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  _lastBridgeMsgTs = Date.now();
  _remotePollFailCount = 0;
  state.bridgeReachable = true;
  state.bridgeStatus = payload.status || null;
  if (!window.__IS_SPLIT_CHILD_PANE) {
    const remoteSettingsTs = Number(payload.status?.settingsUpdatedAt || 0);
    const localSettingsTs = Number(localStorage.getItem('dashboard_settings_updated_at_v1') || 0);
    if (remoteSettingsTs > localSettingsTs && typeof rehydrateSettingsIfNewer === 'function') {
      rehydrateSettingsIfNewer();
    }
    if (typeof broadcastSplitLiveSnapshot === 'function') {
      broadcastSplitLiveSnapshot(payload);
    }
  }
  if (payload.quotes) {
    const changedCodes = new Set();
    for (const [k, nextQ] of Object.entries(payload.quotes)) {
      const prevQ = state.liveQuotesMap[k];
      if (
        !prevQ ||
        prevQ.price !== nextQ?.price ||
        prevQ.volume !== nextQ?.volume ||
        prevQ.prevClose !== nextQ?.prevClose ||
        prevQ.date !== nextQ?.date
      ) {
        changedCodes.add(k);
      }
      state.liveQuotesMap[k] = nextQ;
    }
    if (changedCodes.size) {
      if (state.instCardMode === 'xq_groups') {
        if (typeof patchXqGroupListQuotes === 'function') patchXqGroupListQuotes(changedCodes);
        else renderXqGroupList();
      } else if (state.instCardMode === 'screener' && state.screenerLastResult) {
        if (typeof patchSmartScreenerRowPrices === 'function' && patchSmartScreenerRowPrices(changedCodes)) {
          // 原地更新現價與漲跌幅，不重建 DOM 避免最佳買點小圓點閃爍動畫歸零卡頓
        } else {
          const nowSc = Date.now();
          if (!state._lastScreenerLivePatchTs || nowSc - state._lastScreenerLivePatchTs >= 1500) {
            state._lastScreenerLivePatchTs = nowSc;
            renderSmartScreenerList();
          }
        }
      }
    }
  }
  const q = payload.quotes ? payload.quotes[state.currentStockId] : null;
  if (q && state.stockMeta && state.stockMeta.code === state.currentStockId && !state.isLoadingStock) {
    applyLiveQuote(q);
  } else {
    updateDataSourceBadge();
  }
}

function mapStockIdToCnyesSymbol(stockId) {
  const s = String(stockId || '').trim();
  const cu = s.toUpperCase();
  if (!s) return null;
  if (cu === 'TAIEX' || cu === '^TWII') return 'TWS:TSE01:INDEX';
  if (cu === 'TPEX' || cu === '^TWOII') return 'TWS:OTC01:INDEX';
  if (cu.includes('FITXN') || cu.endsWith('N*1')) return 'TWF:TXF:FUTURES';
  if (typeof GLOBAL_QUOTES_META === 'object' && GLOBAL_QUOTES_META[s]?.cnyes) return GLOBAL_QUOTES_META[s].cnyes;
  if (/^[A-Z]{1,5}(\.[A-Z])?$/.test(cu)) return `USS:${cu}:STOCK`;
  if (/^[0-9A-Za-z]{4,6}$/.test(s) && !cu.startsWith('FITX')) return `TWS:${s}:STOCK`;
  return null;
}

let _directCnyesInFlight = false;
async function pollDirectCnyesQuoteFallback(stockId = state.currentStockId) {
  if (_directCnyesInFlight || !stockId) return false;
  const csym = mapStockIdToCnyesSymbol(stockId);
  _directCnyesInFlight = true;
  try {
    // 同步收集：目前主圖標的 ＋ 指數／台指期 ＋ 目前「XQ報價組合」全部個股 ＋「我的關注」個股
    const symToCodes = new Map();
    const addTarget = (code) => {
      const c = String(code || '').trim();
      if (!c) return;
      const s = mapStockIdToCnyesSymbol(c);
      if (!s) return;
      if (!symToCodes.has(s)) symToCodes.set(s, new Set());
      symToCodes.get(s).add(c);
    };
    addTarget(stockId);
    addTarget('TAIEX');
    addTarget('TPEx');
    addTarget('FITXN*1');

    const activeGrp = state.xqGroups?.[state.selectedXqGroupIdx];
    if (activeGrp && Array.isArray(activeGrp.items)) {
      for (const row of activeGrp.items) {
        if (row && row.kind === 'item' && row.code) addTarget(row.code);
      }
    }
    if (Array.isArray(state.watchlist)) {
      for (const w of state.watchlist) {
        if (w && w.code) addTarget(w.code);
      }
    }

    const allSyms = Array.from(symToCodes.keys());
    if (!allSyms.length) return false;

    // 分批並行向鉅亨網批次報價 API 查詢（每批最多 35 檔，兼顧速度與 URL 長度上限）
    const chunks = [];
    for (let i = 0; i < allSyms.length; i += 35) {
      chunks.push(allSyms.slice(i, i + 35));
    }
    const batchResults = await Promise.all(chunks.map(async (chunk) => {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 5000);
      try {
        const resp = await fetch(`https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${chunk.join(',')}`, {
          signal: ctrl.signal,
          cache: 'no-store',
        });
        if (!resp.ok) return [];
        const json = await resp.json();
        return Array.isArray(json?.data) ? json.data : [];
      } catch (_e) {
        return [];
      } finally {
        clearTimeout(tid);
      }
    }));

    const items = batchResults.flat();
    if (!items.length) return false;

    const nowTw = new Date(Date.now() + 8 * 3600000);
    const hhmmNow = nowTw.getUTCHours() * 100 + nowTw.getUTCMinutes();
    const twDateStr = nowTw.toISOString().slice(0, 10).replace(/-/g, '/');
    const futDateStr = (() => {
      const d = new Date(Date.now() + 8 * 3600000);
      if (d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 2);
      else if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
      else if (hhmmNow >= 1500) {
        d.setUTCDate(d.getUTCDate() + 1);
        while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
      }
      return d.toISOString().slice(0, 10).replace(/-/g, '/');
    })();

    let matchedCur = false;
    const changedCodes = new Set();
    for (const it of items) {
      const symKey = String(it['0'] || '');
      const codes = symToCodes.get(symKey);
      if (!codes || it['6'] == null || Number(it['6']) <= 0) continue;
      const px = Number(it['6']);
      const prev = Number(it['21'] ?? px);
      const op = Number(it['19'] ?? px);
      const hi = Math.max(Number(it['12'] ?? px), op, px);
      const lo = Math.min(Number(it['13'] ?? px), op, px);
      const vol = Math.round(Number(it['200013'] ?? it['800001'] ?? 0));
      const amtYuan = Number(it['200067'] ?? 0) || null;
      const ts = Number(it['200007'] || 0);
      const dtObj = ts > 1e9 ? new Date(ts * 1000) : new Date();
      const tStr = dtObj.toLocaleTimeString('en-GB', { timeZone: 'Asia/Taipei', hour12: false });
      for (const code of codes) {
        const dStr = code === 'FITXN*1' ? futDateStr : dtObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
        const prevQ = state.liveQuotesMap[code];
        const qObj = {
          code,
          name: String(it['200009'] || code),
          price: px,
          open: op,
          high: hi,
          low: lo,
          prevClose: prev,
          volume: vol,
          amount: amtYuan,
          time: tStr,
          date: dStr || twDateStr,
          source: 'cnyes_browser',
        };
        if (
          !prevQ ||
          prevQ.price !== qObj.price ||
          prevQ.volume !== qObj.volume ||
          prevQ.prevClose !== qObj.prevClose ||
          prevQ.date !== qObj.date
        ) {
          changedCodes.add(code);
        }
        state.liveQuotesMap[code] = qObj;
        if (code === state.currentStockId) matchedCur = true;
      }
    }

    if (changedCodes.size) {
      if (state.instCardMode === 'xq_groups') {
        if (typeof patchXqGroupListQuotes === 'function') patchXqGroupListQuotes(changedCodes);
        else if (typeof renderXqGroupList === 'function') renderXqGroupList();
      } else if (state.instCardMode === 'watchlist' && typeof renderInstCardWatchlist === 'function') {
        renderInstCardWatchlist();
      } else if (state.instCardMode === 'screener' && state.screenerLastResult && typeof renderSmartScreenerList === 'function') {
        if (typeof patchSmartScreenerRowPrices === 'function' && patchSmartScreenerRowPrices(changedCodes)) {
          // 原地更新現價與漲跌幅，保留小圓點連續閃爍
        } else {
          const nowSc = Date.now();
          if (!state._lastScreenerLivePatchTs || nowSc - state._lastScreenerLivePatchTs >= 1500) {
            state._lastScreenerLivePatchTs = nowSc;
            renderSmartScreenerList();
          }
        }
      }
    }

    if (!state.bridgeStatus?.ddeConnected && (!state.bridgeStatus?.updatedAt || (Date.now() - _lastBridgeMsgTs > 8000))) {
      state.bridgeStatus = {
        ...(state.bridgeStatus || {}),
        activeSource: 'cnyes_browser',
        marketOpen: true,
        lastError: '本機 Bridge 暫離線，瀏覽器已自動直連鉅亨網即時報價（持續背景偵測 XQ/Bridge 回連）',
      };
    }
    if (matchedCur && state.stockMeta?.code === state.currentStockId && !state.isLoadingStock) {
      applyLiveQuote(state.liveQuotesMap[state.currentStockId]);
    } else {
      updateDataSourceBadge();
    }
    return matchedCur || changedCodes.size > 0;
  } catch (_e) {
    return false;
  } finally {
    _directCnyesInFlight = false;
  }
}

async function pollBridgeQuotesOnce(timeoutMs = 3500, ensureLive = false) {
  if (!state.bridgeUrl || _bridgePollInFlight) return false;
  _bridgePollInFlight = true;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const qUrl = `${state.bridgeUrl}/api/quotes${ensureLive ? '?ensure_live=1' : ''}`;
    const resp = await fetch(qUrl, { signal: ctrl.signal, cache: 'no-store' });
    if (resp.ok) {
      const payload = await resp.json();
      handleBridgeSnapshotPayload(payload);
      return true;
    }
  } catch (_e) {
  } finally {
    clearTimeout(tid);
    _bridgePollInFlight = false;
  }
  return false;
}

function scheduleRemoteBridgePoll() {
  clearTimeout(_bridgePollTimer);
  if (!isRemoteBridgeUrl(state.bridgeUrl)) return;
  if (state._cloudIdleSleeping) return;
  const intervalMs = state.bridgeStatus?.marketOpen ? 1500 : 5000;
  _bridgePollTimer = setTimeout(async () => {
    if (!document.hidden && !state._cloudIdleSleeping) {
      const ok = await pollBridgeQuotesOnce(3500, _remotePollFailCount > 0);
      if (!ok) {
        _remotePollFailCount++;
        await pollDirectCnyesQuoteFallback(state.currentStockId);
        if (_remotePollFailCount >= 2 && typeof refreshRemoteTunnelUrlIfChanged === 'function') {
          await refreshRemoteTunnelUrlIfChanged(false);
        }
      }
    }
    if (!state._cloudIdleSleeping) scheduleRemoteBridgePoll();
  }, intervalMs);
}

function scheduleDirectCnyesPoll() {
  clearTimeout(_bridgePollTimer);
  const pref = state.preferredDataSource || 'auto';
  if (pref !== 'cnyes_direct' && pref !== 'finmind') return;
  const intervalMs = state.bridgeStatus?.marketOpen ? 2500 : 5000;
  _bridgePollTimer = setTimeout(async () => {
    if (!document.hidden) {
      await pollDirectCnyesQuoteFallback(state.currentStockId);
    }
    scheduleDirectCnyesPoll();
  }, intervalMs);
}

function connectLiveBridge() {
  if (bridgeEventSource) {
    bridgeEventSource.close();
    bridgeEventSource = null;
  }
  clearTimeout(_bridgePollTimer);
  _bridgePollTimer = null;
  const inp = document.getElementById('bridgeUrlInput');
  if (inp) inp.value = state.bridgeUrl;
  _lastBridgeMsgTs = Date.now();

  const pref = state.preferredDataSource || 'auto';
  if (pref === 'cnyes_direct' || pref === 'finmind') {
    state.bridgeStatus = {
      ...(state.bridgeStatus || {}),
      activeSource: 'cnyes_browser',
      ddeConnected: false,
      lastError: pref === 'finmind'
        ? '手動模式：FinMind 日線 + 鉅亨網即時報價'
        : '手動模式：鉅亨網公開直連（免開電腦橋接）',
    };
    updateDataSourceBadge();
    pollDirectCnyesQuoteFallback(state.currentStockId);
    scheduleDirectCnyesPoll();
    return;
  }

  if (window.__IS_SPLIT_CHILD_PANE) {
    // 分割子視窗由主視窗統一廣播即時報價（避免多窗開多條 SSE 撞到瀏覽器同源 6 連線上限造成逾時閃跳）
    pollBridgeQuotesOnce(3500, false);
    return;
  }

  pollBridgeQuotesOnce(3500, true).then((ok) => {
    if (!ok) pollDirectCnyesQuoteFallback(state.currentStockId);
  });

  if (isRemoteBridgeUrl(state.bridgeUrl)) {
    // 遠端 Cloudflare Tunnel 環境中 SSE 易被緩衝阻斷，直接使用穩定 HTTP 輪詢 /api/quotes（斷線自動直連鉅亨網備援）
    scheduleRemoteBridgePoll();
    return;
  }

  try {
    bridgeEventSource = new EventSource(`${state.bridgeUrl}/api/stream`);
    bridgeEventSource.onmessage = (evt) => {
      try {
        handleBridgeSnapshotPayload(JSON.parse(evt.data));
      } catch (_e) {}
    };
    bridgeEventSource.onerror = () => {
      if (Date.now() - _lastBridgeMsgTs > 6000) {
        pollDirectCnyesQuoteFallback(state.currentStockId);
      }
    };
  } catch (_e) {
    pollDirectCnyesQuoteFallback(state.currentStockId);
  }

  if (!_bridgeWatchdogTimer) {
    _bridgeWatchdogTimer = setInterval(async () => {
      const curPref = state.preferredDataSource || 'auto';
      if (curPref === 'cnyes_direct' || curPref === 'finmind') return;
      if (isRemoteBridgeUrl(state.bridgeUrl)) return;
      const dead = !bridgeEventSource || bridgeEventSource.readyState === EventSource.CLOSED;
      const elapsed = Date.now() - _lastBridgeMsgTs;
      if (elapsed > 5000) {
        const ok = await pollBridgeQuotesOnce(2500, true);
        if (!ok) {
          await pollDirectCnyesQuoteFallback(state.currentStockId);
        }
      }
      if (dead || elapsed > 12000) {
        if (typeof resolveSmartBridgeUrl === 'function') await resolveSmartBridgeUrl();
        connectLiveBridge();
      }
    }, 5000);
  }
}
