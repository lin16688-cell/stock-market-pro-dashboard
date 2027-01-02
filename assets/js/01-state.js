/* Module: 01-state.js — Core defaults, normalizers, Taiwan limit-up/down tick engine, and global state */

/**
 * ============================================================================
 * 台股專業金融看盤儀表板 (Taiwan Stock Market Pro Dashboard)
 * 核心數據引擎、自訂技術指標重算模組與原生 HTML5 Canvas 高幀率繪圖引擎
 * ============================================================================
 */

// 1. 股票中繼與即時連線設定 (嚴禁模擬假資料；歷史來自 TWSE/MOPS JSON，盤中來自本機 XQ Bridge / TWSE MIS)
const DEFAULT_BRIDGE_URL = (() => {
  try {
    const qUrl = new URLSearchParams(window.location.search).get('bridge');
    if (qUrl) {
      localStorage.setItem('xq_bridge_url', qUrl);
      return qUrl.replace(/\/+$/, '');
    }
  } catch (_e) {}
  if (
    (window.location.protocol === 'http:' && window.location.port === '8765') ||
    (window.location.protocol === 'https:' && !window.location.hostname.endsWith('github.io'))
  ) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:8765';
})();
let bridgeEventSource = null;

// 預設技術指標參數常數 (供一鍵重置使用)
const DEFAULT_SUB_SLOT = () => ({
  enabled: true,
  type: 'vol',
  tfLevel: 'auto',
  // 全副圖統一字形設定（字體／大小／顏色；subFontColor 留空代表自動跟隨各線色）
  subFontFamily: 'mono',
  subFontSize: 10,
  subFontColor: '',
  volUpColor: '#ef4444', volDownColor: '#10b981',
  vma1Enabled: true, vma1Period: 5, vma1Color: '#f59e0b', vma1Width: 1.2, vma1Style: 'solid',
  vma2Enabled: true, vma2Period: 10, vma2Color: '#38bdf8', vma2Width: 1.2, vma2Style: 'solid',
  macdFast: 12, macdSlow: 26, macdSignal: 9,
  macdPosColor: '#ef4444', macdNegColor: '#10b981',
  difColor: '#38bdf8', difWidth: 1.3, difStyle: 'solid',
  deaColor: '#f59e0b', deaWidth: 1.3, deaStyle: 'solid',
  rsi1Enabled: true, rsi1Period: 6, rsi1Color: '#e879f9', rsi1Width: 1.3, rsi1Style: 'solid',
  rsi2Enabled: true, rsi2Period: 12, rsi2Color: '#38bdf8', rsi2Width: 1.2, rsi2Style: 'solid',
  rsiObosColor: '#64748b', rsiObosWidth: 1.0, rsiObosStyle: 'dashed',
  towerLen: 3,
  towerMode: 1,
  towerShowMA: true, towerMALen: 5, towerMAColor: '#f59e0b', towerMAWidth: 1.2, towerMAStyle: 'solid',
  towerShowTrendMA: true, towerTrendMALen: 20, towerTrendMAColor: '#e879f9', towerTrendMAWidth: 1.2, towerTrendMAStyle: 'solid',
  towerUpColor: '#ef4444', towerDownColor: '#10b981',
  towerShowSignal: true,
  towerShowPullback: true,
  towerShowRebound: true,
  towerShowOtherStates: true,
  towerShowBestMarks: true,
  towerFloorLen: 30,
  bbpLen1: 5,
  bbpLen2: 20,
  bbpRsiLen: 5,
  bbpRsiLen2: 20,
  bbpRsiNeutral: 50,
  bbpLookback: 20,
  bbpShowPower: true,
  bbpShowMarks: true,
  bbpShowRsi2: false,
  bbpRsi1Color: '#facc15', bbpRsi1Width: 1.5, bbpRsi1Style: 'solid',
  bbpAsRsiColor: '#22d3ee', bbpAsRsiWidth: 1.5, bbpAsRsiStyle: 'dashed',
  bbpMidColor: '#64748b', bbpMidWidth: 1.0, bbpMidStyle: 'solid',
  bbpRsi2Color: '#f59e0b', bbpRsi2Width: 1.1, bbpRsi2Style: 'solid',
  bbpSyncColor: '#06b6d4',
  bbpCommonBuyColor: '#c026d3',
  bbpTrendColor: '#991b1b',
  bbpEntryColor: '#ef4444',
  bbpExitColor: '#22c55e',
  bbpBullPosColor: '#dc2626',
  bbpBearPosColor: '#16a34a',
  bbpBearNegColor: '#365314',
  bbpBullNegColor: '#865a7e',
  bbpCond1Color: '#ef4444',
  bbpCond2Color: '#22c55e',
  rsFastLen: 6,
  rsSlowLen: 38,
  rsMacdLen: 64,
  rsRsiShortLen: 5,
  rsRsiLongLen: 60,
  rsRsiLongMaLen: 10,
  rsShortPeakLen: 5,
  rsShowDif: true,
  rsShowMacd: true,
  rsShowOsc: true,
  rsShowRsiShort: true,
  rsShowRsiLong: true,
  rsShowRsiLongMa: true,
  rsShowRsiMid: true,
  rsShowSignals: true,
  rsShowRebound: true,
  rsShowLaunch: true,
  rsShowRally: true,
  rsShowPullbackRally: true,
  rsShowStrongBull: true,
  rsDifColor: '#38bdf8',
  rsDifWidth: 1.45,
  rsDifStyle: 'solid',
  rsMacdColor: '#e879f9',
  rsMacdWidth: 1.35,
  rsMacdStyle: 'solid',
  rsOscPosUpColor: '#ef4444',
  rsOscPosDnColor: '#fca5a5',
  rsOscNegUpColor: '#86efac',
  rsOscNegDnColor: '#10b981',
  rsRsiShortColor: '#facc15',
  rsRsiShortWidth: 1.45,
  rsRsiShortStyle: 'solid',
  rsRsiLongColor: '#fb923c',
  rsRsiLongWidth: 1.35,
  rsRsiLongStyle: 'solid',
  rsRsiLongMaColor: '#a78bfa',
  rsRsiLongMaWidth: 1.35,
  rsRsiLongMaStyle: 'solid',
  rsRsiMidColor: '#64748b',
  rsRsiMidWidth: 1.0,
  rsRsiMidStyle: 'dashed',
  rsReboundColor: '#ffffff',
  rsReboundSize: 7,
  rsLaunchColor: '#3b82f6',
  rsLaunchSize: 7,
  rsRallyColor: '#facc15',
  rsRallySize: 7,
  rsPullbackRallyColor: '#f472b6',
  rsPullbackRallySize: 7,
  rsStrongBullColor: '#ef4444',
  rsStrongBullSize: 7,
  rsCondEnabled: {},
  rsCondColors: {},
  // 充能爆發指標 (EXCEED CHARGE: TTM Squeeze Pro 三級擠壓 + 四色動能柱 + 動能均線 + 四組買賣點)
  ecLength: 20,
  ecMaLength: 20,
  ecKcMultLow: 2.0,
  ecKcMultMid: 1.5,
  ecKcMultHigh: 1.0,
  ecMinSqzLevel: 1,
  ecMinSqzBars: 1,
  ecReleaseWindow: 8,
  ecHighWinExitBars: 2,
  ecFontSize: 10,
  ecShowMom: true,
  ecShowMomMA: true,
  ecShowSqueeze: true,
  ecShowSignals: true,
  ecShowHwBuy: true,
  ecShowHwSell: true,
  ecShowHrEntry: true,
  ecShowHrExit: true,
  ecStrongBullColor: '#ef4444',
  ecWeakBullColor: '#fca5a5',
  ecStrongBearColor: '#10b981',
  ecWeakBearColor: '#86efac',
  ecMomMaColor: '#ffffff',
  ecMomMaWidth: 1.4,
  ecMomMaStyle: 'dashed',
  ecZeroColor: '#64748b',
  ecZeroWidth: 1.0,
  ecZeroStyle: 'dashed',
  ecSqzLowColor: '#22c55e',
  ecSqzLowSize: 5,
  ecSqzLowShape: 'dot',
  ecSqzMidColor: '#facc15',
  ecSqzMidSize: 6,
  ecSqzMidShape: 'dot',
  ecSqzHighColor: '#ef4444',
  ecSqzHighSize: 7,
  ecSqzHighShape: 'dot',
  ecSqzRelColor: '#38bdf8',
  ecSqzRelSize: 8,
  ecSqzRelShape: 'diamond',
  ecHwBuyColor: '#facc15',
  ecHwBuySize: 8,
  ecHwBuyShape: 'triangle_up',
  ecHwSellColor: '#38bdf8',
  ecHwSellSize: 8,
  ecHwSellShape: 'triangle_dn',
  ecHrEntryColor: '#f472b6',
  ecHrEntrySize: 7,
  ecHrEntryShape: 'diamond',
  ecHrExitColor: '#a3e635',
  ecHrExitSize: 7,
  ecHrExitShape: 'circle',
  // KD/超級趨勢過濾 (EMA200 + Supertrend + KD(5,3,3) + 橫盤濾網 + 訊號K實體占比 + ST乖離 + 6狀態分類)
  kdStEmaLen: 200,
  kdStAtrLen: 10,
  kdStAtrMult: 3.0,
  kdStKdLen: 5,
  kdStKLen: 3,
  kdStDLen: 3,
  kdStBodyRatio: 0.30,
  kdStMaxDistATR: 2.5,
  kdStFlatCheckBars: 10,
  kdStFlatCrossMax: 2,
  kdStStrictOBOS: 0,
  kdStFontFamily: 'mono',
  kdStFontSize: 10,
  kdStShowKD: true,
  kdStShowKdDiff: true,
  kdStShowKdAvg: true,
  kdStShowOBOS: true,
  kdStShowSignals: true,
  kdStShowTrendStrip: true,
  kdStShowStateDots: true,
  kdStShowMainOverlay: true,
  kdStKColor: '#facc15',
  kdStKWidth: 1.5,
  kdStKStyle: 'solid',
  kdStDColor: '#38bdf8',
  kdStDWidth: 1.4,
  kdStDStyle: 'solid',
  kdStKdDiffPosColor: '#ef4444',
  kdStKdDiffNegColor: '#10b981',
  kdStKdAvgColor: '#e879f9',
  kdStKdAvgWidth: 1.3,
  kdStKdAvgStyle: 'dashed',
  kdStObosColor: '#64748b',
  kdStObosWidth: 1.0,
  kdStObosStyle: 'dashed',
  kdStEmaColor: '#f59e0b',
  kdStEmaWidth: 1.5,
  kdStEmaStyle: 'solid',
  kdStStUpColor: '#22c55e',
  kdStStDnColor: '#ef4444',
  kdStStWidth: 1.5,
  kdStStStyle: 'dashed',
  kdStBuyColor: '#ef4444',
  kdStBuySize: 8,
  kdStBuyShape: 'triangle_up',
  kdStSellColor: '#10b981',
  kdStSellSize: 8,
  kdStSellShape: 'triangle_dn',
  kdStTrendBullColor: '#ef4444',
  kdStTrendFlatColor: '#64748b',
  kdStTrendBearColor: '#10b981',
  kdStState1Color: '#ef4444',
  kdStState2Color: '#fb923c',
  kdStState3Color: '#facc15',
  kdStState4Color: '#94a3b8',
  kdStState5Color: '#38bdf8',
  kdStState6Color: '#10b981',
});

