/* ============================================================
   股海萬事通 v1.5 — SPA Router, Global Search, Sidebar Sync & App Init (app.js)
   ============================================================ */

window.AppRouter = (() => {
  const { get, post, getWatchlist, toast, mountAutocomplete } = window.AppAPI;

  let metaGlobal = {};
  let currentRoute = "stock-overview";
  let currentRouteParams = {};
  let currentStockCode = "2330";
  let refreshPollTimer = null;

  const mainEl = document.getElementById("main-content");
  const sidebarEl = document.getElementById("sidebar");
  const backdropEl = document.getElementById("sidebar-backdrop");

  function closeMobileDrawer() {
    sidebarEl.classList.remove("open");
    backdropEl.classList.remove("open");
  }

  function syncNavActive(route) {
    const mapped = route === "etf-category" || route === "etf-detail" ? "etf-wall" : route;
    document.querySelectorAll("#sidebar-nav .nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.route === mapped);
    });
    document.querySelectorAll("#mobile-quick-nav .mq-btn").forEach((btn) => {
      const r = btn.dataset.route;
      const isStockGroup = mapped.startsWith("stock-");
      btn.classList.toggle("active", r === mapped || (r === "stock-overview" && isStockGroup));
    });
  }

  function syncWatchlistBadge() {
    const el = document.getElementById("sidebar-wl-count");
    if (el) el.textContent = String(getWatchlist().length);
  }

  function applyMetaToChrome(meta) {
    if (!meta) return;
    metaGlobal = meta;
    const etfCnt = meta.etf_count || 0;
    const elSideCnt = document.getElementById("sidebar-etf-count");
    const elMqCnt = document.getElementById("mq-etf-count");
    if (elSideCnt) elSideCnt.textContent = String(etfCnt);
    if (elMqCnt) elMqCnt.textContent = String(etfCnt);
    const dd = meta.data_date || "--";
    const elSideDate = document.getElementById("sidebar-data-date");
    const elTopDate = document.getElementById("topbar-data-date");
    if (elSideDate) elSideDate.textContent = dd;
    if (elTopDate) elTopDate.textContent = dd;
    const rb = meta.market_risk_banner || {};
    const rp = document.getElementById("sidebar-risk-pill");
    if (rp && rb.score != null) {
      rp.textContent = `${rb.score} ${rb.zone}`;
      rp.style.background = rb.zone_color || "#1d4ed8";
      rp.style.color = "#fff";
    }
  }

  function setRefreshBtnState(updating, pct = 0, stage = "") {
    const btn = document.getElementById("btn-manual-refresh");
    if (!btn) return;
    if (updating) {
      btn.disabled = true;
      btn.textContent = pct > 0 ? `↻ 同步中 ${pct}%…` : "↻ 同步盤後資料中…";
      btn.title = stage || "正在同步最新盤後資料…";
    } else {
      btn.disabled = false;
      btn.textContent = "↻ 同步盤後資料";
      btn.title = "立即重新同步盤後資料";
    }
  }

  function watchRefreshProgress(silentStart = false) {
    if (refreshPollTimer) return;
    let attempts = 0;
    const maxAttempts = 120; // ~3 minutes cap

    const pollOnce = async () => {
      attempts += 1;
      try {
        const meta = await get(`/api/meta?_t=${Date.now()}`);
        const us = meta.update_status || {};
        if (meta.updating) {
          setRefreshBtnState(true, us.progress || 0, us.stage || "");
          if (attempts >= maxAttempts) {
            clearInterval(refreshPollTimer);
            refreshPollTimer = null;
            setRefreshBtnState(false);
            toast("背景更新時間較長，請稍後重新整理頁面確認最新日期");
          }
          return;
        }
        // Finished!
        clearInterval(refreshPollTimer);
        refreshPollTimer = null;
        setRefreshBtnState(false);
        const prevDate = metaGlobal.data_date;
        applyMetaToChrome(meta);

        if (us.status === "error") {
          toast("更新失敗：" + (us.error || "無法連線至官方資料源，請稍後重試"));
        } else {
          const dd = meta.data_date || "--";
          const sec = us.elapsed_sec != null ? `（耗時 ${us.elapsed_sec} 秒）` : "";
          const warnTxt = Array.isArray(us.warnings) && us.warnings.length ? `；提醒：${us.warnings[0]}` : "";
          if (!silentStart || dd !== prevDate || us.status === "success") {
            toast(`盤後資料已更新至 ${dd}${sec}${warnTxt}`);
          }
          await go(currentRoute, currentRouteParams);
        }
      } catch (err) {
        if (attempts >= 5) {
          clearInterval(refreshPollTimer);
          refreshPollTimer = null;
          setRefreshBtnState(false);
          toast("檢查更新狀態失敗：" + (err.message || err));
        }
      }
    };

    setRefreshBtnState(true, 5, "正在連線官方資料源…");
    refreshPollTimer = setInterval(pollOnce, 1500);
    setTimeout(pollOnce, 800);
  }

  async function go(route, params = {}) {
    currentRoute = route;
    currentRouteParams = params || {};
    closeMobileDrawer();
    syncNavActive(route);
    window.scrollTo({ top: 0, behavior: "instant" });

    try {
      if (route === "etf-wall") {
        await window.ViewsETF.renderWall(mainEl);
      } else if (route === "etf-category") {
        await window.ViewsETF.renderCategory(mainEl, params);
      } else if (route === "etf-detail") {
        await window.ViewsETF.renderDetail(mainEl, params);
      } else if (route === "etf-compare") {
        await window.ViewsETF.renderCompare(mainEl);
      } else if (route === "dividend-calendar") {
        await window.ViewsETF.renderDividendCalendar(mainEl);
      } else if (route === "market-risk") {
        await window.ViewsTools.renderMarketRisk(mainEl);
      } else if (route === "portfolio") {
        await window.ViewsTools.renderPortfolio(mainEl);
      } else if (route === "dca") {
        await window.ViewsTools.renderDCA(mainEl);
      } else if (route === "advisor") {
        await window.ViewsTools.renderAdvisor(mainEl);
      } else if (route === "ma-screener") {
        await window.ViewsTools.renderMAScreener(mainEl);
      } else if (route === "manual") {
        window.ViewsManual.render(mainEl);
      } else if (route === "stock-overview") {
        const code = params.code || currentStockCode;
        currentStockCode = code;
        await window.ViewsStock.renderOverview(mainEl, code, metaGlobal);
      } else if (route === "stock-kline") {
        await window.ViewsStock.renderKline(mainEl, params.code || currentStockCode);
      } else if (route === "stock-chips") {
        await window.ViewsStock.renderChips(mainEl, params.code || currentStockCode);
      } else if (route === "stock-fundamentals") {
        await window.ViewsStock.renderFundamentals(mainEl, params.code || currentStockCode);
      } else if (route === "stock-ai") {
        await window.ViewsStock.renderAI(mainEl, params.code || currentStockCode);
      } else if (route === "stock-compare") {
        await window.ViewsStock.renderCompareBacktest(mainEl, params.code || currentStockCode);
      } else if (route === "stock-industry") {
        await window.ViewsStock.renderIndustry(mainEl, params.code || currentStockCode);
      } else if (route === "stock-watchlist") {
        await window.ViewsStock.renderWatchlistAlerts(mainEl, params.code || currentStockCode);
      } else if (route === "stock-report") {
        await window.ViewsStock.renderReportNews(mainEl, params.code || currentStockCode);
      } else {
        await window.ViewsStock.renderOverview(mainEl, currentStockCode, metaGlobal);
      }
    } catch (err) {
      mainEl.innerHTML = `<div class="card"><h2 class="text-up">載入發生錯誤</h2><p>${window.AppAPI.esc(err.message || err)}</p><button class="btn-primary btn-sm" onclick="window.AppRouter.go('stock-overview')">返回個股總覽</button></div>`;
    }
  }

  function openStock(code, subRoute = "stock-overview") {
    currentStockCode = String(code || "2330").toUpperCase();
    go(subRoute, { code: currentStockCode });
  }

  async function init() {
    // Wire sidebar & mobile nav
    document.querySelectorAll("#sidebar-nav .nav-item").forEach((btn) => {
      btn.addEventListener("click", () => go(btn.dataset.route));
    });
    document.querySelectorAll("#mobile-quick-nav .mq-btn").forEach((btn) => {
      btn.addEventListener("click", () => go(btn.dataset.route));
    });
    document.getElementById("btn-top-manual").addEventListener("click", () => go("manual"));
    document.getElementById("btn-open-sidebar").addEventListener("click", () => {
      sidebarEl.classList.add("open");
      backdropEl.classList.add("open");
    });
    document.getElementById("btn-close-sidebar").addEventListener("click", closeMobileDrawer);
    backdropEl.addEventListener("click", closeMobileDrawer);

    // Mount unified topbar search autocomplete (supports code OR Chinese name for all stocks + ETFs)
    mountAutocomplete(document.getElementById("global-ac-container"), {
      inputId: "global-search-input",
      placeholder: "搜尋股號或名稱（例：台積、2330、台灣50、0050）",
      buttonLabel: "分析",
      onSelect: (it) => {
        // When on ETF wall/category/detail and selecting an ETF -> open ETF detail; otherwise open Stock AI Analysis (which also has 1-click jump to ETF detail!)
        if (it.type === "ETF" && (currentRoute === "etf-wall" || currentRoute === "etf-category" || currentRoute === "etf-detail")) {
          go("etf-detail", { code: it.code });
        } else {
          openStock(it.code, "stock-overview");
        }
      },
    });

    // Manual refresh trigger with live progress polling & automatic UI reload
    document.getElementById("btn-manual-refresh").addEventListener("click", async () => {
      try {
        setRefreshBtnState(true, 3, "正在觸發盤後資料同步…");
        const res = await post("/api/admin/refresh", {});
        toast(res.message || "已開始同步盤後資料…");
        watchRefreshProgress(false);
      } catch (e) {
        setRefreshBtnState(false);
        toast("觸發更新失敗：" + e.message);
      }
    });

    window.addEventListener("watchlist-updated", syncWatchlistBadge);
    syncWatchlistBadge();

    // Load global metadata (ETF count, data date, market risk banner)
    try {
      const meta = await get(`/api/meta?_t=${Date.now()}`);
      applyMetaToChrome(meta);
      if (meta.updating) {
        watchRefreshProgress(true);
      }
    } catch (_) {}

    // Opening app goes directly to Individual Stock AI Analysis Overview (v1.0 requirement)
    go("stock-overview", { code: "2330" });
  }

  document.addEventListener("DOMContentLoaded", init);
  return { go, openStock };
})();
