"""
股海萬事通 v1.5 — 每日盤後資料更新引擎 (data_updater.py)
真實抓取證交所 TWSE、櫃買中心 TPEx、集保結算所 TDCC、MoneyDJ、Yahoo Finance 盤後資料。
嚴格遵守誠實規則：拿不到的欄位回傳 None，絕不編造數據；管理費與年度總費用率分開儲存。
"""

import gc
import gzip
import json
import math
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

TST = timezone(timedelta(hours=8))

SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
}

# Core popular ETFs + stocks to always enrich deeply during daily update
CORE_ETFS = [
    "0050", "006208", "0056", "00878", "00919", "00929", "00713", "00940",
    "00679B", "00687B", "00937B", "00720B", "00751B", "00772B", "00795B",
    "00881", "00891", "00892", "00900", "00904", "00915", "00918", "00922",
    "00923", "00927", "00934", "00936", "00939", "00941", "00944", "00946",
    "00757", "00662", "00646", "00830", "00733", "0051", "0052", "0053",
    "0055", "00631L", "00632R", "00675L", "00635U", "00642U", "00692",
    "00701", "00712", "00731", "00850", "00876", "00882", "00893", "00895",
    "00896", "00901", "00905", "00907", "00912", "00921", "00930", "00932",
    "00935", "00938", "00943", "00947", "00949", "00950B", "00953B", "00955",
    "00960", "00961", "00962", "00965", "009800", "009801", "009802", "00980A",
    "00981A", "00982A", "00400A", "00401A", "00411A",
]

CORE_STOCKS = [
    "2330", "2317", "2454", "2308", "2881", "2882", "2382", "2891", "2412",
    "3711", "2303", "2886", "2884", "2885", "3231", "2357", "2345", "3008",
    "2603", "2609", "2615", "2002", "1301", "1303", "1216", "2207", "2301",
    "2327", "2379", "2395", "3034", "3037", "3017", "6669", "2376", "2356",
    "5880", "2892", "2880", "2890", "2883", "2887", "5871", "2912", "4904",
    "3045", "6505", "1101", "9910", "8069", "6488", "3529", "5274", "3293",
]


def http_get(url: str, timeout: int = 15, retries: int = 2) -> Optional[str]:
    for attempt in range(max(1, retries)):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
                raw = resp.read()
                enc = (resp.headers.get("Content-Encoding") or "").lower()
                if "gzip" in enc:
                    raw = gzip.decompress(raw)
                return raw.decode("utf-8", errors="ignore")
        except urllib.error.HTTPError as exc:
            # Don't retry permanent client errors (e.g. 402/404)
            if 400 <= exc.code < 500 and exc.code != 429:
                return None
            if attempt + 1 < retries:
                time.sleep(0.6 * (attempt + 1))
        except Exception:
            if attempt + 1 < retries:
                time.sleep(0.6 * (attempt + 1))
    return None


def http_get_json(url: str, timeout: int = 15, retries: int = 2) -> Optional[Any]:
    raw = http_get(url, timeout=timeout, retries=retries)
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def parse_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return None
        return float(val)
    s = str(val).strip().replace(",", "").replace("%", "").replace("+", "")
    if not s or s in ("--", "-", "N/A", "無", "除息", "除權", "X"):
        return None
    try:
        return float(s)
    except ValueError:
        m = re.search(r"-?\d+(?:\.\d+)?", s)
        return float(m.group(0)) if m else None


def roc_to_iso(roc_str: str) -> Optional[str]:
    if not roc_str:
        return None
    s = str(roc_str).strip()
    # Formats: 1151214, 115/12/14, 115年12月14日, 20261214, 2026/12/14
    m = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$", s)
    if m:
        return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.match(r"^(\d{4})(\d{2})(\d{2})$", s)
    if m and int(m.group(1)) > 1911:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    m = re.match(r"^(\d{2,3})年(\d{1,2})月(\d{1,2})日?$", s)
    if m:
        return f"{int(m.group(1)) + 1911:04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.match(r"^(\d{2,3})/(\d{1,2})/(\d{1,2})$", s)
    if m:
        return f"{int(m.group(1)) + 1911:04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.match(r"^(\d{3})(\d{2})(\d{2})$", s)
    if m:
        return f"{int(m.group(1)) + 1911:04d}-{m.group(2)}-{m.group(3)}"
    return None


def save_json(filename: str, data: Any, compact: bool = False) -> None:
    tmp = DATA_DIR / f"{filename}.tmp"
    dst = DATA_DIR / filename
    with open(tmp, "w", encoding="utf-8") as f:
        if compact:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, dst)


def load_json(filename: str, default: Any = None) -> Any:
    p = DATA_DIR / filename
    if not p.exists():
        return default
    try:
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


# ============================================================
# Multi-tag ETF Classifier (依名稱與追蹤指數多標籤判定，不硬分)
# ============================================================
ISSUER_PATTERNS = [
    ("元大投信", ["元大"]),
    ("國泰投信", ["國泰"]),
    ("富邦投信", ["富邦"]),
    ("群益投信", ["群益"]),
    ("復華投信", ["復華"]),
    ("中信投信", ["中信", "中國信託"]),
    ("凱基投信", ["凱基"]),
    ("統一投信", ["統一"]),
    ("永豐投信", ["永豐"]),
    ("台新投信", ["台新"]),
    ("兆豐投信", ["兆豐"]),
    ("新光投信", ["新光"]),
    ("野村投信", ["野村"]),
    ("第一金投信", ["第一金"]),
    ("大華銀投信", ["大華"]),
    ("期街口投信", ["街口", "期街口"]),
    ("聯博投信", ["聯博"]),
    ("摩根投信", ["摩根"]),
    ("安聯投信", ["安聯"]),
    ("保德信投信", ["保德信", "PGIM"]),
    ("柏瑞投信", ["柏瑞"]),
    ("貝萊德投信", ["貝萊德"]),
    ("富蘭克林華美", ["FT", "富蘭克林"]),
]


def detect_issuer(name: str, full_name: str = "") -> str:
    txt = f"{name} {full_name}"
    for issuer, kws in ISSUER_PATTERNS:
        if any(k in txt for k in kws):
            return issuer
    return "其他投信"


def classify_etf_tags(etf: Dict[str, Any]) -> Dict[str, List[str]]:
    code = etf.get("code", "")
    name = etf.get("name", "")
    full_name = etf.get("full_name", "")
    idx = etf.get("tracking_index", "") or ""
    fund_type = etf.get("fund_type", "") or ""
    market = etf.get("market", "上市")
    txt = f"{name} {full_name} {idx} {fund_type}".upper()

    # 1. Market & Type tags
    mt_tags = [market]  # 上市 or 上櫃
    is_active = code.endswith("A") or "主動" in txt
    is_bond = code.endswith("B") or "債" in txt or "BOND" in txt or "TREASURY" in txt or "公債" in txt or "公司債" in txt
    is_lev_inv = code.endswith("L") or code.endswith("R") or "正2" in txt or "反1" in txt or "槓桿" in txt or "反向" in txt or "2X" in txt
    is_futures = code.endswith("U") or "期貨" in txt or "期" in name[:2]
    is_balanced = "平衡" in txt or "股債" in txt or "多重資產" in txt
    is_overseas = bool(etf.get("has_foreign")) or any(
        k in txt for k in [
            "美國", "美債", "標普", "S&P", "納斯達克", "那斯達克", "NASDAQ", "道瓊", "費城", "費半",
            "日本", "日經", "東證", "中國", "陸股", "滬深", "香港", "恒生", "恆生", "印度", "越南",
            "歐洲", "全球", "國際", "海外", "新興", "美元", "日圓", "黃金", "原油", "黃豆", "銅",
            "FANG", "NYSE", "MSCI世界", "跨國", "國外成分"
        ]
    )
    if is_active:
        mt_tags.append("主動式")
    if is_bond:
        mt_tags.append("債券型")
    if is_lev_inv:
        mt_tags.append("槓桿反向")
    if is_futures:
        mt_tags.append("期貨型")
    if is_balanced:
        mt_tags.append("平衡型")
    if not is_bond and not is_futures and not is_balanced:
        mt_tags.append("股票型")
    if is_overseas:
        mt_tags.append("海外成分")

    # 2. Investment Theme / Direction tags (multi-label!)
    themes = []
    theme_rules = [
        ("AI", ["AI", "人工智慧", "智能", "機器人", "雲端", "資安", "軟體", "FANG"]),
        ("半導體", ["半導體", "晶片", "費半", "費城", "關鍵半導體", "IC", "晶圓"]),
        ("科技", ["科技", "電子", "5G", "通訊", "網路", "資訊", "那斯達克", "NASDAQ", "資通", "尖牙", "數位"]),
        ("電力基建", ["電力", "基建", "基礎建設", "電網", "能源轉型", "公用事業", "重電", "航運"]),
        ("金融", ["金融", "銀行", "保險", "券商"]),
        ("高股息", ["高股息", "高息", "優息", "息收", "存股", "股利", "高填息", "雙月配", "月月配", "配息", "股息"]),
        ("ESG", ["ESG", "永續", "低碳", "減碳", "公司治理", "碳"]),
        ("電動車", ["電動車", "車聯網", "電池", "智能車", "未來車", "自駕", "儲能"]),
        ("醫療生技", ["醫療", "生技", "基因", "健護", "製藥", "健康"]),
        ("綠能", ["綠能", "潔淨能源", "太陽能", "風電", "ESG", "低碳", "能源"]),
        ("航太衛星", ["航太", "衛星", "太空", "防衛", "國防", "軍工"]),
        ("REITs", ["REIT", "不動產", "地產"]),
        ("黃金原物料", ["黃金", "白銀", "原油", "石油", "銅", "黃豆", "原物料", "大宗商品", "貴金屬"]),
        ("特別股", ["特別股", "優先股"]),
    ]
    for label, kws in theme_rules:
        if any(k in txt for k in kws):
            themes.append(label)

    # Regional / Market tags
    if any(k in txt for k in ["台灣", "臺灣", "台股", "台50", "中小", "富櫃", "加權"]) or (not is_overseas and not is_bond and not is_futures):
        themes.append("台灣市場")
    if any(k in txt for k in ["美國", "標普", "S&P", "納斯達克", "那斯達克", "NASDAQ", "道瓊", "費半", "美股", "美債", "美國公債", "FANG"]):
        themes.append("美國市場")
    if any(k in txt for k in ["日本", "日經", "東證", "日股", "日圓"]):
        themes.append("日本市場")
    if any(k in txt for k in ["中國", "陸股", "滬深", "A50", "香港", "恒生", "恆生", "深証", "上證", "中華"]):
        themes.append("中國香港")
    if any(k in txt for k in ["全球", "世界", "歐洲", "印度", "越南", "新興", "亞太", "亞洲", "跨國"]):
        themes.append("全球與其他市場")

    # Bond sub-themes
    if is_bond:
        themes.append("債券類")
        if any(k in txt for k in ["美債", "公債", "國庫", "政府債", "TREASURY"]):
            themes.append("美債公債")
        if any(k in txt for k in ["投等", "投資級", "投資等級", "公司債", "AAA", "AA", "A級", "BBB"]):
            themes.append("投資級債")
        if any(k in txt for k in ["非投等", "高收益", "非投資等級"]):
            themes.append("非投等債")
        if any(k in txt for k in ["金融債", "銀行債"]):
            themes.append("金融債")

    # 3. Advanced tags (computed from metrics)
    adv = []
    freq = etf.get("dividend_freq") or ""
    if freq:
        adv.append(freq)
    yld = etf.get("dividend_yield")
    if yld is not None:
        if yld >= 8:
            adv.append("殖利率≥8%")
        elif yld >= 5:
            adv.append("殖利率5–8%")
        elif yld > 0:
            adv.append("殖利率<5%")

    aum = etf.get("aum_billion")
    if aum is not None:
        if aum >= 1000:
            adv.append("規模≥1000億")
        elif aum >= 200:
            adv.append("規模200–1000億")
        elif aum >= 50:
            adv.append("規模50–200億")
        else:
            adv.append("規模<50億")

    ter = etf.get("ter")
    if ter is not None:
        if ter <= 0.35:
            adv.append("低費用≤0.35%")
        elif ter <= 0.70:
            adv.append("中費用0.35–0.7%")
        else:
            adv.append("高費用>0.7%")

    age = etf.get("age_years")
    if age is not None:
        if age >= 5:
            adv.append("成立≥5年")
        elif age >= 2:
            adv.append("成立2–5年")
        else:
            adv.append("成立<2年")

    ret1y = etf.get("ret_1y")
    if ret1y is not None:
        if ret1y >= 25:
            adv.append("近1年含息≥25%")
        elif ret1y >= 0:
            adv.append("近1年含息正報酬")
        else:
            adv.append("近1年含息負報酬")

    pd_pct = etf.get("premium_discount_pct")
    if pd_pct is not None:
        if pd_pct >= 0.5:
            adv.append("溢價≥0.5%")
        elif pd_pct <= -0.5:
            adv.append("折價≤-0.5%")
        else:
            adv.append("折溢價平穩")

    vol = etf.get("volume_lots")
    if vol is not None:
        if vol >= 10000:
            adv.append("高成交量≥萬張")
        elif vol >= 1000:
            adv.append("中成交量1千–萬張")
        else:
            adv.append("低成交量<千張")

    tsmc = etf.get("tsmc_weight")
    if tsmc is not None and tsmc > 0:
        if tsmc >= 30:
            adv.append("含積量≥30%")
        elif tsmc >= 10:
            adv.append("含積量10–30%")
        else:
            adv.append("含積量<10%")

    top10_sum = etf.get("top10_weight_sum")
    if top10_sum is not None:
        if top10_sum >= 65:
            adv.append("高集中度≥65%")
        elif top10_sum >= 40:
            adv.append("中集中度40–65%")
        else:
            adv.append("分散度高<40%")

    # Bond duration & credit
    if is_bond:
        if any(k in txt for k in ["20年", "20+", "長天期", "15年", "25年"]):
            adv.append("長天期債(15年+)")
        elif any(k in txt for k in ["7-10", "10年", "5-10", "中天期"]):
            adv.append("中天期債(5–15年)")
        elif any(k in txt for k in ["1-3", "0-1", "短天期", "美債1-3", "短債"]):
            adv.append("短天期債(≤5年)")

        if any(k in txt for k in ["AAA", "AA", "公債", "美債"]):
            adv.append("高信評(AA–AAA)")
        elif any(k in txt for k in ["BBB", "投等", "投資級", "A級"]):
            adv.append("投資級信評(BBB–A)")
        elif any(k in txt for k in ["非投等", "高收益"]):
            adv.append("非投資級信評")

    # Risk level heuristic (standard RR-like bucket based on type/volatility)
    if is_lev_inv or is_futures:
        adv.append("高波動(槓桿/期貨)")
    elif is_bond:
        adv.append("較低波動(債券)")
    else:
        vol_ann = etf.get("volatility_1y")
        if vol_ann is not None and vol_ann >= 22:
            adv.append("高波動(股票)")
        elif vol_ann is not None and vol_ann <= 14:
            adv.append("低波動(股票)")
        else:
            adv.append("中高波動(股票)")

    # Issuer tag
    issuer = etf.get("issuer")
    if issuer:
        adv.append(issuer)

    # Active manager tag
    if is_active and etf.get("manager"):
        adv.append(f"主動經理:{etf['manager']}")

    return {
        "market_type": list(dict.fromkeys(mt_tags)),
        "themes": list(dict.fromkeys(themes)),
        "advanced": list(dict.fromkeys(adv)),
    }


