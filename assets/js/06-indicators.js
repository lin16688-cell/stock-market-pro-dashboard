/* Module: 06-indicators.js — Adjusted daily series and technical indicator engines (Flagship, RS-MACD, BBP+RSI, Tower) */

// 動態重算 K 線與即時走勢的所有自訂參數指標 (MA1~4, VMA1~2, MACD, RSI1~2)
function recalculateIndicators() {
  computeSeriesIndicators(state.klineData);
  computeSeriesIndicators(state.intradayData);
}

function getAdjustedDailySeries() {
  const raw = state.rawDailyKlineData || [];
  if (!raw.length) return [];
  const isAdj = state.priceAdjustMode === 'adj';
  return raw.map(b => ({
    date: b.date,
    shortDate: b.shortDate || String(b.date || '').slice(5),
    open: isAdj ? (b.adjOpen ?? b.open) : b.open,
    high: isAdj ? (b.adjHigh ?? b.high) : b.high,
    low: isAdj ? (b.adjLow ?? b.low) : b.low,
    close: isAdj ? (b.adjClose ?? b.close) : b.close,
    prevClose: isAdj ? (b.adjPrevClose ?? b.prevClose) : b.prevClose,
    volume: b.volume || 0,
    amount: b.amount || 0,
    maValues: [null, null, null, null],
  }));
}

function computeSingleSubSlot(targetArr, slot, sIdx) {
  if (!targetArr || !targetArr.length) return;
  if (slot.type === 'vol') {
    const codeU = String(state.currentStockId || state.stockMeta?.code || '').toUpperCase();
    const isIdxSym = ['TAIEX', 'TPEX', '^TWII'].includes(codeU) || String(state.stockMeta?.sector || '').includes('指數');
    const hasIdxAmt = isIdxSym && targetArr.some(b => Number(b.amount || 0) > 0);
    const volSeries = targetArr.map(b => {
      if (isIdxSym) {
        if (hasIdxAmt) return Number(b.amount || 0) / 100000000;
        return Number(b.volume || 0) / 10000;
      }
      return Number(b.volume || 0);
    });
    const calcArrSma = (idx, period) => {
      const p = Math.max(1, Number(period) || 1);
      if (idx < p - 1) return null;
      let sum = 0;
      for (let j = idx - p + 1; j <= idx; j++) sum += volSeries[j];
      return sum / p;
    };
    for (let i = 0; i < targetArr.length; i++) {
      targetArr[i].subData[sIdx] = {
        volPlot: volSeries[i],
        volIsIdxAmt: isIdxSym,
        vma1: slot.vma1Enabled ? calcArrSma(i, slot.vma1Period) : null,
        vma2: slot.vma2Enabled ? calcArrSma(i, slot.vma2Period) : null,
      };
    }
  } else if (slot.type === 'macd') {
    const kFast = 2 / (slot.macdFast + 1);
    const kSlow = 2 / (slot.macdSlow + 1);
    const kSig = 2 / (slot.macdSignal + 1);
    let emaFast = targetArr[0].close;
    let emaSlow = targetArr[0].close;
    let dea = 0;
    for (let i = 0; i < targetArr.length; i++) {
      const c = targetArr[i].close;
      emaFast = c * kFast + emaFast * (1 - kFast);
      emaSlow = c * kSlow + emaSlow * (1 - kSlow);
      const dif = emaFast - emaSlow;
      dea = dif * kSig + dea * (1 - kSig);
      const osc = (dif - dea) * 2;
      targetArr[i].subData[sIdx] = { dif, dea, osc };
      targetArr[i].dif = dif;
      targetArr[i].dea = dea;
    }
  } else if (slot.type === 'rsi') {
    const tmp = targetArr.map(d => ({ close: d.close }));
    calcRSI(tmp, slot.rsi1Period, 'r1');
    calcRSI(tmp, slot.rsi2Period, 'r2');
    for (let i = 0; i < targetArr.length; i++) {
      targetArr[i].subData[sIdx] = { rsi1: tmp[i].r1, rsi2: tmp[i].r2 };
      targetArr[i].rsi1 = tmp[i].r1;
    }
  } else if (slot.type === 'tower') {
    computeTowerSeries(targetArr, slot, sIdx);
  } else if (slot.type === 'bbp_rsi') {
    computeBbpRsiSeries(targetArr, slot, sIdx);
  } else if (slot.type === 'rs_macd') {
    computeRsMacdSeries(targetArr, slot, sIdx);
  } else if (slot.type === 'exceed_charge') {
    computeExceedChargeSeries(targetArr, slot, sIdx);
  } else if (slot.type === 'kd_st_filter') {
    computeKdStFilterSeries(targetArr, slot, sIdx);
  }
}

function computeSeriesIndicators(arr, isMainSeries = (arr === state.klineData)) {
  if (!arr || !arr.length) return;

  // 主圖 MA1~4 以 O(1) prefix-sum 計算（數學結果與逐筆加總完全一致）
  const nArr = arr.length;
  const closePref = (typeof DashboardCore !== 'undefined' && DashboardCore.buildClosePrefixSum)
    ? DashboardCore.buildClosePrefixSum(arr)
    : (() => {
        const pf = new Float64Array(nArr + 1);
        for (let i = 0; i < nArr; i++) pf[i + 1] = pf[i] + (Number(arr[i]?.close) || 0);
        return pf;
      })();
  const maCfgs = state.maConfigs;
  const maPeriods = maCfgs.map(c => Math.max(1, Number(c.period) || 1));
  const maEnabled = maCfgs.map(c => Boolean(c.enabled));
  const maIsEma = maCfgs.map(c => String(c.maType || 'MA').toUpperCase() === 'EMA');
  const emaK = maPeriods.map(p => 2 / (p + 1));
  const emaState = maCfgs.map(() => null);

  for (let i = 0; i < nArr; i++) {
    const closeI = Number(arr[i]?.close) || 0;
    const vals = [null, null, null, null];
    for (let m = 0; m < maCfgs.length; m++) {
      if (maEnabled[m]) {
        const p = maPeriods[m];
        if (maIsEma[m]) {
          emaState[m] = emaState[m] === null ? closeI : (closeI * emaK[m] + emaState[m] * (1 - emaK[m]));
          if (i >= p - 1) vals[m] = emaState[m];
        } else if (i >= p - 1) {
          vals[m] = (closePref[i + 1] - closePref[i + 1 - p]) / p;
        }
      }
    }
    arr[i].maValues = vals;
    arr[i].subData = [{}, {}, {}];
  }

  const getWeekMonKey = (dateStr) => {
    const dStr = String(dateStr || '').slice(0, 10);
    const dtObj = new Date(dStr.replace(/\//g, '-') + 'T00:00:00');
    if (isNaN(dtObj.getTime())) return dStr;
    const day = dtObj.getDay() || 7;
    dtObj.setDate(dtObj.getDate() - day + 1);
    return `${dtObj.getFullYear()}/${String(dtObj.getMonth() + 1).padStart(2, '0')}/${String(dtObj.getDate()).padStart(2, '0')}`;
  };

  state.subSlots.forEach((slot, sIdx) => {
    if (slot.enabled === false) return;
    const rawLvl = slot.tfLevel || 'auto';
    const tfLvl = ['auto', '1D', '1W', '1M'].includes(rawLvl) ? rawLvl : 'auto';
    if (slot.tfLevel !== tfLvl) slot.tfLevel = tfLvl;
    const isMainKline = Boolean(isMainSeries);
    if (!isMainKline || tfLvl === 'auto' || tfLvl === state.klineTimeframe || !state.rawDailyKlineData.length) {
      computeSingleSubSlot(arr, slot, sIdx);
      return;
    }
    // 跨週期副圖：以真實日線聚合出對應日/周/月級別指標，再對齊映射至主圖每根 K 棒
    const dailySrc = getAdjustedDailySeries();
    let srcBars = dailySrc;
    if (tfLvl === '1W') srcBars = aggregateDailyToWeekly(dailySrc);
    else if (tfLvl === '1M') srcBars = aggregateDailyToMonthly(dailySrc);
    if (!srcBars.length) {
      computeSingleSubSlot(arr, slot, sIdx);
      return;
    }
    srcBars.forEach(b => { b.subData = [{}, {}, {}]; });
    computeSingleSubSlot(srcBars, slot, sIdx);

    const byKey = new Map();
    srcBars.forEach(b => {
      const k = tfLvl === '1W' ? getWeekMonKey(b.date) : (tfLvl === '1M' ? String(b.date).slice(0, 7) : String(b.date).slice(0, 10));
      byKey.set(k, b.subData[sIdx]);
    });
    const fallbackSd = srcBars[srcBars.length - 1].subData[sIdx];
    for (let i = 0; i < arr.length; i++) {
      const dStr = String(arr[i].date || '');
      const k = tfLvl === '1W' ? getWeekMonKey(dStr) : (tfLvl === '1M' ? dStr.slice(0, 7) : dStr.slice(0, 10));
      arr[i].subData[sIdx] = byKey.get(k) || fallbackSd || {};
    }
  });

  // 確保 Tooltip 即使在未選 MACD/RSI 副圖時（包含盤中動態新增的最新分時/K棒）仍有預設數值
  const lastBarInd = arr[arr.length - 1];
  if (
    arr[0].dif === undefined || arr[0].rsi1 === undefined ||
    lastBarInd.dif === undefined || lastBarInd.rsi1 === undefined
  ) {
    const tmpRsi = arr.map(d => ({ close: d.close ?? d.price }));
    calcRSI(tmpRsi, 6, 'r1');
    let ef = arr[0].close ?? arr[0].price, es = ef, dea = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].rsi1 === undefined) arr[i].rsi1 = tmpRsi[i].r1;
      const cVal = arr[i].close ?? arr[i].price;
      ef = cVal * (2 / 13) + ef * (1 - 2 / 13);
      es = cVal * (2 / 27) + es * (1 - 2 / 27);
      const dif = ef - es;
      dea = dif * 0.2 + dea * 0.8;
      if (arr[i].dif === undefined) { arr[i].dif = dif; arr[i].dea = dea; }
    }
  }

  if (state.flagshipCfg?.enableSystem && arr === state.klineData) {
    computeFlagshipIndicators(arr);
  }
}

function calcPartialSMA(arr, idx, period) {
  const p = Math.max(1, period);
  const start = Math.max(0, idx - p + 1);
  let sum = 0;
  for (let j = start; j <= idx; j++) sum += arr[j].close;
  return sum / (idx - start + 1);
}

function calcWMA(arr, idx, period) {
  if (idx < period - 1 || period <= 0) return null;
  let sum = 0, wSum = 0;
  for (let j = 0; j < period; j++) {
    const w = period - j;
    sum += arr[idx - j].close * w;
    wSum += w;
  }
  return sum / wSum;
}

function computeEhlersUS(arr, period) {
  const p = Math.max(2, Number(period) || 5);
  const a1 = Math.exp(-1.414 * Math.PI / p);
  const b1 = 2 * a1 * Math.cos(1.414 * Math.PI / p);
  const c2 = b1;
  const c3 = -a1 * a1;
  const c1 = (1 + c2 - c3) / 4;
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const c = arr[i].close;
    if (i < 2) {
      out[i] = c;
    } else {
      out[i] = (1 - c1) * c + (2 * c1 - c2) * arr[i - 1].close - (c1 + c3) * arr[i - 2].close + c2 * out[i - 1] + c3 * out[i - 2];
    }
  }
  return out;
}

function computeRiverBullMap(bars, len1, len2, shortTol, longTol) {
  const map = new Map();
  if (!bars || !bars.length) return map;
  const k1 = 2 / (len1 + 1), k2 = 2 / (len2 + 1);
  let ema1 = bars[0].close, ema2 = bars[0].close;
  for (let i = 0; i < bars.length; i++) {
    const c = bars[i].close;
    ema1 = c * k1 + ema1 * (1 - k1);
    ema2 = c * k2 + ema2 * (1 - k2);
    const sma1 = calcSMA(bars, i, len1, 'close') ?? ema1;
    const sma2 = calcSMA(bars, i, len2, 'close') ?? ema2;
    const mid1 = (sma1 + ema1) / 2;
    const mid2 = (sma2 + ema2) / 2;
    const isBull = ema1 >= sma1 * (1 - shortTol * 0.01) && ema2 >= sma2 * (1 - longTol * 0.01) && mid1 > mid2 && c > Math.min(sma1, ema1);
    map.set(bars[i].date, isBull);
  }
  return map;
}

