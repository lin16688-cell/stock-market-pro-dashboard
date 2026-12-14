/* Module: 00-dashboard-core.js — Shared perf utilities (rAF coalescing, caches, safe formatters) and lightweight extension bus */

(function initDashboardCore(global) {
  'use strict';

  const _listeners = new Map();
  const _modules = new Map();
  const _hexRgbaCache = new Map();
  let _cachedDateMapArr = null;
  let _cachedDateMapLen = -1;
  let _cachedDateMapLastDate = '';
  let _cachedDateMap = null;

  let _mainChartRafId = 0;
  let _allChartsRafId = 0;

  function on(eventName, handler) {
    if (!eventName || typeof handler !== 'function') return () => {};
    if (!_listeners.has(eventName)) _listeners.set(eventName, new Set());
    const set = _listeners.get(eventName);
    set.add(handler);
    return () => set.delete(handler);
  }

  function emit(eventName, payload) {
    const set = _listeners.get(eventName);
    if (!set || !set.size) return;
    set.forEach((fn) => {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[DashboardCore] listener error on "${eventName}":`, err);
      }
    });
  }

  function registerModule(id, descriptor) {
    if (!id) return false;
    _modules.set(String(id), { id: String(id), ...(descriptor || {}), registeredAt: Date.now() });
    emit('module:registered', { id: String(id), descriptor });
    return true;
  }

  function listModules() {
    return Array.from(_modules.values());
  }

  function safeFixed(val, digits = 2, fallback = '-') {
    const n = Number(val);
    return Number.isFinite(n) ? n.toFixed(digits) : fallback;
  }

  function hexToRgbaCached(hex, alpha) {
    const h = String(hex || '#38bdf8');
    const a = Number(alpha);
    const key = `${h}|${a}`;
    const hit = _hexRgbaCache.get(key);
    if (hit !== undefined) return hit;
    const clean = h.charCodeAt(0) === 35 ? h.slice(1) : h;
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    const out = `rgba(${r},${g},${b},${a})`;
    if (_hexRgbaCache.size > 512) _hexRgbaCache.clear();
    _hexRgbaCache.set(key, out);
    return out;
  }

  function getKlineDateIndexMap(arr) {
    if (!Array.isArray(arr) || !arr.length) return new Map();
    const len = arr.length;
    const lastDate = String(arr[len - 1]?.date || '');
    if (_cachedDateMap && _cachedDateMapArr === arr && _cachedDateMapLen === len && _cachedDateMapLastDate === lastDate) {
      return _cachedDateMap;
    }
    const map = new Map();
    for (let i = 0; i < len; i++) {
      map.set(arr[i].date, i);
    }
    _cachedDateMapArr = arr;
    _cachedDateMapLen = len;
    _cachedDateMapLastDate = lastDate;
    _cachedDateMap = map;
    return map;
  }

  function scheduleMainChartRender() {
    if (_mainChartRafId) return;
    _mainChartRafId = requestAnimationFrame(() => {
      _mainChartRafId = 0;
      if (typeof global.renderMainFinancialChart === 'function') {
        global.renderMainFinancialChart();
      }
    });
  }

  function scheduleAllChartsRender() {
    if (_allChartsRafId) return;
    _allChartsRafId = requestAnimationFrame(() => {
      _allChartsRafId = 0;
      if (typeof global.renderAllCharts === 'function') {
        global.renderAllCharts();
      }
    });
  }

  function buildClosePrefixSum(arr) {
    const n = arr ? arr.length : 0;
    const pref = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const c = Number(arr[i]?.close ?? arr[i]?.price ?? 0);
      pref[i + 1] = pref[i] + (Number.isFinite(c) ? c : 0);
    }
    return pref;
  }

  function buildWeightedPrefixSums(arr) {
    const n = arr ? arr.length : 0;
    const pref = new Float64Array(n + 1);
    const wPref = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const c = Number(arr[i]?.close ?? arr[i]?.price ?? 0);
      const v = Number.isFinite(c) ? c : 0;
      pref[i + 1] = pref[i] + v;
      wPref[i + 1] = wPref[i] + v * (i + 1);
    }
    return { pref, wPref };
  }

  global.DashboardCore = {
    version: '1.0.0',
    on,
    emit,
    registerModule,
    listModules,
    safeFixed,
    hexToRgbaCached,
    getKlineDateIndexMap,
    scheduleMainChartRender,
    scheduleAllChartsRender,
    buildClosePrefixSum,
    buildWeightedPrefixSums,
  };
  global.scheduleMainChartRender = scheduleMainChartRender;
  global.scheduleAllChartsRender = scheduleAllChartsRender;
})(typeof window !== 'undefined' ? window : globalThis);
