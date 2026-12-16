/* ============================================================
   股海萬事通 v1.5 — API Client, Unified Autocomplete, Shared Watchlist & Formatters
   ============================================================ */

window.AppAPI = (() => {
  const WL_KEY = "stock_master_watchlist_v1";
  const ALERTS_KEY = "stock_master_alerts_v1";
  const PORT_KEY = "stock_master_portfolio_v1";

  async function get(url) {
    const resp = await fetch(url, { cache: "no-store" });
    if (!resp.ok) {
      let msg = `請求失敗 (${resp.status})`;
      try {
        const j = await resp.json();
        if (j && j.detail) msg = j.detail;
      } catch (_) {}
      throw new Error(msg);
    }
    return resp.json();
  }

  async function post(url, body) {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      let msg = `請求失敗 (${resp.status})`;
      try {
        const j = await resp.json();
        if (j && j.detail) msg = j.detail;
      } catch (_) {}
      throw new Error(msg);
    }
    return resp.json();
  }

  // ---- Shared Watchlist (synced between ETF & Stock Analysis) ----
  function getWatchlist() {
    try {
      const raw = localStorage.getItem(WL_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const defaults = [
      { code: "2330", name: "台積電", type: "上市" },
      { code: "0050", name: "元大台灣50", type: "ETF" },
      { code: "0056", name: "元大高股息", type: "ETF" },
      { code: "00878", name: "國泰永續高股息", type: "ETF" },
      { code: "00919", name: "群益台灣精選高息", type: "ETF" },
    ];
    localStorage.setItem(WL_KEY, JSON.stringify(defaults));
    return defaults;
  }

  function saveWatchlist(list) {
    localStorage.setItem(WL_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent("watchlist-updated", { detail: list }));
  }

  function isInWatchlist(code) {
    const c = String(code || "").toUpperCase();
    return getWatchlist().some((x) => x.code.toUpperCase() === c);
  }

  function toggleWatchlist(item) {
    const list = getWatchlist();
    const c = String(item.code).toUpperCase();
    const idx = list.findIndex((x) => x.code.toUpperCase() === c);
    if (idx >= 0) {
      list.splice(idx, 1);
      saveWatchlist(list);
      toast(`已將 ${c} ${item.name || ""} 移出自選股`);
      return false;
    } else {
      list.unshift({ code: c, name: item.name || c, type: item.type || "上市" });
      saveWatchlist(list);
      toast(`已加入自選股：${c} ${item.name || ""}`);
      return true;
    }
  }

  // ---- Position Alerts (localStorage) ----
  function getAlerts() {
    try {
      return JSON.parse(localStorage.getItem(ALERTS_KEY) || "[]");
    } catch (_) {
      return [];
    }
  }
  function saveAlerts(list) {
    localStorage.setItem(ALERTS_KEY, JSON.stringify(list));
  }

  // ---- Saved Portfolio (localStorage) ----
  function getSavedPortfolio() {
    try {
      return JSON.parse(localStorage.getItem(PORT_KEY) || "[]");
    } catch (_) {
      return [];
    }
  }
  function savePortfolio(list) {
    localStorage.setItem(PORT_KEY, JSON.stringify(list));
  }

  // ---- Toast ----
  function toast(msg) {
    const root = document.getElementById("toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  // ---- Formatting Helpers ----
  function fmtNum(v, digits = 2, suffix = "") {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "無資料";
    const n = Number(v);
    return n.toLocaleString("zh-TW", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + suffix;
  }

  function fmtInt(v, suffix = "") {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "無資料";
    return Math.round(Number(v)).toLocaleString("zh-TW") + suffix;
  }

  function fmtSigned(v, digits = 2, suffix = "") {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "無資料";
    const n = Number(v);
    const sign = n > 0 ? "+" : "";
    return sign + n.toLocaleString("zh-TW", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + suffix;
  }

  function signClass(v) {
    if (v === null || v === undefined || Number(v) === 0) return "";
    return Number(v) > 0 ? "text-up" : "text-down";
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ============================================================
  // Unified Name / Code Autocomplete Widget (v1.0 strict rules)
  // - Partial name shows code + name + 上市/上櫃/ETF badge
  // - Click or ArrowUp/ArrowDown + Enter
  // - Exact or unique match directly confirms on Enter
  // - Multiple close matches stay listed for user selection (never guesses)
  // - No matches explicitly says 找不到
  // ============================================================
  function mountAutocomplete(container, options = {}) {
    const {
      placeholder = "輸入股號或名稱（例：2330、台積、0050、台灣50）",
      onlyEtf = false,
      buttonLabel = "",
      onSelect = () => {},
      inputId = "",
      clearOnSelect = false,
    } = options;

    container.innerHTML = `
      <div class="ac-wrap">
        <div class="ac-input-row">
          <input type="text" class="ac-input" ${inputId ? `id="${esc(inputId)}"` : ""} placeholder="${esc(placeholder)}" autocomplete="off" />
          ${buttonLabel ? `<button type="button" class="btn-primary btn-sm ac-go-btn">${esc(buttonLabel)}</button>` : ""}
        </div>
        <div class="ac-dropdown" role="listbox"></div>
      </div>
    `;

    const input = container.querySelector(".ac-input");
    const dd = container.querySelector(".ac-dropdown");
    const goBtn = container.querySelector(".ac-go-btn");

    let items = [];
    let activeIdx = -1;
    let lastData = null;
    let timer = null;

    function renderDropdown(data) {
      lastData = data;
      items = data.matches || [];
      activeIdx = -1;
      if (!data.query) {
        if (!items.length) { dd.classList.remove("open"); return; }
        dd.innerHTML = `<div class="ac-hint">熱門標的（可直接輸入中文名稱或代號搜尋）</div>` + items.map((it, i) => rowHtml(it, i)).join("");
        dd.classList.add("open");
        bindRowClicks();
        return;
      }
      if (!items.length) {
        dd.innerHTML = `<div class="ac-empty">查無符合「${esc(data.query)}」的上市櫃股票或 ETF</div>`;
        dd.classList.add("open");
        return;
      }
      let head = "";
      if (data.total_matches > 1 && !data.exact) {
        head = `<div class="ac-hint">找到 ${data.total_matches} 筆相近標的，請點選或用方向鍵 ↑↓ + Enter 選擇</div>`;
      }
      dd.innerHTML = head + items.map((it, i) => rowHtml(it, i)).join("");
      dd.classList.add("open");
      bindRowClicks();
    }

    function rowHtml(it, i) {
      const bCls = it.type === "ETF" ? "badge-blue" : "badge-gray";
      const priceTxt = it.close != null ? fmtNum(it.close, 2) : "--";
      return `
        <div class="ac-item" data-idx="${i}" role="option">
          <div class="ac-item-main">
            <span class="ac-code">${esc(it.code)}</span>
            <span class="ac-name">${esc(it.name)}</span>
            <span class="badge ${bCls}">${esc(it.type)}</span>
          </div>
          <span class="num text-muted" style="font-size:12px;">${priceTxt}</span>
        </div>
      `;
    }

    function bindRowClicks() {
      dd.querySelectorAll(".ac-item").forEach((el) => {
        el.addEventListener("mousedown", (ev) => {
          ev.preventDefault();
          const idx = Number(el.dataset.idx);
          if (items[idx]) pick(items[idx]);
        });
      });
    }

    function pick(it) {
      dd.classList.remove("open");
      if (clearOnSelect) {
        input.value = "";
      } else {
        input.value = `${it.code} ${it.name}`;
      }
      onSelect(it);
    }

    async function queryNow(qStr) {
      const url = `/api/search?q=${encodeURIComponent(qStr)}&only_etf=${onlyEtf ? "true" : "false"}&limit=15`;
      try {
        const data = await get(url);
        renderDropdown(data);
        return data;
      } catch (_) {
        return null;
      }
    }

    async function handleEnterOrGo() {
      const raw = input.value.trim();
      if (!raw) return;
      if (activeIdx >= 0 && items[activeIdx]) {
        pick(items[activeIdx]);
        return;
      }
      // Always fetch fresh if needed
      const qTerm = raw.split(/\s+/)[0];
      const data = (lastData && (lastData.query === raw || lastData.query === qTerm))
        ? lastData
        : await queryNow(raw);
      if (!data) return;

      if (data.exact) {
        pick(data.exact);
      } else if (data.unique && data.matches.length === 1) {
        pick(data.matches[0]);
      } else if (data.matches.length > 1) {
        // Check if query has "CODE NAME" format where first token matches exact code
        const exactByCode = data.matches.find((m) => m.code.toUpperCase() === qTerm.toUpperCase());
        if (exactByCode) {
          pick(exactByCode);
        } else {
          // Strict rule: DO NOT GUESS when multiple matches! Show list & inform user.
          renderDropdown(data);
          toast(`「${raw}」有多筆相近結果，請從清單點選目標標的`);
        }
      } else {
        renderDropdown(data);
        toast(`查無符合「${raw}」的股票或 ETF`);
      }
    }

    input.addEventListener("focus", () => {
      if (!input.value.trim()) queryNow("");
      else queryNow(input.value.trim());
    });

    input.addEventListener("input", () => {
      clearTimeout(timer);
      const v = input.value.trim();
      timer = setTimeout(() => queryNow(v), 120);
    });

    input.addEventListener("keydown", (ev) => {
      const rowEls = dd.querySelectorAll(".ac-item");
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (!rowEls.length) return;
        activeIdx = (activeIdx + 1) % rowEls.length;
        rowEls.forEach((el, idx) => el.classList.toggle("selected", idx === activeIdx));
        rowEls[activeIdx].scrollIntoView({ block: "nearest" });
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (!rowEls.length) return;
        activeIdx = (activeIdx - 1 + rowEls.length) % rowEls.length;
        rowEls.forEach((el, idx) => el.classList.toggle("selected", idx === activeIdx));
        rowEls[activeIdx].scrollIntoView({ block: "nearest" });
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        handleEnterOrGo();
      } else if (ev.key === "Escape") {
        dd.classList.remove("open");
      }
    });

    input.addEventListener("blur", () => {
      setTimeout(() => dd.classList.remove("open"), 160);
    });

    if (goBtn) {
      goBtn.addEventListener("click", () => handleEnterOrGo());
    }

    return { input, setValue: (v) => { input.value = v; } };
  }

  return {
    get,
    post,
    getWatchlist,
    saveWatchlist,
    isInWatchlist,
    toggleWatchlist,
    getAlerts,
    saveAlerts,
    getSavedPortfolio,
    savePortfolio,
    toast,
    fmtNum,
    fmtInt,
    fmtSigned,
    signClass,
    esc,
    mountAutocomplete,
  };
})();
