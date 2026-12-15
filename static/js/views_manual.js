/* ============================================================
   股海萬事通 v1.5 — 白話使用說明書 (views_manual.js)
   包含：先搞懂三件事、新手五分鐘路線、全部功能逐項說明（附一鍵跳轉）、
   「如何看懂曲線圖」專章（附 K 棒構造、多頭排列、KD 區間、波動錐 SVG 示意圖）、
   名詞白話字典、常見問題、關鍵字即時搜尋與展開。
   ============================================================ */

window.ViewsManual = (() => {
  const { esc } = window.AppAPI;

  const SVG_CANDLE = `
    <svg viewBox="0 0 420 165" style="max-width:420px;width:100%;display:block;margin:0 auto;">
      <rect x="0" y="0" width="420" height="165" rx="8" fill="#ffffff"/>
      <!-- Red Candle (Up) -->
      <text x="105" y="20" text-anchor="middle" font-size="12" font-weight="700" fill="#d93025">紅 K 棒（收盤 > 開盤：上漲）</text>
      <line x1="105" y1="34" x2="105" y2="142" stroke="#d93025" stroke-width="2.5"/>
      <rect x="85" y="58" width="40" height="58" rx="2" fill="#d93025"/>
      <text x="135" y="39" font-size="11" fill="#334155">← 最高價（上影線頂端）</text>
      <text x="135" y="63" font-size="11" fill="#d93025" font-weight="700">← 收盤價（實體上緣）</text>
      <text x="135" y="116" font-size="11" fill="#d93025" font-weight="700">← 開盤價（實體下緣）</text>
      <text x="135" y="144" font-size="11" fill="#334155">← 最低價（下影線底端）</text>
      <!-- Green Candle (Down) -->
      <text x="315" y="20" text-anchor="middle" font-size="12" font-weight="700" fill="#0f9d58">綠 K 棒（收盤 < 開盤：下跌）</text>
      <line x1="315" y1="34" x2="315" y2="142" stroke="#0f9d58" stroke-width="2.5"/>
      <rect x="295" y="58" width="40" height="58" rx="2" fill="#0f9d58"/>
      <text x="290" y="63" text-anchor="end" font-size="11" fill="#0f9d58" font-weight="700">開盤價 →</text>
      <text x="290" y="116" text-anchor="end" font-size="11" fill="#0f9d58" font-weight="700">收盤價 →</text>
      <text x="315" y="158" text-anchor="middle" font-size="10.5" fill="#64748b">影線越長，代表盤中上下拉鋸越激烈</text>
    </svg>
  `;

  const SVG_MA_BULL = `
    <svg viewBox="0 0 420 155" style="max-width:420px;width:100%;display:block;margin:0 auto;">
      <rect x="0" y="0" width="420" height="155" rx="8" fill="#ffffff"/>
      <path d="M 24 128 Q 140 110, 240 72 T 370 26" fill="none" stroke="#d93025" stroke-width="2.6"/>
      <path d="M 24 134 Q 150 120, 250 86 T 370 46" fill="none" stroke="#f59e0b" stroke-width="2.2"/>
      <path d="M 24 140 Q 160 130, 260 104 T 370 72" fill="none" stroke="#2563eb" stroke-width="2.2"/>
      <path d="M 24 145 Q 180 140, 275 122 T 370 102" fill="none" stroke="#0d9488" stroke-width="2.2"/>
      <text x="375" y="30" font-size="11" font-weight="700" fill="#d93025">股價</text>
      <text x="375" y="50" font-size="11" font-weight="700" fill="#f59e0b">5日線</text>
      <text x="375" y="76" font-size="11" font-weight="700" fill="#2563eb">20日線</text>
      <text x="375" y="106" font-size="11" font-weight="700" fill="#0d9488">60日線</text>
      <text x="20" y="24" font-size="12" font-weight="700" fill="#0f172a">均線多頭排列：短均線在上、長均線在下（5MA > 20MA > 60MA）</text>
      <text x="20" y="42" font-size="11" fill="#64748b">代表近 1 週、1 個月、1 季買進的人平均都在賺錢，趨勢結構偏強</text>
    </svg>
  `;

  const SVG_KD = `
    <svg viewBox="0 0 420 155" style="max-width:420px;width:100%;display:block;margin:0 auto;">
      <rect x="0" y="0" width="420" height="155" rx="8" fill="#ffffff"/>
      <rect x="24" y="20" width="350" height="24" fill="#fef2f2"/>
      <rect x="24" y="106" width="350" height="24" fill="#ecfdf5"/>
      <line x1="24" y1="44" x2="374" y2="44" stroke="#fca5a5" stroke-dasharray="4,3"/>
      <line x1="24" y1="106" x2="374" y2="106" stroke="#86efac" stroke-dasharray="4,3"/>
      <text x="378" y="36" font-size="10.5" fill="#d93025" font-weight="700">80 過熱</text>
      <text x="378" y="122" font-size="10.5" fill="#0f9d58" font-weight="700">20 超賣</text>
      <path d="M 30 118 Q 80 122, 115 96 T 200 36 T 285 60 T 360 32" fill="none" stroke="#d93025" stroke-width="2.2"/>
      <path d="M 30 112 Q 85 118, 128 102 T 215 44 T 295 55 T 360 40" fill="none" stroke="#2563eb" stroke-width="2.2"/>
      <circle cx="106" cy="108" r="5" fill="#d93025"/>
      <text x="114" y="125" font-size="11" font-weight="700" fill="#d93025">黃金交叉（K 向上穿過 D）</text>
      <circle cx="240" cy="40" r="5" fill="#0f9d58"/>
      <text x="200" y="24" font-size="11" font-weight="700" fill="#0f9d58">死亡交叉（K 向下跌破 D）</text>
    </svg>
  `;

  const SVG_VOL_CONE = `
    <svg viewBox="0 0 420 155" style="max-width:420px;width:100%;display:block;margin:0 auto;">
      <rect x="0" y="0" width="420" height="155" rx="8" fill="#ffffff"/>
      <polygon points="40,80 150,52 260,34 360,20 360,140 260,126 150,108" fill="rgba(29,78,216,0.10)"/>
      <polygon points="40,80 150,66 260,57 360,50 360,110 260,103 150,94" fill="rgba(29,78,216,0.22)"/>
      <line x1="40" y1="80" x2="360" y2="80" stroke="#1d4ed8" stroke-dasharray="4,3" stroke-width="1.5"/>
      <circle cx="40" cy="80" r="4.5" fill="#0f172a"/>
      <text x="366" y="24" font-size="10.5" fill="#64748b">+2σ (95%)</text>
      <text x="366" y="54" font-size="10.5" fill="#1d4ed8" font-weight="700">+1σ (68%)</text>
      <text x="366" y="84" font-size="10.5" fill="#0f172a" font-weight="700">目前收盤</text>
      <text x="366" y="114" font-size="10.5" fill="#1d4ed8" font-weight="700">-1σ</text>
      <text x="366" y="142" font-size="10.5" fill="#64748b">-2σ</text>
      <text x="16" y="20" font-size="11.5" font-weight="700" fill="#0f172a">波動區間錐：用歷史波動率衡量可能震盪幅度（不是漲跌預測！）</text>
    </svg>
  `;

  const SECTIONS = [
    {
      id: "three-things",
      cat: "新手必讀",
      title: "先搞懂三件事（盤後非即時、含息口徑、非投資建議）",
      keywords: "盤後 更新 時間 含息 還原 報酬 投資建議 免責",
      body: `
        <div class="grid-3" style="margin-top:10px;">
          <div class="kpi-card">
            <div class="badge badge-blue" style="margin-bottom:6px;">1. 盤後非即時</div>
            <div style="font-size:13px;">本站全部使用台股盤後官方資料，盤中數字不會即時跳動。每日約 <strong>17:30／18:30</strong> 後自動換上當日最新收盤、法人、融資與 ETF 淨值。</div>
          </div>
          <div class="kpi-card">
            <div class="badge badge-down" style="margin-bottom:6px;">2. 含息還原口徑</div>
            <div style="font-size:13px;">高股息 ETF 除息會讓股價下降，只看股價會低估報酬。本站報酬率、比較走勢、回測與定期定額統一採用<strong>配息再投入且已處理分割（如 0050 2025 年 1 拆 4）的含息報酬</strong>。</div>
          </div>
          <div class="kpi-card">
            <div class="badge badge-warn" style="margin-bottom:6px;">3. 非投資建議</div>
            <div style="font-size:13px;">AI 不幫你猜明天漲跌，它只幫你看清楚你買了什麼。所有評分與健檢都是<strong>公開透明規則</strong>，僅供風險參考與理財教育，損益自負。</div>
          </div>
        </div>
      `,
    },
    {
      id: "five-min-path",
      cat: "新手必讀",
      title: "新手五分鐘快速上手路線",
      keywords: "新手 路線 入門 怎麼用 步驟 教學",
      body: `
        <ol style="padding-left:20px;margin:10px 0;">
          <li style="margin-bottom:8px;"><strong>第 1 分鐘 — 先看大盤冷熱：</strong>點 <button class="btn-outline btn-xs" data-jump="market-risk">大盤風險溫度計</button>，用 0–100 分一眼掌握目前台股是冰冷、中性還是偏熱。</li>
          <li style="margin-bottom:8px;"><strong>第 2 分鐘 — 逛全台灣 ETF 牆：</strong>點 <button class="btn-outline btn-xs" data-jump="etf-wall">ETF介紹</button>，從「高股息」、「半導體」或「債券型」方格點進去，看規模、總費用率與前十大持股。</li>
          <li style="margin-bottom:8px;"><strong>第 3 分鐘 — 比較相似 ETF 避免重複買：</strong>點 <button class="btn-outline btn-xs" data-jump="etf-compare">ETF比較</button>，試按 0050 vs 006208，立刻看到兩者重疊率與費用差異。</li>
          <li style="margin-bottom:8px;"><strong>第 4 分鐘 — 幫自己的持股做 X-Ray 透視：</strong>點 <button class="btn-outline btn-xs" data-jump="portfolio">投資組合</button>，先按「載入範例組合（0050+0056 各 50 萬）」看單一個股真實曝險與股災壓力測試。</li>
          <li><strong>第 5 分鐘 — 查個股體質與 K 線：</strong>在頂欄直接打中文「台積」或「台灣50」，進入 <button class="btn-outline btn-xs" data-jump="stock-overview">個股 AI 總覽</button> 看 9 大面板。</li>
        </ol>
      `,
    },
    {
      id: "features-guide",
      cat: "全部功能說明",
      title: "全部功能逐項說明（是什麼／怎麼用／怎麼看／注意 + 直接跳轉）",
      keywords: "功能 介紹 ETF比較 配息行事曆 大盤風險 投資組合 定期定額 AI顧問 均線多頭 個股分析",
      body: `
        <div class="table-wrap" style="margin-top:10px;">
          <table class="data-table">
            <thead><tr><th>功能名稱</th><th>它是什麼＆怎麼用</th><th>怎麼看＆注意事項</th><th>前往</th></tr></thead>
            <tbody>
              <tr>
                <td><strong>ETF介紹</strong></td>
                <td>收錄全台灣上市＋上櫃約 376 檔 ETF，方格牆可單點分類或疊加取交集。</td>
                <td>總費用率與管理費分開列示；成分股與進出紀錄僅為「前十大快照比對」。</td>
                <td><button class="btn-outline btn-xs" data-jump="etf-wall">前往</button></td>
              </tr>
              <tr>
                <td><strong>ETF比較</strong></td>
                <td>同時比較 2–5 檔 ETF 的費用、規模、含息報酬、波動與前十大持股重疊。</td>
                <td>重疊率高於 70% 代表高度相似（例如 0050 與 006208），長期通常擇一即可。</td>
                <td><button class="btn-outline btn-xs" data-jump="etf-compare">前往</button></td>
              </tr>
              <tr>
                <td><strong>配息行事曆</strong></td>
                <td>查看未來約 60 天已公告除息、歷史填息天數，並試算月月配現金流。</td>
                <td>未來月份推估非官方公告；領息後要看有沒有「填息」才算真正賺到。</td>
                <td><button class="btn-outline btn-xs" data-jump="dividend-calendar">前往</button></td>
              </tr>
              <tr>
                <td><strong>大盤風險</strong></td>
                <td>用 15 項盤後指標（含 VIX、Fed 利率、大盤 RSI）算出 0–100 市場溫度。</td>
                <td>用來提醒自己不要在過熱時追高或開槓桿，絕不預測落底或給買賣點。</td>
                <td><button class="btn-outline btn-xs" data-jump="market-risk">前往</button></td>
              </tr>
              <tr>
                <td><strong>投資組合 X-Ray</strong></td>
                <td>把你買的 ETF 拆成前十大成分股，與個股合併計算真實曝險、健檢分數與三情境壓力測試。</td>
                <td>資料只存在你的瀏覽器本機；壓力測試為歷史危機情境估算，非未來保證。</td>
                <td><button class="btn-outline btn-xs" data-jump="portfolio">前往</button></td>
              </tr>
              <tr>
                <td><strong>定期定額試算</strong></td>
                <td>選 1–3 檔標的，用歷史含息價格逐月模擬定期定額，並與一次投入對照。</td>
                <td>同時看「最大回撤」與「最差一年」，確認自己遇大跌時抱得住。</td>
                <td><button class="btn-outline btn-xs" data-jump="dca">前往</button></td>
              </tr>
              <tr>
                <td><strong>AI 投資顧問</strong></td>
                <td>輸入年齡、每月投入與退休現金流目標，產出教育性資產配置比例與缺口試算。</td>
                <td>純教育試算工具，不保證獲利，配置比例嚴格合計 100%。</td>
                <td><button class="btn-outline btn-xs" data-jump="advisor">前往</button></td>
              </tr>
              <tr>
                <td><strong>均線多頭篩選</strong></td>
                <td>從上市櫃股票與 ETF 中篩出短中長均線多頭排列標的，可切換只看 ETF 或個股。</td>
                <td>採盤後未還原收盤價計算；多頭排列只代表目前趨勢結構，不代表一定續漲。</td>
                <td><button class="btn-outline btn-xs" data-jump="ma-screener">前往</button></td>
              </tr>
              <tr>
                <td><strong>個股 AI 分析</strong></td>
                <td>16 項完整分析：9 面板總覽、K 線工作台、法人籌碼、基本面、雙股對比、回測與報告匯出。</td>
                <td>評分公式完全公開；報告可下載 PNG、CSV 與離線 HTML。</td>
                <td><button class="btn-outline btn-xs" data-jump="stock-overview">前往</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      `,
    },
    {
      id: "chart-kline",
      cat: "如何看懂曲線圖",
      title: "K 線圖（蠟燭圖）怎麼看？紅 K、綠 K 與上下影線",
      keywords: "K線 K 線圖 蠟燭 紅K 綠K 影線 開盤 收盤 曲線圖",
      body: `
        <p style="margin-top:10px;">每一根 K 棒代表一段時間（例如一天）的價格戰況。台灣習慣<strong>「紅漲綠跌」</strong>：收盤價高於開盤價是紅 K，代表當天買方佔上風；收盤低於開盤是綠 K，代表賣方佔上風。</p>
        <div class="svg-diagram-box">${SVG_CANDLE}</div>
        <p><strong>白話心法：</strong>不要只看單一根 K 棒就下結論，要搭配成交量與均線位置一起看——放量長紅站上均線，跟量縮十字線的意義完全不同。</p>
      `,
    },
    {
      id: "chart-ma-bb",
      cat: "如何看懂曲線圖",
      title: "均線（MA）多頭排列與布林通道（Bollinger Bands）",
      keywords: "均線 MA 多頭排列 季線 月線 布林通道 上軌 下軌 曲線圖",
      body: `
        <p style="margin-top:10px;"><strong>均線（MA）</strong>就是過去 N 天的平均收盤價，也是市場投資人的平均持有成本。例如 20MA（月線）代表近一個月買進者的平均成本，60MA（季線）代表近一季的平均成本。</p>
        <div class="svg-diagram-box">${SVG_MA_BULL}</div>
        <p><strong>布林通道：</strong>以 20 日均線為中軸，上下各畫出 2 個標準差形成通道。股價大多數時間會在通道內擺盪；碰到上軌代表短期漲多偏熱，碰到下軌代表短期跌深偏冷，通道由窄變寬常代表盤整結束、波動放大。</p>
      `,
    },
    {
      id: "chart-kd-rsi-macd",
      cat: "如何看懂曲線圖",
      title: "KD、RSI 與 MACD 動能指標白話讀法",
      keywords: "KD RSI MACD 黃金交叉 死亡交叉 超買 超賣 曲線圖",
      body: `
        <p style="margin-top:10px;">這三個都是用來量測「上漲或下跌力道有沒有過頭」的動能表：</p>
        <div class="svg-diagram-box">${SVG_KD}</div>
        <ul style="padding-left:20px;margin:8px 0;">
          <li><strong>KD（隨機指標）：</strong>介於 0–100。高於 80 偏過熱、低於 20 偏超賣；K 線（快線）由下往上穿過 D 線（慢線）稱「黃金交叉」。</li>
          <li><strong>RSI（相對強弱指標）：</strong>同樣 0–100，50 是多空分水嶺。超過 70 代表短期買氣過熱、低於 30 代表短期賣壓宣洩過度。</li>
          <li><strong>MACD：</strong>看中線波段動能。紅柱變長代表多頭加速，綠柱變長代表空頭加速；DIF 向上突破 DEA 代表動能由弱轉強。</li>
        </ul>
      `,
    },
    {
      id: "chart-chips-radar",
      cat: "如何看懂曲線圖",
      title: "法人累積、融資券、雷達圖、籌碼熱區、波動區間與正規化走勢",
      keywords: "法人 融資 融券 雷達圖 籌碼 熱區 波動區間 波動錐 正規化 走勢 曲線圖",
      body: `
        <div class="svg-diagram-box">${SVG_VOL_CONE}</div>
        <ul style="padding-left:20px;margin:8px 0;">
          <li><strong>波動區間錐（06 面板）：</strong>依照過去 120 天歷史波動率畫出 ±1σ（歷史約 68% 機率落點）與 ±2σ（約 95%）的震盪範圍。它是<strong>風險尺</strong>，提醒你可能面對多大波動，<strong>不是價格預測</strong>。</li>
          <li><strong>法人累積曲線：</strong>把外資、投信、自營商每天買賣超累加起來。曲線一路往上代表大資金持續進駐，一路往下代表法人持續調節。</li>
          <li><strong>融資與融券：</strong>融資是借錢買股（散戶槓桿指標），股價跌但融資暴增常代表籌碼凌亂；融券是借股放空。</li>
          <li><strong>四維雷達圖：</strong>把趨勢、動能、籌碼、基本面四項透明規則分數畫成四邊形，面積越均衡代表體質越全面，某角凹陷就點出弱項所在。</li>
          <li><strong>正規化走勢（共同基準 100）：</strong>把不同股價（如 85 元的 0050 與 195 元的 006208）在起點都設為 100，就能公平比較誰的含息成長幅度大。</li>
        </ul>
      `,
    },
    {
      id: "glossary",
      cat: "名詞白話字典",
      title: "名詞白話字典（折溢價、總費用率、填息、穿透曝險、最大回撤、乖離率）",
      keywords: "字典 名詞 折溢價 總費用率 TER 填息 穿透 最大回撤 MDD 乖離率 VIX 自由現金流 負債比",
      body: `
        <div class="grid-2" style="margin-top:10px;">
          <div class="kpi-card"><strong>折溢價：</strong>市價比 ETF 真實淨值貴叫「溢價」（買貴了），便宜叫「折價」。一般超過 +1% 溢價就要留意追高買貴風險。</div>
          <div class="kpi-card"><strong>年度總費用率（TER）：</strong>ETF 一年真正從淨值裡扣掉的全部內扣成本（含經理費、保管費與交易費），比只看管理費更真實。</div>
          <div class="kpi-card"><strong>填息：</strong>除息後股價漲回除息前一天收盤價。有填息才代表股息真正放進口袋，沒填息只是左手換右手。</div>
          <div class="kpi-card"><strong>穿透曝險（X-Ray）：</strong>拆開你買的所有 ETF 前十大成分股，加上你直接買的個股，算出「你到底押了幾 % 在台積電或單一產業」。</div>
          <div class="kpi-card"><strong>最大回撤（MDD）：</strong>過去從最高點跌到最低點的最大帳面跌幅，用來衡量你心理上能不能承受最慘的時期。</div>
          <div class="kpi-card"><strong>自由現金流（FCF）：</strong>公司本業賺進來的現金扣掉擴廠買設備後真正剩下可自由運用的錢，長期為正代表公司造血能力強。</div>
        </div>
      `,
    },
    {
      id: "faq",
      cat: "常見問題",
      title: "常見問題 FAQ（為什麼有些欄位顯示無資料？資料會存在哪裡？）",
      keywords: "FAQ 常見問題 無資料 FinMind 額度 隱私 儲存 本機",
      body: `
        <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px;">
          <div><strong>Q1：為什麼有些新上市 ETF 的「總費用率」或「5 年含息報酬」顯示「無資料」？</strong><br/>這是本站的誠實規則：投信投顧公會尚未公布完整年度總費用率、或 ETF 成立未滿 5 年時，絕不把管理費冒充總費用率，也絕不推估編造不存在的歷史報酬。</div>
          <div><strong>Q2：我建立的投資組合、自選股和持倉警示存在哪裡？</strong><br/>全部儲存在您自己瀏覽器的本機空間（localStorage），重開頁面還在，不會上傳他人伺服器，也可以隨時一鍵清除。</div>
          <div><strong>Q3：為什麼偶爾某檔冷門個股的新聞或財報會暫時顯示無資料？</strong><br/>個股財報與新聞透過 FinMind 公開資料介面查詢，若遇到免費每小時請求額度上限，系統會誠實標示無資料並保留核心行情與技術分析不受影響；管理端可設定免費註冊的 <code>FINMIND_TOKEN</code> 將額度提升至 600 次／小時。</div>
        </div>
      `,
    },
  ];

  function render(root) {
    const cats = ["全部", ...Array.from(new Set(SECTIONS.map((s) => s.cat)))];
    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">股海萬事通 v1.5 使用說明書</h1>
          <p class="page-subtitle">全部用白話寫給投資人與新手，不丟艱澀術語；支援關鍵字篩選、章節跳轉與逐條展開。</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <input type="text" id="manual-search-input" class="input" style="max-width:380px;" placeholder="搜尋說明書關鍵字（例如：K 線圖、填息、總費用率、穿透）" />
          <button class="btn-outline btn-sm" id="manual-expand-all">全部展開</button>
          <button class="btn-outline btn-sm" id="manual-collapse-all">全部收合</button>
        </div>
        <div class="pill-row" id="manual-cat-pills">
          ${cats.map((c, idx) => `<button class="pill-btn ${idx === 0 ? "active" : ""}" data-mcat="${esc(c)}">${esc(c)}</button>`).join("")}
        </div>
      </div>

      <div id="manual-list"></div>
    `;

    let curCat = "全部";
    let curQuery = "";
    const listEl = root.querySelector("#manual-list");
    const searchInput = root.querySelector("#manual-search-input");

    function drawList(autoOpenMatches = false) {
      const q = curQuery.trim().toLowerCase().replace(/\s+/g, "");
      const filtered = SECTIONS.filter((s) => {
        if (curCat !== "全部" && s.cat !== curCat) return false;
        if (!q) return true;
        const hay = (s.title + s.keywords + s.cat + s.body.replace(/<[^>]+>/g, "")).toLowerCase().replace(/\s+/g, "");
        return hay.includes(q);
      });

      if (!filtered.length) {
        listEl.innerHTML = `<div class="card text-muted" style="text-align:center;padding:30px;">找不到包含「${esc(curQuery)}」的說明內容，請換個關鍵字試試。</div>`;
        return;
      }

      listEl.innerHTML = filtered
        .map(
          (s, i) => `
          <div class="accordion-item ${autoOpenMatches || (!q && i < 2) ? "open" : ""}" data-sec-id="${s.id}">
            <button type="button" class="accordion-head">
              <span><span class="badge badge-blue" style="margin-right:8px;">${esc(s.cat)}</span>${esc(s.title)}</span>
              <span class="accordion-chevron">▼</span>
            </button>
            <div class="accordion-body">${s.body}</div>
          </div>
        `
        )
        .join("");

      listEl.querySelectorAll(".accordion-head").forEach((btn) => {
        btn.addEventListener("click", () => {
          btn.closest(".accordion-item").classList.toggle("open");
        });
      });
      listEl.querySelectorAll("[data-jump]").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.AppRouter.go(btn.dataset.jump);
        });
      });
    }

    root.querySelectorAll("[data-mcat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        curCat = btn.dataset.mcat;
        root.querySelectorAll("[data-mcat]").forEach((b) => b.classList.toggle("active", b === btn));
        drawList(curCat !== "全部");
      });
    });

    searchInput.addEventListener("input", () => {
      curQuery = searchInput.value;
      drawList(Boolean(curQuery.trim()));
    });

    root.querySelector("#manual-expand-all").addEventListener("click", () => {
      listEl.querySelectorAll(".accordion-item").forEach((el) => el.classList.add("open"));
    });
    root.querySelector("#manual-collapse-all").addEventListener("click", () => {
      listEl.querySelectorAll(".accordion-item").forEach((el) => el.classList.remove("open"));
    });

    drawList(false);
  }

  return { render };
})();
