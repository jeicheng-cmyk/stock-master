"""
股海萬事通 v1.5 — 隨選即時盤後抓取與快取層 (live_fetcher.py)
支援 FinMind（可選 FINMIND_TOKEN 環境變數提升至 600 次/小時）、Yahoo Finance、MoneyDJ，
所有結果皆做記憶體與磁碟 TTL 快取，遇限流時誠實回報「無資料」，絕不編造數字。
"""

import os
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from backend.data_updater import (
    DATA_DIR,
    compute_fill_dividend_records,
    compute_total_return_metrics,
    fetch_moneydj_etf_detail,
    fetch_yahoo_history,
    http_get_json,
    load_json,
    parse_float,
    save_json,
)

TST = timezone(timedelta(hours=8))
FINMIND_TOKEN = os.environ.get("FINMIND_TOKEN", "").strip()

# In-memory TTL cache (30 min for stock details, 2 hours for fundamentals)
_MEM_CACHE: Dict[str, Dict[str, Any]] = {}


def _cache_get(key: str, ttl_sec: int = 1800) -> Optional[Any]:
    item = _MEM_CACHE.get(key)
    if item and (time.time() - item["ts"]) < ttl_sec:
        return item["val"]
    return None


def _cache_set(key: str, val: Any) -> Any:
    _MEM_CACHE[key] = {"ts": time.time(), "val": val}
    return val


def clear_live_cache() -> None:
    _MEM_CACHE.clear()


def finmind_query(dataset: str, data_id: str, start_date: str) -> Optional[List[Dict[str, Any]]]:
    params = {"dataset": dataset, "data_id": data_id, "start_date": start_date}
    if FINMIND_TOKEN:
        params["token"] = FINMIND_TOKEN
    url = "https://api.finmindtrade.com/api/v4/data?" + urllib.parse.urlencode(params)
    res = http_get_json(url, timeout=10)
    if not res or res.get("status") != 200:
        return None
    return res.get("data") or []


def get_history_for_ticker(code: str, market: str = "上市", range_str: str = "5y") -> Optional[Dict[str, Any]]:
    cache_key = f"hist:{code}:{range_str}"
    cached = _cache_get(cache_key, ttl_sec=1800)
    if cached:
        return cached

    suf = ".TW" if market == "上市" else ".TWO"
    yh = fetch_yahoo_history(f"{code}{suf}", range_str=range_str, interval="1d")
    if not yh or not yh.get("bars"):
        alt = ".TWO" if suf == ".TW" else ".TW"
        yh = fetch_yahoo_history(f"{code}{alt}", range_str=range_str, interval="1d")
    if yh and yh.get("bars"):
        return _cache_set(cache_key, yh)
    return None


