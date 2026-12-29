/* Module: 13-money-flow.js — Real-time Taiwan Industry Money Flow (Bar / Treemap Heatmap / Bubble Chart) */

const MONEY_FLOW_CFG_KEY = 'sector_money_flow_cfg_v1';

const _mfState = (() => {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(MONEY_FLOW_CFG_KEY) || '{}') || {};
  } catch (_e) {}
  return {
    view: ['bar', 'heatmap', 'bubble'].includes(saved.view) ? saved.view : 'bar',
    market: ['all', 'tse', 'otc'].includes(saved.market) ? saved.market : 'all',
    scope: ['top10', 'all'].includes(saved.scope) ? saved.scope : 'top10',
    loading: false,
    dataByMarket: {},
    selectedSectorName: null,
    hoveredSectorName: null,
    hitRegions: [],
    resizeObserver: null,
    refreshTimer: null,
    eventsBound: false,
  };
})();

function _saveMoneyFlowCfg() {
  try {
    localStorage.setItem(MONEY_FLOW_CFG_KEY, JSON.stringify({
      view: _mfState.view,
      market: _mfState.market,
      scope: _mfState.scope,
    }));
  } catch (_e) {}
}

function openMoneyFlowMode() {
  if (typeof switchInstCardMode === 'function') {
    switchInstCardMode('money_flow');
  }
}

function setMoneyFlowView(view) {
  if (!['bar', 'heatmap', 'bubble'].includes(view)) return;
  _mfState.view = view;
  _saveMoneyFlowCfg();
  syncMoneyFlowControlsUI();
  renderMoneyFlowCanvas();
}

function setMoneyFlowMarket(mkt) {
  _mfState.market = ['all', 'tse', 'otc'].includes(mkt) ? mkt : 'all';
  _mfState.selectedSectorName = null;
  _saveMoneyFlowCfg();
  syncMoneyFlowControlsUI();
  loadSectorMoneyFlow(false);
}

function setMoneyFlowScope(scope) {
  _mfState.scope = scope === 'all' ? 'all' : 'top10';
  _saveMoneyFlowCfg();
  syncMoneyFlowControlsUI();
  renderMoneyFlowCanvas();
}

function closeMoneyFlowDetail() {
  _mfState.selectedSectorName = null;
  renderMoneyFlowDetailBar();
  renderMoneyFlowCanvas();
}

function syncMoneyFlowControlsUI() {
  const btns = [
    ['mfViewBarBtn', 'bar', 'bg-rose-500/25 text-rose-200', 'text-slate-400 hover:text-white'],
    ['mfViewHeatmapBtn', 'heatmap', 'bg-amber-500/25 text-amber-200', 'text-slate-400 hover:text-white'],
    ['mfViewBubbleBtn', 'bubble', 'bg-sky-500/25 text-sky-200', 'text-slate-400 hover:text-white'],
  ];
  btns.forEach(([id, key, onCls, offCls]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const sep = id === 'mfViewHeatmapBtn' ? ' border-x border-terminal-border' : '';
    el.className = `px-1.5 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap${sep} ${_mfState.view === key ? onCls : offCls}`;
  });
  const mSel = document.getElementById('mfMarketSelect');
  if (mSel) mSel.value = _mfState.market;
  const sSel = document.getElementById('mfScopeSelect');
  if (sSel) {
    sSel.value = _mfState.scope;
    sSel.classList.toggle('hidden', _mfState.view !== 'bar');
  }
}

function mfColorForChangePct(pct) {
  const v = Number(pct) || 0;
  if (v <= -2.5) return '#15803d';
  if (v <= -1.5) return '#22c55e';
  if (v < -0.25) return '#4ade80';
  if (v <= 0.25) return '#64748b';
  if (v < 1.5) return '#f87171';
  if (v < 2.5) return '#ef4444';
  return '#dc2626';
}

function mfTextColorForFill(fillHex) {
  if (fillHex === '#4ade80' || fillHex === '#22c55e' || fillHex === '#f87171') {
    return '#0b0f17';
  }
  return '#ffffff';
}

function _fmtFlowB(v, withSign = true) {
  const n = Number(v) || 0;
  const sign = withSign ? (n > 0 ? '+' : '') : '';
  const abs = Math.abs(n);
  if (abs >= 100) return `${sign}${n.toFixed(1)}億`;
  return `${sign}${n.toFixed(2)}億`;
}