// 主圖自動標示標籤樣式（區間最高／最低、對標壓力、波段K高低、3K買點、除權息）
const DEFAULT_CHART_TAG_STYLE = () => ({
  fontFamily: 'mono',       // 'mono' | 'sans' | 'serif'
  fontSize: 10,             // 8 ~ 20 px
  visHighColor: '#ef4444',  // 區間最高價顏色
  visLowColor: '#10b981',   // 區間最低價顏色
  resistColor: '',          // 空值＝沿用旗艦指標「對標壓力」線色
  kHighColor: '',           // 空值＝沿用旗艦指標「波段K高」線色
  kLowColor: '',            // 空值＝沿用旗艦指標「波段K低」線色
  corpColor: '',            // 空值＝沿用除權息預設分色
  bgColor: '#0b0e14',       // 標籤框底色
  bgOpacity: 0.94,          // 0.3 ~ 1.0
});

function normalizeChartTagStyle(raw) {
  const def = DEFAULT_CHART_TAG_STYLE();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const optHex = (v, fb = '') => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  const fsNum = Number(s.fontSize);
  const opNum = Number(s.bgOpacity);
  return {
    fontFamily: ['mono', 'sans', 'serif'].includes(s.fontFamily) ? s.fontFamily : def.fontFamily,
    fontSize: Number.isFinite(fsNum) ? Math.max(8, Math.min(20, Math.round(fsNum))) : def.fontSize,
    visHighColor: optHex(s.visHighColor, def.visHighColor),
    visLowColor: optHex(s.visLowColor, def.visLowColor),
    resistColor: optHex(s.resistColor, ''),
    kHighColor: optHex(s.kHighColor, ''),
    kLowColor: optHex(s.kLowColor, ''),
    corpColor: optHex(s.corpColor, ''),
    bgColor: optHex(s.bgColor, def.bgColor),
    bgOpacity: Number.isFinite(opNum) ? Math.max(0.3, Math.min(1, opNum)) : def.bgOpacity,
  };
}

// 十字游標樣式預設值（顏色／鎖定顏色／線條樣式／粗細）
const DEFAULT_CROSSHAIR_STYLE = () => ({
  color: '#d1d4dc',
  lockedColor: '#38bdf8',
  lineStyle: 'dashed', // 'solid' | 'dashed' | 'dotted' | 'dashdot'
  lineWidth: 1.0,
});

function normalizeCrosshairStyle(raw) {
  const def = DEFAULT_CROSSHAIR_STYLE();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const color = /^#[0-9a-f]{6}$/i.test(String(s.color || '').trim()) ? String(s.color).trim() : def.color;
  const lockedColor = /^#[0-9a-f]{6}$/i.test(String(s.lockedColor || '').trim()) ? String(s.lockedColor).trim() : def.lockedColor;
  const lineStyle = ['solid', 'dashed', 'dotted', 'dashdot'].includes(s.lineStyle) ? s.lineStyle : def.lineStyle;
  const wNum = Number(s.lineWidth);
  const lineWidth = Number.isFinite(wNum) ? Math.max(0.5, Math.min(5, Math.round(wNum * 2) / 2)) : def.lineWidth;
  return { color, lockedColor, lineStyle, lineWidth };
}

