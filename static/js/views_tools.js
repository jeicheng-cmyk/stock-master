/* ============================================================
   股海萬事通 v1.5 — 進階決策工具視圖 (views_tools.js)
   1. 大盤風險溫度計（v1.2 + v1.4：15 項真實指標、0–100 儀表、1 年走勢、透明權重、新手避坑）
   2. 投資組合透視 X-Ray（v1.3 + v1.4：本機儲存、範例 0050+0056 不覆蓋已存組合、前十大穿透、
      重複持股明細、國家曝險、健檢 4 維分數與問題清單、2020/2022/2008 三情境壓力測試）
   3. 定期定額試算（v1.3：1–3 檔並排、含息還原、單筆對照、成長曲線與逐年表）
   4. AI 投資顧問（v1.4：教育試算、核心/衛星/債券/現金合計 100%、退休現金流缺口）
   5. 均線多頭篩選（v1.5：5 種均線組合、範圍切換、站上最短均線開關、排序與跳轉分析）
   ============================================================ */

window.ViewsTools = (() => {
  const { get, post, esc, fmtNum, fmtInt, fmtSigned, signClass, getSavedPortfolio, savePortfolio, getWatchlist, toast, mountAutocomplete } = window.AppAPI;

  // ============================================================
  // 1. 大盤風險溫度計 (market-risk: v1.2 + v1.4 15 Indicators)
  // ============================================================
  async function renderMarketRisk(root) {
    root.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>載入 15 項盤後大盤風險指標…</p></div>`;
    const d = await get("/api/market-risk");

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">大盤風險溫度計（${esc(d.methodology_version || "v1.4 15 項指標")}）</h1>
          <p class="page-subtitle">資料日期：${esc(d.data_date || "--")}｜以真實盤後指標衡量市場冷熱，僅供風險控管參考，嚴禁預測落底或買賣建議。</p>
        </div>
      </div>

      <div class="notice-box notice-warn">${esc(d.methodology_note || "")}</div>

      <div class="grid-2" style="margin-bottom:14px;">
        <div class="card" style="text-align:center;">
          ${window.AppCharts.svgThermometerGauge(d.score, d.zone, d.zone_color)}
          <div style="font-size:15px;font-weight:700;color:var(--ink);margin:6px 0 4px;">${esc(d.conclusion)}</div>
          <div class="text-muted" style="font-size:12.5px;">
            加權指數收 <strong>${d.twii_close ? fmtNum(d.twii_close, 2) : "無資料"}</strong>（距高點 ${fmtSigned(d.twii_from_ath_pct, 2, "%")}）
            ｜櫃買收 <strong>${d.tpex_close ? fmtNum(d.tpex_close, 2) : "無資料"}</strong>
          </div>
          <div class="pill-row" style="justify-content:center;margin-top:10px;">
            <span class="badge" style="background:#dbeafe;color:#1d4ed8;">0–20 冰冷</span>
            <span class="badge" style="background:#e0f2fe;color:#0284c7;">21–40 偏冷</span>
            <span class="badge" style="background:#dcfce7;color:#0f9d58;">41–60 中性</span>
            <span class="badge" style="background:#fef3c7;color:#d97706;">61–80 偏熱</span>
            <span class="badge" style="background:#fee2e2;color:#dc2626;">81–100 過熱</span>
          </div>
        </div>

        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">近 1 年大盤溫度走勢圖（目前：${d.score} 分）</h2>
          </div>
          <div class="chart-box"><canvas id="risk-trend-canvas"></canvas></div>
          <div class="text-muted" style="font-size:11.5px;margin-top:6px;">${esc(d.history_note || "")}</div>
        </div>
      </div>

      <!-- 15 Indicators Cards -->
      <div class="card" style="margin-bottom:14px;">
        <div class="card-title-row">
          <h2 class="card-title">15 項真實盤後指標明細（權重與白話解釋完全公開）</h2>
          <span class="card-sub">總權重 100%｜拿不到即誠實標「無資料」</span>
        </div>
        <div class="grid-3">
          ${(d.indicators || [])
            .map(
              (ind, i) => `
              <div class="kpi-card" style="display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:13px;">${i + 1}. ${esc(ind.name)}</strong>
                  <span class="badge badge-blue">權重 ${ind.weight}%</span>
                </div>
                <div class="kpi-val" style="font-size:17px;">${esc(ind.value)}</div>
                <div class="kpi-sub">${esc(ind.sub || "")}</div>
                <div style="font-size:12px;color:var(--ink-2);line-height:1.5;margin-top:2px;">${esc(ind.plain)}</div>
                <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--ink-muted);margin-top:auto;padding-top:6px;border-top:1px solid #e2e8f0;">
                  <span>子分數：<strong>${ind.score != null ? ind.score : "無資料"}</strong></span>
                  <span>${esc(ind.source)}（${esc(ind.date || "--")}）</span>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
      </div>

      <!-- Beginner Pitfall Guide -->
      <div class="card">
        <div class="card-title-row">
          <h2 class="card-title">新手避坑五大提醒（溫和提醒，陪你穩健走遠）</h2>
        </div>
        <div class="grid-3">
          ${(d.pitfalls || [])
            .map(
              (p) => `
              <div class="kpi-card" style="background:#fff;">
                <div style="font-weight:700;color:var(--primary-dark);margin-bottom:4px;">● ${esc(p.title)}</div>
                <div style="font-size:12.5px;color:var(--ink-2);line-height:1.6;">${esc(p.desc)}</div>
              </div>
            `
            )
            .join("")}
        </div>
      </div>
    `;

    const hist = d.history || [];
    if (hist.length) {
      window.AppCharts.drawMultiLine(
        root.querySelector("#risk-trend-canvas"),
        hist.map((x) => x.date),
        [{ label: "大盤風險溫度 (0–100)", values: hist.map((x) => x.score), color: d.zone_color || "#1d4ed8" }],
        { height: 220, refLine: 50, fillFirst: true }
      );
    }
  }

  // ============================================================
  // 2. 投資組合透視 X-Ray + 健檢 + 國家曝險 + 壓力測試 (portfolio)
  // ============================================================
  async function renderPortfolio(root) {
    let isSampleMode = false;
    let savedList = getSavedPortfolio();
    let workingList = savedList.length
      ? savedList.map((x) => ({ ...x }))
      : [
          { code: "0050", name: "元大台灣50", mode: "amount", value: 500000, avg_cost: "" },
          { code: "0056", name: "元大高股息", mode: "amount", value: 500000, avg_cost: "" },
        ];
    if (!savedList.length) isSampleMode = true;

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">投資組合透視（X-Ray・健檢・國家曝險・壓力測試）</h1>
          <p class="page-subtitle">拆開每一檔 ETF 的前十大持股並與直接持股合併，讓你看清楚真實的單一個股集中度、海外比例與股災抗震力。</p>
        </div>
        <div class="pill-row">
          <button type="button" class="btn-outline btn-sm" id="port-btn-sample">範例組合（0050+0056 各 50 萬）</button>
          <button type="button" class="btn-outline btn-sm" id="port-btn-import-wl">從自選股一鍵匯入</button>
          <button type="button" class="btn-primary btn-sm" id="port-btn-save">儲存我的組合</button>
          <button type="button" class="btn-danger btn-sm" id="port-btn-clear">清除全部</button>
        </div>
      </div>

      <div class="notice-box notice-info">
        🔒 隱私承諾：您的投資組合資料<strong>僅儲存在這個瀏覽器的本機空間</strong>，不會上傳外部帳號，隨時可一鍵刪除。「範例組合」僅作預覽試算，<strong>不會覆蓋您已儲存的組合</strong>。
      </div>

      <div id="port-sample-banner"></div>

      <div class="card" style="margin-bottom:14px;">
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
          <div style="flex:1;min-width:250px;max-width:400px;" id="port-ac-slot"></div>
          <button type="button" class="btn-primary btn-sm" id="port-btn-run">執行 X-Ray 透視與健檢</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>標的</th>
                <th>輸入模式</th>
                <th class="num">金額(元)／張數／股數</th>
                <th class="num">平均成本（選填）</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="port-edit-tbody"></tbody>
          </table>
        </div>
      </div>

      <div id="port-result"></div>
    `;

    const tbody = root.querySelector("#port-edit-tbody");
    const sampleBanner = root.querySelector("#port-sample-banner");
    const resEl = root.querySelector("#port-result");

    mountAutocomplete(root.querySelector("#port-ac-slot"), {
      placeholder: "輸入股號或名稱加入組合（例：2330、台積電、0050）",
      buttonLabel: "+ 加入持股",
      clearOnSelect: true,
      onSelect: (it) => {
        if (workingList.some((x) => x.code === it.code)) {
          toast(`${it.code} 已在清單中，可直接調整金額或張數`);
          return;
        }
        workingList.push({ code: it.code, name: it.name, mode: "amount", value: 200000, avg_cost: "" });
        drawEditor();
        runXray();
      },
    });

    function drawEditor() {
      sampleBanner.innerHTML = isSampleMode
        ? `<div class="notice-box notice-warn" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <span>目前顯示「<strong>範例組合（0050 + 0056 各 50 萬）</strong>」預覽，尚未覆蓋您已儲存的組合（已存 ${getSavedPortfolio().length} 檔）。</span>
            ${getSavedPortfolio().length ? `<button type="button" class="btn-outline btn-xs" id="port-restore-saved">切回我已儲存的組合</button>` : ""}
          </div>`
        : "";
      const restBtn = sampleBanner.querySelector("#port-restore-saved");
      if (restBtn) {
        restBtn.addEventListener("click", () => {
          workingList = getSavedPortfolio().map((x) => ({ ...x }));
          isSampleMode = false;
          drawEditor();
          runXray();
        });
      }

      if (!workingList.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-muted" style="text-align:center;padding:20px;">尚無持股，請由上方搜尋加入股票／ETF，或點「載入範例組合」。</td></tr>`;
        return;
      }

      tbody.innerHTML = workingList
        .map(
          (item, i) => `
          <tr>
            <td><strong>${esc(item.code)}</strong> ${esc(item.name || "")}</td>
            <td>
              <select class="input" data-p-mode="${i}" style="width:110px;padding:5px 8px;">
                <option value="amount" ${item.mode === "amount" ? "selected" : ""}>金額 (元)</option>
                <option value="lots" ${item.mode === "lots" ? "selected" : ""}>張數 (張)</option>
                <option value="shares" ${item.mode === "shares" ? "selected" : ""}>股數 (股)</option>
              </select>
            </td>
            <td class="num"><input type="number" class="input" data-p-val="${i}" value="${item.value}" min="0" style="width:130px;text-align:right;padding:5px 8px;"/></td>
            <td class="num"><input type="number" class="input" data-p-cost="${i}" value="${item.avg_cost ?? ""}" placeholder="選填" step="0.1" style="width:105px;text-align:right;padding:5px 8px;"/></td>
            <td><button type="button" class="btn-ghost btn-xs" data-p-rm="${i}">刪除</button></td>
          </tr>
        `
        )
        .join("");

      tbody.querySelectorAll("[data-p-mode]").forEach((el) => {
        el.addEventListener("change", () => {
          const i = Number(el.dataset.pMode);
          workingList[i].mode = el.value;
          if (el.value === "lots" && workingList[i].value > 1000) workingList[i].value = 5;
          if (el.value === "amount" && workingList[i].value < 1000) workingList[i].value = 200000;
          drawEditor();
        });
      });
      tbody.querySelectorAll("[data-p-val]").forEach((el) => {
        el.addEventListener("change", () => { workingList[Number(el.dataset.pVal)].value = Number(el.value) || 0; });
      });
      tbody.querySelectorAll("[data-p-cost]").forEach((el) => {
        el.addEventListener("change", () => { workingList[Number(el.dataset.pCost)].avg_cost = el.value === "" ? "" : Number(el.value); });
      });
      tbody.querySelectorAll("[data-p-rm]").forEach((el) => {
        el.addEventListener("click", () => {
          workingList.splice(Number(el.dataset.pRm), 1);
          drawEditor();
          if (workingList.length) runXray();
          else resEl.innerHTML = "";
        });
      });
    }

    async function runXray() {
      if (!workingList.length) {
        resEl.innerHTML = `<div class="card text-muted" style="text-align:center;padding:24px;">請先加入至少一檔持股。</div>`;
        return;
      }
      resEl.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>正在拆解 ETF 持股、計算穿透曝險、健檢分數與三情境壓力測試…</p></div>`;
      const payload = {
        positions: workingList.map((x) => ({
          code: x.code,
          mode: x.mode,
          value: Number(x.value) || 0,
          avg_cost: x.avg_cost !== "" && x.avg_cost != null ? Number(x.avg_cost) : null,
        })),
      };
      const d = await post("/api/portfolio/xray", payload);
      if (d.error) {
        resEl.innerHTML = `<div class="card text-up">${esc(d.error)}</div>`;
        return;
      }

      const s = d.summary;
      const hc = d.health_check;
      const st = d.stress_test;

      resEl.innerHTML = `
        <!-- Summary Strip -->
        <div class="grid-4" style="margin-bottom:14px;">
          <div class="kpi-card">
            <div class="kpi-label">組合總市值</div>
            <div class="kpi-val">${fmtInt(s.total_market_value, " 元")}</div>
            <div class="kpi-sub">${s.holding_count} 檔標的</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">未實現損益（填入成本時）</div>
            <div class="kpi-val ${signClass(s.unrealized_pnl)}">${s.unrealized_pnl != null ? fmtSigned(s.unrealized_pnl, 0, " 元") : "未填成本"}</div>
            <div class="kpi-sub">${s.unrealized_pct != null ? `報酬率 ${fmtSigned(s.unrealized_pct, 2, "%")}` : "可在上方填入平均成本"}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">加權費用率／加權殖利率</div>
            <div class="kpi-val">${fmtNum(s.weighted_ter_pct, 2, "%")} ／ ${fmtNum(s.weighted_yield_pct, 2, "%")}</div>
            <div class="kpi-sub">內扣費用越低長期複利越有利</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">預估年領股息</div>
            <div class="kpi-val text-up">${fmtInt(s.est_annual_dividend, " 元")}</div>
            <div class="kpi-sub">月均約 ${fmtInt(s.est_annual_dividend / 12, " 元")}（歷史估算）</div>
          </div>
        </div>

        <!-- v1.4 Portfolio Health Check -->
        <div class="card" style="margin-bottom:14px;" id="port-health-card">
          <div class="card-title-row">
            <h2 class="card-title">v1.4 投資組合健檢報告</h2>
            <span class="badge badge-blue" style="font-size:14px;padding:4px 12px;">健檢總分：${hc.total_score} / 100</span>
          </div>
          <div class="grid-4" style="margin-bottom:12px;">
            ${hc.sub_scores
              .map(
                (sub) => `
                <div class="kpi-card">
                  <div class="kpi-label">${esc(sub.name)}（權重 ${esc(sub.weight)}）</div>
                  <div class="kpi-val" style="color:${sub.score >= 70 ? "var(--down)" : sub.score >= 50 ? "var(--warn)" : "var(--up)"};">${sub.score}</div>
                </div>
              `
              )
              .join("")}
          </div>
          <div class="grid-2">
            <div>
              <div style="font-weight:700;margin-bottom:6px;">主要結構問題提醒：</div>
              <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--ink-2);">
                ${hc.issues.map((is) => `<li style="margin-bottom:5px;">${esc(is)}</li>`).join("")}
              </ul>
            </div>
            <div>
              <div style="font-weight:700;margin-bottom:6px;">學習與改善思考方向（非買賣建議）：</div>
              <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--ink-2);">
                ${hc.directions.map((dr) => `<li style="margin-bottom:5px;">${esc(dr)}</li>`).join("")}
              </ul>
            </div>
          </div>
          <div class="text-muted" style="font-size:11.5px;margin-top:10px;">評分規則公開：${esc(hc.formula)}｜${esc(hc.disclaimer)}</div>
        </div>

        <!-- v1.4 3-Scenario Stress Test -->
        <div class="card" style="margin-bottom:14px;" id="port-stress-card">
          <div class="card-title-row">
            <h2 class="card-title">v1.4 歷史股災壓力測試（三情境估算）</h2>
            <span class="badge badge-warn">歷史假設推估・非未來保證</span>
          </div>
          <div class="grid-3">
            ${st.scenarios
              .map(
                (sc) => `
                <div class="kpi-card" style="background:#fff;">
                  <div style="font-weight:700;font-size:14px;margin-bottom:3px;">${esc(sc.name)}</div>
                  <div class="text-muted" style="font-size:11.5px;margin-bottom:8px;">${esc(sc.period)}</div>
                  <div style="font-size:22px;font-weight:800;" class="${signClass(sc.est_drawdown_pct)}">${fmtSigned(sc.est_drawdown_pct, 1, "%")}</div>
                  <div style="font-size:13px;margin-top:4px;">估計帳面縮水：<strong class="text-down">${fmtInt(sc.est_loss_twd, " 元")}</strong></div>
                  <div style="font-size:13px;">剩餘估算市值：<strong>${fmtInt(sc.est_remaining_twd, " 元")}</strong></div>
                  <div class="text-muted" style="font-size:11px;margin-top:6px;border-top:1px solid #f1f5f9;padding-top:6px;">情境假設：${esc(sc.assumptions)}</div>
                </div>
              `
              )
              .join("")}
          </div>
          <div class="text-muted" style="font-size:11.5px;margin-top:8px;">${esc(st.disclaimer)}</div>
        </div>

        <!-- X-Ray Look-Through Exposure + Duplicate Holding Alert -->
        <div class="grid-2" style="margin-bottom:14px;">
          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">穿透單一個股真實曝險排行（Top 15）</h2>
              <span class="badge badge-warn">依 ETF 前十大估算</span>
            </div>
            <div class="text-muted" style="font-size:12px;margin-bottom:10px;">${esc(d.lookthrough_note)}</div>
            ${d.stock_exposure
              .slice(0, 15)
              .map(
                (stItem) => `
                <div class="hbar-row">
                  <span class="hbar-label" title="${esc(stItem.code + " " + stItem.name)}"><strong>${esc(stItem.code || "")}</strong> ${esc(stItem.name)}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(100, stItem.total_pct)}%;background:${stItem.total_pct >= 20 ? "#d93025" : "#1d4ed8"};"></div></div>
                  <span class="hbar-val">${fmtNum(stItem.total_pct, 2, "%")}</span>
                </div>
              `
              )
              .join("")}
          </div>

          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">重複持股明細提醒（${d.duplicates.length} 檔）</h2>
            </div>
            ${
              d.duplicates.length
                ? `<div class="table-wrap"><table class="data-table">
                    <thead><tr><th>重複持股</th><th class="num">合計占比</th><th>來源拆解（直接＋各 ETF）</th></tr></thead>
                    <tbody>
                      ${d.duplicates
                        .slice(0, 12)
                        .map(
                          (dp) => `
                          <tr>
                            <td><strong>${esc(dp.code)} ${esc(dp.name)}</strong></td>
                            <td class="num"><strong class="text-up">${fmtNum(dp.total_pct, 2, "%")}</strong></td>
                            <td style="font-size:12px;">${dp.sources.map((sr) => `${esc(sr.from)} (${sr.pct}%)`).join(" ＋ ")}</td>
                          </tr>
                        `
                        )
                        .join("")}
                    </tbody>
                  </table></div>`
                : `<div class="text-muted" style="padding:18px 0;">目前組合的直接持股與 ETF 前十大之間沒有偵測到重複持股。</div>`
            }
          </div>
        </div>

        <!-- Country Exposure + Sector Distribution + Asset Types + Monthly Cashflow -->
        <div class="grid-2" style="margin-bottom:14px;">
          <div class="card">
            <div class="card-title-row"><h2 class="card-title">v1.4 國家曝險與資產類型分布</h2></div>
            <div style="font-weight:700;font-size:13px;margin-bottom:6px;">國家／區域曝險（非前十大標明「其他／未揭露」）</div>
            ${d.country_exposure
              .map(
                (c) => `
                <div class="hbar-row">
                  <span class="hbar-label">${esc(c.country)}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(100, c.pct)}%;background:${c.country === "海外" ? "#0d9488" : c.country === "台灣" ? "#1d4ed8" : "#94a3b8"};"></div></div>
                  <span class="hbar-val">${fmtNum(c.pct, 1, "%")}</span>
                </div>
              `
              )
              .join("")}
            <div style="font-weight:700;font-size:13px;margin:14px 0 6px;">資產類型分布</div>
            ${d.asset_types
              .map(
                (a) => `
                <div class="hbar-row">
                  <span class="hbar-label">${esc(a.type)}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(100, a.pct)}%;background:#2563eb;"></div></div>
                  <span class="hbar-val">${fmtNum(a.pct, 1, "%")}</span>
                </div>
              `
              )
              .join("")}
          </div>

          <div class="card">
            <div class="card-title-row"><h2 class="card-title">穿透產業分布</h2></div>
            ${d.sectors
              .slice(0, 10)
              .map(
                (sc) => `
                <div class="hbar-row">
                  <span class="hbar-label" title="${esc(sc.sector)}">${esc(sc.sector)}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(100, sc.pct)}%;background:${sc.sector.includes("未揭露") ? "#94a3b8" : "#0284c7"};"></div></div>
                  <span class="hbar-val">${fmtNum(sc.pct, 1, "%")}</span>
                </div>
              `
              )
              .join("")}
          </div>
        </div>

        <div class="card">
          <div class="card-title-row">
            <h2 class="card-title">預估每月股息現金流分布（元）</h2>
            <span class="card-sub">依近 12 個月歷史配息月份估算，非未來保證</span>
          </div>
          <div class="chart-box"><canvas id="port-cf-canvas"></canvas></div>
        </div>
      `;

      window.AppCharts.drawBarChart(
        resEl.querySelector("#port-cf-canvas"),
        ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
        d.monthly_cashflow || new Array(12).fill(0),
        { height: 210, color: "#0f9d58" }
      );
    }

    root.querySelector("#port-btn-sample").addEventListener("click", () => {
      isSampleMode = true;
      workingList = [
        { code: "0050", name: "元大台灣50", mode: "amount", value: 500000, avg_cost: "" },
        { code: "0056", name: "元大高股息", mode: "amount", value: 500000, avg_cost: "" },
      ];
      drawEditor();
      runXray();
      toast("已載入範例組合（0050+0056 各 50 萬），未覆蓋您的已存組合");
    });

    root.querySelector("#port-btn-import-wl").addEventListener("click", () => {
      const wl = getWatchlist();
      if (!wl.length) { toast("自選股清單目前為空"); return; }
      isSampleMode = false;
      workingList = wl.map((x) => ({ code: x.code, name: x.name, mode: "amount", value: 100000, avg_cost: "" }));
      drawEditor();
      runXray();
      toast(`已從自選股匯入 ${wl.length} 檔標的（預設每檔 10 萬元，可自行調整）`);
    });

    root.querySelector("#port-btn-save").addEventListener("click", () => {
      isSampleMode = false;
      savePortfolio(workingList);
      drawEditor();
      toast(`已儲存 ${workingList.length} 檔持股到本機瀏覽器，重開頁面仍在`);
    });

    root.querySelector("#port-btn-clear").addEventListener("click", () => {
      workingList = [];
      isSampleMode = false;
      savePortfolio([]);
      drawEditor();
      resEl.innerHTML = "";
      toast("已清除所有本機投資組合資料");
    });

    root.querySelector("#port-btn-run").addEventListener("click", runXray);

    drawEditor();
    runXray();
  }

  // ============================================================
  // 3. 定期定額試算 (dca: v1.3)
  // ============================================================
  async function renderDCA(root) {
    let dcaCodes = ["0050", "0056"];

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">定期定額歷史含息試算（1–3 檔並排＋單筆一次投入對照）</h1>
          <p class="page-subtitle">以分割還原與配息再投入的真實歷史價格逐月模擬，並自動處理成立未滿期間之標的。</p>
        </div>
        <div class="pill-row">
          <button type="button" class="btn-outline btn-sm" id="dca-p-50">0050 每月 1 萬・5年</button>
          <button type="button" class="btn-outline btn-sm" id="dca-p-50-10">0050 每月 1 萬・10年</button>
          <button type="button" class="btn-outline btn-sm" id="dca-p-5056">0050 vs 0056 並排</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
          <div style="flex:1;min-width:240px;max-width:360px;" id="dca-ac-slot"></div>
          <div class="pill-row" id="dca-chips"></div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>每月投入金額（元）</label>
            <input type="number" id="dca-amt" class="input" value="10000" step="1000" min="1000"/>
          </div>
          <div class="field">
            <label>回溯期間</label>
            <select id="dca-years" class="input">
              <option value="1">近 1 年</option>
              <option value="3">近 3 年</option>
              <option value="5" selected>近 5 年</option>
              <option value="10">近 10 年</option>
            </select>
          </div>
          <div class="field">
            <label>自訂起始日（選填，優先於年數）</label>
            <input type="date" id="dca-start" class="input"/>
          </div>
          <div class="field">
            <label>每月扣款日（1–28）</label>
            <input type="number" id="dca-day" class="input" value="10" min="1" max="28"/>
          </div>
          <div class="field">
            <label>手續費率（%，選填）</label>
            <input type="number" id="dca-fee" class="input" value="0.1425" step="0.01" min="0"/>
          </div>
          <div class="field">
            <label>配息再投入</label>
            <select id="dca-reinvest" class="input">
              <option value="true" selected>開啟（含息還原）</option>
              <option value="false">關閉（領現累計）</option>
            </select>
          </div>
          <div class="field">
            <button type="button" class="btn-primary" id="dca-run-btn" style="height:38px;">開始模擬試算</button>
          </div>
        </div>
      </div>

      <div id="dca-result"></div>
    `;

    const chipsEl = root.querySelector("#dca-chips");
    const resEl = root.querySelector("#dca-result");

    mountAutocomplete(root.querySelector("#dca-ac-slot"), {
      placeholder: "輸入股號或名稱加入定期定額試算（最多 3 檔）",
      buttonLabel: "+ 加入",
      clearOnSelect: true,
      onSelect: (it) => {
        if (dcaCodes.includes(it.code)) return;
        if (dcaCodes.length >= 3) { toast("最多同時並排試算 3 檔標的"); return; }
        dcaCodes.push(it.code);
        drawChips();
        runSim();
      },
    });

    function drawChips() {
      chipsEl.innerHTML = dcaCodes
        .map((c) => `<span class="badge badge-blue" style="padding:5px 10px;font-size:13px;gap:6px;">${esc(c)} <button type="button" data-dca-rm="${esc(c)}" style="border:none;background:none;cursor:pointer;color:inherit;font-weight:700;">×</button></span>`)
        .join("");
      chipsEl.querySelectorAll("[data-dca-rm]").forEach((b) => {
        b.addEventListener("click", () => {
          dcaCodes = dcaCodes.filter((x) => x !== b.dataset.dcaRm);
          drawChips();
        });
      });
    }

    async function runSim() {
      if (!dcaCodes.length) { toast("請至少加入 1 檔標的"); return; }
      resEl.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>正在逐月模擬歷史含息定期定額…</p></div>`;
      const body = {
        codes: dcaCodes,
        monthly_amount: Number(root.querySelector("#dca-amt").value) || 10000,
        years: Number(root.querySelector("#dca-years").value) || 5,
        deduct_day: Number(root.querySelector("#dca-day").value) || 10,
        reinvest_div: root.querySelector("#dca-reinvest").value === "true",
        fee_rate_pct: Number(root.querySelector("#dca-fee").value) || 0,
        start_date_custom: root.querySelector("#dca-start").value || null,
      };
      const data = await post("/api/dca/simulate", body);
      const list = data.results || [];
      const valid = list.filter((x) => !x.error);

      resEl.innerHTML = `
        <div class="notice-box">
          ※ 過去績效不代表未來獲利；本模擬未計入股利所得稅、二代健保與證交稅。資料日期：<strong>${esc(data.data_date || "--")}</strong>｜來源：Yahoo Finance 含息還原歷史（已處理 0050 2025 年 1 拆 4 等分割事件）。
        </div>

        <div class="grid-${Math.max(1, list.length)}" style="margin-bottom:14px;">
          ${list
            .map((r) =>
              r.error
                ? `<div class="card text-up"><strong>${esc(r.code)} ${esc(r.name)}</strong>：${esc(r.error)}</div>`
                : `
                <div class="card">
                  <div class="card-title-row">
                    <h2 class="card-title">${esc(r.code)} ${esc(r.name)}</h2>
                    <span class="badge badge-blue">${esc(r.actual_start)} ～ ${esc(r.actual_end)}</span>
                  </div>
                  ${r.shortened ? `<div class="notice-box notice-warn" style="padding:8px 10px;font-size:12px;">${esc(r.shortened_note)}</div>` : ""}
                  <div class="grid-2" style="gap:8px;margin-bottom:10px;">
                    <div class="kpi-card"><div class="kpi-label">累計投入本金（${r.months_count} 期）</div><div class="kpi-val" style="font-size:17px;">${fmtInt(r.total_invested, " 元")}</div></div>
                    <div class="kpi-card"><div class="kpi-label">期末總市值</div><div class="kpi-val text-up" style="font-size:17px;">${fmtInt(r.final_value, " 元")}</div></div>
                    <div class="kpi-card"><div class="kpi-label">含息總報酬率</div><div class="kpi-val ${signClass(r.total_return_pct)}" style="font-size:17px;">${fmtSigned(r.total_return_pct, 2, "%")}</div></div>
                    <div class="kpi-card"><div class="kpi-label">年化報酬（IRR）</div><div class="kpi-val ${signClass(r.irr_annualized_pct)}" style="font-size:17px;">${fmtSigned(r.irr_annualized_pct, 2, "%")}</div></div>
                    <div class="kpi-card"><div class="kpi-label">最大回撤（MDD）</div><div class="kpi-val text-down" style="font-size:16px;">${fmtNum(r.max_drawdown_pct, 2, "%")}</div></div>
                    <div class="kpi-card"><div class="kpi-label">最差單一年度</div><div class="kpi-val" style="font-size:15px;">${esc(r.worst_year)}</div></div>
                  </div>
                  <div class="kpi-card" style="background:var(--primary-soft);border-color:var(--primary-border);">
                    <div class="kpi-label">單筆一次投入對照（期初一次投入 ${fmtInt(r.lump_sum.invested, " 元")}）</div>
                    <div style="font-size:13.5px;font-weight:700;">期末市值 ${fmtInt(r.lump_sum.final_value, " 元")}（報酬率 <span class="${signClass(r.lump_sum.return_pct)}">${fmtSigned(r.lump_sum.return_pct, 2, "%")}</span>）</div>
                  </div>
                  <div class="text-muted" style="font-size:11.5px;margin-top:8px;">口徑：${esc(r.price_basis)}｜${esc(r.annualized_formula)}</div>
                </div>
              `
            )
            .join("")}
        </div>

        ${
          valid.length
            ? `
            <div class="card" style="margin-bottom:14px;">
              <div class="card-title-row"><h2 class="card-title">成長曲線（投入本金 vs 各標的期末市值）</h2></div>
              <div class="chart-box"><canvas id="dca-curve-canvas"></canvas></div>
            </div>

            <div class="card">
              <div class="card-title-row"><h2 class="card-title">逐年累積明細表（以首檔 ${esc(valid[0].code)} 為例）</h2></div>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>年度</th><th class="num">累計投入本金</th><th class="num">年底總市值</th><th class="num">累計含息報酬率</th></tr></thead>
                  <tbody>
                    ${valid[0].yearly_table
                      .map((y) => `<tr><td class="num"><strong>${y.year}</strong></td><td class="num">${fmtInt(y.invested, " 元")}</td><td class="num"><strong>${fmtInt(y.end_value, " 元")}</strong></td><td class="num ${signClass(y.return_pct)}">${fmtSigned(y.return_pct, 2, "%")}</td></tr>`)
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>
          `
            : ""
        }
      `;

      if (valid.length) {
        // Align dates on the longest curve
        const ref = valid.reduce((a, b) => (a.curve.length >= b.curve.length ? a : b));
        const dates = ref.curve.map((x) => x.date);
        const series = [
          { label: "累計投入本金", values: ref.curve.map((x) => x.invested), color: "#64748b", dashed: true },
          ...valid.map((v, idx) => {
            const cmap = Object.fromEntries(v.curve.map((p) => [p.date, p.value]));
            return {
              label: `${v.code} ${v.name} 市值`,
              values: dates.map((dt) => cmap[dt] ?? null),
              color: window.AppCharts.PALETTE[idx % window.AppCharts.PALETTE.length],
            };
          }),
        ];
        window.AppCharts.drawMultiLine(resEl.querySelector("#dca-curve-canvas"), dates, series, { height: 260 });
      }
    }

    root.querySelector("#dca-p-50").addEventListener("click", () => {
      dcaCodes = ["0050"];
      root.querySelector("#dca-amt").value = 10000;
      root.querySelector("#dca-years").value = "5";
      root.querySelector("#dca-start").value = "";
      drawChips();
      runSim();
    });
    root.querySelector("#dca-p-50-10").addEventListener("click", () => {
      dcaCodes = ["0050"];
      root.querySelector("#dca-amt").value = 10000;
      root.querySelector("#dca-years").value = "10";
      root.querySelector("#dca-start").value = "";
      drawChips();
      runSim();
    });
    root.querySelector("#dca-p-5056").addEventListener("click", () => {
      dcaCodes = ["0050", "0056"];
      root.querySelector("#dca-amt").value = 10000;
      root.querySelector("#dca-years").value = "5";
      root.querySelector("#dca-start").value = "";
      drawChips();
      runSim();
    });
    root.querySelector("#dca-run-btn").addEventListener("click", runSim);

    drawChips();
    runSim();
  }

  // ============================================================
  // 4. v1.4 AI 投資顧問（教育試算）
  // ============================================================
  async function renderAdvisor(root) {
    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">AI 投資顧問（資產配置與退休現金流教育試算）</h1>
          <p class="page-subtitle">根據年齡、每月投入與風險承受度，提供透明資產配置方向與退休現金流缺口推估。</p>
        </div>
      </div>

      <div class="notice-box notice-warn" id="advisor-top-disclaimer" style="font-weight:700;">
        ⚠️ 教育試算工具・非投資建議・不保證獲利。本頁所有比例與複利報酬率僅供理財規劃教學參考，請依個人財務與風險承受度自行評估。
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div class="form-grid">
          <div class="field"><label>目前年齡（歲）</label><input type="number" id="adv-age" class="input" value="35" min="18" max="80"/></div>
          <div class="field"><label>目標退休年齡（歲）</label><input type="number" id="adv-retire" class="input" value="65" min="30" max="85"/></div>
          <div class="field"><label>現有可投資資產（元）</label><input type="number" id="adv-cur" class="input" value="500000" step="50000" min="0"/></div>
          <div class="field"><label>每月可投入金額（元）</label><input type="number" id="adv-monthly" class="input" value="15000" step="1000" min="0"/></div>
          <div class="field">
            <label>風險承受度</label>
            <select id="adv-risk" class="input">
              <option value="保守">保守型（重視本金抗震）</option>
              <option value="穩健" selected>穩健型（股債均衡成長）</option>
              <option value="成長">成長型（承受中度波動）</option>
              <option value="積極">積極型（追求長期高成長）</option>
            </select>
          </div>
          <div class="field"><label>希望退休後每月現金流（元）</label><input type="number" id="adv-target" class="input" value="40000" step="5000" min="5000"/></div>
          <div class="field"><button type="button" class="btn-primary" id="adv-run-btn" style="height:38px;">產出教育試算</button></div>
        </div>
      </div>

      <div id="adv-result"></div>
    `;

    const resEl = root.querySelector("#adv-result");

    async function runAdv() {
      const body = {
        age: Number(root.querySelector("#adv-age").value) || 35,
        retire_age: Number(root.querySelector("#adv-retire").value) || 65,
        current_assets: Number(root.querySelector("#adv-cur").value) || 0,
        monthly_invest: Number(root.querySelector("#adv-monthly").value) || 15000,
        risk_level: root.querySelector("#adv-risk").value,
        target_monthly_cashflow: Number(root.querySelector("#adv-target").value) || 40000,
      };
      const d = await post("/api/advisor/simulate", body);
      const gap = d.retirement_gap;
      const pr = d.projections;

      resEl.innerHTML = `
        <div class="grid-2" style="margin-bottom:14px;">
          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">教育性配置方向（合計 ${d.allocation_sum}%）</h2>
              <span class="badge badge-blue">${esc(d.inputs.risk_level)}型</span>
            </div>
            <div style="display:flex;height:18px;border-radius:999px;overflow:hidden;margin-bottom:14px;">
              ${d.allocation.map((a) => `<div style="width:${a.pct}%;background:${a.color};" title="${esc(a.bucket)} ${a.pct}%"></div>`).join("")}
            </div>
            ${d.allocation
              .map(
                (a) => `
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid #f1f5f9;">
                  <div>
                    <div style="font-weight:700;font-size:13.5px;"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${a.color};margin-right:6px;"></span>${esc(a.bucket)}</div>
                    <div class="text-muted" style="font-size:12px;">${esc(a.desc)}</div>
                  </div>
                  <strong class="num" style="font-size:16px;color:${a.color};">${a.pct}%</strong>
                </div>
              `
              )
              .join("")}
          </div>

          <div class="card">
            <div class="card-title-row">
              <h2 class="card-title">退休現金流缺口試算（累積 ${d.inputs.years_to_retire} 年）</h2>
              <span class="badge ${gap.monthly_gap <= 0 ? "badge-down" : "badge-warn"}">${esc(gap.status)}</span>
            </div>
            <div class="grid-2" style="gap:10px;margin-bottom:12px;">
              <div class="kpi-card"><div class="kpi-label">基準預估退休資產（假設年化 ${pr.base_return_pct}%）</div><div class="kpi-val">${fmtInt(pr.base_fv, " 元")}</div><div class="kpi-sub">保守 ${fmtInt(pr.conservative_fv)} ／ 樂觀 ${fmtInt(pr.optimistic_fv)}</div></div>
              <div class="kpi-card"><div class="kpi-label">預估退休後每月現金流（4.5%）</div><div class="kpi-val text-up">${fmtInt(gap.est_monthly_cashflow, " 元")}</div><div class="kpi-sub">目標：${fmtInt(gap.target_monthly_cashflow, " 元")}／月</div></div>
            </div>
            <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--ink-2);line-height:1.7;">
              ${gap.suggestions.map((s) => `<li>${esc(s)}</li>`).join("")}
            </ul>
          </div>
        </div>

        <div class="card">
          <div class="card-title-row"><h2 class="card-title">資產複利累積教育曲線（總投入本金 vs 基準預估資產）</h2></div>
          <div class="chart-box"><canvas id="adv-traj-canvas"></canvas></div>
        </div>
      `;

      const traj = d.trajectory || [];
      if (traj.length) {
        window.AppCharts.drawMultiLine(
          resEl.querySelector("#adv-traj-canvas"),
          traj.map((t) => `${t.age}歲`),
          [
            { label: "基準假設預估資產", values: traj.map((t) => t.projected), color: "#1d4ed8" },
            { label: "累計投入本金", values: traj.map((t) => t.invested), color: "#64748b", dashed: true },
          ],
          { height: 230, fillFirst: true }
        );
      }
    }

    root.querySelector("#adv-run-btn").addEventListener("click", runAdv);
    runAdv();
  }

  // ============================================================
  // 5. v1.5 均線多頭篩選 (ma-screener)
  // ============================================================
  async function renderMAScreener(root) {
    let combo = "5_10_20";
    let scope = "all";
    let aboveShort = true;
    let sort = "strength";
    let q = "";

    const COMBOS = [
      ["5_10_20", "5 > 10 > 20（短多頭）"],
      ["5_20_60", "5 > 20 > 60（波段多頭）"],
      ["10_20_60", "10 > 20 > 60（中線多頭）"],
      ["20_60_120", "20 > 60 > 120（長多頭）"],
      ["5_10_20_60_120", "5>10>20>60>120（全多頭）"],
    ];
    const SCOPES = [
      ["all", "全部市場"],
      ["twse", "上市"],
      ["tpex", "上櫃"],
      ["etf", "只看 ETF"],
      ["stock", "只看個股"],
    ];

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">均線多頭排列篩選（v1.5）</h1>
          <p class="page-subtitle">掃描台股上市櫃活躍個股與 ETF 每日盤後收盤價，篩出符合均線多頭排列條件之標的。</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:700;color:var(--ink-muted);margin-bottom:6px;">均線組合（5 種）</div>
          <div class="pill-row" id="ma-combos">
            ${COMBOS.map(([k, lbl]) => `<button type="button" class="pill-btn ${k === combo ? "active" : ""}" data-ma-combo="${k}">${lbl}</button>`).join("")}
          </div>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between;">
          <div class="pill-row" id="ma-scopes">
            ${SCOPES.map(([k, lbl]) => `<button type="button" class="pill-btn ${k === scope ? "active" : ""}" data-ma-scope="${k}">${lbl}</button>`).join("")}
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="ma-above-short" checked /> 股價站上最短均線
            </label>
            <select id="ma-sort" class="input" style="width:140px;padding:6px 8px;">
              <option value="strength">排序：排列強度</option>
              <option value="spread">排序：均線發散度</option>
              <option value="change">排序：當日漲跌幅</option>
              <option value="volume">排序：成交張數</option>
            </select>
            <input type="text" id="ma-search" class="input" style="width:160px;padding:6px 10px;" placeholder="篩選代號或名稱"/>
          </div>
        </div>
      </div>

      <div id="ma-result"></div>
    `;

    const resEl = root.querySelector("#ma-result");

    async function loadList() {
      resEl.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>篩選均線多頭標的中…</p></div>`;
      const qs = new URLSearchParams({ combo, scope, above_short: String(aboveShort), sort, q });
      const d = await get(`/api/screener/ma-bullish?${qs.toString()}`);

      resEl.innerHTML = `
        <div class="notice-box">
          資料日期：<strong>${esc(d.data_date || "--")}</strong>｜口徑：${esc(d.price_basis || "盤後未還原收盤價")}｜掃描活躍樣本 ${d.scanned_count} 檔，符合條件 <strong>${d.count} 檔</strong>。${esc(d.disclaimer || "")}
        </div>
        <div class="card">
          ${
            d.items.length
              ? `<div class="table-wrap"><table class="data-table">
                  <thead>
                    <tr>
                      <th>代號名稱</th>
                      <th class="num">收盤價</th>
                      <th class="num">漲跌幅</th>
                      <th class="num">5MA</th>
                      <th class="num">10MA</th>
                      <th class="num">20MA</th>
                      <th class="num">60MA</th>
                      <th class="num">120MA</th>
                      <th class="num">排列強度</th>
                      <th>動作</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${d.items
                      .map(
                        (it) => `
                        <tr>
                          <td>
                            <strong>${esc(it.code)}</strong> ${esc(it.name)}
                            <span class="badge ${it.is_etf ? "badge-blue" : "badge-gray"}" style="margin-left:4px;">${it.is_etf ? "ETF" : esc(it.market)}</span>
                          </td>
                          <td class="num"><strong>${fmtNum(it.close, 2)}</strong></td>
                          <td class="num ${signClass(it.change_pct)}">${fmtSigned(it.change_pct, 2, "%")}</td>
                          <td class="num">${fmtNum(it.ma5, 2)}</td>
                          <td class="num">${fmtNum(it.ma10, 2)}</td>
                          <td class="num">${fmtNum(it.ma20, 2)}</td>
                          <td class="num">${fmtNum(it.ma60, 2)}</td>
                          <td class="num">${fmtNum(it.ma120, 2)}</td>
                          <td class="num"><span class="badge badge-blue">${fmtNum(it.strength, 1)}</span></td>
                          <td style="white-space:nowrap;">
                            <button type="button" class="btn-primary btn-xs" data-ma-analyze="${esc(it.code)}">分析</button>
                            ${it.is_etf ? `<button type="button" class="btn-outline btn-xs" data-ma-etf="${esc(it.code)}">ETF詳情</button>` : ""}
                          </td>
                        </tr>
                      `
                      )
                      .join("")}
                  </tbody>
                </table></div>`
              : `<div class="text-muted" style="text-align:center;padding:28px;">目前條件下沒有符合的標的，可放寬均線組合或關閉「股價站上最短均線」。</div>`
          }
        </div>
      `;

      resEl.querySelectorAll("[data-ma-analyze]").forEach((b) => {
        b.addEventListener("click", () => window.AppRouter.openStock(b.dataset.maAnalyze, "stock-overview"));
      });
      resEl.querySelectorAll("[data-ma-etf]").forEach((b) => {
        b.addEventListener("click", () => window.AppRouter.go("etf-detail", { code: b.dataset.maEtf }));
      });
    }

    root.querySelectorAll("[data-ma-combo]").forEach((b) => {
      b.addEventListener("click", () => {
        combo = b.dataset.maCombo;
        root.querySelectorAll("[data-ma-combo]").forEach((x) => x.classList.toggle("active", x === b));
        loadList();
      });
    });
    root.querySelectorAll("[data-ma-scope]").forEach((b) => {
      b.addEventListener("click", () => {
        scope = b.dataset.maScope;
        root.querySelectorAll("[data-ma-scope]").forEach((x) => x.classList.toggle("active", x === b));
        loadList();
      });
    });
    root.querySelector("#ma-above-short").addEventListener("change", (ev) => { aboveShort = ev.target.checked; loadList(); });
    root.querySelector("#ma-sort").addEventListener("change", (ev) => { sort = ev.target.value; loadList(); });
    root.querySelector("#ma-search").addEventListener("input", (ev) => { q = ev.target.value; loadList(); });

    loadList();
  }

  return { renderMarketRisk, renderPortfolio, renderDCA, renderAdvisor, renderMAScreener };
})();