# ============================================================
# Yahoo Finance Total-Return History (Split + Dividend Adjusted)
# ============================================================
def fetch_yahoo_history(symbol: str, range_str: str = "5y", interval: str = "1d") -> Optional[Dict[str, Any]]:
    encoded = urllib.parse.quote(symbol, safe="")
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{encoded}?range={range_str}&interval={interval}&events=div,split"
    data = http_get_json(url, timeout=10)
    if not data or not data.get("chart") or not data["chart"].get("result"):
        return None
    res = data["chart"]["result"][0]
    ts = res.get("timestamp") or []
    quote = (res.get("indicators", {}).get("quote") or [{}])[0]
    adj_list = (res.get("indicators", {}).get("adjclose") or [{}])[0].get("adjclose") or []
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    vols = quote.get("volume") or []

    bars = []
    for i, t in enumerate(ts):
        c = closes[i] if i < len(closes) else None
        if c is None:
            continue
        adj = adj_list[i] if i < len(adj_list) and adj_list[i] is not None else c
        dt = datetime.fromtimestamp(t, tz=TST).strftime("%Y-%m-%d")
        bars.append({
            "date": dt,
            "open": round(opens[i], 2) if i < len(opens) and opens[i] is not None else round(c, 2),
            "high": round(highs[i], 2) if i < len(highs) and highs[i] is not None else round(c, 2),
            "low": round(lows[i], 2) if i < len(lows) and lows[i] is not None else round(c, 2),
            "close": round(c, 2),
            "adj_close": round(adj, 4),
            "volume": int(vols[i]) if i < len(vols) and vols[i] is not None else 0,
        })

    events = res.get("events") or {}
    divs = []
    for k, dv in (events.get("dividends") or {}).items():
        divs.append({
            "date": datetime.fromtimestamp(dv["date"], tz=TST).strftime("%Y-%m-%d"),
            "amount": round(float(dv["amount"]), 4),
        })
    divs.sort(key=lambda x: x["date"], reverse=True)

    splits = []
    for k, sp in (events.get("splits") or {}).items():
        splits.append({
            "date": datetime.fromtimestamp(sp["date"], tz=TST).strftime("%Y-%m-%d"),
            "ratio": sp.get("splitRatio") or f"{sp.get('numerator')}:{sp.get('denominator')}",
            "numerator": sp.get("numerator"),
            "denominator": sp.get("denominator"),
        })
    splits.sort(key=lambda x: x["date"], reverse=True)

    return {
        "symbol": symbol,
        "bars": bars,
        "dividends": divs,
        "splits": splits,
        "meta": res.get("meta") or {},
    }


def compute_total_return_metrics(bars: List[Dict[str, Any]]) -> Dict[str, Optional[float]]:
    """Compute dividend-reinvested, split-adjusted total returns & risk from Yahoo adj_close."""
    if not bars or len(bars) < 5:
        return {}
    latest = bars[-1]
    latest_dt = datetime.strptime(latest["date"], "%Y-%m-%d")
    latest_adj = latest["adj_close"]
    if not latest_adj or latest_adj <= 0:
        return {}

    def ret_over_days(days: int) -> Optional[float]:
        target_dt = latest_dt - timedelta(days=days)
        # Need data going back at least 85% of the requested period
        first_dt = datetime.strptime(bars[0]["date"], "%Y-%m-%d")
        if first_dt > target_dt + timedelta(days=max(10, int(days * 0.15))):
            return None
        # Find bar closest to target_dt (<= target_dt, or earliest after)
        cand = None
        for b in bars:
            bdt = datetime.strptime(b["date"], "%Y-%m-%d")
            if bdt <= target_dt:
                cand = b
            else:
                if cand is None:
                    cand = b
                break
        if not cand or not cand["adj_close"] or cand["adj_close"] <= 0:
            return None
        return round((latest_adj / cand["adj_close"] - 1.0) * 100.0, 2)

    # Annualized volatility & 1Y max drawdown from last ~252 trading days
    last_1y = bars[-252:] if len(bars) >= 60 else bars
    daily_rets = []
    for i in range(1, len(last_1y)):
        p0 = last_1y[i - 1]["adj_close"]
        p1 = last_1y[i]["adj_close"]
        if p0 and p1 and p0 > 0:
            daily_rets.append(p1 / p0 - 1.0)
    vol_1y = None
    if len(daily_rets) >= 20:
        mean_r = sum(daily_rets) / len(daily_rets)
        var = sum((r - mean_r) ** 2 for r in daily_rets) / (len(daily_rets) - 1)
        vol_1y = round(math.sqrt(var) * math.sqrt(252) * 100.0, 2)

    peak = -1.0
    mdd_1y = 0.0
    for b in last_1y:
        v = b["adj_close"]
        if v > peak:
            peak = v
        if peak > 0:
            dd = (v / peak - 1.0) * 100.0
            if dd < mdd_1y:
                mdd_1y = dd

    # Full-series max drawdown (up to 5Y)
    peak_all = -1.0
    mdd_all = 0.0
    for b in bars:
        v = b["adj_close"]
        if v > peak_all:
            peak_all = v
        if peak_all > 0:
            dd = (v / peak_all - 1.0) * 100.0
            if dd < mdd_all:
                mdd_all = dd

    return {
        "ret_1m": ret_over_days(30),
        "ret_3m": ret_over_days(91),
        "ret_6m": ret_over_days(182),
        "ret_1y": ret_over_days(365),
        "ret_3y": ret_over_days(365 * 3),
        "ret_5y": ret_over_days(365 * 5),
        "volatility_1y": vol_1y,
        "mdd_1y": round(mdd_1y, 2),
        "mdd_5y": round(mdd_all, 2),
        "history_start": bars[0]["date"],
        "history_end": latest["date"],
    }


