"""
股海萬事通 v1.5 — FastAPI 後端服務主程式 (main.py)
提供所有個股 AI 分析、全部上市櫃 ETF 介紹、ETF 比較、配息行事曆、大盤風險溫度計、
投資組合透視 X-Ray + 健檢 + 壓力測試、定期定額試算、AI 投資顧問、均線多頭篩選 API，
並內建每日盤後（17:30／18:30 TST）自動排程更新。
"""

import asyncio
import threading
import time
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend.analytics import (
    analyze_portfolio_xray,
    compare_etfs_analysis,
    compute_indicators,
    compute_transparent_ai_score,
    run_advisor_simulation,
    run_backtest,
    run_dca_simulation,
)
from backend.data_updater import (
    BASE_DIR,
    DATA_DIR,
    compute_fill_dividend_records,
    compute_total_return_metrics,
    load_json,
    run_full_update,
)
from backend.live_fetcher import (
    clear_live_cache,
    ensure_etf_enriched,
    get_history_for_ticker,
    get_stock_chips_and_news,
    get_stock_fundamentals_v14,
)

TST = timezone(timedelta(hours=8))
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="股海萬事通 API", version="1.5.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class DataStore:
    """Thread-safe in-memory snapshot store reloaded after every daily post-market update."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.meta: Dict[str, Any] = {}
        self.etf_catalog: Dict[str, Any] = {}
        self.etf_holdings: Dict[str, Any] = {}
        self.etf_history: Dict[str, Any] = {}
        self.nav_history: Dict[str, Any] = {}
        self.stocks_index: List[Dict[str, Any]] = []
        self.stock_by_code: Dict[str, Dict[str, Any]] = {}
        self.quotes_map: Dict[str, Any] = {}
        self.val_map: Dict[str, Any] = {}
        self.insti_map: Dict[str, Any] = {}
        self.tdcc_map: Dict[str, Any] = {}
        self.dividend_calendar: Dict[str, Any] = {}
        self.market_risk: Dict[str, Any] = {}
        self.ma_screener: Dict[str, Any] = {}
        self.stock_bars_cache: Dict[str, Any] = {}
        self.updating = False
        self.update_stage = ""
        self.update_progress = 0
        self.last_update_status = "idle"  # idle | running | success | error
        self.last_update_error: Optional[str] = None
        self.last_update_warnings: List[str] = []
        self.last_update_elapsed: Optional[float] = None
        self.reload()

    def reload(self) -> None:
        with self.lock:
            self.meta = load_json("meta.json", {"version": "v1.5", "data_date": datetime.now(TST).strftime("%Y-%m-%d")})
            self.etf_catalog = load_json("etf_catalog.json", {"count": 0, "etfs": {}})
            self.etf_holdings = load_json("etf_holdings.json", {})
            self.etf_history = load_json("etf_history.json", {})
            self.nav_history = load_json("nav_history.json", {"build_date": self.meta.get("data_date"), "snapshots": {}})
            idx_obj = load_json("stocks_index.json", {"items": []})
            self.stocks_index = idx_obj.get("items") or []
            self.stock_by_code = {x["code"]: x for x in self.stocks_index}
            qm = load_json("quotes_map.json", {})
            self.quotes_map = qm.get("quotes") or {}
            self.val_map = qm.get("valuation") or {}
            self.insti_map = qm.get("insti") or {}
            self.tdcc_map = qm.get("tdcc") or {}
            self.dividend_calendar = load_json("dividend_calendar.json", {"announced": [], "estimated": [], "cashflow_profiles": {}})
            self.market_risk = load_json("market_risk.json", {})
            self.ma_screener = load_json("ma_screener.json", {"items": []})
            sbc = load_json("stock_bars_cache.json", {"bars": {}})
            self.stock_bars_cache = sbc.get("bars") or {}
            clear_live_cache()

    @property
    def etfs(self) -> Dict[str, Dict[str, Any]]:
        return self.etf_catalog.get("etfs") or {}


STORE = DataStore()


def _expected_latest_trading_date(now_tst: datetime) -> str:
    """Estimate the most recent Taiwan trading day whose post-market data should be available."""
    d = now_tst.date()
    # Before 18:30 TST on a weekday, latest completed post-market date is the previous weekday
    if now_tst.weekday() < 5 and (now_tst.hour < 18 or (now_tst.hour == 18 and now_tst.minute < 30)):
        d -= timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d.strftime("%Y-%m-%d")


def _start_update_job(quick: bool = True, reason: str = "manual") -> bool:
    with STORE.lock:
        if STORE.updating:
            return False
        STORE.updating = True
        STORE.last_update_status = "running"
        STORE.last_update_error = None
        STORE.last_update_warnings = []
        STORE.update_stage = "正在準備連線官方盤後資料源…"
        STORE.update_progress = 3

    def _on_progress(stage: str, pct: int) -> None:
        STORE.update_stage = stage
        STORE.update_progress = pct

    def _job() -> None:
        try:
            print(f"[Refresh] Starting ({reason}, quick={quick})...")
            meta = run_full_update(verbose=True, quick=quick, progress_cb=_on_progress)
            STORE.reload()
            STORE.last_update_status = "success"
            STORE.last_update_error = None
            STORE.last_update_warnings = meta.get("warnings") or []
            STORE.last_update_elapsed = meta.get("elapsed_sec")
            STORE.update_progress = 100
            STORE.update_stage = f"更新完成（資料日期 {meta.get('data_date')}）"
        except Exception as exc:
            traceback.print_exc()
            STORE.last_update_status = "error"
            STORE.last_update_error = str(exc) or "盤後資料更新發生未知錯誤"
            STORE.update_stage = "更新失敗"
        finally:
            STORE.updating = False

    threading.Thread(target=_job, daemon=True).start()
    return True


async def _daily_scheduler_loop() -> None:
    """Startup staleness check + background daily post-market auto-update at 17:35 and 18:35 TST on weekdays."""
    # Gentle startup catch-up for ephemeral cloud hosts (e.g. Render free tier cold start)
    await asyncio.sleep(6)
    try:
        now = datetime.now(TST)
        expected = _expected_latest_trading_date(now)
        cur_date = str(STORE.meta.get("data_date") or "")
        if cur_date < expected and not STORE.updating:
            _start_update_job(quick=True, reason=f"startup-catchup({cur_date}->{expected})")
    except Exception:
        pass

    last_run_key = ""
    while True:
        await asyncio.sleep(60)
        now = datetime.now(TST)
        if now.weekday() < 5:  # Mon–Fri
            slot = None
            if now.hour == 17 and 30 <= now.minute <= 40:
                slot = f"{now.strftime('%Y-%m-%d')}-1730"
            elif now.hour == 18 and 30 <= now.minute <= 40:
                slot = f"{now.strftime('%Y-%m-%d')}-1830"
            if slot and slot != last_run_key and not STORE.updating:
                last_run_key = slot
                _start_update_job(quick=True, reason=f"scheduler-{slot}")


@app.on_event("startup")
async def on_startup() -> None:
    STORE.reload()
    asyncio.create_task(_daily_scheduler_loop())


# ============================================================
# System & Unified Search Endpoints
# ============================================================
@app.get("/api/meta")
def api_meta() -> Dict[str, Any]:
    return {
        **STORE.meta,
        "etf_count": len(STORE.etfs),
        "security_count": len(STORE.stocks_index),
        "updating": STORE.updating,
        "update_status": {
            "updating": STORE.updating,
            "status": STORE.last_update_status,
            "stage": STORE.update_stage,
            "progress": STORE.update_progress,
            "error": STORE.last_update_error,
            "warnings": STORE.last_update_warnings,
            "elapsed_sec": STORE.last_update_elapsed,
        },
        "market_risk_banner": {
            "score": STORE.market_risk.get("score"),
            "zone": STORE.market_risk.get("zone"),
            "zone_color": STORE.market_risk.get("zone_color"),
            "conclusion": STORE.market_risk.get("conclusion"),
            "twii_close": STORE.market_risk.get("twii_close"),
            "twii_from_ath_pct": STORE.market_risk.get("twii_from_ath_pct"),
            "data_date": STORE.market_risk.get("data_date"),
        },
    }


@app.post("/api/admin/refresh")
def api_trigger_refresh(mode: str = Query("quick", description="quick|full")) -> Dict[str, Any]:
    quick = mode != "full"
    started = _start_update_job(quick=quick, reason=f"manual-{mode}")
    if not started:
        return {
            "status": "already_running",
            "message": f"盤後資料正在同步中（{STORE.update_stage or '處理中'} {STORE.update_progress}%），完成後畫面會自動更新…",
            "progress": STORE.update_progress,
            "stage": STORE.update_stage,
        }
    est = "10–25 秒" if quick else "2–4 分鐘"
    return {
        "status": "started",
        "mode": "quick" if quick else "full",
        "message": f"已開始同步最新盤後資料（約需 {est}），完成後將自動刷新畫面…",
    }


@app.post("/api/admin/reload")
def api_reload_store() -> Dict[str, Any]:
    STORE.reload()
    return {"status": "reloaded", "etf_count": len(STORE.etfs), "holdings_count": len(STORE.etf_holdings)}


@app.get("/api/search")
def api_search(
    q: str = Query("", description="股號或名稱"),
    only_etf: bool = Query(False),
    limit: int = Query(15, ge=1, le=50),
) -> Dict[str, Any]:
    """
    統一名稱／代號自動完成（涵蓋全上市櫃個股＋全部 ETF）：
    - 精確代號或精確名稱優先
    - 前綴符合次之
    - 部分名稱包含最後
    - 明確回傳 exact / unique 旗標，多個相近結果列出供使用者選擇，絕不亂猜
    """
    term = q.strip()
    if not term:
        # Return popular defaults
        pop = ["2330", "0050", "0056", "00878", "00919", "006208", "2317", "2454", "2881", "00679B"]
        items = [STORE.stock_by_code[c] for c in pop if c in STORE.stock_by_code and (not only_etf or STORE.stock_by_code[c]["type"] == "ETF")]
        return {"query": "", "matches": items[:limit], "exact": None, "unique": False}

    t_up = term.upper()
    scored = []
    exact_match = None

    for item in STORE.stocks_index:
        if only_etf and item["type"] != "ETF":
            continue
        c_up = item["code"].upper()
        n_up = item["name"].upper()
        rank = None
        if c_up == t_up or n_up == t_up:
            rank = 0
            if exact_match is None or c_up == t_up:
                exact_match = item
        elif c_up.startswith(t_up):
            rank = 1
        elif n_up.replace("臺", "台").endswith(t_up.replace("臺", "台")):
            rank = 1.5
        elif n_up.startswith(t_up):
            rank = 2
        elif t_up in n_up or t_up in c_up or t_up.replace("臺", "台") in n_up.replace("臺", "台"):
            rank = 3

        if rank is not None:
            scored.append((rank, -(item.get("volume_lots") or 0), item["code"], item))

    scored.sort(key=lambda x: (x[0], x[1], x[2]))
    matches = [x[3] for x in scored[:limit]]

    # Special exact-alias rule: if query is e.g. "台灣50" and matches include 0050 ("元大台灣50") as only non-leveraged exact tail or unique
    if exact_match is None and len(matches) == 1:
        exact_match = matches[0]

    return {
        "query": term,
        "matches": matches,
        "total_matches": len(scored),
        "exact": exact_match,
        "unique": len(scored) == 1,
    }


# ============================================================
# ETF Catalog, Multi-Tag Wall & Detail Endpoints
# ============================================================
@app.get("/api/etfs/wall")
def api_etf_wall() -> Dict[str, Any]:
    """Return multi-tag category wall counts across ALL listed + OTC ETFs."""
    mt_counts: Dict[str, int] = {}
    th_counts: Dict[str, int] = {}
    adv_counts: Dict[str, int] = {}

    for e in STORE.etfs.values():
        tags = e.get("tags") or {}
        for t in tags.get("market_type") or []:
            mt_counts[t] = mt_counts.get(t, 0) + 1
        for t in tags.get("themes") or []:
            th_counts[t] = th_counts.get(t, 0) + 1
        for t in tags.get("advanced") or []:
            adv_counts[t] = adv_counts.get(t, 0) + 1

    mt_order = ["上市", "上櫃", "股票型", "債券型", "主動式", "槓桿反向", "期貨型", "平衡型", "海外成分"]
    th_order = [
        "高股息", "AI", "半導體", "科技", "電力基建", "金融", "ESG", "電動車",
        "醫療生技", "綠能", "航太衛星", "REITs", "黃金原物料", "特別股",
        "台灣市場", "美國市場", "日本市場", "中國香港", "全球與其他市場",
        "債券類", "美債公債", "投資級債", "非投等債", "金融債",
    ]

    # Group advanced tags cleanly into subcategories
    adv_groups = [
        ("配息頻率", ["月配", "季配", "半年配", "雙月配", "年配", "不配息"]),
        ("殖利率區間", ["殖利率≥8%", "殖利率5–8%", "殖利率<5%"]),
        ("基金規模", ["規模≥1000億", "規模200–1000億", "規模50–200億", "規模<50億"]),
        ("年度總費用率", ["低費用≤0.35%", "中費用0.35–0.7%", "高費用>0.7%"]),
        ("成立年限", ["成立≥5年", "成立2–5年", "成立<2年"]),
        ("近 1 年含息表現", ["近1年含息≥25%", "近1年含息正報酬", "近1年含息負報酬"]),
        ("波動風險", ["高波動(槓桿/期貨)", "高波動(股票)", "中高波動(股票)", "低波動(股票)", "較低波動(債券)"]),
        ("折溢價狀態", ["溢價≥0.5%", "折溢價平穩", "折價≤-0.5%"]),
        ("成交量熱度", ["高成交量≥萬張", "中成交量1千–萬張", "低成交量<千張"]),
        ("台積電占比", ["含積量≥30%", "含積量10–30%", "含積量<10%"]),
        ("前十大集中度", ["高集中度≥65%", "中集中度40–65%", "分散度高<40%"]),
        ("債券年期／信用", ["長天期債(15年+)", "中天期債(5–15年)", "短天期債(≤5年)", "高信評(AA–AAA)", "投資級信評(BBB–A)", "非投資級信評"]),
    ]

    issuers = sorted(
        [{"tag": k, "count": v} for k, v in adv_counts.items() if k.endswith("投信") or k == "富蘭克林華美"],
        key=lambda x: -x["count"],
    )
    active_mgrs = sorted(
        [{"tag": k, "count": v} for k, v in adv_counts.items() if k.startswith("主動經理:")],
        key=lambda x: -x["count"],
    )

    return {
        "total_count": len(STORE.etfs),
        "new_listings_count": len(STORE.etf_catalog.get("new_listings") or []),
        "data_date": STORE.etf_catalog.get("data_date"),
        "market_type": [{"tag": t, "count": mt_counts.get(t, 0)} for t in mt_order if mt_counts.get(t, 0) > 0],
        "themes": [{"tag": t, "count": th_counts.get(t, 0)} for t in th_order if th_counts.get(t, 0) > 0],
        "advanced_groups": [
            {"group": g, "tags": [{"tag": t, "count": adv_counts.get(t, 0)} for t in ts if adv_counts.get(t, 0) > 0]}
            for g, ts in adv_groups
        ] + [
            {"group": "發行公司", "tags": issuers},
            {"group": "主動式經理人", "tags": active_mgrs[:15]},
        ],
    }


@app.get("/api/etfs/list")
def api_etf_list(
    tags: Optional[str] = Query(None, description="逗號分隔之多標籤交集"),
    sort: str = Query("aum", description="aum|yield|ret_1y|volume|ter|code"),
    new_only: bool = Query(False),
) -> Dict[str, Any]:
    req_tags = [t.strip() for t in (tags or "").split(",") if t.strip()]
    results = []
    for e in STORE.etfs.values():
        if new_only and not e.get("is_new_listing"):
            continue
        if req_tags:
            all_t = set((e.get("tags") or {}).get("market_type") or []) | set((e.get("tags") or {}).get("themes") or []) | set((e.get("tags") or {}).get("advanced") or [])
            if not all(rt in all_t for rt in req_tags):
                continue
        results.append(e)

    def sort_key(x: Dict[str, Any]) -> Any:
        if sort == "yield":
            return -(x.get("dividend_yield") or -999)
        if sort == "ret_1y":
            return -(x.get("ret_1y") or -999)
        if sort == "volume":
            return -(x.get("volume_lots") or 0)
        if sort == "ter":
            return x.get("ter") if x.get("ter") is not None else 999
        if sort == "code":
            return x["code"]
        return -(x.get("aum_billion") or -1)

    results.sort(key=sort_key)
    return {
        "tags": req_tags,
        "count": len(results),
        "data_date": STORE.etf_catalog.get("data_date"),
        "items": results,
    }


@app.get("/api/etfs/{code}")
def api_etf_detail(code: str) -> Dict[str, Any]:
    c = code.strip().upper()
    if c not in STORE.etfs:
        raise HTTPException(status_code=404, detail=f"找不到 ETF 代號 {c}")
    e = dict(STORE.etfs[c])
    enr = ensure_etf_enriched(c, e, STORE.etf_holdings, STORE.etf_history)
    hd = enr["holdings"] or {"holdings": [], "sectors": [], "diff_log": [], "note": "僅前十大成分股快照比對（非全持股明細）"}
    hc = enr["history"] or {}
    nav_snaps = (STORE.nav_history.get("snapshots") or {}).get(c) or []
    return {
        "etf": e,
        "holdings": hd,
        "nav_history": {
            "build_date": STORE.nav_history.get("build_date"),
            "note": f"淨值歷史自建置日（{STORE.nav_history.get('build_date')}）起每日盤後累積紀錄",
            "records": nav_snaps,
        },
        "price_history": hc.get("bars_recent") or [],
        "dividends": hc.get("dividends") or [],
        "splits": hc.get("splits") or [],
        "fill_records": hc.get("fill_records") or [],
        "fee_note": "年度總費用率採投信投顧公會（經 MoneyDJ）公開口徑，若新掛牌或尚未揭露則誠實標示「無資料」；管理費（經理費）另列，絕不以管理費取代總費用率。",
    }


# ============================================================
# v1.1 + v1.4 ETF Comparison Endpoint
# ============================================================
@app.get("/api/etfs/compare/run")
def api_etf_compare(codes: str = Query(..., description="逗號分隔 2-5 檔 ETF 代號")) -> Dict[str, Any]:
    code_list = [c.strip().upper() for c in codes.split(",") if c.strip()]
    history_map: Dict[str, List[Dict[str, Any]]] = {}
    for c in code_list[:5]:
        if c in STORE.etfs:
            enr = ensure_etf_enriched(c, STORE.etfs[c], STORE.etf_holdings, STORE.etf_history)
            hc = enr["history"] or {}
            history_map[c] = hc.get("bars_weekly") or hc.get("bars_recent") or []
    return compare_etfs_analysis(code_list, STORE.etfs, STORE.etf_holdings, history_map)


# ============================================================
# v1.1 Dividend Calendar & Fill-Dividend Endpoint
# ============================================================
@app.get("/api/dividends/calendar")
def api_dividend_calendar(watchlist: Optional[str] = Query(None)) -> Dict[str, Any]:
    wl = set(c.strip().upper() for c in (watchlist or "").split(",") if c.strip())
    ann = STORE.dividend_calendar.get("announced") or []
    est = STORE.dividend_calendar.get("estimated") or []
    if wl:
        ann = [x for x in ann if x["code"] in wl]
        est = [x for x in est if x["code"] in wl]
    return {
        "data_date": STORE.dividend_calendar.get("data_date"),
        "announced": ann,
        "estimated": est,
        "estimated_note": "以下未來月份清單係依過去 12 個月歷史除息月份推估，並非投信已正式公告之除息日期與金額。",
        "cashflow_profiles": STORE.dividend_calendar.get("cashflow_profiles") or {},
    }


@app.get("/api/dividends/fill/{code}")
def api_dividend_fill(code: str) -> Dict[str, Any]:
    c = code.strip().upper()
    if c in STORE.etf_history:
        hc = STORE.etf_history[c]
        recs = hc.get("fill_records") or []
    else:
        mkt = (STORE.stock_by_code.get(c) or {}).get("market", "上市")
        yh = get_history_for_ticker(c, mkt, "5y")
        recs = compute_fill_dividend_records(yh["bars"], yh["dividends"]) if yh else []
    filled_list = [r["fill_trading_days"] for r in recs if r["filled"] and r["fill_trading_days"] is not None]
    avg_days = round(sum(filled_list) / len(filled_list), 1) if filled_list else None
    fill_rate = round(len(filled_list) / len(recs) * 100.0, 1) if recs else None
    info = STORE.stock_by_code.get(c) or {"code": c, "name": c}
    return {
        "code": c,
        "name": info.get("name", c),
        "records": recs,
        "fill_rate_pct": fill_rate,
        "avg_fill_days": avg_days,
        "formula": "填息算法：自除息日（含）起，計算盤中最高價或收盤價首度回到「除息前一日收盤價」所需交易日數；尚未回到該價位則標示「尚未填息」。",
        "source": "Yahoo Finance 歷史價格與除息事件（已處理分割）",
    }


# ============================================================
# Individual Stock AI Analysis (All 16 Features)
# ============================================================
@app.get("/api/stock/{code}/analysis")
def api_stock_analysis(code: str, range_str: str = Query("1y", description="6mo|1y|3y|5y")) -> Dict[str, Any]:
    c = code.strip().upper()
    info = STORE.stock_by_code.get(c)
    is_etf = c in STORE.etfs
    if not info and not is_etf:
        raise HTTPException(status_code=404, detail=f"查無股票或 ETF 代號：{c}")

    market = (STORE.etfs[c]["market"] if is_etf else info["market"])
    name = (STORE.etfs[c]["name"] if is_etf else info["name"])
    sector = "ETF" if is_etf else (info.get("sector") or "其他產業")

    # Fetch historical bars (prefer Yahoo live + fallback to cached bars)
    yh = get_history_for_ticker(c, market, range_str)
    bars = (yh.get("bars") if yh else None) or STORE.stock_bars_cache.get(c) or (STORE.etf_history.get(c) or {}).get("bars_recent") or []
    dividends = (yh.get("dividends") if yh else None) or (STORE.etf_history.get(c) or {}).get("dividends") or []
    splits = (yh.get("splits") if yh else None) or (STORE.etf_history.get(c) or {}).get("splits") or []

    # Technical indicators & Volatility Range Analysis
    indicators = compute_indicators(bars)
    tr_metrics = compute_total_return_metrics(bars) if bars else {}

    # Quote, valuation, institutional, TDCC
    quote = STORE.quotes_map.get(c) or {}
    val = STORE.val_map.get(c) or {}
    if is_etf:
        val = {"pe": None, "pb": None, "yield": STORE.etfs[c].get("dividend_yield")}
    insti_today = STORE.insti_map.get(c)
    tdcc = STORE.tdcc_map.get(c)

    # Fetch v1.4 fundamentals + chips/news
    fundamentals = get_stock_fundamentals_v14(c, val, is_etf=is_etf)
    chips_news = get_stock_chips_and_news(c)

    # Transparent rule-based AI score
    ai_score = compute_transparent_ai_score(
        ind_latest=indicators.get("latest") or {},
        insti=insti_today,
        tdcc=tdcc,
        valuation=val,
        fundamentals=fundamentals,
        is_etf=is_etf,
    )

    # Industry peers (for Industry Constellation 產業星鏈 & Industry Comparison 產業比較)
    peers = [
        x for x in STORE.stocks_index
        if x.get("sector") == sector and x["code"] != c and (x.get("volume_lots") or 0) > 100
    ]
    peers.sort(key=lambda x: -(x.get("volume_lots") or 0))
    peers = peers[:10]

    # Price levels & Main-force momentum summary
    recent_20 = bars[-20:] if len(bars) >= 20 else bars
    vol_avg_20 = round(sum(b["volume"] for b in recent_20) / max(1, len(recent_20)) / 1000.0, 1) if recent_20 else 0
    latest_lots = quote.get("volume_lots") or (round(bars[-1]["volume"] / 1000.0, 1) if bars else 0)
    vol_ratio = round(latest_lots / vol_avg_20, 2) if vol_avg_20 > 0 else None
    hi_52w = round(max(b["high"] for b in bars[-252:]), 2) if bars else None
    lo_52w = round(min(b["low"] for b in bars[-252:]), 2) if bars else None

    return {
        "meta": {
            "code": c,
            "name": name,
            "market": market,
            "is_etf": is_etf,
            "sector": sector,
            "data_date": STORE.meta.get("data_date"),
            "price_basis": "K 線採分割還原價格；報酬率採含息還原（Yahoo Finance adj_close）",
        },
        "quote": {
            "close": quote.get("close") or (bars[-1]["close"] if bars else None),
            "open": quote.get("open") or (bars[-1]["open"] if bars else None),
            "high": quote.get("high") or (bars[-1]["high"] if bars else None),
            "low": quote.get("low") or (bars[-1]["low"] if bars else None),
            "change": quote.get("change"),
            "change_pct": quote.get("change_pct"),
            "volume_lots": latest_lots,
            "vol_avg_20_lots": vol_avg_20,
            "vol_ratio": vol_ratio,
            "high_52w": hi_52w,
            "low_52w": lo_52w,
        },
        "valuation": val,
        "total_returns": tr_metrics,
        "bars": bars[-260:],
        "indicators": indicators,
        "insti_today": insti_today,
        "insti_series": chips_news.get("inst_series") or [],
        "margin_series": chips_news.get("margin_series") or [],
        "tdcc": tdcc,
        "fundamentals": fundamentals,
        "ai_score": ai_score,
        "news": chips_news.get("news") or [],
        "finmind_available": chips_news.get("finmind_available", False),
        "peers": peers,
        "dividends": dividends[:16],
        "splits": splits,
    }


@app.get("/api/stock/compare")
def api_stock_dual_compare(a: str = Query(...), b: str = Query(...), range_str: str = Query("1y")) -> Dict[str, Any]:
    """雙股對比（含息報酬正規化走勢 + 基本面／風險並排）"""
    ca, cb = a.strip().upper(), b.strip().upper()
    ia, ib = STORE.stock_by_code.get(ca), STORE.stock_by_code.get(cb)
    if not ia or not ib:
        raise HTTPException(status_code=404, detail="請輸入兩檔有效的上市櫃股票或 ETF 代號")
    ha = get_history_for_ticker(ca, ia["market"], range_str)
    hb = get_history_for_ticker(cb, ib["market"], range_str)
    ba = (ha.get("bars") if ha else None) or STORE.stock_bars_cache.get(ca) or []
    bb = (hb.get("bars") if hb else None) or STORE.stock_bars_cache.get(cb) or []

    # Align common dates for normalized total-return curve (base 100)
    dates_a = {x["date"]: (x["adj_close"] or x["close"]) for x in ba}
    dates_b = {x["date"]: (x["adj_close"] or x["close"]) for x in bb}
    common = sorted(set(dates_a.keys()) & set(dates_b.keys()))
    step = max(1, len(common) // 100)
    sampled = common[::step]
    if common and sampled[-1] != common[-1]:
        sampled.append(common[-1])

    series_a, series_b = [], []
    if sampled:
        base_a, base_b = dates_a[sampled[0]], dates_b[sampled[0]]
        series_a = [round(dates_a[d] / base_a * 100.0, 2) for d in sampled]
        series_b = [round(dates_b[d] / base_b * 100.0, 2) for d in sampled]

    return {
        "a": {**ia, "metrics": compute_total_return_metrics(ba), "val": STORE.val_map.get(ca) or {}, "insti": STORE.insti_map.get(ca)},
        "b": {**ib, "metrics": compute_total_return_metrics(bb), "val": STORE.val_map.get(cb) or {}, "insti": STORE.insti_map.get(cb)},
        "chart": {"dates": sampled, "a": series_a, "b": series_b, "basis": "含息還原走勢（共同基準 = 100，已處理分割與配息再投入）"},
        "data_date": STORE.meta.get("data_date"),
    }


@app.get("/api/stock/{code}/backtest")
def api_stock_backtest(
    code: str,
    strategy: str = Query("ma_cross", description="ma_cross|kd_oversold|buy_hold"),
    range_str: str = Query("3y"),
    capital: float = Query(1000000.0),
) -> Dict[str, Any]:
    c = code.strip().upper()
    info = STORE.stock_by_code.get(c)
    if not info:
        raise HTTPException(status_code=404, detail=f"找不到標的 {c}")
    yh = get_history_for_ticker(c, info["market"], range_str)
    bars = (yh.get("bars") if yh else None) or STORE.stock_bars_cache.get(c) or []
    res = run_backtest(bars, strategy=strategy, initial_capital=capital)
    res["code"] = c
    res["name"] = info["name"]
    return res


# ============================================================
# v1.2 + v1.4 Market Risk Thermometer Endpoint
# ============================================================
@app.get("/api/market-risk")
def api_market_risk() -> Dict[str, Any]:
    return STORE.market_risk


# ============================================================
# v1.3 + v1.4 Portfolio X-Ray + Health Check + Stress Test
# ============================================================
class PositionItem(BaseModel):
    code: str
    mode: str = "amount"  # amount | lots | shares
    value: float
    avg_cost: Optional[float] = None


class PortfolioRequest(BaseModel):
    positions: List[PositionItem]


@app.post("/api/portfolio/xray")
def api_portfolio_xray(req: PortfolioRequest) -> Dict[str, Any]:
    # Ensure any ETF in portfolio has holdings loaded
    for p in req.positions:
        c = p.code.strip().upper()
        if c in STORE.etfs:
            ensure_etf_enriched(c, STORE.etfs[c], STORE.etf_holdings, STORE.etf_history)
    sector_map = {x["code"]: x.get("sector", "其他產業") for x in STORE.stocks_index}
    return analyze_portfolio_xray(
        positions=[p.model_dump() for p in req.positions],
        etf_map=STORE.etfs,
        holdings_db=STORE.etf_holdings,
        quotes_map=STORE.quotes_map,
        val_map=STORE.val_map,
        cashflow_profiles=STORE.dividend_calendar.get("cashflow_profiles") or {},
        sector_map=sector_map,
    )


# ============================================================
# v1.3 DCA (定期定額) Simulator Endpoint
# ============================================================
class DcaRequest(BaseModel):
    codes: List[str]
    monthly_amount: float = 10000.0
    years: float = 5.0
    deduct_day: int = 10
    reinvest_div: bool = True
    fee_rate_pct: float = 0.1425
    start_date_custom: Optional[str] = None


@app.post("/api/dca/simulate")
def api_dca_simulate(req: DcaRequest) -> Dict[str, Any]:
    results = []
    range_str = "max" if (req.years >= 10 or req.start_date_custom) else ("10y" if req.years >= 5 else "5y")
    for raw_c in req.codes[:3]:
        c = raw_c.strip().upper()
        info = STORE.stock_by_code.get(c)
        if not info:
            results.append({"code": c, "name": c, "error": f"找不到標的 {c}"})
            continue
        yh = get_history_for_ticker(c, info["market"], range_str)
        if not yh or not yh.get("bars"):
            results.append({"code": c, "name": info["name"], "error": "無法取得歷史含息價格資料"})
            continue
        sim = run_dca_simulation(
            code=c,
            name=info["name"],
            bars=yh["bars"],
            monthly_amount=req.monthly_amount,
            years=req.years,
            deduct_day=req.deduct_day,
            reinvest_div=req.reinvest_div,
            fee_rate_pct=req.fee_rate_pct,
            start_date_custom=req.start_date_custom,
            dividends=yh.get("dividends"),
        )
        results.append(sim)
    return {"data_date": STORE.meta.get("data_date"), "results": results}


# ============================================================
# v1.4 AI Investment Advisor Endpoint
# ============================================================
class AdvisorRequest(BaseModel):
    age: int = 35
    monthly_invest: float = 15000.0
    risk_level: str = "穩健"
    target_monthly_cashflow: float = 40000.0
    retire_age: int = 65
    current_assets: float = 500000.0


@app.post("/api/advisor/simulate")
def api_advisor_simulate(req: AdvisorRequest) -> Dict[str, Any]:
    return run_advisor_simulation(
        age=req.age,
        monthly_invest=req.monthly_invest,
        risk_level=req.risk_level,
        target_monthly_cashflow=req.target_monthly_cashflow,
        retire_age=req.retire_age,
        current_assets=req.current_assets,
    )


# ============================================================
# v1.5 MA Bullish Screener Endpoint
# ============================================================
@app.get("/api/screener/ma-bullish")
def api_ma_screener(
    combo: str = Query("5_10_20", description="5_10_20|5_20_60|10_20_60|20_60_120|5_10_20_60_120"),
    scope: str = Query("all", description="all|twse|tpex|etf|stock"),
    above_short: bool = Query(True),
    sort: str = Query("strength", description="strength|spread|change|volume"),
    q: str = Query(""),
) -> Dict[str, Any]:
    items = STORE.ma_screener.get("items") or []
    short_key = "above_ma20" if combo == "20_60_120" else ("above_ma10" if combo == "10_20_60" else "above_ma5")
    term = q.strip().upper()
    out = []
    for it in items:
        if combo not in (it.get("combos") or []):
            continue
        if scope == "twse" and it.get("market") != "上市":
            continue
        if scope == "tpex" and it.get("market") != "上櫃":
            continue
        if scope == "etf" and not it.get("is_etf"):
            continue
        if scope == "stock" and it.get("is_etf"):
            continue
        if above_short and not it.get(short_key):
            continue
        if term and term not in it["code"].upper() and term not in it["name"].upper():
            continue
        out.append(it)

    if sort == "spread":
        out.sort(key=lambda x: -(x.get("spread_pct") or -999))
    elif sort == "change":
        out.sort(key=lambda x: -(x.get("change_pct") or -999))
    elif sort == "volume":
        out.sort(key=lambda x: -(x.get("volume_lots") or 0))
    else:
        out.sort(key=lambda x: -(x.get("strength") or 0))

    return {
        "data_date": STORE.ma_screener.get("data_date"),
        "scanned_count": STORE.ma_screener.get("scanned_count", 0),
        "price_basis": STORE.ma_screener.get("price_basis"),
        "count": len(out),
        "items": out,
        "disclaimer": "均線多頭排列僅代表歷史收盤均價結構，為客觀技術條件篩選，僅供參考、非投資建議。",
    }


@app.get("/api/download-standalone")
def api_download_standalone() -> FileResponse:
    zip_path = BASE_DIR / "stock-master-v1.5.zip"
    if not zip_path.exists():
        raise HTTPException(status_code=404, detail="獨立版壓縮檔尚未建立")
    return FileResponse(
        path=str(zip_path),
        media_type="application/zip",
        filename="stock-master-v1.5.zip",
    )


# ============================================================
# Static Frontend Serving
# ============================================================
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(str(STATIC_DIR / "index.html"))
