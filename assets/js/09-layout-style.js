/* Module: 09-layout-style.js — Free 2D card workspace, magnetic snap/detach, header free-pos, and right-click style menu */

const DEFAULT_FREE_CARD_RECTS = {
  leftChartSection: { x: 0, y: 0, w: 66.5, h: 100, z: 1 },
  rightCard0: { x: 67.1, y: 0, w: 32.9, h: 33.6, z: 2 },
  rightCard1: { x: 67.1, y: 34.4, w: 32.9, h: 32.4, z: 3 },
  rightCard2: { x: 67.1, y: 67.6, w: 32.9, h: 32.4, z: 4 },
};
const TABLET_LANDSCAPE_CARD_RECTS = {
  leftChartSection: { x: 0, y: 0, w: 61.6, h: 100, z: 1 },
  rightCard0: { x: 62.4, y: 0, w: 37.6, h: 34.0, z: 2 },
  rightCard1: { x: 62.4, y: 34.8, w: 37.6, h: 32.2, z: 3 },
  rightCard2: { x: 62.4, y: 67.8, w: 37.6, h: 32.2, z: 4 },
};
const FREE_CARD_NAMES = {
  leftChartSection: '主圖卡片',
  rightCard0: '報價/選股卡',
  rightCard1: '信用/走勢卡',
  rightCard2: '三率/明細卡',
};

// 統一跨解析度（2K 2560×1440 ⇄ HD 1920×1080）主內容區座標基準引擎：
// 因頁面主內容框為 max-w-[1920px] mx-auto，2K 螢幕左右各有 320px 留白而 HD 為 0px；
// 所有懸浮卡片皆改以內容框左緣 (contentLeft) 與內容寬度 (contentW ≤ 1920) 換算，確保 2K 與 HD 之間零誤差對齊！
function getDashboardStageMetrics() {
  const hdrInner = document.querySelector('header > div') || document.getElementById('dashboardMainGrid');
  const stageEl = document.getElementById('freeCardStage');
  const vw = window.innerWidth || 1920;
  const vh = window.innerHeight || 1080;
  const hr = hdrInner ? hdrInner.getBoundingClientRect() : { left: Math.max(0, (vw - 1920) / 2), top: 0, width: Math.min(vw, 1920), bottom: 80 };
  const sr = stageEl ? stageEl.getBoundingClientRect() : { left: hr.left, top: hr.bottom, width: hr.width, height: Math.max(400, vh - hr.bottom) };
  return {
    vw,
    vh,
    contentLeft: Math.round(hr.left),
    contentW: Math.max(320, Math.round(hr.width)),
    hdrBottom: Math.round(hr.bottom),
    stageTop: Math.round(sr.top),
    stageH: Math.max(200, Math.round(sr.height)),
  };
}

function encodeFloatingBadgePos(leftPx, topPx, badgeW = 100, badgeH = 28) {
  const m = getDashboardStageMetrics();
  const hdrZone = document.getElementById('headerLayoutZone');
  const hdrScaleRaw = Number(hdrZone?.dataset?.hdrScale || 1);
  const hdrScale = (Number.isFinite(hdrScaleRaw) && hdrScaleRaw > 0.3 && hdrScaleRaw < 0.995) ? hdrScaleRaw : 1;
  const maxX = Math.max(4, m.vw - Math.max(badgeW, 80) - 4);
  const maxY = Math.max(4, m.vh - Math.max(badgeH, 24) - 4);
  const cx = Math.max(4, Math.min(maxX, Math.round(leftPx)));
  const cy = Math.max(4, Math.min(maxY, Math.round(topPx)));
  const dx = cx - m.contentLeft;
  const inHeader = cy <= m.hdrBottom + 24;
  let hdrBaseDx = null;
  let hdrBaseY = null;
  if (inHeader && hdrZone) {
    const zr = hdrZone.getBoundingClientRect();
    hdrBaseDx = Math.round((cx - zr.left) / hdrScale);
    hdrBaseY = Math.round((cy - zr.top) / hdrScale);
  }
  return {
    x: cx,
    y: cy,
    px: cx,
    py: cy,
    rx: Number(((cx - 4) / Math.max(1, maxX - 4)).toFixed(4)),
    ry: Number(((cy - 4) / Math.max(1, maxY - 4)).toFixed(4)),
    dx: Math.round(dx),
    crx: Number((dx / Math.max(1, m.contentW)).toFixed(5)),
    inHeader,
    hdrBaseDx,
    hdrBaseY,
    savedHdrScale: Number(hdrScale.toFixed(4)),
    stageRy: Number(((cy - m.stageTop) / Math.max(1, m.stageH)).toFixed(5)),
    savedW: m.vw,
    savedH: m.vh,
    savedContentW: m.contentW,
  };
}

function isFloatingBadgeNearSavedWidth(pos) {
  if (!pos || typeof pos !== 'object') return true;
  const m = getDashboardStageMetrics();
  const savedCW = Number.isFinite(Number(pos.savedContentW))
    ? Number(pos.savedContentW)
    : (Number.isFinite(Number(pos.savedW)) ? Math.min(Number(pos.savedW), 1920) : 0);
  if (savedCW > 0) {
    return Math.abs(m.contentW - savedCW) <= 120;
  }
  return Number(pos.x ?? pos.px ?? 0) <= m.vw - 110;
}

function resolveFloatingBadgeCoords(pos, badgeW = 100, badgeH = 28) {
  const m = getDashboardStageMetrics();
  const hdrZone = document.getElementById('headerLayoutZone');
  const hdrScaleRaw = Number(hdrZone?.dataset?.hdrScale || 1);
  const hdrScale = (Number.isFinite(hdrScaleRaw) && hdrScaleRaw > 0.3 && hdrScaleRaw < 0.995) ? hdrScaleRaw : 1;
  const isHdrBadge = Boolean(
    pos && (
      pos.inHeader === true
      || (!Number.isFinite(Number(pos.dx)) && Number.isFinite(Number(pos.ry)) && Number(pos.ry) <= 0.15)
    )
  );
  // 新版統一頁首基準座標：無論在原全螢幕網頁 (hdrScale=1) 或 XQ 內嵌視窗 (hdrScale<1) 拖曳放開，
  // 皆反算存於同一個基準頁首座標系，鎖定／解鎖／縮放視窗時 0 像素位移、絕不跑掉！
  if (
    pos && pos.inHeader === true && hdrZone
    && pos.hdrBaseDx !== null && pos.hdrBaseDx !== undefined && Number.isFinite(Number(pos.hdrBaseDx))
    && pos.hdrBaseY !== null && pos.hdrBaseY !== undefined && Number.isFinite(Number(pos.hdrBaseY))
  ) {
    const zr = hdrZone.getBoundingClientRect();
    const scaledW = Math.max(40, badgeW * hdrScale);
    const scaledH = Math.max(16, badgeH * hdrScale);
    const maxX = Math.max(4, m.vw - scaledW - 4);
    const maxY = Math.max(4, m.vh - scaledH - 4);
    const tx = zr.left + Number(pos.hdrBaseDx) * hdrScale;
    const ty = zr.top + Number(pos.hdrBaseY) * hdrScale;
    return {
      x: Math.round(Math.max(4, Math.min(maxX, tx))),
      y: Math.round(Math.max(4, Math.min(maxY, ty))),
      scale: hdrScale,
    };
  }
  if (isHdrBadge && hdrScale < 0.995 && hdrZone) {
    const zr = hdrZone.getBoundingClientRect();
    const savedZW = Number(state.headerFreeCoords?._savedZoneW || 1910);
    let origDx;
    let origY;
    if (Number.isFinite(Number(pos.dx)) && Number.isFinite(Number(pos.savedContentW)) && Number(pos.savedContentW) > 0) {
      origDx = Number(pos.dx);
      origY = Number(pos.y ?? pos.py ?? 8);
    } else if (Number.isFinite(Number(pos.rx)) && Number.isFinite(Number(pos.ry))) {
      const refW = Math.max(1280, savedZW);
      const refContentW = Math.min(1920, refW);
      const refVw = Number(pos.savedW || (refContentW + 128));
      const refVh = Number(pos.savedH || 983);
      const refContentLeft = Math.max(0, (refVw - refContentW) / 2);
      const refMaxX = Math.max(4, refVw - Math.max(badgeW, 80) - 4);
      const refMaxY = Math.max(4, refVh - Math.max(badgeH, 24) - 4);
      origDx = (4 + Math.max(0, Math.min(1, Number(pos.rx))) * Math.max(0, refMaxX - 4)) - refContentLeft;
      origY = 4 + Math.max(0, Math.min(1, Number(pos.ry))) * Math.max(0, refMaxY - 4);
    } else {
      origDx = Number(pos.x ?? pos.px ?? 8);
      origY = Number(pos.y ?? pos.py ?? 8);
    }
    const scaledW = Math.max(40, badgeW * hdrScale);
    const scaledH = Math.max(16, badgeH * hdrScale);
    const maxX = Math.max(4, m.vw - scaledW - 4);
    const maxY = Math.max(4, m.vh - scaledH - 4);
    const tx = zr.left + Math.max(0, origDx) * hdrScale;
    const ty = zr.top + Math.max(0, origY) * hdrScale;
    return {
      x: Math.round(Math.max(4, Math.min(maxX, tx))),
      y: Math.round(Math.max(4, Math.min(maxY, ty))),
      scale: hdrScale,
    };
  }
  const maxX = Math.max(4, m.vw - Math.max(badgeW, 80) - 4);
  const maxY = Math.max(4, m.vh - Math.max(badgeH, 24) - 4);
  let tx, ty;
  if (Number.isFinite(Number(pos.dx)) && Number.isFinite(Number(pos.savedContentW)) && Number(pos.savedContentW) > 0) {
    const sameContentW = Math.abs(m.contentW - Number(pos.savedContentW)) <= 16;
    const relDx = sameContentW ? Number(pos.dx) : (Number(pos.crx) * m.contentW);
    tx = m.contentLeft + relDx;
    if (pos.inHeader) {
      ty = Number(pos.y ?? pos.py ?? 8);
    } else if (Number.isFinite(Number(pos.stageRy))) {
      ty = m.stageTop + Number(pos.stageRy) * m.stageH;
    } else {
      ty = Number(pos.y ?? pos.py ?? 8);
    }
  } else {
    const oldW = Number(pos.savedW || 0);
    const oldRawX = Number(pos.x ?? pos.px);
    const oldRawY = Number(pos.y ?? pos.py);
    if (oldW > 0 && Number.isFinite(oldRawX)) {
      const oldContentW = Math.min(oldW, 1920);
      const oldContentLeft = Math.max(0, (oldW - oldContentW) / 2);
      const oldDx = oldRawX - oldContentLeft;
      const scaleX = m.contentW / Math.max(320, oldContentW);
      tx = m.contentLeft + oldDx * scaleX;
    } else if (Number.isFinite(Number(pos.rx))) {
      tx = 4 + Math.max(0, Math.min(1, Number(pos.rx))) * Math.max(0, maxX - 4);
    } else {
      tx = oldRawX || 8;
    }
    if (Number.isFinite(oldRawY) && oldRawY <= m.hdrBottom + 24) {
      ty = oldRawY;
    } else if (Number.isFinite(Number(pos.ry))) {
      ty = 4 + Math.max(0, Math.min(1, Number(pos.ry))) * Math.max(0, maxY - 4);
    } else {
      ty = oldRawY || 8;
    }
  }
  return {
    x: Math.round(Math.max(4, Math.min(maxX, tx))),
    y: Math.round(Math.max(4, Math.min(maxY, ty))),
    scale: 1,
  };
}

function isPureTouchTabletViewport() {
  if (typeof window === 'undefined') return false;
  const primaryCoarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const primaryFine = Boolean(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
  // 僅在「主輸入為觸控且無滑鼠精準指標」的純平板模式才視為平板，避免桌機／接鍵盤滑鼠筆電因觸控驅動或 150% DPI 被誤判
  return primaryCoarse && !primaryFine && window.innerWidth < 1500;
}

function getDeviceLayoutProfile() {
  const w = typeof window !== 'undefined' ? window.innerWidth : 1440;
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet-portrait';
  if (isPureTouchTabletViewport()) return 'tablet-landscape';
  // 桌機與 XQ 內嵌瀏覽器（滑鼠指標且寬度 >= 1024px）一律維持 desktop，完整保留使用者自訂卡片比例與排版一致性
  return 'desktop';
}

function rectsHaveOverlap(rects, visibleIds = null) {
  const ids = (visibleIds || Object.keys(rects)).filter(id => rects[id]);
  for (let i = 0; i < ids.length; i++) {
    const a = rects[ids[i]];
    for (let j = i + 1; j < ids.length; j++) {
      const b = rects[ids[j]];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 0.4 && oy > 0.4) return true;
    }
  }
  return false;
}

function resolveNonOverlappingFreeRects(rawRects, profile = getDeviceLayoutProfile()) {
  const norm = normalizeFreeCardRects(rawRects);
  if (profile === 'tablet-landscape') {
    // 平板橫向 (1024–1279px)：確保左右雙欄比例緊湊且完全零重疊
    const base = normalizeFreeCardRects(TABLET_LANDSCAPE_CARD_RECTS);
    if (rectsHaveOverlap(norm) || norm.rightCard0.w < 30 || norm.leftChartSection.w > 66) {
      return base;
    }
    return norm;
  }
  if (!rectsHaveOverlap(norm)) return norm;

  // 若任兩張卡片在當前螢幕重疊，依卡片主位置判斷並自動整理為零重疊編排
  const leftR = norm.leftChartSection;
  const r0 = norm.rightCard0;
  const isSwapLR = leftR.x > r0.x + 10;
  const isGrid2x2 = leftR.h < 65 && r0.h < 65 && norm.rightCard1.h < 65 && norm.rightCard2.h < 65;
  if (isGrid2x2) {
    return normalizeFreeCardRects({
      leftChartSection: { x: 0, y: 0, w: 49.6, h: 49.4, z: 1 },
      rightCard0: { x: 50.4, y: 0, w: 49.6, h: 49.4, z: 2 },
      rightCard1: { x: 0, y: 50.6, w: 49.6, h: 49.4, z: 3 },
      rightCard2: { x: 50.4, y: 50.6, w: 49.6, h: 49.4, z: 4 },
    });
  }
  const sideW = Math.max(26, Math.min(44, Number(r0.w) || 32.9));
  const mainW = Number((100 - sideW - 0.6).toFixed(2));
  const mainX = isSwapLR ? Number((sideW + 0.6).toFixed(2)) : 0;
  const sideX = isSwapLR ? 0 : Number((mainW + 0.6).toFixed(2));
  return normalizeFreeCardRects({
    leftChartSection: { x: mainX, y: 0, w: mainW, h: 100, z: 1 },
    rightCard0: { x: sideX, y: 0, w: sideW, h: 33.6, z: 2 },
    rightCard1: { x: sideX, y: 34.4, w: sideW, h: 32.4, z: 3 },
    rightCard2: { x: sideX, y: 67.6, w: sideW, h: 32.4, z: 4 },
  });
}

let _resizeHudTimer = null;
function showResizeHud(text) {
  const hud = document.getElementById('layoutResizeHud');
  if (!hud) return;
  clearTimeout(_resizeHudTimer);
  hud.textContent = text;
  hud.classList.remove('hidden');
}

function hideResizeHud(delayMs = 600) {
  const hud = document.getElementById('layoutResizeHud');
  if (!hud) return;
  clearTimeout(_resizeHudTimer);
  _resizeHudTimer = setTimeout(() => hud.classList.add('hidden'), delayMs);
}

function normalizeFreeCardRects(raw) {
  const out = {};
  Object.keys(DEFAULT_FREE_CARD_RECTS).forEach(id => {
    const d = DEFAULT_FREE_CARD_RECTS[id];
    const s = (raw && typeof raw === 'object' && raw[id] && typeof raw[id] === 'object') ? raw[id] : {};
    const w = Math.max(14, Math.min(100, Number.isFinite(Number(s.w)) ? Number(s.w) : d.w));
    const h = Math.max(14, Math.min(100, Number.isFinite(Number(s.h)) ? Number(s.h) : d.h));
    const x = Math.max(0, Math.min(100 - w, Number.isFinite(Number(s.x)) ? Number(s.x) : d.x));
    const y = Math.max(0, Math.min(100 - h, Number.isFinite(Number(s.y)) ? Number(s.y) : d.y));
    const z = Math.max(1, Math.min(50, Math.round(Number.isFinite(Number(s.z)) ? Number(s.z) : d.z)));
    out[id] = {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      w: Number(w.toFixed(2)),
      h: Number(h.toFixed(2)),
      z,
    };
  });
  return out;
}

function isInvestReportLayoutActive() {
  return state.instCardMode === 'screener' && state.smartScreener?.mode === 'invest_report';
}

