"""
股海萬事通 v1.5 — 透明規則分析與試算引擎 (analytics.py)
涵蓋：
- 技術指標計算（MA5/10/20/60/120、布林通道、KD、MACD、RSI、歷史波動區間分析）
- 透明規則 AI 綜合評分（公開權重與公式，絕不宣稱專有模型，絕不給買賣建議）
- 策略回測（含息還原口徑）
- ETF 比較（前十大重疊矩陣、白話重疊結論、共同 vs 獨有持股、基準 100 含息走勢）
- 投資組合透視 X-Ray（前十大穿透、單一個股曝險、重複持股明細、國家曝險、健檢評分與問題清單、三情境壓力測試）
- 定期定額試算（含息還原逐月模擬 + 單筆一次投入對照）
- AI 投資顧問教育試算（核心／衛星／債券／現金合計 100% + 退休現金流缺口）
"""

import math
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple


def sma(values: List[float], n: int) -> List[Optional[float]]:
    out: List[Optional[float]] = [None] * len(values)
    if n <= 0 or len(values) < n:
        return out
    s = sum(values[:n])
    out[n - 1] = round(s / n, 2)
    for i in range(n, len(values)):
        s += values[i] - values[i - n]
        out[i] = round(s / n, 2)
    return out


def ema(values: List[float], n: int) -> List[Optional[float]]:
    out: List[Optional[float]] = [None] * len(values)
    if len(values) < n:
        return out
    k = 2.0 / (n + 1.0)
    prev = sum(values[:n]) / n
    out[n - 1] = prev
    for i in range(n, len(values)):
        prev = values[i] * k + prev * (1.0 - k)
        out[i] = prev
    return out