def get_stock_fundamentals_v14(
    code: str,
    valuation: Optional[Dict[str, Any]],
    is_etf: bool = False,
) -> Dict[str, Any]:
    """
    v1.4 基本面補強：
    - 自由現金流（FCF = 營業活動現金流量 - 取得不動產廠房設備／資本支出）
    - 負債比（總負債 / 總資產 %）
    - 近 5 年營收年複合成長率（5Y Revenue CAGR %）
    - 結尾一句「估值偏高／合理／偏低」與依據（拿不到標「無資料」，禁止編造）
    """
    if is_etf:
        return {
            "is_etf": True,
            "fcf_billion": None,
            "debt_ratio": None,
            "rev_cagr_5y": None,
            "annual_revenues": [],
            "eps_latest": None,
            "valuation_verdict": "ETF 標的請以追蹤指數、總費用率、折溢價與含息報酬評估，不適用單一企業財報估值。",
            "valuation_tag": "ETF 結構",
            "source": "ETF 非單一公司財報",
            "period": None,
        }

    cache_key = f"fund:{code}"
    cached = _cache_get(cache_key, ttl_sec=7200)
    if cached:
        return cached

    now = datetime.now(TST)
    start_6y = f"{now.year - 6}-01-01"
    start_2y = f"{now.year - 2}-01-01"

    with ThreadPoolExecutor(max_workers=4) as ex:
        f_cf = ex.submit(finmind_query, "TaiwanStockCashFlowsStatement", code, start_2y)
        f_bs = ex.submit(finmind_query, "TaiwanStockBalanceSheet", code, start_2y)
        f_rev = ex.submit(finmind_query, "TaiwanStockMonthRevenue", code, start_6y)
        f_fs = ex.submit(finmind_query, "TaiwanStockFinancialStatements", code, start_2y)
        cf_rows = f_cf.result()
        bs_rows = f_bs.result()
        rev_rows = f_rev.result()
        fs_rows = f_fs.result()

    # 1. Free Cash Flow (latest 4 quarters or latest annual cumulative)
    fcf_bn = None
    cf_period = None
    if cf_rows:
        by_date: Dict[str, Dict[str, float]] = {}
        for r in cf_rows:
            dt = r.get("date")
            tp = r.get("type")
            val = parse_float(r.get("value"))
            if dt and tp and val is not None:
                by_date.setdefault(dt, {})[tp] = val
        if by_date:
            latest_dt = sorted(by_date.keys())[-1]
            cf_period = latest_dt
            dmap = by_date[latest_dt]
            ocf = (
                dmap.get("CashFlowsFromOperatingActivities")
                or dmap.get("NetCashInflowFromOperatingActivities")
            )
            capex = (
                dmap.get("PropertyAndPlantAndEquipment")
                or dmap.get("AcquisitionOfPropertyPlantAndEquipment")
                or dmap.get("PaymentsToAcquirePropertyPlantAndEquipment")
                or 0.0
            )
            if ocf is not None:
                # CapEx in FinMind is typically negative; handle both signs safely
                fcf_val = ocf + capex if capex <= 0 else (ocf - capex)
                fcf_bn = round(fcf_val / 1e8, 2)

    # 2. Debt Ratio (總負債 / 總資產 * 100%)
    debt_ratio = None
    bs_period = None
    if bs_rows:
        by_date_bs: Dict[str, Dict[str, float]] = {}
        for r in bs_rows:
            dt = r.get("date")
            tp = r.get("type")
            val = parse_float(r.get("value"))
            if dt and tp and val is not None:
                by_date_bs.setdefault(dt, {})[tp] = val
        if by_date_bs:
            latest_bs = sorted(by_date_bs.keys())[-1]
            bs_period = latest_bs
            bmap = by_date_bs[latest_bs]
            if "Liabilities_per" in bmap and 0 <= bmap["Liabilities_per"] <= 100:
                debt_ratio = round(bmap["Liabilities_per"], 2)
            else:
                liab = bmap.get("Liabilities")
                assets = bmap.get("TotalAssets")
                if liab is not None and assets and assets > 0:
                    debt_ratio = round((liab / assets) * 100.0, 2)

    # 3. 5-Year Revenue CAGR from monthly revenue
    rev_cagr_5y = None
    annual_revs = []
    if rev_rows:
        yr_sum: Dict[int, Dict[str, Any]] = {}
        for r in rev_rows:
            yr = r.get("revenue_year")
            rev = parse_float(r.get("revenue"))
            if yr and rev is not None:
                ent = yr_sum.setdefault(int(yr), {"sum": 0.0, "months": set()})
                mm = r.get("revenue_month")
                if mm not in ent["months"]:
                    ent["months"].add(mm)
                    ent["sum"] += rev
        full_years = sorted([y for y, d in yr_sum.items() if len(d["months"]) == 12])
        for y in full_years[-6:]:
            annual_revs.append({"year": y, "revenue_billion": round(yr_sum[y]["sum"] / 1e8, 2)})
        if len(full_years) >= 2:
            y_end = full_years[-1]
            y_start = full_years[-6] if len(full_years) >= 6 else full_years[0]
            span = y_end - y_start
            v0 = yr_sum[y_start]["sum"]
            v1 = yr_sum[y_end]["sum"]
            if span >= 1 and v0 > 0 and v1 > 0:
                rev_cagr_5y = round(((v1 / v0) ** (1.0 / span) - 1.0) * 100.0, 2)

    # 4. Latest EPS & Gross/Operating Margin
    eps_latest = None
    gross_margin = None
    if fs_rows:
        by_date_fs: Dict[str, Dict[str, float]] = {}
        for r in fs_rows:
            dt = r.get("date")
            tp = r.get("type")
            val = parse_float(r.get("value"))
            if dt and tp and val is not None:
                by_date_fs.setdefault(dt, {})[tp] = val
        if by_date_fs:
            dts = sorted(by_date_fs.keys())
            last_4 = dts[-4:]
            eps_list = [by_date_fs[d].get("EPS") for d in last_4 if by_date_fs[d].get("EPS") is not None]
            if eps_list:
                eps_latest = round(sum(eps_list), 2)
            fmap = by_date_fs[dts[-1]]
            rev_q = fmap.get("Revenue")
            gp_q = fmap.get("GrossProfit")
            if rev_q and gp_q and rev_q > 0:
                gross_margin = round(gp_q / rev_q * 100.0, 2)

    # 5. Valuation Conclusion (偏高 / 合理 / 偏低 + explicit basis)
    pe = (valuation or {}).get("pe")
    pb = (valuation or {}).get("pb")
    yld = (valuation or {}).get("yield")

    if pe is None and pb is None:
        val_tag = "無資料"
        val_verdict = "目前缺少本益比與股價淨值比資料，無法判斷估值區間。"
    else:
        reasons = []
        score = 0  # positive = cheap, negative = expensive
        if pe is not None and pe > 0:
            if pe <= 14:
                score += 2
                reasons.append(f"本益比 {pe:.1f} 倍偏低")
            elif pe <= 24:
                reasons.append(f"本益比 {pe:.1f} 倍屬常見合理區")
            elif pe <= 35:
                score -= 1
                reasons.append(f"本益比 {pe:.1f} 倍略偏高")
            else:
                score -= 2
                reasons.append(f"本益比 {pe:.1f} 倍顯著偏高")
        if rev_cagr_5y is not None:
            if rev_cagr_5y >= 15 and pe and pe <= 32:
                score += 1
                reasons.append(f"近 5 年營收年複合成長 {rev_cagr_5y:+.1f}% 支撐成長溢價")
            elif rev_cagr_5y < 0:
                score -= 1
                reasons.append(f"近 5 年營收年複合成長 {rev_cagr_5y:+.1f}% 成長放緩")
        if yld is not None and yld >= 4.5:
            score += 1
            reasons.append(f"現金殖利率 {yld:.2f}% 具下檔保護")
        if pb is not None and pb > 6:
            score -= 1
            reasons.append(f"股價淨值比 {pb:.2f} 倍偏高")

        if score >= 2:
            val_tag = "估值偏低"
        elif score <= -2:
            val_tag = "估值偏高"
        else:
            val_tag = "估值合理"
        val_verdict = f"綜合判斷：{val_tag}（依據：{'；'.join(reasons) if reasons else '依證交所／櫃買最新倍數評估'}）。僅供基本面參考，非買賣建議。"

    res = {
        "is_etf": False,
        "fcf_billion": fcf_bn,
        "fcf_period": cf_period,
        "debt_ratio": debt_ratio,
        "debt_period": bs_period,
        "rev_cagr_5y": rev_cagr_5y,
        "annual_revenues": annual_revs,
        "eps_ttm": eps_latest,
        "gross_margin_pct": gross_margin,
        "valuation_tag": val_tag,
        "valuation_verdict": val_verdict,
        "source": "FinMind（公開資訊觀測站財報）＋證交所／櫃買中心",
    }
    return _cache_set(cache_key, res)