def compute_fill_dividend_records(bars: List[Dict[str, Any]], dividends: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    計算真實填息紀錄：
    除息前一日收盤價（除息參考基準） vs 除息日後（含當日）最高價/收盤價首度回到除息前一日收盤價之交易日數。
    注意：Yahoo 的 close 欄位是「分割還原但未除息還原」的價格（split-adjusted close），
    而 dividends 金額亦已依分割比例還原，因此可直接比對填息。
    """
    if not bars or not dividends:
        return []
    date_idx = {b["date"]: i for i, b in enumerate(bars)}
    records = []
    for dv in dividends[:16]:
        ex_date = dv["date"]
        amt = dv["amount"]
        idx = date_idx.get(ex_date)
        if idx is None:
            # Find first bar >= ex_date
            for i, b in enumerate(bars):
                if b["date"] >= ex_date:
                    idx = i
                    break
        if idx is None or idx == 0:
            continue
        pre_close = bars[idx - 1]["close"]
        ex_ref = round(pre_close - amt, 2)
        filled = False
        fill_days = None
        fill_date = None
        for j in range(idx, len(bars)):
            if bars[j]["high"] >= pre_close or bars[j]["close"] >= pre_close:
                filled = True
                fill_days = (j - idx) + 1  # trading days incl. ex-div day
                fill_date = bars[j]["date"]
                break
        yield_single = round((amt / pre_close) * 100.0, 2) if pre_close > 0 else None
        records.append({
            "ex_date": ex_date,
            "amount": round(amt, 4),
            "pre_close": round(pre_close, 2),
            "ex_ref_price": ex_ref,
            "single_yield_pct": yield_single,
            "filled": filled,
            "fill_trading_days": fill_days,
            "fill_date": fill_date,
            "note": "已填息" if filled else f"尚未填息（截至 {bars[-1]['date']} 尚未回到除息前收盤價 {pre_close}）",
        })
    return records


# ============================================================
# MoneyDJ ETF Holdings & Metadata Parser
# ============================================================
STOCK_SECTOR_MAP: Dict[str, str] = {}  # Filled dynamically from FinMind / TWSE industry list

FALLBACK_SECTORS = {
    "2330": "半導體業", "2454": "半導體業", "2303": "半導體業", "3711": "半導體業", "2379": "半導體業", "3034": "半導體業", "6488": "半導體業", "3529": "半導體業", "5274": "半導體業",
    "2317": "其他電子業", "2308": "電子零組件業", "2382": "電腦及週邊設備業", "3231": "電腦及週邊設備業", "2357": "電腦及週邊設備業", "2376": "電腦及週邊設備業", "2356": "電腦及週邊設備業", "6669": "電腦及週邊設備業", "2301": "電腦及週邊設備業", "2395": "電腦及週邊設備業",
    "2345": "通信網路業", "2412": "通信網路業", "3045": "通信網路業", "4904": "通信網路業",
    "3008": "光電業", "2327": "電子零組件業", "3037": "電子零組件業", "3017": "電腦及週邊設備業",
    "2881": "金融保險業", "2882": "金融保險業", "2891": "金融保險業", "2886": "金融保險業", "2884": "金融保險業", "2885": "金融保險業", "2880": "金融保險業", "2892": "金融保險業", "2890": "金融保險業", "2883": "金融保險業", "2887": "金融保險業", "5880": "金融保險業", "2801": "金融保險業", "2888": "金融保險業",
    "2603": "航運業", "2609": "航運業", "2615": "航運業", "2618": "航運業", "2610": "航運業",
    "1301": "塑膠工業", "1303": "塑膠工業", "1326": "塑膠工業", "6505": "油電燃氣業",
    "2002": "鋼鐵工業", "1101": "水泥工業", "1216": "食品工業", "2207": "汽車工業", "2912": "貿易百貨", "9910": "其他業", "5871": "其他業",
    "NVDA": "美國科技/半導體", "AAPL": "美國科技", "MSFT": "美國科技", "AMZN": "美國消費科技", "META": "美國通訊科技", "GOOGL": "美國通訊科技", "GOOG": "美國通訊科技", "AVGO": "美國科技/半導體", "TSLA": "美國電動車", "AMD": "美國科技/半導體", "NFLX": "美國通訊科技",
}


def parse_moneydj_rank0005() -> Dict[str, Dict[str, Any]]:
    """Fetch ALL Taiwan ETFs' management fee, SITCA TER, dividend yield, 1Y return, inception date in 1 request."""
    url = "https://www.moneydj.com/etf/x/Rank/Rank0005.xdjhtm?eRank=allex&eOrd=T100160&eSort=2"
    html = http_get(url, timeout=15)
    result: Dict[str, Dict[str, Any]] = {}
    if not html:
        return result
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.S):
        tds = [re.sub(r"<[^>]+>", "", td).strip() for td in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
        if len(tds) >= 13:
            code = tds[3].strip()
            if re.match(r"^00\d{2,4}[A-Z]?$", code):
                result[code] = {
                    "name_mdj": tds[4].strip(),
                    "inception_date": tds[7].strip().replace("/", "-") if tds[7].strip() else None,
                    "age_years": parse_float(tds[8]),
                    "dividend_yield": parse_float(tds[9]),
                    "mgmt_fee": parse_float(tds[10]),
                    "ter": parse_float(tds[11]),  # 投信投顧公會年度總費用率 (若無則 None)
                    "mdj_ret_1y": parse_float(tds[12]),
                }
    return result


def fetch_moneydj_etf_detail(code: str) -> Dict[str, Any]:
    """Fetch real top-10 holdings, sector weights, dividend frequency, fees, and tracking index from MoneyDJ."""
    out: Dict[str, Any] = {
        "code": code,
        "holdings": [],
        "sectors": [],
        "dividend_freq": None,
        "tracking_index": None,
        "issuer": None,
        "mgmt_fee": None,
        "ter": None,
        "holdings_date": None,
        "source": "MoneyDJ 理財網（投信揭露資料）",
    }
    # 1. Basic0004: metadata & fees
    h4 = http_get(f"https://www.moneydj.com/ETF/X/Basic/Basic0004.xdjhtm?etfid={code}.TW", timeout=10)
    if h4:
        def grab(label_pat: str) -> Optional[str]:
            m = re.search(rf"{label_pat}[^<]*</t[hd]>\s*<td[^>]*>(.*?)</td>", h4, re.S)
            if not m:
                return None
            txt = re.sub(r"<[^>]+>", " ", m.group(1))
            txt = re.sub(r"\s+", " ", txt).strip()
            return txt if txt and txt not in ("-", "--", "N/A") else None

        out["issuer"] = grab("發行公司")
        out["tracking_index"] = grab("追蹤指數") or grab("標的指數")
        out["dividend_freq"] = grab("配息頻率")
        mf = grab("經理費")
        if mf:
            out["mgmt_fee"] = parse_float(mf)
        ter_s = grab("總管理費用")
        if ter_s:
            out["ter"] = parse_float(ter_s)
        inc = grab("成立日期")
        if inc:
            m = re.search(r"(\d{4})/(\d{2})/(\d{2})", inc)
            if m:
                out["inception_date"] = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"

    # 2. Basic0007B: top-10 holdings & industry breakdown
    h7 = http_get(f"https://www.moneydj.com/ETF/X/Basic/Basic0007B.xdjhtm?etfid={code}.TW", timeout=10)
    if h7:
        m_dt = re.search(r"資料日期[：:]\s*(\d{4}/\d{2}/\d{2})", h7)
        if m_dt:
            out["holdings_date"] = m_dt.group(1).replace("/", "-")

        # Parse holdings table rows (look for Name(CODE.TW) or Name(US_TICKER) + weight %)
        holdings = []
        sectors = []
        tables = re.findall(r"<table[^>]*>(.*?)</table>", h7, re.S)
        for tbl in tables:
            is_hold_tbl = ("投資比例" in tbl or "持股比例" in tbl) and ("個股名稱" in tbl or "持股名稱" in tbl or "成分股" in tbl or "標的名稱" in tbl or "商品名稱" in tbl)
            is_sec_tbl = ("產業" in tbl or "類股" in tbl or "行業" in tbl) and ("比例" in tbl or "比重" in tbl) and not is_hold_tbl
            rows = re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, re.S)
            for row in rows:
                tds = [re.sub(r"<[^>]+>", "", td).strip() for td in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
                if len(tds) < 2:
                    continue
                if is_hold_tbl and len(holdings) < 10:
                    raw_name = tds[0]
                    w = parse_float(tds[1])
                    if w is None or w <= 0 or w > 100:
                        continue
                    # Extract code from e.g. 台積電(2330.TW) or NVIDIA(NVDA.US)
                    stock_code = ""
                    clean_name = raw_name
                    country = "台灣"
                    m_code = re.search(r"\(([A-Za-z0-9.\-_]+)\)", raw_name)
                    if m_code:
                        raw_c = m_code.group(1)
                        clean_name = raw_name[:m_code.start()].strip() or raw_c
                        if raw_c.endswith(".TW") or raw_c.endswith(".TWO"):
                            stock_code = raw_c.split(".")[0]
                            country = "台灣"
                        elif raw_c.endswith(".US"):
                            stock_code = raw_c.split(".")[0]
                            country = "美國"
                        elif raw_c.endswith(".JP") or raw_c.endswith(".T"):
                            stock_code = raw_c.split(".")[0]
                            country = "日本"
                        elif raw_c.endswith(".HK"):
                            stock_code = raw_c.split(".")[0]
                            country = "香港"
                        else:
                            stock_code = raw_c
                            country = "海外" if not re.match(r"^\d{4,6}$", raw_c) else "台灣"
                    else:
                        if any(ch in raw_name.upper() for ch in ["TREASURY", "BOND", "NOTE", "CORP", "US ", "USD", "INC", "LTD"]):
                            country = "海外"
                    sector = (
                        STOCK_SECTOR_MAP.get(stock_code)
                        or FALLBACK_SECTORS.get(stock_code)
                        or ("債券/固定收益" if ("債" in raw_name or "BOND" in raw_name.upper() or "TREASURY" in raw_name.upper()) else ("海外股票" if country != "台灣" else "其他產業"))
                    )
                    shares = parse_float(tds[2]) if len(tds) >= 3 else None
                    holdings.append({
                        "code": stock_code,
                        "name": clean_name,
                        "weight": round(w, 2),
                        "shares": int(shares) if shares is not None else None,
                        "sector": sector,
                        "country": country,
                    })
                elif is_sec_tbl and len(sectors) < 12:
                    sec_name = tds[0]
                    w = parse_float(tds[1])
                    if sec_name and w is not None and 0 < w <= 100 and sec_name not in ("合計", "總計"):
                        sectors.append({"sector": sec_name, "weight": round(w, 2)})

        # Deduplicate holdings by (code or name)
        seen = set()
        uniq_h = []
        for h in holdings:
            key = h["code"] or h["name"]
            if key not in seen:
                seen.add(key)
                uniq_h.append(h)
        out["holdings"] = uniq_h[:10]
        if not sectors and uniq_h:
            sec_acc: Dict[str, float] = {}
            for h in uniq_h:
                sec_acc[h["sector"]] = sec_acc.get(h["sector"], 0.0) + h["weight"]
            sectors = [{"sector": k, "weight": round(v, 2)} for k, v in sorted(sec_acc.items(), key=lambda x: -x[1])]
        out["sectors"] = sectors
    return out


# ============================================================
# Market Risk Thermometer (v1.2 + v1.4 — 15 Real Indicators)
# ============================================================
def clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, val))


def linear_score(val: float, low_val: float, high_val: float) -> float:
    """Map val linearly from [low_val, high_val] -> [0, 100]."""
    if high_val == low_val:
        return 50.0
    return clamp((val - low_val) / (high_val - low_val) * 100.0, 0.0, 100.0)


def compute_rsi(closes: List[float], period: int = 14) -> Optional[float]:
    if len(closes) < period + 1:
        return None
    gains, losses = [], []
    for i in range(1, len(closes)):
        diff = closes[i] - closes[i - 1]
        gains.append(max(diff, 0.0))
        losses.append(max(-diff, 0.0))
    avg_g = sum(gains[:period]) / period
    avg_l = sum(losses[:period]) / period
    for i in range(period, len(gains)):
        avg_g = (avg_g * (period - 1) + gains[i]) / period
        avg_l = (avg_l * (period - 1) + losses[i]) / period
    if avg_l == 0:
        return 100.0
    rs = avg_g / avg_l
    return round(100.0 - (100.0 / (1.0 + rs)), 2)


