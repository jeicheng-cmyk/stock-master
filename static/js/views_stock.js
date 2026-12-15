/* ============================================================
   股海萬事通 v1.5 — 個股 AI 分析（完整 16 功能模組）(views_stock.js)
   包含：
   - 頂欄股號/名稱分析、常駐資料日期標題列、ETF 一鍵跳回 ETF 詳情
   - v1.2 大盤風險摘要橫幅（可點擊跳轉）＋ v1.4 定位文案
   - 1. 一屏 9 面板總覽（06 面板：波動區間分析，非價格預測）
   - 2. K 線工作台（日K/MA5/10/20/60、布林通道、成交量、KD／MACD／RSI 切換）
   - 3. 主力動能・法人動向（三大法人累積曲線、融資融券、集保千張大戶）
   - 4. 基本面・財報估值（v1.4 自由現金流、負債比、5 年營收 CAGR、估值偏高/合理/偏低＋依據）
   - 5. 籌碼風險・透明規則 AI 研判（四維雷達圖、完整公開權重公式、籌碼熱區）
   - 6. 雙股對比（含息正規化走勢）＋ 策略回測（含息還原）
   - 7. 產業星鏈（SVG 供應鏈／同業關聯星鏈圖，可點擊跳分析）＋ 產業比較
   - 8. 自選選股（與 ETF 共用同步）＋ 持倉警示（localStorage 持久）
   - 9. 任務報告（一鍵下載 PNG 圖片、CSV 數據表、離線 HTML 完整報告）＋ 相關新聞
   ============================================================ */