function _fmtPct(v) {
  const n = Number(v) || 0;
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function _bindMoneyFlowCanvasEvents() {
  if (_mfState.eventsBound) return;
  const canvas = document.getElementById('moneyFlowCanvas');
  const stage = document.getElementById('moneyFlowStage');
  if (!canvas || !stage) return;
  _mfState.eventsBound = true;

  const findHit = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    // Iterate in reverse so top-most bubble/element wins
    for (let i = _mfState.hitRegions.length - 1; i >= 0; i--) {
      const h = _mfState.hitRegions[i];
      if (h.kind === 'rect') {
        if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return { hit: h, x, y, rect };
      } else if (h.kind === 'circle') {
        const dx = x - h.cx;
        const dy = y - h.cy;
        if (dx * dx + dy * dy <= (h.r + 3) * (h.r + 3)) return { hit: h, x, y, rect };
      }
    }
    return { hit: null, x, y, rect };
  };

  canvas.addEventListener('mousemove', (e) => {
    const { hit, x, y, rect } = findHit(e.clientX, e.clientY);
    const nextHover = hit ? hit.sector.name : null;
    if (nextHover !== _mfState.hoveredSectorName) {
      _mfState.hoveredSectorName = nextHover;
      renderMoneyFlowCanvas();
    }
    _updateMoneyFlowTooltip(hit ? hit.sector : null, x, y, rect.width, rect.height);
  });

  canvas.addEventListener('mouseleave', () => {
    if (_mfState.hoveredSectorName !== null) {
      _mfState.hoveredSectorName = null;
      renderMoneyFlowCanvas();
    }
    _updateMoneyFlowTooltip(null, 0, 0, 0, 0);
  });

  canvas.addEventListener('click', (e) => {
    const { hit } = findHit(e.clientX, e.clientY);
    if (hit && hit.sector) {
      _mfState.selectedSectorName =
        _mfState.selectedSectorName === hit.sector.name ? null : hit.sector.name;
      renderMoneyFlowDetailBar();
      renderMoneyFlowCanvas();
    }
  });

  if (typeof ResizeObserver !== 'undefined' && !_mfState.resizeObserver) {
    _mfState.resizeObserver = new ResizeObserver(() => {
      if (state.instCardMode === 'money_flow') {
        requestAnimationFrame(() => renderMoneyFlowCanvas());
      }
    });
    _mfState.resizeObserver.observe(stage);
  }
}

