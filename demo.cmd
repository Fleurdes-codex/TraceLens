@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
    python demo.py
) else (
    py -3 demo.py
)
if errorlevel 1 (
    echo Check that Python 3.11 or later is installed.
    pause
    exit /b 1
)
start "" "TraceLens.html"
