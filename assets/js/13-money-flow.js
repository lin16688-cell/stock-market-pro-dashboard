/* Module: 13-money-flow.js — Real-time Taiwan Industry Money Flow (Bar / Treemap Heatmap / Bubble Chart + Custom Style) */

const MONEY_FLOW_CFG_KEY = 'sector_money_flow_cfg_v1';

const MF_FONT_OPTIONS = {
  jhenghei: { label: '微軟正黑體', css: '"Microsoft JhengHei", "Noto Sans TC", sans-serif' },
  mono: { label: '等寬字體 (Mono)', css: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
  pingfang: { label: '黑體 / 系統字', css: '"PingFang TC", "Segoe UI", "Microsoft JhengHei", sans-serif' },
  serif: { label: '明體 / 襯線', css: '"PMingLiU", "Noto Serif TC", Georgia, serif' },
};

const MF_COLOR_PRESETS = {
  classic: {
    label: '經典紅綠',
    bgColor: '#0b0f17',
    labelColor: '#cbd5e1',
    cDn3: '#15803d',
    cDn2: '#22c55e',
    cDn1: '#4ade80',
    cFlat: '#64748b',
    cUp1: '#f87171',
    cUp2: '#ef4444',
    cUp3: '#dc2626',
  },
  vivid: {
    label: '高對比亮彩',
    bgColor: '#070a12',
    labelColor: '#f1f5f9',
    cDn3: '#059669',
    cDn2: '#10b981',
    cDn1: '#34d399',
    cFlat: '#475569',
    cUp1: '#fb7185',
    cUp2: '#f43f5e',
    cUp3: '#e11d48',
  },
  soft: {
    label: '柔和護眼',
    bgColor: '#111622',
    labelColor: '#cbd5e1',
    cDn3: '#2f855a',
    cDn2: '#48bb78',
    cDn1: '#9ae6b4',
    cFlat: '#718096',
    cUp1: '#feb2b2',
    cUp2: '#fc8181',
    cUp3: '#e53e3e',
  },
};

function getDefaultMoneyFlowStyle() {
  return {
    fontFamily: 'jhenghei',
    fontScale: 100, // 75 ~ 160 (%)
    bgColor: MF_COLOR_PRESETS.classic.bgColor,
    labelColor: MF_COLOR_PRESETS.classic.labelColor,
    cDn3: MF_COLOR_PRESETS.classic.cDn3,
    cDn2: MF_COLOR_PRESETS.classic.cDn2,
    cDn1: MF_COLOR_PRESETS.classic.cDn1,
    cFlat: MF_COLOR_PRESETS.classic.cFlat,
    cUp1: MF_COLOR_PRESETS.classic.cUp1,
    cUp2: MF_COLOR_PRESETS.classic.cUp2,
    cUp3: MF_COLOR_PRESETS.classic.cUp3,
  };
}

function _normalizeMoneyFlowStyle(raw) {
  const def = getDefaultMoneyFlowStyle();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const hex = (v, fb) => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : fb);
  const sc = parseInt(s.fontScale, 10);
  return {
    fontFamily: MF_FONT_OPTIONS[s.fontFamily] ? s.fontFamily : def.fontFamily,
    fontScale: Number.isFinite(sc) ? Math.max(75, Math.min(160, sc)) : def.fontScale,
    bgColor: hex(s.bgColor, def.bgColor),
    labelColor: hex(s.labelColor, def.labelColor),
    cDn3: hex(s.cDn3, def.cDn3),
    cDn2: hex(s.cDn2, def.cDn2),
    cDn1: hex(s.cDn1, def.cDn1),
    cFlat: hex(s.cFlat, def.cFlat),
    cUp1: hex(s.cUp1, def.cUp1),
    cUp2: hex(s.cUp2, def.cUp2),
    cUp3: hex(s.cUp3, def.cUp3),
  };
}

const _mfState = (() => {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(MONEY_FLOW_CFG_KEY) || '{}') || {};
  } catch (_e) {}
  return {
    view: ['bar', 'heatmap', 'bubble'].includes(saved.view) ? saved.view : 'bar',
    market: ['all', 'tse', 'otc'].includes(saved.market) ? saved.market : 'all',
    scope: ['top10', 'all'].includes(saved.scope) ? saved.scope : 'top10',
    style: _normalizeMoneyFlowStyle(saved.style),
    stylePanelOpen: false,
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
      style: _mfState.style,
    }));
  } catch (_e) {}
}