let _wasInvestReportLayout = false;

function syncInvestReportLayout() {
  const active = isInvestReportLayoutActive();
  const c0 = document.getElementById('rightCard0');
  const c1 = document.getElementById('rightCard1');
  const c2 = document.getElementById('rightCard2');
  const rects = state.layoutRatios?.freeCardRects || DEFAULT_FREE_CARD_RECTS;
  const isDesktopFree = window.innerWidth >= 1024;

  if (c1) c1.classList.toggle('hidden', active);
  if (c2) c2.classList.toggle('hidden', active);

  if (c0) {
    if (active) {
      const leftR = rects.leftChartSection || DEFAULT_FREE_CARD_RECTS.leftChartSection;
      const r0 = rects.rightCard0 || DEFAULT_FREE_CARD_RECTS.rightCard0;
      if (isDesktopFree) {
        c0.style.setProperty('--cy', String(leftR.y));
        c0.style.setProperty('--ch', String(leftR.h));
        c0.style.height = '';
        document.querySelectorAll('[data-card-size-badge="rightCard0"]').forEach(el => {
          el.textContent = `${Math.round(r0.w)}%×${Math.round(leftR.h)}%`;
        });
      } else {
        c0.style.height = 'min(84vh, 820px)';
      }
      c0.dataset.investReportExpanded = '1';
    } else if (c0.dataset.investReportExpanded === '1') {
      delete c0.dataset.investReportExpanded;
    }
  }

  if (_wasInvestReportLayout && !active) {
    _wasInvestReportLayout = false;
    requestAnimationFrame(() => {
      if (typeof renderRightIntradayChart === 'function') renderRightIntradayChart();
      if (typeof renderMarginChart === 'function') renderMarginChart();
      if (typeof renderProfitabilityChart === 'function') renderProfitabilityChart();
    });
  } else {
    _wasInvestReportLayout = active;
  }
}

function applyFreeCardRects() {
  if (!state.layoutRatios || typeof state.layoutRatios !== 'object') {
    state.layoutRatios = {
      leftPct: 66.7,
      rightHeights: [34, 33, 33],
      chartHeights: [0.50, 0.16, 0.17, 0.17],
      customCardSizes: {},
      freeCardRects: normalizeFreeCardRects(null),
    };
  }
  const profile = getDeviceLayoutProfile();
  if (document.body) {
    document.body.dataset.deviceLayout = profile;
  }
  state.layoutRatios.freeCardRects = normalizeFreeCardRects(state.layoutRatios.freeCardRects);
  const isActivelyDragging = Boolean(_activeFreeOp && _activeFreeOp.started) || Boolean(state.layoutEditMode);
  const rects = isActivelyDragging
    ? state.layoutRatios.freeCardRects
    : resolveNonOverlappingFreeRects(state.layoutRatios.freeCardRects, profile);
  const isDesktopFree = window.innerWidth >= 1024;
  const isFullDesktop = profile === 'desktop';
  const customSizes = state.layoutRatios.customCardSizes || {};

  Object.keys(rects).forEach(cardId => {
    const card = document.getElementById(cardId);
    if (!card) return;
    const r = rects[cardId];
    card.style.setProperty('--cx', String(r.x));
    card.style.setProperty('--cy', String(r.y));
    card.style.setProperty('--cw', String(r.w));
    card.style.setProperty('--ch', String(r.h));
    card.style.setProperty('--cz', String(r.z));
    if (!isDesktopFree) {
      // 手機／平板直向依設備螢幕條件自動給定合適高度，避免卡片壓縮或彼此重疊
      card.style.height = '';
    } else {
      card.style.height = '';
    }
    document.querySelectorAll(`[data-card-size-badge="${cardId}"]`).forEach(el => {
      el.textContent = `${Math.round(r.w)}%×${Math.round(r.h)}%`;
    });
  });

  syncInvestReportLayout();

  const hmCard = document.getElementById('headerMetricsCard');
  if (hmCard) {
    const hdrZone = document.getElementById('headerLayoutZone');
    const isHdrFree = Boolean(hdrZone && hdrZone.classList.contains('header-free-mode'));
    const savedZW = Number(state.headerFreeCoords?._savedZoneW || 0);
    const zoneW = Math.max(hdrZone?.clientWidth || (window.innerWidth - 140), savedZW);
    const hmWidth = Number(customSizes?.headerMetricsCard?.widthPx);
    if (isFullDesktop && isHdrFree && Number.isFinite(hmWidth) && hmWidth >= 360 && hmWidth <= zoneW - 24) {
      const wp = Math.max(360, Math.min(Math.max(360, zoneW - 12), 1600, Math.round(hmWidth)));
      hmCard.style.minWidth = `${wp}px`;
      hmCard.style.width = `${wp}px`;
      hmCard.classList.add('sm:justify-between');
    } else {
      hmCard.style.minWidth = '';
      hmCard.style.width = '';
      hmCard.classList.remove('sm:justify-between');
    }
  }
  if (typeof refreshBestMaBadgeLayout === 'function') {
    refreshBestMaBadgeLayout();
  }
}

function applyLayoutRatios() {
  applyFreeCardRects();
}

function bringFreeCardToFront(cardId) {
  const rects = state.layoutRatios?.freeCardRects;
  if (!rects || !rects[cardId]) return;
  const ids = Object.keys(rects).sort((a, b) => (rects[a].z || 1) - (rects[b].z || 1));
  let z = 1;
  ids.forEach(id => {
    if (id !== cardId) rects[id].z = z++;
  });
  rects[cardId].z = z;
  Object.keys(rects).forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.setProperty('--cz', String(rects[id].z));
  });
}

const FREE_GAP_X = 0.6;
const FREE_GAP_Y = 0.8;
const FREE_DOCK_TOL_X = 2.0;
const FREE_DOCK_TOL_Y = 2.4;
const FREE_SNAP_TOL_X = 2.6;
const FREE_SNAP_TOL_Y = 3.2;

function computeFreeSnap(val, targets, tol = FREE_SNAP_TOL_X) {
  let best = val;
  let bestDist = tol;
  let snappedAt = null;
  for (const t of targets) {
    const d = Math.abs(val - t);
    if (d <= bestDist) {
      bestDist = d;
      best = t;
      snappedAt = t;
    }
  }
  return { val: Number(best.toFixed(2)), guide: snappedAt, dist: bestDist };
}

function showSnapGuides(gx, gy) {
  const sv = document.getElementById('snapGuideV');
  const sh = document.getElementById('snapGuideH');
  if (sv) {
    if (gx !== null && gx !== undefined) {
      sv.style.left = `${gx}%`;
      sv.classList.remove('hidden');
    } else {
      sv.classList.add('hidden');
    }
  }
  if (sh) {
    if (gy !== null && gy !== undefined) {
      sh.style.top = `${gy}%`;
      sh.classList.remove('hidden');
    } else {
      sh.classList.add('hidden');
    }
  }
}

function nudgeFreeCardSize(cardId, dw, dh) {
  state.layoutRatios.freeCardRects = normalizeFreeCardRects(state.layoutRatios.freeCardRects);
  const r = state.layoutRatios.freeCardRects[cardId];
  if (!r) return;
  const nextW = Math.max(14, Math.min(100, Number((r.w + dw).toFixed(2))));
  const nextH = Math.max(14, Math.min(100, Number((r.h + dh).toFixed(2))));
  r.w = nextW;
  r.h = nextH;
  r.x = Number(Math.max(0, Math.min(100 - nextW, r.x)).toFixed(2));
  r.y = Number(Math.max(0, Math.min(100 - nextH, r.y)).toFixed(2));
  bringFreeCardToFront(cardId);
  applyFreeCardRects();
  localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
  requestAnimationFrame(() => renderAllCharts());
  showResizeHud(`${FREE_CARD_NAMES[cardId] || cardId} · ${Math.round(r.w)}% × ${Math.round(r.h)}%`);
  hideResizeHud(1000);
}

function applyFreeCardPreset(presetName) {
  let rects;
  if (presetName === 'grid2x2') {
    rects = {
      leftChartSection: { x: 0, y: 0, w: 49.7, h: 49.4, z: 1 },
      rightCard0: { x: 50.3, y: 0, w: 49.7, h: 49.4, z: 2 },
      rightCard1: { x: 0, y: 50.6, w: 49.7, h: 49.4, z: 3 },
      rightCard2: { x: 50.3, y: 50.6, w: 49.7, h: 49.4, z: 4 },
    };
  } else if (presetName === 'swapLR') {
    rects = {
      leftChartSection: { x: 33.5, y: 0, w: 66.5, h: 100, z: 1 },
      rightCard0: { x: 0, y: 0, w: 32.9, h: 33.6, z: 2 },
      rightCard1: { x: 0, y: 34.4, w: 32.9, h: 32.4, z: 3 },
      rightCard2: { x: 0, y: 67.6, w: 32.9, h: 32.4, z: 4 },
    };
  } else {
    rects = normalizeFreeCardRects(DEFAULT_FREE_CARD_RECTS);
  }
  state.layoutRatios.freeCardRects = normalizeFreeCardRects(rects);
  applyFreeCardRects();
  localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
  requestAnimationFrame(() => renderAllCharts());
  if (typeof showActionToast === 'function') {
    const labels = { default: '經典雙欄版面', grid2x2: '2×2 四格均分版面', swapLR: '左右對調版面' };
    showActionToast(`已套用「${labels[presetName] || '自訂排版'}」`);
  }
}

function adjustHeaderMetricsWidth(deltaPx) {
  const hmCard = document.getElementById('headerMetricsCard');
  if (!hmCard) return;
  state.layoutRatios.customCardSizes = state.layoutRatios.customCardSizes || {};
  if (deltaPx === 0) {
    delete state.layoutRatios.customCardSizes.headerMetricsCard;
  } else {
    const curW = Number(state.layoutRatios.customCardSizes?.headerMetricsCard?.widthPx) || Math.round(hmCard.getBoundingClientRect().width);
    const nextW = Math.max(360, Math.min(1600, Math.round(curW + deltaPx)));
    state.layoutRatios.customCardSizes.headerMetricsCard = { widthPx: nextW };
    showResizeHud(`報價卡寬度：${nextW}px`);
    hideResizeHud(1100);
  }
  applyFreeCardRects();
  if (typeof applyHeaderFreeCoords === 'function' && state.headerFreeCoords) applyHeaderFreeCoords();
  localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
  requestAnimationFrame(() => renderAllCharts());
}

function resetCardFramesAndFonts() {
  state.layoutRatios = {
    leftPct: 66.7,
    rightHeights: [34, 33, 33],
    chartHeights: [0.50, 0.16, 0.17, 0.17],
    customCardSizes: {},
    freeCardRects: normalizeFreeCardRects(DEFAULT_FREE_CARD_RECTS),
  };
  localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
  state.cardFontScales = {};
  localStorage.setItem('dashboard_card_font_scales_v1', '{}');
  state.elementStyles = {};
  localStorage.setItem('dashboard_element_styles_v1', '{}');
  if (typeof renderElementStyleSheet === 'function') renderElementStyleSheet();
  applyAllCardFontScales();
  applyFreeCardRects();
  if (typeof applyHeaderFreeCoords === 'function' && state.headerFreeCoords) applyHeaderFreeCoords();
  requestAnimationFrame(() => renderAllCharts());
  if (typeof showActionToast === 'function') {
    showActionToast('已還原所有卡片預設位置、圖框大小與字體大小');
  }
}

let _freeCardWorkspaceInited = false;
let _activeFreeOp = null;
const FREE_CARD_LONG_PRESS_MS = 1000;

function clearFreeOpHoldTimers(op) {
  if (!op) return;
  if (op.holdTimer) { clearTimeout(op.holdTimer); op.holdTimer = null; }
  if (op.holdTickTimer) { clearInterval(op.holdTickTimer); op.holdTickTimer = null; }
}

function cleanupActiveFreeCardOp() {
  if (!_activeFreeOp) return;
  clearFreeOpHoldTimers(_activeFreeOp);
  if (_activeFreeOp.cardEl) _activeFreeOp.cardEl.classList.remove('free-card-active');
  document.body.classList.remove('layout-is-dragging');
  showSnapGuides(null, null);
  hideResizeHud(500);
  _activeFreeOp = null;
}

function startFreeCardLongPress(op, label) {
  const startTs = Date.now();
  const updateHud = () => {
    if (_activeFreeOp !== op || op.armed) return;
    const remainSec = Math.max(0, (FREE_CARD_LONG_PRESS_MS - (Date.now() - startTs)) / 1000);
    showResizeHud(`⏳ 左鍵長壓 1 秒解鎖「${label}」(還需 ${remainSec.toFixed(1)}s)`);
  };
  updateHud();
  op.holdTickTimer = setInterval(updateHud, 100);
  op.holdTimer = setTimeout(() => {
    if (_activeFreeOp !== op) return;
    clearFreeOpHoldTimers(op);
    op.armed = true;
    op.started = true;
    if (op.cardId) bringFreeCardToFront(op.cardId);
    if (op.cardEl && op.mode !== 'hmResize') op.cardEl.classList.add('free-card-active');
    document.body.classList.add('layout-is-dragging');
    showResizeHud(`✓ 已長壓滿 1 秒：可拖曳「${label}」`);
  }, FREE_CARD_LONG_PRESS_MS);
}