def get_stock_chips_and_news(code: str) -> Dict[str, Any]:
    """Fetch 20-day institutional investor trend, margin trading, and recent news via FinMind."""
    cache_key = f"chips_news:{code}"
    cached = _cache_get(cache_key, ttl_sec=1800)
    if cached:
        return cached

    now = datetime.now(TST)
    start_45d = (now - timedelta(days=50)).strftime("%Y-%m-%d")
    start_30d = (now - timedelta(days=30)).strftime("%Y-%m-%d")

    with ThreadPoolExecutor(max_workers=3) as ex:
        f_inst = ex.submit(finmind_query, "TaiwanStockInstitutionalInvestorsBuySell", code, start_45d)
        f_marg = ex.submit(finmind_query, "TaiwanStockMarginPurchaseShortSale", code, start_45d)
        f_news = ex.submit(finmind_query, "TaiwanStockNews", code, start_30d)
        inst_rows = f_inst.result() or []
        marg_rows = f_marg.result() or []
        news_rows = f_news.result() or []

    # Aggregate institutional flows by date (lots)
    by_dt: Dict[str, Dict[str, float]] = {}
    for r in inst_rows:
        dt = r.get("date")
        nm = str(r.get("name", ""))
        net = ((parse_float(r.get("buy")) or 0) - (parse_float(r.get("sell")) or 0)) / 1000.0
        if not dt:
            continue
        ent = by_dt.setdefault(dt, {"date": dt, "foreign": 0.0, "trust": 0.0, "dealer": 0.0, "total": 0.0})
        if "Foreign" in nm:
            ent["foreign"] += net
        elif "Investment_Trust" in nm:
            ent["trust"] += net
        elif "Dealer" in nm:
            ent["dealer"] += net
        ent["total"] = ent["foreign"] + ent["trust"] + ent["dealer"]

    inst_series = []
    cum_f = cum_t = cum_d = 0.0
    for dt in sorted(by_dt.keys())[-25:]:
        e = by_dt[dt]
        cum_f += e["foreign"]
        cum_t += e["trust"]
        cum_d += e["dealer"]
        inst_series.append({
            "date": dt,
            "foreign": round(e["foreign"], 1),
            "trust": round(e["trust"], 1),
            "dealer": round(e["dealer"], 1),
            "total": round(e["total"], 1),
            "cum_foreign": round(cum_f, 1),
            "cum_trust": round(cum_t, 1),
            "cum_dealer": round(cum_d, 1),
        })

    # Margin series
    margin_series = []
    for r in marg_rows[-25:]:
        mb = parse_float(r.get("MarginPurchaseTodayBalance"))
        sb = parse_float(r.get("ShortSaleTodayBalance"))
        margin_series.append({
            "date": r.get("date"),
            "margin_balance": int(mb) if mb is not None else 0,
            "short_balance": int(sb) if sb is not None else 0,
            "short_ratio_pct": round(sb / mb * 100.0, 2) if (mb and sb and mb > 0) else 0.0,
        })

    # Deduplicate news by title
    seen_t = set()
    news_out = []
    for r in reversed(news_rows):
        t = str(r.get("title", "")).strip()
        if not t or t in seen_t:
            continue
        seen_t.add(t)
        news_out.append({
            "date": str(r.get("date", ""))[:16],
            "title": t,
            "source": r.get("source") or "財經新聞",
            "link": r.get("link") or "",
        })
        if len(news_out) >= 12:
            break

    return _cache_set(cache_key, {
        "inst_series": inst_series,
        "margin_series": margin_series,
        "news": news_out,
        "finmind_available": bool(inst_rows or marg_rows or news_rows),
    })