def build_market_risk_thermometer(
    twii_hist: Optional[Dict[str, Any]],
    vix_hist: Optional[Dict[str, Any]],
    irx_hist: Optional[Dict[str, Any]],
    tpex_idx_rows: Optional[List[Dict[str, Any]]],
    twse_quotes: List[Dict[str, Any]],
    tpex_quotes: List[Dict[str, Any]],
    bfi82u: Optional[Dict[str, Any]],
    mi_margn: Optional[Dict[str, Any]],
    above_ma60_ratio: Optional[float],
    data_date: str,
) -> Dict[str, Any]:
    """
    v1.4 大盤風險溫度計（15 項真實盤後指標，權重公開，嚴禁預測落底或給買賣建議）。
    溫度 0–100：越低代表市場越悲觀／超跌（冰冷），越高代表市場越樂觀／過熱（過熱）。
    """
    twii_bars = (twii_hist or {}).get("bars") or []
    closes = [b["close"] for b in twii_bars]
    vols = [b["volume"] for b in twii_bars if b.get("volume", 0) > 0]
    latest_twii = closes[-1] if closes else None
    ath_twii = max(closes) if closes else None
    twii_date = twii_bars[-1]["date"] if twii_bars else data_date

    def ma(arr: List[float], n: int) -> Optional[float]:
        return round(sum(arr[-n:]) / n, 2) if len(arr) >= n else None

    ma20 = ma(closes, 20)
    ma60 = ma(closes, 60)
    ma120 = ma(closes, 120)
    ma240 = ma(closes, 240)

    def bias(cur: Optional[float], ref: Optional[float]) -> Optional[float]:
        if cur is None or ref is None or ref == 0:
            return None
        return round((cur / ref - 1.0) * 100.0, 2)

    twii_from_ath = bias(latest_twii, ath_twii)
    bias_20 = bias(latest_twii, ma20)
    bias_60 = bias(latest_twii, ma60)
    bias_120 = bias(latest_twii, ma120)
    bias_240 = bias(latest_twii, ma240)

    def period_ret(n_bars: int) -> Optional[float]:
        if len(closes) > n_bars and closes[-1 - n_bars] > 0:
            return round((closes[-1] / closes[-1 - n_bars] - 1.0) * 100.0, 2)
        return None

    ret_1w = period_ret(5)
    ret_1m = period_ret(21)
    ret_3m = period_ret(63)
    ret_6m = period_ret(126)

    # TPEx index from high
    tpex_latest = None
    tpex_from_high = None
    tpex_date = data_date
    if tpex_idx_rows:
        tpex_closes = [parse_float(r.get("Close")) for r in tpex_idx_rows]
        tpex_closes = [x for x in tpex_closes if x is not None and x > 0]
        if tpex_closes:
            tpex_latest = tpex_closes[-1]
            tpex_high = max(tpex_closes)
            tpex_from_high = round((tpex_latest / tpex_high - 1.0) * 100.0, 2)
            tpex_date = roc_to_iso(tpex_idx_rows[-1].get("Date", "")) or data_date

    # Advance / Decline / Limit up / Limit down across TWSE + TPEx
    adv_cnt = dec_cnt = flat_cnt = limit_up = limit_down = 0
    for q in twse_quotes:
        c = parse_float(q.get("ClosingPrice"))
        chg = parse_float(q.get("Change"))
        if c is None or chg is None or c <= 0:
            continue
        prev = c - chg
        pct = (chg / prev * 100.0) if prev > 0 else 0
        if chg > 0:
            adv_cnt += 1
            if pct >= 9.5:
                limit_up += 1
        elif chg < 0:
            dec_cnt += 1
            if pct <= -9.5:
                limit_down += 1
        else:
            flat_cnt += 1
    for q in tpex_quotes:
        c = parse_float(q.get("Close"))
        chg = parse_float(q.get("Change"))
        if c is None or chg is None or c <= 0:
            continue
        prev = c - chg
        pct = (chg / prev * 100.0) if prev > 0 else 0
        if chg > 0:
            adv_cnt += 1
            if pct >= 9.5:
                limit_up += 1
        elif chg < 0:
            dec_cnt += 1
            if pct <= -9.5:
                limit_down += 1
        else:
            flat_cnt += 1
    adv_ratio = round(adv_cnt / max(1, adv_cnt + dec_cnt) * 100.0, 1)

    # Volume vs 20D average (from TWSE FMTQIK or Yahoo volume)
    vol_ratio = None
    if len(vols) >= 21:
        avg20 = sum(vols[-21:-1]) / 20.0
        if avg20 > 0:
            vol_ratio = round(vols[-1] / avg20, 2)

    # Institutional investors net buy/sell (BFI82U today, in 億元)
    insti_net_bn = None
    insti_foreign_bn = None
    insti_trust_bn = None
    if bfi82u and bfi82u.get("data"):
        for row in bfi82u["data"]:
            label = str(row[0])
            net = parse_float(row[3]) if len(row) > 3 else None
            if net is None:
                continue
            if "合計" in label:
                insti_net_bn = round(net / 1e8, 2)
            elif "外資及陸資(不含" in label:
                insti_foreign_bn = round(net / 1e8, 2)
            elif "投信" in label:
                insti_trust_bn = round(net / 1e8, 2)

    # Margin trading balance (MI_MARGN, in 億元)
    margin_bal_bn = None
    margin_chg_bn = None
    if mi_margn and mi_margn.get("tables"):
        for tbl in mi_margn["tables"]:
            for row in tbl.get("data") or []:
                if row and "融資金額" in str(row[0]):
                    prev_b = parse_float(row[4]) if len(row) > 4 else None
                    curr_b = parse_float(row[5]) if len(row) > 5 else None
                    if curr_b is not None:
                        margin_bal_bn = round(curr_b / 1e5, 2)  # 千元 -> 億元
                    if curr_b is not None and prev_b is not None:
                        margin_chg_bn = round((curr_b - prev_b) / 1e5, 2)

    # VIX (v1.4)
    vix_bars = (vix_hist or {}).get("bars") or []
    vix_val = vix_bars[-1]["close"] if vix_bars else None
    vix_date = vix_bars[-1]["date"] if vix_bars else None

    # Fed rate proxy: US 13-week T-bill (^IRX) level & 3-month direction (v1.4)
    irx_bars = (irx_hist or {}).get("bars") or []
    fed_rate = irx_bars[-1]["close"] if irx_bars else None
    fed_3m_chg = None
    fed_dir = "無資料"
    if len(irx_bars) >= 60:
        fed_3m_chg = round(irx_bars[-1]["close"] - irx_bars[-60]["close"], 2)
        if fed_3m_chg <= -0.20:
            fed_dir = f"降息循環（近 3 月 {fed_3m_chg:+.2f}%）"
        elif fed_3m_chg >= 0.20:
            fed_dir = f"升息偏緊（近 3 月 {fed_3m_chg:+.2f}%）"
        else:
            fed_dir = f"利率維持觀望（近 3 月 {fed_3m_chg:+.2f}%）"
    elif fed_rate is not None:
        fed_dir = f"基準利率參考 {fed_rate:.2f}%"

    # TAIEX 14D RSI (v1.4)
    taiex_rsi = compute_rsi(closes, 14)

    # Build the 15 transparent indicators (each has weight, score 0-100, plain text)
    indicators = [
        {
            "id": "twii_ath", "name": "加權指數距歷史高點", "weight": 10,
            "value": f"{twii_from_ath:+.2f}%" if twii_from_ath is not None else "無資料",
            "sub": f"加權收 {latest_twii:,.2f}｜高點 {ath_twii:,.2f}" if latest_twii and ath_twii else "無資料",
            "score": round(linear_score(twii_from_ath, -20, 0), 1) if twii_from_ath is not None else None,
            "source": "Yahoo Finance (^TWII) / 證交所", "date": twii_date,
            "plain": "越接近歷史高點代表多頭氣氛熱絡、追高空間較小；回檔幅度越大則代表市場較冷靜或恐慌。",
        },
        {
            "id": "tpex_high", "name": "櫃買指數距近月高點", "weight": 6,
            "value": f"{tpex_from_high:+.2f}%" if tpex_from_high is not None else "無資料",
            "sub": f"櫃買收 {tpex_latest:,.2f}" if tpex_latest else "無資料",
            "score": round(linear_score(tpex_from_high, -15, 0), 1) if tpex_from_high is not None else None,
            "source": "櫃買中心 OpenAPI", "date": tpex_date,
            "plain": "櫃買代表中小型股與內資人氣；櫃買強時市場偏熱，轉弱時內資風險偏好降溫。",
        },
        {
            "id": "bias_20", "name": "距月線（20MA）乖離", "weight": 6,
            "value": f"{bias_20:+.2f}%" if bias_20 is not None else "無資料",
            "sub": f"20MA = {ma20:,.2f}" if ma20 else "無資料",
            "score": round(linear_score(bias_20, -6, 6), 1) if bias_20 is not None else None,
            "source": "Yahoo Finance (^TWII)", "date": twii_date,
            "plain": "短線股價偏離 1 個月平均成本的程度。正乖離過大容易短線震盪，負乖離大代表短期超跌。",
        },
        {
            "id": "bias_60", "name": "距季線（60MA）乖離", "weight": 8,
            "value": f"{bias_60:+.2f}%" if bias_60 is not None else "無資料",
            "sub": f"60MA = {ma60:,.2f}" if ma60 else "無資料",
            "score": round(linear_score(bias_60, -10, 12), 1) if bias_60 is not None else None,
            "source": "Yahoo Finance (^TWII)", "date": twii_date,
            "plain": "季線是中期生命線。遠高於季線代表中期偏熱，跌破季線代表中期轉為保守整理。",
        },
        {
            "id": "bias_120", "name": "距半年線（120MA）乖離", "weight": 6,
            "value": f"{bias_120:+.2f}%" if bias_120 is not None else "無資料",
            "sub": f"120MA = {ma120:,.2f}" if ma120 else "無資料",
            "score": round(linear_score(bias_120, -12, 18), 1) if bias_120 is not None else None,
            "source": "Yahoo Finance (^TWII)", "date": twii_date,
            "plain": "反映近半年的市場平均持有成本，用來觀察中長期趨勢是否過熱或拉回。",
        },
        {
            "id": "bias_240", "name": "距年線（240MA）乖離", "weight": 8,
            "value": f"{bias_240:+.2f}%" if bias_240 is not None else "無資料",
            "sub": f"240MA = {ma240:,.2f}" if ma240 else "無資料",
            "score": round(linear_score(bias_240, -15, 25), 1) if bias_240 is not None else None,
            "source": "Yahoo Finance (^TWII)", "date": twii_date,
            "plain": "年線是牛熊分界參考。年線正乖離超過 20% 往往位處高檔區，需提防漲多回檔。",
        },
        {
            "id": "momentum", "name": "近 1 週／1 月／3 月／半年漲跌", "weight": 7,
            "value": f"1月 {ret_1m:+.1f}% / 3月 {ret_3m:+.1f}%" if ret_1m is not None and ret_3m is not None else "無資料",
            "sub": f"1週 {ret_1w:+.1f}%｜半年 {ret_6m:+.1f}%" if ret_1w is not None and ret_6m is not None else "無資料",
            "score": round(linear_score(ret_3m, -15, 20), 1) if ret_3m is not None else None,
            "source": "Yahoo Finance (^TWII)", "date": twii_date,
            "plain": "觀察各週期漲跌速度。短時間漲幅過快代表情緒亢奮，急跌則代表恐慌升溫。",
        },
        {
            "id": "breadth", "name": "上市櫃漲跌與漲跌停家數", "weight": 6,
            "value": f"漲 {adv_cnt} / 跌 {dec_cnt}（{adv_ratio:.0f}%）",
            "sub": f"漲停 {limit_up} 家｜跌停 {limit_down} 家｜平盤 {flat_cnt} 家",
            "score": round(linear_score(adv_ratio, 20, 80), 1),
            "source": "證交所＋櫃買中心 OpenAPI", "date": data_date,
            "plain": "檢查指數上漲是全面齊漲，還是少數權值股撐盤；多數股票下跌時風險較高。",
        },
        {
            "id": "above_ma60", "name": "站上季線（60MA）股票比例", "weight": 8,
            "value": f"{above_ma60_ratio:.1f}%" if above_ma60_ratio is not None else "無資料",
            "sub": "以台股活躍成分樣本計算",
            "score": round(linear_score(above_ma60_ratio, 15, 85), 1) if above_ma60_ratio is not None else None,
            "source": "證交所＋櫃買收盤統計", "date": data_date,
            "plain": "超過 75% 股票站上季線代表多頭擁擠偏熱；低於 25% 代表市場多數個股處於弱勢。",
        },
        {
            "id": "vol_ratio", "name": "成交量對 20 日均量比", "weight": 5,
            "value": f"{vol_ratio:.2f} 倍" if vol_ratio is not None else "無資料",
            "sub": "大盤日量 ÷ 近 20 日均量",
            "score": round(linear_score(vol_ratio, 0.6, 1.5), 1) if vol_ratio is not None else None,
            "source": "Yahoo Finance (^TWII)", "date": twii_date,
            "plain": "量比高於 1.3 倍表示交投火熱、追價意願高；低於 0.8 倍表示觀望氣氛濃。",
        },
        {
            "id": "insti_flow", "name": "三大法人買賣超動向", "weight": 6,
            "value": f"{insti_net_bn:+.1f} 億" if insti_net_bn is not None else "無資料",
            "sub": f"外資 {insti_foreign_bn:+.1f} 億｜投信 {insti_trust_bn:+.1f} 億" if insti_foreign_bn is not None and insti_trust_bn is not None else "證交所盤後統計",
            "score": round(linear_score(insti_net_bn, -400, 400), 1) if insti_net_bn is not None else None,
            "source": "證交所 BFI82U", "date": data_date,
            "plain": "外資與投信資金流向。連續大買推升熱度，連續大賣代表法人正在減碼避險。",
        },
        {
            "id": "margin", "name": "融資餘額變化（散戶槓桿）", "weight": 5,
            "value": f"{margin_bal_bn:,.1f} 億（{margin_chg_bn:+.1f} 億）" if margin_bal_bn is not None and margin_chg_bn is not None else "無資料",
            "sub": "融資維持率：無公開單日大盤官方API，標示無資料",
            "score": round(linear_score(margin_chg_bn, -50, 50), 1) if margin_chg_bn is not None else None,
            "source": "證交所 MI_MARGN", "date": data_date,
            "plain": "融資是借錢買股。融資快速增加代表散戶槓桿情緒偏熱，一旦反轉容易出現多殺多。",
        },
        {
            "id": "vix", "name": "VIX 恐慌指數（v1.4 新增）", "weight": 7,
            "value": f"{vix_val:.2f}" if vix_val is not None else "無資料",
            "sub": "美股標普 500 波動率指數（反向計分）",
            "score": round(linear_score(-vix_val, -35, -11), 1) if vix_val is not None else None,
            "source": "Yahoo Finance (^VIX)", "date": vix_date or data_date,
            "plain": "VIX 越低（<15）代表全球市場安逸偏熱；VIX 飆高（>25–30）代表市場恐慌降溫。",
        },
        {
            "id": "fed_rate", "name": "Fed 利率方向（v1.4 新增）", "weight": 5,
            "value": f"{fed_rate:.2f}%" if fed_rate is not None else "無資料",
            "sub": fed_dir,
            "score": round(linear_score(-(fed_3m_chg or 0.0), -0.6, 0.6), 1) if fed_rate is not None else None,
            "source": "Yahoo Finance (^IRX 美國13週國庫券利率)", "date": irx_bars[-1]["date"] if irx_bars else data_date,
            "plain": "降息趨勢有利資金寬鬆與估值擴張（偏熱）；高利率或升息循環會壓抑股市估值。",
        },
        {
            "id": "taiex_rsi", "name": "大盤 14 日 RSI（v1.4 新增）", "weight": 7,
            "value": f"{taiex_rsi:.1f}" if taiex_rsi is not None else "無資料",
            "sub": "RSI > 70 偏熱過買｜< 30 偏冷超賣",
            "score": round(linear_score(taiex_rsi, 25, 80), 1) if taiex_rsi is not None else None,
            "source": "Yahoo Finance (^TWII) 計算", "date": twii_date,
            "plain": "衡量近 14 個交易日買賣力道相對強弱。超過 70 代表短線過熱，低於 30 代表短線恐慌。",
        },
    ]

    # Weighted average across available indicators
    w_sum = sum(ind["weight"] for ind in indicators if ind["score"] is not None)
    total_score = round(
        sum(ind["score"] * ind["weight"] for ind in indicators if ind["score"] is not None) / max(1, w_sum),
        1,
    )

    def classify_zone(s: float) -> Tuple[str, str, str]:
        if s <= 20:
            return ("冰冷", "#1d4ed8", "市場跌深、恐慌偏高，不代表已經落底；請保持現金彈性與分批紀律。")
        if s <= 40:
            return ("偏冷", "#0284c7", "市場氣氛保守整理、風險溢酬浮現，但短線仍可能震盪，切忌盲目抄底。")
        if s <= 60:
            return ("中性", "#0f9d58", "市場情緒相對平衡、沒有明顯過熱或恐慌，適合按既有紀律檢視持股品質。")
        if s <= 80:
            return ("偏熱", "#d97706", "多頭氣氛活絡、股價普遍高於均線，追高風險上升，建議留意分散與持股集中度。")
        return ("過熱", "#dc2626", "市場情緒高度亢奮、乖離偏大，歷史上高檔區震盪較劇烈，務必控管槓桿與風險。")

    zone, color, conclusion = classify_zone(total_score)

    # Back-compute 1-year historical temperature trend (using TWII + VIX + IRX historical series)
    vix_map = {b["date"]: b["close"] for b in vix_bars}
    history_trend = []
    if len(twii_bars) >= 250:
        start_i = max(240, len(twii_bars) - 252)
        last_vix = vix_val or 18.0
        for i in range(start_i, len(twii_bars), 3):  # every 3 trading days (~85 points)
            sub_c = [b["close"] for b in twii_bars[: i + 1]]
            dt = twii_bars[i]["date"]
            cur = sub_c[-1]
            hi_so_far = max(sub_c)
            s_ath = linear_score((cur / hi_so_far - 1) * 100, -20, 0)
            s_b20 = linear_score((cur / (sum(sub_c[-20:]) / 20) - 1) * 100, -6, 6)
            s_b60 = linear_score((cur / (sum(sub_c[-60:]) / 60) - 1) * 100, -10, 12)
            s_b240 = linear_score((cur / (sum(sub_c[-240:]) / 240) - 1) * 100, -15, 25)
            s_rsi = linear_score(compute_rsi(sub_c[-60:], 14) or 50, 25, 80)
            v_day = vix_map.get(dt, last_vix)
            last_vix = v_day
            s_vix = linear_score(-v_day, -35, -11)
            sc = round(s_ath * 0.22 + s_b20 * 0.14 + s_b60 * 0.20 + s_b240 * 0.18 + s_rsi * 0.14 + s_vix * 0.12, 1)
            history_trend.append({"date": dt, "score": sc, "twii": round(cur, 1)})
        # Ensure final point aligns with latest date
        if not history_trend or history_trend[-1]["date"] != twii_date:
            history_trend.append({"date": twii_date, "score": total_score, "twii": round(latest_twii, 1)})
        else:
            history_trend[-1]["score"] = total_score

    return {
        "score": total_score,
        "zone": zone,
        "zone_color": color,
        "conclusion": conclusion,
        "data_date": data_date,
        "twii_close": round(latest_twii, 2) if latest_twii else None,
        "twii_from_ath_pct": twii_from_ath,
        "tpex_close": round(tpex_latest, 2) if tpex_latest else None,
        "methodology_version": "v1.4（15 項指標口徑）",
        "methodology_note": "v1.4 新增 VIX 恐慌指數、Fed 利率方向與大盤 14 日 RSI，共 15 項指標加權計算；因口徑調整，分數與 v1.2 舊版 12 指標口徑不可直接比較。本指標僅供風險參考，絕不預測落底或提供買賣建議。",
        "history_note": "近 1 年走勢依加權指數高點距離、多條均線乖離、RSI 與 VIX 歷史資料回算（融資與全市場漲跌家數以當日口徑加入最終分數）。",
        "indicators": indicators,
        "history": history_trend,
        "pitfalls": [
            {"title": "不要在氣氛最熱時追高", "desc": "溫度計偏熱或過熱時，代表大家都很樂觀、價格已反映不少利多；與其一口氣重壓，不如分批或拉長觀察期。"},
            {"title": "慎用融資與槓桿工具", "desc": "借錢買股或買進槓桿 ETF，在盤勢回檔時容易因維持率不足被迫砍在低點，連等待反彈的機會都沒有。"},
            {"title": "避免把身家單壓一檔股票", "desc": "再好的公司也可能遇到產業循環或突發風險。善用「投資組合透視」檢查單一個股與單一產業是否過於集中。"},
            {"title": "高配息不等於一定賺錢", "desc": "除息會直接從股價扣除，若沒填息只是左手換右手。請務必同時看「含息總報酬」與「填息紀錄」。"},
            {"title": "跌深不等於便宜或已經落底", "desc": "市場進入冰冷區只代表恐慌偏高，不代表明天就會反彈；基本面轉弱的標的跌深後仍可能繼續下跌。"},
        ],
    }