function computeFlagshipIndicators(fullArr) {
  if (!fullArr || !fullArr.length) return;
  const cfg = state.flagshipCfg;
  const arr = fullArr;

  const n = arr.length;
  const stN = Math.max(1, Number(cfg.stPeriods) || 8);
  const stMult = Number(cfg.stMultiplier) || 2.0;
  const kLen = Math.max(1, Number(cfg.kdjLength) || 21);
  const kRSVt = Math.max(1, Number(cfg.kdjRSVt) || 5);
  const kKt = Math.max(1, Number(cfg.kdjKt) || 2);
  const cBars = Math.max(1, Number(cfg.confirmBars) || 2);
  const len1 = Math.max(1, Number(cfg.len1) || 10);
  const len2 = Math.max(1, Number(cfg.len2) || 46);
  const atrLen = Math.max(1, Number(cfg.atrtsLength) || 10);
  const atrMult = Number(cfg.atrtsMultiplier) || 2.0;

  // 預計算 TR / ATR
  const tr = new Array(n);
  const stAtr = new Array(n);
  const tsAtr = new Array(n);
  let stSum = 0, tsSum = 0;
  for (let i = 0; i < n; i++) {
    const cur = arr[i];
    tr[i] = i === 0
      ? (cur.high - cur.low)
      : Math.max(cur.high - cur.low, Math.abs(cur.high - arr[i - 1].close), Math.abs(cur.low - arr[i - 1].close));
    if (cfg.stChangeATR) {
      if (i < stN) { stSum += tr[i]; stAtr[i] = stSum / (i + 1); }
      else stAtr[i] = (stAtr[i - 1] * (stN - 1) + tr[i]) / stN;
    } else {
      let s = 0, cnt = Math.min(stN, i + 1);
      for (let j = 0; j < cnt; j++) s += tr[i - j];
      stAtr[i] = s / cnt;
    }
    if (i < atrLen) { tsSum += tr[i]; tsAtr[i] = tsSum / (i + 1); }
    else tsAtr[i] = (tsAtr[i - 1] * (atrLen - 1) + tr[i]) / atrLen;
  }

  // Ehlers US 均線
  const usShort = computeEhlersUS(arr, cfg.usShortLen);
  const usMed = computeEhlersUS(arr, cfg.usMedLen);
  const usLong = computeEhlersUS(arr, cfg.usLongLen);

  // 跨頻率週/月河流多頭查表 (快取最近 1600 日聚合結果，避免每次跳動重算全歷史)
  const dailyFull = state.rawDailyKlineData && state.rawDailyKlineData.length ? state.rawDailyKlineData : arr;
  const wmKey = `${state.currentStockId}_${dailyFull.length}_${len1}_${len2}_${cfg.shortDiffTol}_${cfg.longDiffTol}`;
  let weekBullMap, monthBullMap;
  if (state._wmResoCache && state._wmResoCache.key === wmKey) {
    weekBullMap = state._wmResoCache.weekBullMap;
    monthBullMap = state._wmResoCache.monthBullMap;
  } else {
    const dailySrc = dailyFull;
    const weeklyBars = aggregateDailyToWeekly(dailySrc);
    const monthlyBars = aggregateDailyToMonthly(dailySrc);
    weekBullMap = computeRiverBullMap(weeklyBars, len1, len2, cfg.shortDiffTol, cfg.longDiffTol);
    monthBullMap = computeRiverBullMap(monthlyBars, len1, len2, cfg.shortDiffTol, cfg.longDiffTol);
    state._wmResoCache = { key: wmKey, weekBullMap, monthBullMap };
  }

  const weekKeyCache = new Map();
  const getWeekKey = (dateStr) => {
    const k10 = dateStr.slice(0, 10);
    const hit = weekKeyCache.get(k10);
    if (hit !== undefined) return hit;
    const d = new Date(k10.replace(/\//g, '-'));
    if (isNaN(d.getTime())) {
      weekKeyCache.set(k10, '');
      return '';
    }
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const mon = new Date(d.setDate(diff));
    const res = `${mon.getFullYear()}/${String(mon.getMonth() + 1).padStart(2, '0')}/${String(mon.getDate()).padStart(2, '0')}`;
    weekKeyCache.set(k10, res);
    return res;
  };

  // O(1) prefix sums for partial SMA & WMA inside Flagship loop (identical math, ~10x faster on 6000+ bars)
  const { pref: fClosePref, wPref: fCloseWPref } = (typeof DashboardCore !== 'undefined' && DashboardCore.buildWeightedPrefixSums)
    ? DashboardCore.buildWeightedPrefixSums(arr)
    : (() => {
        const pf = new Float64Array(n + 1);
        const wpf = new Float64Array(n + 1);
        for (let i = 0; i < n; i++) {
          const c = Number(arr[i]?.close) || 0;
          pf[i + 1] = pf[i] + c;
          wpf[i + 1] = wpf[i] + c * (i + 1);
        }
        return { pref: pf, wPref: wpf };
      })();
  const fastPartialSMA = (idx, period) => {
    const p = Math.max(1, period);
    const start = Math.max(0, idx - p + 1);
    return (fClosePref[idx + 1] - fClosePref[start]) / (idx - start + 1);
  };
  const fastWMA = (idx, period) => {
    const p = Math.max(1, period);
    if (idx < p - 1) return null;
    const start = idx - p + 1;
    // sum_{k=start..idx} c[k] * (k - start + 1) = sum c[k]*(k+1) - start * sum c[k]
    const num = (fCloseWPref[idx + 1] - fCloseWPref[start]) - start * (fClosePref[idx + 1] - fClosePref[start]);
    return num / ((p * (p + 1)) * 0.5);
  };
  const wmaP1 = Math.max(1, cfg.wmaP1);
  const wmaP2 = Math.max(1, cfg.wmaP2);
  const wmaP3 = Math.max(1, cfg.wmaP3);
  const wmaP4 = Math.max(1, cfg.wmaP4);

  // 狀態變數
  let stFinalUp = 0, stFinalDn = 0, stTrend = 1;
  let kVal = 50, dVal = 50;
  const kArr = new Array(n);
  const diffArr = new Array(n);
  const xqReadyBar = Math.max(Number(cfg.usLongLen) || 60, Number(cfg.lookback) || 60, kLen + cBars * 2 + 5) - 1;
  const readyStart = Math.max(2, cBars * 2 + 1, n > xqReadyBar ? xqReadyBar : 0);
  let targetPrice = 0;
  let kHighPrice = 0, kLowPrice = 0, lastKHigh = 0, lastKLow = 0;
  let isKHighActive = false, isKLowActive = false;
  let stablePreClose = arr[0].prevClose || arr[0].open;
  let ema1 = arr[0].close, ema2 = arr[0].close, prevEmaDiff = 0;
  let rvEma1 = arr[0].close, rvEma2 = arr[0].close;
  let inPosition = 0;
  let atrTrail = arr[0].close;
  const k1 = 2 / (Math.max(1, cfg.emaP1) + 1);
  const k2 = 2 / (Math.max(1, cfg.emaP2) + 1);
  const rk1 = 2 / (len1 + 1);
  const rk2 = 2 / (len2 + 1);

  for (let i = 0; i < n; i++) {
    const cur = arr[i];
    const prev = i > 0 ? arr[i - 1] : cur;

    // 1. SuperTrend
    const hl2 = (cur.high + cur.low) / 2;
    const bUp = hl2 - stMult * stAtr[i];
    const bDn = hl2 + stMult * stAtr[i];
    stFinalUp = (i > 0 && prev.close > stFinalUp) ? Math.max(bUp, stFinalUp) : bUp;
    stFinalDn = (i > 0 && prev.close < stFinalDn) ? Math.min(bDn, stFinalDn) : bDn;
    const prevStTrend = stTrend;
    if (stTrend === 1 && cur.close < stFinalUp) stTrend = -1;
    else if (stTrend === -1 && cur.close > stFinalDn) stTrend = 1;
    const stValue = stTrend === 1 ? stFinalUp : stFinalDn;
    const stSigUp = i > 0 && stTrend === 1 && prevStTrend === -1;
    const stSigDn = i > 0 && stTrend === -1 && prevStTrend === 1;

    // 2. KDJ + 波段K高低點對應股價 + 對標壓力線 + 雙重突破 (完全對齊 XQ 腳本)
    let hh = -Infinity, ll = Infinity;
    for (let j = 0; j < Math.min(kLen, i + 1); j++) {
      hh = Math.max(hh, arr[i - j].high);
      ll = Math.min(ll, arr[i - j].low);
    }
    const rsv = (hh - ll) > 0 ? ((cur.close - ll) / (hh - ll)) * 100 : 50;
    kVal = i === 0 ? rsv : (kVal * (kRSVt - 1) + rsv) / kRSVt;
    dVal = i === 0 ? kVal : (dVal * (kKt - 1) + kVal) / kKt;
    const jVal = Number(cfg.kdjJType) === 1 ? (3 * dVal - 2 * kVal) : (3 * kVal - 2 * dVal);
    const valDiffKD = kVal - dVal;
    kArr[i] = kVal;
    diffArr[i] = valDiffKD;

    let isSwingHigh = false, isSwingLow = false, isDoubleBreak = false;
    let targetResistPrice = null, targetBreakPrice = null;
    let barKHighPrice = null, barKLowPrice = null;
    if (i >= readyStart) {
      if (i >= 2 && diffArr[i - 1] > diffArr[i - 2] && diffArr[i - 1] > diffArr[i] && diffArr[i - 1] > 0) {
        targetPrice = arr[i - 1].close;
      }

      let highestK = -Infinity, lowestK = Infinity;
      for (let j = i - 2 * cBars; j <= i; j++) {
        if (kArr[j] > highestK) highestK = kArr[j];
        if (kArr[j] < lowestK) lowestK = kArr[j];
      }
      const kMid = kArr[i - cBars];
      const kBeforeMid = kArr[i - cBars - 1];
      isSwingHigh = (kMid === highestK) && (kMid > kBeforeMid) && (kVal < kMid);
      isSwingLow = (kMid === lowestK) && (kMid < kBeforeMid) && (kVal > kMid);

      if (isSwingHigh && (!isKHighActive || kMid !== lastKHigh)) {
        kHighPrice = arr[i - cBars].close;
        lastKHigh = kMid;
        isKHighActive = true;
      }

      // 雙重突破需在 isKHighActive 清除之前判斷
      isDoubleBreak = (targetPrice > 0 && cur.close > targetPrice) && (isKHighActive && cur.close > kHighPrice);

      if (isKHighActive && (cur.close > kHighPrice || kVal > lastKHigh)) {
        isKHighActive = false;
      }

      if (isSwingLow && (!isKLowActive || kMid !== lastKLow)) {
        kLowPrice = arr[i - cBars].close;
        lastKLow = kMid;
        isKLowActive = true;
      }

      if (isKLowActive && (cur.close < kLowPrice || kVal < lastKLow)) {
        isKLowActive = false;
      }

      if (targetPrice > 0) {
        if (cur.close <= targetPrice) targetResistPrice = targetPrice;
        else targetBreakPrice = cur.close;
      }
      barKHighPrice = isKHighActive ? kHighPrice : null;
      barKLowPrice = isKLowActive ? kLowPrice : null;
    }
    const plotOffset = tr[i] !== 0 ? tr[i] * 0.4 : cur.close * 0.003;

    // 3. Session Step Lines
    const curDay = String(cur.date).slice(0, 10);
    const prevDay = String(prev.date).slice(0, 10);
    if (i > 0 && curDay !== prevDay) {
      stablePreClose = prev.close;
    }

    // 4. US MAs
    const isUSBull = usShort[i] > usMed[i] && usMed[i] > usLong[i];
    const isUSBear = usShort[i] < usMed[i] && usMed[i] < usLong[i];

    // 5. WMA & EMA Resonance
    const wma3 = fastWMA(i, wmaP1) ?? cur.close;
    const wma9 = fastWMA(i, wmaP4) ?? cur.close;
    const wma26 = fastWMA(i, wmaP3) ?? cur.close;
    const wma50 = fastWMA(i, wmaP2) ?? cur.close;
    ema1 = cur.close * k1 + ema1 * (1 - k1);
    ema2 = cur.close * k2 + ema2 * (1 - k2);
    const emaDiff = ema1 - ema2;
    const condBull = wma3 > wma9 && wma9 > wma26 && wma26 > wma50 && emaDiff > 0 && emaDiff > prevEmaDiff && isUSBull;
    const condBear = wma3 < wma9 && wma9 < wma26 && wma26 < wma50 && emaDiff < 0 && emaDiff < prevEmaDiff && isUSBear;
    const distBull = condBull && stTrend === 1 && cur.close > wma9;
    const distBear = condBear && stTrend === -1 && cur.close < wma9;
    prevEmaDiff = emaDiff;

    // 6. Double SMA/EMA River (資料不足期數時以可用根數平滑均值計算，避免第 Len2 根突跳斷層)
    const rvSma1 = fastPartialSMA(i, len1);
    const rvSma2 = fastPartialSMA(i, len2);
    rvEma1 = cur.close * rk1 + rvEma1 * (1 - rk1);
    rvEma2 = cur.close * rk2 + rvEma2 * (1 - rk2);
    const mid1 = (rvSma1 + rvEma1) / 2;
    const mid2 = (rvSma2 + rvEma2) / 2;
    const sUpper = Math.max(rvSma1, rvEma1);
    const sLower = Math.min(rvSma1, rvEma1);
    const lUpper = Math.max(rvSma2, rvEma2);
    const lLower = Math.min(rvSma2, rvEma2);

    const isBullReso = rvEma1 >= rvSma1 * (1 - cfg.shortDiffTol * 0.01) && rvEma2 >= rvSma2 * (1 - cfg.longDiffTol * 0.01) && mid1 > mid2 && cur.close > sLower;
    const isBearReso = rvEma1 <= rvSma1 * (1 + cfg.shortDiffTol * 0.01) && rvEma2 <= rvSma2 * (1 + cfg.longDiffTol * 0.01) && mid1 < mid2 && cur.close < sUpper;

    const rawEntry = (cfg.sigMode === 1 || cfg.sigMode === 2) && isBullReso;
    const rawExit = (cfg.sigMode === 1 || cfg.sigMode === 3) && isBearReso;
    let finalEntry = false, finalExit = false;
    if (cfg.filterMode === 2) {
      if (rawEntry && inPosition <= 0) { finalEntry = true; inPosition = 1; }
      else if (rawExit && inPosition >= 0) { finalExit = true; inPosition = -1; }
    } else {
      finalEntry = rawEntry;
      finalExit = rawExit;
    }

    // 多週期共振判定
    const wKey = getWeekKey(curDay);
    const mKey = curDay.slice(0, 7);
    const dayBull = isBullReso;
    const weekBull = !!weekBullMap.get(wKey);
    const monthBull = !!monthBullMap.get(mKey);
    let resoType = 'none';
    if (dayBull && weekBull && monthBull) resoType = 'dwm';
    else if (dayBull && weekBull) resoType = 'dw';
    else if (dayBull) resoType = 'd';
    else if (weekBull) resoType = 'w';
    else if (monthBull) resoType = 'm';

    // 7. 雙河流 7 大行情趨勢區塊
    const entangleWidth = (Math.abs(mid1 - mid2) / Math.max(0.01, cur.close)) * 100;
    let trendCode = 0;
    if (entangleWidth <= cfg.entanglePct) trendCode = 7;
    else if (mid1 > mid2 && sLower > lUpper && cur.close > sUpper) trendCode = 1;
    else if (mid1 > mid2 && cur.close <= sUpper && cur.close >= lLower) trendCode = 2;
    else if (mid1 > mid2 && cur.close < lLower) trendCode = 3;
    else if (mid1 < mid2 && sUpper < lLower && cur.close < sLower) trendCode = 4;
    else if (mid1 < mid2 && cur.close >= sLower && cur.close <= lUpper) trendCode = 5;
    else if (mid1 < mid2 && cur.close > lUpper) trendCode = 6;
    else trendCode = 7;

    // 8. ATR Trailing Stop
    const nLoss = atrMult * tsAtr[i];
    if (i === 0) atrTrail = cur.close - nLoss;
    else if (cur.close > atrTrail && prev.close > atrTrail) atrTrail = Math.max(atrTrail, cur.close - nLoss);
    else if (cur.close < atrTrail && prev.close < atrTrail) atrTrail = Math.min(atrTrail, cur.close + nLoss);
    else atrTrail = cur.close > atrTrail ? cur.close - nLoss : cur.close + nLoss;
    const atrTrend = cur.close >= atrTrail ? 1 : -1;

    cur.flagship = {
      stValue, stTrend, stSigUp, stSigDn,
      targetPrice: targetPrice > 0 ? targetPrice : null,
      targetResistPrice,
      targetBreakPrice,
      kHighPrice: barKHighPrice,
      kLowPrice: barKLowPrice,
      isSwingHigh, isSwingLow, isDoubleBreak, plotOffset,
      stablePreClose, curDay,
      usShort: usShort[i], usMed: usMed[i], usLong: usLong[i],
      condBull, condBear, distBull, distBear,
      sUpper, sLower, lUpper, lLower, mid1, mid2,
      isBullReso, isBearReso, finalEntry, finalExit, resoType,
      trendCode, atrTrail, atrTrend
    };
  }

  // 9. 模組六：3K 多週期進場流程 (1D定方向 · 1H找機會 · 5M回測參考買點 · T1/T2目標)
  if (cfg.enableMtf3K) {
    computeMtf3KFlow(arr, cfg);
  } else {
    state.mtf3KAnalysis = null;
  }

  // 10. 模組七：最佳自動均線 V44 (全自動單點最佳／高原代表平滑均線)
  if (cfg.enableBestAutoMA) {
    computeBestAutoMAFlow(arr, cfg);
  } else {
    state.bestAutoMAAnalysis = null;
  }

  // 11. 模組八：大刻度邊界 × 破底翻打擊區（買在跌不下去／賣在漲不上去，完全獨立不干擾現有指標）
  if (cfg.enableStrikeZone) {
    computeStrikeZoneFlow(arr, cfg);
  } else {
    state.strikeZoneAnalysis = null;
  }
}

function computeStrikeZoneFlow(arr, cfg) {
  const n = arr ? arr.length : 0;
  if (n < 10) {
    state.strikeZoneAnalysis = null;
    return;
  }
  const lookback = Math.max(10, Math.min(500, Math.round(Number(cfg.szLookback) || 60)));
  const rawHtfMode = String(cfg.szHtfMode || 'current');
  const dirMode = ['both', 'long', 'short'].includes(cfg.szDirection) ? cfg.szDirection : 'both';
  const wickRatioMin = Math.max(0.15, Math.min(0.85, Number(cfg.szWickRatio) || 0.45));
  const reclaimMax = Math.max(1, Math.min(8, Math.round(Number(cfg.szReclaimBars) || 3)));
  const requireVol = Boolean(cfg.szRequireVol);
  const volMult = Math.max(0.5, Math.min(5.0, Number(cfg.szVolMult) || 1.2));
  const minRR = Math.max(0.5, Math.min(15.0, Number(cfg.szMinRR) || 2.0));
  const bandAtrMult = Math.max(0.1, Math.min(2.0, Number(cfg.szBandAtrMult) || 0.35));

  const curTf = state.klineTimeframe || '1D';
  let targetHtf = rawHtfMode;
  if (rawHtfMode === 'auto_htf') {
    if (curTf.endsWith('m')) targetHtf = '1D';
    else if (curTf === '1D') targetHtf = '1W';
    else if (curTf === '1W') targetHtf = '1M';
    else targetHtf = 'current';
  }

  let htfBars = null;
  let htfLabel = curTf === '1D' ? '日K' : (curTf === '1W' ? '週K' : (curTf === '1M' ? '月K' : curTf));
  if (targetHtf !== 'current' && Array.isArray(state.rawDailyKlineData) && state.rawDailyKlineData.length >= 10) {
    const useAdj = state.priceAdjustMode === 'adj';
    const baseDaily = state.rawDailyKlineData.map(b => ({
      date: b.date,
      open: useAdj && b.adjOpen !== undefined ? b.adjOpen : b.open,
      high: useAdj && b.adjHigh !== undefined ? b.adjHigh : b.high,
      low: useAdj && b.adjLow !== undefined ? b.adjLow : b.low,
      close: useAdj && b.adjClose !== undefined ? b.adjClose : b.close,
    }));
    if (targetHtf === '1D') {
      htfBars = baseDaily;
      htfLabel = '跨日K';
    } else if (targetHtf === '1W' && typeof aggregateDailyToWeekly === 'function') {
      htfBars = aggregateDailyToWeekly(baseDaily);
      htfLabel = '跨週K';
    } else if (targetHtf === '1M' && typeof aggregateDailyToMonthly === 'function') {
      htfBars = aggregateDailyToMonthly(baseDaily);
      htfLabel = '跨月K';
    }
    if (!htfBars || htfBars.length < 6) {
      htfBars = null;
      htfLabel = curTf === '1D' ? '日K' : (curTf === '1W' ? '週K' : (curTf === '1M' ? '月K' : curTf));
    }
  }

  // 計算當前週期 ATR(14) 與 VMA(20)
  const atr = new Float64Array(n);
  const vma = new Float64Array(n);
  let trSum = 0;
  let volSum = 0;
  for (let i = 0; i < n; i++) {
    const b = arr[i];
    const h = Number(b.high ?? b.close ?? 0);
    const l = Number(b.low ?? b.close ?? 0);
    const pc = i > 0 ? Number(arr[i - 1].close ?? arr[i - 1].open ?? h) : Number(b.open ?? h);
    const tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    if (i < 14) {
      trSum += tr;
      atr[i] = trSum / (i + 1);
    } else {
      atr[i] = (atr[i - 1] * 13 + tr) / 14;
    }
    const v = Number(b.volume || 0);
    volSum += v;
    if (i >= 20) volSum -= Number(arr[i - 20].volume || 0);
    vma[i] = volSum / Math.min(20, i + 1);
  }

  // 預先計算大刻度上／下邊界（嚴格不偷看未來：bar i 只參考 i 之前的 lookback 根）
  const upperArr = new Float64Array(n);
  const lowerArr = new Float64Array(n);
  if (htfBars) {
    const hn = htfBars.length;
    const hDates = htfBars.map(x => String(x.date || '').slice(0, 10));
    const hHi = new Float64Array(hn);
    const hLo = new Float64Array(hn);
    for (let j = 0; j < hn; j++) {
      const startJ = Math.max(0, j - lookback + 1);
      let mx = -Infinity, mn = Infinity;
      for (let k = startJ; k <= j; k++) {
        if (htfBars[k].high > mx) mx = htfBars[k].high;
        if (htfBars[k].low < mn) mn = htfBars[k].low;
      }
      hHi[j] = mx;
      hLo[j] = mn;
    }
    let hPtr = -1;
    for (let i = 0; i < n; i++) {
      const dDay = String(arr[i].date || '').slice(0, 10);
      while (hPtr + 1 < hn && hDates[hPtr + 1] < dDay) hPtr++;
      if (hPtr >= 0) {
        upperArr[i] = hHi[hPtr];
        lowerArr[i] = hLo[hPtr];
      } else {
        upperArr[i] = NaN;
        lowerArr[i] = NaN;
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      if (i < 5) {
        upperArr[i] = NaN;
        lowerArr[i] = NaN;
        continue;
      }
      const startI = Math.max(0, i - lookback);
      let mx = -Infinity, mn = Infinity;
      for (let k = startI; k < i; k++) {
        const kh = Number(arr[k].high ?? arr[k].close);
        const kl = Number(arr[k].low ?? arr[k].close);
        if (kh > mx) mx = kh;
        if (kl < mn) mn = kl;
      }
      upperArr[i] = mx;
      lowerArr[i] = mn;
    }
  }

  let recentLowBreak = null;
  let recentHighBreak = null;
  let activeLong = null;
  let activeShort = null;
  let latestLongSetup = null;
  let latestShortSetup = null;
  const setups = [];

  for (let i = 0; i < n; i++) {
    const b = arr[i];
    if (!b.flagship) continue;
    const up = upperArr[i];
    const lo = lowerArr[i];
    if (!Number.isFinite(up) || !Number.isFinite(lo) || up <= lo) {
      b.flagship.strikeZone = null;
      continue;
    }
    const mid = (up + lo) * 0.5;
    const span = up - lo;
    const curAtr = Math.max(atr[i], b.close * 0.002);
    const bandW = Math.min(span * 0.18, curAtr * bandAtrMult);
    const lowerZoneTop = lo + bandW;
    const upperZoneBot = up - bandW;

    const o = Number(b.open ?? b.close);
    const h = Number(b.high ?? b.close);
    const l = Number(b.low ?? b.close);
    const c = Number(b.close);
    const v = Number(b.volume || 0);
    const rng = Math.max(1e-6, h - l);
    const lowerWickRatio = (Math.min(o, c) - l) / rng;
    const upperWickRatio = (h - Math.max(o, c)) / rng;
    const volOk = !requireVol || !(vma[i] > 0) || (v >= vma[i] * volMult);

    let sig = null; // 'B1' | 'B2' | 'S1' | 'S2'
    let sigSetup = null;

    // 1. 檢查既有活躍打擊區是否結案（止損／達標／逾時）
    if (activeLong) {
      if (c < activeLong.sl || h >= activeLong.tp2 || (i - activeLong.b1Idx) > 25) {
        activeLong.endIdx = i;
        activeLong.endDate = b.date;
        activeLong.status = c < activeLong.sl ? 'stopped' : (h >= activeLong.tp2 ? 'hit_tp2' : 'expired');
        activeLong = null;
      } else if (!activeLong.b2Fired && i > activeLong.b1Idx && (i - activeLong.b1Idx) <= 8) {
        if (l <= activeLong.zoneTop && l > activeLong.springLow && c > activeLong.zoneBot && c > o) {
          activeLong.b2Fired = true;
          activeLong.b2Idx = i;
          sig = 'B2';
          sigSetup = activeLong;
        }
      }
    }
    if (activeShort) {
      if (c > activeShort.sl || l <= activeShort.tp2 || (i - activeShort.s1Idx) > 25) {
        activeShort.endIdx = i;
        activeShort.endDate = b.date;
        activeShort.status = c > activeShort.sl ? 'stopped' : (l <= activeShort.tp2 ? 'hit_tp2' : 'expired');
        activeShort = null;
      } else if (!activeShort.s2Fired && i > activeShort.s1Idx && (i - activeShort.s1Idx) <= 8 && !sig) {
        if (h >= activeShort.zoneBot && h < activeShort.upthrustHigh && c < activeShort.zoneTop && c < o) {
          activeShort.s2Fired = true;
          activeShort.s2Idx = i;
          sig = 'S2';
          sigSetup = activeShort;
        }
      }
    }

    // 2. 多方：下邊界「尖尖的破底翻（Spring）」偵測
    if (dirMode !== 'short') {
      const piercedLow = l < lo;
      if (piercedLow) {
        if (!recentLowBreak || (i - recentLowBreak.idx) > reclaimMax) {
          recentLowBreak = { idx: i, low: l, high: h, refLower: lo, volOk };
        } else {
          if (l < recentLowBreak.low) recentLowBreak.low = l;
          recentLowBreak.volOk = recentLowBreak.volOk || volOk;
        }
      }
      const singleSharpSpring = piercedLow && c > lo && lowerWickRatio >= wickRatioMin && volOk;
      const multiSharpSpring = Boolean(
        recentLowBreak &&
        i > recentLowBreak.idx &&
        (i - recentLowBreak.idx) <= reclaimMax &&
        c > recentLowBreak.refLower &&
        c > o &&
        c >= (recentLowBreak.low + (recentLowBreak.high - recentLowBreak.low) * 0.5) &&
        (volOk || recentLowBreak.volOk)
      );
      if ((singleSharpSpring || multiSharpSpring) && (!activeLong || (i - activeLong.b1Idx) >= 4)) {
        const springLow = singleSharpSpring ? l : Math.min(l, recentLowBreak.low);
        const sl = springLow - curAtr * 0.2;
        const zoneBot = lo;
        const zoneTop = Math.min(mid, c + curAtr * 0.5);
        const tp1 = mid;
        const tp2 = upperZoneBot;
        const risk = Math.max(1e-6, c - sl);
        const reward = tp2 - c;
        const rr = reward / risk;
        if (rr >= minRR) {
          const st = {
            side: 'long',
            b1Idx: i,
            b1Date: b.date,
            entryPrice: c,
            springLow,
            sl,
            zoneBot,
            zoneTop,
            tp1,
            tp2,
            rr: Number(rr.toFixed(2)),
            b2Fired: false,
            b2Idx: -1,
            endIdx: -1,
            endDate: null,
            status: 'active',
          };
          if (activeLong) { activeLong.endIdx = i; activeLong.endDate = b.date; }
          activeLong = st;
          latestLongSetup = st;
          setups.push(st);
          sig = 'B1';
          sigSetup = st;
          recentLowBreak = null;
        }
      }
      if (recentLowBreak && (i - recentLowBreak.idx) > reclaimMax) recentLowBreak = null;
    }

    // 3. 空方：上邊界「尖頭假突破（Upthrust）」偵測
    if (dirMode !== 'long') {
      const piercedHigh = h > up;
      if (piercedHigh) {
        if (!recentHighBreak || (i - recentHighBreak.idx) > reclaimMax) {
          recentHighBreak = { idx: i, high: h, low: l, refUpper: up, volOk };
        } else {
          if (h > recentHighBreak.high) recentHighBreak.high = h;
          recentHighBreak.volOk = recentHighBreak.volOk || volOk;
        }
      }
      const singleSharpUpthrust = piercedHigh && c < up && upperWickRatio >= wickRatioMin && volOk;
      const multiSharpUpthrust = Boolean(
        recentHighBreak &&
        i > recentHighBreak.idx &&
        (i - recentHighBreak.idx) <= reclaimMax &&
        c < recentHighBreak.refUpper &&
        c < o &&
        c <= (recentHighBreak.high - (recentHighBreak.high - recentHighBreak.low) * 0.5) &&
        (volOk || recentHighBreak.volOk)
      );
      if ((singleSharpUpthrust || multiSharpUpthrust) && (!activeShort || (i - activeShort.s1Idx) >= 4)) {
        const upthrustHigh = singleSharpUpthrust ? h : Math.max(h, recentHighBreak.high);
        const sl = upthrustHigh + curAtr * 0.2;
        const zoneTop = up;
        const zoneBot = Math.max(mid, c - curAtr * 0.5);
        const tp1 = mid;
        const tp2 = lowerZoneTop;
        const risk = Math.max(1e-6, sl - c);
        const reward = c - tp2;
        const rr = reward / risk;
        if (rr >= minRR) {
          const st = {
            side: 'short',
            s1Idx: i,
            s1Date: b.date,
            entryPrice: c,
            upthrustHigh,
            sl,
            zoneBot,
            zoneTop,
            tp1,
            tp2,
            rr: Number(rr.toFixed(2)),
            s2Fired: false,
            s2Idx: -1,
            endIdx: -1,
            endDate: null,
            status: 'active',
          };
          if (activeShort) { activeShort.endIdx = i; activeShort.endDate = b.date; }
          activeShort = st;
          latestShortSetup = st;
          setups.push(st);
          if (!sig) {
            sig = 'S1';
            sigSetup = st;
          }
          recentHighBreak = null;
        }
      }
      if (recentHighBreak && (i - recentHighBreak.idx) > reclaimMax) recentHighBreak = null;
    }

    b.flagship.strikeZone = {
      upper: up,
      lower: lo,
      mid,
      bandW,
      lowerZoneTop,
      upperZoneBot,
      sig,
      rr: sigSetup ? sigSetup.rr : null,
      sl: sigSetup ? sigSetup.sl : null,
      tp1: sigSetup ? sigSetup.tp1 : null,
      tp2: sigSetup ? sigSetup.tp2 : null,
      activeLong: activeLong ? {
        zoneBot: activeLong.zoneBot,
        zoneTop: activeLong.zoneTop,
        sl: activeLong.sl,
        tp1: activeLong.tp1,
        tp2: activeLong.tp2,
        rr: activeLong.rr,
      } : null,
      activeShort: activeShort ? {
        zoneBot: activeShort.zoneBot,
        zoneTop: activeShort.zoneTop,
        sl: activeShort.sl,
        tp1: activeShort.tp1,
        tp2: activeShort.tp2,
        rr: activeShort.rr,
      } : null,
    };
  }

  const lastBar = arr[n - 1];
  const lastSz = lastBar?.flagship?.strikeZone || null;
  const posPct = (lastSz && lastSz.upper > lastSz.lower)
    ? Math.round(((Number(lastBar.close) - lastSz.lower) / (lastSz.upper - lastSz.lower)) * 100)
    : null;
  const latestActive = activeLong && activeShort
    ? (activeLong.b1Idx >= activeShort.s1Idx ? activeLong : activeShort)
    : (activeLong || activeShort || (setups.length ? setups[setups.length - 1] : null));

  state.strikeZoneAnalysis = {
    htfLabel,
    lookback,
    dirMode,
    upper: lastSz?.upper ?? null,
    lower: lastSz?.lower ?? null,
    mid: lastSz?.mid ?? null,
    posPct,
    activeLong,
    activeShort,
    latestLong: latestLongSetup,
    latestShort: latestShortSetup,
    latestSetup: latestActive,
    setups: setups.slice(-12),
    totalBars: n,
  };
}

function parseDateToYmdInt(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!m) return 0;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

function computeBestAutoMAFlow(arr, cfg) {
  const totalLen = arr ? arr.length : 0;
  if (totalLen < 4) {
    state.bestAutoMAAnalysis = null;
    return;
  }

  const RING_SIZE = 3000;
  const MAX_CANDS = 500;
  const baseOffset = Math.max(0, totalLen - RING_SIZE);
  const m = totalLen - baseOffset;

  const condChartMode = Number(cfg.bestMaChartMode) === 1 ? 1 : 2;
  const rawTradeMode = Number(cfg.bestMaTradeMode);
  const condTradeMode = (rawTradeMode === -1 || rawTradeMode === 2) ? rawTradeMode : 1;
  const condIncludeOpen = Number(cfg.bestMaIncludeOpen) === 1 ? 1 : 0;
  const rawStatMode = Number(cfg.bestMaStatMode);
  const condStatMode = rawStatMode === -1 ? -1 : Math.max(10, Math.floor(rawStatMode || 750));
  const condStartDate = Math.floor(Number(cfg.bestMaStartDate) || 20200101);
  const condEndDate = Math.floor(Number(cfg.bestMaEndDate) || 20251231);
  const condOptMode = Number(cfg.bestMaOptMode) === 1 ? 1 : 2;

  const vMaFloor = Math.max(2, Math.floor(Number(cfg.bestMaFloor) || 5));
  const vMaStep = Math.max(1, Math.floor(Number(cfg.bestMaStep) || 5));
  const vMaCeiling = Math.min(1000, Math.max(vMaFloor, Math.floor(Number(cfg.bestMaCeiling) || 240)));
  const condMinGroups = Math.max(1, Math.floor(Number(cfg.bestMaMinGroups) || 5));
  const condMinTrades = Math.max(0, Math.floor(Number(cfg.bestMaMinTrades) || 10));
  const condKeepPct = Math.max(0, Math.min(100, Number(cfg.bestMaKeepPct ?? 80)));
  const condWinGap = Math.max(0, Number(cfg.bestMaWinGap ?? 5));

  const numCands = Math.min(MAX_CANDS, Math.max(1, Math.floor((vMaCeiling - vMaFloor) / vMaStep) + 1));
  const candMA = new Int32Array(numCands);
  for (let k = 0; k < numCands; k++) candMA[k] = vMaFloor + k * vMaStep;

  const closes = new Float64Array(m);
  const pref = new Float64Array(m + 1);
  const datesInt = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const bar = arr[baseOffset + i];
    const c = Number(bar?.close) || 0;
    closes[i] = c;
    pref[i + 1] = pref[i] + c;
    datesInt[i] = parseDateToYmdInt(bar?.date);
  }

  let winStart = -1;
  let winEnd = -1;
  const isLiveUnfinishedBar = Boolean(state.bridgeStatus?.marketOpen) && m >= 3;
  if (condStatMode === -1) {
    for (let b = 0; b < m; b++) {
      const dInt = datesInt[b];
      if (dInt >= condStartDate && dInt <= condEndDate) {
        if (winStart < 0) winStart = b;
        winEnd = b;
      }
    }
    if (isLiveUnfinishedBar && winEnd === m - 1 && winEnd - 1 > winStart) {
      winEnd = m - 2;
    }
    if (winStart < 1) winStart = 1;
  } else {
    // 盤中進行中的最後一根未收盤 K 棒不參與「最佳 MA 週期」評選，避免單一 Tick 跳動造成週期反覆切換
    winEnd = isLiveUnfinishedBar ? (m - 2) : (m - 1);
    winStart = Math.max(1, winEnd + 1 - condStatMode);
  }
  const signalEnd = (condStatMode === -1 && !isLiveUnfinishedBar) ? winEnd : (m - 1);

  if (winStart < 1 || winEnd <= winStart) {
    state.bestAutoMAAnalysis = null;
    return;
  }

  const candWinRate = new Float64Array(numCands);
  const candWins = new Int32Array(numCands);
  const candLosses = new Int32Array(numCands);
  const candRet = new Float64Array(numCands);
  const candOpenRet = new Float64Array(numCands);
  const candTrades = new Int32Array(numCands);
  const candPos = new Int8Array(numCands);
  const candLongIn = new Int32Array(numCands);
  const candLongOut = new Int32Array(numCands);
  const candShortIn = new Int32Array(numCands);
  const candShortOut = new Int32Array(numCands);

  for (let k = 0; k < numCands; k++) {
    const p = candMA[k];
    let simPos = 0;
    let entryPx = 0;
    let equity = 1;
    let wins = 0;
    let losses = 0;
    let longIn = 0;
    let longOut = 0;
    let shortIn = 0;
    let shortOut = 0;

    const startB = Math.max(winStart, p);
    if (startB <= winEnd) {
      for (let b = startB; b <= winEnd; b++) {
        const maNow = (pref[b + 1] - pref[b + 1 - p]) / p;
        const maPrev = (pref[b] - pref[b - p]) / p;
        const cNow = closes[b];
        const cPrev = closes[b - 1];
        const crossUp = (cPrev <= maPrev) && (cNow > maNow);
        const crossDn = (cPrev >= maPrev) && (cNow < maNow);

        if (condTradeMode === 1) {
          if (simPos === 0 && crossUp) {
            simPos = 1;
            entryPx = cNow;
            longIn++;
          } else if (simPos === 1 && crossDn) {
            const retPct = entryPx > 0 ? ((cNow - entryPx) / entryPx) * 100 : 0;
            equity *= (1 + retPct / 100);
            if (retPct > 0) wins++;
            else losses++;
            simPos = 0;
            longOut++;
          }
        } else if (condTradeMode === -1) {
          if (simPos === 0 && crossDn) {
            simPos = -1;
            entryPx = cNow;
            shortIn++;
          } else if (simPos === -1 && crossUp) {
            const retPct = entryPx > 0 ? ((entryPx - cNow) / entryPx) * 100 : 0;
            equity *= (1 + retPct / 100);
            if (retPct > 0) wins++;
            else losses++;
            simPos = 0;
            shortOut++;
          }
        } else {
          if (simPos === 0) {
            if (crossUp) {
              simPos = 1;
              entryPx = cNow;
              longIn++;
            } else if (crossDn) {
              simPos = -1;
              entryPx = cNow;
              shortIn++;
            }
          } else if (simPos === 1 && crossDn) {
            const retPct = entryPx > 0 ? ((cNow - entryPx) / entryPx) * 100 : 0;
            equity *= (1 + retPct / 100);
            if (retPct > 0) wins++;
            else losses++;
            longOut++;
            simPos = -1;
            entryPx = cNow;
            shortIn++;
          } else if (simPos === -1 && crossUp) {
            const retPct = entryPx > 0 ? ((entryPx - cNow) / entryPx) * 100 : 0;
            equity *= (1 + retPct / 100);
            if (retPct > 0) wins++;
            else losses++;
            shortOut++;
            simPos = 1;
            entryPx = cNow;
            longIn++;
          }
        }
      }
    }

    let openRet = 0;
    const endC = closes[winEnd];
    if (simPos === 1 && entryPx > 0) openRet = ((endC - entryPx) / entryPx) * 100;
    else if (simPos === -1 && entryPx > 0) openRet = ((entryPx - endC) / entryPx) * 100;

    let totalRet = 0;
    let evalTrades = 0;
    let evalWins = 0;
    if (condIncludeOpen === 1 && simPos !== 0) {
      totalRet = (equity * (1 + openRet / 100) - 1) * 100;
      evalTrades = wins + losses + 1;
      evalWins = openRet > 0 ? (wins + 1) : wins;
    } else {
      totalRet = (equity - 1) * 100;
      evalTrades = wins + losses;
      evalWins = wins;
    }

    const winRate = evalTrades > 0 ? (evalWins / evalTrades) * 100 : 0;
    candWinRate[k] = winRate;
    candWins[k] = evalWins;
    candLosses[k] = evalTrades - evalWins;
    candRet[k] = totalRet;
    candOpenRet[k] = openRet;
    candTrades[k] = evalTrades;
    candPos[k] = simPos;
    candLongIn[k] = longIn;
    candLongOut[k] = longOut;
    candShortIn[k] = shortIn;
    candShortOut[k] = shortOut;
  }

  // 尋找單點最佳 MA（100% 對齊 XQ V44 原版第 4 段：單點最佳採 CandTrades[k] > 0，condMinTrades 僅用於第 5 段高原區間）
  let bestIdx = 0;
  let hasTradeBest = false;
  let bestScore1 = -Infinity;
  let bestScore2 = -Infinity;
  for (let k = 0; k < numCands; k++) {
    if (candTrades[k] > 0) {
      const s1 = condOptMode === 1 ? candWinRate[k] : candRet[k];
      const s2 = condOptMode === 1 ? candRet[k] : candWinRate[k];
      if (!hasTradeBest || s1 > bestScore1 || (s1 === bestScore1 && s2 > bestScore2)) {
        hasTradeBest = true;
        bestIdx = k;
        bestScore1 = s1;
        bestScore2 = s2;
      }
    }
  }

  // 尋找參數高原區間
  const bestRet = candRet[bestIdx];
  const bestWin = candWinRate[bestIdx];
  const retThresh = bestRet - Math.abs(bestRet) * (1 - condKeepPct / 100);
  const winThresh = bestWin - condWinGap;
  const plateauOK = new Uint8Array(numCands);
  for (let k = 0; k < numCands; k++) {
    plateauOK[k] = (candTrades[k] >= condMinTrades && candRet[k] >= retThresh && candWinRate[k] >= winThresh) ? 1 : 0;
  }

  let bestSegStart = -1;
  let bestSegEnd = -1;
  let bestSegLen = 0;
  let bestSegAvgRet = -Infinity;
  let inSeg = false;
  let segStart = 0;
  let segEnd = 0;
  let segSumRet = 0;
  for (let k = 0; k < numCands; k++) {
    if (plateauOK[k] === 1) {
      if (!inSeg) {
        inSeg = true;
        segStart = k;
        segSumRet = candRet[k];
      } else {
        segSumRet += candRet[k];
      }
      segEnd = k;
    }
    if ((plateauOK[k] === 0 || k === numCands - 1) && inSeg) {
      const segLen = segEnd - segStart + 1;
      if (segLen >= condMinGroups) {
        const avgRet = segSumRet / segLen;
        if (segLen > bestSegLen || (segLen === bestSegLen && avgRet > bestSegAvgRet)) {
          bestSegStart = segStart;
          bestSegEnd = segEnd;
          bestSegLen = segLen;
          bestSegAvgRet = avgRet;
        }
      }
      inSeg = false;
    }
  }

  let plateauStatus = 0;
  let plateauLowMA = 0;
  let plateauHighMA = 0;
  let plateauGroups = 0;
  let plateauRepIdx = 0;
  let plateauRepMA = 0;
  let plateauMedRet = 0;
  let plateauMedWin = 0;
  let plateauKeepPct = 0;

  if (bestSegLen >= condMinGroups && bestSegStart >= 0 && bestSegEnd < numCands) {
    plateauStatus = 1;
    plateauLowMA = candMA[bestSegStart];
    plateauHighMA = candMA[bestSegEnd];
    plateauGroups = bestSegLen;
    plateauRepIdx = Math.floor((bestSegStart + bestSegEnd) / 2);
    plateauRepMA = candMA[plateauRepIdx];

    const segRets = [];
    const segWins = [];
    for (let idx = bestSegStart; idx <= bestSegEnd; idx++) {
      segRets.push(candRet[idx]);
      segWins.push(candWinRate[idx]);
    }
    segRets.sort((a, b) => a - b);
    segWins.sort((a, b) => a - b);
    const mid = Math.floor(bestSegLen / 2);
    plateauMedRet = bestSegLen % 2 === 1 ? segRets[mid] : (segRets[mid - 1] + segRets[mid]) / 2;
    plateauMedWin = bestSegLen % 2 === 1 ? segWins[mid] : (segWins[mid - 1] + segWins[mid]) / 2;
    if (bestRet > 0) plateauKeepPct = (candRet[plateauRepIdx] / bestRet) * 100;
    else if (bestRet < 0) plateauKeepPct = (1 - (bestRet - candRet[plateauRepIdx]) / Math.abs(bestRet)) * 100;
    else plateauKeepPct = 100;
  }

  const chartIdx = (condChartMode === 2 && plateauStatus === 1) ? plateauRepIdx : bestIdx;
  const chartModeOut = (condChartMode === 2 && plateauStatus === 1) ? 2 : 1;
  const chartMA = candMA[chartIdx];

  // 將單一最佳均線平滑映射回所有歷史 K 棒，並於統計區間內標記進出場點
  let chartPos = 0;
  let curChartMAVal = null;
  for (let b = 0; b < m; b++) {
    const bar = arr[baseOffset + b];
    if (!bar || !bar.flagship) continue;
    if (b < chartMA - 1) {
      bar.flagship.bestMa = null;
      continue;
    }
    const maNow = (pref[b + 1] - pref[b + 1 - chartMA]) / chartMA;
    let longInSig = false;
    let longOutSig = false;
    let shortInSig = false;
    let shortOutSig = false;
    let crossUp = false;
    let crossDn = false;

    if (b >= chartMA) {
      const maPrev = (pref[b] - pref[b - chartMA]) / chartMA;
      const cNow = closes[b];
      const cPrev = closes[b - 1];
      crossUp = (cPrev <= maPrev) && (cNow > maNow);
      crossDn = (cPrev >= maPrev) && (cNow < maNow);

      if (b >= winStart && b <= signalEnd) {
        if (condTradeMode === 1) {
          if (chartPos === 0 && crossUp) { chartPos = 1; longInSig = true; }
          else if (chartPos === 1 && crossDn) { chartPos = 0; longOutSig = true; }
        } else if (condTradeMode === -1) {
          if (chartPos === 0 && crossDn) { chartPos = -1; shortInSig = true; }
          else if (chartPos === -1 && crossUp) { chartPos = 0; shortOutSig = true; }
        } else {
          if (chartPos === 0) {
            if (crossUp) { chartPos = 1; longInSig = true; }
            else if (crossDn) { chartPos = -1; shortInSig = true; }
          } else if (chartPos === 1 && crossDn) {
            chartPos = -1; longOutSig = true; shortInSig = true;
          } else if (chartPos === -1 && crossUp) {
            chartPos = 1; shortOutSig = true; longInSig = true;
          }
        }
      }
    }

    bar.flagship.bestMa = {
      val: maNow,
      period: chartMA,
      above: closes[b] > maNow,
      crossUp,
      crossDn,
      longIn: longInSig,
      longOut: longOutSig,
      shortIn: shortInSig,
      shortOut: shortOutSig,
      modeOut: chartModeOut,
      plateauStatus,
    };
    if (b === m - 1) curChartMAVal = maNow;
  }

  state.bestAutoMAAnalysis = {
    chartMA,
    chartMAVal: curChartMAVal,
    chartModeOut,
    winRate: candWinRate[chartIdx],
    wins: candWins[chartIdx],
    losses: candLosses[chartIdx],
    retPct: candRet[chartIdx],
    openRetPct: candOpenRet[chartIdx],
    trades: candTrades[chartIdx],
    pos: candPos[chartIdx],
    longInCount: candLongIn[chartIdx],
    longOutCount: candLongOut[chartIdx],
    shortInCount: candShortIn[chartIdx],
    shortOutCount: candShortOut[chartIdx],
    bestMA: candMA[bestIdx],
    bestWinRate: candWinRate[bestIdx],
    bestRetPct: candRet[bestIdx],
    bestTrades: candTrades[bestIdx],
    plateauStatus,
    plateauLowMA,
    plateauHighMA,
    plateauGroups,
    plateauRepMA,
    plateauMedRet,
    plateauMedWin,
    plateauKeepPct,
    actStartDate: arr[baseOffset + winStart]?.date || '',
    actEndDate: arr[baseOffset + winEnd]?.date || '',
    actBarCount: winEnd - winStart + 1,
    numCands,
  };
}

function parseMtfDateMs(dateStr) {
  const s = String(dateStr || '').trim();
  if (!s) return 0;
  const iso = s.length <= 10
    ? `${s.replace(/\//g, '-')}T00:00:00+08:00`
    : `${s.slice(0, 10).replace(/\//g, '-')}T${s.slice(11, 16)}:00+08:00`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

function computeMtf3KFlow(chartArr, cfg) {
  const stockId = state.currentStockId;
  const tf = state.klineTimeframe || '1D';
  const dailySrc = (state.rawDailyKlineData && state.rawDailyKlineData.length) ? state.rawDailyKlineData : (tf === '1D' ? chartArr : []);
  const h1Cache = state.intradayKlineCache?.[`${stockId}_60m_60`]?.bars;
  const m5Cache = state.intradayKlineCache?.[`${stockId}_5m_5`]?.bars;
  const h1Src = (tf === '60m' && chartArr.length) ? chartArr : (Array.isArray(h1Cache) ? h1Cache : []);
  const m5Src = (tf === '5m' && chartArr.length) ? chartArr : (Array.isArray(m5Cache) ? m5Cache : []);

  const validDays1D = Math.max(1, Math.min(5, Number(cfg.mtf1DValidDays) || 1));
  const validHours1H = Math.max(1, Math.min(24, Number(cfg.mtf1HValidHours) || 8));
  const impulseAtrMult = Math.max(0.5, Number(cfg.mtf5MImpulseAtr) || 1.3);
  const retestTol = Math.max(0, Number(cfg.mtfRetestTolPct ?? 0.2)) / 100;
  const baseMode = Number(cfg.mtfBaseCandleMode) === 1 ? 1 : 0; // 0=紅K陽線(收>開), 1=黑K陰線(美盤紅K·收<開)
  const strict1D = cfg.mtfStrict1D !== false;
  const reqOut1D = cfg.mtfRequireOutside1D !== false;
  const reqOut1H = cfg.mtfRequireOutside1H !== false;
  const codeU = String(stockId || '').toUpperCase();
  const isFutSym = codeU.includes('*') || codeU.startsWith('FITX') || String(state.stockMeta?.sector || '').includes('期貨');

  // 建立交易日序表（供期貨夜盤 15:00+ 對應隔日交易日，精準銜接「隔天偏多」）
  const dailyDateList = dailySrc.map(d => String(d?.date || '').slice(0, 10)).filter(Boolean);
  const nextTradeDayOf = new Map();
  for (let i = 0; i < dailyDateList.length - 1; i++) {
    nextTradeDayOf.set(dailyDateList[i], dailyDateList[i + 1]);
  }
  const resolveSessionTradeDay = (dateTimeStr) => {
    const dDay = String(dateTimeStr || '').slice(0, 10);
    if (!isFutSym || String(dateTimeStr || '').length < 16) return dDay;
    const hh = parseInt(String(dateTimeStr).slice(11, 13), 10);
    if (hh >= 15) {
      if (nextTradeDayOf.has(dDay)) return nextTradeDayOf.get(dDay);
      const dtObj = new Date(dDay.replace(/\//g, '-') + 'T00:00:00+08:00');
      if (!isNaN(dtObj.getTime())) {
        dtObj.setDate(dtObj.getDate() + 1);
        while (dtObj.getDay() === 0 || dtObj.getDay() === 6) dtObj.setDate(dtObj.getDate() + 1);
        return `${dtObj.getFullYear()}/${String(dtObj.getMonth() + 1).padStart(2, '0')}/${String(dtObj.getDate()).padStart(2, '0')}`;
      }
    }
    return dDay;
  };

  // ---------- 第一條件: 1日K看方向（高>昨高 + 低<昨低 + 收>昨低 → 跌破失敗 → 隔天偏多） ----------
  const dailySweepsByDate = new Map();
  const bullBiasDates = new Map();
  let lastSweep1D = null;
  for (let i = 1; i < dailySrc.length; i++) {
    const prev = dailySrc[i - 1];
    const cur = dailySrc[i];
    if (!prev || !cur) continue;
    const brokeHigh = cur.high > prev.high;
    const brokeLow = cur.low < prev.low;
    const reclaimedLow = cur.close > prev.low;
    const isOutside = brokeHigh && brokeLow && reclaimedLow;
    const pass = reqOut1D ? isOutside : (brokeLow && reclaimedLow);
    if (!pass) continue;

    const dKey = String(cur.date || '').slice(0, 10);
    const info = {
      date: dKey,
      prevLow: prev.low,
      prevHigh: prev.high,
      sweepLow: cur.low,
      sweepHigh: cur.high,
      close: cur.close,
      isOutside,
      idx: i,
    };
    dailySweepsByDate.set(dKey, info);
    lastSweep1D = info;
    // 隔天（預設 1 日，可於參數調整有效日數）偏多方向
    for (let step = 1; step <= validDays1D; step++) {
      if (i + step < dailySrc.length) {
        const nextDayKey = String(dailySrc[i + step].date || '').slice(0, 10);
        bullBiasDates.set(nextDayKey, info);
      } else if (step === 1) {
        // 若最後一根已完成日K剛好觸發，預先標記下一個交易日為隔天偏多
        const nextCal = resolveSessionTradeDay(`${dKey} 15:00`);
        if (nextCal && nextCal !== dKey) bullBiasDates.set(nextCal, info);
      }
    }
  }

  const latestDaily = dailySrc.length ? dailySrc[dailySrc.length - 1] : null;
  const latestDayKey = latestDaily ? String(latestDaily.date || '').slice(0, 10) : '';
  const active1DBias = latestDayKey ? (bullBiasDates.get(latestDayKey) || null) : null;
  const todayForming1D = latestDayKey ? (dailySweepsByDate.get(latestDayKey) || null) : null;

  // ---------- 第二條件: 符合第一條件後，1小時K棒機會（高>前1H高 + 低<前1H低 + 收>前1H低 → 買方拒絕下跌；T2=1H區間高點） ----------
  const h1Events = [];
  const h1SweepsByTime = new Map();
  for (let j = 1; j < h1Src.length; j++) {
    const prev = h1Src[j - 1];
    const cur = h1Src[j];
    if (!prev || !cur) continue;
    const brokeHigh = cur.high > prev.high;
    const brokeLow = cur.low < prev.low;
    const reclaimedLow = cur.close > prev.low;
    const isOutside = brokeHigh && brokeLow && reclaimedLow;
    const pass = reqOut1H ? isOutside : (brokeLow && reclaimedLow);
    if (!pass) continue;

    const tradeDayKey = resolveSessionTradeDay(cur.date);
    const has1DBull = bullBiasDates.has(tradeDayKey);
    if (strict1D && !has1DBull) continue;

    const ev = {
      time: String(cur.date || ''),
      tsMs: parseMtfDateMs(cur.date),
      dayKey: tradeDayKey,
      prevLow: prev.low,
      sweepLow: cur.low,
      rangeHighT2: Math.max(cur.high, prev.high),
      close: cur.close,
      isOutside,
      has1DBull,
      idx: j,
    };
    h1Events.push(ev);
    h1SweepsByTime.set(ev.time, ev);
  }
  const latestH1Ev = h1Events.length ? h1Events[h1Events.length - 1] : null;

  // ---------- 第三條件: 符合前2條件後，5分K棒進場（等明顯上漲 → 找出上漲前第一根紅K收盤價＝參考買點 → 回測買進） ----------
  const m5Len = m5Src.length;
  const atr5 = new Array(m5Len).fill(0);
  let atrSum = 0;
  for (let k = 0; k < m5Len; k++) {
    const c = m5Src[k];
    const tr5 = k === 0
      ? (c.high - c.low)
      : Math.max(c.high - c.low, Math.abs(c.high - m5Src[k - 1].close), Math.abs(c.low - m5Src[k - 1].close));
    if (k < 14) { atrSum += tr5; atr5[k] = atrSum / (k + 1); }
    else atr5[k] = (atr5[k - 1] * 13 + tr5) / 14;
  }

  const m5Setups = [];
  const buySignalsByTime = new Map();
  const baseCandlesByTime = new Map();
  const usedH1Times = new Set();
  let curSetup = null;
  let h1Ptr = 0;
  let activeH1 = null;

  const isFirstRedCandle = (bar) => (baseMode === 0 ? (bar.close > bar.open) : (bar.close < bar.open));

  for (let k = 2; k < m5Len; k++) {
    const bar = m5Src[k];
    const barMs = parseMtfDateMs(bar.date);
    if (!barMs) continue;

    // 推進已符合條件的 1H 機會（每次 1H 買方拒絕下跌只觸發一次高品質 5M 進場流程）
    while (h1Ptr < h1Events.length && h1Events[h1Ptr].tsMs <= barMs) {
      const cand = h1Events[h1Ptr];
      if (!strict1D || cand.has1DBull) {
        activeH1 = cand;
        if (curSetup && curSetup.status !== 'waiting_retest') {
          curSetup = null;
        }
      }
      h1Ptr++;
    }

    if (activeH1 && (barMs - activeH1.tsMs) > validHours1H * 3600 * 1000) {
      activeH1 = null;
    }

    // 若已有等待回測中的 5M Setup：創新高持續更新 T1(5M波段高)，回測參考買點時標註買進建議，跌破防守則失效
    if (curSetup) {
      const expired = (barMs - curSetup.createdMs) > validHours1H * 3600 * 1000;
      const hitStop = bar.close < curSetup.stopRef - atr5[k] * 0.25;
      if (expired || hitStop) {
        curSetup.endTime = bar.date;
        curSetup.endMs = barMs;
        if (curSetup.status === 'waiting_retest') curSetup.status = 'invalidated';
        curSetup = null;
      } else if (curSetup.status === 'waiting_retest') {
        if (bar.high > curSetup.t1) {
          curSetup.t1 = bar.high;
        }
        // 不要追，等回測「參考買點」再做買進建議標註（須至少於上漲確認後的下一根）
        if (k > curSetup.impulseEndIdx) {
          const touchBuy = bar.low <= curSetup.refBuy * (1 + retestTol);
          const holdSupport = bar.close >= Math.min(curSetup.refBuy * (1 - retestTol * 2.5), curSetup.baseLow);
          if (touchBuy && holdSupport) {
            curSetup.status = 'triggered';
            curSetup.triggerTime = bar.date;
            curSetup.triggerMs = barMs;
            curSetup.triggerPrice = bar.close;
            curSetup.triggerLow = bar.low;
            buySignalsByTime.set(bar.date, curSetup);
            usedH1Times.add(curSetup.h1Time);
          }
        }
      } else if (curSetup.status === 'triggered') {
        if (bar.high >= curSetup.t2) {
          curSetup.hitT2 = true;
          curSetup.endTime = bar.date;
          curSetup.endMs = barMs;
          curSetup = null;
        } else if (bar.high >= curSetup.t1) {
          curSetup.hitT1 = true;
        }
      }
    }

    // 尚未建立 Setup 且處於全新未使用的 1H 機會視窗內：偵測 5M 一波明顯上漲
    if (!curSetup && activeH1 && !usedH1Times.has(activeH1.time) && barMs >= activeH1.tsMs) {
      const lookW = 3;
      const startK = Math.max(0, k - lookW);
      let winLow = Infinity, waveLowIdx = startK, bullCnt = 0;
      for (let m = startK; m <= k; m++) {
        if (m5Src[m].low < winLow) {
          winLow = m5Src[m].low;
          waveLowIdx = m;
        }
        if (m5Src[m].close > m5Src[m].open) bullCnt++;
      }
      const impulseMove = bar.high - winLow;
      const a5 = Math.max(atr5[k], bar.close * 0.0005);
      const isClearRally = bullCnt >= 2 && bar.close > m5Src[startK].open && impulseMove >= a5 * impulseAtrMult;

      if (isClearRally) {
        // 找出這波明顯上漲起漲點（waveLowIdx 往後掃描）的「第一根紅K」收盤價＝參考買點
        let baseIdx = -1;
        const scanStart = Math.max(0, waveLowIdx);
        for (let b = scanStart; b < k; b++) {
          if (parseMtfDateMs(m5Src[b].date) < activeH1.tsMs) continue;
          if (isFirstRedCandle(m5Src[b])) {
            baseIdx = b;
            break;
          }
        }
        if (baseIdx < 0) {
          // 若波段起點前 1~2 根即為第一根紅K
          for (let b = Math.max(0, scanStart - 2); b <= k; b++) {
            if (parseMtfDateMs(m5Src[b].date) < activeH1.tsMs) continue;
            if (isFirstRedCandle(m5Src[b])) {
              baseIdx = b;
              break;
            }
          }
        }
        if (baseIdx >= 0) {
          const baseBar = m5Src[baseIdx];
          const refBuy = baseBar.close;
          let t1 = bar.high;
          for (let m = baseIdx; m <= k; m++) {
            if (m5Src[m].high > t1) t1 = m5Src[m].high;
          }
          const t2 = activeH1.rangeHighT2;
          // 只有當 5M 波段高點高於參考買點（存在明確回測空間）才建立等待回測單
          if (t1 > refBuy && refBuy >= activeH1.sweepLow * 0.995) {
            curSetup = {
              id: `${activeH1.time}_${bar.date}`,
              status: 'waiting_retest',
              has1DBull: activeH1.has1DBull,
              h1Time: activeH1.time,
              h1SweepLow: activeH1.sweepLow,
              baseTime: baseBar.date,
              baseLow: baseBar.low,
              refBuy,
              t1,
              t2,
              stopRef: Math.min(baseBar.low, activeH1.sweepLow),
              createdTime: bar.date,
              createdMs: barMs,
              impulseEndIdx: k,
              triggerTime: null,
              triggerMs: 0,
              endTime: null,
              endMs: 0,
              hitT1: false,
              hitT2: false,
            };
            m5Setups.push(curSetup);
            baseCandlesByTime.set(baseBar.date, curSetup);
          }
        }
      }
    }
  }

  // 挑選最新且仍有效（或最近剛觸發）的 5M Setup 作為主圖水平線與狀態面板顯示
  const latestSetup = curSetup || (m5Setups.length ? m5Setups[m5Setups.length - 1] : null);

  // ---------- Stage 4: 將 1D / 1H / 5M 標註映射到當前圖表每一根 K 棒 ----------
  const isIntradayChart = tf.endsWith('m');
  const stepMs = isIntradayChart ? (Math.max(1, Number(state.tfConfigs[tf]?.minutes) || 5) * 60 * 1000) : 86400000;
  const sigEntries = Array.from(buySignalsByTime.values());

  for (let i = 0; i < chartArr.length; i++) {
    const cur = chartArr[i];
    if (!cur.flagship) continue;
    const dStr = String(cur.date || '');
    const dDay = dStr.slice(0, 10);
    const curMs = parseMtfDateMs(dStr);

    const sweep1D = tf === '1D' ? (dailySweepsByDate.get(dDay) || null) : null;
    const sweep1H = tf === '60m' ? (h1SweepsByTime.get(dStr) || null) : null;
    let buySig5M = null;
    let base5M = null;

    if (tf === '5m') {
      buySig5M = buySignalsByTime.get(dStr) || null;
      base5M = baseCandlesByTime.get(dStr) || null;
    } else if (isIntradayChart && (Number(state.tfConfigs[tf]?.minutes) || 5) <= 15 && curMs > 0) {
      // 僅在短週期分線 (1m/3m/10m/15m) 疊加 5M 買進訊號，60m 維持乾淨的 1H 掃低收回視角
      for (let s = 0; s < sigEntries.length; s++) {
        const sg = sigEntries[s];
        if (sg.triggerMs >= curMs && sg.triggerMs < curMs + stepMs) {
          buySig5M = sg;
          break;
        }
      }
    }

    let lineBuy = null, lineT1 = null, lineT2 = null;
    if (latestSetup) {
      const baseMs = parseMtfDateMs(latestSetup.baseTime) || latestSetup.createdMs;
      const h1Ms = parseMtfDateMs(latestSetup.h1Time) || latestSetup.createdMs;
      const inEnd = !latestSetup.endMs || curMs <= latestSetup.endMs;
      if (isIntradayChart && inEnd) {
        if (curMs >= baseMs) lineBuy = latestSetup.refBuy;
        if (curMs >= latestSetup.createdMs) lineT1 = latestSetup.t1;
        if (curMs >= h1Ms) lineT2 = latestSetup.t2;
      } else if (!isIntradayChart && i >= Math.max(0, chartArr.length - 12)) {
        lineBuy = latestSetup.refBuy;
        lineT1 = latestSetup.t1;
        lineT2 = latestSetup.t2;
      }
    }

    const tradeDayKeyBar = resolveSessionTradeDay(dStr);
    const is1DBullDay = Boolean(bullBiasDates.has(tradeDayKeyBar));

    // 該根 K 棒當下有效的 1H 機會與 5M Setup 狀態（供十字游標固定於歷史或最新 K 棒時精準回報）
    let active1HAtBar = null;
    if (h1Events.length) {
      for (let h = h1Events.length - 1; h >= 0; h--) {
        const he = h1Events[h];
        if (isIntradayChart) {
          if (curMs > 0 && he.tsMs <= curMs && (curMs - he.tsMs) <= validHours1H * 3600 * 1000) {
            active1HAtBar = he;
            break;
          }
        } else if (he.dayKey === dDay) {
          active1HAtBar = he;
          break;
        }
      }
    }
    let activeSetupAtBar = null;
    if (m5Setups.length) {
      for (let s = m5Setups.length - 1; s >= 0; s--) {
        const st = m5Setups[s];
        if (isIntradayChart) {
          if (curMs > 0 && curMs >= st.createdMs && (!st.endMs || curMs <= st.endMs)) {
            activeSetupAtBar = {
              status: (st.triggerMs > 0 && curMs >= st.triggerMs) ? 'triggered' : 'waiting_retest',
              refBuy: st.refBuy,
              t1: st.t1,
              t2: st.t2,
              hitT1: st.hitT1,
              hitT2: st.hitT2,
            };
            break;
          }
        } else if (String(st.createdTime || '').slice(0, 10) === dDay) {
          activeSetupAtBar = {
            status: st.status,
            refBuy: st.refBuy,
            t1: st.t1,
            t2: st.t2,
            hitT1: st.hitT1,
            hitT2: st.hitT2,
          };
          break;
        }
      }
    }

    cur.flagship.mtf3k = {
      is1DBullDay,
      sweep1D,
      sweep1H,
      active1HAtBar,
      buySig5M,
      base5M,
      activeSetupAtBar,
      lineBuy,
      lineT1,
      lineT2,
    };
  }

  state.mtf3KAnalysis = {
    stockId,
    has1HData: h1Src.length > 0,
    has5MData: m5Src.length > 0,
    strict1D,
    dir1D: {
      isBull: Boolean(active1DBias),
      formingToday: Boolean(todayForming1D),
      activeSweep: active1DBias || todayForming1D,
      lastSweep: lastSweep1D,
    },
    h1Latest: latestH1Ev,
    m5Active: latestSetup,
    total1DSweeps: dailySweepsByDate.size,
    total1HSweeps: h1Events.length,
    total5MBuySignals: buySignalsByTime.size,
  };
}

function computeExceedChargeSeries(arr, slot, sIdx) {
  if (!arr || !arr.length) return;
  const len = Math.max(2, Math.round(Number(slot.ecLength) || 20));
  const maLen = Math.max(2, Math.round(Number(slot.ecMaLength) || 20));
  const kcMultLow = Number(slot.ecKcMultLow ?? 2.0);
  const kcMultMid = Number(slot.ecKcMultMid ?? 1.5);
  const kcMultHigh = Number(slot.ecKcMultHigh ?? 1.0);
  const minSqzLevel = Math.max(1, Math.min(3, Math.round(Number(slot.ecMinSqzLevel) || 1)));
  const minSqzBars = Math.max(1, Math.round(Number(slot.ecMinSqzBars) || 1));
  const releaseWindow = Math.max(1, Math.round(Number(slot.ecReleaseWindow) || 8));
  const highWinExitBars = Math.max(1, Math.round(Number(slot.ecHighWinExitBars) || 2));
  const bbMult = 2.0;

  const n = arr.length;
  const closes = new Float64Array(n);
  const highs = new Float64Array(n);
  const lows = new Float64Array(n);
  const trs = new Float64Array(n);
  const basisArr = new Float64Array(n);
  const diffArr = new Float64Array(n);
  const sqzLevelArr = new Int8Array(n);
  const momArr = new Float64Array(n);
  const momMaArr = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const cur = arr[i];
    const c = Number(cur.close ?? cur.price ?? 0);
    const h = Number(cur.high ?? c);
    const l = Number(cur.low ?? c);
    closes[i] = c;
    highs[i] = h;
    lows[i] = l;
    if (i === 0) {
      trs[i] = Math.max(0, h - l);
    } else {
      const pc = closes[i - 1];
      trs[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    }
  }

  // 1~3. 布林通道 (母體標準差) + 三級肯特納通道 + Donchian 中線差值
  const meanX = (len - 1) / 2;
  let sumXX = 0;
  for (let k = 0; k < len; k++) {
    const dx = k - meanX;
    sumXX += dx * dx;
  }

  let closeSum = 0;
  let trSum = 0;
  for (let i = 0; i < n; i++) {
    closeSum += closes[i];
    trSum += trs[i];
    if (i >= len) {
      closeSum -= closes[i - len];
      trSum -= trs[i - len];
    }
    const wLen = Math.min(i + 1, len);
    const basis = closeSum / wLen;
    basisArr[i] = basis;

    // 母體標準差 (對齊 XQ StandardDev(Close, Length, 1))
    let varSum = 0;
    let hh = -Infinity;
    let ll = Infinity;
    const startIdx = i - wLen + 1;
    for (let j = startIdx; j <= i; j++) {
      const d = closes[j] - basis;
      varSum += d * d;
      if (highs[j] > hh) hh = highs[j];
      if (lows[j] < ll) ll = lows[j];
    }
    const stdPop = Math.sqrt(varSum / wLen);
    const dev = bbMult * stdPop;
    const bbUpper = basis + dev;
    const bbLower = basis - dev;

    const rangeMa = trSum / wLen;
    const kcUpperLow = basis + kcMultLow * rangeMa;
    const kcLowerLow = basis - kcMultLow * rangeMa;
    const kcUpperMid = basis + kcMultMid * rangeMa;
    const kcLowerMid = basis - kcMultMid * rangeMa;
    const kcUpperHigh = basis + kcMultHigh * rangeMa;
    const kcLowerHigh = basis - kcMultHigh * rangeMa;

    let sqzLv = 0;
    if (bbLower > kcLowerHigh && bbUpper < kcUpperHigh) sqzLv = 3;
    else if (bbLower > kcLowerMid && bbUpper < kcUpperMid) sqzLv = 2;
    else if (bbLower > kcLowerLow && bbUpper < kcUpperLow) sqzLv = 1;
    sqzLevelArr[i] = sqzLv;

    const donchian = (hh + ll) / 2;
    const midline = (donchian + basis) / 2;
    diffArr[i] = closes[i] - midline;

    // 4. 線性迴歸動能值 LinearReg(vDiff, Length, 0)
    if (i + 1 < len) {
      momArr[i] = diffArr[i];
    } else {
      let sumY = 0;
      for (let k = 0; k < len; k++) sumY += diffArr[i - len + 1 + k];
      const meanY = sumY / len;
      let sumXY = 0;
      for (let k = 0; k < len; k++) {
        sumXY += (k - meanX) * (diffArr[i - len + 1 + k] - meanY);
      }
      const slope = sumXX > 0 ? (sumXY / sumXX) : 0;
      momArr[i] = meanY + slope * (len - 1 - meanX);
    }
  }

  // 動能均線 Average(vMom, MALength)
  let momSum = 0;
  for (let i = 0; i < n; i++) {
    momSum += momArr[i];
    if (i >= maLen) momSum -= momArr[i - maLen];
    momMaArr[i] = momSum / Math.min(i + 1, maLen);
  }

  // 4-1. 狀態機與四組實戰訊號（完全對齊 XQ 逐棒邏輯）
  let sqzCount = 0;
  let sqzMaxLv = 0;
  let barsSinceRel = 0;
  let weakBullCnt = 0;
  let buyFired = false;
  let highRetFired = false;

  for (let i = 0; i < n; i++) {
    const sqzLv = sqzLevelArr[i];
    const prevSqzLv = i > 0 ? sqzLevelArr[i - 1] : 0;
    const sqzRelease = (prevSqzLv > 0) && (sqzLv === 0);

    const prevSqzCount = sqzCount;
    const prevSqzMaxLv = sqzMaxLv;
    if (sqzLv > 0) {
      sqzCount = prevSqzCount + 1;
      sqzMaxLv = Math.max(prevSqzMaxLv, sqzLv);
    } else {
      sqzCount = 0;
      sqzMaxLv = 0;
    }

    const prevBarsSinceRel = barsSinceRel;
    const prevBuyFired = buyFired;
    const prevHighRetFired = highRetFired;
    if (sqzRelease && prevSqzCount >= minSqzBars && prevSqzMaxLv >= minSqzLevel) {
      barsSinceRel = 1;
      buyFired = false;
      highRetFired = false;
    } else if (prevBarsSinceRel > 0 && prevBarsSinceRel < releaseWindow) {
      barsSinceRel = prevBarsSinceRel + 1;
      buyFired = prevBuyFired;
      highRetFired = prevHighRetFired;
    } else {
      barsSinceRel = 0;
      buyFired = false;
      highRetFired = false;
    }

    const mom = momArr[i];
    const prevMom = i > 0 ? momArr[i - 1] : mom;
    const momDiff = mom - prevMom;
    const momMa = momMaArr[i];
    const prevMomMa = i > 0 ? momMaArr[i - 1] : momMa;

    if (mom > 0 && mom < prevMom) weakBullCnt = weakBullCnt + 1;
    else weakBullCnt = 0;

    // (1) 高勝率買點
    let highWinBuy = false;
    if (barsSinceRel > 0 && !buyFired && mom > 0 && mom > prevMom && closes[i] > basisArr[i]) {
      highWinBuy = true;
      buyFired = true;
    } else if (mom > 0 && mom > prevMom && prevMom <= prevMomMa && mom > momMa && closes[i] > basisArr[i]) {
      highWinBuy = true;
      buyFired = true;
    }

    // (2) 高勝率賣點
    const highWinSell = (weakBullCnt === highWinExitBars)
      && (i >= highWinExitBars)
      && (momArr[i - highWinExitBars] > momMaArr[i - highWinExitBars]);

    // (3) 高報酬進場點
    let highRetEntry = false;
    if (barsSinceRel > 0 && !highRetFired && mom > prevMom) {
      highRetEntry = true;
      highRetFired = true;
    } else if (prevMom <= 0 && mom > 0) {
      highRetEntry = true;
      highRetFired = true;
    } else if (mom < 0 && mom > prevMom && prevMom <= prevMomMa && mom > momMa) {
      highRetEntry = true;
      highRetFired = true;
    }

    // (4) 高報酬出場點
    const highRetExit = (prevMom > 0) && (prevMom >= prevMomMa) && (mom < momMa) && (mom < prevMom);

    let momType = 3;
    if (mom >= 0) momType = (mom >= prevMom) ? 1 : 2;
    else momType = (mom <= prevMom) ? 3 : 4;

    if (!arr[i].subData) arr[i].subData = [];
    arr[i].subData[sIdx] = {
      mom,
      momDiff,
      momMa,
      momType,
      sqzLevel: sqzLv,
      sqzRelease,
      sqzCount,
      highWinBuy,
      highWinSell,
      highRetEntry,
      highRetExit,
    };
  }
}

function computeRsMacdSeries(arr, slot, sIdx) {
  if (!arr || !arr.length) return;
  const fastLen = Math.max(1, Number(slot.rsFastLen) || 6);
  const slowLen = Math.max(2, Number(slot.rsSlowLen) || 38);
  const macdLen = Math.max(1, Number(slot.rsMacdLen) || 64);
  const rsiShortLen = Math.max(2, Number(slot.rsRsiShortLen) || 5);
  const rsiLongLen = Math.max(2, Number(slot.rsRsiLongLen) || 60);
  const rsiLongMaLen = Math.max(2, Number(slot.rsRsiLongMaLen) || 10);
  const peakLen = Math.max(0, Number(slot.rsShortPeakLen ?? 5));

  const kFast = 2 / (fastLen + 1);
  const kSlow = 2 / (slowLen + 1);
  const kSig = 2 / (macdLen + 1);

  const n = arr.length;
  const tmpRsi = arr.map(d => ({ close: d.close ?? d.price }));
  calcRSI(tmpRsi, rsiShortLen, 'rs');
  calcRSI(tmpRsi, rsiLongLen, 'rl');
  const rlPref = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) rlPref[i + 1] = rlPref[i] + (Number(tmpRsi[i].rl) || 0);

  let emaFast = 0, emaSlow = 0, macdVal = 0;
  const difArr = new Array(n);
  const macdArr = new Array(n);
  const oscArr = new Array(n);
  const eqNum = (a, b) => Math.abs(a - b) <= 1e-6;

  for (let i = 0; i < n; i++) {
    const cur = arr[i];
    const c = cur.close ?? cur.price;
    const h = cur.high ?? c;
    const l = cur.low ?? c;
    const wc = (h + l + 2 * c) / 4;
    if (i === 0) {
      emaFast = wc;
      emaSlow = wc;
    } else {
      emaFast = wc * kFast + emaFast * (1 - kFast);
      emaSlow = wc * kSlow + emaSlow * (1 - kSlow);
    }
    const difVal = emaFast - emaSlow;
    macdVal = i === 0 ? difVal : (difVal * kSig + macdVal * (1 - kSig));
    const oscVal = difVal - macdVal;
    difArr[i] = difVal;
    macdArr[i] = macdVal;
    oscArr[i] = oscVal;
  }

  for (let i = 0; i < n; i++) {
    const rsiShort = tmpRsi[i].rs;
    const rsiLong = tmpRsi[i].rl;
    const oscValue = oscArr[i];
    const prevShort = i >= 1 ? tmpRsi[i - 1].rs : rsiShort;
    const prev2Short = i >= 2 ? tmpRsi[i - 2].rs : prevShort;
    const prevLong = i >= 1 ? tmpRsi[i - 1].rl : rsiLong;
    const prev2Long = i >= 2 ? tmpRsi[i - 2].rl : prevLong;
    const prevOsc = i >= 1 ? oscArr[i - 1] : oscValue;
    const prev2Osc = i >= 2 ? oscArr[i - 2] : prevOsc;

    let shortPrevHigh = prevShort;
    if (peakLen > 0) {
      shortPrevHigh = -Infinity;
      for (let j = 0; j < peakLen; j++) {
        const pIdx = Math.max(0, i - 1 - j);
        if (tmpRsi[pIdx].rs > shortPrevHigh) shortPrevHigh = tmpRsi[pIdx].rs;
      }
    }

    const isShortGtPeak = rsiShort > shortPrevHigh;
    const isShortGtLong = rsiShort > rsiLong;
    const isShortLtLong = rsiShort < rsiLong;
    const isShortUp = rsiShort > prevShort;
    const isShortDn = rsiShort < prevShort;
    const isShortEq = eqNum(rsiShort, prevShort);
    const isLongUp = rsiLong > prevLong;
    const isLongDn = rsiLong < prevLong;
    const isLongEq = eqNum(rsiLong, prevLong);
    const isShortGt50 = rsiShort > 50;
    const isShortLt50 = rsiShort < 50;
    const isLongGt50 = rsiLong > 50;
    const isLongLt50 = rsiLong < 50;
    const isOscPos = oscValue > 0;
    const isOscNeg = oscValue < 0;
    const isOscUp = oscValue > prevOsc;

    let oscType = 0;
    if (isOscPos && isOscUp) oscType = 3;
    else if (isOscPos && !isOscUp) oscType = 4;
    else if (isOscNeg && isOscUp) oscType = 5;
    else if (isOscNeg && !isOscUp) oscType = 6;

    const cFlags = new Array(75).fill(false);
    cFlags[1] = isShortGtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscPos && isOscUp);
    cFlags[2] = isShortLtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscNeg && isOscUp);
    cFlags[3] = isShortGtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscNeg && isOscUp);
    cFlags[4] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscPos && isOscUp);
    cFlags[5] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscPos && !isOscUp);
    cFlags[6] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongGt50) && (isOscPos && !isOscUp);
    cFlags[7] = isShortLtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscPos && isOscUp);
    cFlags[8] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscNeg && isOscUp);
    cFlags[9] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongGt50) && (isOscNeg && !isOscUp);
    cFlags[10] = isShortLtLong && (isShortUp && isShortLt50) && (isLongUp && isLongGt50) && (isOscNeg && !isOscUp);

    cFlags[11] = isShortLtLong && (isShortUp && isShortLt50) && (isLongUp && isLongGt50) && (isOscPos && !isOscUp);
    cFlags[12] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscNeg && !isOscUp);
    cFlags[13] = isShortLtLong && (isShortUp && isShortLt50) && (isLongUp && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[14] = isShortLtLong && (isShortDn && prevShort > 50 && isShortLt50) && (isLongDn && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[15] = isShortLtLong && (isShortDn && prevShort > 50 && isShortLt50) && (isLongDn && isLongGt50) && (isOscNeg && isOscUp);
    cFlags[16] = isShortGtLong && (isShortUp && prevShort < 50 && isShortGt50 && isShortGtPeak) && (isLongUp && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[17] = isShortLtLong && (isShortUp && isShortLt50) && (isLongUp && isLongLt50) && (isOscNeg && !isOscUp);
    cFlags[18] = isShortLtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscPos && !isOscUp);
    cFlags[19] = isShortLtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscNeg && !isOscUp);
    cFlags[20] = isShortLtLong && (isShortUp && isShortLt50) && (isLongUp && isLongGt50) && (isOscNeg && isOscUp);

    cFlags[21] = isShortLtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscNeg && isOscUp);
    cFlags[22] = isShortLtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscPos && !isOscUp);
    cFlags[23] = isShortLtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscNeg && !isOscUp);
    cFlags[24] = isShortGtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscPos && !isOscUp);
    cFlags[25] = isShortLtLong && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscPos && isOscUp);
    cFlags[26] = (prevShort < rsiLong && isShortGtLong) && (isShortUp && isShortGt50) && (isLongUp && isLongGt50) && (isOscNeg && !isOscUp);
    cFlags[27] = isShortGtLong && (isShortDn && prevShort > 50 && isShortLt50) && (isLongDn && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[28] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[29] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[30] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongGt50) && (isOscNeg && isOscUp);

    cFlags[31] = isShortLtLong && (isShortEq && isShortLt50) && ((isLongDn || isLongEq) && isLongGt50) && (isOscNeg && !isOscUp);
    cFlags[32] = isShortGtLong && (isShortUp && isShortGt50 && isShortGtPeak) && (isLongUp && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[33] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[34] = isShortGtLong && (isShortUp && isShortGt50) && (isLongUp && isLongLt50) && (isOscPos && isOscUp);
    cFlags[35] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongLt50) && (isOscPos && isOscUp);
    cFlags[36] = isShortGtLong && (isShortUp && isShortGt50) && (isLongUp && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[37] = isShortGtLong && (isShortUp && isShortLt50) && (isLongUp && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[38] = (prevShort > rsiLong && isShortLtLong) && (isShortDn && isShortLt50) && (isLongDn && isLongGt50) && (isOscPos && isOscUp);
    cFlags[39] = isShortLtLong && ((isShortUp || isShortEq) && isShortGt50) && ((isLongUp || isLongEq) && isLongGt50) && (isOscPos && isOscUp);
    cFlags[40] = isShortGtLong && (isShortEq && prevShort > prev2Short && isShortGt50) && (isLongEq && isLongGt50) && (isOscPos && isOscUp);

    cFlags[41] = isShortLtLong && (isShortUp && prevShort < prev2Short && isShortLt50) && (isLongUp && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[42] = isShortGtLong && (isShortDn && prevShort > prev2Short && isShortLt50) && (isLongDn && prevLong > prev2Long && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[43] = isShortLtLong && (isShortUp && prevShort < prev2Short && isShortLt50) && (isLongUp && prevLong < prev2Long && isLongLt50) && (isOscPos && isOscUp);
    cFlags[44] = isShortGtLong && (isShortUp && isShortLt50) && (isLongUp && isLongLt50) && (isOscPos && isOscUp);
    cFlags[45] = isShortGtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscPos && isOscUp);
    cFlags[46] = isShortLtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscPos && isOscUp);
    cFlags[47] = isShortGtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[48] = isShortGtLong && (isShortUp && prev2Short > prevShort && isShortLt50) && (isLongUp && prev2Long > prevLong && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[49] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[50] = isShortLtLong && (isShortEq && isShortLt50) && (isLongEq && isLongLt50) && (isOscPos && !isOscUp);

    cFlags[51] = isShortGtLong && (isShortUp && prevShort < rsiLong && isShortGtLong) && (isLongUp && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[52] = isShortLtLong && (rsiShort > prev2Short && isShortLt50) && (rsiLong > prev2Long && isLongLt50) && (isOscPos && !isOscUp);
    cFlags[53] = isShortGtLong && (isShortDn && isShortLt50) && (isLongDn && isLongLt50) && (isOscNeg && isOscUp);
    cFlags[54] = (isShortDn || isShortEq) && (prevShort < prev2Short && isShortGt50) && (isLongLt50 && isLongDn) && (isOscPos && isOscUp);
    cFlags[55] = (isShortEq && isShortLt50) && (isLongLt50 && isLongEq) && (isOscPos && isOscUp);
    cFlags[56] = (isShortEq && isShortLt50) && (isLongLt50 && isLongEq) && (isOscNeg && isOscUp);
    cFlags[57] = isShortLtLong && (isShortEq && isShortLt50) && (isLongLt50 && isLongEq) && (isOscNeg && !isOscUp);
    cFlags[58] = (isShortEq && isShortGt50) && (isLongLt50 && isLongEq) && (isOscPos && isOscUp);
    cFlags[59] = isShortGtLong && (isShortDn && isShortGt50) && (isLongDn && isLongGt50) && (isOscNeg && !isOscUp);

    cFlags[61] = isShortGt50 && isLongGt50 && isShortGtLong && isShortEq && isLongEq && isOscPos && !isOscUp;
    cFlags[62] = isShortGt50 && isLongGt50 && isShortGtLong && isShortEq && isLongEq && isOscNeg && isOscUp;
    cFlags[63] = isShortLt50 && isLongGt50 && isShortLtLong && isShortEq && isLongEq && isOscNeg && isOscUp;
    cFlags[65] = (prevShort < 50) && (prevShort < rsiLong) && isShortGt50 && isShortGtLong && isLongGt50 && isLongUp && isShortUp && isOscPos && !isOscUp;
    cFlags[66] = isShortGt50 && isLongGt50 && isShortLtLong && isShortEq && isLongEq && isOscPos && !isOscUp;
    cFlags[67] = isShortLtLong && isShortLt50 && isLongGt50 && isShortEq && isLongEq && isOscPos && !isOscUp;
    cFlags[68] = isShortGtLong && isShortGt50 && isLongGt50 && isShortEq && isLongEq && isOscPos && isOscUp;
    cFlags[69] = isShortGtLong && isShortGt50 && isLongLt50 && isShortEq && isLongEq && isOscNeg && isOscUp;
    cFlags[70] = isShortLtLong && isShortGt50 && isLongGt50 && isShortEq && isLongEq && isOscNeg && isOscUp;
    cFlags[71] = isShortGtLong && isShortGt50 && isLongGt50 && isShortEq && isLongEq && isOscNeg && !isOscUp;
    cFlags[72] = isShortGtLong && isShortLt50 && isLongLt50 && isShortUp && isLongUp && isOscNeg && !isOscUp;
    cFlags[73] = isShortLtLong && isShortLt50 && isLongLt50 && isShortUp && isLongUp && isOscPos && (prevOsc < 0) && isOscUp && (prevOsc < prev2Osc);
    cFlags[74] = isShortLtLong && isShortLt50 && isLongLt50 && isShortUp && isLongUp && isOscPos && isOscUp && (prevOsc < prev2Osc);

    let hasAnyPrevCond = false;
    for (let k = 1; k <= 74; k++) {
      if (k !== 60 && k !== 64 && cFlags[k]) {
        hasAnyPrevCond = true;
        break;
      }
    }
    cFlags[60] = isShortGtLong && isShortGt50 && isLongLt50 && isShortUp && isLongUp && isOscNeg && isOscUp && !hasAnyPrevCond;
    cFlags[64] = isShortGtLong && isShortGt50 && isLongGt50 && isShortUp && isLongUp && isOscPos && !isOscUp && !hasAnyPrevCond && !cFlags[60];

    const conds = [];
    for (let k = 1; k <= 74; k++) {
      if (cFlags[k]) conds.push(k);
    }
    const rsiLongMa = i >= rsiLongMaLen - 1 ? (rlPref[i + 1] - rlPref[i + 1 - rsiLongMaLen]) / rsiLongMaLen : null;
    const isRebound = i >= 1 && isShortGtLong && isOscNeg && isOscUp;
    const isLaunch = i >= 1 && isShortGtLong && isShortGt50 && isOscNeg && isOscUp;
    const isRally = i >= 1 && isShortGtLong && isShortGt50 && isLongUp && isOscNeg && isOscUp;
    const isPullbackRally = i >= 1 && isShortGtLong && isShortGt50 && isLongUp && isOscPos && !isOscUp;
    const isStrongBull = i >= 1 && isShortGtLong && isShortGt50 && isShortUp && isLongUp && isOscPos && isOscUp;
    arr[i].subData[sIdx] = {
      dif: difArr[i],
      macd: macdArr[i],
      osc: oscValue,
      oscType,
      rsiShort,
      rsiLong,
      rsiLongMa,
      isRebound,
      isLaunch,
      isRally,
      isPullbackRally,
      isStrongBull,
      conds,
    };
  }
}

function computeBbpRsiSeries(arr, slot, sIdx) {
  if (!arr || !arr.length) return;
  const len1 = Math.max(1, Number(slot.bbpLen1) || 5);
  const len2 = Math.max(1, Number(slot.bbpLen2) || 20);
  const rsiLen1 = Math.max(1, Number(slot.bbpRsiLen) || 5);
  const rsiLen2 = Math.max(1, Number(slot.bbpRsiLen2) || 20);
  const rsiNeutral = Number(slot.bbpRsiNeutral) || 50;
  const lookback = Math.max(1, Number(slot.bbpLookback) || 20);

  const tmpRsi = arr.map(d => ({ close: d.close ?? d.price }));
  calcRSI(tmpRsi, rsiLen1, 'r1');
  calcRSI(tmpRsi, rsiLen2, 'r2');

  const kEma = 2 / (len2 + 1);
  const kBbpS = 2 / (len1 + 1);
  const kBbpL = 2 / (len2 + 1);
  let emaVal = arr[0].close ?? arr[0].price;
  let bbpSAvg = 0, bbpLAvg = 0;
  const bbpPctArr = new Array(arr.length);
  const bullArr = new Array(arr.length);
  const bearArr = new Array(arr.length);

  for (let i = 0; i < arr.length; i++) {
    const cur = arr[i];
    const c = cur.close ?? cur.price;
    const h = cur.high ?? c;
    const l = cur.low ?? c;
    emaVal = i === 0 ? c : (c * kEma + emaVal * (1 - kEma));
    const bullP = h - emaVal;
    const bearP = l - emaVal;
    const bbpDiff = bullP + bearP;
    bbpSAvg = i === 0 ? bbpDiff : (bbpDiff * kBbpS + bbpSAvg * (1 - kBbpS));
    bbpLAvg = i === 0 ? bbpDiff : (bbpDiff * kBbpL + bbpLAvg * (1 - kBbpL));
    const bbpPct = emaVal !== 0 ? (bbpDiff / emaVal) * 100 : 0;
    bbpPctArr[i] = bbpPct;
    bullArr[i] = bullP;
    bearArr[i] = bearP;

    let maxBBP = 0;
    for (let j = Math.max(0, i - lookback + 1); j <= i; j++) {
      maxBBP = Math.max(maxBBP, Math.abs(bbpPctArr[j]));
    }
    const autoSens = maxBBP !== 0 ? 40 / maxBBP : 1;
    const bbpAsRsi = 50 + (bbpPct * autoSens);
    const r1 = tmpRsi[i].r1;
    const r2 = tmpRsi[i].r2;

    const prevSd = i > 0 ? arr[i - 1].subData[sIdx] : null;
    const prevBull = i > 0 ? bullArr[i - 1] : bullP;
    const prevBbpAsRsi = prevSd ? prevSd.bbpAsRsi : bbpAsRsi;
    const prevR1 = prevSd ? prevSd.rsi1 : r1;

    const plot11 = r1 > 50 && bbpAsRsi > 50;
    const plot12 = i > 0 && bullP > prevBull && r1 > 50 && bbpAsRsi > prevBbpAsRsi;
    const plot14 = r1 > r2 && bbpAsRsi > 50;
    const plot20 = i > 0 && c > emaVal && bbpAsRsi > 50 && bbpAsRsi > prevBbpAsRsi && r1 > rsiNeutral;
    const plot21 = i > 0 && c < emaVal && bbpAsRsi < 50 && bbpAsRsi < prevBbpAsRsi && r1 < rsiNeutral;

    const cond1 = i > 0 && (
      ((r1 > prevR1) && (bbpAsRsi > prevBbpAsRsi)) ||
      (((r1 > 50) || (bbpAsRsi > 50)) && (r1 > prevR1))
    );
    const cond2 = !cond1 && i > 0 && (
      ((r1 > prevR1) && (bbpAsRsi > prevBbpAsRsi)) ||
      (((r1 < 50) || (bbpAsRsi < 50)) && (r1 < prevR1))
    );

    arr[i].subData[sIdx] = {
      rsi1: r1,
      rsi2: r2,
      bbpAsRsi,
      bullPower: bullP,
      bearPower: bearP,
      bbpSAvg,
      bbpLAvg,
      plot11, plot12, plot14, plot20, plot21,
      cond1, cond2,
    };
  }
}

function computeTowerSeries(arr, slot, sIdx) {
  const len = Math.max(1, slot.towerLen || 3);
  const mode = Number(slot.towerMode) || 1;
  const maLen = Math.max(1, slot.towerMALen || 5);
  const trendMALen = Math.max(1, slot.towerTrendMALen || 20);
  const tClosePref = (typeof DashboardCore !== 'undefined' && DashboardCore.buildClosePrefixSum)
    ? DashboardCore.buildClosePrefixSum(arr)
    : (() => {
        const pf = new Float64Array(arr.length + 1);
        for (let k = 0; k < arr.length; k++) pf[k + 1] = pf[k] + (Number(arr[k]?.close ?? arr[k]?.price) || 0);
        return pf;
      })();

  for (let i = 0; i < arr.length; i++) {
    const cur = arr[i];
    const c = cur.close ?? cur.price;
    const o = cur.open ?? c;
    const h = cur.high ?? c;
    const l = cur.low ?? c;

    let trend = 1;
    let barTop = Math.max(o, c);
    let barBot = Math.min(o, c);

    if (i === 0) {
      trend = c >= o ? 1 : -1;
      barTop = Math.max(o, c);
      barBot = Math.min(o, c);
    } else {
      const prev = arr[i - 1].subData[sIdx];
      const prevClose = arr[i - 1].close ?? arr[i - 1].price;
      const lookback = Math.min(len, i);
      let refHigh = -Infinity;
      let refLow = Infinity;

      for (let j = 1; j <= lookback; j++) {
        const pBar = arr[i - j];
        const pSub = pBar.subData[sIdx];
        const pClose = pBar.close ?? pBar.price;
        if (mode === 1) {
          refHigh = Math.max(refHigh, pClose);
          refLow = Math.min(refLow, pClose);
        } else if (mode === 2) {
          refHigh = Math.max(refHigh, pBar.high ?? pClose);
          refLow = Math.min(refLow, pBar.low ?? pClose);
        } else {
          refHigh = Math.max(refHigh, pSub.barTop);
          refLow = Math.min(refLow, pSub.barBot);
        }
      }

      if (prev.trend === 1) {
        trend = c < refLow ? -1 : 1;
      } else {
        trend = c > refHigh ? 1 : -1;
      }

      if (c !== prevClose) {
        barTop = Math.max(c, prevClose);
        barBot = Math.min(c, prevClose);
      } else {
        barTop = prev.barTop;
        barBot = prev.barBot;
      }
    }

    const tOpen = trend === 1 ? barBot : barTop;
    const tClose = trend === 1 ? barTop : barBot;
    const tHigh = barTop;
    const tLow = barBot;
    const tMA = i >= maLen - 1 ? (tClosePref[i + 1] - tClosePref[i + 1 - maLen]) / maLen : null;
    const tTrendMA = i >= trendMALen - 1 ? (tClosePref[i + 1] - tClosePref[i + 1 - trendMALen]) / trendMALen : null;

    let stateCode = 0;
    let isPullback = false;
    let isRebound = false;
    let isBuySignal = false;
    let isSellSignal = false;
    let isBestBuy = false;
    let isBestTakeProfit = false;
    let isBestClearSell = false;
    let isBestTakeProfitFirst = false;
    let isBestClearSellFirst = false;
    let flipRed = false;
    let flipGreen = false;

    if (i > 0) {
      const prev = arr[i - 1].subData[sIdx];
      flipRed = trend === 1 && prev.trend === -1;
      flipGreen = trend === -1 && prev.trend === 1;

      const maNow = tMA ?? c;
      const maPrev = prev.tMA ?? (arr[i - 1].close ?? arr[i - 1].price);
      const trNow = tTrendMA ?? c;
      const trPrev = prev.tTrendMA ?? (arr[i - 1].close ?? arr[i - 1].price);

      const condPullback1 = (c < maNow) && (maNow > trNow) && (maNow < maPrev);
      const condPullback2 = (trend === -1) && (c <= maNow) && (trNow > trPrev);
      isPullback = condPullback1 || condPullback2;

      const condRebound1 = (trend === 1) && (c >= maNow) && (trNow < trPrev);
      const condRebound2 = (c >= maNow) && (maNow < trNow) && (maNow > maPrev) && (trNow > trPrev);
      const condRebound3 = (c >= maNow) && (c >= trNow) && (maNow < trNow) && (maNow > maPrev) && (trNow < trPrev);
      isRebound = !isPullback && (condRebound1 || condRebound2 || condRebound3);

      const condBuy1 = (c > maNow) && (c > trNow) && (maNow > maPrev) && (trNow > trPrev);
      const condBuy2 = (c >= maNow) && (maNow > trNow) && (trNow > trPrev);
      isBuySignal = !isPullback && !isRebound && (condBuy1 || condBuy2);

      isSellSignal = !isPullback && !isRebound && (c < maNow) && (c < trNow) && (maNow < maPrev);

      if (isPullback) stateCode = 3;
      else if (isRebound) stateCode = 4;
      else if (isBuySignal) stateCode = 1;
      else if (isSellSignal) stateCode = 2;
      else if (maNow > trNow) {
        stateCode = c >= maNow ? 5 : (c >= trNow ? 6 : 7);
      } else {
        stateCode = c >= maNow ? 8 : 9;
      }

      isBestBuy = (trend === 1) && (tHigh > prev.tHigh) && (tHigh > maNow) && (tHigh > trNow);
      isBestTakeProfit = (trend === -1) && (c < maNow) && (maNow < maPrev);
      isBestTakeProfitFirst = isBestTakeProfit && !prev.isBestTakeProfit;
      isBestClearSell = (stateCode === 2) && (trend === -1) && (trNow < trPrev);
      isBestClearSellFirst = isBestClearSell && !prev.isBestClearSell;
    }

    arr[i].subData[sIdx] = {
      trend, barTop, barBot, tOpen, tHigh, tLow, tClose,
      tMA, tTrendMA, stateCode,
      flipRed, flipGreen,
      isBestBuy, isBestTakeProfit, isBestTakeProfitFirst,
      isBestClearSell, isBestClearSellFirst,
    };
  }
}

// KD/超級趨勢過濾（100% 對齊 XQ 腳本：EMA200 + Supertrend + KD(5,3,3) + 橫盤濾網 + 實體占比 + ST乖離 + 6狀態分類）
function computeKdStFilterSeries(arr, slot, sIdx) {
  const n = arr.length;
  if (!n) return;
  const emaLen = Math.max(2, Math.min(500, parseInt(slot.kdStEmaLen, 10) || 200));
  const atrLen = Math.max(2, Math.min(200, parseInt(slot.kdStAtrLen, 10) || 10));
  const atrMult = Math.max(0.2, Math.min(10, Number(slot.kdStAtrMult) || 3.0));
  const kdLen = Math.max(2, Math.min(120, parseInt(slot.kdStKdLen, 10) || 5));
  const kLen = Math.max(1, Math.min(60, parseInt(slot.kdStKLen, 10) || 3));
  const dLen = Math.max(1, Math.min(60, parseInt(slot.kdStDLen, 10) || 3));
  const bodyRatio = Math.max(0, Math.min(1, Number(slot.kdStBodyRatio ?? 0.30)));
  const maxDistATR = Math.max(0.1, Math.min(20, Number(slot.kdStMaxDistATR ?? 2.5)));
  const flatCheckBars = Math.max(1, Math.min(100, parseInt(slot.kdStFlatCheckBars, 10) || 10));
  const parsedFlatMax = parseInt(slot.kdStFlatCrossMax, 10);
  const flatCrossMax = Number.isFinite(parsedFlatMax) ? Math.max(0, Math.min(50, parsedFlatMax)) : 2;
  const strictOBOS = Number(slot.kdStStrictOBOS) === 1 ? 1 : 0;

  const alphaEma = 2 / (emaLen + 1);
  const emaArr = new Float64Array(n);
  const closeArr = new Float64Array(n);
  const trPref = new Float64Array(n + 1);

  let prevFinalUp = 0;
  let prevFinalDn = 0;
  let prevStDir = 1;
  let prevK = 50;
  let prevD = 50;

  for (let i = 0; i < n; i++) {
    const b = arr[i];
    const c = Number(b.close ?? b.price ?? 0);
    const o = Number(b.open ?? c);
    const h = Number(b.high ?? Math.max(o, c));
    const l = Number(b.low ?? Math.min(o, c));
    closeArr[i] = c;

    // 1. EMA & ATR(SMA of TrueRange) & Supertrend
    const ema = i === 0 ? c : (emaArr[i - 1] + alphaEma * (c - emaArr[i - 1]));
    emaArr[i] = ema;

    const prevC = i > 0 ? closeArr[i - 1] : c;
    const tr = i === 0 ? Math.max(0, h - l) : Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
    trPref[i + 1] = trPref[i] + tr;
    const atrWin = Math.min(i + 1, atrLen);
    const atr = (trPref[i + 1] - trPref[i + 1 - atrWin]) / atrWin;

    const hl2 = (h + l) / 2;
    const basicUp = hl2 + atrMult * atr;
    const basicDn = hl2 - atrMult * atr;
    let finalUp, finalDn, stDir, st;
    if (i === 0) {
      finalUp = basicUp;
      finalDn = basicDn;
      stDir = 1;
      st = finalDn;
    } else {
      finalUp = (basicUp < prevFinalUp || prevC > prevFinalUp) ? basicUp : prevFinalUp;
      finalDn = (basicDn > prevFinalDn || prevC < prevFinalDn) ? basicDn : prevFinalDn;
      if (prevStDir === 1 && c < finalDn) stDir = -1;
      else if (prevStDir === -1 && c > finalUp) stDir = 1;
      else stDir = prevStDir;
      st = stDir === 1 ? finalDn : finalUp;
    }
    prevFinalUp = finalUp;
    prevFinalDn = finalDn;
    prevStDir = stDir;

    // 2. Stochastic KD (XQ: RSV + recursive 1/kLen, 1/dLen from 50)
    const winStart = Math.max(0, i - kdLen + 1);
    let lowMin = Infinity;
    let highMax = -Infinity;
    for (let j = winStart; j <= i; j++) {
      const bj = arr[j];
      const bjC = Number(bj.close ?? bj.price ?? 0);
      const bjH = Number(bj.high ?? bjC);
      const bjL = Number(bj.low ?? bjC);
      if (bjL < lowMin) lowMin = bjL;
      if (bjH > highMax) highMax = bjH;
    }
    const rsv = (highMax > lowMin) ? ((c - lowMin) / (highMax - lowMin)) * 100 : 50;
    const kVal = ((kLen - 1) * prevK + rsv) / kLen;
    const dVal = ((dLen - 1) * prevD + kVal) / dLen;
    const goldCross = i > 0 && prevK <= prevD && kVal > dVal;
    const deadCross = i > 0 && prevK >= prevD && kVal < dVal;

    // 3. 橫盤濾網與訊號 K 過濾
    let crossCount = 0;
    if (i + 1 > emaLen + flatCheckBars) {
      for (let j = 0; j < flatCheckBars; j++) {
        const idx = i - j;
        const pIdx = idx - 1;
        if (pIdx < 0) break;
        if (
          (closeArr[idx] > emaArr[idx] && closeArr[pIdx] <= emaArr[pIdx]) ||
          (closeArr[idx] < emaArr[idx] && closeArr[pIdx] >= emaArr[pIdx])
        ) {
          crossCount++;
        }
      }
    }
    const isSideways = crossCount > flatCrossMax;

    const bodyTop = Math.max(o, c);
    const bodyBot = Math.min(o, c);
    const range = h - l;
    const body = Math.abs(c - o);
    const isRedK = c > o && range > 0 && (body / range) >= bodyRatio;
    const isGreenK = c < o && range > 0 && (body / range) >= bodyRatio;

    let trendState = 0;
    if (!isSideways && bodyBot > ema && stDir === 1) trendState = 1;
    else if (!isSideways && bodyTop < ema && stDir === -1) trendState = -1;

    const distATR = atr > 0 ? Math.abs(c - st) / atr : 999;
    const condOBOSBuy = strictOBOS === 1 ? (kVal <= 80 && dVal <= 80) : true;
    const condOBOSSell = strictOBOS === 1 ? (kVal >= 20 && dVal >= 20) : true;

    // 4. 建議買 / 建議賣
    let buySignal = false;
    let sellSignal = false;
    if (i + 1 >= emaLen) {
      if (trendState === 1 && goldCross && isRedK && condOBOSBuy && distATR <= maxDistATR) {
        buySignal = true;
      }
      if (trendState === -1 && deadCross && isGreenK && condOBOSSell && distATR <= maxDistATR) {
        sellSignal = true;
      }
    }

    // 5. 狀態分類 (1買進 / 2多回檔 / 3反彈 / 4回檔 / 5跌深反彈 / 6空)
    let stateTag = 0;
    if (trendState === 1) {
      stateTag = (kVal > dVal || (i > 0 && kVal > prevK && dVal > 50)) ? 1 : 2;
    } else if (trendState === 0) {
      stateTag = (kVal > dVal && i > 0 && kVal > prevK && dVal > prevD) ? 3 : 4;
    } else if (trendState === -1) {
      stateTag = (kVal > dVal) ? 5 : 6;
    }

    arr[i].subData[sIdx] = {
      ema,
      atr,
      st,
      stDir,
      rsv,
      k: kVal,
      d: dVal,
      kdDiff: kVal - dVal,
      kdAvg: (kVal + dVal) * 0.5,
      goldCross,
      deadCross,
      crossCount,
      isSideways,
      isRedK,
      isGreenK,
      trendState,
      distATR,
      buySignal,
      sellSignal,
      stateTag,
    };
    prevK = kVal;
    prevD = dVal;
  }
}

function calcSMA(arr, idx, period, key) {
  if (idx < period - 1) return null;
  let sum = 0;
  for (let j = 0; j < period; j++) sum += arr[idx - j][key];
  return sum / period;
}

function calcRSI(arr, period, targetKey) {
  let avgGain = 0;
  let avgLoss = 0;
  arr[0][targetKey] = 50;
  for (let i = 1; i < arr.length; i++) {
    const diff = arr[i].close - arr[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
      if (i === period) {
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        arr[i][targetKey] = 100 - 100 / (1 + rs);
      } else {
        arr[i][targetKey] = 50;
      }
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      arr[i][targetKey] = 100 - 100 / (1 + rs);
    }
  }
}
