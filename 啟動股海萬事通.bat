@echo off
chcp 65001 >nul
title 股海萬事通 v1.5 — 台股與ETF AI分析
cd /d "%~dp0"

echo ==================================================
echo   股海萬事通 v1.5（台股與ETF AI分析）本機獨立啟動
echo ==================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
  echo [錯誤] 找不到 Python，請先至 https://www.python.org/downloads/ 安裝 Python 3.10 以上版本
  echo        安裝時請務必勾選「Add Python to PATH」。
  pause
  exit /b 1
)

python -c "import fastapi, uvicorn" >nul 2>nul
if %errorlevel% neq 0 (
  echo [初次啟動] 正在安裝必要套件 fastapi 與 uvicorn，請稍候...
  python -m pip install --upgrade pip >nul 2>nul
  python -m pip install -r requirements.txt
  if %errorlevel% neq 0 (
    echo [錯誤] 套件安裝失敗，請確認網路連線正常。
    pause
    exit /b 1
  )
)

echo.
echo [啟動中] 伺服器啟動後將自動開啟瀏覽器（http://127.0.0.1:8000）
echo [提示] 關閉此視窗即停止程式；內建每日 17:30 / 18:30 盤後自動更新。
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
pause