function initFreeCardWorkspace() {
  if (_freeCardWorkspaceInited) return;
  _freeCardWorkspaceInited = true;

  // 自動為四張自由卡片注入 8 方向縮放邊角握把 (上/下/左/右/四角，需左鍵長壓 1 秒以上解鎖)
  const dirs = [
    ['n', 'edge', '左鍵長壓 1 秒後拖曳上方邊框調整高度'],
    ['s', 'edge', '左鍵長壓 1 秒後拖曳下方邊框調整高度'],
    ['w', 'edge', '左鍵長壓 1 秒後拖曳左側邊框調整寬度'],
    ['e', 'edge', '左鍵長壓 1 秒後拖曳右側邊框調整寬度'],
    ['nw', 'corner', '左鍵長壓 1 秒後拖曳左上角調整寬與高'],
    ['ne', 'corner', '左鍵長壓 1 秒後拖曳右上角調整寬與高'],
    ['sw', 'corner', '左鍵長壓 1 秒後拖曳左下角調整寬與高'],
    ['se', 'corner', '左鍵長壓 1 秒後拖曳右下角調整寬與高'],
  ];
  document.querySelectorAll('[data-free-card]').forEach(cardEl => {
    dirs.forEach(([dir, kind, title]) => {
      if (cardEl.querySelector(`[data-free-resize="${dir}"]`)) return;
      const h = document.createElement('div');
      h.className = kind === 'edge' ? 'free-resize-edge' : 'free-resize-corner';
      h.dataset.freeResize = dir;
      h.setAttribute('data-layout-exempt', 'true');
      h.title = title;
      cardEl.appendChild(h);
    });
  });

  // 阻擋畫布等內部互動誤觸（鎖定時僅攔截拖曳縮放握把；解鎖時允許抓卡片空白處移動）
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('[data-free-resize]') || e.target.closest('[data-card-resize]')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!state.layoutEditMode) return;
    if (e.target.closest('[data-layout-exempt]')) return;
    const cardEl = e.target.closest('[data-free-card]');
    if (cardEl && !e.target.closest('[data-layout-item]')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  let chartRafPending = false;
  const scheduleChartsRedraw = () => {
    if (chartRafPending) return;
    chartRafPending = true;
    requestAnimationFrame(() => {
      chartRafPending = false;
      renderAllCharts();
    });
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch' && !e.isPrimary) return;

    // 1) 四邊／四角 8 方向獨立縮放（鎖定與解鎖狀態皆可自由調整大小）
    const resizeEl = e.target.closest('[data-free-resize]');
    if (resizeEl) {
      const cardEl = resizeEl.closest('[data-free-card]');
      const stageEl = document.getElementById('freeCardStage');
      if (!cardEl || !stageEl || window.innerWidth < 1024) return;
      const cardId = cardEl.dataset.freeCard;
      state.layoutRatios.freeCardRects = normalizeFreeCardRects(state.layoutRatios.freeCardRects);
      const allRects = state.layoutRatios.freeCardRects;
      const origAll = {};
      Object.keys(allRects).forEach(k => { origAll[k] = { ...allRects[k] }; });
      const origRect = { ...origAll[cardId] };
      const dir = resizeEl.dataset.freeResize;
      const origRight = origRect.x + origRect.w;
      const origBottom = origRect.y + origRect.h;
      const coupledX = [];
      const coupledY = [];
      Object.keys(origAll).forEach(oid => {
        if (oid === cardId) return;
        const o = origAll[oid];
        const oRight = o.x + o.w;
        const oBottom = o.y + o.h;
        const overlapY = Math.min(oBottom, origBottom) - Math.max(o.y, origRect.y);
        const overlapX = Math.min(oRight, origRight) - Math.max(o.x, origRect.x);
        if (overlapY >= 3) {
          if (dir.includes('e') && (Math.abs(o.x - (origRight + FREE_GAP_X)) <= FREE_DOCK_TOL_X || Math.abs(o.x - origRight) <= FREE_DOCK_TOL_X)) {
            coupledX.push({ id: oid, origRight: oRight, origLeft: o.x });
          } else if (dir.includes('w') && (Math.abs(oRight - (origRect.x - FREE_GAP_X)) <= FREE_DOCK_TOL_X || Math.abs(oRight - origRect.x) <= FREE_DOCK_TOL_X)) {
            coupledX.push({ id: oid, origRight: oRight, origLeft: o.x });
          }
        }
        if (overlapX >= 3) {
          if (dir.includes('s') && (Math.abs(o.y - (origBottom + FREE_GAP_Y)) <= FREE_DOCK_TOL_Y || Math.abs(o.y - origBottom) <= FREE_DOCK_TOL_Y)) {
            coupledY.push({ id: oid, origBottom: oBottom, origTop: o.y });
          } else if (dir.includes('n') && (Math.abs(oBottom - (origRect.y - FREE_GAP_Y)) <= FREE_DOCK_TOL_Y || Math.abs(oBottom - origRect.y) <= FREE_DOCK_TOL_Y)) {
            coupledY.push({ id: oid, origBottom: oBottom, origTop: o.y });
          }
        }
      });
      const sr = stageEl.getBoundingClientRect();
      if (sr.width < 100 || sr.height < 100) return;

      e.preventDefault();
      e.stopPropagation();
      cleanupActiveFreeCardOp();
      const isTouchEdit = e.pointerType === 'touch' && Boolean(state.layoutEditMode);
      _activeFreeOp = {
        mode: 'resize',
        pointerId: e.pointerId,
        dir,
        cardId,
        cardEl,
        startX: e.clientX,
        startY: e.clientY,
        stageW: sr.width,
        stageH: sr.height,
        stageRect: sr,
        cardRect: cardEl.getBoundingClientRect(),
        orig: origRect,
        origAll,
        coupledX,
        coupledY,
        armed: isTouchEdit,
        started: isTouchEdit,
        holdTimer: null,
        holdTickTimer: null,
      };
      if (isTouchEdit) {
        bringFreeCardToFront(cardId);
        cardEl.classList.add('free-card-active');
        document.body.classList.add('layout-is-dragging');
        showResizeHud(`↔ 單指縮放「${FREE_CARD_NAMES[cardId] || cardId}」`);
      } else {
        startFreeCardLongPress(_activeFreeOp, `調整${FREE_CARD_NAMES[cardId] || cardId}大小`);
      }
      return;
    }

    // 2) 上方報價卡寬度握把（需左鍵長壓 1 秒以上解鎖）
    const hmHandle = e.target.closest('[data-card-resize="headerMetricsCard"]');
    if (hmHandle) {
      const hmCard = document.getElementById('headerMetricsCard');
      if (!hmCard) return;
      e.preventDefault();
      e.stopPropagation();
      cleanupActiveFreeCardOp();
      _activeFreeOp = {
        mode: 'hmResize',
        pointerId: e.pointerId,
        cardEl: hmCard,
        startX: e.clientX,
        startY: e.clientY,
        startHmW: hmCard.getBoundingClientRect().width,
        armed: false,
        started: false,
        holdTimer: null,
        holdTickTimer: null,
      };
      startFreeCardLongPress(_activeFreeOp, '調整上方報價卡寬度');
      return;
    }

    // 鎖定狀態下禁止拖曳移動卡片位置
    if (!state.layoutEditMode) return;

    // 3) 自由 2D 移動整張卡片（優先判斷 [data-free-move] 握把，需左鍵長壓 1 秒以上解鎖）
    let moveCardId = null;
    const moveEl = e.target.closest('[data-free-move]');
    if (moveEl) {
      moveCardId = moveEl.dataset.freeMove;
    } else {
      if (e.target.closest('[data-layout-exempt]')) return;
      const freeCard = e.target.closest('[data-free-card]');
      if (freeCard && !e.target.closest('[data-layout-item]')) {
        moveCardId = freeCard.dataset.freeCard;
      }
    }
    if (!moveCardId) return;

    const cardEl = document.getElementById(moveCardId);
    const stageEl = document.getElementById('freeCardStage');
    if (!cardEl || !stageEl || window.innerWidth < 1024) return;
    const sr = stageEl.getBoundingClientRect();
    if (sr.width < 100 || sr.height < 100) return;

    state.layoutRatios.freeCardRects = normalizeFreeCardRects(state.layoutRatios.freeCardRects);
    const origRect = { ...state.layoutRatios.freeCardRects[moveCardId] };
    e.preventDefault();
    e.stopPropagation();
    cleanupActiveFreeCardOp();
    const isTouchMove = e.pointerType === 'touch';
    _activeFreeOp = {
      mode: 'move',
      pointerId: e.pointerId,
      cardId: moveCardId,
      cardEl,
      startX: e.clientX,
      startY: e.clientY,
      stageW: sr.width,
      stageH: sr.height,
      stageRect: sr,
      cardRect: cardEl.getBoundingClientRect(),
      orig: origRect,
      armed: isTouchMove,
      started: isTouchMove,
      holdTimer: null,
      holdTickTimer: null,
    };
    if (isTouchMove) {
      bringFreeCardToFront(moveCardId);
      cardEl.classList.add('free-card-active');
      document.body.classList.add('layout-is-dragging');
      showResizeHud(`✋ 單指拖曳「${FREE_CARD_NAMES[moveCardId] || moveCardId}」`);
    } else {
      startFreeCardLongPress(_activeFreeOp, `移動${FREE_CARD_NAMES[moveCardId] || moveCardId}位置`);
    }
  }, true);

  window.addEventListener('pointermove', (e) => {
    const op = _activeFreeOp;
    if (!op) return;
    if (op.pointerId !== undefined && e.pointerId !== op.pointerId) return;
    const dx = e.clientX - op.startX;
    const dy = e.clientY - op.startY;

    if (!op.armed) {
      if ((e.pointerType === 'mouse' && e.buttons === 0) || Math.hypot(dx, dy) > 8) {
        cleanupActiveFreeCardOp();
      }
      return;
    }

    if (op.mode === 'hmResize') {
      const nextW = Math.max(360, Math.min(1600, Math.round(op.startHmW + dx)));
      state.layoutRatios.customCardSizes = state.layoutRatios.customCardSizes || {};
      state.layoutRatios.customCardSizes.headerMetricsCard = { widthPx: nextW };
      applyFreeCardRects();
      if (typeof applyHeaderFreeCoords === 'function' && state.headerFreeCoords) applyHeaderFreeCoords();
      showResizeHud(`報價卡寬度：${nextW}px`);
      return;
    }

    if (!op.started) {
      op.started = true;
      bringFreeCardToFront(op.cardId);
      op.cardEl.classList.add('free-card-active');
      document.body.classList.add('layout-is-dragging');
    }

    const rects = state.layoutRatios.freeCardRects;
    const otherIds = Object.keys(rects).filter(id => id !== op.cardId);
    const dxPct = (dx / op.stageW) * 100;
    const dyPct = (dy / op.stageH) * 100;
    const outOfStage = Boolean(op.stageRect && (
      e.clientX < op.stageRect.left - 18 ||
      e.clientX > op.stageRect.right + 18 ||
      e.clientY < op.stageRect.top - 18 ||
      e.clientY > op.stageRect.bottom + 18
    ));
    let gx = null, gy = null;

    if (op.mode === 'move') {
      let nx = Math.max(0, Math.min(100 - op.orig.w, op.orig.x + dxPct));
      let ny = Math.max(0, Math.min(100 - op.orig.h, op.orig.y + dyPct));
      const outOfRef = Boolean(e.altKey || outOfStage);
      let snappedMove = false;
      if (!outOfRef) {
        const xLeftTargets = [0];
        const xRightTargets = [100];
        const yTopTargets = [0];
        const yBottomTargets = [100];
        otherIds.forEach(oid => {
          const o = rects[oid];
          const oRight = Number((o.x + o.w).toFixed(2));
          const oBottom = Number((o.y + o.h).toFixed(2));
          xLeftTargets.push(o.x);
          xRightTargets.push(oRight);
          yTopTargets.push(o.y);
          yBottomTargets.push(oBottom);
          const nearY = Math.min(ny + op.orig.h, oBottom) - Math.max(ny, o.y) >= -4;
          if (nearY) {
            xLeftTargets.push(Number((oRight + FREE_GAP_X).toFixed(2)));
            xRightTargets.push(Number((o.x - FREE_GAP_X).toFixed(2)));
          }
          const nearX = Math.min(nx + op.orig.w, oRight) - Math.max(nx, o.x) >= -4;
          if (nearX) {
            yTopTargets.push(Number((oBottom + FREE_GAP_Y).toFixed(2)));
            yBottomTargets.push(Number((o.y - FREE_GAP_Y).toFixed(2)));
          }
        });
        const sxL = computeFreeSnap(nx, xLeftTargets, FREE_SNAP_TOL_X);
        const sxR = computeFreeSnap(nx + op.orig.w, xRightTargets, FREE_SNAP_TOL_X);
        if (sxL.guide !== null && (sxR.guide === null || sxL.dist <= sxR.dist)) {
          nx = Math.max(0, Math.min(100 - op.orig.w, sxL.val));
          gx = sxL.guide;
          snappedMove = true;
        } else if (sxR.guide !== null) {
          nx = Math.max(0, Math.min(100 - op.orig.w, sxR.val - op.orig.w));
          gx = sxR.guide;
          snappedMove = true;
        }
        const syT = computeFreeSnap(ny, yTopTargets, FREE_SNAP_TOL_Y);
        const syB = computeFreeSnap(ny + op.orig.h, yBottomTargets, FREE_SNAP_TOL_Y);
        if (syT.guide !== null && (syB.guide === null || syT.dist <= syB.dist)) {
          ny = Math.max(0, Math.min(100 - op.orig.h, syT.val));
          gy = syT.guide;
          snappedMove = true;
        } else if (syB.guide !== null) {
          ny = Math.max(0, Math.min(100 - op.orig.h, syB.val - op.orig.h));
          gy = syB.guide;
          snappedMove = true;
        }
      }
      rects[op.cardId].x = Number(nx.toFixed(2));
      rects[op.cardId].y = Number(ny.toFixed(2));
      showSnapGuides(gx, gy);
      applyFreeCardRects();
      const moveTag = outOfRef ? ' · 已離基準出框（自由移動）' : (snappedMove ? ' · 🧲 已自動吸附' : '');
      showResizeHud(`${FREE_CARD_NAMES[op.cardId] || op.cardId} · 位置 (${Math.round(rects[op.cardId].x)}%, ${Math.round(rects[op.cardId].y)}%)${moveTag}`);
      return;
    }

    if (op.mode === 'resize') {
      const minSize = 14;
      const origRight = op.orig.x + op.orig.w;
      const origBottom = op.orig.y + op.orig.h;
      let nx = op.orig.x, ny = op.orig.y, nw = op.orig.w, nh = op.orig.h;

      // 先還原原本貼靠連動的鄰居卡片位置，確保「離基準出框」時立刻乾淨脫離
      (op.coupledX || []).forEach(c => {
        if (rects[c.id] && op.origAll?.[c.id]) {
          rects[c.id].x = op.origAll[c.id].x;
          rects[c.id].w = op.origAll[c.id].w;
        }
      });
      (op.coupledY || []).forEach(c => {
        if (rects[c.id] && op.origAll?.[c.id]) {
          rects[c.id].y = op.origAll[c.id].y;
          rects[c.id].h = op.origAll[c.id].h;
        }
      });

      const outOfRefX = Boolean(e.altKey || outOfStage || (
        op.cardRect && (op.dir === 'e' || op.dir === 'w') &&
        (e.clientY < op.cardRect.top - 24 || e.clientY > op.cardRect.bottom + 24)
      ));
      const outOfRefY = Boolean(e.altKey || outOfStage || (
        op.cardRect && (op.dir === 'n' || op.dir === 's') &&
        (e.clientX < op.cardRect.left - 24 || e.clientX > op.cardRect.right + 24)
      ));
      const coupledXIds = new Set((op.coupledX || []).map(c => c.id));
      const coupledYIds = new Set((op.coupledY || []).map(c => c.id));
      let snappedResize = false;

      if (op.dir.includes('e')) {
        if (!outOfRefX && op.coupledX && op.coupledX.length) {
          const maxCoupledRight = Math.max(
            nx + minSize,
            Math.min(100, ...op.coupledX.map(c => c.origRight - minSize - FREE_GAP_X))
          );
          let right = Math.max(nx + minSize, Math.min(maxCoupledRight, origRight + dxPct));
          const nonCoupledRightTargets = [100];
          otherIds.forEach(oid => {
            if (coupledXIds.has(oid)) return;
            const o = op.origAll?.[oid] || rects[oid];
            nonCoupledRightTargets.push(Number((o.x - FREE_GAP_X).toFixed(2)), Number((o.x + o.w).toFixed(2)), o.x);
          });
          const sR = computeFreeSnap(right, nonCoupledRightTargets, FREE_SNAP_TOL_X);
          if (sR.guide !== null && sR.val - nx >= minSize && sR.val <= maxCoupledRight) {
            right = sR.val;
          }
          op.coupledX.forEach(c => {
            const targetX = Number((right + FREE_GAP_X).toFixed(2));
            if (rects[c.id]) {
              rects[c.id].x = targetX;
              rects[c.id].w = Number(Math.max(minSize, c.origRight - targetX).toFixed(2));
            }
          });
          nw = right - nx;
          gx = Number(right.toFixed(2));
          snappedResize = true;
        } else {
          let right = Math.max(nx + minSize, Math.min(100, origRight + dxPct));
          if (!outOfRefX) {
            const xTargetsR = [100];
            otherIds.forEach(oid => {
              const o = rects[oid];
              xTargetsR.push(Number((o.x - FREE_GAP_X).toFixed(2)), Number((o.x + o.w).toFixed(2)), o.x);
            });
            const sR = computeFreeSnap(right, xTargetsR, FREE_SNAP_TOL_X);
            if (sR.guide !== null && sR.val - nx >= minSize) {
              right = sR.val;
              gx = sR.guide;
              snappedResize = true;
            }
          }
          nw = right - nx;
        }
      }

      if (op.dir.includes('w')) {
        if (!outOfRefX && op.coupledX && op.coupledX.length) {
          const minCoupledLeft = Math.min(
            origRight - minSize,
            Math.max(0, ...op.coupledX.map(c => c.origLeft + minSize + FREE_GAP_X))
          );
          let left = Math.max(minCoupledLeft, Math.min(origRight - minSize, op.orig.x + dxPct));
          const nonCoupledLeftTargets = [0];
          otherIds.forEach(oid => {
            if (coupledXIds.has(oid)) return;
            const o = op.origAll?.[oid] || rects[oid];
            nonCoupledLeftTargets.push(Number((o.x + o.w + FREE_GAP_X).toFixed(2)), o.x, Number((o.x + o.w).toFixed(2)));
          });
          const sL = computeFreeSnap(left, nonCoupledLeftTargets, FREE_SNAP_TOL_X);
          if (sL.guide !== null && origRight - sL.val >= minSize && sL.val >= minCoupledLeft) {
            left = sL.val;
          }
          op.coupledX.forEach(c => {
            if (rects[c.id]) {
              rects[c.id].x = c.origLeft;
              rects[c.id].w = Number(Math.max(minSize, left - FREE_GAP_X - c.origLeft).toFixed(2));
            }
          });
          nx = left;
          nw = origRight - left;
          gx = Number(left.toFixed(2));
          snappedResize = true;
        } else {
          let left = Math.max(0, Math.min(origRight - minSize, op.orig.x + dxPct));
          if (!outOfRefX) {
            const xTargetsL = [0];
            otherIds.forEach(oid => {
              const o = rects[oid];
              xTargetsL.push(Number((o.x + o.w + FREE_GAP_X).toFixed(2)), o.x, Number((o.x + o.w).toFixed(2)));
            });
            const sL = computeFreeSnap(left, xTargetsL, FREE_SNAP_TOL_X);
            if (sL.guide !== null && origRight - sL.val >= minSize) {
              left = sL.val;
              gx = sL.guide;
              snappedResize = true;
            }
          }
          nx = left;
          nw = origRight - left;
        }
      }

      if (op.dir.includes('s')) {
        if (!outOfRefY && op.coupledY && op.coupledY.length) {
          const maxCoupledBottom = Math.max(
            ny + minSize,
            Math.min(100, ...op.coupledY.map(c => c.origBottom - minSize - FREE_GAP_Y))
          );
          let bottom = Math.max(ny + minSize, Math.min(maxCoupledBottom, origBottom + dyPct));
          const nonCoupledBottomTargets = [100];
          otherIds.forEach(oid => {
            if (coupledYIds.has(oid)) return;
            const o = op.origAll?.[oid] || rects[oid];
            nonCoupledBottomTargets.push(Number((o.y - FREE_GAP_Y).toFixed(2)), Number((o.y + o.h).toFixed(2)), o.y);
          });
          const sB = computeFreeSnap(bottom, nonCoupledBottomTargets, FREE_SNAP_TOL_Y);
          if (sB.guide !== null && sB.val - ny >= minSize && sB.val <= maxCoupledBottom) {
            bottom = sB.val;
          }
          op.coupledY.forEach(c => {
            const targetY = Number((bottom + FREE_GAP_Y).toFixed(2));
            if (rects[c.id]) {
              rects[c.id].y = targetY;
              rects[c.id].h = Number(Math.max(minSize, c.origBottom - targetY).toFixed(2));
            }
          });
          nh = bottom - ny;
          gy = Number(bottom.toFixed(2));
          snappedResize = true;
        } else {
          let bottom = Math.max(ny + minSize, Math.min(100, origBottom + dyPct));
          if (!outOfRefY) {
            const yTargetsB = [100];
            otherIds.forEach(oid => {
              const o = rects[oid];
              yTargetsB.push(Number((o.y - FREE_GAP_Y).toFixed(2)), Number((o.y + o.h).toFixed(2)), o.y);
            });
            const sB = computeFreeSnap(bottom, yTargetsB, FREE_SNAP_TOL_Y);
            if (sB.guide !== null && sB.val - ny >= minSize) {
              bottom = sB.val;
              gy = sB.guide;
              snappedResize = true;
            }
          }
          nh = bottom - ny;
        }
      }

      if (op.dir.includes('n')) {
        if (!outOfRefY && op.coupledY && op.coupledY.length) {
          const minCoupledTop = Math.min(
            origBottom - minSize,
            Math.max(0, ...op.coupledY.map(c => c.origTop + minSize + FREE_GAP_Y))
          );
          let top = Math.max(minCoupledTop, Math.min(origBottom - minSize, op.orig.y + dyPct));
          const nonCoupledTopTargets = [0];
          otherIds.forEach(oid => {
            if (coupledYIds.has(oid)) return;
            const o = op.origAll?.[oid] || rects[oid];
            nonCoupledTopTargets.push(Number((o.y + o.h + FREE_GAP_Y).toFixed(2)), o.y, Number((o.y + o.h).toFixed(2)));
          });
          const sT = computeFreeSnap(top, nonCoupledTopTargets, FREE_SNAP_TOL_Y);
          if (sT.guide !== null && origBottom - sT.val >= minSize && sT.val >= minCoupledTop) {
            top = sT.val;
          }
          op.coupledY.forEach(c => {
            if (rects[c.id]) {
              rects[c.id].y = c.origTop;
              rects[c.id].h = Number(Math.max(minSize, top - FREE_GAP_Y - c.origTop).toFixed(2));
            }
          });
          ny = top;
          nh = origBottom - top;
          gy = Number(top.toFixed(2));
          snappedResize = true;
        } else {
          let top = Math.max(0, Math.min(origBottom - minSize, op.orig.y + dyPct));
          if (!outOfRefY) {
            const yTargetsT = [0];
            otherIds.forEach(oid => {
              const o = rects[oid];
              yTargetsT.push(Number((o.y + o.h + FREE_GAP_Y).toFixed(2)), o.y, Number((o.y + o.h).toFixed(2)));
            });
            const sT = computeFreeSnap(top, yTargetsT, FREE_SNAP_TOL_Y);
            if (sT.guide !== null && origBottom - sT.val >= minSize) {
              top = sT.val;
              gy = sT.guide;
              snappedResize = true;
            }
          }
          ny = top;
          nh = origBottom - top;
        }
      }

      rects[op.cardId].x = Number(nx.toFixed(2));
      rects[op.cardId].y = Number(ny.toFixed(2));
      rects[op.cardId].w = Number(nw.toFixed(2));
      rects[op.cardId].h = Number(nh.toFixed(2));
      showSnapGuides(gx, gy);
      applyFreeCardRects();
      scheduleChartsRedraw();
      const detachedAxis = (op.dir.includes('e') || op.dir.includes('w')) ? outOfRefX : outOfRefY;
      const resTag = detachedAxis ? ' · 已離基準出框（自由調整）' : (snappedResize ? ' · 🧲 已自動吸附' : '');
      showResizeHud(`${FREE_CARD_NAMES[op.cardId] || op.cardId} · 大小 ${Math.round(nw)}% × ${Math.round(nh)}%${resTag}`);
    }
  });

  const finishFreeOp = (e) => {
    const op = _activeFreeOp;
    if (!op) return;
    if (e && op.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== op.pointerId) return;
    const hadChanges = op.started;
    cleanupActiveFreeCardOp();
    if (hadChanges) {
      localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
      requestAnimationFrame(() => renderAllCharts());
    }
  };

  window.addEventListener('pointerup', finishFreeOp);
  window.addEventListener('pointercancel', finishFreeOp);
  window.addEventListener('blur', cleanupActiveFreeCardOp);
  window.addEventListener('contextmenu', (e) => {
    if (_activeFreeOp && !_activeFreeOp.armed) {
      e.preventDefault();
      cleanupActiveFreeCardOp();
    }
  }, true);

  let _foldResizeTimer = null;
  let _lastLayoutW = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(_foldResizeTimer);
    _foldResizeTimer = setTimeout(() => {
      const curW = window.innerWidth;
      if (Math.abs(curW - _lastLayoutW) < 4) return;
      _lastLayoutW = curW;
      applyFreeCardRects();
      applyHeaderFreeCoords();
      if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
      if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
      if (typeof refreshBestMaBadgeLayout === 'function') refreshBestMaBadgeLayout();
      requestAnimationFrame(() => renderAllCharts());
    }, 90);
  });
}

