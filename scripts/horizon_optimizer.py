#!/usr/bin/env python3
"""Multi-period (1y/2y/3y/custom start~end) real-data backtest optimizer for Smart Screener.

Evaluates ALL bullish + neutral screener conditions (including newly added Exceed Charge
momentum & KD/Supertrend K>D conditions) across 7 holding horizons:
  T+1 (當沖), 3d, 5d, 10d, 20d, 60d, 120d
and finds the top-winrate and top-return 1/2/3-condition AND combinations using fast
bitmask intersection on real historical TWSE/TPEx daily K-line bars.
"""

from __future__ import annotations

import datetime as dt
import itertools
import json
import math
import time
from pathlib import Path
from typing import Any

import smart_screener as ss

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
ON_DEMAND_DIR = ROOT_DIR / "bridge" / "on_demand_cache"
CACHE_FILE = DATA_DIR / "horizon_presets_cache.json"

HORIZONS: list[tuple[str, str, int]] = [
    ("intraday", "當沖(T+1)", 1),
    ("d3", "3日短線", 3),
    ("d5", "5日短波", 5),
    ("d10", "10日波段", 10),
    ("d20", "20日月線", 20),
    ("d60", "60日季線", 60),
    ("d120", "120日長波", 120),
]

RALLY_PATTERN_DEFS: list[dict[str, Any]] = [
    {
        "id": "rally_grand_slam",
        "name": "全滿貫領頭羊",
        "logic": "AND",
        "conds": [
            "bestma_above", "st_bull", "atr_bull", "river_bull", "ma_bull_align",
            "tower_red", "bbp_bull_trend", "ec_mom_gt0", "ec_mom_up", "kdst_k_gt_d", "kdst_state_buy_or_rebound",
        ],
    },
    {
        "id": "rally_standard_swing",
        "name": "標準起漲波段型",
        "logic": "AND",
        "conds": [
            "bestma_above", "st_bull", "atr_bull",
            "tower_red", "bbp_bull_trend", "ec_mom_gt0", "ec_mom_ma_up", "kdst_k_gt_d",
        ],
    },
    {
        "id": "rally_bottom_turn",
        "name": "底部急拉轉折型",
        "logic": "AND",
        "conds": [
            "kdj_above_target",
            "ec_mom_ma_up", "ec_mom_up", "tower_red", "kdst_k_gt_d",
        ],
    },
    {
        "id": "rally_early_entry",
        "name": "提早卡位",
        "logic": "AND",
        "conds": [
            "st_bull", "bestma_above", "kdj_above_target",
            "ec_mom_ma_up", "tower_red", "kdst_k_gt_d", "bbp_bull_trend",
        ],
    },
    {
        "id": "rally_or_scoring",
        "name": "計分篩選法",
        "logic": "OR",
        "conds": [
            "st_bull", "atr_bull", "bestma_above", "kdj_above_target",
            "ec_mom_ma_up", "ec_mom_gt0", "tower_red", "bbp_bull_trend", "kdst_k_gt_d",
        ],
    },
]

# 所有多方條件 + 可搭配多方進場的中性濾網（排除空方條件）
CANDIDATE_CONDITIONS: list[str] = [
    k for k in ss.SCREENER_CONDITION_LABELS.keys()
    if k not in ss._BEAR_SCREENER_CONDITIONS
]

DEFAULT_SUB_SLOTS: list[dict[str, Any]] = [
    {"enabled": True, "type": "vol"},
    {"enabled": True, "type": "macd"},
    {"enabled": True, "type": "rsi"},
    {"enabled": True, "type": "tower"},
    {"enabled": True, "type": "bbp_rsi"},
    {"enabled": True, "type": "rs_macd"},
    {"enabled": True, "type": "exceed_charge"},
    {"enabled": True, "type": "kd_st_filter"},
]

DEFAULT_MA_CONFIGS: list[dict[str, Any]] = [
    {"period": 5, "enabled": True},
    {"period": 10, "enabled": True},
    {"period": 20, "enabled": True},
    {"period": 60, "enabled": True},
]