function _updateMoneyFlowTooltip(sec, x, y, stageW, stageH) {
  const tip = document.getElementById('moneyFlowTooltip');
  if (!tip) return;
  if (!sec) {
    tip.classList.add('hidden');
    return;
  }
  const flowCls = sec.netFlowB >= 0 ? 'text-rose-300' : 'text-emerald-300';
  const pctCls = sec.changePct >= 0 ? 'text-rose-300' : 'text-emerald-300';
  tip.innerHTML = `
    <div class="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1 mb-1">
      <span class="font-bold text-white font-sans">${sec.name}</span>
      <span class="${pctCls} font-bold">${_fmtPct(sec.changePct)}</span>
    </div>
    <div class="space-y-0.5 text-[10px]">
      <div class="flex justify-between gap-2"><span class="text-slate-400">淨資金流向</span><b class="${flowCls}">${_fmtFlowB(sec.netFlowB)}</b></div>
      <div class="flex justify-between gap-2"><span class="text-slate-400">產業總成交額</span><span class="text-slate-200">${_fmtFlowB(sec.totalAmtB, false)} (${sec.sharePct.toFixed(1)}%)</span></div>
      <div class="flex justify-between gap-2"><span class="text-slate-400">上漲／下跌額</span><span class="text-slate-300"><b class="text-rose-300">${sec.upAmtB.toFixed(1)}</b> / <b class="text-emerald-300">${sec.downAmtB.toFixed(1)}</b>億</span></div>
      <div class="flex justify-between gap-2"><span class="text-slate-400">家數 (漲/跌/平)</span><span class="text-slate-300">${sec.upCount} / ${sec.downCount} / ${sec.flatCount}</span></div>
      <div class="text-[9px] text-amber-300/90 pt-0.5 font-sans">點擊檢視領頭成分股</div>
    </div>
  `;
  tip.classList.remove('hidden');
  const tw = tip.offsetWidth || 180;
  const th = tip.offsetHeight || 110;
  let left = x + 12;
  let top = y + 12;
  if (left + tw > stageW - 6) left = Math.max(6, x - tw - 12);
  if (top + th > stageH - 6) top = Math.max(6, y - th - 12);
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

async function loadSectorMoneyFlow(forceRefresh = false) {
  syncMoneyFlowControlsUI();
  _bindMoneyFlowCanvasEvents();

  const mkt = _mfState.market || 'all';
  const metaEl = document.getElementById('mfMetaText');
  const emptyEl = document.getElementById('moneyFlowEmptyMsg');
  const refBtn = document.getElementById('mfRefreshBtn');

  const cached = _mfState.dataByMarket[mkt];
  if (cached && cached.ok && !forceRefresh) {
    _renderMoneyFlowHeaderAndViews(cached);
  } else if (metaEl) {
    metaEl.textContent = '載入真實產業資金流中...';
  }

  if (_mfState.loading && !forceRefresh) return;
  _mfState.loading = true;
  if (refBtn) {
    refBtn.disabled = true;
    refBtn.textContent = '載入中';
  }

  try {
    const base = (state.bridgeUrl || '').replace(/\/+$/, '');
    const url = `${base}/api/sector_money_flow?market=${encodeURIComponent(mkt)}${forceRefresh ? '&force=1' : ''}`;
    const resp = await fetch(url, { cache: 'no-store' });
    const data = await resp.json();
    if (resp.ok && data && data.ok) {
      _mfState.dataByMarket[mkt] = data;
      if (emptyEl) emptyEl.classList.add('hidden');
      _renderMoneyFlowHeaderAndViews(data);
    } else if (!cached) {
      if (metaEl) metaEl.textContent = '載入失敗';
      if (emptyEl) {
        emptyEl.textContent = data?.error || `無法取得產業資金流向 (HTTP ${resp.status})`;
        emptyEl.classList.remove('hidden');
      }
    }
  } catch (err) {
    if (!cached) {
      if (metaEl) metaEl.textContent = '後端未連線';
      if (emptyEl) {
        emptyEl.textContent = `無法連線至後端 (/api/sector_money_flow)：${err?.message || '離線'}`;
        emptyEl.classList.remove('hidden');
      }
    }
  } finally {
    _mfState.loading = false;
    if (refBtn) {
      refBtn.disabled = false;
      refBtn.textContent = '重整';
    }
  }

  if (!_mfState.refreshTimer) {
    _mfState.refreshTimer = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        state.instCardMode === 'money_flow' &&
        state.bridgeStatus?.marketOpen &&
        !_mfState.loading
      ) {
        loadSectorMoneyFlow(false);
      }
    }, 30000);
  }
}

function _renderMoneyFlowHeaderAndViews(data) {
  const metaEl = document.getElementById('mfMetaText');
  if (metaEl && data) {
    const netCls = data.totalNetFlowB >= 0 ? 'text-rose-300' : 'text-emerald-300';
    metaEl.innerHTML = `${data.tradeDate || ''} · 總額 <b class="text-slate-200">${Number(data.totalMarketAmtB || 0).toFixed(0)}億</b> · 淨流 <b class="${netCls}">${_fmtFlowB(data.totalNetFlowB)}</b>`;
  }
  renderMoneyFlowDetailBar();
  requestAnimationFrame(() => renderMoneyFlowCanvas());
}

