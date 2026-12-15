#!/bin/bash
cd "$(dirname "$0")"

echo "=================================================="
echo "  股海萬事通 v1.5（台股與ETF AI分析）本機獨立啟動"
echo "=================================================="
echo ""

if ! command -v python3 >/dev/null 2>&1; then
  echo "[錯誤] 找不到 python3，請先至 https://www.python.org/downloads/ 安裝 Python 3.10+"
  read -p "按 Enter 鍵關閉..."
  exit 1
fi

if ! python3 -c "import fastapi, uvicorn" >/dev/null 2>&1; then
  echo "[初次啟動] 正在安裝必要套件 fastapi 與 uvicorn，請稍候..."
  python3 -m pip install -r requirements.txt || {
    echo "[錯誤] 套件安裝失敗，請確認網路連線正常。"
    read -p "按 Enter 鍵關閉..."
    exit 1
  }
fi

echo "[啟動中] 伺服器啟動後將自動開啟瀏覽器（http://127.0.0.1:8000）"
echo "[提示] 關閉此終端機視窗即停止程式；內建每日 17:30 / 18:30 盤後自動更新。"
echo ""

(sleep 2 && open "http://127.0.0.1:8000" >/dev/null 2>&1 || true) &
python3 -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
