# 台股專業金融看盤儀表板 (Taiwan Stock Market Pro Dashboard)

單頁式台股專業看盤與籌碼分析儀表板，採 **XQ Direct DDE（本機即時）＋ TWSE / MOPS 公開資料（盤後與歷史）** 混合架構，零模擬假資料。

## 資料來源架構（2 + 3 混合）

1. **雲端／盤後真實歷史與基本面（方案 3：`scripts/fetch_twse_data.py` + GitHub Actions）**
   - **日 K 線（近 360 交易日）**：TWSE `STOCK_DAY`
   - **三大法人買賣超（近 40 日）**：TWSE `T86`
   - **融資融券餘額與限額（近 20 日）**：TWSE `MI_MARGN`
   - **本益比與殖利率**：TWSE `BWIBBU_d`
   - **近 8 季獲利能力三率**：MOPS `ajax_t163sb06` + TWSE OpenAPI `t187ap17_L`（轉為單季毛利率、營業利益率、稅後淨利率）
   - 透過 `.github/workflows/update-data.yml` 於台股交易日自動執行並更新 `data/*.json`。

2. **本機 XQ 即時盤中串流（方案 2：`bridge/xq_bridge.py`）**
   - 透過 Windows 原生 DDEML (`ctypes`) 直接連線 **XQ 全球贏家**（`XQLite|Quote` / `XQ|Quote`），無須透過 Excel。
   - 若本機尚未開啟 XQ，預設可透過 TWSE MIS 官方即時端點 (`mis.twse.com.tw`) 作為即時備援，並在畫面標註實際資料來源。
   - 提供 `http://127.0.0.1:8765`（含 CORS 與 Private Network Access 標頭，支援 GitHub Pages HTTPS 頁面直接連線）。

## 使用方式

### 線上瀏覽（GitHub Pages）
直接開啟部署後的 GitHub Pages 網址即可檢視最新 TWSE / MOPS 真實盤後資料。

### 啟用本機 XQ 即時連線
1. 先開啟並登入 **XQ 全球贏家**（請以一般使用者身分開啟，勿以系統管理員身分執行）。
2. 執行 `bridge\start_xq_bridge.bat`（或執行 `python bridge\xq_bridge.py`）。
3. 回到儀表板頁面，頂部狀態列將自動顯示「XQ DDE 即時連線」並更新即時報價與分時明細。

### 新增／修改追蹤股票
編輯 `config/stocks.json` 後執行：
```powershell
python scripts\fetch_twse_data.py
```