def compute_indicators(bars: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Compute MA5/10/20/60/120, Bollinger(20,2), KD(9,3,3), MACD(12,26,9), RSI(14), Volatility Cone."""
    n = len(bars)
    if n == 0:
        return {}
    closes = [b["close"] for b in bars]
    highs = [b["high"] for b in bars]
    lows = [b["low"] for b in bars]

    ma5 = sma(closes, 5)
    ma10 = sma(closes, 10)
    ma20 = sma(closes, 20)
    ma60 = sma(closes, 60)
    ma120 = sma(closes, 120)

    # Bollinger Bands (20, 2σ)
    bb_upper: List[Optional[float]] = [None] * n
    bb_lower: List[Optional[float]] = [None] * n
    for i in range(19, n):
        window = closes[i - 19 : i + 1]
        m = sum(window) / 20.0
        sd = math.sqrt(sum((x - m) ** 2 for x in window) / 20.0)
        bb_upper[i] = round(m + 2.0 * sd, 2)
        bb_lower[i] = round(m - 2.0 * sd, 2)

    # KD (9, 3, 3)
    k_vals: List[Optional[float]] = [None] * n
    d_vals: List[Optional[float]] = [None] * n
    k_cur, d_cur = 50.0, 50.0
    for i in range(n):
        if i < 8:
            continue
        hi9 = max(highs[i - 8 : i + 1])
        lo9 = min(lows[i - 8 : i + 1])
        rsv = ((closes[i] - lo9) / (hi9 - lo9) * 100.0) if hi9 > lo9 else 50.0
        k_cur = (2.0 / 3.0) * k_cur + (1.0 / 3.0) * rsv
        d_cur = (2.0 / 3.0) * d_cur + (1.0 / 3.0) * k_cur
        k_vals[i] = round(k_cur, 2)
        d_vals[i] = round(d_cur, 2)

    # MACD (12, 26, 9)
    ema12 = ema(closes, 12)
    ema26 = ema(closes, 26)
    dif: List[Optional[float]] = [None] * n
    valid_dif = []
    valid_dif_idx = []
    for i in range(n):
        if ema12[i] is not None and ema26[i] is not None:
            v = ema12[i] - ema26[i]
            dif[i] = round(v, 3)
            valid_dif.append(v)
            valid_dif_idx.append(i)
    dea: List[Optional[float]] = [None] * n
    osc: List[Optional[float]] = [None] * n
    if len(valid_dif) >= 9:
        dea_raw = ema(valid_dif, 9)
        for j, idx in enumerate(valid_dif_idx):
            if dea_raw[j] is not None:
                dea[idx] = round(dea_raw[j], 3)
                osc[idx] = round(valid_dif[j] - dea_raw[j], 3)

    # RSI (14)
    rsi14: List[Optional[float]] = [None] * n
    if n >= 15:
        gains = [max(closes[i] - closes[i - 1], 0.0) for i in range(1, n)]
        losses = [max(closes[i - 1] - closes[i], 0.0) for i in range(1, n)]
        ag = sum(gains[:14]) / 14.0
        al = sum(losses[:14]) / 14.0
        rsi14[14] = round(100.0 if al == 0 else 100.0 - 100.0 / (1.0 + ag / al), 2)
        for i in range(15, n):
            ag = (ag * 13.0 + gains[i - 1]) / 14.0
            al = (al * 13.0 + losses[i - 1]) / 14.0
            rsi14[i] = round(100.0 if al == 0 else 100.0 - 100.0 / (1.0 + ag / al), 2)

    # Historical Volatility Range Analysis (v1.4 Panel 06: 波動區間分析，非價格預測)
    rets = []
    for i in range(max(1, n - 120), n):
        p0 = bars[i - 1]["adj_close"] or bars[i - 1]["close"]
        p1 = bars[i]["adj_close"] or bars[i]["close"]
        if p0 and p1 and p0 > 0:
            rets.append(math.log(p1 / p0))
    daily_vol = 0.015
    if len(rets) >= 15:
        m_r = sum(rets) / len(rets)
        daily_vol = math.sqrt(sum((r - m_r) ** 2 for r in rets) / (len(rets) - 1))
    ann_vol = round(daily_vol * math.sqrt(252) * 100.0, 2)
    last_c = closes[-1]
    horizons = []
    for days, label in [(5, "5 交易日"), (20, "20 交易日(約1月)"), (60, "60 交易日(約1季)")]:
        sd_move = daily_vol * math.sqrt(days)
        horizons.append({
            "days": days,
            "label": label,
            "low_2s": round(last_c * math.exp(-2 * sd_move), 2),
            "low_1s": round(last_c * math.exp(-1 * sd_move), 2),
            "mid": round(last_c, 2),
            "high_1s": round(last_c * math.exp(1 * sd_move), 2),
            "high_2s": round(last_c * math.exp(2 * sd_move), 2),
            "sigma_pct": round(sd_move * 100.0, 1),
        })

    return {
        "ma5": ma5,
        "ma10": ma10,
        "ma20": ma20,
        "ma60": ma60,
        "ma120": ma120,
        "bb_upper": bb_upper,
        "bb_lower": bb_lower,
        "k": k_vals,
        "d": d_vals,
        "dif": dif,
        "dea": dea,
        "osc": osc,
        "rsi14": rsi14,
        "latest": {
            "close": last_c,
            "ma5": ma5[-1],
            "ma10": ma10[-1],
            "ma20": ma20[-1],
            "ma60": ma60[-1],
            "ma120": ma120[-1],
            "bb_upper": bb_upper[-1],
            "bb_lower": bb_lower[-1],
            "k": k_vals[-1],
            "d": d_vals[-1],
            "dif": dif[-1],
            "dea": dea[-1],
            "osc": osc[-1],
            "rsi14": rsi14[-1],
            "ann_vol_pct": ann_vol,
        },
        "volatility_range": {
            "title": "波動區間分析",
            "ann_vol_pct": ann_vol,
            "daily_vol_pct": round(daily_vol * 100.0, 2),
            "horizons": horizons,
            "disclaimer": "本區間依近 120 個交易日歷史對數報酬率標準差（±1σ／±2σ）推算，為歷史波動參考區間，並非未來價格預測或買賣建議。",
        },
    }


def compute_transparent_ai_score(
    ind_latest: Dict[str, Any],
    insti: Optional[Dict[str, Any]],
    tdcc: Optional[Dict[str, Any]],
    valuation: Optional[Dict[str, Any]],
    fundamentals: Optional[Dict[str, Any]],
    is_etf: bool = False,
) -> Dict[str, Any]:
    """
    完全公開透明的規則評分模型（非專有 AI 模型，僅供風險與結構體檢參考，絕不給買賣建議）。
    4 大維度各 0–100 分：趨勢結構(30%)、動能與波動(20%)、法人與籌碼(25%)、基本面與估值(25%)。
    """
    c = ind_latest.get("close") or 0
    ma5, ma20, ma60, ma120 = ind_latest.get("ma5"), ind_latest.get("ma20"), ind_latest.get("ma60"), ind_latest.get("ma120")

    # 1. Trend Structure (0-100)
    trend_pts = 50.0
    trend_reasons = []
    if ma5 and c >= ma5:
        trend_pts += 10
        trend_reasons.append("收盤站上 5 日線 (+10)")
    elif ma5:
        trend_pts -= 8
        trend_reasons.append("收盤低於 5 日線 (-8)")
    if ma20 and c >= ma20:
        trend_pts += 14
        trend_reasons.append("收盤站上月線 20MA (+14)")
    elif ma20:
        trend_pts -= 12
        trend_reasons.append("收盤低於月線 20MA (-12)")
    if ma60 and c >= ma60:
        trend_pts += 14
        trend_reasons.append("收盤站上季線 60MA (+14)")
    elif ma60:
        trend_pts -= 12
        trend_reasons.append("收盤低於季線 60MA (-12)")
    if ma5 and ma20 and ma60 and ma5 > ma20 > ma60:
        trend_pts += 12
        trend_reasons.append("短中長期均線多頭排列 (+12)")
    elif ma5 and ma20 and ma60 and ma5 < ma20 < ma60:
        trend_pts -= 12
        trend_reasons.append("均線呈空頭排列 (-12)")
    trend_score = round(max(5.0, min(98.0, trend_pts)), 1)

    # 2. Momentum & Volatility Health (0-100)
    mom_pts = 55.0
    mom_reasons = []
    rsi = ind_latest.get("rsi14")
    k_v, d_v = ind_latest.get("k"), ind_latest.get("d")
    osc = ind_latest.get("osc")
    vol = ind_latest.get("ann_vol_pct")
    if rsi is not None:
        if 45 <= rsi <= 68:
            mom_pts += 15
            mom_reasons.append(f"RSI={rsi} 處於健康強弱區 (+15)")
        elif rsi > 75:
            mom_pts -= 10
            mom_reasons.append(f"RSI={rsi} 偏高需留意短線過熱 (-10)")
        elif rsi < 30:
            mom_pts -= 8
            mom_reasons.append(f"RSI={rsi} 處於弱勢超賣區 (-8)")
    if k_v is not None and d_v is not None:
        if k_v > d_v:
            mom_pts += 10
            mom_reasons.append(f"K({k_v}) > D({d_v}) 短線動能向上 (+10)")
        else:
            mom_pts -= 8
            mom_reasons.append(f"K({k_v}) < D({d_v}) 短線動能轉弱 (-8)")
    if osc is not None:
        if osc > 0:
            mom_pts += 10
            mom_reasons.append("MACD 柱狀體為正 (+10)")
        else:
            mom_pts -= 8
            mom_reasons.append("MACD 柱狀體為負 (-8)")
    if vol is not None and vol > 42:
        mom_pts -= 10
        mom_reasons.append(f"年化波動率 {vol}% 偏高 (-10)")
    mom_score = round(max(10.0, min(95.0, mom_pts)), 1)

    # 3. Institutional & Chips (0-100)
    chip_pts = 52.0
    chip_reasons = []
    if insti:
        tot = insti.get("total_lots") or 0
        f_lots = insti.get("foreign_lots") or 0
        t_lots = insti.get("trust_lots") or 0
        if tot > 500:
            chip_pts += 18
            chip_reasons.append(f"三大法人合計買超 {tot:,.0f} 張 (+18)")
        elif tot > 0:
            chip_pts += 8
            chip_reasons.append(f"三大法人小幅買超 {tot:,.0f} 張 (+8)")
        elif tot < -500:
            chip_pts -= 16
            chip_reasons.append(f"三大法人賣超 {tot:,.0f} 張 (-16)")
        else:
            chip_pts -= 6
            chip_reasons.append(f"三大法人小幅賣超 {tot:,.0f} 張 (-6)")
        if t_lots > 100:
            chip_pts += 8
            chip_reasons.append(f"投信買超 {t_lots:,.0f} 張 (+8)")
        if f_lots > 500:
            chip_pts += 6
            chip_reasons.append(f"外資買超 {f_lots:,.0f} 張 (+6)")
    else:
        chip_reasons.append("當日法人明細無資料（採基準分）")
    if tdcc and tdcc.get("whales_1000_pct") is not None:
        wp = tdcc["whales_1000_pct"]
        if wp >= 50:
            chip_pts += 10
            chip_reasons.append(f"集保千張大戶持股比例 {wp:.1f}% 籌碼穩定 (+10)")
        elif wp < 20:
            chip_pts -= 5
            chip_reasons.append(f"集保千張大戶比例 {wp:.1f}% 偏分散 (-5)")
    chip_score = round(max(10.0, min(96.0, chip_pts)), 1)

    # 4. Fundamentals & Valuation (0-100)
    fund_pts = 55.0
    fund_reasons = []
    pe = (valuation or {}).get("pe")
    yld = (valuation or {}).get("yield")
    if is_etf:
        fund_reasons.append("ETF 標的採殖利率與費用結構參考")
        if yld is not None and yld >= 4.0:
            fund_pts += 14
            fund_reasons.append(f"殖利率 {yld:.2f}% 具現金流水準 (+14)")
    else:
        if pe is not None and pe > 0:
            if pe <= 16:
                fund_pts += 15
                fund_reasons.append(f"本益比 {pe:.1f} 倍處於偏低區間 (+15)")
            elif pe <= 28:
                fund_pts += 6
                fund_reasons.append(f"本益比 {pe:.1f} 倍處於合理區間 (+6)")
            else:
                fund_pts -= 10
                fund_reasons.append(f"本益比 {pe:.1f} 倍估值偏高 (-10)")
        if yld is not None and yld >= 3.5:
            fund_pts += 8
            fund_reasons.append(f"現金殖利率 {yld:.2f}% (+8)")
        if fundamentals:
            cagr = fundamentals.get("rev_cagr_5y")
            debt = fundamentals.get("debt_ratio")
            fcf = fundamentals.get("fcf_billion")
            if cagr is not None:
                if cagr >= 10:
                    fund_pts += 12
                    fund_reasons.append(f"近 5 年營收年複合成長 {cagr:+.1f}% (+12)")
                elif cagr < 0:
                    fund_pts -= 10
                    fund_reasons.append(f"近 5 年營收年複合成長 {cagr:+.1f}% (-10)")
            if debt is not None:
                if debt <= 45:
                    fund_pts += 6
                    fund_reasons.append(f"負債比 {debt:.1f}% 財務穩健 (+6)")
                elif debt >= 75:
                    fund_pts -= 10
                    fund_reasons.append(f"負債比 {debt:.1f}% 槓桿偏高 (-10)")
            if fcf is not None:
                if fcf > 0:
                    fund_pts += 8
                    fund_reasons.append(f"近年度自由現金流為正（{fcf:,.1f} 億）(+8)")
                else:
                    fund_pts -= 8
                    fund_reasons.append(f"近年度自由現金流為負（{fcf:,.1f} 億）(-8)")
    fund_score = round(max(10.0, min(96.0, fund_pts)), 1)

    total = round(trend_score * 0.30 + mom_score * 0.20 + chip_score * 0.25 + fund_score * 0.25, 1)
    if total >= 72:
        tier = "結構偏強（留意追高與波動風險）"
    elif total >= 55:
        tier = "結構中性偏穩（持續觀察量能與基本面）"
    elif total >= 40:
        tier = "結構整理／分歧（宜檢視風險承受度）"
    else:
        tier = "結構偏弱（留意下行波動與籌碼變化）"

    return {
        "total_score": total,
        "tier": tier,
        "dimensions": [
            {"name": "趨勢結構", "weight": "30%", "score": trend_score, "reasons": trend_reasons},
            {"name": "動能波動", "weight": "20%", "score": mom_score, "reasons": mom_reasons},
            {"name": "法人籌碼", "weight": "25%", "score": chip_score, "reasons": chip_reasons},
            {"name": "基本面估值", "weight": "25%", "score": fund_score, "reasons": fund_reasons},
        ],
        "formula": "綜合評分 = 趨勢結構 × 30% + 動能波動 × 20% + 法人籌碼 × 25% + 基本面估值 × 25%",
        "disclaimer": "本評分為公開透明之規則加權模型，非任何機構之專有黑箱 AI，亦不構成任何買賣建議或漲跌預測，投資人應獨立判斷並自負損益。",
    }


def run_backtest(bars: List[Dict[str, Any]], strategy: str = "ma_cross", initial_capital: float = 1000000.0) -> Dict[str, Any]:
    """Total-return (adj_close) historical backtest: ma_cross, kd_oversold, buy_hold."""
    if not bars or len(bars) < 35:
        return {"error": "歷史含息資料不足，無法執行回測"}

    prices = [b["adj_close"] or b["close"] for b in bars]
    dates = [b["date"] for b in bars]
    ma5 = sma(prices, 5)
    ma20 = sma(prices, 20)
    ind = compute_indicators(bars)
    k_vals, d_vals = ind["k"], ind["d"]

    cash = initial_capital
    shares = 0.0
    trades = []
    equity_curve = []
    bh_shares = initial_capital / prices[20]
    fee_rate = 0.001425

    for i in range(20, len(bars)):
        p = prices[i]
        dt = dates[i]
        if strategy == "ma_cross":
            if ma5[i] and ma20[i] and ma5[i - 1] and ma20[i - 1]:
                if shares == 0 and ma5[i] > ma20[i] and ma5[i - 1] <= ma20[i - 1]:
                    shares = (cash * (1 - fee_rate)) / p
                    cash = 0.0
                    trades.append({"date": dt, "action": "訊號進場", "price": round(p, 2)})
                elif shares > 0 and ma5[i] < ma20[i] and ma5[i - 1] >= ma20[i - 1]:
                    cash = shares * p * (1 - fee_rate - 0.003)
                    shares = 0.0
                    trades.append({"date": dt, "action": "訊號出場", "price": round(p, 2)})
        elif strategy == "kd_oversold":
            if k_vals[i] is not None and d_vals[i] is not None:
                if shares == 0 and k_vals[i] < 25 and k_vals[i] > d_vals[i]:
                    shares = (cash * (1 - fee_rate)) / p
                    cash = 0.0
                    trades.append({"date": dt, "action": "KD低檔交叉進場", "price": round(p, 2)})
                elif shares > 0 and k_vals[i] > 80 and k_vals[i] < d_vals[i]:
                    cash = shares * p * (1 - fee_rate - 0.003)
                    shares = 0.0
                    trades.append({"date": dt, "action": "KD高檔交叉出場", "price": round(p, 2)})
        else:  # buy_hold
            if shares == 0 and i == 20:
                shares = (cash * (1 - fee_rate)) / p
                cash = 0.0
                trades.append({"date": dt, "action": "期初買進持有", "price": round(p, 2)})

        eq = cash + shares * p
        bh_eq = bh_shares * p
        equity_curve.append({"date": dt, "strategy": round(eq, 0), "buy_hold": round(bh_eq, 0)})

    final_eq = equity_curve[-1]["strategy"]
    final_bh = equity_curve[-1]["buy_hold"]
    tot_ret = round((final_eq / initial_capital - 1.0) * 100.0, 2)
    bh_ret = round((final_bh / initial_capital - 1.0) * 100.0, 2)

    peak = initial_capital
    mdd = 0.0
    for pt in equity_curve:
        if pt["strategy"] > peak:
            peak = pt["strategy"]
        dd = (pt["strategy"] / peak - 1.0) * 100.0
        if dd < mdd:
            mdd = dd

    # Downsample curve for fast rendering (~90 points)
    step = max(1, len(equity_curve) // 90)
    sampled = equity_curve[::step]
    if sampled[-1]["date"] != equity_curve[-1]["date"]:
        sampled.append(equity_curve[-1])

    return {
        "strategy": strategy,
        "price_basis": "含息還原收盤價（Yahoo Finance adj_close，已處理分割與配息再投入）",
        "start_date": dates[20],
        "end_date": dates[-1],
        "initial_capital": initial_capital,
        "final_equity": round(final_eq, 0),
        "total_return_pct": tot_ret,
        "buy_hold_return_pct": bh_ret,
        "max_drawdown_pct": round(mdd, 2),
        "trade_count": len(trades),
        "trades": trades[-20:],
        "curve": sampled,
        "disclaimer": "歷史含息回測結果僅供策略邏輯教學參考，過去績效不代表未來獲利，亦非買賣建議。",
    }


# ============================================================
# ETF Comparison (v1.1 + v1.4 Plain Overlap Conclusion)
# ============================================================
def compare_etfs_analysis(
    codes: List[str],
    etf_map: Dict[str, Dict[str, Any]],
    holdings_db: Dict[str, Dict[str, Any]],
    history_map: Dict[str, List[Dict[str, Any]]],
) -> Dict[str, Any]:
    selected = [etf_map[c] for c in codes if c in etf_map][:5]
    if len(selected) < 2:
        return {"error": "請選擇 2 至 5 檔 ETF 進行比較"}

    sel_codes = [e["code"] for e in selected]
    # Top-10 holdings per ETF
    h_sets: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for c in sel_codes:
        h_list = (holdings_db.get(c) or {}).get("holdings") or []
        h_sets[c] = {(h.get("code") or h.get("name")): h for h in h_list}

    # Pairwise overlap matrix (weighted overlap = sum of min(w_a, w_b), and count overlap)
    matrix = []
    pair_details = []
    for c1 in sel_codes:
        row = []
        for c2 in sel_codes:
            if c1 == c2:
                row.append({"overlap_pct": 100.0, "shared_count": len(h_sets[c1])})
            else:
                s1, s2 = h_sets[c1], h_sets[c2]
                if not s1 or not s2:
                    row.append({"overlap_pct": None, "shared_count": 0})
                else:
                    shared_keys = set(s1.keys()) & set(s2.keys())
                    # Exact top-10 weighted overlap = sum of min(w_a, w_b) across shared top-10 holdings
                    min_w = sum(min(s1[k]["weight"], s2[k]["weight"]) for k in shared_keys)
                    pct = round(min_w, 1)
                    row.append({"overlap_pct": pct, "shared_count": len(shared_keys)})
                    if c1 < c2:
                        pair_details.append({"a": c1, "b": c2, "overlap_pct": pct, "shared_count": len(shared_keys)})
        matrix.append({"code": c1, "name": etf_map[c1]["name"], "cells": row})

    # Shared holdings across at least 2 selected ETFs + unique holdings per ETF
    all_keys: Dict[str, Dict[str, Any]] = {}
    for c in sel_codes:
        for k, h in h_sets[c].items():
            entry = all_keys.setdefault(k, {"key": k, "code": h.get("code", ""), "name": h["name"], "sector": h.get("sector", ""), "weights": {}})
            entry["weights"][c] = h["weight"]

    shared_holdings = [v for v in all_keys.values() if len(v["weights"]) >= 2]
    shared_holdings.sort(key=lambda x: sum(x["weights"].values()), reverse=True)

    unique_breakdown = []
    for c in sel_codes:
        s_map = h_sets[c]
        sh_w = round(sum(h["weight"] for k, h in s_map.items() if len(all_keys[k]["weights"]) >= 2), 2)
        un_list = [h for k, h in s_map.items() if len(all_keys[k]["weights"]) == 1]
        un_w = round(sum(h["weight"] for h in un_list), 2)
        other_w = round(max(0.0, 100.0 - sh_w - un_w), 2)
        unique_breakdown.append({
            "code": c,
            "name": etf_map[c]["name"],
            "shared_weight": sh_w,
            "unique_weight": un_w,
            "other_unlisted_weight": other_w,
            "unique_holdings": un_list,
        })

    # v1.4 Plain-language conclusion based on highest pairwise top-10 overlap
    max_pair = max(pair_details, key=lambda x: x["overlap_pct"] or -1) if pair_details else None
    plain_conclusion = "資料不足以計算前十大重疊度（部分標的為債券或尚未揭露前十大成分股）。"
    if max_pair and max_pair["overlap_pct"] is not None:
        ov = max_pair["overlap_pct"]
        a_n = f"{max_pair['a']} {etf_map[max_pair['a']]['name']}"
        b_n = f"{max_pair['b']} {etf_map[max_pair['b']]['name']}"
        if ov >= 70:
            plain_conclusion = f"{a_n} 與 {b_n} 前十大持股權重重疊高達 {ov:.1f}%（共同 {max_pair['shared_count']} 檔），屬高度重疊，長期持有擇一即可，並可優先比較年度總費用率與規模。"
        elif ov >= 40:
            plain_conclusion = f"{a_n} 與 {b_n} 前十大持股重疊 {ov:.1f}%（共同 {max_pair['shared_count']} 檔），屬中度重疊，同時持有會有部分核心權值股重複曝險。"
        elif ov >= 15:
            plain_conclusion = f"{a_n} 與 {b_n} 前十大持股重疊 {ov:.1f}%（共同 {max_pair['shared_count']} 檔），重疊度偏低，兩者選股邏輯具一定互補性。"
        else:
            plain_conclusion = f"{a_n} 與 {b_n} 前十大持股重疊僅 {ov:.1f}%（共同 {max_pair['shared_count']} 檔），幾乎無重疊，適合用於分散不同市場或風格。"

    # Normalized total-return performance curve (Base = 100 from common start date)
    series_map = {}
    common_start = None
    for c in sel_codes:
        bars = history_map.get(c) or []
        if bars:
            series_map[c] = bars
            s_dt = bars[0]["date"]
            if common_start is None or s_dt > common_start:
                common_start = s_dt

    perf_chart = {"common_start": common_start, "dates": [], "series": [], "basis": "含息還原走勢（共同基準 = 100，已處理分割與配息再投入）"}
    if common_start and series_map:
        # Use first series dates >= common_start, sampled ~100 points
        ref_code = sel_codes[0] if sel_codes[0] in series_map else next(iter(series_map))
        ref_bars = [b for b in series_map[ref_code] if b["date"] >= common_start]
        step = max(1, len(ref_bars) // 95)
        ref_dates = [b["date"] for b in ref_bars[::step]]
        if ref_bars and ref_dates[-1] != ref_bars[-1]["date"]:
            ref_dates.append(ref_bars[-1]["date"])
        perf_chart["dates"] = ref_dates
        for c in sel_codes:
            bars = [b for b in (series_map.get(c) or []) if b["date"] >= common_start]
            if not bars:
                continue
            bmap = {b["date"]: (b["adj_close"] or b["close"]) for b in bars}
            base = bars[0]["adj_close"] or bars[0]["close"]
            if not base or base <= 0:
                continue
            vals = []
            last_v = 100.0
            for dt in ref_dates:
                if dt in bmap:
                    last_v = round((bmap[dt] / base) * 100.0, 2)
                vals.append(last_v)
            perf_chart["series"].append({"code": c, "name": etf_map[c]["name"], "values": vals})

    rows = []
    for e in selected:
        c = e["code"]
        hd = holdings_db.get(c) or {}
        rows.append({
            "code": c,
            "name": e["name"],
            "market": e["market"],
            "tracking_index": e.get("tracking_index") or "無資料",
            "issuer": e.get("issuer") or "無資料",
            "fund_type": e.get("fund_type") or "ETF",
            "close": e.get("close"),
            "nav": e.get("nav"),
            "premium_discount_pct": e.get("premium_discount_pct"),
            "aum_billion": e.get("aum_billion"),
            "mgmt_fee": e.get("mgmt_fee"),
            "ter": e.get("ter"),
            "dividend_freq": e.get("dividend_freq") or "無資料",
            "dividend_12m": e.get("dividend_12m"),
            "dividend_yield": e.get("dividend_yield"),
            "ret_1m": e.get("ret_1m"),
            "ret_3m": e.get("ret_3m"),
            "ret_1y": e.get("ret_1y"),
            "ret_3y": e.get("ret_3y"),
            "ret_5y": e.get("ret_5y"),
            "ret_source": e.get("ret_source") or "無資料",
            "volatility_1y": e.get("volatility_1y"),
            "mdd_1y": e.get("mdd_1y"),
            "mdd_5y": e.get("mdd_5y"),
            "volume_lots": e.get("volume_lots"),
            "tsmc_weight": e.get("tsmc_weight"),
            "top10_weight_sum": e.get("top10_weight_sum"),
            "holdings": hd.get("holdings") or [],
            "sectors": hd.get("sectors") or [],
            "data_date": e.get("data_date"),
        })

    return {
        "etfs": rows,
        "overlap_note": "以下重疊率與圖表皆依「前十大持股」計算，非全持股重疊。",
        "overlap_matrix": matrix,
        "plain_conclusion": plain_conclusion,
        "shared_holdings": shared_holdings[:15],
        "unique_breakdown": unique_breakdown,
        "perf_chart": perf_chart,
    }


# ============================================================
# Portfolio X-Ray + Health Check + Country Exposure + Stress Test (v1.3 + v1.4)
# ============================================================
def analyze_portfolio_xray(
    positions: List[Dict[str, Any]],
    etf_map: Dict[str, Dict[str, Any]],
    holdings_db: Dict[str, Dict[str, Any]],
    quotes_map: Dict[str, Dict[str, Any]],
    val_map: Dict[str, Dict[str, Any]],
    cashflow_profiles: Dict[str, Dict[str, Any]],
    sector_map: Dict[str, str],
) -> Dict[str, Any]:
    """
    positions: [{code, mode: 'amount'|'lots'|'shares', value: float, avg_cost: Optional[float]}]
    """
    resolved = []
    total_mv = 0.0
    total_cost = 0.0
    has_any_cost = False

    for p in positions:
        code = str(p.get("code", "")).strip().upper()
        if not code:
            continue
        is_etf = code in etf_map
        e = etf_map.get(code)
        q = quotes_map.get(code)
        price = (e.get("close") if e else None) or (q.get("close") if q else None)
        if not price or price <= 0:
            continue
        name = (e.get("name") if e else None) or (q.get("name") if q else code)
        mode = p.get("mode", "amount")
        raw_val = float(p.get("value") or 0)
        if raw_val <= 0:
            continue
        if mode == "lots":
            shares = raw_val * 1000.0
            mv = shares * price
        elif mode == "shares":
            shares = raw_val
            mv = shares * price
        else:  # amount (TWD)
            mv = raw_val
            shares = mv / price

        avg_cost = p.get("avg_cost")
        cost_total = None
        unrealized = None
        unrealized_pct = None
        if avg_cost is not None and float(avg_cost) > 0:
            has_any_cost = True
            cost_total = shares * float(avg_cost)
            unrealized = mv - cost_total
            unrealized_pct = round((unrealized / cost_total) * 100.0, 2)
            total_cost += cost_total

        total_mv += mv
        resolved.append({
            "code": code,
            "name": name,
            "is_etf": is_etf,
            "price": price,
            "shares": round(shares, 2),
            "lots": round(shares / 1000.0, 3),
            "market_value": round(mv, 0),
            "avg_cost": float(avg_cost) if avg_cost else None,
            "cost_total": round(cost_total, 0) if cost_total is not None else None,
            "unrealized_pnl": round(unrealized, 0) if unrealized is not None else None,
            "unrealized_pct": unrealized_pct,
            "ter": e.get("ter") if e else 0.0,
            "mgmt_fee": e.get("mgmt_fee") if e else 0.0,
            "yield": (e.get("dividend_yield") if e else (val_map.get(code) or {}).get("yield")) or 0.0,
            "pe": None if is_etf else (val_map.get(code) or {}).get("pe"),
            "tags": e.get("tags") if e else None,
            "sector": "ETF" if is_etf else sector_map.get(code, "其他產業"),
        })

    if total_mv <= 0:
        return {"error": "請至少加入一檔有效的股票或 ETF 與金額／張數"}

    # Weights & Look-through X-Ray
    stock_exposure: Dict[str, Dict[str, Any]] = {}  # key -> {code, name, sector, country, total_pct, sources:[{from, pct}]}
    sector_exposure: Dict[str, float] = {}
    asset_type_exposure: Dict[str, float] = {"台股個股": 0.0, "台股股票ETF": 0.0, "海外股票ETF": 0.0, "債券ETF": 0.0, "其他/期貨/槓反": 0.0}
    country_exposure: Dict[str, float] = {"台灣": 0.0, "海外": 0.0, "其他／未揭露": 0.0}
    monthly_cashflow = [0.0] * 12
    weighted_ter = 0.0
    ter_covered_w = 0.0
    weighted_yield = 0.0
    est_annual_div = 0.0

    for item in resolved:
        w = item["market_value"] / total_mv * 100.0
        item["weight_pct"] = round(w, 2)
        c = item["code"]

        if item["ter"] is not None:
            weighted_ter += (item["ter"] * w / 100.0)
            ter_covered_w += w
        elif item["mgmt_fee"]:
            weighted_ter += (item["mgmt_fee"] * w / 100.0)
            ter_covered_w += w

        yld = item["yield"] or 0.0
        weighted_yield += yld * w / 100.0

        # Monthly cashflow estimate
        cf = cashflow_profiles.get(c)
        if cf:
            for m_i in range(12):
                amt = cf["months"][m_i] * item["shares"]
                monthly_cashflow[m_i] += amt
                est_annual_div += amt
        else:
            # Annual stock yield fallback -> distribute in July/Aug (typical TW stock div season)
            ann_d = item["market_value"] * (yld / 100.0)
            est_annual_div += ann_d
            if ann_d > 0:
                monthly_cashflow[6] += ann_d

        if not item["is_etf"]:
            asset_type_exposure["台股個股"] += w
            country_exposure["台灣"] += w
            sec = item["sector"]
            sector_exposure[sec] = sector_exposure.get(sec, 0.0) + w
            entry = stock_exposure.setdefault(c, {"code": c, "name": item["name"], "sector": sec, "country": "台灣", "total_pct": 0.0, "sources": []})
            entry["total_pct"] += w
            entry["sources"].append({"from": f"直接持有 {c}", "pct": round(w, 2)})
        else:
            e = etf_map[c]
            mt = (e.get("tags") or {}).get("market_type") or []
            if "債券型" in mt:
                asset_type_exposure["債券ETF"] += w
            elif "槓桿反向" in mt or "期貨型" in mt:
                asset_type_exposure["其他/期貨/槓反"] += w
            elif "海外成分" in mt:
                asset_type_exposure["海外股票ETF"] += w
            else:
                asset_type_exposure["台股股票ETF"] += w

            h_list = (holdings_db.get(c) or {}).get("holdings") or []
            covered_etf_w = 0.0
            for h in h_list:
                hw = h["weight"]
                contrib = w * (hw / 100.0)
                covered_etf_w += hw
                hk = h.get("code") or h["name"]
                h_sec = h.get("sector") or "其他產業"
                h_ctry = "台灣" if h.get("country") == "台灣" else "海外"
                sector_exposure[h_sec] = sector_exposure.get(h_sec, 0.0) + contrib
                country_exposure[h_ctry] += contrib
                entry = stock_exposure.setdefault(hk, {"code": h.get("code", ""), "name": h["name"], "sector": h_sec, "country": h_ctry, "total_pct": 0.0, "sources": []})
                entry["total_pct"] += contrib
                entry["sources"].append({"from": f"透過 {c} {e['name']}", "pct": round(contrib, 2)})

            rem_w = max(0.0, 100.0 - covered_etf_w)
            if rem_w > 0:
                rem_contrib = w * (rem_w / 100.0)
                sector_exposure["其他／未揭露（ETF 非前十大）"] = sector_exposure.get("其他／未揭露（ETF 非前十大）", 0.0) + rem_contrib
                # For country exposure: if clearly domestic/overseas ETF with holdings, put remainder into 其他／未揭露 per v1.4 honesty rule
                country_exposure["其他／未揭露"] += rem_contrib

    exposure_list = []
    duplicates = []
    for k, v in stock_exposure.items():
        v["total_pct"] = round(v["total_pct"], 2)
        exposure_list.append(v)
        if len(v["sources"]) >= 2:
            duplicates.append(v)
    exposure_list.sort(key=lambda x: x["total_pct"], reverse=True)
    duplicates.sort(key=lambda x: x["total_pct"], reverse=True)

    sectors_out = [{"sector": k, "pct": round(v, 2)} for k, v in sorted(sector_exposure.items(), key=lambda x: -x[1]) if v >= 0.05]
    assets_out = [{"type": k, "pct": round(v, 2)} for k, v in asset_type_exposure.items() if v >= 0.05]
    country_out = [{"country": k, "pct": round(v, 2)} for k, v in country_exposure.items() if v >= 0.05]

    # ============================================================
    # v1.4 Portfolio Health Check (分散度 / 估值 / 風險 / 現金流)
    # ============================================================
    issues = []
    directions = []
    top1_stock_pct = exposure_list[0]["total_pct"] if exposure_list else 0.0
    top1_stock_name = f"{exposure_list[0]['code']} {exposure_list[0]['name']}" if exposure_list else ""
    known_sectors = [s for s in sectors_out if "未揭露" not in s["sector"]]
    top1_sec_pct = known_sectors[0]["pct"] if known_sectors else 0.0
    top1_sec_name = known_sectors[0]["sector"] if known_sectors else ""
    overseas_pct = round(country_exposure["海外"], 2)
    bond_pct = round(asset_type_exposure["債券ETF"], 2)
    lev_pct = round(asset_type_exposure["其他/期貨/槓反"], 2)

    # 1. Diversification score (0-100)
    div_score = 92.0
    if top1_stock_pct >= 25:
        div_score -= min(38, (top1_stock_pct - 15) * 1.1)
        issues.append(f"單一個股曝險偏高：{top1_stock_name} 合計占組合 {top1_stock_pct:.1f}%（建議留意單一權值波動）")
        directions.append("了解單一龍頭股對整體淨值的牽動幅度，可研究低重疊度的不同指數或跨市場標的作為觀察方向。")
    elif top1_stock_pct >= 15:
        div_score -= 10
        issues.append(f"單一個股曝險達 {top1_stock_pct:.1f}%（{top1_stock_name}），具一定集中度")
    if top1_sec_pct >= 35:
        div_score -= 18
        issues.append(f"單一產業集中度高：{top1_sec_name} 占已知曝險 {top1_sec_pct:.1f}%")
        directions.append("若組合高度集中在半導體或電子族群，可檢視科技循環反轉時的整體波動承受度。")
    if overseas_pct < 5:
        div_score -= 14
        issues.append(f"海外市場曝險偏低（已知海外占比 {overseas_pct:.1f}%），高度集中單一台灣市場")
        directions.append("可認識全球股票型或美國市場／跨國債券型 ETF，了解區域分散對降低單一市場風險的效果。")
    if len(resolved) == 1:
        div_score -= 15
        issues.append("目前僅持有 1 檔標的，缺乏跨資產配置緩衝")
    div_score = round(max(15.0, min(98.0, div_score)), 1)

    # 2. Valuation & Cost Efficiency score (0-100)
    val_score = 80.0
    if weighted_ter > 0.65:
        val_score -= 18
        issues.append(f"加權內扣費用偏高（約 {weighted_ter:.2f}%），長期複利磨耗較明顯")
        directions.append("長期持有可比較追蹤相同指數但年度總費用率較低的 ETF。")
    elif weighted_ter <= 0.35:
        val_score += 8
    high_pe_w = sum(x["weight_pct"] for x in resolved if x.get("pe") and x["pe"] > 30)
    if high_pe_w >= 30:
        val_score -= 14
        issues.append(f"組合中有 {high_pe_w:.1f}% 屬高本益比（>30倍）個股，對利率與獲利預期較敏感")
    val_score = round(max(20.0, min(98.0, val_score)), 1)

    # 3. Risk & Drawdown Resilience score (0-100)
    risk_score = 72.0
    if bond_pct >= 20:
        risk_score += 14
    elif bond_pct == 0:
        risk_score -= 10
        issues.append("組合無債券或防禦型資產緩衝（債券占比 0%），遇股災時波動較大")
        directions.append("依自身風險承受度，了解公債／投資級債或現金部位在市場回檔時的避震作用。")
    if lev_pct > 0:
        risk_score -= min(30, lev_pct * 0.8)
        issues.append(f"含槓桿／反向或期貨 ETF（占 {lev_pct:.1f}%），不適合盲目長期抱牢")
    if duplicates:
        risk_score -= min(10, len(duplicates) * 3)
        issues.append(f"存在 {len(duplicates)} 檔重複持股（如 {duplicates[0]['name']} 透過多檔標的重複持有）")
    risk_score = round(max(15.0, min(96.0, risk_score)), 1)

    # 4. Cashflow Balance score (0-100)
    cf_score = 65.0
    active_months = sum(1 for m in monthly_cashflow if m > 0)
    if weighted_yield >= 3.5:
        cf_score += 12
    if active_months >= 9:
        cf_score += 15
    elif active_months >= 4:
        cf_score += 6
    elif active_months <= 2 and est_annual_div > 0:
        cf_score -= 12
        issues.append(f"配息月份較集中（僅 {active_months} 個月有現金流），非配息月份無股息入帳")
        directions.append("若有穩定月現金流需求，可觀察不同除息月份（如 1/4/7/10、2/5/8/11、3/6/9/12）之配息行事曆。")
    cf_score = round(max(20.0, min(98.0, cf_score)), 1)

    health_total = round(div_score * 0.35 + val_score * 0.20 + risk_score * 0.25 + cf_score * 0.20, 1)

    # ============================================================
    # v1.4 3-Scenario Historical Stress Test (2020 / 2022 / 2008)
    # Transparent scenario asset-class drawdown assumptions
    # ============================================================
    # Scenario drawdowns by asset bucket (%)
    scenarios_def = [
        {
            "id": "covid_2020",
            "name": "2020 新冠疫情急殺情境",
            "period": "2020/01 – 2020/03（約 2 個月急跌）",
            "assumptions": "台股大盤 -28%、高股息 -24%、海外科技/美股 -30%、美債/公債 +6%、槓桿型 -52%",
            "rates": {"台股個股": -30.0, "台股股票ETF": -26.5, "海外股票ETF": -30.0, "債券ETF": 4.0, "其他/期貨/槓反": -50.0},
        },
        {
            "id": "rate_hike_2022",
            "name": "2022 暴力升息股債雙殺情境",
            "period": "2022/01 – 2022/10（約 10 個月空頭）",
            "assumptions": "台股大盤 -32%、高股息 -20%、海外科技/美股 -33%、長天期美債 -26%、槓桿型 -55%",
            "rates": {"台股個股": -34.0, "台股股票ETF": -28.0, "海外股票ETF": -32.0, "債券ETF": -22.0, "其他/期貨/槓反": -55.0},
        },
        {
            "id": "gfc_2008",
            "name": "2008 全球金融海嘯極端情境",
            "period": "2008/05 – 2008/11（系統性崩盤）",
            "assumptions": "台股大盤 -56%、高股息 -48%、海外股票 -52%、美國公債 +12%、槓桿型 -82%",
            "rates": {"台股個股": -58.0, "台股股票ETF": -52.0, "海外股票ETF": -52.0, "債券ETF": 8.0, "其他/期貨/槓反": -80.0},
        },
    ]

    # Fine-tune high-dividend ETFs slightly lower drawdown vs pure growth ETFs transparently
    stress_results = []
    for sc in scenarios_def:
        weighted_dd = 0.0
        for item in resolved:
            w = item["weight_pct"] / 100.0
            c = item["code"]
            if not item["is_etf"]:
                dd = sc["rates"]["台股個股"]
            else:
                e = etf_map[c]
                mt = (e.get("tags") or {}).get("market_type") or []
                th = (e.get("tags") or {}).get("themes") or []
                if "債券型" in mt:
                    dd = sc["rates"]["債券ETF"]
                elif "槓桿反向" in mt or "期貨型" in mt:
                    dd = sc["rates"]["其他/期貨/槓反"]
                elif "海外成分" in mt:
                    dd = sc["rates"]["海外股票ETF"]
                elif "高股息" in th:
                    dd = sc["rates"]["台股股票ETF"] * 0.85  # High-dividend historical buffer
                else:
                    dd = sc["rates"]["台股股票ETF"]
            weighted_dd += w * dd
        weighted_dd = round(weighted_dd, 1)
        loss_amt = round(total_mv * (weighted_dd / 100.0), 0)
        rem_amt = round(total_mv + loss_amt, 0)
        stress_results.append({
            "id": sc["id"],
            "name": sc["name"],
            "period": sc["period"],
            "assumptions": sc["assumptions"],
            "est_drawdown_pct": weighted_dd,
            "est_loss_twd": loss_amt,
            "est_remaining_twd": rem_amt,
        })

    return {
        "summary": {
            "total_market_value": round(total_mv, 0),
            "total_cost": round(total_cost, 0) if has_any_cost else None,
            "unrealized_pnl": round(total_mv - total_cost, 0) if has_any_cost else None,
            "unrealized_pct": round((total_mv / total_cost - 1.0) * 100.0, 2) if (has_any_cost and total_cost > 0) else None,
            "weighted_ter_pct": round(weighted_ter, 3),
            "weighted_yield_pct": round(weighted_yield, 2),
            "est_annual_dividend": round(est_annual_div, 0),
            "holding_count": len(resolved),
        },
        "holdings": resolved,
        "lookthrough_note": "ETF 穿透分析依各檔「前十大成分股」權重拆算，非前十大成分歸入「其他／未揭露」，與直接持有個股合併計算真實曝險。",
        "stock_exposure": exposure_list[:25],
        "duplicates": duplicates,
        "sectors": sectors_out,
        "asset_types": assets_out,
        "country_exposure": country_out,
        "monthly_cashflow": [round(x, 0) for x in monthly_cashflow],
        "health_check": {
            "total_score": health_total,
            "sub_scores": [
                {"name": "分散度", "weight": "35%", "score": div_score},
                {"name": "估值與費用", "weight": "20%", "score": val_score},
                {"name": "風險抗震", "weight": "25%", "score": risk_score},
                {"name": "現金流均衡", "weight": "20%", "score": cf_score},
            ],
            "issues": issues or ["目前組合結構未發現明顯單一集中警訊，仍建議定期檢視。"],
            "directions": directions or ["維持定期檢視持股權重與費用率，並依人生階段調整股債比例。"],
            "formula": "健檢總分 = 分散度 × 35% + 估值與費用 × 20% + 風險抗震 × 25% + 現金流均衡 × 20%",
            "disclaimer": "健檢評分為公開規則結構檢視，不構成買賣建議。",
        },
        "stress_test": {
            "scenarios": stress_results,
            "disclaimer": "壓力測試為歷史極端情境之資產類別跌幅假設推估，過去跌幅不代表未來實際最大虧損，僅供風險承受度評估。",
        },
    }


# ============================================================
# DCA (定期定額) Simulator (v1.3 — Split + Dividend Adjusted)
# ============================================================
def run_dca_simulation(
    code: str,
    name: str,
    bars: List[Dict[str, Any]],
    monthly_amount: float,
    years: float,
    deduct_day: int = 10,
    reinvest_div: bool = True,
    fee_rate_pct: float = 0.1425,
    start_date_custom: Optional[str] = None,
    dividends: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    if not bars or len(bars) < 25:
        return {"code": code, "name": name, "error": "歷史含息資料不足，無法試算"}

    end_dt = datetime.strptime(bars[-1]["date"], "%Y-%m-%d")
    if start_date_custom:
        req_start = start_date_custom
    else:
        req_start_dt = end_dt.replace(year=max(2000, end_dt.year - int(years)))
        req_start = req_start_dt.strftime("%Y-%m-%d")

    avail_start = bars[0]["date"]
    shortened = avail_start > req_start
    actual_start = max(req_start, avail_start)
    sub_bars = [b for b in bars if b["date"] >= actual_start]
    if len(sub_bars) < 15:
        return {"code": code, "name": name, "error": "所選期間資料筆數不足"}

    # Group bars by YYYY-MM and pick first trading day >= deduct_day
    by_ym: Dict[str, List[Dict[str, Any]]] = {}
    for b in sub_bars:
        by_ym.setdefault(b["date"][:7], []).append(b)

    fee = max(0.0, fee_rate_pct) / 100.0
    total_invested = 0.0
    total_shares = 0.0
    cash_divs_accum = 0.0

    # Dividends map by YYYY-MM when reinvest_div=False
    div_by_ym: Dict[str, float] = {}
    for d in (dividends or []):
        if d["date"] >= actual_start:
            ym = d["date"][:7]
            div_by_ym[ym] = div_by_ym.get(ym, 0.0) + d["amount"]

    curve = []
    yearly: Dict[str, Dict[str, Any]] = {}
    peak_val = 0.0
    mdd = 0.0

    for ym in sorted(by_ym.keys()):
        m_bars = by_ym[ym]
        pick = next((b for b in m_bars if int(b["date"][8:10]) >= deduct_day), m_bars[-1])
        px = pick["adj_close"] if reinvest_div else pick["close"]
        if not px or px <= 0:
            continue
        net_in = monthly_amount * (1.0 - fee)
        total_invested += monthly_amount
        total_shares += net_in / px

        if not reinvest_div and ym in div_by_ym:
            cash_divs_accum += total_shares * div_by_ym[ym]

        end_bar = m_bars[-1]
        end_px = end_bar["adj_close"] if reinvest_div else end_bar["close"]
        mv = total_shares * end_px + (0.0 if reinvest_div else cash_divs_accum)
        if mv > peak_val:
            peak_val = mv
        if peak_val > 0:
            dd = (mv / peak_val - 1.0) * 100.0
            if dd < mdd:
                mdd = dd

        curve.append({
            "date": end_bar["date"],
            "invested": round(total_invested, 0),
            "value": round(mv, 0),
        })
        yr = ym[:4]
        yearly[yr] = {
            "year": yr,
            "invested": round(total_invested, 0),
            "end_value": round(mv, 0),
            "return_pct": round((mv / total_invested - 1.0) * 100.0, 2) if total_invested > 0 else 0.0,
        }

    if not curve:
        return {"code": code, "name": name, "error": "無法計算模擬結果"}

    final_val = curve[-1]["value"]
    tot_ret_pct = round((final_val / total_invested - 1.0) * 100.0, 2)
    actual_years = max(0.25, (datetime.strptime(sub_bars[-1]["date"], "%Y-%m-%d") - datetime.strptime(sub_bars[0]["date"], "%Y-%m-%d")).days / 365.25)
    # Approximate annualized return (time-weighted CAGR on average capital duration = T/2, plus simple CAGR)
    simple_cagr = round(((final_val / total_invested) ** (1.0 / actual_years) - 1.0) * 100.0, 2)
    # True money-weighted IRR approximation (Newton-Raphson on monthly cashflows)
    n_m = len(curve)
    r_m = 0.005
    for _ in range(30):
        fv = sum(monthly_amount * ((1.0 + r_m) ** (n_m - k)) for k in range(n_m))
        dfv = sum(monthly_amount * (n_m - k) * ((1.0 + r_m) ** (n_m - k - 1)) for k in range(n_m))
        if abs(dfv) < 1e-9:
            break
        diff = fv - final_val
        if abs(diff) < 1.0:
            break
        r_m = max(-0.09, min(0.20, r_m - diff / dfv))
    irr_ann = round(((1.0 + r_m) ** 12 - 1.0) * 100.0, 2)

    # Worst calendar year return of underlying asset
    yr_prices: Dict[str, List[float]] = {}
    for b in sub_bars:
        yr_prices.setdefault(b["date"][:4], []).append(b["adj_close"] or b["close"])
    worst_yr = None
    worst_yr_ret = 999.0
    for yr, arr in yr_prices.items():
        if len(arr) >= 20 and arr[0] > 0:
            r = round((arr[-1] / arr[0] - 1.0) * 100.0, 2)
            if r < worst_yr_ret:
                worst_yr_ret = r
                worst_yr = yr

    # Lump-sum comparison (invest total_invested all on day 1)
    p0 = sub_bars[0]["adj_close"] if reinvest_div else sub_bars[0]["close"]
    p1 = sub_bars[-1]["adj_close"] if reinvest_div else sub_bars[-1]["close"]
    lump_val = round((total_invested * (1.0 - fee) / p0) * p1, 0) if p0 > 0 else total_invested
    lump_ret = round((lump_val / total_invested - 1.0) * 100.0, 2)

    return {
        "code": code,
        "name": name,
        "actual_start": sub_bars[0]["date"],
        "actual_end": sub_bars[-1]["date"],
        "shortened": shortened,
        "shortened_note": f"本標的可用歷史資料自 {sub_bars[0]['date']} 起，已自動縮短模擬期間並以實際起算日為準。" if shortened else None,
        "months_count": n_m,
        "total_invested": round(total_invested, 0),
        "final_value": round(final_val, 0),
        "profit": round(final_val - total_invested, 0),
        "total_return_pct": tot_ret_pct,
        "irr_annualized_pct": irr_ann,
        "simple_cagr_pct": simple_cagr,
        "annualized_formula": "年化報酬採每月現金流內部報酬率（IRR）年化計算（另附簡單年化參考）",
        "max_drawdown_pct": round(mdd, 2),
        "worst_year": f"{worst_yr} 年（{worst_yr_ret:+.1f}%）" if worst_yr else "資料不足",
        "lump_sum": {
            "invested": round(total_invested, 0),
            "final_value": lump_val,
            "return_pct": lump_ret,
        },
        "yearly_table": list(yearly.values()),
        "curve": curve,
        "price_basis": "含息還原收盤價（配息再投入）" if reinvest_div else "分割還原收盤價＋現金配息累計（未再投入）",
        "disclaimer": "過去績效不代表未來獲利；未計入股利所得稅、二代健保補充保費與證交稅。資料來源：Yahoo Finance 含息還原歷史。",
    }


# ============================================================
# v1.4 AI Investment Advisor (Educational Calculator)
# ============================================================
def run_advisor_simulation(
    age: int,
    monthly_invest: float,
    risk_level: str,  # 保守 / 穩健 / 成長 / 積極
    target_monthly_cashflow: float,
    retire_age: int = 65,
    current_assets: float = 0.0,
) -> Dict[str, Any]:
    age = max(18, min(80, int(age)))
    retire_age = max(age + 1, min(85, int(retire_age)))
    years_to_retire = retire_age - age

    # Base allocation by risk level (core / satellite / bond / cash) — strictly sums to 100%
    base_alloc = {
        "保守": {"core": 25, "satellite": 5, "bond": 45, "cash": 25, "exp_ret": 4.2, "yield_est": 4.0},
        "穩健": {"core": 45, "satellite": 15, "bond": 25, "cash": 15, "exp_ret": 6.0, "yield_est": 4.5},
        "成長": {"core": 55, "satellite": 25, "bond": 15, "cash": 5, "exp_ret": 7.5, "yield_est": 4.2},
        "積極": {"core": 50, "satellite": 38, "bond": 7, "cash": 5, "exp_ret": 8.5, "yield_est": 3.8},
    }.get(risk_level, {"core": 45, "satellite": 15, "bond": 25, "cash": 15, "exp_ret": 6.0, "yield_est": 4.5})

    # Gentle age adjustment (closer to retirement -> shift a bit from satellite to bond/cash, preserving 100% sum)
    core = base_alloc["core"]
    sat = base_alloc["satellite"]
    bond = base_alloc["bond"]
    cash = base_alloc["cash"]
    if age >= 55:
        shift = min(sat, 10)
        sat -= shift
        bond += shift // 2
        cash += shift - (shift // 2)
    elif age <= 30 and risk_level in ("穩健", "成長"):
        shift = min(cash, 5)
        cash -= shift
        core += shift

    assert core + sat + bond + cash == 100

    # Project portfolio value at retire_age under 3 return assumptions (Conservative / Base / Optimistic)
    def project_fv(r_ann: float) -> float:
        r_m = r_ann / 100.0 / 12.0
        n_m = years_to_retire * 12
        fv_cur = current_assets * ((1.0 + r_m) ** n_m)
        fv_dca = monthly_invest * (((1.0 + r_m) ** n_m - 1.0) / r_m) if r_m > 0 else monthly_invest * n_m
        return round(fv_cur + fv_dca, 0)

    r_base = base_alloc["exp_ret"]
    fv_cons = project_fv(max(2.0, r_base - 2.0))
    fv_base = project_fv(r_base)
    fv_opt = project_fv(r_base + 1.8)

    # Retirement cashflow gap using sustainable 4.5% withdrawal / dividend rate
    sust_rate = 0.045
    est_monthly_cf_base = round(fv_base * sust_rate / 12.0, 0)
    required_nest_egg = round(target_monthly_cashflow * 12.0 / sust_rate, 0)
    monthly_gap = round(target_monthly_cashflow - est_monthly_cf_base, 0)

    # How much additional monthly investment would close the gap at base return?
    r_m = r_base / 100.0 / 12.0
    n_m = years_to_retire * 12
    extra_monthly_needed = 0.0
    if monthly_gap > 0 and n_m > 0:
        egg_gap = max(0.0, required_nest_egg - fv_base)
        factor = (((1.0 + r_m) ** n_m - 1.0) / r_m) if r_m > 0 else n_m
        extra_monthly_needed = round(egg_gap / factor, 0)

    # Year-by-year trajectory
    traj = []
    tot_in = current_assets
    val_b = current_assets
    for y in range(1, years_to_retire + 1):
        for _ in range(12):
            val_b = val_b * (1.0 + r_m) + monthly_invest
            tot_in += monthly_invest
        traj.append({"age": age + y, "invested": round(tot_in, 0), "projected": round(val_b, 0)})

    return {
        "disclaimer": "教育試算工具・非投資建議・不保證獲利。以下配置方向與報酬率皆為理財教育假設模型，實際市場報酬具有不確定性。",
        "inputs": {
            "age": age,
            "retire_age": retire_age,
            "years_to_retire": years_to_retire,
            "monthly_invest": monthly_invest,
            "risk_level": risk_level,
            "target_monthly_cashflow": target_monthly_cashflow,
            "current_assets": current_assets,
        },
        "allocation": [
            {"bucket": "核心部位（大盤／市值型）", "pct": core, "desc": "追求貼近市場長期成長，如台灣 50、全球或美國大盤市值型概念", "color": "#1e40af"},
            {"bucket": "衛星部位（產業／高股息／因子）", "pct": sat, "desc": "依個人興趣配置特定產業主題、高股息或主動策略，控制比重避免過度集中", "color": "#0284c7"},
            {"bucket": "債券部位（公債／投資級債）", "pct": bond, "desc": "平衡股市波動與提供穩定債息緩衝", "color": "#0d9488"},
            {"bucket": "現金與緊急預備金", "pct": cash, "desc": "保留生活週轉與市場大跌時的心理與資金彈性", "color": "#64748b"},
        ],
        "allocation_sum": core + sat + bond + cash,
        "projections": {
            "base_return_pct": r_base,
            "conservative_fv": fv_cons,
            "base_fv": fv_base,
            "optimistic_fv": fv_opt,
            "total_principal": round(current_assets + monthly_invest * 12 * years_to_retire, 0),
        },
        "retirement_gap": {
            "sustainable_rate_pct": 4.5,
            "required_nest_egg": required_nest_egg,
            "est_monthly_cashflow": est_monthly_cf_base,
            "target_monthly_cashflow": target_monthly_cashflow,
            "monthly_gap": monthly_gap,
            "status": "已達成目標" if monthly_gap <= 0 else f"每月尚有 {monthly_gap:,.0f} 元缺口",
            "extra_monthly_needed": extra_monthly_needed,
            "suggestions": [
                f"若以年化 {r_base:.1f}% 假設複利累積 {years_to_retire} 年、退休後採 4.5% 永續提領／配息率試算：",
                f"達成每月 {target_monthly_cashflow:,.0f} 元現金流約需累積 {required_nest_egg:,.0f} 元資產。",
                (f"目前試算每月約可產出 {est_monthly_cf_base:,.0f} 元，尚缺 {monthly_gap:,.0f} 元／月；在教育模型下，可思考提高每月投入約 {extra_monthly_needed:,.0f} 元、延長累積年限或調整退休現金流目標。" if monthly_gap > 0 else f"目前試算退休後每月約可產出 {est_monthly_cf_base:,.0f} 元，已達您設定的 {target_monthly_cashflow:,.0f} 元目標！仍建議預留通膨緩衝。"),
            ],
        },
        "trajectory": traj,
    }
