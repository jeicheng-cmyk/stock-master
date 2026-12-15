/* ============================================================
   股海萬事通 v1.5 — ETF 模組視圖 (views_etf.js)
   包含：
   1. ETF 分類方格牆（全市場 ~376 檔、標檔數、單點進乾淨分類頁 / 疊加取交集、個股入口按鈕）
   2. 嚴格分類頁（上方只留回首頁按鈕與分類標題，下面直接是方格，絕無搜尋與篩選列；詳情返回回到分類頁）
   3. ETF 詳情頁（基本資料、淨值歷史累積標示、折溢價、費用誠實區分管理費與總費用率、
      前十大持股＋行業＋快照進出紀錄、法人、集保千張大戶、配息與填息、一鍵跳 AI 分析與加入比較）
   4. ETF 比較（v1.1 + v1.4 白話重疊結論、前十大重疊矩陣、共同 vs 獨有持股圖、含息基準100走勢）
   5. 配息行事曆（v1.1 60日已公告＋歷史推估標示＋填息紀錄＋月現金流組合試算）
   ============================================================ */

window.ViewsETF = (() => {
  const { get, esc, fmtNum, fmtInt, fmtSigned, signClass, isInWatchlist, toggleWatchlist, toast, mountAutocomplete } = window.AppAPI;

  let stackedTags = [];
  let lastCategoryState = null; // { tags: [...], title: "...", newOnly: false }
  let compareCodes = ["0050", "006208"];

  // ============================================================
  // 1. ETF 分類方格牆 (etf-wall)
  // ============================================================
  async function renderWall(root) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入全台上市櫃 ETF 分類牆…</p></div>`;
    const wall = await get("/api/etfs/wall");

    const drawTile = (t) => {
      const active = stackedTags.includes(t.tag);
      return `
        <button type="button" class="cat-tile ${active ? "stacked" : ""}" data-tag="${esc(t.tag)}">
          <span class="cat-tile-name">${esc(t.tag)}</span>
          <span class="cat-tile-cnt">${t.count}</span>
        </button>
      `;
    };

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">ETF 分類方格牆（全台 ${wall.total_count} 檔上市＋上櫃）</h1>
          <p class="page-subtitle">依名稱與追蹤指數多標籤判定、不硬分。點方格直接進入分類頁，或開啟「疊加取交集」同時篩選多個條件。</p>
        </div>
        <div class="pill-row">
          <button type="button" class="btn-outline btn-sm" id="btn-toggle-stack-mode">
            ${stackedTags.length ? "✓ 疊加模式中" : "+ 疊加取交集"}
          </button>
          <button type="button" class="btn-outline btn-sm" id="btn-etf-all">看全部 ${wall.total_count} 檔</button>
          ${wall.new_listings_count ? `<button type="button" class="btn-outline btn-sm" id="btn-etf-new"><span class="badge badge-new" style="margin-right:4px;">新上市</span>${wall.new_listings_count} 檔</button>` : ""}
          <button type="button" class="btn-primary btn-sm" id="btn-wall-to-stock">個股 AI 分析・技術面 →</button>
        </div>
      </div>

      <div id="stack-bar-slot"></div>

      <div class="notice-box notice-info">
        資料日期：<strong>${esc(wall.data_date || "--")}</strong>（盤後更新・今日資料約晚間 18:30 後換上；新上市 ETF 自動加入並標「新上市」，下市自動移除）。
      </div>

      <div class="wall-section">
        <h2 class="wall-section-title">市場與類型</h2>
        <div class="tile-grid">${wall.market_type.map(drawTile).join("")}</div>
      </div>

      <div class="wall-section">
        <h2 class="wall-section-title">投資方向與主題（多標籤）</h2>
        <div class="tile-grid">${wall.themes.map(drawTile).join("")}</div>
      </div>

      <div class="wall-section">
        <h2 class="wall-section-title">進階細分（配息頻率、殖利率、規模、費用率、含息漲跌、含積量、債券年期與發行公司）</h2>
        ${wall.advanced_groups
          .filter((g) => g.tags && g.tags.length)
          .map(
            (g) => `
            <div style="margin-bottom:14px;">
              <div style="font-size:12.5px;font-weight:700;color:var(--ink-muted);margin-bottom:6px;">${esc(g.group)}</div>
              <div class="tile-grid">${g.tags.map(drawTile).join("")}</div>
            </div>
          `
          )
          .join("")}
      </div>
    `;

    let stackMode = stackedTags.length > 0;
    const stackSlot = root.querySelector("#stack-bar-slot");
    const stackToggleBtn = root.querySelector("#btn-toggle-stack-mode");

    async function updateStackBar() {
      stackToggleBtn.textContent = stackMode ? "✓ 疊加模式（點方格多選）" : "+ 疊加取交集";
      stackToggleBtn.classList.toggle("btn-primary", stackMode);
      stackToggleBtn.classList.toggle("btn-outline", !stackMode);
      root.querySelectorAll(".cat-tile").forEach((el) => {
        el.classList.toggle("stacked", stackedTags.includes(el.dataset.tag));
      });
      if (!stackMode && !stackedTags.length) {
        stackSlot.innerHTML = "";
        return;
      }
      let interCount = "...";
      if (stackedTags.length) {
        try {
          const r = await get(`/api/etfs/list?tags=${encodeURIComponent(stackedTags.join(","))}`);
          interCount = `${r.count} 檔符合交集`;
        } catch (_) {
          interCount = "";
        }
      }
      stackSlot.innerHTML = `
        <div class="stack-bar">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>已疊加條件：</strong>
            ${stackedTags.length ? stackedTags.map((t) => `<span class="badge" style="background:rgba(255,255,255,0.2);color:#fff;">${esc(t)}</span>`).join("") : `<span style="opacity:0.85;">請點擊下方任意多個分類方格</span>`}
            ${stackedTags.length ? `<span style="font-weight:700;margin-left:6px;">→ ${interCount}</span>` : ""}
          </div>
          <div class="pill-row">
            ${stackedTags.length ? `<button type="button" class="btn-sm" style="background:#fff;color:#1e3a8a;" id="btn-go-stack">查看交集清單 →</button>` : ""}
            <button type="button" class="btn-sm" style="background:rgba(255,255,255,0.16);color:#fff;" id="btn-clear-stack">清除</button>
          </div>
        </div>
      `;
      const goBtn = stackSlot.querySelector("#btn-go-stack");
      if (goBtn) {
        goBtn.addEventListener("click", () => {
          const tagsCopy = [...stackedTags];
          openCategory({ tags: tagsCopy, title: tagsCopy.join(" ＋ "), newOnly: false });
        });
      }
      stackSlot.querySelector("#btn-clear-stack").addEventListener("click", () => {
        stackedTags = [];
        stackMode = false;
        updateStackBar();
      });
    }

    stackToggleBtn.addEventListener("click", () => {
      stackMode = !stackMode;
      if (!stackMode) stackedTags = [];
      updateStackBar();
    });

    root.querySelector("#btn-etf-all").addEventListener("click", () => {
      openCategory({ tags: [], title: `全部上市＋上櫃 ETF（${wall.total_count} 檔）`, newOnly: false });
    });

    const newBtn = root.querySelector("#btn-etf-new");
    if (newBtn) {
      newBtn.addEventListener("click", () => {
        openCategory({ tags: [], title: "新上市 ETF", newOnly: true });
      });
    }

    root.querySelector("#btn-wall-to-stock").addEventListener("click", () => {
      window.AppRouter.go("stock-overview");
    });

    root.querySelectorAll(".cat-tile").forEach((el) => {
      el.addEventListener("click", () => {
        const tag = el.dataset.tag;
        if (stackMode) {
          if (stackedTags.includes(tag)) stackedTags = stackedTags.filter((x) => x !== tag);
          else stackedTags.push(tag);
          updateStackBar();
        } else {
          openCategory({ tags: [tag], title: tag, newOnly: false });
        }
      });
    });

    if (stackMode) updateStackBar();
  }

  function openCategory(state) {
    lastCategoryState = state;
    window.AppRouter.go("etf-category", state);
  }

  // ============================================================
  // 2. 嚴格分類頁 (etf-category)
  // 規則：上方只留回首頁按鈕與分類標題，下面直接是方格，不要搜尋與篩選列！
  // ============================================================
  async function renderCategory(root, params) {
    const state = params || lastCategoryState || { tags: [], title: "全部 ETF", newOnly: false };
    lastCategoryState = state;
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入「${esc(state.title)}」分類…</p></div>`;

    const qs = new URLSearchParams();
    if (state.tags && state.tags.length) qs.set("tags", state.tags.join(","));
    if (state.newOnly) qs.set("new_only", "true");
    const data = await get(`/api/etfs/list?${qs.toString()}`);

    root.innerHTML = `
      <div class="cat-page-header" id="etf-category-header">
        <button type="button" class="btn-outline btn-sm" id="btn-cat-back-home">← 回首頁</button>
        <h1 class="page-title" style="margin:0;">${esc(state.title)}（${data.count} 檔）</h1>
      </div>

      ${
        data.items.length
          ? `<div class="etf-card-grid">
              ${data.items
                .map((e) => {
                  const sc = signClass(e.change_pct);
                  return `
                    <div class="etf-card" data-etf-code="${esc(e.code)}">
                      <div class="etf-card-top">
                        <div>
                          <div style="display:flex;align-items:center;gap:6px;">
                            <span class="etf-card-code">${esc(e.code)}</span>
                            <span class="badge badge-gray">${esc(e.market)}</span>
                            ${e.is_new_listing ? `<span class="badge badge-new">新上市</span>` : ""}
                          </div>
                          <div class="etf-card-name">${esc(e.name)}</div>
                        </div>
                        <div class="etf-card-price">
                          <div style="font-size:16px;font-weight:700;">${fmtNum(e.close, 2)}</div>
                          <div class="${sc}" style="font-size:12px;font-weight:600;">${fmtSigned(e.change_pct, 2, "%")}</div>
                        </div>
                      </div>
                      <div class="etf-card-metrics">
                        <div><div class="text-muted">規模(億)</div><strong class="num">${e.aum_billion != null ? fmtNum(e.aum_billion, 1) : "無資料"}</strong></div>
                        <div><div class="text-muted">殖利率</div><strong class="num">${e.dividend_yield != null ? fmtNum(e.dividend_yield, 2, "%") : "無資料"}</strong></div>
                        <div><div class="text-muted">近1年含息</div><strong class="num ${signClass(e.ret_1y)}">${e.ret_1y != null ? fmtSigned(e.ret_1y, 1, "%") : "無資料"}</strong></div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>`
          : `<div class="card text-muted" style="text-align:center;padding:36px;">目前沒有同時符合所有條件的 ETF。</div>`
      }
    `;

    root.querySelector("#btn-cat-back-home").addEventListener("click", () => {
      window.AppRouter.go("etf-wall");
    });

    root.querySelectorAll(".etf-card").forEach((el) => {
      el.addEventListener("click", () => {
        window.AppRouter.go("etf-detail", { code: el.dataset.etfCode, fromCategory: state });
      });
    });
  }

  // ============================================================
  // 3. ETF 詳情頁 (etf-detail)
  // 詳情返回回到分類頁；一鍵跳個股 AI 分析、加入比較、加自選股
  // ============================================================
  async function renderDetail(root, params) {
    const code = (params && params.code) || "0050";
    const fromCat = params && params.fromCategory ? params.fromCategory : lastCategoryState;
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入 ${esc(code)} 完整盤後資料與前十大成分股…</p></div>`;

    const data = await get(`/api/etfs/${encodeURIComponent(code)}`);
    const e = data.etf;
    const hd = data.holdings || {};
    const holdings = hd.holdings || [];
    const sectors = hd.sectors || [];
    const diffLog = hd.diff_log || [];
    const fillRecs = data.fill_records || [];
    const inWL = isInWatchlist(e.code);

    root.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <button type="button" class="btn-outline btn-sm" id="btn-etf-detail-back">
          ${fromCat ? `← 返回「${esc(fromCat.title)}」分類頁` : "← 返回 ETF 分類牆"}
        </button>
        <div class="pill-row">
          <button type="button" class="btn-outline btn-sm" id="btn-etf-wl">${inWL ? "★ 已在自選" : "☆ 加自選股"}</button>
          <button type="button" class="btn-outline btn-sm" id="btn-etf-add-cmp">⇄ 加入 ETF 比較</button>
          <button type="button" class="btn-primary btn-sm" id="btn-etf-to-ai">跳轉個股 AI 分析 →</button>
        </div>
      </div>

      <div class="stock-sticky-header">
        <div>
          <div class="stock-title-main">
            <span class="stock-code-big">${esc(e.code)}</span>
            <span class="stock-name-big">${esc(e.name)}</span>
            <span class="badge badge-blue">${esc(e.market)} ETF</span>
            ${e.is_new_listing ? `<span class="badge badge-new">新上市</span>` : ""}
          </div>
          <div class="text-muted" style="font-size:12.5px;margin-top:4px;">
            ${esc(e.full_name || "")}｜追蹤指數：<strong>${esc(e.tracking_index || "無資料")}</strong>｜資料日期：<strong>${esc(e.data_date || "--")}</strong>
          </div>
        </div>
        <div style="text-align:right;">
          <div class="stock-price-big ${signClass(e.change_pct)}">${fmtNum(e.close, 2)}</div>
          <div class="${signClass(e.change_pct)}" style="font-weight:700;font-size:13.5px;">
            ${fmtSigned(e.change, 2)}（${fmtSigned(e.change_pct, 2, "%")}）
          </div>
        </div>
      </div>

      <!-- KPI Strip -->
      <div class="grid-4" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">盤後淨值與折溢價</div>
          <div class="kpi-val">${fmtNum(e.nav, 2)} <span style="font-size:13px;" class="${signClass(e.premium_discount_pct)}">(${fmtSigned(e.premium_discount_pct, 2, "%")})</span></div>
          <div class="kpi-sub">日淨值變化：${fmtSigned(e.nav_change, 2)}（${fmtSigned(e.nav_change_pct, 2, "%")}）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">基金規模／成交量</div>
          <div class="kpi-val">${e.aum_billion != null ? fmtNum(e.aum_billion, 1, " 億") : "無資料"}</div>
          <div class="kpi-sub">日成交量：${fmtInt(e.volume_lots, " 張")}｜成立：${esc(e.inception_date || "無資料")}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">費用率（誠實分列）</div>
          <div class="kpi-val">${e.ter != null ? fmtNum(e.ter, 2, "%") : "無資料"} <span style="font-size:11.5px;font-weight:500;color:var(--ink-muted);">總費用率</span></div>
          <div class="kpi-sub">管理費(經理費)另列：${e.mgmt_fee != null ? fmtNum(e.mgmt_fee, 2, "%") : "無資料"}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">配息頻率與近 12 月殖利率</div>
          <div class="kpi-val">${e.dividend_yield != null ? fmtNum(e.dividend_yield, 2, "%") : "無資料"}</div>
          <div class="kpi-sub">${esc(e.dividend_freq || "見公開說明書")}｜近12月合計：${e.dividend_12m != null ? fmtNum(e.dividend_12m, 2, " 元") : "無資料"}</div>
        </div>
      </div>

      <!-- Total Return Strip -->
      <div class="card" style="margin-bottom:14px;">
        <div class="card-title-row">
          <h2 class="card-title">含息總報酬表現（配息再投入＋分割還原）</h2>
          <span class="card-sub">來源：${esc(e.ret_source || "無資料")}｜資料日期：${esc(e.data_date || "--")}</span>
        </div>
        <div class="grid-5">
          ${[
            ["近 1 月含息", e.ret_1m],
            ["近 3 月含息", e.ret_3m],
            ["近 1 年含息", e.ret_1y],
            ["近 3 年含息", e.ret_3y],
            ["近 5 年含息", e.ret_5y],
          ]
            .map(
              ([lbl, val]) => `
              <div class="kpi-card">
                <div class="kpi-label">${lbl}</div>
                <div class="kpi-val ${signClass(val)}" style="font-size:18px;">${val != null ? fmtSigned(val, 2, "%") : "無資料"}</div>
              </div>
            `
            )
            .join("")}
        </div>
        ${data.splits && data.splits.length ? `<div class="text-muted" style="font-size:12px;margin-top:8px;">※ 已自動納入分割還原紀錄：${data.splits.map((s) => `${s.date}（${s.ratio}）`).join("、")}</div>` : ""}
      </div>

      <div class="grid-2" style="margin-bottom:14px;">
        <!-- Price / Total Return Chart -->
        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">含息還原走勢圖（近 1 年）</h2>
            <span class="card-sub">Yahoo Finance 含息還原</span>
          </div>
          <div class="chart-box"><canvas id="etf-detail-price-canvas"></canvas></div>
          <div class="text-muted" style="font-size:11.5px;margin-top:6px;">
            ${esc(data.nav_history?.note || "")}（目前已累積 ${data.nav_history?.records?.length || 0} 日淨值快照）。
          </div>
        </div>

        <!-- Basic Info + Institutional + TDCC Whales -->
        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">基本資料、三大法人與集保千張大戶</h2>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <tbody>
                <tr><td class="text-muted">發行公司／經理人</td><td>${esc(e.issuer || "無資料")} ／ ${esc(e.manager || "無資料")}</td></tr>
                <tr><td class="text-muted">保管機構</td><td>${esc(e.custodian || "無資料")}</td></tr>
                <tr><td class="text-muted">年度總費用率 (SITCA)</td><td><strong>${e.ter != null ? fmtNum(e.ter, 2, "%") : "無資料"}</strong>（管理費另列：${e.mgmt_fee != null ? fmtNum(e.mgmt_fee, 2, "%") : "無資料"}）</td></tr>
                <tr><td class="text-muted">三大法人當日買賣超</td><td>${
                  e.insti
                    ? `<span class="${signClass(e.insti.total_lots)}"><strong>${fmtSigned(e.insti.total_lots, 0, " 張")}</strong></span>（外資 ${fmtSigned(e.insti.foreign_lots, 0)}／投信 ${fmtSigned(e.insti.trust_lots, 0)}／自營 ${fmtSigned(e.insti.dealer_lots, 0)}）`
                    : "無資料"
                }</td></tr>
                <tr><td class="text-muted">集保千張大戶動向</td><td>${
                  e.tdcc
                    ? `千張大戶 <strong>${fmtInt(e.tdcc.whales_1000_holders, " 人")}</strong>，占集保比例 <strong>${fmtNum(e.tdcc.whales_1000_pct, 2, "%")}</strong>（總受益人數 ${fmtInt(e.tdcc.total_holders, " 人")}，資料日 ${esc(e.tdcc.date || "--")}）`
                    : "無資料"
                }</td></tr>
                <tr><td class="text-muted">近 1 年波動／最大回撤</td><td>年化波動 ${e.volatility_1y != null ? fmtNum(e.volatility_1y, 1, "%") : "無資料"} ／ 最大回撤 ${e.mdd_1y != null ? fmtNum(e.mdd_1y, 1, "%") : "無資料"}</td></tr>
              </tbody>
            </table>
          </div>
          <div class="text-muted" style="font-size:11.5px;margin-top:8px;">${esc(data.fee_note)}</div>
        </div>
      </div>

      <!-- Top-10 Holdings + Sector + Snapshot Diff -->
      <div class="grid-2" style="margin-bottom:14px;">
        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">前十大成分股與行業分類</h2>
            <span class="badge badge-warn">僅前十大成分股</span>
          </div>
          ${
            holdings.length
              ? `<div class="table-wrap"><table class="data-table">
                  <thead><tr><th>#</th><th>成分股</th><th>行業類別</th><th class="num">權重</th></tr></thead>
                  <tbody>
                    ${holdings
                      .map(
                        (h, i) => `
                        <tr>
                          <td class="num text-muted">${i + 1}</td>
                          <td><strong>${esc(h.code ? `${h.code} ` : "")}${esc(h.name)}</strong></td>
                          <td><span class="badge badge-gray">${esc(h.sector || "其他")}</span></td>
                          <td class="num"><strong>${fmtNum(h.weight, 2, "%")}</strong></td>
                        </tr>
                      `
                      )
                      .join("")}
                  </tbody>
                </table></div>`
              : `<div class="text-muted" style="padding:18px 0;">此 ETF（如期貨／槓反／債券或新上市）目前無公開前十大成分股明細。</div>`
          }
          <div class="text-muted" style="font-size:11.5px;margin-top:8px;">
            ※ 成分股僅揭露前十大（合計 ${fmtNum(e.top10_weight_sum, 1, "%")}），來源：${esc(hd.source || "MoneyDJ")}（資料日 ${esc(hd.holdings_date || "--")}）。
          </div>
        </div>

        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">行業分布與成分股進出紀錄</h2>
            <span class="badge badge-warn">僅前十大快照比對</span>
          </div>
          ${
            sectors.length
              ? sectors
                  .slice(0, 8)
                  .map(
                    (s) => `
                    <div class="hbar-row">
                      <span class="hbar-label">${esc(s.sector)}</span>
                      <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(100, s.weight)}%"></div></div>
                      <span class="hbar-val">${fmtNum(s.weight, 1, "%")}</span>
                    </div>
                  `
                  )
                  .join("")
              : `<div class="text-muted" style="margin-bottom:12px;">無產業權重分布資料</div>`
          }
          <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:12px;">
            <div style="font-size:13px;font-weight:700;margin-bottom:6px;">前十大成分股進出紀錄（每日快照比對）</div>
            ${
              diffLog.length
                ? diffLog
                    .map(
                      (d) => `<div style="font-size:12.5px;margin-bottom:4px;"><strong>${esc(d.date)}</strong>：${d.added?.length ? `新進 <span class="text-up">${esc(d.added.join("、"))}</span>` : ""} ${d.removed?.length ? `移出 <span class="text-down">${esc(d.removed.join("、"))}</span>` : ""}</div>`
                    )
                    .join("")
                : `<div class="text-muted" style="font-size:12.5px;">自建置日起每日比對前十大持股快照，目前尚未偵測到前十大進出異動（此紀錄僅比對前十大，非全持股異動）。</div>`
            }
          </div>
        </div>
      </div>

      <!-- Dividend & Fill-Dividend Records -->
      <div class="card">
        <div class="card-title-row">
          <h2 class="card-title">歷史配息與填息紀錄</h2>
          <span class="card-sub">Yahoo Finance 除息事件（分割還原後金額）</span>
        </div>
        ${
          fillRecs.length
            ? `<div class="table-wrap"><table class="data-table">
                <thead><tr><th>除息日</th><th class="num">配息金額(元)</th><th class="num">除息前收盤</th><th class="num">單次配息率</th><th>填息狀態</th><th class="num">填息交易日數</th></tr></thead>
                <tbody>
                  ${fillRecs
                    .slice(0, 12)
                    .map(
                      (r) => `
                      <tr>
                        <td class="num">${esc(r.ex_date)}</td>
                        <td class="num"><strong>${fmtNum(r.amount, 3)}</strong></td>
                        <td class="num">${fmtNum(r.pre_close, 2)}</td>
                        <td class="num">${r.single_yield_pct != null ? fmtNum(r.single_yield_pct, 2, "%") : "--"}</td>
                        <td><span class="badge ${r.filled ? "badge-down" : "badge-warn"}">${r.filled ? "已填息" : "尚未填息"}</span></td>
                        <td class="num">${r.filled ? `${r.fill_trading_days} 天（${esc(r.fill_date)}）` : "尚未回到除息前價位"}</td>
                      </tr>
                    `
                    )
                    .join("")}
                </tbody>
              </table></div>`
            : `<div class="text-muted" style="padding:14px 0;">此 ETF 無配息紀錄或屬不配息標的。</div>`
        }
      </div>
    `;

    // Draw price chart
    const bars = data.price_history || [];
    if (bars.length) {
      const c = root.querySelector("#etf-detail-price-canvas");
      window.AppCharts.drawMultiLine(
        c,
        bars.map((b) => b.date),
        [{ label: `${e.code} 含息還原價`, values: bars.map((b) => b.adj_close || b.close), color: "#1d4ed8" }],
        { height: 220, fillFirst: true }
      );
    }

    // Bind buttons
    root.querySelector("#btn-etf-detail-back").addEventListener("click", () => {
      if (fromCat) window.AppRouter.go("etf-category", fromCat);
      else window.AppRouter.go("etf-wall");
    });

    root.querySelector("#btn-etf-wl").addEventListener("click", (ev) => {
      const added = toggleWatchlist({ code: e.code, name: e.name, type: "ETF" });
      ev.currentTarget.textContent = added ? "★ 已在自選" : "☆ 加自選股";
    });

    root.querySelector("#btn-etf-add-cmp").addEventListener("click", () => {
      if (!compareCodes.includes(e.code)) {
        if (compareCodes.length >= 5) compareCodes.shift();
        compareCodes.push(e.code);
      }
      toast(`已加入比較清單（目前：${compareCodes.join("、")}）`);
      window.AppRouter.go("etf-compare");
    });

    root.querySelector("#btn-etf-to-ai").addEventListener("click", () => {
      window.AppRouter.openStock(e.code, "stock-overview");
    });
  }

  // ============================================================
  // 4. ETF 比較 (etf-compare: v1.1 + v1.4 白話重疊結論與共同/獨有圖)
  // ============================================================
  async function renderCompare(root) {
    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">ETF 比較（2–5 檔深度並排＋前十大重疊分析）</h1>
          <p class="page-subtitle">並排比較費用率、規模、配息、含息總報酬、波動與前十大持股重疊，幫你看懂「這兩檔是不是買到同一批股票」。</p>
        </div>
        <div class="pill-row">
          <button type="button" class="btn-outline btn-sm" id="cmp-preset-50">0050 vs 006208</button>
          <button type="button" class="btn-outline btn-sm" id="cmp-preset-div">0056 vs 00878 vs 00919</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <div style="flex:1;min-width:240px;max-width:380px;" id="cmp-ac-slot"></div>
          <div class="pill-row" id="cmp-chips"></div>
        </div>
      </div>

      <div id="cmp-result"></div>
    `;

    const chipsEl = root.querySelector("#cmp-chips");
    const resEl = root.querySelector("#cmp-result");

    mountAutocomplete(root.querySelector("#cmp-ac-slot"), {
      placeholder: "輸入 ETF 代號或名稱加入比較（如 0050、台灣50）",
      onlyEtf: true,
      buttonLabel: "+ 加入",
      clearOnSelect: true,
      onSelect: (it) => {
        if (compareCodes.includes(it.code)) { toast(`${it.code} 已在比較清單中`); return; }
        if (compareCodes.length >= 5) { toast("最多同時比較 5 檔 ETF"); return; }
        compareCodes.push(it.code);
        drawChipsAndRun();
      },
    });

    root.querySelector("#cmp-preset-50").addEventListener("click", () => {
      compareCodes = ["0050", "006208"];
      drawChipsAndRun();
    });
    root.querySelector("#cmp-preset-div").addEventListener("click", () => {
      compareCodes = ["0056", "00878", "00919"];
      drawChipsAndRun();
    });

    async function drawChipsAndRun() {
      chipsEl.innerHTML = compareCodes
        .map(
          (c) => `<span class="badge badge-blue" style="padding:5px 10px;font-size:13px;gap:6px;">${esc(c)} <button type="button" data-rm="${esc(c)}" style="border:none;background:none;cursor:pointer;color:inherit;font-weight:700;">×</button></span>`
        )
        .join("");
      chipsEl.querySelectorAll("[data-rm]").forEach((btn) => {
        btn.addEventListener("click", () => {
          compareCodes = compareCodes.filter((x) => x !== btn.dataset.rm);
          drawChipsAndRun();
        });
      });

      if (compareCodes.length < 2) {
        resEl.innerHTML = `<div class="card text-muted" style="text-align:center;padding:30px;">請至少選擇 2 檔 ETF 開始比較。</div>`;
        return;
      }
      resEl.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>正在計算 ${compareCodes.join(" vs ")} 含息走勢與前十大持股重疊…</p></div>`;
      const d = await get(`/api/etfs/compare/run?codes=${encodeURIComponent(compareCodes.join(","))}`);
      if (d.error) {
        resEl.innerHTML = `<div class="card text-up">${esc(d.error)}</div>`;
        return;
      }

      const etfs = d.etfs;
      const metricsRows = [
        ["追蹤指數", (e) => esc(e.tracking_index)],
        ["發行公司", (e) => esc(e.issuer)],
        ["類型／市場", (e) => `${esc(e.market)}・${esc(e.fund_type)}`],
        ["盤後市價／淨值", (e) => `${fmtNum(e.close, 2)} ／ ${fmtNum(e.nav, 2)}`],
        ["折溢價", (e) => `<span class="${signClass(e.premium_discount_pct)}">${fmtSigned(e.premium_discount_pct, 2, "%")}</span>`],
        ["基金規模（億）", (e) => (e.aum_billion != null ? fmtNum(e.aum_billion, 1, " 億") : "無資料")],
        ["年度總費用率 (SITCA)", (e) => `<strong>${e.ter != null ? fmtNum(e.ter, 2, "%") : "無資料"}</strong>`],
        ["管理費（另列）", (e) => (e.mgmt_fee != null ? fmtNum(e.mgmt_fee, 2, "%") : "無資料")],
        ["配息頻率", (e) => esc(e.dividend_freq)],
        ["近 12 月配息／殖利率", (e) => `${e.dividend_12m != null ? fmtNum(e.dividend_12m, 2, " 元") : "無資料"}（${e.dividend_yield != null ? fmtNum(e.dividend_yield, 2, "%") : "無資料"}）`],
        ["近 1 月含息報酬", (e) => `<span class="${signClass(e.ret_1m)}">${fmtSigned(e.ret_1m, 2, "%")}</span>`],
        ["近 3 月含息報酬", (e) => `<span class="${signClass(e.ret_3m)}">${fmtSigned(e.ret_3m, 2, "%")}</span>`],
        ["近 1 年含息報酬", (e) => `<strong class="${signClass(e.ret_1y)}">${fmtSigned(e.ret_1y, 2, "%")}</strong>`],
        ["近 3 年含息報酬", (e) => `<strong class="${signClass(e.ret_3y)}">${fmtSigned(e.ret_3y, 2, "%")}</strong>`],
        ["近 5 年含息報酬", (e) => `<strong class="${signClass(e.ret_5y)}">${fmtSigned(e.ret_5y, 2, "%")}</strong>`],
        ["近 1 年波動率／最大回撤", (e) => `${e.volatility_1y != null ? fmtNum(e.volatility_1y, 1, "%") : "無資料"} ／ ${e.mdd_1y != null ? fmtNum(e.mdd_1y, 1, "%") : "無資料"}`],
        ["日成交量（張）", (e) => fmtInt(e.volume_lots, " 張")],
        ["台積電占比（前十大）", (e) => (e.tsmc_weight != null ? fmtNum(e.tsmc_weight, 2, "%") : "無資料")],
      ];

      resEl.innerHTML = `
        <!-- v1.4 Plain-language Overlap Conclusion -->
        <div class="positioning-banner" id="cmp-plain-conclusion">
          白話結論（依前十大持股重疊計算）：${esc(d.plain_conclusion)}
        </div>

        <!-- Side-by-side Metrics Table -->
        <div class="card" style="margin-bottom:14px;">
          <div class="card-title-row">
            <h2 class="card-title">核心指標並排比較（含息報酬口徑）</h2>
            <span class="card-sub">資料日期：${esc(etfs[0]?.data_date || "--")}｜來源：TWSE／MoneyDJ／Yahoo 含息還原</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>比較項目</th>
                  ${etfs.map((e) => `<th><a href="javascript:void(0)" data-open-etf="${esc(e.code)}" style="color:var(--primary-dark);text-decoration:none;">${esc(e.code)} ${esc(e.name)}</a></th>`).join("")}
                </tr>
              </thead>
              <tbody>
                ${metricsRows.map(([lbl, fn]) => `<tr><td class="text-muted" style="white-space:nowrap;">${lbl}</td>${etfs.map((e) => `<td class="num">${fn(e)}</td>`).join("")}</tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Normalized Total Return Chart -->
        <div class="card" style="margin-bottom:14px;">
          <div class="card-title-row">
            <h2 class="card-title">含息績效走勢對比（共同基準 = 100）</h2>
            <span class="card-sub">${esc(d.perf_chart.basis)}｜起算日：${esc(d.perf_chart.common_start || "--")}</span>
          </div>
          <div class="chart-box"><canvas id="cmp-perf-canvas"></canvas></div>
        </div>

        <!-- Overlap Matrix + Shared vs Unique Holdings Chart (v1.4) -->
        <div class="grid-2" style="margin-bottom:14px;">
          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">前十大持股重疊矩陣</h2>
              <span class="badge badge-warn">僅前十大持股重疊</span>
            </div>
            <div class="notice-box" style="margin-bottom:10px;">${esc(d.overlap_note)}</div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>ETF</th>${etfs.map((e) => `<th class="num">${esc(e.code)}</th>`).join("")}</tr></thead>
                <tbody>
                  ${d.overlap_matrix
                    .map(
                      (row) => `
                      <tr>
                        <td><strong>${esc(row.code)}</strong> ${esc(row.name)}</td>
                        ${row.cells
                          .map(
                            (cell) => `<td class="num" style="font-weight:700;background:${cell.overlap_pct != null && cell.overlap_pct >= 60 && cell.overlap_pct < 100 ? "#fef2f2" : "transparent"};">${cell.overlap_pct != null ? `${cell.overlap_pct.toFixed(1)}%` : "無資料"}</td>`
                          )
                          .join("")}
                      </tr>
                    `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">共同持股 vs 各自獨有持股分布（v1.4）</h2>
              <span class="badge badge-warn">僅前十大</span>
            </div>
            ${d.unique_breakdown
              .map(
                (u) => `
                <div style="margin-bottom:14px;">
                  <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:5px;">
                    <span>${esc(u.code)} ${esc(u.name)}</span>
                    <span class="num">共同 ${u.shared_weight}%｜獨有 ${u.unique_weight}%｜非前十大 ${u.other_unlisted_weight}%</span>
                  </div>
                  <div style="display:flex;height:14px;border-radius:999px;overflow:hidden;background:#e2e8f0;">
                    <div style="width:${u.shared_weight}%;background:#1d4ed8;" title="共同持股"></div>
                    <div style="width:${u.unique_weight}%;background:#0f9d58;" title="獨有持股"></div>
                  </div>
                  <div class="text-muted" style="font-size:11.5px;margin-top:4px;">
                    獨有前十大：${u.unique_holdings.length ? u.unique_holdings.map((x) => `${x.name}(${x.weight}%)`).join("、") : "無（前十大皆重疊）"}
                  </div>
                </div>
              `
              )
              .join("")}
            <div style="display:flex;gap:14px;font-size:12px;color:var(--ink-muted);">
              <span><span style="display:inline-block;width:10px;height:10px;background:#1d4ed8;border-radius:2px;margin-right:4px;"></span>共同持股</span>
              <span><span style="display:inline-block;width:10px;height:10px;background:#0f9d58;border-radius:2px;margin-right:4px;"></span>各自獨有</span>
              <span><span style="display:inline-block;width:10px;height:10px;background:#e2e8f0;border-radius:2px;margin-right:4px;"></span>其他／非前十大</span>
            </div>
          </div>
        </div>

        <!-- Shared Holdings List -->
        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">共同前十大持股明細（${d.shared_holdings.length} 檔）</h2>
          </div>
          ${
            d.shared_holdings.length
              ? `<div class="table-wrap"><table class="data-table">
                  <thead><tr><th>成分股</th><th>產業</th>${etfs.map((e) => `<th class="num">${esc(e.code)} 權重</th>`).join("")}</tr></thead>
                  <tbody>
                    ${d.shared_holdings
                      .map(
                        (sh) => `<tr><td><strong>${esc(sh.code ? sh.code + " " : "")}${esc(sh.name)}</strong></td><td><span class="badge badge-gray">${esc(sh.sector)}</span></td>${etfs.map((e) => `<td class="num">${sh.weights[e.code] != null ? fmtNum(sh.weights[e.code], 2, "%") : "—"}</td>`).join("")}</tr>`
                      )
                      .join("")}
                  </tbody>
                </table></div>`
              : `<div class="text-muted">所選 ETF 的前十大持股沒有共同成分股。</div>`
          }
        </div>
      `;

      // Render normalized total-return chart
      const pc = d.perf_chart;
      if (pc.dates && pc.dates.length && pc.series.length) {
        window.AppCharts.drawMultiLine(
          resEl.querySelector("#cmp-perf-canvas"),
          pc.dates,
          pc.series.map((s, idx) => ({
            label: `${s.code} ${s.name}`,
            values: s.values,
            color: window.AppCharts.PALETTE[idx % window.AppCharts.PALETTE.length],
          })),
          { height: 250, refLine: 100 }
        );
      }

      resEl.querySelectorAll("[data-open-etf]").forEach((a) => {
        a.addEventListener("click", () => window.AppRouter.go("etf-detail", { code: a.dataset.openEtf }));
      });
    }

    drawChipsAndRun();
  }

  // ============================================================
  // 5. 配息行事曆 + 填息紀錄 + 月現金流試算 (dividend-calendar)
  // ============================================================
  async function renderDividendCalendar(root) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入未來 60 天除息公告與現金流資料…</p></div>`;
    const cal = await get("/api/dividends/calendar");
    let filterMode = "all"; // all | watchlist
    let cfItems = [
      { code: "0056", lots: 5 },
      { code: "00878", lots: 5 },
      { code: "00919", lots: 5 },
    ];

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">配息行事曆・填息追蹤・月現金流試算</h1>
          <p class="page-subtitle">整合證交所 e添富／除息預告表、歷史月份推估、真實填息天數紀錄與自組月月配現金流。</p>
        </div>
        <div class="pill-row">
          <button type="button" class="pill-btn active" data-cal-tab="upcoming">近期除息公告</button>
          <button type="button" class="pill-btn" data-cal-tab="fill">填息紀錄查詢</button>
          <button type="button" class="pill-btn" data-cal-tab="cashflow">月現金流組合試算</button>
        </div>
      </div>

      <div id="div-tab-body"></div>
    `;

    const bodyEl = root.querySelector("#div-tab-body");

    function renderUpcoming() {
      const wlSet = new Set(window.AppAPI.getWatchlist().map((x) => x.code));
      const ann = filterMode === "watchlist" ? cal.announced.filter((x) => wlSet.has(x.code)) : cal.announced;
      const est = filterMode === "watchlist" ? cal.estimated.filter((x) => wlSet.has(x.code)) : cal.estimated;

      bodyEl.innerHTML = `
        <div class="card" style="margin-bottom:14px;">
          <div class="card-title-row">
            <h2 class="card-title">未來約 60 天已公告除息清單（${ann.length} 筆）</h2>
            <div class="pill-row">
              <button type="button" class="pill-btn ${filterMode === "all" ? "active" : ""}" id="cal-f-all">全部 ETF</button>
              <button type="button" class="pill-btn ${filterMode === "watchlist" ? "active" : ""}" id="cal-f-wl">只看自選股</button>
            </div>
          </div>
          <div class="text-muted" style="font-size:12px;margin-bottom:10px;">來源：證交所 e添富／TWT48U 預告表（資料日期：${esc(cal.data_date || "--")}）。金額尚未公告者誠實標示「待公告」。</div>
          ${
            ann.length
              ? `<div class="table-wrap"><table class="data-table">
                  <thead><tr><th>除息日</th><th>ETF</th><th>發放日</th><th class="num">配息金額</th><th class="num">單次配息占比</th><th>頻率</th><th>來源</th></tr></thead>
                  <tbody>
                    ${ann
                      .map(
                        (a) => `
                        <tr>
                          <td class="num"><strong>${esc(a.ex_date)}</strong></td>
                          <td><a href="javascript:void(0)" data-open-etf="${esc(a.code)}" style="color:var(--primary-dark);font-weight:700;text-decoration:none;">${esc(a.code)} ${esc(a.name)}</a></td>
                          <td class="num">${esc(a.pay_date)}</td>
                          <td class="num">${a.amount != null ? `<strong>${esc(a.amount_label)} 元</strong>` : `<span class="badge badge-warn">待公告</span>`}</td>
                          <td class="num">${a.single_yield_pct != null ? fmtNum(a.single_yield_pct, 2, "%") : "待公告"}</td>
                          <td><span class="badge badge-gray">${esc(a.freq)}</span></td>
                          <td class="text-muted" style="font-size:11.5px;">${esc(a.source)}</td>
                        </tr>
                      `
                      )
                      .join("")}
                  </tbody>
                </table></div>`
              : `<div class="text-muted" style="padding:16px 0;">目前篩選條件下無已公告除息紀錄。</div>`
          }
        </div>

        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">未來月份配息推估（${est.length} 筆）</h2>
            <span class="badge badge-warn">歷史月份推估・非已公告</span>
          </div>
          <div class="notice-box notice-warn">${esc(cal.estimated_note)}</div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>推估月份／參考日</th><th>ETF</th><th class="num">去年同月參考配息</th><th>配息頻率</th><th>狀態</th></tr></thead>
              <tbody>
                ${est
                  .slice(0, 40)
                  .map(
                    (e) => `
                    <tr>
                      <td class="num">${esc(e.est_ex_date)}</td>
                      <td><a href="javascript:void(0)" data-open-etf="${esc(e.code)}" style="color:var(--primary-dark);font-weight:700;text-decoration:none;">${esc(e.code)} ${esc(e.name)}</a></td>
                      <td class="num">${fmtNum(e.last_amount, 3, " 元")}</td>
                      <td><span class="badge badge-gray">${esc(e.freq)}</span></td>
                      <td><span class="badge badge-warn">${esc(e.status)}</span></td>
                    </tr>
                  `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;

      bodyEl.querySelector("#cal-f-all").addEventListener("click", () => { filterMode = "all"; renderUpcoming(); });
      bodyEl.querySelector("#cal-f-wl").addEventListener("click", () => { filterMode = "watchlist"; renderUpcoming(); });
      bodyEl.querySelectorAll("[data-open-etf]").forEach((a) => {
        a.addEventListener("click", () => window.AppRouter.go("etf-detail", { code: a.dataset.openEtf }));
      });
    }

    async function renderFill(targetCode = "0056") {
      bodyEl.innerHTML = `
        <div class="card" style="margin-bottom:14px;">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
            <div style="flex:1;min-width:240px;max-width:360px;" id="fill-ac-slot"></div>
            <div class="pill-row">
              ${["0056", "00878", "00919", "0050", "00713"].map((c) => `<button type="button" class="pill-btn ${c === targetCode ? "active" : ""}" data-fill-q="${c}">${c}</button>`).join("")}
            </div>
          </div>
        </div>
        <div id="fill-result"><div class="loading-state"><div class="spinner"></div><p>載入 ${esc(targetCode)} 填息紀錄…</p></div></div>
      `;

      mountAutocomplete(bodyEl.querySelector("#fill-ac-slot"), {
        placeholder: "輸入 ETF 或股票查詢填息紀錄（例：0056、元大高股息）",
        buttonLabel: "查詢填息",
        onSelect: (it) => renderFill(it.code),
      });
      bodyEl.querySelectorAll("[data-fill-q]").forEach((b) => b.addEventListener("click", () => renderFill(b.dataset.fillQ)));

      const fd = await get(`/api/dividends/fill/${encodeURIComponent(targetCode)}`);
      const resEl = bodyEl.querySelector("#fill-result");
      resEl.innerHTML = `
        <div class="grid-3" style="margin-bottom:14px;">
          <div class="kpi-card"><div class="kpi-label">查詢標的</div><div class="kpi-val">${esc(fd.code)} ${esc(fd.name)}</div></div>
          <div class="kpi-card"><div class="kpi-label">歷史填息率（近 ${fd.records.length} 次）</div><div class="kpi-val text-down">${fd.fill_rate_pct != null ? fmtNum(fd.fill_rate_pct, 1, "%") : "無資料"}</div></div>
          <div class="kpi-card"><div class="kpi-label">平均填息交易日數</div><div class="kpi-val">${fd.avg_fill_days != null ? fmtNum(fd.avg_fill_days, 1, " 天") : "無資料"}</div></div>
        </div>
        <div class="notice-box">${esc(fd.formula)}（資料來源：${esc(fd.source)}）</div>
        <div class="card">
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>除息日</th><th class="num">配息金額(元)</th><th class="num">除息前收盤</th><th class="num">除息參考價</th><th class="num">單次配息率</th><th>填息狀態</th><th class="num">填息天數／日期</th></tr></thead>
              <tbody>
                ${fd.records
                  .map(
                    (r) => `
                    <tr>
                      <td class="num"><strong>${esc(r.ex_date)}</strong></td>
                      <td class="num">${fmtNum(r.amount, 3)}</td>
                      <td class="num">${fmtNum(r.pre_close, 2)}</td>
                      <td class="num">${fmtNum(r.ex_ref_price, 2)}</td>
                      <td class="num">${r.single_yield_pct != null ? fmtNum(r.single_yield_pct, 2, "%") : "--"}</td>
                      <td><span class="badge ${r.filled ? "badge-down" : "badge-warn"}">${r.filled ? "已填息" : "尚未填息"}</span></td>
                      <td class="num">${r.filled ? `<strong>${r.fill_trading_days} 交易日</strong>（${esc(r.fill_date)}）` : esc(r.note)}</td>
                    </tr>
                  `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderCashflow() {
      const profiles = cal.cashflow_profiles || {};
      const monthTotals = new Array(12).fill(0);
      let totalCost = 0;
      const rows = cfItems.map((it) => {
        const p = profiles[it.code];
        const close = p?.close || 0;
        const cost = close * it.lots * 1000;
        totalCost += cost;
        const mAmts = (p?.months || new Array(12).fill(0)).map((v) => Math.round(v * it.lots * 1000));
        mAmts.forEach((v, idx) => (monthTotals[idx] += v));
        return { ...it, name: p?.name || it.code, close, cost, freq: p?.freq || "--", annual: mAmts.reduce((a, b) => a + b, 0), mAmts, missing: !p };
      });
      const annualTotal = monthTotals.reduce((a, b) => a + b, 0);
      const activeMonths = monthTotals.filter((x) => x > 0).length;

      bodyEl.innerHTML = `
        <div class="notice-box notice-warn">
          ※ 月現金流組合試算係依各 ETF「近 12 個月實際配息月份與金額」估算，<strong>屬歷史估算、非未來保證</strong>，實際配息金額與月份由投信公告為準。
        </div>

        <div class="card" style="margin-bottom:14px;">
          <div class="card-title-row">
            <h2 class="card-title">組合設定（預設示範：0056＋00878＋00919 季配錯開月月領）</h2>
            <button type="button" class="btn-outline btn-sm" id="cf-preset-3">重設 0056/00878/00919 各 5 張</button>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
            <div style="flex:1;min-width:240px;max-width:340px;" id="cf-ac-slot"></div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>ETF</th><th>頻率</th><th class="num">市價</th><th class="num">持有張數</th><th class="num">約當市值</th><th class="num">預估年領息</th><th>操作</th></tr></thead>
              <tbody>
                ${rows
                  .map(
                    (r, idx) => `
                    <tr>
                      <td><strong>${esc(r.code)}</strong> ${esc(r.name)} ${r.missing ? `<span class="badge badge-warn">近12月無配息資料</span>` : ""}</td>
                      <td><span class="badge badge-gray">${esc(r.freq)}</span></td>
                      <td class="num">${fmtNum(r.close, 2)}</td>
                      <td class="num"><input type="number" min="0.1" step="1" value="${r.lots}" data-cf-lots="${idx}" class="input" style="width:82px;text-align:right;padding:4px 6px;"/></td>
                      <td class="num">${fmtInt(r.cost, " 元")}</td>
                      <td class="num"><strong>${fmtInt(r.annual, " 元")}</strong></td>
                      <td><button type="button" class="btn-ghost btn-xs" data-cf-rm="${idx}">移除</button></td>
                    </tr>
                  `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid-4" style="margin-bottom:14px;">
          <div class="kpi-card"><div class="kpi-label">預估總投入市值</div><div class="kpi-val">${fmtInt(totalCost, " 元")}</div></div>
          <div class="kpi-card"><div class="kpi-label">預估全年配息</div><div class="kpi-val text-up">${fmtInt(annualTotal, " 元")}</div></div>
          <div class="kpi-card"><div class="kpi-label">平均每月領息</div><div class="kpi-val">${fmtInt(annualTotal / 12, " 元")}</div></div>
          <div class="kpi-card"><div class="kpi-label">有領息月份數</div><div class="kpi-val">${activeMonths} / 12 個月</div><div class="kpi-sub">加權殖利率約 ${totalCost > 0 ? fmtNum((annualTotal / totalCost) * 100, 2, "%") : "--"}</div></div>
        </div>

        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">1–12 月預估配息現金流分布（元）</h2>
            <span class="card-sub">依近 12 月實際配息月份估算</span>
          </div>
          <div class="chart-box"><canvas id="cf-bar-canvas"></canvas></div>
        </div>
      `;

      window.AppCharts.drawBarChart(
        bodyEl.querySelector("#cf-bar-canvas"),
        ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
        monthTotals,
        { height: 220, color: "#1d4ed8" }
      );

      mountAutocomplete(bodyEl.querySelector("#cf-ac-slot"), {
        placeholder: "輸入 ETF 代號或名稱加入月現金流組合",
        onlyEtf: true,
        buttonLabel: "+ 加入",
        clearOnSelect: true,
        onSelect: (it) => {
          if (!cfItems.some((x) => x.code === it.code)) cfItems.push({ code: it.code, lots: 5 });
          renderCashflow();
        },
      });

      bodyEl.querySelector("#cf-preset-3").addEventListener("click", () => {
        cfItems = [{ code: "0056", lots: 5 }, { code: "00878", lots: 5 }, { code: "00919", lots: 5 }];
        renderCashflow();
      });
      bodyEl.querySelectorAll("[data-cf-lots]").forEach((inp) => {
        inp.addEventListener("change", () => {
          const idx = Number(inp.dataset.cfLots);
          cfItems[idx].lots = Math.max(0.1, Number(inp.value) || 1);
          renderCashflow();
        });
      });
      bodyEl.querySelectorAll("[data-cf-rm]").forEach((btn) => {
        btn.addEventListener("click", () => {
          cfItems.splice(Number(btn.dataset.cfRm), 1);
          renderCashflow();
        });
      });
    }

    root.querySelectorAll("[data-cal-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        root.querySelectorAll("[data-cal-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        const t = btn.dataset.calTab;
        if (t === "upcoming") renderUpcoming();
        else if (t === "fill") renderFill("0056");
        else renderCashflow();
      });
    });

    renderUpcoming();
  }

  return { renderWall, renderCategory, renderDetail, renderCompare, renderDividendCalendar };
})();