// 主圖最佳買賣點圓形霓虹亮燈提示設定（結合投資建議＋交易綜合評分，於主圖空白處顯示可自由移動之正圓形霓虹燈）
const DEFAULT_CHART_TRADE_LAMP_CFG = () => ({
  enabled: true,
  showBuy: true,
  includeWatchInBuy: true,
  showSell: true,
  showScore: true,
  hideWhenIdle: false,
  showBarMarkers: false,
  intradayBuyBlinkEnabled: true, // 分K模式（含個股／加權／櫃買／台指期等）中，投資建議觸發「反彈／買進」配合最佳買點亮燈「買」時一閃一滅提醒
  intradayBuyBlinkFreq: 1.2,     // 閃／滅頻率（次/秒，0.3 ~ 5.0 Hz；數值越大閃爍越快）
  showScreenerDot: true,         // 智慧選股清單中，符合最佳買點亮燈條件之個股於股號前方顯示發光小圓點
  screenerDotSize: 8,            // 智慧選股買點小圓點直徑 (5 ~ 14 px)
  screenerDotColor: '',          // 空值＝跟隨買點圓燈色 (buyBgColor)，亦可自訂獨立色
  screenerDotBlinkEnabled: true, // 智慧選股買點小圓點一閃一滅提醒開關
  screenerDotBlinkFreq: 1.2,     // 智慧選股買點小圓點閃／滅頻率（次/秒，0.3 ~ 5.0 Hz）
  screenerDotSourcePane: 'primary', // 智慧選股買點小圓點跟隨視窗（單一視窗永遠以 primary 主視窗為主；多視窗可切換 primary / pane_2 / pane_3）
  minBuyScore: 60,
  maxSellScore: 50,
  size: 72,
  fontFamily: 'sans', // 'sans' | 'mono' | 'serif'
  fontSize: 28,
  radius: 11,
  borderWidth: 5,
  glowIntensity: 95,
  bgOpacity: 0.88,
  buyText: '買',
  buyTextColor: '#ffffff',
  buyBgColor: '#dc2626',
  buyBorderColor: '#ffffff',
  sellText: '賣',
  sellTextColor: '#ffffff',
  sellBgColor: '#16a34a',
  sellBorderColor: '#ffffff',
  idleText: '觀',
  pos: null, // { rx, ry } 相對於 #chartContainer 的百分比座標
});

function normalizeChartTradeLampCfg(raw) {
  const def = DEFAULT_CHART_TRADE_LAMP_CFG();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const hex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  const clamp = (v, lo, hi, fb, dec = 0) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    const c = Math.max(lo, Math.min(hi, n));
    return dec > 0 ? Number(c.toFixed(dec)) : Math.round(c);
  };
  let pos = null;
  if (s.pos && typeof s.pos === 'object' && Number.isFinite(Number(s.pos.rx)) && Number.isFinite(Number(s.pos.ry))) {
    pos = {
      rx: Math.max(0, Math.min(1, Number(s.pos.rx))),
      ry: Math.max(0, Math.min(1, Number(s.pos.ry))),
    };
  }
  return {
    enabled: s.enabled !== undefined ? Boolean(s.enabled) : def.enabled,
    showBuy: s.showBuy !== undefined ? Boolean(s.showBuy) : def.showBuy,
    includeWatchInBuy: s.includeWatchInBuy !== undefined ? Boolean(s.includeWatchInBuy) : def.includeWatchInBuy,
    showSell: s.showSell !== undefined ? Boolean(s.showSell) : def.showSell,
    showScore: s.showScore !== undefined ? Boolean(s.showScore) : def.showScore,
    hideWhenIdle: s.hideWhenIdle !== undefined ? Boolean(s.hideWhenIdle) : def.hideWhenIdle,
    showBarMarkers: s.showBarMarkers !== undefined ? Boolean(s.showBarMarkers) : def.showBarMarkers,
    intradayBuyBlinkEnabled: s.intradayBuyBlinkEnabled !== undefined ? Boolean(s.intradayBuyBlinkEnabled) : def.intradayBuyBlinkEnabled,
    intradayBuyBlinkFreq: clamp(s.intradayBuyBlinkFreq, 0.3, 5.0, def.intradayBuyBlinkFreq, 1),
    showScreenerDot: s.showScreenerDot !== undefined ? Boolean(s.showScreenerDot) : def.showScreenerDot,
    screenerDotSize: clamp(s.screenerDotSize, 5, 14, def.screenerDotSize),
    screenerDotColor: /^#[0-9a-f]{6}$/i.test(String(s.screenerDotColor || '').trim()) ? String(s.screenerDotColor).trim() : '',
    screenerDotBlinkEnabled: s.screenerDotBlinkEnabled !== undefined ? Boolean(s.screenerDotBlinkEnabled) : def.screenerDotBlinkEnabled,
    screenerDotBlinkFreq: clamp(s.screenerDotBlinkFreq, 0.3, 5.0, def.screenerDotBlinkFreq, 1),
    screenerDotSourcePane: String(s.screenerDotSourcePane || def.screenerDotSourcePane).trim() || 'primary',
    minBuyScore: clamp(s.minBuyScore, 0, 100, def.minBuyScore),
    maxSellScore: clamp(s.maxSellScore, 0, 100, def.maxSellScore),
    size: clamp(s.size, 36, 150, def.size),
    fontFamily: ['sans', 'mono', 'serif'].includes(s.fontFamily) ? s.fontFamily : def.fontFamily,
    fontSize: clamp(s.fontSize, 10, 52, def.fontSize),
    radius: clamp(s.radius, 8, 26, def.radius),
    borderWidth: clamp(s.borderWidth, 1, 12, def.borderWidth, 1),
    glowIntensity: clamp(s.glowIntensity, 0, 100, def.glowIntensity),
    bgOpacity: clamp(s.bgOpacity, 0.2, 1, def.bgOpacity, 2),
    buyText: String(s.buyText || def.buyText).trim().slice(0, 2) || def.buyText,
    buyTextColor: hex(s.buyTextColor, def.buyTextColor),
    buyBgColor: hex(s.buyBgColor, def.buyBgColor),
    buyBorderColor: hex(s.buyBorderColor, def.buyBorderColor),
    sellText: String(s.sellText || def.sellText).trim().slice(0, 2) || def.sellText,
    sellTextColor: hex(s.sellTextColor, def.sellTextColor),
    sellBgColor: hex(s.sellBgColor, def.sellBgColor),
    sellBorderColor: hex(s.sellBorderColor, def.sellBorderColor),
    idleText: String(s.idleText || def.idleText).trim().slice(0, 2) || def.idleText,
    pos,
  };
}

// 主圖指標「僅顯示層」獨立開關（不影響旗艦指標、自動最佳均線、均線等底層運算、綜合評分與買賣建議）
const DEFAULT_MAIN_CHART_VIS = () => ({
  ma: true,           // K線均線 (MA1~MA4)
  bestMa: true,       // 自動最佳均線（線條）
  bestMaMarks: true,  // 自動最佳均線（下方↑箭頭／進出場標記）
  bestMaHud: true,    // 自動最佳均線（統計摘要卡）
  usMa: true,         // US 濾波均線 (短/中/長)
  riverFill: true,    // 雙河流色帶（填色）
  riverLines: true,   // 雙河流上下軌道線
  riverSignals: true, // 雙河流買賣共振箭頭
  riverReso: true,    // 多頻共振背景柱
  trendBlock: true,   // 7大行情趨勢區塊
  superTrend: true,   // SuperTrend 趨勢線與訊號點
  atrTrail: true,     // ATR 動態軌道
  kdjLevels: true,    // KDJ 對標壓力／波段K高低線與標籤
  kdjMarks: true,     // KDJ 突破點／雙重突破箭頭
  wmaReso: true,      // WMA 色塊共振標記
  stepLines: true,    // 昨收強度步進線（分線）
  mtf3K: true,        // 3K 多週期進場線／訊號／狀態卡
  visibleHigh: true,  // 螢幕顯示區間最高價標示（可自由拖曳與開關）
  visibleLow: true,   // 螢幕顯示區間最低價標示（可自由拖曳與開關）
  tradeLamp: true,    // 最佳買賣點亮燈提示（投資建議＋評分 買/賣圓形霓虹燈）
  kdStMain: true,     // KD/超級趨勢過濾 主圖疊加（EMA200／Supertrend／建議買賣標記）
  szBands: true,      // 大刻度邊界：上下邊界帶、中軸線與右緣價位標籤
  szStrikeBox: true,  // 大刻度邊界：多／空方打擊出手區方框與 SL 防守線
  szSignals: true,    // 大刻度邊界：B1/B2 破底翻與 S1/S2 假突破標記
  szHud: true,        // 大刻度邊界：左下狀態摘要小卡
});