function renderMoneyFlowDetailBar() {
  const bar = document.getElementById('moneyFlowDetailBar');
  const hdr = document.getElementById('moneyFlowDetailHeader');
  const listEl = document.getElementById('moneyFlowDetailStocks');
  if (!bar || !hdr || !listEl) return;

  const data = _mfState.dataByMarket[_mfState.market];
  const sec = data?.sectors?.find(s => s.name === _mfState.selectedSectorName);
  if (!sec) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const flowCls = sec.netFlowB >= 0 ? 'text-rose-300' : 'text-emerald-300';
  const pctCls = sec.changePct >= 0 ? 'text-rose-300' : 'text-emerald-300';
  hdr.innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5 min-w-0 font-mono">
      <span class="font-bold text-white font-sans">${sec.name}</span>
      <span class="${flowCls} font-bold">${_fmtFlowB(sec.netFlowB)}</span>
      <span class="${pctCls}">${_fmtPct(sec.changePct)}</span>
      <span class="text-slate-400">總額${sec.totalAmtB.toFixed(1)}億(${sec.sharePct.toFixed(1)}%)</span>
      <span class="text-slate-400">漲${sec.upCount}/跌${sec.downCount}</span>
    </div>
    <button type="button" onclick="closeMoneyFlowDetail()" class="px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer shrink-0">✕</button>
  `;
  const stks = sec.topStocks || [];
  if (!stks.length) {
    listEl.innerHTML = '<div class="text-center text-slate-500 py-2">無成分股明細</div>';
    return;
  }
  listEl.innerHTML = stks.map(st => {
    const safeName = String(st.name || st.code).replace(/'/g, "\\'");
    const cCls = st.changePct > 0 ? 'text-terminal-up' : (st.changePct < 0 ? 'text-terminal-down' : 'text-slate-300');
    const isCur = state.currentStockId === st.code;
    return `
      <div onclick="selectMarketStock('${st.code}', '${st.market || 'tse'}', '${safeName}')" class="flex items-center justify-between gap-1.5 py-1 px-1 rounded cursor-pointer transition-colors ${isCur ? 'bg-sky-500/20 text-white' : 'hover:bg-slate-800/80 text-slate-200'}">
        <div class="flex items-center gap-1.5 min-w-0 truncate">
          <span class="font-bold text-white">${st.code}</span>
          <span class="font-sans text-slate-300 truncate">${st.name}</span>
        </div>
        <div class="flex items-center gap-2 shrink-0 tabular-nums">
          <span class="${cCls} font-semibold w-12 text-right">${Number(st.price).toFixed(2)}</span>
          <span class="${cCls} font-bold w-14 text-right">${_fmtPct(st.changePct)}</span>
          <span class="text-amber-300/90 w-14 text-right">${Number(st.amountB).toFixed(1)}億</span>
        </div>
      </div>`;
  }).join('');
}

function renderMoneyFlowCanvas() {
  const stage = document.getElementById('moneyFlowStage');
  const canvas = document.getElementById('moneyFlowCanvas');
  const emptyEl = document.getElementById('moneyFlowEmptyMsg');
  if (!stage || !canvas) return;

  const data = _mfState.dataByMarket[_mfState.market];
  const sectors = data?.sectors || [];
  if (!sectors.length) {
    _mfState.hitRegions = [];
    return;
  }

  const w = Math.max(180, stage.clientWidth);
  const h = Math.max(140, stage.clientHeight);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (emptyEl) emptyEl.classList.add('hidden');
  _mfState.hitRegions = [];

  if (_mfState.view === 'heatmap') {
    _drawMoneyFlowHeatmap(ctx, sectors, w, h);
  } else if (_mfState.view === 'bubble') {
    _drawMoneyFlowBubble(ctx, sectors, w, h);
  } else {
    _drawMoneyFlowBar(ctx, sectors, w, h);
  }
}

function _roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function _pickBarSectors(sectors) {
  if (_mfState.scope === 'all') {
    return [...sectors].sort((a, b) => b.netFlowB - a.netFlowB);
  }
  const positives = sectors.filter(s => s.netFlowB >= 0).sort((a, b) => b.netFlowB - a.netFlowB);
  const negatives = sectors.filter(s => s.netFlowB < 0).sort((a, b) => a.netFlowB - b.netFlowB);
  const topIn = positives.slice(0, 5);
  // Outflow bars ordered from smaller negative to largest negative (matching reference visual left→right)
  const topOut = negatives.slice(0, 5).reverse();
  let combined = [...topIn, ...topOut];
  if (combined.length < Math.min(10, sectors.length)) {
    const used = new Set(combined.map(s => s.name));
    for (const s of sectors) {
      if (combined.length >= 10) break;
      if (!used.has(s.name)) {
        combined.push(s);
        used.add(s.name);
      }
    }
  }
  return combined;
}

function _drawMoneyFlowBar(ctx, sectors, w, h) {
  const list = _pickBarSectors(sectors);
  if (!list.length) return;

  const isDense = list.length > 12;
  const padL = 38;
  const padR = 10;
  const padT = 26;
  const padB = isDense ? 54 : 38;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  let maxV = Math.max(10, ...list.map(s => s.netFlowB));
  let minV = Math.min(0, ...list.map(s => s.netFlowB));
  // Ensure breathing room for top/bottom value badges
  maxV = maxV * 1.18;
  minV = minV < 0 ? minV * 1.35 : -maxV * 0.12;
  if (minV > -maxV * 0.15 && list.some(s => s.netFlowB < 0)) {
    minV = -maxV * 0.22;
  }
  const rangeV = Math.max(1, maxV - minV);
  const yOf = (val) => padT + ((maxV - val) / rangeV) * plotH;
  const zeroY = yOf(0);

  // Horizontal gridlines + Y-axis labels
  const tickCount = 5;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= tickCount; i++) {
    const tv = minV + (rangeV * i) / tickCount;
    const ty = yOf(tv);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, ty);
    ctx.lineTo(w - padR, ty);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    const lbl = Math.abs(tv) >= 100 ? Math.round(tv).toString() : tv.toFixed(0);
    ctx.fillText(lbl, padL - 5, ty);
  }

  // Zero baseline
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(padL, zeroY);
  ctx.lineTo(w - padR, zeroY);
  ctx.stroke();

  const n = list.length;
  const slotW = plotW / n;
  const barW = Math.max(6, Math.min(46, slotW * 0.66));

  for (let i = 0; i < n; i++) {
    const sec = list[i];
    const cx = padL + slotW * (i + 0.5);
    const bx = cx - barW / 2;
    const byVal = yOf(sec.netFlowB);
    const topY = Math.min(zeroY, byVal);
    const rawH = Math.abs(byVal - zeroY);
    const barH = Math.max(sec.netFlowB === 0 ? 1 : 3, rawH);
    const fill = mfColorForChangePct(sec.changePct);
    const isHot = sec.name === _mfState.hoveredSectorName || sec.name === _mfState.selectedSectorName;

    // Bar body
    ctx.fillStyle = fill;
    _roundRectPath(ctx, bx, topY, barW, barH, Math.min(3, barW / 3));
    ctx.fill();
    if (isHot) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Hit region covers whole column for effortless hover & click
    _mfState.hitRegions.push({
      kind: 'rect',
      x: padL + slotW * i,
      y: padT - 18,
      w: slotW,
      h: plotH + 46,
      sector: sec,
    });

    // Value callout pill (shown on top10 mode, or when hovered/selected in dense mode)
    if (!isDense || isHot || i < 3 || i >= n - 2) {
      const txt = _fmtFlowB(sec.netFlowB);
      ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(txt).width;
      const pillW = tw + 8;
      const pillH = 15;
      const px = Math.max(padL + 1, Math.min(w - padR - pillW - 1, cx - pillW / 2));
      const py = sec.netFlowB >= 0
        ? Math.max(3, topY - pillH - 4)
        : Math.min(padT + plotH - pillH, topY + barH + 4);

      ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
      _roundRectPath(ctx, px, py, pillW, pillH, 3);
      ctx.fill();
      ctx.strokeStyle = sec.netFlowB >= 0 ? 'rgba(248, 113, 113, 0.7)' : 'rgba(74, 222, 128, 0.7)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.fillStyle = sec.netFlowB >= 0 ? '#fca5a5' : '#86efac';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, px + pillW / 2, py + pillH / 2 + 0.5);
    }

    // Bottom industry label
    const shortNm = sec.name.length > 5 && !isDense ? `${sec.name.slice(0, 4)}..` : (isDense && sec.name.length > 4 ? sec.name.slice(0, 4) : sec.name);
    ctx.save();
    ctx.fillStyle = isHot ? '#fde68a' : '#cbd5e1';
    ctx.font = isDense ? '9px "Microsoft JhengHei", sans-serif' : '10px "Microsoft JhengHei", sans-serif';
    if (isDense || slotW < 46) {
      ctx.translate(cx, padT + plotH + 8);
      ctx.rotate(-0.48);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(shortNm, 0, 0);
    } else {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(shortNm, cx, padT + plotH + 8);
    }
    ctx.restore();
  }
}

// Squarified Treemap Layout for Heatmap Mode
function _squarifyLayout(items, x, y, w, h) {
  const rects = [];
  if (!items.length || w <= 0 || h <= 0) return rects;
  const totalVal = items.reduce((acc, it) => acc + it._weight, 0);
  if (totalVal <= 0) return rects;

  let rem = items.map(it => ({ ...it, _area: (it._weight / totalVal) * w * h }));
  let rx = x, ry = y, rw = w, rh = h;

  const worstRatio = (row, sideLen) => {
    if (!row.length || sideLen <= 0) return Infinity;
    const sum = row.reduce((a, b) => a + b._area, 0);
    if (sum <= 0) return Infinity;
    let maxA = 0, minA = Infinity;
    for (const r of row) {
      if (r._area > maxA) maxA = r._area;
      if (r._area < minA) minA = r._area;
    }
    const s2 = sideLen * sideLen;
    return Math.max((s2 * maxA) / (sum * sum), (sum * sum) / (s2 * Math.max(1e-6, minA)));
  };

  while (rem.length) {
    const horizontal = rw >= rh;
    const side = horizontal ? rh : rw;
    const row = [rem.shift()];
    while (rem.length) {
      const cand = rem[0];
      if (worstRatio([...row, cand], side) <= worstRatio(row, side)) {
        row.push(rem.shift());
      } else {
        break;
      }
    }
    const rowArea = row.reduce((a, b) => a + b._area, 0);
    if (horizontal) {
      const stripW = side > 0 ? rowArea / side : 0;
      let cy = ry;
      for (const it of row) {
        const ch = stripW > 0 ? it._area / stripW : 0;
        rects.push({ x: rx, y: cy, w: stripW, h: ch, sector: it });
        cy += ch;
      }
      rx += stripW;
      rw = Math.max(0, rw - stripW);
    } else {
      const stripH = side > 0 ? rowArea / side : 0;
      let cx = rx;
      for (const it of row) {
        const cw = stripH > 0 ? it._area / stripH : 0;
        rects.push({ x: cx, y: ry, w: cw, h: stripH, sector: it });
        cx += cw;
      }
      ry += stripH;
      rh = Math.max(0, rh - stripH);
    }
  }
  return rects;
}

function _drawMoneyFlowHeatmap(ctx, sectors, w, h) {
  const pad = 4;
  const sorted = [...sectors]
    .filter(s => s.totalAmtB > 0)
    .sort((a, b) => b.totalAmtB - a.totalAmtB)
    .map(s => ({ ...s, _weight: Math.max(0.2, Math.pow(s.totalAmtB, 0.78)) }));

  const rects = _squarifyLayout(sorted, pad, pad, w - pad * 2, h - pad * 2);

  for (const r of rects) {
    const sec = r.sector;
    const fill = mfColorForChangePct(sec.changePct);
    const fg = mfTextColorForFill(fill);
    const isHot = sec.name === _mfState.hoveredSectorName || sec.name === _mfState.selectedSectorName;

    const gx = r.x + 1;
    const gy = r.y + 1;
    const gw = Math.max(1, r.w - 2);
    const gh = Math.max(1, r.h - 2);

    ctx.fillStyle = fill;
    _roundRectPath(ctx, gx, gy, gw, gh, 3);
    ctx.fill();

    ctx.strokeStyle = isHot ? '#fde047' : 'rgba(11, 15, 23, 0.85)';
    ctx.lineWidth = isHot ? 2.2 : 1;
    ctx.stroke();

    _mfState.hitRegions.push({ kind: 'rect', x: gx, y: gy, w: gw, h: gh, sector: sec });

    if (gw < 28 || gh < 16) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(gx + 2, gy + 2, Math.max(0, gw - 4), Math.max(0, gh - 4));
    ctx.clip();

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = gx + gw / 2;
    const cy = gy + gh / 2;

    if (gw >= 78 && gh >= 56) {
      ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
      ctx.fillText(sec.name, cx, cy - 14);
      ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(_fmtFlowB(sec.netFlowB), cx, cy + 1);
      ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${_fmtPct(sec.changePct)} · ${sec.sharePct.toFixed(1)}%`, cx, cy + 15);
    } else if (gw >= 52 && gh >= 34) {
      ctx.font = 'bold 10px "Microsoft JhengHei", sans-serif';
      ctx.fillText(sec.name.slice(0, 5), cx, cy - 6);
      ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${_fmtPct(sec.changePct)}`, cx, cy + 7);
    } else {
      ctx.font = 'bold 9px "Microsoft JhengHei", sans-serif';
      ctx.fillText(sec.name.slice(0, 3), cx, cy);
    }
    ctx.restore();
  }
}

function _drawMoneyFlowBubble(ctx, sectors, w, h) {
  const valid = sectors.filter(s => s.totalAmtB > 0);
  if (!valid.length) return;

  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  const maxAbsX = Math.max(2.0, ...valid.map(s => Math.abs(s.changePct))) * 1.18;
  const minX = -maxAbsX;
  const maxX = maxAbsX;

  let maxY = Math.max(10, ...valid.map(s => s.netFlowB)) * 1.18;
  let minY = Math.min(-10, ...valid.map(s => s.netFlowB)) * 1.18;
  if (maxY - minY < 20) {
    maxY += 10;
    minY -= 10;
  }

  const xOf = (v) => padL + ((v - minX) / (maxX - minX)) * plotW;
  const yOf = (v) => padT + ((maxY - v) / (maxY - minY)) * plotH;
  const zeroX = xOf(0);
  const zeroY = yOf(0);

  // Grid & Axes
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let i = 0; i <= 4; i++) {
    const xv = minX + ((maxX - minX) * i) / 4;
    const xp = xOf(xv);
    ctx.beginPath();
    ctx.moveTo(xp, padT);
    ctx.lineTo(xp, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${xv > 0 ? '+' : ''}${xv.toFixed(1)}%`, xp, padT + plotH + 5);

    const yv = minY + ((maxY - minY) * i) / 4;
    const yp = yOf(yv);
    ctx.beginPath();
    ctx.moveTo(padL, yp);
    ctx.lineTo(padL + plotW, yp);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(yv)}億`, padL - 5, yp);
  }

  // Zero crosshair axes
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(zeroX, padT);
  ctx.lineTo(zeroX, padT + plotH);
  ctx.moveTo(padL, zeroY);
  ctx.lineTo(padL + plotW, zeroY);
  ctx.stroke();
  ctx.restore();

  // Subtle quadrant labels
  ctx.font = '9px "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = 'rgba(252, 165, 165, 0.45)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText('強勢吸金 (價漲金入)', padL + plotW - 4, padT + 3);
  ctx.fillStyle = 'rgba(134, 239, 172, 0.45)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('資金撤離 (價跌金出)', padL + 4, padT + plotH - 3);

  const maxAmt = Math.max(1, ...valid.map(s => s.totalAmtB));
  const maxR = Math.max(18, Math.min(34, Math.min(plotW, plotH) * 0.16));
  const minR = 8;

  // Draw largest bubbles first so smaller bubbles remain clickable on top
  const drawOrder = [...valid].sort((a, b) => b.totalAmtB - a.totalAmtB);
  const placedLabels = [];

  for (const sec of drawOrder) {
    const cx = Math.max(padL + minR, Math.min(padL + plotW - minR, xOf(sec.changePct)));
    const cy = Math.max(padT + minR, Math.min(padT + plotH - minR, yOf(sec.netFlowB)));
    const r = minR + Math.sqrt(sec.totalAmtB / maxAmt) * (maxR - minR);
    const fill = mfColorForChangePct(sec.changePct);
    const isHot = sec.name === _mfState.hoveredSectorName || sec.name === _mfState.selectedSectorName;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.globalAlpha = isHot ? 0.92 : 0.72;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = isHot ? '#fde047' : 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = isHot ? 2.2 : 1.1;
    ctx.stroke();
    ctx.restore();

    _mfState.hitRegions.push({ kind: 'circle', cx, cy, r, sector: sec });

    // Label top bubbles or hovered/selected without crowding
    const overlaps = placedLabels.some(p => Math.abs(p.x - cx) < 42 && Math.abs(p.y - cy) < 16);
    if (isHot || (r >= 14 && !overlaps)) {
      placedLabels.push({ x: cx, y: cy });
      ctx.font = isHot ? 'bold 10.5px "Microsoft JhengHei", sans-serif' : 'bold 9.5px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0b0f17';
      ctx.fillText(sec.name.slice(0, 4), cx + 0.8, cy + 0.8);
      ctx.fillStyle = isHot ? '#fef08a' : '#ffffff';
      ctx.fillText(sec.name.slice(0, 4), cx, cy);
    }
  }
}