_MEM_CACHE: dict[str, dict[str, Any]] = {}


def _norm_date_slash(raw: str | None) -> str:
    s = str(raw or "").strip().replace("-", "/")[:10]
    if len(s) == 10 and s[4] == "/" and s[7] == "/":
        return s
    return ""


def _load_real_stock_pool(max_stocks: int = 42, min_bars: int = 260) -> list[tuple[str, list[dict[str, Any]]]]:
    """Load real 4-digit non-ETF stock daily K-lines ranked by recent liquidity (turnover)."""
    files: dict[str, Path] = {}
    for d in (ON_DEMAND_DIR, DATA_DIR):
        if not d.is_dir():
            continue
        for p in d.glob("*.json"):
            code = p.stem
            if code.isdigit() and len(code) == 4 and not code.startswith("00"):
                if code not in files:
                    files[code] = p

    scored: list[tuple[float, str, list[dict[str, Any]]]] = []
    for code, path in sorted(files.items()):
        try:
            obj = json.loads(path.read_text(encoding="utf-8"))
            kd = obj.get("klineData")
            if not isinstance(kd, list) or len(kd) < min_bars:
                continue
            # Recent 20-bar average turnover (close * volume) for liquid mainstream pool
            tail = kd[-20:]
            avg_turn = sum(float(b.get("close") or 0) * float(b.get("volume") or 0) for b in tail) / max(1, len(tail))
            if avg_turn <= 0:
                continue
            scored.append((avg_turn, code, kd))
        except Exception:
            continue

    scored.sort(key=lambda x: (-x[0], x[1]))
    return [(code, kd) for (_turn, code, kd) in scored[:max_stocks]]