window.ViewsStock = (() => {
  const {
    get, esc, fmtNum, fmtInt, fmtSigned, signClass,
    isInWatchlist, toggleWatchlist, getWatchlist,
    getAlerts, saveAlerts, toast, mountAutocomplete,
  } = window.AppAPI;

  let currentCode = "2330";
  let cachedAnalysis = {}; // code -> analysis response

  async function fetchAnalysis(code) {
    const c = String(code || "2330").toUpperCase();
    currentCode = c;
    if (!cachedAnalysis[c]) {
      cachedAnalysis[c] = await get(`/api/stock/${encodeURIComponent(c)}/analysis?range_str=1y`);
    }
    return cachedAnalysis[c];
  }

  function clearCache(code) {
    if (code) delete cachedAnalysis[code];
    else cachedAnalysis = {};
  }

  // Persistent Stock Header Bar (v1.5: always shows data date + ETF jump button when ETF)
  function renderHeader(d, activeSubRoute) {
    const m = d.meta;
    const q = d.quote;
    const inWL = isInWatchlist(m.code);
    const tabs = [
      ["stock-overview", "9面板總覽"],
      ["stock-kline", "K線工作台"],
      ["stock-chips", "主力・法人"],
      ["stock-fundamentals", "基本面・估值"],
      ["stock-ai", "籌碼風險・AI研判"],
      ["stock-compare", "雙股對比・回測"],
      ["stock-industry", "產業星鏈・比較"],
      ["stock-watchlist", "自選・警示"],
      ["stock-report", "任務報告・新聞"],
    ];

    return `
      <div class="stock-sticky-header" id="stock-header-bar">
        <div>
          <div class="stock-title-main">
            <span class="stock-code-big">${esc(m.code)}</span>
            <span class="stock-name-big">${esc(m.name)}</span>
            <span class="badge ${m.is_etf ? "badge-blue" : "badge-gray"}">${esc(m.market)}${m.is_etf ? " ETF" : ""}</span>
            <span class="badge badge-gray">${esc(m.sector)}</span>
          </div>
          <div class="text-muted" style="font-size:12px;margin-top:4px;">
            資料日期：<strong>${esc(m.data_date || "--")}</strong>（盤後更新・今日資料約晚間 18:30 後換上）｜成交量 ${fmtInt(q.volume_lots, " 張")}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          <div style="text-align:right;">
            <div class="stock-price-big ${signClass(q.change_pct)}">${fmtNum(q.close, 2)}</div>
            <div class="${signClass(q.change_pct)}" style="font-weight:700;font-size:13px;">
              ${fmtSigned(q.change, 2)}（${fmtSigned(q.change_pct, 2, "%")}）
            </div>
          </div>
          <div class="pill-row">
            <button type="button" class="btn-outline btn-sm" id="btn-stk-wl">${inWL ? "★ 已在自選" : "☆ 加自選"}</button>
            ${m.is_etf ? `<button type="button" class="btn-primary btn-sm" id="btn-stk-to-etf">查看 ETF 詳情 →</button>` : ""}
          </div>
        </div>
      </div>

      <div class="pill-row" style="margin-bottom:14px;">
        ${tabs.map(([r, lbl]) => `<button type="button" class="pill-btn ${r === activeSubRoute ? "active" : ""}" data-stk-tab="${r}">${lbl}</button>`).join("")}
      </div>
    `;
  }

  function bindHeaderEvents(root, d) {
    const wlBtn = root.querySelector("#btn-stk-wl");
    if (wlBtn) {
      wlBtn.addEventListener("click", () => {
        const added = toggleWatchlist({ code: d.meta.code, name: d.meta.name, type: d.meta.is_etf ? "ETF" : d.meta.market });
        wlBtn.textContent = added ? "★ 已在自選" : "☆ 加自選";
      });
    }
    const toEtf = root.querySelector("#btn-stk-to-etf");
    if (toEtf) {
      toEtf.addEventListener("click", () => window.AppRouter.go("etf-detail", { code: d.meta.code }));
    }
    root.querySelectorAll("[data-stk-tab]").forEach((b) => {
      b.addEventListener("click", () => window.AppRouter.go(b.dataset.stkTab, { code: d.meta.code }));
    });
  }

  // ============================================================
  // 1. 一屏 9 面板總覽 (stock-overview)
  // ============================================================
  async function renderOverview(root, code, metaGlobal) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入 ${esc(code || currentCode)} 個股 AI 分析總覽…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    const rb = metaGlobal?.market_risk_banner || {};
    const q = d.quote;
    const ind = d.indicators?.latest || {};
    const vr = d.indicators?.volatility_range || {};
    const ai = d.ai_score;
    const f = d.fundamentals || {};
    const val = d.valuation || {};

    root.innerHTML = `
      <!-- v1.2 Clickable Market Risk Thermometer Banner -->
      ${
        rb.score != null
          ? `<div class="risk-banner" id="overview-risk-banner" role="button" tabindex="0">
              <div class="risk-banner-left">
                <span class="risk-score-chip" style="background:${rb.zone_color || "#1d4ed8"};">${rb.score} 分・${esc(rb.zone)}</span>
                <div>
                  <div style="font-weight:700;font-size:13.5px;color:var(--ink);">大盤風險溫度計（加權 ${rb.twii_close ? fmtNum(rb.twii_close, 1) : "--"}｜距高點 ${fmtSigned(rb.twii_from_ath_pct, 1, "%")}）</div>
                  <div class="text-muted" style="font-size:12px;">${esc(rb.conclusion || "")}</div>
                </div>
              </div>
              <span class="btn-outline btn-xs">查看 15 項指標 →</span>
            </div>`
          : ""
      }

      <!-- v1.4 Core Positioning Copy -->
      <div class="positioning-banner" id="v14-positioning-copy">
        「AI 不幫你猜明天漲跌，它只幫你看清楚，你到底買了什麼。看懂風險，比猜中漲跌更重要。」
      </div>

      ${renderHeader(d, "stock-overview")}

      <!-- 9 Panels Overview Grid -->
      <div class="panel-9-grid">
        <!-- 01 盤後報價與均線位置 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">01</span>盤後報價與均線結構</div><button class="btn-ghost btn-xs" data-stk-tab="stock-kline">K線 →</button></div>
          <div class="grid-2" style="gap:8px;font-size:12.5px;">
            <div class="kpi-card"><div class="kpi-label">開 / 高 / 低</div><strong class="num">${fmtNum(q.open, 1)} / ${fmtNum(q.high, 1)} / ${fmtNum(q.low, 1)}</strong></div>
            <div class="kpi-card"><div class="kpi-label">52 週高 / 低</div><strong class="num">${fmtNum(q.high_52w, 1)} / ${fmtNum(q.low_52w, 1)}</strong></div>
            <div class="kpi-card"><div class="kpi-label">5MA / 20MA</div><strong class="num">${fmtNum(ind.ma5, 1)} / ${fmtNum(ind.ma20, 1)}</strong></div>
            <div class="kpi-card"><div class="kpi-label">60MA / 120MA</div><strong class="num">${fmtNum(ind.ma60, 1)} / ${fmtNum(ind.ma120, 1)}</strong></div>
          </div>
          <div class="text-muted" style="font-size:12px;">近 1 年含息報酬：<strong class="${signClass(d.total_returns?.ret_1y)}">${fmtSigned(d.total_returns?.ret_1y, 1, "%")}</strong>｜年化波動：${fmtNum(ind.ann_vol_pct, 1, "%")}</div>
        </div>

        <!-- 02 技術指標摘要 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">02</span>技術動能（KD / MACD / RSI）</div><button class="btn-ghost btn-xs" data-stk-tab="stock-kline">工作台 →</button></div>
          <div class="chart-box"><canvas id="ov-mini-kline"></canvas></div>
          <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-2);">
            <span>K/D：<strong>${fmtNum(ind.k, 1)} / ${fmtNum(ind.d, 1)}</strong></span>
            <span>RSI14：<strong>${fmtNum(ind.rsi14, 1)}</strong></span>
            <span>OSC：<strong class="${signClass(ind.osc)}">${fmtSigned(ind.osc, 2)}</strong></span>
          </div>
        </div>

        <!-- 03 三大法人動向 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">03</span>三大法人買賣超</div><button class="btn-ghost btn-xs" data-stk-tab="stock-chips">明細 →</button></div>
          ${
            d.insti_today
              ? `<div class="grid-2" style="gap:8px;">
                  <div class="kpi-card"><div class="kpi-label">法人合計（張）</div><div class="kpi-val ${signClass(d.insti_today.total_lots)}" style="font-size:17px;">${fmtSigned(d.insti_today.total_lots, 0)}</div></div>
                  <div class="kpi-card"><div class="kpi-label">外資（張）</div><div class="kpi-val ${signClass(d.insti_today.foreign_lots)}" style="font-size:17px;">${fmtSigned(d.insti_today.foreign_lots, 0)}</div></div>
                  <div class="kpi-card"><div class="kpi-label">投信（張）</div><div class="kpi-val ${signClass(d.insti_today.trust_lots)}" style="font-size:16px;">${fmtSigned(d.insti_today.trust_lots, 0)}</div></div>
                  <div class="kpi-card"><div class="kpi-label">自營商（張）</div><div class="kpi-val ${signClass(d.insti_today.dealer_lots)}" style="font-size:16px;">${fmtSigned(d.insti_today.dealer_lots, 0)}</div></div>
                </div>`
              : `<div class="text-muted">當日無三大法人買賣超資料</div>`
          }
        </div>

        <!-- 04 主力動能與千張大戶 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">04</span>主力動能與集保千張大戶</div><button class="btn-ghost btn-xs" data-stk-tab="stock-chips">追蹤 →</button></div>
          <div class="grid-2" style="gap:8px;">
            <div class="kpi-card"><div class="kpi-label">成交量 / 20日均量比</div><div class="kpi-val" style="font-size:17px;">${q.vol_ratio != null ? fmtNum(q.vol_ratio, 2, "x") : "無資料"}</div><div class="kpi-sub">20日均量 ${fmtInt(q.vol_avg_20_lots, " 張")}</div></div>
            <div class="kpi-card"><div class="kpi-label">千張大戶持股比</div><div class="kpi-val" style="font-size:17px;">${d.tdcc?.whales_1000_pct != null ? fmtNum(d.tdcc.whales_1000_pct, 1, "%") : "無資料"}</div><div class="kpi-sub">${d.tdcc ? `${fmtInt(d.tdcc.whales_1000_holders, " 人")}｜總股東 ${fmtInt(d.tdcc.total_holders)}` : "無集保資料"}</div></div>
          </div>
          <div class="text-muted" style="font-size:12px;">來源：證交所／櫃買每日量價＋集保結算所週資料（${esc(d.tdcc?.date || "--")}）</div>
        </div>

        <!-- 05 基本面與估值 (v1.4) -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">05</span>基本面與估值（v1.4）</div><button class="btn-ghost btn-xs" data-stk-tab="stock-fundamentals">財報 →</button></div>
          <div class="grid-2" style="gap:8px;">
            <div class="kpi-card"><div class="kpi-label">本益比 / 殖利率</div><strong class="num">${val.pe != null ? fmtNum(val.pe, 1, "x") : "無資料"} / ${val.yield != null ? fmtNum(val.yield, 2, "%") : "無資料"}</strong></div>
            <div class="kpi-card"><div class="kpi-label">近 5 年營收 CAGR</div><strong class="num ${signClass(f.rev_cagr_5y)}">${f.rev_cagr_5y != null ? fmtSigned(f.rev_cagr_5y, 1, "%") : "無資料"}</strong></div>
            <div class="kpi-card"><div class="kpi-label">自由現金流（億）</div><strong class="num">${f.fcf_billion != null ? fmtNum(f.fcf_billion, 1, " 億") : "無資料"}</strong></div>
            <div class="kpi-card"><div class="kpi-label">負債比</div><strong class="num">${f.debt_ratio != null ? fmtNum(f.debt_ratio, 1, "%") : "無資料"}</strong></div>
          </div>
          <div style="font-size:12px;color:var(--ink-2);"><span class="badge badge-blue" style="margin-right:4px;">${esc(f.valuation_tag || "無資料")}</span>${esc((f.valuation_verdict || "").slice(0, 70))}</div>
        </div>

        <!-- 06 波動區間分析 (v1.4 renamed from 統計路徑推估) -->
        <div class="panel-card" id="panel-06-vol-range">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">06</span>波動區間分析</div><span class="badge badge-warn">非價格預測</span></div>
          ${window.AppCharts.svgVolatilityCone(vr)}
          <div class="text-muted" style="font-size:11.5px;">歷史波動參考區間（年化波動 ${fmtNum(vr.ann_vol_pct, 1, "%")}），非未來漲跌預測。</div>
        </div>

        <!-- 07 籌碼風險提示 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">07</span>籌碼風險與同業位置</div><button class="btn-ghost btn-xs" data-stk-tab="stock-industry">星鏈 →</button></div>
          <div style="font-size:12.5px;color:var(--ink-2);display:flex;flex-direction:column;gap:6px;">
            <div><strong>所屬產業：</strong>${esc(d.meta.sector)}（同業代表：${d.peers.slice(0, 4).map((p) => `${p.code} ${p.name}`).join("、") || "—"}）</div>
            <div><strong>融資最新餘額：</strong>${d.margin_series.length ? fmtInt(d.margin_series[d.margin_series.length - 1].margin_balance, " 張") : "無資料"}（券資比 ${d.margin_series.length ? fmtNum(d.margin_series[d.margin_series.length - 1].short_ratio_pct, 2, "%") : "--"}）</div>
            <div><strong>最大回撤（近1年）：</strong><span class="text-down">${d.total_returns?.mdd_1y != null ? fmtNum(d.total_returns.mdd_1y, 1, "%") : "無資料"}</span></div>
          </div>
        </div>

        <!-- 08 透明規則 AI 綜合評分 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">08</span>透明規則 AI 研判</div><button class="btn-ghost btn-xs" data-stk-tab="stock-ai">公開公式 →</button></div>
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="font-size:30px;font-weight:800;color:var(--primary-dark);" class="num">${ai.total_score}</div>
            <div>
              <div style="font-weight:700;font-size:13px;">${esc(ai.tier)}</div>
              <div class="text-muted" style="font-size:11.5px;">公開加權規則・僅供參考</div>
            </div>
          </div>
          <div>
            ${ai.dimensions
              .map(
                (dim) => `<div class="hbar-row" style="margin-bottom:5px;"><span class="hbar-label" style="width:74px;">${esc(dim.name)}</span><div class="hbar-track"><div class="hbar-fill" style="width:${dim.score}%;"></div></div><span class="hbar-val" style="width:36px;">${dim.score}</span></div>`
              )
              .join("")}
          </div>
        </div>

        <!-- 09 相關新聞摘要 -->
        <div class="panel-card">
          <div class="panel-head"><div class="panel-title"><span class="panel-num">09</span>相關財經新聞</div><button class="btn-ghost btn-xs" data-stk-tab="stock-report">全部／報告 →</button></div>
          ${
            d.news.length
              ? d.news
                  .slice(0, 4)
                  .map(
                    (n) => `<div style="font-size:12.5px;padding-bottom:6px;border-bottom:1px solid #f1f5f9;">
                      <a href="${esc(n.link || "#")}" target="_blank" rel="noopener" style="color:var(--ink);text-decoration:none;font-weight:600;display:block;">${esc(n.title)}</a>
                      <span class="text-muted" style="font-size:11px;">${esc(n.source)}・${esc(n.date)}</span>
                    </div>`
                  )
                  .join("")
              : `<div class="text-muted" style="font-size:12.5px;">目前無最新新聞（或 FinMind 公開額度暫時受限）。</div>`
          }
        </div>
      </div>
    `;

    const rbEl = root.querySelector("#overview-risk-banner");
    if (rbEl) rbEl.addEventListener("click", () => window.AppRouter.go("market-risk"));
    bindHeaderEvents(root, d);

    // Mini K-line inside panel 02
    window.AppCharts.drawKline(root.querySelector("#ov-mini-kline"), d.bars, d.indicators, { count: 45, height: 145, showBB: false, showMA: true });
  }

  // ============================================================
  // 2. K 線工作台 (stock-kline: K線 + 布林 + KD/MACD/RSI)
  // ============================================================
  async function renderKline(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入 K 線工作台…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    let count = 90;
    let showBB = true;
    let showMA = true;
    let oscMode = "kd";

    root.innerHTML = `
      ${renderHeader(d, "stock-kline")}
      <div class="card">
        <div class="card-title-row">
          <h2 class="card-title">K 線技術工作台（日 K・MA5/20/60・布林通道・KD／MACD／RSI）</h2>
          <div class="pill-row">
            <button class="pill-btn active" data-kl-cnt="60">近 60 日</button>
            <button class="pill-btn" data-kl-cnt="120">近 120 日</button>
            <button class="pill-btn" data-kl-cnt="240">近 1 年</button>
            <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" id="kl-bb" checked/>布林通道</label>
            <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" id="kl-ma" checked/>均線</label>
          </div>
        </div>
        <div class="text-muted" style="font-size:12px;margin-bottom:8px;">
          <span style="color:#f59e0b;font-weight:700;">— 5MA</span>&nbsp;&nbsp;
          <span style="color:#2563eb;font-weight:700;">— 20MA</span>&nbsp;&nbsp;
          <span style="color:#0d9488;font-weight:700;">— 60MA</span>&nbsp;&nbsp;
          ｜${esc(d.meta.price_basis)}
        </div>
        <div class="chart-box"><canvas id="kl-main-canvas"></canvas></div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0 6px;flex-wrap:wrap;gap:8px;">
          <strong style="font-size:13px;">副圖動能指標：</strong>
          <div class="pill-row">
            <button class="pill-btn active" data-kl-osc="kd">KD (9,3,3)</button>
            <button class="pill-btn" data-kl-osc="macd">MACD (12,26,9)</button>
            <button class="pill-btn" data-kl-osc="rsi">RSI (14)</button>
          </div>
        </div>
        <div class="chart-box"><canvas id="kl-osc-canvas"></canvas></div>
      </div>
    `;

    bindHeaderEvents(root, d);
    function redraw() {
      window.AppCharts.drawKline(root.querySelector("#kl-main-canvas"), d.bars, d.indicators, { count, showBB, showMA, height: 340 });
      window.AppCharts.drawOscillator(root.querySelector("#kl-osc-canvas"), d.bars, d.indicators, oscMode, count);
    }
    root.querySelectorAll("[data-kl-cnt]").forEach((b) => {
      b.addEventListener("click", () => {
        count = Number(b.dataset.klCnt);
        root.querySelectorAll("[data-kl-cnt]").forEach((x) => x.classList.toggle("active", x === b));
        redraw();
      });
    });
    root.querySelectorAll("[data-kl-osc]").forEach((b) => {
      b.addEventListener("click", () => {
        oscMode = b.dataset.klOsc;
        root.querySelectorAll("[data-kl-osc]").forEach((x) => x.classList.toggle("active", x === b));
        redraw();
      });
    });
    root.querySelector("#kl-bb").addEventListener("change", (ev) => { showBB = ev.target.checked; redraw(); });
    root.querySelector("#kl-ma").addEventListener("change", (ev) => { showMA = ev.target.checked; redraw(); });
    redraw();
  }

  // ============================================================
  // 3. 主力動能・法人動向 (stock-chips)
  // ============================================================
  async function renderChips(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入三大法人與籌碼資料…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    const ser = d.insti_series || [];
    const marg = d.margin_series || [];

    root.innerHTML = `
      ${renderHeader(d, "stock-chips")}
      <div class="grid-2" style="margin-bottom:14px;">
        <div class="card">
          <div class="card-title-row"><h2 class="card-title">三大法人近 25 日累積買賣超（張）</h2></div>
          <div class="chart-box"><canvas id="chips-inst-canvas"></canvas></div>
          ${!ser.length ? `<div class="text-muted" style="font-size:12px;">無近 25 日法人明細（可能為當日無交易或 FinMind 限流）。</div>` : ""}
        </div>
        <div class="card">
          <div class="card-title-row"><h2 class="card-title">融資餘額與集保千張大戶</h2></div>
          <div class="grid-2" style="gap:8px;margin-bottom:10px;">
            <div class="kpi-card"><div class="kpi-label">集保千張大戶占比</div><div class="kpi-val">${d.tdcc?.whales_1000_pct != null ? fmtNum(d.tdcc.whales_1000_pct, 2, "%") : "無資料"}</div><div class="kpi-sub">人數 ${fmtInt(d.tdcc?.whales_1000_holders, " 人")}</div></div>
            <div class="kpi-card"><div class="kpi-label">量能動能（日量/20日均）</div><div class="kpi-val">${d.quote.vol_ratio != null ? fmtNum(d.quote.vol_ratio, 2, " 倍") : "無資料"}</div><div class="kpi-sub">當日 ${fmtInt(d.quote.volume_lots, " 張")}</div></div>
          </div>
          <div class="chart-box"><canvas id="chips-marg-canvas"></canvas></div>
        </div>
      </div>

      <div class="card">
        <div class="card-title-row"><h2 class="card-title">近期法人買賣超明細表（單位：張）</h2></div>
        ${
          ser.length
            ? `<div class="table-wrap"><table class="data-table">
                <thead><tr><th>日期</th><th class="num">外資</th><th class="num">投信</th><th class="num">自營商</th><th class="num">三大法人合計</th></tr></thead>
                <tbody>
                  ${ser.slice(-15).reverse().map((r) => `<tr><td class="num">${esc(r.date)}</td><td class="num ${signClass(r.foreign)}">${fmtSigned(r.foreign, 1)}</td><td class="num ${signClass(r.trust)}">${fmtSigned(r.trust, 1)}</td><td class="num ${signClass(r.dealer)}">${fmtSigned(r.dealer, 1)}</td><td class="num ${signClass(r.total)}"><strong>${fmtSigned(r.total, 1)}</strong></td></tr>`).join("")}
                </tbody>
              </table></div>`
            : `<div class="text-muted">暫無多日法人序列資料。</div>`
        }
      </div>
    `;
    bindHeaderEvents(root, d);
    if (ser.length) {
      window.AppCharts.drawMultiLine(
        root.querySelector("#chips-inst-canvas"),
        ser.map((x) => x.date),
        [
          { label: "外資累積", values: ser.map((x) => x.cum_foreign), color: "#d93025" },
          { label: "投信累積", values: ser.map((x) => x.cum_trust), color: "#1d4ed8" },
          { label: "自營商累積", values: ser.map((x) => x.cum_dealer), color: "#0f9d58" },
        ],
        { height: 220, refLine: 0 }
      );
    }
    if (marg.length) {
      window.AppCharts.drawMultiLine(
        root.querySelector("#chips-marg-canvas"),
        marg.map((x) => x.date),
        [{ label: "融資餘額(張)", values: marg.map((x) => x.margin_balance), color: "#d97706" }],
        { height: 150, fillFirst: true }
      );
    }
  }

  // ============================================================
  // 4. 基本面・財報估值 (stock-fundamentals: v1.4 FCF / Debt / 5Y CAGR / Verdict)
  // ============================================================
  async function renderFundamentals(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入基本面與財報估值…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    const f = d.fundamentals || {};
    const v = d.valuation || {};

    root.innerHTML = `
      ${renderHeader(d, "stock-fundamentals")}
      <div class="positioning-banner" id="fund-valuation-verdict">
        ${esc(f.valuation_verdict || "無資料")}
      </div>

      <div class="grid-4" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">自由現金流 FCF（v1.4）</div>
          <div class="kpi-val">${f.fcf_billion != null ? fmtNum(f.fcf_billion, 2, " 億") : "無資料"}</div>
          <div class="kpi-sub">營業現金流 − 資本支出（${esc(f.fcf_period || "--")}）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">負債比（v1.4）</div>
          <div class="kpi-val">${f.debt_ratio != null ? fmtNum(f.debt_ratio, 2, "%") : "無資料"}</div>
          <div class="kpi-sub">總負債 ÷ 總資產（${esc(f.debt_period || "--")}）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">近 5 年營收年複合成長（v1.4）</div>
          <div class="kpi-val ${signClass(f.rev_cagr_5y)}">${f.rev_cagr_5y != null ? fmtSigned(f.rev_cagr_5y, 2, "%") : "無資料"}</div>
          <div class="kpi-sub">由公開月營收彙整計算</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">最新本益比 / 淨值比 / 殖利率</div>
          <div class="kpi-val" style="font-size:17px;">${v.pe != null ? fmtNum(v.pe, 1, "x") : "無資料"} / ${v.pb != null ? fmtNum(v.pb, 2, "x") : "無資料"}</div>
          <div class="kpi-sub">現金殖利率：${v.yield != null ? fmtNum(v.yield, 2, "%") : "無資料"}｜TTM EPS：${f.eps_ttm != null ? fmtNum(f.eps_ttm, 2, " 元") : "無資料"}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title-row">
          <h2 class="card-title">年度營收規模趨勢（億元）</h2>
          <span class="card-sub">資料來源：${esc(f.source || "FinMind／證交所")}</span>
        </div>
        ${
          f.annual_revenues && f.annual_revenues.length
            ? `<div class="chart-box"><canvas id="fund-rev-canvas"></canvas></div>`
            : `<div class="text-muted" style="padding:18px 0;">此標的（如 ETF 或新掛牌公司）無 5 年完整年度營收序列，誠實標示無資料。</div>`
        }
      </div>
    `;
    bindHeaderEvents(root, d);
    if (f.annual_revenues && f.annual_revenues.length) {
      window.AppCharts.drawBarChart(
        root.querySelector("#fund-rev-canvas"),
        f.annual_revenues.map((x) => `${x.year}年`),
        f.annual_revenues.map((x) => x.revenue_billion),
        { height: 220, color: "#1d4ed8", ySuffix: "億" }
      );
    }
  }

  // ============================================================
  // 5. 籌碼風險・透明規則 AI 研判 (stock-ai)
  // ============================================================
  async function renderAI(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>計算透明規則評分與風險分析…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    const ai = d.ai_score;
    const vr = d.indicators?.volatility_range || {};

    root.innerHTML = `
      ${renderHeader(d, "stock-ai")}
      <div class="notice-box notice-warn">${esc(ai.disclaimer)}</div>

      <div class="grid-2" style="margin-bottom:14px;">
        <div class="card" style="text-align:center;">
          <div class="card-title-row"><h2 class="card-title">四維透明規則評分雷達</h2><span class="badge badge-blue">總分 ${ai.total_score} / 100</span></div>
          ${window.AppCharts.svgRadar(ai.dimensions)}
          <div style="font-weight:700;font-size:15px;margin-top:6px;">${esc(ai.tier)}</div>
          <div class="text-muted" style="font-size:12px;margin-top:4px;">公開公式：${esc(ai.formula)}</div>
        </div>

        <div class="card">
          <div class="card-title-row"><h2 class="card-title">06 波動區間分析（風險尺，非預測）</h2></div>
          ${window.AppCharts.svgVolatilityCone(vr)}
          <div class="table-wrap" style="margin-top:8px;">
            <table class="data-table">
              <thead><tr><th>觀察區間</th><th class="num">-2σ 下緣</th><th class="num">-1σ 下緣</th><th class="num">+1σ 上緣</th><th class="num">+2σ 上緣</th></tr></thead>
              <tbody>
                ${(vr.horizons || []).map((h) => `<tr><td>${esc(h.label)}</td><td class="num">${fmtNum(h.low_2s, 2)}</td><td class="num">${fmtNum(h.low_1s, 2)}</td><td class="num">${fmtNum(h.high_1s, 2)}</td><td class="num">${fmtNum(h.high_2s, 2)}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
          <div class="text-muted" style="font-size:11.5px;margin-top:6px;">${esc(vr.disclaimer || "")}</div>
        </div>
      </div>

      <div class="grid-2">
        ${ai.dimensions
          .map(
            (dim) => `
            <div class="card">
              <div class="card-title-row"><h3 class="card-title">${esc(dim.name)}（權重 ${esc(dim.weight)}）</h3><span class="badge badge-blue">${dim.score} 分</span></div>
              <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--ink-2);">
                ${dim.reasons.map((r) => `<li style="margin-bottom:4px;">${esc(r)}</li>`).join("")}
              </ul>
            </div>
          `
          )
          .join("")}
      </div>
    `;
    bindHeaderEvents(root, d);
  }

  // ============================================================
  // 6. 雙股對比・策略回測 (stock-compare: 含息還原口徑)
  // ============================================================
  async function renderCompareBacktest(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入雙股對比與回測工作台…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    let peerCode = d.meta.code === "2330" ? "0050" : "2330";

    root.innerHTML = `
      ${renderHeader(d, "stock-compare")}

      <!-- Dual Stock Compare -->
      <div class="card" style="margin-bottom:14px;">
        <div class="card-title-row">
          <h2 class="card-title">雙股對比（含息還原走勢・共同基準 = 100）</h2>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="badge badge-blue">${esc(d.meta.code)} ${esc(d.meta.name)}</span>
            <span>vs</span>
            <div style="width:240px;" id="dual-peer-ac"></div>
          </div>
        </div>
        <div id="dual-cmp-body"></div>
      </div>

      <!-- Strategy Backtest -->
      <div class="card">
        <div class="card-title-row">
          <h2 class="card-title">歷史策略回測（含息還原口徑）</h2>
          <div class="pill-row">
            <select id="bt-strategy" class="input" style="width:170px;padding:6px 8px;">
              <option value="ma_cross">5MA / 20MA 均線交叉</option>
              <option value="kd_oversold">KD 低檔超賣交叉</option>
              <option value="buy_hold">期初買進持有</option>
            </select>
            <select id="bt-range" class="input" style="width:110px;padding:6px 8px;">
              <option value="1y">近 1 年</option>
              <option value="3y" selected>近 3 年</option>
              <option value="5y">近 5 年</option>
            </select>
            <button type="button" class="btn-primary btn-sm" id="bt-run-btn">執行回測</button>
          </div>
        </div>
        <div id="bt-body"></div>
      </div>
    `;
    bindHeaderEvents(root, d);

    mountAutocomplete(root.querySelector("#dual-peer-ac"), {
      placeholder: "輸入對手股號或名稱（例：0050、2317）",
      buttonLabel: "對比",
      onSelect: (it) => { peerCode = it.code; loadDual(); },
    });

    async function loadDual() {
      const box = root.querySelector("#dual-cmp-body");
      box.innerHTML = `<div class="loading-state" style="padding:20px;"><div class="spinner"></div></div>`;
      const r = await get(`/api/stock/compare?a=${encodeURIComponent(d.meta.code)}&b=${encodeURIComponent(peerCode)}&range_str=1y`);
      box.innerHTML = `
        <div class="chart-box" style="margin-bottom:12px;"><canvas id="dual-chart-canvas"></canvas></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>項目</th><th>${esc(r.a.code)} ${esc(r.a.name)}</th><th>${esc(r.b.code)} ${esc(r.b.name)}</th></tr></thead>
            <tbody>
              <tr><td class="text-muted">收盤價</td><td class="num">${fmtNum(r.a.close, 2)}</td><td class="num">${fmtNum(r.b.close, 2)}</td></tr>
              <tr><td class="text-muted">近 1 月含息報酬</td><td class="num ${signClass(r.a.metrics?.ret_1m)}">${fmtSigned(r.a.metrics?.ret_1m, 2, "%")}</td><td class="num ${signClass(r.b.metrics?.ret_1m)}">${fmtSigned(r.b.metrics?.ret_1m, 2, "%")}</td></tr>
              <tr><td class="text-muted">近 3 月含息報酬</td><td class="num ${signClass(r.a.metrics?.ret_3m)}">${fmtSigned(r.a.metrics?.ret_3m, 2, "%")}</td><td class="num ${signClass(r.b.metrics?.ret_3m)}">${fmtSigned(r.b.metrics?.ret_3m, 2, "%")}</td></tr>
              <tr><td class="text-muted">近 1 年含息報酬</td><td class="num ${signClass(r.a.metrics?.ret_1y)}"><strong>${fmtSigned(r.a.metrics?.ret_1y, 2, "%")}</strong></td><td class="num ${signClass(r.b.metrics?.ret_1y)}"><strong>${fmtSigned(r.b.metrics?.ret_1y, 2, "%")}</strong></td></tr>
              <tr><td class="text-muted">近 1 年波動／回撤</td><td class="num">${fmtNum(r.a.metrics?.volatility_1y, 1, "%")} ／ ${fmtNum(r.a.metrics?.mdd_1y, 1, "%")}</td><td class="num">${fmtNum(r.b.metrics?.volatility_1y, 1, "%")} ／ ${fmtNum(r.b.metrics?.mdd_1y, 1, "%")}</td></tr>
              <tr><td class="text-muted">本益比 / 殖利率</td><td class="num">${fmtNum(r.a.val?.pe, 1)} / ${fmtNum(r.a.val?.yield, 2, "%")}</td><td class="num">${fmtNum(r.b.val?.pe, 1)} / ${fmtNum(r.b.val?.yield, 2, "%")}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="text-muted" style="font-size:11.5px;margin-top:6px;">${esc(r.chart.basis)}｜資料日期：${esc(r.data_date)}</div>
      `;
      window.AppCharts.drawMultiLine(
        box.querySelector("#dual-chart-canvas"),
        r.chart.dates,
        [
          { label: `${r.a.code} ${r.a.name}`, values: r.chart.a, color: "#1d4ed8" },
          { label: `${r.b.code} ${r.b.name}`, values: r.chart.b, color: "#d93025" },
        ],
        { height: 220, refLine: 100 }
      );
    }

    async function loadBT() {
      const box = root.querySelector("#bt-body");
      box.innerHTML = `<div class="loading-state" style="padding:20px;"><div class="spinner"></div></div>`;
      const st = root.querySelector("#bt-strategy").value;
      const rg = root.querySelector("#bt-range").value;
      const r = await get(`/api/stock/${encodeURIComponent(d.meta.code)}/backtest?strategy=${st}&range_str=${rg}`);
      if (r.error) { box.innerHTML = `<div class="text-up">${esc(r.error)}</div>`; return; }
      box.innerHTML = `
        <div class="grid-4" style="margin-bottom:12px;">
          <div class="kpi-card"><div class="kpi-label">策略含息總報酬</div><div class="kpi-val ${signClass(r.total_return_pct)}">${fmtSigned(r.total_return_pct, 2, "%")}</div></div>
          <div class="kpi-card"><div class="kpi-label">同期買進持有（含息）</div><div class="kpi-val ${signClass(r.buy_hold_return_pct)}">${fmtSigned(r.buy_hold_return_pct, 2, "%")}</div></div>
          <div class="kpi-card"><div class="kpi-label">策略最大回撤 MDD</div><div class="kpi-val text-down">${fmtNum(r.max_drawdown_pct, 2, "%")}</div></div>
          <div class="kpi-card"><div class="kpi-label">交易訊號次數</div><div class="kpi-val">${r.trade_count} 次</div><div class="kpi-sub">期末 ${fmtInt(r.final_equity, " 元")}</div></div>
        </div>
        <div class="chart-box"><canvas id="bt-curve-canvas"></canvas></div>
        <div class="text-muted" style="font-size:11.5px;margin-top:6px;">${esc(r.price_basis)}（${esc(r.start_date)} ～ ${esc(r.end_date)}）｜${esc(r.disclaimer)}</div>
      `;
      window.AppCharts.drawMultiLine(
        box.querySelector("#bt-curve-canvas"),
        r.curve.map((x) => x.date),
        [
          { label: "策略權益曲線", values: r.curve.map((x) => x.strategy), color: "#1d4ed8" },
          { label: "買進持有對照", values: r.curve.map((x) => x.buy_hold), color: "#94a3b8", dashed: true },
        ],
        { height: 220 }
      );
    }

    root.querySelector("#bt-run-btn").addEventListener("click", loadBT);
    loadDual();
    loadBT();
  }

  // ============================================================
  // 7. 產業星鏈・產業比較 (stock-industry)
  // ============================================================
  async function renderIndustry(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>繪製產業星鏈與同業比較…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);
    const peers = d.peers || [];

    // Build SVG Constellation Star Map around current stock
    const cx = 240, cy = 155, rad = 110;
    const nodes = peers.slice(0, 8).map((p, i) => {
      const ang = (i / Math.max(1, Math.min(8, peers.length))) * 2 * Math.PI - Math.PI / 2;
      return { ...p, x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad };
    });

    const svgStar = `
      <svg viewBox="0 0 480 310" style="max-width:520px;width:100%;margin:0 auto;display:block;">
        ${nodes.map((n) => `<line x1="${cx}" y1="${cy}" x2="${n.x}" y2="${n.y}" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="3,3"/>`).join("")}
        <circle cx="${cx}" cy="${cy}" r="34" fill="#1e3a8a"/>
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">${esc(d.meta.code)}</text>
        <text x="${cx}" y="${cy + 12}" text-anchor="middle" fill="#dbeafe" font-size="11">${esc(d.meta.name.slice(0, 5))}</text>
        ${nodes
          .map(
            (n) => `
            <g class="star-node" data-star-code="${esc(n.code)}" style="cursor:pointer;">
              <circle cx="${n.x}" cy="${n.y}" r="26" fill="#eff6ff" stroke="#1d4ed8" stroke-width="1.5"/>
              <text x="${n.x}" y="${n.y - 3}" text-anchor="middle" fill="#1e3a8a" font-size="11" font-weight="700">${esc(n.code)}</text>
              <text x="${n.x}" y="${n.y + 11}" text-anchor="middle" fill="#334155" font-size="10">${esc(n.name.slice(0, 4))}</text>
            </g>
          `
          )
          .join("")}
      </svg>
    `;

    root.innerHTML = `
      ${renderHeader(d, "stock-industry")}
      <div class="grid-2">
        <div class="card">
          <div class="card-title-row"><h2 class="card-title">產業星鏈圖（${esc(d.meta.sector)}）</h2><span class="card-sub">點擊任一節點直接切換分析</span></div>
          ${svgStar}
        </div>
        <div class="card">
          <div class="card-title-row"><h2 class="card-title">同業核心指標並排比較</h2></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>標的</th><th class="num">收盤價</th><th class="num">漲跌幅</th><th class="num">本益比</th><th class="num">淨值比</th><th class="num">殖利率</th></tr></thead>
              <tbody>
                <tr style="background:var(--primary-soft);">
                  <td><strong>${esc(d.meta.code)} ${esc(d.meta.name)}</strong></td>
                  <td class="num"><strong>${fmtNum(d.quote.close, 2)}</strong></td>
                  <td class="num ${signClass(d.quote.change_pct)}">${fmtSigned(d.quote.change_pct, 2, "%")}</td>
                  <td class="num">${fmtNum(d.valuation?.pe, 1)}</td>
                  <td class="num">${fmtNum(d.valuation?.pb, 2)}</td>
                  <td class="num">${fmtNum(d.valuation?.yield, 2, "%")}</td>
                </tr>
                ${peers
                  .map(
                    (p) => `<tr style="cursor:pointer;" data-star-code="${esc(p.code)}">
                      <td><strong>${esc(p.code)}</strong> ${esc(p.name)}</td>
                      <td class="num">${fmtNum(p.close, 2)}</td>
                      <td class="num ${signClass(p.change_pct)}">${fmtSigned(p.change_pct, 2, "%")}</td>
                      <td class="num">${fmtNum(p.pe, 1)}</td>
                      <td class="num">${fmtNum(p.pb, 2)}</td>
                      <td class="num">${fmtNum(p.yield, 2, "%")}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    bindHeaderEvents(root, d);
    root.querySelectorAll("[data-star-code]").forEach((el) => {
      el.addEventListener("click", () => window.AppRouter.openStock(el.dataset.starCode, "stock-overview"));
    });
  }

  // ============================================================
  // 8. 自選選股（共用同步）＋ 持倉警示 (stock-watchlist)
  // ============================================================
  async function renderWatchlistAlerts(root, code) {
    const d = await fetchAnalysis(code || currentCode);

    function draw() {
      const wl = getWatchlist();
      const alerts = getAlerts();
      root.innerHTML = `
        ${renderHeader(d, "stock-watchlist")}
        <div class="grid-2">
          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">共用自選股清單（${wl.length} 檔・ETF 與個股同步）</h2>
            </div>
            <div style="margin-bottom:12px;" id="wl-ac-slot"></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>標的</th><th>類型</th><th>操作</th></tr></thead>
                <tbody>
                  ${
                    wl.length
                      ? wl
                          .map(
                            (it) => `<tr>
                              <td><strong>${esc(it.code)}</strong> ${esc(it.name)}</td>
                              <td><span class="badge ${it.type === "ETF" ? "badge-blue" : "badge-gray"}">${esc(it.type)}</span></td>
                              <td style="white-space:nowrap;">
                                <button class="btn-primary btn-xs" data-wl-go="${esc(it.code)}">AI分析</button>
                                ${it.type === "ETF" ? `<button class="btn-outline btn-xs" data-wl-etf="${esc(it.code)}">ETF詳情</button>` : ""}
                                <button class="btn-ghost btn-xs" data-wl-rm="${esc(it.code)}">移除</button>
                              </td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="3" class="text-muted">尚無自選股</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-title-row"><h2 class="card-title">持倉價格與風險警示（本機儲存）</h2></div>
            <div class="form-grid" style="margin-bottom:12px;">
              <div class="field"><label>代號</label><input type="text" id="al-code" class="input" value="${esc(d.meta.code)}"/></div>
              <div class="field">
                <label>警示條件</label>
                <select id="al-cond" class="input">
                  <option value="above">收盤高於目標價</option>
                  <option value="below">收盤低於防守價</option>
                </select>
              </div>
              <div class="field"><label>價位（元）</label><input type="number" id="al-price" class="input" value="${d.quote.close || 100}" step="0.5"/></div>
              <div class="field"><button type="button" class="btn-primary" id="al-add-btn" style="height:38px;">+ 新增警示</button></div>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>標的</th><th>條件</th><th>狀態</th><th>操作</th></tr></thead>
                <tbody>
                  ${
                    alerts.length
                      ? alerts
                          .map(
                            (a, idx) => `<tr>
                              <td><strong>${esc(a.code)}</strong></td>
                              <td>${a.cond === "above" ? "高於" : "低於"} ${fmtNum(a.price, 2)} 元</td>
                              <td><span class="badge badge-blue">監控中</span></td>
                              <td><button class="btn-ghost btn-xs" data-al-rm="${idx}">刪除</button></td>
                            </tr>`
                          )
                          .join("")
                      : `<tr><td colspan="4" class="text-muted">尚未設定持倉警示。</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      bindHeaderEvents(root, d);
      mountAutocomplete(root.querySelector("#wl-ac-slot"), {
        placeholder: "輸入股號或名稱加入共用自選股",
        buttonLabel: "+ 加入自選",
        clearOnSelect: true,
        onSelect: (it) => {
          if (!isInWatchlist(it.code)) toggleWatchlist(it);
          draw();
        },
      });
      root.querySelectorAll("[data-wl-go]").forEach((b) => b.addEventListener("click", () => window.AppRouter.openStock(b.dataset.wlGo, "stock-overview")));
      root.querySelectorAll("[data-wl-etf]").forEach((b) => b.addEventListener("click", () => window.AppRouter.go("etf-detail", { code: b.dataset.wlEtf })));
      root.querySelectorAll("[data-wl-rm]").forEach((b) => {
        b.addEventListener("click", () => {
          const it = wl.find((x) => x.code === b.dataset.wlRm);
          if (it) toggleWatchlist(it);
          draw();
        });
      });
      root.querySelector("#al-add-btn").addEventListener("click", () => {
        const list = getAlerts();
        list.unshift({
          code: root.querySelector("#al-code").value.trim().toUpperCase() || d.meta.code,
          cond: root.querySelector("#al-cond").value,
          price: Number(root.querySelector("#al-price").value) || 0,
        });
        saveAlerts(list);
        toast("已新增持倉警示");
        draw();
      });
      root.querySelectorAll("[data-al-rm]").forEach((b) => {
        b.addEventListener("click", () => {
          const list = getAlerts();
          list.splice(Number(b.dataset.alRm), 1);
          saveAlerts(list);
          draw();
        });
      });
    }
    draw();
  }

  // ============================================================
  // 9. 任務報告（下載 PNG / CSV / 離線 HTML）＋ 相關新聞 (stock-report)
  // ============================================================
  async function renderReportNews(root, code) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>組裝任務報告與相關新聞…</p></div>`;
    const d = await fetchAnalysis(code || currentCode);

    root.innerHTML = `
      ${renderHeader(d, "stock-report")}
      <div class="card" style="margin-bottom:14px;">
        <div class="card-title-row">
          <h2 class="card-title">個股 AI 任務報告匯出（含息口徑・附資料日期與來源）</h2>
          <div class="pill-row">
            <button type="button" class="btn-primary btn-sm" id="exp-png">⇩ 下載 PNG 圖卡</button>
            <button type="button" class="btn-outline btn-sm" id="exp-csv">⇩ 下載 CSV 報表</button>
            <button type="button" class="btn-outline btn-sm" id="exp-html">⇩ 下載離線 HTML 報告</button>
          </div>
        </div>
        <div class="notice-box">
          報告內含：基本報價、含息總報酬（1M/3M/1Y）、技術指標（MA/KD/RSI/MACD）、v1.4 基本面三項與估值結論、三大法人與集保千張大戶、四維透明規則評分，以及資料日期（${esc(d.meta.data_date)}）與非投資建議聲明。
        </div>
        <div class="chart-box"><canvas id="rep-preview-canvas"></canvas></div>
      </div>

      <div class="card">
        <div class="card-title-row"><h2 class="card-title">相關新聞列表（${d.news.length} 則）</h2><span class="card-sub">來源：FinMind 財經新聞聚合</span></div>
        ${
          d.news.length
            ? d.news
                .map(
                  (n) => `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                    <a href="${esc(n.link || "#")}" target="_blank" rel="noopener" style="font-weight:700;color:var(--primary-dark);text-decoration:none;">${esc(n.title)}</a>
                    <div class="text-muted" style="font-size:12px;margin-top:2px;">${esc(n.source)}｜${esc(n.date)}</div>
                  </div>`
                )
                .join("")
            : `<div class="text-muted" style="padding:16px 0;">目前查無近 30 日相關新聞（或公開 API 額度受限）。</div>`
        }
      </div>
    `;
    bindHeaderEvents(root, d);

    // Render shareable report PNG card on canvas
    const cv = root.querySelector("#rep-preview-canvas");
    const ctx = cv.getContext("2d");
    const W = 820, H = 340;
    cv.width = W; cv.height = H;
    cv.style.maxWidth = "100%"; cv.style.height = "auto";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#1e3a8a";
    ctx.fillRect(0, 0, W, 68);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 22px Noto Sans TC, sans-serif";
    ctx.fillText(`股海萬事通 v1.5 任務報告｜${d.meta.code} ${d.meta.name}`, 24, 34);
    ctx.font = "13px Noto Sans TC, sans-serif";
    ctx.fillStyle = "#dbeafe";
    ctx.fillText(`資料日期：${d.meta.data_date}｜含息還原口徑｜透明規則評分（僅供參考，非投資建議）`, 24, 56);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 28px Inter, sans-serif";
    ctx.fillText(`收盤 ${fmtNum(d.quote.close, 2)}  (${fmtSigned(d.quote.change_pct, 2, "%")})`, 24, 114);
    ctx.font = "14px Noto Sans TC, sans-serif";
    ctx.fillStyle = "#334155";
    const lines = [
      `含息報酬：近1月 ${fmtSigned(d.total_returns?.ret_1m, 1, "%")} ｜ 近3月 ${fmtSigned(d.total_returns?.ret_3m, 1, "%")} ｜ 近1年 ${fmtSigned(d.total_returns?.ret_1y, 1, "%")}`,
      `透明規則綜合評分：${d.ai_score.total_score} 分 — ${d.ai_score.tier}`,
      `基本面 (v1.4)：FCF ${d.fundamentals?.fcf_billion != null ? fmtNum(d.fundamentals.fcf_billion, 1, " 億") : "無資料"} ｜ 負債比 ${d.fundamentals?.debt_ratio != null ? fmtNum(d.fundamentals.debt_ratio, 1, "%") : "無資料"} ｜ 5年營收CAGR ${d.fundamentals?.rev_cagr_5y != null ? fmtSigned(d.fundamentals.rev_cagr_5y, 1, "%") : "無資料"}`,
      `估值判斷：${d.fundamentals?.valuation_tag || "無資料"} ｜ 三大法人當日：${d.insti_today ? fmtSigned(d.insti_today.total_lots, 0, " 張") : "無資料"}`,
      `集保千張大戶：${d.tdcc?.whales_1000_pct != null ? fmtNum(d.tdcc.whales_1000_pct, 1, "%") : "無資料"} ｜ 年化波動率：${fmtNum(d.indicators?.latest?.ann_vol_pct, 1, "%")}`,
    ];
    lines.forEach((ln, idx) => ctx.fillText(ln, 24, 154 + idx * 30));
    ctx.fillStyle = "#64748b";
    ctx.font = "11.5px Noto Sans TC, sans-serif";
    ctx.fillText("來源：TWSE／TPEx／TDCC／FinMind／Yahoo Finance 含息還原。本報告僅供資訊參考，絕非買賣建議。", 24, 322);

    function triggerDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    root.querySelector("#exp-png").addEventListener("click", () => {
      cv.toBlob((blob) => triggerDownload(blob, `股海萬事通_${d.meta.code}_${d.meta.data_date}.png`));
      toast("已下載 PNG 任務報告圖卡");
    });

    root.querySelector("#exp-csv").addEventListener("click", () => {
      const rows = [
        ["欄位", "數值", "備註"],
        ["代號", d.meta.code, d.meta.market],
        ["名稱", d.meta.name, d.meta.sector],
        ["資料日期", d.meta.data_date, "盤後更新"],
        ["收盤價", d.quote.close, "元"],
        ["近1年含息報酬(%)", d.total_returns?.ret_1y ?? "無資料", "Yahoo含息還原"],
        ["透明規則總分", d.ai_score.total_score, d.ai_score.tier],
        ["自由現金流(億)", d.fundamentals?.fcf_billion ?? "無資料", d.fundamentals?.source || ""],
        ["負債比(%)", d.fundamentals?.debt_ratio ?? "無資料", ""],
        ["5年營收CAGR(%)", d.fundamentals?.rev_cagr_5y ?? "無資料", ""],
        ["估值結論", d.fundamentals?.valuation_verdict ?? "無資料", "僅供參考"],
      ];
      const csv = "\uFEFF" + rows.map((r) => r.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
      triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `股海萬事通_${d.meta.code}_${d.meta.data_date}.csv`);
      toast("已下載 CSV 報表");
    });

    root.querySelector("#exp-html").addEventListener("click", () => {
      const htmlStr = `<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8"/><title>股海萬事通 離線報告 ${esc(d.meta.code)}</title><style>body{font-family:sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#0f172a;line-height:1.6}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}th{background:#f1f5f9}.warn{background:#fffbeb;border:1px solid #fde68a;padding:10px;border-radius:8px;font-size:13px}</style></head><body><h1>股海萬事通 v1.5 離線任務報告 — ${esc(d.meta.code)} ${esc(d.meta.name)}</h1><p>資料日期：${esc(d.meta.data_date)}｜口徑：含息還原報酬｜來源：證交所／櫃買／集保／FinMind／Yahoo Finance</p><div class="warn">${esc(d.ai_score.disclaimer)}</div><h2>核心指標</h2><table><tr><th>收盤價</th><td>${fmtNum(d.quote.close, 2)} (${fmtSigned(d.quote.change_pct, 2, "%")})</td><th>近 1 年含息報酬</th><td>${fmtSigned(d.total_returns?.ret_1y, 2, "%")}</td></tr><tr><th>透明規則評分</th><td>${d.ai_score.total_score}（${esc(d.ai_score.tier)}）</td><th>估值判斷</th><td>${esc(d.fundamentals?.valuation_tag || "無資料")}</td></tr><tr><th>自由現金流</th><td>${d.fundamentals?.fcf_billion != null ? fmtNum(d.fundamentals.fcf_billion, 2, " 億") : "無資料"}</td><th>負債比</th><td>${d.fundamentals?.debt_ratio != null ? fmtNum(d.fundamentals.debt_ratio, 2, "%") : "無資料"}</td></tr><tr><th>近 5 年營收 CAGR</th><td>${d.fundamentals?.rev_cagr_5y != null ? fmtSigned(d.fundamentals.rev_cagr_5y, 2, "%") : "無資料"}</td><th>集保千張大戶</th><td>${d.tdcc?.whales_1000_pct != null ? fmtNum(d.tdcc.whales_1000_pct, 2, "%") : "無資料"}</td></tr></table><h2>基本面估值說明</h2><p>${esc(d.fundamentals?.valuation_verdict || "")}</p><h2>透明規則評分明細</h2><ul>${d.ai_score.dimensions.map((x) => `<li><strong>${esc(x.name)} (${x.score}分，權重${esc(x.weight)})</strong>：${esc(x.reasons.join("；"))}</li>`).join("")}</ul></body></html>`;
      triggerDownload(new Blob([htmlStr], { type: "text/html;charset=utf-8" }), `股海萬事通_${d.meta.code}_${d.meta.data_date}_離線報告.html`);
      toast("已下載離線 HTML 完整報告");
    });
  }

  return {
    getCurrentCode: () => currentCode,
    clearCache,
    renderOverview,
    renderKline,
    renderChips,
    renderFundamentals,
    renderAI,
    renderCompareBacktest,
    renderIndustry,
    renderWatchlistAlerts,
    renderReportNews,
  };
})();