function _mfFontCss() {
  return (MF_FONT_OPTIONS[_mfState.style.fontFamily] || MF_FONT_OPTIONS.jhenghei).css;
}

function _mfScale() {
  return Math.max(0.75, Math.min(1.6, (Number(_mfState.style.fontScale) || 100) / 100));
}

function _hexLuminance(hex) {
  const s = String(hex || '#000000').replace('#', '');
  if (s.length !== 6) return 0.5;
  const r = parseInt(s.slice(0, 2), 16) / 255;
  const g = parseInt(s.slice(2, 4), 16) / 255;
  const b = parseInt(s.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function mfTextColorForFill(fillHex) {
  return _hexLuminance(fillHex) > 0.62 ? '#0b0f17' : '#ffffff';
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

function toggleMoneyFlowStylePanel() {
  _mfState.stylePanelOpen = !_mfState.stylePanelOpen;
  renderMoneyFlowStylePanel();
  syncMoneyFlowControlsUI();
  requestAnimationFrame(() => renderMoneyFlowCanvas());
}

function updateMoneyFlowStyleField(field, val, isLiveInput = false) {
  const st = _mfState.style;
  if (field === 'fontFamily') {
    if (MF_FONT_OPTIONS[val]) st.fontFamily = val;
  } else if (field === 'fontScale') {
    const n = parseInt(val, 10);
    if (Number.isFinite(n)) st.fontScale = Math.max(75, Math.min(160, n));
  } else if (Object.prototype.hasOwnProperty.call(st, field)) {
    if (/^#[0-9a-f]{6}$/i.test(String(val || '').trim())) {
      st[field] = String(val).trim();
    }
  }
  _saveMoneyFlowCfg();
  applyMoneyFlowStyleToDom();
  if (isLiveInput) {
    const lbl = document.getElementById('mfFontScaleVal');
    if (lbl) lbl.textContent = `${st.fontScale}%`;
  } else {
    renderMoneyFlowStylePanel();
  }
  renderMoneyFlowDetailBar();
  renderMoneyFlowCanvas();
}

function stepMoneyFlowFontScale(delta) {
  const cur = Number(_mfState.style.fontScale) || 100;
  const next = delta === 0 ? 100 : Math.max(75, Math.min(160, cur + delta));
  updateMoneyFlowStyleField('fontScale', next, false);
}

function applyMoneyFlowColorPreset(presetKey) {
  const p = MF_COLOR_PRESETS[presetKey];
  if (!p) return;
  const st = _mfState.style;
  st.bgColor = p.bgColor;
  st.labelColor = p.labelColor;
  st.cDn3 = p.cDn3;
  st.cDn2 = p.cDn2;
  st.cDn1 = p.cDn1;
  st.cFlat = p.cFlat;
  st.cUp1 = p.cUp1;
  st.cUp2 = p.cUp2;
  st.cUp3 = p.cUp3;
  _saveMoneyFlowCfg();
  applyMoneyFlowStyleToDom();
  renderMoneyFlowStylePanel();
  renderMoneyFlowCanvas();
}

function resetMoneyFlowStyle() {
  _mfState.style = getDefaultMoneyFlowStyle();
  _saveMoneyFlowCfg();
  applyMoneyFlowStyleToDom();
  renderMoneyFlowStylePanel();
  renderMoneyFlowDetailBar();
  renderMoneyFlowCanvas();
}

function applyMoneyFlowStyleToDom() {
  const st = _mfState.style;
  const fontCss = _mfFontCss();
  const sc = _mfScale();

  const stage = document.getElementById('moneyFlowStage');
  if (stage) {
    stage.style.backgroundColor = st.bgColor;
  }
  const body = document.getElementById('moneyFlowBody');
  if (body) {
    body.style.fontFamily = fontCss;
  }
  const detailBar = document.getElementById('moneyFlowDetailBar');
  if (detailBar) {
    detailBar.style.fontSize = `${Math.round(10.5 * sc * 10) / 10}px`;
  }
  const tip = document.getElementById('moneyFlowTooltip');
  if (tip) {
    tip.style.fontFamily = fontCss;
    tip.style.fontSize = `${Math.round(10.5 * sc * 10) / 10}px`;
  }
  const legBar = document.getElementById('mfLegendBar');
  if (legBar) {
    legBar.querySelectorAll('[data-mf-leg]').forEach((chip) => {
      const key = chip.getAttribute('data-mf-leg');
      const col = st[key];
      if (col) {
        chip.style.backgroundColor = col;
        chip.style.color = mfTextColorForFill(col);
      }
    });
  }
}

function renderMoneyFlowStylePanel() {
  const panel = document.getElementById('moneyFlowStylePanel');
  if (!panel) return;
  panel.classList.toggle('hidden', !_mfState.stylePanelOpen);
  if (!_mfState.stylePanelOpen) return;

  const st = _mfState.style;
  const fontOptsHtml = Object.entries(MF_FONT_OPTIONS).map(([k, info]) =>
    `<option value="${k}" ${st.fontFamily === k ? 'selected' : ''}>${info.label}</option>`
  ).join('');

  const colorChips = [
    ['cDn3', '-3%'],
    ['cDn2', '-2%'],
    ['cDn1', '-1%'],
    ['cFlat', '0%'],
    ['cUp1', '+1%'],
    ['cUp2', '+2%'],
    ['cUp3', '+3%'],
  ].map(([k, lbl]) => `
    <label class="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-slate-900/90 border border-slate-700/80 cursor-pointer" title="調整 ${lbl} 顏色">
      <input type="color" value="${st[k]}" oninput="updateMoneyFlowStyleField('${k}', this.value, true)" onchange="updateMoneyFlowStyleField('${k}', this.value, false)" class="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer">
      <span class="font-mono text-[9.5px] text-slate-300">${lbl}</span>
    </label>
  `).join('');

  panel.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-1.5">
      <div class="flex flex-wrap items-center gap-1.5">
        <label class="inline-flex items-center gap-1 text-slate-300">
          <span>字體</span>
          <select onchange="updateMoneyFlowStyleField('fontFamily', this.value, false)" class="bg-terminal-bg border border-terminal-border rounded px-1 py-0.5 text-[10px] text-white cursor-pointer">
            ${fontOptsHtml}
          </select>
        </label>
        <div class="inline-flex items-center gap-1 text-slate-300">
          <span>大小</span>
          <button type="button" onclick="stepMoneyFlowFontScale(-10)" class="px-1 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">A-</button>
          <input type="range" min="75" max="160" step="5" value="${st.fontScale}" oninput="updateMoneyFlowStyleField('fontScale', this.value, true)" onchange="updateMoneyFlowStyleField('fontScale', this.value, false)" class="w-16 accent-amber-400 cursor-pointer">
          <button type="button" onclick="stepMoneyFlowFontScale(10)" class="px-1 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">A+</button>
          <span id="mfFontScaleVal" onclick="stepMoneyFlowFontScale(0)" title="點擊還原 100%" class="font-mono text-amber-300 font-bold cursor-pointer min-w-[30px] text-right">${st.fontScale}%</span>
        </div>
      </div>
      <div class="flex items-center gap-1">
        <button type="button" onclick="resetMoneyFlowStyle()" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 cursor-pointer">↺ 預設</button>
        <button type="button" onclick="toggleMoneyFlowStylePanel()" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer">✕</button>
      </div>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-800/90">
      <div class="flex flex-wrap items-center gap-1.5">
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer">
          <span>背景</span>
          <input type="color" value="${st.bgColor}" oninput="updateMoneyFlowStyleField('bgColor', this.value, true)" onchange="updateMoneyFlowStyleField('bgColor', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
        </label>
        <label class="inline-flex items-center gap-1 text-slate-300 cursor-pointer">
          <span>文字</span>
          <input type="color" value="${st.labelColor}" oninput="updateMoneyFlowStyleField('labelColor', this.value, true)" onchange="updateMoneyFlowStyleField('labelColor', this.value, false)" class="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer">
        </label>
      </div>
      <div class="flex items-center gap-1">
        <span class="text-slate-400">主題：</span>
        <button type="button" onclick="applyMoneyFlowColorPreset('classic')" class="px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700 cursor-pointer">經典</button>
        <button type="button" onclick="applyMoneyFlowColorPreset('vivid')" class="px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 cursor-pointer">亮彩</button>
        <button type="button" onclick="applyMoneyFlowColorPreset('soft')" class="px-1.5 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 cursor-pointer">護眼</button>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-1 pt-0.5">
      <span class="text-slate-400 mr-0.5">色階：</span>
      ${colorChips}
    </div>
  `;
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
  const stBtn = document.getElementById('mfStyleBtn');
  if (stBtn) {
    stBtn.className = _mfState.stylePanelOpen
      ? 'px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400 text-amber-200 font-semibold cursor-pointer'
      : 'px-1.5 py-0.5 rounded bg-terminal-bg border border-terminal-border text-amber-300 hover:border-amber-400 cursor-pointer';
  }
  applyMoneyFlowStyleToDom();
}

function mfColorForChangePct(pct) {
  const v = Number(pct) || 0;
  const st = _mfState.style;
  if (v <= -2.5) return st.cDn3;
  if (v <= -1.5) return st.cDn2;
  if (v < -0.25) return st.cDn1;
  if (v <= 0.25) return st.cFlat;
  if (v < 1.5) return st.cUp1;
  if (v < 2.5) return st.cUp2;
  return st.cUp3;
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
      <span class="font-bold text-white">${sec.name}</span>
      <span class="${pctCls} font-bold">${_fmtPct(sec.changePct)}</span>
    </div>
    <div class="space-y-0.5 text-[0.95em]">
      <div class="flex justify-between gap-2"><span class="text-slate-400">淨資金流向</span><b class="${flowCls}">${_fmtFlowB(sec.netFlowB)}</b></div>
      <div class="flex justify-between gap-2"><span class="text-slate-400">產業總成交額</span><span class="text-slate-200">${_fmtFlowB(sec.totalAmtB, false)} (${sec.sharePct.toFixed(1)}%)</span></div>
      <div class="flex justify-between gap-2"><span class="text-slate-400">上漲／下跌額</span><span class="text-slate-300"><b class="text-rose-300">${sec.upAmtB.toFixed(1)}</b> / <b class="text-emerald-300">${sec.downAmtB.toFixed(1)}</b>億</span></div>
      <div class="flex justify-between gap-2"><span class="text-slate-400">家數 (漲/跌/平)</span><span class="text-slate-300">${sec.upCount} / ${sec.downCount} / ${sec.flatCount}</span></div>
      <div class="text-[0.85em] text-amber-300/90 pt-0.5">點擊檢視領頭成分股</div>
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
  renderMoneyFlowStylePanel();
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
      const curData = _mfState.dataByMarket[_mfState.market];
      const shouldPoll = Boolean(state.bridgeStatus?.marketOpen || curData?.isLive);
      if (
        document.visibilityState === 'visible' &&
        state.instCardMode === 'money_flow' &&
        shouldPoll &&
        !_mfState.loading
      ) {
        loadSectorMoneyFlow(false);
      }
    }, 10000);
  }
}

function _renderMoneyFlowHeaderAndViews(data) {
  const metaEl = document.getElementById('mfMetaText');
  if (metaEl && data) {
    const netCls = data.totalNetFlowB >= 0 ? 'text-rose-300' : 'text-emerald-300';
    const liveBadge = data.isLive
      ? `<span class="inline-flex items-center gap-1 px-1 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>即時 ${data.updatedAt || ''}</span>`
      : `<span class="text-slate-400">${data.tradeDate || ''}</span>`;
    metaEl.innerHTML = `${liveBadge} · 總額 <b class="text-slate-200">${Number(data.totalMarketAmtB || 0).toFixed(0)}億</b> · 淨流 <b class="${netCls}">${_fmtFlowB(data.totalNetFlowB)}</b>`;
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
  const sc = _mfScale();
  bar.style.fontSize = `${Math.round(10.5 * sc * 10) / 10}px`;
  const flowCls = sec.netFlowB >= 0 ? 'text-rose-300' : 'text-emerald-300';
  const pctCls = sec.changePct >= 0 ? 'text-rose-300' : 'text-emerald-300';
  hdr.innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5 min-w-0">
      <span class="font-bold text-white">${sec.name}</span>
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
          <span class="text-slate-300 truncate">${st.name}</span>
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

  // Fill user background color directly on canvas
  ctx.fillStyle = _mfState.style.bgColor;
  ctx.fillRect(0, 0, w, h);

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

  const sc = _mfScale();
  const fontCss = _mfFontCss();
  const lblCol = _mfState.style.labelColor;
  const bgCol = _mfState.style.bgColor;
  const isLightBg = _hexLuminance(bgCol) > 0.6;
  const isDense = list.length > 12;

  const axisFs = Math.max(8, Math.round(10 * sc));
  const badgeFs = Math.max(8, Math.round(9.5 * sc));
  const xLblFs = Math.max(8, Math.round((isDense ? 9 : 10) * sc));

  const padL = Math.round(36 + (sc - 1) * 14);
  const padR = 10;
  const padT = Math.round(24 + (sc - 1) * 10);
  const padB = Math.round((isDense ? 52 : 36) + (sc - 1) * 14);
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  let maxV = Math.max(10, ...list.map(s => s.netFlowB));
  let minV = Math.min(0, ...list.map(s => s.netFlowB));
  maxV = maxV * 1.2;
  minV = minV < 0 ? minV * 1.38 : -maxV * 0.12;
  if (minV > -maxV * 0.15 && list.some(s => s.netFlowB < 0)) {
    minV = -maxV * 0.22;
  }
  const rangeV = Math.max(1, maxV - minV);
  const yOf = (val) => padT + ((maxV - val) / rangeV) * plotH;
  const zeroY = yOf(0);

  const tickCount = 5;
  ctx.font = `${axisFs}px ${fontCss}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= tickCount; i++) {
    const tv = minV + (rangeV * i) / tickCount;
    const ty = yOf(tv);
    ctx.strokeStyle = isLightBg ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, ty);
    ctx.lineTo(w - padR, ty);
    ctx.stroke();

    ctx.fillStyle = lblCol;
    const lbl = Math.abs(tv) >= 100 ? Math.round(tv).toString() : tv.toFixed(0);
    ctx.fillText(lbl, padL - 5, ty);
  }

  ctx.strokeStyle = isLightBg ? 'rgba(15, 23, 42, 0.45)' : 'rgba(148, 163, 184, 0.45)';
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

    ctx.fillStyle = fill;
    _roundRectPath(ctx, bx, topY, barW, barH, Math.min(3, barW / 3));
    ctx.fill();
    if (isHot) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    _mfState.hitRegions.push({
      kind: 'rect',
      x: padL + slotW * i,
      y: padT - 18,
      w: slotW,
      h: plotH + 46,
      sector: sec,
    });

    if (!isDense || isHot || i < 3 || i >= n - 2) {
      const txt = _fmtFlowB(sec.netFlowB);
      ctx.font = `bold ${badgeFs}px ${fontCss}`;
      const tw = ctx.measureText(txt).width;
      const pillW = tw + 8;
      const pillH = Math.max(14, Math.round(badgeFs * 1.55));
      const px = Math.max(padL + 1, Math.min(w - padR - pillW - 1, cx - pillW / 2));
      const py = sec.netFlowB >= 0
        ? Math.max(3, topY - pillH - 4)
        : Math.min(padT + plotH - pillH, topY + barH + 4);

      ctx.fillStyle = isLightBg ? 'rgba(255, 255, 255, 0.94)' : 'rgba(11, 15, 23, 0.92)';
      _roundRectPath(ctx, px, py, pillW, pillH, 3);
      ctx.fill();
      ctx.strokeStyle = sec.netFlowB >= 0 ? _mfState.style.cUp2 : _mfState.style.cDn2;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.fillStyle = sec.netFlowB >= 0
        ? (isLightBg ? _mfState.style.cUp3 : _mfState.style.cUp1)
        : (isLightBg ? _mfState.style.cDn3 : _mfState.style.cDn1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, px + pillW / 2, py + pillH / 2 + 0.5);
    }

    const shortNm = sec.name.length > 5 && !isDense ? `${sec.name.slice(0, 4)}..` : (isDense && sec.name.length > 4 ? sec.name.slice(0, 4) : sec.name);
    ctx.save();
    ctx.fillStyle = isHot ? '#fbbf24' : lblCol;
    ctx.font = `${xLblFs}px ${fontCss}`;
    if (isDense || slotW < 46 * sc) {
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
  const sc = _mfScale();
  const fontCss = _mfFontCss();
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

    ctx.strokeStyle = isHot ? '#fde047' : _mfState.style.bgColor;
    ctx.lineWidth = isHot ? 2.2 : 1.2;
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

    const lgTitle = Math.max(9, Math.round(11.5 * sc));
    const lgFlow = Math.max(8.5, Math.round(10.5 * sc));
    const lgSub = Math.max(8, Math.round(9.5 * sc));
    const lineGap = Math.round(14 * sc);

    if (gw >= 78 && gh >= Math.max(52, lineGap * 3.5)) {
      ctx.font = `bold ${lgTitle}px ${fontCss}`;
      ctx.fillText(sec.name, cx, cy - lineGap);
      ctx.font = `bold ${lgFlow}px ${fontCss}`;
      ctx.fillText(_fmtFlowB(sec.netFlowB), cx, cy + 1);
      ctx.font = `${lgSub}px ${fontCss}`;
      ctx.fillText(`${_fmtPct(sec.changePct)} · ${sec.sharePct.toFixed(1)}%`, cx, cy + lineGap);
    } else if (gw >= 50 && gh >= Math.max(30, lineGap * 2)) {
      ctx.font = `bold ${Math.max(8.5, Math.round(10 * sc))}px ${fontCss}`;
      ctx.fillText(sec.name.slice(0, 5), cx, cy - Math.round(6 * sc));
      ctx.font = `bold ${Math.max(8, Math.round(9.5 * sc))}px ${fontCss}`;
      ctx.fillText(`${_fmtPct(sec.changePct)}`, cx, cy + Math.round(7 * sc));
    } else {
      ctx.font = `bold ${Math.max(8, Math.round(9 * sc))}px ${fontCss}`;
      ctx.fillText(sec.name.slice(0, 3), cx, cy);
    }
    ctx.restore();
  }
}

function _drawMoneyFlowBubble(ctx, sectors, w, h) {
  const valid = sectors.filter(s => s.totalAmtB > 0);
  if (!valid.length) return;

  const sc = _mfScale();
  const fontCss = _mfFontCss();
  const lblCol = _mfState.style.labelColor;
  const isLightBg = _hexLuminance(_mfState.style.bgColor) > 0.6;
  const axisFs = Math.max(8, Math.round(9.5 * sc));

  const padL = Math.round(42 + (sc - 1) * 14);
  const padR = 16;
  const padT = 18;
  const padB = Math.round(28 + (sc - 1) * 8);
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

  ctx.strokeStyle = isLightBg ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  ctx.font = `${axisFs}px ${fontCss}`;
  for (let i = 0; i <= 4; i++) {
    const xv = minX + ((maxX - minX) * i) / 4;
    const xp = xOf(xv);
    ctx.beginPath();
    ctx.moveTo(xp, padT);
    ctx.lineTo(xp, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = lblCol;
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

  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = isLightBg ? 'rgba(15, 23, 42, 0.45)' : 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(zeroX, padT);
  ctx.lineTo(zeroX, padT + plotH);
  ctx.moveTo(padL, zeroY);
  ctx.lineTo(padL + plotW, zeroY);
  ctx.stroke();
  ctx.restore();

  ctx.font = `${Math.max(8, Math.round(9 * sc))}px ${fontCss}`;
  ctx.fillStyle = isLightBg ? 'rgba(220, 38, 38, 0.55)' : 'rgba(252, 165, 165, 0.45)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText('強勢吸金 (價漲金入)', padL + plotW - 4, padT + 3);
  ctx.fillStyle = isLightBg ? 'rgba(21, 128, 61, 0.55)' : 'rgba(134, 239, 172, 0.45)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('資金撤離 (價跌金出)', padL + 4, padT + plotH - 3);

  const maxAmt = Math.max(1, ...valid.map(s => s.totalAmtB));
  const maxR = Math.max(18, Math.min(34, Math.min(plotW, plotH) * 0.16));
  const minR = 8;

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

    const overlaps = placedLabels.some(p => Math.abs(p.x - cx) < 42 * sc && Math.abs(p.y - cy) < 16 * sc);
    if (isHot || (r >= 14 && !overlaps)) {
      placedLabels.push({ x: cx, y: cy });
      const bFs = Math.max(8, Math.round((isHot ? 10.5 : 9.5) * sc));
      ctx.font = `bold ${bFs}px ${fontCss}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0b0f17';
      ctx.fillText(sec.name.slice(0, 4), cx + 0.8, cy + 0.8);
      ctx.fillStyle = isHot ? '#fef08a' : '#ffffff';
      ctx.fillText(sec.name.slice(0, 4), cx, cy);
    }
  }
}