# ============================================================
# Main Daily Post-Market Update Orchestrator
# ============================================================
def _upsert_daily_bar(
    bars: List[Dict[str, Any]],
    data_date: str,
    quote: Optional[Dict[str, Any]],
    max_len: int = 260,
) -> List[Dict[str, Any]]:
    """Append or update today's OHLCV bar from official daily quote without hitting Yahoo."""
    if not quote or not quote.get("close") or quote["close"] <= 0:
        return bars
    c = round(float(quote["close"]), 2)
    bar = {
        "date": data_date,
        "open": round(float(quote.get("open") or c), 2),
        "high": round(float(quote.get("high") or c), 2),
        "low": round(float(quote.get("low") or c), 2),
        "close": c,
        "adj_close": round(c, 4),
        "volume": int(quote.get("volume_shares") or 0),
    }
    if not bars:
        return [bar]
    out = list(bars)
    last_dt = out[-1].get("date") or ""
    if last_dt == data_date:
        # Preserve adj_close scale ratio if existing bar had one
        prev_c = out[-1].get("close") or c
        prev_adj = out[-1].get("adj_close") or prev_c
        ratio = (prev_adj / prev_c) if prev_c > 0 else 1.0
        bar["adj_close"] = round(c * ratio, 4)
        out[-1] = bar
    elif data_date > last_dt:
        out.append(bar)
    return out[-max_len:]


