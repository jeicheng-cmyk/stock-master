/* ============================================================
   股海萬事通 v1.5 — 互動式 Canvas/SVG 專業圖表引擎 (charts.js)
   無外部 CDN 圖表依賴，離線穩定、高解析 DPR 繪製、支援 PNG 匯出
   ============================================================ */

window.AppCharts = (() => {
  const PALETTE = ["#1d4ed8", "#d93025", "#0f9d58", "#d97706", "#0891b2", "#6366f1", "#be123c", "#475569"];

  function setupCanvas(canvas, heightPx = 240) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const parentW = Math.max(280, canvas.parentElement ? canvas.parentElement.clientWidth : 560);
    canvas.style.width = parentW + "px";
    canvas.style.height = heightPx + "px";
    canvas.width = Math.round(parentW * dpr);
    canvas.height = Math.round(heightPx * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, parentW, heightPx);
    return { ctx, w: parentW, h: heightPx };
  }

  // ---- 1. K-Line Candlestick + MA + Bollinger + Volume ----
  function drawKline(canvas, bars, indicators, opts = {}) {
    const { showBB = true, showMA = true, count = 90, height = 300 } = opts;
    const { ctx, w, h } = setupCanvas(canvas, height);
    if (!bars || !bars.length) {
      ctx.fillStyle = "#64748b";
      ctx.font = "13px Noto Sans TC, sans-serif";
      ctx.fillText("無歷史 K 線資料", 20, 40);
      return;
    }

    const startIdx = Math.max(0, bars.length - count);
    const slice = bars.slice(startIdx);
    const n = slice.length;
    const pad = { top: 18, right: 56, bottom: 24, left: 10 };
    const priceH = (h - pad.top - pad.bottom) * 0.74;
    const volTop = pad.top + priceH + 10;
    const volH = h - volTop - pad.bottom;
    const plotW = w - pad.left - pad.right;

    let minP = Infinity, maxP = -Infinity, maxV = 1;
    slice.forEach((b, i) => {
      const idx = startIdx + i;
      minP = Math.min(minP, b.low);
      maxP = Math.max(maxP, b.high);
      maxV = Math.max(maxV, b.volume || 0);
      if (showBB && indicators) {
        if (indicators.bb_upper?.[idx] != null) maxP = Math.max(maxP, indicators.bb_upper[idx]);
        if (indicators.bb_lower?.[idx] != null) minP = Math.min(minP, indicators.bb_lower[idx]);
      }
    });
    const spanP = Math.max(0.01, maxP - minP);
    minP -= spanP * 0.05;
    maxP += spanP * 0.05;

    const xOf = (i) => pad.left + ((i + 0.5) / n) * plotW;
    const yOf = (p) => pad.top + ((maxP - p) / (maxP - minP)) * priceH;

    // Horizontal grid & price axis
    ctx.strokeStyle = "#f1f5f9";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#64748b";
    ctx.font = "11px Inter, sans-serif";
    ctx.textAlign = "left";
    for (let g = 0; g <= 4; g++) {
      const y = pad.top + (priceH * g) / 4;
      const pv = maxP - ((maxP - minP) * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillText(pv.toFixed(pv >= 100 ? 1 : 2), w - pad.right + 5, y + 4);
    }

    // Bollinger Band fill
    if (showBB && indicators?.bb_upper && indicators?.bb_lower) {
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        const u = indicators.bb_upper[startIdx + i];
        if (u != null) {
          if (!started) { ctx.moveTo(xOf(i), yOf(u)); started = true; }
          else ctx.lineTo(xOf(i), yOf(u));
        }
      }
      for (let i = n - 1; i >= 0; i--) {
        const l = indicators.bb_lower[startIdx + i];
        if (l != null) ctx.lineTo(xOf(i), yOf(l));
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(37, 99, 235, 0.07)";
      ctx.fill();
      ctx.restore();
    }

    // Candlesticks + Volume bars (Taiwan convention: Red Up, Green Down)
    const barW = Math.max(2, Math.min(10, (plotW / n) * 0.68));
    slice.forEach((b, i) => {
      const x = xOf(i);
      const isUp = b.close >= b.open;
      const col = isUp ? "#d93025" : "#0f9d58";
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.2;

      // Wick
      ctx.beginPath();
      ctx.moveTo(x, yOf(b.high));
      ctx.lineTo(x, yOf(b.low));
      ctx.stroke();

      // Body
      const yO = yOf(b.open);
      const yC = yOf(b.close);
      const bodyTop = Math.min(yO, yC);
      const bodyH = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(x - barW / 2, bodyTop, barW, bodyH);

      // Volume
      const vh = ((b.volume || 0) / maxV) * volH;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x - barW / 2, volTop + volH - vh, barW, vh);
      ctx.globalAlpha = 1;
    });

    // Moving Averages
    if (showMA && indicators) {
      const maDefs = [
        ["ma5", "#f59e0b"],
        ["ma20", "#2563eb"],
        ["ma60", "#0d9488"],
      ];
      maDefs.forEach(([key, color]) => {
        const arr = indicators[key];
        if (!arr) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let st = false;
        for (let i = 0; i < n; i++) {
          const v = arr[startIdx + i];
          if (v != null) {
            if (!st) { ctx.moveTo(xOf(i), yOf(v)); st = true; }
            else ctx.lineTo(xOf(i), yOf(v));
          }
        }
        ctx.stroke();
      });
    }

    // X-axis date ticks
    ctx.fillStyle = "#64748b";
    ctx.font = "10.5px Inter, sans-serif";
    ctx.textAlign = "center";
    const step = Math.max(1, Math.floor(n / 5));
    for (let i = 0; i < n; i += step) {
      ctx.fillText(slice[i].date.slice(2), xOf(i), h - 6);
    }
  }

  // ---- 2. Sub-indicator Chart (KD / MACD / RSI) ----
  function drawOscillator(canvas, bars, indicators, mode = "kd", count = 90) {
    const { ctx, w, h } = setupCanvas(canvas, 136);
    if (!bars || !bars.length || !indicators) return;
    const startIdx = Math.max(0, bars.length - count);
    const n = bars.length - startIdx;
    const pad = { top: 14, right: 56, bottom: 20, left: 10 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;
    const xOf = (i) => pad.left + ((i + 0.5) / n) * plotW;

    if (mode === "kd" || mode === "rsi") {
      const yOf = (v) => pad.top + ((100 - v) / 100) * plotH;
      // 80 / 50 / 20 guide lines
      [80, 50, 20].forEach((lvl) => {
        ctx.strokeStyle = lvl === 50 ? "#e2e8f0" : "#cbd5e1";
        ctx.setLineDash(lvl === 50 ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(pad.left, yOf(lvl));
        ctx.lineTo(w - pad.right, yOf(lvl));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#64748b";
        ctx.font = "10px Inter, sans-serif";
        ctx.fillText(String(lvl), w - pad.right + 6, yOf(lvl) + 3);
      });

      const drawLine = (arr, col) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let st = false;
        for (let i = 0; i < n; i++) {
          const v = arr?.[startIdx + i];
          if (v != null) {
            if (!st) { ctx.moveTo(xOf(i), yOf(v)); st = true; }
            else ctx.lineTo(xOf(i), yOf(v));
          }
        }
        ctx.stroke();
      };
      if (mode === "kd") {
        drawLine(indicators.k, "#d93025");
        drawLine(indicators.d, "#2563eb");
      } else {
        drawLine(indicators.rsi14, "#1d4ed8");
      }
    } else if (mode === "macd") {
      let maxA = 0.01;
      for (let i = 0; i < n; i++) {
        const idx = startIdx + i;
        ["dif", "dea", "osc"].forEach((k) => {
          const v = indicators[k]?.[idx];
          if (v != null) maxA = Math.max(maxA, Math.abs(v));
        });
      }
      const yOf = (v) => pad.top + ((maxA - v) / (2 * maxA)) * plotH;
      const y0 = yOf(0);
      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath(); ctx.moveTo(pad.left, y0); ctx.lineTo(w - pad.right, y0); ctx.stroke();

      const bw = Math.max(2, (plotW / n) * 0.6);
      for (let i = 0; i < n; i++) {
        const v = indicators.osc?.[startIdx + i];
        if (v == null) continue;
        ctx.fillStyle = v >= 0 ? "rgba(217,48,37,0.65)" : "rgba(15,157,88,0.65)";
        const yv = yOf(v);
        ctx.fillRect(xOf(i) - bw / 2, Math.min(y0, yv), bw, Math.abs(yv - y0));
      }
      [["dif", "#2563eb"], ["dea", "#f59e0b"]].forEach(([k, col]) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let st = false;
        for (let i = 0; i < n; i++) {
          const v = indicators[k]?.[startIdx + i];
          if (v != null) {
            if (!st) { ctx.moveTo(xOf(i), yOf(v)); st = true; }
            else ctx.lineTo(xOf(i), yOf(v));
          }
        }
        ctx.stroke();
      });
    }
  }

  // ---- 3. Multi-Line Chart (Normalized Total Return / DCA Growth / Risk Trend) ----
  function drawMultiLine(canvas, dates, seriesList, opts = {}) {
    const { height = 240, ySuffix = "", fillFirst = false, refLine = null } = opts;
    const { ctx, w, h } = setupCanvas(canvas, height);
    if (!dates || !dates.length || !seriesList || !seriesList.length) {
      ctx.fillStyle = "#64748b";
      ctx.font = "13px Noto Sans TC, sans-serif";
      ctx.fillText("暫無足夠歷史走勢資料", 20, 40);
      return;
    }

    const pad = { top: 24, right: 16, bottom: 28, left: 58 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    let minY = Infinity, maxY = -Infinity;
    seriesList.forEach((s) => {
      (s.values || []).forEach((v) => {
        if (v != null) {
          minY = Math.min(minY, v);
          maxY = Math.max(maxY, v);
        }
      });
    });
    if (refLine != null) { minY = Math.min(minY, refLine); maxY = Math.max(maxY, refLine); }
    if (!Number.isFinite(minY)) return;
    const span = Math.max(0.01, maxY - minY);
    minY -= span * 0.08;
    maxY += span * 0.08;

    const xOf = (i) => pad.left + (i / Math.max(1, dates.length - 1)) * plotW;
    const yOf = (v) => pad.top + ((maxY - v) / (maxY - minY)) * plotH;

    // Gridlines
    ctx.strokeStyle = "#f1f5f9";
    ctx.fillStyle = "#64748b";
    ctx.font = "11px Inter, sans-serif";
    ctx.textAlign = "right";
    for (let g = 0; g <= 4; g++) {
      const y = pad.top + (plotH * g) / 4;
      const val = maxY - ((maxY - minY) * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      const lbl = Math.abs(val) >= 10000 ? (val / 10000).toFixed(0) + "萬" : val.toFixed(val >= 100 ? 0 : 1);
      ctx.fillText(lbl + ySuffix, pad.left - 6, y + 4);
    }

    if (refLine != null) {
      ctx.strokeStyle = "#94a3b8";
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(pad.left, yOf(refLine)); ctx.lineTo(w - pad.right, yOf(refLine)); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Legend top
    let lx = pad.left;
    ctx.textAlign = "left";
    ctx.font = "11.5px Noto Sans TC, sans-serif";
    seriesList.forEach((s, idx) => {
      const col = s.color || PALETTE[idx % PALETTE.length];
      ctx.fillStyle = col;
      ctx.fillRect(lx, 6, 10, 10);
      ctx.fillStyle = "#334155";
      ctx.fillText(s.label || "", lx + 14, 15);
      lx += ctx.measureText(s.label || "").width + 28;
    });

    // Lines
    seriesList.forEach((s, idx) => {
      const col = s.color || PALETTE[idx % PALETTE.length];
      const vals = s.values || [];
      ctx.strokeStyle = col;
      ctx.lineWidth = s.dashed ? 1.6 : 2.1;
      if (s.dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let st = false;
      vals.forEach((v, i) => {
        if (v != null) {
          if (!st) { ctx.moveTo(xOf(i), yOf(v)); st = true; }
          else ctx.lineTo(xOf(i), yOf(v));
        }
      });
      ctx.stroke();
      ctx.setLineDash([]);

      if (fillFirst && idx === 0 && vals.length > 1) {
        ctx.lineTo(xOf(vals.length - 1), pad.top + plotH);
        ctx.lineTo(xOf(0), pad.top + plotH);
        ctx.closePath();
        ctx.fillStyle = "rgba(29, 78, 216, 0.08)";
        ctx.fill();
      }
    });

    // X ticks
    ctx.fillStyle = "#64748b";
    ctx.font = "10.5px Inter, sans-serif";
    ctx.textAlign = "center";
    const step = Math.max(1, Math.floor(dates.length / 5));
    for (let i = 0; i < dates.length; i += step) {
      ctx.fillText(dates[i].slice(0, 7), xOf(i), h - 8);
    }
  }

  // ---- 4. Monthly Cashflow / Generic Bar Chart ----
  function drawBarChart(canvas, labels, values, opts = {}) {
    const { height = 210, color = "#1d4ed8", ySuffix = "", dualColor = false } = opts;
    const { ctx, w, h } = setupCanvas(canvas, height);
    if (!labels.length) return;
    const pad = { top: 20, right: 14, bottom: 28, left: 54 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    let minV = Math.min(0, ...values);
    let maxV = Math.max(1, ...values);
    if (dualColor) {
      const m = Math.max(Math.abs(minV), Math.abs(maxV), 1);
      minV = -m;
      maxV = m;
    } else {
      maxV *= 1.15;
    }
    const yOf = (v) => pad.top + ((maxV - v) / (maxV - minV)) * plotH;
    const y0 = yOf(0);

    ctx.strokeStyle = "#e2e8f0";
    ctx.beginPath(); ctx.moveTo(pad.left, y0); ctx.lineTo(w - pad.right, y0); ctx.stroke();

    const stepW = plotW / labels.length;
    const bw = Math.max(8, Math.min(34, stepW * 0.58));
    values.forEach((v, i) => {
      const cx = pad.left + stepW * (i + 0.5);
      const yv = yOf(v);
      ctx.fillStyle = dualColor ? (v >= 0 ? "#d93025" : "#0f9d58") : color;
      ctx.fillRect(cx - bw / 2, Math.min(y0, yv), bw, Math.max(1, Math.abs(yv - y0)));

      if (v !== 0 && labels.length <= 14) {
        ctx.fillStyle = "#334155";
        ctx.font = "10px Inter, sans-serif";
        ctx.textAlign = "center";
        const lbl = Math.abs(v) >= 10000 ? (v / 10000).toFixed(1) + "萬" : Math.round(v).toLocaleString();
        ctx.fillText(lbl, cx, v >= 0 ? yv - 4 : yv + 11);
      }

      ctx.fillStyle = "#64748b";
      ctx.font = "10.5px Noto Sans TC, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(labels[i], cx, h - 8);
    });

    ctx.fillStyle = "#64748b";
    ctx.font = "10.5px Inter, sans-serif";
    ctx.textAlign = "right";
    [maxV, (maxV + minV) / 2, minV].forEach((val) => {
      const lbl = Math.abs(val) >= 10000 ? (val / 10000).toFixed(0) + "萬" : Math.round(val).toString();
      ctx.fillText(lbl + ySuffix, pad.left - 6, yOf(val) + 4);
    });
  }

  // ---- 5. SVG Radar Chart (4 Dimensions AI Transparent Score) ----
  function svgRadar(dimensions) {
    const cx = 120, cy = 108, r = 74;
    const n = dimensions.length;
    const pt = (i, frac) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + Math.cos(ang) * r * frac, cy + Math.sin(ang) * r * frac];
    };
    let grids = "";
    [0.25, 0.5, 0.75, 1].forEach((f) => {
      const pts = Array.from({ length: n }, (_, i) => pt(i, f).join(",")).join(" ");
      grids += `<polygon points="${pts}" fill="none" stroke="#e2e8f0" stroke-width="1"/>`;
    });
    let axes = "";
    let labels = "";
    dimensions.forEach((d, i) => {
      const [x, y] = pt(i, 1);
      axes += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#cbd5e1" stroke-width="1"/>`;
      const [lx, ly] = pt(i, 1.24);
      labels += `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="600" fill="#334155">${d.name} ${d.score}</text>`;
    });
    const dataPts = dimensions.map((d, i) => pt(i, Math.max(0.08, (d.score || 0) / 100)).join(",")).join(" ");
    return `
      <svg viewBox="0 0 240 218" style="max-width:240px;margin:0 auto;display:block;">
        ${grids}${axes}
        <polygon points="${dataPts}" fill="rgba(29,78,216,0.18)" stroke="#1d4ed8" stroke-width="2"/>
        ${labels}
      </svg>
    `;
  }

  // ---- 6. SVG Market Risk Thermometer Gauge (0-100, 5 Zones) ----
  function svgThermometerGauge(score, zone, zoneColor) {
    const s = Math.max(0, Math.min(100, Number(score) || 0));
    const cx = 160, cy = 148, r = 112;
    const arc = (startPct, endPct, col) => {
      const a0 = Math.PI + (startPct / 100) * Math.PI;
      const a1 = Math.PI + (endPct / 100) * Math.PI;
      const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      return `<path d="M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}" fill="none" stroke="${col}" stroke-width="20" stroke-linecap="butt"/>`;
    };
    const needleAng = Math.PI + (s / 100) * Math.PI;
    const nx = cx + (r - 16) * Math.cos(needleAng);
    const ny = cy + (r - 16) * Math.sin(needleAng);

    return `
      <svg viewBox="0 0 320 206" style="max-width:340px;width:100%;margin:0 auto;display:block;">
        ${arc(0, 20, "#1d4ed8")}
        ${arc(20.5, 40, "#0284c7")}
        ${arc(40.5, 60, "#0f9d58")}
        ${arc(60.5, 80, "#d97706")}
        ${arc(80.5, 100, "#dc2626")}
        <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="#0f172a" stroke-width="3.5" stroke-linecap="round"/>
        <circle cx="${cx}" cy="${cy}" r="7" fill="#0f172a"/>
        <text x="${cx}" y="${cy + 32}" text-anchor="middle" font-size="30" font-weight="800" fill="${zoneColor || '#0f172a'}">${s.toFixed(1)}</text>
        <text x="${cx}" y="${cy + 50}" text-anchor="middle" font-size="13" font-weight="700" fill="#334155">${zone}區（0–100）</text>
        <text x="26" y="168" font-size="11" fill="#1d4ed8" font-weight="700">0 冰冷</text>
        <text x="160" y="22" text-anchor="middle" font-size="11" fill="#0f9d58" font-weight="700">50 中性</text>
        <text x="294" y="168" text-anchor="end" font-size="11" fill="#dc2626" font-weight="700">100 過熱</text>
      </svg>
    `;
  }

  // ---- 7. SVG Volatility Cone (Panel 06 波動區間分析) ----
  function svgVolatilityCone(vr) {
    if (!vr || !vr.horizons || !vr.horizons.length) return "";
    const hs = vr.horizons;
    const mid = hs[0].mid;
    const minV = hs[hs.length - 1].low_2s;
    const maxV = hs[hs.length - 1].high_2s;
    const yOf = (v) => 18 + ((maxV - v) / Math.max(0.01, maxV - minV)) * 124;
    const xs = [28, 105, 195, 290];
    const pts2U = [`${xs[0]},${yOf(mid)}`, ...hs.map((h, i) => `${xs[i + 1]},${yOf(h.high_2s)}`)];
    const pts2L = [...hs.map((h, i) => `${xs[i + 1]},${yOf(h.low_2s)}`).reverse(), `${xs[0]},${yOf(mid)}`];
    const pts1U = [`${xs[0]},${yOf(mid)}`, ...hs.map((h, i) => `${xs[i + 1]},${yOf(h.high_1s)}`)];
    const pts1L = [...hs.map((h, i) => `${xs[i + 1]},${yOf(h.low_1s)}`).reverse(), `${xs[0]},${yOf(mid)}`];
    const last = hs[hs.length - 1];
    return `
      <svg viewBox="0 0 360 164" style="width:100%;display:block;">
        <polygon points="${pts2U.concat(pts2L).join(" ")}" fill="rgba(29,78,216,0.10)"/>
        <polygon points="${pts1U.concat(pts1L).join(" ")}" fill="rgba(29,78,216,0.22)"/>
        <line x1="${xs[0]}" y1="${yOf(mid)}" x2="${xs[3]}" y2="${yOf(mid)}" stroke="#1d4ed8" stroke-dasharray="4,3" stroke-width="1.5"/>
        <circle cx="${xs[0]}" cy="${yOf(mid)}" r="4" fill="#0f172a"/>
        <text x="${xs[3] + 5}" y="${yOf(last.high_2s) + 3}" font-size="10" fill="#64748b">+2σ ${last.high_2s}</text>
        <text x="${xs[3] + 5}" y="${yOf(last.high_1s) + 3}" font-size="10" fill="#1d4ed8" font-weight="600">+1σ ${last.high_1s}</text>
        <text x="${xs[3] + 5}" y="${yOf(mid) + 3}" font-size="10" fill="#0f172a" font-weight="700">現價 ${mid}</text>
        <text x="${xs[3] + 5}" y="${yOf(last.low_1s) + 3}" font-size="10" fill="#1d4ed8" font-weight="600">-1σ ${last.low_1s}</text>
        <text x="${xs[3] + 5}" y="${yOf(last.low_2s) + 3}" font-size="10" fill="#64748b">-2σ ${last.low_2s}</text>
        <text x="${xs[0]}" y="158" text-anchor="middle" font-size="10" fill="#64748b">今日</text>
        <text x="${xs[1]}" y="158" text-anchor="middle" font-size="10" fill="#64748b">5日</text>
        <text x="${xs[2]}" y="158" text-anchor="middle" font-size="10" fill="#64748b">20日</text>
        <text x="${xs[3]}" y="158" text-anchor="middle" font-size="10" fill="#64748b">60日</text>
      </svg>
    `;
  }

  return {
    PALETTE,
    drawKline,
    drawOscillator,
    drawMultiLine,
    drawBarChart,
    svgRadar,
    svgThermometerGauge,
    svgVolatilityCone,
  };
})();