// ==================== 元件自由左鍵拖曳換位與位置鎖定開關 ====================
const DEFAULT_WIDGET_LAYOUT_ORDERS = {};
let _activeWidgetDrag = null;
let _widgetDragSystemInited = false;

function captureHeaderFreeCoordsFromDOM() {
  const zoneEl = document.getElementById('headerLayoutZone');
  if (!zoneEl) return null;
  const zr = zoneEl.getBoundingClientRect();
  const map = { _savedZoneW: Math.round(zr.width || zoneEl.clientWidth || 1280) };
  Array.from(zoneEl.children)
    .filter(el => el.matches('[data-layout-item]'))
    .forEach((el, idx) => {
      const id = el.dataset.layoutItem;
      if (!id) return;
      const r = el.getBoundingClientRect();
      map[id] = {
        x: Math.max(0, Math.round(r.left - zr.left)),
        y: Math.max(0, Math.round(r.top - zr.top)),
        z: idx + 1,
      };
    });
  state.headerFreeCoords = map;
  return map;
}

function bringHeaderItemToFront(itemId) {
  const coords = state.headerFreeCoords;
  if (!coords || !coords[itemId]) return;
  const ids = Object.keys(coords).sort((a, b) => (coords[a].z || 1) - (coords[b].z || 1));
  let z = 1;
  ids.forEach(id => {
    if (id !== itemId) coords[id].z = z++;
  });
  coords[itemId].z = z;
  const zoneEl = document.getElementById('headerLayoutZone');
  if (!zoneEl) return;
  Array.from(zoneEl.children)
    .filter(el => el.matches('[data-layout-item]'))
    .forEach(el => {
      const id = el.dataset.layoutItem;
      if (id && coords[id]) el.style.zIndex = String(coords[id].z || 1);
    });
}

function applyHeaderFreeCoords() {
  const zoneEl = document.getElementById('headerLayoutZone');
  if (!zoneEl) return;
  const items = Array.from(zoneEl.children).filter(el => el.matches('[data-layout-item]'));
  const coords = state.headerFreeCoords;
  const profile = getDeviceLayoutProfile();
  const clearFreeMode = () => {
    zoneEl.classList.remove('header-free-mode', 'header-scaled-fit');
    delete zoneEl.dataset.hdrScale;
    zoneEl.style.height = '';
    zoneEl.style.width = '';
    zoneEl.style.transform = '';
    zoneEl.style.transformOrigin = '';
    zoneEl.style.marginBottom = '';
    zoneEl.style.marginRight = '';
    items.forEach(el => {
      el.style.left = '';
      el.style.top = '';
      el.style.zIndex = '';
    });
  };
  const validItemKeys = coords && typeof coords === 'object'
    ? Object.keys(coords).filter(k => !k.startsWith('_') && coords[k] && typeof coords[k] === 'object')
    : [];
  // 手機／平板螢幕（含微軟 Surface Pro 觸控平板）一律採用自動流式換行排版，確保所有頂部卡片與懸浮徽章永不堆疊重疊
  if ((profile !== 'desktop' && !state.layoutEditMode) || !validItemKeys.length) {
    clearFreeMode();
    if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
    if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
    if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
    if (typeof refreshBestMaBadgeLayout === 'function') refreshBestMaBadgeLayout();
    return;
  }

  // 先清除前次等比縮放，取得外層實際可用寬度
  zoneEl.classList.remove('header-scaled-fit');
  zoneEl.style.width = '';
  zoneEl.style.transform = '';
  zoneEl.style.transformOrigin = '';
  zoneEl.style.marginBottom = '';
  zoneEl.style.marginRight = '';
  zoneEl.classList.add('header-free-mode');
  const availW = zoneEl.parentElement
    ? Math.max(320, Math.round(zoneEl.parentElement.clientWidth - 8))
    : (zoneEl.clientWidth || zoneEl.getBoundingClientRect().width);
  const savedZoneW = Number(coords._savedZoneW || 0);
  const isActivelyDraggingHdr = Boolean(_activeWidgetDrag && _activeWidgetDrag.isFreeHeader && _activeWidgetDrag.started);

  // 若在桌機較窄容器（例如 XQ「自訂內容」內嵌瀏覽器 1150~1550px）開啟原本在 1910px 存檔的頂部排版：
  // 採用「基準寬度 + 等比縮放 (transform: scale)」完整保持原設定的 2 排精準構圖與相對位置，絕不打散折行；
  // 解鎖調整懸浮卡片時亦維持相同縮放比例，避免按「完成鎖定」瞬間版面跳動跑位！
  const useScaledFit = !isActivelyDraggingHdr && savedZoneW >= 1000 && availW < (savedZoneW - 16);
  const layoutW = useScaledFit ? savedZoneW : availW;
  const hdrScale = useScaledFit ? Math.max(0.5, Math.min(1, availW / savedZoneW)) : 1;
  if (useScaledFit) {
    zoneEl.classList.add('header-scaled-fit');
    zoneEl.style.width = `${layoutW}px`;
  }

  let maxBottom = 40;
  let nextZ = Math.max(1, ...validItemKeys.map(k => Number(coords[k]?.z || 1))) + 1;

  items.forEach(el => {
    const id = el.dataset.layoutItem;
    if (!id) return;
    let pos = coords[id];
    if (!pos || typeof pos !== 'object' || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) {
      if (id === 'hdr-best-ma') {
        const legacyBm = state.flagshipCfg?.bestMaBadgePos;
        const stockPos = coords['hdr-stock'];
        const initX = (legacyBm && Number.isFinite(Number(legacyBm.hdrBaseDx)))
          ? Math.max(0, Math.round(Number(legacyBm.hdrBaseDx)))
          : (stockPos ? Math.max(0, Math.round(Number(stockPos.x) || 172)) : 172);
        const initY = (legacyBm && Number.isFinite(Number(legacyBm.hdrBaseY)))
          ? Math.max(0, Math.round(Number(legacyBm.hdrBaseY)))
          : (stockPos ? Math.max(0, Math.round((Number(stockPos.y) || 0) + 52)) : 52);
        pos = { x: initX, y: initY, z: nextZ++ };
      } else if (id === 'hdr-auth-user') {
        const initW = el.offsetWidth || 235;
        pos = { x: Math.max(0, Math.round(layoutW - initW - 12)), y: 2, z: nextZ++ };
      } else {
        pos = { x: 0, y: Math.round(maxBottom), z: nextZ++ };
      }
      coords[id] = pos;
    }
    const w = el.offsetWidth || 0;
    const h = el.offsetHeight || 0;
    const rawX = Math.round(Number(pos.x));
    const maxX = Math.max(0, Math.round(layoutW - w));
    const x = Math.max(0, Math.min(maxX, rawX));
    const y = Math.max(0, Math.min(320, Math.round(Number(pos.y))));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.zIndex = String(Math.max(1, Math.round(Number(pos.z) || 1)));
    maxBottom = Math.max(maxBottom, y + h);
  });

  const rawH = Math.max(40, Math.ceil(maxBottom + 4));
  zoneEl.style.height = `${rawH}px`;
  zoneEl.dataset.hdrScale = String(Number(hdrScale.toFixed(4)));
  if (useScaledFit && hdrScale < 0.995) {
    zoneEl.style.transformOrigin = 'top left';
    zoneEl.style.transform = `scale(${hdrScale.toFixed(4)})`;
    zoneEl.style.marginBottom = `-${Math.round(rawH * (1 - hdrScale))}px`;
    zoneEl.style.marginRight = `-${Math.round(layoutW * (1 - hdrScale))}px`;
  }
  if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
  if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
  if (typeof updateVersionInfoBadgeUI === 'function') updateVersionInfoBadgeUI();
  if (typeof refreshBestMaBadgeLayout === 'function') refreshBestMaBadgeLayout();
}

function captureDefaultWidgetLayoutOrders() {
  document.querySelectorAll('[data-layout-zone]').forEach(zoneEl => {
    const zoneName = zoneEl.dataset.layoutZone;
    if (!zoneName || DEFAULT_WIDGET_LAYOUT_ORDERS[zoneName]) return;
    const ids = Array.from(zoneEl.children)
      .filter(el => el.matches('[data-layout-item]'))
      .map(el => el.dataset.layoutItem)
      .filter(Boolean);
    if (ids.length) DEFAULT_WIDGET_LAYOUT_ORDERS[zoneName] = ids;
  });
}

function updateMainChartFullscreenUI() {
  const active = Boolean(state.mainChartFullscreen);
  document.body.classList.toggle('main-chart-fullscreen', active);
  const btn = document.getElementById('mainChartFullscreenBtn');
  const icon = document.getElementById('mainChartFsIcon');
  const label = document.getElementById('mainChartFsLabel');
  if (btn) {
    btn.className = active
      ? 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-400/75 bg-amber-500/20 hover:bg-amber-500/30 text-[11px] font-semibold text-amber-200 transition-colors cursor-pointer whitespace-nowrap select-none active:scale-[0.97]'
      : 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-sky-500/45 bg-[#0b0e14] hover:bg-slate-800 hover:border-sky-400 text-[11px] font-medium text-sky-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap select-none active:scale-[0.97]';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.title = active
      ? '恢復原始預設畫面（原框 · 快捷鍵 Esc）'
      : '主圖卡片以全畫面顯示（全框）';
  }
  if (icon) {
    icon.innerHTML = active
      ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5"></path>'
      : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 9V4h5m11 5V4h-5M4 15v5h5m11-5v5h-5"></path>';
  }
  if (label) {
    label.textContent = active ? '原框' : '全框';
  }
}

function toggleMainChartFullscreen(forceState) {
  const next = (typeof forceState === 'boolean') ? forceState : !state.mainChartFullscreen;
  if (next === Boolean(state.mainChartFullscreen)) return;
  if (next && state.layoutEditMode && typeof toggleLayoutEditMode === 'function') {
    toggleLayoutEditMode(false);
  }
  state.mainChartFullscreen = next;
  updateMainChartFullscreenUI();
  if (typeof updateHeaderAndSidePanels === 'function') {
    updateHeaderAndSidePanels();
  }
  requestAnimationFrame(() => {
    if (next) {
      if (typeof renderMainFinancialChart === 'function') renderMainFinancialChart();
    } else {
      if (typeof applyFreeCardRects === 'function') applyFreeCardRects();
      if (typeof renderAllCharts === 'function') renderAllCharts();
    }
  });
}

function updateLayoutLockUI() {
  const isEdit = Boolean(state.layoutEditMode);
  document.body.classList.toggle('layout-edit-mode', isEdit);
  const toggleBtn = document.getElementById('layoutEditToggleBtn');
  const lockIcon = document.getElementById('layoutLockIcon');
  const lockLabel = document.getElementById('layoutLockLabel');
  const banner = document.getElementById('layoutEditBanner');

  if (toggleBtn) {
    toggleBtn.className = isEdit
      ? 'min-w-[84px] justify-center inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-400/80 bg-amber-500/20 hover:bg-amber-500/30 text-[11px] font-bold text-amber-200 transition-colors cursor-pointer whitespace-nowrap select-none shadow-sm'
      : 'min-w-[84px] justify-center inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-terminal-bg/90 hover:border-slate-500 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap select-none';
  }
  if (lockIcon) {
    lockIcon.className = isEdit ? 'w-3.5 h-3.5 text-amber-300 shrink-0' : 'w-3.5 h-3.5 text-slate-400 shrink-0';
    lockIcon.innerHTML = isEdit
      ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z"></path>'
      : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"></path>';
  }
  if (lockLabel) lockLabel.textContent = isEdit ? '完成鎖定' : '版面鎖定';
  if (banner) banner.classList.toggle('hidden', !isEdit);
  if (typeof applyLayoutLockBtnPos === 'function') {
    applyLayoutLockBtnPos();
  }
  if (typeof refreshBestMaBadgeLayout === 'function') {
    refreshBestMaBadgeLayout();
  }
}

const LOCK_BTN_POS_KEY = 'dashboard_lock_btn_pos_v1';
let _lockBtnDragInited = false;
let _suppressLockBtnClickUntil = 0;

function loadLayoutLockBtnPos() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCK_BTN_POS_KEY) || 'null');
    if (raw && typeof raw === 'object' && Number.isFinite(Number(raw.rx)) && Number.isFinite(Number(raw.ry))) {
      return raw;
    }
  } catch (_e) {}
  return null;
}

