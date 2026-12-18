@echo off
chcp 65001 >nul
title DMP 智排 · 人力调度驾驶舱
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 后重试。
    pause
    exit /b 1
)

echo 正在启动 DMP 智排本地服务并自动打开浏览器...
node server.mjs --open
pause
