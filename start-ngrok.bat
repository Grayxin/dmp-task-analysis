@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js。
    pause
    exit /b 1
)

node scripts\start-tunnel.mjs ngrok
set "DMP_TUNNEL_EXIT=%errorlevel%"
pause
exit /b %DMP_TUNNEL_EXIT%