function saveLayoutLockBtnPos(pos) {
  if (pos) localStorage.setItem(LOCK_BTN_POS_KEY, JSON.stringify(pos));
  else localStorage.removeItem(LOCK_BTN_POS_KEY);
  if (typeof scheduleSyncSettingsToBridge === 'function') {
    scheduleSyncSettingsToBridge(false);
  }
}

function applyLayoutLockBtnPos() {
  const btn = document.getElementById('layoutEditToggleBtn');
  const home = document.getElementById('layoutLockBtnHome');
  if (!btn) return;
  const pos = loadLayoutLockBtnPos();
  const hdrZone = document.getElementById('headerLayoutZone');
  const isHdrFreeMode = Boolean(hdrZone && hdrZone.classList.contains('header-free-mode'));
  const useFloating = Boolean(pos && (state.layoutEditMode || (window.innerWidth >= 1024 && isHdrFreeMode)));
  if (useFloating) {
    if (btn.parentElement !== document.body) {
      document.body.appendChild(btn);
    }
    btn.classList.add('fixed', 'z-[95]', 'shadow-xl');
    const bw = Math.max(84, btn.offsetWidth || 96);
    const bh = Math.max(24, btn.offsetHeight || 28);
    const resolved = resolveFloatingBadgeCoords(pos, bw, bh);
    btn.style.left = `${resolved.x}px`;
    btn.style.top = `${resolved.y}px`;
    if (resolved.scale && resolved.scale < 0.995) {
      btn.style.transformOrigin = 'top left';
      btn.style.transform = `scale(${resolved.scale.toFixed(4)})`;
    } else {
      btn.style.transformOrigin = '';
      btn.style.transform = '';
    }
    btn.title = state.layoutEditMode
      ? '點擊鎖定版面 · 按住左鍵拖曳可自由移動此按鈕 · 雙擊還原右上預設位置'
      : '點擊解鎖版面 · 左鍵長壓約 0.3 秒可自由移動此按鈕 · 雙擊還原右上預設位置';
  } else {
    btn.classList.remove('fixed', 'z-[95]', 'shadow-xl');
    btn.style.left = '';
    btn.style.top = '';
    btn.style.transformOrigin = '';
    btn.style.transform = '';
    if (home && btn.parentElement !== home) {
      home.appendChild(btn);
    }
    btn.title = state.layoutEditMode
      ? '點擊鎖定版面 · 按住左鍵拖曳可自由移動此按鈕'
      : '點擊解鎖版面（自由移動卡片與選單） · 左鍵長壓約 0.3 秒可自由移動此按鈕';
  }
}

function initLayoutLockBtnDrag() {
  if (_lockBtnDragInited) return;
  const btn = document.getElementById('layoutEditToggleBtn');
  if (!btn) return;
  _lockBtnDragInited = true;

  const LONG_PRESS_MS = 240;
  let drag = null;
  btn.style.touchAction = 'manipulation';

  const clearHold = () => {
    if (drag && drag.holdTimer) {
      clearTimeout(drag.holdTimer);
      drag.holdTimer = null;
    }
  };

  const placeAt = (leftPx, topPx) => {
    const rect = btn.getBoundingClientRect();
    const bw = Math.max(84, rect.width || 96);
    const bh = Math.max(24, rect.height || 28);
    const encoded = encodeFloatingBadgePos(leftPx, topPx, bw, bh);
    btn.style.left = `${encoded.x}px`;
    btn.style.top = `${encoded.y}px`;
    return encoded;
  };

  const armDrag = () => {
    if (!drag || drag.armed) return;
    clearHold();
    drag.armed = true;
    try { btn.setPointerCapture(drag.pointerId); } catch (_err) {}
    if (btn.parentElement !== document.body) {
      document.body.appendChild(btn);
    }
    btn.classList.remove('scale-95');
    btn.classList.add('fixed', 'z-[95]', 'shadow-xl', 'ring-2', 'ring-amber-400/75', 'cursor-grabbing');
    placeAt(drag.origLeft, drag.origTop);
    if (typeof showResizeHud === 'function') {
      showResizeHud('拖曳自由移動「版面鎖定」按鈕 · 放開固定位置');
    }
  };

  btn.addEventListener('click', (e) => {
    if (Date.now() < _suppressLockBtnClickUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    if (window.innerWidth < 1024) return;
    clearHold();
    const rect = btn.getBoundingClientRect();
    const pointerId = e.pointerId;
    btn.classList.add('scale-95');
    drag = {
      pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      immediateOnMove: Boolean(state.layoutEditMode),
      armed: false,
      moved: false,
      lastNorm: null,
      holdTimer: null,
    };
    drag.holdTimer = setTimeout(() => {
      if (!drag || drag.pointerId !== pointerId) return;
      armDrag();
    }, LONG_PRESS_MS);
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.armed) {
      if (drag.immediateOnMove && Math.hypot(dx, dy) >= 6) {
        armDrag();
      } else if (Math.hypot(dx, dy) > 8) {
        clearHold();
        btn.classList.remove('scale-95');
        drag = null;
        return;
      } else {
        return;
      }
    }
    e.preventDefault();
    if (!drag.moved && Math.hypot(dx, dy) >= 2) drag.moved = true;
    drag.lastNorm = placeAt(drag.origLeft + dx, drag.origTop + dy);
  }, { passive: false });

  const endLockDrag = (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    clearHold();
    const wasArmed = drag.armed;
    const wasMoved = drag.moved;
    const norm = drag.lastNorm;
    const pid = drag.pointerId;
    drag = null;
    try { btn.releasePointerCapture(pid); } catch (_err) {}
    btn.classList.remove('scale-95', 'ring-2', 'ring-amber-400/75', 'cursor-grabbing');
    if (wasArmed && typeof hideResizeHud === 'function') hideResizeHud(450);
    if (wasArmed) {
      // 剛長壓或拖曳放開時抑制 click，避免誤切換鎖定狀態
      _suppressLockBtnClickUntil = Date.now() + 260;
    }
    if (wasArmed && wasMoved && norm) {
      saveLayoutLockBtnPos(norm);
      applyLayoutLockBtnPos();
    } else if (wasArmed && !wasMoved) {
      applyLayoutLockBtnPos();
    }
  };

  window.addEventListener('pointerup', endLockDrag);
  window.addEventListener('pointercancel', endLockDrag);

  btn.addEventListener('dblclick', (e) => {
    if (!loadLayoutLockBtnPos()) return;
    e.preventDefault();
    e.stopPropagation();
    _suppressLockBtnClickUntil = Date.now() + 260;
    saveLayoutLockBtnPos(null);
    applyLayoutLockBtnPos();
    if (typeof showActionToast === 'function') {
      showActionToast('已將「版面鎖定」按鈕還原至右上預設位置');
    }
  });

  applyLayoutLockBtnPos();
}

function cleanupActiveWidgetDrag() {
  if (!_activeWidgetDrag) return;
  if (_activeWidgetDrag.ghostEl && _activeWidgetDrag.ghostEl.parentNode) {
    _activeWidgetDrag.ghostEl.parentNode.removeChild(_activeWidgetDrag.ghostEl);
  }
  if (_activeWidgetDrag.itemEl) {
    _activeWidgetDrag.itemEl.classList.remove('layout-dragging', 'header-item-dragging');
  }
  if (_activeWidgetDrag.dropTargetEl) {
    _activeWidgetDrag.dropTargetEl.classList.remove('layout-drop-before', 'layout-drop-after');
  }
  document.body.classList.remove('layout-is-dragging');
  if (_activeWidgetDrag.isFreeHeader) hideResizeHud(500);
  _activeWidgetDrag = null;
}

function toggleLayoutEditMode(forceState) {
  const next = (typeof forceState === 'boolean') ? forceState : !state.layoutEditMode;
  state.layoutEditMode = next;
  if (next) {
    const searchBox = document.getElementById('marketSearchResults');
    if (searchBox) searchBox.classList.add('hidden');
    if (typeof toggleWatchlistPanel === 'function') toggleWatchlistPanel(false);
    if (typeof toggleResetPresetMenu === 'function') toggleResetPresetMenu(false);
    if (typeof closeStockContextMenu === 'function') closeStockContextMenu();
  } else {
    cleanupActiveWidgetDrag();
    cleanupActiveFreeCardOp();
    try {
      if (state.layoutRatios) {
        state.layoutRatios.freeCardRects = normalizeFreeCardRects(state.layoutRatios.freeCardRects);
        localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
      }
      if (state.widgetLayoutOrders) {
        localStorage.setItem('dashboard_widget_layout_v1', JSON.stringify(state.widgetLayoutOrders));
      }
      if (state.headerFreeCoords) {
        const zEl = document.getElementById('headerLayoutZone');
        const zw = zEl ? Math.round(zEl.clientWidth || zEl.getBoundingClientRect().width || 0) : 0;
        if (zw >= 1000) state.headerFreeCoords._savedZoneW = zw;
        localStorage.setItem('dashboard_header_free_pos_v1', JSON.stringify(state.headerFreeCoords));
      }
      if (state.tradeSignalBadgeCfg) {
        if (state.tradeSignalBadgeCfg.pos && window.innerWidth >= 1024) {
          state.tradeSignalBadgeCfg.pos.savedW = window.innerWidth;
          state.tradeSignalBadgeCfg.pos.savedH = window.innerHeight;
        }
        localStorage.setItem('trade_signal_badge_cfg_v1', JSON.stringify(state.tradeSignalBadgeCfg));
      }
      if (state.versionInfoBadgeCfg) {
        if (state.versionInfoBadgeCfg.pos && window.innerWidth >= 1024) {
          state.versionInfoBadgeCfg.pos.savedW = window.innerWidth;
          state.versionInfoBadgeCfg.pos.savedH = window.innerHeight;
        }
        localStorage.setItem('version_info_badge_cfg_v1', JSON.stringify(state.versionInfoBadgeCfg));
      }
      scheduleSyncSettingsToBridge(true);
    } catch (_e) {}
  }
  updateLayoutLockUI();
  applyFreeCardRects();
  applyHeaderFreeCoords();
  requestAnimationFrame(() => renderAllCharts());
  if (typeof showActionToast === 'function') {
    showActionToast(next ? '已開啟自由調整：左鍵拖曳任一卡片移動位置、四邊角獨立縮放，或拖曳選單換順序' : '位置已鎖定（鎖定時仍可拖曳各卡片邊角自由調整大小）');
  }
}

function applyZoneOrder(zoneEl, orderArr) {
  if (!zoneEl || !Array.isArray(orderArr) || !orderArr.length) return;
  const zoneName = zoneEl.dataset.layoutZone;
  const allChildren = Array.from(zoneEl.children);
  const itemChildren = allChildren.filter(el => el.matches('[data-layout-item]'));
  const byId = new Map(itemChildren.map(el => [el.dataset.layoutItem, el]));

  const finalIds = [];
  const seen = new Set();
  orderArr.forEach(id => {
    if (id && byId.has(id) && !seen.has(id)) {
      seen.add(id);
      finalIds.push(id);
    }
  });
  const fallback = DEFAULT_WIDGET_LAYOUT_ORDERS[zoneName] || itemChildren.map(el => el.dataset.layoutItem);
  fallback.forEach(id => {
    if (id && byId.has(id) && !seen.has(id)) {
      seen.add(id);
      finalIds.push(id);
    }
  });

  const leadingNonItems = allChildren.filter(el => !el.matches('[data-layout-item]') && !el.hasAttribute('data-layout-exempt'));
  const trailingExempt = allChildren.filter(el => !el.matches('[data-layout-item]') && el.hasAttribute('data-layout-exempt'));
  const seq = [
    ...leadingNonItems,
    ...finalIds.map(id => byId.get(id)).filter(Boolean),
    ...trailingExempt,
  ];
  seq.forEach(node => zoneEl.appendChild(node));
}

function applyAllWidgetLayoutOrders() {
  captureDefaultWidgetLayoutOrders();
  const hmOrd = state.widgetLayoutOrders?.headerMetrics;
  if (Array.isArray(hmOrd) && (!hmOrd.includes('hm-close') || !hmOrd.includes('hm-chg'))) {
    delete state.widgetLayoutOrders.headerMetrics;
    localStorage.setItem('dashboard_widget_layout_v1', JSON.stringify(state.widgetLayoutOrders));
  }
  document.querySelectorAll('[data-layout-zone]').forEach(zoneEl => {
    const z = zoneEl.dataset.layoutZone;
    const order = state.widgetLayoutOrders?.[z];
    if (Array.isArray(order) && order.length) applyZoneOrder(zoneEl, order);
  });
}

function resetWidgetLayoutOrders() {
  captureDefaultWidgetLayoutOrders();
  state.widgetLayoutOrders = {};
  localStorage.setItem('dashboard_widget_layout_v1', '{}');
  state.headerFreeCoords = null;
  localStorage.removeItem('dashboard_header_free_pos_v1');
  if (typeof saveLayoutLockBtnPos === 'function') saveLayoutLockBtnPos(null);
  if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
  if (state.bridgeUrl) scheduleSyncSettingsToBridge(false);
  applyHeaderFreeCoords();
  document.querySelectorAll('[data-layout-zone]').forEach(zoneEl => {
    const z = zoneEl.dataset.layoutZone;
    if (DEFAULT_WIDGET_LAYOUT_ORDERS[z]) applyZoneOrder(zoneEl, DEFAULT_WIDGET_LAYOUT_ORDERS[z]);
  });
  if (state.layoutRatios) {
    state.layoutRatios.freeCardRects = normalizeFreeCardRects(DEFAULT_FREE_CARD_RECTS);
    localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
  }
  applyFreeCardRects();
  requestAnimationFrame(() => renderAllCharts());
  if (typeof showActionToast === 'function') {
    showActionToast('已還原所有元件與卡片預設位置');
  }
}