function normalizeMainChartVis(raw) {
  const def = DEFAULT_MAIN_CHART_VIS();
  if (!raw || typeof raw !== 'object') return def;
  const out = {};
  Object.keys(def).forEach((k) => {
    out[k] = raw[k] === undefined ? def[k] : Boolean(raw[k]);
  });
  return out;
}

// 主圖旗艦整合系統預設參數 (完全對齊 XQ 腳本 Plot1~Plot88 預設值)
const DEFAULT_FLAGSHIP_CFG = () => ({
  enableSystem: true,
  // 模組一：SuperTrend
  enableST: true, stPeriods: 8, stMultiplier: 2.0, stChangeATR: true, stShowSignals: true,
  colSTUp: '#22c55e', colSTDn: '#ef4444', colSTSigUp: '#22c55e', colSTSigDn: '#ef4444',
  stLineWidth: 1.7, stLineStyle: 'solid',
  // 模組二：KDJ 波段轉折 & 雙重突破 (Plot5 / Plot6 / Plot44 / Plot45 / Plot53)
  enableKDJSwing: true, kdjLength: 21, kdjRSVt: 5, kdjKt: 2, kdjJType: 0, confirmBars: 2,
  showTargetLine: true, showTargetBreak: true, showSwingHL: true, showSwingHigh: true, showSwingLow: true, showDoubleBreak: true,
  colTarget: '#f59e0b', colTargetBreak: '#38bdf8', colSwingHigh: '#f87171', colSwingLow: '#34d399', colDoubleBreak: '#fde047',
  // 模組三：昨收強度步進雙重預顯線 (僅分線自動顯示)
  enableStepLines: true, showHistoryStep: false,
  d2: 1.02, d3: 1.03, d5: 1.05, d7: 1.07, dm2: 0.98, dm3: 0.97, dm5: 0.95, dm7: 0.93,
  colStepPreClose: '#94a3b8', colStepUp: '#f87171', colStepDn: '#34d399',
  // 模組四：US 濾波均線 (Ehlers Ultimate Smoother)
  enableUSMA: true, usShortLen: 5, usMedLen: 20, usLongLen: 60,
  colUSShort: '#38bdf8', colUSMed: '#facc15', colUSLong: '#c084fc',
  // 模組五：WMA 色塊 & EMA 動態共振
  enableWMAReso: true, wmaP1: 3, wmaP2: 50, wmaP3: 26, wmaP4: 9, emaP1: 10, emaP2: 20, lookback: 60,
  colCondBull: '#fb7185', colCondBear: '#4ade80', colDistBull: '#f43f5e', colDistBear: '#10b981',
  // 系統二：雙均線 SMA/EMA 河流圖 ＋ 多頻共振
  enableRiverModule: true, showRiverLines: true, showRiverFill: true, showRiverSignals: true,
  len1: 10, len2: 46, displayDays: 0, showPlotK: true, riverFillAlpha: 0.24,
  shortDiffTol: 0.5, longDiffTol: 0.5,
  riverMode: 1, sigMode: 1, filterMode: 1, plotPosMode: 1, offsetPercent: 1.5,
  riverResoMode: 1, resoBarHeightMode: 1,
  colRiverSUpper: '#38bdf8', colRiverSLower: '#0284c7',
  colRiverLUpper: '#f59e0b', colRiverLLower: '#b45309',
  colFillShortBull: '#ef4444', colFillShortBear: '#10b981',
  colFillLongBull: '#f59e0b', colFillLongBear: '#06b6d4',
  colRiverBuy: '#ef4444', colRiverSell: '#22c55e',
  colResoDay: '#f43f5e', colResoWeek: '#f59e0b', colResoMonth: '#a855f7',
  colResoDW: '#ec4899', colResoDWM: '#eab308', colResoNone: '#64748b',
  // 系統二延伸：雙河流 7 大行情趨勢區塊
  enableTrendBlock: false, trendBlockMode: 1, trendOffsetPct: 2.2, entanglePct: 1.5,
  colTrend1: '#ef4444', colTrend2: '#f97316', colTrend3: '#facc15',
  colTrend4: '#10b981', colTrend5: '#06b6d4', colTrend6: '#3b82f6', colTrend7: '#94a3b8',
  // 系統三：ATR 動態軌道追蹤
  enableATR_TS: true, atrtsLength: 10, atrtsMultiplier: 2.0,
  colATRUp: '#f472b6', colATRDn: '#2dd4bf',
  atrLineWidth: 1.5, atrLineStyle: 'dashed',
  // 模組六：3K 多週期進場流程 (1D定方向 · 1H找機會 · 5M第一根紅K回測買進 · T1/T2目標)
  enableMtf3K: true,
  mtfShowBuyLine: true,
  mtfShowT1: true,
  mtfShowT2: true,
  mtfShowSignals: true,
  mtfShowHud: true,
  mtfStrict1D: true,
  mtfRequireOutside1D: true,
  mtfRequireOutside1H: true,
  mtf1DValidDays: 1,
  mtf1HValidHours: 8,
  mtf5MImpulseAtr: 1.3,
  mtfRetestTolPct: 0.2,
  mtfBaseCandleMode: 0, // 0: 第一根紅K陽線(收>開), 1: 黑K陰線(美盤紅K·收<開)
  colMtfBuy: '#22d3ee',
  colMtfT1: '#facc15',
  colMtfT2: '#fb923c',
  colMtfSignal: '#f43f5e',
  // 模組七：最佳自動均線 V44 (全自動單點最佳／高原代表平滑均線 + 下方「↑」提示；預設僅圖表均線開啟，其餘皆默認關閉)
  enableBestAutoMA: true,
  bestMaShowLine: true,         // 預設開啟：圖表均線
  bestMaShowUpArrow: false,     // 預設關閉：股價大於最佳均線時於主圖下方標註「↑」
  bestMaShowLongIn: false,      // 預設關閉：多單進場標記
  bestMaShowLongOut: false,     // 預設關閉：多單出場標記
  bestMaShowShortIn: false,     // 預設關閉：空單進場標記
  bestMaShowShortOut: false,    // 預設關閉：空單回補標記
  bestMaShowHud: false,         // 預設關閉：最佳均線統計摘要卡
  bestMaChartMode: 2,           // 1: 單點最佳, 2: 高原代表
  bestMaTradeMode: 1,           // 1: 只做多, -1: 只做空, 2: 多空雙做
  bestMaIncludeOpen: 0,         // 0: 不納入, 1: 納入
  bestMaStatMode: 750,          // 250: 近一年, 500: 近二年, 750: 近三年, -1: 指定起訖日期
  bestMaStartDate: 20200101,
  bestMaEndDate: 20251231,
  bestMaOptMode: 1,             // 1: 最高勝率優先（對齊 XQ 實測數值）, 2: 最高報酬優先
  bestMaFloor: 5,
  bestMaCeiling: 240,
  bestMaStep: 5,
  bestMaMinGroups: 5,
  bestMaMinTrades: 10,
  bestMaKeepPct: 80,
  bestMaWinGap: 5,
  // 線條與「↑」提示樣式可自訂
  colBestMa: '#fbbf24',
  bestMaLineWidth: 2,
  bestMaLineStyle: 'solid',     // solid / dashed / dotted / dashdot
  colBestMaArrow: '#ef4444',
  bestMaArrowSize: 12,
  bestMaArrowWeight: 2,
  colBestMaLongIn: '#ef4444',
  colBestMaLongOut: '#f97316',
  colBestMaShortIn: '#10b981',
  colBestMaShortOut: '#38bdf8',
  // 模組八：大刻度邊界 × 破底翻打擊區（買在跌不下去的地方／賣在漲不上去的地方，獨立開關不干擾現有指標）
  enableStrikeZone: false,      // 預設關閉，開啟後於主圖獨立顯示
  szLookback: 60,               // 大刻度邊界回看 K 棒數（20 ~ 500，可自訂）
  szHtfMode: 'current',         // 'current' 本週期 | 'auto_htf' 自動跨大一級 | '1D' 強制日K | '1W' 強制週K | '1M' 強制月K
  szDirection: 'both',          // 'both' 多空雙向 | 'long' 僅做多 | 'short' 僅做空
  szWickRatio: 0.45,            // 尖腳影線佔振幅比例門檻 (0.20 ~ 0.80)
  szReclaimBars: 3,             // 破底翻／假突破收回最大 K 棒數 (1 ~ 6)
  szRequireVol: false,          // 是否強制放量確認
  szVolMult: 1.2,               // 放量確認倍數（相對 VMA20）
  szMinRR: 2.0,                 // 最小風險報酬比 R:R 門檻 (0.5 ~ 10.0)
  szBandAtrMult: 0.35,          // 上下邊界帶寬（ATR 倍數）
  szShowBands: true,            // 顯示大刻度上／下邊界帶與中軸線
  szShowStrikeBox: true,        // 顯示打擊出手區方框、SL 停損線與 TP1/TP2 目標
  szShowSignals: true,          // 顯示 B1/B2 與 S1/S2 標準出手點標記
  szShowHud: true,              // 顯示大刻度邊界與打擊區摘要狀態卡
  colSzUpper: '#ef4444',        // 上邊界壓力帶（漲不上去區）
  colSzLower: '#14b8a6',        // 下邊界支撐帶（跌不下去區）
  colSzMid: '#94a3b8',          // 大刻度中軸線
  colSzLongZone: '#f59e0b',     // 多方打擊出手區與買點色
  colSzShortZone: '#a855f7',    // 空方打擊出手區與賣點色
  szFontFamily: 'mono',         // 'mono' | 'sans' | 'serif'（大刻度邊界標示與查價字型）
  szFontSize: 10,               // 8 ~ 20 px（大刻度邊界標示與查價字體大小）
  szFontColor: '',              // 空值＝自動跟隨各線／打擊區配色；指定色碼＝統一文字色
  // 價格標註框自訂拖曳位置 ({ resist, kHigh, kLow, mtfBuy, mtfT1, mtfT2 } -> { rx, ry })
  levelTagPos: {},
  // 「自動 最佳均線」浮動標籤全頁自訂位置 ({ rx, ry } 為視窗比例 0~1；null 表示停靠於圖例列預設位置)
  bestMaBadgePos: null,
});