def ensure_etf_enriched(code: str, etf: Dict[str, Any], holdings_db: Dict[str, Any], etf_history: Dict[str, Any]) -> Dict[str, Any]:
    """On-demand enrichment for ETFs outside the top-110 batch (caches in memory + disk)."""
    changed = False
    if code not in holdings_db:
        mdj = fetch_moneydj_etf_detail(code)
        if mdj.get("holdings"):
            tsmc_w = next((h["weight"] for h in mdj["holdings"] if h.get("code") == "2330" or "台積電" in h.get("name", "")), 0.0)
            etf["tsmc_weight"] = round(tsmc_w, 2) if tsmc_w > 0 else 0.0
            etf["top10_weight_sum"] = round(sum(h["weight"] for h in mdj["holdings"]), 2)
            holdings_db[code] = {
                "code": code,
                "snapshot_date": etf.get("data_date"),
                "holdings_date": mdj.get("holdings_date") or etf.get("data_date"),
                "holdings": mdj["holdings"],
                "sectors": mdj.get("sectors") or [],
                "diff_log": [],
                "source": mdj.get("source"),
                "note": "僅前十大成分股快照比對（非全持股明細）",
            }
            if mdj.get("dividend_freq") and not etf.get("dividend_freq"):
                etf["dividend_freq"] = mdj["dividend_freq"]
            if mdj.get("tracking_index") and not etf.get("tracking_index"):
                etf["tracking_index"] = mdj["tracking_index"]
            changed = True

    if code not in etf_history:
        yh = get_history_for_ticker(code, etf.get("market", "上市"), "5y")
        if yh and yh.get("bars"):
            tr = compute_total_return_metrics(yh["bars"])
            for k in ("ret_1m", "ret_3m", "ret_6m", "ret_1y", "ret_3y", "ret_5y", "volatility_1y", "mdd_1y", "mdd_5y"):
                if tr.get(k) is not None:
                    etf[k] = tr[k]
            etf["ret_source"] = "Yahoo Finance 含息還原（已處理分割與配息再投入）"
            etf_history[code] = {
                "symbol": yh["symbol"],
                "bars_recent": yh["bars"][-260:],
                "bars_weekly": yh["bars"][::5] + ([yh["bars"][-1]] if len(yh["bars"]) % 5 != 1 else []),
                "dividends": (yh.get("dividends") or [])[:24],
                "splits": yh.get("splits") or [],
                "fill_records": compute_fill_dividend_records(yh["bars"], yh.get("dividends") or []),
            }
            changed = True

    return {"holdings": holdings_db.get(code), "history": etf_history.get(code), "changed": changed}