function initWidgetLayoutDragSystem() {
  if (_widgetDragSystemInited) return;
  _widgetDragSystemInited = true;
  initLayoutLockBtnDrag();

  // 編輯模式開啟時攔截非豁免元件的誤觸 click，鎖定後完全放行
  document.addEventListener('click', (e) => {
    if (!state.layoutEditMode) return;
    if (e.target.closest('[data-layout-exempt]')) return;
    if (e.target.closest('[data-layout-item]') || e.target.closest('[data-layout-grip]') || e.target.closest('[data-free-card]') || e.target.closest('[data-free-move]')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  document.addEventListener('pointerdown', (e) => {
    if (!state.layoutEditMode || e.button !== 0) return;
    if (e.target.closest('[data-layout-exempt]')) return;

    let itemEl = null;
    const gripEl = e.target.closest('[data-layout-grip]');
    if (gripEl) {
      const targetId = gripEl.dataset.layoutGrip;
      itemEl = targetId ? gripEl.closest(`[data-layout-item="${targetId}"]`) : gripEl.closest('[data-layout-item]');
    } else {
      const hitItem = e.target.closest('[data-layout-item]');
      if (hitItem && (hitItem.dataset.layoutGripOnly !== 'true' || (hitItem.id === 'headerMetricsCard' && window.innerWidth >= 1024))) {
        itemEl = hitItem;
      }
    }
    if (!itemEl) return;

    const zoneEl = itemEl.parentElement?.closest('[data-layout-zone]');
    if (!zoneEl || !zoneEl.dataset.layoutZone) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = itemEl.getBoundingClientRect();
    const isFreeHeader = zoneEl.dataset.layoutZone === 'headerMain' && getDeviceLayoutProfile() === 'desktop';
    _activeWidgetDrag = {
      pointerId: e.pointerId,
      zoneEl,
      zoneName: zoneEl.dataset.layoutZone,
      axis: zoneEl.dataset.layoutAxis === 'y' ? 'y' : 'x',
      isFreeHeader,
      itemEl,
      itemId: itemEl.dataset.layoutItem,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      origX: 0,
      origY: 0,
      zoneW: zoneEl.clientWidth || zoneEl.getBoundingClientRect().width,
      started: false,
      ghostEl: null,
      dropTargetEl: null,
      dropPlace: null,
    };
  }, true);

  window.addEventListener('pointermove', (e) => {
    const drag = _activeWidgetDrag;
    if (!drag) return;
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);

    if (drag.isFreeHeader) {
      if (!drag.started) {
        if (dist < 4) return;
        drag.started = true;
        if (!state.headerFreeCoords || !Object.keys(state.headerFreeCoords).length) {
          captureHeaderFreeCoordsFromDOM();
          applyHeaderFreeCoords();
        }
        const curPos = state.headerFreeCoords[drag.itemId] || { x: 0, y: 0, z: 1 };
        drag.origX = Number(curPos.x) || 0;
        drag.origY = Number(curPos.y) || 0;
        drag.zoneW = drag.zoneEl.clientWidth || drag.zoneEl.getBoundingClientRect().width;
        bringHeaderItemToFront(drag.itemId);
        drag.itemEl.classList.add('header-item-dragging');
        document.body.classList.add('layout-is-dragging');
      }
      const maxX = Math.max(0, Math.round(drag.zoneW - drag.itemEl.offsetWidth));
      const nx = Math.max(0, Math.min(maxX, Math.round(drag.origX + (e.clientX - drag.startX))));
      const ny = Math.max(0, Math.min(320, Math.round(drag.origY + (e.clientY - drag.startY))));
      state.headerFreeCoords[drag.itemId].x = nx;
      state.headerFreeCoords[drag.itemId].y = ny;
      applyHeaderFreeCoords();
      showResizeHud(`自由定位：(${nx}px, ${ny}px)`);
      return;
    }

    if (!drag.started) {
      if (dist < 4) return;
      drag.started = true;
      document.body.classList.add('layout-is-dragging');
      drag.itemEl.classList.add('layout-dragging');

      const ghost = drag.itemEl.cloneNode(true);
      ghost.removeAttribute('id');
      ghost.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
      ghost.classList.remove('layout-dragging');
      ghost.classList.add('layout-drag-ghost');
      ghost.style.width = `${Math.max(24, Math.round(drag.width))}px`;
      ghost.style.height = `${Math.max(20, Math.round(drag.height))}px`;
      ghost.style.maxHeight = '140px';
      ghost.style.overflow = 'hidden';
      ghost.style.transform = `translate3d(${Math.round(e.clientX - drag.offsetX)}px, ${Math.round(e.clientY - drag.offsetY)}px, 0) scale(1.02)`;
      document.body.appendChild(ghost);
      drag.ghostEl = ghost;
    }

    if (drag.ghostEl) {
      drag.ghostEl.style.transform = `translate3d(${Math.round(e.clientX - drag.offsetX)}px, ${Math.round(e.clientY - drag.offsetY)}px, 0) scale(1.02)`;
    }

    if (drag.dropTargetEl) {
      drag.dropTargetEl.classList.remove('layout-drop-before', 'layout-drop-after');
      drag.dropTargetEl = null;
      drag.dropPlace = null;
    }

    const siblings = Array.from(drag.zoneEl.children).filter(
      el => el.matches('[data-layout-item]') && el !== drag.itemEl && el.offsetParent !== null
    );
    if (!siblings.length) return;

    let bestSib = null;
    let bestScore = Infinity;
    for (const sib of siblings) {
      const r = sib.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (inside) {
        bestSib = sib;
        bestScore = -1;
        break;
      }
      const dx = e.clientX < r.left ? (r.left - e.clientX) : (e.clientX > r.right ? (e.clientX - r.right) : 0);
      const dy = e.clientY < r.top ? (r.top - e.clientY) : (e.clientY > r.bottom ? (e.clientY - r.bottom) : 0);
      const score = drag.axis === 'x' ? (dy * 4 + dx) : (dx * 4 + dy);
      if (score < bestScore) {
        bestScore = score;
        bestSib = sib;
      }
    }

    if (bestSib) {
      const r = bestSib.getBoundingClientRect();
      const place = drag.axis === 'y'
        ? (e.clientY < r.top + r.height / 2 ? 'before' : 'after')
        : (e.clientX < r.left + r.width / 2 ? 'before' : 'after');
      drag.dropTargetEl = bestSib;
      drag.dropPlace = place;
      bestSib.classList.add(place === 'before' ? 'layout-drop-before' : 'layout-drop-after');
    }
  });

  const finishWidgetDrag = () => {
    const drag = _activeWidgetDrag;
    if (!drag) return;
    const { started, isFreeHeader, zoneEl, zoneName, itemId, dropTargetEl, dropPlace } = drag;
    cleanupActiveWidgetDrag();
    if (isFreeHeader) {
      if (started && state.headerFreeCoords) {
        const zEl = document.getElementById('headerLayoutZone');
        if (zEl) state.headerFreeCoords._savedZoneW = Math.round(zEl.clientWidth || zEl.getBoundingClientRect().width || 1280);
        localStorage.setItem('dashboard_header_free_pos_v1', JSON.stringify(state.headerFreeCoords));
        requestAnimationFrame(() => renderAllCharts());
      }
      return;
    }
    if (!started || !dropTargetEl || !dropPlace) return;

    const targetId = dropTargetEl.dataset.layoutItem;
    if (!targetId || targetId === itemId) return;

    const currentIds = Array.from(zoneEl.children)
      .filter(el => el.matches('[data-layout-item]'))
      .map(el => el.dataset.layoutItem)
      .filter(id => id && id !== itemId);
    const targetIdx = currentIds.indexOf(targetId);
    if (targetIdx < 0) return;

    const insertIdx = dropPlace === 'before' ? targetIdx : targetIdx + 1;
    currentIds.splice(insertIdx, 0, itemId);

    applyZoneOrder(zoneEl, currentIds);
    state.widgetLayoutOrders = state.widgetLayoutOrders || {};
    state.widgetLayoutOrders[zoneName] = currentIds;
    localStorage.setItem('dashboard_widget_layout_v1', JSON.stringify(state.widgetLayoutOrders));

    if (zoneName === 'rightCards' || zoneName === 'chartHeaderCols') {
      requestAnimationFrame(() => renderAllCharts());
    }
  };

  let _adaptiveResizeTimer = null;
  const applyResponsiveAdaptiveLayout = () => {
    applyFreeCardRects();
    applyHeaderFreeCoords();
    if (typeof applyLayoutLockBtnPos === 'function') applyLayoutLockBtnPos();
    if (typeof applyAllCardFontScales === 'function') applyAllCardFontScales();
    if (typeof updateTradeSignalBadgeUI === 'function') updateTradeSignalBadgeUI();
    clearTimeout(_adaptiveResizeTimer);
    _adaptiveResizeTimer = setTimeout(() => {
      if (typeof renderAllCharts === 'function') renderAllCharts();
    }, 110);
  };
  window.addEventListener('pointerup', finishWidgetDrag);
  window.addEventListener('pointercancel', () => cleanupActiveWidgetDrag());
  window.addEventListener('resize', applyResponsiveAdaptiveLayout);
  window.addEventListener('orientationchange', () => setTimeout(applyResponsiveAdaptiveLayout, 180));
}


// ==================== 右鍵「字／框」樣式調整選單 (字大小 / 顏色 / 框寬高拖拉棒) ====================
let _elStyleSaveTimer = null;
let _elStyleSaveNeedsRatios = false;
let _elStyleRedrawPending = false;
let _elStyleCtx = null;

function rgbToHex(rgb) {
  const m = String(rgb || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return '#e2e8f0';
  return '#' + [m[1], m[2], m[3]].map(v => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0')).join('');
}

function buildStableSelector(el) {
  if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return null;
  const sg = el.getAttribute('data-style-group');
  if (sg) return `[data-style-group="${CSS.escape(sg)}"]`;
  const parts = [];
  let cur = el;
  while (cur && cur.nodeType === 1 && cur !== document.body) {
    if (cur.id) { parts.unshift(`#${CSS.escape(cur.id)}`); break; }
    const li = cur.getAttribute('data-layout-item');
    if (li) { parts.unshift(`[data-layout-item="${CSS.escape(li)}"]`); break; }
    const par = cur.parentElement;
    if (!par) return null;
    const idx = Array.prototype.indexOf.call(par.children, cur) + 1;
    parts.unshift(`${cur.tagName.toLowerCase()}:nth-child(${idx})`);
    cur = par;
  }
  if (!parts.length || !(parts[0].startsWith('#') || parts[0].startsWith('['))) return null;
  const sel = parts.join(' > ');
  try {
    if (document.querySelector(sel) !== el) return null;
  } catch (_e) { return null; }
  return sel;
}

function renderElementStyleSheet() {
  let tag = document.getElementById('userElementStyles');
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'userElementStyles';
    document.head.appendChild(tag);
  }
  const rules = [];
  const desktopBoxRules = [];
  Object.entries(state.elementStyles || {}).forEach(([sel, s]) => {
    if (!s || typeof s !== 'object') return;
    const fs = Number(s.fs);
    if (Number.isFinite(fs) && fs >= 6 && fs <= 96) {
      rules.push(`${sel}, ${sel} * { font-size: ${fs}px !important; line-height: 1.25 !important; }`);
    }
    if (typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color)) {
      rules.push(`${sel}, ${sel} * { color: ${s.color} !important; }`);
    }
    if (typeof s.ff === 'string' && ['mono', 'sans', 'serif'].includes(s.ff)) {
      const ffCss = s.ff === 'sans'
        ? '"Noto Sans TC", "Inter", system-ui, sans-serif'
        : (s.ff === 'serif' ? '"Noto Serif TC", Georgia, serif' : '"JetBrains Mono", ui-monospace, monospace');
      rules.push(`${sel}, ${sel} * { font-family: ${ffCss} !important; }`);
    }
    if (typeof s.bgColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.bgColor)) {
      rules.push(`${sel}, ${sel} > select, ${sel} > input { background-color: ${s.bgColor} !important; }`);
    }
    const desktopBox = [];
    const w = Number(s.w), h = Number(s.h);
    if (s.inline === true && (Number.isFinite(w) || Number.isFinite(h))) {
      desktopBox.push('display: inline-flex !important; align-items: center !important; justify-content: center !important;');
    }
    if (Number.isFinite(w) && w >= 10) {
      if (sel === '#headerLayoutZone') {
        desktopBoxRules.push('body[data-device-layout="desktop"] #headerLayoutZone:not(.header-scaled-fit) { box-sizing: border-box !important; width: 100% !important; min-width: 0 !important; max-width: 100% !important; }');
      } else if (sel === 'header') {
        desktopBox.push('width: 100% !important; min-width: 0 !important; max-width: 100% !important;');
      } else {
        desktopBox.push(`width: ${w}px !important; min-width: ${w}px !important; max-width: 100% !important;`);
        desktopBoxRules.push(`body[data-device-layout="desktop"] ${sel} > input, body[data-device-layout="desktop"] ${sel} > select { width: 100% !important; max-width: 100% !important; }`);
      }
    }
    if (Number.isFinite(h) && h >= 10 && sel !== '#headerLayoutZone' && sel !== 'header') {
      desktopBox.push(`height: ${h}px !important; min-height: ${h}px !important;`);
      desktopBoxRules.push(`body[data-device-layout="desktop"] ${sel} > input, body[data-device-layout="desktop"] ${sel} > select { height: 100% !important; min-height: 100% !important; }`);
    }
    if (desktopBox.length) desktopBoxRules.push(`body[data-device-layout="desktop"] ${sel} { box-sizing: border-box !important; ${desktopBox.join(' ')} }`);
    if (typeof s.borderColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.borderColor)) {
      rules.push(`${sel} { box-sizing: border-box !important; border-color: ${s.borderColor} !important; border-style: solid !important; border-width: 1px !important; }`);
    }
  });
  if (desktopBoxRules.length) {
    rules.push(`@media (min-width: 1024px) {\n${desktopBoxRules.join('\n')}\n}`);
  }
  tag.textContent = rules.join('\n');
  if (typeof applySelectedStockRowStyle === 'function') applySelectedStockRowStyle();
}

function flushElementStyleSave() {
  clearTimeout(_elStyleSaveTimer);
  _elStyleSaveTimer = null;
  localStorage.setItem('dashboard_element_styles_v1', JSON.stringify(state.elementStyles || {}));
  if (_elStyleSaveNeedsRatios) {
    _elStyleSaveNeedsRatios = false;
    if (state.layoutRatios) {
      localStorage.setItem('dashboard_layout_ratios_v1', JSON.stringify(state.layoutRatios));
    }
  }
}

function scheduleElementStyleSave(needsRatios = false) {
  if (needsRatios) _elStyleSaveNeedsRatios = true;
  clearTimeout(_elStyleSaveTimer);
  _elStyleSaveTimer = setTimeout(flushElementStyleSave, 220);
}

function scheduleElementStyleRedraw() {
  if (_elStyleRedrawPending) return;
  _elStyleRedrawPending = true;
  requestAnimationFrame(() => {
    _elStyleRedrawPending = false;
    if (typeof applyHeaderFreeCoords === 'function' && state.headerFreeCoords) applyHeaderFreeCoords();
    renderAllCharts();
  });
}

function describeStyleTarget(el) {
  if (!el) return '-';
  const sgLabel = el.getAttribute && el.getAttribute('data-style-label');
  if (sgLabel) return `【批次同類】${sgLabel}`;
  const txt = String(el.innerText || el.value || el.textContent || '').replace(/\s+/g, ' ').trim();
  const snippet = txt.length > 14 ? `${txt.slice(0, 14)}…` : txt;
  return snippet ? `「${snippet}」` : `<${el.tagName.toLowerCase()}>`;
}

function findStyleBoxElement(textEl) {
  if (textEl && textEl.getAttribute && textEl.getAttribute('data-style-group')) {
    const parentBox = textEl.parentElement?.closest?.('[data-style-box-group]');
    if (parentBox) return parentBox;
    return textEl;
  }
  let cur = textEl;
  while (cur && cur !== document.body) {
    if (cur.matches('[data-free-card], [data-layout-item], #headerMetricsCard')) return cur;
    const cs = getComputedStyle(cur);
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none';
    if (hasBorder && cur !== textEl) return cur;
    if (hasBorder && cur === textEl && cur.children.length) return cur;
    cur = cur.parentElement;
  }
  return textEl;
}

function getStyleEntry(sel) {
  state.elementStyles = state.elementStyles || {};
  if (!state.elementStyles[sel]) state.elementStyles[sel] = {};
  return state.elementStyles[sel];
}

function pruneStyleEntry(sel) {
  const s = state.elementStyles?.[sel];
  if (s && !Object.keys(s).some(k => s[k] !== undefined && s[k] !== null)) delete state.elementStyles[sel];
}

function closeElementStyleMenu() {
  if (_elStyleCtx || _elStyleSaveTimer) flushElementStyleSave();
  const menu = document.getElementById('elementStyleMenu');
  if (menu) menu.classList.add('hidden');
  document.querySelectorAll('.el-style-highlight').forEach(n => {
    n.classList.remove('el-style-highlight');
    n.style.outline = '';
    n.style.outlineOffset = '';
  });
  _elStyleCtx = null;
}

function openElementStyleMenuFromLast() {
  if (!state._lastCtxTarget) return;
  openElementStyleMenu(state._lastCtxTarget, state._lastCtxPos?.x || 200, state._lastCtxPos?.y || 200);
}