function normalizeFlagshipCfg(raw) {
  const hasRaw = Boolean(raw && typeof raw === 'object');
  const cfg = { ...DEFAULT_FLAGSHIP_CFG(), ...(hasRaw ? raw : {}) };
  if (!cfg._riverFullLengthV1 && Number(cfg.displayDays) === 250) {
    cfg.displayDays = 0;
  }
  cfg._riverFullLengthV1 = true;
  if (hasRaw) {
    if (raw.showSwingHigh === undefined && raw.showSwingHL !== undefined) cfg.showSwingHigh = Boolean(raw.showSwingHL);
    if (raw.showSwingLow === undefined && raw.showSwingHL !== undefined) cfg.showSwingLow = Boolean(raw.showSwingHL);
  }
  if (!cfg._kdjXqParityV1) {
    cfg.enableKDJSwing = true;
    cfg.showTargetLine = true;
    cfg.showTargetBreak = true;
    cfg.showSwingHigh = true;
    cfg.showSwingLow = true;
    cfg.showSwingHL = true;
    cfg.showDoubleBreak = true;
  }
  cfg._kdjXqParityV1 = true;
  if (!cfg._mtf3kStrictV2) {
    cfg.mtfStrict1D = true;
    cfg.mtfRequireOutside1D = true;
    cfg.mtfRequireOutside1H = true;
    cfg.mtf1DValidDays = 1;
    cfg.mtfBaseCandleMode = 0;
  }
  cfg._mtf3kStrictV2 = true;
  if (!cfg._bestMaXqAlignV1) {
    cfg.bestMaOptMode = 1;
  }
  cfg._bestMaXqAlignV1 = true;
  cfg.levelTagPos = (hasRaw && raw.levelTagPos && typeof raw.levelTagPos === 'object' && !Array.isArray(raw.levelTagPos))
    ? { ...raw.levelTagPos }
    : {};
  cfg.bestMaBadgePos = (hasRaw && raw.bestMaBadgePos && typeof raw.bestMaBadgePos === 'object'
    && Number.isFinite(Number(raw.bestMaBadgePos.rx)) && Number.isFinite(Number(raw.bestMaBadgePos.ry)))
    ? { rx: Math.max(0, Math.min(1, Number(raw.bestMaBadgePos.rx))), ry: Math.max(0, Math.min(1, Number(raw.bestMaBadgePos.ry))) }
    : null;
  return cfg;
}

const DEFAULT_LIMIT_LAMP_CFG = () => ({
  enabled: true,
  upColor: '#ff1744',
  downColor: '#00c853',
});

function normalizeLimitLampCfg(raw) {
  const def = DEFAULT_LIMIT_LAMP_CFG();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const validHex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  return {
    enabled: s.enabled !== false,
    upColor: validHex(s.upColor, def.upColor),
    downColor: validHex(s.downColor, def.downColor),
  };
}

const DEFAULT_TRADE_SCORE_CFG = () => ({
  flagshipWeight: 60,
  subchartWeight: 40,
  tStrongBuy: 80,
  tBuy: 60,
  tNeutral: 50,
  tWeak: 30,
  lblStrongBuy: '強力買進',
  lblBuy: '建議買進',
  lblNeutral: '多空觀察',
  lblBear: '空方市場',
  lblWeak: '極度弱勢',
  colStrongBuy: '#ef4444',
  colBuy: '#fb7185',
  colNeutral: '#facc15',
  colBear: '#34d399',
  colWeak: '#10b981',
  titleFontSize: 11,
  titleColor: '#fbbf24',
  scoreFontSize: 20,
  labelFontSize: 12,
  detailFontSize: 10,
});

function normalizeTradeScoreCfg(raw) {
  const def = DEFAULT_TRADE_SCORE_CFG();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const validHex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  const clamp = (v, mn, mx, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(mn, Math.min(mx, n)) : fb;
  };
  const fw = Math.round(clamp(s.flagshipWeight, 0, 100, def.flagshipWeight));
  const sw = 100 - fw;
  const tStrongBuy = Math.round(clamp(s.tStrongBuy, 1, 100, def.tStrongBuy));
  const tBuy = Math.round(clamp(s.tBuy, 1, tStrongBuy, def.tBuy));
  const tNeutral = Math.round(clamp(s.tNeutral, 0, tBuy, def.tNeutral));
  const tWeak = Math.round(clamp(s.tWeak, 0, tNeutral, def.tWeak));
  const lbl = (v, fb) => {
    const t = String(v ?? '').trim();
    return t ? t.slice(0, 12) : fb;
  };
  return {
    flagshipWeight: fw,
    subchartWeight: sw,
    tStrongBuy,
    tBuy,
    tNeutral,
    tWeak,
    lblStrongBuy: lbl(s.lblStrongBuy, def.lblStrongBuy),
    lblBuy: lbl(s.lblBuy, def.lblBuy),
    lblNeutral: lbl(s.lblNeutral, def.lblNeutral),
    lblBear: lbl(s.lblBear, def.lblBear),
    lblWeak: lbl(s.lblWeak, def.lblWeak),
    colStrongBuy: validHex(s.colStrongBuy, def.colStrongBuy),
    colBuy: validHex(s.colBuy, def.colBuy),
    colNeutral: validHex(s.colNeutral, def.colNeutral),
    colBear: validHex(s.colBear, def.colBear),
    colWeak: validHex(s.colWeak, def.colWeak),
    titleFontSize: Math.round(clamp(s.titleFontSize, 9, 20, def.titleFontSize)),
    titleColor: validHex(s.titleColor, def.titleColor),
    scoreFontSize: Math.round(clamp(s.scoreFontSize, 12, 34, def.scoreFontSize)),
    labelFontSize: Math.round(clamp(s.labelFontSize, 9, 22, def.labelFontSize)),
    detailFontSize: Math.round(clamp(s.detailFontSize, 8, 16, def.detailFontSize)),
  };
}

function getLampContrastColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 152 ? '#0b0e14' : '#ffffff';
}

function applyLimitLampTheme() {
  const cfg = normalizeLimitLampCfg(state.limitLampCfg);
  state.limitLampCfg = cfg;
  const root = document.documentElement;
  root.style.setProperty('--limit-up-color', cfg.upColor);
  root.style.setProperty('--limit-up-text', getLampContrastColor(cfg.upColor));
  root.style.setProperty('--limit-down-color', cfg.downColor);
  root.style.setProperty('--limit-down-text', getLampContrastColor(cfg.downColor));
}

function getTwTickSize(price, isEtf = false) {
  const p = Number(price);
  if (!(p > 0)) return 0.01;
  if (isEtf) return p < 50 ? 0.01 : 0.05;
  if (p < 10) return 0.01;
  if (p < 50) return 0.05;
  if (p < 100) return 0.1;
  if (p < 500) return 0.5;
  if (p < 1000) return 1;
  return 5;
}

function getTwLimitState(price, prevClose, code = '', market = '', sector = '') {
  if (!state.limitLampCfg?.enabled) return null;
  const p = Number(price);
  const pc = Number(prevClose);
  if (!(p > 0) || !(pc > 0)) return null;
  const cU = String(code || '').toUpperCase();
  const mL = String(market || '').toLowerCase();
  const sec = String(sector || '');
  if (mL === 'idx' || mL === 'fut' || mL === 'global') return null;
  if (['TAIEX', 'TPEX', '^TWII'].includes(cU) || sec.includes('指數')) return null;
  if (cU.includes('*') || cU.startsWith('FITX') || sec.includes('期貨')) return null;
  if (Boolean(GLOBAL_QUOTES_META[code]) || sec.includes('國際') || cU.startsWith('^') || cU.includes('=') || cU.includes('-USD')) return null;

  const isEtf = /^00\d/.test(cU);
  const pct = (p - pc) / pc;
  if (pct >= 0.09) {
    const rawUp = pc * 1.10;
    const tickUp = getTwTickSize(rawUp, isEtf);
    const limitUp = Math.floor(rawUp / tickUp + 1e-7) * tickUp;
    if (Math.abs(p - limitUp) <= Math.max(1e-4, tickUp * 0.25) || (!isEtf && pct >= 0.0985 && p >= limitUp - tickUp * 0.5)) {
      return 'up';
    }
  } else if (pct <= -0.09) {
    const rawDn = pc * 0.90;
    const tickDn = getTwTickSize(rawDn, isEtf);
    const limitDn = Math.ceil(rawDn / tickDn - 1e-7) * tickDn;
    if (Math.abs(p - limitDn) <= Math.max(1e-4, tickDn * 0.25) || (!isEtf && pct <= -0.0985 && p <= limitDn + tickDn * 0.5)) {
      return 'down';
    }
  }
  return null;
}

function updateLimitLampCfg(key, val, isLiveInput = false) {
  state.limitLampCfg = normalizeLimitLampCfg({ ...(state.limitLampCfg || {}), [key]: val });
  localStorage.setItem('limit_lamp_cfg_v1', JSON.stringify(state.limitLampCfg));
  applyLimitLampTheme();
  if (isLiveInput) {
    // Live-sync sibling inputs across both drawers without rebuilding DOM (keeps native color picker open)
    document.querySelectorAll('[data-limit-lamp-key]').forEach(el => {
      const k = el.getAttribute('data-limit-lamp-key');
      if (k !== key) return;
      if (el.type === 'checkbox') el.checked = Boolean(state.limitLampCfg[k]);
      else if (el.value !== state.limitLampCfg[k]) el.value = state.limitLampCfg[k];
    });
  } else {
    renderTimeframeConfigUI();
    if (state.flagshipDrawerOpen) {
      const dEl = document.getElementById('flagshipDrawer');
      const prevScroll = dEl ? dEl.scrollTop : 0;
      renderFlagshipDrawerUI();
      if (dEl) dEl.scrollTop = prevScroll;
    }
  }
  updateHeaderAndSidePanels();
  renderMainFinancialChart();
  if (state.instCardMode === 'xq_groups') renderXqGroupList();
  else if (state.instCardMode === 'special') renderSpecialQuotesBody();
  else if (state.instCardMode === 'screener') renderSmartScreenerList();
}

function resetLimitLampCfg() {
  state.limitLampCfg = DEFAULT_LIMIT_LAMP_CFG();
  localStorage.setItem('limit_lamp_cfg_v1', JSON.stringify(state.limitLampCfg));
  applyLimitLampTheme();
  renderTimeframeConfigUI();
  if (state.flagshipDrawerOpen) renderFlagshipDrawerUI();
  updateHeaderAndSidePanels();
  renderMainFinancialChart();
  if (state.instCardMode === 'xq_groups') renderXqGroupList();
  else if (state.instCardMode === 'special') renderSpecialQuotesBody();
  else if (state.instCardMode === 'screener') renderSmartScreenerList();
  if (typeof showActionToast === 'function') showActionToast('已還原漲跌停亮燈預設顏色');
}

const DEFAULT_TF_CONFIGS = {
  '1M':  { label: '月線',   minutes: 0,  defaultBars: 120 },
  '1W':  { label: '周線',   minutes: 0,  defaultBars: 120 },
  '1D':  { label: '日線',   minutes: 0,  defaultBars: 120 },
  '60m': { label: '60分線', minutes: 60, defaultBars: 240 },
  '30m': { label: '30分線', minutes: 30, defaultBars: 240 },
  '15m': { label: '15分線', minutes: 15, defaultBars: 240 },
  '10m': { label: '10分線', minutes: 10, defaultBars: 240 },
  '5m':  { label: '5分線',  minutes: 5,  defaultBars: 240 },
  '3m':  { label: '3分線',  minutes: 3,  defaultBars: 240 },
  '1m':  { label: '1分線',  minutes: 1,  defaultBars: 270 },
};

function migrateMinuteDefaultBarsOnce(tfCfgObj) {
  if (localStorage.getItem('kline_tf_min_expanded_v1') === '1') return false;
  let changed = false;
  ['1m', '3m', '5m', '10m', '15m', '30m', '60m'].forEach(k => {
    if (tfCfgObj[k] && Number(tfCfgObj[k].defaultBars) === 60) {
      tfCfgObj[k].defaultBars = DEFAULT_TF_CONFIGS[k].defaultBars;
      changed = true;
    }
  });
  try {
    const vb = JSON.parse(localStorage.getItem('last_visible_bars_by_tf_v1') || 'null');
    if (vb && typeof vb === 'object') {
      let vbChanged = false;
      ['1m', '3m', '5m', '10m', '15m', '30m', '60m'].forEach(k => {
        if (Number(vb[k]) === 60) {
          vb[k] = DEFAULT_TF_CONFIGS[k].defaultBars;
          vbChanged = true;
        }
      });
      if (vbChanged) localStorage.setItem('last_visible_bars_by_tf_v1', JSON.stringify(vb));
    }
  } catch (_e) {}
  localStorage.setItem('kline_tf_min_expanded_v1', '1');
  return changed;
}