def run_full_update(
    verbose: bool = True,
    quick: bool = True,
    progress_cb: Optional[Callable[[str, int], None]] = None,
) -> Dict[str, Any]:
    """
    每日盤後資料更新主流程：
    - quick=True（預設，適合雲端／按鈕手動更新）：抓取全部官方大表（TWSE/TPEx/MIS/TDCC/MoneyDJ/大盤指數）
      並增量合併至既有快取，約 10–25 秒完成且記憶體低，避免 Render 免費版逾時或 OOM。
    - quick=False（完整深層更新）：重新向 MoneyDJ 與 Yahoo Finance 抓取百檔 ETF 持股與 5 年還原歷史、
      以及 230+ 檔活躍個股均線歷史。
    """
    t0 = time.time()
    now_tst = datetime.now(TST)
    warnings: List[str] = []

    def report(stage: str, pct: int) -> None:
        if progress_cb:
            try:
                progress_cb(stage, pct)
            except Exception:
                pass
        if verbose:
            print(f"[Updater] ({pct}%) {stage}")

    mode_label = "快速同步" if quick else "完整深層更新"
    report(f"開始執行{mode_label}（{now_tst.strftime('%Y-%m-%d %H:%M:%S')} TST）…", 5)

    # Load previous snapshots early so transient upstream failures never wipe valid data
    prev_quotes_file = load_json("quotes_map.json", {}) or {}
    prev_stocks_idx = load_json("stocks_index.json", {}) or {}
    prev_catalog = load_json("etf_catalog.json", {}) or {}
    prev_holdings_db = load_json("etf_holdings.json", {}) or {}
    prev_etf_history = load_json("etf_history.json", {}) or {}
    prev_stock_bars_file = load_json("stock_bars_cache.json", {}) or {}
    prev_ma_close_file = load_json("ma_close_cache.json", {}) or {}

    # Seed industry map from previous index so we keep sectors even without FinMind token
    for item in (prev_stocks_idx.get("items") or []):
        c = item.get("code")
        sec = item.get("sector")
        if c and sec and sec not in ("ETF", "其他產業", "其他"):
            STOCK_SECTOR_MAP.setdefault(c, sec)

    # 1. Fetch all bulk official APIs in parallel
    report("正在連線證交所、櫃買中心、集保與大盤指數 API…", 12)
    bulk_urls = {
        "twse_quotes": ("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", 20),
        "tpex_quotes": ("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes", 24),
        "twse_etf_meta": ("https://openapi.twse.com.tw/v1/opendata/t187ap47_L", 16),
        "mis_etf": ("https://mis.twse.com.tw/stock/data/all_etf.txt", 16),
        "twse_bwibbu": ("https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL", 16),
        "tpex_per": ("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis", 20),
        "twse_t86": ("https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999", 18),
        "tpex_3insti": ("https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading", 20),
        "twse_bfi82u": ("https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json", 14),
        "twse_margn": ("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?response=json&selectType=MS", 14),
        "twse_etf_div": ("https://www.twse.com.tw/rwd/zh/ETF/etfDiv?response=json", 16),
        "twse_exdiv": ("https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL", 14),
        "tpex_index": ("https://www.tpex.org.tw/openapi/v1/tpex_index", 18),
        "tdcc": ("https://openapi.tdcc.com.tw/v1/opendata/1-5", 24),
    }
    finmind_token = os.environ.get("FINMIND_TOKEN", "").strip()
    if finmind_token:
        bulk_urls["finmind_info"] = (
            f"https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo&token={urllib.parse.quote(finmind_token)}",
            14,
        )

    bulk: Dict[str, Any] = {}
    with ThreadPoolExecutor(max_workers=10) as ex:
        fut_map = {ex.submit(http_get_json, u, t, 2): k for k, (u, t) in bulk_urls.items()}
        fut_mdj = ex.submit(parse_moneydj_rank0005)
        fut_twii = ex.submit(fetch_yahoo_history, "^TWII", "2y", "1d")
        fut_vix = ex.submit(fetch_yahoo_history, "^VIX", "1y", "1d")
        fut_irx = ex.submit(fetch_yahoo_history, "^IRX", "6mo", "1d")
        for fut in as_completed(fut_map):
            k = fut_map[fut]
            try:
                bulk[k] = fut.result()
            except Exception:
                bulk[k] = None
        mdj_rank = fut_mdj.result() or {}
        twii_hist = fut_twii.result()
        vix_hist = fut_vix.result()
        irx_hist = fut_irx.result()

    twse_quotes = bulk.get("twse_quotes") or []
    tpex_quotes = bulk.get("tpex_quotes") or []

    if not twse_quotes and not tpex_quotes:
        raise RuntimeError("目前無法連線至證交所與櫃買中心盤後 API（網路逾時或交易所維護中），已保留原有資料不覆蓋。")

    # Determine official post-market data date
    data_date = now_tst.strftime("%Y-%m-%d")
    if twse_quotes and twse_quotes[0].get("Date"):
        data_date = roc_to_iso(twse_quotes[0]["Date"]) or data_date
    elif tpex_quotes and tpex_quotes[0].get("Date"):
        data_date = roc_to_iso(tpex_quotes[0]["Date"]) or data_date

    # Industry map from FinMind TaiwanStockInfo (when token available)
    if bulk.get("finmind_info") and bulk["finmind_info"].get("data"):
        for row in bulk["finmind_info"]["data"]:
            sid = str(row.get("stock_id", "")).strip()
            ind = str(row.get("industry_category", "")).strip()
            if sid and ind:
                STOCK_SECTOR_MAP[sid] = ind

    report(f"已取得 {data_date} 盤後行情，正在整合上市櫃報價與籌碼…", 42)

    # Build quick lookup maps for quotes, valuation, institutional, TDCC 1000-lot
    # Preserve previous market quotes if one of TWSE/TPEx temporarily timed out
    quote_map: Dict[str, Dict[str, Any]] = {}
    prev_quotes = prev_quotes_file.get("quotes") or {}
    if not twse_quotes:
        warnings.append("證交所行情 API 暫時逾時，上市標的暫沿用前次收盤價")
        for c, q in prev_quotes.items():
            if q.get("market") == "上市":
                quote_map[c] = q
    if not tpex_quotes:
        warnings.append("櫃買中心行情 API 暫時逾時，上櫃標的暫沿用前次收盤價")
        for c, q in prev_quotes.items():
            if q.get("market") == "上櫃":
                quote_map[c] = q

    valid_sec_re = re.compile(r"^(00\d{2,4}[A-Z]?|01\d{3}T|02\d{4}|[1-9]\d{3}[A-Z]?)$")

    for q in twse_quotes:
        code = str(q.get("Code", "")).strip()
        if not code or not valid_sec_re.match(code):
            continue
        c = parse_float(q.get("ClosingPrice"))
        chg = parse_float(q.get("Change"))
        prev = (c - chg) if (c is not None and chg is not None) else None
        pct = round(chg / prev * 100.0, 2) if (prev and prev > 0 and chg is not None) else None
        vol = parse_float(q.get("TradeVolume"))
        val = parse_float(q.get("TradeValue"))
        quote_map[code] = {
            "code": code,
            "name": str(q.get("Name", "")).strip(),
            "market": "上市",
            "close": c,
            "open": parse_float(q.get("OpeningPrice")),
            "high": parse_float(q.get("HighestPrice")),
            "low": parse_float(q.get("LowestPrice")),
            "change": chg,
            "change_pct": pct,
            "volume_shares": int(vol) if vol is not None else 0,
            "volume_lots": int(vol // 1000) if vol is not None else 0,
            "trade_value": val,
        }

    for q in tpex_quotes:
        code = str(q.get("SecuritiesCompanyCode", "")).strip()
        if not code or not valid_sec_re.match(code):
            continue
        c = parse_float(q.get("Close"))
        chg = parse_float(q.get("Change"))
        prev = (c - chg) if (c is not None and chg is not None) else None
        pct = round(chg / prev * 100.0, 2) if (prev and prev > 0 and chg is not None) else None
        vol = parse_float(q.get("TradingShares"))
        val = parse_float(q.get("TransactionAmount"))
        quote_map[code] = {
            "code": code,
            "name": str(q.get("CompanyName", "")).strip(),
            "market": "上櫃",
            "close": c,
            "open": parse_float(q.get("Open")),
            "high": parse_float(q.get("High")),
            "low": parse_float(q.get("Low")),
            "change": chg,
            "change_pct": pct,
            "volume_shares": int(vol) if vol is not None else 0,
            "volume_lots": int(vol // 1000) if vol is not None else 0,
            "trade_value": val,
        }

    val_map: Dict[str, Dict[str, Optional[float]]] = dict(prev_quotes_file.get("valuation") or {})
    for row in (bulk.get("twse_bwibbu") or []):
        code = str(row.get("Code", "")).strip()
        if code:
            val_map[code] = {
                "pe": parse_float(row.get("PEratio")),
                "pb": parse_float(row.get("PBratio")),
                "yield": parse_float(row.get("DividendYield")),
            }
    for row in (bulk.get("tpex_per") or []):
        code = str(row.get("SecuritiesCompanyCode", "")).strip()
        if code:
            val_map[code] = {
                "pe": parse_float(row.get("PriceEarningRatio")),
                "pb": parse_float(row.get("PriceBookRatio")),
                "yield": parse_float(row.get("YieldRatio")),
            }

    # Institutional flows per ticker (in lots = 張)
    insti_map: Dict[str, Dict[str, Any]] = dict(prev_quotes_file.get("insti") or {})
    t86 = bulk.get("twse_t86")
    if t86 and t86.get("data"):
        t86_date = roc_to_iso(t86.get("date", "")) or data_date
        for row in t86["data"]:
            code = str(row[0]).strip()
            if not code or len(row) < 19:
                continue
            foreign = parse_float(row[4]) or 0.0
            trust = parse_float(row[10]) or 0.0
            dealer = parse_float(row[11]) or 0.0
            total = parse_float(row[18]) or (foreign + trust + dealer)
            insti_map[code] = {
                "date": t86_date,
                "foreign_lots": round(foreign / 1000.0, 1),
                "trust_lots": round(trust / 1000.0, 1),
                "dealer_lots": round(dealer / 1000.0, 1),
                "total_lots": round(total / 1000.0, 1),
            }
    for row in (bulk.get("tpex_3insti") or []):
        code = str(row.get("SecuritiesCompanyCode", "")).strip()
        if not code:
            continue
        foreign = parse_float(row.get("ForeignInvestorsincludeMainlandAreaInvestorsDifference")) or 0.0
        trust = parse_float(row.get("SecuritiesInvestmentTrustCompaniesDifference")) or 0.0
        dealer = parse_float(row.get("DealersDifference")) or 0.0
        total = parse_float(row.get("TotalDifference")) or (foreign + trust + dealer)
        insti_map[code] = {
            "date": roc_to_iso(row.get("Date", "")) or data_date,
            "foreign_lots": round(foreign / 1000.0, 1),
            "trust_lots": round(trust / 1000.0, 1),
            "dealer_lots": round(dealer / 1000.0, 1),
            "total_lots": round(total / 1000.0, 1),
        }

    # TDCC 1000-lot shareholders (持股分級 15 = 1,000,001 股以上 = 千張大戶)
    tdcc_raw = bulk.get("tdcc") or []
    tdcc_map: Dict[str, Dict[str, Any]] = {} if tdcc_raw else dict(prev_quotes_file.get("tdcc") or {})
    tdcc_date = None
    for row in tdcc_raw:
        code = str(row.get("證券代號", "")).strip()
        lvl = str(row.get("持股分級", "")).strip()
        if not tdcc_date:
            for k in row.keys():
                if "資料日期" in k:
                    tdcc_date = roc_to_iso(row[k]) or row[k]
        if code and lvl in ("15", "17"):
            entry = tdcc_map.setdefault(code, {"date": tdcc_date})
            if lvl == "15":
                entry["whales_1000_holders"] = int(parse_float(row.get("人數")) or 0)
                entry["whales_1000_pct"] = parse_float(row.get("占集保庫存數比例%"))
            elif lvl == "17":
                entry["total_holders"] = int(parse_float(row.get("人數")) or 0)
    if not tdcc_raw and prev_quotes_file.get("tdcc"):
        warnings.append("集保大戶 API 暫時逾時，沿用上週集保快照")

    # 2. Build Complete ETF Catalog (ALL TWSE + TPEx ETFs)
    twse_meta_map: Dict[str, Dict[str, Any]] = {}
    for row in (bulk.get("twse_etf_meta") or []):
        c = str(row.get("基金代號", "")).strip()
        if c:
            twse_meta_map[c] = row

    mis_map: Dict[str, Dict[str, Any]] = {}
    mis_raw = bulk.get("mis_etf") or {}
    for grp in mis_raw.get("a1") or []:
        for item in grp.get("msgArray") or []:
            c = str(item.get("a", "")).strip()
            if c:
                mis_map[c] = item

    # Union of all ETF codes from MIS, t187ap47_L, and quotes starting with 00
    all_etf_codes = set(mis_map.keys()) | set(twse_meta_map.keys())
    for c in quote_map.keys():
        if re.match(r"^00\d{2,4}[A-Z]?$", c):
            all_etf_codes.add(c)

    # Detect new listings vs previous catalog
    prev_etfs = (prev_catalog.get("etfs") or {}) if isinstance(prev_catalog, dict) else {}
    prev_codes = set(prev_etfs.keys())
    cutoff_new = (now_tst - timedelta(days=45)).strftime("%Y-%m-%d")

    etfs: Dict[str, Dict[str, Any]] = {}
    for code in sorted(all_etf_codes):
        q = quote_map.get(code)
        m_mis = mis_map.get(code)
        m_twse = twse_meta_map.get(code)
        m_mdj = mdj_rank.get(code) or {}
        prev_e = prev_etfs.get(code) or {}

        # Skip delisted / ghost entries that have neither quote nor MIS
        if not q and not m_mis:
            continue

        market = q["market"] if q else (prev_e.get("market") or ("上市" if m_twse else "上櫃"))
        name = (q["name"] if q else None) or (m_twse.get("基金簡稱") if m_twse else None) or m_mdj.get("name_mdj") or prev_e.get("name") or code
        full_name = (m_twse.get("基金中文名稱") if m_twse else None) or (m_mis.get("b") if m_mis else None) or prev_e.get("full_name") or name
        tracking_index = (m_twse.get("標的指數/追蹤指數名稱") if m_twse else None) or prev_e.get("tracking_index") or None
        if tracking_index in ("不適用", "", None):
            tracking_index = None

        close_p = q["close"] if (q and q["close"]) else parse_float(m_mis.get("e") if m_mis else None) or prev_e.get("close")
        nav = parse_float(m_mis.get("f") if m_mis else None)
        if nav is None:
            nav = prev_e.get("nav")
        prev_nav = parse_float(m_mis.get("h") if m_mis else None)
        if prev_nav is None:
            prev_nav = prev_e.get("prev_nav")
        nav_chg = round(nav - prev_nav, 4) if (nav is not None and prev_nav is not None) else None
        nav_chg_pct = round((nav / prev_nav - 1.0) * 100.0, 2) if (nav is not None and prev_nav and prev_nav > 0) else None
        prem_disc = parse_float(m_mis.get("g") if m_mis else None)
        if prem_disc is None and close_p and nav and nav > 0:
            prem_disc = round((close_p / nav - 1.0) * 100.0, 2)

        units = parse_float(m_mis.get("c") if m_mis else None) or parse_float(m_twse.get("發行單位數/轉換數") if m_twse else None) or prev_e.get("issued_units")
        aum_bn = round((units * (nav or close_p)) / 1e8, 2) if (units and (nav or close_p)) else prev_e.get("aum_billion")

        inc_date = roc_to_iso(m_twse.get("成立日期", "") if m_twse else "") or m_mdj.get("inception_date") or prev_e.get("inception_date")
        list_date = roc_to_iso(m_twse.get("上市日期", "") if m_twse else "") or prev_e.get("listing_date") or inc_date
        age_years = m_mdj.get("age_years")
        if age_years is None and inc_date:
            try:
                d0 = datetime.strptime(inc_date, "%Y-%m-%d")
                age_years = round((now_tst.replace(tzinfo=None) - d0).days / 365.25, 1)
            except Exception:
                age_years = prev_e.get("age_years")
        elif age_years is None:
            age_years = prev_e.get("age_years")

        is_new = bool((list_date and list_date >= cutoff_new) or (prev_codes and code not in prev_codes))
        issuer = prev_e.get("issuer") or detect_issuer(name, full_name)

        etfs[code] = {
            "code": code,
            "name": name,
            "full_name": full_name,
            "market": market,
            "fund_type": (m_twse.get("基金類型") if m_twse else None) or prev_e.get("fund_type") or ("主動式 ETF" if code.endswith("A") else "指數股票型基金"),
            "tracking_index": tracking_index,
            "has_foreign": (m_twse.get("是否包含國外成分股") == "是") if m_twse else prev_e.get("has_foreign"),
            "issuer": issuer,
            "manager": (m_twse.get("基金經理人") if m_twse else None) or prev_e.get("manager") or None,
            "custodian": (m_twse.get("保管機構") if m_twse else None) or prev_e.get("custodian") or None,
            "inception_date": inc_date,
            "listing_date": list_date,
            "age_years": age_years,
            "is_new_listing": is_new,
            "close": close_p,
            "change": q["change"] if q else prev_e.get("change"),
            "change_pct": q["change_pct"] if q else prev_e.get("change_pct"),
            "volume_lots": q["volume_lots"] if q else prev_e.get("volume_lots", 0),
            "trade_value": q["trade_value"] if q else prev_e.get("trade_value", 0),
            "nav": nav,
            "prev_nav": prev_nav,
            "nav_change": nav_chg,
            "nav_change_pct": nav_chg_pct,
            "premium_discount_pct": prem_disc,
            "issued_units": int(units) if units else None,
            "aum_billion": aum_bn,
            "mgmt_fee": m_mdj.get("mgmt_fee") if m_mdj.get("mgmt_fee") is not None else prev_e.get("mgmt_fee"),
            "ter": m_mdj.get("ter") if m_mdj.get("ter") is not None else prev_e.get("ter"),  # Strictly SITCA TER; None if unavailable
            "dividend_yield": m_mdj.get("dividend_yield") if m_mdj.get("dividend_yield") is not None else prev_e.get("dividend_yield"),
            "dividend_freq": prev_e.get("dividend_freq"),
            "dividend_12m": prev_e.get("dividend_12m"),
            "ret_1m": prev_e.get("ret_1m"),
            "ret_3m": prev_e.get("ret_3m"),
            "ret_6m": prev_e.get("ret_6m"),
            "ret_1y": prev_e.get("ret_1y") if prev_e.get("ret_1y") is not None else m_mdj.get("mdj_ret_1y"),
            "ret_3y": prev_e.get("ret_3y"),
            "ret_5y": prev_e.get("ret_5y"),
            "ret_source": prev_e.get("ret_source") or ("MoneyDJ 含息參考（待 Yahoo 逐檔還原）" if m_mdj.get("mdj_ret_1y") is not None else None),
            "volatility_1y": prev_e.get("volatility_1y"),
            "mdd_1y": prev_e.get("mdd_1y"),
            "mdd_5y": prev_e.get("mdd_5y"),
            "history_start": prev_e.get("history_start"),
            "splits": prev_e.get("splits") or [],
            "tsmc_weight": prev_e.get("tsmc_weight"),
            "top10_weight_sum": prev_e.get("top10_weight_sum"),
            "insti": insti_map.get(code),
            "tdcc": tdcc_map.get(code),
            "data_date": data_date,
        }

    # 3. Pick top ETFs by AUM + CORE_ETFS for enrichment
    report(f"已整理 {len(etfs)} 檔上市櫃 ETF，正在同步持股與還原報酬…", 58)
    sorted_by_aum = sorted(etfs.values(), key=lambda x: (x.get("aum_billion") or 0), reverse=True)
    target_enrich_codes = list(dict.fromkeys([c for c in CORE_ETFS if c in etfs] + [e["code"] for e in sorted_by_aum[:110]]))

    holdings_db = dict(prev_holdings_db) if isinstance(prev_holdings_db, dict) else {}
    etf_history_cache: Dict[str, Dict[str, Any]] = dict(prev_etf_history) if isinstance(prev_etf_history, dict) else {}

    if quick:
        # Incrementally append today's official quote bar onto cached ETF histories & refresh metrics in memory
        for code, hc in etf_history_cache.items():
            if code not in etfs:
                continue
            q = quote_map.get(code)
            e = etfs[code]
            if q and q.get("close"):
                bars_recent = _upsert_daily_bar(hc.get("bars_recent") or [], data_date, q, max_len=260)
                hc["bars_recent"] = bars_recent
                if hc.get("bars_weekly"):
                    hc["bars_weekly"] = _upsert_daily_bar(hc["bars_weekly"], data_date, q, max_len=280)
                tr_recent = compute_total_return_metrics(bars_recent)
                for k in ("ret_1m", "ret_3m", "ret_6m", "ret_1y", "volatility_1y", "mdd_1y"):
                    if tr_recent.get(k) is not None:
                        e[k] = tr_recent[k]
            if e.get("dividend_12m") and e.get("close") and e["close"] > 0:
                e["dividend_yield"] = round(e["dividend_12m"] / e["close"] * 100.0, 2)
        # Only fetch MoneyDJ/Yahoo for genuinely missing ETFs (capped at 6 per quick run)
        enrich_codes = [c for c in target_enrich_codes if c not in holdings_db or c not in etf_history_cache][:6]
        if verbose:
            print(f"[Updater] Quick mode: reused {len(etf_history_cache)} cached ETF histories, enriching {len(enrich_codes)} missing ETFs...")
    else:
        enrich_codes = target_enrich_codes
        if verbose:
            print(f"[Updater] Full mode: deep-enriching {len(enrich_codes)} top/core ETFs...")

    def enrich_one_etf(code: str) -> Tuple[str, Dict[str, Any], Optional[Dict[str, Any]]]:
        mdj = fetch_moneydj_etf_detail(code)
        market = etfs[code]["market"]
        y_sym = f"{code}.TW" if market == "上市" else f"{code}.TWO"
        yh = fetch_yahoo_history(y_sym, "5y", "1d")
        if not yh or not yh.get("bars"):
            alt_sym = f"{code}.TWO" if market == "上市" else f"{code}.TW"
            yh = fetch_yahoo_history(alt_sym, "5y", "1d")
        return code, mdj, yh

    if enrich_codes:
        with ThreadPoolExecutor(max_workers=6 if quick else 8) as ex:
            futs = [ex.submit(enrich_one_etf, c) for c in enrich_codes]
            for fut in as_completed(futs):
                try:
                    code, mdj, yh = fut.result()
                except Exception:
                    continue
                e = etfs[code]
                if mdj.get("issuer"):
                    e["issuer"] = mdj["issuer"]
                if mdj.get("tracking_index") and not e.get("tracking_index"):
                    e["tracking_index"] = mdj["tracking_index"]
                if mdj.get("dividend_freq"):
                    e["dividend_freq"] = mdj["dividend_freq"]
                if mdj.get("mgmt_fee") is not None and e.get("mgmt_fee") is None:
                    e["mgmt_fee"] = mdj["mgmt_fee"]
                if mdj.get("ter") is not None and e.get("ter") is None:
                    e["ter"] = mdj["ter"]
                if mdj.get("inception_date") and not e.get("inception_date"):
                    e["inception_date"] = mdj["inception_date"]

                # Top-10 holdings & daily snapshot diff
                new_h = mdj.get("holdings") or []
                if new_h:
                    tsmc_w = next((h["weight"] for h in new_h if h.get("code") == "2330" or "台積電" in h.get("name", "")), 0.0)
                    e["tsmc_weight"] = round(tsmc_w, 2) if tsmc_w > 0 else 0.0
                    e["top10_weight_sum"] = round(sum(h["weight"] for h in new_h), 2)

                    prev_entry = holdings_db.get(code) or {}
                    prev_h = prev_entry.get("holdings") or []
                    diff_log = list(prev_entry.get("diff_log") or [])
                    if prev_h and prev_entry.get("snapshot_date") != data_date:
                        prev_keys = {h.get("code") or h.get("name"): h for h in prev_h}
                        curr_keys = {h.get("code") or h.get("name"): h for h in new_h}
                        added = [curr_keys[k]["name"] for k in curr_keys if k not in prev_keys]
                        removed = [prev_keys[k]["name"] for k in prev_keys if k not in curr_keys]
                        if added or removed:
                            diff_log.insert(0, {"date": data_date, "added": added, "removed": removed})
                            diff_log = diff_log[:20]

                    holdings_db[code] = {
                        "code": code,
                        "snapshot_date": data_date,
                        "holdings_date": mdj.get("holdings_date") or data_date,
                        "holdings": new_h,
                        "sectors": mdj.get("sectors") or [],
                        "diff_log": diff_log,
                        "source": mdj.get("source"),
                        "note": "僅前十大成分股快照比對（非全持股明細）",
                    }

                # Yahoo split + dividend adjusted total returns & fill-dividend records
                if yh and yh.get("bars"):
                    tr = compute_total_return_metrics(yh["bars"])
                    for k in ("ret_1m", "ret_3m", "ret_6m", "ret_1y", "ret_3y", "ret_5y", "volatility_1y", "mdd_1y", "mdd_5y", "history_start"):
                        if tr.get(k) is not None:
                            e[k] = tr[k]
                    e["ret_source"] = "Yahoo Finance 含息還原（已處理分割與配息再投入）"
                    e["splits"] = yh.get("splits") or []

                    # Trailing 12M dividends
                    cutoff_1y = (now_tst - timedelta(days=366)).strftime("%Y-%m-%d")
                    divs = yh.get("dividends") or []
                    divs_12m = [d for d in divs if d["date"] >= cutoff_1y]
                    if divs_12m:
                        d12_sum = round(sum(d["amount"] for d in divs_12m), 4)
                        e["dividend_12m"] = d12_sum
                        if e.get("close") and e["close"] > 0:
                            e["dividend_yield"] = round(d12_sum / e["close"] * 100.0, 2)
                        # Infer dividend frequency if missing
                        if not e.get("dividend_freq"):
                            cnt = len(divs_12m)
                            if cnt >= 10:
                                e["dividend_freq"] = "月配"
                            elif cnt >= 5:
                                e["dividend_freq"] = "雙月配"
                            elif cnt >= 3:
                                e["dividend_freq"] = "季配"
                            elif cnt == 2:
                                e["dividend_freq"] = "半年配"
                            elif cnt == 1:
                                e["dividend_freq"] = "年配"

                    fill_recs = compute_fill_dividend_records(yh["bars"], divs)
                    # Store compact history (monthly/weekly/daily recent 180d + monthly 5Y) for fast chart & compare
                    etf_history_cache[code] = {
                        "symbol": yh["symbol"],
                        "bars_recent": yh["bars"][-260:],
                        "bars_weekly": yh["bars"][::5] + ([yh["bars"][-1]] if len(yh["bars"]) % 5 != 1 else []),
                        "dividends": divs[:24],
                        "splits": yh.get("splits") or [],
                        "fill_records": fill_recs,
                    }

    # Apply multi-tag classification to ALL ETFs
    for code, e in etfs.items():
        if not e.get("dividend_freq") and ("反1" in e["name"] or "正2" in e["name"] or code.endswith("U")):
            e["dividend_freq"] = "不配息"
        e["tags"] = classify_etf_tags(e)

    # 4. Update NAV history log (accumulated from build date, honestly labeled)
    nav_hist = load_json("nav_history.json", {"build_date": data_date, "snapshots": {}})
    if "build_date" not in nav_hist:
        nav_hist["build_date"] = data_date
    snaps = nav_hist.setdefault("snapshots", {})
    for code, e in etfs.items():
        if e.get("nav") is not None:
            arr = snaps.setdefault(code, [])
            if not arr or arr[-1]["date"] != data_date:
                arr.append({"date": data_date, "nav": e["nav"], "close": e.get("close"), "pd": e.get("premium_discount_pct")})
                snaps[code] = arr[-180:]
            else:
                arr[-1] = {"date": data_date, "nav": e["nav"], "close": e.get("close"), "pd": e.get("premium_discount_pct")}

    # 5. Build Dividend Calendar (60-day pre-announced TWSE/TPEx + historical estimates)
    announced_divs = []
    today_iso = now_tst.strftime("%Y-%m-%d")
    horizon_iso = (now_tst + timedelta(days=65)).strftime("%Y-%m-%d")
    seen_div_keys = set()

    # From TWSE etfDiv
    etf_div_raw = (bulk.get("twse_etf_div") or {}).get("data") or []
    for row in etf_div_raw:
        if len(row) < 5:
            continue
        code = str(row[0]).strip()
        ex_dt = roc_to_iso(row[2])
        pay_dt = roc_to_iso(row[4])
        if not ex_dt or ex_dt < (now_tst - timedelta(days=7)).strftime("%Y-%m-%d") or ex_dt > horizon_iso:
            continue
        amt = parse_float(row[5]) if len(row) > 5 else None
        e_info = etfs.get(code) or {}
        close_p = e_info.get("close")
        ratio = round((amt / close_p) * 100.0, 2) if (amt and close_p and close_p > 0) else None
        key = f"{code}:{ex_dt}"
        if key not in seen_div_keys:
            seen_div_keys.add(key)
            announced_divs.append({
                "code": code,
                "name": str(row[1]).strip() or e_info.get("name", code),
                "market": e_info.get("market", "上市"),
                "ex_date": ex_dt,
                "pay_date": pay_dt or "待公告",
                "amount": round(amt, 4) if amt is not None else None,
                "amount_label": f"{amt:.4f}".rstrip("0").rstrip(".") if amt is not None else "待公告",
                "close": close_p,
                "single_yield_pct": ratio,
                "freq": e_info.get("dividend_freq") or "見公開說明書",
                "status": "已公告",
                "source": "證交所 e添富 / ETF分配收益公告",
            })

    # Also from TWSE TWT48U_ALL (ex-dividend pre-announcement)
    for row in (bulk.get("twse_exdiv") or []):
        code = str(row.get("Code", "")).strip()
        if code not in etfs:
            continue
        ex_dt = roc_to_iso(row.get("Date", ""))
        if not ex_dt or ex_dt < (now_tst - timedelta(days=7)).strftime("%Y-%m-%d"):
            continue
        amt = parse_float(row.get("CashDividend"))
        e_info = etfs.get(code) or {}
        close_p = e_info.get("close")
        key = f"{code}:{ex_dt}"
        if key not in seen_div_keys:
            seen_div_keys.add(key)
            announced_divs.append({
                "code": code,
                "name": e_info.get("name", row.get("Name", code)),
                "market": e_info.get("market", "上市"),
                "ex_date": ex_dt,
                "pay_date": "待公告",
                "amount": round(amt, 4) if amt is not None else None,
                "amount_label": f"{amt:.4f}".rstrip("0").rstrip(".") if amt is not None else "待公告",
                "close": close_p,
                "single_yield_pct": round((amt / close_p) * 100.0, 2) if (amt and close_p and close_p > 0) else None,
                "freq": e_info.get("dividend_freq") or "見公開說明書",
                "status": "已公告",
                "source": "證交所 TWT48U 除權除息預告表",
            })
        elif amt is not None:
            for item in announced_divs:
                if item["code"] == code and item["ex_date"] == ex_dt and item["amount"] is None:
                    item["amount"] = round(amt, 4)
                    item["amount_label"] = f"{amt:.4f}".rstrip("0").rstrip(".")
                    if close_p and close_p > 0:
                        item["single_yield_pct"] = round((amt / close_p) * 100.0, 2)

    announced_divs.sort(key=lambda x: x["ex_date"])

    # Historical-month estimates for upcoming 2 months (explicitly labeled non-announced!)
    estimated_divs = []
    cur_ym = (now_tst.year, now_tst.month)
    next_months = []
    for offset in (0, 1, 2):
        m = ((cur_ym[1] - 1 + offset) % 12) + 1
        y = cur_ym[0] + ((cur_ym[1] - 1 + offset) // 12)
        next_months.append((y, m))

    announced_month_keys = {(a["code"], a["ex_date"][:7]) for a in announced_divs}
    for code, hc in etf_history_cache.items():
        divs = hc.get("dividends") or []
        if not divs:
            continue
        e_info = etfs.get(code) or {}
        # Group historical dividends by calendar month over past 14 months
        cutoff_14m = (now_tst - timedelta(days=420)).strftime("%Y-%m-%d")
        recent_divs = [d for d in divs if d["date"] >= cutoff_14m]
        by_month: Dict[int, List[Dict[str, Any]]] = {}
        for d in recent_divs:
            mm = int(d["date"][5:7])
            by_month.setdefault(mm, []).append(d)
        for y, m in next_months:
            ym_str = f"{y:04d}-{m:02d}"
            if (code, ym_str) in announced_month_keys:
                continue
            if m in by_month:
                ref_d = by_month[m][0]
                day_est = ref_d["date"][8:10]
                est_date = f"{ym_str}-{day_est}"
                if est_date < today_iso:
                    continue
                estimated_divs.append({
                    "code": code,
                    "name": e_info.get("name", code),
                    "market": e_info.get("market", "上市"),
                    "est_month": ym_str,
                    "est_ex_date": est_date,
                    "last_amount": ref_d["amount"],
                    "close": e_info.get("close"),
                    "freq": e_info.get("dividend_freq") or "見公開說明書",
                    "status": "歷史月份推估（非已公告）",
                    "source": "依過去 12 個月歷史除息月份推估",
                })
    estimated_divs.sort(key=lambda x: x["est_ex_date"])

    # Monthly cashflow profile for all enriched ETFs (actual trailing 12M dividend by month 1..12)
    cashflow_profiles = {}
    cutoff_1y = (now_tst - timedelta(days=366)).strftime("%Y-%m-%d")
    for code, hc in etf_history_cache.items():
        divs = [d for d in (hc.get("dividends") or []) if d["date"] >= cutoff_1y]
        if not divs:
            continue
        months = [0.0] * 12
        for d in divs:
            mm = int(d["date"][5:7]) - 1
            months[mm] = round(months[mm] + d["amount"], 4)
        e_info = etfs.get(code) or {}
        cashflow_profiles[code] = {
            "code": code,
            "name": e_info.get("name", code),
            "close": e_info.get("close"),
            "freq": e_info.get("dividend_freq"),
            "annual_div": round(sum(months), 4),
            "months": months,  # [Jan..Dec] per share (1張 = ×1000)
        }

    # 6. Full-Market MA Bullish Screener (v1.5)
    report("正在更新均線多頭排列與市場寬度指標…", 76)
    stock_candidates = [
        q for c, q in quote_map.items()
        if c not in etfs and re.match(r"^\d{4}$", c) and (q.get("close") or 0) > 5
    ]
    stock_candidates.sort(key=lambda x: x.get("trade_value") or 0, reverse=True)
    screener_stock_codes = list(dict.fromkeys([c for c in CORE_STOCKS if c in quote_map] + [s["code"] for s in stock_candidates[:230]]))

    stock_bars_map: Dict[str, List[Dict[str, Any]]] = dict(prev_stock_bars_file.get("bars") or {})
    ma_close_cache: Dict[str, Dict[str, Any]] = dict(prev_ma_close_file.get("closes") or {})

    def fetch_stock_7mo(code: str) -> Tuple[str, Optional[Dict[str, Any]]]:
        q = quote_map.get(code) or {}
        suf = ".TW" if q.get("market") == "上市" else ".TWO"
        return code, fetch_yahoo_history(f"{code}{suf}", "1y", "1d")

    if quick:
        # Update cached core stock bars & compact close cache incrementally from fresh daily quotes
        for c in list(stock_bars_map.keys()):
            q = quote_map.get(c)
            if q and q.get("close"):
                stock_bars_map[c] = _upsert_daily_bar(stock_bars_map[c], data_date, q, max_len=260)
        for c, entry in list(ma_close_cache.items()):
            q = quote_map.get(c)
            if q and q.get("close") and q["close"] > 0:
                vals = list(entry.get("values") or [])
                last_dt = entry.get("last_date") or ""
                cl = round(float(q["close"]), 2)
                if last_dt == data_date and vals:
                    vals[-1] = cl
                elif data_date > last_dt:
                    vals.append(cl)
                ma_close_cache[c] = {"last_date": max(last_dt, data_date), "values": vals[-130:]}
        # If core stock cache is empty, fetch core stocks once
        missing_core = [c for c in CORE_STOCKS if c in quote_map and c not in stock_bars_map]
        if missing_core:
            with ThreadPoolExecutor(max_workers=8) as ex:
                futs = [ex.submit(fetch_stock_7mo, c) for c in missing_core[:25]]
                for fut in as_completed(futs):
                    try:
                        c, yh = fut.result()
                        if yh and yh.get("bars"):
                            stock_bars_map[c] = yh["bars"][-260:]
                    except Exception:
                        pass
    else:
        with ThreadPoolExecutor(max_workers=10) as ex:
            futs = [ex.submit(fetch_stock_7mo, c) for c in screener_stock_codes]
            for fut in as_completed(futs):
                try:
                    c, yh = fut.result()
                    if yh and yh.get("bars"):
                        bars = yh["bars"]
                        if c in CORE_STOCKS:
                            stock_bars_map[c] = bars[-260:]
                        ma_close_cache[c] = {
                            "last_date": bars[-1]["date"],
                            "values": [b["close"] for b in bars[-130:]],
                        }
                except Exception:
                    pass

    # Sync core stock closes into ma_close_cache too
    for c, bars in stock_bars_map.items():
        if bars:
            ma_close_cache[c] = {
                "last_date": bars[-1]["date"],
                "values": [b["close"] for b in bars[-130:]],
            }

    # Combine ETF bars (from etf_history_cache) + stock close series to compute MA5/10/20/60/120
    ma_items = []
    above_ma60_cnt = 0
    ma60_total_cnt = 0

    def evaluate_ma_closes(code: str, closes: List[float], is_etf: bool) -> Optional[Dict[str, Any]]:
        nonlocal above_ma60_cnt, ma60_total_cnt
        if len(closes) < 25:
            return None
        c = closes[-1]
        if not c or c <= 0:
            return None
        ma5 = round(sum(closes[-5:]) / 5, 2) if len(closes) >= 5 else None
        ma10 = round(sum(closes[-10:]) / 10, 2) if len(closes) >= 10 else None
        ma20 = round(sum(closes[-20:]) / 20, 2) if len(closes) >= 20 else None
        ma60 = round(sum(closes[-60:]) / 60, 2) if len(closes) >= 60 else None
        ma120 = round(sum(closes[-120:]) / 120, 2) if len(closes) >= 120 else None

        if ma60 is not None:
            ma60_total_cnt += 1
            if c >= ma60:
                above_ma60_cnt += 1

        combos = []
        if ma5 and ma10 and ma20 and ma5 > ma10 > ma20:
            combos.append("5_10_20")
        if ma5 and ma20 and ma60 and ma5 > ma20 > ma60:
            combos.append("5_20_60")
        if ma10 and ma20 and ma60 and ma10 > ma20 > ma60:
            combos.append("10_20_60")
        if ma20 and ma60 and ma120 and ma20 > ma60 > ma120:
            combos.append("20_60_120")
        if ma5 and ma10 and ma20 and ma60 and ma120 and ma5 > ma10 > ma20 > ma60 > ma120:
            combos.append("5_10_20_60_120")

        if not combos:
            return None

        # Alignment strength: spread between shortest and longest MA + combo depth
        base_ma = ma120 or ma60 or ma20
        spread_pct = round(((ma5 / base_ma) - 1.0) * 100.0, 2) if (ma5 and base_ma and base_ma > 0) else 0.0
        strength = round(min(100.0, len(combos) * 14.0 + max(0.0, spread_pct) * 1.8 + (8.0 if c >= ma5 else 0.0)), 1)

        q = quote_map.get(code) or {}
        e_info = etfs.get(code) or {}
        return {
            "code": code,
            "name": e_info.get("name") or q.get("name") or code,
            "market": e_info.get("market") or q.get("market") or "上市",
            "is_etf": is_etf,
            "sector": "ETF" if is_etf else (STOCK_SECTOR_MAP.get(code) or FALLBACK_SECTORS.get(code) or "其他"),
            "close": q.get("close") or c,
            "change_pct": q.get("change_pct"),
            "volume_lots": q.get("volume_lots") or 0,
            "ma5": ma5,
            "ma10": ma10,
            "ma20": ma20,
            "ma60": ma60,
            "ma120": ma120,
            "above_ma5": bool(ma5 and c >= ma5),
            "above_ma10": bool(ma10 and c >= ma10),
            "above_ma20": bool(ma20 and c >= ma20),
            "combos": combos,
            "spread_pct": spread_pct,
            "strength": strength,
        }

    for c, entry in ma_close_cache.items():
        if c in etfs:
            continue
        item = evaluate_ma_closes(c, entry.get("values") or [], is_etf=False)
        if item:
            ma_items.append(item)
    for c, hc in etf_history_cache.items():
        closes = [b["close"] for b in (hc.get("bars_recent") or []) if b.get("close")]
        item = evaluate_ma_closes(c, closes, is_etf=True)
        if item:
            ma_items.append(item)

    ma_items.sort(key=lambda x: x["strength"], reverse=True)
    above_ma60_ratio = round(above_ma60_cnt / max(1, ma60_total_cnt) * 100.0, 1)

    # 7. Market Risk Thermometer (15 real indicators)
    report("正在計算 15 項大盤風險溫度計與搜尋索引…", 86)
    twse_quotes_clean = [q for q in twse_quotes if valid_sec_re.match(str(q.get("Code", "")).strip())]
    tpex_quotes_clean = [q for q in tpex_quotes if valid_sec_re.match(str(q.get("SecuritiesCompanyCode", "")).strip())]
    market_risk = build_market_risk_thermometer(
        twii_hist=twii_hist,
        vix_hist=vix_hist,
        irx_hist=irx_hist,
        tpex_idx_rows=bulk.get("tpex_index"),
        twse_quotes=twse_quotes_clean,
        tpex_quotes=tpex_quotes_clean,
        bfi82u=bulk.get("twse_bfi82u"),
        mi_margn=bulk.get("twse_margn"),
        above_ma60_ratio=above_ma60_ratio,
        data_date=data_date,
    )

    # 8. Build Unified Search Index (ALL listed + OTC stocks + ALL ETFs, excluding warrants)
    stocks_index = []
    seen_idx = set()
    for code, e in sorted(etfs.items()):
        seen_idx.add(code)
        stocks_index.append({
            "code": code,
            "name": e["name"],
            "market": e["market"],
            "type": "ETF",
            "sector": "ETF",
            "close": e.get("close"),
            "change_pct": e.get("change_pct"),
            "pe": None,
            "pb": None,
            "yield": e.get("dividend_yield"),
            "volume_lots": e.get("volume_lots", 0),
        })
    for code, q in sorted(quote_map.items()):
        if code in seen_idx:
            continue
        if not valid_sec_re.match(code):
            continue
        v = val_map.get(code) or {}
        stocks_index.append({
            "code": code,
            "name": q["name"],
            "market": q["market"],
            "type": q["market"],  # 上市 or 上櫃
            "sector": STOCK_SECTOR_MAP.get(code) or FALLBACK_SECTORS.get(code) or "其他產業",
            "close": q.get("close"),
            "change_pct": q.get("change_pct"),
            "pe": v.get("pe"),
            "pb": v.get("pb"),
            "yield": v.get("yield"),
            "volume_lots": q.get("volume_lots", 0),
        })

    # 9. Save all snapshots (compact JSON for large files to save disk/RAM on cloud free tiers)
    report("正在寫入最新盤後資料庫快照…", 94)
    save_json("etf_catalog.json", {
        "data_date": data_date,
        "updated_at": now_tst.strftime("%Y-%m-%d %H:%M:%S"),
        "count": len(etfs),
        "new_listings": [c for c, e in etfs.items() if e.get("is_new_listing")],
        "removed_listings": sorted(list(prev_codes - set(etfs.keys()))) if prev_codes else [],
        "etfs": etfs,
    })
    save_json("etf_holdings.json", holdings_db)
    save_json("etf_history.json", etf_history_cache, compact=True)
    save_json("nav_history.json", nav_hist)
    save_json("stocks_index.json", {"data_date": data_date, "count": len(stocks_index), "items": stocks_index})
    save_json("quotes_map.json", {"data_date": data_date, "quotes": quote_map, "valuation": val_map, "insti": insti_map, "tdcc": tdcc_map}, compact=True)
    save_json("dividend_calendar.json", {
        "data_date": data_date,
        "announced": announced_divs,
        "estimated": estimated_divs[:120],
        "cashflow_profiles": cashflow_profiles,
    })
    save_json("market_risk.json", market_risk)
    save_json("ma_screener.json", {
        "data_date": data_date,
        "scanned_count": len(ma_close_cache) + len(etf_history_cache),
        "matched_count": len(ma_items),
        "price_basis": "盤後未還原收盤價（證交所＋櫃買中心每日收盤行情）",
        "items": ma_items,
    })
    save_json("ma_close_cache.json", {"data_date": data_date, "closes": ma_close_cache}, compact=True)

    # Save compact recent bars for core stocks (backup if FinMind hits rate limit)
    core_stock_bars = {c: stock_bars_map[c][-260:] for c in CORE_STOCKS if c in stock_bars_map}
    save_json("stock_bars_cache.json", {"data_date": data_date, "bars": core_stock_bars}, compact=True)

    elapsed = round(time.time() - t0, 1)
    meta = {
        "version": "v1.5",
        "data_date": data_date,
        "updated_at": now_tst.strftime("%Y-%m-%d %H:%M:%S TST"),
        "update_mode": "quick" if quick else "full",
        "warnings": warnings,
        "etf_count": len(etfs),
        "security_count": len(stocks_index),
        "enriched_etf_count": len(etf_history_cache),
        "ma_matched_count": len(ma_items),
        "market_risk_score": market_risk["score"],
        "market_risk_zone": market_risk["zone"],
        "elapsed_sec": elapsed,
        "schedule_note": "每日盤後約 17:30／18:30 自動更新上市櫃行情與 ETF 名單",
    }
    save_json("meta.json", meta)
    gc.collect()
    report(f"更新完成（{elapsed}s）！資料日期 {data_date}", 100)
    if verbose:
        print(f"[Updater] Done in {elapsed}s! ETFs={len(etfs)}, Securities={len(stocks_index)}, MA_matches={len(ma_items)}, Risk={market_risk['score']}({market_risk['zone']}), warnings={warnings}")
    return meta


if __name__ == "__main__":
    import sys
    full_flag = "--full" in sys.argv
    run_full_update(verbose=True, quick=not full_flag)