function openElementStyleMenu(rawTarget, clientX, clientY) {
  let textEl = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
  if (textEl && textEl.closest('svg')) textEl = textEl.closest('svg').parentElement;
  if (!textEl) return;
  const textSel = buildStableSelector(textEl);
  const boxEl = findStyleBoxElement(textEl);
  const boxSel = buildStableSelector(boxEl);
  if (!textSel && !boxSel) {
    if (typeof showActionToast === 'function') showActionToast('此元素為動態產生，無法記錄樣式');
    return;
  }
  closeElementStyleMenu();

  const isDesktop = window.innerWidth >= 1024;
  const freeId = boxEl?.dataset?.freeCard || null;
  const boxIsFree = Boolean(freeId && isDesktop && state.layoutRatios?.freeCardRects?.[freeId]);
  const boxIsHm = boxEl?.id === 'headerMetricsCard';
  const tcs = getComputedStyle(textEl);
  const bcs = getComputedStyle(boxEl);
  const curFs = Math.max(8, Math.min(64, Math.round(parseFloat(tcs.fontSize) || 12)));
  const curColor = rgbToHex(tcs.color);
  const curFf = (textSel && state.elementStyles?.[textSel]?.ff) || '';
  const savedBg = boxSel ? state.elementStyles?.[boxSel]?.bgColor : null;
  const curBgColor = (typeof savedBg === 'string' && /^#[0-9a-f]{6}$/i.test(savedBg))
    ? savedBg
    : rgbToHex(bcs.backgroundColor || '#080b11');
  const savedBc = boxSel ? state.elementStyles?.[boxSel]?.borderColor : null;
  const curBorderColor = (typeof savedBc === 'string' && /^#[0-9a-f]{6}$/i.test(savedBc))
    ? savedBc
    : (parseFloat(bcs.borderTopWidth) > 0 && bcs.borderTopStyle !== 'none' ? rgbToHex(bcs.borderTopColor) : '#38bdf8');
  const br = boxEl.getBoundingClientRect();
  _elStyleCtx = { textEl, textSel, boxEl, boxSel, boxIsFree, boxIsHm, freeId };

  let wMin, wMax, wVal, wStep, wUnit, hMin, hMax, hVal, hStep, hUnit;
  if (boxIsFree) {
    const r = state.layoutRatios.freeCardRects[freeId];
    wMin = 14; wMax = 100; wVal = r.w; wStep = 0.5; wUnit = '%';
    hMin = 14; hMax = 100; hVal = r.h; hStep = 0.5; hUnit = '%';
  } else {
    wMin = boxIsHm ? 360 : 20; wMax = Math.max(boxIsHm ? 1600 : 1200, Math.ceil(br.width * 2)); wVal = Math.round(br.width); wStep = 1; wUnit = 'px';
    hMin = 12; hMax = Math.max(500, Math.ceil(br.height * 2.5)); hVal = Math.round(br.height); hStep = 1; hUnit = 'px';
  }

  let menu = document.getElementById('elementStyleMenu');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'elementStyleMenu';
    menu.setAttribute('data-layout-exempt', 'true');
    menu.className = 'hidden fixed z-[120] w-72 bg-[#0f131d]/97 backdrop-blur-md border border-sky-500/60 rounded-xl shadow-2xl p-2.5 text-[11px] text-slate-200 select-none';
    menu.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
    document.body.appendChild(menu);
  }
  const rowCls = 'flex items-center gap-2';
  const swatches = ['#ef4444', '#10b981', '#facc15', '#38bdf8', '#f8fafc', '#94a3b8'];
  menu.innerHTML = `
    <div data-es-drag="1" title="按住拖曳可自由移動此調整框位置" class="flex items-center justify-between border-b border-terminal-border/70 pb-1.5 mb-2 cursor-move touch-none select-none">
      <span class="font-bold text-sky-300">⋮⋮ 🎨 字／框樣式調整</span>
      <button type="button" data-es-act="close" class="px-1.5 text-slate-400 hover:text-white cursor-pointer">✕</button>
    </div>
    <div class="space-y-1.5 ${textSel ? '' : 'opacity-40 pointer-events-none'}">
      <div class="text-[10px] text-terminal-muted truncate">字：${describeStyleTarget(textEl)}</div>
      <label class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">字大小</span>
        <input type="range" data-es="fs" min="8" max="64" step="1" value="${curFs}" class="flex-1 cursor-pointer">
        <span data-es-val="fs" class="w-11 text-right font-mono text-amber-300">${curFs}px</span>
      </label>
      <label class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">字型</span>
        <select data-es-select="ff" class="flex-1 bg-terminal-panel border border-slate-600 rounded px-1.5 py-0.5 text-[11px] text-white cursor-pointer">
          <option value="" ${curFf === '' ? 'selected' : ''}>預設字型</option>
          <option value="mono" ${curFf === 'mono' ? 'selected' : ''}>等寬字體 (Mono)</option>
          <option value="sans" ${curFf === 'sans' ? 'selected' : ''}>黑體無襯線 (Sans)</option>
          <option value="serif" ${curFf === 'serif' ? 'selected' : ''}>明體襯線 (Serif)</option>
        </select>
      </label>
      <div class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">字顏色</span>
        <input type="color" data-es="color" value="${curColor}" class="w-8 h-6 p-0 border border-slate-600 rounded bg-transparent cursor-pointer">
        <div class="flex items-center gap-1">
          ${swatches.map(c => `<button type="button" data-es-swatch="${c}" class="w-4 h-4 rounded border border-slate-600" style="background:${c}" title="${c}"></button>`).join('')}
        </div>
        <button type="button" data-es-act="resetText" class="ml-auto px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600">還原字</button>
      </div>
    </div>
    <div class="space-y-1.5 mt-2.5 pt-2 border-t border-terminal-border/70 ${boxSel || boxIsFree ? '' : 'opacity-40 pointer-events-none'}">
      <div class="text-[10px] text-terminal-muted truncate">框：${boxIsFree ? (FREE_CARD_NAMES[freeId] || freeId) : describeStyleTarget(boxEl)}</div>
      <label class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">框寬</span>
        <input type="range" data-es="w" min="${wMin}" max="${wMax}" step="${wStep}" value="${wVal}" class="flex-1 cursor-pointer" ${(!boxIsFree && freeId && !isDesktop) ? 'disabled' : ''}>
        <span data-es-val="w" class="w-14 text-right font-mono text-sky-300">${Math.round(wVal * 10) / 10}${wUnit}</span>
      </label>
      <label class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">框高</span>
        <input type="range" data-es="h" min="${hMin}" max="${hMax}" step="${hStep}" value="${hVal}" class="flex-1 cursor-pointer">
        <span data-es-val="h" class="w-14 text-right font-mono text-sky-300">${Math.round(hVal * 10) / 10}${hUnit}</span>
      </label>
      <div class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">底色</span>
        <input type="color" data-es="bgColor" value="${curBgColor}" class="w-8 h-6 p-0 border border-slate-600 rounded bg-transparent cursor-pointer ${boxSel ? '' : 'opacity-40 pointer-events-none'}">
        <div class="flex items-center gap-1 ${boxSel ? '' : 'opacity-40 pointer-events-none'}">
          ${['#080b11', '#0f172a', '#1e293b', '#172554', '#14532d', '#450a0a'].map(c => `<button type="button" data-es-bg-swatch="${c}" class="w-4 h-4 rounded border border-slate-600" style="background:${c}" title="${c}"></button>`).join('')}
        </div>
      </div>
      <div class="${rowCls}">
        <span class="w-12 shrink-0 text-slate-300">框線色</span>
        <input type="color" data-es="borderColor" value="${curBorderColor}" class="w-8 h-6 p-0 border border-slate-600 rounded bg-transparent cursor-pointer ${boxSel ? '' : 'opacity-40 pointer-events-none'}">
        <div class="flex items-center gap-1 ${boxSel ? '' : 'opacity-40 pointer-events-none'}">
          ${swatches.map(c => `<button type="button" data-es-border-swatch="${c}" class="w-4 h-4 rounded border border-slate-600" style="background:${c}" title="${c}"></button>`).join('')}
        </div>
        <button type="button" data-es-act="resetBox" class="ml-auto px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600">還原框</button>
      </div>
    </div>
    <div class="flex items-center justify-between gap-1.5 mt-2.5 pt-2 border-t border-terminal-border/70">
      <button type="button" data-es-act="resetAll" class="px-1.5 py-0.5 rounded text-[10px] text-red-300 hover:bg-red-500/15 border border-red-500/40">全部字／框還原</button>
      <button type="button" data-es-act="close" class="px-2.5 py-0.5 rounded bg-terminal-accent hover:opacity-90 text-white font-semibold">完成</button>
    </div>
    <div class="mt-1.5 text-[9px] text-terminal-muted">提示：股名／報價列右鍵為關注選單，可點其中「🎨」或按住 Shift＋右鍵直接開啟此選單</div>
  `;

  const highlight = (el, color, batchSel = null) => {
    if (!el) return;
    if (batchSel && batchSel.startsWith('[data-style-group=')) {
      document.querySelectorAll(batchSel).forEach((node) => {
        node.classList.add('el-style-highlight');
        node.style.outline = `1.5px dashed ${color}`;
        node.style.outlineOffset = '1px';
      });
      return;
    }
    el.classList.add('el-style-highlight');
    el.style.outline = `1.5px dashed ${color}`;
    el.style.outlineOffset = '2px';
  };
  highlight(boxEl, 'rgba(56,189,248,0.9)', boxSel);
  if (textEl !== boxEl) highlight(textEl, 'rgba(250,204,21,0.9)', textSel);

  const applyText = (field, val) => {
    if (!textSel) return;
    const entry = getStyleEntry(textSel);
    entry[field] = val;
    renderElementStyleSheet();
    scheduleElementStyleSave(false);
    scheduleElementStyleRedraw();
  };
  const applyBox = (field, val) => {
    let needsRatios = false;
    if (field === 'borderColor' || field === 'bgColor') {
      if (boxSel) {
        const entry = getStyleEntry(boxSel);
        entry[field] = val;
        renderElementStyleSheet();
      }
    } else if (boxIsFree) {
      const r = state.layoutRatios.freeCardRects[freeId];
      if (field === 'w') {
        r.w = Number(Math.max(14, Math.min(100, val)).toFixed(2));
        r.x = Number(Math.max(0, Math.min(100 - r.w, r.x)).toFixed(2));
      } else {
        r.h = Number(Math.max(14, Math.min(100, val)).toFixed(2));
        r.y = Number(Math.max(0, Math.min(100 - r.h, r.y)).toFixed(2));
      }
      applyFreeCardRects();
      needsRatios = true;
    } else if (boxIsHm && field === 'w') {
      state.layoutRatios.customCardSizes = state.layoutRatios.customCardSizes || {};
      state.layoutRatios.customCardSizes.headerMetricsCard = { widthPx: Math.round(val) };
      applyFreeCardRects();
      needsRatios = true;
    } else if (boxSel) {
      const entry = getStyleEntry(boxSel);
      if (getComputedStyle(boxEl).display === 'inline') entry.inline = true;
      entry[field] = Math.round(val);
      renderElementStyleSheet();
    }
    scheduleElementStyleSave(needsRatios);
    scheduleElementStyleRedraw();
  };

  menu.querySelectorAll('select[data-es-select]').forEach(selEl => {
    selEl.addEventListener('change', () => {
      const f = selEl.dataset.esSelect;
      if (f === 'ff' && textSel) {
        if (!selEl.value) {
          if (state.elementStyles?.[textSel]) {
            delete state.elementStyles[textSel].ff;
            pruneStyleEntry(textSel);
          }
          renderElementStyleSheet();
          scheduleElementStyleSave(false);
          scheduleElementStyleRedraw();
        } else {
          applyText('ff', selEl.value);
        }
      }
    });
  });
  menu.querySelectorAll('input[data-es]').forEach(inp => {
    inp.addEventListener('input', () => {
      const f = inp.dataset.es;
      if (f === 'color') { applyText('color', inp.value); return; }
      if (f === 'borderColor' || f === 'bgColor') { applyBox(f, inp.value); return; }
      const v = Number(inp.value);
      const valEl = menu.querySelector(`[data-es-val="${f}"]`);
      if (f === 'fs') {
        if (valEl) valEl.textContent = `${v}px`;
        applyText('fs', v);
      } else {
        const unit = boxIsFree ? '%' : 'px';
        if (valEl) valEl.textContent = `${Math.round(v * 10) / 10}${unit}`;
        applyBox(f, v);
      }
    });
  });
  menu.querySelectorAll('[data-es-swatch]').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = btn.dataset.esSwatch;
      const colorInp = menu.querySelector('input[data-es="color"]');
      if (colorInp) colorInp.value = c;
      applyText('color', c);
    });
  });
  menu.querySelectorAll('[data-es-bg-swatch]').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = btn.dataset.esBgSwatch;
      const colorInp = menu.querySelector('input[data-es="bgColor"]');
      if (colorInp) colorInp.value = c;
      applyBox('bgColor', c);
    });
  });
  menu.querySelectorAll('[data-es-border-swatch]').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = btn.dataset.esBorderSwatch;
      const colorInp = menu.querySelector('input[data-es="borderColor"]');
      if (colorInp) colorInp.value = c;
      applyBox('borderColor', c);
    });
  });
  menu.querySelectorAll('[data-es-act]').forEach(btn => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.esAct;
      if (act === 'close') { closeElementStyleMenu(); return; }
      if (act === 'resetText' && textSel && state.elementStyles?.[textSel]) {
        delete state.elementStyles[textSel].fs;
        delete state.elementStyles[textSel].color;
        delete state.elementStyles[textSel].ff;
        pruneStyleEntry(textSel);
      } else if (act === 'resetBox') {
        if (boxIsFree && DEFAULT_FREE_CARD_RECTS[freeId]) {
          const def = DEFAULT_FREE_CARD_RECTS[freeId];
          const r = state.layoutRatios.freeCardRects[freeId];
          r.w = def.w;
          r.h = def.h;
          r.x = Number(Math.max(0, Math.min(100 - r.w, r.x)).toFixed(2));
          r.y = Number(Math.max(0, Math.min(100 - r.h, r.y)).toFixed(2));
          applyFreeCardRects();
          _elStyleSaveNeedsRatios = true;
        } else if (boxIsHm && state.layoutRatios?.customCardSizes) {
          delete state.layoutRatios.customCardSizes.headerMetricsCard;
          applyFreeCardRects();
          _elStyleSaveNeedsRatios = true;
        }
        if (boxSel && state.elementStyles?.[boxSel]) {
          delete state.elementStyles[boxSel].w;
          delete state.elementStyles[boxSel].h;
          delete state.elementStyles[boxSel].inline;
          delete state.elementStyles[boxSel].borderColor;
          delete state.elementStyles[boxSel].bgColor;
          pruneStyleEntry(boxSel);
        }
      } else if (act === 'resetAll') {
        state.elementStyles = {};
      }
      renderElementStyleSheet();
      flushElementStyleSave();
      scheduleElementStyleRedraw();
      const reopenX = parseFloat(menu.style.left) || clientX;
      const reopenY = parseFloat(menu.style.top) || clientY;
      requestAnimationFrame(() => openElementStyleMenu(textEl, reopenX, reopenY));
      if (typeof showActionToast === 'function') {
        showActionToast(act === 'resetAll' ? '已還原所有自訂字／框樣式' : (act === 'resetText' ? '已還原此處文字樣式' : '已還原此框大小'));
      }
    });
  });

  const dragBar = menu.querySelector('[data-es-drag="1"]');
  if (dragBar) {
    let esDrag = null;
    dragBar.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest('button')) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      const rect = menu.getBoundingClientRect();
      esDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, sl: rect.left, st: rect.top };
      e.preventDefault();
      e.stopPropagation();
      try { dragBar.setPointerCapture(e.pointerId); } catch (_e) {}
    });
    dragBar.addEventListener('pointermove', (e) => {
      if (!esDrag || e.pointerId !== esDrag.id) return;
      const maxX = Math.max(8, window.innerWidth - (menu.offsetWidth || 288) - 8);
      const maxY = Math.max(8, window.innerHeight - (menu.offsetHeight || 320) - 8);
      const nx = Math.max(8, Math.min(maxX, esDrag.sl + (e.clientX - esDrag.sx)));
      const ny = Math.max(8, Math.min(maxY, esDrag.st + (e.clientY - esDrag.sy)));
      menu.style.left = `${Math.round(nx)}px`;
      menu.style.top = `${Math.round(ny)}px`;
    });
    const endEsDrag = (e) => {
      if (!esDrag || e.pointerId !== esDrag.id) return;
      try { dragBar.releasePointerCapture(e.pointerId); } catch (_e) {}
      esDrag = null;
    };
    dragBar.addEventListener('pointerup', endEsDrag);
    dragBar.addEventListener('pointercancel', endEsDrag);
  }

  menu.classList.remove('hidden');
  const mw = menu.offsetWidth || 288;
  const mh = menu.offsetHeight || 320;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, clientX))}px`;
  menu.style.top = `${Math.max(8, Math.min(window.innerHeight - mh - 8, clientY))}px`;
}

function initElementStyleContextMenu() {
  if (initElementStyleContextMenu._inited) return;
  initElementStyleContextMenu._inited = true;
  const inScope = (t) => Boolean(t && t.closest && t.closest('header, #dashboardMainGrid, #tradeAdviceHistoryModal') && !t.closest('#elementStyleMenu, #stockContextMenu'));

  // Shift + 右鍵：任何位置強制開啟樣式選單（含已有其他右鍵功能的股名/報價列）
  document.addEventListener('contextmenu', (e) => {
    if (!e.shiftKey || !inScope(e.target) || e.target.tagName === 'CANVAS') return;
    e.preventDefault();
    e.stopPropagation();
    closeStockContextMenu();
    openElementStyleMenu(e.target, e.clientX, e.clientY);
  }, true);

  // 一般右鍵：若該處沒有其他自訂右鍵功能，直接開啟字／框樣式選單
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || !inScope(e.target)) return;
    const tag = e.target.tagName;
    const activeNonEmptyInput = tag === 'INPUT' && /^(text|search|number)$/i.test(e.target.type || 'text') && document.activeElement === e.target && String(e.target.value || '').length > 0;
    if (tag === 'CANVAS' || tag === 'TEXTAREA' || activeNonEmptyInput) return;
    e.preventDefault();
    openElementStyleMenu(e.target, e.clientX, e.clientY);
  });

  document.addEventListener('mousedown', (e) => {
    const menu = document.getElementById('elementStyleMenu');
    if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target)) closeElementStyleMenu();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeElementStyleMenu();
      closeSelectedStockRowStyleModal();
    }
  });
  window.addEventListener('resize', () => closeElementStyleMenu());
}

// ==================== 點擊選取個股「反色底色＋外框」自訂樣式（全報價與選股清單通用） ====================
const SELECTED_STOCK_ROW_STYLE_KEY = 'selected_stock_row_style_v1';

function getDefaultSelectedStockRowStyle() {
  return {
    bgColor: '#2962ff',       // 反色底色
    bgOpacity: 25,            // 底色透明度 0~90 (%)
    borderMode: 'left',       // 'all' 四邊外框 | 'left' 僅左框 | 'none' 無外框
    borderColor: '#2962ff',   // 外框顏色
    borderWidth: 2,           // 外框粗細 1~5 (px)
    borderStyle: 'solid',     // 'solid' | 'dashed' | 'dotted' | 'double'
    glowIntensity: 0,         // 外框光暈強度 0~100 (%)
  };
}

function getSelectedStockRowStyle() {
  const def = getDefaultSelectedStockRowStyle();
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(SELECTED_STOCK_ROW_STYLE_KEY) || 'null');
  } catch (_e) {}
  const s = (saved && typeof saved === 'object') ? saved : {};
  const hex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  const clamp = (v, lo, hi, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
  };
  return {
    bgColor: hex(s.bgColor, def.bgColor),
    bgOpacity: Math.round(clamp(s.bgOpacity, 0, 90, def.bgOpacity)),
    borderMode: ['all', 'left', 'none'].includes(s.borderMode) ? s.borderMode : def.borderMode,
    borderColor: hex(s.borderColor, def.borderColor),
    borderWidth: Math.round(clamp(s.borderWidth, 1, 5, def.borderWidth)),
    borderStyle: ['solid', 'dashed', 'dotted', 'double'].includes(s.borderStyle) ? s.borderStyle : def.borderStyle,
    glowIntensity: Math.round(clamp(s.glowIntensity, 0, 100, def.glowIntensity)),
  };
}

function _hexToRgbaRow(hex, alpha) {
  const h = String(hex || '#2962ff').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) || 41;
  const g = parseInt(h.slice(2, 4), 16) || 98;
  const b = parseInt(h.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function applySelectedStockRowStyle(cfgOverride = null) {
  const c = cfgOverride ? { ...getDefaultSelectedStockRowStyle(), ...cfgOverride } : getSelectedStockRowStyle();
  let tag = document.getElementById('selectedStockRowStyleTag');
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'selectedStockRowStyleTag';
    document.head.appendChild(tag);
  }
  const bgRgba = _hexToRgbaRow(c.bgColor, c.bgOpacity / 100);
  let borderCss = 'border: none !important;';
  if (c.borderMode === 'all') {
    borderCss = `border: ${c.borderWidth}px ${c.borderStyle} ${c.borderColor} !important;`;
  } else if (c.borderMode === 'left') {
    borderCss = `border: none !important; border-left: ${c.borderWidth}px ${c.borderStyle} ${c.borderColor} !important;`;
  }
  const glowCss = c.glowIntensity > 0
    ? `box-shadow: 0 0 ${Math.round(4 + (c.glowIntensity / 100) * 10)}px ${_hexToRgbaRow(c.borderColor, (c.glowIntensity / 100) * 0.65)}, inset 0 0 ${Math.round(2 + (c.glowIntensity / 100) * 6)}px ${_hexToRgbaRow(c.bgColor, (c.glowIntensity / 100) * 0.35)} !important;`
    : 'box-shadow: none !important;';
  const sel = '.bg-terminal-accent\\/25.border-l-2.border-terminal-accent, .stock-row-selected';
  tag.textContent = `${sel} {\n  background-color: ${bgRgba} !important;\n  ${borderCss}\n  ${glowCss}\n  border-radius: 0.375rem !important;\n}`;
}

function saveSelectedStockRowStyle(nextCfg) {
  const norm = { ...getDefaultSelectedStockRowStyle(), ...(nextCfg || {}) };
  try { localStorage.setItem(SELECTED_STOCK_ROW_STYLE_KEY, JSON.stringify(norm)); } catch (_e) {}
  applySelectedStockRowStyle(norm);
}

function closeSelectedStockRowStyleModal() {
  document.getElementById('selectedStockRowStyleModal')?.classList.add('hidden');
}

function updateSelectedStockRowStyleField(field, val) {
  const cur = getSelectedStockRowStyle();
  if (['bgColor', 'borderColor', 'borderMode', 'borderStyle'].includes(field)) {
    cur[field] = String(val);
  } else {
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    cur[field] = n;
  }
  saveSelectedStockRowStyle(cur);
  renderSelectedStockRowStyleModalBody();
}

function applySelectedStockRowPreset(preset) {
  const map = {
    classic_blue: { bgColor: '#2962ff', bgOpacity: 25, borderMode: 'left', borderColor: '#2962ff', borderWidth: 2, borderStyle: 'solid', glowIntensity: 0 },
    amber_box:    { bgColor: '#f59e0b', bgOpacity: 20, borderMode: 'all',  borderColor: '#fbbf24', borderWidth: 2, borderStyle: 'solid', glowIntensity: 40 },
    red_box:      { bgColor: '#ef4444', bgOpacity: 22, borderMode: 'all',  borderColor: '#f87171', borderWidth: 2, borderStyle: 'solid', glowIntensity: 35 },
    cyan_glow:    { bgColor: '#06b6d4', bgOpacity: 22, borderMode: 'all',  borderColor: '#22d3ee', borderWidth: 2, borderStyle: 'solid', glowIntensity: 45 },
    emerald_box:  { bgColor: '#10b981', bgOpacity: 20, borderMode: 'all',  borderColor: '#34d399', borderWidth: 2, borderStyle: 'solid', glowIntensity: 35 },
  };
  const p = map[preset] || getDefaultSelectedStockRowStyle();
  saveSelectedStockRowStyle(p);
  renderSelectedStockRowStyleModalBody();
}

function resetSelectedStockRowStyle() {
  try { localStorage.removeItem(SELECTED_STOCK_ROW_STYLE_KEY); } catch (_e) {}
  applySelectedStockRowStyle();
  renderSelectedStockRowStyleModalBody();
  if (typeof showActionToast === 'function') showActionToast('已還原點擊個股反色＋外框預設樣式');
}

function renderSelectedStockRowStyleModalBody() {
  const body = document.getElementById('selectedStockRowStyleModalBody');
  if (!body) return;
  const c = getSelectedStockRowStyle();
  const bgSwatches = ['#2962ff', '#f59e0b', '#ef4444', '#10b981', '#a855f7', '#06b6d4'];
  const bdSwatches = ['#2962ff', '#fbbf24', '#38bdf8', '#f43f5e', '#34d399', '#ffffff'];
  const bgRgba = _hexToRgbaRow(c.bgColor, c.bgOpacity / 100);
  const previewBorder = c.borderMode === 'all'
    ? `border:${c.borderWidth}px ${c.borderStyle} ${c.borderColor};`
    : (c.borderMode === 'left' ? `border-left:${c.borderWidth}px ${c.borderStyle} ${c.borderColor};` : 'border:none;');
  const previewGlow = c.glowIntensity > 0
    ? `box-shadow:0 0 ${Math.round(4 + (c.glowIntensity / 100) * 10)}px ${_hexToRgbaRow(c.borderColor, (c.glowIntensity / 100) * 0.65)};`
    : '';
  body.innerHTML = `
    <div class="space-y-3">
      <div class="bg-[#0b0e14] border border-terminal-border rounded-lg p-2.5 space-y-1.5">
        <div class="text-[10px] text-slate-400">即時效果預覽（套用於智慧選股／XQ 報價組合／國際報價／特別報價／我的關注所有點擊列）</div>
        <div class="py-1.5 px-2 rounded flex items-center justify-between text-xs font-mono" style="background-color:${bgRgba};${previewBorder}${previewGlow}">
          <div class="flex items-center gap-1.5">
            <span class="text-amber-300 font-bold text-[10px]">&gt;&gt;</span>
            <span class="font-bold text-white">1303</span>
            <span class="text-slate-200 font-sans">南亞</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-white font-semibold">181.50</span>
            <span class="text-terminal-up font-bold">+3.15%</span>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1.5 text-[10.5px]">
        <span class="text-slate-400">快速主題：</span>
        <button type="button" onclick="applySelectedStockRowPreset('classic_blue')" class="px-2 py-0.5 rounded bg-blue-600/25 border border-blue-400/60 text-blue-200 hover:bg-blue-600/40 cursor-pointer">經典藍</button>
        <button type="button" onclick="applySelectedStockRowPreset('amber_box')" class="px-2 py-0.5 rounded bg-amber-500/25 border border-amber-400/70 text-amber-200 hover:bg-amber-500/40 cursor-pointer">金框醒目</button>
        <button type="button" onclick="applySelectedStockRowPreset('red_box')" class="px-2 py-0.5 rounded bg-rose-500/25 border border-rose-400/70 text-rose-200 hover:bg-rose-500/40 cursor-pointer">紅框反色</button>
        <button type="button" onclick="applySelectedStockRowPreset('cyan_glow')" class="px-2 py-0.5 rounded bg-cyan-500/25 border border-cyan-400/70 text-cyan-200 hover:bg-cyan-500/40 cursor-pointer">青光聚焦</button>
        <button type="button" onclick="applySelectedStockRowPreset('emerald_box')" class="px-2 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/70 text-emerald-200 hover:bg-emerald-500/40 cursor-pointer">翠綠框</button>
      </div>

      <div class="bg-slate-900/75 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-amber-300 font-semibold">反色底色設定</div>
        <div class="flex items-center gap-2">
          <span class="w-16 text-slate-300 shrink-0">底色</span>
          <input type="color" value="${c.bgColor}" oninput="updateSelectedStockRowStyleField('bgColor', this.value)" class="w-8 h-6 p-0 border border-slate-600 rounded bg-transparent cursor-pointer">
          <div class="flex items-center gap-1.5">
            ${bgSwatches.map(col => `<button type="button" onclick="updateSelectedStockRowStyleField('bgColor', '${col}')" class="w-5 h-5 rounded border ${c.bgColor.toLowerCase() === col ? 'border-white scale-110' : 'border-slate-600'} cursor-pointer" style="background:${col}" title="${col}"></button>`).join('')}
          </div>
        </div>
        <label class="flex items-center gap-2">
          <span class="w-16 text-slate-300 shrink-0">底色濃度</span>
          <input type="range" min="0" max="90" step="5" value="${c.bgOpacity}" oninput="updateSelectedStockRowStyleField('bgOpacity', this.value)" class="flex-1 accent-amber-400 cursor-pointer">
          <span class="w-10 text-right font-mono text-amber-300">${c.bgOpacity}%</span>
        </label>
      </div>

      <div class="bg-slate-900/75 border border-terminal-border rounded-lg p-2.5 space-y-2">
        <div class="text-sky-300 font-semibold">外框樣式設定</div>
        <div class="grid grid-cols-2 gap-2">
          <label class="flex flex-col gap-0.5 text-slate-300">
            <span>外框範圍</span>
            <select onchange="updateSelectedStockRowStyleField('borderMode', this.value)" class="bg-terminal-panel border border-slate-600 rounded px-2 py-1 text-white cursor-pointer">
              <option value="all" ${c.borderMode === 'all' ? 'selected' : ''}>四邊完整外框</option>
              <option value="left" ${c.borderMode === 'left' ? 'selected' : ''}>僅左側粗條（預設）</option>
              <option value="none" ${c.borderMode === 'none' ? 'selected' : ''}>無外框（純反色）</option>
            </select>
          </label>
          <label class="flex flex-col gap-0.5 text-slate-300">
            <span>外框線型</span>
            <select onchange="updateSelectedStockRowStyleField('borderStyle', this.value)" class="bg-terminal-panel border border-slate-600 rounded px-2 py-1 text-white cursor-pointer">
              <option value="solid" ${c.borderStyle === 'solid' ? 'selected' : ''}>實線 (solid)</option>
              <option value="dashed" ${c.borderStyle === 'dashed' ? 'selected' : ''}>虛線 (dashed)</option>
              <option value="dotted" ${c.borderStyle === 'dotted' ? 'selected' : ''}>點線 (dotted)</option>
              <option value="double" ${c.borderStyle === 'double' ? 'selected' : ''}>雙線 (double)</option>
            </select>
          </label>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-16 text-slate-300 shrink-0">外框顏色</span>
          <input type="color" value="${c.borderColor}" oninput="updateSelectedStockRowStyleField('borderColor', this.value)" class="w-8 h-6 p-0 border border-slate-600 rounded bg-transparent cursor-pointer">
          <div class="flex items-center gap-1.5">
            ${bdSwatches.map(col => `<button type="button" onclick="updateSelectedStockRowStyleField('borderColor', '${col}')" class="w-5 h-5 rounded border ${c.borderColor.toLowerCase() === col ? 'border-white scale-110' : 'border-slate-600'} cursor-pointer" style="background:${col}" title="${col}"></button>`).join('')}
          </div>
        </div>
        <label class="flex items-center gap-2">
          <span class="w-16 text-slate-300 shrink-0">外框粗細</span>
          <input type="range" min="1" max="5" step="1" value="${c.borderWidth}" oninput="updateSelectedStockRowStyleField('borderWidth', this.value)" class="flex-1 accent-sky-400 cursor-pointer">
          <span class="w-10 text-right font-mono text-sky-300">${c.borderWidth}px</span>
        </label>
        <label class="flex items-center gap-2">
          <span class="w-16 text-slate-300 shrink-0">外框光暈</span>
          <input type="range" min="0" max="100" step="5" value="${c.glowIntensity}" oninput="updateSelectedStockRowStyleField('glowIntensity', this.value)" class="flex-1 accent-sky-400 cursor-pointer">
          <span class="w-10 text-right font-mono text-sky-300">${c.glowIntensity}%</span>
        </label>
      </div>
    </div>
  `;
}

function openSelectedStockRowStyleModal() {
  let modal = document.getElementById('selectedStockRowStyleModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'selectedStockRowStyleModal';
    modal.setAttribute('data-layout-exempt', 'true');
    modal.className = 'hidden fixed inset-0 z-[10060] bg-black/60 flex items-center justify-center p-3';
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeSelectedStockRowStyleModal();
    });
    modal.innerHTML = `
      <div class="w-full max-w-[440px] rounded-xl bg-[#111520] border border-amber-400/55 shadow-2xl overflow-hidden text-xs font-sans">
        <div class="px-3.5 py-2.5 bg-[#161b28] border-b border-terminal-border flex items-center justify-between">
          <span class="font-bold text-amber-300">✨ 點擊個股「反色＋外框」自訂樣式</span>
          <button type="button" onclick="closeSelectedStockRowStyleModal()" class="px-1.5 py-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer">✕</button>
        </div>
        <div id="selectedStockRowStyleModalBody" class="p-3.5 max-h-[78vh] overflow-y-auto text-[11px]"></div>
        <div class="px-3.5 py-2 border-t border-terminal-border bg-[#161b28] flex items-center justify-between gap-2 text-[11px]">
          <button type="button" onclick="resetSelectedStockRowStyle()" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 cursor-pointer">↺ 恢復預設</button>
          <button type="button" onclick="closeSelectedStockRowStyleModal()" class="px-3.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer">完成</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }
  renderSelectedStockRowStyleModalBody();
  modal.classList.remove('hidden');
}