const DEFAULT_PARAMS = {
  maConfigs: [
    { id: 'ma1', maType: 'MA', period: 5,  enabled: false, color: '#f59e0b', lineWidth: 1.4, lineStyle: 'solid', fontSize: 11, fontColor: '' }, // 琥珀黃
    { id: 'ma2', maType: 'MA', period: 10, enabled: false, color: '#38bdf8', lineWidth: 1.4, lineStyle: 'solid', fontSize: 11, fontColor: '' }, // 天空藍
    { id: 'ma3', maType: 'MA', period: 20, enabled: false, color: '#ec4899', lineWidth: 1.4, lineStyle: 'solid', fontSize: 11, fontColor: '' }, // 桃紅
    { id: 'ma4', maType: 'MA', period: 60, enabled: false, color: '#a855f7', lineWidth: 1.4, lineStyle: 'solid', fontSize: 11, fontColor: '' }, // 紫羅蘭
  ],
  subSlots: [
    { ...DEFAULT_SUB_SLOT(), enabled: false, type: 'vol' },
    { ...DEFAULT_SUB_SLOT(), enabled: true,  type: 'tower' },
    { ...DEFAULT_SUB_SLOT(), enabled: true,  type: 'bbp_rsi' },
  ],
};

// 全局應用程式狀態
const state = {
  currentStockId: localStorage.getItem('last_view_stock_v1') || '2330',
  stockMeta: null,
  isLoadingStock: false,
  loadSeq: 0,
  marketDirectory: [],
  marketByCode: {},
  liveQuote: null,
  bridgeStatus: null,
  bridgeUrl: localStorage.getItem('xq_bridge_url') || DEFAULT_BRIDGE_URL,
  preferredDataSource: localStorage.getItem('preferred_data_source_v1') || 'auto', // 'auto' | 'xq_bridge' | 'cnyes_direct' | 'finmind'
  chartMode: localStorage.getItem('last_chart_mode_v1') || 'kline',       // 'kline' | 'intraday'
  klineTimeframe: localStorage.getItem('kline_tf_v1') || '1D',
  priceAdjustMode: localStorage.getItem('kline_price_adjust_v1') || 'raw',
  tfConfigs: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kline_tf_configs_v3') || 'null');
      if (saved && typeof saved === 'object') {
        const merged = {};
        Object.keys(DEFAULT_TF_CONFIGS).forEach(k => {
          merged[k] = { ...DEFAULT_TF_CONFIGS[k], ...(saved[k] || {}) };
        });
        migrateMinuteDefaultBarsOnce(merged);
        return merged;
      }
    } catch (_e) {}
    return JSON.parse(JSON.stringify(DEFAULT_TF_CONFIGS));
  })(),
  rawDailyKlineData: [],
  intradayKlineCache: {},
  stockPayloadCache: {},
  _wmResoCache: null,
  stocksIndexSet: new Set(),
  paramDrawerOpen: false,
  crosshairEnabled: localStorage.getItem('last_crosshair_enabled_v1') !== 'false',
  queryHistoryLimit: 150,
  queryHistory: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('stock_query_history_v1') || 'null');
      if (Array.isArray(saved)) return saved.slice(0, 150);
    } catch (_e) {}
    return [];
  })(),
  watchlist: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('stock_watchlist_v1') || 'null');
      if (Array.isArray(saved)) return saved;
    } catch (_e) {}
    return [];
  })(),
  subSlots: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('subchart_slots_v3') || 'null');
      if (Array.isArray(saved) && saved.length === 3 && saved.every(s => s && ['vol', 'macd', 'rsi', 'tower', 'bbp_rsi', 'rs_macd', 'exceed_charge', 'kd_st_filter'].includes(s.type))) {
        return saved.map((s, i) => {
          const merged = { ...DEFAULT_SUB_SLOT(), ...DEFAULT_PARAMS.subSlots[i], ...s };
          if (!['auto', '1D', '1W', '1M'].includes(merged.tfLevel)) merged.tfLevel = 'auto';
          return merged;
        });
      }
    } catch (_e) {}
    return JSON.parse(JSON.stringify(DEFAULT_PARAMS.subSlots));
  })(),
  // 深拷貝可自訂 MA 參數與顏色
  maConfigs: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ma_configs_v2') || 'null');
      if (Array.isArray(saved) && saved.length === 4) {
        return saved.map((m, i) => ({ ...DEFAULT_PARAMS.maConfigs[i], ...m }));
      }
    } catch (_e) {}
    return JSON.parse(JSON.stringify(DEFAULT_PARAMS.maConfigs));
  })(),

  // 各卡片字型縮放比例 (0.8 ~ 1.5, 預設 1.0)
  cardFontScales: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('dashboard_card_font_scales_v1') || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch (_e) {}
    return {};
  })(),
  // 圖框大小比例與自由 2D 卡片位置/寬高設定
  layoutRatios: (() => {
    const defRects = {
      leftChartSection: { x: 0, y: 0, w: 66.5, h: 100, z: 1 },
      rightCard0: { x: 67.1, y: 0, w: 32.9, h: 33.6, z: 2 },
      rightCard1: { x: 67.1, y: 34.4, w: 32.9, h: 32.4, z: 3 },
      rightCard2: { x: 67.1, y: 67.6, w: 32.9, h: 32.4, z: 4 },
    };
    const def = {
      leftPct: 66.7,
      rightHeights: [34, 33, 33],
      chartHeights: [0.50, 0.16, 0.17, 0.17],
      customCardSizes: {},
      freeCardRects: JSON.parse(JSON.stringify(defRects)),
    };
    try {
      const saved = JSON.parse(localStorage.getItem('dashboard_layout_ratios_v1') || 'null');
      if (saved && typeof saved === 'object') {
        return {
          ...def,
          ...saved,
          chartHeights: Array.isArray(saved.chartHeights) ? saved.chartHeights : def.chartHeights,
          customCardSizes: (saved.customCardSizes && typeof saved.customCardSizes === 'object') ? saved.customCardSizes : {},
          freeCardRects: (saved.freeCardRects && typeof saved.freeCardRects === 'object')
            ? { ...defRects, ...saved.freeCardRects }
            : JSON.parse(JSON.stringify(defRects)),
        };
      }
    } catch (_e) {}
    return def;
  })(),
  chartSplitYs: [],
  hoverChartSplitter: null,
  activeChartSplitter: null,
  flagshipLevelTagRects: [],
  hoveredFlagshipTagKey: null,
  activeFlagshipTagKey: null,
  flagshipDrawerOpen: false,
  flagshipCfg: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('flagship_main_cfg_v1') || 'null');
      if (saved && typeof saved === 'object') return normalizeFlagshipCfg(saved);
    } catch (_e) {}
    return normalizeFlagshipCfg(null);
  })(),
  limitLampCfg: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('limit_lamp_cfg_v1') || 'null');
      if (saved && typeof saved === 'object') return normalizeLimitLampCfg(saved);
    } catch (_e) {}
    return DEFAULT_LIMIT_LAMP_CFG();
  })(),
  tradeScoreCfg: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('trade_score_cfg_v1') || 'null');
      if (saved && typeof saved === 'object') return normalizeTradeScoreCfg(saved);
    } catch (_e) {}
    return DEFAULT_TRADE_SCORE_CFG();
  })(),
  tradeSignalBadgeCfg: (() => {
    const def = {
      enabled: true,
      shape: 'rect',         // 'rect' | 'square' | 'pill' | 'chamfer'
      borderStyle: 'solid',  // 'solid' | 'dashed' | 'double'
      borderWidth: 2,
      bgOpacity: 0.85,
      fontSize: 16,
      minWidth: 96,
      padX: 16,
      padY: 5,
      showScore: false,
      pos: null,             // null = 頂部預設位置; { x, y } = 全視窗自由定位
      styles: {
        buy:     { label: '買進', bg: '#dc2626', border: '#ffffff', text: '#ffffff' },
        rebound: { label: '反彈', bg: '#0284c7', border: '#ffffff', text: '#ffffff' },
        sell:    { label: '賣出', bg: '#16a34a', border: '#ffffff', text: '#ffffff' },
        watch:   { label: '觀望', bg: '#facc15', border: '#ffffff', text: '#1d4ed8' },
        flat:    { label: '空手', bg: '#ffffff', border: '#16a34a', text: '#0f172a' },
        clear:   { label: '出清', bg: '#064e3b', border: '#ffffff', text: '#ffffff' },
      },
    };
    try {
      const saved = JSON.parse(localStorage.getItem('trade_signal_badge_cfg_v1') || 'null');
      if (saved && typeof saved === 'object') {
        const mergedStyles = {};
        Object.keys(def.styles).forEach(k => {
          mergedStyles[k] = { ...def.styles[k], ...(saved.styles?.[k] || {}) };
        });
        return { ...def, ...saved, styles: mergedStyles };
      }
    } catch (_e) {}
    return def;
  })(),

  // 三大法人 / XQ報價組合 / 特別報價 / 我的關注 / 國際報價切換與懸停索引
  instCardMode: localStorage.getItem('inst_card_mode_v1') || 'xq_groups',
  globalQuoteCategory: localStorage.getItem('global_quote_cat_v1') || 'global_stocks',
  globalQuotesData: {},
  globalQuotesMap: {},
  globalQuoteOrders: (() => {
    try {
      const s = JSON.parse(localStorage.getItem('global_quote_orders_v1') || '{}');
      return (s && typeof s === 'object') ? s : {};
    } catch (_e) { return {}; }
  })(),
  xqGroupOrders: (() => {
    try {
      const s = JSON.parse(localStorage.getItem('xq_group_orders_v1') || '{}');
      return (s && typeof s === 'object') ? s : {};
    } catch (_e) { return {}; }
  })(),
  _suppressRowClickUntil: 0,
  smartScreener: (() => {
    const def = {
      mode: 'ai_buy',
      timeframe: '1D',
      realtimeDir: 'buy',
      pool: 'all_tw',
      excludeEtf: false,
      backtestDate: '',
      conditions: [],
      matchLogic: 'AND',
      mtfProtectEnabled: false,
      mtfProtectTf: 'auto',
      aiOnlyActiveModules: true,
      applyCustomWithAi: false,
      aiSensitivity: 'normal',
      _allTwDefaultV1: true,
    };
    try {
      const s = JSON.parse(localStorage.getItem('smart_screener_cfg_v1') || 'null');
      if (s && typeof s === 'object') {
        const merged = {
          ...def,
          ...s,
          excludeEtf: Boolean(s.excludeEtf),
          backtestDate: '',
          conditions: Array.isArray(s.conditions) ? s.conditions : [],
        };
        if (!s._allTwDefaultV1 && (!s.pool || s.pool === 'xq_current' || s.pool === 'hot_tw')) {
          merged.pool = 'all_tw';
        }
        merged._allTwDefaultV1 = true;
        return merged;
      }
    } catch (_e) {}
    return def;
  })(),
  screenerLastResult: null,
  screenerBacktestHistory: (() => {
    try {
      const arr = JSON.parse(localStorage.getItem('screener_backtest_history_v1') || '[]');
      return Array.isArray(arr) ? arr.slice(0, 100) : [];
    } catch (_e) { return []; }
  })(),
  screenerScanning: false,
  specialQuoteTab: 'byVol',
  specialQuotesData: null,
  xqGroups: [],
  selectedXqGroupIdx: 0,
  liveQuotesMap: {},
  tickTape: [],
  innerOuter: { inner: 0, outer: 0, lastVol: null, lastPrice: null },
  rightIntradayHoverIdx: null,
  drawDrawerOpen: false,
  mainVisDrawerOpen: false,
  mainChartVis: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('main_chart_vis_cfg_v1') || 'null');
      return normalizeMainChartVis(saved);
    } catch (_e) { return DEFAULT_MAIN_CHART_VIS(); }
  })(),
  drawTool: 'pointer',
  drawColor: '#facc15',
  drawLineWidth: 2,
  drawDashStyle: 'solid',
  drawShapeSize: 18,
  drawPendingPoint: null,
  drawPreviewPoint: null,
  selectedDrawingId: null,
  hoveredDrawingId: null,
  drawDragState: null,
  crosshairLocked: false,
  crosshairAnchor: null,
  crosshairStyle: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crosshair_style_cfg_v1') || 'null');
      return normalizeCrosshairStyle(saved);
    } catch (_e) { return DEFAULT_CROSSHAIR_STYLE(); }
  })(),
  chartTagStyle: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('chart_tag_style_cfg_v1') || 'null');
      return normalizeChartTagStyle(saved);
    } catch (_e) { return DEFAULT_CHART_TAG_STYLE(); }
  })(),
  chartTradeLampCfg: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('chart_trade_lamp_cfg_v1') || 'null');
      return normalizeChartTradeLampCfg(saved);
    } catch (_e) { return DEFAULT_CHART_TRADE_LAMP_CFG(); }
  })(),
  lastMainScale: null,
  chartDrawings: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('chart_drawings_v1') || '{}');
      return (saved && typeof saved === 'object') ? saved : {};
    } catch (_e) { return {}; }
  })(),
  instVisible: { foreign: true, trust: true, dealer: true },
  instHoverIdx: null,
  marginHoverIdx: null,
  profitHoverIdx: null,

  // 數據陣列
  klineData: [],            // 360 筆日K資料（前120日暖身計算均線與指標，後240日為1年全覽）
  corporateEvents: [],      // 除權／除息／減資／分割事件（對齊 XQ，支援主圖可拖曳小框＋高點虛線）
  intradayData: [],         // 271 筆分時資料
  inst40Data: [],           // 40 日三大法人買賣超（用於精準計算 5/10/20 日買賣超均線並展示近 20 日）
  margin20Data: [],         // 近 20 日融資融券餘額

  visibleCount: 240,
  viewEndIndex: 360,
  hoverIndex: null,

  // 版面元件自由拖曳與鎖定狀態 (每次重整預設鎖定)
  layoutEditMode: false,
  widgetLayoutOrders: (() => {
    try {
      const s = JSON.parse(localStorage.getItem('dashboard_widget_layout_v1') || '{}');
      return (s && typeof s === 'object' && !Array.isArray(s)) ? s : {};
    } catch (_e) { return {}; }
  })(),
  headerFreeCoords: (() => {
    try {
      const s = JSON.parse(localStorage.getItem('dashboard_header_free_pos_v1') || 'null');
      return (s && typeof s === 'object' && !Array.isArray(s)) ? s : null;
    } catch (_e) { return null; }
  })(),
  elementStyles: (() => {
    try {
      const s = JSON.parse(localStorage.getItem('dashboard_element_styles_v1') || '{}');
      return (s && typeof s === 'object' && !Array.isArray(s)) ? s : {};
    } catch (_e) { return {}; }
  })(),
};