def compute_horizon_presets(
    period: str = "1y",
    start_date: str = "",
    end_date: str = "",
    flagship_cfg: dict[str, Any] | None = None,
    ma_configs: list[dict[str, Any]] | None = None,
    sub_slots: list[dict[str, Any]] | None = None,
    max_stocks: int = 30,
    target_dates_per_stock: int = 18,
) -> dict[str, Any]:
    """Run real multi-horizon backtest over [start_date, end_date] (or 1y/2y/3y) across all bullish conditions."""
    t0 = time.perf_counter()
    p_key = str(period or "1y").strip().lower()
    if p_key not in {"1y", "2y", "3y", "custom"}:
        p_key = "1y"

    s_norm = _norm_date_slash(start_date)
    e_norm = _norm_date_slash(end_date)

    pool = _load_real_stock_pool(max_stocks=max_stocks, min_bars=260)
    if not pool:
        return {"ok": False, "error": "查無本機歷史日K資料"}

    # Determine latest available trading date across pool
    latest_avail = max(str(kd[-1].get("date") or "")[:10] for (_c, kd) in pool)
    if p_key != "custom" or not e_norm:
        e_norm = latest_avail

    if p_key != "custom" or not s_norm:
        years = 3 if p_key == "3y" else (2 if p_key == "2y" else 1)
        try:
            end_dt = dt.datetime.strptime(e_norm, "%Y/%m/%d").date()
        except Exception:
            end_dt = dt.date.today()
        start_dt = end_dt - dt.timedelta(days=365 * years)
        s_norm = start_dt.strftime("%Y/%m/%d")

    if s_norm > e_norm:
        s_norm, e_norm = e_norm, s_norm

    f_cfg = dict(ss.DEFAULT_FLAGSHIP_CFG)
    if isinstance(flagship_cfg, dict):
        f_cfg.update(flagship_cfg)
    # 啟用所有主圖旗艦模組以便完整評估全條件
    f_cfg["enableSystem"] = True
    f_cfg["enableST"] = True
    f_cfg["enableKDJSwing"] = True
    f_cfg["enableStepLines"] = True
    f_cfg["enableUSMA"] = True
    f_cfg["enableWMAReso"] = True
    f_cfg["enableRiverModule"] = True
    f_cfg["enableTrendBlock"] = True
    f_cfg["enableATR_TS"] = True
    f_cfg["enableBestAutoMA"] = True
    f_cfg["bestMaStatMode"] = 250
    f_cfg["bestMaStep"] = 10

    ma_cfg = ma_configs if (isinstance(ma_configs, list) and len(ma_configs) >= 2) else DEFAULT_MA_CONFIGS

    # Merge user sub_slots parameters while ensuring all 8 subchart types are evaluated
    merged_subs: list[dict[str, Any]] = []
    by_type: dict[str, dict[str, Any]] = {}
    if isinstance(sub_slots, list):
        for sl in sub_slots:
            if isinstance(sl, dict) and sl.get("type"):
                by_type[str(sl["type"])] = dict(sl)
    for def_sl in DEFAULT_SUB_SLOTS:
        t_name = def_sl["type"]
        sl_cfg = dict(by_type.get(t_name, def_sl))
        sl_cfg["enabled"] = True
        sl_cfg["type"] = t_name
        merged_subs.append(sl_cfg)

    cond_list = list(CANDIDATE_CONDITIONS)
    cond_idx_map = {k: i for i, k in enumerate(cond_list)}
    cond_masks: list[int] = [0] * len(cond_list)
    horizon_rets: dict[int, list[float | None]] = {h: [] for (_id, _lbl, h) in HORIZONS}
    sample_idx = 0
    used_stocks = 0

    for _code, kd in pool:
        n = len(kd)
        # Find bar indices inside [s_norm, e_norm] with at least 210 lookback bars for EMA200/V44
        in_range = [
            idx for idx in range(210, n - 1)
            if s_norm <= str(kd[idx].get("date") or "")[:10] <= e_norm
        ]
        if len(in_range) < 4:
            continue
        used_stocks += 1
        step = max(1, len(in_range) // max(1, target_dates_per_stock))
        picked = in_range[::step]
        if in_range[-1] not in picked:
            picked.append(in_range[-1])

        for idx in picked:
            entry_close = float(kd[idx].get("close") or 0)
            if entry_close <= 0:
                continue
            # 保留 280 根回溯以滿足 EMA200 / V44(250) 與所有副圖計算，同時保持高速
            lo_idx = max(0, idx - 280)
            sub_bars = kd[lo_idx : idx + 1]
            flags: dict[str, bool] = {}
            try:
                flags.update(ss.compute_flagship_flags(sub_bars, f_cfg))
                bma_f, _ = ss.compute_best_auto_ma_flags(sub_bars, f_cfg)
                flags.update(bma_f)
                flags.update(ss.compute_ma_flags(sub_bars, ma_cfg))
                flags.update(ss.compute_subcharts_flags(sub_bars, merged_subs))
            except Exception:
                continue

            bit = 1 << sample_idx
            for k, val in flags.items():
                if val and k in cond_idx_map:
                    cond_masks[cond_idx_map[k]] |= bit

            for (_hid, _hlbl, h_days) in HORIZONS:
                t_idx = idx + h_days
                if t_idx < n:
                    fut_close = float(kd[t_idx].get("close") or 0)
                    if fut_close > 0:
                        ret_pct = ((fut_close - entry_close) / entry_close) * 100.0
                        # Clip extreme data anomalies (e.g. unadjusted splits)
                        if -85.0 <= ret_pct <= 400.0:
                            horizon_rets[h_days].append(ret_pct)
                        else:
                            horizon_rets[h_days].append(None)
                    else:
                        horizon_rets[h_days].append(None)
                else:
                    horizon_rets[h_days].append(None)

            sample_idx += 1

    if sample_idx < 10:
        return {
            "ok": False,
            "error": f"所選區間 {s_norm}～{e_norm} 有效樣本不足（僅 {sample_idx} 筆），請擴大日期區間",
        }

    # Filter to conditions with enough occurrences
    min_n_base = max(12, min(25, int(sample_idx * 0.02)))
    active_cidxs = [i for i, m in enumerate(cond_masks) if m.bit_count() >= min_n_base]
    if not active_cidxs:
        min_n_base = max(5, min(12, sample_idx // 10))
        active_cidxs = [i for i, m in enumerate(cond_masks) if m.bit_count() >= min_n_base]

    # Pre-build valid mask and win mask per horizon for ultra-fast bitmask evaluation
    valid_masks: dict[int, int] = {}
    win_masks: dict[int, int] = {}
    for (_hid, _hlbl, h_days) in HORIZONS:
        vm = 0
        wm = 0
        rets = horizon_rets[h_days]
        for i, rv in enumerate(rets):
            if rv is not None:
                b = 1 << i
                vm |= b
                if rv > 0:
                    wm |= b
        valid_masks[h_days] = vm
        win_masks[h_days] = wm

    def _mean_ret_for_mask(mask: int, rets: list[float | None]) -> float:
        total = 0.0
        cnt = 0
        m = mask
        while m:
            lsb = m & -m
            idx = lsb.bit_length() - 1
            rv = rets[idx]
            if rv is not None:
                total += rv
                cnt += 1
            m ^= lsb
        return (total / cnt) if cnt > 0 else 0.0

    # Pre-generate candidate combos (1-cond, 2-cond, and pruned 3-cond AND)
    combos: list[tuple[tuple[int, ...], int]] = []
    for a in active_cidxs:
        combos.append(((a,), cond_masks[a]))

    pair_list: list[tuple[int, int, int]] = []
    for a, b in itertools.combinations(active_cidxs, 2):
        m2 = cond_masks[a] & cond_masks[b]
        if m2.bit_count() >= min_n_base:
            combos.append(((a, b), m2))
            pair_list.append((a, b, m2))

    # For 3-cond combos, only extend pairs with enough headroom and keep top informative triples
    for a, b, m2 in pair_list:
        if m2.bit_count() < min_n_base + 3:
            continue
        for c in active_cidxs:
            if c <= b:
                continue
            m3 = m2 & cond_masks[c]
            c3 = m3.bit_count()
            if c3 >= min_n_base and c3 < m2.bit_count():
                combos.append(((a, b, c), m3))

    winrate_presets: list[dict[str, Any]] = []
    return_presets: list[dict[str, Any]] = []

    for (hid, hlbl, h_days) in HORIZONS:
        vm = valid_masks[h_days]
        wm = win_masks[h_days]
        rets = horizon_rets[h_days]
        total_valid_h = vm.bit_count()
        min_n_h = max(8, min(min_n_base, int(total_valid_h * 0.025))) if total_valid_h >= 20 else max(3, total_valid_h // 4)

        best_wr_rec: tuple[float, float, int, tuple[int, ...]] | None = None
        best_ret_rec: tuple[float, float, int, tuple[int, ...]] | None = None

        # Quick pass by winrate & sample count; compute mean return for top contenders
        scored_candidates: list[tuple[float, int, int, tuple[int, ...]]] = []
        for ctuple, cmask in combos:
            eff_m = cmask & vm
            n_eff = eff_m.bit_count()
            if n_eff < min_n_h:
                continue
            wins = (eff_m & wm).bit_count()
            wr = (wins / n_eff) * 100.0
            scored_candidates.append((wr, n_eff, eff_m, ctuple))

        if not scored_candidates:
            # Fallback if custom window is very short (e.g. < 120d for 120d horizon)
            winrate_presets.append({
                "id": f"wr_{hid}", "horizon": hlbl, "wr": "-", "ret": "-", "n": 0,
                "conds": [], "desc": "所選區間長度不足以驗證此週期",
            })
            return_presets.append({
                "id": f"ret_{hid}", "horizon": hlbl, "wr": "-", "ret": "-", "n": 0,
                "conds": [], "desc": "所選區間長度不足以驗證此週期",
            })
            continue

        # Sort by winrate desc, evaluate top 180 for best winrate AND top 250 diverse combos for best return
        scored_candidates.sort(key=lambda x: (-x[0], -x[1]))
        eval_pool = scored_candidates[:220]
        # Also include high-N and mid-WR combos for max-return discovery
        if len(scored_candidates) > 220:
            step_extra = max(1, (len(scored_candidates) - 220) // 180)
            eval_pool = eval_pool + scored_candidates[220::step_extra]

        for wr, n_eff, eff_m, ctuple in eval_pool:
            avg_r = _mean_ret_for_mask(eff_m, rets)
            # Winrate winner: highest WR, tie-break avg_ret, then N (prefer fewer conds if identical)
            wr_key = (round(wr, 2), round(avg_r, 3), n_eff, -len(ctuple))
            if best_wr_rec is None or wr_key > (round(best_wr_rec[0], 2), round(best_wr_rec[1], 3), best_wr_rec[2], -len(best_wr_rec[3])):
                best_wr_rec = (wr, avg_r, n_eff, ctuple)
            # Return winner: highest avg_ret (prefer WR >= 50%), tie-break WR, then N
            ret_tier = 1 if wr >= 50.0 else 0
            ret_key = (ret_tier, round(avg_r, 3), round(wr, 2), n_eff, -len(ctuple))
            if best_ret_rec is None:
                best_ret_rec = (wr, avg_r, n_eff, ctuple)
                best_ret_key = ret_key
            elif ret_key > best_ret_key:
                best_ret_rec = (wr, avg_r, n_eff, ctuple)
                best_ret_key = ret_key

        def _fmt_card(prefix: str, rec: tuple[float, float, int, tuple[int, ...]]) -> dict[str, Any]:
            wr_v, ret_v, n_v, ctuple = rec
            c_keys = [cond_list[i] for i in ctuple]
            c_desc = " + ".join(ss.SCREENER_CONDITION_LABELS.get(k, k) for k in c_keys)
            return {
                "id": f"{prefix}_{hid}",
                "horizon": hlbl,
                "wr": f"{wr_v:.1f}%",
                "ret": f"{'+' if ret_v >= 0 else ''}{ret_v:.2f}%",
                "n": int(n_v),
                "conds": c_keys,
                "desc": c_desc,
            }

        winrate_presets.append(_fmt_card("wr", best_wr_rec))
        return_presets.append(_fmt_card("ret", best_ret_rec))

    # 計算 5 組「飆股實戰型態」在同回測區間的各週期 (1/3/5/10/20/60/120日) 實證勝率 / 均報 / 樣本數
    cond_idx_map = {k: i for i, k in enumerate(cond_list)}
    rp_masks: dict[str, int] = {}
    for rp in RALLY_PATTERN_DEFS:
        c_idxs = [cond_idx_map[k] for k in rp["conds"] if k in cond_idx_map]
        if not c_idxs:
            rp_masks[rp["id"]] = 0
            continue
        if rp["logic"] == "OR":
            m_rp = 0
            for ci in c_idxs:
                m_rp |= cond_masks[ci]
        else:
            m_rp = cond_masks[c_idxs[0]]
            for ci in c_idxs[1:]:
                m_rp &= cond_masks[ci]
        rp_masks[rp["id"]] = m_rp

    rally_stats_by_h: dict[str, dict[str, dict[str, Any]]] = {}
    for (_hid, _hlbl, h_days) in HORIZONS:
        vm_h = valid_masks.get(h_days, 0)
        wm_h = win_masks.get(h_days, 0)
        rets_h = horizon_rets.get(h_days, [])
        h_map: dict[str, dict[str, Any]] = {}
        for rp in RALLY_PATTERN_DEFS:
            eff_rp = rp_masks.get(rp["id"], 0) & vm_h
            n_rp = eff_rp.bit_count()
            if n_rp > 0:
                wr_rp = ((eff_rp & wm_h).bit_count() / n_rp) * 100.0
                ret_rp = _mean_ret_for_mask(eff_rp, rets_h)
                h_map[rp["id"]] = {
                    "wr": f"{wr_rp:.1f}%",
                    "ret": f"{'+' if ret_rp >= 0 else ''}{ret_rp:.2f}%",
                    "n": int(n_rp),
                }
            else:
                h_map[rp["id"]] = {"wr": "-", "ret": "-", "n": 0}
        rally_stats_by_h[str(h_days)] = h_map

    rally_stats = rally_stats_by_h.get("5", {})

    period_labels = {"1y": "1年期", "2y": "2年期", "3y": "3年期", "custom": f"{s_norm}～{e_norm}"}
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    return {
        "ok": True,
        "period": p_key,
        "periodLabel": period_labels.get(p_key, p_key),
        "startDate": s_norm,
        "endDate": e_norm,
        "stockCount": used_stocks,
        "sampleCount": sample_idx,
        "conditionCount": len(cond_list),
        "comboCount": len(combos),
        "elapsedMs": elapsed_ms,
        "computedAt": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y/%m/%d %H:%M"),
        "winrate": winrate_presets,
        "return": return_presets,
        "rallyStats": rally_stats,
        "rallyStatsByHorizon": rally_stats_by_h,
    }


def load_disk_cache() -> dict[str, Any]:
    if CACHE_FILE.is_file():
        try:
            obj = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return {}


def save_disk_cache(cache_obj: dict[str, Any]) -> None:
    try:
        CACHE_FILE.write_text(json.dumps(cache_obj, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def get_or_compute_horizon_presets(
    period: str = "1y",
    start_date: str = "",
    end_date: str = "",
    force: bool = False,
    flagship_cfg: dict[str, Any] | None = None,
    ma_configs: list[dict[str, Any]] | None = None,
    sub_slots: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    p_key = str(period or "1y").strip().lower()
    if p_key not in {"1y", "2y", "3y", "custom"}:
        p_key = "1y"
    s_norm = _norm_date_slash(start_date)
    e_norm = _norm_date_slash(end_date)
    cache_key = f"{p_key}|{s_norm}|{e_norm}" if p_key == "custom" else p_key

    if not force:
        if cache_key in _MEM_CACHE:
            return _MEM_CACHE[cache_key]
        if p_key in {"1y", "2y", "3y"}:
            disk = load_disk_cache()
            hit = disk.get(p_key)
            if isinstance(hit, dict) and hit.get("ok") and hit.get("winrate") and hit.get("return"):
                _MEM_CACHE[p_key] = hit
                return hit

    res = compute_horizon_presets(
        period=p_key,
        start_date=s_norm,
        end_date=e_norm,
        flagship_cfg=flagship_cfg,
        ma_configs=ma_configs,
        sub_slots=sub_slots,
    )
    if res.get("ok"):
        _MEM_CACHE[cache_key] = res
        if len(_MEM_CACHE) > 24:
            first_k = next(iter(_MEM_CACHE))
            if first_k not in {"1y", "2y", "3y"}:
                _MEM_CACHE.pop(first_k, None)
        if p_key in {"1y", "2y", "3y"}:
            disk = load_disk_cache()
            disk[p_key] = res
            save_disk_cache(disk)
    return res


if __name__ == "__main__":
    all_out: dict[str, Any] = {}
    for pk in ("1y", "2y", "3y"):
        print(f"=== Running real backtest for {pk} ({len(CANDIDATE_CONDITIONS)} conditions) ===", flush=True)
        r = get_or_compute_horizon_presets(period=pk, force=True)
        all_out[pk] = r
        print(
            f"  ok={r.get('ok')} range={r.get('startDate')}~{r.get('endDate')} "
            f"stocks={r.get('stockCount')} samples={r.get('sampleCount')} "
            f"combos={r.get('comboCount')} elapsed={r.get('elapsedMs')}ms",
            flush=True,
        )
        for tab in ("winrate", "return"):
            print(f"  [{tab}]", flush=True)
            for item in r.get(tab, []):
                print(f"    {item['horizon']:8s} WR={item['wr']:6s} Ret={item['ret']:8s} N={item['n']:3d} | {item['desc']}", flush=True)
    save_disk_cache(all_out)
    print(f"Saved cache to {CACHE_FILE}", flush=True)
