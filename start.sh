#!/bin/bash
set -e
cd "$(dirname "$0")"
if ! python3 -c "import fastapi, uvicorn" >/dev/null 2>&1; then
  python3 -m pip install -r requirements.txt
fi
echo "啟動 股海萬事通 v1.5：http://127.0.0.1:8000"
(sleep 2 && xdg-open "http://127.0.0.1:8000" >/dev/null 2>&1 || true) &
python3 -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
